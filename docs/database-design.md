# Database design and demonstration

NEXUS traces physical units through receiving, shipping, customer fulfillment and inter-site transfers. The demo uses USD, integer sellable units and UTC event dates. Rack capacity is informational, not a hard storage limit. Each product is assigned a single pick face per warehouse. An empty stock row means zero, not an unknown balance.

## Why two databases?

| Question | PostgreSQL | MongoDB |
|---|---|---|
| What belongs here? | Users, roles, sites, locations, balances, orders, requests, transfers, movements, audits | Products, specifications, categories, suppliers and vendor-specific terms |
| What must be consistent? | Every leg and every line of one operation commits together | An individual product and its nested attributes change together |
| Useful access pattern | Composite keys, ordered locks, time aggregation and joins | Text search, nested filters and wildcard indexes |
| Cross-reference | product_refs.id UUID, active flag | products._id canonical UUID string, lifecycle state |

Either database could technically implement the whole system. PostgreSQL alone would require a different catalog design (e.g. JSONB with GIN); Mongo alone would need additional application integrity checks and multi-document transactions for the ledger. This project explicitly demonstrates both strengths, at the price of a second operational dependency and eventual catalog publication. No replicated price or catalog table.

## Relational model

The executable [schema](../backend/app/schema.sql) is authoritative. A user belongs to one role; audit entries and movements reference the actor. Each site owns locations A-01 through D-06. The composite FK (warehouse, location) prevents assigning a rack from another site. A UUID-derived stable bucket assigns a pick face; this is a demonstration layout, not a slotting optimizer.

Each (warehouse, product) owns one balance and many signed movements. Transfers have two distinct site FKs, orders one site plus customer. Their positive-quantity line tables disallow duplicate products per document. A pending draft validates availability but **does not reserve it**. Execution locks the document and rechecks stock. Cancellation releases no physical units. Replenishment requests have one item and at most one open request per site/product, via a partial unique index. The history UUID identifies both transfer legs; standalone stock postings have their own command UUID.

### SQL walkthrough

Run `docker compose exec postgres psql -U postgres -d nexus`:

```sql
-- Site occupancy, including empty sites
SELECT w.code, w.city, count(s.product) AS assigned,
       coalesce(sum(s.quantity),0) AS units,
       round(100.0 * coalesce(sum(s.quantity),0) / w.capacity,1) AS occupancy_pct
FROM warehouses w LEFT JOIN stock_levels s ON s.warehouse=w.id
GROUP BY w.id ORDER BY units DESC;

-- Signed throughput, excluding initialization
SELECT created::date AS day,
       sum(greatest(delta,0)) AS inbound, sum(greatest(-delta,0)) AS outbound
FROM stock_movements
WHERE reason <> 'opening' AND created >= current_date-29
GROUP BY 1 ORDER BY 1;

-- Reconciliation: expect zero rows
SELECT s.warehouse,s.product,s.quantity,coalesce(sum(m.delta),0) AS ledger
FROM stock_levels s LEFT JOIN stock_movements m USING(warehouse,product)
GROUP BY s.warehouse,s.product,s.quantity
HAVING s.quantity<>coalesce(sum(m.delta),0);

-- Examine the recent index. Planner decisions depend on data volume.
EXPLAIN ANALYZE SELECT * FROM stock_movements ORDER BY created DESC LIMIT 10;

-- Safe transaction exercise using psql variables; no data persists.
BEGIN;
SELECT s.warehouse AS src,s.product AS pid,t.warehouse AS dst,
       gen_random_uuid() AS op,(SELECT id FROM users LIMIT 1) AS actor
FROM stock_levels s JOIN stock_levels t ON s.product=t.product AND s.warehouse<>t.warehouse
WHERE s.quantity>=1 LIMIT 1 \gset
SELECT warehouse,quantity FROM stock_levels
WHERE product=:'pid' AND warehouse IN (:'src',:'dst') ORDER BY warehouse FOR UPDATE;
INSERT INTO stock_transfers(id,source,destination) VALUES(:'op',:'src',:'dst');
INSERT INTO transfer_items VALUES(:'op',:'pid',1);
INSERT INTO stock_movements(operation,warehouse,product,delta,reason,actor) VALUES
(:'op',:'src',:'pid',-1,'transfer',:'actor'),(:'op',:'dst',:'pid',1,'transfer',:'actor');
UPDATE stock_transfers SET status='completed' WHERE id=:'op';
SELECT warehouse,product,delta FROM stock_movements WHERE operation=:'op';
ROLLBACK;
```

The application obtains product share locks and balance update locks in UUID order (product then site). This serializes competing withdrawals without a warehouse-wide lock. A trigger applies each signed ledger insert; direct quantity edits and ledger rewrites are rejected. A negative result violates CHECK, rolling back the enclosing transaction, including any previous line and audit. The UI may retry a rejected draft after receiving stock. An executed header cannot be executed twice.

## Catalog and example queries

Use `docker compose exec mongo mongosh nexus`. A product has a unique SKU, a string UUID, name, description, unit price, category and preferred supplier UUIDs, four stock parameters, lifecycle state, attributes and supplier_info. Suppliers contain name, phone, city and email. The [initializer](../backend/app/db.py) installs JSON Schema validators and indexes on existing or fresh collections. The API additionally validates references, nested keys and policy bounds. Catalog administration serializes reference checks with a PostgreSQL advisory lock; external writers must not bypass the API.

```javascript
db.products.findOne({state:"active", "attributes.dimensions.width":120})
db.products.find({state:"active","attributes.size":"XL","attributes.material":"Cotton"},
                 {name:1,sku:1,attributes:1}).limit(5)
db.products.find({state:"active","attributes.warranty_months":{$gte:24}})
db.products.find({state:"active",$text:{$search:"headset"}})
const vendor=db.suppliers.findOne({name:"Forma Supply"})
db.products.find({state:"active",supplier:vendor._id},{"supplier_info.lead_days":1,sku:1})
db.products.find({"attributes.voltage":"220V"}).explain("executionStats")
db.products.aggregate([
  {$match:{state:"active"}},
  {$group:{_id:"$category",count:{$sum:1},meanPrice:{$avg:"$price"}}},
  {$lookup:{from:"categories",localField:"_id",foreignField:"_id",as:"category"}},
  {$project:{_id:0,name:{$first:"$category.name"},count:1,meanPrice:1}},
  {$sort:{count:-1}}
])
```

For a live cross-store example, copy a SQL product UUID into `db.products.findOne({_id:"... "})` without trailing whitespace. Electronics, apparel and furniture share a collection without irrelevant columns; wildcard indexing supports nested attribute filtering, with additional storage/write cost.

## Metrics

Stock value = sum of each balance times its **current** catalog price. Historical daily closes reconstruct quantities by reversing later deltas then replaying each day. These are not historical accounting valuations. Charts count physical transfer legs in site flow, but only outgoing and order issues in turnover. Period turnover = units shipped / mean daily closing units (zero when average is zero); the daily chart uses daily shipments / that day's closing units. Throughput ranks moved units, not labor efficiency. Low and empty KPIs count distinct products with at least one affected pick face in scope. Suggested units are per location: when quantity < threshold, take min(reorder, maximum − quantity). Minimum flags critical balances. A request snapshots the recommendation; an admin approves and a separate receipt posts the quantity. No vendor order is transmitted.
