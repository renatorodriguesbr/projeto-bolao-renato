import { createClient, type Client, type InArgs, type Transaction } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminParticipantRow,
  NumberFrequencyItem,
  NumberRanking,
  OfficialGame,
  ParticipantPrivate,
  ParticipantPublic,
  PaymentRoster,
  PaymentRosterEntry,
  PaymentStatus,
  PaymentEventRow,
  PixMode,
  PoolConfig,
  PoolListItem,
} from '../src/types/bolao.ts';
import { formatDisplayName, maskPhoneHash, namesLikelyMatch } from './security.ts';

// Database: Turso (libSQL) when TURSO_DATABASE_URL is set, otherwise the local SQLite file data/bolao.db.
function createDbClient(): { client: Client; mode: 'turso' | 'local' } {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    return {
      client: createClient({ url: tursoUrl, authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined }),
      mode: 'turso',
    };
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const filePath = path.join(dataDir, 'bolao.db').replace(/\\/g, '/');
  return { client: createClient({ url: `file:${filePath}` }), mode: 'local' };
}

const { client: db, mode: dbMode } = createDbClient();
export const databaseMode = dbMode;

type Executor = Pick<Client, 'execute'> | Pick<Transaction, 'execute'>;

async function all<T>(sql: string, args: InArgs = [], exec: Executor = db): Promise<T[]> {
  const rs = await exec.execute({ sql, args });
  return rs.rows as unknown as T[];
}

async function get<T>(sql: string, args: InArgs = [], exec: Executor = db): Promise<T | undefined> {
  const rows = await all<T>(sql, args, exec);
  return rows[0];
}

async function run(sql: string, args: InArgs = [], exec: Executor = db) {
  const rs = await exec.execute({ sql, args });
  return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid };
}

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS pool_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    title TEXT NOT NULL,
    edition_year INTEGER NOT NULL,
    quota_amount REAL NOT NULL,
    target_quotas INTEGER NOT NULL,
    deadline_iso TEXT NOT NULL,
    bet_strategy_size INTEGER NOT NULL,
    rules_summary TEXT NOT NULL,
    drawn_numbers_json TEXT NOT NULL DEFAULT '[]',
    drawn_updated_at TEXT,
    admin_phone TEXT,
    admin_name TEXT,
    admin_passcode_hash TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS participants (
    phone TEXT NOT NULL,
    pool_id INTEGER NOT NULL,
    full_name TEXT NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'pending',
    paid_at TEXT,
    mp_payment_id TEXT,
    mp_payer_name TEXT,
    payer_name_match INTEGER NOT NULL DEFAULT 0,
    pix_qr_code TEXT,
    pix_qr_code_base64 TEXT,
    pix_expires_at TEXT,
    pix_mode TEXT,
    numbers_json TEXT NOT NULL DEFAULT '[]',
    numbers_status TEXT NOT NULL DEFAULT 'not_submitted',
    numbers_submitted_at TEXT,
    created_at TEXT NOT NULL,
    pix_fingerprint TEXT,
    photo_data TEXT,
    PRIMARY KEY (phone, pool_id)
  )`,
  `CREATE TABLE IF NOT EXISTS official_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numbers_json TEXT NOT NULL,
    dezenas_count INTEGER NOT NULL,
    ticket_code TEXT,
    receipt_image_data TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    status TEXT NOT NULL DEFAULT 'registered',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pools (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    edition_year INTEGER NOT NULL,
    quota_amount REAL NOT NULL,
    deadline_iso TEXT NOT NULL,
    bet_strategy_size INTEGER NOT NULL,
    rules_summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  // Cover image of each pool's link page (kept apart so pool queries never load the image)
  `CREATE TABLE IF NOT EXISTS pool_covers (
    pool_id INTEGER PRIMARY KEY,
    image_data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  // Published ranking of the most suggested numbers per pool (snapshot taken when the admin clicks)
  `CREATE TABLE IF NOT EXISTS pool_number_rankings (
    pool_id INTEGER PRIMARY KEY,
    ranking_json TEXT NOT NULL,
    based_on_participants INTEGER NOT NULL,
    published_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS payment_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mp_payment_id TEXT NOT NULL,
    external_reference TEXT NOT NULL,
    status TEXT NOT NULL,
    amount REAL NOT NULL,
    raw_source TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

let initPromise: Promise<void> | null = null;

/** Creates tables, applies column migrations and seeds the default config. Must finish before serving requests. */
export function initDb(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      if (dbMode === 'local') {
        await db.execute('PRAGMA journal_mode = WAL');
      }
      await db.batch(SCHEMA_STATEMENTS, 'write');

      // Safe migration for existing databases lacking newer columns
      const poolCols = await all<{ name: string }>('PRAGMA table_info(pool_config)');
      const has = (name: string) => poolCols.some((c) => c.name === name);
      if (!has('drawn_numbers_json')) {
        await db.execute("ALTER TABLE pool_config ADD COLUMN drawn_numbers_json TEXT NOT NULL DEFAULT '[]'");
      }
      if (!has('drawn_updated_at')) await db.execute('ALTER TABLE pool_config ADD COLUMN drawn_updated_at TEXT');
      if (!has('admin_phone')) await db.execute('ALTER TABLE pool_config ADD COLUMN admin_phone TEXT');
      if (!has('admin_name')) await db.execute('ALTER TABLE pool_config ADD COLUMN admin_name TEXT');

      const participantCols = await all<{ name: string }>('PRAGMA table_info(participants)');
      if (!participantCols.some((c) => c.name === 'pix_fingerprint')) {
        await db.execute('ALTER TABLE participants ADD COLUMN pix_fingerprint TEXT');
      }
      if (!participantCols.some((c) => c.name === 'photo_data')) {
        await db.execute('ALTER TABLE participants ADD COLUMN photo_data TEXT');
      }
      // Multi-pool support: every participant, game and payment event belongs to one pool
      if (!participantCols.some((c) => c.name === 'pool_id')) {
        await db.execute('ALTER TABLE participants ADD COLUMN pool_id INTEGER');
      }
      const gameCols = await all<{ name: string }>('PRAGMA table_info(official_games)');
      if (!gameCols.some((c) => c.name === 'pool_id')) {
        await db.execute('ALTER TABLE official_games ADD COLUMN pool_id INTEGER');
      }
      const eventCols = await all<{ name: string }>('PRAGMA table_info(payment_events)');
      if (!eventCols.some((c) => c.name === 'pool_id')) {
        await db.execute('ALTER TABLE payment_events ADD COLUMN pool_id INTEGER');
      }
      if (!has('default_pool_id')) await db.execute('ALTER TABLE pool_config ADD COLUMN default_pool_id INTEGER');
      // Security setting: max real-time connections per internet connection (new column, default 10)
      if (!has('sse_max_per_ip')) {
        await db.execute('ALTER TABLE pool_config ADD COLUMN sse_max_per_ip INTEGER NOT NULL DEFAULT 10');
      }
      // Chat cost control (all pools): daily cap of questions for the whole app + today's counter (new columns)
      if (!has('chat_daily_cap')) {
        await db.execute('ALTER TABLE pool_config ADD COLUMN chat_daily_cap INTEGER NOT NULL DEFAULT 1000');
      }
      if (!has('chat_day')) await db.execute('ALTER TABLE pool_config ADD COLUMN chat_day TEXT');
      if (!has('chat_day_count')) {
        await db.execute('ALTER TABLE pool_config ADD COLUMN chat_day_count INTEGER NOT NULL DEFAULT 0');
      }

      const existingConfig = await get('SELECT id FROM pool_config WHERE id = 1');
      if (!existingConfig) {
        await run(
          `INSERT INTO pool_config (
            id, title, edition_year, quota_amount, target_quotas, deadline_iso,
            bet_strategy_size, rules_summary, admin_passcode_hash, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
          [
            1,
            'Bolão Mega da Virada 2026',
            2026,
            50,
            50,
            '2026-12-30T18:00:00-03:00',
            7,
            'Escolha até 8 dezenas da sorte e efetue o Pix da sua participação até 30/12 às 18h00. Seus números entram nos jogos coletivos automaticamente assim que o Mercado Pago confirmar o pagamento. Participações não pagas até o corte são liberadas.',
            new Date().toISOString(),
          ]
        );
      }

      // First run with multi-pool: the single existing pool becomes pool #1 (the default) and keeps all its data
      const poolCount = await get<{ total: number }>('SELECT COUNT(*) AS total FROM pools');
      if (Number(poolCount?.total ?? 0) === 0) {
        const now = new Date().toISOString();
        await db.batch(
          [
            {
              sql: `INSERT INTO pools (id, title, edition_year, quota_amount, deadline_iso, bet_strategy_size, rules_summary, created_at, updated_at)
                    SELECT 1, title, edition_year, quota_amount, deadline_iso, bet_strategy_size, rules_summary, ?, updated_at
                    FROM pool_config WHERE id = 1`,
              args: [now],
            },
            'UPDATE pool_config SET default_pool_id = 1 WHERE id = 1',
          ],
          'write'
        );
      }
      await db.batch(
        [
          'UPDATE participants SET pool_id = (SELECT default_pool_id FROM pool_config WHERE id = 1) WHERE pool_id IS NULL',
          'UPDATE official_games SET pool_id = (SELECT default_pool_id FROM pool_config WHERE id = 1) WHERE pool_id IS NULL',
          `UPDATE payment_events SET pool_id = (
             SELECT p.pool_id FROM participants p WHERE p.phone = payment_events.external_reference
           ) WHERE pool_id IS NULL`,
        ],
        'write'
      );

      // Invite links: each pool has its own code (?b=<code>); existing pools get one automatically
      const poolTableCols = await all<{ name: string }>('PRAGMA table_info(pools)');
      if (!poolTableCols.some((c) => c.name === 'invite_code')) {
        await db.execute('ALTER TABLE pools ADD COLUMN invite_code TEXT');
      }
      await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_pools_invite_code ON pools(invite_code)');
      // Per pool: show the "who paid / who didn't" list in the participant's Pix tab (on by default)
      if (!poolTableCols.some((c) => c.name === 'show_payment_roster')) {
        await db.execute('ALTER TABLE pools ADD COLUMN show_payment_roster INTEGER NOT NULL DEFAULT 1');
      }
      // Per pool chat settings: questions allowed per person in a time window, and open (any subject) questions
      if (!poolTableCols.some((c) => c.name === 'chat_max_questions')) {
        await db.execute('ALTER TABLE pools ADD COLUMN chat_max_questions INTEGER NOT NULL DEFAULT 50');
      }
      if (!poolTableCols.some((c) => c.name === 'chat_window_hours')) {
        await db.execute('ALTER TABLE pools ADD COLUMN chat_window_hours INTEGER NOT NULL DEFAULT 12');
      }
      if (!poolTableCols.some((c) => c.name === 'chat_open_questions')) {
        await db.execute('ALTER TABLE pools ADD COLUMN chat_open_questions INTEGER NOT NULL DEFAULT 0');
      }
      const withoutCode = await all<{ id: number; title: string }>('SELECT id, title FROM pools WHERE invite_code IS NULL');
      for (const pool of withoutCode) {
        await run('UPDATE pools SET invite_code = ? WHERE id = ? AND invite_code IS NULL', [
          await generateUniqueInviteCode(pool.title),
          pool.id,
        ]);
      }

      // Same phone in several pools: participants key becomes (phone, pool_id). One atomic table rebuild, data kept.
      const keyCols = await all<{ name: string; pk: number }>('PRAGMA table_info(participants)');
      const poolIsKey = keyCols.some((c) => c.name === 'pool_id' && Number(c.pk) > 0);
      if (!poolIsKey) {
        const cols =
          'phone, pool_id, full_name, payment_status, paid_at, mp_payment_id, mp_payer_name, payer_name_match, ' +
          'pix_qr_code, pix_qr_code_base64, pix_expires_at, pix_mode, numbers_json, numbers_status, ' +
          'numbers_submitted_at, created_at, pix_fingerprint, photo_data';
        await db.batch(
          [
            `CREATE TABLE participants_v2 (
              phone TEXT NOT NULL,
              pool_id INTEGER NOT NULL,
              full_name TEXT NOT NULL,
              payment_status TEXT NOT NULL DEFAULT 'pending',
              paid_at TEXT,
              mp_payment_id TEXT,
              mp_payer_name TEXT,
              payer_name_match INTEGER NOT NULL DEFAULT 0,
              pix_qr_code TEXT,
              pix_qr_code_base64 TEXT,
              pix_expires_at TEXT,
              pix_mode TEXT,
              numbers_json TEXT NOT NULL DEFAULT '[]',
              numbers_status TEXT NOT NULL DEFAULT 'not_submitted',
              numbers_submitted_at TEXT,
              created_at TEXT NOT NULL,
              pix_fingerprint TEXT,
              photo_data TEXT,
              PRIMARY KEY (phone, pool_id)
            )`,
            `INSERT INTO participants_v2 (${cols})
             SELECT ${cols.replace('pool_id', 'COALESCE(pool_id, 1)')} FROM participants`,
            'DROP TABLE participants',
            'ALTER TABLE participants_v2 RENAME TO participants',
          ],
          'write'
        );
      }
      await db.execute('CREATE INDEX IF NOT EXISTS idx_participants_mp_payment ON participants(mp_payment_id)');

      // How many times the participant changed their numbers after the first submission.
      // New column only: existing rows start at 0 and no existing value is touched.
      const participantColsNow = await all<{ name: string }>('PRAGMA table_info(participants)');
      if (!participantColsNow.some((c) => c.name === 'numbers_edit_count')) {
        await db.execute('ALTER TABLE participants ADD COLUMN numbers_edit_count INTEGER NOT NULL DEFAULT 0');
      }
      // Chat usage per participant: only how many questions and when the last one was (never the content)
      if (!participantColsNow.some((c) => c.name === 'chat_questions_count')) {
        await db.execute('ALTER TABLE participants ADD COLUMN chat_questions_count INTEGER NOT NULL DEFAULT 0');
      }
      if (!participantColsNow.some((c) => c.name === 'chat_last_at')) {
        await db.execute('ALTER TABLE participants ADD COLUMN chat_last_at TEXT');
      }
      // Current limit window of the chat (survives server restarts, unlike an in-memory counter)
      if (!participantColsNow.some((c) => c.name === 'chat_window_start')) {
        await db.execute('ALTER TABLE participants ADD COLUMN chat_window_start TEXT');
      }
      if (!participantColsNow.some((c) => c.name === 'chat_window_count')) {
        await db.execute('ALTER TABLE participants ADD COLUMN chat_window_count INTEGER NOT NULL DEFAULT 0');
      }
      // Paid with a Pix generated in the pool they were moved from (pool id; null = normal payment)
      if (!participantColsNow.some((c) => c.name === 'paid_with_pix_from_pool')) {
        await db.execute('ALTER TABLE participants ADD COLUMN paid_with_pix_from_pool INTEGER');
      }
      // History of participants moved between pools by the admin (new table, nothing existing is changed)
      await db.execute(`CREATE TABLE IF NOT EXISTS participant_pool_moves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone TEXT NOT NULL,
        from_pool_id INTEGER NOT NULL,
        to_pool_id INTEGER NOT NULL,
        had_pending_pix INTEGER NOT NULL DEFAULT 0,
        moved_at TEXT NOT NULL
      )`);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_pool_moves_phone ON participant_pool_moves(phone)');
      // "O que eu faria se ganhasse?" photos (new table; images already resized on the phone)
      await db.execute(`CREATE TABLE IF NOT EXISTS participant_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone TEXT NOT NULL,
        pool_id INTEGER NOT NULL,
        caption TEXT NOT NULL,
        thumb_data TEXT NOT NULL,
        image_data TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_participant_photos_owner ON participant_photos(pool_id, phone)');
      // Photo settings: per pool (on/off, wall on/off, photos per person) and for the whole app (total cap)
      const poolColsPhotos = await all<{ name: string }>('PRAGMA table_info(pools)');
      const hasPoolCol = (name: string) => poolColsPhotos.some((c) => c.name === name);
      if (!hasPoolCol('photos_enabled')) {
        await db.execute('ALTER TABLE pools ADD COLUMN photos_enabled INTEGER NOT NULL DEFAULT 1');
      }
      if (!hasPoolCol('photos_wall_enabled')) {
        await db.execute('ALTER TABLE pools ADD COLUMN photos_wall_enabled INTEGER NOT NULL DEFAULT 0');
      }
      if (!hasPoolCol('photos_max_per_person')) {
        await db.execute('ALTER TABLE pools ADD COLUMN photos_max_per_person INTEGER NOT NULL DEFAULT 10');
      }
      const configColsPhotos = await all<{ name: string }>('PRAGMA table_info(pool_config)');
      if (!configColsPhotos.some((c) => c.name === 'photos_total_cap')) {
        await db.execute('ALTER TABLE pool_config ADD COLUMN photos_total_cap INTEGER NOT NULL DEFAULT 1000');
      }
    })();
  }
  return initPromise;
}

