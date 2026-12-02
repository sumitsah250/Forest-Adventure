# Weapon sound effects: sources and licences

Downloaded 2026-12-02. Every file here is **CC0 1.0 (public domain)**: free for commercial use,
no attribution required. Credit is listed anyway, as good practice.

Not wired into the game yet (the game's sounds are still synthesised by `src/audio/`).

## gunshot/ — The Free Firearm Sound Library (real recordings)

- Recorded by Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanna (The Free Firearm Sound Library).
- Source: https://opengameart.org/content/the-free-firearm-sound-library — licence CC0.
- Originals: 96 kHz / 24-bit stereo WAV, kept in full (329 MB, every gun in the library) in
  `props texture and 3d  models/weapon_sfx_sources/free_firearm_sound_library/` (git-ignored, like the other source packs).
- These clips: single shots or bursts cut at each shot's onset (20 ms pre-roll, 120 ms fade-out), anti-alias filtered
  and downsampled to 48 kHz / 16-bit stereo WAV, peak -1 dBFS. `near` = mics beside the shooter, `mid` = mics
  down range (with the natural echo). Nothing else was changed.

| File prefix | Firearm | Source files |
|---|---|---|
| `ak47*` | AK-47 (7.62x39) | AK-47/C_28P.wav, C_29P.wav, C_27P.wav, C_36P.wav |
| `m4_ar15*` | AR-15 / M4 pattern (5.56x45) | AR-15/D_32P.wav, D_24P.wav |
| `pistol_ppq*` | Walther PPQ (9 mm) | Walther PPQ/X_39P.wav, X_31P.wav |
| `pistol_1911*` | Colt 1911 (.45 ACP) | 1911/A_42P.wav |
| `sniper_mosin*` | Mosin-Nagant bolt action (7.62x54R) | Mosin Nagant/M_21P.wav, M_26P.wav |
| `sniper_tikka*` | Tikka T3 bolt action (.30-06) | Tikka/W_29P.wav |
| `sniper_savage10*` | Savage Model 10 bolt action (.300 Blackout) | Savage 10 .300 Blackout/T_27P.wav |
| `shotgun_benelli*` | Benelli Nova pump action (12 ga) | Nova/O_21P.wav, O_17P.wav |
| `shotgun_winchester*` | Winchester Model 12 pump action (12 ga) | Model 12/K_22P.wav |

Files: `ak47_burst_long_near.wav`, `ak47_burst_mid.wav`, `ak47_burst_short_near.wav`, `ak47_single_near_1.wav`, `ak47_single_near_2.wav`, `ak47_single_near_3.wav`, `m4_ar15_single_mid.wav`, `m4_ar15_single_near_1.wav`, `m4_ar15_single_near_2.wav`, `pistol_1911_45_near_1.wav`, `pistol_1911_45_near_2.wav`, `pistol_ppq_9mm_mid.wav`, `pistol_ppq_9mm_near_1.wav`, `pistol_ppq_9mm_near_2.wav`, `pistol_ppq_9mm_near_3.wav`, `shotgun_benelli_nova_mid.wav`, `shotgun_benelli_nova_near_1.wav`, `shotgun_benelli_nova_near_2.wav`, `shotgun_winchester_m12_near_1.wav`, `shotgun_winchester_m12_near_2.wav`, `sniper_mosin_nagant_mid.wav`, `sniper_mosin_nagant_near_1.wav`, `sniper_mosin_nagant_near_2.wav`, `sniper_mosin_nagant_near_3.wav`, `sniper_savage10_near_1.wav`, `sniper_savage10_near_2.wav`, `sniper_tikka_3006_near.wav`.

## Freesound sounds (all other folders)

Each sound's licence was read from its own Freesound page at download time; only CC0 sounds were taken.
Freesound only lets signed-in accounts download the original WAV/FLAC, so these are Freesound's
**high-quality MP3 previews** (~128 kbps). The original format is listed; the WAV can be fetched from the page
with a free Freesound account if you want it.

| File | Title | Author | Original | Page |
|---|---|---|---|---|
| `ricochet/bullet_ricochet_1_3_fs478345.mp3` | Bullet Ricochet 1_3 | Joao_Janz | — | https://freesound.org/people/Joao_Janz/sounds/478345/ |
| `ricochet/bullet_ricochet_fs30932.mp3` | bullet ricochet.wav | aust_paul | — | https://freesound.org/people/aust_paul/sounds/30932/ |
| `ricochet/ricochet_4_fs394187.mp3` | Ricochet 4.wav | saturdaysoundguy | — | https://freesound.org/people/saturdaysoundguy/sounds/394187/ |
| `ricochet/ricochet_2_fs392975.mp3` | Ricochet 2.wav | morganpurkis | — | https://freesound.org/people/morganpurkis/sounds/392975/ |
| `flyby/real_bullet_flyby_sound_fs855248.mp3` | Real Bullet Flyby Sound | qubodup | — | https://freesound.org/people/qubodup/sounds/855248/ |
| `flyby/bullet_fly_by_fs730351.mp3` | Bullet Fly By | GO_s0unds123 | — | https://freesound.org/people/GO_s0unds123/sounds/730351/ |
| `flyby/fly_by_whiz_sfx_subsonic_fs789222.mp3` | Fly-by whiz SFX (subsonic) | modusmogulus | — | https://freesound.org/people/modusmogulus/sounds/789222/ |
| `flyby/whizzby_fs505238.mp3` | Whizzby | Daleonfire | — | https://freesound.org/people/Daleonfire/sounds/505238/ |
| `impact_bullet/visceralbulletimpacts_fs423301.mp3` | VisceralBulletImpacts.wav | u1769092 | — | https://freesound.org/people/u1769092/sounds/423301/ |
| `impact_bullet/bullet_impact_ground_subsonic_sfx_fs789388.mp3` | Bullet impact ground (subsonic) SFX | modusmogulus | — | https://freesound.org/people/modusmogulus/sounds/789388/ |
| `impact_bullet/small_bullet_very_soft_hit_07_fs778028.mp3` | Small_Bullet_Very_Soft_Hit_07 | BlondPanda | — | https://freesound.org/people/BlondPanda/sounds/778028/ |
| `impact_bullet/foley_bullet_hit_metal_02_fs182263.mp3` | Foley bullet hit metal 02.wav | martian | — | https://freesound.org/people/martian/sounds/182263/ |
| `impact_bullet/heavybulletping_fs351371.mp3` | HeavyBulletPing.mp3 | wilhellboy | — | https://freesound.org/people/wilhellboy/sounds/351371/ |
| `impact_bullet/bullet_hits_the_car_fs399550.mp3` | bullet hits the car | BorekPL | — | https://freesound.org/people/BorekPL/sounds/399550/ |
| `impact_metal/hit_metallic_01_fs406562.mp3` | hit - metallic 01.wav | Anthousai | — | https://freesound.org/people/Anthousai/sounds/406562/ |
| `impact_metal/small_metal_hit_12_fs337875.mp3` | small-metal-hit-12.wav | newagesoup | — | https://freesound.org/people/newagesoup/sounds/337875/ |
| `impact_metal/metal_hit_fs410364.mp3` | Metal Hit | BenjaminNelan | — | https://freesound.org/people/BenjaminNelan/sounds/410364/ |
| `impact_concrete/hard_impact_on_concrete_fs683774.mp3` | Hard Impact on Concrete | Elements-Library | — | https://freesound.org/people/Elements-Library/sounds/683774/ |
| `impact_concrete/hammer_on_concrete_fs595734.mp3` | Hammer on concrete.WAV | myfreesoundaccount1998 | — | https://freesound.org/people/myfreesoundaccount1998/sounds/595734/ |
| `impact_wood/snd_impactsmallwood01_fs381617.mp3` | snd_ImpactSmallWood01.wav | dorian.mastin | — | https://freesound.org/people/dorian.mastin/sounds/381617/ |
| `impact_wood/wood_impact_axe_chop_real_int_echo_fs454381.mp3` | wood impact axe chop real int echo.flac | kyles | — | https://freesound.org/people/kyles/sounds/454381/ |
| `impact_dirt/sticks_in_dirt_2_fs319214.mp3` | Sticks in dirt 2.wav | worthahep88 | — | https://freesound.org/people/worthahep88/sounds/319214/ |
| `impact_dirt/single_rock_hit_dirt_2_fs319229.mp3` | Single Rock hit dirt 2.wav | worthahep88 | — | https://freesound.org/people/worthahep88/sounds/319229/ |
| `impact_dirt/stick_into_soft_dirt_fs319216.mp3` | Stick into soft dirt.wav | worthahep88 | — | https://freesound.org/people/worthahep88/sounds/319216/ |
| `shell_casing/shell_casing_5_fs347604.mp3` | Shell Casing 5.wav | NicJonesAudio | — | https://freesound.org/people/NicJonesAudio/sounds/347604/ |
| `shell_casing/bouncing_shell_casings_various_sizes_fs318964.mp3` | Bouncing Shell Casings (Various Sizes) | GryffDavid | — | https://freesound.org/people/GryffDavid/sounds/318964/ |
| `shell_casing/brass_bullet_shell_casing_drop_onto_concrete_mul_fs210102.mp3` | Brass bullet shell casing drop onto concrete, multiple takes | GrayJoy | — | https://freesound.org/people/GrayJoy/sounds/210102/ |
| `shell_casing/empty_shotgun_shells_casings_hitting_ground_boun_fs620929.mp3` | empty shotgun shells/casings hitting ground bouncing | Metrolynn | — | https://freesound.org/people/Metrolynn/sounds/620929/ |
| `shell_casing/30_shell_bouncing_fs205126.mp3` | .30 Shell Bouncing | Danwardvs | — | https://freesound.org/people/Danwardvs/sounds/205126/ |
| `shell_casing/shotgun_shell_ejection_fs147261.mp3` | Shotgun shell ejection.aif | JohnDelayniKIng | — | https://freesound.org/people/JohnDelayniKIng/sounds/147261/ |
| `reload_rifle/ak_47_assault_rifle_being_unloaded_and_reloaded_fs674742.mp3` | AK-47 Assault Rifle being unloaded and reloaded | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/674742/ |
| `reload_rifle/an_m16_rifle_being_reloaded_while_empty_full_seq_fs725397.mp3` | An M16 Rifle being reloaded while empty; full sequence | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/725397/ |
| `reload_rifle/assault_rifle_reload_fs815879.mp3` | Assault Rifle Reload | qubodup | — | https://freesound.org/people/qubodup/sounds/815879/ |
| `reload_rifle/rifle_or_shotgun_reload_fs432141.mp3` | Rifle-or-shotgun-reload.wav | MaximBomba | — | https://freesound.org/people/MaximBomba/sounds/432141/ |
| `reload_pistol/a_generic_9mm_pistol_being_reloaded_once_really__fs854499.mp3` | A generic 9mm pistol being reloaded once // really bright and trebly sounding // 1 take | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/854499/ |
| `reload_pistol/browning_hi_power_handgun_being_reloaded_while_e_fs674569.mp3` | Browning Hi-Power handgun being reloaded while empty. Full sequence | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/674569/ |
| `reload_pistol/a_glock_handgun_having_its_magazine_removed_and__fs854460.mp3` | A Glock handgun having its magazine removed and re-inserted // 3 takes | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/854460/ |
| `reload_pistol/a_small_pistol_s_magazine_being_removed_fs719243.mp3` | A small pistol's magazine being removed | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/719243/ |
| `reload_sniper/fumbling_to_put_sniper_bullets_in_a_box_mag_fs855600.mp3` | Fumbling to Put Sniper Bullets in a Box Mag | qubodup | — | https://freesound.org/people/qubodup/sounds/855600/ |
| `reload_sniper/mosin_nagant_bolt_action_cycle_fs370345.mp3` | Mosin Nagant Bolt Action Cycle | Zott820 | — | https://freesound.org/people/Zott820/sounds/370345/ |
| `reload_sniper/mosin_nagant_bolt_fs263459.mp3` | Mosin Nagant Bolt.wav | rammbostein | — | https://freesound.org/people/rammbostein/sounds/263459/ |
| `reload_sniper/mosin_nagant_bolt_fast_fs267895.mp3` | Mosin Nagant Bolt (fast).wav | rammbostein | — | https://freesound.org/people/rammbostein/sounds/267895/ |
| `reload_sniper/bolt_action_rifle_reload_fs508747.mp3` | Bolt Action Rifle Reload | AugustSandberg | — | https://freesound.org/people/AugustSandberg/sounds/508747/ |
| `reload_shotgun/remington_870_12_gauge_shotgun_pump_racking_cha__fs755495.mp3` | Remington 870 12 gauge shotgun pump racking cha chock | TotallyPhilip | — | https://freesound.org/people/TotallyPhilip/sounds/755495/ |
| `reload_shotgun/pump_action_shotgun_cycle_fs370344.mp3` | Pump Action Shotgun Cycle | Zott820 | — | https://freesound.org/people/Zott820/sounds/370344/ |
| `reload_shotgun/shotgun_pump_fs673320.mp3` | Shotgun Pump.wav | Dentrabert | — | https://freesound.org/people/Dentrabert/sounds/673320/ |
| `reload_shotgun/a_spas_12_shotgun_being_loaded_with_3_shells_and_fs882671.mp3` | A SPAS 12 shotgun being loaded with 3 shells and cocked | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/882671/ |
| `slide_and_cock/sig_sauer_p229_handgun_slide_rack_fs442560.mp3` | Sig Sauer P229 Handgun slide rack.wav | nikkolaus | — | https://freesound.org/people/nikkolaus/sounds/442560/ |
| `slide_and_cock/taurus_g2c_slide_racking_fs589849.mp3` | Taurus G2c Slide Racking | NoonerBear | — | https://freesound.org/people/NoonerBear/sounds/589849/ |
| `slide_and_cock/1911_pistol_cocking_fs465488.mp3` | 1911 Pistol Cocking | J.Anthracite | — | https://freesound.org/people/J.Anthracite/sounds/465488/ |
| `slide_and_cock/1911_45_hammer_cocking_fs508243.mp3` | 1911 .45 Hammer Cocking.wav | shelbyshark | — | https://freesound.org/people/shelbyshark/sounds/508243/ |
| `weapon_switch/gun_draw_holster_fs239959.mp3` | Gun draw holster.wav | huddwink | — | https://freesound.org/people/huddwink/sounds/239959/ |
| `weapon_switch/switch_weapon_fs530775.mp3` | Switch_Weapon | Rickplayer | — | https://freesound.org/people/Rickplayer/sounds/530775/ |
| `weapon_switch/drawinggun_fs128154.mp3` | drawingGun.wav | killpineapple | — | https://freesound.org/people/killpineapple/sounds/128154/ |
| `explosion_grenade/grenade_explosion_sfx_medium_sized_meaty_realist_fs609587.mp3` | Grenade Explosion SFX (medium-sized, meaty, realistic) | unfa | — | https://freesound.org/people/unfa/sounds/609587/ |
| `explosion_grenade/explosion_medium_blast_fs516914.mp3` | Explosion, Medium Blast | Kinoton | — | https://freesound.org/people/Kinoton/sounds/516914/ |
| `explosion_grenade/explosion008_fs337298.mp3` | Explosion008.wav | klangfabrik | — | https://freesound.org/people/klangfabrik/sounds/337298/ |
| `explosion_grenade/sharp_explosion_4_of_5_fs336011.mp3` | Sharp Explosion 4 (of 5) | Rudmer_Rotteveel | — | https://freesound.org/people/Rudmer_Rotteveel/sounds/336011/ |
| `explosion_cinematic/huge_cinematic_explosion_fs486551.mp3` | Huge Cinematic Explosion.wav | musicace17 | — | https://freesound.org/people/musicace17/sounds/486551/ |
| `explosion_cinematic/massive_explosion_fx_fs834213.mp3` | Massive Explosion FX | Artem_Zaitsev | — | https://freesound.org/people/Artem_Zaitsev/sounds/834213/ |
| `explosion_cinematic/big_far_explosion_fs156500.mp3` | Big Far Explosion | unfa | — | https://freesound.org/people/unfa/sounds/156500/ |
| `explosion_cinematic/huge_explosion_part_1_shockwave_fs366091.mp3` | Huge Explosion Part 1 - Shockwave | bevibeldesign | — | https://freesound.org/people/bevibeldesign/sounds/366091/ |
| `explosion_cinematic/huge_explosion_part_3_long_crash_fs366086.mp3` | Huge Explosion Part 3 - Long Crash | bevibeldesign | — | https://freesound.org/people/bevibeldesign/sounds/366086/ |
| `explosion_cinematic/explosion005_with_decay_fs232961.mp3` | Explosion005 with decay.wav | klangfabrik | — | https://freesound.org/people/klangfabrik/sounds/232961/ |
| `explosion_cinematic/explosion_debris_short_stereo_fs560510.mp3` | Explosion_Debris_Short_Stereo.wav | Nox_Sound | — | https://freesound.org/people/Nox_Sound/sounds/560510/ |
| `rpg/inserting_a_rocket_into_an_rpg_7_rocket_launcher_fs725401.mp3` | Inserting a rocket into an RPG-7 rocket launcher; full sequence | serøutōnin--deprivəd | — | https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/725401/ |
| `rpg/rocket_launch_fs182794.mp3` | Rocket Launch.flac | qubodup | — | https://freesound.org/people/qubodup/sounds/182794/ |
| `rpg/far_away_rocket_launch_fs211617.mp3` | Far Away Rocket Launch | qubodup | — | https://freesound.org/people/qubodup/sounds/211617/ |
| `rpg/rpg_explosion_fs818982.mp3` | RPG Explosion | Yoshicakes77 | — | https://freesound.org/people/Yoshicakes77/sounds/818982/ |
| `tire/tire_puncture_pop_hit_punch_fs243375.mp3` | Tire Puncture Pop Hit Punch | JohnsonBrandEditing | — | https://freesound.org/people/JohnsonBrandEditing/sounds/243375/ |
| `tire/puncture_fs457442.mp3` | PUNCTURE | SamuelGremaud | — | https://freesound.org/people/SamuelGremaud/sounds/457442/ |
| `tire/deflating_tyre_fs457443.mp3` | DEFLATING TYRE | SamuelGremaud | — | https://freesound.org/people/SamuelGremaud/sounds/457443/ |
| `tire/air_hiss_fs367125.mp3` | Air Hiss | Jofae | — | https://freesound.org/people/Jofae/sounds/367125/ |
| `tire/balloon_popping_fs178475.mp3` | Balloon Popping | DigitalDominic | — | https://freesound.org/people/DigitalDominic/sounds/178475/ |
| `impact_body/body_hit_fs276600.mp3` | body_hit.wav | insanity54 | — | https://freesound.org/people/insanity54/sounds/276600/ |
| `impact_body/blood_splat_fs825524.mp3` | Blood Splat | Vikra9409 | — | https://freesound.org/people/Vikra9409/sounds/825524/ |
| `impact_body/punches_hits_fs853588.mp3` | Punches/hits | Wigglesworth | — | https://freesound.org/people/Wigglesworth/sounds/853588/ |
| `fire/fire_burning_fs234856.mp3` | Fire Burning.wav | mlsulli | — | https://freesound.org/people/mlsulli/sounds/234856/ |
| `fire/crackling_fire_crushing_bark_fs415201.mp3` | Crackling Fire (Crushing Bark).mp3 | Yin_Yang_Jake007 | — | https://freesound.org/people/Yin_Yang_Jake007/sounds/415201/ |
| `fire/fire_crackling_in_fireplace_fs444920.mp3` | Fire crackling in fireplace | NomadApe | — | https://freesound.org/people/NomadApe/sounds/444920/ |
