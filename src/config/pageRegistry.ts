/**
 * ALINA Hub-and-Spoke Declarative Route & Module Manifest
 *
 * Single source of truth for:
 * - 2 clear Workspace Zones: Daily Workspace vs Experiment Lab
 * - 6 Top-Level Sidebar Hubs (3-Point Executive Brief + 1-Click Tool Directory)
 * - 20 Dedicated Full-Page Tool Routes (Max Depth = 2, zero nested tab bars)
 * - Real Browser Hash URL Routing (#/, #/copilot, #/portfolio/tax, etc.)
 * - Breadcrumbs, Sibling Switcher, Lazy Data Scopes & Instant Quick Jump (⌘K)
 *
 * Adding a future feature requires only:
 * 1. Registering 1 entry in WORKSPACE_PAGES below.
 * 2. Creating its standalone page component.
 * 3. Mapping its page ID in App's PageRouter.
 */

export type WorkspaceZoneId = 'daily' | 'lab';
export type WorkspaceDataScope = 'core' | 'lab' | 'market' | 'paper';
export type WorkspacePageKind = 'hub' | 'tool';

export type WorkspaceHubId =
  | 'overview'
  | 'copilot'
  | 'pulse'
  | 'portfolio'
  | 'market'
  | 'lab';

export type WorkspacePageId =
  // Top-level Daily Hubs
  | 'overview'
  | 'copilot'
  | 'pulse'
  | 'portfolio'
  | 'market'
  // Top-level Lab Hub
  | 'lab'
  // Dedicated Full-Page Tool Routes: Pulse (5)
  | 'pulse_alerts'
  | 'pulse_news'
  | 'pulse_rumors'
  | 'pulse_calendar'
  | 'pulse_radar'
  // Dedicated Full-Page Tool Routes: Portfolio (5)
  | 'portfolio_xray'
  | 'portfolio_crash'
  | 'portfolio_models'
  | 'portfolio_money'
  | 'portfolio_tax'
  // Dedicated Full-Page Tool Routes: Market (4)
  | 'market_charts'
  | 'market_stocks'
  | 'market_derivatives'
  | 'market_scam'
  // Dedicated Full-Page Tool Routes: Lab (7)
  | 'lab_paper'
  | 'lab_readiness'
  | 'lab_journal'
  | 'lab_indicators'
  | 'lab_theories'
  | 'lab_squads'
  | 'lab_stress';

export interface WorkspaceZoneDef {
  id: WorkspaceZoneId;
  label: string;
}

export interface WorkspacePageDef {
  id: WorkspacePageId;
  kind: WorkspacePageKind;
  zoneId: WorkspaceZoneId;
  parentHubId?: WorkspaceHubId;
  routePath: string;
  label: string;
  shortLabel: string;
  description: string;
  keywords: readonly string[];
  dataScope: WorkspaceDataScope;
  showInSidebar?: boolean;
}

export const WORKSPACE_ZONES: readonly WorkspaceZoneDef[] = [
  { id: 'daily', label: 'ใช้งานประจำวัน' },
  { id: 'lab', label: 'ห้องทดลอง & ซ้อมเทรด' },
] as const;