interface RawPoolConfigRow {
  id: number;
  title: string;
  edition_year: number;
  quota_amount: number;
  target_quotas: number;
  deadline_iso: string;
  bet_strategy_size: number;
  rules_summary: string;
  drawn_numbers_json: string;
  drawn_updated_at: string | null;
  admin_phone: string | null;
  admin_name: string | null;
  admin_passcode_hash: string | null;
  updated_at: string;
}

interface RawParticipantRow {
  phone: string;
  full_name: string;
  payment_status: 'pending' | 'paid';
  paid_at: string | null;
  mp_payment_id: string | null;
  mp_payer_name: string | null;
  payer_name_match: number;
  pix_qr_code: string | null;
  pix_qr_code_base64: string | null;
  pix_expires_at: string | null;
  pix_mode: PixMode | null;
  numbers_json: string;
  numbers_status: 'not_submitted' | 'submitted';
  numbers_submitted_at: string | null;
  numbers_edit_count?: number | null;
  chat_questions_count?: number | null;
  chat_last_at?: string | null;
  paid_with_pix_from_pool?: number | null;
  created_at: string;
  pool_id: number | null;
  has_photo?: number;
}

// Every participant column except the photo itself (only a has_photo flag), so frequent lookups stay light
const PARTICIPANT_COLUMNS = `phone, full_name, payment_status, paid_at, mp_payment_id, mp_payer_name, payer_name_match,
  pix_qr_code, pix_qr_code_base64, pix_expires_at, pix_mode, numbers_json, numbers_status, numbers_submitted_at,
  numbers_edit_count, chat_questions_count, chat_last_at, paid_with_pix_from_pool, created_at, pool_id, (photo_data IS NOT NULL) AS has_photo`;

