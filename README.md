# Backend

API REST do SimpleFlow (Sistema de Controle Financeiro) — Node.js + TypeScript + Express,
seguindo arquitetura limpa (domain / application / infrastructure / presentation), com
Supabase (Postgres) como persistência e Supabase Auth para autenticação.

## Arquitetura

```
backend/
  api/index.ts            # entrada serverless (Vercel), embrulha o app com serverless-http
  src/
    server.ts              # entrada local: app.listen(3000)
    app.ts                  # composition root (CORS, JSON, rotas, error handler)
    domain/                 # entidades e interfaces de repositório (sem dependências externas)
    application/use-cases/  # uma classe por ação, dependendo só de interfaces do domain
    infrastructure/         # implementações Supabase dos repositórios + auth
    presentation/http/      # controllers, rotas Express, middlewares, schemas Zod
    shared/                 # tipos e utilitários compartilhados
  supabase/migrations/      # migrations SQL (schema, RLS, seed)
```

Fluxo de dependência: `presentation` → `application` → `domain` ← `infrastructure`. Os
repositórios são interfaces no `domain`, implementadas no `infrastructure` — as use-cases nunca
importam Supabase diretamente.

## Multi-tenant (isolamento entre usuários)

Cada usuário só enxerga os próprios dados. Isso é garantido em duas camadas:

1. **Row Level Security no Postgres** (`supabase/migrations/*_rls_policies.sql`): toda tabela
   de domínio tem policies restringindo linhas a `user_id = auth.uid()`.
2. **Client Supabase por requisição**: o `authMiddleware` valida o Bearer token e monta um
   client `supabase-js` com o JWT do usuário no header (`supabaseClientForRequest`) — assim
   `auth.uid()` resolve corretamente dentro do Postgres e o RLS realmente se aplica. Os
   repositórios ainda filtram por `userId` explicitamente, como defesa em profundidade.

O client com a service-role key (`supabaseAdminClient`) só é usado dentro de
`SupabaseAuthService`, para criar usuários — nunca nos repositórios de dados.

## Autenticação

O backend é o único ponto que fala com o Supabase Auth; o frontend nunca importa
`@supabase/supabase-js`, só chama estes endpoints via Axios e guarda os tokens recebidos.

| Método | Rota            | Descrição                                              |
| ------ | --------------- | ------------------------------------------------------- |
| POST   | `/auth/registro`| Cria o usuário no Supabase Auth e já retorna uma sessão  |
| POST   | `/auth/login`   | `{ email, senha }` → `{ accessToken, refreshToken, expiresIn, usuario }` |
| POST   | `/auth/refresh` | `{ refreshToken }` → novo par de tokens                  |
| GET    | `/auth/me`      | Retorna o usuário autenticado com `telefone` e `fotoUrl` (requer `Authorization: Bearer`) |
| PATCH  | `/auth/me`      | Atualização parcial do perfil: `{ nome?, email?, telefone?, fotoUrl? }`. `null` remove telefone/foto; o e-mail não pode ser trocado (só é aceito se igual ao atual); foto como data URL JPEG/PNG/WebP de até 500 KB |

Todos os demais endpoints abaixo exigem `Authorization: Bearer <accessToken>`.

## Setup local

```bash
cp .env.example .env   # preencher SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
npm install             # a partir da raiz do monorepo
npm run dev:backend     # sobe em http://localhost:3000/api
```

`SUPABASE_SERVICE_ROLE_KEY` é sensível (acesso admin) — nunca commitar, nunca logar, nunca
expor ao frontend.

## Endpoints de dados

> Os dois desvios abaixo em relação a uma versão anterior deste documento foram confirmados
> contra o código real do frontend (`frontend/src/services/*.ts`) e implementados assim de
> propósito: `/entradas/resumo` e `/saidas/resumo` recebem `competencia` (não `mes`/`ano`), e a
> listagem de faturas é `GET /cartoes/faturas` (não `/cartoes/:id/faturas`).

