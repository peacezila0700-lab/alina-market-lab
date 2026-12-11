/* ALINA Market Lab — Unified Live Market Bus, Request Deduplicator & Data Freshness Watchdog */
(function () {
  "use strict";

  const inflight = new Map();
  const jsonCache = new Map();
  const quotes = new Map();
  const barsBySymbol = new Map();
  const listeners = new Set();

  let bootstrapData = null;
  let institutionalData = null;
  let expandedMarketsData = null;
  let wsLastTickMs = 0;
  let wsConnected = false;
  let rafScheduled = false;

  async function fetchDeduped(url, opts = {}) {
    const force = Boolean(opts.force);
    const cacheKey = url.split("?")[0];
    if (!force && jsonCache.has(cacheKey)) {
      return jsonCache.get(cacheKey);
    }
    if (!force && inflight.has(cacheKey)) {
      return inflight.get(cacheKey);
    }
    const p = fetch(url, { cache: force ? "no-store" : "default" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${cacheKey}`);
        return res.json();
      })
      .then((data) => {
        jsonCache.set(cacheKey, data);
        inflight.delete(cacheKey);
        return data;
      })
      .catch((err) => {
        inflight.delete(cacheKey);
        throw err;
      });
    inflight.set(cacheKey, p);
    return p;
  }

  function scheduleNotify() {
    if (rafScheduled) return;
    rafScheduled = true;
    const trigger = () => {
      rafScheduled = false;
      const snap = getSnapshot();
      listeners.forEach((fn) => {
        try { fn(snap); } catch (e) { console.warn("[MarketBus listener]", e); }
      });
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(trigger);
    } else {
      setTimeout(trigger, 16);
    }
  }

  function normalizeSym(sym) {
    return String(sym || "")
      .toUpperCase()
      .replace(/USDT$/, "")
      .replace(/^PAXG$/, "GOLD")
      .replace(/^XAUUSD$/, "GOLD")
      .replace(/^SET$/, "SET_TH");
  }

  function updateQuote(rawSym, price, chgPct, source = "snapshot", tsMs = Date.now()) {
    const px = Number(price);
    if (!Number.isFinite(px) || px <= 0) return;
    const sym = normalizeSym(rawSym);
    const prev = quotes.get(sym);
    const computedChg = Number.isFinite(Number(chgPct))
      ? Number(chgPct)
      : prev && prev.prevClose > 0
      ? ((px / prev.prevClose) - 1) * 100
      : prev?.chgPct || 0;
    quotes.set(sym, {
      symbol: sym,
      price: px,
      prevClose: prev?.prevClose || (computedChg !== 0 ? px / (1 + computedChg / 100) : px),
      chgPct: Number(computedChg.toFixed(2)),
      source,
      updatedMs: tsMs,
    });
    if (source === "binance_ws") {
      wsLastTickMs = tsMs;
      wsConnected = true;
    }
    scheduleNotify();
  }

  function getQuote(rawSym) {
    return quotes.get(normalizeSym(rawSym)) || null;
  }

  function getPrice(rawSym, fallback = null) {
    const q = getQuote(rawSym);
    return q && Number.isFinite(q.price) ? q.price : fallback;
  }

  function getChangePct(rawSym, fallback = 0) {
    const q = getQuote(rawSym);
    return q && Number.isFinite(q.chgPct) ? q.chgPct : fallback;
  }

  function getBars(rawSym) {
    return barsBySymbol.get(normalizeSym(rawSym)) || [];
  }

  function setBars(rawSym, arr) {
    if (!Array.isArray(arr) || !arr.length) return;
    barsBySymbol.set(normalizeSym(rawSym), arr);
    scheduleNotify();
  }

  function getAllSymbols() {
    return Array.from(new Set([...quotes.keys(), ...barsBySymbol.keys()])).sort();
  }

  function getFreshnessReport() {
    const now = Date.now();
    const wsAgeSec = wsLastTickMs > 0 ? Math.round((now - wsLastTickMs) / 1000) : null;
    const wsState = wsLastTickMs === 0 ? "CONNECTING" : wsAgeSec <= 15 ? "LIVE" : wsAgeSec <= 60 ? "DELAYED" : "STALE";

    const barsIso = bootstrapData?.bars_updated_utc || institutionalData?.bars_updated_utc || null;
    const barsAgeHrs = barsIso ? Number(((now - Date.parse(barsIso)) / 3600000).toFixed(1)) : null;
    const barsState = barsAgeHrs === null ? "UNKNOWN" : barsAgeHrs <= 4 ? "FRESH" : barsAgeHrs <= 24 ? "DELAYED" : "STALE";

    const newsIso = bootstrapData?.freshness?.news_updated_utc || null;
    const newsAgeHrs = newsIso ? Number(((now - Date.parse(newsIso)) / 3600000).toFixed(1)) : null;

    const overall =
      wsState === "LIVE" && barsState !== "STALE"
        ? "LIVE"
        : wsState === "LIVE" || barsState === "FRESH"
        ? "PARTIAL_DELAY"
        : "STALE";

    return {
      overall,
      wsState,
      wsConnected,
      wsAgeSec,
      barsState,
      barsIso,
      barsAgeHrs,
      newsIso,
      newsAgeHrs,
      quoteCount: quotes.size,
      barsSymbolCount: barsBySymbol.size,
      checkedAt: new Date(now).toISOString(),
    };
  }

  function getSnapshot() {
    return {
      quotes: Object.fromEntries(quotes.entries()),
      bootstrap: bootstrapData,
      institutional: institutionalData,
      expandedMarkets: expandedMarketsData,
      freshness: getFreshnessReport(),
    };
  }

  async function init(force = false) {
    const [boot, inst, exp, barsDoc] = await Promise.all([
      fetchDeduped("./api/v1/home_bootstrap.json", { force }).catch(() => null),
      fetchDeduped("./api/v1/institutional_quant.json", { force }).catch(() => null),
      fetchDeduped("./api/v1/live_markets_expanded.json", { force }).catch(() => null),
      fetchDeduped("./data/indicator_alerts/hourly_bars_cache.json", { force }).catch(() => null),
    ]);

    if (boot) {
      bootstrapData = boot;
      const bq = boot.quotes || {};
      Object.entries(bq).forEach(([sym, row]) => {
        if (row && Number.isFinite(Number(row.price))) {
          const existing = quotes.get(normalizeSym(sym));
          // Never overwrite live WebSocket quote with older snapshot
          if (!existing || existing.source !== "binance_ws") {
            updateQuote(sym, Number(row.price), Number(row.chg_pct || 0), "bootstrap_snapshot");
          }
        }
      });
    }
    if (inst) institutionalData = inst;
    if (exp) expandedMarketsData = exp;

    if (barsDoc && barsDoc.symbols) {
      Object.entries(barsDoc.symbols).forEach(([sym, arr]) => {
        if (Array.isArray(arr) && arr.length > 0) {
          const norm = normalizeSym(sym);
          barsBySymbol.set(norm, arr);
          const last = arr[arr.length - 1];
          const prev = arr[Math.max(0, arr.length - 2)];
          const existing = quotes.get(norm);
          if ((!existing || existing.source !== "binance_ws") && last && Number(last.c) > 0) {
            const chg = prev && Number(prev.c) > 0 ? ((Number(last.c) / Number(prev.c)) - 1) * 100 : 0;
            updateQuote(norm, Number(last.c), chg, "hourly_bars_cache");
          }
        }
      });
    }

    // Seed crypto quotes from Binance public vision REST immediately if WS hasn't ticked yet
    fetch("https://data-api.binance.vision/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22%2C%22ETHUSDT%22%2C%22PAXGUSDT%22%2C%22SOLUSDT%22%2C%22BNBUSDT%22%5D")
      .then((r) => (r.ok ? r.json() : null))
      .then((arr) => {
        if (!Array.isArray(arr)) return;
        arr.forEach((t) => {
          updateQuote(t.symbol, Number(t.lastPrice), Number(t.priceChangePercent), "binance_rest");
        });
      })
      .catch(() => {});

    scheduleNotify();
    return getSnapshot();
  }

  // Heartbeat watchdog every 5s to keep freshness badges accurate when WS stalls
  setInterval(() => {
    const f = getFreshnessReport();
    const badge = document.getElementById("alinaFreshnessBadge");
    if (badge) {
      if (f.wsState === "LIVE" && f.barsState !== "STALE") {
        badge.textContent = `· WS ${f.wsAgeSec ?? 0}s · Bars ${f.barsAgeHrs ?? "?"}h`;
        badge.className = "fresh-pill-mini mobile-hide-sm fresh-ok";
      } else if (f.wsState === "LIVE") {
        badge.textContent = `· WS LIVE · Bars ${f.barsAgeHrs ?? "?"}h`;
        badge.className = "fresh-pill-mini mobile-hide-sm fresh-warn";
      } else {
        badge.textContent = `· Bars ${f.barsAgeHrs ?? "?"}h`;
        badge.className = "fresh-pill-mini mobile-hide-sm fresh-stale";
      }
    }
  }, 5000);

  window.ALINA_MARKET_BUS = {
    init,
    bootstrapAll: init,
    fetchDeduped,
    updateQuote,
    setBars,
    getQuote,
    getPrice,
    getChangePct,
    getBars,
    getAllSymbols,
    getFreshnessReport,
    getFreshness: getFreshnessReport,
    getSnapshot,
    getBootstrap: () => bootstrapData,
    getInstitutional: () => institutionalData,
    getExpandedMarkets: () => expandedMarketsData,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  // Auto-bootstrap immediately
  init(false);
})();
