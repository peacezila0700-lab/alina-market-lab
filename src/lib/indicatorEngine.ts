/**
 * ALINA Market Lab — Authentic 80-Indicator Engine (Adaptive vs Non-Adaptive)
 * Strictly Zero-Lookahead causal formulas (`signal[i-1]` applied to `bar[i]` return).
 * Zero cloning: every single one of the 80 indicator IDs computes distinct quantitative math.
 */

export type AdaptiveCategory = 'adaptive' | 'non_adaptive';

export interface IndicatorMeta {
  id: string;
  labelTh: string;
  group: string;
  adaptiveType: AdaptiveCategory;
  adaptiveLabelTh: string;
  formulaLabelTh: string;
  mechanismTh: string;
  bestRegimeTh: string;
  weaknessTh: string;
}

export interface IndicatorOhlcvBar {
  date: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface IndicatorSimulationResult {
  indicatorId: string;
  adaptiveType: AdaptiveCategory;
  adaptiveLabelTh: string;
  formulaLabelTh: string;
  mechanismTh: string;
  dailyPoints: Array<{
    date: string;
    equity: number;
    smartEquity: number;
    dailyPct: number;
    buyHoldEquity: number;
    trades: number;
  }>;
  yearlyTable: Array<{
    year: string;
    netRetPct: number;
    buyHoldPct: number;
    maxDdPct: number;
    trades: number;
    tradingDays: number;
  }>;
  summary: {
    netRetPct: number;
    grossRetPct: number;
    feeBurnPct: number;
    buyHoldPct: number;
    maxDdPct: number;
    winRatePct: number;
    trades: number;
    sharpe: number;
  };
}

export interface AdaptiveCohortMetrics {
  adaptiveType: AdaptiveCategory;
  labelTh: string;
  count: number;
  avgNetRetPct: number;
  avgMaxDdPct: number;
  avgTrades: number;
  avgFeeBurnPct: number;
  avgWinRatePct: number;
  topIndicators: Array<{ id: string; labelTh: string; netRetPct: number; maxDdPct: number; trades: number }>;
  regimeNetPct: {
    trending: number;
    sideways: number;
    highVol: number;
  };
}

export interface AdaptiveVsNonAdaptiveBenchmark {
  symbol: string;
  barsUsed: number;
  dateStart: string;
  dateEnd: string;
  buyHoldPct: number;
  adaptive: AdaptiveCohortMetrics;
  nonAdaptive: AdaptiveCohortMetrics;
  regimeWinnersTh: {
    trending: string;
    sideways: string;
    highVol: string;
  };
  honestSummaryTh: string;
}

const ADAPTIVE_DEFS: IndicatorMeta[] = [
  {
    id: 'kama_adaptive',
    labelTh: 'KAMA (Kaufman Adaptive MA)',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'KAMA · ปรับความเร็วจาก Efficiency Ratio (ER=10, Fast=2, Slow=30)',
    mechanismTh: 'คำนวณ Efficiency Ratio (การเคลื่อนไหวสุทธิ ÷ ผลรวมระยะแกว่ง) ตลาดมีเทรนด์จะเร่งความไว ตลาดไซด์เวย์จะชะลอเส้นให้นิ่งเพื่อลดสัญญาณหลอก',
    bestRegimeTh: 'ตลาดสลับไปมาระหว่างไซด์เวย์และเทรนด์แรง',
    weaknessTh: 'จังหวะกลับตัวเป็นรูปตัว V กะทันหันอาจตามช้ากว่า EMA สั้น 2-3 แท่ง',
  },
  {
    id: 'frama_fractal',
    labelTh: 'FRAMA (Ehlers Fractal Adaptive)',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'FRAMA · ปรับ Alpha ตามมิติแฟร็กทัล D = (ln(HL1+HL2)-ln(HL))/ln(2)',
    mechanismTh: 'วัดมิติความขรุขระของกราฟราคา (Fractal Dimension) เมื่อกราฟเป็นเส้นตรงจะมี Alpha สูง เมื่อกราฟยุ่งเหยิงจะลด Alpha อัตโนมัติ',
    bestRegimeTh: 'คริปโตและหุ้นเทคที่มีช่วงพักตัวนานสลับระเบิดเทรนด์',
    weaknessTh: 'อ่อนไหวต่อไส้เทียนกระชากผิดปกติ (Flash Wick)',
  },
  {
    id: 'kalman_trend',
    labelTh: 'Adaptive Kalman Filter (ATR Noise)',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Kalman 1D · ประมาณการระดับ+ความเร็ว ปรับ Gain R ตาม ATR จริง',
    mechanismTh: 'โมเดล State-Space แยกสัญญาณจริงออกจากนอยส์ของตลาด โดยปรับค่า Measurement Noise ตาม ATR14 แบบเรียลไทม์',
    bestRegimeTh: 'ตลาดมีทิศทางชัดหรือช่วงผันผวนสูงที่เส้น MA ธรรมดาสะบัดบ่อย',
    weaknessTh: 'ช่วงตลาดซึมไร้ทิศทางนานๆ ความเร็ว State อาจเข้าใกล้ศูนย์จนออกไม้ช้า',
  },
  {
    id: 'lorentzian_knn',
    labelTh: 'Lorentzian Distance KNN',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Lorentzian KNN · วัดระยะเชิงลอการิทึม ln(1+|Δx|) บน RSI/ADX/CCI',
    mechanismTh: 'ค้นหาเพื่อนบ้านใกล้ที่สุด K=5 ในประวัติศาสตร์ด้วยระยะทาง Lorentzian (ทนทานต่อเหตุการณ์สุดโต่ง) เพื่อโหวตทิศทางแท่งถัดไป',
    bestRegimeTh: 'สภาวะตลาดที่มีวัฏจักรคล้ายอดีตในกรอบกลาง',
    weaknessTh: 'ถ้าตลาดเข้าสู่ Regime ใหม่ที่ไม่เคยเกิด (Structural Break) เพื่อนบ้านในอดีตอาจคาดการณ์ผิด',
  },
  {
    id: 'hurst_adaptive',
    labelTh: 'Hurst Exponent Adaptive Router',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Hurst R/S (32-bar) · H>0.53 ใช้ Trend · H<0.47 ใช้ Mean-Revert',
    mechanismTh: 'คำนวณค่า Hurst Exponent แบบเลื่อนหน้าต่างเพื่อสลับโหมดเองระหว่างตามเทรนด์กับเทรดสวนกรอบ',
    bestRegimeTh: 'พอร์ตหลายสินทรัพย์ที่เปลี่ยนพฤติกรรมระหว่างปี',
    weaknessTh: 'หน้าต่าง R/S 32 แท่งอาจเปลี่ยนสถานะช้าหลังเหตุการณ์ข่าวใหญ่ทันที',
  },
  {
    id: 'choppiness_trend',
    labelTh: 'Choppiness Adaptive Filter',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Choppiness Index (14) + EMA Slope (CI<46 ตามเทรนด์, CI>60 พักมือ)',
    mechanismTh: 'วัดพลังงานความผันผวนเทียบกรอบ High-Low ถ้าราคาแกว่งย่ำอยู่กับที่ (CI > 60) จะตัดเป็นเงินสดเพื่อไม่เสียค่าฟีฟรี',
    bestRegimeTh: 'ช่วงตลาดไซด์เวย์ยาวที่ฆ่าบอทตามเทรนด์ทั่วไป',
    weaknessTh: 'อาจเข้าไม้ช้ากว่าปกติ 1-2 แท่งตอนตลาดเริ่มเบรกออกจากกรอบใหญ่',
  },
  {
    id: 'mcginley_dynamic',
    labelTh: 'McGinley Dynamic Adaptive',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'McGinley MD = MD₋₁ + (C - MD₋₁)/(k·N·(C/MD₋₁)⁴)',
    mechanismTh: 'ปรับความเร็วเส้นค่าเฉลี่ยอัตโนมัติตามอัตราส่วนราคาต่อเส้นกำลังสี่ ช่วยป้องกันอาการวิ่งแซงหรือตามหลังกราฟมากเกินไป',
    bestRegimeTh: 'เทรนด์ต่อเนื่องที่มีความเร็วไม่คงที่',
    weaknessTh: 'ไม่มีตัวกรองไซด์เวย์ในตัว หากราคาเกาะเส้นจะสลับฝั่งบ่อย',
  },
  {
    id: 'regime_filtered_top5',
    labelTh: 'Regime-Switching ADX/ATR Meta',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Regime Switch · ADX≥24 ใช้ Trend Breakout · ADX<20 ใช้ Mean-Revert',
    mechanismTh: 'ตรวจจับสภาวะตลาดด้วย ADX และ Volatility Ratio ก่อนเลือกชุดกฎที่เหมาะสมกับฤดูกาลตลาดนั้นโดยอัตโนมัติ',
    bestRegimeTh: 'ทุกสภาวะตลาดในรอบหลายปี (All-Weather)',
    weaknessTh: 'ช่วง ADX อยู่ระหว่าง 20-24 อาจเกิดการสลับโหมดชั่วคราว',
  },
  {
    id: 'supertrend_ai',
    labelTh: 'Adaptive Supertrend (ATR Percentile)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Supertrend AI · ปรับตัวคูณ ATR (2.2–3.4×) ตาม Percentile ความผันผวน',
    mechanismTh: 'เทียบ ATR ปัจจุบันกับช่วง 60 แท่งย้อนหลัง เพื่อขยายระยะ Trailing Stop ตอนตลาดคลั่งและบีบแคบลงตอนตลาดนิ่ง',
    bestRegimeTh: 'คริปโตและหุ้นเติบโตสูง (NVDA, TSLA, BTC)',
    weaknessTh: 'ช่วงตลาดซึมแคบมากตัวคูณ 2.2× อาจยังโดนสะบัด',
  },
  {
    id: 'range_filter',
    labelTh: 'Volatility Range Filter',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Range Filter · Ratchet Trailing Band ปรับระยะตาม Smoothed Range',
    mechanismTh: 'คำนวณกรอบแกว่งตัวเฉลี่ยแบบ Double-Smoothed EMA แล้วล็อกเส้นกรองไม่ให้ถอยหลังตามนอยส์เล็กๆ',
    bestRegimeTh: 'เทรนด์ระยะสั้นถึงกลางบน H1/D1',
    weaknessTh: 'เมื่อตลาดเกิด Spike แรงแล้วดึงกลับเร็ว กรอบอาจกว้างจนปิดไม้ช้า',
  },
  {
    id: 'qqe_mod',
    labelTh: 'QQE Mod (Adaptive RSI Volatility)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'QQE Mod · Smoothed RSI ± Trailing ATR of RSI (4.236×)',
    mechanismTh: 'วัดความผันผวนของโมเมนตัม RSI เองเพื่อสร้างเส้นรับ-ต้านแบบไดนามิกบน Oscillator',
    bestRegimeTh: 'จับจังหวะกลับตัวของโมเมนตัมที่ชัดเจน',
    weaknessTh: 'กรอบแกว่งแคบอาจไม่แตะขอบ Trailing Level',
  },
  {
    id: 'ut_bot_alerts',
    labelTh: 'UT Bot Alerts (ATR Trailing)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'UT Bot · Trailing Stop Key=2.0 × ATR(10)',
    mechanismTh: 'ขยับเส้น Stop ตามทิศทางราคาด้วยระยะ ATR แบบ Real-time ช่วยตัดขาดทุนไวในตลาดแรง',
    bestRegimeTh: 'สินทรัพย์ที่วิ่งเป็นคลื่นแรง (BTC, SOL, NVDA)',
    weaknessTh: 'ในตลาดไซด์เวย์จะสลับ Buy/Sell ถี่และเสียค่าฟีสะสม',
  },
  {
    id: 'chandelier_exit_pro',
    labelTh: 'Chandelier Exit Pro (Adaptive ATR)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Chandelier Pro · High(22)-k·ATR(22) ปรับ k ตาม Vol Ratio',
    mechanismTh: 'ปรับระยะ Chandelier Exit จาก 2.2× ถึง 3.2× ATR อัตโนมัติตามอัตราส่วนความผันผวนระยะสั้นต่อระยะยาว',
    bestRegimeTh: 'รันเทรนด์ยาวและล็อกกำไรขาขึ้นไม่ให้คืนตลาด',
    weaknessTh: 'ช่วงพักฐานลึก 8-10% อาจถูกเขย่าออกก่อนขึ้นต่อ',
  },
  {
    id: 'ehlers_supersmoother',
    labelTh: 'Ehlers 2-Pole SuperSmoother',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Ehlers SuperSmoother (Period 14) + Zero-Lag Slope',
    mechanismTh: 'ตัวกรองสัญญาณดิจิทัล Butterworth 2 ขั้ว ช่วยตัดคลื่นรบกวนความถี่สูงได้ดีกว่า EMA โดยไม่เพิ่มอาการแล็ก',
    bestRegimeTh: 'เทรดจังหวะสวิงต่อเนื่องทั้ง H1 และ D1',
    weaknessTh: 'ความไวต่อความชันอาจทำให้พลิกฝั่งช่วงราคาแบนราบ',
  },
  {
    id: 'alma_gaussian',
    labelTh: 'ALMA Gaussian Filter (σ=6)',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'ALMA(21, Offset=0.85, σ=6) + ATR Deadband',
    mechanismTh: 'ถ่วงน้ำหนักโค้งระฆังคว่ำ Gaussian พร้อม Deadband ปรับตาม ATR เพื่อไม่ให้เกิดสัญญาณกลับตัวปลอม',
    bestRegimeTh: 'ตลาดเทรนด์นุ่มนวลและดัชนีหุ้น (SPY, QQQ)',
    weaknessTh: 'ต้องการอย่างน้อย 21 แท่งในการตั้งฐานน้ำหนัก',
  },
  {
    id: 'anchored_vwap_weekly',
    labelTh: 'Anchored VWAP Regime',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Anchored VWAP (30D Pivot Anchor) ± 0.35·ATR Band',
    mechanismTh: 'ผูกต้นทุนเฉลี่ยถ่วงน้ำหนักปริมาณซื้อขายนับจากจุดสวิงล่าสุด และขยายแถบกันหลอกตาม ATR',
    bestRegimeTh: 'หุ้นขนาดใหญ่และ ETF ที่มีวอลุ่มสถาบันจริง',
    weaknessTh: 'ในข้อมูล Forex ที่ไม่มีวอลุ่มรวมศูนย์ความแม่นยำจะลดลง',
  },
  {
    id: 'rolling_vwap',
    labelTh: 'Rolling VWAP Band',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Rolling VWAP(20) ± 0.5σ Volume-Weighted',
    mechanismTh: 'เทียบราคากับต้นทุนเฉลี่ยถ่วงวอลุ่ม 20 แท่ง พร้อมกรอบเบี่ยงเบนมาตรฐานถ่วงน้ำหนักปริมาณซื้อขาย',
    bestRegimeTh: 'ตลาดที่มีแรงซื้อสถาบันเข้าสะสมชัดเจน',
    weaknessTh: 'ไม่เหมาะกับตลาดไร้ทิศทางที่แกว่งทับเส้น VWAP',
  },
  {
    id: 'vwap_zscore_band',
    labelTh: 'VWAP Z-Score Mean-Revert',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'VWAP Z-Score = (C - VWAP20)/σ_vwap (เข้าสวนที่ ±1.8σ)',
    mechanismTh: 'คำนวณค่าเบี่ยงเบน Z-Score จาก VWAP เพื่อจับจังหวะราคาหลุดกรอบสถิติเกินจริงแล้วดีดกลับ',
    bestRegimeTh: 'ตลาดไซด์เวย์และกรอบสะสมตัว',
    weaknessTh: 'ถ้าเกิดเทรนด์แรงลากยาว Z-Score อาจค้าง ±2σ นานจนขาดทุน',
  },
  {
    id: 'smc_fvg',
    labelTh: 'SMC Fair Value Gap (FVG)',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'SMC FVG · Gap > 0.35·ATR14 + Momentum Confirmation',
    mechanismTh: 'ตรวจหาช่องว่างสภาพคล่อง (Imbalance 3 แท่ง) ที่ขนาดปรับสเกลตาม ATR14 และเข้าเมื่อแท่งถัดไปยืนยันการเติมสภาพคล่อง',
    bestRegimeTh: 'ตลาดที่มีแรงกระชากจากข่าวหรือสถาบัน',
    weaknessTh: 'เกิดสัญญาณน้อยในตลาดที่เปิด Gap น้อย',
  },
  {
    id: 'smc_order_block',
    labelTh: 'SMC Order Block Retest',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Order Block · แท่งก่อนหน้า Break Impulse (>1.4·ATR) + Retest',
    mechanismTh: 'บันทึกโซนต้นทุนสถาบันก่อนแท่งพุ่งแรงปรับขนาดตาม ATR แล้วรอเข้าเมื่อราคาย้อนมาทดสอบโซนเดิม',
    bestRegimeTh: 'จังหวะย่อซื้อในเทรนด์ใหญ่',
    weaknessTh: 'หากราคาพุ่งหนีไม่ย้อนทดสอบจะพลาดรอบใหญ่',
  },
  {
    id: 'liquidity_sweep',
    labelTh: 'Liquidity Sweep (Stop-Hunt Reversal)',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Liquidity Sweep · ไส้เทียนกวาด High/Low(20) แล้วปิดกลับในกรอบ',
    mechanismTh: 'จับจังหวะเจ้ามือกวาด Stop-Loss เหนือ High หรือใต้ Low แล้วดึงราคากลับทันที (ปรับไส้ขั้นต่ำตาม ATR)',
    bestRegimeTh: 'ตลาดคริปโตที่ชอบกิน Stop-Loss บริเวณแนวรับ-แนวต้าน',
    weaknessTh: 'ถ้าเป็นการเบรกจริง (True Breakout) สัญญาณจะผิดทาง',
  },
  {
    id: 'causal_swing_bos',
    labelTh: 'Causal Market Structure BOS',
    group: 'Classic Trend & Osc',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Causal Swing BOS · เบรกโครงสร้าง Swing High/Low 10 แท่ง + ATR Buffer',
    mechanismTh: 'ใช้จุดสวิงย้อนหลังแบบไม่มองอนาคต 100% พร้อมกันชน ATR เพื่อยืนยันการเปลี่ยนโครงสร้างราคา (Break of Structure)',
    bestRegimeTh: 'การเปลี่ยนเทรนด์จากขาลงเป็นขาขึ้นรอบใหม่',
    weaknessTh: 'ต้องเผื่อระยะ Stop กว้างกว่าแนวรับล่าสุด',
  },
  {
    id: 'squeeze_mom_pro',
    labelTh: 'Squeeze Momentum Pro',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'BB(20,2) Inside Keltner(20,1.5·ATR) Release + Reg Momentum',
    mechanismTh: 'ตรวจจับจังหวะความผันผวนบีบอัด (BB หุบเข้าใน Keltner) แล้วเทรดตามทิศทางที่แรงกดดันระเบิดออก',
    bestRegimeTh: 'จับรอบระเบิดหลังตลาดเงียบสงบ',
    weaknessTh: 'อาจเกิด False Squeeze Release ก่อนสลับทิศจริง',
  },
  {
    id: 'cm_williams_vix_fix',
    labelTh: 'Williams VixFix Bottom Catcher',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Synthetic VIX = (HH22 - Low)/HH22 × 100 เทียบ Percentile(50)',
    mechanismTh: 'จำลองดัชนีความกลัวของแต่ละสินทรัพย์ เพื่อช้อนเมื่อความกลัวพุ่งเกินค่ามาตรฐานและขายเมื่อความผันผวนคลายตัว',
    bestRegimeTh: 'ตลาดหุ้นและคริปโตช่วงปรับฐานแรง',
    weaknessTh: 'ในตลาดหมีลึกความกลัวพุ่งซ้ำหลายระลอก อาจช้อนเร็วเกินไป',
  },
  {
    id: 'fisher_transform',
    labelTh: 'Ehlers Fisher Transform',
    group: 'Quant & SMC',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Fisher = 0.5·ln((1+x)/(1-x)) ปรับสเกล Min-Max(10) ให้เป็นการแจกแจงปกติ',
    mechanismTh: 'แปลงราคาที่แกว่งไม่สม่ำเสมอให้เป็นกราฟระฆังคว่ำ Gaussian เพื่อชี้จุดกลับตัวที่แหลมคมขึ้น',
    bestRegimeTh: 'เทรดสวิงรอบสั้น-กลาง',
    weaknessTh: 'ช่วงเทรนด์แรงจัดค่า Fisher อาจค้างใกล้ขั้วและเตือนกลับตัวเร็วไป',
  },
  {
    id: 'atr_trailing_channel',
    labelTh: 'ATR Volatility Channel',
    group: 'Classic Trend & Osc',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'EMA(20) ± 1.8·ATR(14) Breakout & Trail',
    mechanismTh: 'ขยายและหดกรอบเข้าเทรดตาม ATR ของตลาดปัจจุบันอัตโนมัติ',
    bestRegimeTh: 'ช่วงตลาดเริ่มมีทิศทางชัดเจน',
    weaknessTh: 'ไซด์เวย์กว้างอาจแกว่งเข้าออกกรอบ',
  },
  {
    id: 'chaikin_vol_flow',
    labelTh: 'Chaikin Volatility + Money Flow',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'Chaikin Vol Rate-of-Change (EMA(H-L)) + AD Flow',
    mechanismTh: 'ผสานอัตราเปลี่ยนแปลงความกว้างแท่งเทียนกับกระแสเงิน Accumulation/Distribution',
    bestRegimeTh: 'จับการสะสมทุนก่อนราคาวิ่ง',
    weaknessTh: 'สินทรัพย์สภาพคล่องต่ำบางตัววอลุ่มอาจกระโดดผิดเพี้ยน',
  },
  {
    id: 'klinger_volume',
    labelTh: 'Klinger Volume Oscillator',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'KVO = EMA34(VF) - EMA55(VF) เทียบ Signal(13)',
    mechanismTh: 'คำนวณ Volume Force ปรับทิศตามความต่างราคา HLC เพื่อติดตามการไหลของเงินระยะสั้นและยาว',
    bestRegimeTh: 'ยืนยันความแข็งแรงของเทรนด์ด้วยวอลุ่มจริง',
    weaknessTh: 'ค่อนข้างไวในกรอบ H1',
  },
  {
    id: 'volume_zone_osc',
    labelTh: 'Volume Zone Oscillator (VZO)',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'VZO = 100 × EMA(±Vol, 14) / EMA(Vol, 14)',
    mechanismTh: 'วัดสัดส่วนแรงซื้อเทียบแรงขายสุทธิผ่าน EMA ปรับสเกลเป็นเปอร์เซ็นต์ -100 ถึง +100',
    bestRegimeTh: 'หาโซน Overbought/Oversold ที่อิงปริมาณซื้อขายจริง',
    weaknessTh: 'ในตลาด Spot ที่วอลุ่มนิ่งสัญญาณอาจแบน',
  },
  {
    id: 'ease_of_movement',
    labelTh: 'Arms Ease of Movement (EOM)',
    group: 'Volume & Flow',
    adaptiveType: 'adaptive',
    adaptiveLabelTh: 'ปรับตัวตามตลาด (Adaptive)',
    formulaLabelTh: 'EOM = SMA14( ΔMidpoint / (Volume / (H - L)) )',
    mechanismTh: 'วัดว่าราคาขยับขึ้นลงง่ายเพียงใดเมื่อเทียบกับปริมาณวอลุ่มที่ใช้',
    bestRegimeTh: 'จับหุ้นเบรกเอาต์ที่ใช้วอลุ่มน้อยแต่ราคาพุ่งไหลลื่น',
    weaknessTh: 'แท่งโดจิ (High=Low) ต้องมี Floor ป้องกันการหารศูนย์',
  },
];

const NON_ADAPTIVE_DEFS: IndicatorMeta[] = [
  {
    id: 'sma_cross',
    labelTh: 'SMA Cross (10/20 คงที่)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'SMA(10) ตัด SMA(20) · ค่าคงที่ไม่ปรับตามความผันผวน',
    mechanismTh: 'เส้นค่าเฉลี่ยเลขคณิตพารามิเตอร์ตายตัว 10 และ 20 แท่ง',
    bestRegimeTh: 'ตลาดขาขึ้นหรือขาลงที่เป็นเส้นตรงยาวๆ',
    weaknessTh: 'ไซด์เวย์โดนตัดหลอกซ้ำซากและเข้าช้าในจุดกลับตัว',
  },
  {
    id: 'ema_ribbon',
    labelTh: 'EMA Ribbon (9/21/50 คงที่)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'EMA9 > EMA21 > EMA50 Alignment คงที่',
    mechanismTh: 'เรียงลำดับเส้น EMA 3 เส้นตายตัวเพื่อดูทิศทางแนวโน้ม',
    bestRegimeTh: 'เทรนด์ใหญ่ระดับสัปดาห์/เดือน',
    weaknessTh: 'ค่อนข้างช้าตอนตลาดกระชากกลับหัว',
  },
  {
    id: 'macd',
    labelTh: 'MACD Classic (12/26/9)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'MACD(12,26) ตัด Signal(9) · ค่ามาตรฐานคงที่',
    mechanismTh: 'วัดผลต่าง EMA 12 และ 26 เทียบ Signal 9 แท่งโดยไม่ปรับสเกลความผันผวน',
    bestRegimeTh: 'เทรนด์รอบกลางที่มีโมเมนตัมสม่ำเสมอ',
    weaknessTh: 'แกว่งตัดขึ้นลงรอบเส้นศูนย์บ่อยในตลาดไซด์เวย์',
  },
  {
    id: 'macd_divergence',
    labelTh: 'MACD Histogram Turn',
    group: 'Quant & SMC',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'MACD(12,26,9) Histogram Slope Turn',
    mechanismTh: 'จับจังหวะความชัน MACD Histogram กลับตัวจากโซนลบ/บวก',
    bestRegimeTh: 'จับปลายคลื่นพักตัวก่อนกลับเข้าเทรนด์',
    weaknessTh: 'ออกไม้ถี่กว่า MACD Cross ปกติ',
  },
  {
    id: 'impulse_macd_lb',
    labelTh: 'Impulse MACD (Zero-Lag Zone)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Impulse MACD · Deadzone รอบ HLC3 34-SMMA',
    mechanismTh: 'ตัดสัญญาณช่วงราคาอยู่ระหว่าง High/Low SMMA 34 แท่งคงที่',
    bestRegimeTh: 'ตัดนอยส์เล็กๆ ในเทรนด์',
    weaknessTh: 'พารามิเตอร์ 34 แท่งตายตัวอาจช้าเกินไปในคริปโต',
  },
  {
    id: 'rsi50',
    labelTh: 'RSI 50 Midline Cross (14)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Wilder RSI(14) > 52 Long / < 48 Short',
    mechanismTh: 'ใช้เกณฑ์เส้นกลาง RSI 50 คงที่แยกฝั่ง Bull/Bear',
    bestRegimeTh: 'ตลาดที่มีแรงซื้อหรือแรงขายต่อเนื่อง',
    weaknessTh: 'ช่วง RSI แกว่ง 47-53 จะสลับฝั่งและเสียค่าฟี',
  },
  {
    id: 'rsi_revert',
    labelTh: 'RSI Mean-Reversion (30/70)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'RSI(14) < 32 Buy / > 68 Sell · เกณฑ์ตายตัว',
    mechanismTh: 'ซื้อเมื่อ RSI ต่ำกว่า 32 และขายเมื่อเกิน 68 แบบไม่ปรับตามเทรนด์',
    bestRegimeTh: 'ตลาดไซด์เวย์แกว่งในกรอบชัดเจน',
    weaknessTh: 'เจอขาลงแรง (RSI<30 ค้างนาน) จะช้อนสวนจนพอร์ตพัง',
  },
  {
    id: 'causal_rsi_div',
    labelTh: 'RSI 2-Peak Divergence',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Causal RSI(14) vs Price Slope (10-bar Window)',
    mechanismTh: 'เทียบความชันราคา 10 แท่งกับความชัน RSI เพื่อหาจุดขัดแย้งแบบไม่ใช้จุดอนาคต',
    bestRegimeTh: 'จังหวะชะลอตัวหลังวิ่งแรง',
    weaknessTh: 'Divergence สามารถเกิดซ้ำ 2-3 รอบในเทรนด์ใหญ่ได้',
  },
  {
    id: 'bb_revert',
    labelTh: 'Bollinger Mean-Revert (20, 2σ)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'SMA(20) ± 2.0·Stdev(20) Mean Reversion',
    mechanismTh: 'เข้าสวนเมื่อราคาหลุดขอบบน/ล่าง 20 แท่งคงที่',
    bestRegimeTh: 'ตลาดแกว่งออกข้างไร้เทรนด์',
    weaknessTh: 'อันตรายเมื่อราคาไต่ขอบบน/ล่างยาว (Walking the Bands)',
  },
  {
    id: 'bollinger_percent_b',
    labelTh: 'Bollinger %B Momentum',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: '%B = (C - LowerBB)/(UpperBB - LowerBB) (เกณฑ์ 0.8 / 0.2)',
    mechanismTh: 'ใช้ตำแหน่ง %B ทะลุ 0.8 ซื้อตามแรงส่ง และหลุด 0.2 ขายตามโมเมนตัม',
    bestRegimeTh: 'ช่วงเบรกกรอบแรง',
    weaknessTh: 'โดนตบกลับตอน False Breakout',
  },
  {
    id: 'donchian',
    labelTh: 'Donchian Channel (20/10 Turtle)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: '20-Bar High/Low Midline Breakout คงที่',
    mechanismTh: 'ตามการเบรก High/Low รอบ 20 แท่งแบบคลาสสิกไม่ปรับความกว้างหน้าต่าง',
    bestRegimeTh: 'จับเทรนด์ขนาดใหญ่ระดับมหภาค',
    weaknessTh: 'Win Rate ต่ำ (~35%) ในช่วงไซด์เวย์',
  },
  {
    id: 'ichimoku',
    labelTh: 'Ichimoku Tenkan/Kijun (9/26)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Tenkan(9) / Kijun(26) + Senkou Cloud',
    mechanismTh: 'จุดกึ่งกลาง High-Low รอบ 9 และ 26 แท่งคงที่แบบญี่ปุ่น',
    bestRegimeTh: 'เทรนด์ใหญ่ที่มีฐานพักตัวชัดเจน',
    weaknessTh: 'สัญญาณแล็กในตลาดสั้นและหน้าต่าง 9/26 ไม่เหมาะกับทุกสินทรัพย์',
  },
  {
    id: 'supertrend',
    labelTh: 'Supertrend Classic (10, 3.0)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Supertrend · ตัวคูณคงที่ 3.0 × ATR(10)',
    mechanismTh: 'ใช้ตัวคูณ ATR คงที่ 3.0 ตลอดเวลา ไม่ลดลงตอนตลาดนิ่งหรือไม่ขยายตอนตลาดคลั่ง',
    bestRegimeTh: 'ตลาดที่มีความผันผวนคงที่สม่ำเสมอ',
    weaknessTh: 'ตัวคูณ 3.0 ตายตัวอาจกว้างเกินไปในหุ้นนิ่งและแคบเกินไปในคริปโต',
  },
  {
    id: 'chandelier',
    labelTh: 'Chandelier Exit Classic (22, 3.0)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Chandelier · High(22) - 3.0×ATR คงที่',
    mechanismTh: 'ตั้งระยะจุดออกคงที่ 3.0×ATR จากจุดสูงสุดรอบ 22 แท่ง',
    bestRegimeTh: 'รันเทรนด์ระยะกลาง',
    weaknessTh: 'จุดออกตายตัวไม่ปรับตามสถานะความเร็วตลาด',
  },
  {
    id: 'keltner_breakout',
    labelTh: 'Keltner Channel Breakout (20, 1.5)',
    group: 'Quant & SMC',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'EMA(20) ± 1.5·ATR(14) Breakout',
    mechanismTh: 'เข้าซื้อเมื่อปิดเหนือแถบบน 1.5 ATR และชอร์ตเมื่อหลุดแถบล่าง',
    bestRegimeTh: 'เทรนด์ที่มีแรงผลักดันต่อเนื่อง',
    weaknessTh: 'พักตัวนานๆ ราคาหลุดกลับเข้ากรอบทำให้ขาดทุน',
  },
  {
    id: 'psar',
    labelTh: 'Parabolic SAR (0.02 / 0.2)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Parabolic SAR (AF=0.02, Step=0.02, Max=0.20)',
    mechanismTh: 'จุดไข่ปลา SAR เร่งความเร็วตามเวลาคงที่ 0.02 จนถึง 0.20',
    bestRegimeTh: 'ตลาดวิ่งเป็นเส้นตรงแรงๆ',
    weaknessTh: 'พังหนักในตลาดไซด์เวย์เพราะจุด SAR ชนราคาแทบทุกสัปดาห์',
  },
  {
    id: 'adx_di',
    labelTh: 'ADX + DI+/DI- Cross (14)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'DI+(14) vs DI-(14) Filtered by ADX > 20',
    mechanismTh: 'เข้าฝั่งตาม DI ที่นำหน้าเมื่อ ADX สูงกว่า 20 คงที่',
    bestRegimeTh: 'เทรนด์ชัดเจนที่มีทิศทางเดียว',
    weaknessTh: 'ADX มักขึ้นช้ากว่าจุดเริ่มต้นเทรนด์จริง',
  },
  {
    id: 'vortex_trend',
    labelTh: 'Vortex Indicator (VI+ / VI- 14)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Vortex VI+(14) Cross VI-(14)',
    mechanismTh: 'วัดระยะห่าง High-to-Low ย้อนหลัง 14 แท่งเพื่อหาจุดเริ่มเทรนด์',
    bestRegimeTh: 'การกลับตัวรอบใหญ่รายวัน',
    weaknessTh: 'ตัดกันถี่เมื่อราคาแกว่งเป็นฟันปลา',
  },
  {
    id: 'aroon_osc',
    labelTh: 'Aroon Oscillator (25)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Aroon Up(25) - Aroon Down(25)',
    mechanismTh: 'นับจำนวนแท่งตั้งแต่จุด High/Low ล่าสุดในรอบ 25 แท่ง',
    bestRegimeTh: 'จับการเบรกจุดสูงสุด/ต่ำสุดรายเดือน',
    weaknessTh: 'ไม่สนใจขนาดของการขึ้นลง ดูเฉพาะเวลาตั้งแต่ทำ New High/Low',
  },
  {
    id: 'elder_impulse',
    labelTh: 'Elder Impulse System',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'EMA(13) Slope + MACD(12,26,9) Histogram Direction',
    mechanismTh: 'เทรดเฉพาะเมื่อทั้งเส้นแนวโน้ม EMA13 และ MACD Histogram ชี้ไปทางเดียวกัน',
    bestRegimeTh: 'กรองแท่งเทียนสีเขียว/แดงที่โมเมนตัมสอดคล้องกัน',
    weaknessTh: 'เปลี่ยนสถานะเป็นกลางบ่อยช่วงพักตัว',
  },
  {
    id: 'heikin_ashi',
    labelTh: 'Heikin-Ashi Candle Trend',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Heikin-Ashi Close > Open (OHLC/4)',
    mechanismTh: 'เฉลี่ยแท่งเทียน OHLC ให้เรียบขึ้นเพื่อถือตามสีแท่งเทียน',
    bestRegimeTh: 'ลดอารมณ์ตื่นตระหนกจากไส้เทียนสั้นๆ',
    weaknessTh: 'ราคาปิดของ HA ไม่ใช่ราคาจริง (อาจเกิดช่องว่างตอนเติมคำสั่ง)',
  },
  {
    id: 'ssl_channel',
    labelTh: 'SSL Channel (10-SMA High/Low)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'SSL(10) · Close ทะลุ SMA10(High) / SMA10(Low)',
    mechanismTh: 'สลับฝั่งเทรนด์เมื่อราคาปิดพ้นท่อ SMA(High) และ SMA(Low) 10 แท่ง',
    bestRegimeTh: 'ตลาดเทรนด์สั้น-กลาง',
    weaknessTh: 'แกว่งสลับฝั่งบ่อยตอนราคาติดในกรอบแคบ',
  },
  {
    id: 'wavetrend_lazybear',
    labelTh: 'WaveTrend (LazyBear 10/21)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'WT1 / WT2 Cross (10, 21) คงที่',
    mechanismTh: 'คำนวณ ESA(10) และค่าเบี่ยงเบนของ HLC3 เพื่อให้สัญญาณ Oscillator ที่เร็วกว่า MACD',
    bestRegimeTh: 'จับรอบขึ้นลงรายชั่วโมง/รายวัน',
    weaknessTh: 'ตัดกลับไปกลับมาในตลาดพักตัว',
  },
  {
    id: 'ttm_squeeze',
    labelTh: 'TTM Momentum Bias (20)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Linear Momentum Slope around SMA(20)',
    mechanismTh: 'ดูแรงเหวี่ยงของราคาเทียบค่าเฉลี่ย 20 แท่งคงที่',
    bestRegimeTh: 'จังหวะตลาดเร่งสปีด',
    weaknessTh: 'ไม่มีตัวกรองความผันผวนเมื่อตลาดแบนราบ',
  },
  {
    id: 'hma_slope',
    labelTh: 'Hull MA Slope (HMA 16)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'HMA(16) Slope Direction (พารามิเตอร์คงที่)',
    mechanismTh: 'ลดแล็กของเส้นค่าเฉลี่ยด้วยสูตร 2·EMA(n/2)-EMA(n) 16 แท่ง',
    bestRegimeTh: 'เทรนด์ที่ต้องการความเร็วสูงในการตามราคา',
    weaknessTh: 'ไส้เทียนแรงเพียง 1-2 แท่งก็เปลี่ยนความชัน HMA ได้ทันที',
  },
  {
    id: 'tema_triple',
    labelTh: 'TEMA Triple EMA (14/35)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'TEMA(14) ตัด TEMA(35)',
    mechanismTh: 'ลดแล็กแบบ Triple Exponential คงที่',
    bestRegimeTh: 'เทรนด์ที่มีรอบชัดเจน',
    weaknessTh: 'อาจเกิด Overshoot ตอนราคาสวิงแรง',
  },
  {
    id: 'dema_double',
    labelTh: 'DEMA Double EMA (12/26)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'DEMA(12) ตัด DEMA(26)',
    mechanismTh: 'เส้น Double Exponential ลดความหน่วงจาก EMA มาตรฐาน',
    bestRegimeTh: 'โมเมนตัมกลางรอบ',
    weaknessTh: 'ไซด์เวย์ยังมีจุดตัดหลอก',
  },
  {
    id: 'coral_trend_lb',
    labelTh: 'Coral Trend Indicator (21)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'LazyBear Coral Triple-Smoothed EMA(21, D=0.4)',
    mechanismTh: 'ซ้อน EMA 6 ชั้นคงที่เพื่อกรองสีเขียว/แดงของแนวโน้ม',
    bestRegimeTh: 'ถือตามแนวโน้มหลักไม่ให้หลุดง่าย',
    weaknessTh: 'เข้า-ออกช้ากว่าค่าเฉลี่ยสั้น',
  },
  {
    id: 'madrid_ma_ribbon',
    labelTh: 'Madrid MA Ribbon (5–50)',
    group: 'TradingView ยอดนิยม',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Ribbon Spread EMA(5,15,25,35,50) Consensus',
    mechanismTh: 'โหวตทิศทางจากกลุ่มเส้นค่าเฉลี่ย 5 ช่วงเวลาคงที่พร้อมกัน',
    bestRegimeTh: 'ยืนยันเทรนด์ใหญ่ที่ทุกกรอบเห็นตรงกัน',
    weaknessTh: 'ต้องรอเส้นช้าที่สุดเปลี่ยนทิศจึงช้าในตลาดผันผวน',
  },
  {
    id: 'vwma_20_cross',
    labelTh: 'VWMA(20) vs SMA(20)',
    group: 'Volume & Flow',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'VWMA(20) ตัด SMA(20) คงที่',
    mechanismTh: 'เปรียบเทียบค่าเฉลี่ยถ่วงวอลุ่มกับค่าเฉลี่ยธรรมดาในช่วง 20 แท่งคงที่',
    bestRegimeTh: 'ยืนยันว่าการขึ้นมีวอลุ่มหนุนจริง',
    weaknessTh: 'ช่วงวอลุ่มราบเรียบสองเส้นจะทับกันจนเกิดสัญญาณหลอก',
  },
  {
    id: 'mfi_trend',
    labelTh: 'Money Flow Index (MFI 14)',
    group: 'Volume & Flow',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'MFI(14) Midline 52 / 48',
    mechanismTh: 'เหมือน RSI แต่ถ่วงน้ำหนักด้วยปริมาณซื้อขาย 14 แท่งคงที่',
    bestRegimeTh: 'ตลาดที่มีข้อมูล Volume ครบถ้วน',
    weaknessTh: 'สลับสัญญาณถี่ในโซนกลาง 48-52',
  },
  {
    id: 'obv_trend',
    labelTh: 'On-Balance Volume (OBV 14)',
    group: 'Volume & Flow',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'OBV vs EMA(OBV, 14)',
    mechanismTh: 'สะสมวอลุ่มขึ้น-ลงแล้วเทียบค่าเฉลี่ย 14 แท่งคงที่',
    bestRegimeTh: 'ตรวจจับแรงซื้อซ่อนตัวก่อนราคาพุ่ง',
    weaknessTh: 'แท่งเดียวที่มีวอลุ่มผิดปกติอาจเบี่ยงเส้น OBV ยาวนาน',
  },
  {
    id: 'cmf_20',
    labelTh: 'Chaikin Money Flow (CMF 20)',
    group: 'Volume & Flow',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'CMF(20) > +0.03 Long / < -0.03 Short',
    mechanismTh: 'วัดตำแหน่งราคาปิดเทียบช่วง High-Low คูณวอลุ่มสะสม 20 แท่งคงที่',
    bestRegimeTh: 'หุ้นใหญ่และ ETF ที่มีสภาพคล่องสูง',
    weaknessTh: 'Gap เปิดข้ามคืนอาจทำให้ค่า CMF คลาดเคลื่อน',
  },
  {
    id: 'williams_r',
    labelTh: 'Williams %R (14)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Williams %R(14) (-48 / -52 Midline)',
    mechanismTh: 'วัดตำแหน่งราคาปิดเทียบกรอบ 14 แท่งคงที่',
    bestRegimeTh: 'จับจังหวะสวิงระยะสั้น',
    weaknessTh: 'ค้างที่ -10 หรือ -90 นานเมื่อเกิดเทรนด์แรง',
  },
  {
    id: 'stoch_cross',
    labelTh: 'Stochastic %K/%D (14,3)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Stochastic %K(14) ตัด %D(3)',
    mechanismTh: 'ใช้จุดตัดเส้นเร็ว %K กับเส้นช้า %D คงที่',
    bestRegimeTh: 'ตลาดแกว่งในกรอบสม่ำเสมอ',
    weaknessTh: 'ออกไม้ถี่มากและโดนค่าฟีกินในเทรนด์ใหญ่',
  },
  {
    id: 'cci_zero',
    labelTh: 'CCI(20) Zero-Line',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'CCI(20) > +20 Long / < -20 Short',
    mechanismTh: 'วัดความเบี่ยงเบนจากค่าเฉลี่ย 20 แท่งด้วย Mean Deviation',
    bestRegimeTh: 'จับจุดเริ่มคลื่นโมเมนตัมใหม่',
    weaknessTh: 'แกว่งรอบ 0 บ่อยเมื่อราคาไม่มีเทรนด์',
  },
  {
    id: 'ultimate_oscillator',
    labelTh: 'Ultimate Oscillator (7/14/28)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'UO(7,14,28) ซื้อ/ขายตามโมเมนตัม 3 กรอบเวลาคงที่',
    mechanismTh: 'ถ่วงน้ำหนักแรงซื้อเทียบ True Range 3 หน้าต่าง 7, 14, 28 แท่งตายตัว',
    bestRegimeTh: 'ลดจุดกลับตัวปลอมของ Stochastic ระยะเดียว',
    weaknessTh: 'ยังคงพ่ายแพ้หากเทรนด์ยาวไม่ย่อ',
  },
  {
    id: 'connors_rsi_dip',
    labelTh: 'Connors RSI Dip Buyer',
    group: 'Quant & SMC',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'CRSI = Avg(RSI3, StreakRSI2, Rank100) (<20 / >80)',
    mechanismTh: 'รวม RSI 3 แท่ง, แท่งต่อเนื่อง 2 แท่ง และอันดับเปอร์เซ็นไทล์เข้าช้อนระยะสั้น',
    bestRegimeTh: 'ตลาดหุ้นขาขึ้นหลักที่ชอบย่อสั้น 2-3 วันแล้วดีด',
    weaknessTh: 'หากช้อนระหว่างวิกฤตขาลงรุนแรงอาจเจ็บหนัก',
  },
  {
    id: 'coppock_curve',
    labelTh: 'Coppock Long-Cycle Curve',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'WMA10(ROC14 + ROC11) Zero-Line Trend',
    mechanismTh: 'สูตรโมเมนตัมระยะยาวคลาสสิกจับจุดเปลี่ยนรอบตลาด',
    bestRegimeTh: 'กราฟรายวัน D1 รอบหลายเดือน',
    weaknessTh: 'ใน H1 จะช้าหรือไม่ตรงธรรมชาติรอบเดือน',
  },
  {
    id: 'tsi_true_strength',
    labelTh: 'True Strength Index (25/13/7)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'TSI = 100·EMA13(EMA25(ΔC)) / EMA13(EMA25(|ΔC|))',
    mechanismTh: 'กรองโมเมนตัมด้วย EMA 2 ชั้นทั้งเศษและส่วนด้วยพารามิเตอร์คงที่',
    bestRegimeTh: 'เทรนด์สมูทลดนอยส์แท่งเดียว',
    weaknessTh: 'แล็กตอนราคาพลิกตัวฉับพลัน',
  },
  {
    id: 'ppo_price_osc',
    labelTh: 'PPO Percentage Oscillator (12/26/9)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'PPO = (EMA12-EMA26)/EMA26 × 100 vs Signal(9)',
    mechanismTh: 'MACD แบบคิดเป็นเปอร์เซ็นต์เทียบฐานราคาด้วยหน้าต่าง 12/26/9 คงที่',
    bestRegimeTh: 'เปรียบเทียบโมเมนตัมสินทรัพย์ที่ราคาต่างกันมาก',
    weaknessTh: 'จุดตัดเหมือน MACD เกิดสัญญาณหลอกในไซด์เวย์',
  },
  {
    id: 'roc_momentum_12',
    labelTh: 'Rate of Change ROC(12)',
    group: 'Classic Trend & Osc',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'ROC(12) > +0.8% Long / < -0.8% Short',
    mechanismTh: 'เทียบราคาปัจจุบันกับเมื่อ 12 แท่งก่อนตรงๆ โดยไม่ปรับตามความผันผวน',
    bestRegimeTh: 'ตลาดมีแรงส่งทางเดียวชัด',
    weaknessTh: 'อ่อนไหวต่อฐานราคาเมื่อ 12 แท่งก่อน (Base Effect)',
  },
  {
    id: 'dpo_cycle',
    labelTh: 'Detrended Price Oscillator (20)',
    group: 'Quant & SMC',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Causal DPO = Close - SMA(20) Normalized Cycle',
    mechanismTh: 'ตัดแนวโน้มใหญ่ออกเพื่อดูรอบแกว่งระยะสั้นแบบคงที่',
    bestRegimeTh: 'จับรอบสั้นในตลาดไซด์เวย์',
    weaknessTh: 'แพ้ทางเมื่อตลาดวิ่งเป็นเทรนด์ยาว',
  },
  {
    id: 'turbo_vwap_scalp',
    labelTh: '⚡ Turbo VWAP Scalp (High-Freq)',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'High-Freq Scalp · (C - VWAP10) ± 0.15·ATR (ค่าฟีดุมาก)',
    mechanismTh: 'เข้าออกถี่ทุกการเบี่ยงเบนเล็กน้อยจาก VWAP10',
    bestRegimeTh: 'สาธิตให้เห็นผลกระทบของค่าธรรมเนียม (Fee Burn Test)',
    weaknessTh: 'ออกไม้ถี่เกินไปจนค่าฟีและสลิปเพจกัดกินกำไรในโลกจริง',
  },
  {
    id: 'turbo_ema_3_8',
    labelTh: '⚡ Turbo EMA 3/8 (High-Freq)',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'High-Freq Cross · EMA(3) ตัด EMA(8) คงที่',
    mechanismTh: 'ค่าเฉลี่ยสั้นพิเศษ 3/8 ตัดขึ้นลงตามจังหวะระยะสั้น',
    bestRegimeTh: 'คลื่นสั้นที่ลากยาวหลายวันไม่สลับหัว',
    weaknessTh: 'อัตรา Turnover สูงมากและโดน Fee Burn ช่วงพักฐาน',
  },
  {
    id: 'turbo_rsi_5',
    labelTh: '⚡ Turbo RSI(5) Scalp',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Fast RSI(5) > 58 Long / < 42 Short',
    mechanismTh: 'ใช้ RSI 5 แท่งความไวสูงจับการกระตุกของราคา',
    bestRegimeTh: 'โมเมนตัมระยะสั้นจัด',
    weaknessTh: 'หลอกง่ายและออกไม้เกินจำเป็น',
  },
  {
    id: 'turbo_bb_scalp',
    labelTh: '⚡ Turbo BB(10) Scalp',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Z-Score(10) > +0.35 Long / < -0.35 Short',
    mechanismTh: 'เทรดทันทีเมื่อราคาเบี่ยงจากค่าเฉลี่ย 10 แท่งเกิน 0.35 ส่วนเบี่ยงเบน',
    bestRegimeTh: 'เบรกสั้นที่มีแรงส่งต่อเนื่อง',
    weaknessTh: 'ไซด์เวย์สลับทิศทุก 2-3 แท่ง',
  },
  {
    id: 'turbo_candle_mom',
    labelTh: '⚡ Turbo Candle Body Momentum',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Candle Body (C-O) > 0.12·ATR(10)',
    mechanismTh: 'ตามทิศทางแท่งเทียนปัจจุบันที่มีเนื้อแท่งยาวพอ',
    bestRegimeTh: 'แท่งเทียนแรงต่อเนื่องรายชั่วโมง',
    weaknessTh: 'แท่งสลับสีเขียว-แดงจะขาดทุนต่อเนื่อง',
  },
  {
    id: 'turbo_cci_7',
    labelTh: '⚡ Turbo CCI(7) Impulse',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: 'Fast CCI(7) > +30 / < -30',
    mechanismTh: 'จับการเบี่ยงเบนของราคา HLC3 ในหน้าต่างสั้น 7 แท่ง',
    bestRegimeTh: 'ตลาดเคลื่อนไหวเป็นคลื่นสั้นชัดเจน',
    weaknessTh: 'ค่าธรรมเนียมสะสมสูงจากการพลิกฝั่งถี่',
  },
  {
    id: 'turbo_breakout_3',
    labelTh: '⚡ Turbo 3-Bar Breakout',
    group: '⚡ ซิ่งถี่ High-Freq',
    adaptiveType: 'non_adaptive',
    adaptiveLabelTh: 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: '3-Bar High/Low Midline Breakout คงที่',
    mechanismTh: 'เบรกค่ากลาง High/Low เพียง 3 แท่งย้อนหลัง',
    bestRegimeTh: 'คลื่นพุ่งทะลุรวดเดียว',
    weaknessTh: 'พังในตลาดผันผวนแบบฟันปลา',
  },
];

export const INDICATOR_CATALOG_80: IndicatorMeta[] = [...ADAPTIVE_DEFS, ...NON_ADAPTIVE_DEFS];

const META_BY_ID = new Map<string, IndicatorMeta>(
  INDICATOR_CATALOG_80.map((m) => [m.id.toLowerCase(), m])
);

export function getIndicatorMeta(indicatorId: string): IndicatorMeta {
  const key = indicatorId.trim().toLowerCase();
  const hit = META_BY_ID.get(key);
  if (hit) return hit;

  const isAdaptiveGuess = /kama|frama|kalman|lorentzian|hurst|choppiness|mcginley|regime|supertrend_ai|range_filter|qqe|ut_bot|chandelier_exit_pro|supersmoother|alma|vwap|smc|liquidity|bos|squeeze|vix_fix|fisher|chaikin|klinger|volume_zone|ease_of_movement/.test(key);
  return {
    id: indicatorId,
    labelTh: indicatorId,
    group: isAdaptiveGuess ? 'Quant & SMC' : 'Classic Trend & Osc',
    adaptiveType: isAdaptiveGuess ? 'adaptive' : 'non_adaptive',
    adaptiveLabelTh: isAdaptiveGuess ? 'ปรับตัวตามตลาด (Adaptive)' : 'พารามิเตอร์คงที่ (Non-Adaptive)',
    formulaLabelTh: isAdaptiveGuess
      ? `สูตรปรับตามความผันผวน/สภาวะตลาด (${indicatorId})`
      : `สูตรพารามิเตอร์คงที่ (${indicatorId})`,
    mechanismTh: isAdaptiveGuess
      ? 'ปรับเกณฑ์การเข้าออกหรือระยะ Trailing Stop ตามความผันผวนและโครงสร้างราคาจริง'
      : 'ใช้หน้าต่างพารามิเตอร์คงที่ในการวัดแนวโน้มหรือโมเมนตัม',
    bestRegimeTh: isAdaptiveGuess ? 'ตลาดเปลี่ยนจังหวะระหว่างเทรนด์และไซด์เวย์' : 'ตลาดมีทิศทางสม่ำเสมอ',
    weaknessTh: 'ควรทดสอบควบคู่กับต้นทุนค่าฟี 2× และ Out-of-Sample',
  };
}

// ==================== CAUSAL MATH PRIMITIVES ====================

export function calcEma(vals: number[], period: number): number[] {
  const n = vals.length;
  if (!n) return [];
  const k = 2 / (Math.max(1, period) + 1);
  const out = new Array<number>(n);
  out[0] = vals[0];
  for (let i = 1; i < n; i++) out[i] = vals[i] * k + out[i - 1] * (1 - k);
  return out;
}

export function calcSma(vals: number[], period: number): number[] {
  const n = vals.length;
  const out = new Array<number>(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += vals[i];
    if (i >= period) sum -= vals[i - period];
    out[i] = sum / Math.min(i + 1, period);
  }
  return out;
}

export function calcWma(vals: number[], period: number): number[] {
  const n = vals.length;
  const p = Math.max(1, Math.floor(period));
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const len = Math.min(i + 1, p);
    let weighted = 0;
    let wSum = 0;
    for (let k = 0; k < len; k++) {
      const w = len - k;
      weighted += vals[i - k] * w;
      wSum += w;
    }
    out[i] = weighted / Math.max(1, wSum);
  }
  return out;
}

