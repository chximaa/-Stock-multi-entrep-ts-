import { createContext, useContext } from "react";
export type User = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "manager";
  active: boolean;
};
export type Site = {
  id: string;
  code: string;
  name: string;
  city: string;
  capacity: number;
};
export type Directory = {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
  city?: string;
};
export type Product = {
  _id: string;
  sku: string;
  name: string;
  description: string;
  price: number;
  category: string;
  supplier: string;
  attributes: Record<string, unknown>;
  supplier_info: Record<string, unknown>;
  minimum: number;
  maximum: number;
  threshold: number;
  reorder: number;
};
export type Stock = {
  warehouse: string;
  product: string;
  quantity: number;
  suggested: number;
  status: string;
  rack: string;
  zone: string;
};
export type Line = { product: string; quantity: number };
export type Job = {
  id: string;
  warehouse: string;
  source: string;
  destination: string;
  customer: string;
  status: string;
  created: string;
  items: Line[];
  product: string;
  quantity: number;
};
export type Move = Line & {
  warehouse: string;
  delta: number;
  reason: string;
  created: string;
  name: string;
  operation: string;
};
export type Stats = {
  series: {
    date: string;
    incoming: number;
    outgoing: number;
    units: number;
    value: number;
    turnover: number;
  }[];
  top: [string, number][];
  performance: Record<string, number>;
  turnover: number;
};
export type Inventory = {
  products: Product[];
  stock: Stock[];
  units: number;
  value: number;
  low: number;
  empty: number;
};
export type Work = { orders: Job[]; transfers: Job[]; replenishment: Job[] };
export type Dialog = { kind: string; record?: object };
export type Data = Inventory &
  Work & {
    sites: Site[];
    categories: Directory[];
    suppliers: Directory[];
    history: Move[];
    stats: Stats;
  };
export type UI = Data & {
  user: User;
  admin: boolean;
  scope: string;
  setScope: (v: string) => void;
  open: (kind: string, record?: object) => void;
  refresh: () => void;
  revision: number;
  days: number;
  setDays: (v: number) => void;
  end: string;
  setEnd: (v: string) => void;
  product: (id: string) => Product | undefined;
  site: (id: string) => Site | undefined;
  theme: () => void;
};
export const Context = createContext<UI>(null!);
export const useData = () => useContext(Context);
export const num = (v: number) =>
  v.toLocaleString("en-US", { maximumFractionDigits: 1 });
export const money = (v: number) => "$" + num(Math.round(v));
export const stamp = (v: string) =>
  new Date(v).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const today = () => new Date().toISOString().slice(0, 10);
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + sessionStorage.token,
    },
    body: JSON.stringify(body),
  });
  if (response.status === 401 && path !== "login")
    window.dispatchEvent(new Event("expired"));
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw Error(
      Array.isArray(data?.detail)
        ? data.detail.map((e: { msg: string }) => e.msg).join("; ")
        : data?.detail || "Service unavailable. Please retry.",
    );
  return data;
}
export async function load(
  scope: string,
  days: number,
  end: string,
): Promise<Data> {
  const query = scope ? "warehouse=" + scope : "";
  const [inventory, sites, categories, suppliers, work, history, stats] =
    await Promise.all([
      api<Inventory>("inventory?" + query),
      api<Site[]>("warehouses"),
      api<Directory[]>("catalog/categories"),
      api<Directory[]>("catalog/suppliers"),
      api<Work>("work"),
      api<Move[]>("history?" + query),
      api<Stats>(
        "analytics?days=" + days + "&" + query + (end ? "&end=" + end : ""),
      ),
    ]);
  return {
    ...inventory,
    sites,
    categories,
    suppliers,
    history,
    stats,
    orders: work.orders.filter((j) => !scope || j.warehouse === scope),
    transfers: work.transfers.filter(
      (j) => !scope || [j.source, j.destination].includes(scope),
    ),
    replenishment: work.replenishment.filter(
      (j) => !scope || j.warehouse === scope,
    ),
  };
}
