import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  createOfficialGame,
  createOfficialGamesBatch,
  createParticipant,
  createPool,
  deleteEmptyPool,
  deleteOfficialGame,
  deleteParticipantFromPool,
  findPoolIdByInviteCode,
  moveParticipantToPool,
  setPoolInviteCode,
  findParticipant,
  findParticipantByPaymentId,
  listParticipations,
  generateDesdobramentoGames,
  getDefaultPoolId,
  getPoolConfigPublic,
  getPoolConfigRaw,
  getPoolSummaryData,
  getParticipantPixFingerprint,
  getParticipantPhoto,
  setParticipantPhoto,
  getPoolCover,
  getPoolCoverUrl,
  setPoolCover,
  getNumberRanking,
  getSseMaxPerIp,
  setSseMaxPerIp,
  getPaymentRoster,
  setShowPaymentRoster,
  publishNumberRanking,
  clearNumberRanking,
  clearParticipantPixCharge,
  initDb,
  databaseMode,
  listAllParticipantsAdmin,
  listPaymentEvents,
  listPoolsWithStats,
  poolExists,
  setDefaultPool,
  updateAdminPasscode,
  type PoolInput,
  markGameAsRegistered,
  markParticipantPaid,
  registerPrimaryOrganizer,
  saveParticipantNumbers,
  changeParticipantNumbers,
  recordChatQuestion,
  findMovedParticipant,
  recordPaymentNotice,
  getChatSettings,
  setChatSettings,
  getChatUsage,
  reserveChatQuestion,
  releaseChatQuestion,
  reserveGlobalChatQuestion,
  releaseGlobalChatQuestion,
  getGlobalChatCountToday,
  CHAT_LIMITS,
  PHOTO_LIMITS,
  getPhotoSettings,
  setPhotoSettings,
  getPhotoUsage,
  listParticipantPhotos,
  findPhoto,
  getPhotoImage,
  addParticipantPhoto,
  updateParticipantPhoto,
  deleteParticipantPhoto,
  listWallPhotos,
  saveParticipantPixCharge,
  updateDrawnNumbers,
  updatePoolConfig,
} from './server/db.ts';
import { extractLotteryGamesFromImage } from './server/gemini.ts';
import { answerChat, isChatConfigured, sanitizeHistory } from './server/chat.ts';
import {
  createPixCharge,
  fetchAndVerifyMercadoPagoOrder,
  fetchAndVerifyMercadoPagoPayment,
  findApprovedPaymentByExternalReference,
  parsePixReference,
  pixReference,
  pixChargeFingerprint,
  verifyMercadoPagoCredentials,
} from './server/mercadopago.ts';
import {
  checkRateLimit,
  hashPasscode,
  isMobilePhoneFormat,
  normalizeBrazilianPhone,
  normalizeNameForComparison,
  signSessionToken,
  timingSafeStringEqual,
  validateProfilePhotoDataUrl,
  validateCoverImageDataUrl,
  validateDreamCaption,
  validateDreamImageDataUrl,
  validateReceiptDataUrl,
  verifyMercadoPagoWebhookSignature,
  verifyPasscodeHash,
  verifySessionToken,
} from './server/security.ts';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
// Express 4 does not catch rejected promises from async handlers: forward them to the error handler
for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
  const original = app[method].bind(app) as (...args: unknown[]) => unknown;
  (app as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
    if (args.length < 2) return original(...args); // app.get('setting') getter
    const wrapped = args.map((arg) =>
      typeof arg === 'function' && arg.length < 4
        ? (req: Request, res: Response, next: NextFunction) => {
            try {
              const result = (arg as (...a: unknown[]) => unknown)(req, res, next);
              if (result && typeof (result as Promise<unknown>).catch === 'function') {
                (result as Promise<unknown>).catch(next);
              }
            } catch (err) {
              next(err);
            }
          }
        : arg
    );
    return original(...wrapped);
  };
}

// Body size: admin routes need room for covers, receipts and photos of tickets; the profile photo is ~300 KB;
// every other route only receives small forms (keeps a single client from flooding the free server)
app.use('/api/admin', express.json({ limit: '4mb' }));
app.use('/api/me/photo', express.json({ limit: '512kb' }));
// "Meus sonhos" photos: enlarged image (~150 KB max) + thumbnail (~15 KB max) as JSON text
app.use('/api/me/photos', express.json({ limit: '400kb' }));
app.use(express.json({ limit: '100kb' }));

// General limit per internet connection on the API (normal use, including the 5 s Pix polling, stays far below it)
app.use('/api/', (req, res, next) => {
  if (req.path === '/events' || req.path.startsWith('/webhooks/')) {
    next();
    return;
  }
  const rl = checkRateLimit(`api:${req.ip || 'unknown'}`, 600, 5 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitos acessos seguidos. Aguarde ${rl.retryAfterSec}s e tente novamente.` });
    return;
  }
  next();
});

// Security headers (iframe embedding allowed for previews)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  if (req.path.startsWith('/api/') && req.path !== '/api/events') {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// SSE subscribers for real-time updates (payment confirmation, transparency board)
// Public stream: carries no personal data, only "something changed, refresh". Limited per connection and in total.
const sseClients = new Set<Response>();
const sseCountByIp = new Map<string, number>();
const SSE_MAX_TOTAL = 300;
let sseMaxPerIpCache: number | null = null;
async function sseMaxPerIp(): Promise<number> {
  if (sseMaxPerIpCache === null) sseMaxPerIpCache = await getSseMaxPerIp();
  return sseMaxPerIpCache;
}

function broadcastEvent(event: string, data: Record<string, unknown>) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    res.write(payload);
  }
}

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

interface AuthedRequest extends Request {
  participantPhone?: string;
  participantPoolId?: number;
}

/** A participant session names one participation: "<phone>|<poolId>". */
function signParticipantToken(phone: string, poolId: number): string {
  return signSessionToken('participant', `${phone}|${poolId}`);
}

async function requireParticipant(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const payload = verifySessionToken(token, 'participant');
  if (!payload) {
    res.status(401).json({ error: 'Sessão expirada ou não autenticada. Confirme seu celular novamente.' });
    return;
  }
  const [phone, rawPool] = payload.sub.split('|');
  let poolId = Number(rawPool);
  if (!Number.isInteger(poolId) || poolId <= 0) {
    // Sessions issued before multi-pool login carry only the phone: use the person's first participation
    poolId = (await listParticipations(phone))[0]?.poolId ?? 0;
  }
  req.participantPhone = phone;
  req.participantPoolId = poolId;
  next();
}

function currentParticipant(req: AuthedRequest) {
  return findParticipant(req.participantPhone!, req.participantPoolId!);
}

const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

/** Short fingerprint of the current password hash: changing the password invalidates every admin session. */
function adminPasswordStamp(passcodeHash: string | null): string {
  return crypto.createHash('sha256').update(`admin-session:${passcodeHash ?? ''}`).digest('hex').slice(0, 16);
}

/** Admin session (12 h): "<phone>|<password stamp>". */
function signAdminToken(phone: string, passcodeHash: string | null): string {
  return signSessionToken('admin', `${phone}|${adminPasswordStamp(passcodeHash)}`, ADMIN_SESSION_SECONDS);
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const payload = verifySessionToken(token, 'admin');
  if (!payload) {
    res.status(401).json({ error: 'Acesso restrito ao organizador do bolão.' });
    return;
  }
  const raw = await getPoolConfigRaw();
  const [phone, stamp] = payload.sub.split('|');
  if (!raw.admin_phone || phone !== raw.admin_phone || stamp !== adminPasswordStamp(raw.admin_passcode_hash)) {
    res.status(401).json({ error: 'Sessão do organizador encerrada. Entre novamente.' });
    return;
  }
  next();
}

/** Pool the admin is working on: the X-Pool-Id header when it names an existing pool, else the default pool. */
async function resolveAdminPoolId(req: Request): Promise<number> {
  const raw = Number(req.get('x-pool-id'));
  if (Number.isInteger(raw) && raw > 0 && (await poolExists(raw))) return raw;
  return getDefaultPoolId();
}

/** Validates the per-pool settings form (shared by create and update). Returns an error message or the input. */
function parsePoolInput(body: unknown): { error: string } | { input: PoolInput } {
  const { title, participationAmount, deadlineIso, betStrategySize, rulesSummary } = (body ?? {}) as Record<
    string,
    unknown
  >;
  const parsedAmount = Number(participationAmount);
  const parsedBetSize = Number(betStrategySize);

  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 80) {
    return { error: 'Nome do bolão deve ter entre 3 e 80 caracteres.' };
  }
  if (!Number.isFinite(parsedAmount) || parsedAmount < 1 || parsedAmount > 5000) {
    return { error: 'Valor da participação inválido (mínimo R$ 1,00).' };
  }
  if (!Number.isInteger(parsedBetSize) || parsedBetSize < 6 || parsedBetSize > 10) {
    return { error: 'Estratégia de dezenas por volante deve ser entre 6 e 10.' };
  }
  if (typeof deadlineIso !== 'string' || Number.isNaN(Date.parse(deadlineIso))) {
    return { error: 'Data limite inválida.' };
  }
  if (typeof rulesSummary !== 'string' || rulesSummary.trim().length < 10) {
    return { error: 'Descreva as regras do bolão (mínimo 10 caracteres).' };
  }
  return {
    input: {
      title,
      participationAmount: Number(parsedAmount.toFixed(2)),
      deadlineIso,
      betStrategySize: parsedBetSize,
      rulesSummary,
    },
  };
}

function getBaseUrl(req: Request): string | null {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/$/, '');
  }
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!host) return null;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${host}`;
}

// --- Real-time SSE Stream ---
app.get('/api/events', async (req, res) => {
  const ip = req.ip || 'unknown';
  const fromThisIp = sseCountByIp.get(ip) ?? 0;
  // Over the limit the app keeps working; only this tab stops refreshing by itself
  if (sseClients.size >= SSE_MAX_TOTAL || fromThisIp >= (await sseMaxPerIp())) {
    res.status(429).end();
    return;
  }
  sseCountByIp.set(ip, fromThisIp + 1);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
    const left = (sseCountByIp.get(ip) ?? 1) - 1;
    if (left <= 0) sseCountByIp.delete(ip);
    else sseCountByIp.set(ip, left);
  });
});

