/**
 * 3D view of a play. Uses the same AnimationEngine frame and the same floor
 * notation as the 2D board; only the presentation differs (arena, figures,
 * cameras). Works offline: everything is generated procedurally.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DIMS, courtWorldBounds, rimPos } from '../court/geometry';
import type { Play, Vec } from '../model/types';
import { COLORS, buildScene, type Prim } from '../scene/build';
import { type StepStart, evaluateStep } from '../scene/engine';
import { buildArena, type Arena } from './arena';
import { buildOverlay, type FloorText } from './overlay';
import { PlayerFigure } from './player3d';
import { labelTexture, makeBallTexture } from './textures';

export type CameraPreset = 'top' | 'tactical' | 'broadcast' | 'free';

export const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'top', label: 'Сверху' },
  { id: 'tactical', label: 'Тактика' },
  { id: 'broadcast', label: 'Трансляция' },
  { id: 'free', label: 'Свободно' },
];

export interface SceneInput {
  play: Play;
  stepIndex: number;
  /** Local step time 0..1, or null for the static editing view. */
  t: number | null;
  starts: StepStart[];
  selectedId: string | null;
  showBadges: boolean;
  /** Extra floor primitives: gesture preview, handles, ghost markers. */
  extra?: Prim[];
}

const BALL_R = 0.19;

