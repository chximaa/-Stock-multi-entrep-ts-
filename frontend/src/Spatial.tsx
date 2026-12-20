import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Box, Grid2X2, Scan, Rotate3D } from "lucide-react";
import { api, num, useData, type Stock } from "./data";
import { Title, Card } from "./Dashboard";
const Scene = lazy(() => import("./three/Scene"));
export type Rack = {
  rack: string;
  zone: string;
  units: number;
  items: Stock[];
  color: string;
};
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.error("WebGL renderer failed", error);
  }
  render() {
    return this.state.failed ? (
      <p>3D unavailable. Select a rack from the location list below.</p>
    ) : (
      this.props.children
    );
  }
}
export default function Spatial() {
  const d = useData(),
    wid = d.scope || d.sites[0]?.id;
  const [locations, set] = useState<Rack[]>([]),
    [selected, select] = useState("A-01"),
    [err, error] = useState(""),
    [flat, toggle] = useState(false),
    [overhead, top] = useState(false);
  useEffect(() => {
    if (!wid) return;
    let active = true;
    error("");
    api<{ locations: Rack[] }>("warehouses/" + wid)
      .then((r) => {
        if (active) set(r.locations);
      })
      .catch((e) => error(e.message));
    return () => {
      active = false;
    };
  }, [wid, d.revision]);
  const racks = locations.map((r) => {
    const items = d.stock.filter(
      (s) => s.warehouse === wid && s.rack === r.rack,
    );
    return {
      ...r,
      items,
      color: !items.length
        ? "#7990b1"
        : items.some((s) => s.quantity <= (d.product(s.product)?.minimum ?? 0))
          ? "#ff6783"
          : items.some((s) => s.suggested)
            ? "#ffb454"
            : "#2dd4bf",
    };
  });
  const current = racks.find((r) => r.rack === selected);
  return (
    <>
      <Title
        title="Warehouse 3D"
        sub={
          (d.site(wid)?.name || "No warehouse") +
          " · Select a rack to inspect its stock."
        }
      >
        <button onClick={() => top(!overhead)} disabled={flat}>
          {overhead ? <Rotate3D /> : <Scan />}
          {overhead ? "Perspective" : "Top view"}
        </button>
        <button onClick={() => toggle(!flat)}>
          {flat ? <Box /> : <Grid2X2 />}
          {flat ? "3D view" : "Rack list"}
        </button>
      </Title>
      {err && <p className="error">{err}</p>}
      {wid && (
        <div className="split">
          <section className="card spatial">
            {!flat && (
              <Boundary>
                <Suspense
                  fallback={
                    <div className="skeleton">
                      Preparing warehouse geometry…
                    </div>
                  }
                >
                  <Scene
                    racks={racks}
                    selected={selected}
                    select={select}
                    overhead={overhead}
                  />
                </Suspense>
              </Boundary>
            )}
            <div className="legend">
              {["Available", "Low", "Critical", "Unused"].map((v, i) => (
                <span key={v}>
                  <i
                    style={{
                      background: ["#2dd4bf", "#ffb454", "#ff6783", "#7990b1"][
                        i
                      ],
                    }}
                  />
                  {v}
                </span>
              ))}
            </div>
            <div className="racks">
              {racks.map((r) => (
                <button
                  className={selected === r.rack ? "active" : ""}
                  style={{ borderBottomColor: r.color }}
                  key={r.rack}
                  onClick={() => select(r.rack)}
                >
                  {r.rack}
                  {flat && <small>{num(r.units)} units</small>}
                </button>
              ))}
            </div>
            {!flat && <p>Drag to orbit · Scroll to zoom · Click to select</p>}
          </section>
          <Card title={"Rack " + selected}>
            {current && (
              <>
                <p>
                  Zone {current.zone} · {num(current.units)} units ·{" "}
                  {current.items.length} products
                </p>
                {current.items.map((s) => (
                  <button
                    key={s.product}
                    className="listItem"
                    onClick={() =>
                      d.open("Product details", d.product(s.product))
                    }
                  >
                    <span>
                      {d.product(s.product)?.name}
                      <small>{s.status}</small>
                    </span>
                    <b>{s.quantity}</b>
                  </button>
                ))}
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