interface RawGameRow {
  id: number;
  numbers_json: string;
  dezenas_count: number;
  ticket_code: string | null;
  receipt_image_data: string | null;
  source: 'desdobramento' | 'manual';
  status: 'draft' | 'registered';
  created_at: string;
}

interface RawEventRow {
  id: number;
  mp_payment_id: string;
  external_reference: string;
  status: string;
  amount: number;
  raw_source: string;
  created_at: string;
}

export function getUnitBetCost(dezenasCount: number): number {
  const table: Record<number, number> = {
    6: 5,
    7: 35,
    8: 140,
    9: 420,
    10: 1050,
  };
  return table[dezenasCount] ?? 35;
}

function parseNumbersJson(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 60).sort((a, b) => a - b);
    }
    return [];
  } catch {
    return [];
  }
}

function mapGame(row: RawGameRow): OfficialGame {
  return {
    id: Number(row.id),
    numbers: parseNumbersJson(row.numbers_json),
    dezenasCount: Number(row.dezenas_count),
    ticketCode: row.ticket_code,
    receiptImageData: row.receipt_image_data,
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function getPoolConfigRaw(): Promise<RawPoolConfigRow> {
  return (await get<RawPoolConfigRow>('SELECT * FROM pool_config WHERE id = 1'))!;
}

/** Link code: readable base (from the pool title) plus a random suffix so other pools' links can't be guessed. */
function slugifyForCode(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)
      .replace(/-+$/g, '') || 'bolao'
  );
}

async function generateUniqueInviteCode(base: string): Promise<string> {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = crypto.randomBytes(4);
    const suffix = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    const code = `${slugifyForCode(base)}-${suffix}`;
    if (!(await get('SELECT id FROM pools WHERE invite_code = ?', [code]))) return code;
  }
  throw new Error('Não foi possível gerar um código de link único.');
}

export const INVITE_CODE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export async function findPoolIdByInviteCode(code: string): Promise<number | null> {
  const clean = code.trim().toLowerCase();
  if (!INVITE_CODE_PATTERN.test(clean)) return null;
  const row = await get<{ id: number }>('SELECT id FROM pools WHERE invite_code = ?', [clean]);
  return row ? Number(row.id) : null;
}

/** Sets a custom link code, or generates a new random one when code is omitted (e.g. a link leaked to the wrong group). */
export async function setPoolInviteCode(
  poolId: number,
  code?: string
): Promise<{ ok: true; code: string } | { ok: false; reason: string }> {
  const pool = await get<{ title: string }>('SELECT title FROM pools WHERE id = ?', [poolId]);
  if (!pool) return { ok: false, reason: 'Bolão não encontrado.' };
  let next: string;
  if (code === undefined) {
    next = await generateUniqueInviteCode(pool.title);
  } else {
    next = code.trim().toLowerCase();
    if (!INVITE_CODE_PATTERN.test(next)) {
      return { ok: false, reason: 'Use de 3 a 40 caracteres: letras minúsculas, números e hífen (ex: familia-2026).' };
    }
    const owner = await get<{ id: number }>('SELECT id FROM pools WHERE invite_code = ?', [next]);
    if (owner && Number(owner.id) !== poolId) return { ok: false, reason: 'Este código já é usado por outro bolão.' };
  }
  await run('UPDATE pools SET invite_code = ?, updated_at = ? WHERE id = ?', [next, new Date().toISOString(), poolId]);
  return { ok: true, code: next };
}

/** Moves a participant to another pool. A pending Pix is dropped (its amount belongs to the old pool). */
export async function moveParticipantToPool(phone: string, fromPoolId: number, targetPoolId: number): Promise<boolean> {
  const res = await db.batch(
    [
      {
        // Move history (before the update, while the row is still in the old pool)
        sql: `INSERT INTO participant_pool_moves (phone, from_pool_id, to_pool_id, had_pending_pix, moved_at)
              SELECT phone, pool_id, ?, CASE WHEN payment_status = 'pending' AND (mp_payment_id IS NOT NULL OR pix_qr_code IS NOT NULL) THEN 1 ELSE 0 END, ?
              FROM participants WHERE phone = ? AND pool_id = ?`,
        args: [targetPoolId, new Date().toISOString(), phone, fromPoolId],
      },
      {
        sql: `UPDATE participants
              SET pool_id = ?,
                  mp_payment_id = CASE WHEN payment_status = 'pending' THEN NULL ELSE mp_payment_id END,
                  pix_qr_code = CASE WHEN payment_status = 'pending' THEN NULL ELSE pix_qr_code END,
                  pix_qr_code_base64 = CASE WHEN payment_status = 'pending' THEN NULL ELSE pix_qr_code_base64 END,
                  pix_expires_at = CASE WHEN payment_status = 'pending' THEN NULL ELSE pix_expires_at END,
                  pix_mode = CASE WHEN payment_status = 'pending' THEN NULL ELSE pix_mode END,
                  pix_fingerprint = CASE WHEN payment_status = 'pending' THEN NULL ELSE pix_fingerprint END
              WHERE phone = ? AND pool_id = ?`,
        args: [targetPoolId, phone, fromPoolId],
      },
      {
        sql: 'UPDATE payment_events SET pool_id = ? WHERE external_reference = ? AND pool_id = ?',
        args: [targetPoolId, phone, fromPoolId],
      },
      {
        // "Meus sonhos" photos go with the person to the new pool
        sql: 'UPDATE participant_photos SET pool_id = ? WHERE phone = ? AND pool_id = ?',
        args: [targetPoolId, phone, fromPoolId],
      },
    ],
    'write'
  );
  return res[1].rowsAffected > 0;
}

/**
 * A Pix reference points to a pool where the phone no longer is: find where the admin moved it.
 * Uses the move history; for moves made before the history existed, the phone's single participation.
 */
export async function findMovedParticipant(phone: string, fromPoolId: number): Promise<ParticipantPrivate | null> {
  let poolId = fromPoolId;
  // Follow the chain of moves (A -> B -> C), at most 5 steps
  for (let step = 0; step < 5; step += 1) {
    const move = await get<{ to_pool_id: number }>(
      'SELECT to_pool_id FROM participant_pool_moves WHERE phone = ? AND from_pool_id = ? ORDER BY id DESC LIMIT 1',
      [phone, poolId]
    );
    if (!move) break;
    poolId = Number(move.to_pool_id);
    const found = await findParticipant(phone, poolId);
    if (found) return found;
  }
  const participations = await all<{ pool_id: number }>('SELECT pool_id FROM participants WHERE phone = ?', [phone]);
  if (participations.length === 1 && Number(participations[0].pool_id) !== fromPoolId) {
    return findParticipant(phone, Number(participations[0].pool_id));
  }
  return null;
}

/** Audit record of a payment that could not be applied automatically (e.g. old Pix smaller than the new pool). */
export async function recordPaymentNotice(params: {
  mpPaymentId: string;
  phone: string;
  poolId: number;
  status: string;
  amount: number;
  rawSource: string;
}): Promise<void> {
  await run(
    `INSERT INTO payment_events (mp_payment_id, external_reference, status, amount, raw_source, created_at, pool_id)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM payment_events WHERE mp_payment_id = ? AND status = ?)`,
    [
      params.mpPaymentId,
      params.phone,
      params.status,
      params.amount,
      params.rawSource,
      new Date().toISOString(),
      params.poolId,
      params.mpPaymentId,
      params.status,
    ]
  );
}

interface RawPoolRow {
  invite_code: string | null;
  id: number;
  title: string;
  edition_year: number;
  quota_amount: number;
  deadline_iso: string;
  bet_strategy_size: number;
  rules_summary: string;
  show_payment_roster: number | null;
  created_at: string;
  updated_at: string;
}

export interface PoolInput {
  title: string;
  participationAmount: number;
  deadlineIso: string;
  betStrategySize: number;
  rulesSummary: string;
}

/** Pool that receives new registrations (generic setting). */
export async function getDefaultPoolId(): Promise<number> {
  const row = await get<{ default_pool_id: number | null }>('SELECT default_pool_id FROM pool_config WHERE id = 1');
  if (row?.default_pool_id) return Number(row.default_pool_id);
  const first = await get<{ id: number }>('SELECT id FROM pools ORDER BY id LIMIT 1');
  return Number(first?.id ?? 1);
}

export async function poolExists(poolId: number): Promise<boolean> {
  return Boolean(await get('SELECT id FROM pools WHERE id = ?', [poolId]));
}

/** Pool settings merged with the generic ones (drawn numbers, Mercado Pago, admin). */
export async function getPoolConfigPublic(poolId: number): Promise<PoolConfig> {
  const global = await getPoolConfigRaw();
  const row = await get<RawPoolRow>('SELECT * FROM pools WHERE id = ?', [poolId]);
  if (!row) throw new Error(`Bolão ${poolId} não encontrado.`);
  const defaultPoolId = await getDefaultPoolId();
  return {
    poolId: Number(row.id),
    isDefaultPool: Number(row.id) === defaultPoolId,
    title: row.title,
    editionYear: Number(row.edition_year),
    participationAmount: Number(row.quota_amount),
    deadlineIso: row.deadline_iso,
    betStrategySize: Number(row.bet_strategy_size),
    rulesSummary: row.rules_summary,
    showPaymentRoster: Number(row.show_payment_roster ?? 1) === 1,
    drawnNumbers: parseNumbersJson(global.drawn_numbers_json || '[]'),
    drawnUpdatedAt: global.drawn_updated_at ?? null,
    mercadoPagoConfigured: Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim()),
    adminPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    adminClaimed: Boolean(global.admin_passcode_hash),
    updatedAt: row.updated_at,
  };
}

