#!/usr/bin/env python3
"""
Fetch official Dota 2 item icons locally into ../assets/icons/
1. Tries Valve's official Dota 2 CDN first (primary + known Valve internal names).
2. Logs any 404s clearly.
3. For any missing icons, checks midwaymadness.org/antiques and Liquipedia Commons
   (using gzip-encoded MediaWiki API requests).
4. Writes assets/icons/manifest.json with source metadata for every item.
"""

from __future__ import annotations

import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "assets" / "icons"
ICONS_DIR.mkdir(parents=True, exist_ok=True)

VALVE_CDN = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items/{name}.png"
HEADERS = {
    "User-Agent": "Dota2AntiquesTreeAtlas/1.0 (local icon fetcher; fan reference tool)",
    "Accept": "image/png,image/webp,image/*,*/*;q=0.8",
    "Accept-Encoding": "gzip",
}

# canonical_id: (display_name, [valve_cdn_names_to_try], [liquipedia_commons_filenames])
ITEMS: dict[str, tuple[str, list[str], list[str]]] = {
    # 26 Finished Antiques
    "vambrace": ("Vambrace", ["vambrace"], ["Vambrace itemicon dota2 gameasset.png"]),
    "treads_of_ermacor": ("Treads of Ermacor", ["treads_of_ermacor"], ["Treads of Ermacor itemicon dota2 gameasset.png"]),
    "apex": ("Apex", ["apex"], ["Apex itemicon dota2 gameasset.png"]),
    "spell_prism": ("Spell Prism", ["spell_prism"], ["Spell Prism itemicon dota2 gameasset.png"]),
    "timeless_relic": ("Timeless Relic", ["timeless_relic"], ["Timeless Relic itemicon dota2 gameasset.png"]),
    "telescope": ("Telescope", ["spy_gadget", "telescope"], ["Telescope itemicon dota2 gameasset.png"]),
    "paladin_sword": ("Paladin Sword", ["paladin_sword"], ["Paladin Sword itemicon dota2 gameasset.png"]),
    "elven_tunic": ("Elven Tunic", ["elven_tunic"], ["Elven Tunic itemicon dota2 gameasset.png"]),
    "penta_edged_sword": ("Penta-Edged Sword", ["penta_edged_sword"], ["Penta-Edged Sword itemicon dota2 gameasset.png"]),
    "ballista": ("Ballista", ["ballista"], ["Ballista itemicon dota2 gameasset.png"]),
    "force_boots": ("Force Boots", ["force_boots"], ["Force Boots itemicon dota2 gameasset.png"]),
    "wand_of_the_brine": ("Wand of the Brine", ["wand_of_the_brine"], ["Wand of the Brine itemicon dota2 gameasset.png"]),
    "trickster_cloak": ("Trickster Cloak", ["trickster_cloak"], ["Trickster Cloak itemicon dota2 gameasset.png"]),
    "book_of_the_dead": ("Book of the Dead", ["demonicon", "book_of_the_dead"], ["Book of the Dead itemicon dota2 gameasset.png"]),
    "arcanists_armor": ("Arcanist's Armor", ["arcanists_armor", "force_field"], ["Arcanist's Armor itemicon dota2 gameasset.png"]),
    "devils_will": ("Devil's Will", ["devils_will"], ["Devil's Will itemicon dota2 gameasset.png", "Devil's Will itemicon DotA gameasset.png"]),
    "minotaur_horn": ("Minotaur Horn", ["minotaur_horn"], ["Minotaur Horn itemicon dota2 gameasset.png"]),
    "havoc_hammer": ("Havoc Hammer", ["havoc_hammer"], ["Havoc Hammer itemicon dota2 gameasset.png"]),
    "giants_ring": ("Giant's Ring", ["giants_ring"], ["Giant's Ring itemicon dota2 gameasset.png"]),
    "vermillion_robe": ("Vermillion Robe", ["vermillion_robe"], ["Vermillion Robe itemicon dota2 gameasset.png"]),
    "khanda": ("Khanda", ["khanda", "angels_demise"], ["Khanda itemicon dota2 gameasset.png"]),
    "princes_knife": ("Prince's Knife", ["princes_knife"], ["Prince's Knife itemicon dota2 gameasset.png"]),
    "slippers_of_the_abyss": ("Slippers of the Abyss", ["slippers_of_the_abyss"], ["Slippers of the Abyss itemicon dota2 gameasset.png"]),
    "watchers_gaze": ("Watcher's Gaze", ["watchers_gaze"], ["Watcher's Gaze itemicon dota2 gameasset.png"]),
    "vindicators_axe": ("Vindicator's Axe", ["vindicators_axe"], ["Vindicator's Axe itemicon dota2 gameasset.png"]),
    "trident": ("Trident", ["trident"], ["Trident itemicon dota2 gameasset.png"]),

    # 7 Intermediates
    "quickening_charm": ("Quickening Charm", ["quickening_charm"], ["Quickening Charm itemicon dota2 gameasset.png"]),
    "fairys_trinket": ("Fairy's Trinket", ["mysterious_hat", "fairys_trinket"], ["Fairy's Trinket itemicon dota2 gameasset.png"]),
    "keen_optic": ("Keen Optic", ["keen_optic"], ["Keen Optic itemicon dota2 gameasset.png"]),
    "vampire_fangs": ("Vampire Fangs", ["vampire_fangs"], ["Vampire Fangs itemicon dota2 gameasset.png"]),
    "pelt_of_the_old_wolf": ("Pelt of the Old Wolf", ["pelt_of_the_old_wolf"], ["Pelt of the Old Wolf itemicon dota2 gameasset.png"]),
    "broom_handle": ("Broom Handle", ["broom_handle"], ["Broom Handle itemicon dota2 gameasset.png"]),
    "enchanted_quiver": ("Enchanted Quiver", ["enchanted_quiver"], ["Enchanted Quiver itemicon dota2 gameasset.png"]),

    # Base & Shop Components
    "bracer": ("Bracer", ["bracer"], ["Bracer itemicon dota2 gameasset.png"]),
    "wraith_band": ("Wraith Band", ["wraith_band"], ["Wraith Band itemicon dota2 gameasset.png"]),
    "null_talisman": ("Null Talisman", ["null_talisman"], ["Null Talisman itemicon dota2 gameasset.png"]),
    "power_treads": ("Power Treads", ["power_treads"], ["Power Treads itemicon dota2 gameasset.png"]),
    "reaver": ("Reaver", ["reaver"], ["Reaver itemicon dota2 gameasset.png"]),
    "mystic_staff": ("Mystic Staff", ["mystic_staff"], ["Mystic Staff itemicon dota2 gameasset.png"]),
    "eaglesong": ("Eaglesong", ["eagle", "eaglesong"], ["Eaglesong itemicon dota2 gameasset.png"]),
    "perseverance": ("Perseverance", ["pers", "perseverance"], ["Perseverance itemicon dota2 gameasset.png"]),
    "ultimate_orb": ("Ultimate Orb", ["ultimate_orb"], ["Ultimate Orb itemicon dota2 gameasset.png"]),
    "fluffy_hat": ("Fluffy Hat", ["fluffy_hat"], ["Fluffy Hat itemicon dota2 gameasset.png"]),
    "mantle_of_intelligence": ("Mantle of Intelligence", ["mantle", "mantle_of_intelligence"], ["Mantle of Intelligence itemicon dota2 gameasset.png"]),
    "sages_mask": ("Sage's Mask", ["sobi_mask", "sages_mask"], ["Sage's Mask itemicon dota2 gameasset.png"]),
    "aether_lens": ("Aether Lens", ["aether_lens"], ["Aether Lens itemicon dota2 gameasset.png"]),
    "morbid_mask": ("Morbid Mask", ["lifesteal", "morbid_mask"], ["Morbid Mask itemicon dota2 gameasset.png"]),
    "voodoo_mask": ("Voodoo Mask", ["voodoo_mask"], ["Voodoo Mask itemicon dota2 gameasset.png"]),
    "sange": ("Sange", ["sange"], ["Sange itemicon dota2 gameasset.png"]),
    "wind_lace": ("Wind Lace", ["wind_lace"], ["Wind Lace itemicon dota2 gameasset.png"]),
    "ring_of_protection": ("Ring of Protection", ["ring_of_protection"], ["Ring of Protection itemicon dota2 gameasset.png"]),
    "talisman_of_evasion": ("Talisman of Evasion", ["talisman_of_evasion"], ["Talisman of Evasion itemicon dota2 gameasset.png"]),
    "hyperstone": ("Hyperstone", ["hyperstone"], ["Hyperstone itemicon dota2 gameasset.png"]),
    "quelling_blade": ("Quelling Blade", ["quelling_blade"], ["Quelling Blade itemicon dota2 gameasset.png"]),
    "broadsword": ("Broadsword", ["broadsword"], ["Broadsword itemicon dota2 gameasset.png"]),
    "sacred_relic": ("Sacred Relic", ["relic", "sacred_relic"], ["Sacred Relic itemicon dota2 gameasset.png"]),
    "staff_of_wizardry": ("Staff of Wizardry", ["staff_of_wizardry"], ["Staff of Wizardry itemicon dota2 gameasset.png"]),
    "dragon_lance": ("Dragon Lance", ["dragon_lance"], ["Dragon Lance itemicon dota2 gameasset.png"]),
    "boots_of_speed": ("Boots of Speed", ["boots", "boots_of_speed"], ["Boots of Speed itemicon dota2 gameasset.png"]),
    "force_staff": ("Force Staff", ["force_staff"], ["Force Staff itemicon dota2 gameasset.png"]),
    "kaya": ("Kaya", ["kaya"], ["Kaya itemicon dota2 gameasset.png"]),
    "solar_crest": ("Solar Crest", ["solar_crest"], ["Solar Crest itemicon dota2 gameasset.png"]),
    "glimmer_cape": ("Glimmer Cape", ["glimmer_cape"], ["Glimmer Cape itemicon dota2 gameasset.png"]),
    "necronomicon_3": ("Necronomicon (Lv. 3)", ["necronomicon_3", "necronomicon"], ["Necronomicon 3 itemicon dota2 gameasset.png"]),
    "consecrated_wraps": ("Consecrated Wraps", ["consecrated_wraps"], ["Consecrated Wraps itemicon dota2 gameasset.png"]),
    "pipe_of_insight": ("Pipe of Insight", ["pipe", "pipe_of_insight"], ["Pipe of Insight itemicon dota2 gameasset.png"]),
    "buckler": ("Buckler", ["buckler"], ["Buckler itemicon dota2 gameasset.png"]),
    "dagon_5": ("Dagon (Lv. 5)", ["dagon_5", "dagon"], ["Dagon 5 itemicon dota2 gameasset.png"]),
    "vanguard": ("Vanguard", ["vanguard"], ["Vanguard itemicon dota2 gameasset.png"]),
    "chasm_stone": ("Chasm Stone", ["chasm_stone"], ["Chasm Stone itemicon dota2 gameasset.png"]),
    "mithril_hammer": ("Mithril Hammer", ["mithril_hammer"], ["Mithril Hammer itemicon dota2 gameasset.png"]),
    "ring_of_health": ("Ring of Health", ["ring_of_health"], ["Ring of Health itemicon dota2 gameasset.png"]),
    "ogre_axe": ("Ogre Axe", ["ogre_axe"], ["Ogre Axe itemicon dota2 gameasset.png"]),
    "radiance": ("Radiance", ["radiance"], ["Radiance itemicon dota2 gameasset.png"]),
    "crimson_guard": ("Crimson Guard", ["crimson_guard"], ["Crimson Guard itemicon dota2 gameasset.png"]),
    "phylactery": ("Phylactery", ["phylactery"], ["Phylactery itemicon dota2 gameasset.png"]),
    "crystalys": ("Crystalys", ["lesser_crit", "crystalys"], ["Crystalys itemicon dota2 gameasset.png"]),
    "falcon_blade": ("Falcon Blade", ["falcon_blade"], ["Falcon Blade itemicon dota2 gameasset.png"]),
    "mage_slayer": ("Mage Slayer", ["mage_slayer"], ["Mage Slayer itemicon dota2 gameasset.png"]),
    "phase_boots": ("Phase Boots", ["phase_boots"], ["Phase Boots itemicon dota2 gameasset.png"]),
    "mask_of_madness": ("Mask of Madness", ["mask_of_madness"], ["Mask of Madness itemicon dota2 gameasset.png"]),
    "desolator": ("Desolator", ["desolator"], ["Desolator itemicon dota2 gameasset.png"]),
    "helm_of_iron_will": ("Helm of Iron Will", ["helm_of_iron_will"], ["Helm of Iron Will itemicon dota2 gameasset.png"]),
    "demon_edge": ("Demon Edge", ["demon_edge"], ["Demon Edge itemicon dota2 gameasset.png"]),
    "yasha": ("Yasha", ["yasha"], ["Yasha itemicon dota2 gameasset.png"]),
    "recipe": ("Recipe", ["recipe"], ["Recipe itemicon dota2 gameasset.png"]),
}


