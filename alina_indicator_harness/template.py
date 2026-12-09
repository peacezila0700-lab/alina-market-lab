"""Starter template: copy this file to port & test any indicator from TradingView / MT5 / forums.

วิธีใช้งาน (How to use):
1. ก๊อปปี้ไฟล์นี้ เช่น `cp alina_indicator_harness/template.py my_indicators/supertrend.py`
2. เปลี่ยนชื่อคลาส, `name`, `defaults`, `neighbourhood`, `source` และเขียนสูตรใน `compute(self, df)`
3. คืนค่า DataFrame ที่มีคอลัมน์ `signal` (ค่าต้องเป็น -1, 0, หรือ +1 เท่านั้น; ช่วง warm-up ให้เป็น 0)
4. รันทดสอบทั้ง 6 ด่าน:
   python3 scripts/verify_indicator.py --data data/universe/SPY.csv --module my_indicators/supertrend.py

กับดักที่ทำให้ตกด่าน G2 (Common Repainting Traps to Avoid):
- ห้ามใช้ `shift(-k)` หรือมองแท่งอนาคต (`df.close.shift(-1)`)
- ห้ามใช้ `rolling(..., center=True)` (เช่น ZigZag / Fractal ที่ต้องรอดูแท่งขวาแล้วค่อยวาดย้อนหลัง)
- ห้าม Normalize ด้วยค่า Mean/Std ของทั้งไฟล์ (`(x - x.mean()) / x.std()`) -> ต้องใช้ `.rolling()` หรือ `.expanding()` เท่านั้น
- ถ้าดึง Timeframe ใหญ่มาเทียบ (MTF) ต้องรอให้แท่งใหญ่ปิดก่อน (`shift(1)` หรือ forward-fill หลังปิดแท่ง)
"""
from __future__ import annotations

import pandas as pd

from alina_indicator_harness.core import Indicator, crossover_state


class ExampleEMACross(Indicator):
    """Working example: causal EMA crossover (replace with your ported Pine/MQL5 formula)."""

    name = "example_ema_cross"
    defaults = {"fast": 12, "slow": 26}
    neighbourhood = {"fast": [8, 12, 16, 20], "slow": [21, 26, 34, 50]}
    source = "template example — causal EMA crossover"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        fast_n = int(self.params["fast"])
        slow_n = int(self.params["slow"])
        ema_fast = df["close"].ewm(span=fast_n, adjust=False, min_periods=fast_n).mean()
        ema_slow = df["close"].ewm(span=slow_n, adjust=False, min_periods=slow_n).mean()
        sig = crossover_state(ema_fast, ema_slow)
        return pd.DataFrame(
            {"ema_fast": ema_fast, "ema_slow": ema_slow, "signal": sig},
            index=df.index,
        )
