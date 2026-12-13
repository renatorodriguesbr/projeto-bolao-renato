/**
 * Demonstração local: cria do zero o banco data/bolao.db com dados FICTÍCIOS.
 *
 *   npm run demo            -> cria o banco de demonstração (recusa se já existir um banco local)
 *   npm run demo -- --reset -> apaga o banco local e cria de novo
 *
 * Nunca roda no banco da nuvem: se TURSO_DATABASE_URL estiver preenchido, o script para.
 * A senha de admin abaixo é SOMENTE para testes no seu computador. Em um bolão de verdade,
 * deixe o banco vazio e cadastre a sua própria senha no primeiro acesso ao /admin.
 */
import fs from 'node:fs';
import path from 'node:path';

if (process.env.TURSO_DATABASE_URL?.trim()) {
  console.error('Pare: TURSO_DATABASE_URL está preenchido. A demonstração só usa o banco local (data/bolao.db).');
  process.exit(1);
}

const DEMO_ADMIN = { phone: '11900000000', name: 'Organizador Demo', password: 'a1234562027' };

const dataDir = path.resolve(process.cwd(), 'data');
const dbFile = path.join(dataDir, 'bolao.db');
const reset = process.argv.includes('--reset');
if (fs.existsSync(dbFile)) {
  if (!reset) {
    console.error('Já existe um banco local em data/bolao.db. Para apagar e recriar a demonstração: npm run demo -- --reset');
    process.exit(1);
  }
  for (const file of fs.readdirSync(dataDir)) {
    if (file.startsWith('bolao.db')) fs.rmSync(path.join(dataDir, file));
  }
}

const db = await import('../server/db.ts');
const { hashPasscode } = await import('../server/security.ts');

await db.initDb();
const poolId = await db.getDefaultPoolId();

const deadline = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
deadline.setHours(18, 0, 0, 0);
await db.updatePoolConfig(poolId, {
  title: 'Bolão de Demonstração',
  participationAmount: 50,
  deadlineIso: deadline.toISOString(),
  betStrategySize: 8,
  rulesSummary:
    'Bolão de exemplo: cada participante paga R$ 50,00 via Pix e escolhe até 8 dezenas. ' +
    'Os números mais sugeridos formam os jogos do bolão e o prêmio é dividido em partes iguais entre quem pagou.',
});
const invite = await db.setPoolInviteCode(poolId, 'demo');

await db.registerPrimaryOrganizer({
  phone: DEMO_ADMIN.phone,
  name: DEMO_ADMIN.name,
  passcodeHash: hashPasscode(DEMO_ADMIN.password),
});

// Participante que já pagou e escolheu as dezenas
await db.createParticipant('11900000001', 'Maria Silva', poolId);
await db.saveParticipantNumbers('11900000001', poolId, [5, 12, 23, 34, 45, 56]);
await db.markParticipantPaid({
  phone: '11900000001',
  poolId,
  mpPaymentId: 'DEMO-0001',
  mpPayerName: 'Maria Silva',
  paidAt: new Date().toISOString(),
  amount: 50,
  rawSource: 'demo_seed',
});

// Participante que ainda não pagou
await db.createParticipant('11900000002', 'João Souza', poolId);

// Um jogo oficial já registrado (exemplo da tabela official_games)
await db.createOfficialGame(poolId, {
  numbers: [5, 12, 23, 34, 45, 56],
  ticketCode: 'DEMO-JOGO-01',
  receiptImageData: null,
  source: 'manual',
  status: 'registered',
});

console.log('\nDemonstração criada em data/bolao.db (dados fictícios).');
console.log(`  Bolão: "Bolão de Demonstração"  link: /?b=${invite.ok ? invite.code : '(veja no admin)'}`);
console.log('  Participante pago:     (11) 90000-0001  nome: Maria');
console.log('  Participante pendente: (11) 90000-0002  nome: João');
console.log(`  Admin (/admin):        (11) 90000-0000  senha de teste: ${DEMO_ADMIN.password}`);
console.log('\nInicie com: npm run dev  e abra http://localhost:3000\n');
