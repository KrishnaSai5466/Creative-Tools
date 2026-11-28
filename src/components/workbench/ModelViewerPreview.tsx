"use client";

import React, { useEffect, useRef, useState } from "react";
import { Box, RotateCw } from "lucide-react";

interface ModelViewerPreviewProps {
  file: File;
}

export default function ModelViewerPreview({ file }: ModelViewerPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const wireframeRef = useRef(false);
  const autoRotateRef = useRef(true);
  const meshesRef = useRef<import("three").Mesh[]>([]);
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [stats, setStats] = useState<{ triangles: number; vertices: number; dims: string } | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    wireframeRef.current = wireframe;
    for (const m of meshesRef.current) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => {
        if ("wireframe" in mat) mat.wireframe = wireframe;
      });
    }
  }, [wireframe]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let cleanupFn: (() => void) | null = null;

    (async () => {
      try {
        setLoadErr(null);
        const host = hostRef.current;
        if (!host) return;

        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
        const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
        const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js");

        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        const buf = await file.arrayBuffer();
        if (cancelled) return;

        const group = new THREE.Group();
        if (ext === "glb" || ext === "gltf") {
          const gltf = await new GLTFLoader().parseAsync(buf, "");
          group.add(gltf.scene);
        } else if (ext === "obj") {
          group.add(new OBJLoader().parse(new TextDecoder("utf-8").decode(buf)));
        } else if (ext === "stl") {
          const geom = new STLLoader().parse(buf);
          geom.computeVertexNormals();
          group.add(
            new THREE.Mesh(
              geom,
              new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4, metalness: 0.2 })
            )
          );
        } else {
          setLoadErr(`Live WebGL preview supports .glb, .gltf, .obj, and .stl.`);
          return;
        }

        if (cancelled) return;

        let tris = 0;
        let verts = 0;
        const collected: import("three").Mesh[] = [];
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            collected.push(obj);
            const g = obj.geometry;
            const pos = g.attributes.position;
            if (pos) verts += pos.count;
            tris += g.index ? Math.round(g.index.count / 3) : pos ? Math.round(pos.count / 3) : 0;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => {
              if ("wireframe" in m) m.wireframe = wireframeRef.current;
            });
          }
        });
        meshesRef.current = collected;

        const box = new THREE.Box3().setFromObject(group);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        group.position.sub(center);
        const scale = 2.1 / Math.max(size.x, size.y, size.z, 0.001);
        group.scale.setScalar(scale);

        setStats({
          triangles: tris,
          vertices: verts,
          dims: `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}`,
        });

        const width = host.clientWidth || 560;
        const height = 240;
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        host.innerHTML = "";
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.add(group);
        scene.add(new THREE.GridHelper(4, 12, 0x64748b, 0x334155));
        scene.add(new THREE.AmbientLight(0xffffff, 0.9));
        const dir = new THREE.DirectionalLight(0xffffff, 1.6);
        dir.position.set(3, 5, 4);
        scene.add(dir);

        const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 100);
        camera.position.set(2.4, 1.8, 3.0);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;

        const tick = () => {
          if (cancelled) return;
          if (autoRotateRef.current) group.rotation.y += 0.006;
          controls.update();
          renderer.render(scene, camera);
          rafId = requestAnimationFrame(tick);
        };
        tick();

        cleanupFn = () => {
          cancelAnimationFrame(rafId);
          controls.dispose();
          renderer.dispose();
          if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
        };
      } catch (err) {
        if (!cancelled) setLoadErr(err instanceof Error ? err.message : "Could not initialize 3D preview.");
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      cleanupFn?.();
      meshesRef.current = [];
    };
  }, [file]);

  return (
    <div className="neo-recessed space-y-2 rounded-2xl p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-bold">
          <Box className="h-3.5 w-3.5 text-[var(--accent-1)]" />
          Interactive WebGL Preview
        </span>
        <div className="flex items-center gap-2">
          {stats && (
            <span className="text-[11px] text-[var(--text-muted)]">
              {stats.triangles.toLocaleString()} tris • {stats.vertices.toLocaleString()} verts • {stats.dims}
            </span>
          )}
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
              wireframe ? "bg-[var(--accent-1)] text-white" : "bg-slate-500/20"
            }`}
          >
            Wireframe
          </button>
          <button
            type="button"
            onClick={() => setAutoRotate((a) => !a)}
            className="flex items-center gap-1 rounded-lg bg-slate-500/20 px-2.5 py-1 text-[11px] font-bold"
          >
            <RotateCw className="h-3 w-3" />
            {autoRotate ? "Spin On" : "Spin Off"}
          </button>
        </div>
      </div>

      {loadErr ? (
        <div className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">{loadErr}</div>
      ) : (
        <div ref={hostRef} className="h-[240px] w-full overflow-hidden rounded-xl bg-slate-950/70" />
      )}
    </div>
  );
}