// --- Public health check: the home screen is neutral, so no pool data is exposed here ---
// Home screen: only the title of the pool named by the link (?b=<code>), or of the default pool without a code.
// First name of the organizer, for the "pay the organizer directly" notice on the link page (no phone exposed)
async function organizerFirstName(): Promise<string | null> {
  const raw = await getPoolConfigRaw();
  return raw.admin_name?.trim().split(/\s+/)[0] || null;
}

app.get('/api/pool/summary', async (req, res) => {
  const code = typeof req.query.b === 'string' ? req.query.b : '';
  if (code) {
    const poolId = await findPoolIdByInviteCode(code);
    if (!poolId) {
      res.json({ ok: true, title: null, invalidLink: true });
      return;
    }
    const config = await getPoolConfigPublic(poolId);
    res.json({
      ok: true,
      title: config.title,
      participationAmount: config.participationAmount,
      coverUrl: await getPoolCoverUrl(poolId),
      organizerName: await organizerFirstName(),
      invalidLink: false,
    });
    return;
  }
  const defaultPoolId = await getDefaultPoolId();
  const config = await getPoolConfigPublic(defaultPoolId);
  res.json({
    ok: true,
    title: config.title,
    participationAmount: config.participationAmount,
    coverUrl: await getPoolCoverUrl(defaultPoolId),
    organizerName: await organizerFirstName(),
    invalidLink: false,
  });
});

// Cover image of a pool's link page, served as an image (URL carries ?v=<updated_at>, so it can be cached)
app.get('/api/pool/cover', async (req, res) => {
  const code = typeof req.query.b === 'string' ? req.query.b : '';
  const poolId = code ? await findPoolIdByInviteCode(code) : null;
  const dataUrl = poolId ? await getPoolCover(poolId) : null;
  const match = dataUrl ? /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl) : null;
  if (!match) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(Buffer.from(match[2], 'base64'));
});

// --- Participant Onboarding / Entry & Returning Lookup ---
app.post('/api/participants/check-phone', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`check-phone:${clientIp}`, 15, 10 * 60 * 1000);
  // Global cap (all connections together): stops someone testing many numbers by switching networks
  const rlAll = rl.allowed ? checkRateLimit('check-phone:all', 300, 60 * 60 * 1000) : rl;
  if (!rl.allowed || !rlAll.allowed) {
    res.status(429).json({ error: `Muitas tentativas. Aguarde ${rl.retryAfterSec}s para tentar novamente.` });
    return;
  }

  const rawPhone = req.body?.phone;
  if (typeof rawPhone !== 'string') {
    res.status(400).json({ error: 'Informe seu celular com DDD.' });
    return;
  }

  const phone = normalizeBrazilianPhone(rawPhone);
  if (!phone) {
    res.status(400).json({ error: 'Número de celular inválido. Digite DDD + número (ex: 11 99999-8888).' });
    return;
  }

  if (await rejectsNewPhone(phone)) {
    res.status(400).json({ error: MOBILE_FORMAT_ERROR });
    return;
  }

  // With a pool link, "found" means already in THAT pool (otherwise the person registers in it).
  // Without a link, any participation counts.
  const poolCode = typeof req.body?.poolCode === 'string' ? req.body.poolCode.trim() : '';
  if (poolCode) {
    const poolId = await findPoolIdByInviteCode(poolCode);
    res.json({ found: Boolean(poolId && (await findParticipant(phone, poolId))) });
    return;
  }
  res.json({ found: (await listParticipations(phone)).length > 0 });
});

const MOBILE_FORMAT_ERROR = 'Celular inválido. Digite o DDD e o número com o 9 na frente, no formato (11) 98765-4321.';

/**
 * New registrations must use the mobile format (xx) 9xxxx-xxxx. Phones already registered in any pool keep
 * working as they are (existing records are never blocked or changed).
 */
async function rejectsNewPhone(phone: string): Promise<boolean> {
  if (isMobilePhoneFormat(phone)) return false;
  return (await listParticipations(phone)).length === 0;
}

app.post('/api/participants/enter', async (req, res) => {
  const { phone: rawPhone, fullName: rawName } = req.body ?? {};
  if (typeof rawPhone !== 'string' || typeof rawName !== 'string') {
    res.status(400).json({ error: 'Informe seu celular com DDD e nome.' });
    return;
  }

  const phone = normalizeBrazilianPhone(rawPhone);
  if (!phone) {
    res.status(400).json({ error: 'Número de celular inválido. Digite DDD + número (ex: 11 99999-8888).' });
    return;
  }

  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`enter:${clientIp}:${phone}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitas tentativas para este celular. Aguarde ${rl.retryAfterSec}s.` });
    return;
  }
  // Same connection trying many different phones, or a flood from many connections
  const rlIp = checkRateLimit(`enter-ip:${clientIp}`, 30, 15 * 60 * 1000);
  const rlAll = rlIp.allowed ? checkRateLimit('enter:all', 300, 60 * 60 * 1000) : rlIp;
  if (!rlIp.allowed || !rlAll.allowed) {
    res.status(429).json({ error: `Muitas tentativas. Aguarde ${Math.max(rlIp.retryAfterSec, rlAll.retryAfterSec)}s.` });
    return;
  }

  if (await rejectsNewPhone(phone)) {
    res.status(400).json({ error: MOBILE_FORMAT_ERROR });
    return;
  }

  const cleanName = rawName.trim().replace(/\s+/g, ' ');

  // Pool of this access: the link's pool; without a link, the person's own pool (or the default one for newcomers)
  const poolCode = typeof req.body?.poolCode === 'string' ? req.body.poolCode.trim() : '';
  let targetPoolId: number;
  if (poolCode) {
    const found = await findPoolIdByInviteCode(poolCode);
    if (!found) {
      res.status(400).json({ error: 'Link do bolão inválido. Peça ao organizador o link correto.' });
      return;
    }
    targetPoolId = found;
  } else {
    const participations = await listParticipations(phone);
    const defaultPoolId = await getDefaultPoolId();
    targetPoolId = participations.some((p) => p.poolId === defaultPoolId)
      ? defaultPoolId
      : participations[0]?.poolId ?? defaultPoolId;
  }

  const existing = await findParticipant(phone, targetPoolId);

  if (existing) {
    if (cleanName.length < 2 || cleanName.length > 100) {
      res.status(400).json({ error: 'Informe seu primeiro nome para confirmar o acesso.' });
      return;
    }
    const a = normalizeNameForComparison(existing.fullName);
    const b = normalizeNameForComparison(cleanName);
    const aFirst = a.split(' ')[0];
    const bFirst = b.split(' ')[0];
    if (a !== b && aFirst !== bFirst) {
      res.status(409).json({
        error: 'O nome informado não confere com o cadastro deste celular. Digite seu primeiro nome ou nome completo.',
      });
      return;
    }
    const token = signParticipantToken(existing.phone, existing.poolId);
    res.json({ token, participant: existing, isReturning: true });
    return;
  }

  const nameWords = cleanName.split(' ').filter((w) => w.length >= 2);
  if (cleanName.length < 5 || cleanName.length > 100 || nameWords.length < 2) {
    res.status(400).json({ error: 'Informe seu nome e sobrenome completos para validação do Pix.' });
    return;
  }

  // New registration in this pool (the same phone may already take part in another pool)
  const created = await createParticipant(phone, cleanName, targetPoolId);
  const token = signParticipantToken(created.phone, created.poolId);
  broadcastEvent('pool_updated', { reason: 'participant_joined' });
  res.status(201).json({ token, participant: created, isReturning: false });
});

// Throttle automatic polling against Mercado Pago API when no webhook is configured
const lastMpAutoCheckAt = new Map<string, number>();

type Participant = NonNullable<Awaited<ReturnType<typeof findParticipant>>>;

async function verifyParticipantPaymentWithMercadoPago(
  participant: Participant,
  sourceTag: string
) {
  const mpConfigured = Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim());
  if (!mpConfigured || participant.paymentStatus === 'paid') {
    return { participant, verified: participant.paymentStatus === 'paid', remoteStatus: participant.paymentStatus };
  }

  let verified = null;
  if (participant.mpPaymentId && !participant.mpPaymentId.startsWith('SIM-')) {
    try {
      verified = await fetchAndVerifyMercadoPagoPayment(participant.mpPaymentId);
    } catch {
      // Payment may belong to another credential (e.g. old test charge): fall back to the reference search
    }
  }
  if (!verified || verified.status !== 'approved') {
    const byRef = await findApprovedPaymentByExternalReference(pixReference(participant.phone, participant.poolId));
    if (byRef) verified = byRef;
  }
  // Pix created before multi-pool used the bare phone as reference: accept it only for single-pool participants
  if ((!verified || verified.status !== 'approved') && (await listParticipations(participant.phone)).length === 1) {
    const legacy = await findApprovedPaymentByExternalReference(participant.phone);
    if (legacy) verified = legacy;
  }

  const config = await getPoolConfigPublic(participant.poolId);
  if (verified && verified.status === 'approved' && verified.transactionAmount >= config.participationAmount) {
    const updated = await markParticipantPaid({
      phone: participant.phone,
      poolId: participant.poolId,
      mpPaymentId: verified.id,
      mpPayerName: verified.payerName,
      paidAt: verified.approvedAt,
      amount: verified.transactionAmount,
      rawSource: sourceTag,
    });
    if (updated) {
      broadcastEvent('payment_confirmed', {});
      broadcastEvent('pool_updated', { reason: sourceTag });
      return { participant: updated, verified: true, remoteStatus: verified.status };
    }
  }

  return { participant, verified: false, remoteStatus: verified?.status ?? 'pending' };
}