export const WORKSPACE_PAGES: readonly WorkspacePageDef[] = [
  // ==================== DAILY WORKSPACE HUBS ====================
  {
    id: 'overview',
    kind: 'hub',
    zoneId: 'daily',
    routePath: '/',
    label: 'ภาพรวมวันนี้',
    shortLabel: 'ภาพรวม',
    description: 'สรุปสั้น 3 จุดสำคัญประจำวัน ราคาสด 5 สินทรัพย์หลัก และทางลัดเข้าทุกหมวด',
    keywords: ['home', 'today', 'overview', 'summary', 'หน้าแรก', 'ภาพรวม', 'ราคาสด'],
    dataScope: 'core',
    showInSidebar: true,
  },
  {
    id: 'copilot',
    kind: 'hub',
    zoneId: 'daily',
    routePath: '/copilot',
    label: 'AI ช่วยเทรด (Copilot)',
    shortLabel: 'AI Copilot',
    description: 'ถาม-ตอบด้วยข้อมูลสดทั้งระบบ ร่างใบแผนเทรด Entry/SL/TP ผ่าน Risk Gate แบบยืนยันเอง',
    keywords: ['ai', 'gemini', 'copilot', 'chat', 'trade plan', 'ช่วยเทรด', 'ถาม', 'แผนเทรด', 'บอท'],
    dataScope: 'paper',
    showInSidebar: true,
  },
  {
    id: 'pulse',
    kind: 'hub',
    zoneId: 'daily',
    routePath: '/pulse',
    label: 'ข่าว & เฝ้าระวัง',
    shortLabel: 'ข่าว/เตือน',
    description: 'สรุป 3 จุดข่าวลือ เตือนภัยอัตโนมัติ ปฏิทินเศรษฐกิจ และทางเข้าหน้าย่อยเต็มจอ 5 หน้า',
    keywords: ['pulse', 'news', 'rumor', 'alert', 'watchdog', 'ข่าว', 'ข่าวลือ', 'เตือนภัย'],
    dataScope: 'core',
    showInSidebar: true,
  },
  {
    id: 'portfolio',
    kind: 'hub',
    zoneId: 'daily',
    routePath: '/portfolio',
    label: 'พอร์ต & แผนการเงิน',
    shortLabel: 'พอร์ต',
    description: 'สรุป 3 จุดสุขภาพพอร์ต X-Ray วิกฤต 9 พอร์ตดัง จัดการเงิน และภาษีไทย FIRE',
    keywords: ['portfolio', 'xray', 'crash', 'tax', 'fire', 'พอร์ต', 'ความเสี่ยง', 'ภาษี'],
    dataScope: 'core',
    showInSidebar: true,
  },
  {
    id: 'market',
    kind: 'hub',
    zoneId: 'daily',
    routePath: '/market',
    label: 'ตลาด & วิจัยหุ้น',
    shortLabel: 'ตลาด/หุ้น',
    description: 'สรุป 3 จุดกราฟราคา คัดหุ้น 6 เซียน อนุพันธ์โลก Alpha Vault และเช็กโกง',
    keywords: ['market', 'chart', 'stock', 'research', 'scam', 'ตลาด', 'หุ้น', 'กราฟ'],
    dataScope: 'market',
    showInSidebar: true,
  },

  // ==================== EXPERIMENT LAB HUB & DIRECT SHORTCUT ====================
  {
    id: 'lab',
    kind: 'hub',
    zoneId: 'lab',
    routePath: '/lab',
    label: 'ห้องทดลอง & บอท',
    shortLabel: 'ห้องทดลอง',
    description: 'ศูนย์ทดลองแยกจากหน้าประจำวัน: 80 อินดิเคเตอร์ 14 ทฤษฎี ทีมบอท วิวัฒนาการสูตร และ Stress Test',
    keywords: ['lab', 'experiment', 'bot', 'indicator', 'evolution', 'ห้องทดลอง', 'ทดลองบอท'],
    dataScope: 'lab',
    showInSidebar: true,
  },
  {
    id: 'lab_paper',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/paper',
    label: 'พอร์ตจำลอง (Paper)',
    shortLabel: 'ซ้อมเทรด',
    description: 'ซ้อมส่งคำสั่งซื้อขาย บอท Auto-Pilot เกตคุมความเสี่ยง และ Kill-Switch เต็มจอ',
    keywords: ['paper', 'trade', 'order', 'autopilot', 'kill switch', 'พอร์ตจำลอง', 'ซ้อมเทรด'],
    dataScope: 'paper',
    showInSidebar: true,
  },

  // ==================== PULSE DEDICATED FULL-PAGE TOOLS (5) ====================
  {
    id: 'pulse_alerts',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'pulse',
    routePath: '/pulse/alerts',
    label: 'เฝ้าระวังอัตโนมัติ & Integrity',
    shortLabel: 'เตือนภัย',
    description: 'ระบบ Auto Watchdog เตือนราคา VIX ข่าวลือ พักบอทอัตโนมัติ และตรวจคุณภาพข้อมูลสด',
    keywords: ['alert', 'watchdog', 'auto', 'vix', 'integrity', 'เตือนภัย', 'เฝ้าระวัง'],
    dataScope: 'core',
  },
  {
    id: 'pulse_news',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'pulse',
    routePath: '/pulse/news',
    label: 'ข่าวสด & คลังข่าวเก่า',
    shortLabel: 'ข่าวสด',
    description: 'แยกข่าวสดที่ยังมีผลต่อราคาออกจากข่าวเก่าที่หมดฤทธิ์แล้ว พร้อมระดับความน่าเชื่อถือ',
    keywords: ['news', 'headline', 'live', 'archive', 'ข่าวสด', 'ข่าวเก่า'],
    dataScope: 'core',
  },
  {
    id: 'pulse_rumors',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'pulse',
    routePath: '/pulse/rumors',
    label: 'ตรวจข่าวลือ & ย้อนดูราคา',
    shortLabel: 'ข่าวลือ',
    description: 'ตรวจข่าวลือด้วย AI + บัญชีย้อนดูราคาจริงหลังข่าวลือว่าทุบหลอกหรือลงจริง (Rumor Replay)',
    keywords: ['rumor', 'fact check', 'fud', 'replay', 'ข่าวลือ', 'ตรวจข่าว', 'ทุบหลอก'],
    dataScope: 'core',
  },
  {
    id: 'pulse_calendar',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'pulse',
    routePath: '/pulse/calendar',
    label: 'ข่าวชนกัน & ปฏิทิน 48 ชม.',
    shortLabel: 'ปฏิทิน',
    description: 'ตารางตัวเลขเศรษฐกิจสำคัญรอบปัจจุบัน (CPI/NFP/Jobless) และมุมมองข่าวที่ขัดแย้งกัน',
    keywords: ['calendar', 'fomc', 'cpi', 'nfp', 'conflict', 'ปฏิทิน', 'ข่าวชนกัน'],
    dataScope: 'core',
  },
  {
    id: 'pulse_radar',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'pulse',
    routePath: '/pulse/radar',
    label: 'ช้อนหรือรอ & เรดาร์รายใหญ่',
    shortLabel: 'ช้อน/รายใหญ่',
    description: 'เช็กจังหวะช้อนซื้อหรือรอก่อน ควบคู่สัญญาณกระแสเงินรายใหญ่และ Stablecoin Peg',
    keywords: ['dip', 'buy', 'whale', 'smart money', 'ช้อน', 'รายใหญ่'],
    dataScope: 'core',
  },

  // ==================== PORTFOLIO DEDICATED FULL-PAGE TOOLS (5) ====================
  {
    id: 'portfolio_xray',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'portfolio',
    routePath: '/portfolio/xray',
    label: 'X-Ray พอร์ต & ปรับสมดุล',
    shortLabel: 'X-Ray พอร์ต',
    description: 'ตรวจสุขภาพพอร์ตอัตโนมัติ จำลองยอดติดลบใน 4 วิกฤตใหญ่ และแผนปรับสมดุลวันนี้',
    keywords: ['xray', 'x-ray', 'health', 'rebalance', 'สุขภาพพอร์ต', 'ปรับสมดุล'],
    dataScope: 'core',
  },
  {
    id: 'portfolio_crash',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'portfolio',
    routePath: '/portfolio/crash',
    label: 'จำลองตลาดร่วง 7 กลยุทธ์',
    shortLabel: 'จำลองวิกฤต',
    description: 'ทดสอบ 7 สูตรรับมือวิกฤต (DCA, เงินสด, ทองคำ, เฮดจ์) กดเจาะรายวิกฤตเต็มจอ',
    keywords: ['crash', 'crisis', 'dca', '2008', 'covid', 'ตลาดร่วง', 'วิกฤต'],
    dataScope: 'core',
  },
  {
    id: 'portfolio_models',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'portfolio',
    routePath: '/portfolio/models',
    label: 'เทียบ 9 พอร์ตดัง & HRP',
    shortLabel: '9 พอร์ตดัง',
    description: 'เทียบ 9 โมเดลการจัดพอร์ตระดับโลก (All Weather, 60/40, HRP) กดดูไส้ในรายโมเดล',
    keywords: ['models', 'hrp', 'all weather', '60/40', 'ray dalio', 'พอร์ตดัง'],
    dataScope: 'core',
  },
  {
    id: 'portfolio_money',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'portfolio',
    routePath: '/portfolio/money',
    label: 'จัดการเงิน Kelly / ATR / ทอง 96.5%',
    shortLabel: 'จัดการเงิน',
    description: 'คำนวณขนาดไม้ด้วย Half-Kelly, Turtle ATR และแปลงราคาทองคำแท่ง 96.5% ไทยแบบเรียลไทม์',
    keywords: ['kelly', 'atr', 'gold', 'position size', 'จัดการเงิน', 'ขนาดไม้', 'ทอง'],
    dataScope: 'core',
  },
  {
    id: 'portfolio_tax',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'portfolio',
    routePath: '/portfolio/tax',
    label: 'ภาษีไทย ม.41, UCITS & FIRE',
    shortLabel: 'ภาษี & FIRE',
    description: 'คำนวณภาษีเงินได้ต่างประเทศ ม.41 เปรียบเทียบกองทุน UCITS และวางแผนเกษียณ FIRE',
    keywords: ['tax', 'ucits', 'fire', 'debt', 'retirement', 'ภาษี', 'เกษียณ', 'ปลดหนี้'],
    dataScope: 'core',
  },

  // ==================== MARKET DEDICATED FULL-PAGE TOOLS (4) ====================
  {
    id: 'market_charts',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'market',
    routePath: '/market/charts',
    label: 'กราฟราคา & กระแสเงิน',
    shortLabel: 'กราฟราคา',
    description: 'กราฟแท่งเทียนพร้อมสัญญาณเทคนิค แนวรับ-แนวต้าน และกระแสเงินหมุนเวียนรายกลุ่ม',
    keywords: ['chart', 'candle', 'technical', 'flow', 'กราฟ', 'แท่งเทียน'],
    dataScope: 'market',
  },
  {
    id: 'market_stocks',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'market',
    routePath: '/market/stocks',
    label: 'คัดหุ้น 6 เซียน & งบ Forensics',
    shortLabel: 'คัดหุ้น/งบ',
    description: 'คัดกรองหุ้นไทย-สหรัฐฯ ผ่านเลนส์ 6 เซียนและตรวจแต่งงบ Forensics กดเจาะรายตัวเต็มจอ',
    keywords: ['stock', 'fundamental', 'guru', 'forensics', 'dcf', 'คัดหุ้น', 'งบการเงิน'],
    dataScope: 'market',
  },
  {
    id: 'market_derivatives',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'market',
    routePath: '/market/derivatives',
    label: 'อนุพันธ์โลก & คลัง Alpha Vault',
    shortLabel: 'อนุพันธ์/Vault',
    description: 'Deribit IV, OKX Funding, Dark Pool DIX, Dealer GEX และดัชนีความตึงเครียดการเงินโลก',
    keywords: ['derivatives', 'options', 'iv', 'gex', 'dix', 'vault', 'อนุพันธ์'],
    dataScope: 'market',
  },
  {
    id: 'market_scam',
    kind: 'tool',
    zoneId: 'daily',
    parentHubId: 'market',
    routePath: '/market/scam',
    label: 'เช็กโกง Anti-Scam & โทเคน',
    shortLabel: 'เช็กโกง',
    description: 'ตรวจสอบลิงก์ปลอม แพลตฟอร์มหลอกลวง และความเสี่ยงสัญญาอัจฉริยะของโทเคน',
    keywords: ['scam', 'fraud', 'token', 'rugpull', 'เช็กโกง', 'สแกม', 'โทเคน'],
    dataScope: 'market',
  },

  // ==================== LAB DEDICATED FULL-PAGE TOOLS (6 more + lab_paper above) ====================
  {
    id: 'lab_readiness',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/readiness',
    label: 'บอร์ดความพร้อม 4 ขั้นตอน & Core Engines',
    shortLabel: 'ความพร้อม 4 ขั้น',
    description: 'ตรวจเกณฑ์ 4 ขั้นตอนก่อนเทรดเงินจริง ผลงาน Core Engine A/B, กราฟ Equity Curve, Tiny-Live Guard และส่งออก Freqtrade',
    keywords: ['readiness', 'engine a', 'engine b', 'core engine', 'freqtrade', 'tiny live', 'ความพร้อม', 'บอทจริง'],
    dataScope: 'paper',
  },
  {
    id: 'lab_journal',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/journal',
    label: 'สมุดบันทึกอคติการเทรด',
    shortLabel: 'บันทึกอคติ',
    description: 'บันทึกเหตุผลก่อน-หลังเทรดเพื่อจับอคติ FOMO/Overconfidence และวัดวินัย 30 วัน',
    keywords: ['journal', 'bias', 'fomo', 'discipline', 'สมุดบันทึก', 'อคติ'],
    dataScope: 'paper',
  },
  {
    id: 'lab_indicators',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/indicators',
    label: 'ตาราง 80 อินดิเคเตอร์',
    shortLabel: '80 อินดิเคเตอร์',
    description: 'เทียบ 30 อินดิเคเตอร์ปรับตัวได้ vs 50 ตัวมาตรฐาน กดดูกราฟไม้เข้า-ออกรายตัวเต็มจอ',
    keywords: ['indicator', 'scoreboard', 'rsi', 'macd', 'adaptive', 'อินดิเคเตอร์'],
    dataScope: 'lab',
  },
  {
    id: 'lab_theories',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/theories',
    label: '14 ทฤษฎี & Quant Playground',
    shortLabel: '14 ทฤษฎี',
    description: 'ทดลองทฤษฎีการเงิน Grid, Martingale, Pairs Trading และ Options Income แบบจับต้องได้',
    keywords: ['theory', 'quant', 'playground', 'grid', 'pairs', 'ทฤษฎี'],
    dataScope: 'lab',
  },
  {
    id: 'lab_squads',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/squads',
    label: 'ทีมบอท วิวัฒนาการสูตร & ความจำ',
    shortLabel: 'ทีมบอท/สูตร',
    description: 'ดูผลงานทีมบอท รัน Genetic Evolution คัดสูตรรอดจริง และตรวจความจำการทดลอง',
    keywords: ['squad', 'bot', 'evolution', 'memory', 'ทีมบอท', 'วิวัฒนาการ'],
    dataScope: 'lab',
  },
  {
    id: 'lab_stress',
    kind: 'tool',
    zoneId: 'lab',
    parentHubId: 'lab',
    routePath: '/lab/stress',
    label: 'สนาม Stress Test เชิงลึก',
    shortLabel: 'Stress Test',
    description: 'ทดสอบความทนทานข้ามหลายสภาวะตลาด (Multi-Regime), Correlation และ Overfitting (PBO)',
    keywords: ['stress', 'arena', 'pbo', 'correlation', 'overfitting', 'ทดสอบความทนทาน'],
    dataScope: 'lab',
  },
] as const;

