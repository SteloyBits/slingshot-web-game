# 3D Slingshot Range

A browser 3D physics slingshot game built with **Vite**, **Three.js**, and **Rapier3D** (`@dimforge/rapier3d-compat`), featuring a 10-stage mastery campaign, two physics-demolition Boss Towers, diegetic wind, and Endless Mastery Mode—responsive across desktop, tablets, and mobile phones.

## Deploy Online (Vercel)

Import `SteloyBits/slingshot-web-game` on [Vercel](https://vercel.com/new) — `vercel.json` is preconfigured for Vite (`npm run build` → `dist/`) with security and asset-caching headers. Every push to `main` deploys automatically.

## Controls

- **Hold & Drag** (mouse or touch): Aim in X and Y.
- **Hold Longer**: Draw the pouch further back in Z for higher tension and faster shots (with subtle audio tension checkpoints at 50% and 98%).
- **Release**: Fire along the dotted gravity trajectory preview. Your previous shot's faint **Ghost Arc** stays visible on the next draw for quick recalibration.
- **Right-click / `Esc` / Cancel Shot button**: Cancel the current draw without firing.
- **Settings**: Toggle Audio, live FPS Counter, Gravity Guide Line (Off = **+25% Marksman Bonus**), and Stage Guide Weaning.
- **Infinite Shots**: Every stage grants unlimited shots while grading **1–3★** mastery against Par Shots and Bullseyes.

## 10-Stage Campaign & Endless Mode

1. **Stage 1 — Warm-Up Range**: 5 stationary disks, full 100% guide.
2. **Stage 2 — Gliding Lanes**: 7 disks with 1D horizontal & vertical motion.
3. **Stage 3 — Depth Perception**: 65% guide (no snap ring) + depth-pulsing Z-target.
4. **Stage 4 — Crosswind Corridor**: Steady crosswind (`+3.2 m/s²`) read off the arena's 10 fluttering pennants and airborne wind streaks.
5. **Stage 5 ★ Mid-Boss — Timber Watchtower**: 40-block, 19 m physics tower packed with explosive oil-cask barrels.
6. **Stage 6 — Ironclad Foundry**: 2-HP Armored steel disks + Emerald Resonator chain-blast targets with Focus Slow-Mo.
7. **Stage 7 — Orbit & Aegis**: 2D Orbits, Figure-8s, solid sliding Iron Blocker Shields, Timed Pop-Ups, and Crimson Hazards.
8. **Stage 8 — Shutter Gallery**: Rapid Pop-Up shutters, shifting gusts, and orbiting Hazard patrols.
9. **Stage 9 — Grandmaster's Spire**: 20% launch stub, strong gusts, and long-range compound targets up to 44 m.
10. **Stage 10 ★★ Final Boss — Celestial Cantilever Pagoda**: 90-block, 33 m cantilever tower (winner of a 5-tower headless Rapier evaluation at `74.31 / 100`).
- **Endless Mastery Mode**: Escalating seeded procedural waves (`?endless` or via **Stages ★**).
- **Skill Ranks & Slingshot Finishes**: Earn up to `30 ★` to climb from *Novice (Ashwood)* → *Marksman (Walnut)* → *Sharpshooter (Obsidian Carbon)* → *Deadeye (Gilded Ivory)* → *Grandmaster (Celestial Jade)*.

## Local Development

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # TypeScript check + production bundle in dist/
npm run preview  # Preview the production bundle locally
```

### Headless Boss Tower Evaluator

```bash
node eval_tower.mjs src/bossTower.ts
node eval_tower.mjs src/bossWatchtower.ts
```
