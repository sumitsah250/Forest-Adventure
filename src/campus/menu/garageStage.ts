// The garage's 3D workshop: an underground bay with a worn concrete floor, painted concrete walls and
// steel columns, warm lamps overhead, a turntable, and the campus's own workshop props (tyres, oil drums,
// the tool cart, the welding cart, a vice on a cabinet, a barrier, flood lights). Built once, the first
// time the garage opens, from models and textures the campus has already loaded.
//
// Kalki itself is the real buggy, not a copy: while the garage is open its model is moved into this
// scene under a pivot that undoes its place in the world (the physics keeps writing its world pose, the
// pivot cancels it), so it stands on the turntable; on exit it goes back into the world untouched.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PropSet, hasProp, placeAt, propSize, type PropId, type PropPlacement } from '../propModels.ts';
import { surfaceMaterial } from '../../render/textureLibrary.ts';

export type GarageView = 'paint' | 'speed' | 'throttle' | 'grip' | 'boost';

/**
 * Each view: which side of the buggy faces the camera (`side`, radians from its nose, toward its left),
 * the camera's elevation and distance, and the point looked at (buggy space: +Z forward, +X left).
 */
const VIEWS: Record<GarageView, { side: number; el: number; dist: number; t: [number, number, number] }> = {
  paint: { side: 0.72, el: 0.16, dist: 7.4, t: [0, 0.2, 0] },
  speed: { side: 1.57, el: 0.07, dist: 7.6, t: [0, 0.22, -0.05] },
  throttle: { side: 0.36, el: 0.34, dist: 5.4, t: [-0.1, 0.3, 0.3] },
  grip: { side: 2.2, el: 0.1, dist: 4.4, t: [0.6, 0.05, -0.85] },
  boost: { side: 2.75, el: 0.18, dist: 6.2, t: [0, 0.28, -0.55] },
};
/** The buggy is framed in the room between the categories and the details panel: left of the screen's centre. */
const FRAME_SHIFT = 0.07;
/** The camera's fixed bearing in the room (the buggy turns, not the camera). */
const CAM_BEARING = 0.42;

