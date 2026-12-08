// Rakshak-1, story 3's autonomous rescue vehicle: Jay's chassis, the same buggy family as Kalki (they share
// hubs), so it is a copy of Kalki's model (buildKalkiCopy) in rescue white with a red trim, plus a sensor mast
// with a beacon. No physics: like Sumit's motorbike it is placed along a route by the mission runner (a chase
// with `target: 'rover'`) or parked on its stand by a cutscene event. Risk K2 in docs/STORY_V3_TECHFEST.md.

import * as THREE from 'three';
import { buildKalkiCopy } from './kart.ts';

/** Kalki's wheel centres sit at the body origin (kartSpec: connectionY = suspensionRest), radius 0.34 m. */
const WHEEL_R = 0.34;

export class Rover {
  readonly obj = new THREE.Group();
  private readonly wheels: THREE.Object3D[] = [];
  private readonly beacon: THREE.MeshStandardMaterial;
  private readonly head: THREE.MeshStandardMaterial;
  private heading = 0;
  /** Stopped by the override (a chase caught it): rolls to a halt, beacon flashing. */
  private haltT = -1;
  private haltV = 0;
  private t = 0;

  constructor() {
    const built = buildKalkiCopy('#e9ecef', '#d0142c');
    const root = built.parts.root;
    // No spotlights on a display buggy (every material would recompile with a longer light loop).
    for (const o of [...root.children]) {
      const l = o as THREE.SpotLight;
      if (l.isSpotLight) {
        l.target.removeFromParent();
        l.removeFromParent();
      }
    }
    root.position.y = WHEEL_R;
    for (const w of built.parts.wheels) this.wheels.push(w.children[0]);
    this.head = built.parts.materials.head;
    // The sensor mast: a pole behind the seat with the navigation dome and a rescue beacon on top.
    const metal = new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.8, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.0, 8), metal);
    pole.position.set(0, 1.25, -0.75);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.3 }));
    dome.position.set(0, 1.75, -0.75);
    this.beacon = new THREE.MeshStandardMaterial({ color: '#3a0a0a', emissive: '#ff2a2a', emissiveIntensity: 0, roughness: 0.3 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), this.beacon);
    lamp.position.set(0, 1.86, -0.75);
    for (const m of [pole, dome, lamp]) m.castShadow = true;
    root.add(pole, dome, lamp);
    this.obj.add(root);
    this.obj.name = 'rakshak-1';
    this.obj.visible = false;
  }

  /** Driving itself: at (x, ground y, z) heading `heading` (forward is +z), at `speed` m/s. */
  place(x: number, y: number, z: number, heading: number, speed: number, dt: number): void {
    this.obj.visible = true;
    this.haltT = -1;
    this.heading = heading;
    this.obj.position.set(x, y, z);
    this.obj.rotation.set(0, heading, 0);
    for (const w of this.wheels) w.rotation.x += (speed * dt) / WHEEL_R;
    this.haltV = speed;
    this.head.emissiveIntensity = 1.6;
  }

  /** On its stand: still, lights off. */
  park(x: number, y: number, z: number, heading: number): void {
    this.obj.visible = true;
    this.haltT = -1;
    this.haltV = 0;
    this.heading = heading;
    this.obj.position.set(x, y, z);
    this.obj.rotation.set(0, heading, 0);
    this.head.emissiveIntensity = 0;
    this.beacon.emissiveIntensity = 0;
  }

  /** Caught (the chase's `catch`): Asha's override stops the motors; it rolls to a halt with its beacon flashing. */
  skid(): void {
    if (!this.obj.visible) return;
    this.haltT = 0;
  }

  hide(): void {
    this.obj.visible = false;
    this.haltT = -1;
  }

  update(dt: number): void {
    if (!this.obj.visible) return;
    this.t += dt;
    if (this.haltT >= 0) {
      this.haltT += dt;
      this.haltV = Math.max(0, this.haltV - 9 * dt);
      this.obj.position.x += Math.sin(this.heading) * this.haltV * dt;
      this.obj.position.z += Math.cos(this.heading) * this.haltV * dt;
      for (const w of this.wheels) w.rotation.x += (this.haltV * dt) / WHEEL_R;
      this.head.emissiveIntensity = 0;
      this.beacon.emissiveIntensity = Math.sin(this.t * 9) > 0 ? 3 : 0.2;
    }
  }
}
