# Dota 2: Midway of Madness — Items & Antiques Crafting Atlas

An interactive, zero-dependency web atlas for **Dota 2: Dark Carnival Act II — The Midway of Madness** (Patch 7.42), powered by datamined in-game item data and 184 locally cached official icons.

**Live Site (GitHub Pages):** https://renzceee.github.io/dota2-midway-antiques-atlas/

## Features

- **5-Point Star Hub Tree Atlas** (plus toggleable **Linear Tree** & **Compact Overview**):
  - **Antiques Scope**: All **26 qualifying Antiques** + **7 Intermediates** + **Necronomicon Lv. 1–3 → Book of the Dead** arranged in a zero-overlap 5-point star (Top-Left, Top-Right, Bottom-Left, Bottom-Right, Bottom-Middle).
  - **All Shop Items Scope**: All **122 craftable Midway of Madness items** across all 8 shop categories (including *Arcane Boots*, *Guardian Greaves*, *Boots of Bearing*, *Caduceus*, *Sabatons of Mordiggian*, *Starforge*, *Crella's Crozier*, *Hydra's Breath*, *Ristul's Devotion*, *Dagon 1–5*, etc.).
- **Browse Cards View**: Scannable gallery with visual icon recipes, stats, abilities, and one-click **View in Tree →** navigation.
- **31-Hero Pool Filter**: Highlight or filter items rollable by any playable Midway of Madness hero.
- **Universal Search (`/`)**: Instant search across all **183 equipment items**, stats, and abilities with full crafting lineage highlighting.
- **Interactive Inspector Drawer**: Full datamined stats, active/passive/aura abilities, cooldowns, mana costs, recursive sub-recipe drill-down, alternate routes (e.g., all 4 Trident recipes), reverse **"Used In"** graph, hero roll pools, and lore.
- **22-Antique Achievement Tracker**: Persistent `localStorage` checklist tracking your `X / 22` progress across the 26 qualifying Antiques.
- **Pan, Zoom & Interactive Minimap**: Drag to pan, scroll to zoom toward cursor, double-click zoom, keyboard shortcuts (`/` search, `+`/`-` zoom, `0` fit all, `Esc` clear), and live minimap navigation.

## Run Locally

No build tools or dependencies required:

```bash
python -m http.server 8765
```

Then open http://127.0.0.1:8765/ in your browser (or open `index.html` directly).

## Refreshing Datamined Game Data & Icons

```bash
python scripts/sync_game_data.py
```

Updates `data.js` and caches all 184 official item icons locally into `assets/icons/`.
