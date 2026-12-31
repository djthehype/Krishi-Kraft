# Krishi Kraft

A full-stack platform that tackles crop-residue (stubble) burning in Punjab and Haryana from two sides: it **shows where fires are burning**, and it gives farmers **a market for the straw** so burning it is not their only option.

![Hotspots page](app/docs/hotspots.png)

## What it does

**Hotspots**
- A map of satellite fire detections for Punjab and Haryana (Leaflet + OpenStreetMap, no API key needed), filterable by time window and district.
- Fires per day, the districts with the most detections and total fire intensity (FRP, in MW).
- **Real data:** with a free [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/api/map_key/) key the server pulls VIIRS detections every 6 hours. **Without a key it shows generated sample data and says so** in a banner on the page and in the API (`source: "sample"`).

**Marketplace**
- Farmers list straw they want to sell: tonnes, price per tonne (₹), district, availability.
- Buyers (pellet, packaging and bioenergy companies) browse by keyword, district, straw type, price and distance, and make offers, optionally at their own price.
- Farmers accept or reject. Accepting reserves the tonnes inside a transaction that locks the listing, so the same straw can never be sold twice.

**Incentives (simulated, no real payments)**
- *Individual targets:* tonnes sold this year unlock Bronze (10 t, 2%), Silver (50 t, 5%) and Gold (100 t, 8%) bonuses on the farmer's revenue.
- *Community profit share:* each district has a collection target. When the district reaches it, 1% of the district's sales revenue is shared among its farmers in proportion to tonnes sold.
- The farmer dashboard shows tier, progress to the next tier, district progress and earnings. The maths is a pure, unit-tested function.

**Impact:** tonnes diverted from burning and an estimate of CO₂ avoided, using a stated planning factor (about 1.46 t CO₂ per tonne of paddy straw burnt). It is an estimate, and the factor is shown next to the number.

**Roles:** farmer, buyer and admin (admins set district targets and see platform totals). Admin accounts cannot be self-registered.

## Security

- Passwords hashed with bcrypt (cost 12); login answers are identical for an unknown email and a wrong password.
- JWT in an `httpOnly`, `SameSite=Lax` cookie, never readable from JavaScript.
- All SQL is parameterised. Tests attempt SQL injection against login, listing search and hotspot filters.
- Zod validation on every endpoint, role-based access control, ownership checks on every listing and offer, rate-limited auth routes, `helmet` headers.
- No secrets in the code; configuration comes from environment variables.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 19, React Router, Vite, Leaflet, hand-written SVG charts and CSS |
| Backend | Node.js, Express 5, Zod, bcryptjs, jsonwebtoken |
| Database | PostgreSQL 16 (`pg`, raw SQL, transactions, row locks, Haversine distance in SQL) |
| Data | NASA FIRMS VIIRS active-fire detections |
| Testing | Node's built-in test runner + Supertest against a real Postgres (132 tests) |
| DevOps | Docker Compose, GitHub Actions CI, Railway |

## Live demo

**https://api-production-bda99de8.up.railway.app** (hosted on Railway; shows sample hotspot data). Log in with farmer `gurpreet@demo.org`, buyer `buyer@demo.org` or admin `admin@demo.org`, password `Password123`.

## Run it

Needs Docker.

```bash
cd app
docker compose up --build -d
docker compose exec api node scripts/seed.js   # demo farmers, buyers, listings and sample hotspots
```

Open <http://localhost:8081>. Demo logins (password `Password123`): farmer `gurpreet@demo.org`, buyer `buyer@demo.org`, admin `admin@demo.org`.

To use real fire data, get a free map key from NASA FIRMS and start the stack with `FIRMS_MAP_KEY=<key> docker compose up -d`.

### Deploying to Railway

Two services in one Railway project: managed **Postgres** and **api**. The api image is built from `app/Dockerfile`, which builds the React app and has Express serve it, so no separate web server is needed (Docker Compose still uses a separate nginx container).