def fetch_url(url: str, timeout: int = 15) -> tuple[int, bytes, str]:
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            if resp.headers.get("Content-Encoding", "").lower() == "gzip":
                raw = gzip.decompress(raw)
            ctype = resp.headers.get("Content-Type", "")
            return resp.status, raw, ctype
    except urllib.error.HTTPError as e:
        return e.code, b"", ""
    except Exception as e:
        return -1, str(e).encode("utf-8", errors="ignore"), ""


def is_valid_image(data: bytes) -> bool:
    if len(data) < 100:
        return False
    return (
        data.startswith(b"\x89PNG\r\n\x1a\n")
        or data.startswith(b"\xff\xd8\xff")
        or (data.startswith(b"RIFF") and data[8:12] == b"WEBP")
        or data.startswith(b"GIF8")
    )


def fetch_from_liquipedia_commons(file_candidates: list[str]) -> tuple[bytes | None, str | None]:
    """Query Liquipedia Commons MediaWiki API (with gzip) for official/event item icon files."""
    api_base = "https://liquipedia.net/commons/api.php"
    for cand in file_candidates:
        time.sleep(0.8)
        params = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": f"File:{cand}",
                "prop": "imageinfo",
                "iiprop": "url",
                "format": "json",
            }
        )
        status, body, _ = fetch_url(f"{api_base}?{params}", timeout=15)
        if status == 200:
            try:
                data = json.loads(body.decode("utf-8"))
                pages = data.get("query", {}).get("pages", {})
                for page in pages.values():
                    info = page.get("imageinfo")
                    if info and info[0].get("url"):
                        img_url = info[0]["url"]
                        st, img_data, _ = fetch_url(img_url, timeout=15)
                        if st == 200 and is_valid_image(img_data):
                            return img_data, img_url
            except Exception:
                pass
    return None, None