export const MOBILE_QUICK_PAGES: readonly WorkspacePageId[] = [
  'overview',
  'copilot',
  'pulse',
  'portfolio',
] as const;

// Backward-compatible alias mapping for any saved links or legacy page IDs
const LEGACY_PAGE_ALIASES: Record<string, WorkspacePageId> = {
  alerts: 'pulse_alerts',
  news: 'pulse_news',
  xray: 'portfolio_xray',
  crash_sim: 'portfolio_crash',
  wealth_tax: 'portfolio_tax',
  paper: 'lab_paper',
  readiness: 'lab_readiness',
  lab_bots: 'lab_indicators',
  charts: 'market_charts',
  research: 'market_stocks',
};

export function resolvePageId(raw: string | null | undefined): WorkspacePageId {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return 'overview';
  if (LEGACY_PAGE_ALIASES[clean]) return LEGACY_PAGE_ALIASES[clean];
  const direct = WORKSPACE_PAGES.find((p) => p.id === clean);
  return direct ? direct.id : 'overview';
}

export function getWorkspacePage(id: WorkspacePageId): WorkspacePageDef {
  return WORKSPACE_PAGES.find((p) => p.id === id) || WORKSPACE_PAGES[0];
}

export function getWorkspaceZone(id: WorkspaceZoneId): WorkspaceZoneDef {
  return WORKSPACE_ZONES.find((z) => z.id === id) || WORKSPACE_ZONES[0];
}

