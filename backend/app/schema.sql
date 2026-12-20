CREATE TABLE IF NOT EXISTS roles(name text PRIMARY KEY);
INSERT INTO roles VALUES ('admin'),('manager') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 name text NOT NULL, password text NOT NULL, role text NOT NULL REFERENCES roles,
 version int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true);
CREATE TABLE IF NOT EXISTS warehouses(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, name text NOT NULL,
 city text NOT NULL, capacity int NOT NULL CHECK(capacity>0));
CREATE TABLE IF NOT EXISTS warehouse_locations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), warehouse uuid NOT NULL REFERENCES warehouses ON DELETE CASCADE,
 zone text NOT NULL, rack text NOT NULL, UNIQUE(warehouse,rack), UNIQUE(warehouse,id));
CREATE TABLE IF NOT EXISTS product_refs(id uuid PRIMARY KEY, active boolean NOT NULL DEFAULT true);
CREATE TABLE IF NOT EXISTS stock_levels(
 warehouse uuid REFERENCES warehouses, product uuid REFERENCES product_refs, location uuid NOT NULL,
 quantity int NOT NULL DEFAULT 0 CHECK(quantity>=0), PRIMARY KEY(warehouse,product),
 FOREIGN KEY(warehouse,location) REFERENCES warehouse_locations(warehouse,id));
CREATE INDEX IF NOT EXISTS by_product ON stock_levels(product);
CREATE TABLE IF NOT EXISTS stock_transfers(
 id uuid PRIMARY KEY, source uuid NOT NULL REFERENCES warehouses, destination uuid NOT NULL REFERENCES warehouses,
 CHECK(source<>destination), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')),
 created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS transfer_items(
 transfer_id uuid REFERENCES stock_transfers, product uuid REFERENCES product_refs,
 quantity int NOT NULL CHECK(quantity>0), PRIMARY KEY(transfer_id,product));
CREATE TABLE IF NOT EXISTS orders(
 id uuid PRIMARY KEY, warehouse uuid NOT NULL REFERENCES warehouses, customer text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')),
 created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS order_items(
 order_id uuid REFERENCES orders, product uuid REFERENCES product_refs,
 quantity int NOT NULL CHECK(quantity>0), PRIMARY KEY(order_id,product));
CREATE TABLE IF NOT EXISTS replenishment_requests(
 id uuid PRIMARY KEY, warehouse uuid NOT NULL REFERENCES warehouses, product uuid NOT NULL REFERENCES product_refs,
 quantity int NOT NULL CHECK(quantity>0), status text NOT NULL DEFAULT 'pending'
 CHECK(status IN ('pending','approved','received','cancelled')), created timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS open_request ON replenishment_requests(warehouse,product) WHERE status IN ('pending','approved');
CREATE TABLE IF NOT EXISTS stock_movements(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, operation uuid NOT NULL,
 warehouse uuid NOT NULL, product uuid NOT NULL, delta int NOT NULL CHECK(delta<>0),
 reason text NOT NULL CHECK(reason IN ('opening','incoming','outgoing','transfer','order','replenishment')),
 actor uuid NOT NULL REFERENCES users, created timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(warehouse,product) REFERENCES stock_levels, UNIQUE(operation,warehouse,product));
CREATE INDEX IF NOT EXISTS history ON stock_movements(warehouse,product,created DESC);
CREATE INDEX IF NOT EXISTS recent ON stock_movements(created DESC);
CREATE TABLE IF NOT EXISTS audit_logs(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor uuid NOT NULL REFERENCES users,
 action text NOT NULL, detail jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS audit_recent ON audit_logs(created DESC);
CREATE TABLE IF NOT EXISTS seed_runs(name text PRIMARY KEY);
-- Make the ledger the write path. A failed CHECK aborts the entire transaction.
CREATE OR REPLACE FUNCTION post_delta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE stock_levels SET quantity=quantity+NEW.delta WHERE warehouse=NEW.warehouse AND product=NEW.product;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stock record missing'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS post_delta ON stock_movements;
CREATE TRIGGER post_delta AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION post_delta();

-- Prevent accidental balance edits outside the posting trigger.
CREATE OR REPLACE FUNCTION guard_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.quantity<>0 THEN RAISE EXCEPTION 'Use an opening movement' USING ERRCODE='23514'; END IF;
 ELSIF TG_OP='UPDATE' AND NEW.quantity IS DISTINCT FROM OLD.quantity AND pg_trigger_depth()<2 THEN
   RAISE EXCEPTION 'Post a movement instead of editing stock' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_stock ON stock_levels;
CREATE TRIGGER guard_stock BEFORE INSERT OR UPDATE OF quantity ON stock_levels FOR EACH ROW EXECUTE FUNCTION guard_stock();

CREATE OR REPLACE FUNCTION immutable_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Ledger is append only' USING ERRCODE='23514';
END $$;
DROP TRIGGER IF EXISTS immutable_ledger ON stock_movements;
CREATE TRIGGER immutable_ledger BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION immutable_ledger();
