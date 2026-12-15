import * as THREE from 'three';
import { labelTexture, makeJerseyTexture } from './textures';

const SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0x6b3e26, 0xf1c27d, 0x4b2c20];

function shade(hex: string, k: number): THREE.Color {
  const c = new THREE.Color(hex);
  return c.multiplyScalar(k);
}

/** Stylised low-poly basketball player with a running cycle, floor ring and number badge. */
export class PlayerFigure {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private selectRing: THREE.Mesh;
  private badge: THREE.Sprite;
  private tag: THREE.Sprite | null = null;
  private jerseyMat: THREE.MeshStandardMaterial;
  private shortsMat: THREE.MeshStandardMaterial;
  private key = '';
  private tagKey = '';
  private phase = 0;
  yaw = 0;
  private last: THREE.Vector3 | null = null;
  speed = 0;
  private disposables: { dispose: () => void }[] = [];

  constructor(id: string) {
    const t = <T extends { dispose: () => void }>(x: T) => (this.disposables.push(x), x);
    const skinIdx = [...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % SKIN.length;
    const skin = t(new THREE.MeshStandardMaterial({ color: SKIN[skinIdx], roughness: 0.7 }));
    const shoe = t(new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.6 }));
    this.jerseyMat = t(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }));
    this.shortsMat = t(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }));
    const hair = t(new THREE.MeshStandardMaterial({ color: 0x15100d, roughness: 0.9 }));

    const cap = (r: number, len: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(t(new THREE.CapsuleGeometry(r, len, 4, 10)), mat);
      m.castShadow = true;
      return m;
    };

    // Legs pivot at the hips
    for (const [leg, x] of [
      [this.legL, -0.11],
      [this.legR, 0.11],
    ] as const) {
      leg.position.set(0, 0.92, x);
      const thigh = cap(0.085, 0.62, skin);
      thigh.position.y = -0.4;
      const foot = new THREE.Mesh(t(new THREE.BoxGeometry(0.26, 0.09, 0.12)), shoe);
      foot.position.set(0.06, -0.86, 0);
      foot.castShadow = true;
      leg.add(thigh, foot);
      this.body.add(leg);
    }
    const shorts = new THREE.Mesh(t(new THREE.CylinderGeometry(0.22, 0.24, 0.32, 14)), this.shortsMat);
    shorts.position.y = 0.88;
    shorts.castShadow = true;
    this.body.add(shorts);
    const torso = new THREE.Mesh(t(new THREE.CylinderGeometry(0.23, 0.2, 0.62, 18, 1, false)), this.jerseyMat);
    torso.position.y = 1.33;
    torso.castShadow = true;
    this.body.add(torso);
    const shoulders = new THREE.Mesh(t(new THREE.SphereGeometry(0.23, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)), this.jerseyMat);
    shoulders.position.y = 1.62;
    shoulders.scale.set(1, 0.45, 1);
    this.body.add(shoulders);
    for (const [arm, z] of [
      [this.armL, -0.3],
      [this.armR, 0.3],
    ] as const) {
      arm.position.set(0, 1.6, z);
      const a = cap(0.06, 0.55, skin);
      a.position.y = -0.33;
      arm.add(a);
      arm.rotation.x = z > 0 ? -0.12 : 0.12;
      this.body.add(arm);
    }
    const neck = cap(0.06, 0.08, skin);
    neck.position.y = 1.72;
    this.body.add(neck);
    const head = new THREE.Mesh(t(new THREE.SphereGeometry(0.13, 16, 12)), skin);
    head.position.y = 1.88;
    head.castShadow = true;
    const hairCap = new THREE.Mesh(t(new THREE.SphereGeometry(0.135, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2)), hair);
    hairCap.position.y = 1.9;
    hairCap.rotation.z = 0.15;
    this.body.add(head, hairCap);
    this.root.add(this.body);

    // Floor ring in team colour — the clearest cue from a top-down camera
    this.ringMat = t(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring = new THREE.Mesh(t(new THREE.RingGeometry(0.42, 0.52, 40)), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.015;
    this.ring.renderOrder = 2;
    this.root.add(this.ring);
    this.selectRing = new THREE.Mesh(
      t(new THREE.RingGeometry(0.6, 0.72, 40)),
      t(new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.95, depthWrite: false })),
    );
    this.selectRing.rotation.x = -Math.PI / 2;
    this.selectRing.position.y = 0.016;
    this.selectRing.visible = false;
    this.root.add(this.selectRing);

    this.badge = new THREE.Sprite(t(new THREE.SpriteMaterial({ depthTest: false, transparent: true })));
    this.badge.position.y = 2.45;
    this.badge.renderOrder = 10;
    this.root.add(this.badge);
  }

  setLook(teamColor: string, textColor: string, number: string, label: string, size: number, showBadge: boolean) {
    const key = [teamColor, textColor, number].join('|');
    if (key !== this.key) {
      this.key = key;
      this.jerseyMat.map?.dispose();
      this.jerseyMat.map = makeJerseyTexture(teamColor, textColor, number);
      this.jerseyMat.needsUpdate = true;
      this.shortsMat.color = shade(teamColor, 0.82);
      this.ringMat.color = new THREE.Color(teamColor);
      const { texture, aspect } = labelTexture(number || '·', { bg: teamColor, fg: textColor, cond: true, border: 'rgba(255,255,255,0.85)' });
      const m = this.badge.material as THREE.SpriteMaterial;
      m.map = texture;
      m.needsUpdate = true;
      this.badge.scale.set(0.62 * aspect, 0.62, 1);
    }
    this.badge.visible = showBadge;
    if (label !== this.tagKey) {
      this.tagKey = label;
      if (this.tag) {
        this.root.remove(this.tag);
        this.tag.material.dispose();
        this.tag = null;
      }
      if (label) {
        const { texture, aspect } = labelTexture(label.toUpperCase(), { bg: '#A63C17', fg: '#FFFFFF', cond: true });
        this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
        this.tag.scale.set(0.5 * aspect, 0.5, 1);
        this.tag.renderOrder = 10;
        this.root.add(this.tag);
      }
    }
    if (this.tag) this.tag.position.y = showBadge ? 3.0 : 2.45;
    this.body.scale.setScalar(Math.max(0.85, Math.min(1.25, size)));
  }

  setSelected(on: boolean, isHolder: boolean) {
    this.selectRing.visible = on;
    this.ringMat.opacity = isHolder ? 1 : 0.85;
    this.ring.scale.setScalar(isHolder ? 1.12 : 1);
  }

  /** Move to a court position; derives speed and facing from motion. */
  place(x: number, z: number, dt: number, faceTowards: THREE.Vector3 | null, snap: boolean) {
    const p = new THREE.Vector3(x, 0, z);
    if (!this.last || snap || dt <= 0) {
      this.speed = 0;
    } else {
      const v = p.clone().sub(this.last);
      const sp = v.length() / Math.max(dt, 1e-3);
      this.speed = this.speed * 0.7 + sp * 0.3;
      if (sp > 0.25) {
        const target = Math.atan2(-v.z, v.x);
        this.yaw = lerpAngle(this.yaw, target, Math.min(1, dt * 10));
      }
    }
    if (faceTowards && this.speed < 0.4) {
      const d = faceTowards.clone().sub(p);
      if (d.lengthSq() > 0.25) {
        const target = Math.atan2(-d.z, d.x);
        this.yaw = snap ? target : lerpAngle(this.yaw, target, Math.min(1, dt * 5));
      }
    }
    this.last = p;
    this.root.position.copy(p);
    this.body.rotation.y = this.yaw;

    // Running cycle scales with speed
    const run = Math.min(1, this.speed / 4.5);
    if (dt > 0) this.phase += dt * (4 + this.speed * 2.2);
    const swing = Math.sin(this.phase) * 0.75 * run;
    this.legL.rotation.z = swing;
    this.legR.rotation.z = -swing;
    this.armL.rotation.z = -swing * 0.8;
    this.armR.rotation.z = swing * 0.8;
    this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * run;
    // Slight defensive crouch when standing still
    this.body.rotation.z = -0.08 * run;
  }

  /** World position of the right hand, used to put the ball in it. */
  handPosition(out: THREE.Vector3) {
    const fwd = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const right = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    return out.copy(this.root.position).addScaledVector(fwd, 0.14).addScaledVector(right, 0.44);
  }

  dispose() {
    this.jerseyMat.map?.dispose();
    for (const d of this.disposables) d.dispose();
    this.tag?.material.dispose();
  }
}

export function lerpAngle(a: number, b: number, t: number) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
