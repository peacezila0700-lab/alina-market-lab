/* ALINA Market Lab — Hybrid Encrypted IndexedDB Vault, Hardened PBKDF2/AES-GCM Privacy Lock & Optional Cloud Sync */
(function () {
  "use strict";

  const DB_NAME = "alina_institutional_vault_v2";
  const DB_VERSION = 1;
  const STORE_NAME = "vault_kv";
  const LS_MODE = "alina_storage_mode_v2"; // "local" | "cloud"
  const LS_LOCK_META = "alina_privacy_pbkdf2_v2";
  const LEGACY_KEYS = [
    "alina_journal_v1",
    "alina_pinned_news_v1",
    "alina_smart_alerts_v1",
    "alina_30d_discipline_v1",
    "alina_mos_watchlist_v1",
    "alina_daily_snapshots_v1",
    "alina_pinned_favs_v1",
  ];

  let activeAesKey = null;
  let failedAttempts = 0;
  let lockoutUntilMs = 0;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbClearAll() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function toB64(bytes) {
    return btoa(String.fromCharCode(...new Uint8Array(bytes)));
  }

  function fromB64(str) {
    return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  }

  async function deriveAesKey(passphrase, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations: 120000, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptJson(obj, key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(obj));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
    return { v: 2, encrypted: true, iv: toB64(iv), ct: toB64(cipher) };
  }

  async function decryptJson(blob, key) {
    if (!blob || !blob.encrypted) return blob;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(blob.iv) },
      key,
      fromB64(blob.ct)
    );
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // Migrate legacy localStorage records into IndexedDB automatically on first load
  async function migrateFromLocalStorage() {
    try {
      const migrated = await idbGet("__migrated_v2");
      if (migrated) return;
      for (const k of LEGACY_KEYS) {
        const raw = localStorage.getItem(k);
        if (raw) {
          try {
            await idbSet(k, JSON.parse(raw));
          } catch {
            await idbSet(k, raw);
          }
        }
      }
      await idbSet("__migrated_v2", new Date().toISOString());
    } catch {
      /* fallback safely if IndexedDB blocked */
    }
  }

  async function setupHardenedPin(passphrase) {
    const pin = String(passphrase || "").trim();
    if (pin.length < 4 || pin.length > 32) {
      throw new Error("กรุณาตั้งรหัสผ่าน/PIN อย่างน้อย 4–32 ตัวอักษร");
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveAesKey(pin, salt);
    const verifier = await encryptJson({ check: "ALINA_VAULT_OK", ts: Date.now() }, key);
    localStorage.setItem(LS_LOCK_META, JSON.stringify({ salt: toB64(salt), verifier }));
    activeAesKey = key;

    // Encrypt existing sensitive vault records at rest in IndexedDB
    for (const k of LEGACY_KEYS) {
      try {
        const existing = await idbGet(k);
        if (existing && !existing.encrypted) {
          await idbSet(k, await encryptJson(existing, key));
        }
      } catch {
        /* noop */
      }
    }
    return true;
  }

  async function verifyHardenedPin(passphrase) {
    const now = Date.now();
    if (now < lockoutUntilMs) {
      const waitSec = Math.ceil((lockoutUntilMs - now) / 1000);
      throw new Error(`ลองผิดหลายครั้ง กรุณารอ ${waitSec} วินาที`);
    }
    const rawMeta = localStorage.getItem(LS_LOCK_META);
    if (!rawMeta) return true;
    const meta = JSON.parse(rawMeta);
    try {
      const key = await deriveAesKey(String(passphrase || "").trim(), fromB64(meta.salt));
      const res = await decryptJson(meta.verifier, key);
      if (res && res.check === "ALINA_VAULT_OK") {
        activeAesKey = key;
        failedAttempts = 0;
        lockoutUntilMs = 0;
        return true;
      }
    } catch {
      /* decryption mismatch => wrong PIN */
    }
    failedAttempts++;
    if (failedAttempts >= 5) {
      lockoutUntilMs = Date.now() + Math.min(300_000, 15_000 * Math.pow(2, failedAttempts - 5));
    }
    return false;
  }

  // Wipe-on-Reset: Prevents 1-click lock bypass by erasing local sensitive data when resetting lock!
  async function wipeAndResetPin() {
    localStorage.removeItem(LS_LOCK_META);
    localStorage.removeItem("alina_privacy_pin_hash_v1");
    for (const k of LEGACY_KEYS) {
      localStorage.removeItem(k);
    }
    activeAesKey = null;
    failedAttempts = 0;
    lockoutUntilMs = 0;
    try {
      await idbClearAll();
    } catch {
      /* noop */
    }
    return true;
  }

  function getStorageMode() {
    return localStorage.getItem(LS_MODE) === "cloud" ? "cloud" : "local";
  }

  async function setStorageMode(mode) {
    const next = mode === "cloud" ? "cloud" : "local";
    localStorage.setItem(LS_MODE, next);
    if (next === "cloud" && window.ALINA_CLOUD_SYNC) {
      const u = window.ALINA_CLOUD_SYNC.getUser();
      if (!u) {
        await window.ALINA_CLOUD_SYNC.signIn();
      }
      await syncNow();
    }
    return next;
  }

  async function syncNow() {
    if (getStorageMode() !== "cloud" || !window.ALINA_CLOUD_SYNC || !window.ALINA_CLOUD_SYNC.getUser()) {
      return { ok: false, reason: "local_only_or_signed_out" };
    }
    const batch = [];
    try {
      const journal = JSON.parse(localStorage.getItem("alina_journal_v1") || "[]");
      journal.slice(0, 10).forEach((j, idx) => {
        batch.push({
          id: `journal_${j.id || idx}`,
          category: "journal",
          title: `${j.sym || "ASSET"} ${j.side || ""} (${j.emotion || "Note"})`,
          symbol: j.sym || "",
          status: "active",
          numericValue: Number(j.pnl || 0),
          notes: String(j.note || ""),
        });
      });
    } catch {
      /* noop */
    }
    try {
      const alerts = JSON.parse(localStorage.getItem("alina_smart_alerts_v1") || "[]");
      alerts.slice(0, 10).forEach((a, idx) => {
        batch.push({
          id: `alert_${a.id || idx}`,
          category: "in_app_alert",
          title: `${a.sym || "BTC"} ${a.cond || ">="} ${a.target || 0}`,
          symbol: a.sym || "BTC",
          status: "active",
          numericValue: Number(a.target || 0),
          notes: String(a.note || "In-app alert"),
        });
      });
    } catch {
      /* noop */
    }
    const res = await window.ALINA_CLOUD_SYNC.pushRecords(batch);
    return { ok: true, synced: res.synced };
  }

  async function getVaultStats() {
    let idbCount = 0;
    try {
      const db = await openDb();
      idbCount = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      });
    } catch {
      idbCount = 0;
    }
    return {
      mode: getStorageMode(),
      hasHardenedPin: Boolean(localStorage.getItem(LS_LOCK_META)),
      unlocked: Boolean(activeAesKey) || !localStorage.getItem(LS_LOCK_META),
      idbEntries: idbCount,
      cloudUser: window.ALINA_CLOUD_SYNC ? window.ALINA_CLOUD_SYNC.getUser() : null,
    };
  }

  window.ALINA_VAULT = {
    migrateFromLocalStorage,
    setupHardenedPin,
    verifyHardenedPin,
    wipeAndResetPin,
    getStorageMode,
    setStorageMode,
    syncNow,
    getVaultStats,
    idbGet,
    idbSet,
  };

  migrateFromLocalStorage();
})();
