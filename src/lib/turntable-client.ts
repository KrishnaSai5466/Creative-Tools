import type { WorkerResult } from "@/hooks/useToolWorker";

async function loadModelGroupClient(file: File) {
  const THREE = await import("three");
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
  const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js");

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const buf = await file.arrayBuffer();
  const group = new THREE.Group();

  if (ext === "glb" || ext === "gltf") {
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buf, "");
    group.add(gltf.scene);
  } else if (ext === "obj") {
    const text = new TextDecoder("utf-8").decode(buf);
    group.add(new OBJLoader().parse(text));
  } else if (ext === "stl") {
    const geom = new STLLoader().parse(buf);
    geom.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.38, metalness: 0.25 });
    group.add(new THREE.Mesh(geom, mat));
  } else {
    throw new Error(`Unsupported 3D format for turntable render: .${ext}`);
  }

  const box = new THREE.Box3().setFromObject(group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  group.position.sub(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  group.scale.setScalar(2.0 / maxDim);
  return { THREE, group };
}

/**
 * Renders a transparent PNG product snapshot or 360-degree rotating WebM turntable using a lazy Three.js WebGLRenderer.
 */
export async function renderTurntableClient(
  file: File,
  mode: "png" | "webm-360",
  resolution = 1024,
  bgMode: "transparent" | "studio-dark" = "transparent",
  onStage?: (stage: string, pct: number) => void
): Promise<WorkerResult> {
  onStage?.("Loading Three.js WebGL renderer...", 20);
  const { THREE, group } = await loadModelGroupClient(file);

  const sizePx = Math.max(256, Math.min(2048, resolution));
  const canvas = document.createElement("canvas");
  canvas.width = sizePx;
  canvas.height = sizePx;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(sizePx, sizePx, false);
  renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  if (bgMode === "studio-dark") {
    scene.background = new THREE.Color(0x0f172a);
  }
  scene.add(group);

  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(3, 4, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x93c5fd, 1.0);
  rim.position.set(-3, 2, -3);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  camera.position.set(0, 0.8, 3.6);
  camera.lookAt(0, 0, 0);

  const base = file.name.replace(/\.[^/.]+$/, "");

  try {
    if (mode === "png") {
      group.rotation.y = Math.PI * 0.18;
      renderer.render(scene, camera);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("WebGL snapshot failed."))), "image/png")
      );
      return {
        blob,
        url: URL.createObjectURL(blob),
        fileName: `${base}-render.png`,
        meta: { width: sizePx, height: sizePx, background: bgMode },
      };
    }

    // 360-degree WebM turntable via MediaRecorder
    onStage?.("Recording 360° turntable loop...", 45);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      recorder.onerror = () => reject(new Error("Turntable MediaRecorder failed."));
    });

    recorder.start();
    const totalFrames = 90; // 3 seconds at 30fps
    for (let f = 0; f < totalFrames; f++) {
      group.rotation.y = (f / totalFrames) * Math.PI * 2;
      renderer.render(scene, camera);
      onStage?.(`Rendering frame ${f + 1}/${totalFrames}...`, Math.round(45 + (f / totalFrames) * 50));
      await new Promise((r) => setTimeout(r, 28));
    }
    recorder.stop();
    stream.getTracks().forEach((t) => t.stop());

    const webmBlob = await donePromise;
    return {
      blob: webmBlob,
      url: URL.createObjectURL(webmBlob),
      fileName: `${base}-turntable-360.webm`,
      meta: { frames: totalFrames, resolution: `${sizePx}x${sizePx}` },
    };
  } finally {
    renderer.dispose();
  }
}

