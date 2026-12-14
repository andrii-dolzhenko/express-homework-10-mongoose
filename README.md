# Express Studio · Homework 09 · Docker & MongoDB

Express Studio runs the existing Express application and MongoDB in two Docker Compose services. The project retains the CRUD workspace, cursor streaming, pagination, aggregation, Passport authentication, sessions, Pug/EJS pages and light/dark themes from previous assignments.

The project continues to use the native MongoDB Node.js driver from HW-08. This assignment focuses on Docker integration, so no migration to Mongoose or additional ODM is required.

## Quick start

Prerequisites: Docker Engine with Docker Compose with support for `up --wait` (Docker Desktop on macOS/Windows), Git and a free local port 3000. No MongoDB Atlas account, local MongoDB installation, `.env` file or local Node.js dependencies are required for the Docker setup.

For a basic foreground launch from the repository root:

```bash
docker compose up --build
```

Press Ctrl+C to stop the services. For a detached launch with explicit readiness checks, use:

```bash
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 180
docker compose ps
curl -fsS http://localhost:3000/
```

Expected welcome message: `Welcome to Express Studio - Docker and MongoDB`. Both services should be healthy.

Open [Dashboard](http://localhost:3000/demo) or [Database Workspace](http://localhost:3000/articles/database). The database is initially empty. Load the optional demonstration dataset:

```bash
docker compose exec -T app node scripts/seed-database.mjs
```

The seed script inserts 20 sample articles (six authors, five categories). Repeating it does not overwrite existing records or create duplicate IDs. It is restricted to the HW-09 Docker database.

## Homework requirements

| Requirement | Implementation |
|---|---|
| Express application | `src/app.mjs`, `src/server.mjs` |
| Dockerfile | `node:lts`, `/app`, dependency installation from `yarn.lock`, source copy, port 3000, exec-form CMD |
| Compose services | `app` and official `mongo:8.0` |
| Database connection | `MONGODB_URI=mongodb://mongo:27017`, `MONGODB_DB_NAME=express_studio_hw09` |
| Startup order | `depends_on` with MongoDB healthcheck |
| Source synchronization | Read-only bind mount `./src:/app/src` |
| Automatic updates | Node.js `--watch` in Compose |
| Persistent database | Named volume `mongodb_data` mounted at `/data/db` |
| Browser verification | HTTP welcome and interactive dashboard on port 3000 |

## Architecture

```mermaid
flowchart LR
  Browser[Browser localhost:3000] --> App[Express app:3000]
  Source[Local src] -->|Bind mount| App
  App -->|mongodb://mongo:27017| Mongo[MongoDB]
  Mongo --> Volume[(mongodb_data)]
```

The application listens on `0.0.0.0` inside the container, while Compose publishes port 3000 on host loopback only. MongoDB has no published host port. Dependencies are installed inside the Linux image, not mounted from the host. The image runs as the non-root `node` user; Compose uses an init process for signal handling. The standalone image CMD starts the server without watch mode; Compose overrides it for development.

The tested local environment was ARM64, Docker Engine 29.10.1, Compose 5.8.1, Node.js 26.15.0 in `node:lts`, Yarn 1.22.22 and MongoDB 8.0. The LTS tag can resolve to newer versions over time. GitHub Actions also runs the inherited Node.js 24 regression suite.

## Development and persistence

With Compose running, open `src/controllers/root.mjs` and temporarily change the welcome text. Save and refresh [localhost:3000](http://localhost:3000/). The Node.js process reloads automatically; `docker compose ps -q app` should show the same container ID. Restore the original text afterwards. Changes outside `src`, including dependencies and Dockerfile, require rebuilding with `docker compose up --build -d --wait`.

To verify persistence after seeding:

```bash
curl -fsS 'http://localhost:3000/articles/database/paginated?sort=_id&order=asc&limit=100&skip=0' > /tmp/hw09-before.json
docker compose down
docker compose up -d --wait --wait-timeout 180
curl -fsS 'http://localhost:3000/articles/database/paginated?sort=_id&order=asc&limit=100&skip=0' > /tmp/hw09-after.json
diff /tmp/hw09-before.json /tmp/hw09-after.json
```

An empty diff confirms unchanged document contents for the sample collection. `docker compose down` preserves the named volume. **`docker compose down -v` deletes the database volume and its contents**; use only when deliberately resetting a disposable environment.

For shutdown verification, run `docker compose stop app`, inspect `docker compose logs --tail=20 app` for `[SERVER] Shutdown complete`, then use `docker compose up -d --wait` to resume.

## API and interactive workspace

All database paths below are relative to `/articles/database`.

| Method and path | Operation |
|---|---|
| GET `/` | Server-rendered document workspace |
| GET `/search` | Bounded search and projection |
| GET `/cursor` | Incremental NDJSON stream |
| GET `/paginated` | Sorted, bounded page |
| GET `/stats` | Aggregation and category distribution |
| POST `/` or `/many` | Insert one or multiple articles |
| PATCH `/:id` or `/many` | Update one or multiple articles |
| PUT `/:id` | Replace one article |
| DELETE `/:id` or `/many` | Delete one or multiple articles |

Documents contain `_id`, `title`, `description`, `category`, and `author`. Reads support exact-match title/category/author filters; search, cursor and pagination support field projection. Cursor and pagination support `_id`, `title`, `category`, and `author` sorting with an ObjectId tie-breaker. Cursor limit: 1–10,000; pagination limit: 1–100, skip: 0–10,000. Aggregation returns counts, unique authors/categories, mean articles per category and up to 20 category groups. Writes require a Passport session, JSON content type and `X-Database-Request: true` header; cross-site requests are rejected. Batches contain 1–50 articles; writes use allowlisted fields and exact-match filters rather than client-supplied MongoDB operators. Register or log in through `/demo` to use the write controls. The inherited REST routes `/users`, `/articles`, `/session`, `/theme`, `/auth/*` and `/protected` remain available.

Examples after seeding:

```bash
curl -fsS 'http://localhost:3000/articles/database/stats'
curl -fsS 'http://localhost:3000/articles/database/paginated?sort=_id&order=asc&limit=5&skip=0'
curl -fsS -N 'http://localhost:3000/articles/database/cursor?category=Docker&limit=3'
```

On an unchanged seed dataset, statistics are 20 articles, 6 authors, 5 categories and an average of 4 articles per category. Pagination returns five documents; the cursor example returns three newline-delimited JSON records.

## Testing

Run the full Vitest regression suite inside the running app container:

```bash
docker compose exec -T app yarn test --maxWorkers=2
```

The 790 tests in 32 suites passed in the local Docker environment on December 10, 2026 after the authentication logging and final CRUD smoke assertion changes. Final CI results are reported by GitHub Actions rather than assumed from local tests.

### Local quality evidence (December 10, 2026)

| Check | Result |
|---|---|
| Vitest regression in Docker | 790/790 tests, 32/32 suites |
| V8 coverage (files included in the report) | Statements 96.58%; branches 93.15%; functions 100%; lines 97.53% |
| Yarn audit (production dependencies) | 141 packages; 0 reported vulnerabilities |
| Yarn audit (all dependencies) | 301 packages; 0 reported vulnerabilities |
| W3C Nu HTML Checker (static preview) | 10/10 pages; 0 errors and 0 warnings |
| W3C CSS Validator (manual web interface, static preview) | 3/3 stylesheets; 0 errors |

The CSS API returned HTTP 500; the CSS result above is from manual web-interface validation, not the API. Yarn audit covers package advisories, not the operating-system packages in Docker images.

The following host-side smoke scripts require Bash, curl and Node.js. Run against the local coursework environment only. The Docker smoke script expects an unchanged 20-document seed dataset; the CRUD smoke script creates uniquely labelled temporary articles and removes them on success. If a write fails, the script attempts to remove only its own temporary articles; inspect the printed temporary author if cleanup fails. The lifecycle smoke script temporarily edits and restores the root controller, stops and recreates containers without deleting volumes. Run it only against the unchanged sample dataset and do not edit the controller concurrently.

```bash
bash scripts/smoke-docker.sh
bash scripts/smoke-crud.sh
node scripts/smoke-lifecycle.mjs
```

The locally verified integration scenarios include two healthy containers, the root welcome response, eight explicit HTTP 200 route checks, seed idempotency, live aggregation/pagination, hot reload with unchanged container ID and restart count, preservation of all 20 documents after container recreation, and graceful shutdown with exit code 0. Historical HW-08 benchmark data is labelled separately in `docs/benchmark/README.md` and is not a Docker performance claim.

## Static GitHub Pages preview

The [static preview](https://andrii-dolzhenko.github.io/express-homework-09-docker-mongodb/) is the intended Pages publication URL; it requires a successful deployment. It uses sample documents and disables live API/auth/session controls. It does not run Express or MongoDB on GitHub Pages. Theme switching works locally in the browser.

Generate and validate the preview inside Docker:

```bash
docker compose exec -T app node scripts/build-pages-preview.mjs
docker compose exec -T app node scripts/check-pages-preview.mjs
```

The output is `.pages-dist` inside the container. The Pages workflow builds its own static artifact. The CI workflow checks JavaScript syntax, native regression tests, Docker build/startup, container regression, live database reads and writes, hot reload, graceful shutdown, data persistence, and static preview generation. CI removes its disposable volumes after testing.

## Security and scope

This is an isolated development/coursework environment, not a production deployment. MongoDB has no authentication and is not published to the host. Do not expose the Compose stack to untrusted networks. Accounts and sessions use in-memory storage and do not survive app restarts; only MongoDB documents persist. The workspace is shared among authenticated users. The inherited demo Basic header check on legacy REST routes validates header format only; it is not credential verification. MongoDB write routes use Passport session authentication. Production deployments would require database credentials, persistent account/session storage, TLS and an appropriate authorization model. `.env` and local secrets are excluded from Git and the image build context.

## Project layout

- `Dockerfile`, `docker-compose.yml`, `.dockerignore`: container configuration.
- `src/`: Express server, routes, controllers, views, assets and tests.
- `scripts/`: seed, smoke tests, and static preview generation/validation.
- `.github/workflows/`: regression, integration and Pages workflows.
- `docs/benchmark/`: historical benchmark evidence from HW-08.

Educational project · Andrii Dolzhenko · 2026.