| Método | Rota                   | Descrição                                                              |
| ------ | ---------------------- | ----------------------------------------------------------------------- |
| GET    | `/categorias`          | Lista categorias do sistema + custom do usuário                         |
| GET    | `/entradas`            | Lista paginada (query: `mes`, `ano`, `categoriaId`, `tipo`, `busca`, `page`, `pageSize`) |
| GET    | `/entradas/resumo`     | Totalizadores do período (query: `competencia` = `YYYY-MM`)              |
| POST   | `/entradas`            | Cria entrada (`categoriaId` = grupo, `tipo` = `SALARIO`/`FREELANCE`/`RENDIMENTOS`/`REEMBOLSO`/`OUTROS`) |
| PUT    | `/entradas/:id`        | Atualiza entrada                                                         |
| DELETE | `/entradas/:id`        | Remove entrada                                                           |
| GET    | `/saidas`              | Lista paginada (mesmos filtros + `status`)                               |
| GET    | `/saidas/resumo`       | Totalizadores do período (query: `competencia`), com `porCategoria` e `porTipo` (ver abaixo) |
| POST   | `/saidas`              | Cria saída (não aceita `formaPagamento=CARTAO_CREDITO` — gasto no cartão vai em `/cartoes/:cartaoId/transacoes`) |
| PUT    | `/saidas/:id`          | Atualiza saída (rejeitado com 409 se `automatica: true`)                 |
| DELETE | `/saidas/:id`          | Remove saída (mesma restrição)                                           |
| GET    | `/cartoes`             | Lista cartões                                                            |
| POST   | `/cartoes`             | Cria cartão                                                              |
| PUT    | `/cartoes/:id`         | Atualiza cartão                                                          |
| DELETE | `/cartoes/:id`         | Remove cartão                                                            |
| GET    | `/cartoes/faturas`     | Cartões + fatura da competência (query: `competencia`, `cartaoId?`)      |
| POST   | `/cartoes/:cartaoId/transacoes`     | Lança um débito no cartão (mesmo formato de uma saída)      |
| PUT    | `/cartoes/:cartaoId/transacoes/:id` | Atualiza o débito (pode movê-lo para a fatura de outro mês) |
| DELETE | `/cartoes/:cartaoId/transacoes/:id` | Remove o débito                                            |
| PATCH  | `/cartoes/:cartaoId/transacoes/lote` | Edita em lote a categoria e/ou o tipo de vários débitos. Body `{ ids, categoriaId?, tipo? }`; query `confirmar?`; responde `200` com as transações atualizadas |
| POST   | `/cartoes/:cartaoId/transacoes/lote/remover` | Remove vários débitos. Body `{ ids }`; query `confirmar?`; responde `204` |
| PATCH  | `/faturas/:id/pagar`   | Marca fatura como paga                                                   |
| GET    | `/dashboard/resumo`    | Consolidado do período + série de 6 meses (query: `competencia`)         |
| GET    | `/navegacao/limites`   | `{ primeiroMes, ultimoMes }` (`YYYY-MM`) que o usuário pode consultar      |

### Limites de navegação

`primeiroMes` é o mês do registro mais antigo do usuário (entradas, saídas ou transações de
cartão) — sem dados, o mês atual; `ultimoMes` é o mês atual + 1, calculado a cada requisição no
fuso de São Paulo. As rotas que recebem competência/período (`GET /entradas`, `GET /saidas`, os
dois `/resumo`, `GET /cartoes/faturas` e `GET /dashboard/resumo`) respondem **422** fora desse
intervalo.

### Categorias e tipos

Entradas e saídas seguem o mesmo modelo: a **categoria** é o grupo e o **tipo** é o detalhe.

- Saídas: Despesa Fixa, Despesa Variável, Investimento + `SaidaTipo`.
- Entradas: Renda Fixa, Renda Variável, Investimentos, Outros + `EntradaTipo` (`SALARIO`,
  `FREELANCE`, `RENDIMENTOS`, `REEMBOLSO`, `OUTROS`). A migration `categorias_e_tipos_de_entrada` migrou as
  entradas antigas: Salário → Renda Fixa, Freelance → Renda Variável, Rendimentos → Investimentos,
  Reembolso → Outros (Benefício → Renda Fixa/Salário).

### `GET /saidas/resumo` — `porTipo`

Além de `porCategoria`, a resposta traz o total de gastos agrupado por tipo de saída
(`SaidaTipo`: `TRANSPORTE`, `ALIMENTACAO`, `LAZER`, `CONTA`, `POUPANCA`, `ACOES`, `OUTROS`) no
período consultado:

```json
"porTipo": [
  { "tipo": "CONTA", "total": 300.00 },
  { "tipo": "ALIMENTACAO", "total": 98.00 }
]
```

- Ordenado do maior para o menor `total`.
- Tipos sem saídas no período **ficam de fora** (não retornam total 0).
- A soma dos `total` de `porTipo` é igual ao `total` do resumo (mesma base de saídas, incluindo
  a saída derivada da fatura do cartão).

### Recorrência

Cada mês de uma série recorrente é um **registro real e independente** (editar um mês não muda os
outros); o que liga os meses é o `serieId` devolvido em entradas, saídas e transações de cartão.

