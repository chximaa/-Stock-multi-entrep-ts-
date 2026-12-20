import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Plus,
  Trash2,
  Pencil,
  Box,
  Warehouse,
  Truck,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  api,
  useData,
  stamp,
  num,
  money,
  type User,
  type Work,
  type Move,
  type Job,
  type Product,
} from "./data";
import { Title, Card, MovementTable } from "./Dashboard";

function New({ name }: { name: string }) {
  const d = useData();
  return (
    <button className="primary" onClick={() => d.open("New " + name)}>
      <Plus />
      New {name}
    </button>
  );
}
function Edit({ name, row }: { name: string; row: object }) {
  const d = useData();
  return d.admin ? (
    <div className="actions">
      <button
        aria-label={"Edit " + name}
        onClick={() => d.open("Edit " + name, row)}
      >
        <Pencil />
      </button>
      <button
        aria-label={"Delete " + name}
        onClick={() => d.open("Delete " + name, row)}
      >
        <Trash2 />
      </button>
    </div>
  ) : null;
}
function Badge({ text }: { text: string }) {
  return (
    <span
      className={
        "badge " +
        (["completed", "received", "approved", "In stock"].includes(text)
          ? "green"
          : ["Critical", "Out of stock", "cancelled"].includes(text)
            ? "red"
            : "amber")
      }
    >
      {text}
    </span>
  );
}
function Pager({
  page,
  total,
  onChange,
  size = 12,
}: {
  page: number;
  total: number;
  onChange: (n: number) => void;
  size?: number;
}) {
  return (
    <footer className="row">
      <small>
        Page {page + 1} · {num(total)} records
      </small>
      <div className="actions">
        <button
          aria-label="Previous"
          disabled={!page}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Next"
          disabled={(page + 1) * size >= total}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </footer>
  );
}
function Grid({
  columns,
  rows,
  tools,
  reset = "",
}: {
  columns: string[];
  rows: ReactNode[][];
  tools?: ReactNode;
  reset?: string;
}) {
  const [index, set] = useState(0);
  useEffect(() => set(0), [rows.length, reset]);
  return (
    <section className="card gridCard">
      {tools && <div className="tools">{tools}</div>}
      <div className="table">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <motion.tbody
            key={index + reset}
            initial={{ opacity: 0.4 }}
            animate={{ opacity: 1 }}
          >
            {rows.slice(index * 12, index * 12 + 12).map((cells, i) => (
              <tr key={i}>
                {cells.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </motion.tbody>
        </table>
      </div>
      {!rows.length && <p className="empty">No matching records.</p>}
      <Pager page={index} total={rows.length} onChange={set} />
    </section>
  );
}
function nameOf(p: Product | undefined, d: ReturnType<typeof useData>) {
  return p ? (
    <button className="plain" onClick={() => d.open("Product details", p)}>
      {p.name}
      <small>{p.sku}</small>
    </button>
  ) : (
    "Archived product"
  );
}
function find(q: string, ...values: unknown[]) {
  return (
    values.some((v) => v !== undefined) &&
    values.join(" ").toLowerCase().includes(q.toLowerCase())
  );
}

export function Warehouses() {
  const d = useData();
  return (
    <>
      <Title
        title="Warehouses"
        sub="Storage capacity, occupancy and location details."
      >
        {d.admin && <New name="warehouse" />}
      </Title>
      <div className="cards">
        {d.sites
          .filter((w) => !d.scope || d.scope === w.id)
          .map((w) => {
            const stock = d.stock.filter((s) => s.warehouse === w.id),
              units = stock.reduce((v, s) => v + s.quantity, 0);
            return (
              <section className="card" key={w.id}>
                <div className="row">
                  <Warehouse />
                  <Edit name="warehouse" row={w} />
                </div>
                <h2>{w.name}</h2>
                <p>
                  {w.code} · {w.city}
                </p>
                <progress value={units} max={w.capacity} />
                <div className="row">
                  {num(units)} / {num(w.capacity)} units
                  <b>{num((units / w.capacity) * 100)}%</b>
                </div>
                <p>
                  {num(d.stats.performance[w.id] || 0)} units moved ·{" "}
                  {stock.filter((s) => s.suggested).length} alerts
                </p>
                <div className="row">
                  <Link to="/inventory" onClick={() => d.setScope(w.id)}>
                    Inventory <ArrowRight />
                  </Link>
                  <Link to="/warehouse-3d" onClick={() => d.setScope(w.id)}>
                    <Box />
                    Explore 3D
                  </Link>
                </div>
              </section>
            );
          })}
      </div>
    </>
  );
}

function Ledger() {
  const d = useData(),
    [page, set] = useState(0),
    [rows, update] = useState<Move[]>([]),
    [pid, select] = useState(""),
    [err, error] = useState("");
  useEffect(() => {
    let active = true;
    error("");
    api<Move[]>(
      "history?limit=21&offset=" +
        page * 20 +
        (pid ? "&product=" + pid : "") +
        (d.scope ? "&warehouse=" + d.scope : ""),
    )
      .then((r) => {
        if (active) update(r);
      })
      .catch((e) => error(e.message));
    return () => {
      active = false;
    };
  }, [page, pid, d.scope, d.revision]);
  return (
    <Card
      title="Stock ledger"
      action={
        <select
          aria-label="Product"
          value={pid}
          onChange={(e) => {
            select(e.target.value);
            set(0);
          }}
        >
          <option value="">All products</option>
          {d.products.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name}
            </option>
          ))}
        </select>
      }
    >
      {err || <MovementTable rows={rows.slice(0, 20)} />}
      <More page={page} set={set} more={rows.length > 20} />
    </Card>
  );
}
function More({
  page,
  set,
  more,
}: {
  page: number;
  set: (n: number) => void;
  more: boolean;
}) {
  return (
    <footer className="actions">
      <button disabled={!page} onClick={() => set(page - 1)}>
        Previous
      </button>
      Page {page + 1}
      <button disabled={!more} onClick={() => set(page + 1)}>
        Next
      </button>
    </footer>
  );
}
export function Inventory() {
  const d = useData(),
    [q, search] = useState(""),
    [status, filter] = useState(""),
    [sort, order] = useState("Lowest quantity"),
    [params] = useSearchParams();
  const history = params.has("history");
  const rows = d.stock
    .filter((s) => {
      const p = d.product(s.product);
      return (
        (!status || s.status === status) &&
        find(q, p?.name, p?.sku, s.rack, d.site(s.warehouse)?.name)
      );
    })
    .sort((a, b) =>
      sort === "Product name"
        ? (d.product(a.product)?.name || "").localeCompare(
            d.product(b.product)?.name || "",
          )
        : (a.quantity - b.quantity) * (sort === "Lowest quantity" ? 1 : -1),
    );
  return (
    <>
      <Title
        title="Inventory"
        sub={
          num(d.units) +
          " units · " +
          money(d.value) +
          " across selected locations"
        }
      >
        <Link to={history ? "/inventory" : "/inventory?history=1"}>
          {history ? "Stock levels" : "Movement history"}
        </Link>
        <button className="primary" onClick={() => d.open("Stock movement")}>
          <Plus />
          Stock movement
        </button>
      </Title>
      {history ? (
        <Ledger key={d.scope} />
      ) : (
        <Grid
          reset={sort + q + status}
          columns={[
            "Product",
            "Warehouse",
            "Rack",
            "On hand",
            "Status",
            "Value",
            "",
          ]}
          tools={
            <>
              <input
                placeholder="Search inventory…"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Stock status"
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All statuses</option>
                {["In stock", "Low stock", "Critical", "Out of stock"].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
              <select aria-label="Sort" onChange={(e) => order(e.target.value)}>
                {["Lowest quantity", "Highest quantity", "Product name"].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </>
          }
          rows={rows.map((s) => [
            nameOf(d.product(s.product), d),
            d.site(s.warehouse)?.name,
            s.rack,
            s.quantity,
            <Badge text={s.status} />,
            money(s.quantity * (d.product(s.product)?.price || 0)),
            <button onClick={() => d.open("Stock movement", s)}>Adjust</button>,
          ])}
        />
      )}
    </>
  );
}

export function Products() {
  const d = useData(),
    [params] = useSearchParams(),
    [q, search] = useState(params.get("q") || ""),
    [category, cat] = useState(""),
    [supplier, supply] = useState(params.get("supplier") || ""),
    [attr, key] = useState(""),
    [value, val] = useState("");
  useEffect(() => {
    search(params.get("q") || "");
    supply(params.get("supplier") || "");
  }, [params]);
  const quantities = new Map<string, number>();
  for (const r of d.stock)
    quantities.set(r.product, (quantities.get(r.product) ?? 0) + r.quantity);
  const rows = d.products.filter(
    (p) =>
      find(q, p.name, p.sku, p.description) &&
      (!category || category === p.category) &&
      (!supplier || supplier === p.supplier) &&
      (!attr ||
        find(
          value,
          attr
            .split(".")
            .reduce<unknown>(
              (obj, k) =>
                obj && typeof obj === "object"
                  ? (obj as Record<string, unknown>)[k]
                  : undefined,
              p.attributes,
            ),
        )),
  );
  return (
    <>
      <Title
        title="Products"
        sub={num(d.products.length) + " active catalog items"}
      >
        <button onClick={() => d.open("Categories")}>Categories</button>
        {d.admin && <New name="product" />}
      </Title>
      <Grid
        columns={[
          "Product",
          "Category",
          "Preferred supplier",
          "Price",
          "On hand",
          "",
        ]}
        tools={
          <>
            <input
              placeholder="Search catalog…"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => cat(e.target.value)}
            >
              <option value="">All categories</option>
              {d.categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Supplier"
              value={supplier}
              onChange={(e) => supply(e.target.value)}
            >
              <option value="">All suppliers</option>
              {d.suppliers.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Attribute (e.g. size)"
              onChange={(e) => key(e.target.value)}
            />
            <input placeholder="Value" onChange={(e) => val(e.target.value)} />
          </>
        }
        rows={rows.map((p) => [
          nameOf(p, d),
          d.categories.find((c) => c._id === p.category)?.name,
          d.suppliers.find((c) => c._id === p.supplier)?.name,
          "$" + p.price.toFixed(2),
          quantities.get(p._id) ?? 0,
          <Edit name="product" row={p} />,
        ])}
      />
    </>
  );
}
export function Suppliers() {
  const d = useData();
  return (
    <>
      <Title
        title="Suppliers"
        sub="Supplier contacts and catalog relationships."
      >
        {d.admin && <New name="supplier" />}
      </Title>
      <div className="cards">
        {d.suppliers.map((s) => (
          <section className="card" key={s._id}>
            <div className="row">
              <Truck />
              <Edit name="supplier" row={s} />
            </div>
            <h2>{s.name}</h2>
            <p>
              {s.city} · {s.phone}
            </p>
            <p>{s.email}</p>
            <Link to={"/products?supplier=" + s._id}>
              {d.products.filter((p) => p.supplier === s._id).length} products{" "}
              <ArrowRight />
            </Link>
          </section>
        ))}
      </div>
    </>
  );
}

export function Jobs({ kind }: { kind: keyof Work }) {
  const d = useData(),
    requests = kind === "replenishment",
    transfers = kind === "transfers",
    [status, set] = useState("");
  const action = (j: Job, v: string) => (
    <button
      key={v}
      onClick={() =>
        d.open(v[0].toUpperCase() + v.slice(1) + " " + kind, {
          path: kind + "/" + j.id + "/" + v,
          label: j.id,
        })
      }
    >
      {v}
    </button>
  );
  const jobs = d[kind];
  return (
    <>
      <Title
        title={kind[0].toUpperCase() + kind.slice(1)}
        sub={
          requests
            ? "Review shortages, request stock and approve receipts."
            : transfers
              ? "Move stock between warehouses in one transaction."
              : "Validate availability and fulfill customer orders."
        }
      >
        {!requests && <New name={transfers ? "transfer" : "order"} />}
      </Title>
      {requests && (
        <>
          <h2>Replenishment suggestions</h2>
          <Grid
            columns={[
              "Product",
              "Warehouse",
              "On hand",
              "Suggested",
              "Supplier",
              "",
            ]}
            rows={d.stock
              .filter((r) => r.suggested)
              .map((r) => [
                nameOf(d.product(r.product), d),
                d.site(r.warehouse)?.code,
                r.quantity,
                "+" + r.suggested,
                d.suppliers.find(
                  (s) => s._id === d.product(r.product)?.supplier,
                )?.name,
                jobs.some(
                  (j) =>
                    j.product === r.product &&
                    j.warehouse === r.warehouse &&
                    ["pending", "approved"].includes(j.status),
                ) ? (
                  "Requested"
                ) : (
                  <button onClick={() => d.open("Request replenishment", r)}>
                    Request
                  </button>
                ),
              ])}
          />
          <h2>Request history</h2>
        </>
      )}
      <Grid
        columns={[
          "Reference",
          requests ? "Product" : transfers ? "Route" : "Customer / site",
          "Units",
          "Created",
          "Status",
          "Actions",
        ]}
        tools={
          <select
            aria-label="Filter status"
            onChange={(e) => set(e.target.value)}
          >
            <option value="">All statuses</option>
            {Array.from(new Set(jobs.map((j) => j.status))).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        }
        rows={jobs
          .filter((j) => !status || status === j.status)
          .map((j) => [
            requests ? (
              j.id.slice(0, 8)
            ) : (
              <button onClick={() => d.open("Operation details", j)}>
                #{j.id.slice(0, 8)}
              </button>
            ),
            requests ? (
              <>
                {d.product(j.product)?.name} · {d.site(j.warehouse)?.code}
              </>
            ) : transfers ? (
              d.site(j.source)?.code + " → " + d.site(j.destination)?.code
            ) : (
              j.customer + " · " + d.site(j.warehouse)?.code
            ),
            j.quantity ?? j.items.reduce((n, r) => n + r.quantity, 0),
            stamp(j.created),
            <Badge text={j.status} />,
            <div className="actions">
              {j.status === "pending" &&
                (requests
                  ? d.admin && action(j, "approve")
                  : action(j, "process"))}
              {j.status === "approved" && action(j, "receive")}
              {["approved", "pending"].includes(j.status) &&
                action(j, "cancel")}
            </div>,
          ])}
      />
    </>
  );
}

export function Activity() {
  const d = useData(),
    [rows, set] = useState<
      { created: string; action: string; name: string; detail: object }[]
    >([]),
    [filters, filter] = useState(""),
    [page, change] = useState(0),
    [err, error] = useState("");
  useEffect(() => {
    let active = true;
    error("");
    api<typeof rows>("activity?offset=" + page * 50 + "&" + filters)
      .then((r) => {
        if (active) set(r);
      })
      .catch((e) => error(e.message));
    return () => {
      active = false;
    };
  }, [filters, page, d.revision]);
  return (
    <>
      <Title
        title="Activity logs"
        sub="Account and operational audit trail · UTC date filters."
      />
      <Card title="Audit history">
        <form
          className="tools"
          onSubmit={(e) => {
            e.preventDefault();
            const params = new URLSearchParams();
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v) params.set(k, String(v));
            });
            filter(params.toString());
            change(0);
          }}
        >
          <input placeholder="Search events or user…" name="q" />
          <input aria-label="From" type="date" name="start" />
          <input aria-label="Through" type="date" name="end" />
          <button>Filter</button>
        </form>
        {err ||
          rows.map((r, i) => (
            <details key={i}>
              <summary>
                {stamp(r.created)} · {r.name} · {r.action}
              </summary>
              <pre>{JSON.stringify(r.detail, null, 2)}</pre>
            </details>
          ))}
        {!rows.length && <p>No matching events.</p>}
        <More page={page} set={change} more={rows.length === 50} />
      </Card>
    </>
  );
}
export function Settings() {
  const d = useData(),
    [rows, set] = useState<User[]>([]),
    [err, error] = useState("");
  useEffect(() => {
    if (d.admin)
      api<User[]>("users")
        .then(set)
        .catch((e) => error(e.message));
  }, [d.admin, d.revision]);
  return (
    <>
      <Title title="Settings" sub={d.user.email + " · " + d.user.role}>
        <button onClick={d.theme}>Toggle theme</button>
        {d.admin && <New name="user" />}
      </Title>
      <Card title="Workspace permissions">
        <p>
          Managers can move stock, fulfill orders and request or receive
          replenishments. Administrators also maintain users, sites and catalog
          data, and approve requests.
        </p>
      </Card>
      {err ||
        (d.admin && (
          <Grid
            columns={["Name", "Email", "Role", "Access", ""]}
            rows={rows.map((u) => [
              u.name,
              u.email,
              u.role,
              u.active ? "Enabled" : "Disabled",
              u.id !== d.user.id && (
                <button onClick={() => d.open("Edit access", u)}>
                  Edit access
                </button>
              ),
            ])}
          />
        ))}
    </>
  );
}
