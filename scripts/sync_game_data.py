#!/usr/bin/env python3
"""
Sync complete, authoritative Dota 2: Midway of Madness item database & icons
from datamined game data (midwaywiki.com/data/*) and Valve's official Dota 2 CDN.

Outputs:
  - ../assets/icons/<id>.png (+ manifest.json) for all 183 equipment items + recipe
  - ../data.js (clean JS module exposing window.MIDWAY_DATA)
"""

from __future__ import annotations

import concurrent.futures
import gzip
import json
import re
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "assets" / "icons"
HEROES_DIR = ROOT / "assets" / "heroes"
ICONS_DIR.mkdir(parents=True, exist_ok=True)
HEROES_DIR.mkdir(parents=True, exist_ok=True)

DATA_BASE = "https://midwaywiki.com/data/"
ICON_BASE = "https://midwaywiki.com/"
VALVE_CDN = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items/{name}.png"
HEADERS = {
    "User-Agent": "Dota2MidwayAtlas/2.0 (local dataset & icon sync)",
    "Accept-Encoding": "gzip",
}

# Preserve clean canonical IDs matching our app & existing icons
ID_OVERRIDES = {
    "item_dc_vambrace": "vambrace",
    "item_treads_of_ermacor": "treads_of_ermacor",
    "item_dc_apex": "apex",
    "item_dc_spell_prism": "spell_prism",
    "item_dc_timeless_relic": "timeless_relic",
    "item_dc_telescope": "telescope",
    "item_dc_paladin_sword": "paladin_sword",
    "item_dc_elven_tunic": "elven_tunic",
    "item_dc_penta_edged_sword": "penta_edged_sword",
    "item_dc_ballista": "ballista",
    "item_dc_force_boots": "force_boots",
    "item_wand_of_the_brine": "wand_of_the_brine",
    "item_dc_trickster_cloak": "trickster_cloak",
    "item_necronomicon_4": "book_of_the_dead",
    "item_dc_arcanists_armor": "arcanists_armor",
    "item_dc_devils_will": "devils_will",
    "item_dc_minotaur_horn": "minotaur_horn",
    "item_dc_havoc_hammer": "havoc_hammer",
    "item_dc_giants_ring": "giants_ring",
    "item_dc_vermillion_robe": "vermillion_robe",
    "item_dc_khanda": "khanda",
    "item_dc_princes_knife": "princes_knife",
    "item_slippers_of_the_abyss": "slippers_of_the_abyss",
    "item_watchers_gaze": "watchers_gaze",
    "item_dc_vindicators_axe": "vindicators_axe",
    "item_dc_trident": "trident",
    "item_dc_quickening_charm": "quickening_charm",
    "item_dc_fairy_trinket": "fairys_trinket",
    "item_dc_keen_optic": "keen_optic",
    "item_vampire_fangs": "vampire_fangs",
    "item_pelt_of_the_old_wolf": "pelt_of_the_old_wolf",
    "item_broom_handle": "broom_handle",
    "item_dc_enchanted_quiver": "enchanted_quiver",
    "item_eagle": "eaglesong",
    "item_pers": "perseverance",
    "item_mantle": "mantle_of_intelligence",
    "item_sobi_mask": "sages_mask",
    "item_lifesteal": "morbid_mask",
    "item_relic": "sacred_relic",
    "item_boots": "boots_of_speed",
    "item_pipe": "pipe_of_insight",
    "item_lesser_crit": "crystalys",
    "item_dc_tranquil_boots": "tranquil_boots",
    "item_dc_boots_of_bearing": "boots_of_bearing",
}

# Prefer authentic extracted Midway game-file icons for Midway-exclusive/event items
PREFER_MIDWAY_ICON = {
    "devils_will",
    "vermillion_robe",
    "trident",
    "treads_of_ermacor",
    "slippers_of_the_abyss",
    "watchers_gaze",
    "arcanists_armor",
    "vindicators_axe",
    "pelt_of_the_old_wolf",
    "apex",
}

CATEGORY_ANTIQUES = {
    "multi-core": [
        "vambrace",
        "treads_of_ermacor",
        "apex",
        "paladin_sword",
        "penta_edged_sword",
        "ballista",
    ],
    "multi-utility": [
        "spell_prism",
        "timeless_relic",
        "telescope",
        "elven_tunic",
    ],
    "tank-strength": [
        "minotaur_horn",
        "havoc_hammer",
        "giants_ring",
        "vermillion_robe",
    ],
    "carry-hybrid": [
        "khanda",
        "princes_knife",
        "slippers_of_the_abyss",
        "watchers_gaze",
        "vindicators_axe",
        "trident",
    ],
    "caster-support": [
        "force_boots",
        "wand_of_the_brine",
        "trickster_cloak",
        "book_of_the_dead",
        "arcanists_armor",
        "devils_will",
    ],
}

