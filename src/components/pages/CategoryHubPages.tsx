import React from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatCurrencyFromUsd } from '../../lib/apiClient';
import { HubTemplate } from './HubTemplate';

// ==================== 1. PULSE HUB (ข่าว & เฝ้าระวัง) ====================
export const PulseHubPage: React.FC = () => {
  const ws = useWorkspace();
  const unread = ws.unreadAlertsCount;
  const activeRules = (ws.autoGuard?.rules || []).filter((r) => r.enabled).length;
  const liveNewsCount = ws.omega?.newsReport?.lingeringItems?.length ?? 0;
  const rumorCount = ws.rumorReplay?.entries?.length ?? 0;
  const falseDumpPct = ws.rumorReplay?.stats?.fakeOutOrMutedPct ?? 0;
  const upcomingCount = ws.omega?.newsReport?.upcoming48h?.length ?? 0;
  const nextEvent = ws.omega?.newsReport?.upcoming48h?.[0];
  const integrityChecks = ws.systemIntegrity?.checks || [];
  const integrityPassed = integrityChecks.filter((c) => c.ok).length;
  const integritySummary = ws.systemIntegrity
    ? ws.systemIntegrity.overallStatus === 'HEALTHY'
      ? 'ผ่านครบทุกจุด'
      : `ผ่าน ${integrityPassed}/${integrityChecks.length} จุด`
    : 'พร้อมตรวจเชิงลึก';

  return (
    <HubTemplate
      kicker="ใช้งานประจำวัน · ข่าว & เฝ้าระวัง"
      title="ศูนย์เฝ้าระวังและคัดกรองข่าวลือ"
      subtitle="ดูภาพรวมความเสี่ยงและข่าวที่ยังมีผลใน 5 วินาที แล้วค่อยกดเจาะเฉพาะหน้าที่ต้องการใช้งานเต็มจอ"
      points={[
        {
          label: 'แจ้งเตือนอัตโนมัติ (Watchdog)',
          value: unread > 0 ? `${unread} รายการใหม่` : 'ปกติ (0 วิกฤต)',
          statusLabel: unread > 0 ? 'ต้องเช็ก' : 'เฝ้าระวังทำงาน',
          tone: unread > 0 ? 'danger' : 'positive',
          subtext: `เปิดใช้งาน ${activeRules} กฎเฝ้าระวัง · ความสมบูรณ์ข้อมูลสด ${integritySummary}`,
        },
        {
          label: 'บัญชีตรวจข่าวลือ (Rumor Replay)',
          value: `${rumorCount} เรื่องที่ติดตาม`,
          statusLabel: rumorCount > 0 ? `${falseDumpPct}% ทุบหลอก` : 'พร้อมตรวจ',
          tone: 'warning',
          subtext: 'ย้อนดูราคาจริง 1 ชม. / 24 ชม. หลังข่าวลือเพื่อไม่ให้ตกใจขายหมูตามข่าวปั่น',
        },
        {
          label: 'ตัวเลขเศรษฐกิจ & ข่าวสด',
          value: `${liveNewsCount} ข่าวมีผล · ${upcomingCount} นัดหมาย`,
          statusLabel: nextEvent ? nextEvent.impact : 'อัปเดตล่าสุด',
          tone: 'neutral',
          subtext: nextEvent
            ? `นัดถัดไป: ${nextEvent.title}`
            : 'แยกข่าวที่ยังมีฤทธิ์ออกจากข่าวเก่าหมดอายุให้อัตโนมัติ',
        },
      ]}
      tools={[
        {
          pageId: 'pulse_alerts',
          title: 'เฝ้าระวังอัตโนมัติ & Integrity',
          metric: unread > 0 ? `${unread} เตือนใหม่` : `${activeRules} กฎทำงาน`,
          description: 'ตั้งกฎเตือนราคา VIX ข่าวลือ สั่งพักบอทอัตโนมัติเมื่อเกิดวิกฤต และเช็กคุณภาพฟีดข้อมูลสด',
        },
        {
          pageId: 'pulse_rumors',
          title: 'ตรวจข่าวลือ & ย้อนดูราคา (Rumor Replay)',
          metric: `${rumorCount} ข่าวลือ`,
          description: 'พิมพ์ข่าวลือให้ AI ช่วยตรวจสอบข้อเท็จจริง พร้อมตารางย้อนดูผลราคาจริงว่าลงจริงหรือทุบหลอก',
        },
        {
          pageId: 'pulse_news',
          title: 'ข่าวสดกำลังมีผล & คลังข่าวเก่า',
          metric: `${liveNewsCount} ข่าวสด`,
          description: 'คัดกรองเฉพาะข่าวการเงิน-คริปโตที่ยังมีผลต่อราคา แยกข่าวหมดฤทธิ์ออกชัดเจน',
        },
        {
          pageId: 'pulse_calendar',
          title: 'ข่าวชนกัน & ปฏิทินเศรษฐกิจ 48 ชม.',
          metric: `${upcomingCount} เหตุการณ์`,
          description: 'เช็กตารางตัวเลขสำคัญ (Jobless Claims, CPI, NFP, PMI) และสรุปประเด็นที่สื่อเห็นไม่ตรงกัน',
        },
        {
          pageId: 'pulse_radar',
          title: 'ช้อนหรือรอ & เรดาร์รายใหญ่',
          metric: ws.omega?.latestCycle?.smartMoneyScore ? `Smart ${ws.omega.latestCycle.smartMoneyScore}/100` : 'เรดาร์สด',
          description: 'ประเมินจังหวะช้อนซื้อหรือถือเงินสดรอก่อน ควบคู่สัญญาณกระแสเงินรายใหญ่และ Stablecoin Peg',
        },
      ]}
      onNavigate={ws.navigateTo}
      onAskAi={() =>
        ws.askCopilotWithContext(
          'ช่วยสรุป 3 ข่าวและข่าวลือที่สำคัญที่สุดตอนนี้ รวมถึงปฏิทินเศรษฐกิจใกล้ตัวที่ต้องระวังก่อนเทรด',
          'ข่าว & เฝ้าระวัง'
        )
      }
      askAiLabel="ให้ AI สรุปข่าว & ข่าวลือวันนี้"
    />
  );
};

