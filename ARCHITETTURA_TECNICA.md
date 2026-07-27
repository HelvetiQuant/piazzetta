# La Piazzetta — Architettura tecnica (dettaglio)

Documento di riferimento tecnico completo del sistema al **2026-07-27 (v0.9.0)**.
Copre stack, struttura, backend, modello dati, flussi, sicurezza, API, frontend,
deployment e debito tecnico. Fonte di verità del codice: `apps/`.

---

## 1. Panoramica

Piattaforma gestionale per bar & tavola calda ("La Piazzetta") con:
gestione ordini/tavoli, KDS bar e cucina, magazzino con scarico automatico,
fornitori e riordino predittivo, crediti clienti, cassa, statistiche, e uno
strato **AI** (OpenAI + Anthropic) per upsell, previsione consumi e marketing.

Principi architetturali:

- **Moduli di dominio disaccoppiati** dietro un entrypoint Express unico; ogni
  modulo espone un `registerXxxRoutes(app, prisma, deps)` e non importa gli altri.
- **Logica pura separata dall'I/O** (file `*.logic.ts`) per testabilità senza DB/rete.
- **Prezzi/denaro sempre in centesimi (Int)** per evitare errori floating point.
- **AI-first ma degradabile**: se manca la chiave o il budget, gli endpoint AI
  rispondono in modo controllato (503/429) senza rompere il resto.
- **GDPR/on-prem friendly**: input AI anonimizzati (solo ID/etichette), immagini
  webcam mai inviate al cloud (modulo vision, da costruire).

---

## 2. Stack tecnologico

| Livello | Tecnologia |
|---|---|
| Runtime | Node.js ≥ 22 (usa `fetch` nativo, `crypto`, type-stripping nei test) |
| API | Express 4 + Zod (validazione) |
| ORM / DB | Prisma 5 + PostgreSQL (Supabase in produzione) |
| Auth | JWT HS256 (crypto nativo), scrypt per password/PIN |
| Coda | astrazione propria; driver in-memory, adapter BullMQ/Redis lazy |
| Cache | astrazione propria; in-memory, seam Redis |
| AI | OpenAI (Chat Completions) + Anthropic (Messages) via HTTP nativo |
| Frontend (nuovo) | 4 webapp HTML self-contained (owner, KDS bar, KDS cucina, cameriere) |
| Frontend (preesistente) | dashboard React+Vite; employee-mobile React Native/Expo |
| Test | asserzioni runtime con `node --experimental-strip-types` (no framework) |

Nessuna dipendenza aggiunta per AI/Auth/Coda: usano API native della piattaforma.

---

## 3. Struttura del monorepo

```
apps/
  api/                         # backend Express + Prisma
    prisma/
      schema.prisma            # modello dati (18 tabelle)
      migrations/              # 4 migrazioni SQL (idempotenti, scritte a mano)
      menu.data.ts             # catalogo unico (161 prodotti) — fonte per DB e app
      seed-menu.ts             # seed Prisma del menu
      gen-menu-sql.mts         # genera SQL import (+ tutto-in-uno)
      gen-menu-apps.mts        # genera apps/shared/menu.js per le webapp
      seed/                    # SQL per Supabase (schema, menu, combinati)
    src/
      index.ts                 # entrypoint: middleware, wiring moduli
      http.ts                  # tipi condivisi (DevUser, RouteDeps, currentUser)
      ai/                      # AiService (config, logic, provider, service, routes)
      auth/                    # jwt.util, password.util, service, middleware, routes
      entitlement/             # plans.config, logic, cache, service, routes
      queue/                   # queue (in-memory) + bullmq.adapter
      orders/                  # ordini + macchina a stati + board KDS
      inventory/               # giacenze + movimenti + scarico automatico
      suppliers/               # fornitori, listini, riordino, ordini d'acquisto
      credit/                  # crediti clienti
      stats/                   # tempi di preparazione
      stations/                # mappatura category → postazione (BAR/TAVOLA_CALDA)
  web-owner/ web-kds-bar/ web-kds-kitchen/ web-waiter/   # webapp HTML
  dashboard/ employee-mobile/                            # frontend preesistenti
CHANGELOG.md  TODO.md  ARCHITETTURA_TECNICA.md  MODULO_*.md
```

---

## 4. Backend — architettura runtime

### 4.1 Entrypoint e catena middleware (`index.ts`)

Ordine di elaborazione di una richiesta:

