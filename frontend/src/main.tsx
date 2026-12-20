import Spatial from "./Spatial";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { Shell } from "./Shell";
import { Form } from "./Forms";
import { Dashboard } from "./Dashboard";
import {
  Warehouses,
  Inventory,
  Products,
  Suppliers,
  Jobs,
  Activity,
  Settings,
} from "./Pages";
import "@fontsource-variable/inter/index.css";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <BrowserRouter>
      <Shell dialog={(dialog, close) => <Form dialog={dialog} close={close} />}>
        <Routes>
          <Route path="/warehouse-3d" element={<Spatial />} />
          <Route path="/" element={<Dashboard />} />
          <Route path="/analytics" element={<Dashboard analysis />} />
          <Route path="/warehouses" element={<Warehouses />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/products" element={<Products />} />
          <Route path="/suppliers" element={<Suppliers />} />
          {(["orders", "transfers", "replenishment"] as const).map((kind) => (
            <Route
              key={kind}
              path={"/" + kind}
              element={<Jobs kind={kind} />}
            />
          ))}
          <Route path="/activity" element={<Activity />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Shell>
    </BrowserRouter>
  </MotionConfig>,
);
