# --- Database ---
DATABASE_URL="postgresql://user:password@localhost:5432/lapiazzetta?schema=public"
PORT=3000
NODE_ENV=development   # in "production" gli header dev di auth sono disattivati

# --- Auth (JWT HS256) ---
JWT_SECRET=            # OBBLIGATORIO in produzione: stringa lunga e casuale
JWT_ACCESS_TTL_SEC=900       # access token: 15 min
JWT_REFRESH_TTL_SEC=2592000  # refresh token: 30 giorni

# --- Coda job / cache (opzionale) ---
# Se impostata e il pacchetto bullmq è installato, la coda usa Redis;
# altrimenti resta in-memory (dev/test).
REDIS_URL=

# --- AI (OpenAI + Anthropic) ---
# Le chiavi NON vanno committate. In produzione leggerle da un vault.
OPENAI_API_KEY=
ANTHROPIC_API_KEY=

# Modelli (override opzionale)
OPENAI_MODEL=gpt-4o-mini
ANTHROPIC_MODEL=claude-3-5-haiku-latest

# Base URL (override per proxy/gateway o test)
# OPENAI_BASE_URL=https://api.openai.com/v1
# ANTHROPIC_BASE_URL=https://api.anthropic.com/v1

# Routing per task: openai | anthropic (se assente si usa il default del codice)
# AI_ROUTE_UPSELL=openai
# AI_ROUTE_DEMAND_FORECAST=anthropic
# AI_ROUTE_MARKETING_COPY=anthropic
# AI_ROUTE_SHIFT_SUGGESTION=anthropic
# AI_ROUTE_WEBCAM_CLASSIFY=openai

# Affidabilità e costi
AI_MAX_RETRIES=2
AI_TIMEOUT_MS=20000
AI_MONTHLY_BUDGET_CENTS=0   # 0 = illimitato
AI_CACHE_TTL_MS=600000      # cache task deterministici (10 min)
AI_FORECAST_SAFETY_DAYS=3   # copertura di sicurezza nel riordino predittivo
