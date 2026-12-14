/**
 * Complete 200-Capability Master System Registry (10 Pillars × 20 Capabilities = 200)
 * Every item maps directly to a live working module inside the 4-tab ALINA architecture.
 */

export type MasterTargetTab = 'today' | 'lab' | 'invest' | 'chart';

export interface MasterCapabilityItem {
  id: number;
  pillarId: number;
  pillarTh: string;
  domain: 'TRADING' | 'INVESTING' | 'EVOLUTION' | 'RISK' | 'MACRO';
  titleTh: string;
  techEn: string;
  targetTab: MasterTargetTab;
  targetSubTab?: string;
}

export interface PillarMeta {
  id: number;
  titleTh: string;
  subtitleTh: string;
  domain: MasterCapabilityItem['domain'];
  targetTab: MasterTargetTab;
  targetSubTab?: string;
}

export const PILLARS_META: PillarMeta[] = [
  {
    id: 1,
    titleTh: 'เสาหลัก 1: ฐานข้อมูลจริง & โครงสร้างตลาด',
    subtitleTh: 'Zero-Lookahead, ประวัติรายวัน 7–360D+, Orderbook, CVD & Sector Rotation',
    domain: 'MACRO',
    targetTab: 'chart',
    targetSubTab: 'chart_radar',
  },
  {
    id: 2,
    titleTh: 'เสาหลัก 2: โรงงานวิวัฒนาการสูตรอัตโนมัติ (AI Evolution)',
    subtitleTh: 'Genetic DNA Crossover/Mutation, Purged Embargo & Thompson Sampling Bandit',
    domain: 'EVOLUTION',
    targetTab: 'lab',
    targetSubTab: 'evolution',
  },
  {
    id: 3,
    titleTh: 'เสาหลัก 3: ระบบเทรด อินดิเคเตอร์ 50 ตัว & ทีมบอท 10 กลุ่ม',
    subtitleTh: 'ปล่อยทิ้งไว้ vs คัดตัวเด่น, Smart Sizing, พอร์ตจำลอง 24/7 & Kill-Switch',
    domain: 'TRADING',
    targetTab: 'lab',
    targetSubTab: 'squads',
  },
  {
    id: 4,
    titleTh: 'เสาหลัก 4: ด่านจับโกหกเชิงสถิติ & ทดสอบวิกฤต 26 ปี',
    subtitleTh: 'CPCV PBO, Deflated Sharpe, Monte Carlo 1,000 รอบ & สนามประลอง Arena',
    domain: 'RISK',
    targetTab: 'lab',
    targetSubTab: 'pro_stress',
  },
  {
    id: 5,
    titleTh: 'เสาหลัก 5: วิเคราะห์พื้นฐานหุ้น & เลนส์เซียนโลก 6 สำนัก',
    subtitleTh: 'Buffett, Graham, Lynch, Dalio, Marks, Turtle, DCF & เอกสาร SEC EDGAR',
    domain: 'INVESTING',
    targetTab: 'invest',
    targetSubTab: 'gurus',
  },
  {
    id: 6,
    titleTh: 'เสาหลัก 6: แผนความมั่งคั่งระยะยาว, Rebalance & ภาษีไทย FIRE',
    subtitleTh: 'Core-Satellite, Auto-Rebalance, ภาษี RMF/ThaiESG, เงินเฟ้อ 30 ปี & ทอง 96.5%',
    domain: 'INVESTING',
    targetTab: 'invest',
    targetSubTab: 'wealth_plan',
  },
  {
    id: 7,
    titleTh: 'เสาหลัก 7: มหภาค อนุพันธ์ สภาพคล่องโลก & สาเหตุ-ผลกระทบ',
    subtitleTh: 'Fed Net Liquidity, Yield Curve, Liquidation Zones, CFTC COT & Polymarket',
    domain: 'MACRO',
    targetTab: 'chart',
    targetSubTab: 'derivatives_macro',
  },
  {
    id: 8,
    titleTh: 'เสาหลัก 8: คัดกรองข่าว 4 ระดับ, จับข่าวลือ & กันมิจฉาชีพ',
    subtitleTh: 'Conflict Radar, ความแม่นยำแหล่งข่าว, Anti-Scam & GoPlusLabs Honeypot',
    domain: 'RISK',
    targetTab: 'invest',
    targetSubTab: 'safety_news',
  },
  {
    id: 9,
    titleTh: 'เสาหลัก 9: จิตวิทยาการลงทุน สมุดจดอคติ & Risk-of-Ruin',
    subtitleTh: 'Pre-Mortem, Kill-Criteria, ตัวจับอคติ FOMO/Revenge & Half-Kelly',
    domain: 'RISK',
    targetTab: 'lab',
    targetSubTab: 'paper',
  },
  {
    id: 10,
    titleTh: 'เสาหลัก 10: สถาปัตยกรรมบันทึกถาวร, ถาม-ตอบภาษาคน & ซิงก์',
    subtitleTh: 'Zero-Key Disk Persistence, JSON Export, Daily Ledger & Cloud Sync',
    domain: 'EVOLUTION',
    targetTab: 'chart',
    targetSubTab: 'backup_settings',
  },
];

