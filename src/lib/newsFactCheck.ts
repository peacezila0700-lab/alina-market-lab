// Pure, zero-I/O News Sanitization, Verification & Rumor Fact-Check Engine
// Classifies live market headlines into Official Verified, Debunked/Denied,
// Unverified Rumor, or Developing Market Report, and evaluates user-submitted
// market claims deterministically (with optional Gemini Search Grounding upgrade).

export type NewsVerificationStatus =
  | 'OFFICIAL_VERIFIED'
  | 'DEBUNKED_DENIED'
  | 'UNVERIFIED_RUMOR'
  | 'DEVELOPING_REPORT';

export interface NewsVerificationAssessment {
  status: NewsVerificationStatus;
  labelTh: string;
  noteTh: string;
  isRumorOrDebunk: boolean;
}

export interface FactCheckCitation {
  title: string;
  source: string;
  url?: string;
}

export interface RumorFactCheckResult {
  claim: string;
  verdict: NewsVerificationStatus;
  verdictLabelTh: string;
  confidencePct: number;
  summaryTh: string;
  truthVsRumorTh: string;
  marketImpactTh: string;
  verifyNextStepsTh: string[];
  matchedHeadlines: FactCheckCitation[];
  webCitations: FactCheckCitation[];
  engine: 'gemini_grounded' | 'deterministic_rules';
  model: string;
  checkedUtc: string;
  noteTh?: string;
}

export interface TrackedHeadlineLike {
  id?: string;
  title: string;
  source: string;
  link?: string;
  tier?: number;
  verificationStatus?: NewsVerificationStatus;
  publishedUtc?: string;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  bull: '•',
  middot: '·',
  euro: '€',
  pound: '£',
  yen: '¥',
  copy: '©',
  reg: '®',
  trade: '™',
};

/**
 * Decodes HTML named, decimal (`&#8217;`), and hex (`&#x2018;`) entities cleanly
 * without relying on DOM APIs.
 */
export function decodeHtmlEntities(raw: string): string {
  if (!raw) return '';
  let text = String(raw);
  // Decode up to 2 passes to handle double-encoded RSS feeds (e.g. &amp;#x2019;)
  for (let pass = 0; pass < 2; pass++) {
    const next = text.replace(
      /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g,
      (match, entity: string) => {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
          const codePoint = parseInt(entity.slice(2), 16);
          if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
            return String.fromCodePoint(codePoint);
          }
          return match;
        }
        if (entity.startsWith('#')) {
          const codePoint = parseInt(entity.slice(1), 10);
          if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
            return String.fromCodePoint(codePoint);
          }
          return match;
        }
        const mapped = NAMED_HTML_ENTITIES[entity.toLowerCase()];
        return mapped !== undefined ? mapped : match;
      }
    );
    if (next === text) break;
    text = next;
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Google News RSS titles usually end with ` - Publisher Name`.
 * Splits the clean headline and actual publisher while preserving titles that contain hyphens naturally.
 */
export function extractGoogleNewsPublisher(
  title: string,
  fallbackSource: string
): { cleanTitle: string; publisher: string } {
  const decoded = decodeHtmlEntities(title);
  if (!fallbackSource.toLowerCase().includes('google news')) {
    return { cleanTitle: decoded, publisher: fallbackSource };
  }
  const idx = decoded.lastIndexOf(' - ');
  if (idx > 18 && idx < decoded.length - 3) {
    const candidateHeadline = decoded.slice(0, idx).trim();
    const candidatePublisher = decoded.slice(idx + 3).trim();
    if (candidatePublisher.length >= 2 && candidatePublisher.length <= 48) {
      return {
        cleanTitle: candidateHeadline,
        publisher: candidatePublisher,
      };
    }
  }
  return { cleanTitle: decoded, publisher: fallbackSource };
}

