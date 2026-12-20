# NEXUS WMS

A single-organization warehouse management system and executable polyglot-persistence case study. Manage heterogeneous products and suppliers, track inventory by site and rack, process transfers and orders, and approve replenishment without automatically placing vendor orders.

## Start locally

Install Docker Desktop with Linux containers and Compose v2 or newer. Run these commands at the repository root. No host PostgreSQL, MongoDB, Python or Node installation is needed to run the application.

```sh
docker compose up --build
```

Open **[NEXUS WMS](http://127.0.0.1:8090)** · [API explorer](http://127.0.0.1:8090/api/docs) · [Health](http://127.0.0.1:8090/api/health).

| Demo administrator | Password |
|---|---|
| admin@nexus.test | NexusDemo!42 |

These are local demonstration defaults only. Create managers in **Settings → New user**. Managers can read all sites, edit inventory, transfer, fulfill orders, request replenishment and receive approved stock. Only admins maintain master data, grant access and approve requests.

PostgreSQL 17 and MongoDB 8 start on the private Compose network. FastAPI waits for both, creates tables, triggers, indexes and validators and initializes the demo. Nginx serves the production React bundle and proxies HTTP and WebSocket requests after API readiness. Only the loopback web port is published. The initial image downloads and production build can take several minutes.

```sh
docker compose up --build -d --wait
docker compose ps
docker compose logs --tail=60 api
docker compose down
```

The last command stops the project and **retains** both named volumes. Use [the environment example](.env.example) as a local .env before first boot to change WEB_PORT, DB_PASSWORD, ADMIN_PASSWORD, JWT_SECRET, SEED_SIZE, SEED_WAREHOUSES or SEED_NUMBER. A blank signing secret generates a random key per process; restarts invalidate sessions. Password initialization only runs on empty stores. Changing the environment later does not rotate stored passwords. Never commit secrets.

## Demonstration path

1. **Overview**: inspect real-time totals, site distribution, recent movements, alerts and queue. Change the period and switch the flow chart to valuation, units or turnover. Scope reads with the warehouse selector.
2. **Products**: search for attribute `dimensions.width` with value `120`, then `size` with value `XL`. Inspect the different JSON structures. Add a product with its vendor and policy; a zero balance is registered for each warehouse.
3. **Inventory**: receive units at one location. The movement ledger and analytics now reflect that posting. Select the site in **Warehouse 3D**, inspect its rack, orbit, zoom and try the overhead view. Rack color represents the worst stock status; blue denotes selection. Carton counts are illustrative and capped; the detail panel is authoritative.
4. **Transfers**: choose two sites and available items, save the draft, then process. Compare the paired signed ledger entries. Network units stay constant. A second processing attempt is rejected.
5. **Orders**: create a multi-line customer draft and process it. Issue enough stock to cross a threshold. Review the recommendation under **Replenishment**, request it, approve as admin, then record receipt only when delivered.
6. Review **Analytics**, **Activity logs**, and the SQL and Mongo demonstrations below. Activity logs track application commands; the stock ledger tracks individual deltas, including generated history.

## Data lifecycle

Defaults: four Moroccan sites, 24 racks per site, 240 products, five categories, ten suppliers and 60 days of operating history. The Python generator uses a fixed random seed for product UUIDs, quantities and attributes. Timestamps are relative to the run. Each opening and subsequent movement follows the ledger trigger. Generated categories, suppliers and products live in MongoDB. Stock and business documents live in SQL.

For a different initial dataset, set SEED_SIZE (0–10,000), SEED_WAREHOUSES (1–6) and SEED_NUMBER in .env **before first start**. A zero size creates only users and schema. On an empty network with auto-seeding disabled, run the explicit generator:

```sh
docker compose exec api python -m app.seed --products 500 --warehouses 5 --seed 42
docker compose exec api python -m app.seed --movements 100 --seed 87
```

The first command populates both engines once. Repeating initial seeding on an initialized dataset is a no-op; use a fresh project for a different dataset. The second command adds 100 inbound ledger entries. Refresh the browser after CLI changes. Do not change generator parameters midway through an interrupted initial load.

**Destructive reset of this project's two databases** (only for disposable data; this also removes users, audits and generated operations):

```sh
docker compose down --volumes
docker compose up --build -d --wait
```

## Architecture and evidence

- [Phase 1 proposal and roadmap](docs/architecture.md)
- [Database comparison, schema, transaction, analytics and live queries](docs/database-design.md)
- [Consistency boundaries, retry and failure recovery](docs/synchronization.md)
- [API contract and runnable transfer example](docs/api-documentation.md)
- [Backend, browser and concurrency tests](docs/testing.md)
- [SQL bootstrap](backend/app/schema.sql) · [Mongo validators](backend/app/db.py) · [seed CLI](backend/app/seed.py) · [transaction service](backend/app/operations.py) · [browser application](frontend/src) · [3D renderer](frontend/src/three/Scene.tsx)

### Consistency in brief

A product UUID is the only cross-store key. A pending Mongo document is a durable registration intent. SQL commits the reference and balances before publication. Retirement fences writes in SQL first; a periodic reconciler finishes incomplete publication and archive steps. PostgreSQL does **not** commit MongoDB operations. The stock ledger is append-only, balances are updated by a posting trigger and commands acquire ordered row locks. Socket notifications trigger fresh reads after commit.

## Operating limits

This is a local academic deployment, not a hardened multi-tenant service. Keep the web binding local. Before external use add TLS, authenticated MongoDB, least-privilege SQL roles, managed secrets, sign-in throttling, database migrations, monitoring, backups and restore exercises. The demo uses a privileged SQL connection to bootstrap and create temporary test databases. A single API worker owns WebSocket fan-out. Catalog writes and SQL audit are not atomically coupled. Stock views and work queues load network snapshots and paginate client-side; use server-side paging, query caches and incremental events for large networks. The 3D bundle loads separately and uses one instanced batch, on-demand rendering and an accessible rack list. No cross-site reservations, lot/expiry tracking, historical price ledger, external procurement or multi-currency accounting are implied.