NEW_ITEMS = {"apex", "arcanists_armor", "vermillion_robe", "vindicators_axe"}
QUALIFYING_ANTIQUES = {aid for lst in CATEGORY_ANTIQUES.values() for aid in lst}
ANTIQUE_CAT_BY_ID = {aid: cat for cat, lst in CATEGORY_ANTIQUES.items() for aid in lst}


def canonical_id(raw_id: str) -> str:
    if raw_id in ID_OVERRIDES:
        return ID_OVERRIDES[raw_id]
    s = raw_id
    if s.startswith("item_dc_"):
        s = s[len("item_dc_"):]
    elif s.startswith("item_"):
        s = s[len("item_"):]
    return s


def fetch_bytes(url: str, timeout: int = 20) -> tuple[int, bytes]:
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            if resp.headers.get("Content-Encoding", "").lower() == "gzip":
                raw = gzip.decompress(raw)
            return resp.status, raw
    except urllib.error.HTTPError as e:
        return e.code, b""
    except Exception:
        return -1, b""


def is_valid_image(data: bytes) -> bool:
    return len(data) > 100 and (
        data.startswith(b"\x89PNG\r\n\x1a\n")
        or data.startswith(b"\xff\xd8\xff")
        or (data.startswith(b"RIFF") and data[8:12] == b"WEBP")
    )


def pick_level_value(raw_val, raw_id: str) -> str:
    if isinstance(raw_val, dict):
        raw_val = raw_val.get("value", "")
    s = str(raw_val or "").strip()
    if not s:
        return ""
    parts = s.split()
    if len(parts) <= 1:
        return s
    # Extract level index for multi-level items like dagon_2..5, necronomicon_2..3
    m = re.search(r"_(\d+)$", raw_id)
    idx = int(m.group(1)) - 1 if m else 0
    idx = max(0, min(len(parts) - 1, idx))
    return parts[idx]


def parse_stats(raw_item: dict) -> list[str]:
    values = raw_item.get("values") or {}
    labels = raw_item.get("stat_labels_en") or {}
    pct_keys = set(raw_item.get("stat_pct_keys") or [])
    raw_id = raw_item["id"]

    stats: list[str] = []
    # Check if Str/Agi/Int are equal -> merge into All Attributes when appropriate
    str_v = pick_level_value(values.get("bonus_strength"), raw_id) if "bonus_strength" in labels else None
    agi_v = pick_level_value(values.get("bonus_agility"), raw_id) if "bonus_agility" in labels else None
    int_v = pick_level_value(values.get("bonus_intellect"), raw_id) if "bonus_intellect" in labels else None
    merge_all = bool(str_v and agi_v and int_v and str_v == agi_v == int_v)
    merged_emitted = False

    for key, label in labels.items():
        if key not in values:
            continue
        if merge_all and key in ("bonus_strength", "bonus_agility", "bonus_intellect"):
            if not merged_emitted:
                stats.append(f"+{str_v} All Attributes")
                merged_emitted = True
            continue

        val = pick_level_value(values.get(key), raw_id)
        if not val or val in ("0", "0.0", "0%"):
            continue

        clean_label = str(label).strip()
        is_pct = key in pct_keys or clean_label.startswith("%")
        if clean_label.startswith("%"):
            clean_label = clean_label.lstrip("% ").strip()
        suffix = "%" if (is_pct and not val.endswith("%")) else ""
        prefix = "" if val.startswith(("+", "-")) else "+"
        stats.append(f"{prefix}{val}{suffix} {clean_label}")

    return stats