1. `cors()` → `express.json()`
2. **Rotte pubbliche**: `/api/v1/health`, `/api/v1/auth/*` (login/refresh/logout).
3. **`devAuth`** = `makeAuthMiddleware(authService)`: verifica `Authorization: Bearer <JWT>`;
   in assenza e fuori produzione accetta gli header dev (`x-venue-id`, `x-user-id`,
   `x-user-roles`). Popola `req.devUser = { venueId, userId, roles }`.
4. **Gating entitlement** su percorsi protetti: `app.use('/api/v1/ai', devAuth, requireModule('ai'))`
   e `app.use('/api/v1/suppliers/reorder-proposals/ai', …)` → 403 con `upgradeRequired`.
5. Moduli di dominio registrati via `registerXxxRoutes(app, prisma, deps)`.
6. **Error handler** finale: `ZodError` → 400 con issues; `PrismaClientKnownRequestError`
   → 400 con code; altrimenti 500.

`deps: RouteDeps = { devAuth, requireRoles }`. `requireRoles(...roles)` autorizza se
`req.devUser.roles` interseca i ruoli o contiene `OWNER` (super-ruolo).

### 4.2 Pattern di modulo

Ogni modulo fornisce:
- un `*.routes.ts` con `registerXxxRoutes(app, prisma, deps)` (REST sotto `/api/v1/...`);
- opzionale `*.logic.ts` **puro** (nessun Prisma/rete) e `*.service.ts` (I/O);
- nessun import cross-dominio: la condivisione avviene via `http.ts` e Prisma.

### 4.3 Postazioni (`stations/stations.ts`)

La postazione **non** è un campo prodotto: è **derivata** dalla `category` e
**denormalizzata** su `OrderItem.station` alla creazione (così le statistiche
storiche restano stabili). Set `BAR_CATEGORIES` (aperitivo, cocktail,
cocktail_analcolico, birra, vino, bollicine, caffe, caffetteria, colazione,
bibite, liquore, distillato, gin, whisky, rum) e `TAVOLA_CALDA_CATEGORIES`
(pizza, primo, secondo, panino, toast, insalata, dolce, tavola_calda, griglia,
frittura, …). Fallback → `BAR`.

---

## 5. Autenticazione e autorizzazione

### 5.1 JWT (`auth/jwt.util.ts`)

- Algoritmo **HS256** con `crypto.createHmac` — nessuna libreria.
- Claims: `{ sub (userId), venueId, roles[], iat, exp, typ }`.
- `signJwt(claims, secret, ttlSec)` / `verifyJwt(token, secret)` → esiti
  `format | signature | expired | malformed`. Confronto firma in **tempo costante**
  (`timingSafeEqual`). Base64url senza padding.

### 5.2 Password e PIN (`auth/password.util.ts`)

- `scrypt` (N=16384, keylen 32, salt per record). Formato `scrypt$N$salt$hash`.
- Refresh token: valore opaco casuale, in DB salvato **solo come SHA-256** (`sha256Hex`).

### 5.3 AuthService (`auth/auth.service.ts`)

- `issueTokens(user)` → access JWT (TTL 15m default) + refresh opaco (TTL 30g),
  hash persistito in `RefreshToken`.
- `loginWithPassword(venueId, email, pw)` e `loginWithPin(venueId, userId, pin)`.
- `refresh(token)` → **rotazione**: revoca il vecchio (`revokedAt`) ed emette nuova coppia.
- `revoke(token)` → logout idempotente. `verifyAccess(token)` → claims o `AuthError`.
- Config da env: `JWT_SECRET`, `JWT_ACCESS_TTL_SEC`, `JWT_REFRESH_TTL_SEC`.

---

## 6. Entitlement & packaging (`entitlement/`)

- **`plans.config.ts`**: piani `START` / `PRO` / `ENTERPRISE` (moduli, feature,
  limiti; `-1` = illimitato) e add-on (`ai-suite`, `marketing`) con `requiresModules`.
- **`entitlement.logic.ts`** (puro): `resolveEntitlements(plan, addons)` →
  `{ plan, modules[], features[], limits, addons[], rejectedAddons[] }`. Un add-on con
  dipendenze mancanti è **rifiutato** con motivazione; `hasModule/hasFeature/limitOf`.
- **`cache.ts`**: `Cache<V>` con TTL/invalidazione; `InMemoryCache` (seam Redis).
- **`entitlement.service.ts`**: `forVenue(venueId)` cache-aside da `Venue.plan` +
  `VenueAddon`; `invalidate(venueId)` al cambio piano.
