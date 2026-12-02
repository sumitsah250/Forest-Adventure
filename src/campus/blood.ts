// Blood on the ground (CC0 textures from OpenGameArt: Screaming Brain Studios' Horror Texture Pack stains; see
// public/assets/vfx/ATTRIBUTION.md): a spatter where a round carries on past someone, and a pool that spreads out
// under a body that went down shot. Laid flat on the ground, dark red; they fade after a minute and a half. A pool
// of 24, the oldest reused.

import * as THREE from 'three';
import { assetUrl } from '../render/textures.ts';

interface Mark {
  mesh: THREE.Mesh;
  t: number;
  size: number;
  grow: number;
}

const LIFE = 90;

export class Blood {
  readonly group = new THREE.Group();
  private marks: Mark[] = [];
  private next = 0;
  private mats: THREE.MeshBasicMaterial[] = [];
  private heightAt: (x: number, z: number) => number;
  private loaded = false;

  constructor(heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt;
    this.group.name = 'blood';
  }

  /** Loads the stains (once). */
  load(): void {
    if (this.loaded) return;
    this.loaded = true;
    const L = new THREE.TextureLoader();
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (const n of ['01', '02', '03']) {
      const tex = L.load(assetUrl(`vfx/blood/blood_stain_${n}.png`));
      tex.colorSpace = THREE.SRGBColorSpace;
      this.mats.push(new THREE.MeshBasicMaterial({ map: tex, color: '#7c1612', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    }
    for (let i = 0; i < 24; i += 1) {
      const m = new THREE.Mesh(geo, this.mats[i % 3].clone());
      m.visible = false;
      m.renderOrder = 2;
      this.group.add(m);
      this.marks.push({ mesh: m, t: 1, size: 1, grow: 0 });
    }
  }

  private place(x: number, z: number, size: number, grow: number): void {
    if (!this.marks.length) return;
    const m = this.marks[this.next];
    this.next = (this.next + 1) % this.marks.length;
    m.mesh.position.set(x, this.heightAt(x, z) + 0.035, z);
    m.mesh.rotation.y = Math.random() * Math.PI * 2;
    m.size = size;
    m.grow = grow;
    m.t = 0;
    m.mesh.scale.setScalar(grow > 0 ? size * 0.3 : size);
    m.mesh.visible = true;
  }

  /** A round's spatter on the ground a little beyond whoever it hit, along `dir`. */
  spatter(at: THREE.Vector3, dir: THREE.Vector3, size = 0.9): void {
    const d = 0.8 + Math.random() * 1.2;
    this.place(at.x + dir.x * d, at.z + dir.z * d, size * (0.7 + Math.random() * 0.5), 0);
  }

  /** A pool spreading out under someone lying where they fell. */
  pool(at: THREE.Vector3): void {
    this.place(at.x, at.z, 1.1 + Math.random() * 0.5, 5);
  }

  update(dt: number): void {
    for (const m of this.marks) {
      if (!m.mesh.visible) continue;
      m.t += dt / LIFE;
      if (m.t >= 1) {
        m.mesh.visible = false;
        continue;
      }
      if (m.grow > 0) m.mesh.scale.setScalar(m.size * Math.min(1, 0.3 + (m.t * LIFE) / m.grow * 0.7));
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (m.t < 0.8 ? 1 : (1 - m.t) / 0.2);
    }
  }
}
