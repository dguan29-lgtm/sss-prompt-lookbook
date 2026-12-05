/**
 * SSS Cosmic Archive 本地资产与 IndexedDB 图文库引擎
 *
 * 职责：
 * 1. 管理个人提示词资产（localStorage）：收藏夹、我的新建/衍生提示词、创作脚本篮、使用频次与搜索历史
 * 2. 管理本地参考效果图库（IndexedDB）：支持拖拽/选择/粘贴图片压缩为轻量 DataURL/Blob 持久化存储，无 5MB 限制
 * 3. 提供全量个人资产 JSON 备份导出与一键恢复导入
 */
(function (global) {
  "use strict";

  const KEYS = {
    FAVS: "sss_prompt_favorites_v1",
    THEME: "sss_prompt_theme_v1",
    CUSTOM: "sss_custom_prompts_v1",
    CART: "sss_prompt_cart_v1",
    USAGE: "sss_prompt_usage_v1",
    SEARCH_HISTORY: "sss_search_history_v1",
  };

  const IDB_NAME = "sss_cosmic_archive_media_v1";
  const IDB_STORE = "covers";

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }

  // =========================================================================
  // IndexedDB 本地成图库封装（带内存缓存，零闪烁读取）
  // =========================================================================
  let dbPromise = null;
  const coverCache = new Map(); // promptId (string) -> dataURL

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!("indexedDB" in global)) {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function loadAllCovers() {
    const db = await openDB();
    if (!db) return coverCache;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        const store = tx.objectStore(IDB_STORE);
        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            coverCache.set(String(cursor.key), cursor.value);
            cursor.continue();
          } else {
            resolve(coverCache);
          }
        };
        req.onerror = () => resolve(coverCache);
      } catch (_) {
        resolve(coverCache);
      }
    });
  }

  async function saveCover(promptId, dataUrl) {
    const key = String(promptId);
    coverCache.set(key, dataUrl);
    const db = await openDB();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(dataUrl, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function removeCover(promptId) {
    const key = String(promptId);
    coverCache.delete(key);
    const db = await openDB();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  /** 将上传/拖拽/粘贴的图片文件压缩为高清轻量 WebP/JPEG DataURL（最大宽 960px） */
  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith("image/")) {
        reject(new Error("仅支持图片文件（PNG / JPG / WebP）"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("读取图片失败"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("图片解码失败"));
        img.onload = () => {
          const maxDim = 960;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          try {
            const webp = canvas.toDataURL("image/webp", 0.84);
            resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.86));
          } catch (_) {
            resolve(reader.result);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // =========================================================================
  // 个人资产读写 API
  // =========================================================================
  const StorageAPI = {
    KEYS,
    getTheme: () => {
      try {
        return localStorage.getItem(KEYS.THEME) || "cosmos";
      } catch (_) {
        return "cosmos";
      }
    },
    setTheme: (val) => {
      try {
        localStorage.setItem(KEYS.THEME, val);
      } catch (_) {}
    },
    getFavorites: () => new Set(readJSON(KEYS.FAVS, []).map(String)),
    setFavorites: (set) => writeJSON(KEYS.FAVS, Array.from(set)),
    getCustomPrompts: () => {
      const list = readJSON(KEYS.CUSTOM, []);
      return Array.isArray(list) ? list : [];
    },
    setCustomPrompts: (list) => writeJSON(KEYS.CUSTOM, list),
    getCart: () => {
      const list = readJSON(KEYS.CART, []);
      return Array.isArray(list) ? list.map(String) : [];
    },
    setCart: (list) => writeJSON(KEYS.CART, list),
    getUsage: () => {
      const obj = readJSON(KEYS.USAGE, {});
      return obj && typeof obj === "object" ? obj : {};
    },
    recordCopy: (id) => {
      const usage = StorageAPI.getUsage();
      const key = String(id);
      const prev = usage[key] || { copies: 0, lastUsed: 0 };
      usage[key] = { copies: (prev.copies || 0) + 1, lastUsed: Date.now() };
      writeJSON(KEYS.USAGE, usage);
      return usage;
    },
    getSearchHistory: () => {
      const list = readJSON(KEYS.SEARCH_HISTORY, []);
      return Array.isArray(list) ? list : [];
    },
    pushSearchHistory: (query) => {
      const q = (query || "").trim();
      if (q.length < 2) return StorageAPI.getSearchHistory();
      const next = [q, ...StorageAPI.getSearchHistory().filter((x) => x !== q)].slice(0, 8);
      writeJSON(KEYS.SEARCH_HISTORY, next);
      return next;
    },
    clearSearchHistory: () => {
      writeJSON(KEYS.SEARCH_HISTORY, []);
      return [];
    },
    // 本地成图库
    loadAllCovers,
    getCover: (id) => coverCache.get(String(id)) || null,
    getCoverCount: () => coverCache.size,
    saveCover,
    removeCover,
    compressImageFile,
    // 全量个人资产打包导出 / 导入
    exportBackup: () => ({
      app: "SSS Cosmic Archive",
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites: Array.from(StorageAPI.getFavorites()),
      customPrompts: StorageAPI.getCustomPrompts(),
      cart: StorageAPI.getCart(),
      usage: StorageAPI.getUsage(),
      searchHistory: StorageAPI.getSearchHistory(),
      covers: Object.fromEntries(coverCache.entries()),
    }),
    importBackup: async (payload) => {
      if (!payload || typeof payload !== "object") throw new Error("无效的备份文件格式");
      if (Array.isArray(payload.favorites)) {
        const merged = new Set([...StorageAPI.getFavorites(), ...payload.favorites.map(String)]);
        StorageAPI.setFavorites(merged);
      }
      if (Array.isArray(payload.customPrompts)) {
        const existing = StorageAPI.getCustomPrompts();
        const map = new Map(existing.map((p) => [String(p.id), p]));
        payload.customPrompts.forEach((p) => {
          if (p && p.id && p.cleanContent) map.set(String(p.id), p);
        });
        StorageAPI.setCustomPrompts(Array.from(map.values()));
      }
      if (Array.isArray(payload.cart)) {
        const mergedCart = Array.from(new Set([...StorageAPI.getCart(), ...payload.cart.map(String)]));
        StorageAPI.setCart(mergedCart);
      }
      if (payload.usage && typeof payload.usage === "object") {
        const mergedUsage = { ...StorageAPI.getUsage(), ...payload.usage };
        writeJSON(KEYS.USAGE, mergedUsage);
      }
      if (payload.covers && typeof payload.covers === "object") {
        const entries = Object.entries(payload.covers);
        for (let i = 0; i < entries.length; i++) {
          const [cid, dataUrl] = entries[i];
          if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
            await saveCover(cid, dataUrl);
          }
        }
      }
    },
  };

  global.SSSStorage = StorageAPI;
})(window);