- **`entitlement.routes.ts`**: `GET /me/entitlements` (paywall UI) e factory
  `requireModule(moduleId)` per il gating a livello di route (**403** `upgradeRequired`).

Mappa piani → moduli (sintesi): START {orders-tables, inventory}; PRO {+suppliers,
credit, stats}; ENTERPRISE {+ai, marketing}. AI attivabile su PRO via add-on `ai-suite`
(dipende da `suppliers`); `marketing` dipende da `ai`.

---

## 7. AiService (`ai/`)

### 7.1 Componenti
- **`ai.logic.ts`** (puro): routing (`providerChain`), backoff esponenziale + full
  jitter (`backoffDelays`), `BudgetTracker` (cap mensile per periodo `YYYY-MM`),
  stima costi per modello (`estimateCostCents`), prompt per task (`buildPrompt`),
  parsing JSON tollerante, `forecastTargetLevel` (fusione previsione → riordino).
- **`ai.config.ts`**: chiavi/modelli/routing/budget/timeout/cache da env.
  **Provider nativo = OpenAI** per tutti i task (override via `AI_ROUTE_<TASK>`).
- **`ai.provider.ts`**: `callOpenAI` (`/chat/completions`) e `callAnthropic`
  (`/messages`) via `fetch` nativo, timeout con `AbortController`, `ProviderError`
  con flag `retryable` (429/5xx/rete = ritentabile; 401/400 = permanente).
- **`ai.service.ts`**: orchestrazione `run(task, input)`:
  routing → **catena di fallback** tra provider → **retry** con backoff sugli errori
  ritentabili → **budget** (stima preventiva + consuntivo dai token) → **cache**
  in-memory per i task deterministici. Helper tipizzati: `suggestUpsell`,
  `demandForecast`, `marketingCopy`, `shiftSuggestion`, `classifyArrival`.

### 7.2 Task e integrazioni
`upsell`, `demand_forecast`, `marketing_copy`, `shift_suggestion`, `webcam_classify`.
Il **riordino predittivo** (`POST /suppliers/reorder-proposals/ai`) costruisce lo
storico consumi dai movimenti `SALE`, chiede la previsione giornaliera, e **alza il
livello target** del riordino quando la domanda prevista sull'orizzonte (lead time +
copertura di sicurezza) supera la configurazione statica; riusa `computeReorder`.

---

## 8. Coda job (`queue/`)

