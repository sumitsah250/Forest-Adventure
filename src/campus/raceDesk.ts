// The Automobile Club's registration desk for the go-kart race (race.ts), beside the start line on the main road
// by the fountain: a red pop-up canopy over a folding table (its skirt says REGISTRATION; a clipboard and the
// trophy on top), a roll-up banner beside it, and a club marshal behind it. It stays up between races: it is where
// a race starts (walk up, press E, sign up). Everything else of the course goes up only for a race.

import * as THREE from 'three';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import { mergeStatic } from '../render/merge.ts';
import type { Outfit } from '../character/humanoid.ts';
import { Person, type Ground } from '../character/person.ts';
import type { RaceRoute } from './raceTrack.ts';

/** The canopy (m): half its width, the eaves and the peak. */
const HALF = 1.6;
const EAVES = 2.3;
const PEAK = 2.95;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** White capitals on a colour, a chequered strip along the bottom. */
function signTex(w: number, h: number, bg: string, lines: [string, number][], chequer = true): THREE.CanvasTexture {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    if (chequer) {
      const sq = h / 10;
      for (let c = 0; c * sq < w; c += 1) {
        for (let r = 0; r < 2; r += 1) {
          g.fillStyle = (r + c) % 2 ? '#111' : '#f4f4f2';
          g.fillRect(c * sq, h - sq * (2 - r), sq, sq);
        }
      }
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const used = chequer ? h * 0.8 : h;
    let y = used / (lines.length + 1);
    for (const [text, size] of lines) {
      g.font = `italic 900 ${size}px "Segoe UI", Arial, sans-serif`;
      g.lineWidth = size / 8;
      g.strokeStyle = 'rgba(0,0,0,0.45)';
      g.strokeText(text, w / 2, y);
      g.fillStyle = '#fff';
      g.fillText(text, w / 2, y);
      y += used / (lines.length + 1);
    }
  });
}

const MARSHAL: Outfit = {
  headwearColor: '#c8202e', beard: false, uniform: false, vest: null, id: 'race-marshal', model: 'matt', skin: '#a8724f', hair: '#16110d',
  top: '#c8202e', topPattern: 'canvas', trousers: '#2a2f38', trouserPattern: 'denim', boots: '#1a1a1a', headwear: 'cap', backpack: null,
};

export class RaceDesk {
  readonly group = new THREE.Group();
  /** Where the player stands to sign up (in front of the table), and the table's middle. */
  readonly at = new THREE.Vector3();
  readonly table = new THREE.Vector3();
  /** The marshal behind the table (made once the campus bodies are loaded: see `staff`). */
  marshal: Person | null = null;
  private facing = 0;
  private scene: THREE.Scene;
  private ground: Ground;
  private physics: PhysicsWorld;

  constructor(scene: THREE.Scene, ground: Ground, physics: PhysicsWorld, route: RaceRoute) {
    this.scene = scene;
    this.ground = ground;
    this.physics = physics;
    this.group.name = 'race-desk';
    // Off the road beside the start line, on the side with room for the canopy (a step back from the line).
    const v = new THREE.Vector3();
    let spot: { x: number; z: number; side: number; s: number } | null = null;
    outer: for (const side of [-1, 1]) {
      for (const ds of [-3, -6, 0, -9, 3]) {
        const s = route.startS + ds;
        const i = route.index(s);
        route.point(s, side * (route.half[i] + 5.6), v);
        if (this.free(v.x, v.z) && route.clearance(v.x, v.z, -1000, 0) > route.half[i] + 4) {
          spot = { x: v.x, z: v.z, side, s };
          break outer;
        }
      }
    }
    spot ??= (() => {
      const s = route.startS - 3;
      route.point(s, -(route.half[route.index(s)] + 5.6), v);
      return { x: v.x, z: v.z, side: -1, s };
    })();
    // The table faces the road: its front toward the line.
    const road = route.point(spot.s, 0, new THREE.Vector3());
    this.facing = Math.atan2(road.x - spot.x, road.z - spot.z);
    const fx = Math.sin(this.facing);
    const fz = Math.cos(this.facing);
    const y0 = ground.heightAt(spot.x, spot.z);
    this.table.set(spot.x, y0, spot.z);
    this.at.set(spot.x + fx * 1.25, ground.heightAt(spot.x + fx * 1.25, spot.z + fz * 1.25), spot.z + fz * 1.25);
    this.build(spot.x, y0, spot.z);
    scene.add(this.group);
  }

  /** Is the ground clear for the canopy (3.4 m across)? */
  private free(x: number, z: number): boolean {
    const y = this.ground.heightAt(x, z);
    let hit = false;
    this.physics.world.intersectionsWithShape({ x, y: y + 1.3, z }, { x: 0, y: 0, z: 0, w: 1 }, new this.physics.R.Cuboid(1.8, 1.1, 1.8), (c) => {
      if (c.handle === this.physics.terrainCollider.handle) return true;
      hit = true;
      return false;
    }, undefined, groups(GROUP.PLAYER, GROUP.STATIC));
    return !hit;
  }

