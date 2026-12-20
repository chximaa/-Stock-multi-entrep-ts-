import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  api,
  useData,
  type Dialog,
  type Line,
  type Job,
  type Stock,
  type Product,
  type User,
  num,
} from "./data";
type Options = { id: string; name: string }[];
export function Form({ dialog, close }: { dialog: Dialog; close: () => void }) {
  const d = useData(),
    { kind, record } = dialog;
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [id] = useState(() => crypto.randomUUID());
  const [lines, setLines] = useState<Line[]>([{ product: "", quantity: 1 }]);
  const values = (record || {}) as Record<string, unknown>;
  const [source, setSource] = useState(
    String(values.warehouse || d.scope || d.sites[0]?.id || ""),
  );
  const key = String(values._id || values.id || "");
  const stock = record as Stock,
    product = record as Product,
    job = record as Job;
  const lower = kind.toLowerCase();
  const entity = lower.split(" ").at(-1)!;
  const endpoints: Record<string, string> = {
    product: "products",
    warehouse: "warehouses",
    supplier: "catalog/suppliers",
    category: "catalog/categories",
    user: "users",
    transfer: "transfers",
    order: "orders",
    movement: "inventory",
  };
  const products = d.products.map((p) => ({
    id: p._id,
    name: p.sku + " · " + p.name,
  }));
  const choices = (options: Options) =>
    options.map((o) => (
      <option key={o.id} value={o.id}>
        {o.name}
      </option>
    ));
  function field(
    name: string,
    label: string,
    type = "text",
    fallback: unknown = "",
    options?: Options,
  ) {
    const val = values[name] ?? fallback;
    return (
      <label key={name}>
        {label}
        {options ? (
          <select required name={name} defaultValue={String(val)}>
            <option value="">Select…</option>
            {choices(options)}
          </select>
        ) : type === "json" || type === "textarea" ? (
          <textarea
            rows={type === "json" ? 4 : 2}
            name={name}
            defaultValue={
              type === "json" ? JSON.stringify(val, null, 2) : String(val)
            }
          />
        ) : (
          <input
            required
            type={type}
            name={name}
            min={
              type === "number"
                ? name === "price" || name === "minimum"
                  ? 0
                  : 1
                : undefined
            }
            step={name === "price" ? "0.01" : undefined}
            minLength={type === "password" ? 10 : undefined}
            defaultValue={String(val)}
          />
        )}
      </label>
    );
  }
  const site = (name: string, label: string) => (
    <label>
      {label}
      <select
        name={name}
        required
        value={source}
        onChange={(e) => setSource(e.target.value)}
      >
        {choices(d.sites)}
      </select>
    </label>
  );
  const deleting = lower.startsWith("delete"),
    operation = values.path as string | undefined;
  const access = kind === "Edit access",
    request = kind === "Request replenishment";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const form = e.currentTarget,
        body: Record<string, unknown> = Object.fromEntries(new FormData(form));
      form
        .querySelectorAll<HTMLInputElement>("input[type=number][name]")
        .forEach((i) => (body[i.name] = i.valueAsNumber));
      for (const k of ["attributes", "supplier_info"])
        if (k in body) body[k] = JSON.parse(String(body[k]));
      if (entity === "warehouse" && body.code)
        body.code = String(body.code).toUpperCase();
      if (entity === "product" && body.sku)
        body.sku = String(body.sku).toUpperCase();
      if (["transfer", "order", "movement"].includes(entity)) body.id = id;
      if (["transfer", "order"].includes(entity)) body.items = lines;
      if (access) body.active = body.active === "true";
      if (request)
        Object.assign(body, {
          id,
          product: stock.product,
          warehouse: stock.warehouse,
        });
      const edit = lower.startsWith("edit") || deleting;
      const path =
        operation ||
        (request
          ? "replenishment"
          : access
            ? "users/" + key
            : endpoints[entity] + (edit ? "/" + key : ""));
      await api(
        path,
        deleting ? "DELETE" : edit ? "PUT" : "POST",
        deleting || operation ? undefined : body,
      );
      d.refresh();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (kind === "Product details")
    return (
      <>
        <h3>{product.name}</h3>
        <p>
          {product.sku} · ${product.price} ·{" "}
          {d.categories.find((c) => c._id === product.category)?.name}
        </p>
        <p>{product.description}</p>
        <h4>Specifications</h4>
        <pre>{JSON.stringify(product.attributes, null, 2)}</pre>
        <h4>{d.suppliers.find((s) => s._id === product.supplier)?.name}</h4>
        <pre>{JSON.stringify(product.supplier_info, null, 2)}</pre>
        <p>
          Min {product.minimum} · Threshold {product.threshold} · Max{" "}
          {product.maximum} · Reorder {product.reorder}
        </p>
        {d.stock
          .filter((s) => s.product === product._id)
          .map((s) => (
            <div className="listItem" key={s.warehouse}>
              {d.site(s.warehouse)?.name} · {s.rack}
              <b>{num(s.quantity)} units</b>
            </div>
          ))}
        {d.admin && (
          <button onClick={() => d.open("Edit product", product)}>
            Edit product
          </button>
        )}
      </>
    );
  if (kind === "Operation details")
    return (
      <>
        <p>
          {job.id} · {job.status}
        </p>
        <p>
          {job.customer || d.site(job.source)?.name} →{" "}
          {d.site(job.destination || job.warehouse)?.name}
        </p>
        {job.items.map((line) => (
          <div className="listItem" key={line.product}>
            {d.product(line.product)?.name || line.product}
            <b>{line.quantity}</b>
          </div>
        ))}
      </>
    );
  if (kind === "Categories")
    return (
      <>
        {d.categories.map((c) => (
          <div className="listItem" key={c._id}>
            <span>{c.name}</span>
            {d.admin && (
              <>
                <button onClick={() => d.open("Edit category", c)}>Edit</button>
                <button onClick={() => d.open("Delete category", c)}>
                  <Trash2 />
                </button>
              </>
            )}
          </div>
        ))}
        {d.admin && (
          <button className="primary" onClick={() => d.open("New category")}>
            New category
          </button>
        )}
      </>
    );
  const role = field("role", "Role", "text", "manager", [
    { id: "admin", name: "Administrator" },
    { id: "manager", name: "Manager" },
  ]);
  return (
    <form onSubmit={submit}>
      <div className="fields">
        {operation || deleting ? (
          <p className="wide">
            Confirm {lower} · {String(values.name || values.label || key)}?
          </p>
        ) : request ? (
          <p className="wide">
            Request {stock.suggested} units of {d.product(stock.product)?.name}{" "}
            for {d.site(stock.warehouse)?.name}? Approval is required before
            receipt.
          </p>
        ) : access ? (
          <>
            {role}
            {field("active", "Access", "text", (record as User).active, [
              { id: "true", name: "Enabled" },
              { id: "false", name: "Disabled" },
            ])}
          </>
        ) : entity === "user" ? (
          <>
            {field("name", "Full name")}
            {field("email", "Email", "email")}
            {field("password", "Password · 10+ characters", "password")}
            {role}
          </>
        ) : entity === "warehouse" ? (
          <>
            {field("name", "Warehouse name")}
            {field("code", "Code")}
            {field("city", "City")}
            {field("capacity", "Unit capacity", "number", 40000)}
          </>
        ) : entity === "supplier" ? (
          <>
            {field("name", "Supplier name")}
            {field("email", "Email", "email")}
            {field("phone", "Phone")}
            {field("city", "City")}
          </>
        ) : entity === "category" ? (
          field("name", "Category name")
        ) : entity === "product" ? (
          <>
            {field("name", "Product name")}
            {field("sku", "SKU")}
            {field(
              "category",
              "Category",
              "text",
              "",
              d.categories.map((c) => ({ ...c, id: c._id })),
            )}
            {field(
              "supplier",
              "Preferred supplier",
              "text",
              "",
              d.suppliers.map((s) => ({ ...s, id: s._id })),
            )}
            {field("price", "Unit price · USD", "number", 0)}
            {field("description", "Description", "textarea")}
            {field("minimum", "Minimum", "number", 5)}
            {field("maximum", "Maximum", "number", 250)}
            {field("threshold", "Reorder threshold", "number", 18)}
            {field("reorder", "Reorder quantity", "number", 90)}
            {field("attributes", "Attributes · JSON", "json", {})}
            {field("supplier_info", "Supplier details · JSON", "json", {})}
          </>
        ) : entity === "movement" ? (
          <>
            {site("warehouse", "Warehouse")}
            {field("reason", "Movement type", "text", "incoming", [
              { id: "incoming", name: "Incoming" },
              { id: "outgoing", name: "Outgoing" },
            ])}
            {field("product", "Product", "text", "", products)}
            {field("quantity", "Quantity", "number", 1)}
          </>
        ) : (
          <>
            {entity === "transfer" ? (
              <>
                {site("source", "Source")}
                {field(
                  "destination",
                  "Destination",
                  "text",
                  "",
                  d.sites.filter((w) => w.id !== source),
                )}
              </>
            ) : (
              <>
                {site("warehouse", "Warehouse")}
                {field("customer", "Customer")}
              </>
            )}
            {lines.map((l, i) => (
              <div className="line wide" key={i}>
                <label>
                  Product
                  <select
                    required
                    value={l.product}
                    onChange={(e) =>
                      setLines(
                        lines.map((v, j) =>
                          j === i ? { ...v, product: e.target.value } : v,
                        ),
                      )
                    }
                  >
                    <option value="">Select product…</option>
                    {choices(products)}
                  </select>
                </label>
                <label>
                  Units
                  <input
                    type="number"
                    required
                    min={1}
                    value={l.quantity || ""}
                    onChange={(e) =>
                      setLines(
                        lines.map((v, j) =>
                          j === i ? { ...v, quantity: +e.target.value } : v,
                        ),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={lines.length === 1}
                  aria-label="Remove line"
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </button>
                {l.product && (
                  <small className="wide">
                    {d.stock.find(
                      (s) => s.warehouse === source && s.product === l.product,
                    )?.quantity ?? "Check source warehouse for available"}{" "}
                    units
                  </small>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setLines([...lines, { product: "", quantity: 1 }])}
            >
              <Plus />
              Add line
            </button>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <footer className="actions">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className={deleting ? "danger" : "primary"} disabled={busy}>
          {busy
            ? "Saving…"
            : deleting
              ? "Delete"
              : operation || request
                ? "Confirm"
                : "Save"}
        </button>
      </footer>
    </form>
  );
}
