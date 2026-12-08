// The campus getting ready for Tech Fest, day by day (story 3): the story's DRESSING rows (existing props at
// named places) for every day up to the current one, drawn as PropFields (only near the camera, nothing when
// far). Decoration only: no colliders, and the rows are kept off the chase and drive routes in the data.
// Rebuilt when the day changes (rarely); story 1 and 2 never make one.
//
// The fest's work lights (flood_lights rows) light the ground round them after dark: a soft pool of light on the
// ground under each and a glow at its head, both following the campus power (off in a blackout; the town's own
// lights never were part of this). No real lights (each would cost every lit material a shader branch) and kept dim
// enough that the bloom does not flare.

import * as THREE from 'three';
import { PROP_IDS, PropField, hasProp, placeAt, propSize, type PropId } from './propModels.ts';
import type { Where } from './story.ts';

export interface DressingRowDef {
  day: number;
  prop: string;
  at: Where;
  count?: number;
  gap?: number;
  turn?: number;
}

type Spot = { x: number; z: number; facing: number };

/** A soft round fall-off (white in the middle to nothing at the edge), shared by the pools and the head glows. */
let softTex: THREE.CanvasTexture | null = null;
function soft(): THREE.CanvasTexture {
  if (softTex) return softTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  softTex = new THREE.CanvasTexture(c);
  softTex.colorSpace = THREE.SRGBColorSpace;
  return softTex;
}

/** Radius (m) of the pool of light round a work light. */
const POOL_R = 7;

export class FestDressing {
  readonly group = new THREE.Group();
  private fields: PropField[] = [];
  private day = 0;
  /** The work lights' pools on the ground (one instanced draw) and the glows at their heads. */
  private pools: THREE.InstancedMesh | null = null;
  private heads: THREE.Sprite[] = [];
  private poolMat = new THREE.MeshBasicMaterial({ color: '#ffd8a0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private headMat = new THREE.SpriteMaterial({ color: '#fff1d6', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  private glow = 0;
  private readonly rows: DressingRowDef[];
  private readonly resolve: (w: Where) => Spot;
  private readonly heightAt: (x: number, z: number) => number;

  constructor(rows: DressingRowDef[], resolve: (w: Where) => Spot, heightAt: (x: number, z: number) => number) {
    this.rows = rows;
    this.resolve = resolve;
    this.heightAt = heightAt;
    this.group.name = 'fest-dressing';
  }

  /** The day the campus is dressed for (0: none). */
  get stage(): number {
    return this.day;
  }

  /** Dresses the campus for `day` (every row of that day and the days before it). */
  setDay(day: number): void {
    if (day === this.day) return;
    this.day = day;
    for (const f of this.fields) this.group.remove(f.group);
    this.fields = [];
    const byProp = new Map<PropId, THREE.Matrix4[]>();
    const lights: { x: number; z: number }[] = [];
    for (const r of this.rows) {
      if (r.day > day || !(PROP_IDS as readonly string[]).includes(r.prop)) continue;
      const id = r.prop as PropId;
      if (!hasProp(id)) continue;
      const s = this.resolve(r.at);
      // Along the wall from the spot, as `beside` runs: (cos f, -sin f).
      const ax = Math.cos(s.facing);
      const az = -Math.sin(s.facing);
      const list = byProp.get(id) ?? [];
      for (let k = 0; k < (r.count ?? 1); k += 1) {
        const x = s.x + ax * k * (r.gap ?? 1);
        const z = s.z + az * k * (r.gap ?? 1);
        list.push(placeAt(x, this.heightAt(x, z) - 0.01, z, s.facing + (r.turn ?? 0)));
        if (id === 'flood_lights') lights.push({ x, z });
      }
      byProp.set(id, list);
    }
    for (const [id, ms] of byProp) {
      const f = new PropField(id, 110, ms.length, false, 40);
      if (!f.ready) continue;
      for (const m of ms) f.add(m);
      this.fields.push(f);
      this.group.add(f.group);
    }
    this.lightUp(lights);
  }

  /** The pools and head glows for the work lights standing today. */
  private lightUp(lights: { x: number; z: number }[]): void {
    if (this.pools) {
      this.group.remove(this.pools);
      this.pools.dispose();
      this.pools = null;
    }
    for (const h of this.heads) this.group.remove(h);
    this.heads = [];
    if (!lights.length) return;
    this.poolMat.map = soft();
    this.headMat.map = soft();
    const geo = new THREE.PlaneGeometry(POOL_R * 2, POOL_R * 2).rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(geo, this.poolMat, lights.length);
    const m = new THREE.Matrix4();
    const top = hasProp('flood_lights') ? propSize('flood_lights').y : 3;
    lights.forEach((l, i) => {
      pools.setMatrixAt(i, m.makeTranslation(l.x, this.heightAt(l.x, l.z) + 0.06, l.z));
      const h = new THREE.Sprite(this.headMat);
      h.position.set(l.x, this.heightAt(l.x, l.z) + top * 0.92, l.z);
      h.scale.setScalar(1.6);
      h.visible = this.glow > 0.01;
      this.heads.push(h);
      this.group.add(h);
    });
    pools.frustumCulled = false;
    pools.renderOrder = 2;
    pools.visible = this.glow > 0.01;
    this.pools = pools;
    this.group.add(pools);
  }

  /** How lit the work lights are: the campus power after dark (0 by day and in a blackout). */
  setGlow(v: number): void {
    if (Math.abs(v - this.glow) < 0.005) return;
    this.glow = v;
    this.poolMat.opacity = 0.2 * v;
    this.headMat.opacity = 0.85 * v;
    const on = v > 0.01;
    if (this.pools) this.pools.visible = on;
    for (const h of this.heads) h.visible = on;
  }

  /** Where the work lights stand today (tests). */
  get lightCount(): number {
    return this.heads.length;
  }

  update(cam: THREE.Vector3): void {
    for (const f of this.fields) f.update(cam);
  }
}