export class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
  controls: OrbitControls | null = null;
  private arena: Arena | null = null;
  private arenaKey = '';
  private figures = new Map<string, PlayerFigure>();
  ball: THREE.Mesh;
  private ballMat: THREE.MeshStandardMaterial;
  private overlay: ReturnType<typeof buildOverlay> | null = null;
  private overlayKey = '';
  private sprites: THREE.Sprite[] = [];
  private sun: THREE.DirectionalLight;
  private goal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private preset: CameraPreset = 'tactical';
  private presetBase: { offset: THREE.Vector3; target: THREE.Vector3 } | null = null;
  followBall = false;
  private clock = 0;
  private dribblePhase = 0;
  private drop: { from: number; t: number } | null = null;
  private lastFlightShot = false;
  private lastInput: SceneInput | null = null;
  private mobile: boolean;

  constructor(canvas: HTMLCanvasElement, opts: { preserveDrawingBuffer?: boolean; mobile?: boolean; pixelRatio?: number } = {}) {
    this.mobile = !!opts.mobile;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!opts.preserveDrawingBuffer, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(opts.pixelRatio ?? Math.min(window.devicePixelRatio || 1, this.mobile ? 2 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = new THREE.Color(0x0d0b0a);
    this.scene.fog = new THREE.Fog(0x0d0b0a, 55, 120);

    this.scene.add(new THREE.HemisphereLight(0xfff4e8, 0x2a1d16, 1.35));
    this.sun = new THREE.DirectionalLight(0xffffff, 2.1);
    this.sun.position.set(6, 28, 9);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    s.camera.left = -19;
    s.camera.right = 19;
    s.camera.top = 12;
    s.camera.bottom = -12;
    s.camera.near = 5;
    s.camera.far = 60;
    s.bias = -0.0004;
    s.normalBias = 0.02;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.ballMat = new THREE.MeshStandardMaterial({ map: makeBallTexture(), roughness: 0.65 });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), this.ballMat);
    this.ball.castShadow = true;
    this.ball.visible = false;
    this.scene.add(this.ball);
  }

  enableControls(dom: HTMLElement) {
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 90;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('start', () => {
      this.goal = null;
    });
    return this.controls;
  }

  /** Configure what the controls may do: in drawing mode only zooming. */
  setInteractionMode(camera: boolean) {
    if (!this.controls) return;
    this.controls.enableRotate = camera;
    this.controls.enablePan = camera;
    this.controls.enableZoom = true;
    this.controls.touches.ONE = camera ? THREE.TOUCH.ROTATE : (null as unknown as THREE.TOUCH);
    this.controls.touches.TWO = camera ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE;
    this.controls.mouseButtons.LEFT = camera ? THREE.MOUSE.ROTATE : (null as unknown as THREE.MOUSE);
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    if (this.lastInput && this.preset !== 'free') this.setCameraPreset(this.preset, this.lastInput.play, true);
  }

  private ensureArena(play: Play) {
    const key = play.court.standard;
    if (key === this.arenaKey) return;
    if (this.arena) {
      this.scene.remove(this.arena.group);
      this.arena.dispose();
    }
    const maxTex = this.renderer.capabilities.maxTextureSize;
    this.arena = buildArena(play.court.standard, { textureWidth: Math.min(maxTex, this.mobile ? 2048 : 3072) });
    this.scene.add(this.arena.group);
    this.arenaKey = key;
  }

  /* ------------------------------------------------------------ camera */

  setCameraPreset(preset: CameraPreset, play: Play, immediate = false) {
    this.preset = preset;
    if (preset === 'free') {
      this.goal = null;
      return;
    }
    const r = courtWorldBounds(play.court.type, play.court.standard, 0.6);
    const a = play.court.type === 'back' ? -1 : 1; // the offence looks toward the far basket
    const tilt = preset === 'top' ? 0.12 : preset === 'tactical' ? 0.68 : 1.0;
    const fov = (this.camera.fov * Math.PI) / 180;
    const aspect = this.camera.aspect || 1;
    const spanX = r.x1 - r.x0;
    const spanY = r.y1 - r.y0;
    let dir: THREE.Vector3;
    let up: number;
    let right: number;
    if (preset === 'broadcast') {
      dir = new THREE.Vector3(0, 0, 1);
      up = spanY;
      right = spanX;
    } else {
      dir = new THREE.Vector3(-a, 0, 0);
      up = spanX;
      right = spanY;
    }
    // Tall frames (phones, 9:16 video) may crop the sidelines a little so players stay large.
    const widthNeed = aspect < 1 ? (right / aspect) * 0.86 : right / aspect;
    const need = Math.max(up * (Math.cos(tilt) * 0.9 + 0.12), widthNeed) * 1.05;
    const dist = need / (2 * Math.tan(fov / 2));
    const target = new THREE.Vector3((r.x0 + r.x1) / 2, 0, (r.y0 + r.y1) / 2);
    if (preset !== 'top') target.addScaledVector(dir, -up * 0.04);
    const offset = dir.clone().multiplyScalar(dist * Math.sin(tilt)).add(new THREE.Vector3(0, dist * Math.cos(tilt), 0));
    this.presetBase = { offset, target };
    const pos = target.clone().add(offset);
    if (immediate) {
      this.camera.position.copy(pos);
      this.camera.lookAt(target);
      if (this.controls) {
        this.controls.target.copy(target);
        this.controls.update();
      }
      this.goal = null;
    } else this.goal = { pos, target };
  }

  /* ------------------------------------------------------------ scene state */

  setInput(input: SceneInput, dt: number) {
    this.lastInput = input;
    const { play } = input;
    this.ensureArena(play);
    const playing = input.t !== null;
    const step = play.steps[input.stepIndex];
    const start = input.starts[input.stepIndex];
    const frame = evaluateStep(play, step, start, input.t ?? 0);
    this.clock += dt;

    // Players
    const alive = new Set<string>();
    const visPlayers = play.layers.players.visible;
    const holder = frame.ball && frame.ball.flight === null ? frame.ball.holder : null;
    const ballWorld = frame.ball ? new THREE.Vector3(frame.ball.pos.x, 0, frame.ball.pos.y) : null;
    for (const p of play.players) {
      alive.add(p.id);
      let f = this.figures.get(p.id);
      if (!f) {
        f = new PlayerFigure(p.id);
        this.figures.set(p.id, f);
        this.scene.add(f.root);
      }
      const team = play.teams[p.team];
      f.setLook(team.color, team.textColor, p.number, play.layers.text.visible ? p.label : '', p.size, input.showBadges);
      f.root.visible = visPlayers;
      const pos = frame.positions[p.id];
      if (!pos) continue;
      // The ball handler faces the basket, everyone else watches the ball.
      const rim = rimPos(play.court.standard, pos.x >= 0 ? 1 : -1);
      const face = p.id === holder ? new THREE.Vector3(rim.x, 0, rim.y) : ballWorld ?? new THREE.Vector3(rim.x, 0, rim.y);
      f.place(pos.x, pos.y, dt, face, !playing);
      f.setSelected(input.selectedId === p.id, p.id === holder);
    }
    for (const [id, f] of this.figures) {
      if (alive.has(id)) continue;
      this.scene.remove(f.root);
      f.dispose();
      this.figures.delete(id);
    }

    // Ball
    this.updateBall(input, frame, dt);

    // Floor notation (paths, screens, drawings) from the shared scene builder
    const scene = buildScene(play, {
      stepIndex: input.stepIndex,
      starts: input.starts,
      t: input.t,
      showPaths: play.playback.showPaths,
      selectedId: input.selectedId,
      skipCourt: true,
      skipBodies: true,
    });
    const prims = input.extra ? [...scene.prims, ...input.extra] : scene.prims;
    const key = JSON.stringify(prims);
    if (key !== this.overlayKey) {
      this.overlayKey = key;
      if (this.overlay) {
        this.scene.remove(this.overlay.group);
        this.overlay.dispose();
      }
      this.overlay = buildOverlay(prims);
      this.scene.add(this.overlay.group);
      this.updateTexts(this.overlay.texts);
    }

    // Follow the ball while playing
    if (this.followBall && playing && this.presetBase && this.preset !== 'free' && ballWorld) {
      const target = this.presetBase.target.clone().lerp(new THREE.Vector3(this.ball.position.x, 0, this.ball.position.z), 0.55);
      this.goal = { target, pos: target.clone().add(this.presetBase.offset.clone().multiplyScalar(0.72)) };
    } else if (this.followBall && !playing && this.presetBase && this.preset !== 'free') {
      this.goal = { target: this.presetBase.target.clone(), pos: this.presetBase.target.clone().add(this.presetBase.offset) };
    }
  }

  private updateBall(input: SceneInput, frame: ReturnType<typeof evaluateStep>, dt: number) {
    const b = frame.ball;
    const vis = !!b && input.play.layers.ball.visible;
    this.ball.visible = vis;
    if (!b || !vis) return;
    const step = input.play.steps[input.stepIndex];
    const t = input.t ?? 0;
    const activeShot = step.actions.some((a) => a.kind === 'shot' && t >= a.start && t < a.end);
    const pos = new THREE.Vector3(b.pos.x, 0, b.pos.y);
    let h = BALL_R;
    if (b.flight !== null) {
      const f = b.flight;
      if (activeShot) h = 2.25 + (3.2 - 2.25) * f + Math.sin(Math.PI * f) * 2.3;
      else {
        const pass = step.actions.find((a) => a.kind === 'pass' && t >= a.start && t < a.end);
        const lob = pass && pass.kind === 'pass' && pass.bend ? 1.6 : 0.45;
        h = 1.2 + Math.sin(Math.PI * f) * lob;
      }
      this.lastFlightShot = activeShot;
      this.drop = null;
    } else if (b.holder) {
      const fig = this.figures.get(b.holder);
      if (fig) fig.handPosition(pos);
      const dribbling = step.actions.some((a) => a.kind === 'dribble' && a.player === b.holder && t > a.start && t < a.end) || (fig ? fig.speed > 1.2 : false);
      if (dribbling && input.t !== null) {
        this.dribblePhase += dt * 9;
        h = BALL_R + Math.abs(Math.sin(this.dribblePhase)) * 0.85;
      } else h = 1.05;
      this.lastFlightShot = false;
      this.drop = null;
    } else {
      // Loose ball. Right after a made shot, let it fall through the net.
      if (this.lastFlightShot && input.t !== null) {
        this.drop = { from: 3.05, t: 0 };
        this.lastFlightShot = false;
      }
      if (this.drop && input.t !== null) {
        this.drop.t = Math.min(1, this.drop.t + dt / 0.55);
        const k = this.drop.t;
        h = this.drop.from - (this.drop.from - BALL_R) * k * k;
        if (k >= 1) this.drop = null;
      } else h = BALL_R;
    }
    pos.y = h;
    this.ball.position.copy(pos);
    this.ball.rotation.x += dt * 6;
  }

  private updateTexts(texts: FloorText[]) {
    while (this.sprites.length > texts.length) {
      const s = this.sprites.pop()!;
      this.scene.remove(s);
      s.material.dispose();
    }
    texts.forEach((tx, i) => {
      let s = this.sprites[i];
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
        s.renderOrder = 9;
        this.sprites.push(s);
        this.scene.add(s);
      }
      const { texture, aspect } = labelTexture(tx.text, { fg: tx.color, cond: true });
      s.material.map = texture;
      s.material.opacity = tx.opacity;
      s.material.needsUpdate = true;
      const hgt = Math.max(0.35, tx.size * 1.5);
      s.scale.set(hgt * aspect, hgt, 1);
      s.position.set(tx.p.x, 0.35, tx.p.y);
    });
  }

  /** Advance camera transitions; returns true while something is still moving. */
  tick(dt: number): boolean {
    let moving = false;
    if (this.goal) {
      const k = 1 - Math.exp(-dt * 5);
      this.camera.position.lerp(this.goal.pos, k);
      const tgt = this.controls ? this.controls.target : new THREE.Vector3();
      if (!this.controls) {
        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);
        tgt.copy(this.camera.position).addScaledVector(dir, 10);
      }
      tgt.lerp(this.goal.target, k);
      this.camera.lookAt(tgt);
      if (this.camera.position.distanceTo(this.goal.pos) < 0.02 && tgt.distanceTo(this.goal.target) < 0.02) {
        if (!this.followBall) this.goal = null;
      } else moving = true;
    }
    if (this.controls) moving = this.controls.update() || moving;
    for (const f of this.figures.values()) if (f.speed > 0.05) moving = true;
    return moving || this.drop !== null;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /* ------------------------------------------------------------ picking */

  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  pickFloor(clientX: number, clientY: number): Vec | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, hit)) return null;
    return { x: hit.x, y: hit.z };
  }

  /** Approximate screen pixels per metre near a screen point. */
  ppuAt(clientX: number, clientY: number): number {
    const p = this.pickFloor(clientX, clientY) ?? { x: 0, y: 0 };
    const rect = this.renderer.domElement.getBoundingClientRect();
    const a = new THREE.Vector3(p.x, 0, p.y).project(this.camera);
    const b = new THREE.Vector3(p.x + 1, 0, p.y).project(this.camera);
    const c = new THREE.Vector3(p.x, 0, p.y + 1).project(this.camera);
    const px = (v: THREE.Vector3) => new THREE.Vector2(((v.x + 1) / 2) * rect.width, ((1 - v.y) / 2) * rect.height);
    const d1 = px(a).distanceTo(px(b));
    const d2 = px(a).distanceTo(px(c));
    return Math.max(4, Math.min(d1, d2));
  }

  /** Where the ball is drawn, projected to the floor (for hit-testing it). */
  ballFloorPos(): Vec | null {
    return this.ball.visible ? { x: this.ball.position.x, y: this.ball.position.z } : null;
  }

  dispose() {
    this.controls?.dispose();
    for (const f of this.figures.values()) f.dispose();
    this.overlay?.dispose();
    this.arena?.dispose();
    for (const s of this.sprites) s.material.dispose();
    this.ballMat.map?.dispose();
    this.ballMat.dispose();
    this.ball.geometry.dispose();
    this.renderer.dispose();
  }
}

export const SELECT_COLOR = COLORS.select;
export const COURT_DIMS = DIMS;