export function getSidebarPagesByZone(zoneId: WorkspaceZoneId): WorkspacePageDef[] {
  return WORKSPACE_PAGES.filter((p) => p.zoneId === zoneId && p.showInSidebar);
}

export function getHubChildPages(hubId: WorkspaceHubId): WorkspacePageDef[] {
  return WORKSPACE_PAGES.filter((p) => p.parentHubId === hubId);
}

export function getSiblingPages(pageId: WorkspacePageId): WorkspacePageDef[] {
  const page = getWorkspacePage(pageId);
  if (!page.parentHubId) return [];
  return getHubChildPages(page.parentHubId);
}

export function getActiveSidebarId(pageId: WorkspacePageId): WorkspacePageId {
  const page = getWorkspacePage(pageId);
  if (page.showInSidebar) return page.id;
  if (page.parentHubId) return page.parentHubId;
  return 'overview';
}

export interface ParsedHashRoute {
  pageId: WorkspacePageId;
  detailParam?: string;
}

export function buildHashRoute(pageId: WorkspacePageId, detailParam?: string): string {
  const page = getWorkspacePage(pageId);
  const base = page.routePath === '/' ? '#/' : `#${page.routePath}`;
  if (detailParam && detailParam.trim()) {
    return `${base}/${encodeURIComponent(detailParam.trim())}`;
  }
  return base;
}

