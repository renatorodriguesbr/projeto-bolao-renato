// Copies every table from the local SQLite file (data/bolao.db) to the Turso database
// configured in TURSO_DATABASE_URL / TURSO_AUTH_TOKEN (.env).
//
// Usage:  npm run migrate:turso            (refuses if Turso already has participants)
//         npm run migrate:turso -- --force (overwrites rows with the same id/phone)
import 'dotenv/config';
import { createClient, type InStatement } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { initDb } from '../server/db.ts';
const force = process.argv.includes('--force');

async function main() {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (!tursoUrl) {
    throw new Error('TURSO_DATABASE_URL não está no .env.');
  }
  const localPath = path.resolve(process.cwd(), 'data', 'bolao.db');
  if (!fs.existsSync(localPath)) {
    throw new Error(`Banco local não encontrado em ${localPath}.`);
  }

  const local = createClient({ url: `file:${localPath.replace(/\\/g, '/')}` });
  const remote = createClient({ url: tursoUrl, authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined });

  console.log(`Origem : ${localPath}`);
  console.log(`Destino: ${new URL(tursoUrl).host}`);

  // Full schema on Turso (all tables and columns of the current app version, same as the server's startup)
  await initDb();

  // Every table of the local file (pools, covers, rankings, moves... not a fixed list that gets outdated)
  const TABLES = (
    await local.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  ).rows.map((r) => String(r.name));
  const remoteTables = new Set(
    (await remote.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => String(r.name))
  );

  const existing = await remote.execute('SELECT COUNT(*) AS c FROM participants');
  const existingCount = Number(existing.rows[0].c);
  if (existingCount > 0 && !force) {
    throw new Error(
      `O Turso já tem ${existingCount} participante(s). Nada foi copiado. Rode com --force para sobrescrever.`
    );
  }

  for (const table of TABLES) {
    if (!remoteTables.has(table)) {
      console.log(`${table}: ignorada (não existe na versão atual do app)`);
      continue;
    }
    const rs = await local.execute(`SELECT * FROM ${table}`);
    if (rs.rows.length === 0) {
      console.log(`${table}: 0 linhas`);
      continue;
    }
    // Only copy columns that exist in the destination schema
    const destCols = new Set(
      (await remote.execute(`PRAGMA table_info(${table})`)).rows.map((r) => String(r.name))
    );
    const cols = rs.columns.filter((c) => destCols.has(c));
    const placeholders = cols.map(() => '?').join(', ');
    const statements: InStatement[] = rs.rows.map((row) => ({
      sql: `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
      args: cols.map((c) => row[c] ?? null),
    }));
    await remote.batch(statements, 'write');
    console.log(`${table}: ${rs.rows.length} linha(s) copiada(s)`);
  }

  // Inserting explicit ids already advances SQLite's AUTOINCREMENT counter, so new ids won't collide.

  for (const table of TABLES.filter((t) => remoteTables.has(t))) {
    const [a, b] = await Promise.all([
      local.execute(`SELECT COUNT(*) AS c FROM ${table}`),
      remote.execute(`SELECT COUNT(*) AS c FROM ${table}`),
    ]);
    console.log(`conferência ${table}: local ${a.rows[0].c} | turso ${b.rows[0].c}`);
  }
  console.log('Migração concluída.');
}

main().catch((err) => {
  console.error('Falha na migração:', err instanceof Error ? err.message : err);
  process.exit(1);
});
