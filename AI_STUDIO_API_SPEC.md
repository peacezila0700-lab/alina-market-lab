# ALINA Market Lab — Backend API v1 Specification

## 1. Live CORS-Ready JSON Endpoints (อัปเดตอัตโนมัติ 24/7 ด้วย GitHub Actions)

| Endpoint | URL | ข้อมูลข้างใน |
|---|---|---|
| **Overview** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/overview.json` | สภาวะตลาด, `daily_brief_th` (No-AI 3 ข้อ), `squads_summary`, Risk Score, VIX/DIX/GEX, Event Blackout |
| **No-AI Drop Attribution** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/attribution.json` | วิเคราะห์สาเหตุราคาขึ้น-ลง 4 Quadrant แบบ Deterministic (ไม่พึ่ง AI API), ปฏิทินเศรษฐกิจ 48 ชม., ไทม์ไลน์ 6 ชม. |
| **System Health** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/system_health.json` | สถานะหัวใจระบบ GREEN/YELLOW/RED รายโมดูล + บันทึกข้อผิดพลาดล่าสุด 25 รายการ |
| **Indicator Arena (50 ตัว)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/arena.json` | สนามประลอง 50 อินดิเคเตอร์, Elo, Tier S/A/B/C/FAIL, Block-Bootstrap MC DD |
| **Live Dual-Mode Bots Summary** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/live_bots_summary.json` | สรุปตาราง 50 อันดับ × 2 โหมด + 10 กลุ่มบอท + `auto_report` (โหลดเร็วบนมือถือ) |
| **Per-Asset Bot Splits** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/bots_BTC.json` (`ETH`/`GOLD`/`SPY`/`EURUSD`) | ข้อมูลบอท 50 ตัวแยกเฉพาะรายสินทรัพย์ (ขนาดเบา ~30KB) |
| **Live Dual-Mode Bots Full** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/live_bots.json` | ลีกบอท 50 ตัวเต็ม (เริ่ม ฿10,000 แยก H1 และ D1, √impact slippage + live carry + Politis-Romano CI) |
| **Squads History & Audit** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/squads_history.json`, `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/rebalance_audit.json` | กราฟประวัติ 10 กลุ่มบอท และบันทึกการสับเปลี่ยนตัวเข้า-ออก |
| **News, VIP & Dip-Watch** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/catalysts.json` | ข่าวคัดกรอง Tier 1-3 + คลัสเตอร์ 2 ภาษา + ตารางความแม่นยำแหล่งข่าว |
| **Quant Alpha & Risk** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/quant_alpha.json` | MTF Alignment, Drift Monitor, 4-State Regime, Portfolio VaR/CVaR |
| **Compact AI Context** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/ai_context.json` | ไฟล์สรุปย่อสำหรับบอท Telegram และ AI (รวม 10 กลุ่มบอท + Attribution) |
| **Daily Time-Machine** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/history/index.json` + `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/history/{YYYY-MM}.json` | ข้อมูลย้อนหลังรายวันครบ OHLC, Macro, ข่าว, บอท และ 10 กลุ่มบอท |
| **Pro Derivatives & Macro** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/derivatives_macro.json` | Hyperliquid/OKX Funding & OI, Depeg Monitor, Spot ETF Flows, FRED Net Liquidity, ทองไทย 96.5% |
| **Pro Quant Alpha v5** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/pro_alpha.json` | DSR N=50, CSCV PBO, HMM, Hurst Router, Kalman 1D, HRP Weights |
| **Pro Screener & Structure** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/screener_structure.json` | Sector Rotation, Vol Squeeze, VPVR, Anchored VWAPs, FVG & Sweeps |
| **Core Strategy Engines (A & B)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/core_engines.json` | Engine A (Causal Trend+Vol+Momentum Rotation, Stage 1 1x/2x/WF/Plateau, live signals) & Engine B (Funding Rate Carry Scanner) |

## 2. Live 1-Second Real-Time Price Feeds (Global CORS `*`)
- **WebSocket:** `wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/paxgusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker`
- **Live Candlesticks REST:** `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=90`