export function parseHashRoute(rawHash: string | null | undefined): ParsedHashRoute {
  const stripped = String(rawHash || '')
    .replace(/^#/, '')
    .split('?')[0]
    .trim();
  const normalized = stripped === '' || stripped === '/' ? '/' : `/${stripped.replace(/^\/+|\/+$/g, '')}`;

  // 1. Exact route match
  const exact = WORKSPACE_PAGES.find((p) => p.routePath === normalized);
  if (exact) return { pageId: exact.id };

  // 2. Prefix match for drill-down detail param (e.g. /market/stocks/NVDA or /lab/indicators/rsi_14)
  const sortedByLen = [...WORKSPACE_PAGES]
    .filter((p) => p.routePath !== '/')
    .sort((a, b) => b.routePath.length - a.routePath.length);
  for (const page of sortedByLen) {
    if (normalized.startsWith(`${page.routePath}/`)) {
      const rest = normalized.slice(page.routePath.length + 1);
      if (rest) {
        try {
          return { pageId: page.id, detailParam: decodeURIComponent(rest) };
        } catch {
          return { pageId: page.id, detailParam: rest };
        }
      }
    }
  }

  // 3. Legacy single-segment alias fallback (e.g. #/xray -> portfolio_xray)
  const seg = normalized.replace(/^\//, '');
  if (LEGACY_PAGE_ALIASES[seg]) {
    return { pageId: LEGACY_PAGE_ALIASES[seg] };
  }

  return { pageId: 'overview' };
}

export function searchWorkspacePages(rawQuery: string): WorkspacePageDef[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...WORKSPACE_PAGES];
  return WORKSPACE_PAGES.filter((p) => {
    if (p.label.toLowerCase().includes(q)) return true;
    if (p.description.toLowerCase().includes(q)) return true;
    if (p.routePath.toLowerCase().includes(q)) return true;
    return p.keywords.some((k) => k.toLowerCase().includes(q));
  });
}
