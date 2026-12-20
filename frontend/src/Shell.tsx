import { useState, useEffect, useRef, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  Warehouse,
  Boxes,
  Package,
  Truck,
  ArrowLeftRight,
  ClipboardList,
  RefreshCw,
  ChartNoAxesCombined,
  History,
  Settings,
  PanelLeft,
  Search,
  Bell,
  Sun,
  LogOut,
  ChevronDown,
  Box,
  ArrowRight,
  Eye,
  EyeOff,
  Menu,
  UserRound,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, Context, load, type Data, type User, type Dialog } from "./data";

const links = [
  ["Overview", "", LayoutDashboard],
  ["Warehouses", "warehouses", Warehouse],
  ["Inventory", "inventory", Boxes],
  ["Products", "products", Package],
  ["Suppliers", "suppliers", Truck],
  ["Transfers", "transfers", ArrowLeftRight],
  ["Orders", "orders", ClipboardList],
  ["Replenishment", "replenishment", RefreshCw],
  ["Analytics", "analytics", ChartNoAxesCombined],
  ["Activity logs", "activity", History],
  ["Settings", "settings", Settings],
] as const;
function Logo() {
  return (
    <div className="logo">
      <img src="/mark.svg" alt="" />
      <strong>NEXUS</strong>
      <small>WMS</small>
    </div>
  );
}
function Login({ done }: { done: (u: User) => void }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [visible, show] = useState(false);
  return (
    <main className="login">
      <motion.form
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const { user, token } = await api<{ user: User; token: string }>(
              "login",
              "POST",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            sessionStorage.token = token;
            sessionStorage.user = JSON.stringify(user);
            done(user);
          } catch (e) {
            setError(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Logo />
        <h1>Welcome back</h1>
        <p>Sign in to your warehouse workspace.</p>
        <label>
          Email address
          <input
            required
            type="email"
            name="email"
            autoComplete="username"
            placeholder="you@company.com"
          />
        </label>
        <label>
          Password
          <div className="password">
            <input
              required
              name="password"
              autoComplete="current-password"
              type={visible ? "text" : "password"}
              placeholder="Enter your password"
            />
            <button
              type="button"
              aria-label="Show password"
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
          <ArrowRight />
        </button>
        <footer>
          <ShieldCheck /> Secure workspace access
        </footer>
      </motion.form>
    </main>
  );
}

export function Shell({
  children,
  dialog,
}: {
  children: ReactNode;
  dialog: (d: Dialog, close: () => void) => ReactNode;
}) {
  const [user, setUser] = useState<User | null>(() =>
    JSON.parse(sessionStorage.user || "null"),
  );
  const [scope, setScope] = useState(""),
    [data, setData] = useState<Data>(),
    [revision, bump] = useState(0),
    [days, setDays] = useState(30),
    [end, setEnd] = useState("");
  const [error, setError] = useState(""),
    [modal, setModal] = useState<Dialog>(),
    [collapsed, collapse] = useState(false),
    [mobile, slide] = useState(false);
  const [live, connect] = useState(false),
    [notes, setNotes] = useState<string[]>([]),
    [toast, setToast] = useState(""),
    [panel, pop] = useState(""),
    [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null),
    location = useLocation(),
    navigate = useNavigate();
  const refreshTimer = useRef<number | undefined>(undefined);
  const refresh = () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => bump((n) => n + 1), 120);
  };
  function clear() {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
    setUser(null);
    setData(undefined);
    setModal(undefined);
    setScope("");
    setNotes([]);
    pop("");
    navigate("/");
  }
  useEffect(() => {
    document.body.dataset.theme = localStorage.theme || "dark";
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") {
        pop("");
        slide(false);
        setModal(undefined);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener("keydown", keys);
    window.addEventListener("expired", clear);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("expired", clear);
    };
  }, []);
  useEffect(() => {
    slide(false);
    pop("");
    setSearch("");
    window.scrollTo(0, 0);
  }, [location]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    setError("");
    load(scope, days, end)
      .then((d) => {
        if (active) {
          setData(d);
          if (scope && !d.sites.some((s) => s.id === scope)) setScope("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [revision, user, scope, days, end]);
  useEffect(() => {
    if (!user) return;
    let active = true,
      ws: WebSocket,
      timer: number,
      delay = 1000;
    function start() {
      ws = new WebSocket(
        (window.location.protocol === "https:" ? "wss://" : "ws://") +
          window.location.host +
          "/ws",
      );
      ws.onopen = () => ws.send(sessionStorage.token);
      ws.onmessage = (e) => {
        const { message } = JSON.parse(e.data);
        if (message === "connected") {
          connect(true);
          if (delay === 1000) return;
          delay = 1000;
        } else {
          setNotes((n) => [message, ...n].slice(0, 30));
          setToast(message);
        }
        refresh();
      };
      ws.onclose = (e) => {
        connect(false);
        if (!active) return;
        if (e.code === 4401) {
          clear();
          return;
        }
        timer = window.setTimeout(start, delay);
        delay = Math.min(30000, delay * 2);
      };
    }
    start();
    return () => {
      active = false;
      clearTimeout(timer);
      ws.close();
    };
  }, [user]);
  useEffect(() => {
    const id = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(id);
  }, [toast, notes]);
  const theme = () => {
    document.body.dataset.theme = localStorage.theme =
      localStorage.theme === "light" ? "dark" : "light";
  };
  if (!user) return <Login done={setUser} />;
  const message = error && (
    <div className="error">
      {error} <button onClick={refresh}>Retry</button>
    </div>
  );
  if (!data)
    return (
      <main className="center">
        {message || <div className="skeleton">Loading warehouse network…</div>}
      </main>
    );
  const open = (kind: string, record?: object) => {
    setModal({ kind, record });
    pop("");
  };
  const matches = (v: string) => v.toLowerCase().includes(search.toLowerCase());
  const avatar = (
    <span className="avatar">
      {user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)}
    </span>
  );
  const admin = user.role === "admin";
  const productsById = new Map(data.products.map((p) => [p._id, p]));
  const ctx = {
    ...data,
    user,
    admin,
    scope,
    setScope,
    days,
    setDays,
    end,
    setEnd,
    revision,
    refresh,
    theme,
    open,
    product: (id: string) => productsById.get(id),
    site: (id: string) => data.sites.find((s) => s.id === id),
  };
  return (
    <Context.Provider value={ctx}>
      <div
        className={
          "shell " + (collapsed ? "compact " : "") + (mobile ? "mobile" : "")
        }
        onClick={() => pop("")}
      >
        {mobile && <div className="scrim" onClick={() => slide(false)} />}
        <motion.aside layout>
          <div className="brand">
            <Logo />
            <button
              className="icon"
              aria-label="Collapse sidebar"
              onClick={() =>
                window.innerWidth <= 900 ? slide(false) : collapse(!collapsed)
              }
            >
              <PanelLeft />
            </button>
          </div>
          <nav>
            {links.map(([name, path, Icon], i) => (
              <div key={name}>
                {[0, 5, 8].includes(i) && (
                  <h6>
                    {i === 0
                      ? "Workspace"
                      : i === 5
                        ? "Operations"
                        : "Insights"}
                  </h6>
                )}
                <NavLink end title={name} to={"/" + path}>
                  <Icon />
                  <span>{name}</span>
                  {i === 7 && data.low > 0 && <b>{data.low}</b>}
                </NavLink>
              </div>
            ))}
            <NavLink className="mapLink" to="/warehouse-3d">
              <Box />
              <span>Warehouse 3D</span>
            </NavLink>
          </nav>
          <button className="profile" onClick={() => navigate("/settings")}>
            {avatar}
            <span>
              {user.name}
              <small>{admin ? "Administrator" : "Warehouse manager"}</small>
            </span>
            <Settings />
          </button>
        </motion.aside>
        <div className="workspace">
          <header onClick={(e) => e.stopPropagation()}>
            <button
              className="icon hamburger"
              aria-label="Menu"
              onClick={() => slide(true)}
            >
              <Menu />
            </button>
            <div className="search">
              <Search />
              <input
                ref={input}
                placeholder="Search products, warehouses…"
                value={search}
                onFocus={() => pop("search")}
                onChange={(e) => {
                  setSearch(e.target.value);
                  pop("search");
                }}
              />
              <kbd>Ctrl K</kbd>
            </div>
            <div className={"live " + (live ? "" : "offline")}>
              <i />
              {live ? "Live" : "Reconnecting"}
            </div>
            <div className="selector">
              <Warehouse />
              <select
                aria-label="Warehouse"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="">All warehouses</option>
                {data.sites.map((w) => (
                  <option value={w.id} key={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
            <button
              className="icon theme"
              aria-label="Toggle theme"
              onClick={theme}
            >
              <Sun />
            </button>
            <button
              className="icon bell"
              aria-label="Notifications"
              onClick={() => pop(panel === "bell" ? "" : "bell")}
            >
              <Bell />
              {(data.low > 0 || notes.length > 0) && <i />}
            </button>
            <button
              className="icon"
              aria-label="Profile"
              onClick={() => pop(panel === "user" ? "" : "user")}
            >
              {avatar}
            </button>
            <AnimatePresence>
              {panel && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={"popover " + panel}
                >
                  {panel === "user" ? (
                    <>
                      <strong>{user.email}</strong>
                      <button onClick={() => navigate("/settings")}>
                        <UserRound />
                        Account settings
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await api("logout", "POST");
                            clear();
                          } catch (e) {
                            setError(String(e));
                          }
                        }}
                      >
                        <LogOut />
                        Sign out
                      </button>
                    </>
                  ) : panel === "bell" ? (
                    <>
                      <strong>Notifications</strong>
                      <button onClick={() => navigate("/replenishment")}>
                        {data.low} products need replenishment
                      </button>
                      {notes.map((n, i) => (
                        <p key={i}>{n}</p>
                      ))}
                    </>
                  ) : (
                    <>
                      <strong>Quick search</strong>
                      {data.sites
                        .filter((s) => matches(s.name + s.city + s.code))
                        .map((w) => (
                          <button
                            key={w.id}
                            onClick={() => {
                              setScope(w.id);
                              navigate("/warehouses");
                            }}
                          >
                            <Warehouse />
                            {w.name}
                          </button>
                        ))}
                      {data.products
                        .filter((p) => matches(p.name + p.sku))
                        .slice(0, 7)
                        .map((p) => (
                          <button
                            key={p._id}
                            onClick={() => open("Product details", p)}
                          >
                            <Package />
                            {p.name}
                            <small>{p.sku}</small>
                          </button>
                        ))}
                      <button
                        onClick={() =>
                          navigate("/products?q=" + encodeURIComponent(search))
                        }
                      >
                        Search catalog <ArrowRight />
                      </button>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </header>
          <main className="content">
            {message}
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
            >
              {children}
            </motion.div>
          </main>
        </div>
        <AnimatePresence>
          {modal && (
            <motion.div
              className="overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setModal(undefined);
              }}
            >
              <motion.section
                role="dialog"
                aria-modal="true"
                aria-label={modal.kind}
                key={modal.kind}
                initial={{ y: 12, scale: 0.98 }}
                animate={{ y: 0, scale: 1 }}
              >
                <div className="row">
                  <h2>{modal.kind}</h2>
                  <button
                    className="icon"
                    aria-label="Close"
                    onClick={() => setModal(undefined)}
                  >
                    <X />
                  </button>
                </div>
                {dialog(modal, () => setModal(undefined))}
              </motion.section>
            </motion.div>
          )}
        </AnimatePresence>
        {toast && (
          <motion.div
            className="toast"
            initial={{ y: 20 }}
            animate={{ y: 0 }}
            onClick={() => setToast("")}
          >
            {toast}
          </motion.div>
        )}
      </div>
    </Context.Provider>
  );
}