```bash
railway up ./app --path-as-root --service api
```

Set on the api service: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `JWT_SECRET`, `NODE_ENV=production`, `PORT=4000`, `TRUST_PROXY=2` (Railway edge + Railway proxy), and optionally `FIRMS_MAP_KEY`. For a first deploy add `SEED_DEMO_DATA=true`, then remove it. The database is only reachable on Railway's private network.

### Local development

```bash
cd app && docker compose up -d db            # Postgres on :5434
cd server && npm install && npm run seed && npm run dev   # API on :4000
cd client && npm install && npm run dev                   # UI on :5173 (proxies /api)
```

### Tests

```bash
cd app/server && npm test
```

Covers auth and role checks, validation, SQL-injection attempts, marketplace search and radius filtering, offer rules, **concurrent accepts** (5 simultaneous accepts of 4-tonne offers on a 10-tonne listing: exactly 2 succeed and 2 tonnes remain), the incentive model, FIRMS parsing and request building, hotspot statistics, admin endpoints and the demo seed.

## Configuration

| Variable | Used by | Notes |
|---|---|---|
| `DATABASE_URL` | api | Postgres connection string |
| `JWT_SECRET` | api | long random string, required in production |
| `FIRMS_MAP_KEY` | api | optional; real satellite data instead of sample data |
| `TRUST_PROXY` | api | number of proxies in front of the API (1 with nginx in Compose; 2 on Railway). A wrong value makes rate limiting key on a proxy address instead of the visitor |
| `SEED_DEMO_DATA` | api | `true` loads demo data on boot, only if there are no users yet. `reset` **wipes** users, listings and offers and reloads the demo data on every boot; for resetting a demo, and to be removed right after |
| `STATIC_DIR` | api | folder with the built React app to serve (set in `app/Dockerfile`) |
| `API_UPSTREAM`, `DNS_RESOLVER`, `PORT` | client | nginx settings for the Compose client image; see `app/client/nginx.conf.template` |

## Architecture

```
React SPA ──/api──▶ nginx ──▶ Express API ──▶ PostgreSQL
                                 │
                                 ├─ routes/      auth, hotspots, listings, offers, me, impact, admin
                                 ├─ middleware/  JWT cookie auth, Zod validation, error handling
                                 └─ services/    hotspots (FIRMS + sample data), incentives, impact, districts
```

### Design decisions worth knowing

- **No double-selling:** accepting an offer takes `SELECT … FOR UPDATE` on the listing row, re-reads the offer, checks the remaining tonnes and decrements them in one transaction. Concurrency tests cover accepting different offers and the same offer at once.
- **Idempotent data loading:** each detection has a deterministic key and inserts use `ON CONFLICT DO NOTHING`, so re-running a sync never duplicates data. A failed sync (bad key, rate limit) changes nothing, and real data only replaces sample data once real rows have been stored.
- **District of a detection** is the nearest district centre within 40 km. It is an approximation, not an administrative-boundary lookup.
- **Honest data labelling:** the API reports whether a response is `firms`, `sample` or `mixed`, and the UI shows it.

## Limitations

- Offers and incentives are simulated: there are no payments, contact details or logistics.
- Fire detections show where satellites saw heat, not how much stubble was burnt, so the app reports detection counts and fire intensity, not tonnes burnt.
- The district list covers the main paddy-belt districts of Punjab and Haryana only.
- No email verification, password reset or notifications yet.
- The FIRMS client is tested against fixtures in the documented response format. CI does not call the live API because that needs a key.

## Legacy prototype

The original Java servlet/JSP + MySQL prototype (2024 hackathon) is kept in [`legacy/java-prototype/`](legacy/java-prototype/) for history only, clearly marked as insecure and not for use. It stored plain-text passwords, had a hard-coded admin login, showed a map of six hard-coded sample circles and had no marketplace or incentive logic. That is what this rewrite replaces. Credentials that were committed to it have been removed from the current files.