// ==================== 2. PORTFOLIO HUB (พอร์ต & แผนการเงิน) ====================
export const PortfolioHubPage: React.FC = () => {
  const ws = useWorkspace();
  const vix = Number(
    ws.effectiveBootstrap?.macro_state?.vix || ws.effectiveBootstrap?.quotes?.VIX?.price || 0
  );
  const goldUsd = Number(ws.effectiveBootstrap?.quotes?.GOLD?.price || 0);
  const paperEq = Number(ws.paper?.equityUsd || 100_000);
  const regimeLabel = ws.effectiveBootstrap?.regime?.label_th || 'ประเมินสภาวะตลาดสด';
  const isBearishRegime = /ขาลง|bear|ผันผวนสูง|วิกฤต/i.test(regimeLabel);
  const riskTone: 'danger' | 'warning' | 'positive' =
    vix >= 25 ? 'danger' : vix >= 18 || isBearishRegime ? 'warning' : 'positive';
  const riskStatusLabel =
    vix >= 25 ? 'ผันผวนสูง' : vix >= 18 ? 'เฝ้าระวัง' : isBearishRegime ? 'ฝั่งขาลง' : 'ปกติ';

  return (
    <HubTemplate
      kicker="ใช้งานประจำวัน · พอร์ต & แผนการเงิน"
      title="ศูนย์จัดการพอร์ต ความเสี่ยง และภาษีไทย"
      subtitle="เลือกเปิดเครื่องมือเฉพาะทางแบบเต็มจอทีละตัว ไม่มีแท็บซ้อนหรือฟอร์มยาวปนกัน"
      points={[
        {
          label: 'สภาวะความเสี่ยงตลาดวันนี้',
          value: vix > 0 ? `VIX ${vix.toFixed(1)}` : regimeLabel,
          statusLabel: riskStatusLabel,
          tone: riskTone,
          subtext: `สภาวะหลัก: ${regimeLabel} · ใช้อ้างอิงปรับน้ำหนักสินทรัพย์ใน X-Ray และจำลองวิกฤต`,
        },
        {
          label: 'ทองคำโลก & อัตราแลกเปลี่ยน',
          value: goldUsd > 0 ? `$${goldUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : 'สด',
          statusLabel: `1 USD ≈ ${ws.usdThb.toFixed(2)} ฿`,
          tone: 'neutral',
          subtext: 'เชื่อมเข้าสูตรคำนวณทอง 96.5% ไทย, Half-Kelly และภาษีเงินได้ต่างประเทศ ม.41 อัตโนมัติ',
        },
        {
          label: 'มูลค่าพอร์ตจำลองอ้างอิง',
          value: formatCurrencyFromUsd(paperEq, ws.currency, ws.usdThb),
          statusLabel: ws.paper?.limits?.killSwitchActive ? 'Kill-Switch เปิด' : 'พร้อมซ้อม',
          tone: ws.paper?.limits?.killSwitchActive ? 'danger' : 'positive',
          subtext: 'ซิงก์ตัวเลขความเสี่ยงเข้าหน้า X-Ray พอร์ตตัวเองได้ทันที',
        },
      ]}
      tools={[
        {
          pageId: 'portfolio_xray',
          title: 'X-Ray สุขภาพพอร์ตตัวเอง & ปรับสมดุล',
          metric: '4 วิกฤตหลัก',
          description: 'กรอกสัดส่วนพอร์ตจริงเพื่อตรวจคะแนนสุขภาพ จำลองยอดติดลบยามวิกฤต และรับแผนปรับสมดุลอัตโนมัติ',
        },
        {
          pageId: 'portfolio_crash',
          title: 'จำลองวันตลาดร่วง 7 กลยุทธ์',
          metric: '7 สูตรรอด',
          description: 'เทียบ 7 กลยุทธ์รับมือวันตลาดพัง (DCA, ถือเงินสด, ทองคำ, เฮดจ์) กดเจาะรายวิกฤตเต็มจอ',
        },
        {
          pageId: 'portfolio_models',
          title: 'เทียบ 9 พอร์ตดังระดับโลก & HRP',
          metric: '9 โมเดล',
          description: 'เปรียบเทียบ All Weather, 60/40, Permanent Portfolio และ HRP Risk Parity พร้อมกราฟและสัดส่วน',
        },
        {
          pageId: 'portfolio_money',
          title: 'จัดการเงิน Kelly / ATR / ทองคำ 96.5%',
          metric: '3 เครื่องคิดเลข',
          description: 'คำนวณขนาดไม้ที่ปลอดภัยด้วยสูตร Half-Kelly, Turtle ATR และแปลงราคาทองคำแท่งไทย 96.5%',
        },
        {
          pageId: 'portfolio_tax',
          title: 'ภาษีไทย ม.41, กองทุน UCITS & แผน FIRE',
          metric: 'ไทย + เกษียณ',
          description: 'วางแผนภาษีเงินได้ต่างประเทศ ม.41, เปรียบเทียบกองทุน UCITS, ปลดหนี้ และเป้าหมายเกษียณ FIRE',
        },
      ]}
      onNavigate={ws.navigateTo}
      onAskAi={() =>
        ws.askCopilotWithContext(
          'ช่วยตรวจความเสี่ยงพอร์ตในสภาวะตลาดวันนี้ และแนะนำสัดส่วนกันชนเงินสด/ทองคำที่เหมาะสมให้หน่อย',
          'พอร์ต & แผนการเงิน'
        )
      }
      askAiLabel="ให้ AI ช่วยเช็กแผนพอร์ต"
    />
  );
};

// ==================== 3. MARKET HUB (ตลาด & วิจัยหุ้น) ====================
export const MarketHubPage: React.FC = () => {
  const ws = useWorkspace();
  const btc = ws.effectiveBootstrap?.quotes?.BTC;
  const spy = ws.effectiveBootstrap?.quotes?.SPY;
  const stocksCount = ws.investHub?.stock_fundamentals?.length ?? 21;
  const fundingAnnual = ws.effectiveBootstrap?.macro_state?.btc_funding_annualised_pct;

  return (
    <HubTemplate
      kicker="ใช้งานประจำวัน · ตลาด & วิจัยหุ้น"
      title="ศูนย์กราฟราคา คัดหุ้น และเช็กโกง"
      subtitle="แยกกราฟราคา, คัดหุ้น 6 เซียน, อนุพันธ์โลก และเครื่องมือเช็กสแกมเป็น 4 หน้าเต็มจอที่เปิดได้ในคลิกเดียว"
      points={[
        {
          label: 'Bitcoin & หุ้นสหรัฐฯ (S&P 500)',
          value: btc?.price ? `$${Number(btc.price).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : 'กำลังดึงสด',
          statusLabel:
            typeof btc?.chg_pct === 'number'
              ? `${btc.chg_pct >= 0 ? '+' : ''}${btc.chg_pct.toFixed(2)}%`
              : undefined,
          tone: typeof btc?.chg_pct === 'number' && btc.chg_pct < 0 ? 'danger' : 'positive',
          subtext: spy?.price
            ? `SPY $${Number(spy.price).toFixed(2)} (${Number(spy.chg_pct || 0) >= 0 ? '+' : ''}${Number(spy.chg_pct || 0).toFixed(2)}%)`
            : 'ราคาสดอัปเดตอัตโนมัติทุก 30 วินาที',
        },
        {
          label: 'จักรวาลคัดหุ้น & ตรวจงบ Forensics',
          value: `${stocksCount} หุ้นหลัก`,
          statusLabel: 'เลนส์ 6 เซียน',
          tone: 'neutral',
          subtext: 'กรองหุ้นสหรัฐฯ และหุ้นไทยพร้อมคะแนนงบ Forensics และกดเจาะรายตัวเต็มจอได้ทันที',
        },
        {
          label: 'อนุพันธ์โลก & Funding Rate',
          value:
            typeof fundingAnnual === 'number'
              ? `${fundingAnnual >= 0 ? '+' : ''}${fundingAnnual.toFixed(1)}%/ปี`
              : 'พร้อมตรวจสด',
          statusLabel: 'Deribit / OKX',
          tone: typeof fundingAnnual === 'number' && Math.abs(fundingAnnual) > 25 ? 'warning' : 'neutral',
          subtext: 'ติดตาม Deribit IV, Dark Pool DIX, Dealer GEX และความตึงเครียดระบบการเงิน',
        },
      ]}
      tools={[
        {
          pageId: 'market_charts',
          title: 'กราฟราคาแท่งเทียน & กระแสเงิน',
          metric: ws.selectedChartSymbol || 'BTC',
          description: 'เปิดกราฟราคาพร้อมเส้นค่าเฉลี่ย สัญญาณเทคนิค และกระแสเงินหมุนเวียนรายสินทรัพย์แบบเต็มจอ',
        },
        {
          pageId: 'market_stocks',
          title: 'คัดหุ้น 6 เซียน & ตรวจงบ Forensics',
          metric: `${stocksCount} หุ้น`,
          description: 'คัดกรองหุ้นพื้นฐานแกร่งด้วยเลนส์ 6 เซียน ตรวจความเสี่ยงแต่งงบ และกดดูรายตัวเต็มจอ',
        },
        {
          pageId: 'market_derivatives',
          title: 'อนุพันธ์โลก & คลัง Alpha Vault',
          metric: 'IV · DIX · GEX',
          description: 'ดู Deribit ATM IV, OKX Funding, Dark Pool DIX, Dealer GEX และดัชนี OFR/GPR ในหน้าเดียว',
        },
        {
          pageId: 'market_scam',
          title: 'เช็กโกง Anti-Scam & ตรวจโทเคน',
          metric: 'ตรวจทันที',
          description: 'วางข้อความ ลิงก์ชวนลงทุน หรือที่อยู่ Smart Contract เพื่อสแกนสัญญาณหลอกลวงก่อนโอนเงิน',
        },
      ]}
      onNavigate={ws.navigateTo}
      onAskAi={() =>
        ws.askCopilotWithContext(
          'ช่วยเปรียบเทียบสัญญาณตลาดตอนนี้ระหว่าง BTC, GOLD และ SPY พร้อมจุดแนวรับ-แนวต้านที่ต้องจับตา',
          'ตลาด & วิจัยหุ้น'
        )
      }
      askAiLabel="ให้ AI วิเคราะห์ตลาดตอนนี้"
    />
  );
};

// ==================== 4. LAB HUB (ห้องทดลอง & ซ้อมเทรด — แยกโซนชัดเจน) ====================
export const LabHubPage: React.FC = () => {
  const ws = useWorkspace();
  const paperEq = Number(ws.paper?.equityUsd || 100_000);
  const openPos = ws.paper?.positions?.length ?? 0;
  const botCount = ws.botRows.length || 80;
  const topBot = ws.botRows[0];
  const cyclesCount = ws.memory?.cycles?.length ?? 0;

  return (
    <HubTemplate
      kicker="โซนห้องทดลอง · แยกออกจากหน้าใช้งานประจำวัน"
      title="ห้องทดลองบอท อินดิเคเตอร์ และพอร์ตจำลอง"
      subtitle="พื้นที่สำหรับซ้อมเทรด ทดสอบ 80 อินดิเคเตอร์ รันวิวัฒนาการสูตร และทำ Stress Test โดยไม่รบกวนหน้าใช้งานประจำวัน"
      points={[
        {
          label: 'พอร์ตจำลอง (Paper OMS)',
          value: formatCurrencyFromUsd(paperEq, ws.currency, ws.usdThb),
          statusLabel: ws.paper?.limits?.killSwitchActive ? 'Kill-Switch เปิด' : `${openPos} ไม้ค้าง`,
          tone: ws.paper?.limits?.killSwitchActive ? 'danger' : 'positive',
          subtext: `Auto-Pilot: ${ws.paper?.autoPilot?.enabled ? 'เปิดทำงาน' : 'ปิดอยู่'} · คุมความเสี่ยงผ่าน Pre-Trade Gate`,
        },
        {
          label: 'ผู้นำตาราง 80 อินดิเคเตอร์',
          value: topBot ? `${topBot.name}` : `${botCount} ตัวพร้อมเทียบ`,
          statusLabel: topBot && typeof topBot.netReturnPct === 'number' ? `${topBot.netReturnPct >= 0 ? '+' : ''}${topBot.netReturnPct.toFixed(1)}%` : undefined,
          tone: 'neutral',
          subtext: 'เทียบ 30 อินดิเคเตอร์ปรับตัวได้ vs 50 ตัวมาตรฐาน กดดูกราฟไม้เข้า-ออกรายตัวเต็มจอ',
        },
        {
          label: 'ความจำการทดลอง (Lab Memory)',
          value: `${cyclesCount} รอบทดลอง`,
          statusLabel: 'Walk-Forward',
          tone: 'neutral',
          subtext: 'บันทึกผล Out-of-Sample และการทดสอบ Overfitting (PBO) ไว้ครบทุกชุด',
        },
      ]}
      tools={[
        {
          pageId: 'lab_paper',
          title: 'พอร์ตจำลอง (Paper Trade) & Auto-Pilot',
          metric: formatCurrencyFromUsd(paperEq, ws.currency, ws.usdThb),
          description: 'ซ้อมส่งคำสั่งซื้อขาย ตั้งขีดจำกัดความเสี่ยง เปิด-ปิด Auto-Pilot และปุ่ม Kill-Switch ฉุกเฉิน',
        },
        {
          pageId: 'lab_journal',
          title: 'สมุดบันทึกอคติการเทรด (Bias Journal)',
          metric: 'คุมวินัย 30 วัน',
          description: 'บันทึกเหตุผลก่อน-หลังเทรดเพื่อจับอคติ FOMO, ขายหมู หรือถัวขาดทุน',
        },
        {
          pageId: 'lab_indicators',
          title: 'ตารางเทียบ 80 อินดิเคเตอร์',
          metric: `${botCount} สูตร`,
          description: 'คัดเลือกอินดิเคเตอร์ตามสภาวะตลาด และกดเจาะดูกราฟไม้ซื้อ-ขายรายตัวแบบเต็มจอ',
        },
        {
          pageId: 'lab_theories',
          title: 'ห้องเรียน 14 ทฤษฎี & Quant Playground',
          metric: '14 ทฤษฎี',
          description: 'ทดลองคำนวณ Grid, Martingale, Pairs Trading และ Options Income แบบเห็นตัวเลขจริง',
        },
        {
          pageId: 'lab_squads',
          title: 'ทีมบอท วิวัฒนาการสูตร & ความจำระบบ',
          metric: `${cyclesCount} รอบ`,
          description: 'เปรียบเทียบทีมบอท รัน Genetic Evolution คัดสูตรรอด Out-of-Sample และตรวจความจำระบบ',
        },
        {
          pageId: 'lab_stress',
          title: 'สนาม Stress Test เชิงลึก (Pro Arena)',
          metric: 'Multi-Regime',
          description: 'ทดสอบกลยุทธ์ข้ามหลายสภาวะตลาด ตรวจค่า Slippage, Correlation และความเสี่ยง Overfitting',
        },
      ]}
      onNavigate={ws.navigateTo}
      onAskAi={() =>
        ws.askCopilotWithContext(
          'ช่วยสรุปผลเทียบอินดิเคเตอร์และทีมบอทที่เด่นที่สุดตอนนี้ พร้อมเตือนเรื่อง Overfitting ที่ต้องระวัง',
          'ห้องทดลอง & บอท'
        )
      }
      askAiLabel="ให้ AI วิเคราะห์ผลห้องทดลอง"
    />
  );
};
