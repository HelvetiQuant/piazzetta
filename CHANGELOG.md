# Changelog

Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.1.0/).

## [0.9.0] — 2026-07-27

Frontend per tutti i ruoli e **import del menu reale** nel database.

### Added — Webapp (HTML self-contained, `apps/`)
- `web-owner`: dashboard proprietario con analytics (incasso, scontrino medio, coperti,
  ordini, tempi di preparazione, rotazione tavoli, costo lavoro), grafici (incassi,
  mix bar/cucina), top prodotti, scorte basse; sezione **Forniture, pagamenti & cassa**
  (riordino AI, ordini fornitori, debiti cash/banca, **cassa dipendenti** per acquisti
  on-the-go, crediti/debiti).
- `web-kds-bar` e `web-kds-kitchen`: schermi ricezione ordini (KDS) in stile Toast/
  Lightspeed — colonne In arrivo/In preparazione/Pronti, invecchiamento a colori, bump,
  suono, auto-refresh, filtrati per postazione.
- `web-waiter`: app cameriere mobile-first — mappa tavoli, presa/gestione ordini
  offline-first, incasso, **turni + time table** con timbratura, notifiche orari, e
  **chat integrata** (canali team + diretta col proprietario).
- Ogni app documenta gli endpoint reali a cui agganciarsi; dati demo finché non si
  imposta `API_BASE`/token. Chat e turni richiedono i moduli backend `chat` e
  `staff-shifts` (da costruire).

### Added — Import menu
- `apps/api/prisma/menu.data.ts`: catalogo unico (**161 prodotti** dal menu cartaceo,
  prezzi in centesimi) diviso in Colazione/Bancone, Tavola calda, Bibite/Liquori, Birre,
  Bollicine, Cocktails, Cocktails analcolici, Gin, Whisky, Rum.
- `prisma/seed-menu.ts` (seed Prisma) e generatori `gen-menu-sql.mts`/`gen-menu-apps.mts`.
- SQL per Supabase: `seed/schema_supabase.sql` (18 tabelle, indici, FK), `seed/menu_prices.sql`
  (import), `seed/menu_import_supabase.sql` (+ variante `_clean` senza commenti) tutto-in-uno.
- `stations.ts` esteso con le nuove categorie (colazione, bibite, bollicine,
  cocktail_analcolico, gin, whisky, rum → BAR).

### Changed
- Import idempotente (chiave `venueId+code`) sul venue `venue_piazzetta`.

### Note
- 6 voci a prezzo "a range" impostate al limite inferiore (da confermare): Caffè
  shakerato, Centrifughe, Tortino, Bibite in lattina, Succhi di frutta, Frullati.

## [0.8.0] — 2026-07-27

Secondo blocco di allineamento: **auth JWT reale**, **coda job** (BullMQ-ready) ed
**entitlement/paywall**. Nessuna nuova dipendenza (crypto nativo + adapter pluggabili).

### Added — Auth (`apps/api/src/auth/`)
- `jwt.util.ts`: JWT **HS256** con crypto nativo (claims sub/venueId/roles/iat/exp).
- `password.util.ts`: hashing password/PIN con **scrypt**; refresh token come SHA-256.
- `auth.service.ts`: login email/password e PIN, refresh con **rotazione+revoca**.
- `auth.middleware.ts`: guard reale (Bearer) con fallback dev fuori produzione;
  `req.devUser` invariato → moduli a valle non toccati.
- `auth.routes.ts`: `/auth/login`, `/auth/login-pin`, `/auth/refresh`, `/auth/logout`.
- Schema: `User.passwordHash`, modello `RefreshToken` + migration.

### Added — Coda job (`apps/api/src/queue/`)
- `queue.ts`: interfaccia `Queue` + driver **in-memory** con retry/backoff.
- `bullmq.adapter.ts`: adapter **BullMQ/Redis** drop-in, lazy (attivo solo con
  `REDIS_URL` e pacchetto installato).

### Added — Entitlement (`apps/api/src/entitlement/`)
- `plans.config.ts`: piani Start/Pro/Enterprise + add-on (`ai-suite`, `marketing`).
- `entitlement.logic.ts`: risoluzione pura piano→moduli/feature/limiti con verifica
  dipendenze add-on.
- `cache.ts` + `entitlement.service.ts`: cache TTL con invalidazione (seam Redis).
- `entitlement.routes.ts`: `GET /me/entitlements` + `requireModule` (paywall 403).
- Schema: modello `VenueAddon` + migration. Wiring: modulo **AI gated** su piano/add-on.

### Changed
- Provider AI **nativo di default: OpenAI** per tutti i task (Anthropic come
  fallback/override via env).

### Verified
- `tests/auth-queue-entitlement.test.mts`: **38/38** (JWT, password/PIN, entitlement,
  cache, coda, AuthService end-to-end con Prisma mockato). Suite AI: **36/36**.

## [0.7.0] — 2026-07-27

Primo blocco di allineamento al changelog di progetto: **AiService reale**
(OpenAI + Anthropic) e prime integrazioni di dominio.

### Added — AiService (`apps/api/src/ai/`)
- `ai.service.ts`: astrazione unica sui due provider con **routing per task**,
  **fallback** automatico tra provider, **retry** con backoff esponenziale + jitter,
  **budget mensile** e **cache** in-memory per i task deterministici.
- `ai.provider.ts`: chiamate **reali** a OpenAI (Chat Completions) e Anthropic
  (Messages) via `fetch` nativo, con timeout (`AbortController`) e `ProviderError`
  (ritentabile vs permanente). Nessuna dipendenza SDK aggiuntiva.
- `ai.logic.ts`: logica pura (routing, backoff, `BudgetTracker`, stima costi, prompt
  per task, parsing JSON tollerante, fusione previsione → riordino).
- `ai.config.ts`: configurazione da env (chiavi, modelli, routing, budget, timeout,
  cache); `.env.example` come riferimento (chiavi mai nel repo).

### Added — Integrazioni di dominio
- `POST /api/v1/ai/upsell`: suggerimenti di upsell su un carrello.
- `POST /api/v1/ai/marketing-copy`: varianti social/email nel tono richiesto.
- `POST /api/v1/suppliers/reorder-proposals/ai`: **riordino predittivo** —
  `demand_forecast` sui movimenti `SALE` che alza il livello target del riordino
  quando la domanda prevista supera la configurazione statica (riusa `computeReorder`).
- `GET /api/v1/ai/status`: stato servizio + budget speso.

### Added — Build & doc
- `apps/api/package.json` (deps runtime: express, @prisma/client, zod, cors, dotenv;
  dev: prisma, typescript, tsx, @types).
- `MODULO_AI.md`: documentazione del modulo.

### Verified
- `tests/ai.test.mts`: **36/36** asserzioni a runtime (routing, fallback dopo 401,
  retry dopo 503, cache, budget, forecast → riordino) con `fetch` mockato.

### Note / roadmap
- Budget e cache sono per-processo: da spostare su **Redis** per il multi-istanza.
- Prossimi allineamenti (dal TODO): modulo `auth` (JWT reale), BullMQ, entitlement
  cache + `GET /me/entitlements`, completamento moduli `cashier-pos`/`payroll`/ecc.
