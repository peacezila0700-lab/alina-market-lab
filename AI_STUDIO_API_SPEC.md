# ALINA Market Lab — Backend API v1 Specification (สำหรับ Google AI Studio)

> **วิธีใช้:** ก๊อปไฟล์นี้ทั้งไฟล์ไปวางใน **Google AI Studio** แล้วสั่งว่า:
> *"ช่วยสร้างเว็บแอปมือถือสุดสวย (Dark Quant UI) ที่ดึงข้อมูลสดจาก API v1 ด้านล่างนี้ + ราคา Real-Time จาก Binance Vision WebSocket + ช่องคุยกับ Gemini AI โดยให้ผู้ใช้ใส่คีย์ใน localStorage"*

## 1. Live CORS-Ready JSON Endpoints (อัปเดตอัตโนมัติ 24/7 ด้วย GitHub Actions — ไม่ใช้ VPS)

| Endpoint | URL | ข้อมูลข้างใน |
|---|---|---|
| **Overview** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/overview.json` | สภาวะตลาด, Risk Score 0-100, `pre_live_readiness`, VIX/DIX/GEX, Event Blackout, ราคาและเกรดสินทรัพย์หลัก |
| **Indicator Arena (50 ตัว)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/arena.json` | สนามประลอง 50 อินดิเคเตอร์ (รวม ⚡ ซิ่งถี่ 7, เริ่ม ฿10,000), Elo, Tier S/A/B/C/FAIL, Block-Bootstrap MC DD, 60-run Monkey Baseline, ข้อดี/ข้อเสียภาษาไทย |
| **Live Dual-Mode Bots Summary (เร็ว <60KB)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/live_bots_summary.json` | สรุปตาราง 50 อันดับ × 2 โหมด + `ensemble_benchmarks` + metadata ราคาสำหรับโหลดเร็วบนมือถือ |
| **Live Dual-Mode Bots Full (50 บอท × 2 โหมด)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/live_bots.json` | ลีกบอท 50 ตัวเต็ม (เริ่ม ฿10,000 แยก ⚡ เทรดสั้น H1 และ 🐢 ถือยาว D1, next-bar-open + vol slippage + carry + wick liquidation) |
| **News, VIP & Dip-Watch** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/catalysts.json` | เจาะลึกสาเหตุตลาดด้วย Gemini 4-Model Fallback + XSS-safe Links + Cross-Source Verification + ตารางความแม่นยำคนดัง |
| **Quant Alpha & Risk** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/quant_alpha.json` | MTF Alignment (H1+D1), `drift_monitor`, 4-State Regime, Meta-Prob %, FreqAI OOD Guard, Conformal Cones 80%, Portfolio VaR/CVaR |
| **Compact AI Context** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/ai_context.json` | ไฟล์สรุปย่อพิเศษขนาดเล็กสำหรับป้อนเป็น System Context ให้ Gemini AI ตอบคำถามผู้ใช้ทันที |
| **Daily Time-Machine Index** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/history/index.json` | รายชื่อเดือน (`months`) และวันที่ย้อนหลังทั้งหมด (`dates`) เรียงจากล่าสุด → เก่าสุด |
| **Daily Time-Machine Month** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/history/{YYYY-MM}.json` | ข้อมูลรายวันครบทั้ง OHLC, Risk/Macro, สาเหตุที่ราคาขึ้น-ลง, ข่าว, และสรุปผลบอทของทุกวันในเดือนนั้น |
| **Pro Derivatives & Macro** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/derivatives_macro.json` | Hyperliquid/OKX Funding & OI, Orderbook OBI/CVD, Deribit Max Pain/DVOL, FRED Net Liquidity/OAS, Polymarket Odds, SEC EDGAR, ราคาทองไทย 96.5% |
| **Pro Quant Alpha v5** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/pro_alpha.json` | DSR N=50, CSCV PBO, Triple-Barrier, 3-State HMM, Hurst Router, Kalman 1D, Pairs Z-Score, HRP Weights, 3 Institutional Super-Bots, Crash Simulator, Analogs |
| **Pro Screener & Structure** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/screener_structure.json` | Global 7-Sector Rotation, Vol Squeeze Radar, VPVR (VAL/POC/VAH), Anchored VWAPs, FVG & Liquidity Sweeps, Priority Smart Alerts |

## 2. Live 1-Second Real-Time Price Feeds (Global CORS `*`)
- **WebSocket:** `wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/paxgusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker`
- **Live Candlesticks REST:** `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=90`

## 3. Security Rule (สำคัญ)
- ห้ามฝัง `GEMINI_API_KEY` ลงในโค้ด frontend เด็ดขาด ให้เก็บใน `localStorage` ของเครื่องผู้ใช้ และยิงตรงไปที่ `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent` (พร้อม fallback `gemini-flash-latest`) ด้วย header `X-goog-api-key`
