# Service contract

The nginx origin exposes [Swagger](http://127.0.0.1:8090/api/docs) and [OpenAPI](http://127.0.0.1:8090/api/openapi.json). All routes below except login and health require `Authorization: Bearer <token>`. Use JSON bodies. IDs are UUIDs. The browser generates IDs for stock commands and business documents; retain them across retries.

| Verb and path under /api | Purpose |
|---|---|
| GET /health | SQL query and Mongo ping |
| POST /login, /logout | Login returns token and user; logout invalidates all sessions of that user |
| GET, POST /users; PUT /users/{id} | Admin: list, create, change role or disable. Cannot revoke one's own access. |
| GET, POST /warehouses; GET, PUT, DELETE /warehouses/{id} | Site details include rack totals; admin writes. Referenced sites cannot be deleted. |
| GET, POST /catalog/{categories or suppliers}; PUT, DELETE /catalog/{group}/{id} | Directory reads and admin maintenance |
| GET, POST /products; GET, PUT, DELETE /products/{id} | Active documents; admin creates, full edits and archive |
| GET /inventory?warehouse=UUID | Optional scope. Product catalog, per-site balances, status, suggestions, distinct shortage counts, units and value |
| POST /inventory | Receive or issue one positive quantity. reason = incoming or outgoing |
| GET /history | warehouse, product, offset, limit (1–500); newest movements first |
| GET /analytics | Optional warehouse, days (1–366), end (YYYY-MM-DD UTC); daily flows, quantity, current-price valuation, turnover, top movers, site throughput |
| GET /work | Orders, transfers and requests with current states and lines |
| POST /orders, /transfers | Create pending multi-line drafts. Items: product UUID and quantity. |
| POST /orders/{id}/process, /transfers/{id}/process | Lock, check again and post all legs atomically |
| POST /replenishment | id, warehouse, product. Server calculates quantity. |
| POST /replenishment/{id}/approve, /replenishment/{id}/receive | Admin approval, then recorded receipt by either role |
| POST /{kind}/{id}/cancel | Cancel pending document or approved request |
| GET /activity | Audit search q, start, end and offset; 50 rows per page |

### Reproduce a transfer (PowerShell, demo data)

```powershell
$base = 'http://127.0.0.1:8090/api'
$auth = Invoke-RestMethod "$base/login" -Method Post -ContentType application/json -Body '{"email":"admin@nexus.test","password":"NexusDemo!42"}'
$headers = @{Authorization="Bearer $($auth.token)"}
$inventory = Invoke-RestMethod "$base/inventory" -Headers $headers
$row = $inventory.stock | Where-Object quantity -gt 5 | Select-Object -First 1
$to = $inventory.stock | Where-Object warehouse -ne $row.warehouse | Select-Object -First 1
$body = @{id=[guid]::NewGuid().ToString(); source=$row.warehouse; destination=$to.warehouse; items=@(@{product=$row.product;quantity=2})}
$draft = Invoke-RestMethod "$base/transfers" -Headers $headers -Method Post -ContentType application/json -Body ($body | ConvertTo-Json -Depth 5)
Invoke-RestMethod "$base/transfers/$($draft.id)/process" -Headers $headers -Method Post
Invoke-RestMethod "$base/history?product=$($row.product)" -Headers $headers
Invoke-RestMethod "$base/products?attribute=dimensions.width&value=120&page=1&limit=10" -Headers $headers
```

Catalog filters: q (Mongo text search), category and supplier UUIDs, attribute (dot path below attributes) with value (JSON scalar or plain string), page and limit. Use the browser's substring search for partial SKU matching. A draft with insufficient stock is rejected. HTTP 201 = new record, 200 = read/transition, 401 = absent/expired session, 403 = role mismatch, 404 = missing record, 409 = conflict/shortage, 422 = invalid input, 503 = transient store or consistency failure.

### WebSocket

Connect to /ws on the same host, send the raw token as the first text frame within ten seconds. The server confirms with `{"message":"connected"}`. Subsequent JSON messages invalidate cached reads; messages include completed or failed transfers, orders, adjustments, critical levels and recommendations. Sessions are rechecked on idle timeout. On 4401 reauthenticate. On network failure the client backs off from 1 to 30 seconds. No token in URLs. Only HTTP application writes emit immediate notifications; refresh after offline CLI seeding.
