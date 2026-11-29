# INKBLADE · 墨刃

A zero-dependency, pure-static **two-player sumi-e & ukiyo-e weapon fighting game** built for the web. Runs at a rock-solid 60 FPS offline via `file://` or any local HTTP server — no build step, no external fonts, no CDN assets, no external audio files.

---

## Quick Start

- **Instant Play**: Open `index.html` directly in any modern browser (`file://`), or serve the `repo/` folder via any static server (e.g. `python3 -m http.server 8000`).
- **Single-Player Ready**: Press **Enter** or click **1P VS CPU · QUICK DUEL** on the title screen to fight immediately. Toggle **P2: CPU / HUMAN** and AI difficulty (**Rookie / Master / Demon**) anytime from the top bar.
- **2P Local Versus**: Click **2P LOCAL VERSUS** to duel head-to-head on a single keyboard with zero key overlap.
- **Dojo Training**: Click **DOJO** (or press `B` mid-match) to practice combos with live green/red hitboxes, auto-heal, full Spirit gauge, and move frame data (`Startup / Active / Recovery`).

---

## Controls

### Player 1 (Left — `WASD + FGHR`)
| Action | Key(s) |
|---|---|
| Move Left / Right | `A` / `D` |
| Jump / Double-Jump (Hotaru) | `W` |
| Crouch / Low Guard | `S` |
| Dash / Backdash (Invulnerable) | Double-tap `A` or `D` |
| Light Slash (Chains into 2-hit) | `F` → `F` |
| Heavy Slash / Low Sweep | `G` / `S + G` |
| Block / **Mikiri Parry** | `H` (or hold Back; tap `H` right before impact to Parry) |
| Neutral Special (Projectile) | `R` |
| Forward Special (Lunge / Ambush) | `Forward + R` |
| Up Special (Anti-Air) | `W + R` |
| Unblockable Throw | `F + G` |
| **Secret Super Art** (100% Spirit) | `S + R` or `G + R` |

### Player 2 (Right — `Arrows + JKLI`, or CPU)
| Action | Key(s) |
|---|---|
| Move Left / Right | `←` / `→` |
| Jump / Double-Jump (Hotaru) | `↑` |
| Crouch / Low Guard | `↓` |
| Dash / Backdash (Invulnerable) | Double-tap `←` or `→` |
| Light Slash (Chains into 2-hit) | `J` → `J` (or `Numpad 1`) |
| Heavy Slash / Low Sweep | `K` / `↓ + K` (or `Numpad 2`) |
| Block / **Mikiri Parry** | `L` (or `Numpad 3`, or hold Back) |
| Neutral Special (Projectile) | `I` (or `Numpad 0 / 4`) |
| Forward Special (Lunge / Ambush) | `Forward + I` |
| Up Special (Anti-Air) | `↑ + I` |
| Unblockable Throw | `J + K` |
| **Secret Super Art** (100% Spirit) | `↓ + I` or `K + I` |

### Utility Shortcuts
- `Esc`: Pause / Resume match
- `B`: Toggle live Hitbox / Hurtbox & frame data overlay
- `M`: Mute / Unmute all synthesized WebAudio sound effects & taiko percussion
- `Enter`: Instant start from Title / Instant Rematch from Victory screen

---

## Playable Warriors (4 Distinct Archetypes)

1. **KAZE (風) — The Wandering Ronin** (*All-Rounder*)
   - Balanced katana fighter with Gale Wave projectile, lightning Iaido Flash lunge, Rising Dragon anti-air, and **Crimson Tempest (紅蓮斬)** Super Art.
2. **TETSU (鉄) — The Kanabo Oni-Monk** (*Heavy Bruiser*)
   - Highest vitality (1180 HP) and crushing guard damage. Heavy Oni Smash, Bull Charge, and Sky Crusher feature **Super Armor** that powers through light pokes, capped by **Mountain Breaker (崩山印)**.
3. **HOTARU (螢) — The Dusk Kunoichi** (*Rushdown*)
   - Fastest movement, **double-jump**, rapid Kunai Fan projectiles, **Smoke Ambush** teleport-behind strike, and **Shadow Blossom (影桜舞)** Super Art.
4. **SUZAKU (朱) — The Naginata Warden** (*Zoner / Spacing*)
   - Kitsune-masked shrine guardian commanding mid-range with extended polearm arcs, Spirit Talisman projectiles, Vaulting Thrust, and **Phoenix Halberd (朱雀燎)**.

---

## Core Combat Systems

- **Best-of-3 Rounds & 99s Timer**: First to stamp 2 vermilion `勝` hanko seals wins the match; time-over awards the round to the higher remaining HP percentage.
- **Chain Combos & Special Cancels**: Link `Light → Light → Heavy → Special → Super` seamlessly on hit or block, backed by a 7-frame input buffer and progressive combo damage scaling.
- **High / Low / Throw Mixups**: Jumping attacks hit overhead (must stand-block), crouching attacks hit low (must crouch-block), and Throws (`Light + Heavy`) beat passive guarding (can be Throw-Teched if both throw together).
- **Mikiri Parry (見切)**: Tapping Block within 7 frames of impact triggers a golden bell parry — zero chip damage, +20 Spirit, Guard restoration, and instant counter advantage.
- **Weapon Clash (鍔迫り)**: Simultaneous active weapon attacks collide in a burst of sparks and metallic clang, knocking both duelists back into neutral.
- **Guard Gauge & Guard Break (崩)**: Repeatedly blocking heavy blows drains the blue Guard bar; emptying it triggers a 42-frame Guard Break dizzy state.
- **Super Freeze & Dramatic KO**: Full Spirit triggers a sumi-e spotlight freeze banner; round-ending blows trigger woodblock monochrome flash, hitstop slow-motion, and red hanko `決着` KO stamp.

---

## Architecture & Zero-Dependency Design

```text
repo/
├── index.html          # Self-contained woodblock UI shell, controls & responsive 16:9 stage
├── README.md           # Documentation & moveset guide
└── src/
    ├── audio.js        # Procedural WebAudio synth (taiko, blade clashes, bells, shamisen fanfares)
    ├── data.js         # 4 fighters, full frame data, 3 ukiyo-e stages & key mappings
    ├── vfx.js          # Procedural washi paper texture, brush slashes, hit sparks & floor ink stains
    ├── fighter.js      # State machine, Verlet cloth physics, hitboxes, cancels, parry & armor
    ├── ai.js           # 3-tier reactive CPU opponent (Rookie / Master / Demon)
    ├── renderer.js     # Parallax sumi-e Canvas renderer, dynamic camera & arcade HUD
    └── game.js         # Fixed-60Hz loop, input buffer, clash/parry resolver & match state machine
```

All scripts use classic non-ESM IIFE modules attached to `window.InkBlade`, guaranteeing identical offline execution over both `file://` and local `http://` with zero CORS restrictions.