// A stored Pix is shown/reused only if it is still valid for at least 5 minutes and was created with the
// current Mercado Pago credential and the current participation amount.
async function isStoredPixUsable(participant: Participant) {
  if (!participant.pixQrCode || !participant.pixQrCodeBase64 || !participant.pixExpiresAt) return false;
  if (Date.parse(participant.pixExpiresAt) <= Date.now() + 5 * 60 * 1000) return false;
  const config = await getPoolConfigPublic(participant.poolId);
  const storedFingerprint = await getParticipantPixFingerprint(participant.phone, participant.poolId);
  return storedFingerprint === pixChargeFingerprint(config.participationAmount);
}

// --- Participant Protected Endpoints ---
app.get('/api/me', requireParticipant, async (req: AuthedRequest, res) => {
  let participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Cadastro não encontrado.' });
    return;
  }

  // Hide a stale Pix (expired, other credential or old amount) so the screen offers "Gerar Pix" again
  if (participant.paymentStatus === 'pending' && participant.pixQrCode && !(await isStoredPixUsable(participant))) {
    participant = (await clearParticipantPixCharge(participant.phone, participant.poolId)) ?? participant;
  }

  if (
    participant.paymentStatus === 'pending' &&
    process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim() &&
    participant.mpPaymentId &&
    !participant.mpPaymentId.startsWith('SIM-')
  ) {
    const now = Date.now();
    const checkKey = `${participant.phone}|${participant.poolId}`;
    const lastCheck = lastMpAutoCheckAt.get(checkKey) ?? 0;
    if (now - lastCheck >= 6000) {
      lastMpAutoCheckAt.set(checkKey, now);
      try {
        const result = await verifyParticipantPaymentWithMercadoPago(participant, 'mercadopago_auto_poll');
        participant = result.participant;
      } catch {
        // Keep returning cached participant state if transient API timeout occurs
      }
    }
  }

  res.json({ participant });
});

// Pools this person takes part in (for the pool switcher in the header)
app.get('/api/me/pools', requireParticipant, async (req: AuthedRequest, res) => {
  res.json({ pools: await listParticipations(req.participantPhone!), currentPoolId: req.participantPoolId });
});

// Switch to another pool the same phone takes part in: returns a session for that participation
app.post('/api/me/switch-pool', requireParticipant, async (req: AuthedRequest, res) => {
  const poolId = Number(req.body?.poolId);
  const participant = Number.isInteger(poolId) ? await findParticipant(req.participantPhone!, poolId) : null;
  if (!participant) {
    res.status(404).json({ error: 'Você não participa deste bolão.' });
    return;
  }
  res.json({ token: signParticipantToken(participant.phone, participant.poolId), participant });
});

// Summary of the participant's own pool. The participant list stays admin-only (transparency moved to the admin area).
app.get('/api/me/summary', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Cadastro não encontrado.' });
    return;
  }
  const summary = await getPoolSummaryData(participant.poolId);
  // Vote counts stay private; only the ranking the admin published is shown, and only to paid participants
  const numberRanking = participant.paymentStatus === 'paid' ? await getNumberRanking(participant.poolId) : null;
  // Read-only list of who paid / who didn't in this pool (short names only); unpaid participants see only the pending ones
  const paymentRoster = await getPaymentRoster(participant.poolId, participant);
  res.json({ ...summary, participants: [], numberFrequencies: [], numberRanking, paymentRoster });
});

// --- "Pergunte ao Bolão": AI chat with only this participant's own context (conversation is never stored) ---

function formatBrTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

app.get('/api/me/chat/status', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant) {
    res.json({ enabled: false });
    return;
  }
  const settings = await getChatSettings(participant.poolId);
  const usage = await getChatUsage(participant.phone, participant.poolId, settings.windowHours);
  res.json({
    enabled: isChatConfigured(),
    openQuestions: settings.openQuestions,
    limit: settings.maxQuestions,
    windowHours: settings.windowHours,
    remaining: Math.max(settings.maxQuestions - usage.used, 0),
    resetAt: usage.resetAt,
  });
});

app.post('/api/me/chat', requireParticipant, async (req: AuthedRequest, res) => {
  if (!isChatConfigured()) {
    res.status(503).json({ error: 'O assistente ainda não foi ativado pelo organizador.' });
    return;
  }
  const participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Cadastro não encontrado.' });
    return;
  }
  const history = sanitizeHistory(req.body?.messages);
  if (!history) {
    res.status(400).json({ error: 'Mensagem inválida.' });
    return;
  }
  // Anti-flood (in memory): at most 8 questions per minute per person
  if (!checkRateLimit(`chat-burst:${participant.phone}|${participant.poolId}`, 8, 60 * 1000).allowed) {
    res.status(429).json({ error: 'Calma! Você está perguntando muito rápido. Espere um minutinho e tente de novo.' });
    return;
  }

  // Cost control saved in the database (survives restarts): per person per window, and the whole app per day
  const settings = await getChatSettings(participant.poolId);
  const quota = await reserveChatQuestion(participant.phone, participant.poolId, settings.maxQuestions, settings.windowHours);
  if (!quota.allowed) {
    const when = quota.resetAt ? formatBrTime(quota.resetAt) : null;
    res.status(429).json({
      limitReached: true,
      resetAt: quota.resetAt,
      remaining: 0,
      error:
        `Você já usou as suas ${settings.maxQuestions} perguntas deste período. ` +
        (when ? `Novas perguntas serão liberadas em ${when}. ` : 'Tente novamente mais tarde. ') +
        'Obrigado por usar o Pergunte ao Bolão!',
    });
    return;
  }
  if (!(await reserveGlobalChatQuestion(settings.dailyCap))) {
    await releaseChatQuestion(participant.phone, participant.poolId);
    res.status(429).json({
      limitReached: true,
      resetAt: null,
      error: 'O assistente atingiu o limite de perguntas de hoje para todos os participantes. Volte amanhã!',
    });
    return;
  }

  const summary = await getPoolSummaryData(participant.poolId);
  const config = summary.config;
  const deadlineMs = Date.parse(config.deadlineIso);
  const pastDeadline = Number.isFinite(deadlineMs) && Date.now() > deadlineMs;
  const ranking = participant.paymentStatus === 'paid' ? await getNumberRanking(participant.poolId) : null;
  try {
    const reply = await answerChat(
      {
        // Only the first name goes to the AI: no phone, no full name
        firstName: participant.fullName.trim().split(/\s+/)[0] || 'participante',
        poolTitle: config.title,
        participationAmount: config.participationAmount,
        deadlineIso: config.deadlineIso,
        rulesSummary: config.rulesSummary,
        totalParticipants: summary.kpis.totalParticipants,
        paidCount: summary.kpis.paidCount,
        officialGamesCount: summary.kpis.officialGamesCount,
        drawnNumbers: config.drawnNumbers,
        paymentStatus: participant.paymentStatus,
        myNumbers: participant.numbers,
        numbersEditCount: participant.numbersEditCount ?? 0,
        canChangeNumbers: participant.paymentStatus === 'paid' && participant.numbersStatus === 'submitted' && !pastDeadline,
        topNumbers: ranking ? ranking.items : null,
        openQuestions: settings.openQuestions,
      },
      history
    );
    // Usage counter for the admin (how many questions, never the text); a failure here must not lose the answer
    await recordChatQuestion(participant.phone, participant.poolId).catch(() => undefined);
    const used = await getChatUsage(participant.phone, participant.poolId, settings.windowHours);
    res.json({ reply, remaining: Math.max(settings.maxQuestions - used.used, 0), resetAt: used.resetAt });
  } catch (err) {
    // The assistant failed: give the question back to the participant and to the daily cap
    await releaseChatQuestion(participant.phone, participant.poolId).catch(() => undefined);
    await releaseGlobalChatQuestion().catch(() => undefined);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Assistente indisponível.' });
  }
});

// --- Participant profile photo (only the owner can read it) ---
app.get('/api/me/photo', requireParticipant, async (req: AuthedRequest, res) => {
  res.json({ photo: await getParticipantPhoto(req.participantPhone!, req.participantPoolId!) });
});