  private build(x: number, y: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = this.facing;
    const metal = new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 0.8, roughness: 0.35 });
    const red = new THREE.MeshStandardMaterial({ color: '#c8202e', roughness: 0.75, side: THREE.DoubleSide });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], px: number, py: number, pz: number, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.castShadow = shadow;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    // Canopy: four legs, a pyramid roof, a printed valance round the eaves (the front reads AUTOMOBILE CLUB).
    for (const [lx, lz] of [[HALF, HALF], [-HALF, HALF], [HALF, -HALF], [-HALF, -HALF]]) add(new THREE.CylinderGeometry(0.028, 0.032, EAVES, 8), metal, lx, EAVES / 2, lz);
    const roof = add(new THREE.ConeGeometry(HALF * Math.SQRT2, PEAK - EAVES, 4, 1, true), red, 0, (EAVES + PEAK) / 2, 0);
    roof.rotation.y = Math.PI / 4;
    const valance = new THREE.MeshStandardMaterial({ map: signTex(1024, 96, '#c8202e', [['AUTOMOBILE CLUB  ·  IOE WRC', 56]], false), roughness: 0.7, side: THREE.DoubleSide });
    for (let k = 0; k < 4; k += 1) {
      const p = add(new THREE.PlaneGeometry(HALF * 2, 0.26), valance, 0, EAVES - 0.13, 0, false);
      const a = (k * Math.PI) / 2;
      p.position.set(Math.sin(a) * HALF, EAVES - 0.13, Math.cos(a) * HALF);
      p.rotation.y = a;
    }
    // The folding table (its front toward the road, +Z), the skirt printed REGISTRATION.
    const skirt = new THREE.MeshStandardMaterial({ map: signTex(512, 200, '#b3122b', [['REGISTRATION', 60], ['GO-KART GRAND PRIX', 30]], true), roughness: 0.8 });
    const plain = new THREE.MeshStandardMaterial({ color: '#b3122b', roughness: 0.8 });
    const top = new THREE.MeshStandardMaterial({ color: '#f1efe8', roughness: 0.6 });
    add(new THREE.BoxGeometry(1.8, 0.04, 0.76), top, 0, 0.76, 0.15);
    add(new THREE.BoxGeometry(1.78, 0.68, 0.74), [plain, plain, plain, plain, skirt, plain], 0, 0.38, 0.15);
    // On the table: a clipboard and pen, and the trophy.
    add(new THREE.BoxGeometry(0.24, 0.012, 0.32), new THREE.MeshStandardMaterial({ color: '#8a6a44', roughness: 0.7 }), -0.35, 0.786, 0.3);
    add(new THREE.BoxGeometry(0.2, 0.004, 0.27), new THREE.MeshStandardMaterial({ color: '#f7f6f0', roughness: 0.9 }), -0.35, 0.794, 0.31, false);
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 6).rotateZ(Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: '#1f5fae' }), -0.15, 0.79, 0.3, false);
    const gold = new THREE.MeshStandardMaterial({ color: '#e8b53a', metalness: 1, roughness: 0.22 });
    const cup = new THREE.LatheGeometry([[0, 0], [0.08, 0], [0.08, 0.02], [0.025, 0.05], [0.02, 0.14], [0.06, 0.18], [0.09, 0.3], [0.085, 0.31], [0.05, 0.22], [0, 0.2]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
    add(cup, gold, 0.5, 0.78, 0.18);
    for (const s of [-1, 1]) add(new THREE.TorusGeometry(0.045, 0.008, 6, 14, Math.PI), gold, 0.5 + s * 0.095, 0.78 + 0.24, 0.18).rotation.set(0, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    // A roll-up banner beside the table, facing the road.
    const banner = new THREE.MeshStandardMaterial({ map: signTex(256, 640, '#141414', [['GO-KART', 44], ['GRAND', 44], ['PRIX', 44], ['REGISTER', 30], ['HERE', 30]], true), roughness: 0.6 });
    add(new THREE.BoxGeometry(0.85, 0.08, 0.25), new THREE.MeshStandardMaterial({ color: '#2a2c30', metalness: 0.5, roughness: 0.5 }), 1.25, 0.04, 0.9);
    add(new THREE.PlaneGeometry(0.8, 2), banner, 1.25, 1.08, 0.92);
    // Nothing of it moves: one mesh per material (12 draw calls, not 24, for something seen from most of the
    // main road).
    mergeStatic(g, []);
    this.group.add(g);
    // Colliders: the table and the canopy's legs (the banner is too thin to matter).
    g.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.facing);
    const box = (lx: number, ly: number, lz: number, hx: number, hy: number, hz: number) => {
      p.set(lx, ly, lz).applyMatrix4(g.matrixWorld);
      this.physics.addBox({ x: p.x, y: p.y, z: p.z, hx, hy, hz, quat: { x: q.x, y: q.y, z: q.z, w: q.w } });
    };
    box(0, 0.4, 0.15, 0.9, 0.4, 0.38);
    for (const [lx, lz] of [[HALF, HALF], [-HALF, HALF], [HALF, -HALF], [-HALF, -HALF]]) box(lx, EAVES / 2, lz, 0.05, EAVES / 2, 0.05);
  }

  /** The marshal behind the table, facing the road (once the campus bodies have loaded). */
  staff(): void {
    if (this.marshal) return;
    const bx = this.table.x - Math.sin(this.facing) * 0.5;
    const bz = this.table.z - Math.cos(this.facing) * 0.5;
    this.marshal = new Person(this.scene, MARSHAL, this.ground, this.physics, bx, bz, this.facing, 'Marshal');
  }

  /** Per frame: the marshal (he looks at the player when they come up). */
  update(dt: number, camera: THREE.Vector3, player: THREE.Vector3 | null): void {
    this.marshal?.update(dt, camera, player);
  }
}