def parse_effects(raw_item: dict) -> list[dict]:
    desc = (raw_item.get("description_en") or "").strip()
    if not desc:
        return []

    # Split into sections starting with Active:/Passive:/Toggle:/Use:/Aura:
    pattern = re.compile(r"(?m)^(Active|Passive|Toggle|Use|Aura)\s*:\s*(.+)$")
    matches = list(pattern.finditer(desc))

    if not matches:
        clean = re.sub(r"\n{3,}", "\n\n", desc).strip()
        return [{"name": "Effect", "type": "passive", "desc": clean}]

    effects = []
    # Capture any leading note before first header
    prefix = desc[: matches[0].start()].strip()
    if prefix:
        effects.append({"name": "Overview", "type": "passive", "desc": prefix})

    for idx, m in enumerate(matches):
        raw_type = m.group(1).lower()
        name = m.group(2).strip()
        body_start = m.end()
        body_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(desc)
        body = re.sub(r"\n{3,}", "\n\n", desc[body_start:body_end]).strip()

        eff_type = raw_type
        if raw_type == "use":
            eff_type = "active"
        elif "aura" in name.lower() and raw_type == "passive":
            eff_type = "aura"
        elif "switch" in name.lower() or "toggle" in name.lower():
            eff_type = "toggle"

        effects.append({"name": name, "type": eff_type, "desc": body})
    return effects


def format_cd_mana(val, raw_id: str) -> str | None:
    if val is None:
        return None
    s = pick_level_value(val, raw_id)
    if not s or s in ("0", "0.0"):
        return None
    try:
        f = float(s)
        if f == 0:
            return None
        return str(int(f)) if f.is_integer() else f"{f:g}"
    except ValueError:
        return s


def download_icon_task(cid: str, raw_id: str, texture: str, midway_icon_rel: str | None) -> tuple[str, str, int]:
    dest = ICONS_DIR / f"{cid}.png"
    force_midway = cid in PREFER_MIDWAY_ICON

    if not force_midway and dest.exists() and is_valid_image(dest.read_bytes()):
        return cid, "cached", dest.stat().st_size

    candidates: list[tuple[str, str]] = []
    if force_midway and midway_icon_rel:
        candidates.append(("midway_gamefile", ICON_BASE + midway_icon_rel.lstrip("/")))

    # Try Valve official CDN using texture or stripped raw_id
    tex_name = (texture or "").split("/")[-1].strip()
    raw_stripped = raw_id[5:] if raw_id.startswith("item_") else raw_id
    for vname in dict.fromkeys([n for n in (tex_name, raw_stripped, cid) if n]):
        candidates.append(("valve_cdn", VALVE_CDN.format(name=vname)))

    if not force_midway and midway_icon_rel:
        candidates.append(("midway_gamefile", ICON_BASE + midway_icon_rel.lstrip("/")))

    for source, url in candidates:
        st, data = fetch_bytes(url, timeout=15)
        if st == 200 and is_valid_image(data):
            dest.write_bytes(data)
            return cid, source, len(data)

    return cid, "missing", 0