app.put('/api/me/photo', requireParticipant, async (req: AuthedRequest, res) => {
  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`photo:${clientIp}:${req.participantPhone}`, 15, 10 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitas trocas de foto. Aguarde ${rl.retryAfterSec}s.` });
    return;
  }
  let photo: string;
  try {
    photo = validateProfilePhotoDataUrl(req.body?.imageData);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Foto inválida.' });
    return;
  }
  await setParticipantPhoto(req.participantPhone!, req.participantPoolId!, photo);
  res.json({ photo });
});

app.delete('/api/me/photo', requireParticipant, async (req: AuthedRequest, res) => {
  await setParticipantPhoto(req.participantPhone!, req.participantPoolId!, null);
  res.json({ removed: true });
});

// --- "O que eu faria se ganhasse?" photos ---
const WALL_PAGE_SIZE = 30;

/** Sends a stored photo as an image. The address carries ?v=<version>, so browsers keep it in cache. */
function sendPhotoImage(res: Response, dataUrl: string | null) {
  const match = dataUrl ? /^data:(image\/jpeg);base64,(.+)$/.exec(dataUrl) : null;
  if (!match) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(Buffer.from(match[2], 'base64'));
}

function parsePhotoId(raw: unknown): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parsePhotoKind(raw: unknown): 'thumb' | 'full' | null {
  return raw === 'thumb' || raw === 'full' ? raw : null;
}

/** Enlarged image + thumbnail of a new or replaced photo (both made on the phone). */
function parsePhotoImages(body: Record<string, unknown>): { imageData: string; thumbData: string } {
  return {
    imageData: validateDreamImageDataUrl(body.imageData, 'full'),
    thumbData: validateDreamImageDataUrl(body.thumbData, 'thumb'),
  };
}

function photoWriteAllowed(req: AuthedRequest, res: Response): boolean {
  const rl = checkRateLimit(`dream-photo:${req.participantPhone}`, 20, 10 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitas alterações de fotos. Aguarde ${rl.retryAfterSec}s.` });
    return false;
  }
  return true;
}

// The participant's own photos (no image data: each image is loaded by its own address, with cache)
app.get('/api/me/photos', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Cadastro não encontrado.' });
    return;
  }
  const settings = await getPhotoSettings(participant.poolId);
  const isPaid = participant.paymentStatus === 'paid';
  res.json({
    enabled: settings.enabled && isPaid,
    wallEnabled: settings.enabled && settings.wallEnabled && isPaid,
    maxPerPerson: settings.maxPerPerson,
    photos: settings.enabled && isPaid ? await listParticipantPhotos(participant.phone, participant.poolId) : [],
  });
});

// Wall of the pool: photos of paid participants, a page at a time (only when the admin turned it on)
app.get('/api/me/photos/wall', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant || participant.paymentStatus !== 'paid') {
    res.status(403).json({ error: 'O mural fica disponível depois do pagamento confirmado.' });
    return;
  }
  const settings = await getPhotoSettings(participant.poolId);
  if (!settings.enabled || !settings.wallEnabled) {
    res.json({ enabled: false, items: [], hasMore: false });
    return;
  }
  const offset = Math.max(0, Math.min(10_000, Number(req.query.offset) || 0));
  const page = await listWallPhotos(participant.poolId, participant.phone, offset, WALL_PAGE_SIZE);
  res.json({ enabled: true, ...page });
});

// One image: the owner always; other paid participants of the same pool only while the wall is on
app.get('/api/me/photos/:id/:kind', requireParticipant, async (req: AuthedRequest, res) => {
  const id = parsePhotoId(req.params.id);
  const kind = parsePhotoKind(req.params.kind);
  const photo = id ? await findPhoto(id) : null;
  if (!photo || !kind) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  const isOwner = photo.phone === req.participantPhone && photo.poolId === req.participantPoolId;
  if (!isOwner) {
    const settings = await getPhotoSettings(req.participantPoolId!);
    const viewer = await currentParticipant(req);
    const owner = await findParticipant(photo.phone, photo.poolId);
    const allowed =
      settings.enabled &&
      settings.wallEnabled &&
      photo.poolId === req.participantPoolId &&
      viewer?.paymentStatus === 'paid' &&
      owner?.paymentStatus === 'paid';
    if (!allowed) {
      res.status(404).json({ error: 'Foto não encontrada.' });
      return;
    }
  }
  sendPhotoImage(res, await getPhotoImage(photo.id, kind));
});

app.post('/api/me/photos', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant || participant.paymentStatus !== 'paid') {
    res.status(403).json({ error: 'As fotos ficam disponíveis depois do pagamento confirmado.' });
    return;
  }
  const settings = await getPhotoSettings(participant.poolId);
  if (!settings.enabled) {
    res.status(403).json({ error: 'O envio de fotos está desligado neste bolão.' });
    return;
  }
  if (!photoWriteAllowed(req, res)) return;
  let caption: string;
  let images: { imageData: string; thumbData: string };
  try {
    caption = validateDreamCaption(req.body?.caption);
    images = parsePhotoImages(req.body ?? {});
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Foto inválida.' });
    return;
  }
  const result = await addParticipantPhoto({
    phone: participant.phone,
    poolId: participant.poolId,
    caption,
    ...images,
    maxPerPerson: settings.maxPerPerson,
    totalCap: settings.totalCap,
  });
  if (!result.ok) {
    res.status(409).json({
      error:
        result.reason === 'person_limit'
          ? `Você já tem ${settings.maxPerPerson} fotos, o limite deste bolão. Exclua ou troque uma foto para adicionar outra.`
          : 'O espaço de fotos do bolão está cheio no momento. Avise o organizador.',
    });
    return;
  }
  res.status(201).json({ photo: result.photo });
});

// Edit the comment and/or replace the image (keeps the comment when only the image changes)
app.patch('/api/me/photos/:id', requireParticipant, async (req: AuthedRequest, res) => {
  const id = parsePhotoId(req.params.id);
  if (!id) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  const settings = await getPhotoSettings(req.participantPoolId!);
  if (!settings.enabled) {
    res.status(403).json({ error: 'O envio de fotos está desligado neste bolão.' });
    return;
  }
  if (!photoWriteAllowed(req, res)) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const changes: { caption?: string; imageData?: string; thumbData?: string } = {};
  try {
    if (body.caption !== undefined) changes.caption = validateDreamCaption(body.caption);
    if (body.imageData !== undefined || body.thumbData !== undefined) Object.assign(changes, parsePhotoImages(body));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Foto inválida.' });
    return;
  }
  if (Object.keys(changes).length === 0) {
    res.status(400).json({ error: 'Nada para alterar.' });
    return;
  }
  const photo = await updateParticipantPhoto(id, { phone: req.participantPhone!, poolId: req.participantPoolId! }, changes);
  if (!photo) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  res.json({ photo });
});

app.delete('/api/me/photos/:id', requireParticipant, async (req: AuthedRequest, res) => {
  const id = parsePhotoId(req.params.id);
  const removed = id
    ? await deleteParticipantPhoto(id, { phone: req.participantPhone!, poolId: req.participantPoolId! })
    : false;
  if (!removed) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  res.json({ removed: true });
});

/** Checks the number list sent by a participant: 1 to 8 distinct integers from 1 to 60. */
function parseNumbersBody(raw: unknown): number[] | string {
  if (!Array.isArray(raw)) return 'Lista de números inválida.';
  const unique = [...new Set(raw.map((n) => Number(n)))];
  if (unique.length < 1 || unique.length > 8) return 'Selecione entre 1 e 8 dezenas de 01 a 60.';
  if (!unique.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)) {
    return 'Todas as dezenas devem ser inteiros entre 01 e 60.';
  }
  return unique;
}

/** True once the pool's deadline (the same one used for payment) has passed. */
async function isPoolPastDeadline(poolId: number): Promise<boolean> {
  const config = await getPoolConfigPublic(poolId);
  const deadlineMs = Date.parse(config.deadlineIso);
  return Number.isFinite(deadlineMs) && Date.now() > deadlineMs;
}

app.post('/api/me/numbers', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado.' });
    return;
  }
  if (participant.paymentStatus !== 'paid') {
    res.status(403).json({
      error: 'Confirme o pagamento do Pix antes de escolher e enviar seus números.',
    });
    return;
  }
  if (participant.numbersStatus === 'submitted') {
    res.status(409).json({ error: 'Seus números já foram enviados. Use "Alterar meus números" para trocar.' });
    return;
  }
  if (await isPoolPastDeadline(participant.poolId)) {
    res.status(400).json({ error: 'O prazo limite para envio de números foi encerrado.' });
    return;
  }

  const parsed = parseNumbersBody(req.body?.numbers);
  if (typeof parsed === 'string') {
    res.status(400).json({ error: parsed });
    return;
  }

  const updated = await saveParticipantNumbers(participant.phone, participant.poolId, parsed);
  broadcastEvent('pool_updated', { reason: 'numbers_submitted' });
  res.json({ participant: updated });
});

// Changes numbers already sent: only paid participants, only until the pool deadline. Each change is counted.
app.put('/api/me/numbers', requireParticipant, async (req: AuthedRequest, res) => {
  const participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado.' });
    return;
  }
  if (participant.paymentStatus !== 'paid') {
    res.status(403).json({ error: 'Só é possível alterar os números com o Pix confirmado.' });
    return;
  }
  if (participant.numbersStatus !== 'submitted') {
    res.status(409).json({ error: 'Você ainda não enviou seus números.' });
    return;
  }
  if (await isPoolPastDeadline(participant.poolId)) {
    res.status(400).json({ error: 'O prazo para alterar os números foi encerrado.' });
    return;
  }

  const parsed = parseNumbersBody(req.body?.numbers);
  if (typeof parsed === 'string') {
    res.status(400).json({ error: parsed });
    return;
  }

  const updated = await changeParticipantNumbers(participant.phone, participant.poolId, parsed);
  if (!updated) {
    res.status(400).json({ error: 'Os números escolhidos são iguais aos atuais. Mude pelo menos uma dezena.' });
    return;
  }
  broadcastEvent('pool_updated', { reason: 'numbers_changed' });
  res.json({ participant: updated });
});

