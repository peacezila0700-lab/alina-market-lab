# ALINA Market Lab — Backend API v1 Specification (สำหรับ Google AI Studio)

> **วิธีใช้:** ก๊อปไฟล์นี้ทั้งไฟล์ไปวางใน **Google AI Studio** แล้วสั่งว่า:
> *"ช่วยสร้างเว็บแอปมือถือสุดสวย (Dark Quant UI) ที่ดึงข้อมูลสดจาก API v1 ด้านล่างนี้ + ราคา Real-Time จาก Binance Vision WebSocket + ช่องคุยกับ Gemini AI โดยให้ผู้ใช้ใส่คีย์ใน localStorage"*

## 1. Live CORS-Ready JSON Endpoints (อัปเดตอัตโนมัติ 24/7 ด้วย GitHub Actions — ไม่ใช้ VPS)

| Endpoint | URL | ข้อมูลข้างใน |
|---|---|---|
| **Overview** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/overview.json` | สภาวะตลาด, Risk Score 0-100, VIX/DIX/GEX, Event Blackout, ราคาและเกรดสินทรัพย์หลัก |
| **Indicator Arena (50 ตัว)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/arena.json` | สนามประลอง 50 อินดิเคเตอร์ (รวม ⚡ ซิ่งถี่ 7, เริ่ม ฿10,000), คะแนน Elo, Tier S/A/B/C/FAIL, Monte Carlo DD, Cost-2x, ข้อดี/ข้อเสียภาษาไทย, จุด BUY/SELL บนกราฟ |
| **Live Dual-Mode Bots (50 บอท × 2 โหมด)** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/live_bots.json` | ลีกบอท 50 ตัว เริ่ม ฿10,000 แยก ⚡ เทรดสั้น H1 และ 🐢 ถือยาว D1 พร้อมกำไร-ขาดทุนรายวัน (Daily PnL), กำไรรวม, และแท็ก 🔥 เพิ่งมาดี / 🏆 ดีสม่ำเสมอ |
| **News, VIP & Dip-Watch** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/catalysts.json` | เจาะลึกสาเหตุตลาดขึ้น-ลงด้วย Gemini Search Grounding, คำพูด/ทวีตคนดัง, เช็กลิสต์ช้อนหรือรอ (`DIP_WATCH`/`WAIT`/`AVOID_KNIFE`), ตารางความแม่นยำคนดังและสำนักข่าว |
| **Quant Alpha & Risk** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/quant_alpha.json` | MTF Alignment (H1+D1), 4-State Regime, Meta-Prob %, FreqAI OOD Guard, Conformal Cones 80%, Portfolio VaR/CVaR, Crypto Fear & Greed, Top-3 Non-Redundant Ensemble |
| **Compact AI Context** | `https://peacezila0700-lab.github.io/alina-market-lab/api/v1/ai_context.json` | ไฟล์สรุปย่อพิเศษขนาดเล็กสำหรับป้อนเป็น System Context ให้ Gemini AI ตอบคำถามผู้ใช้ทันที |

## 2. Live 1-Second Real-Time Price Feeds (Global CORS `*`)
- **WebSocket:** `wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/paxgusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker`
- **Live Candlesticks REST:** `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=90`

## 3. Security Rule (สำคัญ)
- ห้ามฝัง `GEMINI_API_KEY` ลงในโค้ด frontend เด็ดขาด ให้เก็บใน `localStorage` ของเครื่องผู้ใช้ และยิงตรงไปที่ `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent` ด้วย header `X-goog-api-key`