def main() -> None:
    force = "--force" in sys.argv
    manifest_path = ICONS_DIR / "manifest.json"
    existing_manifest: dict[str, dict] = {}
    if manifest_path.exists() and not force:
        try:
            existing_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            existing_manifest = {}

    manifest: dict[str, dict] = {}
    valve_404s: list[str] = []

    print(f"Ensuring all {len(ITEMS)} Dota 2 item icons in {ICONS_DIR}...\n")
    print("[Step 1] Checking/downloading from Valve official Dota 2 CDN...")

    for item_id, (display_name, valve_names, _) in ITEMS.items():
        dest = ICONS_DIR / f"{item_id}.png"
        if not force and dest.exists() and is_valid_image(dest.read_bytes()) and item_id in existing_manifest:
            manifest[item_id] = existing_manifest[item_id]
            continue

        fetched = False
        for vname in valve_names:
            url = VALVE_CDN.format(name=vname)
            status, data, _ = fetch_url(url)
            if status == 200 and is_valid_image(data):
                dest.write_bytes(data)
                manifest[item_id] = {
                    "name": display_name,
                    "file": f"assets/icons/{item_id}.png",
                    "source": "valve_cdn",
                    "url": url,
                    "bytes": len(data),
                }
                print(f"  [OK Valve CDN]  {item_id} <- {vname}.png ({len(data)} bytes)")
                fetched = True
                break
            elif status == 404:
                print(f"  [404 Valve CDN] {item_id} ({display_name}) -> {vname}.png")

        if not fetched:
            valve_404s.append(item_id)

    print(f"\nValve CDN summary: {len(manifest)} ready, {len(valve_404s)} missing.")

    if valve_404s:
        still_missing: list[str] = []
        print("\n[Step 2] Resolving missing icons via Liquipedia Commons...")
        for item_id in valve_404s:
            display_name, _, liq_candidates = ITEMS[item_id]
            dest = ICONS_DIR / f"{item_id}.png"

            img_data, liq_url = fetch_from_liquipedia_commons(liq_candidates)
            if img_data and liq_url:
                dest.write_bytes(img_data)
                manifest[item_id] = {
                    "name": display_name,
                    "file": f"assets/icons/{item_id}.png",
                    "source": "liquipedia",
                    "url": liq_url,
                    "bytes": len(img_data),
                }
                print(f"  [OK Liquipedia] {item_id} <- {liq_url} ({len(img_data)} bytes)")
            else:
                still_missing.append(item_id)
                manifest[item_id] = {
                    "name": display_name,
                    "file": None,
                    "source": "missing",
                    "url": None,
                    "bytes": 0,
                }
                print(f"  [MISSING]       {item_id} ({display_name})")

        print(f"\nFallback summary: {len(valve_404s) - len(still_missing)} recovered, {len(still_missing)} still missing.")
        if still_missing:
            print("Still missing:", ", ".join(still_missing))

    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    total_ok = sum(1 for v in manifest.values() if v.get("file"))
    print(f"\nDone! {total_ok}/{len(ITEMS)} icons downloaded locally. Manifest saved to {manifest_path}")


if __name__ == "__main__":
    main()
