# Webhook Inspector

Aplicação web simples e em tempo real para receber, armazenar e inspecionar requisições HTTP e webhooks (estilo **webhook.site**), construída com **Next.js (App Router)**, **TypeScript**, **Tailwind CSS v4** e **@libsql/client** (SQLite local no desenvolvimento e Turso na Vercel).

---

## Funcionalidades

- **Endpoints UUID v4 automáticos**: criação instantânea via `POST /api/bins` com histórico de endpoints recentes salvo no `localStorage`.
- **Captura universal em `/hook/:uuid` e `/hook/:uuid/*`**: suporta `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` e `QUERY`, retornando `200 OK` (`{ ok: true, id, receivedAt }`) com headers CORS permissivos (`*`).
- **Proteção contra spam e abuso**:
  - UUID inválido ou inexistente retorna `404` sem gravar no banco.
  - Limite rígido de **1 MB** (`1_048_576` bytes) validado antecipadamente via `Content-Length` e também durante a leitura em stream (`chunked`), retornando `413 Payload Too Large`.
- **Suporte completo a payloads**:
  - JSON (com destaque de sintaxe seguro em React)
  - Texto puro e XML (com formatação)
  - `application/x-www-form-urlencoded` (tabela com suporte a chaves repetidas)
  - `multipart/form-data` (campos de texto + metadados dos arquivos sem armazenar binários gigantes)
  - Payloads binários (metadados + preview hexadecimal dos primeiros 256 bytes)
- **Tempo real otimizado para cota da Vercel**: polling incremental (`?after=<seq>`) adaptativo (`2s → 5s → 10s → 20s → 30s` em ociosidade, retornando imediatamente para `2s` ao receber requisições), pausa automática por inatividade após 10 minutos (`Em espera`), pausa imediata em segundo plano (`visibilitychange`) e modo offline, backoff exponencial em erros, sincronização multi-aba via Web Locks + `BroadcastChannel` (apenas 1 aba faz polling por endpoint), consultas em lote único no Turso (`db.batch()`), além de toggle **Ao vivo / Pausado** (`P`) e atualização manual (`R`).
- **Ferramentas de inspeção**: busca textual, filtro por método HTTP, **Copiar como cURL** (escape seguro e remoção de headers internos/hop-by-hop), **Enviar teste**, exclusão individual, limpeza do histórico e alternância de tema escuro/claro.

---

## Pré-requisitos

- **Node.js 22+**
- **pnpm**

---

## Executando localmente (sem configuração externa)

Quando `TURSO_DATABASE_URL` não está definida, a aplicação cria automaticamente a pasta `data/` e utiliza um banco SQLite local em `data/local.db` (ou o caminho definido na variável opcional `LOCAL_SQLITE_PATH`), ativando modo `WAL` e inicializando as tabelas de forma idempotente.

1. Instale as dependências:

   ```bash
   pnpm install
   ```

2. Inicie o servidor de desenvolvimento:

   ```bash
   pnpm dev
   ```

3. Acesse [http://localhost:3000](http://localhost:3000). A página inicial criará (ou recuperará) seu endpoint UUID v4 e redirecionará para `/view/<uuid>`.

### Scripts disponíveis

- `pnpm dev` — Inicia o servidor de desenvolvimento Next.js.
- `pnpm lint` — Executa o ESLint (Next.js, React Hooks, a11y e TypeScript) com tolerância zero a avisos.
- `pnpm format` — Formata os arquivos do repositório com Prettier.
- `pnpm format:check` — Verifica se todos os arquivos seguem a formatação do Prettier.
- `pnpm typecheck` — Executa a checagem de tipos TypeScript (`tsc --noEmit`).
- `pnpm test` — Executa a suíte de testes automatizados com Vitest (usando SQLite `:memory:`).
- `pnpm test:e2e` — Executa os testes E2E no Chromium com Playwright contra um servidor isolado (`data/e2e-3100.db` na porta `3100`, sem tocar no Turso ou `data/local.db`; na primeira execução, instale o navegador com `pnpm exec playwright install chromium`).
- `pnpm test:e2e:ui` — Abre o modo interativo (UI Mode) do Playwright.
- `pnpm test:e2e:headed` — Executa o Playwright com janela visível do Chromium.
- `pnpm check` — Executa a checagem rápida unificada (`lint`, `format:check`, `typecheck` e `test`).
- `pnpm verify` — Executa a validação completa de release (`check` + `build`).
- `pnpm verify:all` — Executa `verify` seguido da suíte E2E (`E2E_SKIP_BUILD=1 pnpm test:e2e`).
- `pnpm build` — Gera a build de produção.
- `pnpm start` — Sobe a build de produção localmente.

---

## Deploy na Vercel com Turso

Como funções serverless na Vercel possuem sistema de arquivos efêmero/somente leitura, em produção (`VERCEL=1`) a aplicação exige um banco **Turso** via `@libsql/client/http` (convertendo URLs `libsql://` para `https://` automaticamente).

### Passo a passo

1. **Crie um banco no Turso** (via painel web ou CLI):

   ```bash
   # Instale a CLI do Turso, se ainda não tiver:
   # curl -sSfL https://get.tur.so/install.sh | bash

   turso auth login
   turso db create webhook-inspector
   ```

2. **Obtenha a URL e o Token de autenticação**:

   ```bash
   turso db show webhook-inspector --url
   turso db tokens create webhook-inspector
   ```

3. **Configure as variáveis de ambiente na Vercel**:
   No painel do seu projeto na Vercel em **Settings → Environment Variables**, adicione:
   - `TURSO_DATABASE_URL`: URL obtida no passo anterior (ex.: `libsql://webhook-inspector-usuario.turso.io` ou `https://...`)
   - `TURSO_AUTH_TOKEN`: token JWT gerado para o banco

4. **Faça o deploy**:
   Conecte o repositório na Vercel (ou use `vercel --prod`). O schema SQLite (`bins` e `requests`) será criado automaticamente na primeira requisição.

> **Nota**: Caso a aplicação seja executada na Vercel (`VERCEL=1`) sem `TURSO_DATABASE_URL` configurada, ela lançará um erro explícito orientando a configuração das variáveis do Turso.
