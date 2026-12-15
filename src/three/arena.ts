import * as THREE from 'three';
import { DIMS } from '../court/geometry';
import type { CourtStandard } from '../model/types';
import { makeFloorTexture, makeSeatTexture } from './textures';

/** Court x → world X, court y → world Z, height → world Y. */
export const toV3 = (x: number, y: number, h = 0) => new THREE.Vector3(x, h, y);

export interface Arena {
  group: THREE.Group;
  dispose: () => void;
}

export function buildArena(standard: CourtStandard, opts: { textureWidth: number }): Arena {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
  const d = DIMS[standard];
  const L = d.length / 2;
  const W = d.width / 2;

  // Floor
  const { texture, rect } = makeFloorTexture(standard, opts.textureWidth);
  track(texture);
  const fw = rect.x1 - rect.x0;
  const fh = rect.y1 - rect.y0;
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(fw, fh)),
    track(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55, metalness: 0.0 })),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((rect.x0 + rect.x1) / 2, 0, (rect.y0 + rect.y1) / 2);
  floor.receiveShadow = true;
  floor.name = 'floor';
  group.add(floor);

  // Dark ground beyond the floor
  const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(200, 200)), track(new THREE.MeshStandardMaterial({ color: 0x0f0c0a, roughness: 1 })));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  group.add(ground);

  // Stands on all four sides
  const seatTex = track(makeSeatTexture());
  const tierMat = track(new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.95 }));
  const edge = 0.8;
  const sides = [
    { len: fw + 2 * edge, cx: (rect.x0 + rect.x1) / 2, cz: rect.y0 - edge, rotY: 0, out: -1, axis: 'z' as const },
    { len: fw + 2 * edge, cx: (rect.x0 + rect.x1) / 2, cz: rect.y1 + edge, rotY: Math.PI, out: 1, axis: 'z' as const },
    { len: fh, cx: rect.x0 - edge, cz: (rect.y0 + rect.y1) / 2, rotY: Math.PI / 2, out: -1, axis: 'x' as const },
    { len: fh, cx: rect.x1 + edge, cz: (rect.y0 + rect.y1) / 2, rotY: -Math.PI / 2, out: 1, axis: 'x' as const },
  ];
  const rows = 9;
  for (const s of sides) {
    // LED advertising board in front of the first row
    const board = new THREE.Mesh(track(new THREE.BoxGeometry(s.len, 0.9, 0.12)), track(new THREE.MeshStandardMaterial({ color: 0x141110, roughness: 0.6 })));
    const strip = new THREE.Mesh(track(new THREE.BoxGeometry(s.len, 0.08, 0.13)), track(new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff7a1a, emissiveIntensity: 0.9 })));
    strip.position.y = 0.3;
    board.add(strip);
    placeOnSide(board, s, 0, 0.45);
    group.add(board);
    for (let i = 0; i < rows; i++) {
      const depth = 0.9;
      const h = 0.5 + i * 0.48;
      const geo = track(new THREE.BoxGeometry(s.len + i * 1.8, h, depth));
      const seatMat = track(new THREE.MeshStandardMaterial({ map: seatTex.clone(), roughness: 0.9 }));
      (seatMat.map as THREE.Texture).repeat.set((s.len + i * 1.8) / 4.5, 1);
      (seatMat.map as THREE.Texture).needsUpdate = true;
      track(seatMat.map as THREE.Texture);
      const tier = new THREE.Mesh(geo, [tierMat, tierMat, seatMat, tierMat, seatMat, tierMat]);
      placeOnSide(tier, s, 0.9 + i * depth, h / 2);
      group.add(tier);
    }
  }

  // Baskets
  for (const side of [1, -1] as const) group.add(buildHoop(side, standard, track));

  void L;
  void W;
  return {
    group,
    dispose: () => {
      for (const x of disposables) x.dispose();
    },
  };
}

function placeOnSide(obj: THREE.Object3D, s: { cx: number; cz: number; rotY: number; out: number; axis: 'x' | 'z' }, offset: number, y: number) {
  obj.rotation.y = s.rotY;
  if (s.axis === 'z') obj.position.set(s.cx, y, s.cz + s.out * offset);
  else obj.position.set(s.cx + s.out * offset, y, s.cz);
}

function buildHoop(side: 1 | -1, standard: CourtStandard, track: <T extends { dispose: () => void }>(x: T) => T): THREE.Group {
  const d = DIMS[standard];
  const L = d.length / 2;
  const g = new THREE.Group();
  const padMat = track(new THREE.MeshStandardMaterial({ color: 0xa63c17, roughness: 0.7 }));
  const steel = track(new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.5, metalness: 0.4 }));
  const baseX = side * (L + 1.7);
  const base = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 1.1, 1.7)), padMat);
  base.position.set(baseX, 0.55, 0);
  base.castShadow = true;
  g.add(base);
  const pole = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 3.4, 0.28)), padMat);
  pole.position.set(baseX, 1.1 + 1.7, 0);
  pole.castShadow = true;
  g.add(pole);
  const boardX = side * (L - d.boardFromBaseline);
  const armLen = Math.abs(baseX - boardX);
  const arm = new THREE.Mesh(track(new THREE.BoxGeometry(armLen, 0.18, 0.22)), steel);
  arm.position.set((baseX + boardX) / 2, 3.55, 0);
  arm.castShadow = true;
  g.add(arm);
  // Backboard
  const boardGeo = track(new THREE.BoxGeometry(0.04, 1.05, 1.8));
  const board = new THREE.Mesh(boardGeo, track(new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, roughness: 0.1 })));
  board.position.set(boardX, 2.9 + 0.525, 0);
  g.add(board);
  const lineMat = track(new THREE.LineBasicMaterial({ color: 0xf4f2ec }));
  const frame = new THREE.LineSegments(track(new THREE.EdgesGeometry(boardGeo)), lineMat);
  frame.position.copy(board.position);
  g.add(frame);
  const inner = new THREE.LineSegments(track(new THREE.EdgesGeometry(track(new THREE.BoxGeometry(0.045, 0.45, 0.59)))), lineMat);
  inner.position.set(boardX - side * 0.005, 3.05 + 0.15 + 0.225, 0);
  g.add(inner);
  // Rim and net
  const rimX = side * (L - d.basketFromBaseline);
  const rim = new THREE.Mesh(track(new THREE.TorusGeometry(d.rimRadius, 0.018, 8, 36)), track(new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.4, metalness: 0.3 })));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(rimX, 3.05, 0);
  rim.castShadow = true;
  g.add(rim);
  const bracket = new THREE.Mesh(track(new THREE.BoxGeometry(Math.abs(rimX - boardX) - d.rimRadius, 0.04, 0.12)), steel);
  bracket.position.set((boardX + rimX - side * d.rimRadius) / 2, 3.05, 0);
  g.add(bracket);
  const net = new THREE.Mesh(
    track(new THREE.CylinderGeometry(d.rimRadius, d.rimRadius * 0.62, 0.42, 14, 3, true)),
    track(new THREE.MeshBasicMaterial({ color: 0xf4f2ec, wireframe: true, transparent: true, opacity: 0.75 })),
  );
  net.position.set(rimX, 3.05 - 0.21, 0);
  g.add(net);
  return g;
}

export function rimHeight() {
  return 3.05;
}
