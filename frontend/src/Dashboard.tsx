import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion, animate, useReducedMotion } from "framer-motion";
import {
  AreaChart,
  Area,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  ArrowLeftRight,
  Package,
  Warehouse,
  TriangleAlert,
  Layers,
  Plus,
  CalendarDays,
  RefreshCw,
  ChevronDown,
} from "lucide-react";
import { num, money, stamp, today, useData, type Move } from "./data";
export function Title({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string;
  children?: ReactNode;
}) {
  return (
    <div className="title row">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Card({
  title,
  children,
  to,
  action,
}: {
  title: string;
  children: ReactNode;
  to?: string;
  action?: ReactNode;
}) {
  return (
    <section className="card">
      <div className="row cardTitle">
        <h2>{title}</h2>
        {to ? (
          <Link to={to}>
            View all <ArrowRight />
          </Link>
        ) : (
          action
        )}
      </div>
      {children}
    </section>
  );
}
const colors = [
  "#478aff",
  "#2dd4bf",
  "#a183ff",
  "#ffb455",
  "#f67598",
  "#79c5fd",
];
function Count({ value, cash }: { value: number; cash: boolean }) {
  const [n, set] = useState(0),
    reduce = useReducedMotion();
  useEffect(() => {
    const anim = animate(0, value, {
      duration: reduce ? 0 : 0.52,
      onUpdate: (v) => set(Math.round(v)),
    });
    return () => anim.stop();
  }, [value, reduce]);
  return <strong>{cash ? money(n) : num(n)}</strong>;
}
export function MovementTable({ rows }: { rows: Move[] }) {
  const d = useData();
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            <th>Product</th>
            <th>Type</th>
            <th>Warehouse</th>
            <th>Qty</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m, i) => (
            <tr key={i}>
              <td>{d.product(m.product)?.name || m.product.slice(0, 8)}</td>
              <td>
                <span className={"badge " + (m.delta > 0 ? "green" : "blue")}>
                  {m.delta > 0 ? <ArrowDownLeft /> : <ArrowUpRight />}
                  {m.reason}
                </span>
              </td>
              <td>{d.site(m.warehouse)?.code}</td>
              <td className={m.delta > 0 ? "positive" : ""}>
                {m.delta > 0 ? "+" : ""}
                {m.delta}
              </td>
              <td>{stamp(m.created)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>No movements recorded.</p>}
    </div>
  );
}
export function Dashboard({ analysis = false }: { analysis?: boolean }) {
  const d = useData(),
    reduce = useReducedMotion(),
    [mode, setMode] = useState("Stock flow");
  const { series, performance, top, turnover } = d.stats;
  const pending = d.transfers.filter((j) => j.status === "pending"),
    requests = d.replenishment.filter((j) => j.status === "pending");
  const sites = d.sites
    .filter((s) => !d.scope || s.id === d.scope)
    .map((s) => ({
      ...s,
      units: d.stock
        .filter((r) => r.warehouse === s.id)
        .reduce((n, r) => n + r.quantity, 0),
    }));
  const groups = d.categories.map((c) => ({
    name: c.name,
    units: d.products.filter((p) => p.category === c._id).length,
  }));
  const inbound = series.reduce((n, r) => n + r.incoming, 0),
    outbound = series.reduce((n, r) => n + r.outgoing, 0);
  const metrics = [
    {
      name: "Inventory value",
      value: d.value,
      icon: Layers,
      info: num(d.units) + " units on hand",
      to: "analytics",
    },
    {
      name: "Total products",
      value: d.products.length,
      icon: Package,
      info: d.categories.length + " categories",
      to: "products",
    },
    {
      name: "Warehouses",
      value: sites.length,
      icon: Warehouse,
      info: num(sites.reduce((n, w) => n + w.capacity, 0)) + " capacity",
      to: "warehouses",
    },
    {
      name: "Low stock",
      value: d.low,
      icon: TriangleAlert,
      info: d.empty + " out of stock",
      to: "replenishment",
    },
  ];
  const alert = d.stock.filter((r) => r.suggested);
  const axis = { fontSize: 11, fill: "var(--muted)" };
  const tip = {
    background: "var(--panel)",
    border: "1px solid var(--line)",
    borderRadius: 10,
    fontSize: 12,
    color: "var(--text)",
  };
  const pins =
    mode === "Stock flow"
      ? ["incoming", "outgoing"]
      : mode === "Inventory units"
        ? ["units"]
        : mode === "Inventory value"
          ? ["value"]
          : ["turnover"];
  return (
    <>
      <Title
        title={analysis ? "Analytics" : "Overview"}
        sub={
          analysis
            ? "Compare warehouse throughput and inventory trends."
            : "Monitor inventory and activity across your warehouse network."
        }
      >
        {analysis && (
          <input
            type="date"
            aria-label="End date"
            max={today()}
            value={d.end || today()}
            onChange={(e) => d.setEnd(e.target.value)}
          />
        )}
        <div className="selector">
          <CalendarDays />
          <select
            aria-label="Period"
            value={d.days}
            onChange={(e) => d.setDays(+e.target.value)}
          >
            {[7, 14, 30, 60, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        {!analysis && (
          <button className="primary" onClick={() => d.open("Stock movement")}>
            <Plus />
            Stock movement
          </button>
        )}
      </Title>
      <div className="metrics">
        {metrics.map(({ name, value, icon: Icon, info, to }, i) => (
          <motion.div
            key={name}
            initial={{ y: 7, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: i * 0.05 }}
            whileHover={{ y: -2 }}
          >
            <Link className="card metric" to={"/" + to}>
              <span className="metricName">
                <i style={{ color: colors[i], background: colors[i] + "1b" }}>
                  <Icon />
                </i>
                {name}
              </span>
              <Count value={value} cash={i === 0} />
              <small>{info}</small>
              <ArrowUpRight />
            </Link>
          </motion.div>
        ))}
      </div>
      <div className="split">
        <Card
          title="Inventory activity"
          action={
            <select
              className="mini"
              aria-label="Chart"
              onChange={(e) => setMode(e.target.value)}
            >
              {[
                "Stock flow",
                "Inventory units",
                "Inventory value",
                "Turnover",
              ].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          }
        >
          <div className="legend">
            {pins.map((k, i) => (
              <span key={k}>
                <i style={{ background: colors[i] }} />
                {k}{" "}
                <b>
                  {mode === "Stock flow"
                    ? num(i ? outbound : inbound)
                    : k === "value"
                      ? money(series.at(-1)!.value)
                      : k === "units"
                        ? num(series.at(-1)!.units)
                        : turnover + "×"}
                </b>
              </span>
            ))}
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={series}
                margin={{ left: -10, right: 18, top: 10, bottom: 0 }}
              >
                <defs>
                  {colors.slice(0, 2).map((color, i) => (
                    <linearGradient
                      key={i}
                      id={"shade" + i}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={color} stopOpacity={0.34} />
                      <stop
                        offset="100%"
                        stopColor={color}
                        stopOpacity={0.015}
                      />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--line)"
                  strokeDasharray="4 4"
                />
                <XAxis
                  axisLine={false}
                  tickLine={false}
                  tick={axis}
                  dataKey="date"
                  tickMargin={10}
                  minTickGap={22}
                  tickFormatter={(v) =>
                    new Date(v + "T12:00").toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })
                  }
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={axis}
                  tickFormatter={(v) =>
                    Intl.NumberFormat("en", { notation: "compact" }).format(v)
                  }
                />
                <Tooltip contentStyle={tip} />
                {pins.map((k, i) => (
                  <Area
                    key={k}
                    type="monotone"
                    dataKey={k}
                    stroke={colors[i]}
                    strokeWidth={2.4}
                    fill={"url(#shade" + i + ")"}
                    isAnimationActive={!reduce}
                    animationDuration={750}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Stock distribution" action={<Warehouse />}>
          <div className="donut">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sites}
                  dataKey="units"
                  nameKey="name"
                  innerRadius="73%"
                  outerRadius="96%"
                  paddingAngle={3}
                  cornerRadius={4}
                  stroke="none"
                  isAnimationActive={!reduce}
                  animationDuration={700}
                >
                  {sites.map((w, i) => (
                    <Cell key={w.id} fill={colors[i % 6]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tip}
                  itemStyle={{ color: "var(--text)" }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div>
              <strong>{num(d.units)}</strong>
              <small>Total units</small>
            </div>
          </div>
          <div className="distribution">
            {sites.map((w, i) => (
              <button key={w.id} onClick={() => d.setScope(w.id)}>
                <i style={{ background: colors[i % 6] }} />
                {w.name}
                <b>{num(w.units)}</b>
                <small>
                  {d.units ? Math.round((w.units / d.units) * 100) : 0}%
                </small>
              </button>
            ))}
          </div>
        </Card>
        {!analysis ? (
          <>
            <Card title="Recent movements" to="/inventory?history=1">
              <MovementTable rows={d.history.slice(0, 6)} />
            </Card>
            <Card title="Stock alerts" to="/replenishment">
              {alert.slice(0, 5).map((r, i) => (
                <button
                  className="listItem"
                  key={i}
                  onClick={() =>
                    d.open("Product details", d.product(r.product))
                  }
                >
                  <i>
                    <TriangleAlert />
                  </i>
                  <span>
                    {d.product(r.product)?.name}
                    <small>
                      {d.site(r.warehouse)?.name} · {r.rack}
                    </small>
                  </span>
                  <b className="badge red">{r.quantity} left</b>
                </button>
              ))}
              {!alert.length && <p>All locations above threshold.</p>}
            </Card>
          </>
        ) : (
          <>
            <Card title="Products by category">
              <div className="chart">
                <ResponsiveContainer>
                  <BarChart data={groups}>
                    <XAxis dataKey="name" tick={axis} />
                    <Tooltip contentStyle={tip} />
                    <Bar
                      dataKey="units"
                      radius={5}
                      fill={colors[0]}
                      isAnimationActive={!reduce}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title="Most moved products">
              {top.slice(0, 6).map(([id, n]) => (
                <div className="listItem" key={id}>
                  {d.product(id)?.name || id.slice(0, 8)}
                  <b>{num(n)}</b>
                </div>
              ))}
            </Card>
          </>
        )}
        <Card title="Warehouse performance" to="/warehouses">
          {sites
            .sort((a, b) => (performance[b.id] || 0) - (performance[a.id] || 0))
            .map((w) => (
              <div key={w.id} className="listItem">
                <Warehouse />
                <span>
                  {w.name}
                  <small>{num(w.units)} on hand</small>
                </span>
                <b>{num(performance[w.id] || 0)} units moved</b>
              </div>
            ))}
        </Card>
        <Card title="Operations queue">
          <Link className="listItem" to="/transfers">
            <ArrowLeftRight />
            Pending transfers<b>{pending.length}</b>
          </Link>
          <Link className="listItem" to="/replenishment">
            <RefreshCw />
            Pending requests<b>{requests.length}</b>
          </Link>
          <div className="listItem">
            Suggested units
            <b>{num(alert.reduce((n, r) => n + r.suggested, 0))}</b>
          </div>
          <div className="listItem">
            Inventory turnover<b>{turnover}×</b>
          </div>
        </Card>
        {!analysis && (
          <>
            <Card title="Replenishment recommendations" to="/replenishment">
              {alert.slice(0, 4).map((r) => (
                <div className="listItem" key={r.product + r.warehouse}>
                  <span>
                    {d.product(r.product)?.name}
                    <small>
                      {d.site(r.warehouse)?.name} ?{" "}
                      {
                        d.suppliers.find(
                          (s) => s._id === d.product(r.product)?.supplier,
                        )?.name
                      }
                    </small>
                  </span>
                  <b>+{r.suggested} units</b>
                </div>
              ))}
              {!alert.length && <p>No outstanding shortages.</p>}
            </Card>
            <Card title="Products by category">
              <div className="chart">
                <ResponsiveContainer>
                  <BarChart data={groups}>
                    <XAxis dataKey="name" tick={axis} />
                    <Tooltip contentStyle={tip} />
                    <Bar
                      dataKey="units"
                      radius={5}
                      fill={colors[0]}
                      isAnimationActive={!reduce}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </>
        )}
      </div>
    </>
  );
}
