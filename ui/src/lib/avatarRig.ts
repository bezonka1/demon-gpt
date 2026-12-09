// Control del esqueleto del avatar (demon.glb). Todo se hace orientando huesos hacia direcciones del
// mundo, así no depende de los ejes locales con que Blender exporta cada hueso.
import * as THREE from "three";

/** El cargador glTF quita puntos y ":" de los nombres ("eye.L" → "eyeL"). */
export const bname = (n: string) => n.replace(/\s/g, "_").replace(/[[\]\.:/]/g, "");

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qc = new THREE.Quaternion();
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const ID = new THREE.Quaternion();

export class Rig {
  bones = new Map<string, THREE.Bone>();
  private rest = new Map<THREE.Object3D, THREE.Quaternion>();
  private restWorld = new Map<THREE.Object3D, THREE.Quaternion>();
  /** dirección del hueso (hacia su hijo) en su espacio local */
  private along = new Map<THREE.Object3D, THREE.Vector3>();

  constructor(root: THREE.Object3D) {
    root.updateWorldMatrix(true, true);
    root.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      this.bones.set(o.name, o as THREE.Bone);
      this.rest.set(o, o.quaternion.clone());
      this.restWorld.set(o, o.getWorldQuaternion(new THREE.Quaternion()));
    });
    for (const b of this.bones.values()) {
      const kids = b.children.filter((c) => (c as THREE.Bone).isBone);
      const mid = kids.find((c) => c.name.startsWith("middle1")); // la mano apunta al dedo corazón
      const ref = kids.length === 1 ? kids[0] : mid;
      // sin hijo (punta del dedo, ojo…): sigue la dirección con la que viene del padre
      const dir = ref ? ref.position.clone() : b.position.clone().applyQuaternion(this.rest.get(b)!.clone().invert());
      this.along.set(b, dir.lengthSq() > 1e-12 ? dir.normalize() : new THREE.Vector3(0, 1, 0));
    }
  }

  b(name: string) {
    return this.bones.get(bname(name));
  }

  reset() {
    this.rest.forEach((q, b) => b.quaternion.copy(q));
  }

  /** Aplica una rotación expresada en el mundo a un hueso (se suma a la que ya tiene). */
  applyWorld(bone: THREE.Object3D, qWorld: THREE.Quaternion) {
    const p = bone.parent!;
    p.updateWorldMatrix(true, false);
    p.getWorldQuaternion(qb);
    qc.copy(qb).invert().multiply(qWorld).multiply(qb);
    bone.quaternion.premultiply(qc);
    bone.updateMatrixWorld(true);
  }

  /** Eje dado en el reposo del padre, girado con lo que el padre se ha movido desde el reposo. */
  parentAxis(bone: THREE.Object3D, axis: THREE.Vector3, out = new THREE.Vector3()) {
    const p = bone.parent!;
    p.updateWorldMatrix(true, false);
    const now = p.getWorldQuaternion(qa);
    const delta = qb.copy(this.restWorld.get(p) ?? ID).invert().premultiply(now);
    return out.copy(axis).applyQuaternion(delta).normalize();
  }

  /** Gira alrededor de un eje del reposo (cabeza, mandíbula, ojos…): sigue bien aunque el padre esté girado. */
  turn(bone: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number) {
    if (!bone || !angle) return;
    this.applyWorld(bone, qa.setFromAxisAngle(this.parentAxis(bone, axis, va), angle));
  }

  worldAlong(bone: THREE.Object3D, out = new THREE.Vector3()) {
    bone.updateWorldMatrix(true, false);
    return out.copy(this.along.get(bone)!).applyQuaternion(bone.getWorldQuaternion(qa)).normalize();
  }

  /** Orienta el hueso para que apunte a `dir` (mundo). w: 0 = no toca, 1 = del todo. */
  aim(bone: THREE.Object3D | undefined, dir: THREE.Vector3 | undefined, w = 1) {
    if (!bone || !dir || w <= 0 || dir.lengthSq() < 1e-10) return;
    const cur = this.worldAlong(bone, vb);
    const full = new THREE.Quaternion().setFromUnitVectors(cur, va.copy(dir).normalize());
    // parte del giro: de la identidad hacia `full` (antes se copiaba la identidad encima y no giraba nada)
    this.applyWorld(bone, w < 1 ? new THREE.Quaternion().slerp(full, w) : full);
  }

  /** Gira el hueso sobre su propio eje para que `localAcross` quede alineado con `across` (mundo). */
  twist(bone: THREE.Object3D | undefined, localAcross: THREE.Vector3, across: THREE.Vector3 | undefined, w = 1) {
    if (!bone || !across || w <= 0) return;
    const axis = this.worldAlong(bone, new THREE.Vector3());
    bone.updateWorldMatrix(true, false);
    const cur = localAcross.clone().applyQuaternion(bone.getWorldQuaternion(qa));
    const proj = (v: THREE.Vector3) => v.clone().sub(axis.clone().multiplyScalar(v.dot(axis))).normalize();
    const a = proj(cur);
    const b = proj(across);
    if (!Number.isFinite(a.x) || !Number.isFinite(b.x)) return;
    let ang = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
    if (a.clone().cross(b).dot(axis) < 0) ang = -ang;
    this.applyWorld(bone, new THREE.Quaternion().setFromAxisAngle(axis, ang * w));
  }

  /** Vector de un hueso a otro en el espacio local del primero (en reposo). */
  localBetween(from: THREE.Object3D, a: THREE.Object3D, b: THREE.Object3D) {
    const pa = a.getWorldPosition(new THREE.Vector3());
    const pb = b.getWorldPosition(new THREE.Vector3());
    return pb.sub(pa).applyQuaternion(from.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
  }
}
