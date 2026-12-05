/**
 * SSS Lookbook 前端交互与导演工坊引擎
 *
 * 视觉体系：International Editorial Gallery (gallery) × Cinema Noir (noir)
 * 核心特性：
 * 1. 非对称画报封面舞台 + 实时可交互主编推荐分镜卡
 * 2. 12 大创作场景真实高清配图画册长廊（跨条件动态命中计数）
 * 3. 杂志级图文混排网格（跨 2 列主编图文特辑大卡 + 内嵌微型时间轴/标签的高完成度配方卡）
 * 4. 完整方案 C 工作台：三视图详情弹窗、变量改词与平台语法、IndexedDB 本地成图对照、脚本篮导出、全量备份与 ⌘K 命令面板
 */
(function () {
  "use strict";

  const DATA = window.PROMPT_DATA;
  const Storage = window.SSSStorage;
  if (!DATA || !Array.isArray(DATA.prompts) || !Storage) {
    return;
  }

  const PAGE_SIZE = 28;
  const THEME_KEY_V2 = "sss_lookbook_theme_v2";

  // 12 大创作场景专属高清艺术摄影/概念封面映射
  const CATEGORY_VISUALS = {
    全部: { src: "assets/visuals/hero-editorial.jpg", pos: "center center" },
    通用提示词: { src: "assets/visuals/cat-remix.jpg", pos: "center center" },
    视频分镜: { src: "assets/visuals/cat-cinema.jpg", pos: "center center" },
    游戏角色: { src: "assets/visuals/cat-fantasy.jpg", pos: "center 28%" },
    写实摄影: { src: "assets/visuals/cat-portrait.jpg", pos: "center 25%" },
    图生图适配: { src: "assets/visuals/cat-manga.jpg", pos: "center 25%" },
    卡牌卡面: { src: "assets/visuals/cat-cards.jpg", pos: "center center" },
    分镜脚本: { src: "assets/visuals/cat-ink.jpg", pos: "center center" },
    书法水墨: { src: "assets/visuals/cat-ink.jpg", pos: "left center" },
    图片编辑: { src: "assets/visuals/cat-portrait.jpg", pos: "center 45%" },
    音乐配乐: { src: "assets/visuals/cat-remix.jpg", pos: "right center" },
    漫画: { src: "assets/visuals/cat-manga.jpg", pos: "center 25%" },
    "SD 系列": { src: "assets/visuals/cat-fantasy.jpg", pos: "center 55%" },
  };

  function getCategoryVisual(catName) {
    return CATEGORY_VISUALS[catName] || CATEGORY_VISUALS["全部"];
  }

  // =========================================================================
  // 工具与结构读取辅助函数
  // =========================================================================
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function formatSerial(id) {
    if (String(id).startsWith("custom_")) {
      return "MY." + String(id).slice(-4).toUpperCase();
    }
    return "NO." + String(id).padStart(4, "0");
  }

  function isEditableTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  function readLookbookTheme() {
    try {
      const val = localStorage.getItem(THEME_KEY_V2);
      return val === "noir" ? "noir" : "gallery";
    } catch (_) {
      return "gallery";
    }
  }

  function writeLookbookTheme(val) {
    try {
      localStorage.setItem(THEME_KEY_V2, val);
    } catch (_) {}
  }

  function getDimsItems(p) {
    if (!p || !p.dimensions) return [];
    if (Array.isArray(p.dimensions)) return p.dimensions;
    if (Array.isArray(p.dimensions.items)) return p.dimensions.items;
    return [];
  }

  function getTimelineInfo(p) {
    const tl = p && p.timeline;
    if (!tl || !Array.isArray(tl.shots) || !tl.shots.length) return null;
    const shots = tl.shots;
    const totalSec =
      tl.totalSec != null
        ? tl.totalSec
        : tl.totalSeconds != null
        ? tl.totalSeconds
        : shots.reduce((acc, s) => acc + (s.dur || s.duration || 3), 0);
    return {
      preface: tl.preface || "",
      totalSec,
      shotCount: shots.length,
      shots,
    };
  }

  function detectTimeline(text) {
    if (!text) return null;
    const re = /(?:^|\n)\s*((?:第\s*)?\d+(?:\s*[-~—到至]\s*\d+)?\s*(?:秒|s|S))\s*[：:.\-—]?\s*/g;
    const matches = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push({ index: m.index, end: re.lastIndex, label: m[1].trim() });
    }
    if (matches.length < 2) return null;
    const preface = text.slice(0, matches[0].index).trim();
    const shots = matches.map((item, idx) => {
      const nextStart = idx + 1 < matches.length ? matches[idx + 1].index : text.length;
      const numPair = item.label.match(/(\d+)(?:\s*[-~—到至]\s*(\d+))?/);
      let duration = 3;
      if (numPair) {
        const a = parseInt(numPair[1], 10);
        const b = numPair[2] ? parseInt(numPair[2], 10) : a + 2;
        duration = Math.max(1, b - a + 1);
      }
      return {
        label: item.label,
        dur: duration,
        text: text.slice(item.end, nextStart).trim(),
      };
    });
    const totalSec = shots.reduce((acc, s) => acc + s.dur, 0);
    return { preface, totalSec, shots };
  }

  function detectDimensions(text) {
    if (!text) return null;
    const re = /【([^【】\n]{1,14})】/g;
    const matches = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push({ index: m.index, end: re.lastIndex, name: m[1].trim() });
    }
    if (matches.length < 3) return null;
    const items = matches
      .map((item, idx) => {
        const nextStart = idx + 1 < matches.length ? matches[idx + 1].index : text.length;
        return {
          name: item.name,
          text: text.slice(item.end, nextStart).trim(),
        };
      })
      .filter((d) => d.text.length > 0);
    return items.length >= 3 ? { intro: "", items } : null;
  }

  function detectRefs(text) {
    if (!text) return [];
    const found = text.match(/@图片\d+/g) || [];
    return Array.from(new Set(found));
  }

  // =========================================================================
  // 全局应用状态
  // =========================================================================
  const state = {
    theme: readLookbookTheme(),
    category: "全部",
    family: "",
    tag: "",
    modelExact: "",
    capability: "", // "" | "timeline" | "refs" | "dims" | "featured"
    scope: "all",   // "all" | "fav" | "custom" | "hascover"
    query: "",
    sort: "recommended",
    shown: PAGE_SIZE,
    spotlightIdx: 0,
    spotlightId: null,
    favorites: Storage.getFavorites(),
    cart: Storage.getCart(),
    usage: Storage.getUsage(),
    customPrompts: Storage.getCustomPrompts(),
    searchHistory: Storage.getSearchHistory(),
    allPrompts: [],
    filtered: [],
    // 弹窗工坊状态
    activeItem: null,
    activeIndex: -1,
    activeTab: "text",
    copyMode: "clean",
    mixerOpen: false,
    coverZoneOpen: false,
    varValues: {},
    platform: "none",
    addons: new Set(),
    dimToggles: new Set(),
    // ⌘K 状态
    cmdkOpen: false,
    cmdkItems: [],
    cmdkIndex: 0,
  };

  // =========================================================================
  // DOM 缓存
  // =========================================================================
  const dom = {
    channelNav: $("channel-nav"),
    chAllCnt: $("ch-all-cnt"),
    chTimelineCnt: $("ch-timeline-cnt"),
    chRefsCnt: $("ch-refs-cnt"),
    chDimsCnt: $("ch-dims-cnt"),
    chFavCnt: $("ch-fav-cnt"),
    cmdkBtn: $("cmdk-btn"),
    cartTopBtn: $("cart-top-btn"),
    cartCountBadge: $("cart-count-badge"),
    themeSwitchBtn: $("theme-switch-btn"),
    themeSwitchLabel: $("theme-switch-label"),
    randomBtn: $("random-btn"),
    // Hero & Spotlight
    search: $("search"),
    clearSearch: $("clear-search"),
    searchHistoryPop: $("search-history-pop"),
    historyList: $("history-list"),
    clearHistoryBtn: $("clear-history-btn"),
    quickPrompts: $("quick-prompts"),
    statTotal: $("stat-total"),
    statShots: $("stat-shots"),
    createBtn: $("create-btn"),
    heroStageImg: $("hero-stage-img"),
    spotlightCard: $("spotlight-card"),
    spotlightSerial: $("spotlight-serial"),
    spotlightCat: $("spotlight-cat"),
    spotlightBadge: $("spotlight-badge"),
    spotlightShuffle: $("spotlight-shuffle"),
    spotlightTitle: $("spotlight-title"),
    spotlightExcerpt: $("spotlight-excerpt"),
    spotlightModel: $("spotlight-model"),
    spotlightOpen: $("spotlight-open"),
    // Lookbook Strip
    lookbookStrip: $("lookbook-strip"),
    stripLeft: $("strip-left"),
    stripRight: $("strip-right"),
    // Feed & Filter
    library: $("library"),
    resultsMeta: $("results-meta"),
    activeFilters: $("active-filters"),
    filterPopBtn: $("filter-pop-btn"),
    filterPopLabel: $("filter-pop-label"),
    filterPop: $("filter-pop"),
    familyList: $("family-list"),
    clearFamBtn: $("clear-fam-btn"),
    hotTags: $("hot-tags"),
    clearTagBtn: $("clear-tag-btn"),
    personalViews: $("personal-views"),
    grid: $("grid"),
    empty: $("empty"),
    emptyTitle: $("empty-title"),
    emptyDesc: $("empty-desc"),
    resetBtn: $("reset-btn"),
    loadWrap: $("load-wrap"),
    loadMore: $("load-more"),
    loadRemaining: $("load-remaining"),
    // Modal
    modal: $("modal"),
    modalBackdrop: $("modal-backdrop"),
    modalCat: $("modal-cat"),
    modalSerial: $("modal-serial"),
    modalModel: $("modal-model"),
    modalModality: $("modal-modality"),
    modalSection: $("modal-section"),
    modalTitle: $("modal-title"),
    modalShare: $("modal-share"),
    modalCartBtn: $("modal-cart-btn"),
    modalFav: $("modal-fav"),
    modalDeleteCustom: $("modal-delete-custom"),
    modalClose: $("modal-close"),
    studioTabs: $("studio-tabs"),
    tabTimeline: $("tab-timeline"),
    tabDims: $("tab-dims"),
    coverUploadTrigger: $("cover-upload-trigger"),
    coverFileInput: $("cover-file-input"),
    coverZone: $("cover-zone"),
    coverPreviewWrap: $("cover-preview-wrap"),
    coverPreviewImg: $("cover-preview-img"),
    coverReplaceBtn: $("cover-replace-btn"),
    coverRemoveBtn: $("cover-remove-btn"),
    coverDropzone: $("cover-dropzone"),
    mixerToggle: $("mixer-toggle"),
    mixerDrawer: $("mixer-drawer"),
    mixerVars: $("mixer-vars"),
    platformChips: $("platform-chips"),
    addonChips: $("addon-chips"),
    saveVariantBtn: $("save-variant-btn"),
    mixerReset: $("mixer-reset"),
    modalBody: $("modal-body"),
    paneText: $("pane-text"),
    paneTimeline: $("pane-timeline"),
    paneDims: $("pane-dims"),
    modalPrev: $("modal-prev"),
    modalNext: $("modal-next"),
    modalIndex: $("modal-index"),
    modalShuffle: $("modal-shuffle"),
    modalCount: $("modal-count"),
    modeClean: $("mode-clean"),
    modeRaw: $("mode-raw"),
    modalCopy: $("modal-copy"),
    // Cart Drawer
    cartDrawer: $("cart-drawer"),
    cartBackdrop: $("cart-backdrop"),
    cartClose: $("cart-close"),
    cartList: $("cart-list"),
    cartCopyAll: $("cart-copy-all"),
    cartExportMd: $("cart-export-md"),
    cartExportJson: $("cart-export-json"),
    cartClear: $("cart-clear"),
    // Create & Backup
    createModal: $("create-modal"),
    createBackdrop: $("create-backdrop"),
    createClose: $("create-close"),
    createCancel: $("create-cancel"),
    createForm: $("create-form"),
    newTitle: $("new-title"),
    newCat: $("new-cat"),
    newModel: $("new-model"),
    newTags: $("new-tags"),
    newContent: $("new-content"),
    backupExportBtn: $("backup-export-btn"),
    backupImportBtn: $("backup-import-btn"),
    backupFileInput: $("backup-file-input"),
    // CmdK
    cmdkModal: $("cmdk-modal"),
    cmdkBackdrop: $("cmdk-backdrop"),
    cmdkInput: $("cmdk-input"),
    cmdkResults: $("cmdk-results"),
    // Floating
    toTop: $("to-top"),
    toast: $("toast"),
  };

  // =========================================================================
  // 轻提示 / 剪贴板 / 下载
  // =========================================================================
  let toastTimer = null;
  function showToast(msg) {
    if (!dom.toast) return;
    dom.toast.textContent = msg;
    dom.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove("show"), 2000);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // =========================================================================
  // 主题切换（画廊暖白 gallery × 暗房黑金 noir）
  // =========================================================================
  function applyTheme(themeName, silent) {
    const t = themeName === "noir" ? "noir" : "gallery";
    state.theme = t;
    document.documentElement.setAttribute("data-theme", t);
    writeLookbookTheme(t);
    if (dom.themeSwitchLabel) {
      dom.themeSwitchLabel.textContent = t === "gallery" ? "暗房模式" : "画廊模式";
    }
    if (!silent) {
      showToast(t === "gallery" ? "已切换至现代画廊暖白模式" : "已切换至暗房胶片模式");
    }
  }

  // =========================================================================
  // 数据融合与过滤
  // =========================================================================
  function rebuildAllPrompts() {
    const customList = state.customPrompts.map((p, idx) => ({
      ...p,
      id: String(p.id),
      isCustom: true,
      family: p.family || "通用生态",
      modality: p.modality || "个人创作",
      tags: Array.isArray(p.tags) ? p.tags : [],
      refs: Array.isArray(p.refs) ? p.refs : detectRefs(p.cleanContent || p.content),
      quotes: Array.isArray(p.quotes) ? p.quotes : [],
      chars: (p.cleanContent || p.content || "").length,
      rawChars: (p.content || p.cleanContent || "").length,
      rank: -1000 - idx,
    }));

    const baseList = DATA.prompts.map((p) => ({
      ...p,
      id: String(p.id),
      isCustom: false,
    }));

    state.allPrompts = [...customList, ...baseList];
  }

  function findPromptById(id) {
    const key = String(id);
    return state.allPrompts.find((p) => p.id === key) || null;
  }

  function getCopyCount(id) {
    const rec = state.usage && state.usage[String(id)];
    if (!rec) return 0;
    return typeof rec === "number" ? rec : Number(rec.copies) || 0;
  }

  function parseQuery(raw) {
    const parts = (raw || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const include = [];
    const exclude = [];
    parts.forEach((tok) => {
      if (tok.startsWith("-") && tok.length > 1) {
        exclude.push(tok.slice(1));
      } else {
        include.push(tok);
      }
    });
    return { include, exclude };
  }

  function matchesPrompt(p, options) {
    const opts = options || {};
    const skipCategory = !!opts.skipCategory;

    if (!skipCategory && state.category !== "全部" && p.category !== state.category) {
      return false;
    }
    if (state.family && p.family !== state.family) {
      return false;
    }
    if (state.modelExact && p.model !== state.modelExact) {
      return false;
    }
    if (state.tag && !(p.tags && p.tags.includes(state.tag))) {
      return false;
    }
    if (state.capability === "timeline" && !getTimelineInfo(p)) {
      return false;
    }
    if (state.capability === "refs" && !(p.refs && p.refs.length > 0)) {
      return false;
    }
    if (state.capability === "dims" && getDimsItems(p).length < 3) {
      return false;
    }
    if (state.capability === "featured" && !p.featured) {
      return false;
    }
    if (state.scope === "fav" && !state.favorites.has(p.id) && !p.isCustom) {
      return false;
    }
    if (state.scope === "custom" && !p.isCustom) {
      return false;
    }
    if (state.scope === "hascover" && !Storage.getCover(p.id)) {
      return false;
    }

    const parsed = parseQuery(state.query);
    if (parsed.include.length || parsed.exclude.length) {
      const hay = (
        p.title + "\n" +
        p.category + "\n" +
        p.model + "\n" +
        (p.section || "") + "\n" +
        (p.tags ? p.tags.join(" ") : "") + "\n" +
        (p.cleanContent || p.content || "")
      ).toLowerCase();

      for (let i = 0; i < parsed.include.length; i++) {
        if (!hay.includes(parsed.include[i])) return false;
      }
      for (let i = 0; i < parsed.exclude.length; i++) {
        if (hay.includes(parsed.exclude[i])) return false;
      }
    }
    return true;
  }

  function computeFiltered() {
    const list = state.allPrompts.filter((p) => matchesPrompt(p, { skipCategory: false }));
    if (state.sort === "recommended") {
      list.sort((a, b) => (a.rank || 99999) - (b.rank || 99999));
    } else if (state.sort === "default") {
      list.sort((a, b) => {
        if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
        return Number(a.id) - Number(b.id);
      });
    } else if (state.sort === "long") {
      list.sort((a, b) => (b.chars || 0) - (a.chars || 0));
    } else if (state.sort === "frequent") {
      list.sort((a, b) => {
        const ua = getCopyCount(a.id);
        const ub = getCopyCount(b.id);
        if (ub !== ua) return ub - ua;
        return (a.rank || 99999) - (b.rank || 99999);
      });
    }
    state.filtered = list;
  }

  function computeDynamicCategoryCounts() {
    const counts = { 全部: 0 };
    (DATA.categories || []).forEach((c) => {
      counts[c.name] = 0;
    });
    state.allPrompts.forEach((p) => {
      if (matchesPrompt(p, { skipCategory: true })) {
        counts["全部"] += 1;
        counts[p.category] = (counts[p.category] || 0) + 1;
      }
    });
    return counts;
  }

  // =========================================================================
  // 首屏右侧：主编精选画报舞台（Spotlight Stage）
  // =========================================================================
  function getSpotlightPool() {
    const pool = state.allPrompts.filter(
      (p) => p.featured || getTimelineInfo(p) || getDimsItems(p).length >= 3
    );
    return pool.length ? pool : state.allPrompts;
  }

  function renderSpotlight(useHeroCover) {
    const pool = getSpotlightPool();
    if (!pool.length) return;
    const item = pool[state.spotlightIdx % pool.length];
    state.spotlightId = item.id;

    const tl = getTimelineInfo(item);
    const dims = getDimsItems(item);
    const customCover = Storage.getCover(item.id);
    const stageVis = useHeroCover
      ? CATEGORY_VISUALS["全部"]
      : getCategoryVisual(item.category);

    if (dom.heroStageImg) {
      dom.heroStageImg.src = customCover || stageVis.src;
      dom.heroStageImg.style.objectPosition = stageVis.pos || "center";
    }
    if (dom.spotlightSerial) dom.spotlightSerial.textContent = formatSerial(item.id);
    if (dom.spotlightCat) dom.spotlightCat.textContent = item.category;

    let badgeText = "主编精选";
    if (tl) badgeText = `${tl.totalSec}s · ${tl.shotCount} 镜`;
    else if (dims.length >= 3) badgeText = `${dims.length} 维结构`;
    else if (item.refs && item.refs.length) badgeText = `${item.refs.length} 图参考`;
    if (dom.spotlightBadge) dom.spotlightBadge.textContent = badgeText;

    if (dom.spotlightTitle) dom.spotlightTitle.textContent = item.title;
    if (dom.spotlightExcerpt) {
      dom.spotlightExcerpt.textContent = (item.cleanContent || item.content || "")
        .replace(/\s+/g, " ")
        .slice(0, 96);
    }
    if (dom.spotlightModel) {
      dom.spotlightModel.textContent = `${item.model || item.family} · ${item.chars} 字`;
    }
  }

  // =========================================================================
  // 顶栏计数 & 12 大场景视觉画册长廊渲染
  // =========================================================================
  function updateMastheadAndStats() {
    let timelineCnt = 0;
    let refsCnt = 0;
    let dimsCnt = 0;

    state.allPrompts.forEach((p) => {
      if (getTimelineInfo(p)) timelineCnt += 1;
      if (p.refs && p.refs.length > 0) refsCnt += 1;
      if (getDimsItems(p).length >= 3) dimsCnt += 1;
    });

    const totalStr = state.allPrompts.length.toLocaleString("zh-CN");
    if (dom.chAllCnt) dom.chAllCnt.textContent = totalStr;
    if (dom.chTimelineCnt) dom.chTimelineCnt.textContent = timelineCnt;
    if (dom.chRefsCnt) dom.chRefsCnt.textContent = refsCnt;
    if (dom.chDimsCnt) dom.chDimsCnt.textContent = dimsCnt;

    const personalSet = new Set(state.favorites);
    state.customPrompts.forEach((p) => personalSet.add(String(p.id)));
    if (dom.chFavCnt) dom.chFavCnt.textContent = personalSet.size;

    if (dom.statTotal) dom.statTotal.textContent = totalStr;
    if (dom.statShots) dom.statShots.textContent = timelineCnt;
    if (dom.cartCountBadge) dom.cartCountBadge.textContent = state.cart.length;

    // 同步顶栏频道高亮
    if (dom.channelNav) {
      let activeChannel = "all";
      if (state.scope === "fav") activeChannel = "fav";
      else if (state.capability) activeChannel = state.capability;
      dom.channelNav.querySelectorAll(".channel-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.channel === activeChannel);
      });
    }

    // 同步首屏快捷热词高亮
    if (dom.quickPrompts) {
      dom.quickPrompts.querySelectorAll("[data-quick-tag]").forEach((chip) => {
        chip.classList.toggle("active", state.tag === chip.dataset.quickTag);
      });
    }
  }

  function renderLookbookStrip() {
    if (!dom.lookbookStrip) return;
    const counts = computeDynamicCategoryCounts();
    const cards = [
      { name: "全部", label: "全部画册", count: counts["全部"] || 0 },
      ...(DATA.categories || []).map((c) => ({
        name: c.name,
        label: c.name,
        count: counts[c.name] || 0,
      })),
    ];

    dom.lookbookStrip.innerHTML = cards
      .map((c) => {
        const vis = getCategoryVisual(c.name);
        const cls = [
          "lookbook-card",
          state.category === c.name ? "active" : "",
          c.count === 0 ? "is-zero" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `
          <button type="button" class="${cls}" data-lookbook-cat="${escapeHtml(c.name)}" role="tab" aria-selected="${state.category === c.name}">
            <div class="lb-visual">
              <img src="${vis.src}" alt="${escapeHtml(c.label)}" style="object-position:${vis.pos}" loading="lazy" />
            </div>
            <div class="lb-info">
              <span class="lb-name">${escapeHtml(c.label)}</span>
              <span class="lb-count">${c.count}</span>
            </div>
          </button>
        `;
      })
      .join("");
  }

  function renderFilterPopover() {
    let activeCnt = 0;
    if (state.family) activeCnt += 1;
    if (state.tag) activeCnt += 1;
    if (state.scope !== "all") activeCnt += 1;

    if (dom.filterPopLabel) {
      dom.filterPopLabel.textContent =
        activeCnt > 0 ? `模型与风格筛选 (${activeCnt})` : "模型与风格筛选";
    }
    if (dom.filterPopBtn) {
      dom.filterPopBtn.classList.toggle("has-active", activeCnt > 0);
    }

    if (dom.familyList) {
      dom.familyList.innerHTML = (DATA.families || [])
        .map((f) => {
          const active = state.family === f.name ? " active" : "";
          return `<button type="button" class="pop-chip${active}" data-pick-fam="${escapeHtml(f.name)}">${escapeHtml(f.name)} (${f.count})</button>`;
        })
        .join("");
    }

    if (dom.hotTags) {
      dom.hotTags.innerHTML = (DATA.hotTags || DATA.topTags || [])
        .slice(0, 14)
        .map((t) => {
          const active = state.tag === t.name ? " active" : "";
          return `<button type="button" class="pop-chip${active}" data-pick-tag="${escapeHtml(t.name)}">#${escapeHtml(t.name)}</button>`;
        })
        .join("");
    }

    if (dom.personalViews) {
      dom.personalViews.querySelectorAll("[data-scope-pick]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.scopePick === state.scope);
      });
    }
  }

  function renderActiveFilterChips() {
    if (!dom.activeFilters) return;
    const chips = [];
    if (state.category !== "全部") chips.push({ label: `场景：${state.category}`, key: "category" });
    if (state.capability) {
      const map = {
        timeline: "视频时间轴",
        refs: "多图参考",
        dims: "多维拼装",
        featured: "高分精选",
      };
      chips.push({ label: map[state.capability] || state.capability, key: "capability" });
    }
    if (state.scope !== "all") {
      const map = { fav: "收藏与创作", custom: "我的创作", hascover: "已绑本地出图" };
      chips.push({ label: map[state.scope] || state.scope, key: "scope" });
    }
    if (state.family) chips.push({ label: `模型族：${state.family}`, key: "family" });
    if (state.modelExact) chips.push({ label: `模型：${state.modelExact}`, key: "modelExact" });
    if (state.tag) chips.push({ label: `#${state.tag}`, key: "tag" });
    if (state.query.trim()) chips.push({ label: `关键词：${state.query.trim()}`, key: "query" });

    if (!chips.length) {
      dom.activeFilters.innerHTML = "";
      return;
    }

    dom.activeFilters.innerHTML =
      chips
        .map(
          (c) =>
            `<button type="button" class="filter-tag" data-clear-filter="${c.key}">${escapeHtml(c.label)} ×</button>`
        )
        .join("") +
      `<button type="button" class="filter-tag" data-clear-filter="all">清空筛选</button>`;
  }

  function renderSearchHistory() {
    if (!dom.historyList || !dom.searchHistoryPop) return;
    if (!state.searchHistory.length) {
      dom.searchHistoryPop.hidden = true;
      return;
    }
    dom.historyList.innerHTML = state.searchHistory
      .map(
        (term) =>
          `<button type="button" class="pop-chip" data-history-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`
      )
      .join("");
  }

  // =========================================================================
  // 杂志级图文混排配方画廊渲染
  // =========================================================================
  function highlightTerms(text, terms) {
    let html = escapeHtml(text);
    if (!terms || !terms.length) return html;
    terms.forEach((term) => {
      if (!term) return;
      const re = new RegExp(`(${escapeRegExp(escapeHtml(term))})`, "gi");
      html = html.replace(re, "<mark>$1</mark>");
    });
    return html;
  }

  function buildCardStructureBlock(p, tl, dims) {
    if (tl) {
      const segs = tl.shots
        .slice(0, 8)
        .map((s) => `<div class="mini-tl-seg" style="flex:${Math.max(1, s.dur || 3)}"></div>`)
        .join("");
      const firstLbl = tl.shots[0] ? tl.shots[0].label || "镜头1" : "";
      const lastLbl = tl.shots[tl.shots.length - 1] ? tl.shots[tl.shots.length - 1].label || "" : "";
      return `
        <div class="mini-timeline">
          <div class="mini-tl-bar">${segs}</div>
          <div class="mini-tl-labels">
            <span>${escapeHtml(firstLbl)} → ${escapeHtml(lastLbl)}</span>
            <span>共 ${tl.totalSec}s · ${tl.shotCount} 镜</span>
          </div>
        </div>
      `;
    }
    if (dims.length >= 3) {
      const chips = dims
        .slice(0, 4)
        .map((d) => `<span class="mini-tag">【${escapeHtml(d.name)}】</span>`)
        .join("");
      return `<div class="mini-tags">${chips}</div>`;
    }
    if (p.tags && p.tags.length) {
      const chips = p.tags
        .slice(0, 3)
        .map((t) => `<span class="mini-tag">#${escapeHtml(t)}</span>`)
        .join("");
      return `<div class="mini-tags">${chips}</div>`;
    }
    return "";
  }

  function renderCardHtml(p, index, includeTerms, totalShown) {
    const customCover = Storage.getCover(p.id);
    const catVis = getCategoryVisual(p.category);
    const isFav = state.favorites.has(p.id);
    const inCart = state.cart.includes(p.id);
    const used = getCopyCount(p.id);
    const tl = getTimelineInfo(p);
    const dims = getDimsItems(p);

    // 每隔 7 张（0, 7, 14, 21...）穿插 1 张跨 2 列的主编图文特辑大卡，形成杂志节奏！
    const isEditorialFeature = totalShown >= 4 && index % 7 === 0;

    let capHtml = "";
    if (p.isCustom) {
      capHtml = `<span class="card-cap card-cap-accent">个人创作</span>`;
    } else if (tl) {
      capHtml = `<span class="card-cap card-cap-accent">${tl.totalSec}s · ${tl.shotCount}镜</span>`;
    } else if (dims.length >= 3) {
      capHtml = `<span class="card-cap card-cap-blue">${dims.length}维拼装</span>`;
    } else if (p.refs && p.refs.length > 0) {
      capHtml = `<span class="card-cap card-cap-blue">${p.refs.length}图参考</span>`;
    } else if (p.featured) {
      capHtml = `<span class="card-cap card-cap-soft">精选配方</span>`;
    }

    const excerptLen = isEditorialFeature ? 175 : 128;
    const excerptSource = (p.cleanContent || p.content || "").replace(/\s+/g, " ").slice(0, excerptLen);
    const titleHtml = highlightTerms(p.title, includeTerms);
    const excerptHtml = highlightTerms(excerptSource, includeTerms);

    const metaParts = [p.model || p.family, `${p.chars} 字`];
    if (used > 0) metaParts.push(`已用 ${used}×`);

    const structureBlock = buildCardStructureBlock(p, tl, dims);
    const favButtonHtml = `
      <button type="button" class="fav-btn${isFav ? " is-fav" : ""}" data-fav-id="${escapeHtml(p.id)}" aria-label="收藏" title="${isFav ? "取消收藏" : "收藏"}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
      </button>
    `;

    const footHtml = `
      <div class="card-foot">
        <span class="card-meta" title="${escapeHtml(metaParts.join(" · "))}">${escapeHtml(metaParts.join(" · "))}</span>
        <div class="card-ops">
          <button type="button" class="card-pill${inCart ? " is-active" : ""}" data-cart-id="${escapeHtml(p.id)}">${inCart ? "已在篮" : "+ 入篮"}</button>
          <button type="button" class="card-pill" data-copy-id="${escapeHtml(p.id)}">复制</button>
        </div>
      </div>
    `;

    // 形态 A：跨 2 列的主编特辑图文横卡
    if (isEditorialFeature) {
      const heroImg = customCover || catVis.src;
      const ribbonLabel = customCover ? "MY VISUAL · 本地实拍" : `EDITOR’S PICK · ${p.category}`;
      return `
        <article class="card is-editorial" data-card-id="${escapeHtml(p.id)}">
          <div class="editorial-media">
            <img src="${heroImg}" alt="${escapeHtml(p.title)}" style="object-position:${catVis.pos}" loading="lazy" />
            <span class="editorial-ribbon">${escapeHtml(ribbonLabel)}</span>
          </div>
          <div class="card-body">
            <div class="card-head">
              <div class="card-head-left">
                <div class="card-id-stack">
                  <div class="card-cat-line">
                    <span class="card-cat">${escapeHtml(p.category)}</span>
                    <span class="card-serial">${escapeHtml(formatSerial(p.id))}</span>
                    ${capHtml}
                  </div>
                </div>
              </div>
              ${favButtonHtml}
            </div>
            <h3 class="card-title">${titleHtml}</h3>
            <p class="card-excerpt">${excerptHtml}</p>
            ${structureBlock}
            ${footHtml}
          </div>
        </article>
      `;
    }

    // 形态 B：标准导演配方卡（有本地出图则展示 16:9 大图，无本地图也自带 40x40 场景艺术缩略画框）
    return `
      <article class="card" data-card-id="${escapeHtml(p.id)}">
        ${
          customCover
            ? `<div class="card-cover"><img src="${customCover}" alt="${escapeHtml(p.title)}" loading="lazy" /></div>`
            : ""
        }
        <div class="card-body">
          <div class="card-head">
            <div class="card-head-left">
              ${
                !customCover
                  ? `<img class="card-thumb" src="${catVis.src}" alt="${escapeHtml(p.category)}" style="object-position:${catVis.pos}" loading="lazy" />`
                  : ""
              }
              <div class="card-id-stack">
                <div class="card-cat-line">
                  <span class="card-cat">${escapeHtml(p.category)}</span>
                  <span class="card-serial">${escapeHtml(formatSerial(p.id))}</span>
                </div>
                <div class="card-sub-meta">
                  ${capHtml || `<span class="card-serial">${escapeHtml(p.modality || "视觉配方")}</span>`}
                </div>
              </div>
            </div>
            ${favButtonHtml}
          </div>
          <h3 class="card-title">${titleHtml}</h3>
          <p class="card-excerpt">${excerptHtml}</p>
          ${structureBlock}
          ${footHtml}
        </div>
      </article>
    `;
  }

  function renderGrid() {
    const total = state.filtered.length;
    const slice = state.filtered.slice(0, state.shown);
    const parsed = parseQuery(state.query);

    if (dom.resultsMeta) {
      const catPrefix = state.category === "全部" ? "当前展出" : `${state.category} · 展出`;
      dom.resultsMeta.innerHTML = `${escapeHtml(catPrefix)} <strong>${total.toLocaleString("zh-CN")}</strong> 组配方`;
    }

    if (total === 0) {
      dom.grid.innerHTML = "";
      dom.empty.hidden = false;
      if (state.scope === "fav") {
        dom.emptyTitle.textContent = "收藏夹与个人创作暂空";
        dom.emptyDesc.textContent = "点击任意配方右上角的星标，或点击「＋ 新建」沉淀你的专属提示词";
      } else if (state.scope === "hascover") {
        dom.emptyTitle.textContent = "尚未绑定本地出图";
        dom.emptyDesc.textContent = "点开任意提示词进入导演工坊，拖入或 Ctrl+V 粘贴效果图即可建立实拍对照";
      } else {
        dom.emptyTitle.textContent = "未找到匹配的提示词配方";
        dom.emptyDesc.textContent = "尝试更换关键词，或清空当前筛选条件";
      }
      dom.loadWrap.hidden = true;
      return;
    }

    dom.empty.hidden = true;
    dom.grid.innerHTML = slice
      .map((p, idx) => renderCardHtml(p, idx, parsed.include, slice.length))
      .join("");

    const remaining = total - slice.length;
    if (remaining > 0) {
      dom.loadWrap.hidden = false;
      dom.loadRemaining.textContent = `剩余 ${remaining.toLocaleString("zh-CN")} 条`;
    } else {
      dom.loadWrap.hidden = true;
    }
  }

  function refreshAll(resetPaging) {
    if (resetPaging) state.shown = PAGE_SIZE;
    computeFiltered();
    updateMastheadAndStats();
    renderLookbookStrip();
    renderFilterPopover();
    renderActiveFilterChips();
    renderGrid();
  }

  function scrollToLibrary() {
    if (!dom.library) return;
    const top = dom.library.getBoundingClientRect().top + window.scrollY - 72;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  // =========================================================================
  // 详情导演工坊弹窗（正文 / 时间轴 / 多维拼装 / 本地效果图 / 改词与平台语法）
  // =========================================================================
  function extractVariables(p) {
    const vars = [];
    const seen = new Set();
    const refs = p.refs && p.refs.length ? p.refs : detectRefs(p.cleanContent || p.content);
    refs.forEach((r) => {
      if (!seen.has(r)) {
        seen.add(r);
        vars.push({ token: r, label: `参考图槽位 ${r}`, placeholder: `替换为具体主体，如：银甲女骑士` });
      }
    });
    const quotes = p.quotes || [];
    quotes.slice(0, 4).forEach((q) => {
      const token = q.length > 24 ? null : q;
      if (token && !seen.has(token)) {
        seen.add(token);
        vars.push({ token, label: `文本变量「${token}」`, placeholder: `输入替换文案` });
      }
    });
    return vars;
  }

  function buildComposedText(p) {
    if (!p) return "";
    let base = state.copyMode === "raw" ? p.content || p.cleanContent || "" : p.cleanContent || p.content || "";

    const dims = getDimsItems(p);
    if (dims.length >= 3 && state.dimToggles.size > 0) {
      const activeDims = dims.filter((d) => state.dimToggles.has(d.name));
      if (activeDims.length && activeDims.length < dims.length) {
        const intro = p.dimensions && p.dimensions.intro ? `${p.dimensions.intro}\n` : "";
        base = intro + activeDims.map((d) => `【${d.name}】${d.text}`).join("\n");
      }
    }

    Object.entries(state.varValues).forEach(([token, val]) => {
      const trimmed = (val || "").trim();
      if (trimmed) {
        base = base.split(token).join(trimmed);
      }
    });

    const addons = Array.from(state.addons);
    if (addons.length) {
      base = `${base.trim()}\n\n${addons.join("，")}`;
    }

    if (state.platform === "mj") {
      base = `${base.trim()} --ar 16:9 --v 6.1 --stylize 250`;
    } else if (state.platform === "seedance") {
      base = `【即梦 Seedance 视频指令】\n${base.trim()}\n运镜自然连贯，保持人物与场景光影一致性，高清电影质感。`;
    } else if (state.platform === "kling") {
      base = `【可灵 Kling 电影级生成】\n${base.trim()}\n动作流畅真实，物理细节准确，稳定镜头运动。`;
    } else if (state.platform === "flux") {
      base = `${base.trim()}\nRAW photo style, ultra-detailed texture, natural lighting, crisp focus.`;
    }

    return base;
  }

  function renderSyntaxHtml(text) {
    let html = escapeHtml(text);
    html = html.replace(/【([^【】\n]{1,16})】/g, '<span class="hl-tag">【$1】</span>');
    html = html.replace(
      /((?:第\s*)?\d+(?:\s*[-~—到至]\s*\d+)?\s*(?:秒|s|S))/g,
      '<span class="hl-time">$1</span>'
    );
    html = html.replace(/(@(?:图片|图|Image|image)\s*\d+)/g, '<span class="hl-ref">$1</span>');
    return html;
  }

  function renderModalPanes() {
    const p = state.activeItem;
    if (!p) return;

    const composed = buildComposedText(p);
    dom.paneText.innerHTML = renderSyntaxHtml(composed);
    dom.modalCount.textContent = `${composed.length.toLocaleString("zh-CN")} 字`;

    const tl = getTimelineInfo(p);
    if (tl) {
      const trackSegs = tl.shots
        .map((s) => {
          const flex = Math.max(1, s.dur || s.duration || 3);
          const lbl = s.label || s.time || "";
          return `<div class="tl-seg" style="flex:${flex}" title="${escapeHtml(lbl)}"></div>`;
        })
        .join("");

      const shotCards = tl.shots
        .map((s) => {
          let shotBody = s.text || "";
          Object.entries(state.varValues).forEach(([token, val]) => {
            if (val && val.trim()) shotBody = shotBody.split(token).join(val.trim());
          });
          const lbl = s.label || s.time || "";
          return `
            <div class="shot-card">
              <div class="shot-time">${escapeHtml(lbl)}</div>
              <div class="shot-text">${renderSyntaxHtml(shotBody)}</div>
            </div>
          `;
        })
        .join("");

      dom.paneTimeline.innerHTML = `
        ${tl.preface ? `<div class="tl-preface">${renderSyntaxHtml(tl.preface)}</div>` : ""}
        <div class="tl-track-header">
          <span>总时长约 ${tl.totalSec} 秒 · 共 ${tl.shotCount} 镜</span>
          <span>按时长占比可视化切分</span>
        </div>
        <div class="tl-track">${trackSegs}</div>
        <div class="tl-shots">${shotCards}</div>
      `;
    } else {
      dom.paneTimeline.innerHTML = "";
    }

    const dims = getDimsItems(p);
    if (dims.length >= 3) {
      const cards = dims
        .map((d) => {
          const isOn = state.dimToggles.has(d.name);
          return `
            <div class="dim-card${isOn ? "" : " off"}" data-dim-name="${escapeHtml(d.name)}" role="button" tabindex="0">
              <div class="dim-card-head">
                <span class="dim-name">【${escapeHtml(d.name)}】</span>
                <span class="dim-state">${isOn ? "已启用" : "已关闭"}</span>
              </div>
              <div class="dim-text">${escapeHtml(d.text)}</div>
            </div>
          `;
        })
        .join("");
      dom.paneDims.innerHTML = `
        <div class="dims-hint">点击模块自由开关，即可按需拼装正文并一键复制（已启用 ${state.dimToggles.size} / ${dims.length} 维）</div>
        <div class="dims-grid">${cards}</div>
      `;
    } else {
      dom.paneDims.innerHTML = "";
    }
  }

  function renderCoverZone() {
    const p = state.activeItem;
    if (!p) return;
    const cover = Storage.getCover(p.id);
    if (cover) {
      dom.coverZone.hidden = false;
      dom.coverPreviewWrap.hidden = false;
      dom.coverDropzone.hidden = true;
      dom.coverPreviewImg.src = cover;
      dom.coverUploadTrigger.textContent = "已绑本地出图";
      dom.coverUploadTrigger.classList.add("active");
    } else {
      dom.coverPreviewWrap.hidden = true;
      dom.coverUploadTrigger.textContent = "绑定本地出图";
      dom.coverUploadTrigger.classList.remove("active");
      if (state.coverZoneOpen) {
        dom.coverZone.hidden = false;
        dom.coverDropzone.hidden = false;
      } else {
        dom.coverZone.hidden = true;
        dom.coverDropzone.hidden = true;
      }
    }
  }

  function renderMixerVars(p) {
    const vars = extractVariables(p);
    if (!vars.length) {
      dom.mixerVars.innerHTML = "";
      return;
    }
    dom.mixerVars.innerHTML = vars
      .map(
        (v) => `
          <div class="var-field">
            <label>${escapeHtml(v.label)}</label>
            <input type="text" data-var-token="${escapeHtml(v.token)}" value="${escapeHtml(state.varValues[v.token] || "")}" placeholder="${escapeHtml(v.placeholder)}" />
          </div>
        `
      )
      .join("");
  }

  function setModalTab(tab) {
    state.activeTab = tab;
    dom.studioTabs.querySelectorAll(".studio-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    dom.paneText.hidden = tab !== "text";
    dom.paneTimeline.hidden = tab !== "timeline";
    dom.paneDims.hidden = tab !== "dims";
  }

  function syncModalActionStates() {
    const p = state.activeItem;
    if (!p) return;
    const isFav = state.favorites.has(p.id);
    const inCart = state.cart.includes(p.id);
    dom.modalFav.classList.toggle("is-fav", isFav);
    dom.modalFav.title = isFav ? "取消收藏" : "收藏";
    dom.modalCartBtn.classList.toggle("in-cart", inCart);
    dom.modalCartBtn.title = inCart ? "移出脚本篮" : "加入创作脚本篮";
    dom.modalDeleteCustom.hidden = !p.isCustom;
  }

  function openModal(id) {
    const p = findPromptById(id);
    if (!p) return;

    state.activeItem = p;
    state.activeIndex = state.filtered.findIndex((item) => item.id === p.id);
    state.varValues = {};
    state.platform = "none";
    state.addons = new Set();
    state.mixerOpen = false;
    state.coverZoneOpen = false;
    const dimsList = getDimsItems(p);
    state.dimToggles = new Set(dimsList.map((d) => d.name));

    dom.modalCat.textContent = p.category;
    dom.modalSerial.textContent = formatSerial(p.id);
    dom.modalModel.textContent = p.model || p.family || "通用";
    dom.modalModality.textContent = p.modality || "";
    if (p.section && p.section !== p.category) {
      dom.modalSection.textContent = p.section;
      dom.modalSection.hidden = false;
    } else {
      dom.modalSection.hidden = true;
    }
    dom.modalTitle.textContent = p.title;

    const hasTimeline = !!getTimelineInfo(p);
    const hasDims = dimsList.length >= 3;
    dom.tabTimeline.hidden = !hasTimeline;
    dom.tabDims.hidden = !hasDims;

    setModalTab(hasTimeline ? "timeline" : "text");

    dom.mixerDrawer.hidden = true;
    dom.mixerToggle.classList.remove("active");
    dom.platformChips.querySelectorAll(".m-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.platform === "none");
    });
    dom.addonChips.querySelectorAll(".m-chip").forEach((c) => c.classList.remove("active"));
    renderMixerVars(p);
    renderCoverZone();
    syncModalActionStates();

    const total = state.filtered.length;
    if (state.activeIndex >= 0 && total > 0) {
      dom.modalIndex.textContent = `${state.activeIndex + 1} / ${total}`;
      dom.modalPrev.disabled = state.activeIndex <= 0;
      dom.modalNext.disabled = state.activeIndex >= total - 1;
    } else {
      dom.modalIndex.textContent = "精选预览";
      dom.modalPrev.disabled = true;
      dom.modalNext.disabled = true;
    }

    dom.modeClean.classList.toggle("active", state.copyMode === "clean");
    dom.modeRaw.classList.toggle("active", state.copyMode === "raw");
    renderModalPanes();

    dom.modal.hidden = false;
    document.body.classList.add("modal-open");
    dom.modalBody.scrollTop = 0;

    try {
      const url = new URL(window.location.href);
      url.searchParams.set("id", p.id);
      window.history.replaceState(null, "", url.toString());
    } catch (_) {}
  }

  function closeModal() {
    dom.modal.hidden = true;
    state.activeItem = null;
    if (dom.cartDrawer.hidden && dom.createModal.hidden && dom.cmdkModal.hidden) {
      document.body.classList.remove("modal-open");
    }
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("id")) {
        url.searchParams.delete("id");
        window.history.replaceState(null, "", url.toString());
      }
    } catch (_) {}
  }

  async function handleBindCoverFile(file) {
    const p = state.activeItem;
    if (!p || !file || !file.type.startsWith("image/")) {
      showToast("请选择有效的图片文件");
      return;
    }
    try {
      const dataUrl = await Storage.compressImageFile(file);
      await Storage.saveCover(p.id, dataUrl);
      renderCoverZone();
      renderSpotlight(false);
      renderGrid();
      showToast("已绑定本地实拍效果图");
    } catch (_) {
      showToast("图片处理失败，请重试");
    }
  }

  // =========================================================================
  // 收藏 / 脚本篮 / 新建 / ⌘K
  // =========================================================================
  function toggleFavorite(id) {
    const key = String(id);
    if (state.favorites.has(key)) {
      state.favorites.delete(key);
      showToast("已移出收藏夹");
    } else {
      state.favorites.add(key);
      showToast("已加入收藏夹");
    }
    Storage.setFavorites(state.favorites);
    updateMastheadAndStats();
    syncModalActionStates();
    if (state.scope === "fav") {
      refreshAll(false);
    } else {
      dom.grid.querySelectorAll(`[data-fav-id="${CSS.escape(key)}"]`).forEach((btn) => {
        btn.classList.toggle("is-fav", state.favorites.has(key));
      });
    }
  }

  function toggleCart(id) {
    const key = String(id);
    const idx = state.cart.indexOf(key);
    if (idx >= 0) {
      state.cart.splice(idx, 1);
      showToast("已从脚本篮移除");
    } else {
      state.cart.push(key);
      showToast("已加入创作脚本篮");
    }
    Storage.setCart(state.cart);
    updateMastheadAndStats();
    syncModalActionStates();
    if (!dom.cartDrawer.hidden) renderCartDrawer();
    dom.grid.querySelectorAll(`[data-cart-id="${CSS.escape(key)}"]`).forEach((btn) => {
      const active = state.cart.includes(key);
      btn.classList.toggle("is-active", active);
      btn.textContent = active ? "已在篮" : "+ 入篮";
    });
  }

  function renderCartDrawer() {
    const items = state.cart.map(findPromptById).filter(Boolean);
    if (!items.length) {
      dom.cartList.innerHTML = `<div class="cart-empty">脚本篮暂空<br />点击任意卡片右下角的「+ 入篮」，即可组合多条分镜打包导出。</div>`;
      return;
    }
    dom.cartList.innerHTML = items
      .map(
        (p, idx) => `
          <div class="cart-item" data-cart-row="${escapeHtml(p.id)}">
            <div class="cart-item-top">
              <div class="cart-item-title" data-cart-open="${escapeHtml(p.id)}" style="cursor:pointer">${idx + 1}. ${escapeHtml(p.title)}</div>
              <div class="cart-item-ops">
                <button type="button" data-cart-up="${idx}" title="上移"${idx === 0 ? " disabled" : ""}>↑</button>
                <button type="button" data-cart-down="${idx}" title="下移"${idx === items.length - 1 ? " disabled" : ""}>↓</button>
                <button type="button" data-cart-rm="${escapeHtml(p.id)}" title="移除">×</button>
              </div>
            </div>
            <div class="cart-item-excerpt">${escapeHtml((p.cleanContent || p.content || "").slice(0, 100))}</div>
          </div>
        `
      )
      .join("");
  }

  function openCartDrawer() {
    renderCartDrawer();
    dom.cartDrawer.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeCartDrawer() {
    dom.cartDrawer.hidden = true;
    if (dom.modal.hidden && dom.createModal.hidden && dom.cmdkModal.hidden) {
      document.body.classList.remove("modal-open");
    }
  }

  function openCreateModal() {
    if (dom.newCat && dom.newCat.options.length === 0) {
      dom.newCat.innerHTML = (DATA.categories || [])
        .map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`)
        .join("");
    }
    dom.createModal.hidden = false;
    document.body.classList.add("modal-open");
    setTimeout(() => dom.newTitle && dom.newTitle.focus(), 40);
  }

  function closeCreateModal() {
    dom.createModal.hidden = true;
    if (dom.modal.hidden && dom.cartDrawer.hidden && dom.cmdkModal.hidden) {
      document.body.classList.remove("modal-open");
    }
  }

  function saveCustomPrompt({ title, category, model, tags, content }) {
    const clean = content.trim();
    const item = {
      id: "custom_" + Date.now().toString(36),
      title: title.trim() || clean.slice(0, 22),
      category: category || "通用提示词",
      model: (model || "我的创作").trim(),
      family: "通用生态",
      modality: "个人创作",
      section: "个人画册",
      content: clean,
      cleanContent: clean,
      chars: clean.length,
      rawChars: clean.length,
      tags: tags.filter(Boolean),
      refs: detectRefs(clean),
      quotes: [],
      featured: true,
      timeline: detectTimeline(clean),
      dimensions: detectDimensions(clean),
      createdAt: new Date().toISOString(),
    };

    state.customPrompts.unshift(item);
    Storage.setCustomPrompts(state.customPrompts);
    rebuildAllPrompts();
    refreshAll(true);
    return item;
  }

  function deleteCustomPrompt(id) {
    const key = String(id);
    state.customPrompts = state.customPrompts.filter((p) => String(p.id) !== key);
    Storage.setCustomPrompts(state.customPrompts);
    state.favorites.delete(key);
    Storage.setFavorites(state.favorites);
    state.cart = state.cart.filter((cid) => cid !== key);
    Storage.setCart(state.cart);
    Storage.removeCover(key);
    rebuildAllPrompts();
    closeModal();
    refreshAll(false);
    showToast("已删除该个人条目");
  }

  function buildCmdkItems(rawQuery) {
    const q = (rawQuery || "").trim().toLowerCase();
    const commands = [
      {
        group: "画册快捷指令",
        title: state.theme === "gallery" ? "切换至暗房胶片模式 (Cinema Noir)" : "切换至现代画廊暖白模式 (Editorial Gallery)",
        meta: "主题",
        keywords: "主题 暗房 画廊 白 黑 noir gallery",
        run: () => applyTheme(state.theme === "gallery" ? "noir" : "gallery"),
      },
      {
        group: "画册快捷指令",
        title: "随机抽一张灵感配方",
        meta: "抽卡",
        keywords: "抽卡 随机 灵感 random",
        run: () => openRandomPrompt(),
      },
      {
        group: "画册快捷指令",
        title: "只看逐秒视频分镜时间轴（171 条）",
        meta: "频道",
        keywords: "时间轴 视频 分镜 timeline",
        run: () => {
          state.capability = "timeline";
          state.scope = "all";
          refreshAll(true);
          scrollToLibrary();
        },
      },
      {
        group: "画册快捷指令",
        title: "打开创作脚本篮",
        meta: `${state.cart.length} 条`,
        keywords: "脚本篮 导出 cart",
        run: () => openCartDrawer(),
      },
      {
        group: "画册快捷指令",
        title: "新建提示词 / 全量资产备份恢复",
        meta: "个人库",
        keywords: "新建 备份 导出 导入 create",
        run: () => openCreateModal(),
      },
      {
        group: "画册快捷指令",
        title: "清空并重置全部筛选条件",
        meta: "重置",
        keywords: "重置 清空 全部 reset",
        run: () => resetAllFilters(),
      },
    ];

    const matchedCmds = q
      ? commands.filter(
          (c) => c.title.toLowerCase().includes(q) || c.keywords.toLowerCase().includes(q)
        )
      : commands;

    let matchedPrompts = [];
    if (q) {
      matchedPrompts = state.allPrompts
        .filter((p) => {
          const hay = (p.title + " " + p.category + " " + p.model + " " + (p.tags || []).join(" ")).toLowerCase();
          return hay.includes(q);
        })
        .slice(0, 10)
        .map((p) => ({
          group: "直达提示词",
          title: p.title,
          meta: `${p.category} · ${p.chars}字`,
          run: () => openModal(p.id),
        }));
    } else {
      matchedPrompts = state.allPrompts
        .filter((p) => p.featured)
        .slice(0, 6)
        .map((p) => ({
          group: "主编推荐配方",
          title: p.title,
          meta: `${p.category} · ${p.model || ""}`,
          run: () => openModal(p.id),
        }));
    }

    return [...matchedCmds, ...matchedPrompts];
  }

  function renderCmdkList() {
    const items = buildCmdkItems(dom.cmdkInput.value);
    state.cmdkItems = items;
    state.cmdkIndex = items.length ? Math.min(state.cmdkIndex, items.length - 1) : 0;

    if (!items.length) {
      dom.cmdkResults.innerHTML = `<div class="cart-empty" style="padding:28px">没有找到匹配的指令或提示词</div>`;
      return;
    }

    let html = "";
    let lastGroup = "";
    items.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        html += `<div class="cmdk-group-title">${escapeHtml(lastGroup)}</div>`;
      }
      const active = idx === state.cmdkIndex ? " active" : "";
      html += `
        <button type="button" class="cmdk-item${active}" data-cmdk-idx="${idx}">
          <span class="cmdk-item-main">${escapeHtml(item.title)}</span>
          <span class="cmdk-item-meta">${escapeHtml(item.meta)}</span>
        </button>
      `;
    });
    dom.cmdkResults.innerHTML = html;
  }

  function openCmdk() {
    state.cmdkOpen = true;
    state.cmdkIndex = 0;
    dom.cmdkInput.value = "";
    renderCmdkList();
    dom.cmdkModal.hidden = false;
    document.body.classList.add("modal-open");
    setTimeout(() => dom.cmdkInput.focus(), 30);
  }

  function closeCmdk() {
    state.cmdkOpen = false;
    dom.cmdkModal.hidden = true;
    if (dom.modal.hidden && dom.cartDrawer.hidden && dom.createModal.hidden) {
      document.body.classList.remove("modal-open");
    }
  }

  function openRandomPrompt() {
    const pool = state.filtered.length ? state.filtered : state.allPrompts;
    if (!pool.length) return;
    let pick = pool[Math.floor(Math.random() * pool.length)];
    if (state.activeItem && pool.length > 1 && pick.id === state.activeItem.id) {
      pick = pool[(pool.indexOf(pick) + 1) % pool.length];
    }
    openModal(pick.id);
  }

  function resetAllFilters() {
    state.category = "全部";
    state.family = "";
    state.tag = "";
    state.modelExact = "";
    state.capability = "";
    state.scope = "all";
    state.query = "";
    if (dom.search) dom.search.value = "";
    if (dom.clearSearch) dom.clearSearch.hidden = true;
    refreshAll(true);
  }

  function closeAllPopovers() {
    if (dom.filterPop) dom.filterPop.hidden = true;
    if (dom.filterPopBtn) dom.filterPopBtn.setAttribute("aria-expanded", "false");
    if (dom.searchHistoryPop) dom.searchHistoryPop.hidden = true;
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  function bindEvents() {
    // 主题切换
    dom.themeSwitchBtn.addEventListener("click", () => {
      applyTheme(state.theme === "gallery" ? "noir" : "gallery");
    });

    // 顶栏按钮
    dom.randomBtn.addEventListener("click", openRandomPrompt);
    dom.createBtn.addEventListener("click", openCreateModal);
    dom.cartTopBtn.addEventListener("click", openCartDrawer);
    dom.cmdkBtn.addEventListener("click", openCmdk);

    // 顶栏 5 大策展频道切换
    dom.channelNav.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-channel]");
      if (!btn) return;
      const ch = btn.dataset.channel;
      if (ch === "all") {
        state.capability = "";
        state.scope = "all";
      } else if (ch === "fav") {
        state.capability = "";
        state.scope = state.scope === "fav" ? "all" : "fav";
      } else {
        state.scope = "all";
        state.capability = state.capability === ch ? "" : ch;
      }
      refreshAll(true);
      scrollToLibrary();
    });

    // 首屏右侧悬浮主编推荐卡交互
    dom.spotlightShuffle.addEventListener("click", (e) => {
      e.stopPropagation();
      state.spotlightIdx += 1;
      renderSpotlight(false);
    });
    dom.spotlightOpen.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.spotlightId) openModal(state.spotlightId);
    });
    dom.spotlightCard.addEventListener("click", () => {
      if (state.spotlightId) openModal(state.spotlightId);
    });

    // 首屏热门灵感热词
    dom.quickPrompts.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-quick-tag]");
      if (!chip) return;
      const tag = chip.dataset.quickTag;
      state.tag = state.tag === tag ? "" : tag;
      refreshAll(true);
      scrollToLibrary();
    });

    // 12 大场景图文画册长廊点击与左右滚动
    dom.lookbookStrip.addEventListener("click", (e) => {
      const card = e.target.closest("[data-lookbook-cat]");
      if (!card) return;
      state.category = card.dataset.lookbookCat;
      refreshAll(true);
    });
    dom.stripLeft.addEventListener("click", () => {
      dom.lookbookStrip.scrollBy({ left: -560, behavior: "smooth" });
    });
    dom.stripRight.addEventListener("click", () => {
      dom.lookbookStrip.scrollBy({ left: 560, behavior: "smooth" });
    });

    // 搜索与搜索历史
    let searchTimer = null;
    dom.search.addEventListener("input", () => {
      state.query = dom.search.value;
      dom.clearSearch.hidden = !state.query;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => refreshAll(true), 120);
    });

    dom.search.addEventListener("focus", () => {
      if (state.searchHistory.length && !dom.search.value.trim()) {
        renderSearchHistory();
        dom.searchHistoryPop.hidden = false;
      }
    });

    dom.search.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const term = dom.search.value.trim();
        if (term) {
          state.searchHistory = Storage.pushSearchHistory(term);
          dom.searchHistoryPop.hidden = true;
          scrollToLibrary();
        }
      }
    });

    dom.clearSearch.addEventListener("click", () => {
      dom.search.value = "";
      state.query = "";
      dom.clearSearch.hidden = true;
      refreshAll(true);
      dom.search.focus();
    });

    dom.historyList.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-history-term]");
      if (!chip) return;
      dom.search.value = chip.dataset.historyTerm;
      state.query = chip.dataset.historyTerm;
      dom.clearSearch.hidden = false;
      dom.searchHistoryPop.hidden = true;
      refreshAll(true);
      scrollToLibrary();
    });

    dom.clearHistoryBtn.addEventListener("click", () => {
      state.searchHistory = Storage.clearSearchHistory();
      dom.searchHistoryPop.hidden = true;
    });

    // 模型与风格高级筛选浮层
    dom.filterPopBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = dom.filterPop.hidden;
      closeAllPopovers();
      dom.filterPop.hidden = !willOpen;
      dom.filterPopBtn.setAttribute("aria-expanded", String(willOpen));
    });

    dom.filterPop.addEventListener("click", (e) => {
      e.stopPropagation();
      const fam = e.target.closest("[data-pick-fam]");
      if (fam) {
        state.family = state.family === fam.dataset.pickFam ? "" : fam.dataset.pickFam;
        refreshAll(true);
        return;
      }
      const tag = e.target.closest("[data-pick-tag]");
      if (tag) {
        state.tag = state.tag === tag.dataset.pickTag ? "" : tag.dataset.pickTag;
        refreshAll(true);
        return;
      }
      const scope = e.target.closest("[data-scope-pick]");
      if (scope) {
        state.scope = scope.dataset.scopePick;
        refreshAll(true);
      }
    });

    dom.clearFamBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.family = "";
      refreshAll(true);
    });
    dom.clearTagBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.tag = "";
      refreshAll(true);
    });

    // 排序切换
    document.querySelectorAll(".sort-opt[data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sort = btn.dataset.sort;
        document.querySelectorAll(".sort-opt[data-sort]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        refreshAll(true);
      });
    });

    // 激活条件标签移除
    dom.activeFilters.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-clear-filter]");
      if (!btn) return;
      const key = btn.dataset.clearFilter;
      if (key === "all") {
        resetAllFilters();
        return;
      }
      if (key === "category") state.category = "全部";
      else if (key === "capability") state.capability = "";
      else if (key === "scope") state.scope = "all";
      else if (key === "family") state.family = "";
      else if (key === "modelExact") state.modelExact = "";
      else if (key === "tag") state.tag = "";
      else if (key === "query") {
        state.query = "";
        dom.search.value = "";
        dom.clearSearch.hidden = true;
      }
      refreshAll(true);
    });

    dom.resetBtn.addEventListener("click", resetAllFilters);

    dom.loadMore.addEventListener("click", () => {
      state.shown += PAGE_SIZE;
      renderGrid();
    });

    // 卡片画廊点击代理
    dom.grid.addEventListener("click", async (e) => {
      const favBtn = e.target.closest("[data-fav-id]");
      if (favBtn) {
        e.stopPropagation();
        toggleFavorite(favBtn.dataset.favId);
        return;
      }
      const cartBtn = e.target.closest("[data-cart-id]");
      if (cartBtn) {
        e.stopPropagation();
        toggleCart(cartBtn.dataset.cartId);
        return;
      }
      const copyBtn = e.target.closest("[data-copy-id]");
      if (copyBtn) {
        e.stopPropagation();
        const item = findPromptById(copyBtn.dataset.copyId);
        if (!item) return;
        const ok = await copyText(item.cleanContent || item.content || "");
        if (ok) {
          state.usage = Storage.recordCopy(item.id);
          copyBtn.classList.add("copied");
          copyBtn.textContent = "已复制";
          showToast("提示词已复制到剪贴板");
          setTimeout(() => {
            copyBtn.classList.remove("copied");
            copyBtn.textContent = "复制";
          }, 1200);
        }
        return;
      }
      const card = e.target.closest("[data-card-id]");
      if (card) openModal(card.dataset.cardId);
    });

    // 详情工坊弹窗事件
    dom.modalBackdrop.addEventListener("click", closeModal);
    dom.modalClose.addEventListener("click", closeModal);
    dom.modalFav.addEventListener("click", () => state.activeItem && toggleFavorite(state.activeItem.id));
    dom.modalCartBtn.addEventListener("click", () => state.activeItem && toggleCart(state.activeItem.id));
    dom.modalDeleteCustom.addEventListener("click", () => {
      if (state.activeItem && state.activeItem.isCustom) deleteCustomPrompt(state.activeItem.id);
    });

    dom.modalModel.addEventListener("click", () => {
      if (!state.activeItem || !state.activeItem.model) return;
      state.modelExact = state.activeItem.model;
      closeModal();
      refreshAll(true);
      scrollToLibrary();
      showToast(`已按模型筛选：${state.modelExact}`);
    });

    dom.modalShare.addEventListener("click", async () => {
      if (!state.activeItem) return;
      const url = new URL(window.location.href);
      url.searchParams.set("id", state.activeItem.id);
      const ok = await copyText(url.toString());
      showToast(ok ? "已复制此条提示词直达链接" : "复制链接失败");
    });

    dom.studioTabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".studio-tab");
      if (btn && !btn.hidden) setModalTab(btn.dataset.tab);
    });

    dom.paneDims.addEventListener("click", (e) => {
      const card = e.target.closest("[data-dim-name]");
      if (!card) return;
      const name = card.dataset.dimName;
      if (state.dimToggles.has(name)) {
        if (state.dimToggles.size === 1) return showToast("至少保留 1 个维度模块");
        state.dimToggles.delete(name);
      } else {
        state.dimToggles.add(name);
      }
      renderModalPanes();
    });

    // 本地成图绑定
    dom.coverUploadTrigger.addEventListener("click", () => {
      const p = state.activeItem;
      if (!p) return;
      if (Storage.getCover(p.id)) {
        dom.coverZone.hidden = !dom.coverZone.hidden;
      } else {
        state.coverZoneOpen = !state.coverZoneOpen;
        renderCoverZone();
      }
    });
    dom.coverDropzone.addEventListener("click", () => dom.coverFileInput.click());
    dom.coverReplaceBtn.addEventListener("click", () => dom.coverFileInput.click());
    dom.coverFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleBindCoverFile(file);
      dom.coverFileInput.value = "";
    });
    dom.coverDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dom.coverDropzone.classList.add("drag-over");
    });
    dom.coverDropzone.addEventListener("dragleave", () => {
      dom.coverDropzone.classList.remove("drag-over");
    });
    dom.coverDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dom.coverDropzone.classList.remove("drag-over");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleBindCoverFile(file);
    });
    dom.coverRemoveBtn.addEventListener("click", async () => {
      if (!state.activeItem) return;
      await Storage.removeCover(state.activeItem.id);
      state.coverZoneOpen = false;
      renderCoverZone();
      renderSpotlight(state.spotlightIdx === 0);
      renderGrid();
      showToast("已移除本地效果图");
    });

    document.addEventListener("paste", (e) => {
      if (dom.modal.hidden || !state.activeItem || isEditableTarget(document.activeElement)) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith("image/")) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            handleBindCoverFile(file);
            break;
          }
        }
      }
    });

    // 改词抽屉
    dom.mixerToggle.addEventListener("click", () => {
      state.mixerOpen = !state.mixerOpen;
      dom.mixerDrawer.hidden = !state.mixerOpen;
      dom.mixerToggle.classList.toggle("active", state.mixerOpen);
    });
    dom.mixerVars.addEventListener("input", (e) => {
      const input = e.target.closest("[data-var-token]");
      if (!input) return;
      state.varValues[input.dataset.varToken] = input.value;
      renderModalPanes();
    });
    dom.platformChips.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-platform]");
      if (!chip) return;
      state.platform = chip.dataset.platform;
      dom.platformChips.querySelectorAll(".m-chip").forEach((c) => {
        c.classList.toggle("active", c === chip);
      });
      renderModalPanes();
    });
    dom.addonChips.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-addon]");
      if (!chip) return;
      const val = chip.dataset.addon;
      if (state.addons.has(val)) state.addons.delete(val);
      else state.addons.add(val);
      chip.classList.toggle("active", state.addons.has(val));
      renderModalPanes();
    });
    dom.mixerReset.addEventListener("click", () => {
      state.varValues = {};
      state.platform = "none";
      state.addons.clear();
      if (state.activeItem) {
        state.dimToggles = new Set(getDimsItems(state.activeItem).map((d) => d.name));
        renderMixerVars(state.activeItem);
      }
      dom.platformChips.querySelectorAll(".m-chip").forEach((c) => {
        c.classList.toggle("active", c.dataset.platform === "none");
      });
      dom.addonChips.querySelectorAll(".m-chip").forEach((c) => c.classList.remove("active"));
      renderModalPanes();
      showToast("已还原为原始配方");
    });

    dom.saveVariantBtn.addEventListener("click", () => {
      const p = state.activeItem;
      if (!p) return;
      const composed = buildComposedText(p);
      const saved = saveCustomPrompt({
        title: `${p.title}（改词版）`,
        category: p.category,
        model: p.model || "衍生版本",
        tags: [...(p.tags || []), "改词衍生"],
        content: composed,
      });
      openModal(saved.id);
      showToast("已另存为我的创作版本");
    });

    dom.modalPrev.addEventListener("click", () => {
      if (state.activeIndex > 0) openModal(state.filtered[state.activeIndex - 1].id);
    });
    dom.modalNext.addEventListener("click", () => {
      if (state.activeIndex >= 0 && state.activeIndex < state.filtered.length - 1) {
        openModal(state.filtered[state.activeIndex + 1].id);
      }
    });
    dom.modalShuffle.addEventListener("click", openRandomPrompt);

    dom.modeClean.addEventListener("click", () => {
      state.copyMode = "clean";
      dom.modeClean.classList.add("active");
      dom.modeRaw.classList.remove("active");
      renderModalPanes();
    });
    dom.modeRaw.addEventListener("click", () => {
      state.copyMode = "raw";
      dom.modeRaw.classList.add("active");
      dom.modeClean.classList.remove("active");
      renderModalPanes();
    });

    dom.modalCopy.addEventListener("click", async () => {
      if (!state.activeItem) return;
      const text = buildComposedText(state.activeItem);
      const ok = await copyText(text);
      if (ok) {
        state.usage = Storage.recordCopy(state.activeItem.id);
        dom.modalCopy.classList.add("copied");
        dom.modalCopy.textContent = "已复制到剪贴板";
        showToast("已复制当前提示词");
        setTimeout(() => {
          dom.modalCopy.classList.remove("copied");
          dom.modalCopy.textContent = "复制提示词";
        }, 1400);
      }
    });

    // 脚本篮抽屉
    dom.cartBackdrop.addEventListener("click", closeCartDrawer);
    dom.cartClose.addEventListener("click", closeCartDrawer);
    dom.cartList.addEventListener("click", (e) => {
      const openEl = e.target.closest("[data-cart-open]");
      if (openEl) {
        closeCartDrawer();
        openModal(openEl.dataset.cartOpen);
        return;
      }
      const up = e.target.closest("[data-cart-up]");
      if (up) {
        const i = Number(up.dataset.cartUp);
        if (i > 0) {
          [state.cart[i - 1], state.cart[i]] = [state.cart[i], state.cart[i - 1]];
          Storage.setCart(state.cart);
          renderCartDrawer();
        }
        return;
      }
      const down = e.target.closest("[data-cart-down]");
      if (down) {
        const i = Number(down.dataset.cartDown);
        if (i < state.cart.length - 1) {
          [state.cart[i + 1], state.cart[i]] = [state.cart[i], state.cart[i + 1]];
          Storage.setCart(state.cart);
          renderCartDrawer();
        }
        return;
      }
      const rm = e.target.closest("[data-cart-rm]");
      if (rm) toggleCart(rm.dataset.cartRm);
    });

    dom.cartCopyAll.addEventListener("click", async () => {
      const items = state.cart.map(findPromptById).filter(Boolean);
      if (!items.length) return showToast("脚本篮为空");
      const merged = items
        .map((p, i) => `### ${i + 1}. ${p.title}（${p.category}）\n${p.cleanContent || p.content}`)
        .join("\n\n---\n\n");
      const ok = await copyText(merged);
      showToast(ok ? `已合并复制 ${items.length} 条脚本` : "复制失败");
    });

    dom.cartExportMd.addEventListener("click", () => {
      const items = state.cart.map(findPromptById).filter(Boolean);
      if (!items.length) return showToast("脚本篮为空");
      const md =
        `# SSS Lookbook 创作脚本包\n\n导出时间：${new Date().toLocaleString("zh-CN")}\n\n` +
        items
          .map(
            (p, i) =>
              `## ${i + 1}. ${p.title}\n- 分类：${p.category}\n- 模型：${p.model || "通用"}\n\n\`\`\`text\n${p.cleanContent || p.content}\n\`\`\``
          )
          .join("\n\n");
      downloadFile(`sss-lookbook-pack-${Date.now()}.md`, md, "text/markdown;charset=utf-8");
      showToast("已导出 Markdown 脚本包");
    });

    dom.cartExportJson.addEventListener("click", () => {
      const items = state.cart.map(findPromptById).filter(Boolean);
      if (!items.length) return showToast("脚本篮为空");
      const json = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: items.length,
          prompts: items.map((p) => ({
            id: p.id,
            title: p.title,
            category: p.category,
            model: p.model,
            content: p.cleanContent || p.content,
          })),
        },
        null,
        2
      );
      downloadFile(`sss-lookbook-pack-${Date.now()}.json`, json, "application/json;charset=utf-8");
      showToast("已导出 JSON 脚本包");
    });

    dom.cartClear.addEventListener("click", () => {
      if (!state.cart.length) return;
      state.cart = [];
      Storage.setCart([]);
      updateMastheadAndStats();
      renderCartDrawer();
      renderGrid();
      showToast("已清空创作脚本篮");
    });

    // 新建与备份
    dom.createBackdrop.addEventListener("click", closeCreateModal);
    dom.createClose.addEventListener("click", closeCreateModal);
    dom.createCancel.addEventListener("click", closeCreateModal);

    dom.createForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = dom.newTitle.value.trim();
      const content = dom.newContent.value.trim();
      if (!title || !content) return;
      const tags = dom.newTags.value
        .split(/[,，、\s]+/)
        .map((s) => s.replace(/^#/, "").trim())
        .filter(Boolean);
      const saved = saveCustomPrompt({
        title,
        category: dom.newCat.value,
        model: dom.newModel.value,
        tags,
        content,
      });
      dom.createForm.reset();
      closeCreateModal();
      openModal(saved.id);
      showToast("已保存至我的画册");
    });

    dom.backupExportBtn.addEventListener("click", () => {
      const payload = Storage.exportBackup();
      downloadFile(
        `sss-lookbook-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(payload, null, 2),
        "application/json;charset=utf-8"
      );
      showToast("已导出个人资产全量备份（含本地出图）");
    });

    dom.backupImportBtn.addEventListener("click", () => dom.backupFileInput.click());
    dom.backupFileInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const payload = JSON.parse(text);
        await Storage.importBackup(payload);
        state.favorites = Storage.getFavorites();
        state.customPrompts = Storage.getCustomPrompts();
        state.cart = Storage.getCart();
        state.usage = Storage.getUsage();
        state.searchHistory = Storage.getSearchHistory();
        rebuildAllPrompts();
        renderSpotlight(true);
        refreshAll(true);
        showToast("已恢复全部个人资产与本地效果图");
      } catch (_) {
        showToast("导入失败：无效的备份 JSON 文件");
      }
      dom.backupFileInput.value = "";
    });

    // ⌘K 命令面板
    dom.cmdkBackdrop.addEventListener("click", closeCmdk);
    dom.cmdkInput.addEventListener("input", () => {
      state.cmdkIndex = 0;
      renderCmdkList();
    });
    dom.cmdkInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (state.cmdkItems.length) {
          state.cmdkIndex = (state.cmdkIndex + 1) % state.cmdkItems.length;
          renderCmdkList();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (state.cmdkItems.length) {
          state.cmdkIndex = (state.cmdkIndex - 1 + state.cmdkItems.length) % state.cmdkItems.length;
          renderCmdkList();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        const target = state.cmdkItems[state.cmdkIndex];
        if (target) {
          closeCmdk();
          target.run();
        }
      } else if (e.key === "Escape") {
        closeCmdk();
      }
    });
    dom.cmdkResults.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cmdk-idx]");
      if (!btn) return;
      const item = state.cmdkItems[Number(btn.dataset.cmdkIdx)];
      if (item) {
        closeCmdk();
        item.run();
      }
    });

    // 点击外部收起浮层
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".pop-anchor") && !e.target.closest(".hero-search-wrap")) {
        closeAllPopovers();
      }
    });

    // 全局快捷键
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (state.cmdkOpen) closeCmdk();
        else openCmdk();
        return;
      }
      if (e.key === "Escape") {
        if (!dom.cmdkModal.hidden) closeCmdk();
        else if (!dom.createModal.hidden) closeCreateModal();
        else if (!dom.cartDrawer.hidden) closeCartDrawer();
        else if (!dom.modal.hidden) closeModal();
        else closeAllPopovers();
        return;
      }
      if (!dom.modal.hidden && !isEditableTarget(document.activeElement)) {
        if (e.key === "ArrowLeft" && state.activeIndex > 0) {
          openModal(state.filtered[state.activeIndex - 1].id);
        } else if (
          e.key === "ArrowRight" &&
          state.activeIndex >= 0 &&
          state.activeIndex < state.filtered.length - 1
        ) {
          openModal(state.filtered[state.activeIndex + 1].id);
        }
        return;
      }
      if (e.key === "/" && !isEditableTarget(document.activeElement) && dom.modal.hidden && dom.cmdkModal.hidden) {
        e.preventDefault();
        dom.search.focus();
      }
    });

    window.addEventListener(
      "scroll",
      () => {
        dom.toTop.classList.toggle("show", window.scrollY > 480);
      },
      { passive: true }
    );
    dom.toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  }

  // =========================================================================
  // 启动入口
  // =========================================================================
  async function init() {
    applyTheme(state.theme, true);
    rebuildAllPrompts();
    bindEvents();
    renderSpotlight(true);
    refreshAll(true);

    await Storage.loadAllCovers();
    if (Storage.getCoverCount() > 0) {
      renderSpotlight(state.spotlightIdx === 0);
      renderGrid();
      if (state.activeItem) renderCoverZone();
    }

    try {
      const idParam = new URLSearchParams(window.location.search).get("id");
      if (idParam && findPromptById(idParam)) {
        openModal(idParam);
      }
    } catch (_) {}
  }

  init();
})();
