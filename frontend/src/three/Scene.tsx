import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useReducedMotion } from "framer-motion";
import { Color, Object3D, Vector3, type InstancedMesh } from "three";
import type { Rack } from "../Spatial";
type Props = {
  racks: Rack[];
  selected: string;
  select: (rack: string) => void;
  overhead: boolean;
};
type Block = {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: string;
  id?: string;
};
function Layout({ racks, select, selected }: Props) {
  const ref = useRef<InstancedMesh>(null!),
    [hover, set] = useState("");
  const blocks: Block[] = [];
  function block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    id?: string,
  ) {
    blocks.push({ x, y, z, w, h, d, color, id });
  }
  block(0, -0.23, 0, 28, 0.4, 22, "#34435c");
  for (const side of [-1, 1]) {
    block(13.9 * side, 0.65, 0, 0.18, 1.4, 22, "#50647b");
    block(
      6.8 * side,
      0.01,
      8.8,
      10,
      0.035,
      3,
      side < 0 ? "#24676b" : "#2c568a",
    );
    for (let i = 0; i < 5; i++)
      block(side * 6.8 + (i - 2) * 2, 0.05, 10, 1.6, 0.08, 0.15, "#fbb74f");
  }
  block(0, 1, -10.9, 28, 2, 0.22, "#536782");
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 12; j++)
      block(j * 2 - 11, 0.01, -9.8 + i * 4, 1.3, 0.03, 0.07, "#f8b64f");
  }
  racks.forEach((r, index) => {
    const x = ((index % 6) - 2.5) * 4.05,
      z = Math.floor(index / 6) * 4.05 - 7.8;
    const active = r.rack === selected;
    const steel = active ? "#5aaaff" : hover === r.rack ? "#aedbff" : "#6c83a5";
    const add = (
      dx: number,
      y: number,
      dz: number,
      w: number,
      h: number,
      d: number,
      c: string,
    ) => block(x + dx, y, z + dz, w, h, d, c, r.rack);
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        add(a * 1.69, 1.6, b * 0.78, 0.12, 3.2, 0.12, steel);
    for (let level = 0; level < 3; level++) {
      const y = 0.2 + level;
      add(0, y, 0, 3.5, 0.13, 1.62, steel);
      add(0, y, 0.83, 3.5, 0.095, 0.08, r.color);
      for (let n = 0; n < 4; n++) {
        if (level * 4 + n >= Math.ceil(Math.min(12, r.units / 85))) continue;
        const h = 0.48 + ((index * 3 + n + level) % 4) * 0.1,
          dx = (n - 1.5) * 0.8;
        add(
          dx,
          y + h / 2 + 0.08,
          0,
          0.72,
          h,
          1.37,
          ["#b58a63", "#d6af81", "#dab78e"][(index + n) % 3],
        );
        add(dx, y + h + 0.09, 0, 0.12, 0.02, 1.36, "#f3d6ad");
        add(dx, y + h * 0.6, 0.7, 0.31, 0.2, 0.02, "#f1e8d7");
      }
    }
    add(0, 3.15, 0, 3.52, 0.12, 1.7, active ? "#428dff" : r.color);
    if (active) add(0, 0.02, 0, 3.96, 0.055, 2.28, "#408aff");
  });
  useLayoutEffect(() => {
    const temp = new Object3D();
    blocks.forEach((b, i) => {
      temp.position.set(b.x, b.y, b.z);
      temp.scale.set(b.w, b.h, b.d);
      temp.updateMatrix();
      ref.current.setMatrixAt(i, temp.matrix);
      ref.current.setColorAt(i, new Color(b.color));
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [blocks]);
  return (
    <>
      <instancedMesh
        key={blocks.length}
        ref={ref}
        args={[undefined, undefined, blocks.length]}
        onPointerOut={() => set("")}
        onPointerMove={(e) => {
          e.stopPropagation();
          set(blocks[e.instanceId!]?.id || "");
        }}
        onClick={(e) => {
          const id = blocks[e.instanceId!]?.id;
          if (id && e.delta < 5) {
            e.stopPropagation();
            select(id);
          }
        }}
      >
        <boxGeometry />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
    </>
  );
}

// One DOM overlay avoids a separate React root for every Drei HTML label.
function Labels({
  nodes,
  points,
}: {
  nodes: RefObject<HTMLDivElement | null>;
  points: Vector3[];
}) {
  const point = useRef(new Vector3());
  useFrame(({ camera, size }) => {
    points.forEach((position, i) => {
      const node = nodes.current?.children[i] as HTMLElement | undefined;
      if (!node) return;
      const p = point.current.copy(position).project(camera);
      node.style.visibility = p.z > 1 || p.z < -1 ? "hidden" : "visible";
      node.style.transform =
        "translate(-50%,-50%) translate(" +
        Math.round(((1 + p.x) * size.width) / 2) +
        "px," +
        Math.round(((1 - p.y) * size.height) / 2) +
        "px)";
    });
  });
  return null;
}
function Camera({ overhead }: { overhead: boolean }) {
  const target = useRef<Vector3 | null>(null),
    reduce = useReducedMotion();
  useLayoutEffect(() => {
    target.current = overhead
      ? new Vector3(0, 37, 0.01)
      : new Vector3(19, 23, 27);
  }, [overhead]);
  useFrame(({ camera, invalidate }, delta) => {
    if (target.current) {
      invalidate();
      camera.position.lerp(
        target.current,
        reduce ? 1 : 1 - Math.exp(-7 * delta),
      );
      camera.lookAt(0, 0, 0);
      if (camera.position.distanceTo(target.current) < 0.08)
        target.current = null;
    }
  });
  return (
    <OrbitControls
      makeDefault
      enablePan={false}
      minDistance={8}
      maxDistance={58}
      maxPolarAngle={1.48}
      onStart={() => (target.current = null)}
    />
  );
}
export default function Scene(props: Props) {
  const nodes = useRef<HTMLDivElement>(null);
  const names = [...props.racks.map((r) => r.rack), "RECEIVING", "DISPATCH"];
  const points = [
    ...props.racks.map(
      (_, i) =>
        new Vector3(
          ((i % 6) - 2.5) * 4.05,
          3.43,
          Math.floor(i / 6) * 4.05 - 7.8,
        ),
    ),
    new Vector3(-6.8, 0.22, 8.7),
    new Vector3(6.8, 0.22, 8.7),
  ];
  return (
    <div className="scene">
      <Canvas
        frameloop="demand"
        camera={{ position: [21, 23, 29], fov: 43 }}
        dpr={[1, 1.5]}
        fallback={<p>WebGL unavailable. Use the rack list.</p>}
      >
        <color attach="background" args={["#091323"]} />
        <hemisphereLight intensity={1.65} groundColor="#8aa2cd" />
        <directionalLight position={[7, 12, 6]} intensity={2.1} />
        <Layout {...props} />
        <Camera overhead={props.overhead} />
        <Labels nodes={nodes} points={points} />
      </Canvas>
      <div className="labels" ref={nodes}>
        {names.map((name) => (
          <span
            className={name === props.selected ? "rackTag selected" : "rackTag"}
            key={name}
          >
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}