const RAW_200_SPECS: Array<[number, string, string, MasterTargetTab?, string?]> = [
  // Pillar 1 (1-20): Data Integrity & Microstructure
  [1, 'แท่งเทียนราคาจริงรายชั่วโมง (H1) และรายวัน (D1) หลายสินทรัพย์', 'Multi-Asset Real OHLCV Feed', 'chart', 'chart_radar'],
  [2, 'ฐานข้อมูลประวัติศาสตร์ 26 ปี (2000–2026) สำหรับทดสอบข้ามยุค', '26-Year Broad Historical CSV Engine', 'lab', 'pro_stress'],
  [3, 'ระบบป้องกันการแอบดูอนาคต 100% (เข้าไม้แท่งถัดไปเท่านั้น)', 'Strict Zero-Lookahead Signal Shift', 'lab', 'evolution'],
  [4, 'บันทึกประวัติอินดิเคเตอร์รายวันลงดิสก์อัตโนมัติทุกวัน', 'Persistent Daily Indicator Snapshot Ledger', 'lab', 'scoreboard'],
  [5, 'กราฟประวัติอินดิเคเตอร์ย้อนหลัง 7 / 30 / 60 / 90 / 180 / 360 วัน', 'Multi-Horizon 7D-360D Interactive Chart', 'lab', 'scoreboard'],
  [6, 'โหมดข้อมูลย้อนหลังเกิน 360 วันแบบตารางรายปี (ไม่ใส่กราฟหนักเครื่อง)', '>360D Data-Only Multi-Year Table', 'lab', 'scoreboard'],
  [7, 'กราฟแท่งเทียนโต้ตอบพร้อมเส้น EMA 12 / EMA 34 และ Crosshair', 'Interactive OHLCV Candlestick & EMA Overlay', 'chart', 'chart_radar'],
  [8, 'สแกนกระแสเงินหมุนกลุ่มสินทรัพย์ 20 วัน (Sector Rotation)', '20-Day Cross-Asset Sector Rotation', 'chart', 'chart_radar'],
  [9, 'เรดาร์บีบอัดความผันผวนเตรียมระเบิดทิศทาง (Squeeze Radar)', 'Volatility Compression Squeeze Radar', 'chart', 'chart_radar'],
  [10, 'แจ้งเตือนโครงสร้างตลาดอัตโนมัติ (Smart Structure Alerts)', 'Automated Market Structure Alerts', 'chart', 'chart_radar'],
  [11, 'วัดแรงซื้อ-ขายบนสมุดคำสั่งจริง (Orderbook Imbalance Bid/Ask)', 'Live Orderbook Imbalance (OBI)', 'chart', 'derivatives_macro'],
  [12, 'วัดแรงเคาะซื้อขวา vs ทุบซ้ายสะสม (Taker CVD Pressure)', 'Cumulative Volume Delta (Taker CVD)', 'chart', 'derivatives_macro'],
  [13, 'ตรวจจับจุดกวาดล้างพอร์ต 50× / 25× / 10× (Liquidation Clusters)', 'Leverage Liquidation Magnet Zones', 'chart', 'derivatives_macro'],
  [14, 'จำแนกสภาวะตลาดอัตโนมัติ 4 โซน (Trend Bull/Bear, Sideways, Shock)', 'HMM + ADX/Hurst Market Regime Classifier', 'today'],
  [15, 'ตรวจจับสินทรัพย์ที่ขยับราคาผิดปกติในรอบ 24 ชม.', 'Abnormal Mover 24H Anomaly Detector', 'today'],
  [16, 'คำนวณราคาทองคำแท่งไทย 96.5% แบบเรียลไทม์จาก Spot & USD/THB', 'Thai Gold 96.5% Association Pricing', 'invest', 'dca_gold'],
  [17, 'แปลงค่าเงินบาทและติดตามผลกระทบอัตราแลกเปลี่ยนต่อพอร์ต', 'USD/THB Currency Impact Tracker', 'invest', 'wealth_plan'],
  [18, 'แยกแยะราคาปิดจริงและค่าธรรมเนียม/Slippage ทุกออเดอร์', 'Execution Price, Slippage & Fee Attribution', 'lab', 'scoreboard'],
  [19, 'สรุปประวัติผลตอบแทนรายวัน (Daily P&L Ledger) แยกรายสูตร', 'Per-Bot Daily P&L Return Table', 'lab', 'scoreboard'],
  [20, 'ตรวจความครบถ้วนของข้อมูลก่อนคำนวณ (ไม่สร้างตัวเลขหลอกเมื่อขาดข้อมูล)', 'No-Fabrication Missing Data Guard', 'invest', 'stocks'],

  // Pillar 2 (21-40): Advanced Self-Evolving AI Strategy Factory
  [21, 'โรงงานวิวัฒนาการกลยุทธ์พันธุกรรมหลายรุ่น (Genetic Algorithm)', 'Multi-Generation Genetic Strategy Factory', 'lab', 'evolution'],
  [22, 'คลังยีนกลยุทธ์ 6 ตระกูล (EMA, Donchian, RSI, BB, Supertrend, DualMom)', '6-Family Strategy DNA Gene Pool', 'lab', 'evolution'],
  [23, 'การผสมข้ามพันธุ์พารามิเตอร์ตัวเด่น (Uniform DNA Crossover)', 'Elite Parent DNA Crossover Operator', 'lab', 'evolution'],
  [24, 'การกลายพันธุ์พารามิเตอร์แบบสุ่มควบคุมขอบเขต (Bounded Mutation)', 'Bounded Parameter Mutation Engine', 'lab', 'evolution'],
  [25, 'แบ่งข้อมูล 3 ชั้นพร้อมช่องว่างกันรั่ว (Purged Embargo Train/Val/OOS)', 'Purged Embargo 3-Way Walk-Forward Split', 'lab', 'evolution'],
  [26, 'คัดเก็บสายพันธุ์แชมป์ไม่ให้หายระหว่างรุ่น (Elitism Preservation)', 'Multi-Gen Elitism Preservation', 'lab', 'evolution'],
  [27, 'บัญชีดำสุสานยีนพัง (ถอดลายนิ้วมือ DNA ที่เคยพังออกถาวร)', 'Permanent DNA Blacklist Graveyard', 'lab', 'evolution'],
  [28, 'ฟังก์ชันให้คะแนนหลายเป้าหมาย (กำไร OOS + Calmar − ย่อลึก − ฟิตหลอก)', 'Multi-Objective Risk-Adjusted Fitness', 'lab', 'evolution'],
  [29, 'ด่านคัดกรองอัตโนมัติเมื่อจำนวนไม้น้อยเกินไป (Anti-Lucky-Sample)', 'Minimum OOS Trade Count Gate', 'lab', 'evolution'],
  [30, 'ด่านคัดกรองสูตรที่พังเมื่อโดนค่าธรรมเนียมและ Slippage 2 เท่า', '2x Friction Survival Gate in Evolution', 'lab', 'evolution'],
  [31, 'จัดสรรน้ำหนักเงินทุนอัตโนมัติด้วย Thompson Sampling Bandit', 'Thompson Sampling Multi-Armed Bandit Allocator', 'lab', 'evolution'],
  [32, 'กราฟเส้นวิวัฒนาการเทียบ ซ้อม (Train) vs ของจริง (OOS) ทุกรุ่น', 'Generation Train vs OOS Fitness Curve', 'lab', 'evolution'],
  [33, 'หอเกียรติยศสายพันธุ์ที่รอดด่าน OOS พร้อมเงื่อนไขภาษาคน', 'Surviving Genome Hall of Fame', 'lab', 'evolution'],
  [34, 'โหมดทดลองปรับพารามิเตอร์ Walk-Forward อัตโนมัติ 24/7', 'Autonomous 24/7 Closed-Loop Walk-Forward', 'lab', 'memory'],
  [35, 'ระบบ Auto-Rollback ย้อนกลับใช้สูตรเดิมทันทีเมื่อผู้ท้าชิงแพ้ OOS', 'Automatic Safe Champion Rollback', 'lab', 'memory'],
  [36, 'สรุปบทเรียนภาษาคนอัตโนมัติหลังจบรอบทดลองทุกครั้ง', 'Automated Plain-Thai Post-Mortem Writer', 'lab', 'memory'],
  [37, 'หมุนเวียนสินทรัพย์ทดสอบอัตโนมัติ (BTC, ETH, SOL, GOLD, SPY, NVDA)', 'Auto-Rotating Multi-Asset Experiment Scheduler', 'lab', 'memory'],
  [38, 'เลือกยีนขนาดไม้แบบ Volatility Targeting และ Half-Kelly ในตัว', 'Evolved Position-Sizing Genes', 'lab', 'evolution'],
  [39, 'เทียบผลลัพธ์สายพันธุ์ที่ชนะกับ Buy & Hold บนช่วง OOS เดียวกัน', 'OOS Champion vs Buy & Hold Alpha Check', 'lab', 'evolution'],
  [40, 'บันทึกประวัติการวิวัฒนาการและยีนที่ผ่าน-ตกถาวรบนดิสก์', 'Persistent Disk Evolution History', 'lab', 'evolution'],

  // Pillar 3 (41-60): Trading Engines, 50 Indicators & 10 Bot Squads
  [41, 'ตารางความจริงอินดิเคเตอร์เดี่ยวครบ 50 สูตร ทั้งฝั่งกำไรและขาดทุน', 'Balanced 50-Indicator Scoreboard (Winners & Losers)', 'lab', 'scoreboard'],
  [42, 'เทียบ 5 กลุ่มอินดิเคเตอร์หลัก (TV ดัง, Classic, Quant/SMC, Volume, ซิ่ง)', '5 Indicator Family Group Comparator', 'lab', 'scoreboard'],
  [43, 'สลับมุมมองเทรดระยะสั้น (H1) และระยะยาว (D1) ได้ทันที', 'Dual Timeframe H1 vs D1 Mode Switcher', 'lab', 'scoreboard'],
  [44, 'แถบเทียบ Top 3 กำไรสูงสุด vs 3 ขาดทุนหนักสุดแบบตรงไปตรงมา', 'Side-by-Side Top 3 Winners vs Worst 3 Losers', 'lab', 'scoreboard'],
  [45, 'กรองดูเฉพาะฝั่งกำไร เฉพาะฝั่งขาดทุน หรือเรียงตามย่อลึกสุด/แพ้ค่าฟี', 'Winners/Losers & Fee-Burn Honest Filter', 'lab', 'scoreboard'],
  [46, 'ทีมรวมบอท 10 กลุ่มเปรียบเทียบ "ปล่อยทิ้งไว้" vs "คัดตัวเด่นอัตโนมัติ"', '10 Bot Squads: Fixed vs Adaptive Top-Pickers', 'lab', 'squads'],
  [47, 'โหมดรวมพลัง Vote (เสียงข้างมาก) เทียบโหมด Split (แบ่งเงินแยกไม้)', 'Squad Ensemble Vote vs Split Mode Comparison', 'lab', 'squads'],
  [48, 'เทียบทีมบอททุกกลุ่มกับเกณฑ์ซื้อถือ (Buy & Hold) และลิงสุ่ม (Monkey Random)', 'Squad Benchmark vs Buy & Hold & Random Monkey', 'lab', 'squads'],
  [49, 'เส้นผลตอบแทน Smart Sizing ปรับขนาดไม้ตามความผันผวนเทียบพอร์ตปกติ', 'Normal Equity vs Smart Volatility Sizing Curve', 'lab', 'scoreboard'],
  [50, 'ตารางประวัติออกไม้จริงล่าสุดพร้อมราคาเข้า-ออกและเหตุผลสัญญาณ', 'Real Executed Trade Log with Signal Reasons', 'lab', 'scoreboard'],
  [51, 'คำแนะนำสัดส่วนไม้และจุดตัดขาดทุน (Stop-Loss) ล่าสุดรายอินดิเคเตอร์', 'Live Recommended Allocation & Stop-Loss Price', 'lab', 'scoreboard'],
  [52, 'พอร์ตจำลองอัตโนมัติ 24/7 ไม่ต้องใส่ API Key (Zero-Key Paper Desk)', 'Zero-Key 24/7 Autonomous Paper Trading Desk', 'lab', 'paper'],
  [53, 'เลือกกลยุทธ์พอร์ตจำลอง 3 สไตล์ (Balanced, Breakout, Defensive)', '3-Mode Autonomous Paper Strategy Selector', 'lab', 'paper'],
  [54, 'ด่านคัดกรองก่อนส่งคำสั่ง (Pre-Trade Risk Gate) กันสั่งไม้ใหญ่เกินเพดาน', 'Pre-Trade Risk Gate & Oversized Order Blocker', 'lab', 'paper'],
  [55, 'ปุ่ม Kill-Switch ฉุกเฉิน 2 จังหวะ ปิดโพซิชันและล็อกการออกไม้ทันที', '2-Step Emergency Kill-Switch Protection', 'lab', 'paper'],
  [56, 'ระบบตรวจยอดคงเหลือพอร์ตอัตโนมัติ (Position Reconciliation)', 'Portfolio Balance & Position Reconciler', 'lab', 'paper'],
  [57, 'จุดตัดขาดทุนและทำกำไรอัตโนมัติ (Automated SL/TP Trigger)', 'Automated Stop-Loss & Take-Profit Execution', 'lab', 'paper'],
  [58, 'จำกัดอัตราการส่งคำสั่งต่อนาทีป้องกันบอทรัวคำสั่งผิดพลาด', 'Order Rate-Limit & Concentration Cap', 'lab', 'paper'],
  [59, 'สมุดบันทึกการตรวจสอบคำสั่งย้อนหลังแก้ไขไม่ได้ (Immutable Audit Trail)', 'Immutable Execution Audit Log', 'lab', 'paper'],
  [60, 'ปุ่มรีเซ็ตพอร์ตจำลองกลับเป็นเงินต้น $100,000 เพื่อเริ่มรอบทดสอบใหม่', 'One-Click Paper Portfolio Reset', 'lab', 'paper'],

  // Pillar 4 (61-80): Statistical Validation & 26Y Crisis Stress Lab
  [61, 'ทดสอบความทนทานข้ามวิกฤตประวัติศาสตร์ 26 ปี (Dot-Com, 2008, COVID, 2022)', '26-Year Multi-Regime Crisis Stress Test', 'lab', 'pro_stress'],
  [62, 'จำลอง Monte Carlo 1,000 เส้นทางเพื่อหาขอบเขตความซวยระดับ P95', '1,000-Run Monte Carlo Bootstrap Simulation', 'lab', 'pro_stress'],
  [63, 'ทดสอบ Permutation Test หาค่า p-value แยกฝีมือจริงออกจากดวง', 'Statistical Permutation p-value Significance', 'lab', 'pro_stress'],
  [64, 'ดัชนีวัดโอกาสสูตรอดีตฟิตหลอก (CPCV Probability of Backtest Overfitting)', 'CPCV Probability of Backtest Overfitting (PBO)', 'chart', 'backup_settings'],
  [65, 'ค่า Deflated Sharpe Ratio (DSR) หักลดทอนจำนวนสูตรที่ลองสุ่มไปแล้ว', 'Deflated Sharpe Ratio Multiple-Testing Guard', 'chart', 'backup_settings'],
  [66, 'ทดสอบแรงเสียดทานจริง: ปรับ Slippage, Funding Rate และภาษี/FX Drag', 'Interactive Slippage, Funding & FX/Tax Drag Simulator', 'lab', 'pro_stress'],
  [67, 'สนามประลองตัวต่อตัว (Arena): เงินก้อน vs DCA vs บอทแชมป์ vs Turtle', 'Head-to-Head Arena (Lump-Sum vs DCA vs Bots)', 'lab', 'pro_stress'],
  [68, 'กราฟ Underwater Drawdown แสดงความลึกและระยะเวลาตอนติดดอย', 'Underwater Drawdown Depth Visualizer', 'lab', 'memory'],
  [69, 'เมทริกซ์ความสัมพันธ์สินทรัพย์ (Correlation Matrix) จับกับดักกระจายความเสี่ยงปลอม', 'Cross-Asset Correlation Matrix & Hedge Finder', 'lab', 'pro_stress'],
  [70, 'คำนวณน้ำหนักกระจายความเสี่ยงระดับสถาบัน (Ledoit-Wolf HRP)', 'Ledoit-Wolf Hierarchical Risk Parity (HRP)', 'chart', 'backup_settings'],
  [71, 'ตรวจความเสี่ยงอคติผู้รอดชีวิต (Survivorship & Delisting Stress)', 'Survivorship Bias & Crash Scenario Audit', 'lab', 'pro_stress'],
  [72, 'เตือนตัวอย่างน้อยอัตโนมัติเมื่อจำนวนไม้ต่ำกว่า 30 ไม้', 'Low-Sample (<30 Trades) Statistical Warning', 'lab', 'scoreboard'],
  [73, 'คำนวณ Calmar Ratio และ Profit Factor เทียบผลตอบแทนต่อความเจ็บปวด', 'Calmar Ratio & Profit Factor Analytics', 'lab', 'scoreboard'],
  [74, 'วัดผลต่างระหว่างช่วงซ้อม (IS) กับช่วงทดสอบจริง (OOS) ทุกการทดลอง', 'IS vs OOS Degradation Percentage Tracker', 'lab', 'memory'],
  [75, 'ระบบจัดอันดับความน่าเชื่อถือของทีมบอทจากความเสถียรและค่าฟี 2×', 'Squad Reliability & 2x Stress Grading', 'lab', 'squads'],
  [76, 'ทดสอบความทนทานกลยุทธ์ต่อตลาดหมีรุนแรง -28% ถึง -50%', 'Severe Bear Drawdown Stress Case', 'invest', 'dca_gold'],
  [77, 'แสดงช่วงความเชื่อมั่นผลตอบแทน P5 / P50 / P95 จาก Monte Carlo', 'Monte Carlo P5 / P50 / P95 Confidence Cone', 'lab', 'pro_stress'],
  [78, 'เปรียบเทียบผลตอบแทนรายปีกับ Buy & Hold ย้อนหลังครบทุกปี', 'Year-by-Year Strategy vs Buy & Hold Audit', 'lab', 'scoreboard'],
  [79, 'คำนวณอัตราส่วนผลตอบแทนต่อความเสี่ยงต่อไม้ (Expectancy in R)', 'Expected Value (R-Multiple Expectancy)', 'invest', 'wealth_plan'],
  [80, 'ตัวประเมินโอกาสพอร์ตหด 50% (Exact Risk-of-Ruin Engine)', 'Exact Risk-of-Ruin Probability Calculator', 'invest', 'wealth_plan'],

  // Pillar 5 (81-100): Fundamental Analysis & 6 Legendary Gurus
  [81, 'เลนส์ Warren Buffett: ตรวจความได้เปรียบเชิงแข่งขัน (Moat) และกระแสเงินสด', 'Warren Buffett Quality & Moat Lens', 'invest', 'gurus'],
  [82, 'เลนส์ Benjamin Graham: ตรวจส่วนเผื่อความปลอดภัย (Margin of Safety)', 'Benjamin Graham Value & Margin of Safety Lens', 'invest', 'gurus'],
  [83, 'เลนส์ Peter Lynch: วิเคราะห์ PEG Ratio เทียบราคาหุ้นกับอัตราเติบโต', 'Peter Lynch GARP & PEG Ratio Lens', 'invest', 'gurus'],
  [84, 'เลนส์ Ray Dalio: จัดสมดุลสินทรัพย์รับทุกสภาวะเศรษฐกิจและเงินเฟ้อ', 'Ray Dalio All-Weather Macro Balance Lens', 'invest', 'gurus'],
  [85, 'เลนส์ Howard Marks: จับวัฏจักรความกลัว-ความโลภและโอกาสสวนกระแส', 'Howard Marks Market Cycle & Contrarian Lens', 'invest', 'gurus'],
  [86, 'เลนส์ Turtle Traders (Richard Dennis): คำนวณขนาดไม้ด้วย 2×ATR', 'Turtle Traders ATR Unit Position Sizing', 'invest', 'gurus'],
  [87, 'บทสรุปหุ้นรายตัวภาษาคนครบ 4 ข้อ (เกิดอะไร, Bull, Bear, ถูกหรือแพง)', 'Plain-Thai 4-Part Stock Narrative Briefs', 'invest', 'stocks'],
  [88, 'บังคับแสดงมุมมองความเสี่ยงและจุดขาดทุน (Mandatory Bear Case) ทุกตัว', 'Mandatory Bear Case & Downside Disclosure', 'invest', 'stocks'],
  [89, 'เรียงลำดับหุ้นจากตัวที่ร่วงหนักสุด 1 ปีก่อน เพื่อไม่ให้เห็นแต่หุ้นเขียว', 'Worst-1Y-First Honest Stock Screener', 'invest', 'stocks'],
  [90, 'แถบตำแหน่งราคาเทียบจุดต่ำสุด-สูงสุดรอบ 52 สัปดาห์ (52W Range Bar)', '52-Week High/Low Range Position Visualizer', 'invest', 'stocks'],
  [91, 'เปรียบเทียบเป้าราคานักวิเคราะห์ Wall Street (ต่ำสุด / เฉลี่ย / สูงสุด)', 'Wall Street Consensus Target Range', 'invest', 'stocks'],
  [92, 'จำลองออม DCA ย้อนหลัง 1 ปีจริงบนหุ้นรายตัวเทียบซื้อก้อนเดียว', 'Real 1-Year Stock DCA vs Lump-Sum Sim', 'invest', 'stocks'],
  [93, 'ดึงเอกสารยื่นทางการ ก.ล.ต. สหรัฐฯ (SEC EDGAR 10-K, 10-Q, Form 4)', 'SEC EDGAR Official Filings & Form 4 Tracker', 'invest', 'stocks'],
  [94, 'นับจำนวนธุรกรรมผู้บริหารซื้อขายหุ้น (SEC Form 4 Insider Count)', 'Insider SEC Form 4 Activity Counter', 'today'],
  [95, 'เปรียบเทียบ 6 พอร์ตระดับตำนานพร้อมข้อดี-ข้อเสียและวิธีแก้จุดอ่อน', '6 Classic Legendary Model Portfolios', 'invest', 'gurus'],
  [96, 'คัดกรองหุ้นตามระดับความเสี่ยง (สูง / ปานกลาง / ต่ำ) และกลุ่มอุตสาหกรรม', 'Risk-Tier & Sector Stock Filter', 'invest', 'stocks'],
  [97, 'คำนวณมูลค่าเหมาะสมด้วยวิธีคิดลดกระแสเงินสด (DCF Intrinsic Value)', 'DCF Intrinsic Valuation & Margin of Safety', 'invest', 'wealth_plan'],
  [98, 'แสดงผลตอบแทนจริงหลายช่วงเวลา (1M / 3M / 6M / 1Y) ของหุ้นรายตัว', 'Multi-Period Real Stock Return Strip', 'invest', 'stocks'],
  [99, 'แยกแยะหุ้นที่ราคาอยู่เหนือหรือใต้เส้นค่าเฉลี่ย 200 วัน (SMA 200)', '200-Day Moving Average Structural Check', 'invest', 'stocks'],
  [100, 'ระบบเทียบงบจริง Tier 1 กับข่าวลือโซเชียลเพื่อกันหลงดอยหุ้นปั่น', 'Fundamental vs Social Hype Reality Check', 'today'],

  // Pillar 6 (101-120): Long-Term Wealth, Core-Satellite, Rebalance & Thai Tax/FIRE
  [101, 'สถาปัตยกรรมพอร์ต Core-Satellite แยกเงินลงทุนระยะยาวกับเงินเทรดชัดเจน', 'Core-Satellite Capital Allocation Architect', 'invest', 'wealth_plan'],
  [102, 'เครื่องคำนวณ Auto-Rebalance ตรวจสัดส่วนเพี้ยนตามเกณฑ์ ±5%', 'Threshold-Based Auto-Rebalance Drift Engine', 'invest', 'wealth_plan'],
  [103, 'คำนวณยอดซื้อเพิ่ม/ขายลดเป็นเงินบาทจริงเมื่อใส่เงินออมใหม่เข้าพอร์ต', 'Cash-Flow Aware Buy/Sell THB Rebalancer', 'invest', 'wealth_plan'],
  [104, 'สูตรพอร์ตสำเร็จรูป 4 สไตล์ (ไทย 80/20, All-Weather, Barbell, 60/40)', '4 Ready-to-Use Global & Thai Wealth Presets', 'invest', 'wealth_plan'],
  [105, 'คำนวณภาษีเงินได้บุคคลธรรมดาไทยแบบขั้นบันไดจริง (0%–35%)', 'Thai Revenue Progressive Tax Bracket Engine', 'invest', 'wealth_plan'],
  [106, 'คำนวณสิทธิลดหย่อนภาษี RMF และ ThaiESG พร้อมนำเงินคืนภาษีทบต้นต่อ', 'Thai RMF & ThaiESG Tax-Savings Reinvestment', 'invest', 'wealth_plan'],
  [107, 'จำลองแผนอิสรภาพทางการเงิน (FIRE) ระยะยาว 1–40 ปี ปรับหักเงินเฟ้อจริง', 'Inflation-Adjusted 40-Year FIRE Simulator', 'invest', 'wealth_plan'],
  [108, 'คำนวณอัตราถอนเงินปลอดภัยหลังเกษียณ (Safe Withdrawal Rate 3.5%–4%)', 'Safe Withdrawal Rate (SWR) Passive Income Engine', 'invest', 'wealth_plan'],
  [109, 'ทดสอบความเสี่ยงลำดับผลตอบแทน (Sequence-of-Returns Crisis Shock)', 'Sequence-of-Returns Bear Market Stress Curve', 'invest', 'wealth_plan'],
  [110, 'จำลองกระแสเงินสดปันผลทบต้น (Dividend Snowball & DRIP) รายปี', 'Annual Real Dividend Snowball Estimator', 'invest', 'wealth_plan'],
  [111, 'กราฟเปรียบเทียบมูลค่าพอร์ตตัวเลข (Nominal) vs อำนาจซื้อจริงหลังเงินเฟ้อ', 'Nominal vs Real Purchasing Power SVG Chart', 'invest', 'wealth_plan'],
  [112, 'คำนวณออม DCA รายเดือนพร้อมกรณีตลาดหมีตกหนัก -28%', 'Monthly DCA Calculator with -28% Bear Case', 'invest', 'dca_gold'],
  [113, 'เทียบ Smart DCA (เพิ่มไม้ตอนตลาดกลัว) กับ Fixed DCA และเงินก้อน', 'Smart Fear-Weighted DCA vs Fixed DCA', 'invest', 'gurus'],
  [114, 'กระดานพันธบัตรรัฐบาลและที่พักเงินความเสี่ยงต่ำพร้อมดอกเบี้ยต่อแสน', 'Government Bonds & Safe Yield Board', 'invest', 'dca_gold'],
  [115, 'เครื่องคิดเลขทองคำไทย 96.5% ปรับราคา Spot และค่าเงินบาทได้เอง', 'Interactive Thai Gold 96.5% Calculator', 'invest', 'dca_gold'],
  [116, 'คำนวณเป้าหมายเงินเก็บเกษียณและบอกปีที่ถึงเป้า FIRE อัตโนมัติ', 'Automated FIRE Milestone Year Estimator', 'invest', 'wealth_plan'],
  [117, 'แนะนำสัดส่วนกันชนค่าเงินบาทเมื่อถือหุ้นและ ETF ต่างประเทศ', 'THB/USD Foreign Currency Cushion Guidance', 'invest', 'wealth_plan'],
  [118, 'เชื่อมผลลัพธ์ Half-Kelly และ Quarter-Kelly เข้ากับงบความเสี่ยงฝั่งเทรด', 'Kelly / Half-Kelly / Quarter-Kelly Risk Sizer', 'invest', 'wealth_plan'],
  [119, 'ประเมินช่วงแพ้ติดกันสูงสุดที่คาดว่าจะเจอใน 100 ไม้ (95% Confidence)', 'Expected Max Losing Streak Estimator', 'invest', 'wealth_plan'],
  [120, 'แจ้งเตือนทันทีเมื่อแผนการเทรดมีค่าคาดหวังติดลบหรือเสี่ยงเกิน Half-Kelly', 'Negative Expectancy & Over-Betting Guard', 'invest', 'wealth_plan'],

  // Pillar 7 (121-140): Macro, Derivatives & Cause-Effect Intelligence
  [121, 'หนังสือพิมพ์ตัดสินใจประจำวัน อ่านจบใน 10 วินาทีพร้อมข้อดี-ข้อเสีย', '10-Second Daily Decision Newspaper Brief', 'today'],
  [122, 'วิเคราะห์สาเหตุ-ผลกระทบรายสินทรัพย์ (เกิดอะไร / เพราะอะไร / กระทบบอท)', 'Per-Asset Cause-and-Effect Attribution Engine', 'today'],
  [123, 'ตัวชี้วัด "ช้อนหรือรอ" (Dip-or-Wait Score 0–100) รายสินทรัพย์', 'Dip-or-Wait Opportunity & Trap Scorer', 'today'],
  [124, 'ติดตามสภาพคล่องสุทธิธนาคารกลางสหรัฐฯ (Fed Net Liquidity & 4W Delta)', 'Fed Net Liquidity (BS − TGA − RRP) Monitor', 'chart', 'derivatives_macro'],
  [125, 'ตรวจความเครียดตลาดหุ้นกู้เสี่ยงสูง (High-Yield Credit OAS)', 'High-Yield Credit Spread Stress Gauge', 'chart', 'derivatives_macro'],
  [126, 'ตรวจเส้นอัตราผลตอบแทนพันธบัตร (Yield Curve 10Y-2Y & 10Y-3M)', 'US Treasury Yield Curve Recession Monitor', 'chart', 'derivatives_macro'],
  [127, 'ติดตามดอกเบี้ยที่แท้จริง (Real Yield 10Y) และปริมาณเงิน US M2 YoY', '10Y Real Yield & US M2 Money Supply Tracker', 'chart', 'derivatives_macro'],
  [128, 'กระดานความน่าจะเป็นเหตุการณ์โลกด้วยเงินจริง (Polymarket Odds)', 'Live Polymarket Prediction Market Odds', 'chart', 'derivatives_macro'],
  [129, 'เกราะเตือนปฏิทินเหตุการณ์ผันผวนสูง (CPI, FOMC, NFP, กนง.)', 'Macro Catalyst Volatility Blackout Guard', 'today'],
  [130, 'ระบุเวลาพักบอทล่วงหน้าเป็นนาทีก่อนประกาศตัวเลขเศรษฐกิจใหญ่', 'Pre-Event Bot Blackout Countdown Rules', 'today'],
  [131, 'ติดตามต้นทุนดอกเบี้ยฟิวเจอร์สคริปโต (BTC Funding Rate ต่อปี)', 'Perpetual Futures Annualised Funding Rate', 'today'],
  [132, 'ตรวจโครงสร้างออปชัน Options ATM IV Surface (BTC / ETH) & Skew', 'Options Implied Volatility & 25D Skew Monitor', 'today'],
  [133, 'ตรวจสภาวะ Gamma Exposure (GEX Regime) ของผู้ดูแลสภาพคล่อง', 'Dealer Gamma Exposure (GEX) Regime Read', 'today'],
  [134, 'เรดาร์สถานะกองทุนเก็งกำไรสุดโต่ง (CFTC COT 3-Year Percentile)', 'CFTC Commitment of Traders Crowded Radar', 'today'],
  [135, 'ดัชนีความกลัวและความโลภ (Fear & Greed Index) แปลเป็นแผนปฏิบัติ', 'Actionable Fear & Greed Contrarian Signal', 'today'],
  [136, 'ติดตามดัชนีความผันผวน VIX และเปอร์เซ็นไทล์เทียบประวัติศาสตร์', 'VIX Volatility Percentile Regime Guard', 'today'],
  [137, 'แสดงระดับราคา Spot เทียบโซนล้างพอร์ตฝั่ง Long และ Short ชัดเจน', 'Spot-to-Liquidation Distance Risk Map', 'chart', 'derivatives_macro'],
  [138, 'สรุปทิศทางความเอนเอียงสมุดคำสั่ง (Bid/Ask Dominant) และสเปรดจริง', 'Live Spread & Orderbook Bias Indicator', 'chart', 'derivatives_macro'],
  [139, 'เทียบแรงซื้อ-ขายจริงเป็นล้านดอลลาร์ (Taker Buy vs Sell Volume)', 'Taker Buy/Sell Aggression Dollar Flow', 'chart', 'derivatives_macro'],
  [140, 'สลับดูสาเหตุ-ผลกระทบได้ครบ 10+ สินทรัพย์หลักในคลิกเดียว', 'Multi-Asset Cause-Effect Quick Switcher', 'today'],

  // Pillar 8 (141-160): News Verification, Sentiment & Anti-Scam
  [141, 'คัดกรองข่าว 4 ระดับความน่าเชื่อถือ (SEC ทางการ → ข่าวหลัก → วิเคราะห์ → ลือ)', '4-Tier News Credibility Classifier', 'invest', 'safety_news'],
  [142, 'เรดาร์เสียงแตก (Conflict Radar): เทียบงบจริง Tier 1–2 ปะทะข่าวลือ Tier 3–4', 'Official Evidence vs Social Rumor Conflict Radar', 'today'],
  [143, 'ตารางให้คะแนนความแม่นยำแหล่งข่าวและคนดัง (Source Accuracy Leaderboard)', 'News & Influencer 1-Day Accuracy Leaderboard', 'today'],
  [144, 'ระบุจำนวนข่าวและอัตราแม่นยำย้อนหลังเพื่อแยกข่าวจริงจากข่าวปั่น', 'Historical Claim Grading & Clickbait Filter', 'today'],
  [145, 'ตรวจเช็กข่าวลือเฉพาะรายสินทรัพย์ก่อนตัดสินใจช้อนซื้อ', 'Per-Asset Rumor Verification Check', 'today'],
  [146, 'เครื่องมือจับมิจฉาชีพและแชร์ลูกโซ่จากข้อความชักชวนลงทุน (Anti-Scam)', 'Pig-Butchering & Ponzi Text Scam Detector', 'invest', 'safety_news'],
  [147, 'ตรวจจับโดเมนปลอมเลียนแบบกระดานเทรดดัง (Lookalike Domain Scanner)', 'Phishing & Lookalike Domain Detector', 'invest', 'safety_news'],
  [148, 'ให้คะแนนความเสี่ยงมิจฉาชีพ 0–100 พร้อมคำเตือนภาษาคนชัดเจน', '0-100 Scam Risk Scoring & Plain-Thai Verdict', 'invest', 'safety_news'],
  [149, 'เชื่อม GoPlusLabs จริงตรวจเหรียญคริปโตปลอม (Smart Contract Honeypot)', 'Live GoPlusLabs EVM Honeypot Auditor', 'invest', 'safety_news'],
  [150, 'รองรับตรวจ Contract 5 เครือข่ายหลัก (Ethereum, BNB, Polygon, Arbitrum, Base)', '5-Chain EVM Token Security Scanner', 'invest', 'safety_news'],
  [151, 'ตรวจภาษีซื้อ-ขายเหรียญแฝง (Buy/Sell Tax) และสิทธิ์เสกเหรียญเพิ่ม', 'Hidden Token Tax & Mintability Audit', 'invest', 'safety_news'],
  [152, 'ดึงสัญญาณเตือนถ้าเหรียญห้ามขายหมดพอร์ต (Cannot Sell All Flag)', 'Cannot-Sell-All Trap Detector', 'invest', 'safety_news'],
  [153, 'กรองดูเฉพาะข่าวระดับ 1 (เอกสารทางการ SEC) เพื่อตัดเสียงรบกวน', 'Tier-1 Official Filing News Filter', 'invest', 'safety_news'],
  [154, 'แสดงคะแนนความน่าเชื่อถือเป็นเปอร์เซ็นต์และลิงก์อ่านต้นฉบับปลอดภัย', 'Credibility Score & Safe External Source Links', 'invest', 'safety_news'],
  [155, 'ตรวจจับอารมณ์ข่าวเชิงบวก-ลบผูกกับสินทรัพย์ที่เกี่ยวข้อง', 'Asset-Tagged News Sentiment Mapper', 'invest', 'safety_news'],
  [156, 'ป้องกันการรันสคริปต์อันตรายจากลิงก์และข้อความข่าวภายนอก', 'Strict Safe-Rendering & URL Scheme Validation', 'invest', 'safety_news'],
  [157, 'ตรวจสอบจำนวนผู้ถือเหรียญจริงเพื่อกรองเหรียญเจ้ามือคุม 100%', 'On-Chain Holder Count Concentration Check', 'invest', 'safety_news'],
  [158, 'สกัด EVM Address อัตโนมัติจากข้อความชักชวนลงทุนที่น่าสงสัย', 'Automated EVM Address Extraction from Scams', 'invest', 'safety_news'],
  [159, 'คำเตือนความโปร่งใสว่าการวิเคราะห์เชิงสถิติไม่การันตีผลกำไร', 'Honest Non-Advisory Financial Risk Disclaimer', 'today'],
  [160, 'เช็กสถานะโอเพนซอร์สของสัญญาอัจฉริยะ (Verified Open Source Check)', 'Smart Contract Open-Source Verification', 'invest', 'safety_news'],

  // Pillar 9 (161-180): Behavioral Finance & Decision Journal
  [161, 'สมุดบันทึกการตัดสินใจก่อนเข้าเทรด (Decision Journal บันทึกลงดิสก์)', 'Persistent Pre-Trade Decision Journal', 'lab', 'paper'],
  [162, 'บังคับเขียน Pre-Mortem (ถ้าไม้ผิดทางจะพังเพราะอะไร) ก่อนกดซื้อ', 'Mandatory Pre-Mortem Failure Analysis', 'lab', 'paper'],
  [163, 'บังคับกำหนดจุดยอมแพ้ล่วงหน้า (Kill-Criteria) ก่อนเปิดออเดอร์', 'Pre-Committed Kill-Criteria Exit Plan', 'lab', 'paper'],
  [164, 'บันทึกสภาวะอารมณ์ขณะตัดสินใจ (CALM, FOMO, FEAR, REVENGE)', 'Emotional State Tagging Engine', 'lab', 'paper'],
  [165, 'ให้คะแนนความมั่นใจ 1–10 เพื่อตรวจ Calibration ความมั่นใจเกินจริง', 'Confidence Calibration Score Tracker', 'lab', 'paper'],
  [166, 'ตรวจจับพฤติกรรมเทรดตามอารมณ์ FOMO อัตโนมัติจากประวัติจริง', 'Automated FOMO Trading Bias Detector', 'lab', 'paper'],
  [167, 'ตรวจจับพฤติกรรมเทรดเอาคืนหลังขาดทุน (Revenge Trading Alert)', 'Revenge Trading Behavioral Alert', 'lab', 'paper'],
  [168, 'แยกแยะ "ชนะเพราะทำตามแผน" ออกจาก "ชนะเพราะฟลุ๊ค (Lucky Win)"', 'Process vs Outcome (Followed Plan vs Lucky Win)', 'lab', 'paper'],
  [169, 'สรุปอัตราการละเมิดแผน (Broke Plan Rate) และผลกระทบต่อเงินจริง', 'Plan-Breaking P&L Cost Analyzer', 'lab', 'paper'],
  [170, 'ตรวจจับการพยายามแหกกฎความเสี่ยง (Risk-Gate Breach Frequency)', 'Risk-Gate Violation Habit Monitor', 'lab', 'paper'],
  [171, 'ตรวจจับอาการเทรดถี่เกินจำเป็น (Overtrading Warning)', 'Overtrading Frequency Detector', 'lab', 'paper'],
  [172, 'แสดงสรุปคะแนนวินัยส่วนบุคคลและจุดอ่อนทางอารมณ์ที่ต้องแก้ก่อน', 'Personal Trading Discipline Scorecard', 'lab', 'paper'],
  [173, 'บันทึกทบทวนหลังปิดไม้ (Post-Trade Review Note) เก็บเป็นบทเรียนถาวร', 'Post-Trade Outcome & Lesson Updater', 'lab', 'paper'],
  [174, 'แสดงข้อดีและข้อเสียของตลาดวันนี้อยู่เคียงข้างกันลดอคติเข้าข้างตัวเอง', 'Balanced Daily Pros vs Cons Debiasing', 'today'],
  [175, 'บังคับแสดงกลุ่มสูตรที่ขาดทุนหนักควบคู่กับสูตรที่ได้กำไรเสมอ', 'Anti-Survivorship Loss Visibility Rule', 'lab', 'scoreboard'],
  [176, 'เตือนความเสี่ยงเมื่ออารมณ์ตลาดสุดโต่งทั้งกลัวจัดและโลภจัด', 'Sentiment Extremes Emotional Guardrail', 'today'],
  [177, 'ล็อกการส่งคำสั่งเทรดทันทีเมื่อเปิด Kill-Switch ป้องกันกดรัวตอนหัวร้อน', 'Tilt-Prevention Hard Execution Lock', 'lab', 'paper'],
  [178, 'เปรียบเทียบวินัย DCA กับการพยายามจับจังหวะตลาดให้เห็นด้วยตัวเลขจริง', 'Behavioral Timing Cost vs Disciplined DCA', 'lab', 'pro_stress'],
  [179, 'บันทึกเหตุผลทุกครั้งที่ระบบปฏิเสธคำสั่งเพื่อให้เรียนรู้ขอบเขตความเสี่ยง', 'Risk-Rejection Educational Feedback', 'lab', 'paper'],
  [180, 'จัดระเบียบหน้าจอ 4 แท็บลดอาการล้าจากการตัดสินใจ (Decision Fatigue)', '4-Tab Anti-Clutter Cognitive Load Architecture', 'today'],

  // Pillar 10 (181-200): System Architecture, Persistence & All-in-One Hub
  [181, 'สถาปัตยกรรม 4 แท็บหลักชัดเจน (วันนี้, ทดลอง, ลงทุน, กราฟ & ตั้งค่า)', 'Clean 4-Tab Task-Oriented Workspace', 'today'],
  [182, 'ทำงานได้ทันทีแบบ Zero-Key ไม่ต้องสมัครหรือกรอก API Key ใดๆ', '100% Zero-Key Instant-Run Architecture', 'today'],
  [183, 'ผู้ช่วยถาม-ตอบข้อมูลตลาดภาษาคนดึงตัวเลขจริงจากระบบโดยตรง', 'Zero-Key Plain-Thai Quant Q&A Assistant', 'today'],
  [184, 'บันทึกสมุดทดลองและสุสานสูตรพังลงดิสก์ถาวรไม่หายเมื่อรีเฟรช', 'Persistent Disk Experiment Memory Storage', 'lab', 'memory'],
  [185, 'ส่งออกข้อมูลการทดลองและพอร์ตทั้งหมดเป็นไฟล์ JSON ได้ในคลิกเดียว', 'One-Click Full JSON Data Export Backup', 'chart', 'backup_settings'],
  [186, 'ระบบซิงก์ข้ามเครื่องผ่าน Google Cloud Sync แบบเลือกเปิด-ปิดเองได้', 'Optional Google Firebase Cloud Sync', 'chart', 'backup_settings'],
  [187, 'รองรับทั้งโหมดมืด (Dark) และโหมดสว่าง (Light) สมบูรณ์ทุกหน้าจอ', 'Full Dual-Theme Dark & Light Mode Parity', 'chart', 'backup_settings'],
  [188, 'รองรับการใช้งานบนมือถือ (390px) พร้อมแถบนำทางล่างและไม่ล้นจอ', 'Mobile-Responsive Layout & Bottom Nav', 'today'],
  [189, 'ลิ้นชักโหมดผู้เชี่ยวชาญพับเก็บได้ (Progressive Disclosure) ไม่รกตา', 'Collapsible Institutional Quant Drawer', 'chart', 'backup_settings'],
  [190, 'เก็บรักษาหน้าเก่ารุ่นสำรอง (Legacy v1) ไว้ให้เปิดเปรียบเทียบได้ตลอด', 'Preserved Legacy v1 Reference Archive', 'chart', 'backup_settings'],
  [191, 'รีเฟรชสถานะพอร์ตจำลองและรอบทดลองอัตโนมัติทุก 30 วินาที', '30-Second Background State Sync Loop', 'lab', 'paper'],
  [192, 'จัดตัวเลขแบบ Tabular Numerals ตรงหลักทุกตารางอ่านเปรียบเทียบง่าย', 'Strict Monospace Tabular Financial Numerals', 'lab', 'scoreboard'],
  [193, 'ตรวจสอบความถูกต้องของอินพุตฝั่งเซิร์ฟเวอร์ทุกเส้นทาง API', 'Server-Side Input & Regex Validation', 'chart', 'backup_settings'],
  [194, 'จำกัดขอบเขตการเข้าถึงไฟล์ระบบป้องกัน Path Traversal ทุก Route', 'Strict Base-Directory File Path Confinement', 'chart', 'backup_settings'],
  [195, 'ป้องกัน SSRF และอนุญาตเฉพาะโฮสต์ปลอดภัยเมื่อตรวจสอบเหรียญภายนอก', 'Outbound Host Allowlist & SSRF Protection', 'invest', 'safety_news'],
  [196, 'ชุดทดสอบอัตโนมัติ (Unit Tests) ยืนยันความแม่นยำคณิตศาสตร์ทุกโมดูล', 'Automated Deterministic Quant Unit Test Suite', 'lab', 'evolution'],
  [197, 'แจ้งเตือนสถานะการทำงานแบบ Toast ที่ไม่ขวางหน้าจอและปิดเองได้', 'Non-Blocking Action Status Notifications', 'today'],
  [198, 'โครงสร้าง API แยกโมดูลชัดเจนพร้อมต่อยอดเชื่อมต่อโบรกเกอร์จริงในอนาคต', 'Modular REST API Ready for Broker Expansion', 'chart', 'backup_settings'],
  [199, 'ศูนย์รวมแผนผังความสามารถครบทั้ง 200 ข้อพร้อมค้นหาและกรองตามหมวด', 'Interactive 200-Capability Master Directory', 'chart', 'blueprint_200'],
  [200, 'ปุ่มกดกระโดดตรงจากรายการ 200 ข้อไปยังเครื่องมือจริงที่ใช้งานได้ทันที', 'One-Click Deep-Link to Every Live Module', 'chart', 'blueprint_200'],
];

export const MASTER_CATALOG_200: MasterCapabilityItem[] = RAW_200_SPECS.map(
  ([id, titleTh, techEn, tabOverride, subOverride]) => {
    const pillarIdx = Math.min(9, Math.floor((id - 1) / 20));
    const pillar = PILLARS_META[pillarIdx];
    return {
      id,
      pillarId: pillar.id,
      pillarTh: pillar.titleTh,
      domain: pillar.domain,
      titleTh,
      techEn,
      targetTab: tabOverride || pillar.targetTab,
      targetSubTab: subOverride ?? pillar.targetSubTab,
    };
  }
);
