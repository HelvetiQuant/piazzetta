# TODO — La Piazzetta

Stato al 2026-07-27 (dopo v0.9.0). Priorità: **P0** blocca il resto · **P1** valore alto · **P2** dopo.

## Fatto ✅
- AiService reale (OpenAI + Anthropic) con routing/fallback/retry/budget/cache — **OpenAI nativo di default**. (v0.7)
- Auth JWT HS256 reale, login email/PIN, refresh con rotazione/revoca; middleware guard. (v0.8)
- Coda job (in-memory, adapter BullMQ/Redis lazy). (v0.8)
- Entitlement/paywall: piani Start/Pro/Enterprise + add-on, `/me/entitlements`, gating modulo AI. (v0.8)
- 4 webapp: proprietario (analytics), KDS bar, KDS cucina, cameriere (+chat/turni UI). (v0.9)
- Import menu: 161 prodotti nel DB (Supabase), schema completo generato. (v0.9)

## P0 — Collegare app ↔ database reale
- [ ] Impostare `DATABASE_URL` (connection string Postgres di Supabase, con password) in `apps/api/.env`.
- [ ] `npm install` in `apps/api`; `npx prisma generate`; verificare che l'API parta contro il DB reale.
- [ ] Sostituire i dati demo delle webapp con le API reali (impostare `API_BASE` + token):
      prodotti dal menu importato, board KDS, tavoli, incassi.
- [ ] Correggere i 6 prezzi "a range" con i valori definitivi (UPDATE su `Product`).
- [ ] Seed di supporto: tavoli, giacenze (`StockItem`), fornitori/listini di esempio.

## P1 — Moduli backend mancanti (attualmente solo UI)
- [ ] **cash-treasury**: pagamenti a fornitori (cash/banca), scadenzario debiti, e **cassa
      dipendenti** per acquisti on-the-go con approvazione + notifica al proprietario.
- [ ] **chat**: canali team + diretta (WebSocket) per l'app cameriere e il proprietario.
- [ ] **staff-shifts**: dipendenti, disponibilità, turni, timbrature, monte ore; suggeritore
      turni AI (`AiService.task = shift_suggestion`, input anonimizzato).
- [ ] **cashier-pos**: chiusura conto → `PAID`, provider POS reale (Stripe Terminal/SumUp),
      scontrino fiscale IT (lotteria scontrini, corrispettivi telematici).
- [ ] **vision**: edge worker on-prem (webcam arrivo clienti) → evento `customer.arrival`.

## P1 — Infrastruttura
- [ ] Redis: attivare cache entitlement + `tryEnableBullmq()` in `index.ts` (coda su Redis).
- [ ] Billing: attivazione piani/add-on (Stripe Billing) → scrive `Venue.plan`/`VenueAddon`
      e invalida la cache entitlement.
- [ ] Real-time: WebSocket per board KDS e notifiche (oggi le app fanno polling/demo).

## P2 — Rifiniture
- [ ] Migrare le webapp da HTML self-contained a sorgenti React+Vite nel monorepo (se voluto).
- [ ] Ownership fine-grained (un cameriere vede solo i propri tavoli).
- [ ] Osservabilità (log strutturati, metriche), rate limiting, audit su cassa.
- [ ] Backup cifrati giornalieri + restore testato; hardening GDPR (retention, oblio).
- [ ] i18n e formato valuta/orari `Europe/Rome`.

## Sicurezza — da fare subito
- [ ] **Rigenerare la service key Supabase** condivisa durante il setup.
- [ ] Impostare un `JWT_SECRET` forte in produzione (il default è insicuro).