def main() -> None:
    print("[1/3] Fetching live datamined Midway of Madness data...")
    st1, raw_items = fetch_bytes(DATA_BASE + "items.json")
    st2, raw_heroes = fetch_bytes(DATA_BASE + "heroes.json")
    st3, raw_icons = fetch_bytes(DATA_BASE + "icons_manifest.json")
    if st1 != 200 or st2 != 200 or st3 != 200:
        raise RuntimeError(f"Failed fetching datamined JSONs: items={st1}, heroes={st2}, icons={st3}")

    raw_items_list = json.loads(raw_items.decode("utf-8"))
    raw_heroes_list = json.loads(raw_heroes.decode("utf-8"))
    full_manifest = json.loads(raw_icons.decode("utf-8"))
    icons_manifest = full_manifest.get("items", {})
    hero_icons_manifest = full_manifest.get("heroes", {})

    hero_names = {h["id"]: h["name_en"] for h in raw_heroes_list}
    heroes_sorted = sorted(
        [
            {
                "id": h["id"],
                "shortName": h.get("short_name") or h["id"].replace("npc_dota_hero_", ""),
                "name": h["name_en"],
                "attr": (h.get("primary_attribute") or "").replace("DOTA_ATTRIBUTE_", "").lower(),
                "icon": f"assets/heroes/{h.get('short_name') or h['id'].replace('npc_dota_hero_', '')}.png",
            }
            for h in raw_heroes_list
        ],
        key=lambda x: x["name"],
    )

    # Download all 31 hero portraits locally
    print(f"  Syncing {len(heroes_sorted)} hero portraits into {HEROES_DIR}...")
    def fetch_hero_icon(h_obj: dict) -> tuple[str, str]:
        dest = HEROES_DIR / f"{h_obj['shortName']}.png"
        if dest.exists() and is_valid_image(dest.read_bytes()):
            return h_obj["shortName"], "cached"
        rel = hero_icons_manifest.get(h_obj["id"])
        if rel:
            st, data = fetch_bytes(ICON_BASE + rel.lstrip("/"), timeout=15)
            if st == 200 and is_valid_image(data):
                dest.write_bytes(data)
                return h_obj["shortName"], "downloaded"
        return h_obj["shortName"], "missing"

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        h_results = list(pool.map(fetch_hero_icon, heroes_sorted))
    h_missing = [n for n, s in h_results if s == "missing"]
    print(f"  Hero portraits ready: {len(h_results) - len(h_missing)}/{len(h_results)}, missing: {h_missing}")

    equip_raw = [i for i in raw_items_list if i.get("category") != "special"]
    raw_to_cid = {i["id"]: canonical_id(i["id"]) for i in equip_raw}
    print(f"  Loaded {len(equip_raw)} equipment items and {len(heroes_sorted)} playable heroes.")

    # [2/3] Download all icons concurrently
    print(f"[2/3] Syncing all {len(equip_raw)} item icons into {ICONS_DIR}...")
    icon_report: dict[str, dict] = {}
    missing_icons: list[str] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futs = [
            pool.submit(
                download_icon_task,
                raw_to_cid[i["id"]],
                i["id"],
                i.get("texture") or "",
                icons_manifest.get(i["id"]),
            )
            for i in equip_raw
        ]
        for fut in concurrent.futures.as_completed(futs):
            cid, source, size = fut.result()
            icon_report[cid] = {"source": source, "bytes": size}
            if source == "missing":
                missing_icons.append(cid)

    # Ensure recipe.png exists too
    if not (ICONS_DIR / "recipe.png").exists():
        st, rdata = fetch_bytes(VALVE_CDN.format(name="recipe"))
        if st == 200 and is_valid_image(rdata):
            (ICONS_DIR / "recipe.png").write_bytes(rdata)

    by_source: dict[str, int] = {}
    for v in icon_report.values():
        by_source[v["source"]] = by_source.get(v["source"], 0) + 1
    print(f"  Icons synced: {by_source}, missing: {len(missing_icons)}")
    if missing_icons:
        print("  MISSING ICONS:", missing_icons)

    # [3/3] Build normalized dataset for frontend (data.js)
    print("[3/3] Generating data.js...")
    items_out: dict[str, dict] = {}
    used_in: dict[str, list[dict]] = {}

    for raw in equip_raw:
        rid = raw["id"]
        cid = raw_to_cid[rid]
        shop_group = raw.get("shop_group") or "misc"
        rec = raw.get("recipe") or {}
        raw_variants = rec.get("variants") or []
        recipe_cost = int(rec.get("recipe_cost") or 0)

        # Determine clean tier
        if cid in QUALIFYING_ANTIQUES or raw.get("category") == "antique":
            tier = "antique"
        elif shop_group == "neutral":
            tier = "intermediate"
        elif raw_variants:
            tier = "upgraded"
        else:
            tier = "base"

        # Normalize crafting variants (deduplicating identical items within a variant using qty)
        variants_norm: list[list[dict]] = []
        for var in raw_variants:
            counts: dict[str, int] = {}
            order: list[str] = []
            for comp_raw in var:
                comp_cid = raw_to_cid.get(comp_raw)
                if not comp_cid:
                    continue
                if comp_cid not in counts:
                    counts[comp_cid] = 0
                    order.append(comp_cid)
                counts[comp_cid] += 1
            variants_norm.append([{"id": c, "qty": counts[c]} for c in order])

        # Build flat component list for primary tree display (marking choice groups cleanly when variants differ by 1 slot)
        components: list[dict] = []
        if len(variants_norm) == 1:
            for entry in variants_norm[0]:
                comp_obj = {"id": entry["id"]}
                if entry["qty"] > 1:
                    comp_obj["qty"] = entry["qty"]
                if entry["id"] == "vambrace":
                    comp_obj["isAntiqueIngredient"] = True
                components.append(comp_obj)
        elif len(variants_norm) > 1:
            # Special known clean choice patterns:
            # 1) Vambrace: 2x Bracer OR 2x Null Talisman OR 2x Wraith Band
            # 2) Apex: Vambrace + (Reaver OR Mystic Staff OR Eaglesong)
            # 3) Power Treads: Boots + Gloves + (Belt OR Robe OR Band)
            # 4) Trident: Kaya + Sange + Yasha (or duo + 3rd — show primary Kaya+Sange+Yasha in tree, all 4 variants in Inspector/Cards!)
            if cid == "trident":
                components = [{"id": "kaya"}, {"id": "sange"}, {"id": "yasha"}]
            else:
                # Find shared items across all variants vs varying choices
                shared_sets = [set(e["id"] for e in v) for v in variants_norm]
                common_ids = set.intersection(*shared_sets)
                for entry in variants_norm[0]:
                    if entry["id"] in common_ids:
                        cobj = {"id": entry["id"]}
                        if entry["qty"] > 1:
                            cobj["qty"] = entry["qty"]
                        if entry["id"] == "vambrace":
                            cobj["isAntiqueIngredient"] = True
                        components.append(cobj)
                seen_choices = set()
                choice_label = "Any 1 set (2×)" if cid == "vambrace" else "Any 1 attribute item"
                for v in variants_norm:
                    for entry in v:
                        if entry["id"] not in common_ids and entry["id"] not in seen_choices:
                            seen_choices.add(entry["id"])
                            cobj = {
                                "id": entry["id"],
                                "choiceGroup": f"{cid}_choice",
                                "choiceLabel": choice_label,
                            }
                            if entry["qty"] > 1:
                                cobj["qty"] = entry["qty"]
                            components.append(cobj)

        if recipe_cost > 0:
            components.append({"id": "recipe", "recipeCost": recipe_cost})

        # Track reverse used_in across ALL variants (so Kaya & Sange -> Trident, Arcane Boots -> Guardian Greaves, etc. all appear!)
        for vi, var in enumerate(variants_norm):
            is_alt_choice = len(variants_norm) > 1
            for entry in var:
                comp_cid = entry["id"]
                used_in.setdefault(comp_cid, [])
                if not any(u["id"] == cid for u in used_in[comp_cid]):
                    used_in[comp_cid].append(
                        {
                            "id": cid,
                            "qty": entry["qty"],
                            "isChoice": is_alt_choice and cid in ("vambrace", "apex", "power_treads", "trident"),
                        }
                    )

        heroes_for_item = sorted(
            [hero_names[hid] for hid in (raw.get("heroes") or []) if hid in hero_names]
        )

        # Clean note for special items
        note = None
        if cid == "vambrace":
            note = "Counts as 1 of the 26 qualifying Antiques toward the 22-Antique achievement and upgrades into Treads of Ermacor and Apex."
        elif cid == "trident":
            note = "Can be crafted from Kaya + Sange + Yasha directly, OR from any duo blade (Kaya & Sange, Sange & Yasha, Yasha & Kaya) plus the 3rd blade and the 1,000g scroll."
        elif cid in ("necronomicon", "necronomicon_2", "necronomicon_3"):
            note = "Classified as an Antique in Midway of Madness. Upgrades sequentially through Lv. 1 → Lv. 2 → Lv. 3 → Book of the Dead."

        items_out[cid] = {
            "id": cid,
            "rawId": rid,
            "name": raw["name_en"],
            "tier": tier,
            "shopGroup": shop_group,
            "category": ANTIQUE_CAT_BY_ID.get(cid) or ("caster-support" if cid.startswith("necronomicon") else None),
            "gold": int(raw.get("cost") or 0),
            "recipeCost": recipe_cost,
            "isNew": cid in NEW_ITEMS,
            "countsForAchievement": cid in QUALIFYING_ANTIQUES,
            "isCustomRecipe": bool(rec.get("is_custom_recipe")),
            "cooldown": format_cd_mana(raw.get("cooldown"), rid),
            "manaCost": format_cd_mana(raw.get("mana_cost"), rid),
            "stats": parse_stats(raw),
            "effects": parse_effects(raw),
            "lore": (raw.get("lore_en") or "").strip() or None,
            "note": note,
            "heroes": heroes_for_item,
            "components": components,
            "variants": variants_norm,
        }

    # Add generic Recipe item
    items_out["recipe"] = {
        "id": "recipe",
        "rawId": "item_recipe",
        "name": "Recipe",
        "tier": "recipe",
        "shopGroup": "misc",
        "category": None,
        "gold": 0,
        "recipeCost": 0,
        "isNew": False,
        "countsForAchievement": False,
        "isCustomRecipe": False,
        "cooldown": None,
        "manaCost": None,
        "stats": [],
        "effects": [
            {
                "name": "Crafting Scroll",
                "type": "passive",
                "desc": "Combines with the listed ingredients to forge the target item or Antique.",
            }
        ],
        "lore": None,
        "note": None,
        "heroes": [],
        "components": [],
        "variants": [],
    }

    # Sort usedIn lists: Antiques first, then Intermediates, then Upgraded by gold
    tier_rank = {"antique": 0, "intermediate": 1, "upgraded": 2, "base": 3, "recipe": 4}
    for k, lst in used_in.items():
        lst.sort(key=lambda u: (tier_rank.get(items_out[u["id"]]["tier"], 9), items_out[u["id"]]["gold"], items_out[u["id"]]["name"]))

    # Shop group definitions for Full Shop Tree & Browse Cards (with 5-point star slots)
    shop_groups = [
        {"id": "antiques", "name": "Antiques", "accent": "#dfb35e", "starSlot": "tl", "subtitle": "25 Final + Necronomicon 1–3"},
        {"id": "neutral", "name": "Antique Intermediates", "accent": "#2dd4bf", "starSlot": "tl", "subtitle": "8 Neutral Craftables"},
        {"id": "weapons", "name": "Weapons", "accent": "#fb923c", "starSlot": "tr", "subtitle": "Radiance, Desolator, Mage Slayer, Daedalus..."},
        {"id": "artifacts", "name": "Artifacts & Blades", "accent": "#34d399", "starSlot": "tr", "subtitle": "Kaya/Sange/Yasha, Blinks, Hydra's Breath..."},
        {"id": "defense", "name": "Defense & Armor", "accent": "#f87171", "starSlot": "bl", "subtitle": "Crimson, Consecrated Wraps, Sabatons, BKB..."},
        {"id": "basics", "name": "Basics & Early Boots", "accent": "#a78bfa", "starSlot": "bl", "subtitle": "Power Treads, Phase Boots, MoM, Bracer..."},
        {"id": "magics", "name": "Magical & Caster", "accent": "#38bdf8", "starSlot": "br", "subtitle": "Dagon 1–5, Aether Lens, Starforge, Crozier..."},
        {"id": "support", "name": "Support & Boots", "accent": "#60a5fa", "starSlot": "bm", "subtitle": "Arcane Boots, Greaves, Bearing, Caduceus..."},
    ]

    payload = {
        "patchLabel": "Patch 7.42 • Datamined Midway",
        "heroes": heroes_sorted,
        "categories": [
            {"id": "multi-core", "name": "Multi-Tier Core", "subtitle": "6 Antiques • Vambrace & Weapons", "starSlot": "tl", "accent": "#dfb35e"},
            {"id": "multi-utility", "name": "Multi-Tier Utility", "subtitle": "4 Antiques • Magic & Mobility", "starSlot": "tr", "accent": "#2dd4bf"},
            {"id": "tank-strength", "name": "Tank & Strength", "subtitle": "4 Direct Antiques", "starSlot": "bl", "accent": "#f87171"},
            {"id": "carry-hybrid", "name": "Carry & Hybrid", "subtitle": "6 Direct Antiques", "starSlot": "br", "accent": "#34d399"},
            {"id": "caster-support", "name": "Caster & Support", "subtitle": "6 Direct Antiques • Necro 1–3", "starSlot": "bm", "accent": "#60a5fa"},
        ],
        "shopGroups": shop_groups,
        "categoryAntiques": CATEGORY_ANTIQUES,
        "items": items_out,
        "usedIn": used_in,
    }

    js_out = (
        "// Auto-generated from datamined Dota 2: Midway of Madness game data (midwaywiki.com/data/items.json)\n"
        "// Re-run scripts/sync_game_data.py to refresh.\n"
        f"window.MIDWAY_DATA = {json.dumps(payload, ensure_ascii=False, indent=2)};\n"
    )
    (ROOT / "data.js").write_text(js_out, encoding="utf-8")

    # Update icons manifest
    manifest_out = {
        cid: {
            "name": items_out[cid]["name"],
            "file": f"assets/icons/{cid}.png" if (ICONS_DIR / f"{cid}.png").exists() else None,
            "source": icon_report.get(cid, {}).get("source", "cached"),
            "bytes": icon_report.get(cid, {}).get("bytes", (ICONS_DIR / f"{cid}.png").stat().st_size if (ICONS_DIR / f"{cid}.png").exists() else 0),
        }
        for cid in sorted(items_out.keys())
    }
    (ICONS_DIR / "manifest.json").write_text(json.dumps(manifest_out, indent=2), encoding="utf-8")

    print(f"Done! Wrote {ROOT / 'data.js'} ({len(items_out)} items, {len(heroes_sorted)} heroes).")


if __name__ == "__main__":
    main()