- `recorrente: true` só é aceito em **Renda Fixa** (entradas) e **Despesa Fixa** (saídas e cartão) —
  nas demais categorias, 422. Num `PUT`, trocar um registro recorrente para categoria não fixa
  desliga a recorrência.
- Criar um registro recorrente grava também o do mês seguinte (mesmo dia, limitado ao fim do mês;
  saída nasce `PENDENTE`; no cartão, vai para a fatura do mês seguinte).
- O nome é imutável enquanto o registro for recorrente.
- Não há mais projeção em tempo de leitura nem ids sintéticos (`<uuid>_YYYY-MM` → 422).
- **Mês seguinte automático**: a function SQL `public.gerar_recorrencias_mes_seguinte(referencia date)`
  roda todo dia às 03h UTC (meia-noite em São Paulo) via `pg_cron` (job
  `gerar-recorrencias-mes-seguinte`) e copia para o mês seguinte os registros recorrentes do mês
  corrente que ainda não têm continuação. É idempotente e ignora séries encerradas. Para rodar à
  mão: `select public.gerar_recorrencias_mes_seguinte();` (ou com uma data de referência).
- **Encerrar a série**: `DELETE` de um mês remove ele e os meses seguintes; `PUT` com
  `recorrente: false` (ou trocando para categoria não fixa) mantém o registro e remove os seguintes.
  Os meses anteriores nunca mudam. Se algum mês seguinte foi alterado (inclusive marcado como
  `PAGO`), a API responde **409** com `{ message, mesesAfetados: ['YYYY-MM', ...] }` e não remove
  nada; repita com `?confirmar=true` para remover. Religar (`recorrente: true`) volta a gerar o mês
  seguinte. Vale para `/entradas/:id`, `/saidas/:id` e `/cartoes/:cartaoId/transacoes/:id`.

- **Em lote** (`PATCH /cartoes/:cartaoId/transacoes/lote` e `POST .../lote/remover`): `ids` são
  uuids sem repetição, de 1 a 200; a edição exige `categoriaId` e/ou `tipo` (só esses dois campos
  mudam em lote). Todas as transações precisam ser do usuário e do cartão da rota — se alguma não
  for, nada é alterado e a resposta é **404**. Toda a validação (categoria de `SAIDA`, séries,
  meses alterados) acontece antes da primeira escrita, e as escritas são em lote (`.in('id', ids)`).
  Valem as regras de série das rotas individuais: trocar para categoria não fixa desliga a
  recorrência (remove os meses seguintes), remover encerra as séries, e o **409** com
  `mesesAfetados` lista os meses alterados de qualquer série até vir `?confirmar=true`. As
  transações que mudaram ficam como `editadoManualmente`. Se duas transações do lote são da mesma
  série, a mais antiga leva as seguintes, e as seguintes que estavam no lote somem da resposta.

Os formatos de request/response estão tipados em `frontend/src/types` e espelhados nas
entidades de `src/domain/entities`.

## Deploy (Vercel)

Projeto Vercel separado, com root directory `backend/`. `vercel.json` reescreve `/api/*` para
a function serverless em `api/index.ts`. Guia passo a passo (criação dos dois projetos, env
vars de cada um e ajuste de CORS) em [`../DEPLOY.md`](../DEPLOY.md).

### Cron: keepalive do Supabase

O plano Free do Supabase **pausa o projeto após ~7 dias sem atividade**. Para evitar isso, o
`vercel.json` agenda um Vercel Cron diário (`0 12 * * *`, 12h UTC = 9h em São Paulo) que chama
`GET /api/keepalive`. A rota faz um `select id limit 1` em `categorias` com o client anônimo (o
RLS só expõe as categorias do sistema, nenhum dado de usuário).

- **Autenticação:** não usa o JWT de usuário. O `cronMiddleware` exige
  `Authorization: Bearer <CRON_SECRET>`, que a Vercel envia sozinha quando a variável existe no
  projeto. Sem `CRON_SECRET` configurada a rota responde 401 para qualquer chamada.
- **Configuração:** crie `CRON_SECRET` (valor longo e aleatório) nas env vars do projeto backend
  na Vercel e **redeploye** — a variável não reinicia a function sozinha. Localmente ela é
  opcional (`.env.example`).
- **Conferir:** aba *Cron Jobs* do projeto na Vercel (botão *Run* dispara uma execução). Manualmente:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://<backend>/api/keepalive` → `{ "status": "ok" }`.
- **Se o projeto pausar mesmo assim:** restaure pelo painel do Supabase; a execução falha (500)
  enquanto o banco estiver pausado e aparece nos logs da Vercel.
- O plano Hobby da Vercel permite cron no máximo diário; não aumente a frequência sem trocar de plano.
