// Read-only copy of the production Turso database into a local SQLite file (same tables, indexes and rows).
import { mkdirSync } from 'node:fs';
// Uso: npm run backup  (lê TURSO_DATABASE_URL/TURSO_AUTH_TOKEN do .env; grava em data/backups/, fora do Git)
const projectDir = process.cwd();
process.loadEnvFile(`${projectDir}/.env`);
const lib = await import('@libsql/client');
const src = lib.createClient({ url: process.env.TURSO_DATABASE_URL!, authToken: process.env.TURSO_AUTH_TOKEN });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
mkdirSync(`${projectDir}/data/backups`, { recursive: true });
const file = `${projectDir}/data/backups/bolao-producao-${stamp}.db`;
const dst = lib.createClient({ url: `file:${file}` });
const objs = (await src.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'index'")).rows as any[];
for (const o of objs.filter((o) => o.type === 'table')) await dst.execute(o.sql);
const summary: Record<string, number> = {};
for (const t of objs.filter((o) => o.type === 'table')) {
  const rows = (await src.execute(`SELECT * FROM "${t.name}"`));
  const cols = rows.columns;
  const stmts = rows.rows.map((r: any) => ({ sql: `INSERT INTO "${t.name}" (${cols.map((c: string) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`, args: cols.map((c: string) => r[c]) }));
  for (let i = 0; i < stmts.length; i += 200) await dst.batch(stmts.slice(i, i + 200), 'write');
  summary[t.name] = stmts.length;
}
for (const o of objs.filter((o) => o.type === 'index')) await dst.execute(o.sql);
// Verify: counts in the copy match production
for (const [t, n] of Object.entries(summary)) {
  const c = Number((await dst.execute(`SELECT COUNT(*) AS n FROM "${t}"`)).rows[0].n);
  if (c !== n) throw new Error(`Contagem diferente em ${t}: ${c} vs ${n}`);
}
console.log(file); console.table(summary);