// Lifestyle / personal advice / shopping noise commonly mixed into CNBC & MarketWatch RSS
const LIFESTYLE_NOISE_PATTERNS: RegExp[] = [
  /\b(my brother|my sister|my husband|my wife|my son|my daughter|my mom|my dad|my mother|my father|my parents|my spouse|my fiance|my ex-)\b/i,
  /\b(i retired at|i'm \d{2} and|we're \d{2} and|should i leave|inherited \$|settlement|allowance|divorce lawyer|prenup|wedding cost)\b/i,
  /\b(student loan autopay|student-loan|credit score hacks|best credit cards|best travel cards|frequent flyer)\b/i,
  /\b(running shoes|sneakers|best mattress|air fryer|recipe|restaurant review|travel guide|vacation spot|horoscope|celebrity gossip|box office|red carpet)\b/i,
  /\b(moneyist|dear moneyist|marketwatch picks|cnbc select|buy side from wsj)\b/i,
  /\b(how much i spend|how i built a side hustle|side hustle|dating app|tipping etiquette|grocery bill|supermarket haul)\b/i,
];

// Core market, macro, crypto, equities, commodities, regulation, and security/rumor keywords
const MARKET_RELEVANT_PATTERNS: RegExp[] = [
  /\b(bitcoin|btc|ethereum|eth|solana|sol|crypto|cryptocurrency|stablecoin|usdt|usdc|tether|binance|coinbase|kraken|bybit|defi|blockchain|web3|altcoin|xrp|doge|etf|spot etf|halving|whale|on-chain)\b/i,
  /\b(fed|fomc|federal reserve|powell|cpi|pce|inflation|nfp|payroll|jobs report|unemployment|gdp|recession|treasury|yield|bond|interest rate|rate cut|rate hike|ecb|boj|pboc|central bank|imf)\b/i,
  /\b(s&p 500|nasdaq|dow jones|russell|stock|stocks|equities|wall street|nyse|earnings|guidance|ipo|merger|acquisition|buyback|dividend|hedge fund|short squeeze|rally|selloff|crash|plunge|surge|soar|tumble)\b/i,
  /\b(gold|silver|oil|crude|brent|wti|opec|copper|commodity|commodities|dollar|dxy|forex|yen|euro|yuan|tariff|tariffs|sanction|sanctions|geopolitical|trade war|export control)\b/i,
  /\b(nvidia|nvda|apple|aapl|microsoft|msft|tesla|tsla|amazon|amzn|google|alphabet|meta|openai|anthropic|semiconductor|ai chip|blackrock|jpmorgan|goldman sachs|microstrategy|strategy|berkshire)\b/i,
  /\b(sec|cftc|doj|finra|regulation|lawsuit|indictment|enforcement|settlement|hack|hacked|exploit|breach|quantum|p=bqp|private key|seed phrase|insolvent|bank run|liquidation|rumor|debunk|denies|denied|hoax|fud)\b/i,
  /(บิตคอยน์|คริปโต|เฟด|ดอกเบี้ย|เงินเฟ้อ|ทองคำ|หุ้น|ตลาด|ข่าวลือ|ปฏิเสธ|เจาะคีย์|แฮก)/i,
];

/**
 * Returns true if the headline is genuinely relevant to financial markets, macro,
 * crypto, commodities, equities, regulation, or market-moving rumors/denials.
 */
export function isMarketRelevantNews(title: string): boolean {
  const clean = decodeHtmlEntities(title);
  if (clean.length < 12) return false;
  for (const noise of LIFESTYLE_NOISE_PATTERNS) {
    if (noise.test(clean)) return false;
  }
  for (const relevant of MARKET_RELEVANT_PATTERNS) {
    if (relevant.test(clean)) return true;
  }
  return false;
}

const DEBUNK_OR_DENIAL_PATTERNS: RegExp[] = [
  /\b(denies|denied|deny|debunks|debunked|debunking|refutes|refuted|dismisses|dismissed|rejects|rejected|clarifies|clarified|retracts|retracted|walks back|sets record straight)\b/i,
  /\b(false claim|false rumor|fake news|hoax|misleading|not true|untrue|baseless|unfounded|no evidence|fabricated|fud|scam alert|phishing)\b/i,
  /(ปฏิเสธ|ไม่เป็นความจริง|ข่าวปลอม|บิดเบือน|แก้ข่าว|ชี้แจงว่าไม่จริง|ไม่เคย|ลือมั่ว)/i,
];

