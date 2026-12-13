# Projeto Bolão

![Banner do Projeto Bolão](src/assets/images/banner-bolao.webp)

Aplicativo web (celular e computador) para organizar **bolões entre amigos, família ou colegas de trabalho**
com **Pix automático**, escolha de dezenas, jogos do bolão, resultado, chat com IA e fotos dos sonhos.
Código aberto sob a [licença MIT](LICENSE): faça um fork e adapte para o seu grupo.

> **Aviso:** este é um projeto independente, **sem ligação com a Caixa Econômica Federal ou com as Loterias
> CAIXA**. Cada organizador é responsável pelo próprio bolão: regras, recebimento e repasse de valores, registro
> das apostas e proteção dos dados dos participantes (LGPD). O software é fornecido "como está", sem garantias.

---

## Sumário
1. [Funcionalidades](#funcionalidades)
2. [Demonstração no seu computador (1 minuto)](#demonstração-no-seu-computador-1-minuto)
3. [Como criar o seu bolão na internet](#como-criar-o-seu-bolão-na-internet)
4. [Variáveis de ambiente](#variáveis-de-ambiente)
5. [Banco de dados: tabelas, campos e relacionamentos](#banco-de-dados-tabelas-campos-e-relacionamentos)
6. [Estrutura do projeto](#estrutura-do-projeto)
7. [Segurança e privacidade](#segurança-e-privacidade)
8. [Licença](#licença)

---

## Funcionalidades

**Participante** (entra com celular e nome, sem senha):
- paga a participação por **Pix** (QR Code ou Copia e Cola) com confirmação automática pelo Mercado Pago;
  ao confirmar, aparece o aviso verde "Pix reconhecido";
- escolhe até 8 dezenas e pode alterá-las até o prazo do bolão (o sistema conta as alterações);
- vê os números mais sugeridos (ranking publicado pelo organizador, só para quem pagou);
- consulta quem pagou e quem ainda não pagou (só primeiro nome e inicial do sobrenome);
- coloca foto de perfil (vista por ele e pelo organizador);
- adiciona até 10 fotos em **"Meus sonhos se eu ganhar"**, cada uma com o comentário obrigatório
  "O que eu faria se ganhasse?" (reduzidas no celular: 800 px, cerca de 100 KB, e miniatura de 160 px);
  se o organizador ligar o **Mural dos sonhos**, os participantes pagos do bolão veem as fotos uns dos outros;
- tira dúvidas no chat **Pergunte ao Bolão** (Google Gemini), com limite de perguntas configurável;
- se participa de mais de um bolão com o mesmo celular, troca de bolão pelo seletor no topo.

**Organizador** (área `/admin`, celular e senha):
- cria vários bolões, cada um com valor, prazo, regras, capa e **link de convite próprio** (`/?b=codigo`);
- acompanha participantes (cadastro, pagamento, foto, dezenas, uso do chat, fotos), marca pagamentos
  recebidos por fora, move ou remove participantes e exporta planilha CSV;
- publica o ranking dos números, registra os jogos oficiais (inclusive lendo a foto do volante com IA)
  e lança o resultado do sorteio;
- configura o chat (perguntas por pessoa e período, perguntas livres, limite diário do app) e as fotos
  (liga/desliga, mural, fotos por pessoa, limite total do app).

**Tecnologias:** Node.js, Express, React 19, Vite, Tailwind CSS 4, TypeScript e libSQL (SQLite/Turso).

---

## Demonstração no seu computador (1 minuto)

Requisitos: [Node.js](https://nodejs.org) 20 ou mais recente.

```bash
npm install
npm run demo       # cria data/bolao.db com dados fictícios
npm run dev        # abre em http://localhost:3000
```

Sem nenhuma variável de ambiente o app roda em **modo de demonstração**: banco local, Pix simulado
(botão "Simular Pagamento") e chat desligado.

| Acesso de teste | Celular | Nome / senha |
|---|---|---|
| Participante **pago** | (11) 90000-0001 | Maria |
| Participante **pendente** | (11) 90000-0002 | João |
| Organizador (`/admin`) | (11) 90000-0000 | senha de teste `a1234562027` |

> ⚠️ A senha acima existe **somente na demonstração local**. Em um bolão de verdade não use o `npm run demo`:
> comece com o banco vazio e cadastre a sua própria senha forte no primeiro acesso ao `/admin`.

Para recriar a demonstração do zero: `npm run demo -- --reset`.

Outros comandos:

```bash
npm run lint       # checagem de tipos (TypeScript)
npm run build      # gera a versão de produção em dist/
npm run backup     # cópia do banco da nuvem em data/backups/ (contém dados pessoais: não compartilhe)
npm run migrate:turso  # copia o banco local para o Turso
```

---

## Como criar o seu bolão na internet

Todas as plataformas abaixo têm plano gratuito ou cobram só por uso.

| Plataforma | Para que serve | Custo |
|---|---|---|
| [GitHub](https://github.com) | Guarda o seu fork do código | Gratuito |
| [Render](https://render.com) | Hospeda o site e o servidor (arquivo `render.yaml`) | Gratuito |
| [Turso](https://turso.tech) | Banco de dados na nuvem | Gratuito |
| [Mercado Pago](https://www.mercadopago.com.br/developers) | Cobrança Pix e confirmação automática | Taxa por Pix recebido |
| [Google Gemini](https://aistudio.google.com/apikey) | Chat e leitura do volante (opcional) | Por uso, com camada gratuita |
| [Open-Meteo](https://open-meteo.com) | Previsão do tempo no chat (sem cadastro) | Gratuito |
| [UptimeRobot](https://uptimerobot.com) | Evita que o servidor gratuito "durma" (opcional) | Gratuito |

**Passo a passo**

1. **Fork:** clique em *Fork* no GitHub para ter a sua cópia do projeto.
2. **Banco (Turso):** crie um banco e anote a URL (`libsql://...`) e um token de acesso.
3. **Mercado Pago:** em *Suas integrações*, crie uma aplicação e copie o **Access Token de produção**.
   O dinheiro cai na conta do Mercado Pago dona do token.
4. **Render:** *New > Blueprint*, escolha o seu fork. O `render.yaml` cria o serviço e pede os valores secretos
   (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET`,
   `GEMINI_API_KEY`). O `SESSION_SECRET` é gerado sozinho. Preencha também `APP_URL` com o endereço do site.
5. **Webhook:** no Mercado Pago, cadastre o webhook `https://SEU-SITE/api/webhooks/mercadopago`
   (evento *Pagamentos*) e copie a assinatura secreta para `MERCADO_PAGO_WEBHOOK_SECRET`.
   O endereço exato também aparece no admin, em *Mercado Pago*.
6. **Primeiro acesso:** abra `https://SEU-SITE/admin`, cadastre seu celular, nome e uma **senha forte**
   (12+ caracteres). Só o primeiro cadastro vira organizador.
7. **Bolão:** no admin, ajuste valor, prazo e regras, e compartilhe o **link de convite** do bolão.
8. **Opcional, UptimeRobot:** monitore `https://SEU-SITE/api/pool/summary` a cada 10 minutos. O Render gratuito
   desliga o servidor após cerca de 15 minutos sem acesso (o plano tem 750 horas por mês por conta).

---

## Variáveis de ambiente

Copie `.env.example` para `.env` (uso local) ou cadastre no painel do Render. **O `.env` nunca vai para o GitHub.**

| Variável | Obrigatória | Para que serve |
|---|---|---|
| `SESSION_SECRET` | Em produção | Assina os logins (16+ caracteres). Sem ela, todos saem a cada reinício |
| `APP_URL` | Em produção | Endereço público do site |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Em produção | Banco na nuvem. Vazio = `data/bolao.db` local |
| `MERCADO_PAGO_ACCESS_TOKEN` | Para Pix real | Vazio = Pix simulado (só testes) |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Recomendada | Confere a assinatura dos avisos do Mercado Pago |
| `MERCADO_PAGO_PAYER_EMAIL_DOMAIN` | Não | Domínio do e-mail fictício enviado ao Mercado Pago |
| `GEMINI_API_KEY` | Não | Liga o chat e a leitura do volante |
| `GEMINI_CHAT_MODEL` / `GEMINI_OCR_MODEL` | Não | Troca os modelos do Gemini |
| `ADMIN_PASSCODE` | Não | Senha do admin definida no servidor (o recomendado é cadastrar no primeiro acesso) |

---

## Banco de dados: tabelas, campos e relacionamentos

O banco é **libSQL/SQLite** (arquivo local ou Turso). As tabelas são criadas e atualizadas sozinhas quando o
servidor liga (`initDb` em `server/db.ts`). As mudanças são sempre **aditivas** (só acrescentam tabelas e
colunas), então os dados existentes nunca são apagados por uma atualização.

Os relacionamentos são lógicos (feitos pelo código, sem `FOREIGN KEY` no banco). Datas são texto ISO 8601
e campos "sim/não" são inteiros `0`/`1`.

```mermaid
erDiagram
    pool_config ||--o{ pools : "default_pool_id (bolão padrão)"
    pools ||--o{ participants : "pool_id"
    pools ||--o{ official_games : "pool_id"
    pools ||--o| pool_covers : "pool_id"
    pools ||--o| pool_number_rankings : "pool_id"
    pools ||--o{ payment_events : "pool_id"
    participants ||--o{ participant_photos : "phone + pool_id"
    participants ||--o{ payment_events : "phone = external_reference"
    participants ||--o{ participant_pool_moves : "phone"
```

**Resumo:** um **bolão** (`pools`) tem muitos **participantes**. O participante é identificado pelo par
**celular + bolão** (o mesmo celular pode estar em vários bolões, cada participação com seu próprio Pix,
dezenas e fotos). Configurações gerais do app ficam em uma única linha de `pool_config`.

### `pool_config`: configurações gerais do app (uma única linha, `id = 1`)
| Campo | O que guarda |
|---|---|
| `id` | Sempre 1 |
| `title`, `edition_year`, `quota_amount`, `target_quotas`, `deadline_iso`, `bet_strategy_size`, `rules_summary` | Valores iniciais usados para criar o primeiro bolão (as regras de cada bolão ficam em `pools`) |
| `drawn_numbers_json` / `drawn_updated_at` | Dezenas sorteadas (lista JSON) e quando foram lançadas |
| `admin_phone`, `admin_name`, `admin_passcode_hash` | Organizador; a senha fica só como hash (scrypt com sal), nunca em texto |
| `default_pool_id` | Bolão padrão (→ `pools.id`), usado por quem entra sem link de convite |
| `sse_max_per_ip` | Limite de conexões em tempo real por internet (segurança) |
| `chat_daily_cap`, `chat_day`, `chat_day_count` | Limite diário de perguntas do chat no app inteiro e o contador do dia |
| `photos_total_cap` | Limite total de fotos dos sonhos no app (trava de espaço) |
| `updated_at` | Última alteração |

### `pools`: cada bolão
| Campo | O que guarda |
|---|---|
| `id` | Identificador do bolão |
| `title`, `edition_year` | Nome e ano |
| `quota_amount` | Valor da participação (R$) |
| `deadline_iso` | Prazo para pagar e escolher dezenas |
| `bet_strategy_size` | Dezenas por jogo usadas na montagem dos jogos |
| `rules_summary` | Regras mostradas aos participantes |
| `invite_code` | Código do link de convite (`/?b=codigo`), único |
| `show_payment_roster` | Mostra a lista "quem pagou / quem não pagou" |
| `chat_max_questions`, `chat_window_hours`, `chat_open_questions` | Regras do chat neste bolão |
| `photos_enabled`, `photos_wall_enabled`, `photos_max_per_person` | Regras das fotos dos sonhos neste bolão |
| `created_at`, `updated_at` | Datas de criação e alteração |

### `participants`: participação de uma pessoa em um bolão
Chave primária: **`phone` + `pool_id`**.

| Campo | O que guarda |
|---|---|
| `phone` | Celular só com números (DDD + 9 dígitos) |
| `pool_id` | Bolão (→ `pools.id`) |
| `full_name` | Nome completo |
| `payment_status`, `paid_at` | `pending` ou `paid`, e quando pagou |
| `mp_payment_id`, `mp_payer_name`, `payer_name_match` | Pagamento no Mercado Pago, nome do pagador e se confere com o cadastro |
| `pix_qr_code`, `pix_qr_code_base64`, `pix_expires_at`, `pix_mode`, `pix_fingerprint` | Cobrança Pix atual (Copia e Cola, imagem do QR Code, validade, modo real/simulado e uma marca para reaproveitar a cobrança) |
| `paid_with_pix_from_pool` | Se pagou com um Pix gerado em outro bolão antes de ser movido |
| `numbers_json`, `numbers_status`, `numbers_submitted_at`, `numbers_edit_count` | Dezenas escolhidas, situação, data de envio e quantas vezes alterou |
| `photo_data` | Foto de perfil (imagem pequena) |
| `chat_questions_count`, `chat_last_at`, `chat_window_start`, `chat_window_count` | Uso do chat: total, último uso e o contador do período atual |
| `created_at` | Data do cadastro |

### `payment_events`: histórico de pagamentos (auditoria)
| Campo | O que guarda |
|---|---|
| `id` | Identificador |
| `mp_payment_id` | Pagamento no Mercado Pago (ou de teste) |
| `external_reference` | Celular do participante |
| `pool_id` | Bolão (→ `pools.id`) |
| `status` | Situação (ex.: aprovado, valor menor que o devido) |
| `amount` | Valor recebido |
| `raw_source` | Origem da confirmação (webhook, consulta automática, baixa manual, teste) |
| `created_at` | Quando foi registrado |

### `participant_pool_moves`: histórico de participantes movidos entre bolões
| Campo | O que guarda |
|---|---|
| `id`, `phone` | Identificador e celular |
| `from_pool_id`, `to_pool_id` | Bolão de origem e de destino (→ `pools.id`) |
| `had_pending_pix` | Se havia um Pix pendente no momento da mudança |
| `moved_at` | Quando foi movido |

### `participant_photos`: fotos "O que eu faria se ganhasse?"
| Campo | O que guarda |
|---|---|
| `id` | Identificador da foto |
| `phone`, `pool_id` | Dona da foto (→ `participants`); as fotos acompanham a pessoa ao mudar de bolão |
| `caption` | Comentário obrigatório (3 a 200 caracteres) |
| `thumb_data` | Miniatura 160×160 (cerca de 10 KB) |
| `image_data` | Foto ampliada, lado maior 800 px (cerca de 100 KB) |
| `version` | Aumenta a cada troca de imagem (permite cache no navegador) |
| `created_at`, `updated_at` | Datas |

### `official_games`: jogos oficiais do bolão
| Campo | O que guarda |
|---|---|
| `id`, `pool_id` | Identificador e bolão (→ `pools.id`) |
| `numbers_json`, `dezenas_count` | Dezenas do jogo e quantidade |
| `ticket_code` | Código do bilhete registrado |
| `receipt_image_data` | Foto do comprovante (opcional) |
| `source` | `desdobramento` (montado pelo app) ou `manual` |
| `status` | `draft` (rascunho) ou `registered` (registrado na lotérica) |
| `created_at` | Data |

### `pool_covers`: capa do link de convite (uma por bolão)
| Campo | O que guarda |
|---|---|
| `pool_id` | Bolão (→ `pools.id`) |
| `image_data` | Imagem de capa (cerca de 1200×675) |
| `updated_at` | Última troca |

### `pool_number_rankings`: ranking dos números publicado pelo organizador (um por bolão)
| Campo | O que guarda |
|---|---|
| `pool_id` | Bolão (→ `pools.id`) |
| `ranking_json` | Lista dos números mais sugeridos |
| `based_on_participants` | Quantos participantes pagos foram considerados |
| `published_at` | Quando foi publicado |

---

## Estrutura do projeto

```
server.ts                 rotas da API (Express) e servidor do site
server/db.ts              banco de dados: criação das tabelas e todas as consultas
server/security.ts        senhas, sessões, validações e limites de tentativas
server/mercadopago.ts     cobrança Pix e conferência de pagamentos
server/chat.ts            chat "Pergunte ao Bolão" (Gemini)
server/gemini.ts          leitura da foto do volante (Gemini)
src/                      telas em React (participante e admin)
scripts/seed-demo.mts     cria a demonstração local
scripts/backup-db.mts     backup do banco da nuvem
scripts/migrate-to-turso.ts  copia o banco local para o Turso
render.yaml               configuração de publicação no Render
```

---

## Segurança e privacidade

- **Nunca** coloque tokens, senhas ou o arquivo `.env` no código ou no GitHub (o `.gitignore` já bloqueia
  `.env` e a pasta `data/`, onde ficam o banco local e os backups com dados pessoais).
- Sessões assinadas (`SESSION_SECRET`); a sessão do admin expira em 12 horas e cai ao trocar a senha.
- Senha do admin guardada com hash; login do admin limitado a 5 tentativas a cada 15 minutos.
- Pagamento sempre conferido direto no Mercado Pago (webhook com assinatura + consulta à API).
- Limites de tentativas e de tamanho de envio em todas as rotas sensíveis.
- Telas públicas não mostram telefone; listas usam só primeiro nome e inicial do sobrenome.
- Fotos de perfil e dos sonhos só para o dono e o organizador (as dos sonhos também para os participantes pagos
  do bolão, apenas quando o organizador liga o mural).
- O chat envia à IA só o primeiro nome e os dados do próprio participante; a conversa não é salva.

---

## Licença

[MIT](LICENSE): uso, cópia, modificação e distribuição livres, inclusive comercial, mantendo o aviso de licença.
O software é fornecido sem garantias.
