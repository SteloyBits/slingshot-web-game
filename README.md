# 3D Slingshot Range

A browser 3D physics slingshot game built with **Vite**, **Three.js**, and **Rapier3D** (`@dimforge/rapier3d-compat`).

## Play Online

Once GitHub Pages is enabled for this repository (**Settings → Pages → Build and deployment → Source: GitHub Actions**), every push to `main` automatically deploys to:

- `https://steloybits.github.io/slingshot-web-game/`

## Controls

- **Hold & Drag**: Aim in X and Y.
- **Hold Longer**: Draw the pouch further back in Z for higher tension and faster shots.
- **Release**: Fire along the dotted gravity trajectory preview.
- **Right-click / `Esc`**: Cancel the current draw without firing.
- **Settings**: Toggle Audio, live FPS Counter, and the Gravity Guide Line.

## Levels

1. **Level 1 — Warm-Up Range**: 5 stationary circular bullseye disks in a staggered chevron.
2. **Level 2 — Crosswind Corridor**: 7 disks mixing anchored flankers, horizontal gliders, and vertical bobbers.
3. **Level 3 — Master's Gauntlet**: 9 precision targets with cross-sweeps, vertical elevators, and deep gold disks.
4. **Boss Level — Celestial Cantilever Pagoda**: A 90-block, 33 m physics-simulated cantilever tower (winner of a 5-tower headless Rapier evaluation at `74.31 / 100`). Knock down 65% of its blocks to win! You can also jump directly to it via the **Boss Level** button or `?boss`.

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
```