app.post('/api/me/pix', requireParticipant, async (req: AuthedRequest, res) => {
  try {
    const participant = await currentParticipant(req);
    if (!participant) {
      res.status(404).json({ error: 'Participante não encontrado.' });
      return;
    }
    if (participant.paymentStatus === 'paid') {
      res.json({ participant });
      return;
    }

    const config = await getPoolConfigPublic(participant.poolId);
    const deadlineMs = Date.parse(config.deadlineIso);
    if (Number.isFinite(deadlineMs) && Date.now() > deadlineMs) {
      res.status(400).json({ error: 'O prazo limite para pagamento desta edição foi encerrado.' });
      return;
    }

    if (await isStoredPixUsable(participant)) {
      res.json({ participant });
      return;
    }

    const baseUrl = getBaseUrl(req);
    const notificationUrl = baseUrl && !baseUrl.includes('localhost') ? `${baseUrl}/api/webhooks/mercadopago` : null;

    const charge = await createPixCharge({
      phone: participant.phone,
      externalReference: pixReference(participant.phone, participant.poolId),
      fullName: participant.fullName,
      amount: config.participationAmount,
      description: `${config.title} - Participação ${participant.displayName}`,
      notificationUrl,
    });

    const updated = await saveParticipantPixCharge(
      participant.phone,
      participant.poolId,
      charge,
      pixChargeFingerprint(config.participationAmount)
    );
    res.json({ participant: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao gerar cobrança Pix.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/me/pix/check', requireParticipant, async (req: AuthedRequest, res) => {
  try {
    const clientIp = req.ip || 'unknown';
    const rl = checkRateLimit(`pix-check:${clientIp}:${req.participantPhone}`, 20, 5 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Aguarde ${rl.retryAfterSec}s antes de consultar novamente.` });
      return;
    }

    const participant = await currentParticipant(req);
    if (!participant) {
      res.status(404).json({ error: 'Participante não encontrado.' });
      return;
    }
    if (participant.paymentStatus === 'paid') {
      res.json({ participant, verified: true });
      return;
    }

    const result = await verifyParticipantPaymentWithMercadoPago(participant, 'mercadopago_active_check');
    res.json({
      participant: result.participant,
      verified: result.verified,
      remoteStatus: result.remoteStatus,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao verificar pagamento.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/me/pix/simulate-paid', requireParticipant, async (req: AuthedRequest, res) => {
  if (process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim()) {
    res.status(403).json({
      error: 'Simulação desativada: com o Mercado Pago ativo, a confirmação é feita somente via pagamento real.',
    });
    return;
  }

  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`pix-sim:${clientIp}:${req.participantPhone}`, 10, 5 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Aguarde ${rl.retryAfterSec}s para simular novamente.` });
    return;
  }

  const participant = await currentParticipant(req);
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado.' });
    return;
  }
  if (!participant.pixQrCode) {
    res.status(400).json({ error: 'Gere o Pix Copia e Cola primeiro antes de simular o pagamento.' });
    return;
  }
  if (participant.paymentStatus === 'paid') {
    res.json({ participant });
    return;
  }

  const rawPayerName = typeof req.body?.payerName === 'string' ? req.body.payerName.trim().replace(/\s+/g, ' ') : '';
  const payerName = rawPayerName.length >= 2 && rawPayerName.length <= 100 ? rawPayerName : participant.fullName;

  const config = await getPoolConfigPublic(participant.poolId);
  const updated = await markParticipantPaid({
    phone: participant.phone,
    poolId: participant.poolId,
    mpPaymentId: participant.mpPaymentId || `SIM-${Date.now()}`,
    mpPayerName: payerName,
    paidAt: new Date().toISOString(),
    amount: config.participationAmount,
    rawSource: 'sandbox_participant_sim',
  });

  if (updated) {
    broadcastEvent('payment_confirmed', {});
    broadcastEvent('pool_updated', { reason: 'sandbox_participant_sim' });
  }

  res.json({ participant: updated });
});

// --- Real Mercado Pago Webhook Endpoint (Payments API & Orders API) ---
app.post('/api/webhooks/mercadopago', async (req, res) => {
  try {
    if (!process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim()) {
      res.status(503).json({ error: 'Integração Mercado Pago não configurada.' });
      return;
    }

    const queryDataId = typeof req.query['data.id'] === 'string' ? req.query['data.id'] : undefined;
    const queryId = typeof req.query.id === 'string' ? req.query.id : undefined;
    const bodyDataId = req.body?.data?.id !== undefined ? String(req.body.data.id) : undefined;
    const resourceId = bodyDataId || queryDataId || queryId;
    const eventType = String(req.body?.type || req.body?.action || req.body?.topic || req.query.topic || '');

    if (!resourceId || !/^[A-Za-z0-9_-]{3,48}$/.test(resourceId)) {
      res.status(200).json({ received: true, ignored: 'invalid_or_missing_id' });
      return;
    }

    const isPaymentEvent =
      !eventType || eventType === 'payment' || eventType === 'payment.updated' || eventType === 'payment.created';
    const isOrderEvent =
      eventType === 'order' ||
      eventType === 'order.processed' ||
      eventType === 'order.updated' ||
      eventType === 'order.created';

    if (!isPaymentEvent && !isOrderEvent) {
      res.status(200).json({ received: true, ignored: eventType });
      return;
    }

    const webhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET?.trim();
    if (webhookSecret) {
      const validSig = verifyMercadoPagoWebhookSignature({
        xSignature: req.get('x-signature'),
        xRequestId: req.get('x-request-id'),
        dataId: resourceId,
        secret: webhookSecret,
      });
      if (!validSig) {
        res.status(401).json({ error: 'Assinatura de webhook inválida.' });
        return;
      }
    }

    // Never trust webhook payload alone: query Mercado Pago API directly
    const verified = isOrderEvent
      ? await fetchAndVerifyMercadoPagoOrder(resourceId)
      : await fetchAndVerifyMercadoPagoPayment(resourceId);

    // Which participation is this payment for? 1) the stored payment id, 2) "<phone>-p<pool>" reference,
    // 3) legacy reference (bare phone) only when that phone is in a single pool
    let owner = await findParticipantByPaymentId(verified.id);
    // Pix generated in a pool the participant was later moved out of (paid with the old code)
    let paidWithPixFromPool: number | null = null;
    if (!owner && verified.externalReference) {
      const parsed = parsePixReference(verified.externalReference);
      if (parsed) {
        owner = await findParticipant(parsed.phone, parsed.poolId);
        if (!owner) {
          owner = await findMovedParticipant(parsed.phone, parsed.poolId);
          if (owner) paidWithPixFromPool = parsed.poolId;
        }
      } else {
        const legacyPhone = normalizeBrazilianPhone(verified.externalReference);
        const participations = legacyPhone ? await listParticipations(legacyPhone) : [];
        if (legacyPhone && participations.length === 1) {
          owner = await findParticipant(legacyPhone, participations[0].poolId);
        }
      }
    }
    const config = owner ? await getPoolConfigPublic(owner.poolId) : null;

    if (owner && config && verified.status === 'approved' && verified.transactionAmount >= config.participationAmount) {
      const updated = await markParticipantPaid({
        phone: owner.phone,
        poolId: owner.poolId,
        mpPaymentId: verified.id,
        mpPayerName: verified.payerName,
        paidAt: verified.approvedAt,
        amount: verified.transactionAmount,
        rawSource: paidWithPixFromPool
          ? 'mercadopago_webhook_previous_pool'
          : isOrderEvent
            ? 'mercadopago_order_webhook'
            : 'mercadopago_webhook_verified',
        paidWithPixFromPool,
      });

      if (updated) {
        broadcastEvent('payment_confirmed', {});
        broadcastEvent('pool_updated', { reason: 'mercadopago_webhook' });
      }
    } else if (
      owner &&
      config &&
      paidWithPixFromPool &&
      verified.status === 'approved' &&
      owner.paymentStatus === 'pending' &&
      verified.transactionAmount < config.participationAmount
    ) {
      // Old Pix smaller than the new pool's amount: not marked as paid, but recorded for the admin to resolve
      await recordPaymentNotice({
        mpPaymentId: verified.id,
        phone: owner.phone,
        poolId: owner.poolId,
        status: 'underpaid_previous_pool',
        amount: verified.transactionAmount,
        rawSource: 'mercadopago_webhook_previous_pool',
      });
      broadcastEvent('pool_updated', { reason: 'mercadopago_webhook' });
    }

    res.status(200).json({ received: true, verifiedStatus: verified.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Webhook processing error';
    res.status(500).json({ error: message });
  }
});

// --- Organizer Admin Auth & Management ---
app.get('/api/admin/status', async (_req, res) => {
  const raw = await getPoolConfigRaw();
  const hasRegisteredOrganizer = Boolean(raw.admin_passcode_hash && raw.admin_phone);
  const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
  res.json({
    envPasscodeSet,
    claimed: hasRegisteredOrganizer,
    needsFirstRunBootstrap: !hasRegisteredOrganizer,
  });
});

app.post('/api/admin/bootstrap', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`admin-bootstrap:${clientIp}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitas tentativas. Aguarde ${rl.retryAfterSec}s.` });
    return;
  }

  const raw = await getPoolConfigRaw();
  if (raw.admin_passcode_hash) {
    res.status(409).json({ error: 'Organizador principal já cadastrado.' });
    return;
  }

  const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const phone = normalizeBrazilianPhone(rawPhone);
  if (!phone) {
    res.status(400).json({ error: 'Informe um telefone celular válido com DDD (ex: 11 99999-8888).' });
    return;
  }

  const rawName: string =
    typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
  const nameWords = rawName.split(' ').filter((w: string) => w.length >= 2);
  if (rawName.length < 5 || rawName.length > 100 || nameWords.length < 2) {
    res.status(400).json({ error: 'Informe nome e sobrenome completos do organizador.' });
    return;
  }

  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (passcode.length < 10 || passcode.length > 64) {
    res.status(400).json({ error: 'Defina uma senha de organizador com 10 a 64 caracteres.' });
    return;
  }

  const hash = hashPasscode(passcode);
  const claimed = await registerPrimaryOrganizer({ phone, name: rawName, passcodeHash: hash });
  if (!claimed) {
    res.status(409).json({ error: 'Organizador principal já foi cadastrado por outro acesso.' });
    return;
  }

  const token = signAdminToken(phone, hash);
  broadcastEvent('pool_updated', { reason: 'admin_bootstrapped' });
  res.json({ token });
});

