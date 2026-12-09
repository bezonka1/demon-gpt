// El demonio en 3D: flota, respira, reacciona al estado de la voz, mueve la boca con lo que dice
// y, con la cámara activa, te imita en espejo (cabeza, ojos, parpadeo, boca, brazos y dedos).
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Rig } from "@/lib/avatarRig";
import { Tracker, type Track } from "@/lib/tracking";

export type AvatarState = "idle" | "listening" | "thinking" | "speaking" | "error";
export type Framing = "body" | "bust";
type Props = {
  state?: AvatarState;
  mouth?: () => number; // 0..1, volumen de la voz que habla
  tracking?: boolean; // te imita con la cámara
  framing?: Framing;
  className?: string;
  onCamera?: (status: "off" | "loading" | "on" | "error", error?: string) => void;
};

const FRAMES: Record<Framing, { target: [number, number, number]; dist: number }> = {
  body: { target: [0, 1.05, 0], dist: 6.0 },
  bust: { target: [0, 1.68, 0], dist: 3.3 },
};
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const SIDES = ["L", "R"] as const;
const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];
const ease = (cur: number, target: number, k: number) => cur + (target - cur) * k;

export default function Avatar3D({ state = "idle", mouth, tracking = false, framing = "body", className = "", onCamera }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const live = useRef({ state, mouth, framing });
  live.current = { state, mouth, framing };
  const tracker = useRef<Tracker | null>(null);
  const setFrame = useRef<(f: Framing) => void>(() => {});
  const [cam, setCam] = useState<"off" | "loading" | "on" | "error">("off");
  const [loaded, setLoaded] = useState(false);

  // ── escena ──
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0a0a0a");
    // reflejos suaves de estudio: sin ellos los materiales PBR (tela, hueso) se ven planos
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.15;
    const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 60);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.minDistance = 1.2;
    controls.maxDistance = 9;
    setFrame.current = (f) => {
      const { target, dist } = FRAMES[f];
      controls.target.set(...target);
      camera.position.set(target[0], target[1] + 0.12, target[2] + dist);
      controls.update();
    };
    setFrame.current(live.current.framing);

    scene.add(new THREE.HemisphereLight(0xffeeee, 0x200404, 0.7));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(-1.6, 2.6, 2.4);
    const rim = new THREE.DirectionalLight(0xff3020, 1.8);
    rim.position.set(0.8, 2.4, -2.4);
    const fill = new THREE.DirectionalLight(0xc8d0ff, 0.35);
    fill.position.set(2.2, 1.2, 1.8);
    scene.add(key, rim, fill);
    // halo rojo en el suelo bajo el espectro que flota
    const glowTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d")!;
      const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, "rgba(200,20,15,0.35)");
      grd.addColorStop(1, "rgba(255,40,30,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.01;
    scene.add(glow);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.35, 0.95); // brillo solo en ojos y boca
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let model: THREE.Object3D | null = null;
    let rig: Rig | null = null;
    const eyeMats: THREE.MeshStandardMaterial[] = [];
    const mouthMats: THREE.MeshStandardMaterial[] = [];
    const across: Partial<Record<"L" | "R", THREE.Vector3>> = {};
    const eyeAxis: Partial<Record<"L" | "R", "x" | "y" | "z">> = {};
    new GLTFLoader().load("/static/avatar/demon.glb", (g) => {
      model = g.scene;
      scene.add(model);
      model.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m || !(o as THREE.Mesh).isMesh) return;
        o.frustumCulled = false; // la malla con huesos se sale de su caja al moverse
        // three pinta el sheen de glTF mucho más fuerte que Cycles: la tela salía rosa
        if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) (m as THREE.MeshPhysicalMaterial).sheenColor.multiplyScalar(0.12);
        if (m.name.startsWith("Ojo")) eyeMats.push(m);
        if (m.name.startsWith("Boca")) mouthMats.push(m);
      });
      rig = new Rig(model);
      for (const s of SIDES) {
        const hand = rig.b(`hand.${s}`);
        const index = rig.b(`index.1.${s}`);
        const pinky = rig.b(`pinky.1.${s}`);
        if (hand && index && pinky) across[s] = rig.localBetween(hand, pinky, index);
        // eje local del ojo que en el mundo es "arriba": para parpadear se aplasta ese
        const eye = rig.b(`eye.${s}`);
        if (eye) {
          const up = Y.clone().applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()).invert());
          const a = (["x", "y", "z"] as const).reduce((best, k) => (Math.abs(up[k]) > Math.abs(up[best]) ? k : best), "x" as "x" | "y" | "z");
          eyeAxis[s] = a;
        }
      }
      setLoaded(true);
    });

    // estado suavizado entre fotogramas
    const sm = { head: new THREE.Quaternion(), jaw: 0, gx: 0, gy: 0, blinkL: 0, blinkR: 0, face: 0, w: {} as Record<string, number>, dirs: {} as Record<string, THREE.Vector3> };
    const smooth = (key: string, v?: THREE.Vector3) => {
      if (!v) return sm.dirs[key];
      const n = v.clone().normalize();
      sm.dirs[key] = sm.dirs[key] ? sm.dirs[key].lerp(n, 0.4).normalize() : n;
      return sm.dirs[key];
    };
    const weight = (key: string, on: boolean, k = 0.12) => (sm.w[key] = ease(sm.w[key] ?? 0, on ? 1 : 0, k));
    let nextBlink = 2, blinkStart = -1, nextSaccade = 1;
    let gazeTarget = new THREE.Vector2();
    const timer = new THREE.Timer();
    let raf = 0;

    const frame = () => {
      raf = requestAnimationFrame(frame);
      timer.update();
      const t = timer.getElapsed();
      controls.update();
      if (rig && model) animate(rig, model, t);
      composer.render();
    };

    const animate = (rig: Rig, _model: THREE.Object3D, t: number) => {
      const { state, mouth } = live.current;
      const tr: Track | null = tracker.current?.latest ?? null;
      const fresh = !!tr && performance.now() - tr.t < 600;
      const b = (n: string) => rig.b(n);
      rig.reset();
      glow.material.opacity = 0.45 - 0.1 * Math.sin(t * 1.3);

      // respira y se balancea un poco, con estilo
      rig.turn(b("chest"), X, 0.025 * Math.sin(t * 1.6));
      rig.turn(b("spine"), Z, 0.015 * Math.sin(t * 0.7));
      if (state === "listening") rig.turn(b("spine"), X, 0.07); // se inclina hacia ti
      if (state === "error") rig.turn(b("neck"), X, 0.2);

      // cabeza: tu cara, o un leve vaivén
      const faceW = weight("face", fresh && !!tr?.head, 0.15);
      if (fresh && tr?.head) sm.head.slerp(tr.head, 0.35);
      else sm.head.slerp(new THREE.Quaternion(), 0.08);
      rig.applyWorld(b("neck")!, new THREE.Quaternion().slerp(sm.head, 0.4 * faceW));
      rig.applyWorld(b("head")!, new THREE.Quaternion().slerp(sm.head, 0.6 * faceW));
      const idle = 1 - faceW;
      rig.turn(b("head"), Y, idle * 0.09 * Math.sin(t * 0.45));
      rig.turn(b("head"), X, idle * 0.03 * Math.sin(t * 0.8));
      if (state === "thinking") {
        rig.turn(b("head"), Z, 0.16 * idle);
        rig.turn(b("head"), X, -0.1 * idle);
      }

      // ojos: tu mirada (en espejo) o miradas sueltas
      const sh = fresh ? tr?.shapes : undefined;
      let gx: number, gy: number, bl: number, br: number;
      if (sh) {
        gx = ((sh.eyeLookOutLeft ?? 0) - (sh.eyeLookInLeft ?? 0) + (sh.eyeLookInRight ?? 0) - (sh.eyeLookOutRight ?? 0)) / 2;
        gy = ((sh.eyeLookUpLeft ?? 0) + (sh.eyeLookUpRight ?? 0) - (sh.eyeLookDownLeft ?? 0) - (sh.eyeLookDownRight ?? 0)) / 2;
        bl = sh.eyeBlinkRight ?? 0; // tu ojo derecho es su izquierdo
        br = sh.eyeBlinkLeft ?? 0;
      } else {
        if (t > nextSaccade) {
          gazeTarget = new THREE.Vector2((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.3);
          nextSaccade = t + 1.2 + Math.random() * 2.2;
        }
        gx = gazeTarget.x;
        gy = state === "thinking" ? 0.5 : gazeTarget.y;
        if (t > nextBlink) {
          blinkStart = t;
          nextBlink = t + 2.5 + Math.random() * 3;
        }
        const k = blinkStart >= 0 ? Math.max(0, 1 - Math.abs(t - blinkStart - 0.07) / 0.07) : 0;
        bl = br = k;
      }
      sm.gx = ease(sm.gx, gx, 0.3);
      sm.gy = ease(sm.gy, gy, 0.3);
      sm.blinkL = ease(sm.blinkL, bl, 0.5);
      sm.blinkR = ease(sm.blinkR, br, 0.5);
      for (const s of SIDES) {
        const eye = b(`eye.${s}`);
        rig.turn(eye, Y, -sm.gx * 0.5);
        rig.turn(eye, X, -sm.gy * 0.4);
        const ax = eyeAxis[s];
        if (eye && ax) eye.scale[ax] = 1 - 0.85 * (s === "L" ? sm.blinkL : sm.blinkR);
      }
      const pulse = state === "thinking" ? 0.6 + 0.4 * Math.sin(t * 6) : state === "listening" ? 1.25 : state === "error" ? 0.35 : 1;
      for (const m of eyeMats) m.emissiveIntensity = 4.5 * pulse * (1 - 0.85 * Math.max(sm.blinkL, sm.blinkR));

      // boca: la voz que suena o tu boca (cámara)
      const voice = state === "speaking" && mouth ? mouth() : 0;
      sm.jaw = ease(sm.jaw, Math.max(voice * 1.15, (sh?.jawOpen ?? 0) * 1.1), 0.4);
      rig.turn(b("jaw"), X, Math.min(1, sm.jaw) * 0.34);
      for (const m of mouthMats) m.emissiveIntensity = 1.2 + sm.jaw * 4;
      if (state === "speaking") rig.turn(b("head"), X, idle * 0.05 * voice);

      // brazos, manos y dedos
      for (const s of SIDES) {
        const arm = fresh ? tr?.arm[s] : undefined;
        const aw = weight(`arm${s}`, !!arm);
        rig.aim(b(`upper_arm.${s}`), smooth(`se${s}`, arm?.se), aw);
        rig.aim(b(`forearm.${s}`), smooth(`ew${s}`, arm?.ew), aw);
        const sw = 1 - aw; // sin cámara: balanceo suave
        rig.turn(b(`upper_arm.${s}`), X, sw * (0.05 * Math.sin(t * 1.1 + (s === "L" ? 0 : 1.7)) - (state === "speaking" ? 0.12 * voice : 0)));
        const hand = fresh ? tr?.hand[s] : undefined;
        const hw = weight(`hand${s}`, !!hand, 0.18);
        rig.aim(b(`hand.${s}`), smooth(`ha${s}`, hand?.along), hw);
        rig.twist(b(`hand.${s}`), across[s] ?? X, smooth(`hx${s}`, hand?.across), hw);
        for (const f of FINGERS) for (let k = 0; k < 3; k++) rig.aim(b(`${f}.${k + 1}.${s}`), smooth(`${f}${k}${s}`, hand?.fingers[f][k]), hw);
      }
    };
    frame();

    // gancho de pruebas: ?avatartest → window.__avatarTest(url) aplica una foto como si fuera la cámara
    if (location.search.includes("avatartest")) {
      (window as any).__avatarTest = async (url: string) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const tr = new Tracker();
        await tr.load("IMAGE");
        const res = tr.detect(img);
        tracker.current = { latest: res } as Tracker;
        const keep = setInterval(() => res && (res.t = performance.now()), 100); // que no caduque
        (window as any).__avatarTestStop = () => clearInterval(keep);
        const f = (v?: THREE.Vector3) => v && [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
        (window as any).__avatarDebug = () => ({ w: sm.w, se: f(sm.dirs.seL), ew: f(sm.dirs.ewL), raw_se: f(res.arm.L?.se?.clone().normalize()), raw_ew: f(res.arm.L?.ew?.clone().normalize()) });
        return { cara: !!res.head, brazos: Object.keys(res.arm), manos: Object.keys(res.hand), jawOpen: res.shapes?.jawOpen };
      };
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      composer.dispose();
      pmrem.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        mats.forEach((x) => x.dispose());
      });
      el.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => setFrame.current(framing), [framing]);

  // ── cámara ──
  useEffect(() => {
    const report = (s: typeof cam, e?: string) => {
      setCam(s);
      onCamera?.(s, e);
    };
    if (!tracking) {
      report("off");
      return;
    }
    let cancelled = false;
    const tr = new Tracker();
    report("loading");
    tr.start(videoRef.current!)
      .then(() => {
        if (cancelled) tr.stop();
        else {
          tracker.current = tr;
          report("on");
        }
      })
      .catch((e: Error) => {
        tr.stop();
        report("error", e.name === "NotAllowedError" ? "No me dejaste usar la cámara." : e.name === "NotFoundError" ? "No encuentro ninguna cámara." : e.message);
      });
    return () => {
      cancelled = true;
      tr.stop();
      if (tracker.current === tr) tracker.current = null;
    };
  }, [tracking]);

  return (
    <div className={`overflow-hidden ${/\b(absolute|fixed)\b/.test(className) ? className : `relative ${className}`}`}>
      <div ref={host} className="absolute inset-0" />
      {!loaded && <div className="absolute inset-0 flex items-center justify-center text-sm text-neutral-500"><span className="shimmer">Invocando al demonio…</span></div>}
      {/* tu cámara en espejo, pequeña, para ver qué está imitando */}
      <video
        ref={videoRef}
        muted
        playsInline
        className={`pointer-events-none absolute bottom-3 right-3 w-36 -scale-x-100 rounded-lg border border-neutral-800 shadow-lg ${cam === "on" ? "" : "opacity-0"}`} // sin display:none: oculto se pausa
      />
      {cam === "loading" && <div className="absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 text-[11px] text-neutral-300 backdrop-blur shimmer">Preparando la cámara…</div>}
    </div>
  );
}
