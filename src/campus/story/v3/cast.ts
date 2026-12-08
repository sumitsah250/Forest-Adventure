// Story 3 cast (docs/STORY_V3_TECHFEST.md, section 3): who they are, how they talk, and where the ones
// with a body stand. Place names must exist in the map data (checked by `npm run check:story -- --story 3`).
//
// Jay, Asha, Mama and Krishna are the same people (same ids and bodies) as in story 2. Lucia is new.
// The supplier crew are fictional. The Rider appears only on his delivery motorbike (BIKE_RIDER); the
// supervisor and the rigger stand in the world only during their own missions (NpcDef.missions).
// No real member of staff appears in story 3.

import { base } from '../outfits.ts';
import { LAMACHAUR_SOUTH } from '../routes.ts';
import type { Outfit } from '../../../character/humanoid.ts';
import type { CastDef, NpcDef } from '../types.ts';

export const CAST: Record<string, CastDef> = {
  player: { name: 'You', short: 'You', role: 'Rakshak test team volunteer', voice: 'Silent. Name and roll number typed at the start.' },
  mitra: { name: 'MITRA', short: 'MITRA', role: 'Campus AI', voice: 'Calm, brief, dry. Connects facts; never solves a mission for anyone.' },
  raju: { name: 'Jay', short: 'Jay', role: 'Mechanical & Automobile · Rakshak chassis', voice: 'Jokes when nervous, talks to machines, hates being blamed.' },
  asha: { name: 'Asha Gurung', short: 'Asha', role: 'Computer · Rakshak navigation', voice: 'Fast, sarcastic, precise.' },
  pema: { name: 'Lucia', short: 'Lucia', role: 'Civil · fest layout and test course', voice: 'Dry and exact. Measures twice; quietly funny.' },
  bahadur: { name: 'Mama', short: 'Mama', role: 'Night guard', voice: 'Steady and unhurried. Trusts his register; fond of the students.' },
  krishna: { name: 'Krishna Dai', short: 'Krishna Dai', role: 'Cafeteria', voice: 'Plain and observant.' },
  rider: { name: 'Delivery rider', short: 'Rider', role: 'Kestrel Event Supply (fictional)', voice: 'Never speaks.' },
  // Two more of the fictional crew, seen only in their own missions (NpcDef.missions). The player never talks to them.
  kedar: { name: 'KES supervisor', short: 'Supervisor', role: 'Kestrel Event Supply (fictional), signs as "Kedar"', voice: 'Smooth and businesslike; overheard, never spoken to.' },
  dipak: { name: 'KES rigger', short: 'Rigger', role: 'Kestrel Event Supply (fictional), signs as "Dipak"', voice: 'Never speaks.' },
};

const npc = (id: string, outfit: Outfit, at: NpcDef['at']): NpcDef => ({ id, name: CAST[id].name, role: CAST[id].role, outfit, at });

/** The people who stand in the world at their usual posts. A `talk` step with `at` moves one for a mission. */
export const NPCS: NpcDef[] = [
  npc('raju', { ...base, id: 'v2-raju', model: 'matt', skin: '#b07a58', hair: '#16110d', top: '#8d9299', topPattern: 'knit', trousers: '#2c3646', trouserPattern: 'denim', boots: '#e4e2dc', headwear: 'none', backpack: null, hairStyle: 'textured' }, { building: 'Automobile Workshop II' }),
  npc('asha', { ...base, id: 'bw-asha', model: 'amber', skin: '#b58262', hair: '#120e0c', top: '#3d6b8a', topPattern: 'knit', trousers: '#2a3140', trouserPattern: 'denim', boots: '#ecebe6', headwear: 'none', backpack: '#6a2a3a', female: true, hairStyle: 'ponytail' }, { building: 'Research and Innovation Centre (RIC)' }),
  npc('pema', { ...base, id: 'v3-pema', model: 'woman01', skin: '#b98a6a', hair: '#141010', top: '#4f5a3a', topPattern: 'canvas', trousers: '#8a7a5c', trouserPattern: 'canvas', boots: '#2a2018', headwear: 'cap', headwearColor: '#3c4630', backpack: '#2f3a44', female: true, hairStyle: 'ponytail' }, { building: 'Department of Civil Engineering' }),
  npc('bahadur', { ...base, id: 'bw-guard', model: 'character5', skin: '#a77352', hair: '#1a1410', top: '#2f3f2f', topPattern: 'canvas', trousers: '#2f3a2f', trouserPattern: 'twill', boots: '#121212', headwear: 'cap', headwearColor: '#1d2b1d', backpack: null, uniform: true }, { building: 'Hostel Guard Room' }),
  npc('krishna', { ...base, id: 'bw-dai', model: 'character5', skin: '#9c6a4c', hair: '#3a3530', top: '#e8e2d2', topPattern: 'canvas', trousers: '#3a3c40', trouserPattern: 'twill', boots: '#1a1410', headwear: 'cap', headwearColor: '#7a2a2a', backpack: null, beard: true }, { point: 'Cafeteria', outside: 'wall' }),
  // The KES supervisor: on Lamachaur Marg outside the gate (mission 25), and stopped at the main gate (mission 35).
  {
    ...npc('kedar', { ...base, id: 'v3-kedar', model: 'character5', skin: '#a8765a', hair: '#1a1612', top: '#4b4e52', topPattern: 'canvas', trousers: '#2b2e33', trouserPattern: 'twill', boots: '#141414', headwear: 'none', backpack: null }, { xz: LAMACHAUR_SOUTH[1] }),
    missions: ['v3-familiar-faces', 'v3-last-call'],
  },
  // The KES rigger, in his hi-vis vest and cap: at the Civil Lab door (mission 30), on the lane (mission 33).
  {
    ...npc('dipak', { ...base, id: 'v3-dipak', model: 'character5', skin: '#8f5f44', hair: '#141010', top: '#d9e02e', topPattern: 'canvas', trousers: '#2f3338', trouserPattern: 'twill', boots: '#1a1410', headwear: 'cap', headwearColor: '#2c2f33', backpack: null }, { building: 'Civil Lab', beside: 4 }),
    missions: ['v3-breakout', 'v3-hold-the-ground'],
  },
];

/** How a character is named when heard over the radio. */
export const VOICES: Record<string, { name: string; role: string }> = {
  mitra: { name: 'MITRA', role: 'Campus AI' },
  asha: { name: 'Asha', role: 'on the radio' },
  raju: { name: 'Jay', role: 'on the radio' },
  pema: { name: 'Lucia', role: 'on the radio' },
  bahadur: { name: 'Mama', role: 'on the radio' },
};

/**
 * The Kestrel delivery rider on his motorbike (the `bike` chase target in story 3). He always gets away:
 * at the end of a chase route the bike is gone.
 */
export const BIKE_RIDER: { outfit: Outfit; extras: ('lanyard' | 'hood')[]; escapes: boolean } = {
  outfit: { ...base, id: 'v3-rider', model: 'matt', skin: '#9c6a4c', hair: '#141010', top: '#3a3d42', topPattern: 'canvas', trousers: '#22262c', trouserPattern: 'denim', boots: '#121212', headwear: 'cap', headwearColor: '#d8c21a', backpack: null },
  extras: [],
  escapes: true,
};

/** Ambient guard posts (world.ts GUARD_POSTS) that a story character takes over: no second guard on the spot. */
export const GUARD_POSTS_TAKEN: string[] = ['hostel'];
