# ALINA 6-Gate Indicator Verification Harness

> **Phase C Kill Point Active:** ระบบนี้มีไว้สำหรับ **พิสูจน์และจับผิดอินดิเคเตอร์จากภายนอก** (TradingView Pine Script, MT4/MT5 MQL, หรือสูตรที่ดัดแปลงเอง) ด้วยมาตรฐาน Quant — ผลที่ผ่านเป็นแค่ `CANDIDATE_FOR_REVIEW` สำหรับวิจัยต่อ ยังไม่ใช่สัญญาณเทรดเงินจริง

---

## ด่านตรวจสอบทั้ง 6 ด่าน (The 6 Verification Gates)

| Gate | หน้าที่ | เงื่อนไขผ่าน / ตก |
|---|---|---|
| **G1 Contract** | เช็กโครงสร้างสัญญาณ | `signal` ต้องมีค่าเฉพาะ `{-1, 0, +1}`, ห้ามมี `NaN/Inf`, ห้ามแก้ DataFrame ต้นฉบับ, รันซ้ำต้องได้ค่าเดิมเป๊ะ |
| **G2 Causality** | **ด่านจับผิด Repaint / Look-ahead** | รันแบบตัดข้อมูลทีละช่วง (Prefix Replay) + แกล้งสลับราคาอนาคต (Future Scramble) — ถ้าค่าในอดีตเปลี่ยนแม้แต่แท่งเดียว → **`REJECT_REPAINT` ทันที** |
| **G3 Equivalence** | เทียบความตรงกับต้นฉบับ *(ตัวเลือก)* | เทียบกับไฟล์ CSV ที่ Export จาก TradingView / MT5 แท่งต่อแท่ง (`corr >= 0.999`, `signal match >= 99.5%`) |
| **G4 Costs** | Backtest แบบสมจริง | สัญญาณปิดแท่ง `t` เข้าที่ **`open[t+1]`** เสมอ, หัก Spread + Slippage + Commission + Funding/Borrow และทดสอบภาวะต้นทุน **2 เท่า (`2x Cost`)** |
| **G5 Statistics** | กันฟลุ๊ค & Multiple Testing | แยก `IS / VAL / OOS Lockbox`, รัน Circular-Shift Permutation Test, **Deflated Sharpe Ratio (DSR)** ตามจำนวน Trial ที่เคยเทสทั้งหมด, และ **Benjamini-Hochberg FDR** |
| **G6 Robustness** | ความนิ่งของพารามิเตอร์ & Regime | สแกนพารามิเตอร์ใกล้เคียงเฉพาะช่วง `IS+VAL` (ห้ามแอบดู `OOS`) และแยกผลตามสภาวะตลาด (`HIGH/LOW VOL`, `UP/DOWN TREND`) |

---

## วิธีใช้งานแบบเร็ว (Quickstart)

### 1. รันทดสอบอินดิเคเตอร์ตัวอย่าง + ตัวโกง (ดูว่า G2 จับ Repaint ได้จริง)
```bash
python3 scripts/verify_indicator.py \
  --data data/universe/SPY.csv \
  --all-builtin \
  --include-demos \
  --out-md reports/INDICATOR_HARNESS_DEMO.md
```

### 2. เอาอินดิเคเตอร์คนอื่นมาเสียบเทส
1. ก๊อปปี้เทมเพลตไปสร้างไฟล์ใหม่:
   ```bash
   cp alina_indicator_harness/template.py my_indicator.py
   ```
2. แปลงสูตร Pine Script / MQL5 ลงในเมธอด `compute(self, df)` โดยคืน `signal` (`-1`, `0`, `+1`)
3. รันตรวจ 6 ด่าน:
   ```bash
   python3 scripts/verify_indicator.py --data data/universe/BTC.csv --module my_indicator.py
   ```
   หากต้องการจำลองเทรดฝั่งเดียว (เช่น Spot ซื้ออย่างเดียว ห้าม Short) ให้เติม `--long-only`

### 3. เทียบความตรงกับ TradingView / MT5 (Gate 3)
1. Export ข้อมูลจาก Chart บน TradingView (`Export chart data` → CSV ที่มีคอลัมน์เวลา + คอลัมน์ค่าอินดิเคเตอร์ที่ชื่อตรงกัน) หรือจาก MT5 Strategy Tester / Script
2. รันพร้อม `--ref-csv`:
   ```bash
   python3 scripts/verify_indicator.py \
     --data data/universe/SPY.csv \
     --module my_indicator.py \
     --ref-csv path/to/tv_export.csv
   ```