const RUMOR_OR_UNVERIFIED_PATTERNS: RegExp[] = [
  /\b(rumor|rumors|rumored|rumour|rumours|allegedly|allegations|unconfirmed|unverified|speculation|speculated|whisper|leaked|leak|reportedly|sources say|people familiar|viral post|viral claim|social media claim|false report)\b/i,
  /\b(could crack|could break|break bitcoin|crack bitcoin|private key|quantum threat|quantum computer|quantum security|quantum risk|quantum attack|p=bqp|shor's algorithm|insolvency rumor|bank run rumor|depeg rumor|secretly selling|emergency hike|emergency cut|security breach|major hack|hacked for|exploit alert)\b/i,
  /(ข่าวลือ|ลือว่า|ยังไม่ยืนยัน|ยังไม่มีการยืนยัน|หลุดออกมา|โดนเจาะ|เจาะคีย์|ล้มละลาย|แห่ถอน)/i,
];

const OFFICIAL_SOURCE_PATTERNS: RegExp[] = [
  /\b(sec|edgar|federal reserve|fomc|u\.s\. treasury|bureau of labor statistics|bls|bea|ecb|bank of japan|cftc|doj|macro calendar|official release|press release)\b/i,
];

/**
 * Classifies a headline into one of 4 clear verification buckets so traders
 * immediately distinguish confirmed official events from rumors or debunks.
 */
export function classifyNewsVerification(input: {
  title: string;
  source: string;
  tier?: number;
}): NewsVerificationAssessment {
  const title = decodeHtmlEntities(input.title || '');
  const source = decodeHtmlEntities(input.source || '');
  const tier = input.tier ?? 3;

  // 1. Explicit denial / debunk takes priority over rumor words (e.g. "OpenAI denies rumor that it cracked Bitcoin")
  if (DEBUNK_OR_DENIAL_PATTERNS.some((re) => re.test(title))) {
    return {
      status: 'DEBUNKED_DENIED',
      labelTh: 'ข่าวลือ / ถูกปฏิเสธแล้ว',
      noteTh:
        'มีคำชี้แจงปฏิเสธหรือหักล้างกระแสข่าวลือ — ระวังแรงเหวี่ยงหลอก (Panic Dump / Short Squeeze) จากข่าวปั่นก่อนหน้า',
      isRumorOrDebunk: true,
    };
  }

  // 2. Unverified rumor / viral panic / security scare
  if (RUMOR_OR_UNVERIFIED_PATTERNS.some((re) => re.test(title))) {
    return {
      status: 'UNVERIFIED_RUMOR',
      labelTh: 'ข่าวลือ / ยังไม่ยืนยัน',
      noteTh:
        'เป็นกระแสข่าวลือหรือรายงานจากแหล่งไม่เป็นทางการ — ห้ามไล่ราคาจนกว่าจะมีแถลงการณ์ต้นทางหรือข้อมูล On-chain/ทางการยืนยัน',
      isRumorOrDebunk: true,
    };
  }

  // 3. Official Tier-1 regulatory / central bank / scheduled macro release
  if (tier <= 1 || OFFICIAL_SOURCE_PATTERNS.some((re) => re.test(source))) {
    return {
      status: 'OFFICIAL_VERIFIED',
      labelTh: 'ยืนยันทางการ',
      noteTh:
        'ข้อมูลจากหน่วยงานทางการหรือปฏิทินเศรษฐกิจหลัก (Tier 1) — ใช้ประเมินผลกระทบพื้นฐานได้โดยตรง',
      isRumorOrDebunk: false,
    };
  }

  // 4. Credible financial / crypto press report
  return {
    status: 'DEVELOPING_REPORT',
    labelTh: 'รายงานตลาด',
    noteTh:
      tier === 2
        ? 'รายงานจากสำนักข่าวตลาดหลัก — ควรเทียบราคาและวอลุ่มจริงประกอบก่อนตัดสินใจ'
        : 'ข่าวจากสื่อเฉพาะทาง — ตรวจสอบแหล่งอ้างอิงต้นทางก่อนลงน้ำหนักพอร์ต',
    isRumorOrDebunk: false,
  };
}

interface KnownRumorArchetype {
  id: string;
  match: (claimLower: string) => boolean;
  verdict: NewsVerificationStatus;
  confidencePct: number;
  summaryTh: string;
  truthVsRumorTh: string;
  marketImpactTh: string;
  verifyNextStepsTh: string[];
}

const KNOWN_RUMOR_ARCHETYPES: KnownRumorArchetype[] = [
  {
    id: 'openai_quantum_bitcoin_key',
    match: (c) =>
      (c.includes('bitcoin') || c.includes('btc') || c.includes('บิตคอยน์') || c.includes('คีย์') || c.includes('private key')) &&
      (c.includes('openai') ||
        c.includes('open ai') ||
        c.includes('quantum') ||
        c.includes('ควอนตัม') ||
        c.includes('p=bqp') ||
        c.includes('p = bqp') ||
        c.includes('เจาะคีย์') ||
        c.includes('โดนเจาะ') ||
        c.includes('crack') ||
        c.includes('break')),
    verdict: 'DEBUNKED_DENIED',
    confidencePct: 92,
    summaryTh:
      'กระแสข่าวที่ว่า OpenAI หรือโมเดล AI สามารถพิสูจน์สมการควอนตัม / เจาะ Private Key ของ Bitcoin (ECDSA secp256k1) ได้แล้ว เป็นข่าวลือ/การตีความเกินจริงที่ถูกนักวิทยาการเข้ารหัสและฝั่งต้นทางปฏิเสธ',
    truthVsRumorTh:
      'ความจริงคือการถอดรหัส ECDSA 256-bit ต้องใช้คอมพิวเตอร์ควอนตัมแบบ Fault-Tolerant ระดับหลายล้าน Physical Qubits (อัลกอริทึมของ Shor) ไม่ใช่ LLM หรือการแก้โจทย์คณิตศาสตร์ทั่วไป และยังไม่เคยมีการเจาะ Private Key ของเครือข่าย Bitcoin ได้จริง',
    marketImpactTh:
      'ข่าวลือลักษณะนี้มักจุดชนวนแรงขายแพนิก (Panic Dump) ระยะสั้นในตลาด Futures ที่มี Leverage สูง ทำให้ราคา BTC ร่วงแรงชั่วคราวก่อนดีดกลับ (V-shape) เมื่อต้นทางและผู้เชี่ยวชาญออกมาปฏิเสธ',
    verifyNextStepsTh: [
      'เช็กแถลงการณ์ทางการจากบล็อก/X ของ OpenAI และนักวิจัย Bitcoin Core (เช่น Pieter Wuille, Adam Back)',
      'ดูข้อมูล On-chain ว่ากระเป๋ายุค Satoshi (P2PK เก่า) มีการเคลื่อนไหวจริงหรือไม่ — ถ้าไม่มีคือข่าวปั่น',
      'แยกแยะระหว่าง "งานวิจัยเชิงทฤษฎี/โพสต์ปั่น" กับ "การขโมยคีย์จากการ Phishing ส่วนบุคคล"',
    ],
  },
  {
    id: 'stablecoin_depeg_fud',
    match: (c) =>
      (c.includes('usdt') || c.includes('tether') || c.includes('usdc') || c.includes('stablecoin')) &&
      (c.includes('depeg') || c.includes('หลุด peg') || c.includes('ล้ม') || c.includes('เจ๊ง') || c.includes('แบน') || c.includes('insolvent') || c.includes('audit')),
    verdict: 'UNVERIFIED_RUMOR',
    confidencePct: 78,
    summaryTh:
      'ข่าวลือ Stablecoin หลุด Peg หรือไม่มีเงินสำรองมักวนกลับมาปั่นตลาดเป็นรอบๆ ต้องเช็กราคาจริงบน Curve 3pool และคู่ USDT/USD บน Kraken/Coinbase แทนการเชื่อโพสต์บนโซเชียล',
    truthVsRumorTh:
      'หาก USDT/USD ยังเทรดอยู่ในช่วง $0.998–$1.002 และไม่มีแถลงการณ์จากกระทรวงยุติธรรมสหรัฐ (DOJ) หรือผู้ออกเหรียญ มักเป็นแค่ FUD ระยะสั้น',
    marketImpactTh:
      'FUD เรื่อง Stablecoin มักทำให้เกิดการสลับเงินจาก USDT ไป BTC/USDC ชั่วคราว ทำให้ราคา BTC บนคู่ USDT พุ่งหลอก (Premium) ทั้งที่ตลาดจริงยังไม่เปลี่ยนโครงสร้าง',
    verifyNextStepsTh: [
      'ตรวจสอบราคา USDT/USD จริงบน Kraken และสัดส่วนสภาพคล่องใน Curve 3pool',
      'ดูรายงาน Attestation รายไตรมาสและประกาศจาก DOJ/Treasury โดยตรง',
      'อย่าเพิ่งขายขาดทุนตอน Spread ถ่างช่วงข่าวลือ 15–30 นาทีแรก',
    ],
  },
  {
    id: 'fed_emergency_rate_rumor',
    match: (c) =>
      (c.includes('fed') || c.includes('เฟด') || c.includes('powell') || c.includes('พาวเวลล์') || c.includes('fomc')) &&
      (c.includes('emergency') || c.includes('ฉุกเฉิน') || c.includes('ขึ้นดอกเบี้ย') || c.includes('ลดดอกเบี้ย') || c.includes('ลาออก') || c.includes('resign') || c.includes('fired') || c.includes('ปลด')),
    verdict: 'UNVERIFIED_RUMOR',
    confidencePct: 80,
    summaryTh:
      'ข่าวลือเรื่อง Fed ประชุมฉุกเฉินปรับดอกเบี้ยหรือเปลี่ยนตัวประธาน Fed ต้องยึดประกาศจาก federalreserve.gov และตลาดฟิวเจอร์ส CME FedWatch เป็นหลักเท่านั้น',
    truthVsRumorTh:
      'ในภาวะปกติ Fed ไม่ปรับดอกเบี้ยแบบฉุกเฉินนอกรอบ ยกเว้นเกิดวิกฤตสภาพคล่องธนาคารระดับระบบ (เช่น มี.ค. 2020) — โพสต์ลือบนโซเชียลมักหยิบคำพูดนักวิเคราะห์มาพาดหัวให้เหมือนประกาศจริง',
    marketImpactTh:
      'ข่าวลือด้าน Fed กระแทก US 2Y/10Y Yield, ทองคำ (XAU) และ Nasdaq/BTC ทันทีภายในไม่กี่นาที หากไม่มีประกาศจริงราคาจะย้อนกลับทางเดิมแรงมาก',
    verifyNextStepsTh: [
      'เช็กหน้า Press Releases ของ federalreserve.gov และปฏิทิน FOMC โดยตรง',
      'ดูความน่าจะเป็นใน CME FedWatch และ US 2-Year Treasury Yield ว่าขยับสอดคล้องจริงหรือไม่',
      'รอให้พ้นความผันผวน 15 นาทีแรกก่อนเปิดสถานะใหม่',
    ],
  },
  {
    id: 'exchange_hack_insolvency_fud',
    match: (c) =>
      (c.includes('binance') || c.includes('coinbase') || c.includes('bybit') || c.includes('okx') || c.includes('exchange') || c.includes('กระดานเทรด')) &&
      (c.includes('hack') || c.includes('แฮก') || c.includes('insolvent') || c.includes('ล้มละลาย') || c.includes('ปิดถอน') || c.includes('bank run') || c.includes('แห่ถอน') || c.includes('โดนยึด')),
    verdict: 'UNVERIFIED_RUMOR',
    confidencePct: 76,
    summaryTh:
      'กระแสข่าวกระดานเทรดโดนแฮกหรือปิดถอนต้องแยกให้ชัดระหว่าง "ปิดปรับปรุง Wallet ตามรอบ" กับ "เงินไหลออกผิดปกติระดับวิกฤต (Exploit / Insolvency)"',
    truthVsRumorTh:
      'ควรตรวจ Proof-of-Reserves และ Wallet On-chain จาก Arkham/Nansen ควบคู่แถลงการณ์จาก CEO/หน้า Status ของกระดานเทรดนั้นโดยตรง',
    marketImpactTh:
      'หากเป็นเพียงข่าวลือ ราคามักดีดกลับหลังเปิดถอนปกติ แต่หากยืนยันว่าโดนแฮกจริง (Hot Wallet ถูกดูด) จะกดดันตลาดคริปโตทั้งแผงทันที',
    verifyNextStepsTh: [
      'ตรวจสอบหน้า System Status และช่องทางประกาศทางการของ Exchange',
      'เช็กข้อมูลกระเป๋าเงินไหลออกจริงบน Arkham / DefiLlama CEX Transparency',
      'ลดความเสี่ยงด้วยการไม่เก็บเงินเกินจำเป็นไว้บนกระดานเดียวช่วงมีข่าวไม่ชัด',
    ],
  },
  {
    id: 'sec_etf_approval_ban_rumor',
    match: (c) =>
      (c.includes('sec') || c.includes('etf') || c.includes('ก.ล.ต.')) &&
      (c.includes('approve') || c.includes('อนุมัติ') || c.includes('ban') || c.includes('แบน') || c.includes('reject') || c.includes('ปฏิเสธ') || c.includes('ฟ้อง')),
    verdict: 'UNVERIFIED_RUMOR',
    confidencePct: 81,
    summaryTh:
      'ข่าวอนุมัติหรือแบน ETF/คริปโตจาก SEC เคยมีกรณีข่าวลือหลุดและบัญชีถูกแฮกจนราคาพุ่งแล้วร่วงในไม่กี่นาที — ต้องเช็กเอกสารบนฐานข้อมูล SEC EDGAR เสมอ',
    truthVsRumorTh:
      'การอนุมัติหรือฟ้องร้องที่มีผลทางกฎหมายต้องปรากฏไฟล์ 19b-4 / S-1 หรือ Press Release บน sec.gov เท่านั้น โพสต์จากสำนักข่าวเดี่ยวโดยไม่มีเลขเอกสารถือว่ายังไม่ยืนยัน',
    marketImpactTh:
      'ข่าวลือฝั่ง SEC มักสร้างแท่งเทียนไส้ยาว (Wick) กวาดทั้งฝั่ง Long และ Short ภายใน 5–10 นาที',
    verifyNextStepsTh: [
      'ค้นหาเอกสาร 19b-4 / Litigation Release บน sec.gov โดยตรง',
      'เช็กการยืนยันซ้ำจากอย่างน้อย 2 แหล่งระดับ Tier 1 (Bloomberg / Reuters)',
      'หลีกเลี่ยงการตั้ง Market Order ไล่แท่งเทียนแรกที่พุ่งจากข่าวลือ',
    ],
  },
];

function tokenizeKeywords(text: string): string[] {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'about',
    'into', 'over', 'after', 'amid', 'what', 'when', 'where', 'says', 'said',
    'true', 'false', 'real', 'fake', 'news', 'rumor', 'really',
    'จริงไหม', 'จริงหรือเปล่า', 'จริงมั้ย', 'ข่าวลือ', 'ข่าว', 'ว่า', 'ที่', 'ของ', 'ใน', 'และ', 'หรือ', 'ได้', 'ไม่', 'จะ',
  ]);
  return decodeHtmlEntities(text)
    .toLowerCase()
    .replace(/[^a-z0-9ก-๙\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

/**
 * Matches a user claim against live tracked headlines in ALINA's current feed.
 */
export function matchTrackedHeadlines(
  claim: string,
  trackedItems: TrackedHeadlineLike[],
  maxResults = 4
): Array<TrackedHeadlineLike & { overlapScore: number }> {
  const claimTokens = new Set(tokenizeKeywords(claim));
  if (claimTokens.size === 0) return [];

  // Add cross-lingual synonyms for common Thai <-> English market terms
  const lower = claim.toLowerCase();
  if (lower.includes('บิตคอยน์')) claimTokens.add('bitcoin');
  if (lower.includes('บิตคอยน์')) claimTokens.add('btc');
  if (lower.includes('คริปโต')) claimTokens.add('crypto');
  if (lower.includes('ทอง')) claimTokens.add('gold');
  if (lower.includes('เฟด')) claimTokens.add('fed');
  if (lower.includes('ดอกเบี้ย')) claimTokens.add('rate');
  if (lower.includes('เงินเฟ้อ')) claimTokens.add('inflation');
  if (lower.includes('แฮก') || lower.includes('เจาะ')) claimTokens.add('hack');
  if (lower.includes('ควอนตัม') || lower.includes('เจาะคีย์')) claimTokens.add('quantum');
  if (lower.includes('ปฏิเสธ')) claimTokens.add('denies');
  if (lower.includes('ข่าวลือ') || lower.includes('ลือ')) claimTokens.add('rumor');

  const scored = trackedItems
    .map((item) => {
      const titleTokens = tokenizeKeywords(item.title);
      let hits = 0;
      for (const t of titleTokens) {
        if (claimTokens.has(t)) hits += 1;
      }
      return { ...item, overlapScore: hits };
    })
    .filter((item) => item.overlapScore >= 1)
    .sort((a, b) => b.overlapScore - a.overlapScore);

  return scored.slice(0, maxResults);
}

/**
 * Deterministic fact-check fallback that runs locally with zero external API keys,
 * combining live tracked RSS headline matching with known crypto/macro rumor classes.
 */
export function buildDeterministicRumorCheck(
  rawClaim: string,
  trackedItems: TrackedHeadlineLike[] = [],
  noteTh?: string
): RumorFactCheckResult {
  const claim = decodeHtmlEntities(rawClaim).trim();
  const lower = claim.toLowerCase();
  const checkedUtc = new Date().toISOString();

  const matched = matchTrackedHeadlines(claim, trackedItems, 4);
  const matchedHeadlines: FactCheckCitation[] = matched.map((m) => ({
    title: m.title,
    source: m.source,
    url: m.link,
  }));

  // 1. Check known high-impact crypto/macro rumor archetypes first
  const archetype = KNOWN_RUMOR_ARCHETYPES.find((arch) => arch.match(lower));
  if (archetype) {
    return {
      claim,
      verdict: archetype.verdict,
      verdictLabelTh:
        archetype.verdict === 'DEBUNKED_DENIED'
          ? 'ข่าวลือ / ถูกปฏิเสธแล้ว'
          : archetype.verdict === 'UNVERIFIED_RUMOR'
          ? 'ข่าวลือ / ยังไม่ยืนยัน'
          : 'รายงานตลาด',
      confidencePct: archetype.confidencePct,
      summaryTh: archetype.summaryTh,
      truthVsRumorTh: archetype.truthVsRumorTh,
      marketImpactTh: archetype.marketImpactTh,
      verifyNextStepsTh: archetype.verifyNextStepsTh,
      matchedHeadlines,
      webCitations: [],
      engine: 'deterministic_rules',
      model: 'local-rumor-engine-v1',
      checkedUtc,
      noteTh,
    };
  }

  // 2. Otherwise derive verdict from matched live headlines + claim text patterns
  const hasDebunkMatch = matched.some((m) => {
    const v = m.verificationStatus ?? classifyNewsVerification(m).status;
    return v === 'DEBUNKED_DENIED';
  });
  const hasOfficialMatch = matched.some((m) => {
    const v = m.verificationStatus ?? classifyNewsVerification(m).status;
    return v === 'OFFICIAL_VERIFIED';
  });
  const claimAssessment = classifyNewsVerification({ title: claim, source: 'User Query', tier: 3 });

  if (hasDebunkMatch || claimAssessment.status === 'DEBUNKED_DENIED') {
    return {
      claim,
      verdict: 'DEBUNKED_DENIED',
      verdictLabelTh: 'ข่าวลือ / ถูกปฏิเสธแล้ว',
      confidencePct: hasDebunkMatch ? 82 : 68,
      summaryTh:
        'ตรวจพบสัญญาณการปฏิเสธหรือหักล้างกระแสข่าวนี้ในฟีดข่าวสด — มีแนวโน้มสูงว่าเป็นข่าวลือหรือข้อมูลคลาดเคลื่อน',
      truthVsRumorTh:
        'เนื้อหามีคำปฏิเสธ/ชี้แจงจากแหล่งข่าวหลัก ควรอ่านพาดหัวต้นทางที่เกี่ยวข้องด้านล่างเพื่อดูรายละเอียดคำปฏิเสธ',
      marketImpactTh:
        'ข่าวที่ถูกปฏิเสธมักทำให้ราคาดีดกลับสวนทางแรงเทขาย/แรงไล่ซื้อรอบแรก (Mean Reversion)',
      verifyNextStepsTh: [
        'เปิดอ่านข่าวที่เชื่อมโยงด้านล่างเพื่อเช็กคำแถลงต้นทาง',
        'สังเกตว่าราคาตลาดหลักเริ่มฟื้นกลับสู่ระดับก่อนข่าวออกแล้วหรือยัง',
      ],
      matchedHeadlines,
      webCitations: [],
      engine: 'deterministic_rules',
      model: 'local-rumor-engine-v1',
      checkedUtc,
      noteTh,
    };
  }

  if (hasOfficialMatch) {
    return {
      claim,
      verdict: 'OFFICIAL_VERIFIED',
      verdictLabelTh: 'ยืนยันทางการ',
      confidencePct: 80,
      summaryTh:
        'พบข้อมูลจากแหล่งทางการหรือปฏิทินเศรษฐกิจระดับ Tier 1 ที่สอดคล้องกับประเด็นนี้ในฟีดข่าวสด',
      truthVsRumorTh:
        'มีเอกสารหรือประกาศจากแหล่งระดับ Tier 1 รองรับ แต่ยังควรตรวจตัวเลขจริง (Actual vs Consensus) ก่อนลงน้ำหนักพอร์ต',
      marketImpactTh:
        'ข่าวทางการที่ยืนยันแล้วมักสร้างทิศทางต่อเนื่องได้นานกว่าข่าวลือรายชั่วโมง',
      verifyNextStepsTh: [
        'เช็กพาดหัวระดับ Tier 1 ที่ระบบดึงมาด้านล่าง',
        'เทียบทิศทางกับโครงสร้างราคาและเทรนด์ในห้องอินดิเคเตอร์',
      ],
      matchedHeadlines,
      webCitations: [],
      engine: 'deterministic_rules',
      model: 'local-rumor-engine-v1',
      checkedUtc,
      noteTh,
    };
  }

  return {
    claim,
    verdict: 'UNVERIFIED_RUMOR',
    verdictLabelTh: 'ข่าวลือ / ยังไม่ยืนยัน',
    confidencePct: matched.length > 0 ? 64 : 52,
    summaryTh:
      matched.length > 0
        ? `พบข่าวที่เกี่ยวข้อง ${matched.length} รายการในฟีดสด แต่ยังไม่พบแถลงการณ์ยืนยันระดับทางการ (Tier 1)`
        : 'ยังไม่พบประกาศยืนยันจากแหล่งข่าวการเงินและคริปโตหลักที่ระบบติดตามอยู่ในขณะนี้ — ถือเป็นข่าวที่ยังไม่ยืนยันไว้ก่อน',
    truthVsRumorTh:
      'เมื่อยังไม่มีประกาศจากหน่วยงานต้นทาง (SEC, Fed, บริษัทต้นเรื่อง หรือสำนักข่าว Tier 1 อย่างน้อย 2 แห่ง) ควรตีความเป็นกระแสข่าวลือหรือข่าวที่กำลังพัฒนา',
    marketImpactTh:
      'ข่าวที่ยังไม่ยืนยันอาจกระตุ้นความผันผวนระยะสั้นและกิน Stop Loss ทั้งสองฝั่ง ควรลดขนาดไม้หรือรอการยืนยันก่อน',
    verifyNextStepsTh: [
      'ตรวจสอบประกาศต้นทางจากเว็บไซต์/บัญชีทางการขององค์กรที่ถูกพาดพิง',
      'รอให้สำนักข่าวระดับ Tier 1–2 (Reuters, Bloomberg, The Block, CNBC) รายงานยืนยันตรงกันอย่างน้อย 2 แห่ง',
      'หากตั้งค่า GEMINI_API_KEY ใน Settings > Secrets ระบบจะเปิด Google Search Grounding ตรวจข่าวสดข้ามเว็บให้อัตโนมัติ',
    ],
    matchedHeadlines,
    webCitations: [],
    engine: 'deterministic_rules',
    model: 'local-rumor-engine-v1',
    checkedUtc,
    noteTh,
  };
}