app.post('/api/admin/login', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`admin-login:${clientIp}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitas tentativas de login. Aguarde ${rl.retryAfterSec}s.` });
    return;
  }

  const raw = await getPoolConfigRaw();
  if (!raw.admin_passcode_hash || !raw.admin_phone) {
    res.status(409).json({ error: 'Nenhum organizador cadastrado ainda. Conclua o cadastro inicial.' });
    return;
  }

  const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const phone = normalizeBrazilianPhone(rawPhone);
  if (!phone) {
    res.status(400).json({ error: 'Informe o telefone cadastrado com DDD.' });
    return;
  }

  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!passcode) {
    res.status(400).json({ error: 'Informe a senha do organizador.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const phoneMatches = timingSafeStringEqual(phone, raw.admin_phone);
  const passwordMatches =
    verifyPasscodeHash(passcode, raw.admin_passcode_hash) ||
    (Boolean(envPasscode) && timingSafeStringEqual(passcode, envPasscode!));

  if (!phoneMatches || !passwordMatches) {
    res.status(401).json({ error: 'Telefone ou senha do organizador incorretos.' });
    return;
  }

  const token = signAdminToken(raw.admin_phone, raw.admin_passcode_hash);
  res.json({ token });
});

app.post('/api/admin/password', requireAdmin, async (req, res) => {
  const clientIp = req.ip || 'unknown';
  const rl = checkRateLimit(`admin-password:${clientIp}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: `Muitas tentativas. Aguarde ${rl.retryAfterSec}s.` });
    return;
  }

  const currentPasscode = typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
  const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
  if (newPasscode.length < 10 || newPasscode.length > 64) {
    res.status(400).json({ error: 'A nova senha deve ter de 10 a 64 caracteres.' });
    return;
  }

  const raw = await getPoolConfigRaw();
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const currentMatches =
    (Boolean(raw.admin_passcode_hash) && verifyPasscodeHash(currentPasscode, raw.admin_passcode_hash!)) ||
    (Boolean(envPasscode) && timingSafeStringEqual(currentPasscode, envPasscode!));
  if (!currentMatches) {
    res.status(401).json({ error: 'Senha atual incorreta.' });
    return;
  }
  if (currentPasscode === newPasscode) {
    res.status(400).json({ error: 'A nova senha deve ser diferente da atual.' });
    return;
  }

  // New password: every other admin session ends; this device gets a fresh session
  const newHash = hashPasscode(newPasscode);
  await updateAdminPasscode(newHash);
  res.json({ updated: true, token: signAdminToken(raw.admin_phone ?? '', newHash) });
});

app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  const baseUrl = getBaseUrl(req);
  const raw = await getPoolConfigRaw();
  const poolId = await resolveAdminPoolId(req);
  res.json({
    selectedPoolId: poolId,
    defaultPoolId: await getDefaultPoolId(),
    pools: await listPoolsWithStats(),
    config: await getPoolConfigPublic(poolId),
    coverUrl: await getPoolCoverUrl(poolId),
    numberRanking: await getNumberRanking(poolId),
    organizer: raw.admin_name && raw.admin_phone ? { name: raw.admin_name, phone: raw.admin_phone } : null,
    participants: await listAllParticipantsAdmin(poolId),
    events: await listPaymentEvents(poolId, 25),
    summary: await getPoolSummaryData(poolId),
    webhookUrl: baseUrl ? `${baseUrl}/api/webhooks/mercadopago` : null,
    webhookSecretConfigured: Boolean(process.env.MERCADO_PAGO_WEBHOOK_SECRET?.trim()),
    sseMaxPerIp: await sseMaxPerIp(),
    chatSettings: await getChatSettings(poolId),
    chatConfigured: isChatConfigured(),
    chatQuestionsToday: await getGlobalChatCountToday(),
    photoSettings: await getPhotoSettings(poolId),
    photoUsage: await getPhotoUsage(),
  });
});

app.get('/api/admin/mercadopago/verify', requireAdmin, async (_req, res) => {
  const result = await verifyMercadoPagoCredentials();
  res.json(result);
});

app.post('/api/admin/mercadopago/sync-pending', requireAdmin, async (_req, res) => {
  if (!process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim()) {
    res.status(400).json({ error: 'Configure MERCADO_PAGO_ACCESS_TOKEN em Settings → Secrets primeiro.' });
    return;
  }

  const pendingRows = (await listAllParticipantsAdmin()).filter((p) => p.paymentStatus === 'pending');
  let checkedCount = 0;
  const confirmedPhones: string[] = [];

  for (const row of pendingRows) {
    const participant = await findParticipant(row.phone, row.poolId);
    if (!participant) continue;
    checkedCount += 1;
    try {
      const result = await verifyParticipantPaymentWithMercadoPago(participant, 'mercadopago_admin_sync');
      if (result.verified) {
        confirmedPhones.push(participant.phone);
      }
    } catch {
      // Continue syncing remaining participants even if one lookup fails
    }
  }

  res.json({
    checkedCount,
    confirmedCount: confirmedPhones.length,
    confirmedPhones,
  });
});

app.post('/api/admin/mercadopago/simulate-webhook', requireAdmin, async (req, res) => {
  if (process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim()) {
    res.status(403).json({
      error: 'Desativado: com MERCADO_PAGO_ACCESS_TOKEN configurado, apenas webhooks reais confirmam pagamentos.',
    });
    return;
  }

  const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const phone = normalizeBrazilianPhone(rawPhone) || rawPhone;
  if (!phone) {
    res.status(400).json({ error: 'Selecione um participante pendente para simular o webhook.' });
    return;
  }

  const participant = await findParticipant(phone, await resolveAdminPoolId(req));
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado neste bolão.' });
    return;
  }

  if (participant.paymentStatus === 'paid') {
    res.json({ participant, alreadyPaid: true });
    return;
  }

  const rawPayerName =
    typeof req.body?.payerName === 'string' ? req.body.payerName.trim().replace(/\s+/g, ' ') : '';
  const payerName =
    rawPayerName.length >= 2 && rawPayerName.length <= 100 ? rawPayerName : participant.fullName;

  const config = await getPoolConfigPublic(participant.poolId);
  const updated = await markParticipantPaid({
    phone: participant.phone,
    poolId: participant.poolId,
    mpPaymentId: participant.mpPaymentId || `SIM-WH-${Date.now()}`,
    mpPayerName: payerName,
    paidAt: new Date().toISOString(),
    amount: config.participationAmount,
    rawSource: 'sandbox_webhook_sim',
  });

  if (updated) {
    broadcastEvent('payment_confirmed', {});
    broadcastEvent('pool_updated', { reason: 'sandbox_webhook_sim' });
  }

  res.json({ participant: updated, alreadyPaid: false });
});

// --- Pools (bolões) ---
app.post('/api/admin/pools', requireAdmin, async (req, res) => {
  const parsed = parsePoolInput(req.body);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const poolId = await createPool(parsed.input);
  if (req.body?.makeDefault === true) await setDefaultPool(poolId);
  broadcastEvent('pool_updated', { reason: 'pool_created' });
  res.status(201).json({ poolId });
});

app.put('/api/admin/pools/default', requireAdmin, async (req, res) => {
  const poolId = Number(req.body?.poolId);
  if (!Number.isInteger(poolId) || !(await poolExists(poolId))) {
    res.status(400).json({ error: 'Selecione um bolão válido.' });
    return;
  }
  await setDefaultPool(poolId);
  res.json({ defaultPoolId: poolId });
});

// New random link code (e.g. the link leaked to the wrong group) or a custom one chosen by the admin
app.put('/api/admin/pools/:id/invite-code', requireAdmin, async (req, res) => {
  const poolId = Number(req.params.id);
  if (!Number.isInteger(poolId) || poolId <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const custom = typeof req.body?.code === 'string' && req.body.code.trim() ? req.body.code : undefined;
  const result = await setPoolInviteCode(poolId, custom);
  if (!result.ok) {
    res.status(400).json({ error: result.reason });
    return;
  }
  res.json({ inviteCode: result.code });
});

app.delete('/api/admin/pools/:id', requireAdmin, async (req, res) => {
  const poolId = Number(req.params.id);
  if (!Number.isInteger(poolId) || poolId <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const result = await deleteEmptyPool(poolId);
  if (!result.ok) {
    res.status(400).json({ error: result.reason });
    return;
  }
  res.json({ deleted: true });
});

// Settings of the pool selected in the admin area
app.patch('/api/admin/config', requireAdmin, async (req, res) => {
  const parsed = parsePoolInput(req.body);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const updated = await updatePoolConfig(await resolveAdminPoolId(req), parsed.input);
  broadcastEvent('pool_updated', { reason: 'config_updated' });
  res.json({ config: updated });
});

// Security setting (all pools): real-time connections allowed per internet connection
app.put('/api/admin/security', requireAdmin, async (req, res) => {
  const value = Number(req.body?.sseMaxPerIp);
  if (!Number.isInteger(value) || value < 5 || value > 100) {
    res.status(400).json({ error: 'Informe um número inteiro entre 5 e 100.' });
    return;
  }
  await setSseMaxPerIp(value);
  sseMaxPerIpCache = value;
  res.json({ sseMaxPerIp: value });
});

// Turns the participants' payment list (Pix tab) on or off for the selected pool
app.put('/api/admin/payment-roster', requireAdmin, async (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') {
    res.status(400).json({ error: 'Informe enabled (true/false).' });
    return;
  }
  const poolId = await resolveAdminPoolId(req);
  await setShowPaymentRoster(poolId, req.body.enabled);
  broadcastEvent('pool_updated', { reason: 'payment_roster_toggled' });
  res.json({ showPaymentRoster: req.body.enabled });
});

// Chat settings: questions per person and window (selected pool), open questions (selected pool), daily cap (all pools)
app.put('/api/admin/chat-settings', requireAdmin, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const inRange = (v: unknown, r: { min: number; max: number }) => Number.isInteger(Number(v)) && Number(v) >= r.min && Number(v) <= r.max;
  if (!inRange(body.maxQuestions, CHAT_LIMITS.maxQuestions)) {
    res.status(400).json({ error: `Perguntas por pessoa: de ${CHAT_LIMITS.maxQuestions.min} a ${CHAT_LIMITS.maxQuestions.max}.` });
    return;
  }
  if (!inRange(body.windowHours, CHAT_LIMITS.windowHours)) {
    res.status(400).json({ error: `Período: de ${CHAT_LIMITS.windowHours.min} a ${CHAT_LIMITS.windowHours.max} horas.` });
    return;
  }
  if (!inRange(body.dailyCap, CHAT_LIMITS.dailyCap)) {
    res.status(400).json({ error: `Limite diário do app: de ${CHAT_LIMITS.dailyCap.min} a ${CHAT_LIMITS.dailyCap.max} perguntas.` });
    return;
  }
  if (typeof body.openQuestions !== 'boolean') {
    res.status(400).json({ error: 'Informe se as perguntas livres estão ligadas (true/false).' });
    return;
  }
  const settings = {
    maxQuestions: Number(body.maxQuestions),
    windowHours: Number(body.windowHours),
    dailyCap: Number(body.dailyCap),
    openQuestions: body.openQuestions,
  };
  await setChatSettings(await resolveAdminPoolId(req), settings);
  res.json({ chatSettings: settings });
});

// Photo settings: on/off, wall on/off and photos per person (selected pool); total cap (all pools)
app.put('/api/admin/photo-settings', requireAdmin, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const inRange = (v: unknown, r: { min: number; max: number }) => Number.isInteger(Number(v)) && Number(v) >= r.min && Number(v) <= r.max;
  if (typeof body.enabled !== 'boolean' || typeof body.wallEnabled !== 'boolean') {
    res.status(400).json({ error: 'Informe se as fotos e o mural estão ligados (true/false).' });
    return;
  }
  if (!inRange(body.maxPerPerson, PHOTO_LIMITS.maxPerPerson)) {
    res.status(400).json({ error: `Fotos por pessoa: de ${PHOTO_LIMITS.maxPerPerson.min} a ${PHOTO_LIMITS.maxPerPerson.max}.` });
    return;
  }
  if (!inRange(body.totalCap, PHOTO_LIMITS.totalCap)) {
    res.status(400).json({ error: `Limite total do app: de ${PHOTO_LIMITS.totalCap.min} a ${PHOTO_LIMITS.totalCap.max} fotos.` });
    return;
  }
  const settings = {
    enabled: body.enabled,
    wallEnabled: body.wallEnabled,
    maxPerPerson: Number(body.maxPerPerson),
    totalCap: Number(body.totalCap),
  };
  await setPhotoSettings(await resolveAdminPoolId(req), settings);
  broadcastEvent('pool_updated', { reason: 'photo_settings' });
  res.json({ photoSettings: settings });
});

// Photos of one participant of the selected pool (admin: view and remove improper ones)
app.get('/api/admin/participants/:phone/photos', requireAdmin, async (req, res) => {
  const phone = normalizeBrazilianPhone(String(req.params.phone || ''));
  if (!phone) {
    res.status(400).json({ error: 'Celular inválido.' });
    return;
  }
  res.json({ photos: await listParticipantPhotos(phone, await resolveAdminPoolId(req)) });
});

app.get('/api/admin/photos/:id/:kind', requireAdmin, async (req, res) => {
  const id = parsePhotoId(req.params.id);
  const kind = parsePhotoKind(req.params.kind);
  const photo = id ? await findPhoto(id) : null;
  if (!photo || !kind || photo.poolId !== (await resolveAdminPoolId(req))) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  sendPhotoImage(res, await getPhotoImage(photo.id, kind));
});

app.delete('/api/admin/photos/:id', requireAdmin, async (req, res) => {
  const id = parsePhotoId(req.params.id);
  const removed = id ? await deleteParticipantPhoto(id, { poolId: await resolveAdminPoolId(req) }) : false;
  if (!removed) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  res.json({ removed: true });
});

// Publishes (or refreshes) the ranking of the most suggested numbers of the selected pool to its paid participants
app.post('/api/admin/number-ranking', requireAdmin, async (req, res) => {
  const ranking = await publishNumberRanking(await resolveAdminPoolId(req));
  broadcastEvent('pool_updated', { reason: 'number_ranking_published' });
  res.json({ numberRanking: ranking });
});

app.delete('/api/admin/number-ranking', requireAdmin, async (req, res) => {
  await clearNumberRanking(await resolveAdminPoolId(req));
  broadcastEvent('pool_updated', { reason: 'number_ranking_hidden' });
  res.json({ numberRanking: null });
});

// Cover image of the selected pool (shown on its link page)
app.put('/api/admin/pool-cover', requireAdmin, async (req, res) => {
  let imageData: string;
  try {
    imageData = validateCoverImageDataUrl(req.body?.imageData);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Imagem inválida.' });
    return;
  }
  const poolId = await resolveAdminPoolId(req);
  await setPoolCover(poolId, imageData);
  res.json({ coverUrl: await getPoolCoverUrl(poolId) });
});

app.delete('/api/admin/pool-cover', requireAdmin, async (req, res) => {
  await setPoolCover(await resolveAdminPoolId(req), null);
  res.json({ coverUrl: null });
});

app.put('/api/admin/drawn-numbers', requireAdmin, async (req, res) => {
  const rawNumbers = req.body?.numbers;
  if (!Array.isArray(rawNumbers)) {
    res.status(400).json({ error: 'Informe a lista de dezenas sorteadas.' });
    return;
  }

  const unique = [...new Set(rawNumbers.map((n) => Number(n)))];
  if (unique.length > 6 || !unique.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)) {
    res.status(400).json({ error: 'Informe até 6 dezenas válidas entre 01 e 60.' });
    return;
  }

  await updateDrawnNumbers(unique);
  broadcastEvent('pool_updated', { reason: 'drawn_numbers_updated' });
  res.json({ config: await getPoolConfigPublic(await resolveAdminPoolId(req)) });
});

// Admin adds someone manually (phone + full name) to the selected pool, optionally already paid outside Pix
app.post('/api/admin/participants', requireAdmin, async (req, res) => {
  const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const phone = normalizeBrazilianPhone(rawPhone);
  if (!phone) {
    res.status(400).json({ error: 'Telefone inválido. Informe DDD + número (ex: 11 99999-8888).' });
    return;
  }
  if (await rejectsNewPhone(phone)) {
    res.status(400).json({ error: MOBILE_FORMAT_ERROR });
    return;
  }
  const cleanName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().replace(/\s+/g, ' ') : '';
  const nameWords = cleanName.split(' ').filter((w: string) => w.length >= 2);
  if (cleanName.length < 5 || cleanName.length > 100 || nameWords.length < 2) {
    res.status(400).json({ error: 'Informe nome e sobrenome do participante.' });
    return;
  }

  // The same phone may take part in other pools; only a duplicate inside this pool is refused
  const poolId = await resolveAdminPoolId(req);
  const existing = await findParticipant(phone, poolId);
  if (existing) {
    res.status(409).json({ error: `Este telefone já está neste bolão (${existing.fullName}).` });
    return;
  }

  let participant = await createParticipant(phone, cleanName, poolId);
  if (req.body?.alreadyPaid === true) {
    const config = await getPoolConfigPublic(poolId);
    participant =
      (await markParticipantPaid({
        phone,
        poolId,
        mpPaymentId: `MANUAL-${Date.now()}`,
        mpPayerName: null,
        paidAt: new Date().toISOString(),
        amount: config.participationAmount,
        rawSource: 'admin_manual_payment',
      })) ?? participant;
  }
  broadcastEvent('pool_updated', { reason: 'participant_added_by_admin' });
  res.status(201).json({ participant });
});

// Admin marks a participant as paid when the money was received outside Pix (cash, transfer, etc.)
app.post('/api/admin/participants/:phone/mark-paid', requireAdmin, async (req, res) => {
  const phone = normalizeBrazilianPhone(String(req.params.phone || '')) || String(req.params.phone || '');
  const poolId = await resolveAdminPoolId(req);
  const participant = await findParticipant(phone, poolId);
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado neste bolão.' });
    return;
  }
  if (participant.paymentStatus === 'paid') {
    res.json({ participant, alreadyPaid: true });
    return;
  }
  const config = await getPoolConfigPublic(poolId);
  const updated = await markParticipantPaid({
    phone,
    poolId,
    mpPaymentId: `MANUAL-${Date.now()}`,
    mpPayerName: null,
    paidAt: new Date().toISOString(),
    amount: config.participationAmount,
    rawSource: 'admin_manual_payment',
  });
  broadcastEvent('payment_confirmed', { phone });
  broadcastEvent('pool_updated', { reason: 'admin_manual_payment' });
  res.json({ participant: updated, alreadyPaid: false });
});

// Admin moves a participant (e.g. registered through the wrong link) to another pool
app.post('/api/admin/participants/:phone/move', requireAdmin, async (req, res) => {
  const phone = normalizeBrazilianPhone(String(req.params.phone || '')) || String(req.params.phone || '');
  const targetPoolId = Number(req.body?.targetPoolId);
  const participant = await findParticipant(phone, await resolveAdminPoolId(req));
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado neste bolão.' });
    return;
  }
  if (!Number.isInteger(targetPoolId) || !(await poolExists(targetPoolId)) || targetPoolId === participant.poolId) {
    res.status(400).json({ error: 'Selecione outro bolão de destino.' });
    return;
  }
  if (await findParticipant(phone, targetPoolId)) {
    res.status(409).json({ error: 'Este telefone já participa do bolão de destino. Remova um dos cadastros em vez de mover.' });
    return;
  }
  await moveParticipantToPool(phone, participant.poolId, targetPoolId);
  broadcastEvent('pool_updated', { reason: 'participant_moved' });
  res.json({ moved: true });
});

// Admin removes a participant of the selected pool, paid or not (any refund is handled outside the app)
app.delete('/api/admin/participants/:phone', requireAdmin, async (req, res) => {
  const phone = normalizeBrazilianPhone(String(req.params.phone || '')) || String(req.params.phone || '');
  const removed = await deleteParticipantFromPool(await resolveAdminPoolId(req), phone);
  if (!removed) {
    res.status(404).json({ error: 'Participante não encontrado neste bolão.' });
    return;
  }
  broadcastEvent('pool_updated', { reason: 'participant_removed' });
  res.json({ removed: true });
});

// Profile photo of one participant of the selected pool (admin only, never cached, never in exports)
app.get('/api/admin/participants/:phone/photo', requireAdmin, async (req, res) => {
  const phone = normalizeBrazilianPhone(String(req.params.phone || ''));
  const dataUrl = phone ? await getParticipantPhoto(phone, await resolveAdminPoolId(req)) : null;
  const match = dataUrl ? /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl) : null;
  if (!match) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Cache-Control', 'no-store, private');
  res.send(Buffer.from(match[2], 'base64'));
});

// Admin-only sandbox payment test confirmation (disabled whenever real Mercado Pago token is active)
app.post('/api/admin/participants/:phone/sandbox-confirm', requireAdmin, async (req, res) => {
  if (process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim()) {
    res.status(403).json({ error: 'Desativado: pagamentos devem ser confirmados pelo webhook do Mercado Pago.' });
    return;
  }

  const phone = normalizeBrazilianPhone(String(req.params.phone || '')) || String(req.params.phone || '');
  const participant = await findParticipant(phone, await resolveAdminPoolId(req));
  if (!participant) {
    res.status(404).json({ error: 'Participante não encontrado neste bolão.' });
    return;
  }

  const config = await getPoolConfigPublic(participant.poolId);
  const updated = await markParticipantPaid({
    phone: participant.phone,
    poolId: participant.poolId,
    mpPaymentId: participant.mpPaymentId || `ADM-TEST-${Date.now()}`,
    mpPayerName: participant.fullName,
    paidAt: new Date().toISOString(),
    amount: config.participationAmount,
    rawSource: 'admin_sandbox_test',
  });

  broadcastEvent('payment_confirmed', { phone: participant.phone });
  broadcastEvent('pool_updated', { reason: 'admin_sandbox_confirm' });
  res.json({ participant: updated });
});

app.post('/api/admin/games/generate-desdobramento', requireAdmin, async (req, res) => {
  const poolId = await resolveAdminPoolId(req);
  const summary = await getPoolSummaryData(poolId);
  const targetGames = Math.max(1, summary.kpis.estimatedGamesCount);
  const created = await generateDesdobramentoGames(poolId, targetGames, summary.config.betStrategySize);
  broadcastEvent('pool_updated', { reason: 'games_generated' });
  res.json({ created });
});

app.post('/api/admin/games', requireAdmin, async (req, res) => {
  try {
    const rawNumbers = req.body?.numbers;
    const ticketCode = typeof req.body?.ticketCode === 'string' ? req.body.ticketCode.trim().slice(0, 60) || null : null;
    const receiptImageData = validateReceiptDataUrl(req.body?.receiptImageData);

    if (!Array.isArray(rawNumbers)) {
      res.status(400).json({ error: 'Informe as dezenas do bilhete.' });
      return;
    }
    const unique = [...new Set(rawNumbers.map((n) => Number(n)))];
    if (unique.length < 6 || unique.length > 15 || !unique.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)) {
      res.status(400).json({ error: 'Um bilhete oficial deve conter de 6 a 15 dezenas válidas (01 a 60).' });
      return;
    }

    const game = await createOfficialGame(await resolveAdminPoolId(req), {
      numbers: unique,
      ticketCode,
      receiptImageData,
      source: 'manual',
      status: 'registered',
    });

    broadcastEvent('pool_updated', { reason: 'game_registered' });
    res.status(201).json({ game });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao registrar bilhete.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/admin/games/recognize-photo', requireAdmin, async (req, res) => {
  try {
    const clientIp = req.ip || 'unknown';
    const rl = checkRateLimit(`admin-ocr:${clientIp}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Limite temporário de leitura atingido. Aguarde ${rl.retryAfterSec}s.` });
      return;
    }

    const validatedImage = validateReceiptDataUrl(req.body?.imageData);
    if (!validatedImage) {
      res.status(400).json({ error: 'Envie a foto do bilhete em formato JPG, PNG ou WebP.' });
      return;
    }

    const recognized = await extractLotteryGamesFromImage(validatedImage);
    res.json(recognized);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao reconhecer jogos na foto.';
    const status = message.includes('GEMINI_API_KEY') ? 503 : 422;
    res.status(status).json({ error: message });
  }
});

app.post('/api/admin/games/batch', requireAdmin, async (req, res) => {
  try {
    const rawGames = req.body?.games;
    if (!Array.isArray(rawGames) || rawGames.length === 0 || rawGames.length > 30) {
      res.status(400).json({ error: 'Envie entre 1 e 30 jogos válidos para publicar.' });
      return;
    }

    const sanitized: Array<{
      numbers: number[];
      ticketCode: string | null;
      receiptImageData: string | null;
    }> = [];

    for (let i = 0; i < rawGames.length; i += 1) {
      const item = rawGames[i] as {
        numbers?: unknown;
        ticketCode?: unknown;
        receiptImageData?: unknown;
      };
      if (!Array.isArray(item?.numbers)) {
        res.status(400).json({ error: `Dezenas inválidas no jogo #${i + 1}.` });
        return;
      }
      const unique = [...new Set(item.numbers.map((n) => Number(n)))];
      if (unique.length < 6 || unique.length > 15 || !unique.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)) {
        res.status(400).json({
          error: `O jogo #${i + 1} deve conter de 6 a 15 dezenas válidas entre 01 e 60.`,
        });
        return;
      }

      const ticketCode =
        typeof item.ticketCode === 'string' ? item.ticketCode.trim().slice(0, 60) || null : null;
      const receiptImageData =
        typeof item.receiptImageData === 'string' ? validateReceiptDataUrl(item.receiptImageData) : null;

      sanitized.push({
        numbers: unique,
        ticketCode,
        receiptImageData,
      });
    }

    const created = await createOfficialGamesBatch(await resolveAdminPoolId(req), sanitized);
    broadcastEvent('pool_updated', { reason: 'games_batch_registered' });
    res.status(201).json({ created });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao publicar jogos reconhecidos.';
    res.status(400).json({ error: message });
  }
});

