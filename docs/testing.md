# Reproducible verification

Run from the repository root with the Compose stack healthy.

```sh
docker compose exec -T api python -m pytest -q -p no:cacheprovider
```

[Pytest suite](../backend/tests/test_system.py) creates an isolated, randomly suffixed database on both engines, seeds it through the lifespan hook, uses FastAPI TestClient and drops only those test databases in teardown. Requires PostgreSQL CREATE DATABASE permission. No SQLite or mock storage substitutes. Tests cover login, JWT revocation, manager restrictions, API validation, warehouse lifecycle, supplier editing, product document validation, attribute and supplier filters, shared UUIDs, recovery and bounded retry. One test forces a publication outage after SQL commit. Others race two eight-unit issues against ten units and two six-unit transfers against ten units. A deliberately short second line verifies rollback of the first. Ledger reconciliation checks each key rather than just the network sum. A WebSocket client observes a request, followed by approval and receipt.

## Browser

Node 22.12+ and Chrome. Run the following in [frontend](../frontend) after starting the application:

```sh
npm ci
npm test
```

Default: sign in with demo admin, check dashboard, filtered product details, all navigation, mobile overflow, WebGL labels and picking, overhead control and list view. Set ADMIN_PASSWORD if you changed the demo password. For bundled Chromium instead of installed Chrome, run `npx playwright install chromium` and set BROWSER_CHANNEL=chromium. WMS_URL overrides the origin.

To also execute the inventory-changing test **on disposable demo data**, in PowerShell:

```powershell
$env:WMS_WRITE_TESTS='1'
npm test
Remove-Item Env:WMS_WRITE_TESTS
```

The workflow posts a receipt, creates and completes a transfer and order, requests replenishment, approves and receives it. Use a freshly seeded default network with outstanding shortages. These are real operations, not rolled back. Screenshots and failure contexts are under the ignored test-results folder.

## Additional manual checks

- Log into two tabs. Issue stock below threshold in one. Check the other tab's live status, notification and shortage list.
- Compare /inventory units against the SQL occupancy query and run the zero-mismatch query in [database design](database-design.md).
- Inspect a rack, orbit, zoom, switch overhead and compare its units with the location endpoint. With hardware acceleration unavailable select Rack list.
- Restart Compose without removing volumes: original stock and audit history should remain. A blank JWT_SECRET rotates the signing key at process start, so sign in again.
- Use the browser's reduced motion setting and toggle the theme in Settings. Check narrow layouts with horizontal table scrolling.

This is functional and concurrency verification, not a load test, formal security review or recovery drill.

## Delivery verification

The Compose build and health gates completed for PostgreSQL, MongoDB, FastAPI and nginx. The production TypeScript/Vite build completed. Nine Pytest tests passed using real isolated PostgreSQL and MongoDB databases; one Starlette/AnyIO deprecation warning remained. All three Playwright scenarios passed in Chrome with write tests enabled, including a direct WebGL pick. The ledger comparison returned no mismatches after browser operations. A separate fresh CLI load verified 240 identical product UUIDs on both engines, 960 balances and 12,570 initial movements; the additive CLI then posted exactly 15 more receipts. Counts vary with generator settings and subsequent activity.

During testing an invalid SQL date alias was corrected. Browser inspection found a missing rack label and a raycast passing through the front rack to one behind it. The renderer now projects one shared overlay and stops propagation at the first hit. Production bundling warns about large chunks; the WebGL scene remains split out of the login and dashboard path.