- **`queue.ts`**: interfaccia `Queue` (`process`, `add`, `drain`) + `InMemoryQueue`
  con retry/backoff (stesso backoff dell'AiService) e dead-letter su log. Singleton
  `getQueue()/setQueue()`.
- **`bullmq.adapter.ts`**: adapter **BullMQ/Redis** drop-in, importato in modo *lazy*
  solo se `REDIS_URL` è presente e il pacchetto è installato (`tryEnableBullmq()`).
  Senza Redis l'app resta sulla coda in-memory.

---

## 9. Modello dati (Prisma / PostgreSQL)

18 tabelle. Denaro in centesimi (Int). ID `cuid` lato applicazione.

### 9.1 Elenco tabelle
`Venue`, `User`, `RefreshToken`, `VenueAddon`, `Product`, `StockItem`,
`StockMovement`, `RecipeItem`, `Table`, `TableSession`, `Order`, `OrderItem`,
`Supplier`, `PurchaseOrder`, `PurchaseOrderItem`, `SupplierProduct`, `Customer`,
`CreditTransaction`.

### 9.2 Relazioni chiave
- `Venue` 1—N `User`, `Table`, `Product`, `Customer`, `Supplier`, `VenueAddon`.
- `Table` 1—N `TableSession` 1—N `Order` 1—N `OrderItem` N—1 `Product`.
- `Product` 1—1 `StockItem`; 1—N `StockMovement`; `RecipeItem` collega prodotto↔ingrediente
  (self-relation `Recipe`/`UsedIn`) per la distinta base.
- `Supplier` 1—N `SupplierProduct` (listino) e `PurchaseOrder` 1—N `PurchaseOrderItem`.
- `Customer` 1—N `CreditTransaction`. `User` 1—N `RefreshToken`.

### 9.3 Campi/invarianti notevoli
- `Order.clientOrderId` **unique** → idempotenza ordini offline.
- Timestamp ciclo su `Order` (placedAt/sentAt/servedAt/paidAt) e `OrderItem`
  (sentAt/startedAt/readyAt/servedAt) per le statistiche tempi.
- `OrderItem.station` denormalizzata (BAR/TAVOLA_CALDA).
- `StockItem`: quantity, reorderLevel, parLevel (unità base).
- `StockMovement.type`: LOAD/WASTE/RETURN/PHYSICAL/SALE/RECEIPT (audit trail).
- `SupplierProduct`: packSize (unità base/confezione), packPriceCents, leadTimeDays, preferred.
- `Customer.balanceCents` > 0 = il cliente deve al locale; `limitCents` (0 = nessun limite).

### 9.4 Migrazioni
`20260722_inventory_suppliers`, `20260722_purchase_orders`,
`20260722_stations_timing_credit`, `20260727_auth_entitlements`
(passwordHash + RefreshToken + VenueAddon). Scritte a mano, idempotenti
(`IF NOT EXISTS`, FK guardate). Per Supabase: `prisma/seed/schema_supabase.sql`.

---

## 10. Flussi di dominio

### 10.1 Macchina a stati ordine (`orders/orders.routes.ts`)
`DRAFT → SENT → IN_PREPARATION → READY → SERVED → PAID`, con `CANCELLED` da quasi
ovunque prima del completamento. `canTransition(from,to)` valida; ogni transizione
scrive i timestamp coerenti su ordine e righe. La creazione parte già in `SENT`
(comanda inviata) con instradamento per postazione.

### 10.2 Scarico magazzino automatico
Alla creazione ordine, per ogni riga: se il prodotto ha **distinta base** scala gli
ingredienti (`RecipeItem`), altrimenti scala sé stesso — tramite `recordMovement`
(tipo `SALE`, con `orderId`). La vendita non si blocca su giacenza insufficiente:
registra il delta reale.

### 10.3 Riordino (`suppliers/reorder.logic.ts`)
`computeReorder`: se `quantity ≤ reorderLevel`, propone di riportare al livello target
(`parLevel` o `reorderLevel`); acquisto in confezioni (`packs = ceil(deficit/packSize)`).
La versione AI alza dinamicamente il target con la previsione consumi.

### 10.4 Board KDS (`GET /orders-tables/board`)
Raggruppa le righe attive per postazione con tempi trascorsi; `?station=BAR|TAVOLA_CALDA`
filtra. Le webapp KDS consumano questo endpoint (oggi con dati demo).

---

## 11. API REST (sintesi, base `/api/v1`)

- **Auth** (pubbliche): `POST /auth/login`, `/auth/login-pin`, `/auth/refresh`, `/auth/logout`.
- **Entitlement**: `GET /me/entitlements`.
- **Ordini/tavoli**: `GET /orders-tables/tables`, `POST /orders-tables/tables`,
  `POST /orders-tables/tables/:id/sessions`, `POST /orders-tables/orders`,
  `PATCH /orders-tables/orders/:id/status`, `PATCH /orders-tables/order-items/:id/status`,
  `GET /orders-tables/board`, `GET /orders-tables/orders`, `GET /products`.
- **Inventario**: `GET /inventory/stock`, `/inventory/low-stock`, `POST /inventory/movements`,
  `GET /inventory/movements`, `PATCH /inventory/stock/:productId/levels`.
- **Fornitori/acquisti**: `GET/POST/PATCH /suppliers`, `GET/POST /suppliers/:id/listings`,
  `GET /suppliers/reorder-proposals`, `POST /suppliers/reorder-proposals/ai`,
  ciclo `PurchaseOrder` (bozza→inviato→ricevuto) + ricezione merce.
- **Crediti**: `credit/*` (addebito/pagamento/rettifica, saldo).
- **Stats**: `stats/*` (tempi di preparazione, percentili).
- **AI**: `GET /ai/status`, `POST /ai/upsell`, `POST /ai/marketing-copy`
  (gated su modulo `ai`).

Tutte protette (tranne auth/health) da `devAuth` + RBAC/entitlement.

---

## 12. Frontend

### 12.1 Webapp nuove (HTML self-contained, `apps/web-*`)
- **web-owner**: analytics (incasso, scontrino medio, coperti, tempi prep, rotazione,
  costo lavoro), grafici SVG, top prodotti, scorte basse; sezione forniture/pagamenti/
  cassa dipendenti/crediti-debiti.
- **web-kds-bar** / **web-kds-kitchen**: KDS a colonne con invecchiamento a colori,
  bump, suono, auto-refresh, filtro postazione.
- **web-waiter**: mobile-first — tavoli, presa ordine offline-first (`clientOrderId`),
  incasso, turni/time table + timbratura, notifiche, chat team+proprietario.
- In testa a ogni file gli endpoint reali; `API_BASE`/token per passare dai dati demo
  a quelli reali. `apps/shared/menu.js` (generato) allinea il menu delle app al DB.

### 12.2 Preesistenti
- **dashboard** React+Vite (OrdersBoard, PrepTimeStats, Credit, Inventory, Suppliers,
  PurchaseOrders) con `api.ts` (header dev, ruolo OWNER).
- **employee-mobile** React Native/Expo (KDS screen).

---

## 13. Catalogo / menu

- `apps/api/prisma/menu.data.ts`: **161 prodotti** (prezzi in centesimi), sezioni
  Colazione/Bancone, Tavola calda, Bibite/Liquori, Birre, Bollicine, Cocktails,
  Cocktails analcolici, Gin, Whisky, Rum. Codici deterministici e univoci per sezione.
- Import idempotente (chiave `venueId+code`) su venue `venue_piazzetta` — stesso id
  usato dagli header dev delle app.
- Voci a range di prezzo impostate al **limite inferiore** (da confermare): Caffè
  shakerato, Centrifughe, Tortino, Bibite in lattina, Succhi di frutta, Frullati.

---

## 14. Sicurezza & GDPR

- Denaro in centesimi; nessuna chiave nel repo (`.env.example` di riferimento).
- JWT firmati; refresh token solo come hash; password/PIN con scrypt.
- Input AI **anonimizzati** (solo ID/etichette). Immagini webcam previste **on-prem**
  (modulo vision) — al cloud solo eventi/etichette.
- **Da fare in produzione**: `JWT_SECRET` robusto, rotazione delle chiavi/segreti,
  RLS su Supabase se si espone PostgREST, rate limiting e audit su cassa/contabilità.

---

## 15. Configurazione (env principali)

`DATABASE_URL`, `PORT`, `NODE_ENV`; `JWT_SECRET`, `JWT_ACCESS_TTL_SEC`,
`JWT_REFRESH_TTL_SEC`; `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_MODEL`,
`ANTHROPIC_MODEL`, `AI_ROUTE_<TASK>`, `AI_MAX_RETRIES`, `AI_TIMEOUT_MS`,
`AI_MONTHLY_BUDGET_CENTS`, `AI_CACHE_TTL_MS`, `AI_FORECAST_SAFETY_DAYS`; `REDIS_URL`.

---

## 16. Testing & verifica

Nessun framework: asserzioni a runtime con `node --experimental-strip-types` e un
resolver hook per gli import estensionless (`tests/ts-resolve.mjs`).
- `tests/ai.test.mts` — **36/36** (routing, fallback, retry, cache, budget, forecast).
- `tests/auth-queue-entitlement.test.mts` — **38/38** (JWT, password/PIN, entitlement,
  cache TTL, coda, AuthService end-to-end con Prisma mockato).
- `tests/verify*.mjs` — logica preesistente (stazioni, tempi, crediti, macchina a stati).

Nota: type-stripping non supporta le "parameter properties" → i costruttori usano
campi espliciti. Typecheck completo e test d'integrazione col DB vanno eseguiti in
locale con le dipendenze installate.

---

## 17. Build & deployment

- `apps/api`: `npm install` → `prisma generate` → `prisma db push` (o `migrate deploy`)
  → `npm run db:seed:menu` (o import SQL) → `npm run dev` / `build` + `start`.
- Import menu Supabase: SQL Editor con `seed/menu_import_supabase_clean.sql` (tutto-in-uno).
- Produzione consigliata: Redis attivo (coda + cache entitlement), `tryEnableBullmq()`
  in `index.ts`, provider AI configurati, `JWT_SECRET` sicuro.

---

## 18. Debito tecnico / prossimi passi

Vedi `TODO.md`. In sintesi: collegare le webapp al DB reale; costruire i moduli
backend ancora solo-UI (`cash-treasury`, `chat`, `staff-shifts`, `cashier-pos` con
scontrino fiscale IT, `vision`); Redis/BullMQ e cache entitlement in produzione;
Billing (Stripe) → `Venue.plan`/`VenueAddon`; real-time WebSocket per KDS/notifiche;
osservabilità, rate limiting, backup cifrati, i18n `Europe/Rome`.
