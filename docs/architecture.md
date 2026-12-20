# NEXUS WMS | Phase 1 design

The starting folder contains no application, schema or Git metadata. Use it as the monorepo root. Target: one organization, multiple warehouses, administrators and operations managers. Operators need accurate availability before promising stock, traceable fulfillment and purchase recommendations, not autonomous procurement.

## Runtime and trust boundaries
Browser → nginx (static React/TypeScript bundle, /api and /ws proxy) → FastAPI → private PostgreSQL and MongoDB volumes. Only nginx publishes a loopback port. FastAPI checks a signed, expiring session against the current SQL user and role. Admin maintains master data and users; both roles run operations. Keep deployment to one API process for in-memory socket fanout. Use SQL transactions per command, not per HTTP session. Clients refetch authoritative data after events and reconnect.

## Proposed SQL model
- roles(name PK) ← users(UUID, unique email, password hash, role, session version).
- warehouses(UUID, unique code, name, city, capacity) ← warehouse_locations(UUID, warehouse, zone, rack; unique warehouse/rack).
- product_refs(product UUID PK, lifecycle) only, no catalog mirror. stock_levels(warehouse, product PK pair, location, quantity >= 0); composite location FK enforces warehouse ownership.
- stock_transfers(UUID, source ≠ destination, status, created) ← transfer_items(transfer, product, positive units). orders(UUID, customer, warehouse, status, created) ← order_items(order, product, positive units).
- stock_movements(UUID, warehouse, product, signed delta, reason, actor, operation, timestamp) and audit_logs(actor, action, detail, timestamp). Index time and warehouse/product history. Serialize multi-line changes in stable warehouse/product order; throw on shortage to roll back all legs.
- replenishment_requests(UUID, warehouse, product, quantity, status) unique open request per pair. Suggestions derived from stock and catalog policy; approval explicit.

## Proposed Mongo model and consistency
categories {_id: UUID string, name}; suppliers {_id, name, email, phone, city}; products {_id, sku, name, description, category, supplier, price, attributes: object, supplier_info: object, minimum, maximum, threshold, reorder}. Unique SKUs, text and category/supplier indexes, wildcard attribute index. Validate shape at the database boundary. Electronics can store voltage, furniture nested dimensions, clothing size.

Mongo owns catalog truth. Use a recoverable lifecycle: insert a pending document before registering its SQL identity, activate after registration. Archive instead of erasing history; fence new operations in SQL before hiding a product. Reconcile incomplete transitions on restart and periodically with bounded retries and error logging. No cross-store ACID claim. Key risks: crash between writes, competing archive/receipt, duplicate submissions, stale reads, socket disconnects, expensive large lists and unavailable WebGL. Use idempotent keys, row locks, fresh checks at execution, pagination and a rack list fallback.

## Interface
Login → protected shell with global search, site scope, notifications, connection state and appearance. Overview: KPIs, flow, distribution, alerts and recent activity. Warehouses → details → 3D. Inventory → receipts/issues and ledger. Products → specifications, categories and supplier mapping. Suppliers → contacts and associated items. Transfers and Orders → multi-line drafts, review and execution. Replenishment → propose, approve and receive. Analytics → period and site comparisons. Activity → filterable audit. Settings → users, roles and preferences.

Lazy-load React Three Fiber. Map persisted locations to aisle/rack coordinates, shelf frames and instanced packages; color by availability, select to inspect actual quantities, orbit/zoom or interpolate to overhead. Mark receiving and dispatch areas. Keep the same selection available without WebGL.

## Delivery gates
1. Inspect tools and baseline; review design against ownership and failure cases.
2. Bootstrap schema, validators and repeatable sample data; exercise real engines.
3. Implement auth, catalog recovery, operations, reporting and events; verify API and failure paths.
4. Build typed shell, session handling and components; compile.
5. Connect pages and workflows; verify navigation and forms.
6. Integrate spatial view; check geometry selection and fallback.
7. Run isolated integration, concurrency and browser tests; repair regressions.
8. Rebuild Compose, verify health and publish runbook, queries, limitations and evidence.

## Implementation checkpoints

- Phase 1: empty repository and local tooling verified; designed the two-store model above.
- Phase 2: initialized real engines, validated document counts and ledger totals. Later optimized the generator with psycopg pipelining and varied event times.
- Phase 3: implemented [FastAPI](../backend/app/main.py), typed commands, catalog lifecycle, stock services, analytics, JWT, audit and WebSockets. Exercised real transactions and failure injection.
- Phase 4: built and type-checked [the React shell](../frontend/src/Shell.tsx) with shared API state, responsive navigation, appearance and reconnection.
- Phase 5: connected [dashboard](../frontend/src/Dashboard.tsx), [operational pages](../frontend/src/Pages.tsx) and [forms](../frontend/src/Forms.tsx) to the API.
- Phase 6: added [warehouse explorer](../frontend/src/Spatial.tsx), instanced rack geometry, projected labels and a parallel keyboard-accessible rack list.
- Phase 7: verified concurrency, simulated sync failure, browser workflows, mobile layout and raycasting. See [test evidence](testing.md).
- Phase 8: built the four-service deployment, checked health and fresh seeding, and verified the database examples. The [runbook](../README.md) describes scope and limits.
