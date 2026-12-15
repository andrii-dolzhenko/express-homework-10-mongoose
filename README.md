# Express Studio · Homework 10 · Mongoose ODM

An Express application refactored from the native MongoDB Node.js driver to Mongoose. The assignment introduces a schema-based Article model while preserving the existing REST API, server-rendered database workspace, authentication, cursor streaming, pagination, aggregation and Docker development environment.

## Quick start — Docker

Prerequisites: Git, Docker Engine and Docker Compose with `up --wait` support. Port 3000 must be free. Run all commands from the repository root. Docker does not require a local Node.js installation, Atlas account or `.env` file.

```bash
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 180
docker compose ps
curl -fsS http://localhost:3000/
```

Expected response: `Welcome to Express Studio - Mongoose ODM`.

Open the [dashboard](http://localhost:3000/demo), [database workspace](http://localhost:3000/articles/database) or [favicon preview](http://localhost:3000/demo/icon). Both containers should be healthy. To populate the initially empty Docker database with 20 demonstration articles:

```bash
docker compose exec -T app node scripts/seed-database.mjs
```

The seed uses validated Mongoose documents and `Article.bulkWrite()` with insert-only upserts. Repeating it does not overwrite existing documents or duplicate IDs. It deliberately accepts only `mongodb://mongo:27017` and `express_studio_hw10`; it is not an Atlas seed script.

Stop services with `docker compose stop` or remove containers with `docker compose down`. Both preserve the named database volume. **Do not use `docker compose down -v` unless you intend to delete the database contents.**

## Installation and MongoDB Atlas setup

For a host-based installation, use Node.js 24 (tested with 24.21.0) and Yarn Classic 1.22.22. Mongoose 9.13.4 is already declared in `package.json`; installing the native driver separately is unnecessary.

```bash
yarn install --frozen-lockfile --non-interactive
cp -n .env.example .env
```

Stop the Docker application first if it is occupying port 3000 (`docker compose stop app`). For Atlas:

1. Sign in to [MongoDB Atlas](https://cloud.mongodb.com/) and select an existing cluster or create a free cluster.
2. In Database Access, create a dedicated password-authenticated database user with `readWrite` privileges on `express_studio_hw10` only. Restrict cluster access as appropriate. The application needs permission to create the collection and its indexes.
3. In Network Access, allow your current public IP address. Avoid unrestricted IP access.
4. Select **Connect → Drivers → Node.js** and copy the SRV connection string. Replace the username and password placeholders with your database credentials; percent-encode special characters in the credentials.
5. Edit the local `.env` file (never commit it). Use the actual Atlas hostname in place of the example hostname below.

```dotenv
HOST=127.0.0.1
MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_ENCODED_PASSWORD@YOUR_CLUSTER.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB_NAME=express_studio_hw10
# SESSION_SECRET=replace-with-a-random-secret
```

```bash
yarn start
# Alternatively, use yarn dev for watch mode.
```

The server connects before accepting HTTP requests. Look for `[DATABASE] Mongoose connected`, then open <http://localhost:3000/articles/database>. For a local MongoDB installation instead of Atlas, retain the URI from `.env.example` and ensure MongoDB is running on port 27017.

A new Atlas database initially displays an empty state. To add a document, register or log in on `/demo`, open the Database Workspace, choose POST (single article), load an example and execute it. Refresh the document cards to see the persisted article. The same routes work with either database configuration; Docker Compose uses its own local database settings and does not forward Atlas credentials.

If startup fails, check the database user permissions, IP access list, URI, DNS/network connectivity and port 3000. The server logs a generic startup error rather than exposing the URI or raw driver errors. Stop the host server with Ctrl+C before restarting the Docker app.

## Homework requirements

| Requirement | Implementation |
|---|---|
| Add Mongoose | `mongoose: 9.13.4` in `package.json` and locked dependencies |
| Connect through Mongoose | `src/config/mongooseDatabase.mjs` |
| Model for each database collection | `src/models/Article.mjs` for the sole persistent collection, `articles` |
| Document schema, validation and indexes | Schema reference and indexes below |
| Replace direct driver access | `src/controllers/mongooseArticleReads.mjs`, `mongooseArticleWrites.mjs`, `scripts/seed-database.mjs` |
| Preserve existing functionality | Vitest regression and live integration checks |
| Display database documents | `GET /articles/database` and `src/views/articles/database.ejs` |

## Database connection and architecture

```mermaid
flowchart LR
  Browser[Browser] --> Routes[Express routes and middleware]
  Routes --> Controllers[Article controllers]
  Controllers --> Model[Mongoose Article model]
  Model --> Mongo[(MongoDB local or Atlas)]
  Controllers --> View[EJS workspace or JSON / NDJSON]
```

`src/server.mjs` calls `startServer()` with `connectMongooseDatabase()`. The connection module creates an isolated Mongoose connection, calls `openUri()` with the configured database name, binds the Article model and awaits `Article.init()` before HTTP startup. Collection creation and schema index creation are enabled; command buffering is disabled and server selection is bounded by a 10-second timeout. The model and database name are exposed via `app.locals.database`. Shutdown closes the HTTP server and destroys the Mongoose connection, including cleanup on startup failure.

The direct `mongodb` dependency and legacy driver controllers have been removed. MongoDB Driver remains an internal transitive dependency of Mongoose. All application database operations and seeding use the model. There is one persistent MongoDB collection; legacy demo users/articles and Passport sessions are in memory, not additional MongoDB collections.

## Article model — schema reference

Model: `Article`; collection: `articles`. Source: `src/models/Article.mjs`. Shared text field limits: `src/constants/articleFields.mjs`.

| Field | Mongoose type | Required | Validation |
|---|---|---|---|
| `_id` | ObjectId | Automatically generated unless supplied | Unique primary identifier; HTTP ID parameters require 24 hexadecimal characters |
| `title` | String | Yes | Trimmed, non-empty, max 120 characters |
| `description` | String | Yes | Trimmed, non-empty, max 2,000 characters |
| `category` | String | Yes | Trimmed, non-empty, max 60 characters |
| `author` | String | Yes | Trimmed, non-empty, max 100 characters |

Custom setters reject non-string values instead of silently casting them. Required and maximum-length validators reject invalid text after trimming. `strict: 'throw'` rejects unknown schema fields; `versionKey: false` prevents storing `__v`. Inserts use model validation; update and replacement controllers explicitly enable `runValidators: true` and disable upserts. Bulk seed documents are validated individually before `bulkWrite()`, since update operations in that API do not run document validators. These are application-level ODM constraints, not MongoDB collection-level JSON Schema rules. HTTP middleware additionally restricts input fields, filters, IDs and query parameters.

Example document as returned by the API:

```json
{
  "_id": "090000000000000000000001",
  "title": "Docker Fundamentals",
  "description": "Understanding images and containers.",
  "category": "Docker",
  "author": "Alex Morgan"
}
```

### Database indexes

| Index | Keys | Purpose |
|---|---|---|
| `_id_` | `{ _id: 1 }` | Unique document identity and default ordering (MongoDB default) |
| `title_1__id_1` | `{ title: 1, _id: 1 }` | Title filtering and stable title ordering |
| `category_1__id_1` | `{ category: 1, _id: 1 }` | Category filtering and stable category ordering |
| `author_1__id_1` | `{ author: 1, _id: 1 }` | Author filtering and stable author ordering |

The three compound indexes are declared on the schema. The ObjectId tie-breaker provides deterministic ordering for equal text values. Index presence was verified in Docker and Atlas. Execution plans for representative queries were additionally verified in Docker.

Inspect indexes in Docker:

```bash
docker compose exec -T mongo mongosh --quiet --eval 'db.getSiblingDB("express_studio_hw10").articles.getIndexes()'
```

### Index execution plans

Verified on December 15, 2026, using MongoDB 8.0.40 in Docker and the
existing 20-document dataset. Queries were executed through the Mongoose
Article model using `explain('executionStats')`.

Each query was tested with a forced natural scan, automatic query
planning and an explicit index hint.

| Filter | Returned | Natural scan: docs examined | Automatic: docs examined | Index hint: docs examined | Reduction |
|---|---:|---:|---:|---:|---:|
| title = Docker Fundamentals | 1 | 20 | 1 | 1 | 95% |
| category = Docker | 6 | 20 | 6 | 6 | 70% |
| author = Alex Morgan | 4 | 20 | 4 | 4 | 80% |
| Total | 11 | 60 | 11 | 11 | 81.67% |

All natural scans used `SORT` and `COLLSCAN`. Automatic and hinted
queries used `FETCH` and `IXSCAN` without a separate sorting stage.

The optimizer selected an index for all three representative queries.
For both automatic and hinted plans, `totalDocsExamined`,
`totalKeysExamined` and `nReturned` were equal.

Execution times ranged from 0 to 1 ms. This small dataset does not
support a reliable latency improvement claim or a general performance
benchmark. The results demonstrate index applicability and reduced
document scanning for the tested queries.

All nine query plans completed successfully. The collection retained
its 20 documents, and the Mongoose connection was closed.

## Data access refactoring

| Operation | Mongoose API |
|---|---|
| Workspace, search and pagination | `find()` with projection, sort, limit, optional skip, `lean().exec()` |
| Streaming | `find().lean().cursor()` with bounded batches and cursor cleanup |
| Statistics | `aggregate().exec()` |
| Insert | `insertOne()`, `insertMany()` |
| Update | `updateOne()`, `updateMany()` with validators |
| Replace | `replaceOne()` with validators |
| Delete | `deleteOne()`, `deleteMany()` |
| Seed | `bulkWrite()`, `countDocuments()` |

The controllers retain the existing HTTP response contracts, including string ObjectIds, acknowledged write results and bounded projections. The streaming controller handles backpressure, cancellation and cursor cleanup. Read errors use sanitized responses; a partial bulk-write failure is reported without automatically retrying the request.

## Database Workspace and API

`GET /articles/database` queries the Article model and renders the first 100 documents (ordered by ObjectId) using EJS. It displays the configured database name, document count, document cards, query controls, aggregation metrics and an HTTP inspector. Missing or invalid legacy text fields are handled safely. The E10 dashboard and workspace retain light/dark themes and responsive navigation.

All routes in this table are relative to `/articles/database`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | Server-rendered document page |
| GET | `/search` | Exact-match search, up to 100 results |
| GET | `/paginated` | Sorted page of documents |
| GET | `/cursor` | Incremental NDJSON stream |
| GET | `/stats` | Aggregated counts and category distribution |
| POST | `/`, `/many` | Insert one or multiple articles |
| PATCH | `/:id`, `/many` | Update selected fields |
| PUT | `/:id` | Replace an article |
| DELETE | `/:id`, `/many` | Delete articles |

Reads are public. Exact-match filters: `title`, `category`, `author`. Projection uses comma-separated `fields`, including exclusion with a minus prefix; `_id` is included by default. Cursor and pagination allow sorting by `_id`, `title`, `category`, or `author`, with `order=asc` or `desc`. Cursor limit: 1–10,000 (default 100); pagination limit: 1–100 (default 20), skip: 0–10,000 (default 0). Statistics include total articles, unique authors/categories, average articles per category and up to 20 category groups.

Examples after Docker seeding:

```bash
curl -fsS 'http://localhost:3000/articles/database/search?category=Docker&fields=title,category'
curl -fsS 'http://localhost:3000/articles/database/paginated?sort=_id&order=asc&limit=3&skip=0'
curl -fsSN 'http://localhost:3000/articles/database/cursor?category=Docker&fields=title,category&limit=3'
curl -fsS 'http://localhost:3000/articles/database/stats'
```

An unchanged seed dataset contains 20 articles, six authors, five categories and an average of four articles per category. The pagination and cursor examples each return three documents.

Writes require a Passport session, JSON content type and `X-Database-Request: true`. Cross-site writes are rejected. Batch inserts accept 1–50 articles. Bulk updates require non-empty `filter` and `update` objects; bulk deletes require a non-empty `filter`. Only allowlisted exact-match filters and article fields are accepted; client-supplied MongoDB operators are forbidden. The inherited `/users`, `/articles`, `/session`, `/theme`, `/auth/*` and `/protected` routes remain available.

## Testing and integration results

Run the local regression suite (no live database required):

```bash
yarn test --maxWorkers=2
yarn test:coverage --maxWorkers=2
```

Inside a running Docker environment:

```bash
docker compose exec -T app yarn test --maxWorkers=1
bash scripts/smoke-docker.sh
bash scripts/smoke-crud.sh
node scripts/smoke-lifecycle.mjs
```

The smoke scripts require Bash, curl and Node.js on the host. Use only the local coursework environment with the unchanged 20-document seed dataset. CRUD smoke checks create uniquely labelled temporary articles and attempt cleanup; inspect the temporary author if cleanup fails. The lifecycle script temporarily edits and restores the root controller and recreates containers without deleting volumes; do not edit that file concurrently.

### Verified development results — December 14, 2026

| Check | Observed result |
|---|---|
| Local regression after E10 branding | 865/865 tests, 39/39 suites |
| Final Docker regression after E10 branding | 865/865 tests, 39/39 suites |
| New Mongoose regression cases | 75 additional tests compared with HW-09 |
| Live model validation (Docker) | 15/15 checks, including invalid inserts, updates, replacement and cleanup |
| Docker smoke | Eight explicit HTTP checks, live search, pagination, aggregation and NDJSON passed |
| Authenticated CRUD | Seven write operations passed; temporary documents removed |
| Security smoke | Cross-site request 403, invalid payload/filter 400, post-logout write 401 |
| Seed idempotency | 20 inserted initially, zero on repeat |
| Index verification | Four indexes in Docker and four in Atlas |
| Atlas connection | Model initialization, count query and connection cleanup passed; database initially empty |
| Docker lifecycle | Hot reload without container recreation, graceful shutdown exit 0, identical 20 documents after restart |
| Static preview validation | 10/10 generated pages passed the project checker |
| V8 coverage (files included in the report) | Statements 96.55%; branches 92.96%; functions 100%; lines 97.68% |
| Mongoose Article model and connection coverage | 100% statements, branches, functions and lines |
| Yarn audit (production dependencies) | 147 packages; 0 reported vulnerabilities |
| Yarn audit (all dependencies) | 307 packages; 0 reported vulnerabilities |
| W3C Nu HTML Checker | 10/10 static pages; 0 errors and 0 warnings |
| W3C CSS Validator (manual web interface) | 3/3 stylesheets; 0 errors |
| Final Docker integration | Build, startup, regression, CRUD, hot reload, graceful shutdown and persistence passed |

The initial parallel Docker regression had one frontend streaming test timeout. Three isolated reruns and a full single-worker run passed without changing the timeout or disabling tests. Single-worker mode is recommended for resource-constrained Docker environments. The coverage, dependency advisory audit and standards validation results above were obtained from the HW-10 implementation. CSS validation was performed manually through the W3C web interface. Yarn audit covers package advisories, not operating-system packages in Docker images. GitHub Actions results are verified separately after publication.

Tested environment: host Node.js 24.21.0; Docker Node.js 26.15.0, MongoDB 8.0.40, Mongoose 9.13.4, Yarn 1.22.22, Vitest 5.1.2, ARM64. The Docker `node:lts` and `mongo:8.0` tags can resolve to newer builds.

## Docker development and persistence

Compose starts `mongo` before `app` using a healthcheck. The application runs as the non-root `node` user with an init process. The source is mounted read-only at `/app/src`; Node watch mode reloads the process when source files change. Dependencies and scripts outside the source mount require an image rebuild. Port 3000 is published only on host loopback; MongoDB has no published host port. The named volume `express-studio-hw10_mongodb_data` preserves the database separately from previous homework environments.

To verify persistence after seeding:

```bash
curl -fsS 'http://localhost:3000/articles/database/paginated?sort=_id&order=asc&limit=100&skip=0' > /tmp/hw10-before.json
docker compose stop
docker compose up -d --wait --wait-timeout 180
curl -fsS 'http://localhost:3000/articles/database/paginated?sort=_id&order=asc&limit=100&skip=0' > /tmp/hw10-after.json
diff /tmp/hw10-before.json /tmp/hw10-after.json
```

An empty diff confirms unchanged contents for the sample dataset.

## Static GitHub Pages preview

The intended [static preview URL](https://andrii-dolzhenko.github.io/express-homework-10-mongoose/) becomes available after successful Pages deployment. GitHub Pages does not run Express or MongoDB. The preview uses sample documents, disables live database/auth/session controls and supports browser-only theme switching.

```bash
node scripts/build-pages-preview.mjs
node scripts/check-pages-preview.mjs
```

Output: `.pages-dist`. GitHub Actions workflows run syntax checks, Vitest, Docker smoke and lifecycle checks, and static preview validation. CI removes only its own disposable test volumes. Pages builds and deploys a separate static artifact.

## Security and scope

This is a coursework application, not a production deployment. The local Docker database is unauthenticated and isolated from the host network. Keep `.env` and credentials out of Git, logs and screenshots. Accounts and sessions are in memory; MongoDB article documents alone persist. The database workspace is shared between authenticated users. The inherited demo Basic header check on legacy REST routes validates header format only, not credentials; database writes use Passport session authentication. Production use would require persistent account/session storage, appropriate authorization, database authentication and TLS.

## Project layout

- `src/app.mjs`, `src/server.mjs`: Express setup and server entry point.
- `src/config/`: Mongoose connection and server lifecycle.
- `src/models/Article.mjs`, `src/constants/articleFields.mjs`: schema and shared constraints.
- `src/controllers/mongooseArticleReads.mjs`, `mongooseArticleWrites.mjs`: model-based data access.
- `src/routes/databaseArticles.mjs`, `src/middlewares/databaseValidation.mjs`: API and input validation.
- `src/views/`, `src/public/`: server-rendered pages and browser assets.
- `src/__test__/`: inherited and HW-10 regression tests.
- `scripts/`: seed, smoke and static preview utilities.
- `Dockerfile`, `docker-compose.yml`: local container environment.
- `.github/workflows/`: CI and Pages workflows.
- `docs/benchmark/`: historical HW-08 measurements, not HW-10 performance results.

Educational project · Andrii Dolzhenko · 2026.