export async function listPoolsWithStats(): Promise<PoolListItem[]> {
  const defaultPoolId = await getDefaultPoolId();
  const rows = await all<RawPoolRow & { total_participants: number; paid_count: number; games_count: number }>(
    `SELECT p.*,
       (SELECT COUNT(*) FROM participants x WHERE x.pool_id = p.id) AS total_participants,
       (SELECT COUNT(*) FROM participants x WHERE x.pool_id = p.id AND x.payment_status = 'paid') AS paid_count,
       (SELECT COUNT(*) FROM official_games g WHERE g.pool_id = p.id AND g.status = 'registered') AS games_count
     FROM pools p ORDER BY p.id`
  );
  return rows.map((r) => ({
    id: Number(r.id),
    title: r.title,
    participationAmount: Number(r.quota_amount),
    deadlineIso: r.deadline_iso,
    isDefault: Number(r.id) === defaultPoolId,
    inviteCode: r.invite_code ?? '',
    totalParticipants: Number(r.total_participants),
    paidCount: Number(r.paid_count),
    totalCollected: Number((Number(r.paid_count) * Number(r.quota_amount)).toFixed(2)),
    officialGamesCount: Number(r.games_count),
    createdAt: r.created_at,
  }));
}

export async function createPool(input: PoolInput): Promise<number> {
  const now = new Date().toISOString();
  const year = new Date(input.deadlineIso).getFullYear();
  const res = await run(
    `INSERT INTO pools (title, edition_year, quota_amount, deadline_iso, bet_strategy_size, rules_summary, created_at, updated_at, invite_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.title.trim(),
      Number.isFinite(year) ? year : new Date().getFullYear(),
      input.participationAmount,
      input.deadlineIso,
      input.betStrategySize,
      input.rulesSummary.trim(),
      now,
      now,
      await generateUniqueInviteCode(input.title),
    ]
  );
  return Number(res.lastInsertRowid);
}

export async function setDefaultPool(poolId: number): Promise<void> {
  await run('UPDATE pool_config SET default_pool_id = ?, updated_at = ? WHERE id = 1', [
    poolId,
    new Date().toISOString(),
  ]);
}

/** Deletes a pool only when it has no participants and no games, and is not the default one. */
export async function deleteEmptyPool(poolId: number): Promise<{ ok: boolean; reason?: string }> {
  if (poolId === (await getDefaultPoolId())) return { ok: false, reason: 'O bolão padrão não pode ser excluído.' };
  const used = await get<{ total: number }>(
    `SELECT (SELECT COUNT(*) FROM participants WHERE pool_id = ?) + (SELECT COUNT(*) FROM official_games WHERE pool_id = ?) AS total`,
    [poolId, poolId]
  );
  if (Number(used?.total ?? 0) > 0) {
    return { ok: false, reason: 'Só é possível excluir bolões sem participantes e sem jogos.' };
  }
  const res = await run('DELETE FROM pools WHERE id = ?', [poolId]);
  await run('DELETE FROM pool_covers WHERE pool_id = ?', [poolId]);
  await run('DELETE FROM pool_number_rankings WHERE pool_id = ?', [poolId]);
  return res.changes > 0 ? { ok: true } : { ok: false, reason: 'Bolão não encontrado.' };
}

/** Public URL of a pool's cover (versioned so browsers refetch after a change), or null when it has none. */
export async function getPoolCoverUrl(poolId: number): Promise<string | null> {
  const row = await get<{ invite_code: string | null; updated_at: string }>(
    'SELECT p.invite_code, c.updated_at FROM pool_covers c JOIN pools p ON p.id = c.pool_id WHERE c.pool_id = ?',
    [poolId]
  );
  if (!row?.invite_code) return null;
  return `/api/pool/cover?b=${encodeURIComponent(row.invite_code)}&v=${encodeURIComponent(row.updated_at)}`;
}

export async function getPoolCover(poolId: number): Promise<string | null> {
  const row = await get<{ image_data: string }>('SELECT image_data FROM pool_covers WHERE pool_id = ?', [poolId]);
  return row?.image_data ?? null;
}

export async function setPoolCover(poolId: number, imageData: string | null): Promise<void> {
  if (!imageData) {
    await run('DELETE FROM pool_covers WHERE pool_id = ?', [poolId]);
    return;
  }
  await run(
    `INSERT INTO pool_covers (pool_id, image_data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(pool_id) DO UPDATE SET image_data = excluded.image_data, updated_at = excluded.updated_at`,
    [poolId, imageData, new Date().toISOString()]
  );
}

export async function getNumberRanking(poolId: number): Promise<NumberRanking | null> {
  const row = await get<{ ranking_json: string; based_on_participants: number; published_at: string }>(
    'SELECT ranking_json, based_on_participants, published_at FROM pool_number_rankings WHERE pool_id = ?',
    [poolId]
  );
  if (!row) return null;
  let items: NumberRanking['items'] = [];
  try {
    items = JSON.parse(row.ranking_json);
  } catch {
    items = [];
  }
  return { publishedAt: row.published_at, basedOnParticipants: Number(row.based_on_participants), items };
}

/**
 * Freezes the current ranking of the pool: numbers chosen by PAID participants, most chosen first
 * (ties by the smaller number). Publishing again replaces the previous snapshot.
 */
export async function publishNumberRanking(poolId: number): Promise<NumberRanking> {
  const rows = await all<{ numbers_json: string }>(
    `SELECT numbers_json FROM participants
     WHERE pool_id = ? AND payment_status = 'paid' AND numbers_status = 'submitted'`,
    [poolId]
  );
  const counts = new Map<number, number>();
  for (const row of rows) {
    for (const n of parseNumbersJson(row.numbers_json)) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  const items = [...counts.entries()]
    .map(([number, votes]) => ({ number, votes }))
    .sort((a, b) => b.votes - a.votes || a.number - b.number);
  const publishedAt = new Date().toISOString();
  await run(
    `INSERT INTO pool_number_rankings (pool_id, ranking_json, based_on_participants, published_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(pool_id) DO UPDATE SET ranking_json = excluded.ranking_json,
       based_on_participants = excluded.based_on_participants, published_at = excluded.published_at`,
    [poolId, JSON.stringify(items), rows.length, publishedAt]
  );
  return { publishedAt, basedOnParticipants: rows.length, items };
}

export async function clearNumberRanking(poolId: number): Promise<void> {
  await run('DELETE FROM pool_number_rankings WHERE pool_id = ?', [poolId]);
}

export async function updateDrawnNumbers(numbers: number[]): Promise<void> {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const now = new Date().toISOString();
  await run('UPDATE pool_config SET drawn_numbers_json = ?, drawn_updated_at = ?, updated_at = ? WHERE id = 1', [
    JSON.stringify(sorted),
    sorted.length > 0 ? now : null,
    now,
  ]);
}

export async function registerPrimaryOrganizer(params: {
  phone: string;
  name: string;
  passcodeHash: string;
}): Promise<boolean> {
  const result = await run(
    'UPDATE pool_config SET admin_phone = ?, admin_name = ?, admin_passcode_hash = ?, updated_at = ? WHERE id = 1 AND admin_passcode_hash IS NULL',
    [params.phone, params.name.trim(), params.passcodeHash, new Date().toISOString()]
  );
  return result.changes > 0;
}

/** Max real-time (SSE) connections from one internet connection (admin setting, 5 to 100). */
export async function getSseMaxPerIp(): Promise<number> {
  const row = await get<{ sse_max_per_ip: number | null }>('SELECT sse_max_per_ip FROM pool_config WHERE id = 1');
  const value = Number(row?.sse_max_per_ip ?? 10);
  return Number.isInteger(value) && value >= 5 && value <= 100 ? value : 10;
}

export async function setSseMaxPerIp(value: number): Promise<void> {
  await run('UPDATE pool_config SET sse_max_per_ip = ?, updated_at = ? WHERE id = 1', [value, new Date().toISOString()]);
}

export async function updateAdminPasscode(passcodeHash: string): Promise<void> {
  await run('UPDATE pool_config SET admin_passcode_hash = ?, updated_at = ? WHERE id = 1', [
    passcodeHash,
    new Date().toISOString(),
  ]);
}

/** Turns the participants' payment list (Pix tab) on or off for one pool. */
export async function setShowPaymentRoster(poolId: number, enabled: boolean): Promise<void> {
  await run('UPDATE pools SET show_payment_roster = ?, updated_at = ? WHERE id = ?', [
    enabled ? 1 : 0,
    new Date().toISOString(),
    poolId,
  ]);
}

/**
 * Read-only "who paid" list for a participant of one pool: short names only (no phone, numbers or amounts).
 * Unpaid participants only get the pending names; paid ones get both lists. Null when the pool hides it.
 */
export async function getPaymentRoster(
  poolId: number,
  viewer: { phone: string; paymentStatus: PaymentStatus }
): Promise<PaymentRoster | null> {
  const pool = await get<{ show_payment_roster: number | null }>('SELECT show_payment_roster FROM pools WHERE id = ?', [poolId]);
  if (!pool || Number(pool.show_payment_roster ?? 1) !== 1) return null;
  const rows = await all<{ phone: string; full_name: string; payment_status: PaymentStatus }>(
    'SELECT phone, full_name, payment_status FROM participants WHERE pool_id = ? ORDER BY full_name COLLATE NOCASE',
    [poolId]
  );
  const toEntry = (r: { phone: string; full_name: string }): PaymentRosterEntry => ({
    displayName: formatDisplayName(r.full_name),
    isYou: r.phone === viewer.phone,
  });
  const unpaid = rows.filter((r) => r.payment_status !== 'paid').map(toEntry);
  const paidRows = rows.filter((r) => r.payment_status === 'paid');
  return {
    unpaid,
    paid: viewer.paymentStatus === 'paid' ? paidRows.map(toEntry) : null,
    paidCount: paidRows.length,
  };
}

export async function updatePoolConfig(poolId: number, input: PoolInput): Promise<PoolConfig> {
  const year = new Date(input.deadlineIso).getFullYear();
  await run(
    `UPDATE pools
     SET title = ?, edition_year = ?, quota_amount = ?, deadline_iso = ?, bet_strategy_size = ?, rules_summary = ?, updated_at = ?
     WHERE id = ?`,
    [
      input.title.trim(),
      Number.isFinite(year) ? year : new Date().getFullYear(),
      input.participationAmount,
      input.deadlineIso,
      input.betStrategySize,
      input.rulesSummary.trim(),
      new Date().toISOString(),
      poolId,
    ]
  );
  return getPoolConfigPublic(poolId);
}

function mapParticipantPrivate(row: RawParticipantRow): ParticipantPrivate {
  return {
    phone: row.phone,
    fullName: row.full_name,
    displayName: formatDisplayName(row.full_name),
    paymentStatus: row.payment_status,
    paidAt: row.paid_at,
    mpPaymentId: row.mp_payment_id,
    mpPayerName: row.mp_payer_name,
    payerNameMatch: Boolean(row.payer_name_match),
    pixQrCode: row.pix_qr_code,
    pixQrCodeBase64: row.pix_qr_code_base64,
    pixExpiresAt: row.pix_expires_at,
    pixMode: row.pix_mode,
    numbers: parseNumbersJson(row.numbers_json),
    numbersStatus: row.numbers_status,
    numbersSubmittedAt: row.numbers_submitted_at,
    numbersEditCount: Number(row.numbers_edit_count ?? 0),
    createdAt: row.created_at,
    poolId: Number(row.pool_id ?? 1),
    hasPhoto: Boolean(Number(row.has_photo ?? 0)),
  };
}

// A participant is identified by phone + pool: the same phone may take part in several pools,
// each with its own payment, Pix, numbers and profile photo.

/** Profile photo of one participation (small data URL, already resized on the phone). Fetched only by its owner. */
export async function getParticipantPhoto(phone: string, poolId: number): Promise<string | null> {
  const row = await get<{ photo_data: string | null }>(
    'SELECT photo_data FROM participants WHERE phone = ? AND pool_id = ?',
    [phone, poolId]
  );
  return row?.photo_data ?? null;
}

export async function setParticipantPhoto(phone: string, poolId: number, photoData: string | null): Promise<void> {
  await run('UPDATE participants SET photo_data = ? WHERE phone = ? AND pool_id = ?', [photoData, phone, poolId]);
}

export async function findParticipant(phone: string, poolId: number): Promise<ParticipantPrivate | null> {
  const row = await get<RawParticipantRow>(
    `SELECT ${PARTICIPANT_COLUMNS} FROM participants WHERE phone = ? AND pool_id = ?`,
    [phone, poolId]
  );
  return row ? mapParticipantPrivate(row) : null;
}

/** Pools this phone takes part in (oldest participation first). */
export async function listParticipations(phone: string): Promise<Array<{ poolId: number; title: string }>> {
  const rows = await all<{ pool_id: number; title: string }>(
    `SELECT p.pool_id, b.title FROM participants p JOIN pools b ON b.id = p.pool_id
     WHERE p.phone = ? ORDER BY p.created_at, p.pool_id`,
    [phone]
  );
  return rows.map((r) => ({ poolId: Number(r.pool_id), title: r.title }));
}

/** Participation that owns a Mercado Pago payment id (exact match used by webhooks). */
export async function findParticipantByPaymentId(mpPaymentId: string): Promise<ParticipantPrivate | null> {
  const row = await get<RawParticipantRow>(
    `SELECT ${PARTICIPANT_COLUMNS} FROM participants WHERE mp_payment_id = ? LIMIT 1`,
    [mpPaymentId]
  );
  return row ? mapParticipantPrivate(row) : null;
}

/** Self-registered participants join the pool of their link (or the default pool); the admin may pick the pool. */
export async function createParticipant(
  phone: string,
  fullName: string,
  targetPoolId?: number
): Promise<ParticipantPrivate> {
  const now = new Date().toISOString();
  const poolId = targetPoolId ?? (await getDefaultPoolId());
  await run(
    `INSERT INTO participants (phone, full_name, payment_status, numbers_json, numbers_status, created_at, pool_id)
     VALUES (?, ?, 'pending', '[]', 'not_submitted', ?, ?)`,
    [phone, fullName.trim(), now, poolId]
  );
  return (await findParticipant(phone, poolId))!;
}

export async function saveParticipantNumbers(phone: string, poolId: number, numbers: number[]): Promise<ParticipantPrivate> {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const now = new Date().toISOString();
  await run(
    `UPDATE participants
     SET numbers_json = ?, numbers_status = 'submitted', numbers_submitted_at = ?
     WHERE phone = ? AND pool_id = ? AND numbers_status = 'not_submitted'`,
    [JSON.stringify(sorted), now, phone, poolId]
  );
  return (await findParticipant(phone, poolId))!;
}

/**
 * Replaces numbers already submitted (allowed until the pool deadline) and counts the change.
 * Returns null when the new numbers are the same as the current ones (nothing is changed or counted).
 */
export async function changeParticipantNumbers(
  phone: string,
  poolId: number,
  numbers: number[]
): Promise<ParticipantPrivate | null> {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const current = await findParticipant(phone, poolId);
  if (!current || current.numbersStatus !== 'submitted') return current;
  if (JSON.stringify(current.numbers) === JSON.stringify(sorted)) return null;
  await run(
    `UPDATE participants
     SET numbers_json = ?, numbers_submitted_at = ?, numbers_edit_count = COALESCE(numbers_edit_count, 0) + 1
     WHERE phone = ? AND pool_id = ? AND numbers_status = 'submitted'`,
    [JSON.stringify(sorted), new Date().toISOString(), phone, poolId]
  );
  return (await findParticipant(phone, poolId))!;
}

export async function saveParticipantPixCharge(
  phone: string,
  poolId: number,
  charge: {
    mpPaymentId: string;
    pixQrCode: string;
    pixQrCodeBase64: string;
    pixExpiresAt: string;
    pixMode: PixMode;
  },
  fingerprint: string
): Promise<ParticipantPrivate> {
  await run(
    `UPDATE participants
     SET mp_payment_id = ?, pix_qr_code = ?, pix_qr_code_base64 = ?, pix_expires_at = ?, pix_mode = ?, pix_fingerprint = ?
     WHERE phone = ? AND pool_id = ?`,
    [
      charge.mpPaymentId,
      charge.pixQrCode,
      charge.pixQrCodeBase64,
      charge.pixExpiresAt,
      charge.pixMode,
      fingerprint,
      phone,
      poolId,
    ]
  );
  return (await findParticipant(phone, poolId))!;
}

export async function getParticipantPixFingerprint(phone: string, poolId: number): Promise<string | null> {
  const row = await get<{ pix_fingerprint: string | null }>(
    'SELECT pix_fingerprint FROM participants WHERE phone = ? AND pool_id = ?',
    [phone, poolId]
  );
  return row?.pix_fingerprint ?? null;
}

/** Drops a stale (expired, test-credential or wrong-amount) Pix so the participant can generate a new one. */
export async function clearParticipantPixCharge(phone: string, poolId: number): Promise<ParticipantPrivate | null> {
  await run(
    `UPDATE participants
     SET mp_payment_id = NULL, pix_qr_code = NULL, pix_qr_code_base64 = NULL, pix_expires_at = NULL, pix_mode = NULL, pix_fingerprint = NULL
     WHERE phone = ? AND pool_id = ? AND payment_status = 'pending'`,
    [phone, poolId]
  );
  return findParticipant(phone, poolId);
}

export async function markParticipantPaid(params: {
  phone: string;
  poolId: number;
  mpPaymentId: string;
  mpPayerName: string | null;
  paidAt: string;
  amount: number;
  rawSource: string;
  /** The Pix was generated in this pool, before the admin moved the participant */
  paidWithPixFromPool?: number | null;
}): Promise<ParticipantPrivate | null> {
  const participant = await findParticipant(params.phone, params.poolId);
  if (!participant) return null;
  // Idempotent: Mercado Pago may deliver the same webhook several times
  if (participant.paymentStatus === 'paid') return participant;

  const isMatch = namesLikelyMatch(participant.fullName, params.mpPayerName) ? 1 : 0;

  // Atomic batch: the UPDATE only flips a pending participant, and the audit event is inserted only when
  // that UPDATE changed a row (changes() refers to the previous statement), so concurrent webhooks
  // cannot record the same payment twice.
  await db.batch(
    [
      {
        sql: `UPDATE participants
              SET payment_status = 'paid',
                  paid_at = COALESCE(paid_at, ?),
                  mp_payment_id = ?,
                  mp_payer_name = COALESCE(?, mp_payer_name),
                  payer_name_match = CASE WHEN ? = 1 THEN 1 ELSE payer_name_match END,
                  paid_with_pix_from_pool = ?
              WHERE phone = ? AND pool_id = ? AND payment_status = 'pending'`,
        args: [
          params.paidAt,
          params.mpPaymentId,
          params.mpPayerName,
          isMatch,
          params.paidWithPixFromPool ?? null,
          params.phone,
          params.poolId,
        ],
      },
      {
        sql: `INSERT INTO payment_events (mp_payment_id, external_reference, status, amount, raw_source, created_at, pool_id)
              SELECT ?, ?, 'approved', ?, ?, ?, ? WHERE changes() > 0`,
        args: [
          params.mpPaymentId,
          params.phone,
          params.amount,
          params.rawSource,
          new Date().toISOString(),
          params.poolId,
        ],
      },
    ],
    'write'
  );
  return findParticipant(params.phone, params.poolId);
}

/** Admin removal of a participant of the given pool, paid or not. Payment events are kept as audit trail. */
export async function deleteParticipantFromPool(poolId: number, phone: string): Promise<boolean> {
  // The participation's photos go too (they belong to this participation only)
  const res = await db.batch(
    [
      { sql: 'DELETE FROM participants WHERE phone = ? AND pool_id = ?', args: [phone, poolId] },
      { sql: 'DELETE FROM participant_photos WHERE phone = ? AND pool_id = ?', args: [phone, poolId] },
    ],
    'write'
  );
  return res[0].rowsAffected > 0;
}

/** Participants of one pool, or of every pool when poolId is omitted. */
export async function listAllParticipantsAdmin(poolId?: number): Promise<AdminParticipantRow[]> {
  const rows =
    poolId === undefined
      ? await all<RawParticipantRow>(
          `SELECT ${PARTICIPANT_COLUMNS} FROM participants ORDER BY payment_status DESC, created_at DESC`
        )
      : await all<RawParticipantRow>(
          `SELECT ${PARTICIPANT_COLUMNS} FROM participants WHERE pool_id = ? ORDER BY payment_status DESC, created_at DESC`,
          [poolId]
        );

  // Pool names and the last move into the current pool of each participant (admin history)
  const poolTitles = new Map(
    (await all<{ id: number; title: string }>('SELECT id, title FROM pools')).map((p) => [Number(p.id), p.title])
  );
  const moveRows = await all<{ phone: string; from_pool_id: number; to_pool_id: number; moved_at: string; had_pending_pix: number }>(
    'SELECT phone, from_pool_id, to_pool_id, moved_at, had_pending_pix FROM participant_pool_moves ORDER BY id'
  );
  const lastMoves = new Map<string, { fromPoolTitle: string; movedAt: string; hadPendingPix: boolean }>();
  for (const m of moveRows) {
    lastMoves.set(`${m.phone}|${m.to_pool_id}`, {
      fromPoolTitle: poolTitles.get(Number(m.from_pool_id)) ?? `Bolão ${m.from_pool_id}`,
      movedAt: m.moved_at,
      hadPendingPix: Number(m.had_pending_pix) === 1,
    });
  }

  const photoCounts = new Map(
    (await all<{ phone: string; pool_id: number; total: number }>(
      'SELECT phone, pool_id, COUNT(*) AS total FROM participant_photos GROUP BY phone, pool_id'
    )).map((r) => [`${r.phone}|${r.pool_id}`, Number(r.total)])
  );

  return rows.map((row) => ({
    phone: row.phone,
    poolId: Number(row.pool_id),
    fullName: row.full_name,
    displayName: formatDisplayName(row.full_name),
    paymentStatus: row.payment_status,
    paidAt: row.paid_at,
    mpPaymentId: row.mp_payment_id,
    mpPayerName: row.mp_payer_name,
    payerNameMatch: Boolean(row.payer_name_match),
    numbers: parseNumbersJson(row.numbers_json),
    numbersStatus: row.numbers_status,
    numbersSubmittedAt: row.numbers_submitted_at,
    numbersEditCount: Number(row.numbers_edit_count ?? 0),
    hasPhoto: Boolean(Number(row.has_photo ?? 0)),
    chatQuestionsCount: Number(row.chat_questions_count ?? 0),
    chatLastAt: row.chat_last_at ?? null,
    paidWithPixFromPoolTitle: row.paid_with_pix_from_pool
      ? poolTitles.get(Number(row.paid_with_pix_from_pool)) ?? `Bolão ${row.paid_with_pix_from_pool}`
      : null,
    lastMove: lastMoves.get(`${row.phone}|${row.pool_id}`) ?? null,
    photosCount: photoCounts.get(`${row.phone}|${row.pool_id}`) ?? 0,
    createdAt: row.created_at,
  }));
}

export interface ChatSettings {
  /** Questions each participant may ask per window (per pool) */
  maxQuestions: number;
  /** Window length in hours (per pool) */
  windowHours: number;
  /** Per pool: the assistant may also answer general questions, not only about the pool */
  openQuestions: boolean;
  /** Questions per day for the whole app, all pools together */
  dailyCap: number;
}

export const CHAT_LIMITS = {
  maxQuestions: { min: 1, max: 200 },
  windowHours: { min: 1, max: 72 },
  dailyCap: { min: 10, max: 10000 },
};

function clampInt(value: unknown, range: { min: number; max: number }, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= range.min && n <= range.max ? n : fallback;
}

export async function getChatSettings(poolId: number): Promise<ChatSettings> {
  const pool = await get<{ chat_max_questions: number | null; chat_window_hours: number | null; chat_open_questions: number | null }>(
    'SELECT chat_max_questions, chat_window_hours, chat_open_questions FROM pools WHERE id = ?',
    [poolId]
  );
  const global = await get<{ chat_daily_cap: number | null }>('SELECT chat_daily_cap FROM pool_config WHERE id = 1');
  return {
    maxQuestions: clampInt(pool?.chat_max_questions, CHAT_LIMITS.maxQuestions, 50),
    windowHours: clampInt(pool?.chat_window_hours, CHAT_LIMITS.windowHours, 12),
    openQuestions: Number(pool?.chat_open_questions ?? 0) === 1,
    dailyCap: clampInt(global?.chat_daily_cap, CHAT_LIMITS.dailyCap, 1000),
  };
}

export async function setChatSettings(poolId: number, settings: ChatSettings): Promise<void> {
  const now = new Date().toISOString();
  await run('UPDATE pools SET chat_max_questions = ?, chat_window_hours = ?, chat_open_questions = ?, updated_at = ? WHERE id = ?', [
    settings.maxQuestions,
    settings.windowHours,
    settings.openQuestions ? 1 : 0,
    now,
    poolId,
  ]);
  await run('UPDATE pool_config SET chat_daily_cap = ?, updated_at = ? WHERE id = 1', [settings.dailyCap, now]);
}

export interface ChatUsage {
  used: number;
  /** When the current window ends (null = no question in the current window) */
  resetAt: string | null;
}

/** Questions already used by the participant in the current window. */
export async function getChatUsage(phone: string, poolId: number, windowHours: number): Promise<ChatUsage> {
  const row = await get<{ chat_window_start: string | null; chat_window_count: number | null }>(
    'SELECT chat_window_start, chat_window_count FROM participants WHERE phone = ? AND pool_id = ?',
    [phone, poolId]
  );
  const start = row?.chat_window_start ? Date.parse(row.chat_window_start) : NaN;
  if (!Number.isFinite(start) || Date.now() - start >= windowHours * 3600_000) return { used: 0, resetAt: null };
  return { used: Number(row?.chat_window_count ?? 0), resetAt: new Date(start + windowHours * 3600_000).toISOString() };
}

/**
 * Takes one question from the participant's allowance (atomic in the database). A new window starts with the
 * first question after the previous one ended. Returns allowed=false when the allowance is used up.
 */
export async function reserveChatQuestion(
  phone: string,
  poolId: number,
  maxQuestions: number,
  windowHours: number
): Promise<{ allowed: boolean } & ChatUsage> {
  const now = new Date();
  const expired = new Date(now.getTime() - windowHours * 3600_000).toISOString();
  const result = await run(
    `UPDATE participants SET
       chat_window_count = CASE WHEN chat_window_start IS NULL OR chat_window_start <= ? THEN 1 ELSE COALESCE(chat_window_count, 0) + 1 END,
       chat_window_start = CASE WHEN chat_window_start IS NULL OR chat_window_start <= ? THEN ? ELSE chat_window_start END
     WHERE phone = ? AND pool_id = ?
       AND (chat_window_start IS NULL OR chat_window_start <= ? OR COALESCE(chat_window_count, 0) < ?)`,
    [expired, expired, now.toISOString(), phone, poolId, expired, maxQuestions]
  );
  const usage = await getChatUsage(phone, poolId, windowHours);
  return { allowed: result.changes > 0, ...usage };
}

/** Gives the question back when the assistant could not answer (so errors do not eat the allowance). */
export async function releaseChatQuestion(phone: string, poolId: number): Promise<void> {
  await run(
    'UPDATE participants SET chat_window_count = MAX(COALESCE(chat_window_count, 0) - 1, 0) WHERE phone = ? AND pool_id = ?',
    [phone, poolId]
  );
}

function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

/** Whole-app daily cap (all pools). Returns false when today's questions reached the cap. */
export async function reserveGlobalChatQuestion(dailyCap: number): Promise<boolean> {
  const today = todayInBrazil();
  const result = await run(
    `UPDATE pool_config SET
       chat_day_count = CASE WHEN chat_day = ? THEN COALESCE(chat_day_count, 0) + 1 ELSE 1 END,
       chat_day = ?
     WHERE id = 1 AND (chat_day IS NULL OR chat_day <> ? OR COALESCE(chat_day_count, 0) < ?)`,
    [today, today, today, dailyCap]
  );
  return result.changes > 0;
}

export async function releaseGlobalChatQuestion(): Promise<void> {
  await run('UPDATE pool_config SET chat_day_count = MAX(COALESCE(chat_day_count, 0) - 1, 0) WHERE id = 1 AND chat_day = ?', [
    todayInBrazil(),
  ]);
}

/** Questions answered today by the whole app (for the admin screen). */
export async function getGlobalChatCountToday(): Promise<number> {
  const row = await get<{ chat_day: string | null; chat_day_count: number | null }>(
    'SELECT chat_day, chat_day_count FROM pool_config WHERE id = 1'
  );
  return row?.chat_day === todayInBrazil() ? Number(row.chat_day_count ?? 0) : 0;
}

/** Counts one answered chat question for the participant (the question itself is never stored). */
export async function recordChatQuestion(phone: string, poolId: number): Promise<void> {
  await run(
    `UPDATE participants SET chat_questions_count = COALESCE(chat_questions_count, 0) + 1, chat_last_at = ?
     WHERE phone = ? AND pool_id = ?`,
    [new Date().toISOString(), phone, poolId]
  );
}

export async function listOfficialGames(poolId: number): Promise<OfficialGame[]> {
  const rows = await all<RawGameRow>('SELECT * FROM official_games WHERE pool_id = ? ORDER BY id DESC', [poolId]);
  return rows.map(mapGame);
}

export async function createOfficialGame(poolId: number, input: {
  numbers: number[];
  ticketCode: string | null;
  receiptImageData: string | null;
  source: 'desdobramento' | 'manual';
  status: 'draft' | 'registered';
}): Promise<OfficialGame> {
  const sorted = [...new Set(input.numbers)].sort((a, b) => a - b);
  const now = new Date().toISOString();
  const res = await run(
    `INSERT INTO official_games (numbers_json, dezenas_count, ticket_code, receipt_image_data, source, status, created_at, pool_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [JSON.stringify(sorted), sorted.length, input.ticketCode, input.receiptImageData, input.source, input.status, now, poolId]
  );

  const created = await get<RawGameRow>('SELECT * FROM official_games WHERE id = ?', [res.lastInsertRowid ?? null]);
  return mapGame(created!);
}

export async function createOfficialGamesBatch(
  poolId: number,
  games: Array<{
    numbers: number[];
    ticketCode: string | null;
    receiptImageData: string | null;
  }>
): Promise<OfficialGame[]> {
  if (games.length === 0) return [];
  const baseTime = Date.now();
  // One atomic batch: either every game is inserted or none
  const results = await db.batch(
    games.map((item, index) => {
      const sorted = [...new Set(item.numbers)].sort((a, b) => a - b);
      return {
        sql: `INSERT INTO official_games (numbers_json, dezenas_count, ticket_code, receipt_image_data, source, status, created_at, pool_id)
              VALUES (?, ?, ?, ?, 'manual', 'registered', ?, ?)`,
        args: [
          JSON.stringify(sorted),
          sorted.length,
          item.ticketCode,
          item.receiptImageData,
          new Date(baseTime + index).toISOString(),
          poolId,
        ],
      };
    }),
    'write'
  );
  const ids = results.map((rs) => Number(rs.lastInsertRowid));
  const rows = await all<RawGameRow>(
    `SELECT * FROM official_games WHERE id IN (${ids.map(() => '?').join(', ')}) ORDER BY id`,
    ids
  );
  return rows.map(mapGame);
}

export async function markGameAsRegistered(
  poolId: number,
  id: number,
  ticketCode: string | null,
  receiptImageData: string | null
): Promise<boolean> {
  const res = await run(
    `UPDATE official_games
     SET status = 'registered',
         ticket_code = COALESCE(?, ticket_code),
         receipt_image_data = COALESCE(?, receipt_image_data)
     WHERE id = ? AND pool_id = ?`,
    [ticketCode, receiptImageData, id, poolId]
  );
  return res.changes > 0;
}

export async function deleteOfficialGame(poolId: number, id: number): Promise<boolean> {
  const res = await run('DELETE FROM official_games WHERE id = ? AND pool_id = ?', [id, poolId]);
  return res.changes > 0;
}

export async function listPaymentEvents(poolId: number, limit = 25): Promise<PaymentEventRow[]> {
  const rows = await all<RawEventRow>('SELECT * FROM payment_events WHERE pool_id = ? ORDER BY id DESC LIMIT ?', [
    poolId,
    limit,
  ]);
  return rows.map((row) => ({
    id: Number(row.id),
    mpPaymentId: row.mp_payment_id,
    externalReference: row.external_reference,
    status: row.status,
    amount: Number(row.amount),
    rawSource: row.raw_source,
    createdAt: row.created_at,
  }));
}

export async function getPoolSummaryData(poolId: number) {
  const config = await getPoolConfigPublic(poolId);
  const rows = await all<
    Pick<
      RawParticipantRow,
      'phone' | 'full_name' | 'payment_status' | 'numbers_json' | 'numbers_status' | 'numbers_submitted_at' | 'paid_at'
    >
  >(
    'SELECT phone, full_name, payment_status, numbers_json, numbers_status, numbers_submitted_at, paid_at FROM participants WHERE pool_id = ? ORDER BY payment_status DESC, created_at DESC',
    [poolId]
  );

  let paidCount = 0;
  let submittedNumbersCount = 0;
  const paidVoteCounts = new Map<number, number>();
  const totalVoteCounts = new Map<number, number>();

  const participants: ParticipantPublic[] = rows.map((row) => {
    const isPaid = row.payment_status === 'paid';
    if (isPaid) paidCount += 1;
    if (row.numbers_status === 'submitted') {
      submittedNumbersCount += 1;
      const nums = parseNumbersJson(row.numbers_json);
      for (const n of nums) {
        totalVoteCounts.set(n, (totalVoteCounts.get(n) ?? 0) + 1);
        if (isPaid) {
          paidVoteCounts.set(n, (paidVoteCounts.get(n) ?? 0) + 1);
        }
      }
    }
    return {
      id: maskPhoneHash(row.phone),
      displayName: formatDisplayName(row.full_name),
      paymentStatus: row.payment_status,
      numbersStatus: row.numbers_status,
      numbersSubmittedAt: row.numbers_submitted_at,
      paidAt: row.paid_at,
    };
  });

  const numberFrequencies: NumberFrequencyItem[] = [];
  for (let n = 1; n <= 60; n += 1) {
    const paidVotes = paidVoteCounts.get(n) ?? 0;
    const totalVotes = totalVoteCounts.get(n) ?? 0;
    if (totalVotes > 0 || paidVotes > 0) {
      numberFrequencies.push({ number: n, paidVotes, totalVotes });
    }
  }
  numberFrequencies.sort((a, b) => b.paidVotes - a.paidVotes || b.totalVotes - a.totalVotes || a.number - b.number);

  const officialGames = await listOfficialGames(poolId);
  const totalCollected = Number((paidCount * config.participationAmount).toFixed(2));
  const unitBetCost = getUnitBetCost(config.betStrategySize);
  const estimatedGamesCount = Math.floor(totalCollected / unitBetCost);
  const remainingBalanceForNextGame = Number((totalCollected - estimatedGamesCount * unitBetCost).toFixed(2));
  const deadlineTime = Date.parse(config.deadlineIso);
  const isPastDeadline = Number.isFinite(deadlineTime) ? Date.now() > deadlineTime : false;

  return {
    config,
    kpis: {
      paidCount,
      totalParticipants: rows.length,
      submittedNumbersCount,
      totalCollected,
      unitBetCost,
      estimatedGamesCount,
      officialGamesCount: officialGames.filter((g) => g.status === 'registered').length,
      remainingBalanceForNextGame,
      isPastDeadline,
    },
    participants,
    numberFrequencies,
    officialGames,
  };
}

export async function generateDesdobramentoGames(
  poolId: number,
  maxGames: number,
  betSize: number
): Promise<OfficialGame[]> {
  const summary = await getPoolSummaryData(poolId);
  const paidRanked = summary.numberFrequencies.filter((item) => item.paidVotes > 0).map((item) => item.number);

  // Fill pool of top candidate numbers up to at least max(18, betSize * 2) using remaining numbers if needed
  const poolSet = new Set<number>(paidRanked);
  for (const item of summary.numberFrequencies) {
    if (poolSet.size >= Math.max(18, betSize + 6)) break;
    poolSet.add(item.number);
  }
  for (let n = 1; n <= 60 && poolSet.size < Math.max(15, betSize * 2); n += 1) {
    poolSet.add(n);
  }
  const candidates = Array.from(poolSet);

  const existingKeys = new Set(summary.officialGames.map((g) => g.numbers.join('-')));

  const createdGames: OfficialGame[] = [];
  const targetCount = Math.max(1, Math.min(maxGames, 40));

  for (let i = 0; i < targetCount; i += 1) {
    const selected: number[] = [];
    const used = new Set<number>();
    // Deterministic balanced rotation across ranked candidates
    const offset = (i * 3) % candidates.length;
    let attempts = 0;
    while (selected.length < betSize && attempts < candidates.length * 3) {
      const candidate = candidates[(offset + attempts * (1 + (i % 2))) % candidates.length];
      if (!used.has(candidate)) {
        used.add(candidate);
        selected.push(candidate);
      }
      attempts += 1;
    }
    selected.sort((a, b) => a - b);
    const key = selected.join('-');
    if (!existingKeys.has(key) && selected.length === betSize) {
      existingKeys.add(key);
      createdGames.push(
        await createOfficialGame(poolId, {
          numbers: selected,
          ticketCode: null,
          receiptImageData: null,
          source: 'desdobramento',
          status: 'draft',
        })
      );
    }
  }

  return createdGames;
}

// --- "O que eu faria se ganhasse?" photos ---

export interface PhotoSettings {
  /** Per pool: participants can add photos */
  enabled: boolean;
  /** Per pool: paid participants see each other's photos (wall) */
  wallEnabled: boolean;
  /** Per pool: photos each participant may keep */
  maxPerPerson: number;
  /** Whole app (all pools together): safety cap against filling the free database */
  totalCap: number;
}

export const PHOTO_LIMITS = {
  maxPerPerson: { min: 1, max: 20 },
  totalCap: { min: 100, max: 5000 },
};

export async function getPhotoSettings(poolId: number): Promise<PhotoSettings> {
  const pool = await get<{ photos_enabled: number | null; photos_wall_enabled: number | null; photos_max_per_person: number | null }>(
    'SELECT photos_enabled, photos_wall_enabled, photos_max_per_person FROM pools WHERE id = ?',
    [poolId]
  );
  const global = await get<{ photos_total_cap: number | null }>('SELECT photos_total_cap FROM pool_config WHERE id = 1');
  return {
    enabled: Number(pool?.photos_enabled ?? 1) === 1,
    wallEnabled: Number(pool?.photos_wall_enabled ?? 0) === 1,
    maxPerPerson: clampInt(pool?.photos_max_per_person, PHOTO_LIMITS.maxPerPerson, 10),
    totalCap: clampInt(global?.photos_total_cap, PHOTO_LIMITS.totalCap, 1000),
  };
}

export async function setPhotoSettings(poolId: number, settings: PhotoSettings): Promise<void> {
  const now = new Date().toISOString();
  await run(
    'UPDATE pools SET photos_enabled = ?, photos_wall_enabled = ?, photos_max_per_person = ?, updated_at = ? WHERE id = ?',
    [settings.enabled ? 1 : 0, settings.wallEnabled ? 1 : 0, settings.maxPerPerson, now, poolId]
  );
  await run('UPDATE pool_config SET photos_total_cap = ?, updated_at = ? WHERE id = 1', [settings.totalCap, now]);
}

export interface PhotoUsage {
  /** Photos stored in the whole app */
  total: number;
  /** Approximate space used by them, in bytes */
  bytes: number;
}

export async function getPhotoUsage(): Promise<PhotoUsage> {
  const row = await get<{ total: number; chars: number | null }>(
    'SELECT COUNT(*) AS total, SUM(LENGTH(image_data) + LENGTH(thumb_data)) AS chars FROM participant_photos'
  );
  return { total: Number(row?.total ?? 0), bytes: Number(row?.chars ?? 0) };
}

export interface PhotoMeta {
  id: number;
  caption: string;
  /** Changes every time the image is replaced (cache key of the image address) */
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface RawPhotoMetaRow {
  id: number;
  caption: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function toPhotoMeta(r: RawPhotoMetaRow): PhotoMeta {
  return {
    id: Number(r.id),
    caption: r.caption,
    version: Number(r.version),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Photos of one participation, oldest first (no image data: images are loaded one by one, with cache). */
export async function listParticipantPhotos(phone: string, poolId: number): Promise<PhotoMeta[]> {
  const rows = await all<RawPhotoMetaRow>(
    'SELECT id, caption, version, created_at, updated_at FROM participant_photos WHERE phone = ? AND pool_id = ? ORDER BY id',
    [phone, poolId]
  );
  return rows.map(toPhotoMeta);
}

export interface PhotoRecord extends PhotoMeta {
  phone: string;
  poolId: number;
}

export async function findPhoto(id: number): Promise<PhotoRecord | null> {
  const row = await get<RawPhotoMetaRow & { phone: string; pool_id: number }>(
    'SELECT id, phone, pool_id, caption, version, created_at, updated_at FROM participant_photos WHERE id = ?',
    [id]
  );
  return row ? { ...toPhotoMeta(row), phone: row.phone, poolId: Number(row.pool_id) } : null;
}

/** The stored image (data URL) of one photo: the small square thumbnail or the enlarged one. */
export async function getPhotoImage(id: number, kind: 'thumb' | 'full'): Promise<string | null> {
  const column = kind === 'thumb' ? 'thumb_data' : 'image_data';
  const row = await get<{ data: string | null }>(`SELECT ${column} AS data FROM participant_photos WHERE id = ?`, [id]);
  return row?.data ?? null;
}

export type AddPhotoResult = { ok: true; photo: PhotoMeta } | { ok: false; reason: 'person_limit' | 'total_limit' };

/** Adds a photo only while the person's and the app's limits allow it (checked in the same statement). */
export async function addParticipantPhoto(params: {
  phone: string;
  poolId: number;
  caption: string;
  thumbData: string;
  imageData: string;
  maxPerPerson: number;
  totalCap: number;
}): Promise<AddPhotoResult> {
  const now = new Date().toISOString();
  const res = await run(
    `INSERT INTO participant_photos (phone, pool_id, caption, thumb_data, image_data, version, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, 1, ?, ?
     WHERE (SELECT COUNT(*) FROM participant_photos WHERE phone = ? AND pool_id = ?) < ?
       AND (SELECT COUNT(*) FROM participant_photos) < ?`,
    [
      params.phone,
      params.poolId,
      params.caption,
      params.thumbData,
      params.imageData,
      now,
      now,
      params.phone,
      params.poolId,
      params.maxPerPerson,
      params.totalCap,
    ]
  );
  if (res.changes > 0 && res.lastInsertRowid !== undefined) {
    const photo = await findPhoto(Number(res.lastInsertRowid));
    if (photo) return { ok: true, photo };
  }
  const own = await get<{ total: number }>('SELECT COUNT(*) AS total FROM participant_photos WHERE phone = ? AND pool_id = ?', [
    params.phone,
    params.poolId,
  ]);
  return { ok: false, reason: Number(own?.total ?? 0) >= params.maxPerPerson ? 'person_limit' : 'total_limit' };
}

/** Changes the caption and/or the image of a photo of this participation. Returns null when it is not theirs. */
export async function updateParticipantPhoto(
  id: number,
  owner: { phone: string; poolId: number },
  changes: { caption?: string; thumbData?: string; imageData?: string }
): Promise<PhotoMeta | null> {
  const now = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const args: (string | number)[] = [now];
  if (changes.caption !== undefined) {
    sets.push('caption = ?');
    args.push(changes.caption);
  }
  if (changes.thumbData !== undefined && changes.imageData !== undefined) {
    sets.push('thumb_data = ?', 'image_data = ?', 'version = version + 1');
    args.push(changes.thumbData, changes.imageData);
  }
  const res = await run(`UPDATE participant_photos SET ${sets.join(', ')} WHERE id = ? AND phone = ? AND pool_id = ?`, [
    ...args,
    id,
    owner.phone,
    owner.poolId,
  ]);
  if (res.changes === 0) return null;
  return findPhoto(id);
}

/** Deletes a photo; with owner, only when it belongs to that participation (admin passes the pool only). */
export async function deleteParticipantPhoto(id: number, scope: { phone?: string; poolId: number }): Promise<boolean> {
  const res = scope.phone
    ? await run('DELETE FROM participant_photos WHERE id = ? AND phone = ? AND pool_id = ?', [id, scope.phone, scope.poolId])
    : await run('DELETE FROM participant_photos WHERE id = ? AND pool_id = ?', [id, scope.poolId]);
  return res.changes > 0;
}

export interface WallPhoto extends PhotoMeta {
  displayName: string;
  isYou: boolean;
}

/** Wall of one pool: photos of paid participants only, newest first, a page at a time (short names only). */
export async function listWallPhotos(
  poolId: number,
  viewerPhone: string,
  offset: number,
  limit: number
): Promise<{ items: WallPhoto[]; hasMore: boolean }> {
  const rows = await all<RawPhotoMetaRow & { phone: string; full_name: string }>(
    `SELECT ph.id, ph.caption, ph.version, ph.created_at, ph.updated_at, ph.phone, p.full_name
     FROM participant_photos ph
     JOIN participants p ON p.phone = ph.phone AND p.pool_id = ph.pool_id
     WHERE ph.pool_id = ? AND p.payment_status = 'paid'
     ORDER BY ph.id DESC
     LIMIT ? OFFSET ?`,
    [poolId, limit + 1, offset]
  );
  return {
    items: rows.slice(0, limit).map((r) => ({
      ...toPhotoMeta(r),
      displayName: formatDisplayName(r.full_name),
      isYou: r.phone === viewerPhone,
    })),
    hasMore: rows.length > limit,
  };
}
