# Moduli Auth, Coda ed Entitlement (v0.8)

Tre blocchi di allineamento al changelog di progetto, tutti senza nuove
dipendenze (crypto nativo) o con adapter pluggabili (coda/cache).

## 1. Auth — JWT reale (`src/auth/`)

- `jwt.util.ts` — firma/verifica **JWT HS256** con `crypto` nativo; claims
  `{ sub, venueId, roles, iat, exp }`; confronto firma in tempo costante.
- `password.util.ts` — hashing password e **PIN** con `scrypt` (salt per record);
  refresh token salvati solo come **SHA-256** (mai in chiaro).
- `auth.service.ts` — `loginWithPassword`, `loginWithPin` (device condivisi),
  `refresh` con **rotazione** (revoca il vecchio), `revoke` (logout), `verifyAccess`.
- `auth.middleware.ts` — guard **reale**: verifica il Bearer e popola `req.devUser`;
  fuori produzione accetta ancora gli header dev per i test locali. La forma di
  `req.devUser` è invariata → i moduli a valle non cambiano.
- `auth.routes.ts` — `POST /auth/login`, `/auth/login-pin`, `/auth/refresh`, `/auth/logout`.
- Schema: `User.passwordHash`, modello `RefreshToken` (+ migration).

## 2. Coda job — BullMQ-ready (`src/queue/`)

- `queue.ts` — interfaccia `Queue` + **driver in-memory** con retry/backoff
  (stesso backoff dell'AiService) e dead-letter su log. Default per dev/test.
- `bullmq.adapter.ts` — adapter **BullMQ/Redis** drop-in, caricato in modo *lazy*
  solo se `REDIS_URL` è impostata e il pacchetto è installato: l'app resta
  eseguibile anche senza Redis. Attivazione: `await tryEnableBullmq()` in `index.ts`.

## 3. Entitlement & paywall (`src/entitlement/`)

- `plans.config.ts` — piani **Start/Pro/Enterprise** e add-on (`ai-suite`,
  `marketing`) in forma dichiarativa (unica fonte di verità del packaging).
- `entitlement.logic.ts` — risoluzione **pura** piano+add-on → moduli/feature/limiti,
  con verifica delle **dipendenze** degli add-on (un add-on con dipendenze mancanti
  è rifiutato con motivazione).
- `cache.ts` — cache con TTL e invalidazione; in-memory di default, interfaccia
  compatibile con un adapter Redis.
- `entitlement.service.ts` — `forVenue` (cache-aside da `Venue.plan` + `VenueAddon`)
  e `invalidate` (da chiamare al cambio piano).
- `entitlement.routes.ts` — `GET /me/entitlements` (paywall contestuale UI) e
  factory `requireModule(moduleId)` per gating a livello di route (**403** con
  `upgradeRequired`).
- Schema: modello `VenueAddon` (+ migration).

Nel wiring (`index.ts`) il modulo **AI è gated** su piano/add-on: gli endpoint
`/api/v1/ai/*` e il riordino predittivo richiedono il modulo `ai` (piano
Enterprise o add-on `ai-suite`).

## Provider AI nativo

Il provider **nativo di default è OpenAI** per tutti i task; Anthropic resta come
fallback automatico e come override per singolo task (`AI_ROUTE_<TASK>=anthropic`).

## Verifica

`tests/auth-queue-entitlement.test.mts` — **38** asserzioni a runtime: JWT
(roundtrip/manomissione/segreto errato/scadenza), password/PIN, risoluzione
entitlement (piani, add-on accettati/rifiutati, dipendenze), cache TTL, coda
(processo/retry/no-op) e AuthService end-to-end con Prisma mockato (login,
rotazione refresh, revoca).

```
node --experimental-strip-types --loader ./tests/ts-resolve.mjs tests/auth-queue-entitlement.test.mts
```
