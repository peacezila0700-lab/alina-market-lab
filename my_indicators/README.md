# คู่มือการนำ Indicator จากคนอื่นมาทดสอบจับผิด (TradingView Pine / MT4 / MT5)

> **Phase C Kill Point Active:** ห้ามนำอินดิเคเตอร์ของคนอื่นไปเทรดจริงก่อนผ่านการทดสอบ G1–G6

## 3 ขั้นตอนง่าย ๆ ในการเอาสูตรมาเทส

### ขั้นตอนที่ 1: ก๊อปปี้เทมเพลต
- สำหรับสูตรปกติใน Timeframe เดียว:
  ```bash
  cp alina_indicator_harness/template.py my_indicators/my_new_ind.py
  ```
- สำหรับสูตร Multi-Timeframe (MTF) ให้ดูตัวอย่างที่ [`example_mtf_ema_filter.py`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/my_indicators/example_mtf_ema_filter.py) โดยใช้ `causal_mtf_resample()` และฟังก์ชัน `ta_*` ใน [`pine_compat.py`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/alina_indicator_harness/pine_compat.py) เพื่อป้องกันการ Repaint

### ขั้นตอนที่ 2: รันตรวจ 6 ด่านรวดเดียวหลายสินทรัพย์
```bash
python3 scripts/import_indicator_check.py --module my_indicators/my_new_ind.py
```
หรือถ้าอยากเทียบความตรงกับไฟล์ที่ Export มาจาก TradingView / MT5 (Gate 3):
```bash
python3 scripts/import_indicator_check.py \
  --module my_indicators/my_new_ind.py \
  --assets SPY \
  --ref-csv path/to/tv_or_mt5_export.csv
```

### ขั้นตอนที่ 3: เอาตัวที่ผ่าน G1/G2 เข้า Telegram Watcher
ถ้าผ่าน G1 และ G2 (ไม่โกง/ไม่ Repaint) และต้องการให้บอทส่งสัญญาณแจ้งเตือนเข้า Telegram + เก็บคะแนน Self-Audit ทุกวัน ให้เพิ่ม path ของไฟล์ลงในช่อง `"custom_modules"` ของ [`configs/indicator_watch.json`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/configs/indicator_watch.json)

*(หมายเหตุ: ถ้าไม่อยากเขียน Python เอง แค่ก๊อปโค้ด Pine Script / MQL5 มาส่งให้ผู้ช่วยในแชตนี้แปลงและรันสคริปต์นี้ให้ได้เลย)*