app.patch('/api/admin/games/:id/register', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ticketCode = typeof req.body?.ticketCode === 'string' ? req.body.ticketCode.trim().slice(0, 60) || null : null;
    const receiptImageData = validateReceiptDataUrl(req.body?.receiptImageData);

    const updated = await markGameAsRegistered(await resolveAdminPoolId(req), id, ticketCode, receiptImageData);
    if (!updated) {
      res.status(404).json({ error: 'Jogo não encontrado.' });
      return;
    }
    broadcastEvent('pool_updated', { reason: 'game_registered' });
    res.json({ updated: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao atualizar bilhete.';
    res.status(400).json({ error: message });
  }
});

app.delete('/api/admin/games/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const deleted = await deleteOfficialGame(await resolveAdminPoolId(req), id);
  if (!deleted) {
    res.status(404).json({ error: 'Jogo não encontrado.' });
    return;
  }
  broadcastEvent('pool_updated', { reason: 'game_deleted' });
  res.json({ deleted: true });
});

async function startServer() {
  await initDb();
  console.log(`Banco de dados: ${databaseMode === 'turso' ? 'Turso (nuvem)' : 'arquivo local data/bolao.db'}`);

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // Oversized or malformed request bodies are the client's fault: answer 413/400 instead of a server error
    const bodyErrorType = (err as { type?: string } | null)?.type;
    if (bodyErrorType === 'entity.too.large') {
      if (!res.headersSent) res.status(413).json({ error: 'Envio grande demais.' });
      return;
    }
    if (bodyErrorType === 'entity.parse.failed') {
      if (!res.headersSent) res.status(400).json({ error: 'Dados enviados em formato inválido.' });
      return;
    }
    console.error('Erro inesperado:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Erro interno. Tente novamente em instantes.' });
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bolão da Virada server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