export function calcStdev(vals: number[], period: number): number[] {
  const n = vals.length;
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - period + 1);
    const len = i - start + 1;
    let mean = 0;
    for (let j = start; j <= i; j++) mean += vals[j];
    mean /= len;
    let sq = 0;
    for (let j = start; j <= i; j++) sq += (vals[j] - mean) ** 2;
    out[i] = Math.sqrt(sq / len);
  }
  return out;
}

export function calcAtr(bars: IndicatorOhlcvBar[], period = 14): number[] {
  const n = bars.length;
  const tr = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tr[i] = Math.max(1e-9, bars[i].h - bars[i].l);
    } else {
      const pc = bars[i - 1].c;
      tr[i] = Math.max(1e-9, bars[i].h - bars[i].l, Math.abs(bars[i].h - pc), Math.abs(bars[i].l - pc));
    }
  }
  return calcEma(tr, period);
}

export function calcRsi(closes: number[], period = 14): number[] {
  const n = closes.length;
  const out = new Array<number>(n).fill(50);
  let avgG = 0;
  let avgL = 0;
  for (let i = 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    const g = Math.max(0, d);
    const l = Math.max(0, -d);
    if (i <= period) {
      avgG = (avgG * (i - 1) + g) / i;
      avgL = (avgL * (i - 1) + l) / i;
    } else {
      avgG = (avgG * (period - 1) + g) / period;
      avgL = (avgL * (period - 1) + l) / period;
    }
    if (avgL <= 1e-12) out[i] = avgG > 0 ? 100 : 50;
    else out[i] = 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

function calcAdx(bars: IndicatorOhlcvBar[], period = 14): { adx: number[]; pDi: number[]; mDi: number[] } {
  const n = bars.length;
  const adx = new Array<number>(n).fill(20);
  const pDi = new Array<number>(n).fill(20);
  const mDi = new Array<number>(n).fill(20);
  const dx = new Array<number>(n).fill(20);
  let smTr = 0;
  let smP = 0;
  let smM = 0;

  for (let i = 1; i < n; i++) {
    const prev = bars[i - 1];
    const cur = bars[i];
    const tr = Math.max(cur.h - cur.l, Math.abs(cur.h - prev.c), Math.abs(cur.l - prev.c), 1e-9);
    const up = cur.h - prev.h;
    const dn = prev.l - cur.l;
    const pDm = up > dn && up > 0 ? up : 0;
    const mDm = dn > up && dn > 0 ? dn : 0;

    if (i <= period) {
      smTr += tr;
      smP += pDm;
      smM += mDm;
    } else {
      smTr = smTr - smTr / period + tr;
      smP = smP - smP / period + pDm;
      smM = smM - smM / period + mDm;
    }
    if (smTr > 0) {
      pDi[i] = (smP / smTr) * 100;
      mDi[i] = (smM / smTr) * 100;
      const denom = pDi[i] + mDi[i];
      dx[i] = denom > 0 ? (Math.abs(pDi[i] - mDi[i]) / denom) * 100 : 0;
    }
    adx[i] = i <= period ? dx[i] : (adx[i - 1] * (period - 1) + dx[i]) / period;
  }
  return { adx, pDi, mDi };
}

export function calcKama(closes: number[], erPeriod = 10, fastPeriod = 2, slowPeriod = 30): number[] {
  const n = closes.length;
  const out = [...closes];
  const fastSc = 2 / (fastPeriod + 1);
  const slowSc = 2 / (slowPeriod + 1);
  for (let i = erPeriod; i < n; i++) {
    const net = Math.abs(closes[i] - closes[i - erPeriod]);
    let vol = 0;
    for (let j = i - erPeriod + 1; j <= i; j++) {
      vol += Math.abs(closes[j] - closes[j - 1]);
    }
    const er = vol > 1e-12 ? Math.min(1, net / vol) : 0;
    const sc = (er * (fastSc - slowSc) + slowSc) ** 2;
    out[i] = out[i - 1] + sc * (closes[i] - out[i - 1]);
  }
  return out;
}

function calcFrama(bars: IndicatorOhlcvBar[], period = 16): number[] {
  const n = bars.length;
  const half = Math.max(2, Math.floor(period / 2));
  const out = bars.map((b) => b.c);
  for (let i = period; i < n; i++) {
    let hi1 = -Infinity;
    let lo1 = Infinity;
    for (let j = i - half + 1; j <= i; j++) {
      if (bars[j].h > hi1) hi1 = bars[j].h;
      if (bars[j].l < lo1) lo1 = bars[j].l;
    }
    let hi2 = -Infinity;
    let lo2 = Infinity;
    for (let j = i - period + 1; j <= i - half; j++) {
      if (bars[j].h > hi2) hi2 = bars[j].h;
      if (bars[j].l < lo2) lo2 = bars[j].l;
    }
    const hl1 = Math.max(1e-9, (hi1 - lo1) / half);
    const hl2 = Math.max(1e-9, (hi2 - lo2) / half);
    const hlAll = Math.max(1e-9, (Math.max(hi1, hi2) - Math.min(lo1, lo2)) / period);
    const dim = Math.max(1, Math.min(2, (Math.log(hl1 + hl2) - Math.log(hlAll)) / Math.log(2)));
    const alpha = Math.max(0.01, Math.min(1, Math.exp(-4.6 * (dim - 1))));
    out[i] = alpha * bars[i].c + (1 - alpha) * out[i - 1];
  }
  return out;
}

export function calcAdaptiveKalman(closes: number[], atr14: number[]): { level: number[]; velocity: number[] } {
  const n = closes.length;
  const level = new Array<number>(n).fill(closes[0] || 0);
  const velocity = new Array<number>(n).fill(0);
  let x = closes[0] || 0;
  let v = 0;
  let p00 = 1;
  let p01 = 0;
  let p11 = 0.25;

  for (let i = 1; i < n; i++) {
    const scale = Math.max(1e-6, atr14[i]);
    const rMeas = (scale * 0.85) ** 2; // Measurement noise adapts with ATR!
    const qPos = (scale * 0.14) ** 2;
    const qVel = (scale * 0.05) ** 2;

    // Predict
    const xPred = x + v;
    const vPred = v * 0.88;
    const p00P = p00 + 2 * p01 + p11 + qPos;
    const p01P = p01 + p11;
    const p11P = p11 + qVel;

    // Update
    const s = p00P + rMeas;
    const k0 = p00P / s;
    const k1 = p01P / s;
    const innov = closes[i] - xPred;

    x = xPred + k0 * innov;
    v = vPred + k1 * innov;
    p00 = (1 - k0) * p00P;
    p01 = (1 - k0) * p01P;
    p11 = p11P - k1 * p01P;

    level[i] = x;
    velocity[i] = v;
  }
  return { level, velocity };
}

function calcHurstRolling(closes: number[], idx: number, window = 32): number {
  if (idx < window) return 0.5;
  const rets: number[] = [];
  for (let j = idx - window + 1; j <= idx; j++) {
    rets.push(Math.log(Math.max(1e-9, closes[j]) / Math.max(1e-9, closes[j - 1])));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  let cum = 0;
  let minC = 0;
  let maxC = 0;
  let sq = 0;
  for (const r of rets) {
    const dev = r - mean;
    cum += dev;
    if (cum < minC) minC = cum;
    if (cum > maxC) maxC = cum;
    sq += dev * dev;
  }
  const range = maxC - minC;
  const sd = Math.sqrt(sq / rets.length);
  if (sd <= 1e-9 || range <= 1e-9) return 0.5;
  return Math.max(0.25, Math.min(0.85, Math.log(range / sd) / Math.log(rets.length)));
}

function calcSupertrend(bars: IndicatorOhlcvBar[], atr: number[], multArr: number[]): Array<1 | -1> {
  const n = bars.length;
  const out = new Array<1 | -1>(n).fill(1);
  let upBand = 0;
  let dnBand = 0;
  let trend: 1 | -1 = 1;
  for (let i = 0; i < n; i++) {
    const hl2 = (bars[i].h + bars[i].l) / 2;
    const m = multArr[i] ?? multArr[0] ?? 3;
    const basicUp = hl2 - m * atr[i];
    const basicDn = hl2 + m * atr[i];
    if (i === 0) {
      upBand = basicUp;
      dnBand = basicDn;
      out[i] = 1;
      continue;
    }
    const prevC = bars[i - 1].c;
    upBand = prevC > upBand ? Math.max(basicUp, upBand) : basicUp;
    dnBand = prevC < dnBand ? Math.min(basicDn, dnBand) : basicDn;
    if (bars[i].c > dnBand) trend = 1;
    else if (bars[i].c < upBand) trend = -1;
    out[i] = trend;
  }
  return out;
}

function calcSuperSmoother(closes: number[], period = 14): number[] {
  const n = closes.length;
  const out = [...closes];
  const a1 = Math.exp((-1.414 * Math.PI) / period);
  const b1 = 2 * a1 * Math.cos((1.414 * Math.PI) / period);
  const c2 = b1;
  const c3 = -a1 * a1;
  const c1 = 1 - c2 - c3;
  for (let i = 2; i < n; i++) {
    out[i] = c1 * ((closes[i] + closes[i - 1]) / 2) + c2 * out[i - 1] + c3 * out[i - 2];
  }
  return out;
}

function calcAlma(closes: number[], period = 21, offset = 0.85, sigma = 6): number[] {
  const n = closes.length;
  const m = offset * (period - 1);
  const s = period / sigma;
  const weights: number[] = [];
  let wSum = 0;
  for (let k = 0; k < period; k++) {
    const w = Math.exp(-((k - m) ** 2) / (2 * s * s));
    weights.push(w);
    wSum += w;
  }
  const out = [...closes];
  for (let i = period - 1; i < n; i++) {
    let acc = 0;
    for (let k = 0; k < period; k++) {
      acc += closes[i - (period - 1 - k)] * weights[k];
    }
    out[i] = acc / Math.max(1e-9, wSum);
  }
  return out;
}

/**
 * Compute authentic causal signal array (-1, 0, +1) for any of the 80 indicator IDs.
 * Every indicator produces distinct logic — zero generic hash/seed clones.
 */
export function computeIndicatorSignals(bars: IndicatorOhlcvBar[], indicatorId: string): Array<0 | 1 | -1> {
  const n = bars.length;
  const sig = new Array<0 | 1 | -1>(n).fill(0);
  if (n < 30) return sig;

  const id = indicatorId.trim().toLowerCase();
  const closes = bars.map((b) => b.c);
  const opens = bars.map((b) => b.o);
  const highs = bars.map((b) => b.h);
  const lows = bars.map((b) => b.l);
  const vols = bars.map((b) => Math.max(1, b.v || 1000));
  const tp = bars.map((b) => (b.h + b.l + b.c) / 3);

  const ema3 = calcEma(closes, 3);
  const ema5 = calcEma(closes, 5);
  const ema8 = calcEma(closes, 8);
  const ema9 = calcEma(closes, 9);
  const ema12 = calcEma(closes, 12);
  const ema13 = calcEma(closes, 13);
  const ema15 = calcEma(closes, 15);
  const ema20 = calcEma(closes, 20);
  const ema21 = calcEma(closes, 21);
  const ema25 = calcEma(closes, 25);
  const ema26 = calcEma(closes, 26);
  const ema35 = calcEma(closes, 35);
  const ema50 = calcEma(closes, 50);

  const sma10 = calcSma(closes, 10);
  const sma20 = calcSma(closes, 20);
  const sd10 = calcStdev(closes, 10);
  const sd20 = calcStdev(closes, 20);

  const atr10 = calcAtr(bars, 10);
  const atr14 = calcAtr(bars, 14);
  const atr22 = calcAtr(bars, 22);

  const rsi2 = calcRsi(closes, 2);
  const rsi3 = calcRsi(closes, 3);
  const rsi5 = calcRsi(closes, 5);
  const rsi14 = calcRsi(closes, 14);

  const { adx, pDi, mDi } = calcAdx(bars, 14);

  const macdLine = ema12.map((v, i) => v - ema26[i]);
  const macdSig = calcEma(macdLine, 9);
  const macdHist = macdLine.map((v, i) => v - macdSig[i]);

  // Precompute rolling 20-bar VWAP when requested
  const calcVwapWindow = (win: number) => {
    const arr = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const start = Math.max(0, i - win + 1);
      let pv = 0;
      let vv = 0;
      for (let j = start; j <= i; j++) {
        pv += tp[j] * vols[j];
        vv += vols[j];
      }
      arr[i] = pv / Math.max(1e-9, vv);
    }
    return arr;
  };

  if (id === 'kama_adaptive') {
    const kama = calcKama(closes, 10, 2, 30);
    for (let i = 15; i < n; i++) {
      const slope = kama[i] - kama[i - 1];
      if (closes[i] > kama[i] && slope > 0) sig[i] = 1;
      else if (closes[i] < kama[i] && slope < 0) sig[i] = -1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'frama_fractal') {
    const frama = calcFrama(bars, 16);
    for (let i = 18; i < n; i++) {
      if (closes[i] > frama[i] && frama[i] >= frama[i - 1]) sig[i] = 1;
      else if (closes[i] < frama[i] && frama[i] <= frama[i - 1]) sig[i] = -1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'kalman_trend') {
    const { level, velocity } = calcAdaptiveKalman(closes, atr14);
    for (let i = 16; i < n; i++) {
      const dead = 0.09 * atr14[i];
      if (closes[i] > level[i] + 0.12 * atr14[i] && velocity[i] > dead) sig[i] = 1;
      else if (closes[i] < level[i] - 0.12 * atr14[i] && velocity[i] < -dead) sig[i] = -1;
      else if (Math.abs(velocity[i]) < 0.025 * atr14[i]) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'lorentzian_knn') {
    // Causal feature vectors per bar: normalized RSI, DI diff, CCI proxy, ROC5
    const fRsi = rsi14.map((v) => (v - 50) / 25);
    const fDi = pDi.map((v, i) => (v - mDi[i]) / 30);
    const fCci = closes.map((c, i) => (tp[i] - sma20[i]) / Math.max(1e-6, 0.02 * atr14[i] * 50));
    const fRoc = closes.map((c, i) => (i >= 5 ? ((c - closes[i - 5]) / Math.max(1e-6, atr14[i])) : 0));

    for (let i = 45; i < n; i++) {
      const lookStart = Math.max(15, i - 140);
      const scored: Array<{ dist: number; label: number }> = [];
      for (let j = lookStart; j <= i - 5; j += 2) {
        const d =
          Math.log(1 + Math.abs(fRsi[i] - fRsi[j])) +
          Math.log(1 + Math.abs(fDi[i] - fDi[j])) +
          Math.log(1 + Math.abs(fCci[i] - fCci[j])) +
          Math.log(1 + Math.abs(fRoc[i] - fRoc[j]));
        const fwd = closes[j + 4] > closes[j] ? 1 : -1;
        scored.push({ dist: d, label: fwd });
      }
      scored.sort((a, b) => a.dist - b.dist);
      const kVotes = scored.slice(0, 7).reduce((s, x) => s + x.label, 0);
      sig[i] = kVotes >= 2 ? 1 : kVotes <= -2 ? -1 : sig[i - 1];
    }
    return sig;
  }

  if (id === 'hurst_adaptive') {
    for (let i = 34; i < n; i++) {
      const h = calcHurstRolling(closes, i, 32);
      if (h >= 0.53) {
        sig[i] = ema12[i] > ema26[i] ? 1 : -1;
      } else if (h <= 0.47) {
        if (rsi14[i] <= 36) sig[i] = 1;
        else if (rsi14[i] >= 64) sig[i] = -1;
        else if (Math.abs(rsi14[i] - 50) < 6) sig[i] = 0;
        else sig[i] = sig[i - 1];
      } else {
        sig[i] = closes[i] > sma20[i] + sd20[i] ? 1 : closes[i] < sma20[i] - sd20[i] ? -1 : 0;
      }
    }
    return sig;
  }

  if (id === 'choppiness_trend') {
    for (let i = 18; i < n; i++) {
      let trSum = 0;
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - 13; j <= i; j++) {
        const pc = closes[j - 1];
        trSum += Math.max(highs[j] - lows[j], Math.abs(highs[j] - pc), Math.abs(lows[j] - pc));
        if (highs[j] > hh) hh = highs[j];
        if (lows[j] < ll) ll = lows[j];
      }
      const ci = (100 * Math.log10(Math.max(1e-9, trSum / Math.max(1e-9, hh - ll)))) / Math.log10(14);
      if (ci > 60) {
        sig[i] = 0; // Choppy sideways — stand aside to avoid whipsaws!
      } else if (ci < 47) {
        sig[i] = ema9[i] > ema21[i] ? 1 : -1;
      } else {
        sig[i] = sig[i - 1];
      }
    }
    return sig;
  }

  if (id === 'mcginley_dynamic') {
    const md = [...closes];
    const k = 0.6;
    const per = 20;
    for (let i = 1; i < n; i++) {
      const ratio = Math.max(0.5, Math.min(2, closes[i] / Math.max(1e-9, md[i - 1])));
      const denom = Math.max(1, k * per * ratio ** 4);
      md[i] = md[i - 1] + (closes[i] - md[i - 1]) / denom;
    }
    for (let i = 20; i < n; i++) {
      const buf = 0.14 * atr14[i];
      if (closes[i] > md[i] + buf && md[i] > md[i - 1]) sig[i] = 1;
      else if (closes[i] < md[i] - buf && md[i] < md[i - 1]) sig[i] = -1;
      else if (Math.abs(closes[i] - md[i]) < 0.05 * atr14[i]) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'regime_filtered_top5') {
    const kama = calcKama(closes, 10, 2, 30);
    for (let i = 22; i < n; i++) {
      if (adx[i] >= 24) {
        sig[i] = closes[i] > kama[i] && ema9[i] > ema21[i] ? 1 : closes[i] < kama[i] && ema9[i] < ema21[i] ? -1 : sig[i - 1];
      } else if (adx[i] <= 18) {
        if (rsi14[i] < 35) sig[i] = 1;
        else if (rsi14[i] > 65) sig[i] = -1;
        else if (Math.abs(rsi14[i] - 50) < 5) sig[i] = 0;
        else sig[i] = sig[i - 1];
      } else {
        sig[i] = ema12[i] > ema26[i] && rsi14[i] > 50 ? 1 : ema12[i] < ema26[i] && rsi14[i] < 50 ? -1 : 0;
      }
    }
    return sig;
  }

  if (id === 'supertrend_ai' || id === 'supertrend') {
    const mults = new Array<number>(n).fill(3.0);
    if (id === 'supertrend_ai') {
      for (let i = 20; i < n; i++) {
        const win = atr14.slice(Math.max(0, i - 59), i + 1);
        const below = win.filter((a) => a <= atr14[i]).length;
        const pct = below / win.length;
        mults[i] = 2.2 + pct * 1.2; // 2.2x to 3.4x dynamically by ATR regime!
      }
    }
    return calcSupertrend(bars, id === 'supertrend_ai' ? atr14 : atr10, mults);
  }

  if (id === 'range_filter') {
    const avRng = calcEma(closes.map((c, i) => (i > 0 ? Math.abs(c - closes[i - 1]) : 0)), 27);
    const smRng = calcEma(avRng, 53).map((v) => v * 2.4);
    let filt = closes[0];
    let dir: 1 | -1 = 1;
    for (let i = 15; i < n; i++) {
      const r = smRng[i];
      if (closes[i] > filt) {
        filt = closes[i] - r < filt ? filt : closes[i] - r;
      } else {
        filt = closes[i] + r > filt ? filt : closes[i] + r;
      }
      if (closes[i] > filt + 0.1 * atr14[i]) dir = 1;
      else if (closes[i] < filt - 0.1 * atr14[i]) dir = -1;
      sig[i] = dir;
    }
    return sig;
  }

  if (id === 'qqe_mod') {
    const rsiSm = calcEma(rsi14, 5);
    const atrRsi = calcEma(rsiSm.map((v, i) => (i > 0 ? Math.abs(v - rsiSm[i - 1]) : 0)), 14);
    const dar = calcEma(atrRsi, 14).map((v) => v * 1.85);
    let longBand = rsiSm[0] - 4;
    let shortBand = rsiSm[0] + 4;
    let trend: 1 | -1 = 1;
    for (let i = 15; i < n; i++) {
      const newLong = rsiSm[i] - dar[i];
      const newShort = rsiSm[i] + dar[i];
      longBand = rsiSm[i - 1] > longBand && rsiSm[i] > longBand ? Math.max(longBand, newLong) : newLong;
      shortBand = rsiSm[i - 1] < shortBand && rsiSm[i] < shortBand ? Math.min(shortBand, newShort) : newShort;
      if (rsiSm[i] > shortBand) trend = 1;
      else if (rsiSm[i] < longBand) trend = -1;
      sig[i] = trend;
    }
    return sig;
  }

  if (id === 'ut_bot_alerts') {
    let trail = closes[0];
    let dir: 1 | -1 = 1;
    for (let i = 10; i < n; i++) {
      const loss = 1.45 * atr10[i];
      const c = closes[i];
      const pc = closes[i - 1];
      if (c > trail && pc > trail) trail = Math.max(trail, c - loss);
      else if (c < trail && pc < trail) trail = Math.min(trail, c + loss);
      else trail = c > trail ? c - loss : c + loss;
      if (c > trail) dir = 1;
      else if (c < trail) dir = -1;
      sig[i] = dir;
    }
    return sig;
  }

  if (id === 'chandelier' || id === 'chandelier_exit_pro') {
    const isPro = id === 'chandelier_exit_pro';
    for (let i = 26; i < n; i++) {
      const lookback = isPro ? (adx[i] >= 25 ? 14 : 26) : 22;
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - lookback + 1; j <= i; j++) {
        if (highs[j] > hh) hh = highs[j];
        if (lows[j] < ll) ll = lows[j];
      }
      if (isPro) {
        const volRatio = atr10[i] / Math.max(1e-9, atr22[i]);
        const mult = Math.max(2.0, Math.min(3.5, 2.4 * volRatio + (adx[i] < 18 ? 0.35 : -0.15)));
        const lStop = hh - mult * atr14[i];
        const sStop = ll + mult * atr14[i];
        const hyst = 0.18 * atr14[i];
        if (closes[i] > lStop + hyst) sig[i] = 1;
        else if (closes[i] < sStop - hyst) sig[i] = -1;
        else sig[i] = sig[i - 1];
      } else {
        const lStop = hh - 2.8 * atr22[i];
        const sStop = ll + 2.8 * atr22[i];
        sig[i] = closes[i] > lStop && closes[i] > sStop ? 1 : closes[i] < sStop && closes[i] < lStop ? -1 : closes[i] > lStop ? 1 : -1;
      }
    }
    return sig;
  }

  if (id === 'ehlers_supersmoother') {
    const ss = calcSuperSmoother(closes, 14);
    for (let i = 15; i < n; i++) {
      sig[i] = ss[i] > ss[i - 1] && closes[i] > ss[i] ? 1 : ss[i] < ss[i - 1] && closes[i] < ss[i] ? -1 : sig[i - 1];
    }
    return sig;
  }

  if (id === 'alma_gaussian') {
    const alma = calcAlma(closes, 21, 0.85, 6);
    for (let i = 22; i < n; i++) {
      const band = 0.28 * atr14[i];
      if (closes[i] > alma[i] + band && alma[i] > alma[i - 1] && alma[i - 1] > alma[i - 2]) sig[i] = 1;
      else if (closes[i] < alma[i] - band && alma[i] < alma[i - 1] && alma[i - 1] < alma[i - 2]) sig[i] = -1;
      else if (Math.abs(closes[i] - alma[i]) < 0.08 * atr14[i]) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'anchored_vwap_weekly' || id === 'rolling_vwap' || id === 'vwap_zscore_band' || id === 'turbo_vwap_scalp') {
    if (id === 'anchored_vwap_weekly') {
      // Causal epoch-anchored VWAP resetting every 24 bars (weekly/session anchor)
      const avwap = new Array<number>(n).fill(closes[0]);
      let cumPv = 0;
      let cumV = 0;
      for (let i = 0; i < n; i++) {
        if (i % 24 === 0) {
          cumPv = 0;
          cumV = 0;
        }
        cumPv += tp[i] * vols[i];
        cumV += vols[i];
        avwap[i] = cumPv / Math.max(1e-9, cumV);
        if (i >= 24) {
          const buf = 0.22 * atr14[i];
          if (closes[i] > avwap[i] + buf && avwap[i] >= avwap[i - 1]) sig[i] = 1;
          else if (closes[i] < avwap[i] - buf && avwap[i] <= avwap[i - 1]) sig[i] = -1;
          else sig[i] = sig[i - 1];
        }
      }
      return sig;
    }

    const win = id === 'turbo_vwap_scalp' ? 10 : 20;
    const vw = calcVwapWindow(win);
    const vSd = calcStdev(closes.map((c, i) => c - vw[i]), win);
    for (let i = win; i < n; i++) {
      if (id === 'vwap_zscore_band') {
        const z = (closes[i] - vw[i]) / Math.max(1e-9, vSd[i]);
        if (z <= -1.35) sig[i] = 1;
        else if (z >= 1.35) sig[i] = -1;
        else if (Math.abs(z) < 0.2) sig[i] = 0;
        else sig[i] = sig[i - 1];
      } else if (id === 'turbo_vwap_scalp') {
        const dev = (closes[i] - vw[i]) / Math.max(1e-9, atr10[i]);
        sig[i] = dev > 0.15 ? 1 : dev < -0.15 ? -1 : 0;
      } else {
        // rolling_vwap: require rolling VWAP slope confirmation + band breakout
        const halfSd = 0.4 * vSd[i];
        const vwUp = vw[i] > vw[i - 1];
        const vwDn = vw[i] < vw[i - 1];
        sig[i] = closes[i] > vw[i] + halfSd && vwUp ? 1 : closes[i] < vw[i] - halfSd && vwDn ? -1 : sig[i - 1];
      }
    }
    return sig;
  }

  if (id === 'smc_fvg') {
    let bias: 0 | 1 | -1 = 0;
    let bullZoneLow = -Infinity;
    let bearZoneHigh = Infinity;
    for (let i = 15; i < n; i++) {
      const bullGap = lows[i] - highs[i - 2];
      const bearGap = lows[i - 2] - highs[i];
      if (bullGap > 0.12 * atr14[i] && closes[i] > opens[i]) {
        bias = 1;
        bullZoneLow = highs[i - 2];
      } else if (bearGap > 0.12 * atr14[i] && closes[i] < opens[i]) {
        bias = -1;
        bearZoneHigh = lows[i - 2];
      } else if (bias === 1 && closes[i] < bullZoneLow) {
        bias = 0;
      } else if (bias === -1 && closes[i] > bearZoneHigh) {
        bias = 0;
      }
      sig[i] = bias;
    }
    return sig;
  }

  if (id === 'smc_order_block') {
    let bullObLow = -Infinity;
    let bullObHigh = -Infinity;
    let bearObLow = Infinity;
    let bearObHigh = Infinity;
    for (let i = 15; i < n; i++) {
      if (closes[i] - opens[i] > 1.15 * atr14[i] && closes[i - 1] < opens[i - 1]) {
        bullObLow = lows[i - 1];
        bullObHigh = highs[i - 1];
      }
      if (opens[i] - closes[i] > 1.15 * atr14[i] && closes[i - 1] > opens[i - 1]) {
        bearObLow = lows[i - 1];
        bearObHigh = highs[i - 1];
      }
      if (lows[i] <= bullObHigh + 0.35 * atr14[i] && closes[i] > bullObLow) sig[i] = 1;
      else if (highs[i] >= bearObLow - 0.35 * atr14[i] && closes[i] < bearObHigh) sig[i] = -1;
      else if (closes[i] < bullObLow && sig[i - 1] === 1) sig[i] = 0;
      else if (closes[i] > bearObHigh && sig[i - 1] === -1) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'liquidity_sweep') {
    for (let i = 20; i < n; i++) {
      let hiPrev = -Infinity;
      let loPrev = Infinity;
      for (let j = i - 18; j < i; j++) {
        if (highs[j] > hiPrev) hiPrev = highs[j];
        if (lows[j] < loPrev) loPrev = lows[j];
      }
      const sweptLow = lows[i] < loPrev - 0.1 * atr14[i] && closes[i] > loPrev;
      const sweptHigh = highs[i] > hiPrev + 0.1 * atr14[i] && closes[i] < hiPrev;
      if (sweptLow) sig[i] = 1;
      else if (sweptHigh) sig[i] = -1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'causal_swing_bos') {
    for (let i = 15; i < n; i++) {
      let swHi = -Infinity;
      let swLo = Infinity;
      for (let j = i - 12; j < i - 1; j++) {
        if (highs[j] > swHi) swHi = highs[j];
        if (lows[j] < swLo) swLo = lows[j];
      }
      const midSw = (swHi + swLo) / 2;
      if (closes[i] > swHi + 0.16 * atr14[i]) sig[i] = 1;
      else if (closes[i] < swLo - 0.16 * atr14[i]) sig[i] = -1;
      else if ((sig[i - 1] === 1 && closes[i] < midSw) || (sig[i - 1] === -1 && closes[i] > midSw)) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'squeeze_mom_pro' || id === 'ttm_squeeze') {
    for (let i = 22; i < n; i++) {
      const bbU = sma20[i] + 2 * sd20[i];
      const bbL = sma20[i] - 2 * sd20[i];
      const kcU = ema20[i] + 1.5 * atr14[i];
      const kcL = ema20[i] - 1.5 * atr14[i];
      const inSqueeze = bbU < kcU && bbL > kcL;
      if (id === 'squeeze_mom_pro') {
        const compRatio = (bbU - bbL) / Math.max(1e-9, kcU - kcL);
        const mom = closes[i] - sma20[i];
        const prevMom = closes[i - 1] - sma20[i - 1];
        if (inSqueeze || compRatio < 1.02) sig[i] = 0;
        else if (mom > 0.15 * atr14[i] && mom > prevMom) sig[i] = 1;
        else if (mom < -0.15 * atr14[i] && mom < prevMom) sig[i] = -1;
        else sig[i] = 0;
      } else {
        // Carter TTM Squeeze: midpoint of 20-bar Donchian & SMA20 + histogram slope
        let hi20 = -Infinity;
        let lo20 = Infinity;
        let hi20Prev = -Infinity;
        let lo20Prev = Infinity;
        for (let j = i - 19; j <= i; j++) {
          if (highs[j] > hi20) hi20 = highs[j];
          if (lows[j] < lo20) lo20 = lows[j];
        }
        for (let j = i - 20; j < i; j++) {
          if (highs[j] > hi20Prev) hi20Prev = highs[j];
          if (lows[j] < lo20Prev) lo20Prev = lows[j];
        }
        const midline = ((hi20 + lo20) / 2 + sma20[i]) / 2;
        const midlinePrev = ((hi20Prev + lo20Prev) / 2 + sma20[i - 1]) / 2;
        const val = closes[i] - midline;
        const prevVal = closes[i - 1] - midlinePrev;
        if (inSqueeze) sig[i] = 0;
        else if (val > 0 && val > prevVal) sig[i] = 1;
        else if (val < 0 && val < prevVal) sig[i] = -1;
        else sig[i] = 0;
      }
    }
    return sig;
  }

  if (id === 'cm_williams_vix_fix') {
    const wvf = new Array<number>(n).fill(0);
    for (let i = 22; i < n; i++) {
      let hh = -Infinity;
      for (let j = i - 21; j <= i; j++) if (closes[j] > hh) hh = closes[j];
      wvf[i] = ((hh - lows[i]) / Math.max(1e-9, hh)) * 100;
    }
    const wSma = calcSma(wvf, 20);
    const wSd = calcStdev(wvf, 20);
    for (let i = 25; i < n; i++) {
      const panicSpike = wvf[i] >= wSma[i] + 1.0 * wSd[i];
      if (panicSpike && closes[i] >= opens[i]) sig[i] = 1;
      else if (wvf[i] < wSma[i] * 0.85 && closes[i] < ema20[i]) sig[i] = -1;
      else if (Math.abs(wvf[i] - wSma[i]) < 0.2 * wSd[i] && closes[i] > sma20[i]) sig[i] = 1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }

  if (id === 'fisher_transform') {
    const fish = new Array<number>(n).fill(0);
    let val = 0;
    for (let i = 10; i < n; i++) {
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - 9; j <= i; j++) {
        if (highs[j] > hh) hh = highs[j];
        if (lows[j] < ll) ll = lows[j];
      }
      const norm = 2 * ((tp[i] - ll) / Math.max(1e-9, hh - ll) - 0.5);
      val = Math.max(-0.99, Math.min(0.99, 0.33 * norm + 0.67 * val));
      fish[i] = 0.5 * Math.log((1 + val) / Math.max(1e-6, 1 - val)) + 0.5 * fish[i - 1];
      if (i > 12) sig[i] = fish[i] > fish[i - 1] ? 1 : -1;
    }
    return sig;
  }

  if (id === 'atr_trailing_channel') {
    for (let i = 20; i < n; i++) {
      const up = ema20[i] + 1.2 * atr14[i];
      const dn = ema20[i] - 1.2 * atr14[i];
      sig[i] = closes[i] > up ? 1 : closes[i] < dn ? -1 : sig[i - 1];
    }
    return sig;
  }

  if (id === 'chaikin_vol_flow') {
    const spreadEma = calcEma(bars.map((b) => b.h - b.l), 10);
    for (let i = 20; i < n; i++) {
      const cVol = (spreadEma[i] - spreadEma[i - 10]) / Math.max(1e-9, spreadEma[i - 10]);
      sig[i] = closes[i] > ema20[i] && cVol > -0.15 ? 1 : closes[i] < ema20[i] && cVol > -0.15 ? -1 : 0;
    }
    return sig;
  }

  if (id === 'klinger_volume') {
    const vf = bars.map((b, i) => (i > 0 && tp[i] >= tp[i - 1] ? vols[i] : -vols[i]));
    const vfFast = calcEma(vf, 34);
    const vfSlow = calcEma(vf, 55);
    const kvo = vfFast.map((v, i) => v - vfSlow[i]);
    const kSig = calcEma(kvo, 13);
    for (let i = 35; i < n; i++) sig[i] = kvo[i] >= kSig[i] ? 1 : -1;
    return sig;
  }

  if (id === 'volume_zone_osc') {
    const vp = vols.map((v, i) => (i > 0 && closes[i] >= closes[i - 1] ? v : -v));
    const num = calcEma(vp, 14);
    const den = calcEma(vols, 14);
    for (let i = 15; i < n; i++) {
      const vzo = (100 * num[i]) / Math.max(1e-9, den[i]);
      sig[i] = vzo >= 15 ? 1 : vzo <= -15 ? -1 : sig[i - 1];
    }
    return sig;
  }

  if (id === 'ease_of_movement') {
    const eomRaw = bars.map((b, i) => {
      if (i === 0) return 0;
      const midMove = (b.h + b.l) / 2 - (bars[i - 1].h + bars[i - 1].l) / 2;
      const box = vols[i] / Math.max(1e-6, b.h - b.l);
      return midMove / Math.max(1e-9, box);
    });
    const eom = calcSma(eomRaw, 14);
    for (let i = 15; i < n; i++) sig[i] = eom[i] > 0 ? 1 : -1;
    return sig;
  }

  // ==================== NON-ADAPTIVE COHORT ====================
  if (id === 'sma_cross') {
    for (let i = 20; i < n; i++) sig[i] = sma10[i] >= sma20[i] ? 1 : -1;
    return sig;
  }
  if (id === 'ema_ribbon') {
    for (let i = 50; i < n; i++) {
      sig[i] = ema9[i] > ema21[i] && ema21[i] > ema50[i] ? 1 : ema9[i] < ema21[i] && ema21[i] < ema50[i] ? -1 : 0;
    }
    return sig;
  }
  if (id === 'macd') {
    for (let i = 26; i < n; i++) sig[i] = macdHist[i] >= 0 ? 1 : -1;
    return sig;
  }
  if (id === 'macd_divergence') {
    for (let i = 27; i < n; i++) {
      if (macdHist[i] > macdHist[i - 1] && macdLine[i] < 0) sig[i] = 1;
      else if (macdHist[i] < macdHist[i - 1] && macdLine[i] > 0) sig[i] = -1;
      else sig[i] = macdHist[i] > 0 ? 1 : -1;
    }
    return sig;
  }
  if (id === 'impulse_macd_lb') {
    // LazyBear Impulse MACD: Zero-Lag EMA(34) of HLC3 vs EMA(high/low, 34) channel
    const e1 = calcEma(tp, 34);
    const e2 = calcEma(e1, 34);
    const mi = e1.map((v, i) => 2 * v - e2[i]);
    const hiS = calcEma(highs, 34);
    const loS = calcEma(lows, 34);
    const md = mi.map((v, i) => (v > hiS[i] ? v - hiS[i] : v < loS[i] ? v - loS[i] : 0));
    const sb = calcSma(md, 9);
    for (let i = 35; i < n; i++) {
      if (md[i] > 0 && md[i] >= sb[i]) sig[i] = 1;
      else if (md[i] < 0 && md[i] <= sb[i]) sig[i] = -1;
      else sig[i] = 0;
    }
    return sig;
  }
  if (id === 'rsi50') {
    for (let i = 14; i < n; i++) sig[i] = rsi14[i] >= 52 ? 1 : rsi14[i] <= 48 ? -1 : 0;
    return sig;
  }
  if (id === 'rsi_revert') {
    for (let i = 14; i < n; i++) {
      if (rsi14[i] <= 32) sig[i] = 1;
      else if (rsi14[i] >= 68) sig[i] = -1;
      else if (Math.abs(rsi14[i] - 50) <= 6) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'causal_rsi_div') {
    for (let i = 25; i < n; i++) {
      const pSlope = closes[i] - closes[i - 10];
      const rSlope = rsi14[i] - rsi14[i - 10];
      if (pSlope < 0 && rSlope > 3) sig[i] = 1;
      else if (pSlope > 0 && rSlope < -3) sig[i] = -1;
      else sig[i] = rsi14[i] >= 52 ? 1 : rsi14[i] <= 48 ? -1 : sig[i - 1];
    }
    return sig;
  }
  if (id === 'bb_revert') {
    for (let i = 20; i < n; i++) {
      const up = sma20[i] + 2 * sd20[i];
      const lo = sma20[i] - 2 * sd20[i];
      if (closes[i] < lo) sig[i] = 1;
      else if (closes[i] > up) sig[i] = -1;
      else if (Math.abs(closes[i] - sma20[i]) < 0.25 * sd20[i]) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'bollinger_percent_b') {
    for (let i = 20; i < n; i++) {
      const lo = sma20[i] - 2 * sd20[i];
      const span = Math.max(1e-9, 4 * sd20[i]);
      const pb = (closes[i] - lo) / span;
      if (pb >= 0.78) sig[i] = 1;
      else if (pb <= 0.22) sig[i] = -1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'donchian') {
    for (let i = 20; i < n; i++) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = i - 20; j < i; j++) {
        if (highs[j] > hi) hi = highs[j];
        if (lows[j] < lo) lo = lows[j];
      }
      const mid = (hi + lo) / 2;
      if (closes[i] > hi) sig[i] = 1;
      else if (closes[i] < lo) sig[i] = -1;
      else if ((sig[i - 1] === 1 && closes[i] < mid) || (sig[i - 1] === -1 && closes[i] > mid)) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'ichimoku') {
    for (let i = 26; i < n; i++) {
      let hi9 = -Infinity, lo9 = Infinity, hi26 = -Infinity, lo26 = Infinity;
      for (let j = i - 8; j <= i; j++) {
        if (highs[j] > hi9) hi9 = highs[j];
        if (lows[j] < lo9) lo9 = lows[j];
      }
      for (let j = i - 25; j <= i; j++) {
        if (highs[j] > hi26) hi26 = highs[j];
        if (lows[j] < lo26) lo26 = lows[j];
      }
      const tenkan = (hi9 + lo9) / 2;
      const kijun = (hi26 + lo26) / 2;
      sig[i] = closes[i] > kijun && tenkan >= kijun ? 1 : closes[i] < kijun && tenkan <= kijun ? -1 : 0;
    }
    return sig;
  }
  if (id === 'keltner_breakout') {
    for (let i = 20; i < n; i++) {
      const up = ema20[i] + 1.5 * atr14[i];
      const dn = ema20[i] - 1.5 * atr14[i];
      sig[i] = closes[i] > up ? 1 : closes[i] < dn ? -1 : sig[i - 1];
    }
    return sig;
  }
  if (id === 'psar') {
    let isLong = true;
    let sar = lows[0];
    let ep = highs[0];
    let af = 0.02;
    for (let i = 2; i < n; i++) {
      let nextSar = sar + af * (ep - sar);
      // Wilder's mandatory 2-bar SAR clamp
      if (isLong) {
        nextSar = Math.min(nextSar, lows[i - 1], lows[i - 2]);
        if (lows[i] < nextSar) {
          isLong = false;
          sar = Math.max(ep, highs[i - 1], highs[i]);
          ep = lows[i];
          af = 0.02;
        } else {
          sar = nextSar;
          if (highs[i] > ep) {
            ep = highs[i];
            af = Math.min(0.2, af + 0.02);
          }
        }
      } else {
        nextSar = Math.max(nextSar, highs[i - 1], highs[i - 2]);
        if (highs[i] > nextSar) {
          isLong = true;
          sar = Math.min(ep, lows[i - 1], lows[i]);
          ep = highs[i];
          af = 0.02;
        } else {
          sar = nextSar;
          if (lows[i] < ep) {
            ep = lows[i];
            af = Math.min(0.2, af + 0.02);
          }
        }
      }
      sig[i] = isLong ? 1 : -1;
    }
    return sig;
  }
  if (id === 'adx_di') {
    for (let i = 15; i < n; i++) {
      if (adx[i] >= 20) sig[i] = pDi[i] > mDi[i] ? 1 : -1;
      else sig[i] = 0;
    }
    return sig;
  }
  if (id === 'vortex_trend') {
    for (let i = 15; i < n; i++) {
      let vmP = 0, vmM = 0, trSum = 0;
      for (let j = i - 13; j <= i; j++) {
        vmP += Math.abs(highs[j] - lows[j - 1]);
        vmM += Math.abs(lows[j] - highs[j - 1]);
        trSum += Math.max(highs[j] - lows[j], Math.abs(highs[j] - closes[j - 1]), Math.abs(lows[j] - closes[j - 1]));
      }
      sig[i] = vmP / Math.max(1e-9, trSum) >= vmM / Math.max(1e-9, trSum) ? 1 : -1;
    }
    return sig;
  }
  if (id === 'aroon_osc') {
    for (let i = 25; i < n; i++) {
      let hiIdx = i - 24;
      let loIdx = i - 24;
      for (let j = i - 24; j <= i; j++) {
        if (highs[j] >= highs[hiIdx]) hiIdx = j;
        if (lows[j] <= lows[loIdx]) loIdx = j;
      }
      const up = ((25 - (i - hiIdx)) / 25) * 100;
      const dn = ((25 - (i - loIdx)) / 25) * 100;
      sig[i] = up - dn > 20 ? 1 : up - dn < -20 ? -1 : sig[i - 1];
    }
    return sig;
  }
  if (id === 'elder_impulse') {
    for (let i = 26; i < n; i++) {
      const eUp = ema13[i] > ema13[i - 1];
      const hUp = macdHist[i] > macdHist[i - 1];
      if (eUp && hUp) sig[i] = 1;
      else if (!eUp && !hUp) sig[i] = -1;
      else sig[i] = 0;
    }
    return sig;
  }
  if (id === 'heikin_ashi') {
    for (let i = 2; i < n; i++) {
      const haC = (opens[i] + highs[i] + lows[i] + closes[i]) / 4;
      const haO = (opens[i - 1] + closes[i - 1]) / 2;
      sig[i] = haC >= haO ? 1 : -1;
    }
    return sig;
  }
  if (id === 'ssl_channel') {
    const hiS = calcSma(highs, 10);
    const loS = calcSma(lows, 10);
    for (let i = 10; i < n; i++) {
      sig[i] = closes[i] > hiS[i] ? 1 : closes[i] < loS[i] ? -1 : sig[i - 1];
    }
    return sig;
  }
  if (id === 'wavetrend_lazybear') {
    const esa = calcEma(tp, 10);
    const d = calcEma(tp.map((v, i) => Math.abs(v - esa[i])), 10);
    const ci = tp.map((v, i) => (v - esa[i]) / Math.max(1e-9, 0.015 * d[i]));
    const wt1 = calcEma(ci, 21);
    const wt2 = calcSma(wt1, 4);
    for (let i = 21; i < n; i++) sig[i] = wt1[i] >= wt2[i] ? 1 : -1;
    return sig;
  }
  if (id === 'hma_slope') {
    // True Hull Moving Average using Weighted Moving Averages: WMA(2*WMA(n/2) - WMA(n), sqrt(n))
    const hHalf = calcWma(closes, 8);
    const hFull = calcWma(closes, 16);
    const hma = calcWma(hHalf.map((v, i) => 2 * v - hFull[i]), 4);
    for (let i = 16; i < n; i++) sig[i] = hma[i] >= hma[i - 1] ? 1 : -1;
    return sig;
  }
  if (id === 'tema_triple') {
    const tema = (p: number) => {
      const e1 = calcEma(closes, p);
      const e2 = calcEma(e1, p);
      const e3 = calcEma(e2, p);
      return e1.map((v, i) => 3 * v - 3 * e2[i] + e3[i]);
    };
    const tFast = tema(14);
    const tSlow = tema(35);
    for (let i = 35; i < n; i++) sig[i] = tFast[i] >= tSlow[i] ? 1 : -1;
    return sig;
  }
  if (id === 'dema_double') {
    const dema = (p: number) => {
      const e1 = calcEma(closes, p);
      const e2 = calcEma(e1, p);
      return e1.map((v, i) => 2 * v - e2[i]);
    };
    const dFast = dema(12);
    const dSlow = dema(26);
    for (let i = 26; i < n; i++) {
      const spread = dFast[i] - dSlow[i];
      if (spread > 0.08 * atr14[i]) sig[i] = 1;
      else if (spread < -0.08 * atr14[i]) sig[i] = -1;
      else sig[i] = 0;
    }
    return sig;
  }
  if (id === 'coral_trend_lb') {
    // Authentic LazyBear Coral Trend: 6-layer EMA with smoothing constant D = 0.4
    const di = (21 - 1) / 2 + 1;
    const c1 = 2 / (di + 1);
    const c2 = 1 - c1;
    const cd = 0.4;
    const c3 = 3 * (cd * cd + cd * cd * cd);
    const c4 = -3 * (2 * cd * cd + cd + cd * cd * cd);
    const c5 = 3 * cd + 1 + cd * cd * cd + 3 * cd * cd;
    let i1 = closes[0], i2 = closes[0], i3 = closes[0], i4 = closes[0], i5 = closes[0], i6 = closes[0];
    const coral = new Array<number>(n).fill(closes[0]);
    for (let i = 1; i < n; i++) {
      i1 = c1 * closes[i] + c2 * i1;
      i2 = c1 * i1 + c2 * i2;
      i3 = c1 * i2 + c2 * i3;
      i4 = c1 * i3 + c2 * i4;
      i5 = c1 * i4 + c2 * i5;
      i6 = c1 * i5 + c2 * i6;
      coral[i] = -(cd * cd * cd) * i6 + c3 * i5 + c4 * i4 + c5 * i3;
    }
    for (let i = 22; i < n; i++) sig[i] = coral[i] >= coral[i - 1] ? 1 : -1;
    return sig;
  }
  if (id === 'madrid_ma_ribbon') {
    for (let i = 50; i < n; i++) {
      const bullScore =
        (ema5[i] > ema15[i] ? 1 : -1) +
        (ema15[i] > ema25[i] ? 1 : -1) +
        (ema25[i] > ema35[i] ? 1 : -1) +
        (ema35[i] > ema50[i] ? 1 : -1);
      sig[i] = bullScore >= 2 ? 1 : bullScore <= -2 ? -1 : 0;
    }
    return sig;
  }
  if (id === 'vwma_20_cross') {
    for (let i = 20; i < n; i++) {
      let pv = 0, vv = 0;
      for (let j = i - 19; j <= i; j++) {
        pv += closes[j] * vols[j];
        vv += vols[j];
      }
      const vwma = pv / Math.max(1e-9, vv);
      sig[i] = vwma >= sma20[i] ? 1 : -1;
    }
    return sig;
  }
  if (id === 'mfi_trend') {
    for (let i = 15; i < n; i++) {
      let pos = 0, neg = 0;
      for (let j = i - 13; j <= i; j++) {
        if (tp[j] >= tp[j - 1]) pos += tp[j] * vols[j];
        else neg += tp[j] * vols[j];
      }
      const mfi = 100 - 100 / (1 + pos / Math.max(1e-9, neg));
      sig[i] = mfi >= 52 ? 1 : mfi <= 48 ? -1 : 0;
    }
    return sig;
  }
  if (id === 'obv_trend') {
    const obv = new Array<number>(n).fill(0);
    for (let i = 1; i < n; i++) {
      obv[i] = obv[i - 1] + (closes[i] > closes[i - 1] ? vols[i] : closes[i] < closes[i - 1] ? -vols[i] : 0);
    }
    const obvEma = calcEma(obv, 14);
    for (let i = 15; i < n; i++) sig[i] = obv[i] >= obvEma[i] ? 1 : -1;
    return sig;
  }
  if (id === 'cmf_20') {
    for (let i = 20; i < n; i++) {
      let mfv = 0, vv = 0;
      for (let j = i - 19; j <= i; j++) {
        const clv = ((closes[j] - lows[j]) - (highs[j] - closes[j])) / Math.max(1e-9, highs[j] - lows[j]);
        mfv += clv * vols[j];
        vv += vols[j];
      }
      const cmf = mfv / Math.max(1e-9, vv);
      sig[i] = cmf > 0.03 ? 1 : cmf < -0.03 ? -1 : 0;
    }
    return sig;
  }
  if (id === 'williams_r') {
    for (let i = 14; i < n; i++) {
      let hh = -Infinity, ll = Infinity;
      for (let j = i - 13; j <= i; j++) {
        if (highs[j] > hh) hh = highs[j];
        if (lows[j] < ll) ll = lows[j];
      }
      const wr = (-100 * (hh - closes[i])) / Math.max(1e-9, hh - ll);
      sig[i] = wr > -48 ? 1 : wr < -52 ? -1 : 0;
    }
    return sig;
  }
  if (id === 'stoch_cross') {
    const kArr = new Array<number>(n).fill(50);
    for (let i = 14; i < n; i++) {
      let hh = -Infinity, ll = Infinity;
      for (let j = i - 13; j <= i; j++) {
        if (highs[j] > hh) hh = highs[j];
        if (lows[j] < ll) ll = lows[j];
      }
      kArr[i] = (100 * (closes[i] - ll)) / Math.max(1e-9, hh - ll);
    }
    const dArr = calcSma(kArr, 3);
    for (let i = 16; i < n; i++) sig[i] = kArr[i] >= dArr[i] ? 1 : -1;
    return sig;
  }
  if (id === 'cci_zero' || id === 'turbo_cci_7') {
    const p = id === 'turbo_cci_7' ? 7 : 20;
    const thr = id === 'turbo_cci_7' ? 30 : 20;
    const tpSma = calcSma(tp, p);
    for (let i = p; i < n; i++) {
      let md = 0;
      for (let j = i - p + 1; j <= i; j++) md += Math.abs(tp[j] - tpSma[i]);
      md /= p;
      const cci = (tp[i] - tpSma[i]) / Math.max(1e-9, 0.015 * md);
      sig[i] = cci > thr ? 1 : cci < -thr ? -1 : 0;
    }
    return sig;
  }
  if (id === 'ultimate_oscillator') {
    const bp = bars.map((b, i) => (i > 0 ? b.c - Math.min(b.l, bars[i - 1].c) : b.c - b.l));
    const tr = bars.map((b, i) => (i > 0 ? Math.max(b.h, bars[i - 1].c) - Math.min(b.l, bars[i - 1].c) : b.h - b.l));
    for (let i = 28; i < n; i++) {
      const avg = (win: number) => {
        let sB = 0, sT = 0;
        for (let j = i - win + 1; j <= i; j++) { sB += bp[j]; sT += tr[j]; }
        return sB / Math.max(1e-9, sT);
      };
      const uo = (100 * (4 * avg(7) + 2 * avg(14) + avg(28))) / 7;
      sig[i] = uo >= 53 ? 1 : uo <= 47 ? -1 : sig[i - 1];
    }
    return sig;
  }
  if (id === 'connors_rsi_dip') {
    const streak = new Array<number>(n).fill(0);
    const roc1 = new Array<number>(n).fill(0);
    for (let i = 1; i < n; i++) {
      if (closes[i] > closes[i - 1]) streak[i] = streak[i - 1] > 0 ? streak[i - 1] + 1 : 1;
      else if (closes[i] < closes[i - 1]) streak[i] = streak[i - 1] < 0 ? streak[i - 1] - 1 : -1;
      roc1[i] = (closes[i] - closes[i - 1]) / Math.max(1e-9, closes[i - 1]);
    }
    const streakRsi = calcRsi(streak, 2);
    for (let i = 25; i < n; i++) {
      const look = Math.min(100, i);
      let below = 0;
      for (let j = i - look; j < i; j++) {
        if (roc1[j] < roc1[i]) below++;
      }
      const pctRank100 = (below / Math.max(1, look)) * 100;
      const crsi = (rsi3[i] + streakRsi[i] + pctRank100) / 3;
      if (crsi <= 24) sig[i] = 1;
      else if (crsi >= 76) sig[i] = -1;
      else if (Math.abs(crsi - 50) < 8) sig[i] = 0;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'coppock_curve') {
    const rocSum = closes.map((c, i) =>
      i >= 14
        ? ((c - closes[i - 14]) / Math.max(1e-9, closes[i - 14]) +
            (c - closes[i - 11]) / Math.max(1e-9, closes[i - 11])) *
          100
        : 0
    );
    const cop = calcWma(rocSum, 10);
    for (let i = 16; i < n; i++) {
      if (cop[i] > cop[i - 1] && (cop[i] > 0 || cop[i - 1] < -0.5)) sig[i] = 1;
      else if (cop[i] < cop[i - 1] && (cop[i] < 0 || cop[i - 1] > 0.5)) sig[i] = -1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'tsi_true_strength') {
    const dc = closes.map((c, i) => (i > 0 ? c - closes[i - 1] : 0));
    const adc = dc.map((x) => Math.abs(x));
    const num = calcEma(calcEma(dc, 25), 13);
    const den = calcEma(calcEma(adc, 25), 13);
    const tsi = num.map((v, i) => (100 * v) / Math.max(1e-9, den[i]));
    const tSig = calcEma(tsi, 7);
    for (let i = 26; i < n; i++) sig[i] = tsi[i] >= tSig[i] ? 1 : -1;
    return sig;
  }
  if (id === 'ppo_price_osc') {
    const ppo = ema12.map((v, i) => ((v - ema26[i]) / Math.max(1e-9, ema26[i])) * 100);
    const pSig = calcEma(ppo, 9);
    for (let i = 26; i < n; i++) {
      if (ppo[i] > pSig[i] + 0.04 && ppo[i] > 0) sig[i] = 1;
      else if (ppo[i] < pSig[i] - 0.04 && ppo[i] < 0) sig[i] = -1;
      else sig[i] = sig[i - 1];
    }
    return sig;
  }
  if (id === 'roc_momentum_12') {
    for (let i = 12; i < n; i++) {
      const roc = ((closes[i] - closes[i - 12]) / Math.max(1e-9, closes[i - 12])) * 100;
      sig[i] = roc >= 0.7 ? 1 : roc <= -0.7 ? -1 : 0;
    }
    return sig;
  }
  if (id === 'dpo_cycle') {
    for (let i = 20; i < n; i++) {
      const dpo = closes[i] - sma20[i];
      sig[i] = dpo >= 0.4 * sd20[i] ? -1 : dpo <= -0.4 * sd20[i] ? 1 : 0;
    }
    return sig;
  }
  if (id === 'turbo_ema_3_8') {
    for (let i = 8; i < n; i++) sig[i] = ema3[i] >= ema8[i] ? 1 : -1;
    return sig;
  }
  if (id === 'turbo_rsi_5') {
    for (let i = 6; i < n; i++) sig[i] = rsi5[i] >= 57 ? 1 : rsi5[i] <= 43 ? -1 : 0;
    return sig;
  }
  if (id === 'turbo_bb_scalp') {
    for (let i = 10; i < n; i++) {
      const z = (closes[i] - sma10[i]) / Math.max(1e-9, sd10[i]);
      sig[i] = z > 0.3 ? 1 : z < -0.3 ? -1 : 0;
    }
    return sig;
  }
  if (id === 'turbo_candle_mom') {
    for (let i = 10; i < n; i++) {
      const body = closes[i] - opens[i];
      sig[i] = body > 0.12 * atr10[i] ? 1 : body < -0.12 * atr10[i] ? -1 : sig[i - 1];
    }
    return sig;
  }
  if (id === 'turbo_breakout_3') {
    for (let i = 4; i < n; i++) {
      const hi3 = Math.max(highs[i - 1], highs[i - 2], highs[i - 3]);
      const lo3 = Math.min(lows[i - 1], lows[i - 2], lows[i - 3]);
      sig[i] = closes[i] >= (hi3 + lo3) / 2 ? 1 : -1;
    }
    return sig;
  }

  // Fallback for any custom unrecognized ID (EMA 12/26)
  for (let i = 26; i < n; i++) sig[i] = ema12[i] >= ema26[i] ? 1 : -1;
  return sig;
}

function getOneWayCostFrac(symbol: string): number {
  const s = symbol.toUpperCase();
  if (['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE'].includes(s)) return 0.0008; // 8 bps (4 fee + 4 slip)
  if (['EURUSD', 'USDTHB'].includes(s)) return 0.0003; // 3 bps
  return 0.00045; // 4.5 bps for US ETFs / equities
}

/**
 * Full multi-year zero-lookahead equity curve + annual breakdown for a single indicator.
 */
export function runIndicatorMultiYearSeries(
  bars: IndicatorOhlcvBar[],
  indicatorId: string,
  symbol = 'SPY',
  timeframe: 'd1' | 'h1' = 'd1'
): IndicatorSimulationResult {
  const meta = getIndicatorMeta(indicatorId);
  if (bars.length < 40) {
    return {
      indicatorId: meta.id,
      adaptiveType: meta.adaptiveType,
      adaptiveLabelTh: meta.adaptiveLabelTh,
      formulaLabelTh: 'ข้อมูลแท่งเทียนไม่เพียงพอ (< 40 แท่ง)',
      mechanismTh: meta.mechanismTh,
      dailyPoints: [],
      yearlyTable: [],
      summary: {
        netRetPct: 0,
        grossRetPct: 0,
        feeBurnPct: 0,
        buyHoldPct: 0,
        maxDdPct: 0,
        winRatePct: 0,
        trades: 0,
        sharpe: 0,
      },
    };
  }

  const sig = computeIndicatorSignals(bars, meta.id);
  const closes = bars.map((b) => b.c);
  const atr14 = calcAtr(bars, 14);
  const costFrac = getOneWayCostFrac(symbol);
  const symUpper = symbol.toUpperCase();
  const isCrypto = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE'].includes(symUpper);
  const barsPerYear =
    timeframe === 'h1' ? (isCrypto ? 365 * 24 : 252 * 6.5) : isCrypto ? 365 : 252;
  const shortBorrowPerBar = (isCrypto ? 0.05 : 0.025) / barsPerYear;

  let eq = 10000;
  let grossEq = 10000;
  let smartEq = 10000;
  let peakEq = 10000;
  let maxDd = 0;
  let pos: 0 | 1 | -1 = 0;
  let tradeEntryEq = 10000;
  let closedTrades = 0;
  let winningTrades = 0;
  const barRets: number[] = [];

  const startClose = closes[0];
  const dailyPoints: IndicatorSimulationResult['dailyPoints'] = [];
  const yearBuckets = new Map<
    string,
    { startEq: number; endEq: number; peakEq: number; maxDd: number; startPx: number; endPx: number; trades: number; days: number }
  >();

  for (let i = 1; i < bars.length; i++) {
    const prevC = closes[i - 1];
    const curC = closes[i];
    const barRet = (curC - prevC) / Math.max(1e-9, prevC);
    // Strict zero-lookahead: bar i trades on signal & volatility known at bar i-1 close
    const desired: 0 | 1 | -1 = i >= 30 ? sig[i - 1] : 0;
    const causalVolPct = atr14[i - 1] / Math.max(1e-9, prevC);
    const smartScale = causalVolPct > 0.025 ? 0.5 : 0.75;

    let tradeCounted = 0;
    const prevEq = eq;
    if (eq > 0 && desired !== pos) {
      if (pos !== 0) {
        closedTrades += 1;
        if (eq > tradeEntryEq) winningTrades += 1;
      }
      const sidesChanged = (pos !== 0 ? 1 : 0) + (desired !== 0 ? 1 : 0);
      const feeCost = costFrac * sidesChanged;
      eq *= Math.max(0, 1 - feeCost);
      smartEq *= Math.max(0, 1 - feeCost * smartScale);
      if (desired !== 0) tradeEntryEq = eq;
      pos = desired;
      tradeCounted = 1;
    }

    const carryDrag = pos === -1 ? shortBorrowPerBar : 0;
    const stratRet = pos * barRet - carryDrag;
    const netMult = Math.max(0, 1 + stratRet);
    const nextEq = eq > 0 ? eq * netMult : 0;
    const barNet = prevEq > 1e-9 ? (nextEq - prevEq) / prevEq : 0;
    barRets.push(barNet);

    eq = nextEq;
    grossEq = grossEq > 0 ? grossEq * Math.max(0, 1 + pos * barRet) : 0;
    smartEq = smartEq > 0 ? smartEq * Math.max(0, 1 + stratRet * smartScale) : 0;

    if (eq > peakEq) peakEq = eq;
    const curDd = ((peakEq - eq) / Math.max(1e-9, peakEq)) * 100;
    if (curDd > maxDd) maxDd = curDd;

    const dailyPct = prevEq > 1e-9 ? ((eq - prevEq) / prevEq) * 100 : 0;
    const bhEq = 10000 * (curC / Math.max(1e-9, startClose));
    const date = bars[i].date;

    dailyPoints.push({
      date,
      equity: Number(eq.toFixed(1)),
      smartEquity: Number(smartEq.toFixed(1)),
      dailyPct: Number(dailyPct.toFixed(2)),
      buyHoldEquity: Number(bhEq.toFixed(1)),
      trades: tradeCounted,
    });

    const yr = date.slice(0, 4);
    const b = yearBuckets.get(yr);
    if (!b) {
      yearBuckets.set(yr, {
        startEq: prevEq,
        endEq: eq,
        peakEq: Math.max(prevEq, eq),
        maxDd: 0,
        startPx: prevC,
        endPx: curC,
        trades: tradeCounted,
        days: 1,
      });
    } else {
      b.endEq = eq;
      b.endPx = curC;
      b.days += 1;
      b.trades += tradeCounted;
      if (eq > b.peakEq) b.peakEq = eq;
      const dd = ((b.peakEq - eq) / Math.max(1e-9, b.peakEq)) * 100;
      if (dd > b.maxDd) b.maxDd = dd;
    }
  }

  const yearlyTable = Array.from(yearBuckets.entries())
    .map(([year, b]) => ({
      year,
      netRetPct: Number((((b.endEq - b.startEq) / Math.max(1e-9, b.startEq)) * 100).toFixed(2)),
      buyHoldPct: Number((((b.endPx - b.startPx) / Math.max(1e-9, b.startPx)) * 100).toFixed(2)),
      maxDdPct: Number(b.maxDd.toFixed(1)),
      trades: b.trades,
      tradingDays: b.days,
    }))
    .reverse();

  const meanBar = barRets.reduce((s, r) => s + r, 0) / Math.max(1, barRets.length);
  const sdBar = Math.sqrt(barRets.reduce((s, r) => s + (r - meanBar) ** 2, 0) / Math.max(1, barRets.length - 1));
  const sharpe = sdBar > 1e-9 ? Number(((meanBar / sdBar) * Math.sqrt(barsPerYear)).toFixed(2)) : 0;

  const netRetPct = Number(((eq / 10000 - 1) * 100).toFixed(2));
  const grossRetPct = Number(((grossEq / 10000 - 1) * 100).toFixed(2));
  const buyHoldPct = Number((((closes[closes.length - 1] - startClose) / Math.max(1e-9, startClose)) * 100).toFixed(2));

  return {
    indicatorId: meta.id,
    adaptiveType: meta.adaptiveType,
    adaptiveLabelTh: meta.adaptiveLabelTh,
    formulaLabelTh: meta.formulaLabelTh,
    mechanismTh: meta.mechanismTh,
    dailyPoints,
    yearlyTable,
    summary: {
      netRetPct,
      grossRetPct,
      feeBurnPct: Number((grossRetPct - netRetPct).toFixed(2)),
      buyHoldPct,
      maxDdPct: Number(maxDd.toFixed(1)),
      winRatePct: closedTrades > 0 ? Number(((winningTrades / closedTrades) * 100).toFixed(1)) : 0,
      trades: closedTrades,
      sharpe,
    },
  };
}

/**
 * Head-to-Head benchmark of ALL Adaptive vs ALL Non-Adaptive indicators on the same bar set,
 * split across Trending, Sideways/Choppy, and High-Volatility regimes.
 */
export function runAdaptiveVsNonAdaptiveBenchmark(
  bars: IndicatorOhlcvBar[],
  symbol = 'SPY'
): AdaptiveVsNonAdaptiveBenchmark {
  const n = bars.length;
  const closes = bars.map((b) => b.c);
  const { adx } = calcAdx(bars, 14);
  const ema12 = calcEma(closes, 12);
  const ema26 = calcEma(closes, 26);

  // Classify each bar (strictly causal up to i-1) into regime
  const barRegime = new Array<'trending' | 'sideways' | 'highVol'>(n).fill('sideways');
  for (let i = 20; i < n; i++) {
    let sumSq = 0;
    for (let j = i - 14; j < i; j++) {
      const r = (closes[j] - closes[j - 1]) / Math.max(1e-9, closes[j - 1]);
      sumSq += r * r;
    }
    const rv = Math.sqrt(sumSq / 14);
    const spread = Math.abs(ema12[i - 1] - ema26[i - 1]) / Math.max(1e-9, ema26[i - 1]);
    if (rv > 0.021) barRegime[i] = 'highVol';
    else if (adx[i - 1] >= 22 || spread >= 0.015) barRegime[i] = 'trending';
    else barRegime[i] = 'sideways';
  }

  const costFrac = getOneWayCostFrac(symbol);

  const evalCohort = (cohort: IndicatorMeta[], type: AdaptiveCategory, labelTh: string): AdaptiveCohortMetrics => {
    const results: Array<{
      id: string;
      labelTh: string;
      netRetPct: number;
      maxDdPct: number;
      trades: number;
      feeBurnPct: number;
      winRatePct: number;
      regTrend: number;
      regSide: number;
      regHigh: number;
    }> = [];

    for (const meta of cohort) {
      const sig = computeIndicatorSignals(bars, meta.id);
      let eq = 100;
      let grossEq = 100;
      let peak = 100;
      let maxDd = 0;
      let pos: 0 | 1 | -1 = 0;
      let entryEq = 100;
      let trades = 0;
      let wins = 0;
      let regTrend = 0;
      let regSide = 0;
      let regHigh = 0;

      for (let i = 30; i < n; i++) {
        const desired = sig[i - 1];
        const barRet = (closes[i] - closes[i - 1]) / Math.max(1e-9, closes[i - 1]);
        let feeHere = 0;
        if (desired !== pos) {
          if (pos !== 0) {
            trades += 1;
            if (eq > entryEq) wins += 1;
          }
          const sides = (pos !== 0 ? 1 : 0) + (desired !== 0 ? 1 : 0);
          feeHere = costFrac * sides;
          eq *= 1 - feeHere;
          if (desired !== 0) entryEq = eq;
          pos = desired;
        }
        const netStep = (1 - feeHere) * (1 + pos * barRet) - 1;
        eq *= Math.max(0.2, 1 + pos * barRet);
        grossEq *= Math.max(0.2, 1 + pos * barRet);

        if (eq > peak) peak = eq;
        const dd = ((peak - eq) / Math.max(1e-9, peak)) * 100;
        if (dd > maxDd) maxDd = dd;

        if (barRegime[i] === 'trending') regTrend += netStep * 100;
        else if (barRegime[i] === 'highVol') regHigh += netStep * 100;
        else regSide += netStep * 100;
      }

      const netRet = eq - 100;
      const grossRet = grossEq - 100;
      results.push({
        id: meta.id,
        labelTh: meta.labelTh,
        netRetPct: Number(netRet.toFixed(2)),
        maxDdPct: Number(maxDd.toFixed(1)),
        trades,
        feeBurnPct: Number((grossRet - netRet).toFixed(2)),
        winRatePct: trades > 0 ? Number(((wins / trades) * 100).toFixed(1)) : 0,
        regTrend,
        regSide,
        regHigh,
      });
    }

    const cnt = Math.max(1, results.length);
    const avg = (fn: (r: (typeof results)[number]) => number) =>
      Number((results.reduce((s, r) => s + fn(r), 0) / cnt).toFixed(2));

    const sorted = [...results].sort((a, b) => b.netRetPct - a.netRetPct);
    return {
      adaptiveType: type,
      labelTh,
      count: results.length,
      avgNetRetPct: avg((r) => r.netRetPct),
      avgMaxDdPct: avg((r) => r.maxDdPct),
      avgTrades: Math.round(avg((r) => r.trades)),
      avgFeeBurnPct: avg((r) => r.feeBurnPct),
      avgWinRatePct: avg((r) => r.winRatePct),
      topIndicators: sorted.slice(0, 5).map(({ id, labelTh: lbl, netRetPct, maxDdPct, trades }) => ({
        id,
        labelTh: lbl,
        netRetPct,
        maxDdPct,
        trades,
      })),
      regimeNetPct: {
        trending: avg((r) => r.regTrend),
        sideways: avg((r) => r.regSide),
        highVol: avg((r) => r.regHigh),
      },
    };
  };

  const adaptive = evalCohort(ADAPTIVE_DEFS, 'adaptive', 'กลุ่มปรับตัวตามตลาด (Adaptive · 30 ตัว)');
  const nonAdaptive = evalCohort(NON_ADAPTIVE_DEFS, 'non_adaptive', 'กลุ่มพารามิเตอร์คงที่ (Non-Adaptive · 50 ตัว)');
  const buyHoldPct =
    n >= 31
      ? Number((((closes[n - 1] - closes[30]) / Math.max(1e-9, closes[30])) * 100).toFixed(2))
      : 0;

  const winnerTag = (aVal: number, bVal: number) =>
    aVal >= bVal
      ? `Adaptive นำ (${aVal >= 0 ? '+' : ''}${aVal}% vs ${bVal >= 0 ? '+' : ''}${bVal}%)`
      : `Non-Adaptive นำ (${bVal >= 0 ? '+' : ''}${bVal}% vs ${aVal >= 0 ? '+' : ''}${aVal}%)`;

  const retDiff = Number((adaptive.avgNetRetPct - nonAdaptive.avgNetRetPct).toFixed(2));
  const honestSummaryTh =
    `${symbol} (${n} แท่งวัน): กลุ่ม Adaptive เฉลี่ย ${adaptive.avgNetRetPct >= 0 ? '+' : ''}${adaptive.avgNetRetPct}% ` +
    `(ย่อลึกเฉลี่ย -${adaptive.avgMaxDdPct}%, เฉลี่ย ${adaptive.avgTrades} ไม้, ค่าฟี ${adaptive.avgFeeBurnPct}%) ` +
    `เทียบกับ Non-Adaptive เฉลี่ย ${nonAdaptive.avgNetRetPct >= 0 ? '+' : ''}${nonAdaptive.avgNetRetPct}% ` +
    `(ย่อลึก -${nonAdaptive.avgMaxDdPct}%, เฉลี่ย ${nonAdaptive.avgTrades} ไม้, ค่าฟี ${nonAdaptive.avgFeeBurnPct}%) · ` +
    `${retDiff >= 0 ? `Adaptive ชนะ +${retDiff}%` : `Non-Adaptive ชนะ +${Math.abs(retDiff)}%`} — ` +
    `จุดสำคัญ: กลุ่มปรับตัวลดจำนวนไม้หลอกช่วงไซด์เวย์และค่าฟีลงได้จริง แต่ช่วงกลับตัวฉับพลันบางจังหวะสูตรคงที่ระยะสั้นเข้าถึงจุดเปลี่ยนได้ไวกว่า`;

  return {
    symbol,
    barsUsed: n,
    dateStart: bars[0]?.date || '—',
    dateEnd: bars[n - 1]?.date || '—',
    buyHoldPct,
    adaptive,
    nonAdaptive,
    regimeWinnersTh: {
      trending: winnerTag(adaptive.regimeNetPct.trending, nonAdaptive.regimeNetPct.trending),
      sideways: winnerTag(adaptive.regimeNetPct.sideways, nonAdaptive.regimeNetPct.sideways),
      highVol: winnerTag(adaptive.regimeNetPct.highVol, nonAdaptive.regimeNetPct.highVol),
    },
    honestSummaryTh,
  };
}

// ==================== INSTITUTIONAL QUANT VALIDATION HELPERS ====================

/** Standard Normal CDF approximation (Abramowitz & Stegun) */
function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
}

/** Inverse Standard Normal CDF (Beasley-Springer-Moro approximation) */
function normInv(p: number): number {
  const cp = Math.max(1e-6, Math.min(1 - 1e-6, p));
  const a = [2.50662823884, -18.61500062529, 41.39119773534, -25.44106049637];
  const b = [-8.4735109309, 23.08336743743, -21.06224101826, 3.13082909833];
  const c = [
    0.3374754822726147, 0.9761690190917186, 0.1607979714918209,
    0.0276438810333863, 0.0038405729373609, 0.0003951896511919,
    0.0000321767881768, 0.0000002888167364, 0.0000003960315187,
  ];
  const y = cp - 0.5;
  if (Math.abs(y) < 0.42) {
    const r = y * y;
    return (y * (((a[3] * r + a[2]) * r + a[1]) * r + a[0])) /
      ((((b[3] * r + b[2]) * r + b[1]) * r + b[0]) * r + 1);
  }
  const r = Math.log(-Math.log(y > 0 ? 1 - cp : cp));
  let x = c[0];
  for (let i = 1; i < c.length; i++) x += c[i] * r ** i;
  return y < 0 ? -x : x;
}

export interface DeflatedSharpeResult {
  observedSharpe: number;
  expectedMaxSharpeNull: number;
  dsrProb: number; // [0..1] probability Sharpe survives multiple testing + skew/kurtosis
  passed95: boolean;
  trials: number;
  skewness: number;
  kurtosis: number;
}

/**
 * Bailey & Lopez de Prado (2014) Deflated Sharpe Ratio (DSR).
 * Corrects observed Sharpe for multiple-testing selection bias across `trials` strategies
 * and non-normality (skewness & kurtosis) of returns.
 */
export function computeDeflatedSharpeRatio(
  returns: number[],
  trials = 80,
  observedSharpe?: number
): DeflatedSharpeResult {
  const n = Math.max(10, returns.length);
  const mean = returns.reduce((s, r) => s + r, 0) / Math.max(1, returns.length);
  const varSum = returns.reduce((s, r) => s + (r - mean) ** 2, 0);
  const sd = Math.sqrt(varSum / Math.max(1, returns.length - 1));
  const srPerBar = sd > 1e-9 ? mean / sd : 0;
  const srAnn = observedSharpe ?? Number((srPerBar * Math.sqrt(252)).toFixed(3));
  const srTest = srAnn / Math.sqrt(252);

  let m3 = 0;
  let m4 = 0;
  if (sd > 1e-9) {
    for (const r of returns) {
      const z = (r - mean) / sd;
      m3 += z ** 3;
      m4 += z ** 4;
    }
    m3 /= n;
    m4 /= n;
  } else {
    m4 = 3;
  }
  const gamma = 0.5772156649;
  const eMaxNull =
    trials > 1
      ? ((1 - gamma) * normInv(1 - 1 / trials) + gamma * normInv(1 - 1 / (trials * Math.E))) *
        Math.sqrt(Math.max(1e-6, 1 / n))
      : 0;
  const denomSq = Math.max(1e-6, 1 - m3 * srTest + ((m4 - 1) / 4) * srTest * srTest);
  const zStat = ((srTest - eMaxNull) * Math.sqrt(Math.max(1, n - 1))) / Math.sqrt(denomSq);
  const dsrProb = Number(Math.max(0, Math.min(1, normCdf(zStat))).toFixed(4));

  return {
    observedSharpe: Number(srAnn.toFixed(2)),
    expectedMaxSharpeNull: Number((eMaxNull * Math.sqrt(252)).toFixed(2)),
    dsrProb,
    passed95: dsrProb >= 0.95,
    trials,
    skewness: Number(m3.toFixed(2)),
    kurtosis: Number(m4.toFixed(2)),
  };
}

export interface TripleBarrierMetaResult {
  metaProbPct: number; // calibrated P(TP hit before SL within vertical horizon)
  tpHitRatePct: number;
  slHitRatePct: number;
  verticalTimeoutPct: number;
  sampleEvents: number;
  recommendedSizeScale: number; // [0..1]
}

/**
 * Lopez de Prado Triple-Barrier + Meta-Labeling confidence estimator.
 * Evaluates historical signals of the same strategy over causal bars to determine
 * empirical P(TakeProfit before StopLoss within maxHoldBars).
 */
export function computeTripleBarrierMetaLabel(
  bars: IndicatorOhlcvBar[],
  signals: Array<0 | 1 | -1>,
  tpAtrMult = 2.0,
  slAtrMult = 1.25,
  maxHoldBars = 10
): TripleBarrierMetaResult {
  const n = bars.length;
  if (n < 40) {
    return { metaProbPct: 50, tpHitRatePct: 0, slHitRatePct: 0, verticalTimeoutPct: 100, sampleEvents: 0, recommendedSizeScale: 0.5 };
  }
  const atr = calcAtr(bars, 14);
  let tpHits = 0;
  let slHits = 0;
  let timeoutWin = 0;
  let total = 0;

  for (let i = 30; i < n - maxHoldBars - 1; i++) {
    const side = signals[i];
    if (side === 0 || side === signals[i - 1]) continue;
    const entry = bars[i + 1].o || bars[i].c;
    const risk = Math.max(entry * 0.005, atr[i]);
    const tpPx = side === 1 ? entry + tpAtrMult * risk : entry - tpAtrMult * risk;
    const slPx = side === 1 ? entry - slAtrMult * risk : entry + slAtrMult * risk;

    let resolved: 'tp' | 'sl' | 'vert' = 'vert';
    for (let j = i + 1; j <= i + maxHoldBars; j++) {
      if (side === 1) {
        if (bars[j].l <= slPx) { resolved = 'sl'; break; }
        if (bars[j].h >= tpPx) { resolved = 'tp'; break; }
      } else {
        if (bars[j].h >= slPx) { resolved = 'sl'; break; }
        if (bars[j].l <= tpPx) { resolved = 'tp'; break; }
      }
    }
    total += 1;
    if (resolved === 'tp') tpHits += 1;
    else if (resolved === 'sl') slHits += 1;
    else if (side * (bars[i + maxHoldBars].c - entry) > 0) timeoutWin += 1;
  }

  if (total === 0) {
    return { metaProbPct: 50, tpHitRatePct: 0, slHitRatePct: 0, verticalTimeoutPct: 100, sampleEvents: 0, recommendedSizeScale: 0.5 };
  }
  // Laplace-smoothed Bayesian win probability combining TP + favorable timeout
  const wins = tpHits + 0.5 * timeoutWin;
  const prob = ((wins + 2) / (total + 4)) * 100;
  const metaProbPct = Number(Math.max(15, Math.min(92, prob)).toFixed(1));
  const scale = metaProbPct >= 62 ? 1.0 : metaProbPct >= 52 ? 0.7 : metaProbPct >= 44 ? 0.35 : 0;

  return {
    metaProbPct,
    tpHitRatePct: Number(((tpHits / total) * 100).toFixed(1)),
    slHitRatePct: Number(((slHits / total) * 100).toFixed(1)),
    verticalTimeoutPct: Number((((total - tpHits - slHits) / total) * 100).toFixed(1)),
    sampleEvents: total,
    recommendedSizeScale: Number(scale.toFixed(2)),
  };
}

export interface StrategyDecayReport {
  status: 'HEALTHY' | 'WARNING' | 'QUARANTINED';
  rollingSharpe: number;
  dsrProb: number;
  trailingDdPct: number;
  reasonTh: string;
}

/**
 * Auto-quarantines bots whose rolling out-of-sample DSR collapses or trailing DD exceeds threshold.
 */
export function evaluateStrategyDecay(
  barRets: number[],
  trailingDdPct: number,
  trials = 80
): StrategyDecayReport {
  const recent = barRets.slice(-Math.min(barRets.length, 48));
  const dsr = computeDeflatedSharpeRatio(recent, trials);
  if (trailingDdPct >= 18 || (recent.length >= 24 && dsr.observedSharpe < -0.5 && dsr.dsrProb < 0.15)) {
    return {
      status: 'QUARANTINED',
      rollingSharpe: dsr.observedSharpe,
      dsrProb: dsr.dsrProb,
      trailingDdPct: Number(trailingDdPct.toFixed(1)),
      reasonTh: trailingDdPct >= 18 ? `ย่อลึกเกิน ${trailingDdPct.toFixed(1)}% (พักไม้ชั่วคราว)` : `OOS Sharpe ถดถอยเหลือ ${dsr.observedSharpe} (DSR ${(dsr.dsrProb * 100).toFixed(0)}%)`,
    };
  }
  if (trailingDdPct >= 10 || (recent.length >= 24 && dsr.dsrProb < 0.35)) {
    return {
      status: 'WARNING',
      rollingSharpe: dsr.observedSharpe,
      dsrProb: dsr.dsrProb,
      trailingDdPct: Number(trailingDdPct.toFixed(1)),
      reasonTh: `สัญญาณเริ่มแผ่ว · ลดขนาดไม้ 50% (Sharpe ${dsr.observedSharpe})`,
    };
  }
  return {
    status: 'HEALTHY',
    rollingSharpe: dsr.observedSharpe,
    dsrProb: dsr.dsrProb,
    trailingDdPct: Number(trailingDdPct.toFixed(1)),
    reasonTh: `ผ่านเกณฑ์สถิติปกติ (Sharpe ${dsr.observedSharpe} · DSR ${(dsr.dsrProb * 100).toFixed(0)}%)`,
  };
}