const damp = THREE.MathUtils.damp;
/** Shortest signed angle from a to b. */
const angDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function stencil(text: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(236, 232, 222, 0.9)';
  g.font = '700 132px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.textBaseline = 'middle';
  g.fillText(text, 28, 104);
  g.font = '600 38px "Rajdhani", "Arial Narrow", sans-serif';
  g.fillStyle = 'rgba(240, 164, 58, 0.95)';
  g.fillText(sub, 32, 210);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Floor paint: the bay's outline, hatched corners and its number, on a transparent canvas. */
function bayMarks(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(230, 196, 92, 0.75)';
  g.lineWidth = 14;
  g.strokeRect(80, 80, 864, 864);
  g.fillStyle = 'rgba(230, 196, 92, 0.6)';
  for (const [x, y] of [[80, 80], [824, 80], [80, 824], [824, 824]]) {
    g.save();
    g.beginPath();
    g.rect(x, y, 120, 120);
    g.clip();
    for (let i = -120; i < 240; i += 34) {
      g.beginPath();
      g.moveTo(x + i, y);
      g.lineTo(x + i + 120, y + 120);
      g.lineTo(x + i + 136, y + 120);
      g.lineTo(x + i + 16, y);
      g.fill();
    }
    g.restore();
  }
  g.font = '700 84px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.fillStyle = 'rgba(230, 196, 92, 0.55)';
  g.textAlign = 'center';
  g.fillText('BAY 01', 512, 900);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A soft dark ellipse for under the buggy. */
function contactShadow(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export class GarageStage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  active = false;
  private renderer: THREE.WebGLRenderer;
  private kartRoot: THREE.Object3D;
  private home: THREE.Object3D | null = null;
  private turntable = new THREE.Group();
  private pivot = new THREE.Group();
  private built: Promise<void> | null = null;
  private props: PropSet | null = null;
  private dust: THREE.Points | null = null;
  private ring: THREE.MeshStandardMaterial | null = null;
  private floorY = -0.36;
  private time = 0;
  /** Camera state and where it is heading. */
  private cur = { el: 0.17, dist: 5.6, tx: 0, ty: 0.22, tz: 0 };
  private goal = { el: 0.17, dist: 5.6, tx: 0, ty: 0.22, tz: 0 };
  private spin = 0;
  private spinGoal = 0;
  private idle = 0;
  private view: GarageView = 'paint';
  private zoom = 1;
  private shadows: boolean;
  /** Brightness setting (exposure multiplier). */
  exposure = 1;

  constructor(renderer: THREE.WebGLRenderer, kartRoot: THREE.Object3D, o: { shadows: boolean }) {
    this.renderer = renderer;
    this.kartRoot = kartRoot;
    this.shadows = o.shadows;
    this.pivot.matrixAutoUpdate = false;
    this.turntable.add(this.pivot);
    this.scene.add(this.turntable);
  }

  /** Builds the room (once) and takes the buggy into it. Resolves when its shaders are ready. */
  async enter(): Promise<void> {
    this.built ??= this.build();
    await this.built;
    this.home = this.kartRoot.parent;
    this.pivot.add(this.kartRoot);
    this.syncPivot();
    // The floor sits under the tyres as the suspension holds them now.
    this.turntable.rotation.y = 0;
    this.turntable.position.y = 0;
    this.scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    this.kartRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && /tyre|wheel|rim/i.test(m.name)) box.expandByObject(m);
    });
    if (box.isEmpty()) box.setFromObject(this.kartRoot);
    this.floorY = box.min.y;
    this.turntable.position.y = -this.floorY;
    this.spin = this.spinGoal = CAM_BEARING - VIEWS[this.view].side;
    this.snap();
    this.active = true;
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
    } catch {
      // compileAsync unsupported: the first frame compiles.
    }
  }

  /** Gives the buggy back to the world. */
  exit(): void {
    if (!this.active) return;
    this.active = false;
    // Back where it was (a buggy that was not in the world when the garage opened is just let go).
    if (this.home) this.home.add(this.kartRoot);
    else this.pivot.remove(this.kartRoot);
    this.home = null;
  }

  setView(v: GarageView): void {
    this.view = v;
    const d = VIEWS[v];
    this.goal.el = d.el;
    this.goal.dist = d.dist;
    [this.goal.tx, this.goal.ty, this.goal.tz] = d.t;
    this.zoom = 1;
    // Turn the buggy the short way round so this side faces the camera.
    this.spinGoal = this.spin + angDelta(this.spin, CAM_BEARING - d.side);
    this.idle = 0;
  }

  /** Mouse drag: turn the buggy (x) and raise or lower the camera (y), in pixels. */
  drag(dx: number, dy: number): void {
    this.spinGoal += dx * 0.008;
    this.goal.el = THREE.MathUtils.clamp(this.goal.el + dy * 0.004, 0.02, 0.75);
    this.idle = 0;
  }

  /** Wheel: closer (f < 1) or further. */
  zoomBy(f: number): void {
    this.zoom = THREE.MathUtils.clamp(this.zoom * f, 0.65, 1.5);
    this.idle = 0;
  }

  /** A short push in on the buggy (after a purchase). */
  punch(): void {
    this.cur.dist *= 0.94;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.time += dt;
    this.idle += dt;
    // Left alone for a while, the turntable turns slowly.
    if (this.idle > 8) this.spinGoal += dt * 0.14;
    this.spin = damp(this.spin, this.spinGoal, 3.2, dt);
    this.turntable.rotation.y = this.spin;
    this.onSpin?.(this.spin);
    const c = this.cur;
    const g = this.goal;
    c.el = damp(c.el, g.el, 3, dt);
    c.dist = damp(c.dist, g.dist * this.zoom, 3, dt);
    c.tx = damp(c.tx, g.tx, 3, dt);
    c.ty = damp(c.ty, g.ty, 3, dt);
    c.tz = damp(c.tz, g.tz, 3, dt);
    this.place();
    if (this.dust) {
      this.dust.rotation.y = this.time * 0.012;
      this.dust.position.y = Math.sin(this.time * 0.15) * 0.05;
    }
    if (this.ring) this.ring.emissiveIntensity = 1.6 + Math.sin(this.time * 1.4) * 0.25;
  }

  render(): void {
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    if (size.y > 0 && Math.abs(this.camera.aspect - size.x / size.y) > 1e-3) {
      this.camera.aspect = size.x / size.y;
      // Wide screens have the details panel on the right: shift the picture so the buggy sits in the open
      // room between the panels. Narrow (phone portrait) layouts stack the panel below instead.
      if (this.camera.aspect > 1.3) this.camera.setViewOffset(size.x, size.y, size.x * FRAME_SHIFT, 0, size.x, size.y);
      else this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
    }
    this.syncPivot();
    const exposure = r.toneMappingExposure;
    r.toneMappingExposure = this.exposure;
    r.render(this.scene, this.camera);
    r.toneMappingExposure = exposure;
  }

  // ------------------------------------------------------------ internals

  /** The pivot undoes the buggy's world pose, so the buggy stands at the turntable's centre. */
  private syncPivot(): void {
    const k = this.kartRoot;
    this.pivot.matrix.compose(k.position, k.quaternion, k.scale).invert();
    this.pivot.matrixWorldNeedsUpdate = true;
  }

  private snap(): void {
    const d = VIEWS[this.view];
    Object.assign(this.cur, { el: d.el, dist: d.dist * 1.25, tx: d.t[0], ty: d.t[1], tz: d.t[2] });
    Object.assign(this.goal, { el: d.el, dist: d.dist, tx: d.t[0], ty: d.t[1], tz: d.t[2] });
    this.zoom = 1;
    this.idle = 0;
    this.place();
  }

  private place(): void {
    const c = this.cur;
    // The look-at point turns with the buggy.
    const s = Math.sin(this.spin);
    const co = Math.cos(this.spin);
    const tx = c.tx * co + c.tz * s;
    const tz = -c.tx * s + c.tz * co;
    // Buggy space starts at its axles: lifted by the ride height the turntable adds.
    const ty = c.ty + this.turntable.position.y;
    const h = Math.cos(c.el) * c.dist;
    this.camera.position.set(tx + Math.sin(CAM_BEARING) * h, ty + Math.sin(c.el) * c.dist + 0.35, tz + Math.cos(CAM_BEARING) * h);
    this.camera.lookAt(tx, ty, tz);
  }

  private async build(): Promise<void> {
    const s = this.scene;
    s.background = new THREE.Color('#0a0b0c');
    // Campus Quest's fog is the atmosphere's height fog (render/atmosphere.ts installHeightFog): a THREE.Fog
    // whose `near` is the density per metre and `far` the height falloff. A little haze, level everywhere.
    s.fog = new THREE.Fog('#0a0b0c', 0.012, 0);
    const pm = new THREE.PMREMGenerator(this.renderer);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    s.environmentIntensity = 0.32;

    // The campus's shared surfaces (textureLibrary.ts): UVs in metres, so they tile at their true size.
    const [floorMat, wallMat] = await Promise.all([
      surfaceMaterial('concrete_floor_worn_001', { color: '#77736d', normalScale: 0.7 }).catch(() => new THREE.MeshStandardMaterial({ color: '#77736d', roughness: 0.9 })),
      surfaceMaterial('painted_concrete', { color: '#4c4a47' }).catch(() => new THREE.MeshStandardMaterial({ color: '#4c4a47', roughness: 0.92 })),
    ]);
    /** A plane w × h metres with its UVs in metres. */
    const plane = (w: number, h: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
      return g;
    };

    // Floor, walls, ceiling.
    const floor = new THREE.Mesh(plane(30, 30), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    const marks = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 7.4), new THREE.MeshStandardMaterial({ map: bayMarks(), transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    marks.rotation.x = -Math.PI / 2;
    marks.position.y = 0.004;
    marks.receiveShadow = true;
    s.add(marks);
    const wall = (w: number, x: number, z: number, ry: number) => {
      const m = new THREE.Mesh(plane(w, 6.5), wallMat);
      m.position.set(x, 3.25, z);
      m.rotation.y = ry;
      m.receiveShadow = true;
      s.add(m);
    };
    wall(18, 0, -7.2, 0);
    wall(16, -8, 0.8, Math.PI / 2);
    wall(16, 8, 0.8, -Math.PI / 2);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshStandardMaterial({ color: '#0d0d0e', roughness: 1 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 5.4;
    s.add(ceil);
    // A painted band along the walls, steel columns, a beam overhead.
    const steel = new THREE.MeshStandardMaterial({ color: '#25272a', roughness: 0.45, metalness: 0.8 });
    const band = new THREE.MeshStandardMaterial({ color: '#8a5a1c', roughness: 0.8 });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, cast = false) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      s.add(m);
      return m;
    };
    box(18, 0.22, 0.04, 0, 1.15, -7.17, band);
    box(0.04, 0.22, 16, -7.97, 1.15, 0.8, band);
    box(0.04, 0.22, 16, 7.97, 1.15, 0.8, band);
    for (const x of [-5.5, 0, 5.5]) box(0.36, 6.5, 0.36, x, 3.25, -7.0, steel, true);
    for (const z of [-3, 3]) {
      box(0.36, 6.5, 0.36, -7.8, 3.25, z, steel, true);
      box(0.36, 6.5, 0.36, 7.8, 3.25, z, steel, true);
    }
    box(16, 0.4, 0.3, 0, 5.1, -1.5, steel);
    // The club's name stencilled on the back wall.
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), new THREE.MeshStandardMaterial({ map: stencil('AUTOMOBILE CLUB', 'WRC · KALKI WORKSHOP · BAY 01'), transparent: true, roughness: 0.9, depthWrite: false }));
    sign.position.set(-1.4, 3.15, -7.15);
    s.add(sign);

    // Lamps: three warm bars overhead (seen) and the light they give (two spots and a soft fill).
    const glow = new THREE.MeshStandardMaterial({ color: '#2a1c0c', emissive: new THREE.Color('#ffb15a'), emissiveIntensity: 3.2 });
    for (const x of [-2.4, 0, 2.4]) {
      box(0.18, 0.06, 3.4, x, 4.95, 0.2, glow);
      box(0.3, 0.1, 3.6, x, 5.02, 0.2, steel);
    }
    const key = new THREE.SpotLight('#ffbe78', 150, 0, 0.62, 0.65, 2);
    key.position.set(0.8, 4.9, 1.6);
    key.target.position.set(0, 0, 0);
    key.castShadow = this.shadows;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 12;
    s.add(key, key.target);
    const rim = new THREE.SpotLight('#ffd7a8', 90, 0, 0.7, 0.8, 2);
    rim.position.set(-3.2, 3.8, -4.6);
    rim.target.position.set(0, 0.3, 0);
    s.add(rim, rim.target);
    s.add(new THREE.HemisphereLight('#ffcf9a', '#120e0a', 0.35));

    // The turntable and its amber ring; a soft shadow under the buggy.
    const table = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.8, 0.05, 72), new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.38, metalness: 0.75 }));
    table.position.y = -0.02;
    table.receiveShadow = true;
    this.ring = new THREE.MeshStandardMaterial({ color: '#2a1a08', emissive: new THREE.Color('#f0a43a'), emissiveIntensity: 1.6 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.78, 0.018, 8, 96), this.ring);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    const tableGroup = new THREE.Group();
    tableGroup.add(table, ring);
    s.add(tableGroup);
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.4), new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, depthWrite: false, opacity: 0.85 }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = 0.012;
    shade.renderOrder = 1;
    // The turntable group carries the buggy (through the pivot), so the shadow turns with it; it sits
    // the buggy's ride height above the floor, so the table and the shadow are placed in room space.
    const follow = new THREE.Group();
    follow.add(shade);
    s.add(follow);
    this.onSpin = (a) => {
      follow.rotation.y = a;
    };

    // Workshop props (the campus's own Poly Haven models).
    const list: PropPlacement[] = [];
    const put = (id: PropId, x: number, z: number, ry: number, y = 0, scale = 1) => {
      if (hasProp(id)) list.push({ id, m: placeAt(x, y, z, ry, scale) });
    };
    // The tyre model stands on its tread with its centre at the origin: laid flat and stacked, one leaning.
    if (hasProp('old_tyre')) {
      const t = propSize('old_tyre');
      const flat = new THREE.Matrix4().makeRotationX(Math.PI / 2);
      for (let j = 0; j < 4; j += 1) list.push({ id: 'old_tyre', m: placeAt(-5.4, t.z / 2 + j * t.z, -5.6, j * 0.9).multiply(flat) });
      list.push({ id: 'old_tyre', m: placeAt(-4.3, t.y / 2, -6.5, 0.25) });
    }
    put('Barrel_01', 5.6, -5.9, 0.4);
    put('Barrel_01', 6.4, -5.1, 1.7);
    put('Barrel_01', 6.5, -6.2, 2.6);
    put('tool_cart', -5.6, -2.2, 1.2);
    put('portable_welding_cart', 5.3, -1.6, -1.9);
    put('drawer_cabinet', -2.6, -6.6, 0);
    put('bench_vice_01', -2.6, -6.5, 0, hasProp('drawer_cabinet') ? propSize('drawer_cabinet').y : 0.9);
    put('concrete_road_barrier', 2.6, -6.4, 0);
    put('flood_lights', 4.6, -4.2, -2.4);
    put('metal_stool_01', -4.2, -3.6, 0.6);
    put('cardboard_box_01', 6.6, -2.8, 0.3);
    put('cardboard_box_01', 6.5, -2.9, 1.0, 0.42);
    put('metal_trash_can', 7.1, -4.0, 0);
    put('WetFloorSign_01', -6.2, 0.6, 0.9);
    this.props = new PropSet(list, { shadows: this.shadows, near: 100, storey: 100 });
    this.props.update(new THREE.Vector3(0, 2, 0), true);
    s.add(this.props.group);

    // Dust in the lamp light.
    const n = 260;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) {
      pos[i * 3] = (Math.random() - 0.5) * 9;
      pos[i * 3 + 1] = 0.4 + Math.random() * 4.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 8;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffd9a8', size: 0.018, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true }));
    s.add(this.dust);
  }

  /** The floor-level parts (the shadow under the buggy) follow the turntable. */
  private onSpin: ((a: number) => void) | null = null;
}
