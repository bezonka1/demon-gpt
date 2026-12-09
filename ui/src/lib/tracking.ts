// Seguimiento con la cámara (MediaPipe, todo en el navegador: la imagen no sale del PC).
// Convierte cara, brazos y manos a direcciones en el espacio del avatar, EN ESPEJO:
// levantas tu mano derecha y él levanta la que tienes enfrente (su izquierda).
import * as THREE from "three";
import type { FaceLandmarker, HandLandmarker, Landmark, NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";

const BASE = "/static/mediapipe";
export type Limb = { se: THREE.Vector3; ew: THREE.Vector3 };
export type Hand = { along: THREE.Vector3; across: THREE.Vector3; fingers: Record<string, THREE.Vector3[]> };
export type Track = {
  t: number;
  head?: THREE.Quaternion; // giro de la cabeza ya en espejo
  shapes?: Record<string, number>; // ARKit: jawOpen, eyeBlinkLeft, eyeLookInLeft…
  arm: { L?: Limb; R?: Limb };
  hand: { L?: Hand; R?: Hand };
};

// MediaPipe (imagen sin voltear): x a la derecha de la imagen, y hacia abajo, z alejándose de la cámara.
// El avatar mira a +Z hacia ti. Espejo = invertir el vector entero y cambiar de lado (tu derecha → su izquierda).
const toAvatar = (a: Landmark, b: Landmark) => new THREE.Vector3(-(b.x - a.x), -(b.y - a.y), -(b.z - a.z));

const FINGERS: Record<string, number[]> = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

function handFrom(w: Landmark[]): Hand {
  const fingers: Record<string, THREE.Vector3[]> = {};
  for (const [f, i] of Object.entries(FINGERS)) fingers[f] = [toAvatar(w[i[0]], w[i[1]]), toAvatar(w[i[1]], w[i[2]]), toAvatar(w[i[2]], w[i[3]])];
  return { along: toAvatar(w[0], w[9]), across: toAvatar(w[17], w[5]), fingers };
}

const seen = (l?: NormalizedLandmark) => !!l && (l.visibility ?? 1) > 0.6 && l.x > 0 && l.x < 1 && l.y > 0 && l.y < 1;
const dist2 = (a: NormalizedLandmark, b: NormalizedLandmark) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export class Tracker {
  latest: Track | null = null;
  private face?: FaceLandmarker;
  private hands?: HandLandmarker;
  private pose?: PoseLandmarker;
  private stream?: MediaStream;
  private video?: HTMLVideoElement;
  private raf = 0;
  private lastTime = -1;
  private running = false;

  /** Prepara los modelos (descargados en /static/mediapipe). GPU si se puede; si no, CPU. */
  async load(mode: "VIDEO" | "IMAGE" = "VIDEO") {
    const vision = await import("@mediapipe/tasks-vision");
    const fs = await vision.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const make = async <T,>(create: (o: any) => Promise<T>, model: string, extra: object) => {
      for (const delegate of ["GPU", "CPU"] as const) {
        try {
          return await create({ baseOptions: { modelAssetPath: `${BASE}/${model}`, delegate }, runningMode: mode, ...extra });
        } catch (e) {
          if (delegate === "CPU") throw e;
        }
      }
      throw new Error("sin modelo");
    };
    [this.face, this.hands, this.pose] = await Promise.all([
      make((o) => vision.FaceLandmarker.createFromOptions(fs, o), "face_landmarker.task", {
        numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
      }),
      make((o) => vision.HandLandmarker.createFromOptions(fs, o), "hand_landmarker.task", { numHands: 2 }),
      make((o) => vision.PoseLandmarker.createFromOptions(fs, o), "pose_landmarker_lite.task", { numPoses: 1 }),
    ]);
  }

  async start(video: HTMLVideoElement) {
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
    video.srcObject = this.stream;
    await video.play();
    this.video = video;
    await this.load("VIDEO");
    this.running = true;
    this.loop();
  }

  private loop = () => {
    if (!this.running) return;
    const v = this.video!;
    if (v.paused) v.play().catch(() => {}); // Chromium pausa vídeos mudos que no se ven
    if (v.readyState >= 2 && v.currentTime !== this.lastTime) {
      this.lastTime = v.currentTime;
      this.latest = this.detect(v, performance.now());
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Una detección completa. Con `ts` = vídeo; sin él = imagen suelta (pruebas). */
  detect(src: HTMLVideoElement | HTMLImageElement, ts?: number): Track {
    const run = <R,>(lm: { detect: (s: any) => R; detectForVideo: (s: any, t: number) => R }) => (ts === undefined ? lm.detect(src) : lm.detectForVideo(src, ts));
    const tr: Track = { t: performance.now(), arm: {}, hand: {} };
    const f = run(this.face!);
    if (f.facialTransformationMatrixes?.length) {
      const m = new THREE.Matrix4().fromArray(f.facialTransformationMatrixes[0].data);
      const q = new THREE.Quaternion();
      m.decompose(new THREE.Vector3(), q, new THREE.Vector3());
      const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
      // espejo: el giro a los lados y la inclinación cambian de signo; asentir no
      tr.head = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.x, -e.y, -e.z, "YXZ"));
    }
    if (f.faceBlendshapes?.length) tr.shapes = Object.fromEntries(f.faceBlendshapes[0].categories.map((c) => [c.categoryName, c.score]));
    const p = run(this.pose!);
    const pn = p.landmarks?.[0];
    const pw = p.worldLandmarks?.[0];
    if (pn && pw) {
      // tu derecha (12-14-16) mueve su izquierda; tu izquierda (11-13-15) su derecha
      for (const [side, s, e, w] of [["L", 12, 14, 16], ["R", 11, 13, 15]] as const) {
        if (seen(pn[s]) && seen(pn[e]) && seen(pn[w])) tr.arm[side] = { se: toAvatar(pw[s], pw[e]), ew: toAvatar(pw[e], pw[w]) };
      }
    }
    const h = run(this.hands!);
    h.worldLandmarks?.forEach((w, i) => {
      const wrist = h.landmarks[i][0];
      // la mano va con la muñeca visible más cercana (si está cerca); si no, por la etiqueta, que en
      // esta versión ya es la mano real ("Right" = tu derecha; comprobado con una foto: el cuerpo ve ese brazo como el derecho)
      const byLabel = h.handedness[i]?.[0]?.categoryName === "Right";
      const wrists = pn ? ([[15, false], [16, true]] as const).filter(([k]) => seen(pn[k])) : [];
      const near = wrists.reduce<(typeof wrists)[number] | undefined>((a, b) => (!a || dist2(wrist, pn![b[0]]) < dist2(wrist, pn![a[0]]) ? b : a), undefined);
      const userRight = near && dist2(wrist, pn![near[0]]) < 0.02 ? near[1] : byLabel;
      tr.hand[userRight ? "L" : "R"] = handFrom(w);
    });
    return tr;
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.video) this.video.srcObject = null;
    for (const lm of [this.face, this.hands, this.pose]) lm?.close();
    this.face = this.hands = this.pose = undefined;
    this.latest = null;
  }
}
