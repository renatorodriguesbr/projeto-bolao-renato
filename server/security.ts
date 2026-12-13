import crypto from 'node:crypto';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

export function normalizeBrazilianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const stripped = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  if (stripped.length < 10 || stripped.length > 11) {
    return null;
  }
  const ddd = Number(stripped.slice(0, 2));
  if (ddd < 11 || ddd > 99) {
    return null;
  }
  return stripped;
}

/** Brazilian mobile format: DDD + 9 + 8 digits, i.e. (xx) 9xxxx-xxxx. */
export function isMobilePhoneFormat(phone: string): boolean {
  return /^\d{2}9\d{8}$/.test(phone);
}

export function formatPhoneMask(phone: string): string {
  if (phone.length === 11) {
    return `(${phone.slice(0, 2)}) ${phone.slice(2, 7)}-${phone.slice(7)}`;
  }
  if (phone.length === 10) {
    return `(${phone.slice(0, 2)}) ${phone.slice(2, 6)}-${phone.slice(6)}`;
  }
  return phone;
}

export function normalizeNameForComparison(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Participante';
  if (parts.length === 1) return parts[0];
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() ?? '';
  return `${first} ${lastInitial}.`;
}

export function maskPhoneHash(phone: string): string {
  return crypto.createHash('sha256').update(`mask:${phone}`).digest('hex').slice(0, 12);
}

export function namesLikelyMatch(registeredName: string, payerName: string | null | undefined): boolean {
  if (!payerName) return false;
  const a = normalizeNameForComparison(registeredName).split(' ').filter((w) => w.length > 1);
  const b = normalizeNameForComparison(payerName).split(' ').filter((w) => w.length > 1);
  if (a.length === 0 || b.length === 0) return false;
  const matches = a.filter((token) => b.includes(token));
  return matches.length >= Math.min(2, a.length);
}

interface TokenPayload {
  role: 'participant' | 'admin';
  sub: string;
  exp: number;
}

export function signSessionToken(role: 'participant' | 'admin', sub: string, ttlSeconds = 60 * 60 * 24 * 14): string {
  const payload: TokenPayload = {
    role,
    sub,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined, expectedRole: 'participant' | 'admin'): TokenPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (parsed.role !== expectedRole || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyMercadoPagoWebhookSignature(params: {
  xSignature: string | undefined;
  xRequestId: string | undefined;
  dataId: string;
  secret: string;
}): boolean {
  if (!params.xSignature) return false;
  const parts = params.xSignature.split(',');
  let ts = '';
  let v1 = '';
  for (const part of parts) {
    const [k, v] = part.split('=').map((s) => s.trim());
    if (k === 'ts') ts = v ?? '';
    if (k === 'v1') v1 = v ?? '';
  }
  if (!ts || !v1) return false;

  const manifest = `id:${params.dataId};request-id:${params.xRequestId ?? ''};ts:${ts};`;
  const computed = crypto.createHmac('sha256', params.secret).update(manifest).digest('hex');
  const computedBuf = Buffer.from(computed, 'hex');
  const v1Buf = Buffer.from(v1, 'hex');
  return computedBuf.length === v1Buf.length && crypto.timingSafeEqual(computedBuf, v1Buf);
}

/** Profile photos are resized on the phone (~256 px, 20-40 KB); anything above ~200 KB is refused. */
export function validateProfilePhotoDataUrl(dataUrl: unknown): string {
  if (typeof dataUrl !== 'string') throw new Error('Envie uma foto.');
  const trimmed = dataUrl.trim();
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new Error('Formato de imagem inválido. Envie JPG, PNG ou WebP.');
  }
  if (trimmed.length > 280_000) {
    throw new Error('Foto muito grande. Tente outra imagem.');
  }
  return trimmed;
}

/** "Meus sonhos" photos: enlarged up to 800 px (~100 KB) and 160 px thumbnail, both resized on the phone. */
export const DREAM_PHOTO_MAX_CHARS = 200_000; // ~150 KB of image
export const DREAM_THUMB_MAX_CHARS = 20_000; // ~15 KB of image

export function validateDreamImageDataUrl(dataUrl: unknown, kind: 'full' | 'thumb'): string {
  if (typeof dataUrl !== 'string') throw new Error('Envie uma foto.');
  const trimmed = dataUrl.trim();
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new Error('Formato de imagem inválido. Tente outra foto.');
  }
  if (trimmed.length > (kind === 'full' ? DREAM_PHOTO_MAX_CHARS : DREAM_THUMB_MAX_CHARS)) {
    throw new Error('Foto muito grande. Tente outra imagem.');
  }
  return trimmed;
}

/** Required comment of a photo: "O que eu faria se ganhasse?" (3 to 200 characters, single spaces). */
export function validateDreamCaption(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('Escreva o que você faria se ganhasse.');
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length < 3) throw new Error('Escreva o que você faria se ganhasse (pelo menos 3 letras).');
  if (text.length > 200) throw new Error('O comentário pode ter até 200 caracteres.');
  return text;
}

/** Pool cover: resized in the browser to ~1200x675 JPEG before upload (~100-200 KB). */
export function validateCoverImageDataUrl(dataUrl: unknown): string {
  if (typeof dataUrl !== 'string') throw new Error('Envie uma imagem.');
  const trimmed = dataUrl.trim();
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new Error('Formato de imagem inválido. Envie JPG, PNG ou WebP.');
  }
  if (trimmed.length > 700_000) {
    throw new Error('Imagem muito grande. Tente outra imagem.');
  }
  return trimmed;
}

export function validateReceiptDataUrl(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  const trimmed = dataUrl.trim();
  const allowedPrefix = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  if (!allowedPrefix.test(trimmed)) {
    throw new Error('Formato de imagem inválido. Envie apenas JPG, PNG ou WebP.');
  }
  if (trimmed.length > 2_800_000) {
    throw new Error('Imagem muito grande. Limite máximo de 2 MB.');
  }
  return trimmed;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Keep memory bounded: drop expired counters once the map grows large
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k);
  }
  const existing = rateBuckets.get(key);

  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}
