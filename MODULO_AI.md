# Modulo AI — OpenAI + Anthropic (v0.7)

Introduce l'`AiService` descritto nell'architettura: un'astrazione unica sui due
provider cloud (OpenAI e Anthropic) con routing per task, fallback tra provider,
retry, budget e cache. Prima integrazione di dominio: **riordino predittivo**,
**upsell** e **generazione contenuti marketing**.

Nessuna nuova dipendenza: le chiamate usano `fetch` nativo verso gli endpoint HTTP
ufficiali (stessa filosofia "nativa" del resto del progetto).

## 1. Componenti (`src/ai/`)

- `ai.logic.ts` — **logica pura** (nessuna I/O): routing/`providerChain`, `backoffDelays`
  (esponenziale + jitter), `BudgetTracker`, `estimateCostCents`, costruzione prompt per
  task, parsing JSON tollerante, `forecastTargetLevel` (fusione previsione → riordino).
- `ai.config.ts` — configurazione da `process.env` (chiavi, modelli, routing per task,
  budget, timeout, cache). Le chiavi non stanno mai nel repo; vedi `.env.example`.
- `ai.provider.ts` — **integrazione reale**: `callOpenAI` (Chat Completions) e
  `callAnthropic` (Messages) via `fetch`, con timeout (`AbortController`) e
  `ProviderError` che distingue errori ritentabili (429/5xx/rete) da permanenti (401/400).
- `ai.service.ts` — orchestrazione: routing per task → catena di fallback tra provider →
  retry con backoff sugli errori ritentabili → budget mensile → cache in-memory per i
  task deterministici. Helper tipizzati per ciascun task.
- `ai.routes.ts` — endpoint REST (auth dev + RBAC come gli altri moduli).

## 2. Task e routing

Task supportati: `upsell`, `demand_forecast`, `marketing_copy`, `shift_suggestion`,
`webcam_classify`. Ogni task ha un provider preferito, sovrascrivibile da env
(`AI_ROUTE_<TASK>=openai|anthropic`). Se il provider preferito fallisce con errore
ritentabile o non è configurato, si passa automaticamente all'altro. Input **sempre
anonimizzato** (solo ID/etichette) — coerente con la nota GDPR.

## 3. Endpoint (OWNER/MANAGER, salvo dove indicato)

- `GET  /api/v1/ai/status` — servizio abilitato + budget speso (per dashboard/paywall).
- `POST /api/v1/ai/upsell` *(anche WAITER)* — suggerimenti su un carrello dato il catalogo.
- `POST /api/v1/ai/marketing-copy` — varianti social/email nel tono richiesto.
- `POST /api/v1/suppliers/reorder-proposals/ai` — **riordino predittivo**: costruisce lo
  storico consumi dai movimenti `SALE` (finestra `windowDays`), chiede la previsione
  giornaliera all'AI, e **alza il livello target** del riordino quando la domanda prevista
  sull'orizzonte (lead time + copertura di sicurezza) supera la configurazione statica;
  riusa `computeReorder` e raggruppa per fornitore come la versione statica.

Se nessun provider è configurato gli endpoint AI rispondono `503 {aiEnabled:false}`;
se il budget mensile è esaurito, `429`.

## 4. Affidabilità e costi

- Retry con backoff esponenziale + full jitter, cap configurabile.
- Budget mensile (`AI_MONTHLY_BUDGET_CENTS`, 0 = illimitato): stima preventiva prima
  della chiamata e contabilizzazione a consuntivo dai token di risposta.
- Cache in-memory (`AI_CACHE_TTL_MS`) per `upsell`/`demand_forecast`/`webcam_classify`.
- **Nota produzione**: budget e cache sono per-processo; vanno spostati su Redis (già in
  roadmap) per il multi-istanza.

## 5. Verifica

`tests/ai.test.mts` — 36 asserzioni a runtime (Node ≥ 22, type-stripping) su logica pura
e orchestrazione con `fetch` mockato: routing, fallback dopo 401, retry dopo 503, cache
(rete chiamata una sola volta), budget e fusione forecast → riordino.

```
node --experimental-strip-types --loader ./tests/ts-resolve.mjs tests/ai.test.mts
```
