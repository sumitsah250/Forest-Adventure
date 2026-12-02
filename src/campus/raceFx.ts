// Crash effects for the go-kart race (race.ts): bits of bodywork flying off two buggies that hit each other
// hard (tumbling, bouncing off the ground, lying a moment, gone), and puffs of dark smoke from a buggy after a
// hard crash. One instanced mesh for the bits and a small pool of sprites for the smoke.

import * as THREE from 'three';

interface Ground {
  heightAt(x: number, z: number): number;
}

const BITS = 56;
const PUFFS = 30;

interface Bit {
  life: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  s: THREE.Vector3;
}

interface Puff {
  life: number;
  max: number;
  v: THREE.Vector3;
  size: number;
  grow: number;
  alpha: number;
}

function smokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CrashFx {
  readonly group = new THREE.Group();
  private ground: Ground;
  private bits: THREE.InstancedMesh;
  private bit: Bit[] = [];
  private nextBit = 0;
  private liveBits = 0;
  private sprites: THREE.Sprite[] = [];
  private puff: Puff[] = [];
  private nextPuff = 0;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private sc = new THREE.Vector3();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private dark = new THREE.Color('#1c1d20');

  constructor(ground: Ground) {
    this.ground = ground;
    this.group.name = 'race-crash-fx';
    // Bits: thin shards of panel (flattened boxes) in the buggies' colours, and dark ones (frame, plastic).
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.25 }), BITS);
    this.bits.frustumCulled = false;
    this.bits.castShadow = true;
    for (let i = 0; i < BITS; i += 1) {
      this.bits.setMatrixAt(i, this.zero);
      this.bits.setColorAt(i, this.dark);
      this.bit.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) });
    }
    this.group.add(this.bits);
    const tex = smokeTexture();
    for (let i = 0; i < PUFFS; i += 1) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#3b3a38', transparent: true, opacity: 0, depthWrite: false, fog: true }));
      s.visible = false;
      this.sprites.push(s);
      this.group.add(s);
      this.puff.push({ life: 0, max: 1, v: new THREE.Vector3(), size: 1, grow: 1, alpha: 0.4 });
    }
  }

  /** Bits flying from where two buggies hit (`at`), mostly the way the blow went (`dx`, `dz`), in their colours. */
  debris(at: THREE.Vector3, dx: number, dz: number, strength: number, colours: THREE.Color[]): void {
    const n = Math.round(4 + strength * 14);
    for (let k = 0; k < n; k += 1) {
      const idx = this.nextBit;
      const b = this.bit[idx];
      this.nextBit = (this.nextBit + 1) % BITS;
      b.life = 1.8 + Math.random() * 1.6;
      b.p.set(at.x + (Math.random() - 0.5) * 0.5, at.y + Math.random() * 0.3, at.z + (Math.random() - 0.5) * 0.5);
      const sp = 1.5 + Math.random() * 5 * strength;
      b.v.set(dx * sp + (Math.random() - 0.5) * 4, 1.8 + Math.random() * 4.5 * strength, dz * sp + (Math.random() - 0.5) * 4);
      b.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.w.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22);
      const size = 0.05 + Math.random() * 0.1;
      b.s.set(size * (1 + Math.random()), size * 0.18, size * (0.6 + Math.random() * 0.8));
      const c = k % 3 === 2 || !colours.length ? this.dark : colours[k % colours.length];
      this.bits.setColorAt(idx, c);
    }
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
    this.liveBits = BITS;
  }

  /** A puff of smoke rising from `at` (`dark`: how thick, 0..1). */
  smoke(at: THREE.Vector3, dark = 0.5): void {
    const i = this.nextPuff;
    this.nextPuff = (this.nextPuff + 1) % PUFFS;
    const p = this.puff[i];
    const s = this.sprites[i];
    p.max = p.life = 1.2 + Math.random() * 0.8;
    p.v.set((Math.random() - 0.5) * 0.6, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.6);
    p.size = 0.5 + Math.random() * 0.3;
    p.grow = 1.2 + Math.random() * 0.6;
    p.alpha = 0.25 + dark * 0.3;
    s.position.copy(at);
    s.visible = true;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    if (this.liveBits > 0) {
      let any = false;
      for (let i = 0; i < BITS; i += 1) {
        const b = this.bit[i];
        if (b.life <= 0) continue;
        b.life -= dt;
        if (b.life <= 0) {
          this.bits.setMatrixAt(i, this.zero);
          continue;
        }
        any = true;
        b.v.y -= 9.81 * dt;
        b.p.addScaledVector(b.v, dt);
        const g = this.ground.heightAt(b.p.x, b.p.z) + b.s.y * 0.5;
        if (b.p.y < g) {
          // Bounce, scrape along, settle.
          b.p.y = g;
          b.v.y = Math.abs(b.v.y) > 1 ? -b.v.y * 0.3 : 0;
          b.v.x *= 0.55;
          b.v.z *= 0.55;
          b.w.multiplyScalar(0.5);
        }
        b.r.x += b.w.x * dt;
        b.r.y += b.w.y * dt;
        b.r.z += b.w.z * dt;
        const fade = Math.min(1, b.life / 0.35);
        this.q.setFromEuler(b.r);
        this.m4.compose(b.p, this.q, this.sc.set(b.s.x * fade, b.s.y * fade, b.s.z * fade));
        this.bits.setMatrixAt(i, this.m4);
      }
      this.bits.instanceMatrix.needsUpdate = true;
      if (!any) this.liveBits = 0;
    }
    for (let i = 0; i < PUFFS; i += 1) {
      const p = this.puff[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      const s = this.sprites[i];
      if (p.life <= 0) {
        s.visible = false;
        continue;
      }
      s.position.addScaledVector(p.v, dt);
      p.v.multiplyScalar(Math.exp(-0.8 * dt));
      p.size += p.grow * dt;
      s.scale.setScalar(p.size);
      const f = p.life / p.max;
      (s.material as THREE.SpriteMaterial).opacity = p.alpha * Math.min(1, f * 1.6) * Math.min(1, (1 - f) * 8);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bits.geometry.dispose();
    (this.bits.material as THREE.Material).dispose();
    for (const s of this.sprites) s.material.dispose();
    this.sprites[0]?.material.map?.dispose();
  }
}
