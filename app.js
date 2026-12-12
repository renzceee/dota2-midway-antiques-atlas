/* ==========================================================================
   Dota 2: Midway of Madness — Complete Items & Antiques Crafting Atlas
   Powered by datamined game data (data.js — 183 equipment items, 31 heroes)
   ========================================================================== */

(() => {
  "use strict";

  const DATA = window.MIDWAY_DATA;
  if (!DATA || !DATA.items) {
    console.error("MIDWAY_DATA failed to load from data.js");
    return;
  }

  const STORAGE_KEY = "mom_antiques_crafted_v1";
  const ACHIEVEMENT_TARGET = 22;

  const ITEMS = DATA.items;
  const HEROES = DATA.heroes;
  const CATEGORIES = DATA.categories;
  const SHOP_GROUPS = DATA.shopGroups;
  const CATEGORY_ANTIQUES = DATA.categoryAntiques;
  const USED_IN = DATA.usedIn;
  const ALL_FINISHED_ANTIQUES = Object.values(CATEGORY_ANTIQUES).flat();

  // Shop group craftable lists (all craftable items in each shop group, sorted by gold)
  const SHOP_GROUP_ITEMS = {};
  SHOP_GROUPS.forEach((grp) => {
    SHOP_GROUP_ITEMS[grp.id] = Object.values(ITEMS)
      .filter((it) => it.shopGroup === grp.id && it.components && it.components.length > 0)
      .sort((a, b) => a.gold - b.gold || a.name.localeCompare(b.name))
      .map((it) => it.id);
  });

  const TOTAL_SHOP_CRAFTABLES = Object.values(SHOP_GROUP_ITEMS).reduce((s, arr) => s + arr.length, 0);

  /* ------------------------------------------------------------------------
     1. TREE BUILDER & ZERO-OVERLAP LEFT-TO-RIGHT TIDY-TREE LAYOUT
     ------------------------------------------------------------------------ */

  let nextUid = 1;
  const uid = (prefix) => `${prefix}_${nextUid++}`;

  const LAYOUT = {
    ROOT_W: 278,
    ROOT_H: 106,
    CAT_W: 232,
    CAT_H: 66,
    PRIMARY_W: 294,
    PRIMARY_H: 68,
    INTERMEDIATE_W: 258,
    INTERMEDIATE_H: 54,
    BASE_W: 244,
    BASE_H: 48,
    COL_GAP: 72,
    ROW_GAP: 11,
    ITEM_GAP: 24,
    CATEGORY_GAP: 60,
    WORLD_PAD: 120,
  };

  function expandItemChildren(parentNode, itemId, catId, starSlot, maxDepth, currentDepth) {
    if (currentDepth >= maxDepth) return;
    const item = ITEMS[itemId];
    if (!item || !item.components || item.components.length === 0) return;

    item.components.forEach((comp) => {
      const compItem = ITEMS[comp.id];
      if (!compItem) return;
      const isInt = compItem.tier === "intermediate";
      const isNecroChain = comp.id === "necronomicon_3" || comp.id === "necronomicon_2" || comp.id === "necronomicon";
      const shouldRecurse =
        (isInt && currentDepth === 2) ||
        (isNecroChain && state.scope === "antiques" && currentDepth < 5);

      const childNode = {
        uid: uid(`n_${itemId}_${comp.id}`),
        kind: "item",
        itemId: comp.id,
        tier: compItem.tier,
        categoryId: catId,
        starSlot,
        depth: currentDepth + 1,
        qty: comp.qty || 1,
        choiceGroup: comp.choiceGroup || null,
        recipeCost: comp.recipeCost || 0,
        isAntiqueIngredient: Boolean(comp.isAntiqueIngredient),
        width: isInt || isNecroChain ? LAYOUT.INTERMEDIATE_W : LAYOUT.BASE_W,
        height: isInt || isNecroChain ? LAYOUT.INTERMEDIATE_H : LAYOUT.BASE_H,
        parent: parentNode,
        children: [],
      };
      parentNode.children.push(childNode);

      if (shouldRecurse) {
        expandItemChildren(childNode, comp.id, catId, starSlot, maxDepth, currentDepth + 1);
      }
    });
  }

  function buildTree(scope = "antiques", compact = false) {
    nextUid = 1;
    const isShop = scope === "shop";

    const root = {
      uid: "root",
      kind: "root",
      label: isShop ? "Midway of Madness Shop Atlas" : "Midway of Madness Antiques",
      eyebrow: DATA.patchLabel || "Dota 2 • Patch 7.42",
      meta: isShop
        ? `${TOTAL_SHOP_CRAFTABLES} Craftable Items • 5-Wing Star Atlas`
        : "26 Qualifying Antiques • 7 Intermediates • 5-Point Star",
      starSlot: "center",
      depth: 0,
      width: LAYOUT.ROOT_W,
      height: LAYOUT.ROOT_H,
      children: [],
    };

    const groups = isShop ? SHOP_GROUPS : CATEGORIES;

    groups.forEach((grp) => {
      const itemIds = isShop ? SHOP_GROUP_ITEMS[grp.id] : CATEGORY_ANTIQUES[grp.id];
      const slot = grp.starSlot || "br";
      const catNode = {
        uid: `cat_${grp.id}`,
        kind: "category",
        categoryId: grp.id,
        category: grp,
        label: grp.name,
        starSlot: slot,
        depth: 1,
        width: LAYOUT.CAT_W,
        height: LAYOUT.CAT_H,
        parent: root,
        children: [],
      };
      root.children.push(catNode);

      itemIds.forEach((itemId) => {
        const item = ITEMS[itemId];
        if (!item) return;
        const primaryNode = {
          uid: `pri_${grp.id}_${itemId}`,
          kind: "item",
          itemId,
          tier: item.tier,
          categoryId: grp.id,
          starSlot: slot,
          depth: 2,
          isPrimaryCard: true,
          width: LAYOUT.PRIMARY_W,
          height: LAYOUT.PRIMARY_H,
          parent: catNode,
          children: [],
        };
        catNode.children.push(primaryNode);

        if (!compact) {
          const maxDepth = isShop ? 3 : 6;
          expandItemChildren(primaryNode, itemId, grp.id, slot, maxDepth, 2);
        }
      });
    });

    return root;
  }

  function childGapFor(node) {
    if (node.kind === "root") return LAYOUT.CATEGORY_GAP;
    if (node.kind === "category") return LAYOUT.ITEM_GAP;
    return LAYOUT.ROW_GAP;
  }

  function measureSubtree(node) {
    if (!node.children || node.children.length === 0) {
      node.subtreeH = node.height;
      return node.subtreeH;
    }
    const gap = childGapFor(node);
    let total = 0;
    node.children.forEach((ch, i) => {
      total += measureSubtree(ch);
      if (i > 0) total += gap;
    });
    node.subtreeH = Math.max(node.height, total);
    return node.subtreeH;
  }

  function computeHorizontalColX(anchorX, dir) {
    // dir = +1 expands rightward from anchorX; dir = -1 expands leftward from anchorX
    const colWidths = {
      1: LAYOUT.CAT_W,
      2: LAYOUT.PRIMARY_W,
      3: LAYOUT.INTERMEDIATE_W,
      4: LAYOUT.INTERMEDIATE_W,
      5: LAYOUT.INTERMEDIATE_W,
      6: LAYOUT.BASE_W,
    };
    const leftX = {};
    if (dir > 0) {
      let cursor = anchorX;
      for (let d = 1; d <= 6; d++) {
        leftX[d] = cursor;
        cursor += colWidths[d] + LAYOUT.COL_GAP;
      }
    } else {
      let cursor = anchorX;
      for (let d = 1; d <= 6; d++) {
        cursor -= colWidths[d];
        leftX[d] = cursor;
        cursor -= LAYOUT.COL_GAP;
      }
    }
    return { leftX, colWidths };
  }

  function positionHorizontalSubtree(node, topY, colInfo, dir) {
    const colW = colInfo.colWidths[node.depth] || node.width;
    const colStart = colInfo.leftX[node.depth] ?? colInfo.leftX[6];
    node.flowDir = dir;
    // Align ports cleanly along the inner facing edge of each column
    node.x = dir < 0 ? colStart + (colW - node.width) : colStart;

    if (!node.children || node.children.length === 0) {
      node.y = topY + (node.subtreeH - node.height) / 2;
      return;
    }

    const gap = childGapFor(node);
    let total = 0;
    node.children.forEach((ch, idx) => {
      total += ch.subtreeH + (idx > 0 ? gap : 0);
    });

    let cy = topY + (node.subtreeH - total) / 2;
    node.children.forEach((ch) => {
      positionHorizontalSubtree(ch, cy, colInfo, dir);
      cy += ch.subtreeH + gap;
    });

    const first = node.children[0];
    const last = node.children[node.children.length - 1];
    node.y = (first.y + first.height / 2 + (last.y + last.height / 2)) / 2 - node.height / 2;
  }

  function positionBottomMiddleSubtree(catNode, startY) {
    // Vertical indented org-tree descending straight down from Center Hub
    catNode.flowDir = 0;
    catNode.x = -catNode.width / 2;
    catNode.y = startY;

    let cursorY = startY + catNode.height + 24;
    const baseLeftX = -LAYOUT.PRIMARY_W / 2;

    const placeDown = (node, depthOffset) => {
      node.flowDir = 0;
      const indent = depthOffset === 0 ? 0 : 28 + Math.min(3, depthOffset - 1) * 18;
      node.x = baseLeftX + indent;
      node.y = cursorY;
      cursorY += node.height + (depthOffset === 0 ? 10 : 9);

      if (node.children && node.children.length > 0) {
        node.children.forEach((ch) => placeDown(ch, depthOffset + 1));
      }
      if (depthOffset === 0) {
        cursorY += 16; // Clear gap between Antiques in Bottom-Middle spine
      }
    };

    catNode.children.forEach((pri) => placeDown(pri, 0));
    return cursorY;
  }

  function finalizeLayoutBounds(root) {
    const allNodes = [];
    const allEdges = [];
    const walk = (n) => {
      allNodes.push(n);
      (n.children || []).forEach((ch) => {
        allEdges.push({ from: n, to: ch });
        walk(ch);
      });
    };
    walk(root);

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    allNodes.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    });

    const shiftX = LAYOUT.WORLD_PAD - minX;
    const shiftY = LAYOUT.WORLD_PAD - minY;
    allNodes.forEach((n) => {
      n.x = Math.round(n.x + shiftX);
      n.y = Math.round(n.y + shiftY);
    });

    return {
      nodes: allNodes,
      edges: allEdges,
      worldWidth: Math.round(maxX - minX + LAYOUT.WORLD_PAD * 2),
      worldHeight: Math.round(maxY - minY + LAYOUT.WORLD_PAD * 2),
    };
  }

  function layoutStarTree(root) {
    root.flowDir = 0;
    root.x = -root.width / 2;
    root.y = -root.height / 2;

    const bySlot = { tl: [], tr: [], bl: [], br: [], bm: [] };
    root.children.forEach((cat) => {
      const slot = bySlot[cat.starSlot] ? cat.starSlot : "br";
      bySlot[slot].push(cat);
    });

    // 1. Position Bottom-Middle (bm) descending vertically from Center Hub first so we know its exact horizontal footprint
    let bmCursorY = root.height / 2 + 124;
    bySlot.bm.forEach((cat) => {
      bmCursorY = positionBottomMiddleSubtree(cat, bmCursorY) + 34;
    });

    // Compute exact horizontal bounds of Center Hub + Bottom-Middle spine
    let centerMinX = root.x;
    let centerMaxX = root.x + root.width;
    const walkBounds = (n) => {
      if (n.x < centerMinX) centerMinX = n.x;
      if (n.x + n.width > centerMaxX) centerMaxX = n.x + n.width;
      (n.children || []).forEach(walkBounds);
    };
    bySlot.bm.forEach(walkBounds);

    const WING_CLEARANCE_X = 136;
    const leftAnchorX = centerMinX - WING_CLEARANCE_X;
    const rightAnchorX = centerMaxX + WING_CLEARANCE_X;

    const leftColInfo = computeHorizontalColX(leftAnchorX, -1);
    const rightColInfo = computeHorizontalColX(rightAnchorX, +1);

    const sumStackH = (list) =>
      list.reduce((acc, c, idx) => acc + measureSubtree(c) + (idx > 0 ? LAYOUT.CATEGORY_GAP : 0), 0);

    const TOP_BOTTOM_GAP_Y = 58; // strictly above -58 and below +72 -> guarantees zero vertical collision

    // 2. Top-Left (tl) — expands LEFTWARD strictly above center midline
    const tlTotalH = sumStackH(bySlot.tl);
    let tlY = -TOP_BOTTOM_GAP_Y - tlTotalH;
    bySlot.tl.forEach((cat) => {
      positionHorizontalSubtree(cat, tlY, leftColInfo, -1);
      tlY += cat.subtreeH + LAYOUT.CATEGORY_GAP;
    });

    // 3. Top-Right (tr) — expands RIGHTWARD strictly above center midline
    const trTotalH = sumStackH(bySlot.tr);
    let trY = -TOP_BOTTOM_GAP_Y - trTotalH;
    bySlot.tr.forEach((cat) => {
      positionHorizontalSubtree(cat, trY, rightColInfo, +1);
      trY += cat.subtreeH + LAYOUT.CATEGORY_GAP;
    });

    // 4. Bottom-Left (bl) — expands LEFTWARD strictly below center midline
    sumStackH(bySlot.bl);
    let blY = TOP_BOTTOM_GAP_Y + 14;
    bySlot.bl.forEach((cat) => {
      positionHorizontalSubtree(cat, blY, leftColInfo, -1);
      blY += cat.subtreeH + LAYOUT.CATEGORY_GAP;
    });

    // 5. Bottom-Right (br) — expands RIGHTWARD strictly below center midline
    sumStackH(bySlot.br);
    let brY = TOP_BOTTOM_GAP_Y + 14;
    bySlot.br.forEach((cat) => {
      positionHorizontalSubtree(cat, brY, rightColInfo, +1);
      brY += cat.subtreeH + LAYOUT.CATEGORY_GAP;
    });

    return finalizeLayoutBounds(root);
  }

  function layoutLinearTree(root) {
    measureSubtree(root);
    const colInfo = computeHorizontalColX(LAYOUT.ROOT_W + LAYOUT.COL_GAP, +1);
    root.flowDir = 1;
    root.x = 0;

    let total = 0;
    root.children.forEach((ch, idx) => {
      total += ch.subtreeH + (idx > 0 ? LAYOUT.CATEGORY_GAP : 0);
    });
    let cy = 0;
    root.children.forEach((ch) => {
      positionHorizontalSubtree(ch, cy, colInfo, +1);
      cy += ch.subtreeH + LAYOUT.CATEGORY_GAP;
    });
    const first = root.children[0];
    const last = root.children[root.children.length - 1];
    root.y = (first.y + first.height / 2 + (last.y + last.height / 2)) / 2 - root.height / 2;

    return finalizeLayoutBounds(root);
  }

  function layoutTree(root) {
    return state.layoutMode === "linear" ? layoutLinearTree(root) : layoutStarTree(root);
  }

  /* ------------------------------------------------------------------------
     2. STATE & PERSISTENCE
     ------------------------------------------------------------------------ */

  function loadCrafted() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((id) => ALL_FINISHED_ANTIQUES.includes(id)));
    } catch {
      return new Set();
    }
  }

  function saveCrafted(set) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
    } catch {
      // Ignore private browsing quota errors
    }
  }

  const state = {
    crafted: loadCrafted(),
    scope: "antiques", // 'antiques' | 'shop'
    layoutMode: "star", // 'star' | 'linear'
    viewMode: "tree", // 'tree' | 'cards'
    compactTree: false,
    activeBranch: "all",
    activeHero: "", // hero name or ""
    cardsStatusFilter: "all",
    searchQuery: "",
    hmSelectedItems: [], // Item IDs selected in Hero Matcher
    hmTierFilter: "antiques", // 'antiques' | 'upgraded' | 'all'
    hmSearchQuery: "",
    hmShowIneligible: false,
    selectedUid: null,
    selectedItemId: null,
    highlightedNodeUids: new Set(),
    highlightedEdgeKeys: new Set(),
    camera: { x: 0, y: 0, scale: 0.78 },
    animFrame: null,
    searchResults: [],
    searchActiveIdx: -1,
  };

  let treeRoot = null;
  let ALL_NODES = [];
  let ALL_EDGES = [];
  let WORLD_W = 0;
  let WORLD_H = 0;

  const NODE_BY_UID = new Map();
  const NODES_BY_ITEM_ID = new Map();

  function computeTreeData() {
    treeRoot = buildTree(state.scope, state.compactTree);
    const laid = layoutTree(treeRoot);
    ALL_NODES = laid.nodes;
    ALL_EDGES = laid.edges;
    WORLD_W = laid.worldWidth;
    WORLD_H = laid.worldHeight;

    NODE_BY_UID.clear();
    NODES_BY_ITEM_ID.clear();
    ALL_NODES.forEach((n) => {
      NODE_BY_UID.set(n.uid, n);
      if (n.itemId) {
        if (!NODES_BY_ITEM_ID.has(n.itemId)) NODES_BY_ITEM_ID.set(n.itemId, []);
        NODES_BY_ITEM_ID.get(n.itemId).push(n);
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. DOM REFERENCES & HELPERS
     ------------------------------------------------------------------------ */

  const viewportEl = document.getElementById("viewport");
  const canvasGridEl = document.getElementById("canvasGrid");
  const stageEl = document.getElementById("stage");
  const edgesLayerEl = document.getElementById("edgesLayer");
  const nodesLayerEl = document.getElementById("nodesLayer");

  const viewTabTreeEl = document.getElementById("viewTabTree");
  const viewTabCardsEl = document.getElementById("viewTabCards");
  const viewTabHeroesEl = document.getElementById("viewTabHeroes");
  const scopeSwitcherEl = document.getElementById("scopeSwitcher");
  const branchPillsEl = document.getElementById("branchPills");
  const heroPickerWrapEl = document.getElementById("heroPickerWrap");
  const heroPickerBtnEl = document.getElementById("heroPickerBtn");
  const heroPickerDotEl = document.getElementById("heroPickerDot");
  const heroPickerLabelEl = document.getElementById("heroPickerLabel");
  const heroPickerClearEl = document.getElementById("heroPickerClear");
  const heroPickerMenuEl = document.getElementById("heroPickerMenu");
  const heroPickerSearchEl = document.getElementById("heroPickerSearch");
  const heroPickerListEl = document.getElementById("heroPickerList");

  const treeControlsGroupEl = document.getElementById("treeControlsGroup");
  const cardsControlsGroupEl = document.getElementById("cardsControlsGroup");
  const layoutModeToggleEl = document.getElementById("layoutModeToggle");
  const layoutModeLabelEl = document.getElementById("layoutModeLabel");
  const treeCompactToggleEl = document.getElementById("treeCompactToggle");
  const treeCompactLabelEl = document.getElementById("treeCompactLabel");
  const cardsStatusFilterEl = document.getElementById("cardsStatusFilter");
  const cardsViewEl = document.getElementById("cardsView");
  const cardsContainerEl = document.getElementById("cardsContainer");

  const heroesViewEl = document.getElementById("heroesView");
  const hmItemSearchEl = document.getElementById("hmItemSearch");
  const hmTierTabsEl = document.getElementById("hmTierTabs");
  const hmItemListEl = document.getElementById("hmItemList");
  const hmSelectedBarEl = document.getElementById("hmSelectedBar");
  const hmResultsBodyEl = document.getElementById("hmResultsBody");

  const helpHintEl = document.getElementById("helpHint");
  const helpHintCloseEl = document.getElementById("helpHintClose");
  const hoverTooltipEl = document.getElementById("hoverTooltip");

  const searchInputEl = document.getElementById("searchInput");
  const searchDropdownEl = document.getElementById("searchDropdown");
  const searchKbdEl = document.getElementById("searchKbd");
  const searchClearEl = document.getElementById("searchClear");

  const achievementBtnEl = document.getElementById("achievementBtn");
  const achCountEl = document.getElementById("achCount");
  const achBarFillEl = document.getElementById("achBarFill");
  const achPopoverEl = document.getElementById("achPopover");
  const achPopCloseEl = document.getElementById("achPopClose");
  const achPopSubtitleEl = document.getElementById("achPopSubtitle");
  const achCraftedTotalEl = document.getElementById("achCraftedTotal");
  const achRemainingEl = document.getElementById("achRemaining");
  const achPopListEl = document.getElementById("achPopList");
  const clearCraftedBtnEl = document.getElementById("clearCraftedBtn");

  const lineageBannerEl = document.getElementById("lineageBanner");
  const lineageBannerTextEl = document.getElementById("lineageBannerText");
  const lineageHeroesBtnEl = document.getElementById("lineageHeroesBtn");
  const lineageClearBtnEl = document.getElementById("lineageClearBtn");

  const minimapPanelEl = document.getElementById("minimapPanel");
  const minimapToggleEl = document.getElementById("minimapToggle");
  const minimapBodyEl = document.getElementById("minimapBody");
  const minimapCanvasEl = document.getElementById("minimapCanvas");
  const minimapViewportEl = document.getElementById("minimapViewport");

  const zoomInBtnEl = document.getElementById("zoomInBtn");
  const zoomOutBtnEl = document.getElementById("zoomOutBtn");
  const zoomReadoutEl = document.getElementById("zoomReadout");
  const fitViewBtnEl = document.getElementById("fitViewBtn");
  const resetViewBtnEl = document.getElementById("resetViewBtn");

  const inspectorEl = document.getElementById("inspector");
  const inspectorInnerEl = document.getElementById("inspectorInner");

  const nodeElMap = new Map();
  const edgeElMap = new Map();

  function formatGold(amount) {
    if (!amount && amount !== 0) return "";
    return `${Number(amount).toLocaleString("en-US")}g`;
  }

  function makeMonogram(name) {
    const clean = (name || "").replace(/[^a-zA-Z0-9\s-]/g, "").trim();
    const parts = clean.split(/[\s-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase() || "IT";
  }

  function createIconEl(itemId, sizeClass = "") {
    const item = ITEMS[itemId] || { name: itemId, tier: "base" };
    const tier = item.tier || "base";
    const box = document.createElement("div");
    box.className = `item-icon-box ${sizeClass} tier-${tier}`.trim();

    const img = document.createElement("img");
    img.className = "item-icon-img";
    img.src = `assets/icons/${itemId}.png`;
    img.alt = item.name;
    img.loading = "lazy";
    img.decoding = "async";
    img.draggable = false;

    img.onerror = () => {
      img.remove();
      const mono = document.createElement("span");
      mono.className = `item-monogram mono-${tier}`;
      mono.textContent = makeMonogram(item.name);
      mono.setAttribute("aria-label", item.name);
      box.appendChild(mono);
    };

    box.appendChild(img);
    return box;
  }

  function edgeKey(fromUid, toUid) {
    return `${fromUid}->${toUid}`;
  }

  function tierDisplayLabel(tier) {
    if (tier === "antique") return "Antique";
    if (tier === "intermediate") return "Intermediate";
    if (tier === "upgraded") return "Shop Upgrade";
    if (tier === "recipe") return "Crafting Scroll";
    return "Base Component";
  }

  function groupDisplayName(item) {
    if (item.category) {
      const cat = CATEGORIES.find((c) => c.id === item.category);
      if (cat) return cat.name;
    }
    const sg = SHOP_GROUPS.find((g) => g.id === item.shopGroup);
    if (sg) return sg.name;
    const fallbacks = {
      misc: "Miscellaneous",
      attributes: "Attributes",
      weapons_armor: "Equipment",
      secretshop: "Secret Shop",
    };
    return fallbacks[item.shopGroup] || "Shop Item";
  }

  function getSpecPreviewLine(itemId) {
    const item = ITEMS[itemId];
    if (!item) return "";
    const parts = [];
    if (item.stats && item.stats.length > 0) parts.push(...item.stats.slice(0, 2));
    if (item.effects && item.effects.length > 0 && parts.length < 2) {
      parts.push(item.effects[0].name);
    }
    return parts.join(" · ");
  }

  function itemAvailableForHero(itemId, heroName) {
    if (!heroName) return true;
    const item = ITEMS[itemId];
    if (!item || !item.heroes || item.heroes.length === 0) return true;
    return item.heroes.includes(heroName);
  }

  /* ------------------------------------------------------------------------
     4. SUB-BAR DYNAMIC PILLS & HERO FILTER
     ------------------------------------------------------------------------ */

  const HERO_BY_NAME = new Map(HEROES.map((h) => [h.name, h]));
  const HERO_ANTIQUE_COUNTS = new Map(
    HEROES.map((h) => [
      h.name,
      ALL_FINISHED_ANTIQUES.filter((id) => itemAvailableForHero(id, h.name)).length,
    ])
  );

  function createHeroPortraitEl(heroObj, sizeClass = "") {
    const h = typeof heroObj === "string" ? HERO_BY_NAME.get(heroObj) : heroObj;
    const name = h ? h.name : String(heroObj || "");
    const attr = h && h.attr ? h.attr : "all";
    const box = document.createElement("div");
    box.className = `hero-portrait-box ${sizeClass} attr-${attr}`.trim();
    box.title = name;

    if (h && h.icon) {
      const img = document.createElement("img");
      img.className = "hero-portrait-img";
      img.src = h.icon;
      img.alt = name;
      img.loading = "lazy";
      img.decoding = "async";
      img.draggable = false;
      img.onerror = () => {
        img.remove();
        const mono = document.createElement("span");
        mono.className = "hero-portrait-mono";
        mono.textContent = makeMonogram(name);
        box.appendChild(mono);
      };
      box.appendChild(img);
    } else {
      const mono = document.createElement("span");
      mono.className = "hero-portrait-mono";
      mono.textContent = makeMonogram(name);
      box.appendChild(mono);
    }
    return box;
  }

  function renderHeroPickerList(filterText = "") {
    const q = filterText.trim().toLowerCase();
    heroPickerListEl.innerHTML = "";
    const frag = document.createDocumentFragment();

    if (!q) {
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = `hero-opt ${state.activeHero === "" ? "selected" : ""}`;
      allBtn.setAttribute("role", "option");
      allBtn.innerHTML = `
        <span class="hero-attr-dot"></span>
        <span class="hero-opt-name">All ${HEROES.length} Heroes</span>
        <span class="hero-opt-count">26</span>
        ${state.activeHero === "" ? '<span class="hero-opt-check">✓</span>' : ""}
      `;
      allBtn.addEventListener("click", () => {
        setHeroFilter("");
        closeHeroPicker();
      });
      frag.appendChild(allBtn);

      const div = document.createElement("div");
      div.className = "hero-picker-divider";
      frag.appendChild(div);
    }

    const filtered = HEROES.filter((h) => !q || h.name.toLowerCase().includes(q) || (h.attr || "").includes(q));
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "hero-picker-empty";
      empty.textContent = "No matching heroes.";
      frag.appendChild(empty);
    } else {
      filtered.forEach((h) => {
        const isSel = state.activeHero === h.name;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `hero-opt ${isSel ? "selected" : ""}`;
        btn.setAttribute("role", "option");
        const count = HERO_ANTIQUE_COUNTS.get(h.name) || 0;
        btn.appendChild(createHeroPortraitEl(h, "xs"));
        const nameEl = document.createElement("span");
        nameEl.className = "hero-opt-name";
        nameEl.textContent = h.name;
        btn.appendChild(nameEl);
        const cntEl = document.createElement("span");
        cntEl.className = "hero-opt-count";
        cntEl.textContent = `${count} ant.`;
        btn.appendChild(cntEl);
        if (isSel) {
          const chk = document.createElement("span");
          chk.className = "hero-opt-check";
          chk.textContent = "✓";
          btn.appendChild(chk);
        }
        btn.addEventListener("click", () => {
          setHeroFilter(h.name);
          closeHeroPicker();
        });
        frag.appendChild(btn);
      });
    }

    heroPickerListEl.appendChild(frag);
  }

  function openHeroPicker() {
    heroPickerMenuEl.hidden = false;
    heroPickerBtnEl.setAttribute("aria-expanded", "true");
    heroPickerSearchEl.value = "";
    renderHeroPickerList("");
    setTimeout(() => heroPickerSearchEl.focus(), 0);
  }

  function closeHeroPicker() {
    heroPickerMenuEl.hidden = true;
    heroPickerBtnEl.setAttribute("aria-expanded", "false");
  }

  function syncHeroPickerButton() {
    const hero = HERO_BY_NAME.get(state.activeHero);
    heroPickerLabelEl.textContent = hero ? hero.name : `All ${HEROES.length} Heroes`;
    heroPickerBtnEl.classList.toggle("hero-active", Boolean(hero));
    heroPickerClearEl.hidden = !hero;
    heroPickerDotEl.className = `hero-attr-dot ${hero ? `attr-${hero.attr || "all"}` : ""}`.trim();
  }

  function populateHeroFilter() {
    syncHeroPickerButton();
    renderHeroPickerList("");
  }

  function renderBranchPills() {
    branchPillsEl.innerHTML = "";
    const isShop = state.scope === "shop";
    const groups = isShop ? SHOP_GROUPS : CATEGORIES;
    const totalCount = isShop ? TOTAL_SHOP_CRAFTABLES : ALL_FINISHED_ANTIQUES.length;

    const makePill = (id, label, count, dotColor) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `branch-pill ${state.activeBranch === id ? "active" : ""}`;
      btn.dataset.branch = id;
      btn.innerHTML = `<span class="pill-dot" style="background:${dotColor}"></span>${label} <span class="pill-count">${count}</span>`;
      return btn;
    };

    const frag = document.createDocumentFragment();
    frag.appendChild(makePill("all", "All", totalCount, "#e2e8f0"));
    groups.forEach((grp) => {
      const count = isShop ? SHOP_GROUP_ITEMS[grp.id].length : CATEGORY_ANTIQUES[grp.id].length;
      frag.appendChild(makePill(grp.id, grp.name, count, grp.accent));
    });
    branchPillsEl.appendChild(frag);
  }

  /* ------------------------------------------------------------------------
     5. RENDERING THE UNIFIED TREE CANVAS
     ------------------------------------------------------------------------ */

  function renderTree() {
    nodeElMap.clear();
    edgeElMap.clear();

    stageEl.style.width = `${WORLD_W}px`;
    stageEl.style.height = `${WORLD_H}px`;

    edgesLayerEl.setAttribute("width", String(WORLD_W));
    edgesLayerEl.setAttribute("height", String(WORLD_H));
    edgesLayerEl.setAttribute("viewBox", `0 0 ${WORLD_W} ${WORLD_H}`);

    const svgNS = "http://www.w3.org/2000/svg";
    const edgeFrag = document.createDocumentFragment();

    ALL_EDGES.forEach(({ from, to }) => {
      let dStr = "";

      if (state.layoutMode === "star" && from.kind === "root") {
        // 5-Point Star Rays radiating cleanly from Center Hub
        const slot = to.starSlot || "br";
        if (slot === "bm") {
          const x1 = from.x + from.width / 2;
          const y1 = from.y + from.height;
          const x2 = to.x + to.width / 2;
          const y2 = to.y;
          const midY = (y1 + y2) / 2;
          dStr = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
        } else {
          const isLeft = slot === "tl" || slot === "bl";
          const isTop = slot === "tl" || slot === "tr";
          const x1 = isLeft ? from.x : from.x + from.width;
          const y1 = from.y + from.height * (isTop ? 0.3 : 0.7);
          const x2 = isLeft ? to.x + to.width : to.x;
          const y2 = to.y + to.height / 2;
          const dx = Math.abs(x2 - x1);
          const bend = Math.max(40, dx * 0.52);
          const cx1 = isLeft ? x1 - bend : x1 + bend;
          const cx2 = isLeft ? x2 + bend : x2 - bend;
          dStr = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
        }
      } else if (to.flowDir === 0) {
        // Bottom-Middle vertical indented tree spine (clean rounded L-connector)
        if (from.kind === "category") {
          const startX = from.x;
          const y1 = from.y + from.height / 2;
          const x2 = to.x;
          const y2 = to.y + to.height / 2;
          const railX = Math.min(from.x, to.x) - 20;
          const r = 10;
          dStr = `M ${startX} ${y1} H ${railX + r} Q ${railX} ${y1} ${railX} ${y1 + r} V ${y2 - r} Q ${railX} ${y2} ${railX + r} ${y2} H ${x2}`;
        } else {
          const railX = from.x + 14;
          const y1 = from.y + from.height;
          const x2 = to.x;
          const y2 = to.y + to.height / 2;
          const r = 8;
          dStr = `M ${railX} ${y1} V ${y2 - r} Q ${railX} ${y2} ${railX + r} ${y2} H ${x2}`;
        }
      } else {
        // Horizontal Left-wing (flowDir = -1) or Right-wing (flowDir = +1)
        const dir = to.flowDir < 0 ? -1 : 1;
        const x1 = dir < 0 ? from.x : from.x + from.width;
        const y1 = from.y + from.height / 2;
        const x2 = dir < 0 ? to.x + to.width : to.x;
        const y2 = to.y + to.height / 2;
        const dx = Math.abs(x2 - x1);
        const bend = Math.max(24, dx * 0.52);
        const cx1 = dir < 0 ? x1 - bend : x1 + bend;
        const cx2 = dir < 0 ? x2 + bend : x2 - bend;
        dStr = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
      }

      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", dStr);

      const classes = ["tree-edge"];
      if (from.kind === "root") classes.push("edge-root");
      if (to.categoryId) classes.push(`edge-cat-${to.categoryId}`);
      if (to.choiceGroup) classes.push("edge-or");
      if (to.tier === "intermediate" || from.tier === "intermediate") {
        classes.push("edge-intermediate");
      }
      path.setAttribute("class", classes.join(" "));
      path.dataset.from = from.uid;
      path.dataset.to = to.uid;

      edgeElMap.set(edgeKey(from.uid, to.uid), path);
      edgeFrag.appendChild(path);
    });

    edgesLayerEl.innerHTML = "";
    edgesLayerEl.appendChild(edgeFrag);

    const nodeFrag = document.createDocumentFragment();

    ALL_NODES.forEach((node) => {
      const el = document.createElement("div");
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
      el.style.width = `${node.width}px`;
      el.style.height = `${node.height}px`;
      el.dataset.uid = node.uid;

      if (node.kind === "root") {
        el.className = "tree-node node-root";
        el.innerHTML = `
          <div class="node-root-eyebrow">${node.eyebrow}</div>
          <div class="node-root-title">${node.label}</div>
          <div class="node-root-meta">${node.meta}</div>
        `;
      } else if (node.kind === "category") {
        el.className = `tree-node node-category cat-${node.categoryId}`;
        el.style.borderColor = `${node.category.accent}66`;
        el.innerHTML = `
          <div class="node-category-bar" style="background:${node.category.accent}"></div>
          <div class="node-body">
            <div class="node-category-title">${node.category.name}</div>
            <div class="node-category-sub">${node.category.subtitle}</div>
          </div>
        `;
      } else {
        const item = ITEMS[node.itemId];
        const isPrimary = Boolean(node.isPrimaryCard);
        const isQualifying = Boolean(item.countsForAchievement) && isPrimary;
        const isAntiqueRef = Boolean(node.isAntiqueIngredient);
        const tierClass = isAntiqueRef ? "node-antique-ref" : `node-${item.tier}`;

        el.className = `tree-node node-item ${tierClass}`;
        el.dataset.itemId = node.itemId;
        if (isQualifying && state.crafted.has(node.itemId)) {
          el.classList.add("crafted");
        }

        el.appendChild(createIconEl(node.itemId, isPrimary ? "antique-sz" : ""));

        const body = document.createElement("div");
        body.className = "node-body";

        const nameRow = document.createElement("div");
        nameRow.className = "node-name-row";

        if (node.qty && node.qty > 1) {
          const qtyTag = document.createElement("span");
          qtyTag.className = "tag-qty";
          qtyTag.textContent = `${node.qty}×`;
          nameRow.appendChild(qtyTag);
        }

        const nameSpan = document.createElement("span");
        nameSpan.className = "node-name";
        nameSpan.textContent = item.name;
        nameSpan.title = item.name;
        nameRow.appendChild(nameSpan);

        if (item.isNew && isPrimary) {
          const newTag = document.createElement("span");
          newTag.className = "tag-new";
          newTag.textContent = "NEW";
          nameRow.appendChild(newTag);
        }

        const subRow = document.createElement("div");
        subRow.className = "node-sub-row";

        const goldSpan = document.createElement("span");
        goldSpan.className = "node-gold";
        if (item.tier === "recipe") {
          goldSpan.textContent = formatGold(node.recipeCost);
        } else if (node.qty && node.qty > 1) {
          goldSpan.textContent = `${formatGold(item.gold * node.qty)} (${formatGold(item.gold)} ea)`;
        } else {
          goldSpan.textContent = formatGold(item.gold);
        }
        subRow.appendChild(goldSpan);

        if (node.choiceGroup) {
          const orTag = document.createElement("span");
          orTag.className = "tag-or";
          orTag.textContent = "OR";
          orTag.title = "Alternative choice component";
          subRow.appendChild(orTag);
        } else if (item.tier === "intermediate" && !isPrimary) {
          const intTag = document.createElement("span");
          intTag.className = "tag-tier-micro is-int";
          intTag.textContent = "INT";
          subRow.appendChild(intTag);
        } else if (isAntiqueRef) {
          const refTag = document.createElement("span");
          refTag.className = "tag-tier-micro is-ref";
          refTag.textContent = "ANTIQUE";
          subRow.appendChild(refTag);
        } else if (item.variants && item.variants.length > 1 && isPrimary && item.id === "trident") {
          const altTag = document.createElement("span");
          altTag.className = "tag-or";
          altTag.textContent = "4 ROUTES";
          altTag.title = "Supports 4 crafting combinations (Kaya/Sange/Yasha or any duo + 3rd)";
          subRow.appendChild(altTag);
        }

        const usedCount = (USED_IN[node.itemId] || []).length;
        if (!isPrimary && item.tier !== "recipe" && usedCount > 1 && !node.choiceGroup) {
          const sharedTag = document.createElement("span");
          sharedTag.className = "tag-shared";
          sharedTag.textContent = `×${usedCount}`;
          sharedTag.title = `Used in ${usedCount} Midway of Madness recipes`;
          subRow.appendChild(sharedTag);
        }

        body.appendChild(nameRow);
        body.appendChild(subRow);

        if (isPrimary) {
          const preview = getSpecPreviewLine(node.itemId);
          if (preview) {
            const specLine = document.createElement("div");
            specLine.className = "node-spec-preview";
            specLine.textContent = preview;
            body.appendChild(specLine);
          }
        }

        el.appendChild(body);

        if (isQualifying) {
          const checkBtn = document.createElement("button");
          checkBtn.type = "button";
          checkBtn.className = "crafted-dot-btn";
          checkBtn.title = "Toggle Crafted for 22-Antique Achievement";
          checkBtn.setAttribute("aria-label", `Toggle crafted status for ${item.name}`);
          checkBtn.innerHTML = `<svg viewBox="0 0 14 14" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 7.2L5.5 10.2L11.5 3.8"/></svg>`;
          checkBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            toggleCrafted(node.itemId);
          });
          el.appendChild(checkBtn);
        }
      }

      nodeElMap.set(node.uid, el);
      nodeFrag.appendChild(el);
    });

    nodesLayerEl.innerHTML = "";
    nodesLayerEl.appendChild(nodeFrag);
  }

  /* ------------------------------------------------------------------------
     6. CAMERA, PAN, ZOOM & SMOOTH ANIMATIONS
     ------------------------------------------------------------------------ */

  const MIN_SCALE = 0.14;
  const MAX_SCALE = 2.25;

  function clampScale(s) {
    return Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
  }

  function getVisibleCanvasRect() {
    const rect = viewportEl.getBoundingClientRect();
    const drawerOpen = document.body.classList.contains("inspector-open") && window.innerWidth > 960;
    const rightInset = drawerOpen
      ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--inspector-w")) || 424
      : 0;
    return {
      width: Math.max(260, rect.width - rightInset),
      height: Math.max(220, rect.height),
      fullWidth: rect.width,
      fullHeight: rect.height,
    };
  }

  function applyCamera() {
    const { x, y, scale } = state.camera;
    stageEl.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;

    const gridSize = Math.max(12, Math.min(56, 28 * scale));
    canvasGridEl.style.backgroundSize = `${gridSize}px ${gridSize}px`;
    canvasGridEl.style.backgroundPosition = `${x % gridSize}px ${y % gridSize}px`;

    zoomReadoutEl.textContent = `${Math.round(scale * 100)}%`;
    updateMinimapViewport();
  }

  function stopCameraAnimation() {
    if (state.animFrame) {
      cancelAnimationFrame(state.animFrame);
      state.animFrame = null;
    }
  }

  function animateCameraTo(targetX, targetY, targetScale, durationMs = 460) {
    stopCameraAnimation();
    const startX = state.camera.x;
    const startY = state.camera.y;
    const startScale = state.camera.scale;
    const clampedScale = clampScale(targetScale);

    if (durationMs <= 0) {
      state.camera.x = targetX;
      state.camera.y = targetY;
      state.camera.scale = clampedScale;
      applyCamera();
      return;
    }

    const startTime = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const ease = 1 - Math.pow(1 - t, 3);
      state.camera.x = startX + (targetX - startX) * ease;
      state.camera.y = startY + (targetY - startY) * ease;
      state.camera.scale = startScale + (clampedScale - startScale) * ease;
      applyCamera();
      if (t < 1) state.animFrame = requestAnimationFrame(step);
      else state.animFrame = null;
    };
    state.animFrame = requestAnimationFrame(step);
  }

  function zoomAtClientPoint(clientX, clientY, factor, animate = false) {
    const rect = viewportEl.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const nextScale = clampScale(state.camera.scale * factor);
    const ratio = nextScale / state.camera.scale;
    const nextX = px - (px - state.camera.x) * ratio;
    const nextY = py - (py - state.camera.y) * ratio;

    if (animate) {
      animateCameraTo(nextX, nextY, nextScale, 240);
    } else {
      stopCameraAnimation();
      state.camera.x = nextX;
      state.camera.y = nextY;
      state.camera.scale = nextScale;
      applyCamera();
    }
  }

  function fitBounds(minX, minY, maxX, maxY, padding = 58, maxFitScale = 1.05, durationMs = 460) {
    const vis = getVisibleCanvasRect();
    const bw = Math.max(100, maxX - minX);
    const bh = Math.max(100, maxY - minY);
    const availW = Math.max(180, vis.width - padding * 2);
    const availH = Math.max(160, vis.height - padding * 2);
    const scale = clampScale(Math.min(availW / bw, availH / bh, maxFitScale));

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    animateCameraTo(vis.width / 2 - cx * scale, vis.height / 2 - cy * scale, scale, durationMs);
  }

  function fitEntireTree(durationMs = 460) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    ALL_NODES.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    });
    fitBounds(minX, minY, maxX, maxY, 44, 0.95, durationMs);
  }

  function focusReadableStart(durationMs = 0) {
    if (state.compactTree && state.scope === "antiques") {
      fitEntireTree(durationMs);
      return;
    }
    const vis = getVisibleCanvasRect();
    if (state.layoutMode === "star") {
      // Center directly on the golden Star Hub so all 5 radiating star wings (TL, TR, BL, BR, BM) are clearly visible!
      const targetScale = clampScale(Math.min(0.68, Math.max(0.52, vis.width / 2250)));
      const hubCx = treeRoot.x + treeRoot.width / 2;
      const hubCy = treeRoot.y + treeRoot.height / 2;
      animateCameraTo(vis.width / 2 - hubCx * targetScale, vis.height / 2 - hubCy * targetScale, targetScale, durationMs);
      return;
    }
    const firstCat = treeRoot.children[0];
    const targetScale = clampScale(Math.min(0.82, Math.max(0.68, vis.width / 1720)));
    if (firstCat && firstCat.children.length > 0) {
      const targetX = 36 - treeRoot.x * targetScale;
      const targetY = 58 - Math.max(0, firstCat.children[0].y - 36) * targetScale;
      animateCameraTo(targetX, targetY, targetScale, durationMs);
    } else {
      fitEntireTree(durationMs);
    }
  }

  function focusBranch(branchId, durationMs = 500) {
    state.activeBranch = branchId;
    document.querySelectorAll(".branch-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.branch === branchId);
    });

    if (state.viewMode === "heroes") {
      setViewMode("tree");
    }

    if (state.viewMode === "cards") {
      renderCardsView();
      cardsViewEl.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (branchId === "all") {
      focusReadableStart(durationMs);
      return;
    }

    const branchNodes = ALL_NODES.filter((n) => n.categoryId === branchId);
    if (branchNodes.length === 0) return;

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    branchNodes.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    });

    const vis = getVisibleCanvasRect();
    const fitScale = Math.min(
      (vis.width - 110) / Math.max(100, maxX - minX),
      (vis.height - 110) / Math.max(100, maxY - minY)
    );
    if (fitScale < 0.56) {
      const readableScale = 0.72;
      animateCameraTo(48 - minX * readableScale, 52 - minY * readableScale, readableScale, durationMs);
    } else {
      fitBounds(minX, minY, maxX, maxY, 56, 1.0, durationMs);
    }
  }

  function focusNode(node, desiredScale = null, durationMs = 480) {
    const vis = getVisibleCanvasRect();
    const scale = clampScale(desiredScale !== null ? desiredScale : Math.max(state.camera.scale, 0.88));
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    animateCameraTo(vis.width / 2 - cx * scale, vis.height / 2 - cy * scale, scale, durationMs);
  }

  /* ------------------------------------------------------------------------
     7. LINEAGE HIGHLIGHTING, HERO POOL DIMMING & SELECTION
     ------------------------------------------------------------------------ */

  function collectLineageForNode(startNode, nodeSet, edgeSet) {
    nodeSet.add(startNode.uid);
    let cur = startNode;
    while (cur.parent) {
      nodeSet.add(cur.parent.uid);
      edgeSet.add(edgeKey(cur.parent.uid, cur.uid));
      cur = cur.parent;
    }
    const walkDown = (n) => {
      (n.children || []).forEach((ch) => {
        nodeSet.add(ch.uid);
        edgeSet.add(edgeKey(n.uid, ch.uid));
        walkDown(ch);
      });
    };
    walkDown(startNode);
  }

  function isNodeExcludedByHero(node, heroName) {
    if (!heroName || !node || node.kind !== "item") return false;
    let primary = node;
    while (primary && primary.depth > 2) primary = primary.parent;
    const primaryOk = primary && primary.itemId ? itemAvailableForHero(primary.itemId, heroName) : true;
    if (node.itemId === "recipe") return !primaryOk;
    const itemOk = itemAvailableForHero(node.itemId, heroName);
    return !itemOk || !primaryOk;
  }

  function applyHighlightState() {
    const hasSelection = state.highlightedNodeUids.size > 0;
    const activeHero = state.activeHero;

    nodeElMap.forEach((el, id) => {
      const node = NODE_BY_UID.get(id);
      const isLit = state.highlightedNodeUids.has(id);
      const isSelected = id === state.selectedUid;
      el.classList.toggle("dimmed", hasSelection && !isLit);
      el.classList.toggle("lineage", hasSelection && isLit);
      el.classList.toggle("selected", isSelected);

      const heroExcluded = isNodeExcludedByHero(node, activeHero);
      el.classList.toggle("hero-excluded", !hasSelection && heroExcluded);
    });

    edgeElMap.forEach((path, key) => {
      const isLit = state.highlightedEdgeKeys.has(key);
      path.classList.toggle("edge-dim", hasSelection && !isLit);
      path.classList.toggle("edge-highlight", hasSelection && isLit);

      let heroDim = false;
      if (activeHero && !hasSelection) {
        const toNode = NODE_BY_UID.get(path.dataset.to);
        heroDim = isNodeExcludedByHero(toNode, activeHero);
      }
      path.classList.toggle("edge-hero-dim", heroDim);
    });

    if (hasSelection && state.selectedUid) {
      const n = NODE_BY_UID.get(state.selectedUid);
      let label = n ? n.label : "";
      let heroCount = 0;
      if (n && n.itemId) {
        const item = ITEMS[n.itemId];
        const occ = (NODES_BY_ITEM_ID.get(n.itemId) || []).length;
        heroCount = (item.heroes || []).length;
        label =
          occ > 1 && n.itemId !== "recipe"
            ? `${item.name} — showing all ${occ} crafting paths`
            : `${item.name} — crafting lineage`;
      }
      lineageBannerTextEl.textContent = label;
      if (heroCount > 0 && n && n.itemId) {
        lineageHeroesBtnEl.textContent = `${heroCount} / ${HEROES.length} Heroes →`;
        lineageHeroesBtnEl.dataset.itemId = n.itemId;
        lineageHeroesBtnEl.hidden = false;
      } else {
        lineageHeroesBtnEl.hidden = true;
      }
      lineageBannerEl.hidden = false;
    } else if (activeHero) {
      const count = ALL_FINISHED_ANTIQUES.filter((id) => itemAvailableForHero(id, activeHero)).length;
      lineageBannerTextEl.textContent = `Hero Pool: ${activeHero} (${count} / 26 Antiques rollable)`;
      lineageHeroesBtnEl.hidden = true;
      lineageBannerEl.hidden = false;
    } else {
      lineageHeroesBtnEl.hidden = true;
      lineageBannerEl.hidden = true;
    }

    renderMinimap();
  }

  function clearSelection(closeDrawer = true) {
    state.selectedUid = null;
    state.selectedItemId = null;
    state.highlightedNodeUids.clear();
    state.highlightedEdgeKeys.clear();
    applyHighlightState();
    if (closeDrawer) closeInspector();
  }

  function selectNode(node, { pan = false, openDrawer = true, scale = null } = {}) {
    if (!node) return;

    if (node.kind === "root") {
      clearSelection(true);
      fitEntireTree(480);
      return;
    }
    if (node.kind === "category") {
      clearSelection(true);
      focusBranch(node.categoryId, 500);
      return;
    }

    state.selectedUid = node.uid;
    state.selectedItemId = node.itemId;
    state.highlightedNodeUids.clear();
    state.highlightedEdgeKeys.clear();

    if (node.itemId && node.itemId !== "recipe") {
      const occs = NODES_BY_ITEM_ID.get(node.itemId) || [node];
      occs.forEach((occ) => collectLineageForNode(occ, state.highlightedNodeUids, state.highlightedEdgeKeys));
    } else {
      collectLineageForNode(node, state.highlightedNodeUids, state.highlightedEdgeKeys);
    }

    applyHighlightState();
    if (openDrawer) openInspector(node);
    if (pan) focusNode(node, scale, 480);
  }

  function selectItemById(itemId, { pan = true, scale = 0.94, allowScopeSwitch = true } = {}) {
    if (!ITEMS[itemId]) return;

    if (state.viewMode === "heroes") {
      openHeroMatcherForItem(itemId, true);
      return;
    }

    if (state.viewMode === "cards") {
      const existing = (NODES_BY_ITEM_ID.get(itemId) || [])[0];
      const target = existing || { uid: `virtual_${itemId}`, itemId, depth: 2 };
      state.selectedUid = target.uid;
      state.selectedItemId = itemId;
      openInspector(target);
      return;
    }

    // If not in current tree (e.g., Arcane Boots searched while in Antiques Tree, or hidden in Compact mode)
    if (!NODES_BY_ITEM_ID.has(itemId)) {
      if (state.compactTree) {
        setCompactTree(false, false);
      }
      if (!NODES_BY_ITEM_ID.has(itemId) && allowScopeSwitch && state.scope !== "shop") {
        setScope("shop", false);
      }
    }

    const list = NODES_BY_ITEM_ID.get(itemId);
    if (!list || list.length === 0) {
      // Base item with no active recipe in current tree -> still open full Inspector!
      openInspector({ uid: `virtual_${itemId}`, itemId, depth: 2 });
      return;
    }

    const primary = list.find((n) => n.isPrimaryCard) || list[0];
    selectNode(primary, { pan, openDrawer: true, scale });
  }

  /* ------------------------------------------------------------------------
     8. RIGHT-SIDE SLIDE-OVER INSPECTOR DRAWER
     ------------------------------------------------------------------------ */

  function openInspector(node) {
    const item = ITEMS[node.itemId];
    if (!item) return;

    document.body.classList.add("inspector-open");
    inspectorEl.setAttribute("aria-hidden", "false");
    inspectorInnerEl.innerHTML = "";

    // Header
    const head = document.createElement("div");
    head.className = "insp-head";

    const hero = document.createElement("div");
    hero.className = "insp-hero";
    hero.appendChild(createIconEl(item.id, "lg"));

    const titleWrap = document.createElement("div");
    titleWrap.className = "insp-title-wrap";

    const h2 = document.createElement("h2");
    h2.className = "insp-title";
    h2.textContent = item.name;
    titleWrap.appendChild(h2);

    const badges = document.createElement("div");
    badges.className = "insp-badges";

    const tierBadge = document.createElement("span");
    tierBadge.className = `tier-badge ${item.tier}`;
    tierBadge.textContent = tierDisplayLabel(item.tier);
    badges.appendChild(tierBadge);

    if (item.isNew) {
      const nb = document.createElement("span");
      nb.className = "tag-new";
      nb.textContent = "NEW";
      badges.appendChild(nb);
    }

    const catBadge = document.createElement("span");
    catBadge.className = "cat-badge";
    catBadge.textContent = groupDisplayName(item);
    badges.appendChild(catBadge);

    titleWrap.appendChild(badges);
    hero.appendChild(titleWrap);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "insp-close";
    closeBtn.setAttribute("aria-label", "Close inspector");
    closeBtn.innerHTML = "&times;";
    closeBtn.addEventListener("click", () => closeInspector());

    head.appendChild(hero);
    head.appendChild(closeBtn);
    inspectorInnerEl.appendChild(head);

    // Metrics (Total Gold & Recipe Cost)
    const metrics = document.createElement("div");
    metrics.className = "insp-metrics";

    const totalGoldVal = item.tier === "recipe" ? formatGold(node.recipeCost) : formatGold(item.gold);
    const recipeVal =
      item.tier === "recipe"
        ? "Scroll Only"
        : item.recipeCost && item.recipeCost > 0
          ? formatGold(item.recipeCost)
          : item.components && item.components.length > 0
            ? "No Recipe Scroll"
            : "Base Shop Item";

    metrics.innerHTML = `
      <div class="metric-card">
        <div class="metric-label">Total Gold</div>
        <div class="metric-value">${totalGoldVal}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Recipe Cost</div>
        <div class="metric-value ${item.recipeCost ? "" : "muted"}">${recipeVal}</div>
      </div>
    `;
    inspectorInnerEl.appendChild(metrics);

    // Cooldown & Mana Cost pills
    if (item.cooldown || item.manaCost) {
      const cdMana = document.createElement("div");
      cdMana.className = "insp-cd-mana";
      if (item.cooldown) {
        cdMana.innerHTML += `<span class="cd-pill" title="Cooldown">⏱ ${item.cooldown}s CD</span>`;
      }
      if (item.manaCost) {
        cdMana.innerHTML += `<span class="mana-pill" title="Mana Cost">💧 ${item.manaCost} Mana</span>`;
      }
      inspectorInnerEl.appendChild(cdMana);
    }

    // Mark as Crafted CTA for the 26 Qualifying Antiques
    if (item.countsForAchievement) {
      const isCrafted = state.crafted.has(item.id);
      const toggleCard = document.createElement("div");
      toggleCard.className = `crafted-toggle-card ${isCrafted ? "is-crafted" : ""}`;

      const info = document.createElement("div");
      info.className = "crafted-toggle-info";
      info.innerHTML = `
        <strong>${isCrafted ? "Crafted ✓" : "22-Antique Achievement"}</strong>
        <span>${isCrafted ? "Counted toward your achievement goal" : "Counts as 1 of 26 qualifying Antiques"}</span>
      `;

      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "crafted-switch-btn";
      switchBtn.textContent = isCrafted ? "Crafted ✓" : "Mark as Crafted";
      switchBtn.addEventListener("click", () => toggleCrafted(item.id));

      toggleCard.appendChild(info);
      toggleCard.appendChild(switchBtn);
      inspectorInnerEl.appendChild(toggleCard);
    }

    if (item.note) {
      const noteEl = document.createElement("div");
      noteEl.className = "insp-note";
      noteEl.textContent = item.note;
      inspectorInnerEl.appendChild(noteEl);
    }

    // Item Specs (Datamined Stats + Abilities)
    if ((item.stats && item.stats.length > 0) || (item.effects && item.effects.length > 0)) {
      const specSec = document.createElement("div");
      specSec.className = "insp-section";

      const specTitle = document.createElement("div");
      specTitle.className = "insp-section-title";
      const labelParts = [];
      if (item.stats && item.stats.length) labelParts.push(`${item.stats.length} stats`);
      if (item.effects && item.effects.length) {
        labelParts.push(`${item.effects.length} ${item.effects.length === 1 ? "ability" : "abilities"}`);
      }
      specTitle.innerHTML = `<span>Item Specs</span><span>${labelParts.join(" • ")}</span>`;
      specSec.appendChild(specTitle);

      if (item.stats && item.stats.length > 0) {
        const statsGrid = document.createElement("div");
        statsGrid.className = "insp-stats-grid";
        item.stats.forEach((rawStat) => {
          const pill = document.createElement("span");
          pill.className = "insp-stat-pill";
          const m = rawStat.match(/^([+-]?\d+(?:\.\d+)?%?)\s+(.*)$/);
          if (m) {
            const num = document.createElement("span");
            num.className = "insp-stat-num";
            num.textContent = m[1];
            pill.appendChild(num);
            pill.appendChild(document.createTextNode(m[2]));
          } else {
            pill.textContent = rawStat;
          }
          statsGrid.appendChild(pill);
        });
        specSec.appendChild(statsGrid);
      }

      if (item.effects && item.effects.length > 0) {
        const effList = document.createElement("div");
        effList.className = "insp-effects-list";
        item.effects.forEach((eff) => {
          const card = document.createElement("div");
          card.className = `insp-effect-card type-${eff.type || "passive"}`;
          card.innerHTML = `
            <div class="insp-effect-head">
              <span class="insp-effect-name">${eff.name}</span>
              <span class="insp-effect-type">${eff.type || "passive"}</span>
            </div>
            <p class="insp-effect-desc"></p>
          `;
          card.querySelector(".insp-effect-desc").textContent = eff.desc;
          effList.appendChild(card);
        });
        specSec.appendChild(effList);
      }

      inspectorInnerEl.appendChild(specSec);
    }

    // Direct Components Section (clickable for deep recursive drill-down!)
    if (item.components && item.components.length > 0) {
      const sec = document.createElement("div");
      sec.className = "insp-section";

      const title = document.createElement("div");
      title.className = "insp-section-title";
      title.innerHTML = `<span>Direct Components</span><span>${item.components.length} slots</span>`;
      sec.appendChild(title);

      const seenGroups = new Set();
      const listEl = document.createElement("div");
      listEl.className = "insp-item-list";

      const makeCompRow = (comp) => {
        const compItem = ITEMS[comp.id];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "insp-item-btn";
        btn.appendChild(createIconEl(comp.id, "sm"));

        const info = document.createElement("div");
        info.className = "insp-item-info";
        const qtyPrefix = comp.qty && comp.qty > 1 ? `${comp.qty}× ` : "";
        const subHint =
          compItem.components && compItem.components.length > 0
            ? `${tierDisplayLabel(compItem.tier)} • Click to view sub-recipe`
            : tierDisplayLabel(compItem.tier);
        info.innerHTML = `
          <div class="insp-item-name">${qtyPrefix}${compItem.name}</div>
          <div class="insp-item-sub">${subHint}</div>
        `;
        btn.appendChild(info);

        const right = document.createElement("div");
        right.className = "insp-item-right";
        const price =
          comp.id === "recipe"
            ? formatGold(comp.recipeCost)
            : formatGold(compItem.gold * (comp.qty || 1));
        right.innerHTML = `<span class="insp-item-gold">${price}</span><span class="insp-arrow">→</span>`;
        btn.appendChild(right);

        btn.addEventListener("click", () => {
          if (comp.id === "recipe") return;
          // Drill down cleanly in Inspector (and pan if on active canvas)
          if (state.viewMode === "tree" && NODES_BY_ITEM_ID.has(comp.id)) {
            const matchingChild = (node.children || []).find((ch) => ch.itemId === comp.id);
            if (matchingChild && comp.id !== "vambrace") {
              selectNode(matchingChild, { pan: true, openDrawer: true, scale: 0.96 });
              return;
            }
          }
          selectItemById(comp.id, { pan: true, scale: 0.94, allowScopeSwitch: false });
        });
        return btn;
      };

      item.components.forEach((comp) => {
        if (comp.choiceGroup) {
          if (seenGroups.has(comp.choiceGroup)) return;
          seenGroups.add(comp.choiceGroup);
          const groupItems = item.components.filter((c) => c.choiceGroup === comp.choiceGroup);
          const box = document.createElement("div");
          box.className = "insp-choice-box";
          const lbl = document.createElement("div");
          lbl.className = "insp-choice-label";
          lbl.innerHTML = `<span class="tag-or">OR</span><span>${comp.choiceLabel || "Choose 1 option"}</span>`;
          box.appendChild(lbl);
          groupItems.forEach((gi) => box.appendChild(makeCompRow(gi)));
          listEl.appendChild(box);
        } else {
          listEl.appendChild(makeCompRow(comp));
        }
      });

      sec.appendChild(listEl);

      // Show all alternate crafting routes when > 1 variant exists (e.g., Trident's 4 routes)
      if (item.variants && item.variants.length > 1 && item.id === "trident") {
        const altWrap = document.createElement("div");
        altWrap.className = "insp-alt-routes";
        item.variants.forEach((varList, vi) => {
          const r = document.createElement("div");
          r.className = "alt-route-row";
          const names = varList.map((e) => `${e.qty > 1 ? `${e.qty}× ` : ""}${ITEMS[e.id]?.name || e.id}`).join(" + ");
          r.textContent = `Route ${vi + 1}: ${names}${item.recipeCost ? ` + Recipe (${formatGold(item.recipeCost)})` : ""}`;
          altWrap.appendChild(r);
        });
        sec.appendChild(altWrap);
      }

      inspectorInnerEl.appendChild(sec);
    }

    // "Used In" Section (across all 183 items!)
    const usedInList =
      item.tier === "recipe"
        ? node.parent && node.parent.itemId
          ? [{ id: node.parent.itemId }]
          : []
        : USED_IN[item.id] || [];

    if (usedInList.length > 0) {
      const sec = document.createElement("div");
      sec.className = "insp-section";

      const title = document.createElement("div");
      title.className = "insp-section-title";
      title.innerHTML = `<span>Used In</span><span>${usedInList.length} ${usedInList.length === 1 ? "recipe" : "recipes"}</span>`;
      sec.appendChild(title);

      const listEl = document.createElement("div");
      listEl.className = "insp-item-list";

      usedInList.forEach((usage) => {
        const targetItem = ITEMS[usage.id];
        if (!targetItem) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "insp-item-btn";
        btn.appendChild(createIconEl(targetItem.id, "sm"));

        const info = document.createElement("div");
        info.className = "insp-item-info";
        const tags = [];
        if (targetItem.isNew) tags.push('<span class="tag-new">NEW</span>');
        if (usage.isChoice) tags.push('<span class="tag-or">OR</span>');
        info.innerHTML = `
          <div class="insp-item-name">${targetItem.name} ${tags.join("")}</div>
          <div class="insp-item-sub">${tierDisplayLabel(targetItem.tier)} • ${groupDisplayName(targetItem)}</div>
        `;
        btn.appendChild(info);

        const right = document.createElement("div");
        right.className = "insp-item-right";
        right.innerHTML = `<span class="insp-item-gold">${formatGold(targetItem.gold)}</span><span class="insp-arrow">→</span>`;
        btn.appendChild(right);

        btn.addEventListener("click", () => {
          selectItemById(targetItem.id, { pan: true, scale: 0.94, allowScopeSwitch: true });
        });
        listEl.appendChild(btn);
      });

      sec.appendChild(listEl);
      inspectorInnerEl.appendChild(sec);
    }

    // Hero Roll Pool Section (Visual Portraits Grid + Open in Hero Matcher!)
    if (item.heroes && item.heroes.length > 0) {
      const sec = document.createElement("div");
      sec.className = "insp-section";

      const title = document.createElement("div");
      title.className = "insp-section-title";
      const leftLbl = document.createElement("span");
      leftLbl.textContent = `Heroes Who Can Use (${item.heroes.length} / ${HEROES.length})`;
      const matcherBtn = document.createElement("button");
      matcherBtn.type = "button";
      matcherBtn.className = "insp-section-link";
      matcherBtn.textContent = "Open Hero Matcher →";
      matcherBtn.addEventListener("click", () => {
        openHeroMatcherForItem(item.id);
      });
      title.appendChild(leftLbl);
      title.appendChild(matcherBtn);
      sec.appendChild(title);

      const grid = document.createElement("div");
      grid.className = "insp-hero-grid";
      item.heroes.forEach((hName) => {
        const hObj = HERO_BY_NAME.get(hName);
        const card = document.createElement("button");
        card.type = "button";
        card.className = `insp-hero-card ${state.activeHero === hName ? "active-hero" : ""}`;
        card.title = `Click to filter atlas by ${hName}'s shop pool`;
        card.appendChild(createHeroPortraitEl(hObj || hName));
        const nameSpan = document.createElement("span");
        nameSpan.textContent = hName;
        card.appendChild(nameSpan);
        card.addEventListener("click", () => {
          const next = state.activeHero === hName ? "" : hName;
          setHeroFilter(next);
          openInspector(node);
        });
        grid.appendChild(card);
      });
      sec.appendChild(grid);
      inspectorInnerEl.appendChild(sec);
    }

    if (item.lore) {
      const loreEl = document.createElement("div");
      loreEl.className = "insp-lore";
      loreEl.textContent = item.lore;
      inspectorInnerEl.appendChild(loreEl);
    }

    // Quick Camera Actions
    const actions = document.createElement("div");
    actions.className = "insp-actions";

    const centerBtn = document.createElement("button");
    centerBtn.type = "button";
    centerBtn.className = "btn-secondary";
    centerBtn.textContent = state.viewMode === "cards" ? "Show in Tree" : "Center on Node";
    centerBtn.addEventListener("click", () => {
      if (state.viewMode === "cards") setViewMode("tree");
      selectItemById(item.id, { pan: true, scale: 0.98, allowScopeSwitch: true });
    });

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "btn-secondary";
    clearBtn.textContent = "Close";
    clearBtn.addEventListener("click", () => clearSelection(true));

    actions.appendChild(centerBtn);
    actions.appendChild(clearBtn);
    inspectorInnerEl.appendChild(actions);
  }

  function closeInspector() {
    document.body.classList.remove("inspector-open");
    inspectorEl.setAttribute("aria-hidden", "true");
  }

  /* ------------------------------------------------------------------------
     9. ACHIEVEMENT TRACKER (22-ANTIQUE PROGRESS + LOCALSTORAGE)
     ------------------------------------------------------------------------ */

  function toggleCrafted(antiqueId) {
    if (!ALL_FINISHED_ANTIQUES.includes(antiqueId)) return;
    if (state.crafted.has(antiqueId)) state.crafted.delete(antiqueId);
    else state.crafted.add(antiqueId);
    saveCrafted(state.crafted);
    syncCraftedUI();

    if (state.selectedItemId === antiqueId && document.body.classList.contains("inspector-open")) {
      const selNode = NODE_BY_UID.get(state.selectedUid) || { uid: `virtual_${antiqueId}`, itemId: antiqueId, depth: 2 };
      openInspector(selNode);
    }
  }

  function syncCraftedUI() {
    const count = state.crafted.size;
    const pct = Math.min(100, Math.round((count / ACHIEVEMENT_TARGET) * 100));
    const remaining = Math.max(0, ACHIEVEMENT_TARGET - count);
    const completed = count >= ACHIEVEMENT_TARGET;

    achCountEl.textContent = `${count} / ${ACHIEVEMENT_TARGET}`;
    achBarFillEl.style.width = `${pct}%`;
    achievementBtnEl.classList.toggle("completed", completed);

    achCraftedTotalEl.textContent = String(count);
    achRemainingEl.textContent = completed ? "Done!" : String(remaining);
    achPopSubtitleEl.textContent = completed
      ? `Achievement unlocked! (${count} of 26 Antiques crafted)`
      : `Craft ${remaining} more Antique${remaining === 1 ? "" : "s"} to complete`;

    // Sync canvas Antique cards
    ALL_NODES.forEach((n) => {
      if (n.isPrimaryCard && ITEMS[n.itemId]?.countsForAchievement) {
        const el = nodeElMap.get(n.uid);
        if (el) el.classList.toggle("crafted", state.crafted.has(n.itemId));
      }
    });

    // Sync category crafted counts
    if (state.scope === "antiques") {
      CATEGORIES.forEach((cat) => {
        const catEl = nodeElMap.get(`cat_${cat.id}`);
        if (!catEl) return;
        const ids = CATEGORY_ANTIQUES[cat.id];
        const done = ids.filter((id) => state.crafted.has(id)).length;
        const subEl = catEl.querySelector(".node-category-sub");
        if (subEl) {
          subEl.textContent = done > 0 ? `${cat.subtitle} • ${done}/${ids.length} crafted` : cat.subtitle;
        }
      });
    }

    renderAchievementList();
    renderMinimap();
    if (state.viewMode === "cards") renderCardsView();
  }

  function renderAchievementList() {
    achPopListEl.innerHTML = "";
    const frag = document.createDocumentFragment();

    ALL_FINISHED_ANTIQUES.forEach((id) => {
      const item = ITEMS[id];
      const isCrafted = state.crafted.has(id);

      const row = document.createElement("div");
      row.className = `ach-row ${isCrafted ? "crafted" : ""}`;

      const chk = document.createElement("button");
      chk.type = "button";
      chk.className = "ach-row-check";
      chk.setAttribute("aria-label", `Mark ${item.name} as crafted`);
      chk.innerHTML = `<svg viewBox="0 0 14 14" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 7.2L5.5 10.2L11.5 3.8"/></svg>`;
      chk.addEventListener("click", (ev) => {
        ev.stopPropagation();
        toggleCrafted(id);
      });

      row.appendChild(chk);
      row.appendChild(createIconEl(id, "sm"));

      const name = document.createElement("span");
      name.className = "ach-row-name";
      name.textContent = item.name;
      row.appendChild(name);

      const gold = document.createElement("span");
      gold.className = "ach-row-gold";
      gold.textContent = formatGold(item.gold);
      row.appendChild(gold);

      row.addEventListener("click", () => {
        achPopoverEl.hidden = true;
        achievementBtnEl.setAttribute("aria-expanded", "false");
        selectItemById(id, { pan: true, scale: 0.94 });
      });

      frag.appendChild(row);
    });

    achPopListEl.appendChild(frag);
  }

  /* ------------------------------------------------------------------------
     10. UNIVERSAL SEARCH (ALL 183 ITEMS, STATS, ABILITIES, HEROES)
     ------------------------------------------------------------------------ */

  const SEARCH_INDEX = Object.values(ITEMS)
    .filter((item) => item.tier !== "recipe")
    .sort((a, b) => {
      const order = { antique: 0, intermediate: 1, upgraded: 2, base: 3 };
      if (order[a.tier] !== order[b.tier]) return order[a.tier] - order[b.tier];
      return a.name.localeCompare(b.name);
    });

  function renderSearchDropdown(query) {
    const q = query.trim().toLowerCase();
    searchClearEl.hidden = q.length === 0;
    searchKbdEl.hidden = q.length > 0;

    if (!q) {
      state.searchResults = SEARCH_INDEX.filter(
        (i) => i.isNew || i.id === "arcane_boots" || i.id === "vambrace" || i.tier === "antique"
      ).slice(0, 12);
    } else {
      const scored = [];
      SEARCH_INDEX.forEach((item) => {
        const nameLower = item.name.toLowerCase();
        const specText = `${(item.stats || []).join(" ")} ${(item.effects || []).map((e) => `${e.name} ${e.desc}`).join(" ")}`.toLowerCase();
        const metaText = `${item.tier} ${item.shopGroup || ""} ${item.category || ""} ${item.isNew ? "new" : ""}`.toLowerCase();

        let score = 0;
        if (nameLower === q) score = 100;
        else if (nameLower.startsWith(q)) score = 80;
        else if (nameLower.includes(q)) score = 60;
        else if (metaText.includes(q)) score = 35;
        else if (specText.includes(q)) score = 20;

        if (score > 0) scored.push({ item, score });
      });
      scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
      state.searchResults = scored.slice(0, 16).map((s) => s.item);
    }

    state.searchActiveIdx = state.searchResults.length > 0 ? 0 : -1;
    searchDropdownEl.innerHTML = "";

    if (state.searchResults.length === 0) {
      searchDropdownEl.innerHTML = `<div class="search-empty">No matching Midway of Madness items found.</div>`;
    } else {
      const frag = document.createDocumentFragment();
      state.searchResults.forEach((item, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `search-item ${idx === 0 ? "active" : ""}`;
        btn.setAttribute("role", "option");
        btn.appendChild(createIconEl(item.id, "sm"));

        const meta = document.createElement("div");
        meta.className = "search-item-meta";
        const usedCount = (USED_IN[item.id] || []).length;
        const extra = usedCount > 0 ? ` • Used in ${usedCount}` : "";
        const newTag = item.isNew ? '<span class="tag-new">NEW</span>' : "";
        const craftedTag = state.crafted.has(item.id)
          ? '<span style="color:var(--emerald-bright);font-size:11px;font-weight:700">✓</span>'
          : "";

        meta.innerHTML = `
          <div class="search-item-title">${item.name} ${newTag} ${craftedTag}</div>
          <div class="search-item-sub">${tierDisplayLabel(item.tier)} • ${groupDisplayName(item)}${extra}</div>
        `;
        btn.appendChild(meta);

        const gold = document.createElement("span");
        gold.className = "search-item-gold";
        gold.textContent = formatGold(item.gold);
        btn.appendChild(gold);

        btn.addEventListener("mouseenter", () => {
          state.searchActiveIdx = idx;
          updateSearchActiveRow();
        });
        btn.addEventListener("mousedown", (ev) => {
          ev.preventDefault();
          chooseSearchResult(item);
        });

        frag.appendChild(btn);
      });
      searchDropdownEl.appendChild(frag);
    }

    searchDropdownEl.hidden = false;
    searchInputEl.setAttribute("aria-expanded", "true");
  }

  function updateSearchActiveRow() {
    const rows = searchDropdownEl.querySelectorAll(".search-item");
    rows.forEach((r, idx) => r.classList.toggle("active", idx === state.searchActiveIdx));
    if (rows[state.searchActiveIdx]) rows[state.searchActiveIdx].scrollIntoView({ block: "nearest" });
  }

  function closeSearchDropdown() {
    searchDropdownEl.hidden = true;
    searchInputEl.setAttribute("aria-expanded", "false");
  }

  function chooseSearchResult(item) {
    state.searchQuery = item.name;
    searchInputEl.value = item.name;
    searchClearEl.hidden = false;
    searchKbdEl.hidden = true;
    closeSearchDropdown();
    searchInputEl.blur();

    if (state.viewMode === "heroes") {
      openHeroMatcherForItem(item.id, true);
      return;
    }

    if (state.viewMode === "cards") {
      // Auto-switch scope to All Shop Items if selecting a non-antique shop item in Cards view
      if (state.scope === "antiques" && !item.countsForAchievement && item.tier !== "intermediate") {
        setScope("shop", false);
      }
      renderCardsView();
      openInspector({ uid: `virtual_${item.id}`, itemId: item.id, depth: 2 });
      return;
    }

    selectItemById(item.id, { pan: true, scale: 0.94, allowScopeSwitch: true });
  }

  /* ------------------------------------------------------------------------
     11. HOVER TOOLTIP, SCOPE/VIEW SWITCHERS & BROWSE CARDS VIEW
     ------------------------------------------------------------------------ */

  let hoveredNodeUid = null;

  function clearHoverPreview() {
    hoveredNodeUid = null;
    hoverTooltipEl.hidden = true;
    edgeElMap.forEach((path) => path.classList.remove("edge-hover"));
  }

  function showHoverPreview(node, clientX, clientY) {
    if (!node || node.kind !== "item") {
      clearHoverPreview();
      return;
    }

    if (hoveredNodeUid !== node.uid) {
      hoveredNodeUid = node.uid;
      edgeElMap.forEach((path) => path.classList.remove("edge-hover"));
      if (node.parent) {
        const pe = edgeElMap.get(edgeKey(node.parent.uid, node.uid));
        if (pe) pe.classList.add("edge-hover");
      }
      (node.children || []).forEach((ch) => {
        const ce = edgeElMap.get(edgeKey(node.uid, ch.uid));
        if (ce) ce.classList.add("edge-hover");
      });

      const item = ITEMS[node.itemId];
      if (!item) {
        hoverTooltipEl.hidden = true;
        return;
      }

      const goldLabel = item.tier === "recipe" ? formatGold(node.recipeCost) : formatGold(item.gold);
      const statsHtml = (item.stats || [])
        .slice(0, 5)
        .map((s) => `<span class="ht-stat">${s}</span>`)
        .join("");
      const firstEff = (item.effects || [])[0];
      const effHtml = firstEff
        ? `<div class="ht-effect"><strong>${firstEff.name}:</strong> ${firstEff.desc.replace(/\n+/g, " ").slice(0, 180)}${firstEff.desc.length > 180 ? "…" : ""}</div>`
        : "";
      const heroNote =
        item.heroes && item.heroes.length > 0 ? ` • ${item.heroes.length}/${HEROES.length} heroes` : "";

      hoverTooltipEl.innerHTML = `
        <div class="ht-head">
          <span class="ht-title">${item.name}</span>
          <span class="ht-gold">${goldLabel}</span>
        </div>
        ${statsHtml ? `<div class="ht-stats">${statsHtml}</div>` : ""}
        ${effHtml}
        <div class="ht-footer">Click for full recipe &amp; specs${heroNote}</div>
      `;
      hoverTooltipEl.hidden = false;
    }

    const pad = 16;
    const tw = hoverTooltipEl.offsetWidth || 310;
    const th = hoverTooltipEl.offsetHeight || 160;
    let left = clientX + 18;
    let top = clientY + 14;
    if (left + tw + pad > window.innerWidth) left = clientX - tw - 18;
    if (top + th + pad > window.innerHeight) top = Math.max(pad, window.innerHeight - th - pad);
    hoverTooltipEl.style.left = `${Math.max(pad, left)}px`;
    hoverTooltipEl.style.top = `${Math.max(pad, top)}px`;
  }

  function rebuildTreePreservingState({ refocus = true, panSelected = false } = {}) {
    const prevItemId = state.selectedItemId;
    const wasDrawerOpen = document.body.classList.contains("inspector-open");

    computeTreeData();
    renderTree();
    syncCraftedUI();

    // Reset stale UIDs from the previous tree before restoring selection or hero filter
    state.selectedUid = null;
    state.highlightedNodeUids.clear();
    state.highlightedEdgeKeys.clear();

    if (prevItemId && NODES_BY_ITEM_ID.has(prevItemId)) {
      const list = NODES_BY_ITEM_ID.get(prevItemId);
      const primary = list.find((n) => n.isPrimaryCard) || list[0];
      selectNode(primary, {
        pan: panSelected,
        openDrawer: wasDrawerOpen,
        scale: panSelected ? Math.max(state.camera.scale, 0.86) : null,
      });
    } else {
      state.selectedItemId = null;
      if (!prevItemId || !wasDrawerOpen) closeInspector();
      applyHighlightState();
      if (refocus && state.viewMode === "tree") {
        if (state.compactTree && state.scope === "antiques" && state.activeBranch === "all") {
          fitEntireTree(420);
        } else {
          focusBranch(state.activeBranch, 440);
        }
      }
    }
  }

  function setScope(nextScope, refocus = true) {
    if (state.scope === nextScope) return;
    state.scope = nextScope;
    state.activeBranch = "all";

    scopeSwitcherEl.querySelectorAll(".scope-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.scope === nextScope);
    });

    renderBranchPills();
    rebuildTreePreservingState({ refocus, panSelected: refocus });

    if (state.viewMode === "cards") {
      renderCardsView();
      cardsViewEl.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function setHeroFilter(heroName) {
    state.activeHero = heroName || "";
    syncHeroPickerButton();
    applyHighlightState();
    if (state.viewMode === "cards") renderCardsView();
    else if (state.viewMode === "heroes") renderHeroMatcherResults();
  }

  function openHeroMatcherForItem(itemId, addToExisting = false) {
    if (!ITEMS[itemId]) return;
    if (addToExisting) {
      if (!state.hmSelectedItems.includes(itemId)) state.hmSelectedItems.push(itemId);
    } else {
      state.hmSelectedItems = [itemId];
    }
    closeInspector();
    setViewMode("heroes");
  }

  function renderHeroMatcherPicker() {
    const q = state.hmSearchQuery.trim().toLowerCase();
    const tierF = state.hmTierFilter;
    const pool = SEARCH_INDEX.filter((it) => {
      if (tierF === "antiques" && !it.countsForAchievement) return false;
      if (tierF === "upgraded" && it.tier !== "upgraded" && it.tier !== "intermediate") return false;
      if (!q) return true;
      return `${it.name} ${it.tier} ${groupDisplayName(it)}`.toLowerCase().includes(q);
    });

    hmItemListEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    if (pool.length === 0) {
      hmItemListEl.innerHTML = `<div class="hero-picker-empty">No matching items found.</div>`;
      return;
    }

    pool.forEach((it) => {
      const isSel = state.hmSelectedItems.includes(it.id);
      const row = document.createElement("button");
      row.type = "button";
      row.className = `hm-item-row ${isSel ? "selected" : ""}`;
      row.appendChild(createIconEl(it.id, "sm"));

      const meta = document.createElement("div");
      meta.className = "hm-item-meta";
      meta.innerHTML = `
        <div class="hm-item-name">${it.name}</div>
        <div class="hm-item-sub">${tierDisplayLabel(it.tier)} • ${formatGold(it.gold)}</div>
      `;
      row.appendChild(meta);

      const badge = document.createElement("span");
      badge.className = "hm-item-badge";
      const hCount = (it.heroes || []).length;
      badge.textContent = hCount > 0 ? `${hCount}/${HEROES.length}` : "All";
      row.appendChild(badge);

      row.addEventListener("click", () => {
        if (isSel) {
          state.hmSelectedItems = state.hmSelectedItems.filter((id) => id !== it.id);
        } else {
          state.hmSelectedItems.push(it.id);
        }
        renderHeroMatcherView();
      });

      frag.appendChild(row);
    });
    hmItemListEl.appendChild(frag);
  }

  function renderHeroMatcherResults() {
    hmSelectedBarEl.innerHTML = "";
    hmResultsBodyEl.innerHTML = "";

    const selIds = state.hmSelectedItems.filter((id) => ITEMS[id]);

    if (selIds.length === 0) {
      hmSelectedBarEl.innerHTML = `<span class="cards-group-meta">No items selected — pick an item on the left or choose a quick pick below.</span>`;
      const empty = document.createElement("div");
      empty.className = "hm-empty-state";
      empty.innerHTML = `
        <h3>Who Can Use This Item?</h3>
        <p>Select any Antique or Shop item (like <strong>Khanda</strong>, <strong>Arcane Boots</strong>, or <strong>Devil's Will</strong>) to see every eligible hero portrait. Select <strong>2+ items</strong> to find heroes who can craft all of them in one run!</p>
      `;
      const quick = document.createElement("div");
      quick.className = "hm-quick-picks";
      ["khanda", "devils_will", "arcane_boots", "arcanists_armor", "vermillion_robe", "trident", "force_boots", "watchers_gaze"].forEach((id) => {
        const it = ITEMS[id];
        if (!it) return;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "gc-link-btn";
        chip.textContent = it.name;
        chip.addEventListener("click", () => {
          state.hmSelectedItems = [id];
          renderHeroMatcherView();
        });
        quick.appendChild(chip);
      });
      empty.appendChild(quick);
      hmResultsBodyEl.appendChild(empty);
      return;
    }

    // Selected items bar
    selIds.forEach((id) => {
      const it = ITEMS[id];
      const chip = document.createElement("span");
      chip.className = "hm-selected-chip";
      chip.appendChild(createIconEl(id, "xs"));
      chip.appendChild(document.createTextNode(it.name));
      const rem = document.createElement("button");
      rem.type = "button";
      rem.className = "hm-chip-remove";
      rem.setAttribute("aria-label", `Remove ${it.name}`);
      rem.innerHTML = "&times;";
      rem.addEventListener("click", () => {
        state.hmSelectedItems = state.hmSelectedItems.filter((x) => x !== id);
        renderHeroMatcherView();
      });
      chip.appendChild(rem);
      hmSelectedBarEl.appendChild(chip);
    });

    const actions = document.createElement("div");
    actions.className = "hm-bar-actions";

    const toggleInel = document.createElement("button");
    toggleInel.type = "button";
    toggleInel.className = `mini-filter ${state.hmShowIneligible ? "active" : ""}`;
    toggleInel.textContent = state.hmShowIneligible ? "Hide Ineligible" : "Show Ineligible";
    toggleInel.addEventListener("click", () => {
      state.hmShowIneligible = !state.hmShowIneligible;
      renderHeroMatcherResults();
    });
    actions.appendChild(toggleInel);

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "btn-ghost-danger";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", () => {
      state.hmSelectedItems = [];
      renderHeroMatcherView();
    });
    actions.appendChild(clearBtn);
    hmSelectedBarEl.appendChild(actions);

    // Compute eligible vs ineligible heroes
    const eligible = [];
    const ineligible = [];
    HEROES.forEach((h) => {
      const missingItems = selIds.filter((id) => !itemAvailableForHero(id, h.name));
      if (missingItems.length === 0) eligible.push(h);
      else ineligible.push({ hero: h, missing: missingItems });
    });

    // Summary banner
    const banner = document.createElement("div");
    banner.className = "hm-summary-banner";
    const namesJoined = selIds.map((id) => ITEMS[id].name).join(" + ");
    banner.innerHTML = `
      <div>
        <h3>${eligible.length} / ${HEROES.length} Heroes Can Use ${selIds.length === 1 ? namesJoined : `All ${selIds.length} Items`}</h3>
        <p>${
          eligible.length > 0
            ? `Click any hero below to filter the Tree Atlas by their full Midway of Madness roll pool.`
            : `No single hero has all ${selIds.length} selected items in their roll pool — check partial matches below or remove an item.`
        }</p>
      </div>
    `;
    if (selIds.length === 1) {
      const openTree = document.createElement("button");
      openTree.type = "button";
      openTree.className = "gc-link-btn";
      openTree.textContent = `View ${ITEMS[selIds[0]].name} in Tree →`;
      openTree.addEventListener("click", () => {
        setViewMode("tree");
        selectItemById(selIds[0], { pan: true, scale: 0.94, allowScopeSwitch: true });
      });
      banner.appendChild(openTree);
    }
    hmResultsBodyEl.appendChild(banner);

    // Group eligible heroes by primary attribute
    const attrMeta = [
      { key: "strength", label: "Strength Heroes", dot: "attr-strength" },
      { key: "agility", label: "Agility Heroes", dot: "attr-agility" },
      { key: "intellect", label: "Intelligence Heroes", dot: "attr-intellect" },
      { key: "all", label: "Universal Heroes", dot: "attr-all" },
    ];

    const makeHeroCard = (h, missingIds = []) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `hm-hero-card ${missingIds.length > 0 ? "ineligible" : ""}`;
      card.appendChild(createHeroPortraitEl(h, "lg"));
      const info = document.createElement("div");
      info.className = "hm-hero-info";
      const antCount = HERO_ANTIQUE_COUNTS.get(h.name) || 0;
      const subTxt =
        missingIds.length > 0
          ? `Missing: ${missingIds.map((id) => ITEMS[id]?.name).join(", ")}`
          : `${antCount} Antiques in pool • View →`;
      info.innerHTML = `
        <div class="hm-hero-name">${h.name}</div>
        <div class="hm-hero-sub">${subTxt}</div>
      `;
      card.appendChild(info);
      card.addEventListener("click", () => {
        setHeroFilter(h.name);
        setViewMode("tree");
        if (selIds.length === 1 && missingIds.length === 0) {
          selectItemById(selIds[0], { pan: true, scale: 0.9, allowScopeSwitch: true });
        }
      });
      return card;
    };

    attrMeta.forEach((am) => {
      const groupHeroes = eligible.filter((h) => (h.attr || "all") === am.key);
      if (groupHeroes.length === 0) return;
      const sec = document.createElement("div");
      sec.innerHTML = `<h4 class="hm-attr-group-title"><span class="hero-attr-dot ${am.dot}"></span>${am.label} (${groupHeroes.length})</h4>`;
      const grid = document.createElement("div");
      grid.className = "hm-heroes-grid";
      groupHeroes.forEach((h) => grid.appendChild(makeHeroCard(h)));
      sec.appendChild(grid);
      hmResultsBodyEl.appendChild(sec);
    });

    // Show Ineligible (or Partial matches when 0 exact matches on multi-item)
    if ((state.hmShowIneligible || eligible.length === 0) && ineligible.length > 0) {
      ineligible.sort((a, b) => a.missing.length - b.missing.length || a.hero.name.localeCompare(b.hero.name));
      const sec = document.createElement("div");
      sec.innerHTML = `<h4 class="hm-attr-group-title">Ineligible / Partial Matches (${ineligible.length})</h4>`;
      const grid = document.createElement("div");
      grid.className = "hm-heroes-grid";
      ineligible.forEach((entry) => grid.appendChild(makeHeroCard(entry.hero, entry.missing)));
      sec.appendChild(grid);
      hmResultsBodyEl.appendChild(sec);
    }
  }

  function renderHeroMatcherView() {
    renderHeroMatcherPicker();
    renderHeroMatcherResults();
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    const isTree = mode === "tree";
    const isCards = mode === "cards";
    const isHeroes = mode === "heroes";

    viewTabTreeEl.classList.toggle("active", isTree);
    viewTabTreeEl.setAttribute("aria-selected", String(isTree));
    viewTabCardsEl.classList.toggle("active", isCards);
    viewTabCardsEl.setAttribute("aria-selected", String(isCards));
    viewTabHeroesEl.classList.toggle("active", isHeroes);
    viewTabHeroesEl.setAttribute("aria-selected", String(isHeroes));

    viewportEl.hidden = !isTree;
    cardsViewEl.hidden = !isCards;
    heroesViewEl.hidden = !isHeroes;
    treeControlsGroupEl.hidden = !isTree;
    cardsControlsGroupEl.hidden = !isCards;

    clearHoverPreview();
    closeInspector();
    closeHeroPicker();
    closeSearchDropdown();
    if (isTree) updateMinimapViewport();
    else if (isCards) renderCardsView();
    else if (isHeroes) renderHeroMatcherView();
  }

  function setLayoutMode(nextMode, refocus = true) {
    state.layoutMode = nextMode;
    const isStar = nextMode === "star";
    layoutModeToggleEl.classList.toggle("star-active", isStar);
    layoutModeLabelEl.textContent = isStar ? "★ Star Layout" : "→ Linear Tree";

    rebuildTreePreservingState({ refocus, panSelected: refocus });
  }

  function setCompactTree(compact, refocus = true) {
    state.compactTree = compact;
    treeCompactToggleEl.classList.toggle("compact-on", compact);
    treeCompactLabelEl.textContent = compact ? "Compact Overview" : "Full Tree";

    rebuildTreePreservingState({ refocus, panSelected: false });
  }

  function buildRecipeStripEl(item) {
    const strip = document.createElement("div");
    strip.className = "gc-recipe-strip";
    if (!item.components || item.components.length === 0) return strip;

    const seenGroups = new Set();
    let pieceIndex = 0;

    const addPlus = () => {
      if (pieceIndex > 0) {
        const plus = document.createElement("span");
        plus.className = "gc-plus";
        plus.textContent = "+";
        strip.appendChild(plus);
      }
      pieceIndex++;
    };

    item.components.forEach((comp) => {
      if (comp.choiceGroup) {
        if (seenGroups.has(comp.choiceGroup)) return;
        seenGroups.add(comp.choiceGroup);
        addPlus();
        const group = item.components.filter((c) => c.choiceGroup === comp.choiceGroup);
        group.forEach((g, gi) => {
          if (gi > 0) {
            const orSpan = document.createElement("span");
            orSpan.className = "tag-or";
            orSpan.textContent = "OR";
            strip.appendChild(orSpan);
          }
          const gItem = ITEMS[g.id];
          const chip = document.createElement("span");
          chip.className = "gc-ing-chip is-or";
          chip.appendChild(createIconEl(g.id, "xs"));
          const qty = g.qty && g.qty > 1 ? `${g.qty}× ` : "";
          chip.appendChild(document.createTextNode(`${qty}${gItem.name}`));
          strip.appendChild(chip);
        });
      } else {
        addPlus();
        const cItem = ITEMS[comp.id];
        const chip = document.createElement("span");
        chip.className = "gc-ing-chip";
        chip.appendChild(createIconEl(comp.id, "xs"));
        const label =
          comp.id === "recipe"
            ? `Recipe (${formatGold(comp.recipeCost)})`
            : `${comp.qty && comp.qty > 1 ? `${comp.qty}× ` : ""}${cItem.name}`;
        chip.appendChild(document.createTextNode(label));
        strip.appendChild(chip);
      }
    });

    return strip;
  }

  function renderCardsView() {
    cardsContainerEl.innerHTML = "";
    const q = state.searchQuery.trim().toLowerCase();
    const statusFilter = state.cardsStatusFilter;
    const heroName = state.activeHero;
    const isShop = state.scope === "shop";

    const matchesQuery = (item) => {
      if (heroName && !itemAvailableForHero(item.id, heroName)) return false;
      if (!q) return true;
      const specText = `${(item.stats || []).join(" ")} ${(item.effects || []).map((e) => `${e.name} ${e.desc}`).join(" ")}`;
      const compText = (item.components || []).map((c) => ITEMS[c.id]?.name || "").join(" ");
      return `${item.name} ${item.tier} ${item.shopGroup || ""} ${item.category || ""} ${item.isNew ? "new" : ""} ${specText} ${compText}`
        .toLowerCase()
        .includes(q);
    };

    const matchesStatus = (item) => {
      if (statusFilter === "new") return Boolean(item.isNew);
      if (statusFilter === "crafted") return state.crafted.has(item.id);
      if (statusFilter === "uncrafted") return item.countsForAchievement && !state.crafted.has(item.id);
      if (statusFilter === "intermediates") return item.tier === "intermediate";
      return true;
    };

    const groups = [];
    if (statusFilter === "intermediates") {
      const ints = Object.values(ITEMS)
        .filter((i) => i.tier === "intermediate" && matchesQuery(i))
        .sort((a, b) => a.gold - b.gold);
      if (ints.length > 0) {
        groups.push({
          title: "Intermediate Components",
          subtitle: `${ints.length} craftable stepping-stone items`,
          accent: "#2dd4bf",
          items: ints,
        });
      }
    } else if (isShop) {
      const sourceGroups =
        state.activeBranch === "all" ? SHOP_GROUPS : SHOP_GROUPS.filter((g) => g.id === state.activeBranch);
      sourceGroups.forEach((grp) => {
        const items = SHOP_GROUP_ITEMS[grp.id]
          .map((id) => ITEMS[id])
          .filter((it) => it && matchesQuery(it) && matchesStatus(it));
        if (items.length > 0) {
          groups.push({
            title: grp.name,
            subtitle: `${items.length} craftable items`,
            accent: grp.accent,
            items,
          });
        }
      });
    } else {
      const cats = state.activeBranch === "all" ? CATEGORIES : CATEGORIES.filter((c) => c.id === state.activeBranch);
      cats.forEach((cat) => {
        const items = CATEGORY_ANTIQUES[cat.id]
          .map((id) => ITEMS[id])
          .filter((it) => it && matchesQuery(it) && matchesStatus(it));
        if (items.length > 0) {
          const craftedInCat = CATEGORY_ANTIQUES[cat.id].filter((id) => state.crafted.has(id)).length;
          groups.push({
            title: cat.name,
            subtitle: `${items.length} shown • ${craftedInCat}/${CATEGORY_ANTIQUES[cat.id].length} crafted`,
            accent: cat.accent,
            items,
          });
        }
      });
    }

    if (groups.length === 0) {
      cardsContainerEl.innerHTML = `<div class="cards-empty">No items match your active filters${heroName ? ` for ${heroName}` : ""}. Try clearing the search or switching to All Shop Items.</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    groups.forEach((group) => {
      const section = document.createElement("section");

      const header = document.createElement("div");
      header.className = "cards-group-header";
      header.innerHTML = `
        <div class="cards-group-title-wrap">
          <span class="cards-group-bar" style="background:${group.accent}"></span>
          <h2 class="cards-group-title">${group.title}</h2>
        </div>
        <span class="cards-group-meta">${group.subtitle}</span>
      `;
      section.appendChild(header);

      const grid = document.createElement("div");
      grid.className = "cards-grid";

      group.items.forEach((item) => {
        const isCrafted = state.crafted.has(item.id);
        const card = document.createElement("article");
        card.className = `gallery-card tier-${item.tier} ${isCrafted ? "crafted" : ""}`;

        const top = document.createElement("div");
        top.className = "gc-top";

        const hero = document.createElement("div");
        hero.className = "gc-hero";
        hero.appendChild(createIconEl(item.id, "antique-sz"));

        const titleBlock = document.createElement("div");
        const title = document.createElement("h3");
        title.className = "gc-title";
        title.innerHTML = `${item.name}${item.isNew ? ' <span class="tag-new">NEW</span>' : ""}`;

        const subParts = [
          `<span class="gc-gold">${formatGold(item.gold)}</span>`,
          item.recipeCost ? `Recipe ${formatGold(item.recipeCost)}` : "No Recipe Scroll",
        ];
        if (item.cooldown) subParts.push(`⏱ ${item.cooldown}s`);
        if (item.manaCost) subParts.push(`💧 ${item.manaCost}`);

        const sub = document.createElement("div");
        sub.className = "gc-sub";
        sub.innerHTML = subParts.join(" <span>•</span> ");

        titleBlock.appendChild(title);
        titleBlock.appendChild(sub);
        hero.appendChild(titleBlock);
        top.appendChild(hero);

        if (item.countsForAchievement) {
          const craftBtn = document.createElement("button");
          craftBtn.type = "button";
          craftBtn.className = "gc-craft-btn";
          craftBtn.textContent = isCrafted ? "Crafted ✓" : "Mark Crafted";
          craftBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            toggleCrafted(item.id);
          });
          top.appendChild(craftBtn);
        }
        card.appendChild(top);

        card.appendChild(buildRecipeStripEl(item));

        if (item.stats && item.stats.length > 0) {
          const statsWrap = document.createElement("div");
          statsWrap.className = "gc-stats";
          item.stats.forEach((rawStat) => {
            const pill = document.createElement("span");
            pill.className = "insp-stat-pill";
            const m = rawStat.match(/^([+-]?\d+(?:\.\d+)?%?)\s+(.*)$/);
            if (m) {
              const num = document.createElement("span");
              num.className = "insp-stat-num";
              num.textContent = m[1];
              pill.appendChild(num);
              pill.appendChild(document.createTextNode(m[2]));
            } else {
              pill.textContent = rawStat;
            }
            statsWrap.appendChild(pill);
          });
          card.appendChild(statsWrap);
        }

        if (item.effects && item.effects.length > 0) {
          item.effects.slice(0, 2).forEach((eff) => {
            const effEl = document.createElement("div");
            effEl.className = `gc-effect type-${eff.type || "passive"}`;
            const cleanDesc = eff.desc.replace(/\n+/g, " · ");
            effEl.innerHTML = `<strong>${eff.name}</strong> (${eff.type || "passive"}): `;
            effEl.appendChild(document.createTextNode(cleanDesc.length > 220 ? `${cleanDesc.slice(0, 220)}…` : cleanDesc));
            card.appendChild(effEl);
          });
        }

        const footer = document.createElement("div");
        footer.className = "gc-footer";
        const itemHeroes = item.heroes || [];
        if (itemHeroes.length > 0) {
          const stackBtn = document.createElement("button");
          stackBtn.type = "button";
          stackBtn.className = "gc-hero-stack-btn";
          stackBtn.title = `See all ${itemHeroes.length} heroes who can roll ${item.name}`;
          const avatars = document.createElement("span");
          avatars.className = "gc-hero-avatars";
          itemHeroes.slice(0, 5).forEach((hn) => avatars.appendChild(createHeroPortraitEl(hn, "xs")));
          stackBtn.appendChild(avatars);
          const lbl = document.createElement("span");
          lbl.textContent = `${itemHeroes.length}/${HEROES.length} Heroes`;
          stackBtn.appendChild(lbl);
          stackBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            openHeroMatcherForItem(item.id);
          });
          footer.appendChild(stackBtn);
        } else {
          const usedBy = USED_IN[item.id] || [];
          const footMeta = document.createElement("span");
          footMeta.className = "cards-group-meta";
          footMeta.textContent =
            usedBy.length > 0
              ? `Builds into: ${usedBy.slice(0, 2).map((u) => ITEMS[u.id]?.name).join(", ")}`
              : tierDisplayLabel(item.tier);
          footer.appendChild(footMeta);
        }

        const treeBtn = document.createElement("button");
        treeBtn.type = "button";
        treeBtn.className = "gc-link-btn";
        treeBtn.textContent = "View in Tree →";
        treeBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setViewMode("tree");
          selectItemById(item.id, { pan: true, scale: 0.94, allowScopeSwitch: true });
        });

        footer.appendChild(treeBtn);
        card.appendChild(footer);

        card.addEventListener("click", () => {
          openInspector({ uid: `virtual_${item.id}`, itemId: item.id, depth: 2 });
        });

        grid.appendChild(card);
      });

      section.appendChild(grid);
      frag.appendChild(section);
    });

    cardsContainerEl.appendChild(frag);
  }

  /* ------------------------------------------------------------------------
     12. INTERACTIVE MINIMAP
     ------------------------------------------------------------------------ */

  const MINI_W = 224;
  const MINI_H = 156;
  const MINI_PAD = 8;

  function getMinimapTransform() {
    const scale = Math.min((MINI_W - MINI_PAD * 2) / WORLD_W, (MINI_H - MINI_PAD * 2) / WORLD_H);
    const offsetX = (MINI_W - WORLD_W * scale) / 2;
    const offsetY = (MINI_H - WORLD_H * scale) / 2;
    return { scale, offsetX, offsetY };
  }

  function renderMinimap() {
    const ctx = minimapCanvasEl.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (minimapCanvasEl.width !== MINI_W * dpr || minimapCanvasEl.height !== MINI_H * dpr) {
      minimapCanvasEl.width = MINI_W * dpr;
      minimapCanvasEl.height = MINI_H * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MINI_W, MINI_H);

    const { scale, offsetX, offsetY } = getMinimapTransform();
    const hasHighlight = state.highlightedNodeUids.size > 0;

    ctx.lineWidth = 0.8;
    ALL_EDGES.forEach(({ from, to }) => {
      const lit = state.highlightedEdgeKeys.has(edgeKey(from.uid, to.uid));
      ctx.strokeStyle = lit
        ? "rgba(244, 211, 138, 0.95)"
        : hasHighlight
          ? "rgba(164, 182, 208, 0.08)"
          : "rgba(164, 182, 208, 0.22)";
      ctx.beginPath();
      ctx.moveTo(offsetX + (from.x + from.width / 2) * scale, offsetY + (from.y + from.height / 2) * scale);
      ctx.lineTo(offsetX + (to.x + to.width / 2) * scale, offsetY + (to.y + to.height / 2) * scale);
      ctx.stroke();
    });

    ALL_NODES.forEach((n) => {
      const lit = state.highlightedNodeUids.has(n.uid);
      const dimmed = (hasHighlight && !lit) || (!hasHighlight && isNodeExcludedByHero(n, state.activeHero));

      let fill = "#7c8fa8";
      if (n.kind === "root") fill = "#f4d38a";
      else if (n.kind === "category") fill = n.category.accent;
      else if (n.isPrimaryCard && ITEMS[n.itemId]?.countsForAchievement) {
        fill = state.crafted.has(n.itemId) ? "#34d399" : "#dfb35e";
      } else if (n.tier === "antique") fill = "#dfb35e";
      else if (n.tier === "intermediate") fill = "#2dd4bf";
      else if (n.tier === "upgraded") fill = "#60a5fa";
      else if (n.tier === "recipe") fill = "#9e8554";

      ctx.globalAlpha = dimmed ? 0.16 : 0.95;
      ctx.fillStyle = fill;
      ctx.fillRect(
        offsetX + n.x * scale,
        offsetY + n.y * scale,
        Math.max(2.5, n.width * scale),
        Math.max(2, n.height * scale)
      );
    });

    ctx.globalAlpha = 1;
    updateMinimapViewport();
  }

  function updateMinimapViewport() {
    const { scale, offsetX, offsetY } = getMinimapTransform();
    const rect = viewportEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const worldLeft = -state.camera.x / state.camera.scale;
    const worldTop = -state.camera.y / state.camera.scale;
    const worldVisW = rect.width / state.camera.scale;
    const worldVisH = rect.height / state.camera.scale;

    const vx = offsetX + worldLeft * scale;
    const vy = offsetY + worldTop * scale;
    const vw = worldVisW * scale;
    const vh = worldVisH * scale;

    const clampedX = Math.max(0, Math.min(MINI_W - 8, vx));
    const clampedY = Math.max(0, Math.min(MINI_H - 8, vy));
    const clampedW = Math.max(12, Math.min(MINI_W - clampedX, vw - Math.max(0, -vx)));
    const clampedH = Math.max(10, Math.min(MINI_H - clampedY, vh - Math.max(0, -vy)));

    minimapViewportEl.style.left = `${clampedX}px`;
    minimapViewportEl.style.top = `${clampedY}px`;
    minimapViewportEl.style.width = `${clampedW}px`;
    minimapViewportEl.style.height = `${clampedH}px`;
  }

  function panToMinimapEvent(ev) {
    const rect = minimapBodyEl.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const { scale, offsetX, offsetY } = getMinimapTransform();
    const worldX = (mx - offsetX) / scale;
    const worldY = (my - offsetY) / scale;
    const vpRect = viewportEl.getBoundingClientRect();
    stopCameraAnimation();
    state.camera.x = vpRect.width / 2 - worldX * state.camera.scale;
    state.camera.y = vpRect.height / 2 - worldY * state.camera.scale;
    applyCamera();
  }

  /* ------------------------------------------------------------------------
     13. EVENT BINDINGS
     ------------------------------------------------------------------------ */

  function bindEvents() {
    let isPointerDown = false;
    let didDrag = false;
    let downX = 0;
    let downY = 0;
    let startCamX = 0;
    let startCamY = 0;

    viewportEl.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if (ev.target.closest(".minimap-panel, .camera-hud, .lineage-banner, .help-hint, .crafted-dot-btn")) {
        return;
      }
      clearHoverPreview();
      isPointerDown = true;
      didDrag = false;
      downX = ev.clientX;
      downY = ev.clientY;
      startCamX = state.camera.x;
      startCamY = state.camera.y;
      stopCameraAnimation();
    });

    viewportEl.addEventListener("pointermove", (ev) => {
      if (isPointerDown) {
        clearHoverPreview();
        return;
      }
      if (ev.target.closest(".minimap-panel, .camera-hud, .lineage-banner, .help-hint")) {
        clearHoverPreview();
        return;
      }
      const nodeEl = ev.target.closest(".tree-node");
      if (nodeEl) showHoverPreview(NODE_BY_UID.get(nodeEl.dataset.uid), ev.clientX, ev.clientY);
      else clearHoverPreview();
    });

    viewportEl.addEventListener("pointerleave", () => clearHoverPreview());

    window.addEventListener("pointermove", (ev) => {
      if (!isPointerDown) return;
      const dx = ev.clientX - downX;
      const dy = ev.clientY - downY;
      if (!didDrag && Math.hypot(dx, dy) > 4) {
        didDrag = true;
        viewportEl.classList.add("dragging");
      }
      if (didDrag) {
        state.camera.x = startCamX + dx;
        state.camera.y = startCamY + dy;
        applyCamera();
      }
    });

    window.addEventListener("pointerup", () => {
      if (!isPointerDown) return;
      isPointerDown = false;
      viewportEl.classList.remove("dragging");
      if (didDrag) setTimeout(() => { didDrag = false; }, 0);
    });

    viewportEl.addEventListener("click", (ev) => {
      if (didDrag) return;
      if (ev.target.closest(".minimap-panel, .camera-hud, .lineage-banner, .help-hint, .crafted-dot-btn")) {
        return;
      }
      clearHoverPreview();
      const nodeEl = ev.target.closest(".tree-node");
      if (nodeEl) {
        const node = NODE_BY_UID.get(nodeEl.dataset.uid);
        if (node) selectNode(node, { pan: false, openDrawer: true });
      } else {
        clearSelection(true);
      }
    });

    viewportEl.addEventListener("dblclick", (ev) => {
      if (ev.target.closest(".minimap-panel, .camera-hud, .lineage-banner, .help-hint, .crafted-dot-btn")) {
        return;
      }
      const nodeEl = ev.target.closest(".tree-node");
      if (nodeEl) {
        const node = NODE_BY_UID.get(nodeEl.dataset.uid);
        if (node && node.kind === "item") {
          selectNode(node, {
            pan: true,
            openDrawer: true,
            scale: Math.min(MAX_SCALE, Math.max(1.05, state.camera.scale * 1.35)),
          });
          return;
        }
      }
      zoomAtClientPoint(ev.clientX, ev.clientY, 1.45, true);
    });

    viewportEl.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        clearHoverPreview();
        const factor = ev.deltaY < 0 ? 1.13 : 1 / 1.13;
        zoomAtClientPoint(ev.clientX, ev.clientY, factor, false);
      },
      { passive: false }
    );

    // View tabs, Scope switcher, Hero filter, Compact toggle
    viewTabTreeEl.addEventListener("click", () => setViewMode("tree"));
    viewTabCardsEl.addEventListener("click", () => setViewMode("cards"));
    viewTabHeroesEl.addEventListener("click", () => setViewMode("heroes"));

    // Clicking empty background in Browse Cards closes the inspector drawer
    cardsViewEl.addEventListener("click", (ev) => {
      if (!ev.target.closest(".gallery-card")) closeInspector();
    });

    lineageHeroesBtnEl.addEventListener("click", () => {
      const iid = lineageHeroesBtnEl.dataset.itemId;
      if (iid) openHeroMatcherForItem(iid);
    });

    hmItemSearchEl.addEventListener("input", () => {
      state.hmSearchQuery = hmItemSearchEl.value;
      renderHeroMatcherPicker();
    });

    hmTierTabsEl.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".mini-filter");
      if (!btn) return;
      state.hmTierFilter = btn.dataset.hmTier;
      hmTierTabsEl.querySelectorAll(".mini-filter").forEach((b) => b.classList.toggle("active", b === btn));
      renderHeroMatcherPicker();
    });

    scopeSwitcherEl.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".scope-btn");
      if (btn) setScope(btn.dataset.scope, true);
    });

    heroPickerBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (heroPickerMenuEl.hidden) openHeroPicker();
      else closeHeroPicker();
    });

    heroPickerClearEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      setHeroFilter("");
    });

    heroPickerSearchEl.addEventListener("input", () => {
      renderHeroPickerList(heroPickerSearchEl.value);
    });

    heroPickerSearchEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        closeHeroPicker();
        heroPickerBtnEl.focus();
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const firstOpt = heroPickerListEl.querySelector(".hero-opt");
        if (firstOpt) firstOpt.click();
      }
    });

    layoutModeToggleEl.addEventListener("click", () => {
      setLayoutMode(state.layoutMode === "star" ? "linear" : "star", true);
    });

    treeCompactToggleEl.addEventListener("click", () => setCompactTree(!state.compactTree, true));

    cardsStatusFilterEl.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".mini-filter");
      if (!btn) return;
      state.cardsStatusFilter = btn.dataset.filter;
      cardsStatusFilterEl.querySelectorAll(".mini-filter").forEach((b) => b.classList.toggle("active", b === btn));
      renderCardsView();
    });

    helpHintCloseEl.addEventListener("click", () => {
      helpHintEl.hidden = true;
    });

    // Minimap
    let miniDragging = false;
    minimapBodyEl.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      miniDragging = true;
      minimapBodyEl.setPointerCapture(ev.pointerId);
      panToMinimapEvent(ev);
    });
    minimapBodyEl.addEventListener("pointermove", (ev) => {
      if (miniDragging) panToMinimapEvent(ev);
    });
    minimapBodyEl.addEventListener("pointerup", () => {
      miniDragging = false;
    });
    minimapToggleEl.addEventListener("click", () => {
      const collapsed = minimapPanelEl.classList.toggle("collapsed");
      minimapToggleEl.textContent = collapsed ? "+" : "−";
    });

    // Camera HUD
    zoomInBtnEl.addEventListener("click", () => {
      const rect = viewportEl.getBoundingClientRect();
      zoomAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.25, true);
    });
    zoomOutBtnEl.addEventListener("click", () => {
      const rect = viewportEl.getBoundingClientRect();
      zoomAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, 1 / 1.25, true);
    });
    fitViewBtnEl.addEventListener("click", () => fitEntireTree(460));
    resetViewBtnEl.addEventListener("click", () => {
      clearSelection(true);
      setHeroFilter("");
      state.searchQuery = "";
      searchInputEl.value = "";
      searchClearEl.hidden = true;
      searchKbdEl.hidden = false;
      closeSearchDropdown();
      focusBranch("all", 480);
    });

    lineageClearBtnEl.addEventListener("click", () => {
      if (state.selectedUid) clearSelection(true);
      else setHeroFilter("");
    });

    branchPillsEl.addEventListener("click", (ev) => {
      const pill = ev.target.closest(".branch-pill");
      if (pill) focusBranch(pill.dataset.branch, 500);
    });

    // Search
    searchInputEl.addEventListener("focus", () => renderSearchDropdown(searchInputEl.value));
    searchInputEl.addEventListener("input", () => {
      state.searchQuery = searchInputEl.value;
      renderSearchDropdown(searchInputEl.value);
      if (state.viewMode === "cards") renderCardsView();
    });
    searchInputEl.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (state.searchResults.length > 0) {
          state.searchActiveIdx = (state.searchActiveIdx + 1) % state.searchResults.length;
          updateSearchActiveRow();
        }
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (state.searchResults.length > 0) {
          state.searchActiveIdx = (state.searchActiveIdx - 1 + state.searchResults.length) % state.searchResults.length;
          updateSearchActiveRow();
        }
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const chosen = state.searchResults[state.searchActiveIdx] || state.searchResults[0];
        if (chosen) chooseSearchResult(chosen);
      } else if (ev.key === "Escape") {
        closeSearchDropdown();
        searchInputEl.blur();
      }
    });
    searchClearEl.addEventListener("click", () => {
      state.searchQuery = "";
      searchInputEl.value = "";
      searchClearEl.hidden = true;
      searchKbdEl.hidden = false;
      renderSearchDropdown("");
      if (state.viewMode === "cards") renderCardsView();
      searchInputEl.focus();
    });

    // Achievement Popover
    achievementBtnEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const willOpen = achPopoverEl.hidden;
      achPopoverEl.hidden = !willOpen;
      achievementBtnEl.setAttribute("aria-expanded", String(willOpen));
    });
    achPopCloseEl.addEventListener("click", () => {
      achPopoverEl.hidden = true;
      achievementBtnEl.setAttribute("aria-expanded", "false");
    });
    clearCraftedBtnEl.addEventListener("click", () => {
      if (state.crafted.size === 0) return;
      state.crafted.clear();
      saveCrafted(state.crafted);
      syncCraftedUI();
      if (state.selectedItemId && document.body.classList.contains("inspector-open")) {
        openInspector(NODE_BY_UID.get(state.selectedUid) || { uid: `virtual_${state.selectedItemId}`, itemId: state.selectedItemId, depth: 2 });
      }
    });

    document.addEventListener("click", (ev) => {
      if (!ev.target.closest("#searchWrap")) closeSearchDropdown();
      if (!ev.target.closest("#heroPickerWrap")) closeHeroPicker();
      if (!ev.target.closest(".topbar-right")) {
        achPopoverEl.hidden = true;
        achievementBtnEl.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", (ev) => {
      const inInput =
        document.activeElement === searchInputEl ||
        document.activeElement === heroPickerSearchEl ||
        document.activeElement === hmItemSearchEl;
      if (ev.key === "/" && !inInput) {
        ev.preventDefault();
        searchInputEl.focus();
        searchInputEl.select();
        return;
      }
      if (inInput) return;

      if (ev.key === "Escape") {
        if (!heroPickerMenuEl.hidden) {
          closeHeroPicker();
        } else if (!achPopoverEl.hidden) {
          achPopoverEl.hidden = true;
          achievementBtnEl.setAttribute("aria-expanded", "false");
        } else {
          clearSelection(true);
        }
      } else if (ev.key === "+" || ev.key === "=") {
        const rect = viewportEl.getBoundingClientRect();
        zoomAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.22, true);
      } else if (ev.key === "-") {
        const rect = viewportEl.getBoundingClientRect();
        zoomAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, 1 / 1.22, true);
      } else if (ev.key === "0") {
        fitEntireTree(420);
      }
    });

    window.addEventListener("resize", () => updateMinimapViewport());
  }

  /* ------------------------------------------------------------------------
     14. DIAGNOSTICS & BOOTSTRAP
     ------------------------------------------------------------------------ */

  function verifyNoOverlaps() {
    const overlaps = [];
    for (let i = 0; i < ALL_NODES.length; i++) {
      const a = ALL_NODES[i];
      for (let j = i + 1; j < ALL_NODES.length; j++) {
        const b = ALL_NODES[j];
        if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) {
          overlaps.push([a.uid, b.uid]);
        }
      }
    }
    return overlaps;
  }

  window.__ANTIQUES_ATLAS__ = {
    getStats: () => ({
      scope: state.scope,
      totalCatalogItems: Object.keys(ITEMS).length - 1,
      totalShopCraftables: TOTAL_SHOP_CRAFTABLES,
      totalNodes: ALL_NODES.length,
      totalEdges: ALL_EDGES.length,
      finishedAntiques: ALL_FINISHED_ANTIQUES.length,
      intermediates: Object.values(ITEMS).filter((i) => i.tier === "intermediate").length,
      heroes: HEROES.length,
      worldWidth: WORLD_W,
      worldHeight: WORLD_H,
      overlaps: verifyNoOverlaps(),
    }),
    setScope,
    setViewMode,
    setHeroFilter,
    selectItemById,
    focusBranch,
    fitEntireTree,
  };

  function init() {
    populateHeroFilter();
    renderBranchPills();
    computeTreeData();
    renderTree();
    syncCraftedUI();
    bindEvents();
    focusReadableStart(0);
    renderMinimap();
  }

  init();
})();
