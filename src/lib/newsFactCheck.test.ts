import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicRumorCheck,
  classifyNewsVerification,
  decodeHtmlEntities,
  extractGoogleNewsPublisher,
  isMarketRelevantNews,
} from './newsFactCheck.ts';
import { buildNewsLifecycleReport } from './omegaEngine.ts';
import {
  curateNewsBatchWithGemini,
  factCheckRumorWithGemini,
  type GeminiClientLike,
} from './geminiBrain.ts';
import { analyzeScamPayload } from './quantCore.ts';

test('decodeHtmlEntities decodes hex, decimal, and named HTML entities cleanly', () => {
  const raw = 'Fed&#x2019;s &#x2018;higher-for-longer&#x2019; &amp; Bitcoin&apos;s rally &#8212; Q4';
  const decoded = decodeHtmlEntities(raw);
  assert.equal(decoded, "Fed’s ‘higher-for-longer’ & Bitcoin's rally — Q4");
  assert.ok(!decoded.includes('&#'));
  assert.ok(!decoded.includes('&apos;'));
});

test('isMarketRelevantNews blocks lifestyle/personal-advice fluff and keeps real market/crypto/rumor headlines', () => {
  assert.equal(isMarketRelevantNews('My brother is broke and asking for $20,000 — what should I do?'), false);
  assert.equal(isMarketRelevantNews('I retired at 45 with $1.2M. Should I leave it to my son?'), false);
  assert.equal(isMarketRelevantNews('Best running shoes for marathon training in 2026'), false);
  assert.equal(isMarketRelevantNews('How student loan autopay affects your credit score'), false);

  assert.equal(isMarketRelevantNews('Bitcoin falls 4% on viral quantum private key rumor before OpenAI denies claim'), true);
  assert.equal(isMarketRelevantNews('Federal Reserve holds interest rates steady as CPI cools'), true);
  assert.equal(isMarketRelevantNews('Gold climbs to record high amid tariff fears and Treasury yield drop'), true);
  assert.equal(isMarketRelevantNews('SEC approves spot Ethereum ETF options trading'), true);
});

test('extractGoogleNewsPublisher separates publisher suffix cleanly for Google News feeds', () => {
  const res = extractGoogleNewsPublisher(
    'OpenAI denies viral rumor that AI cracked Bitcoin private keys - The Block',
    'Google News Crypto'
  );
  assert.equal(res.cleanTitle, 'OpenAI denies viral rumor that AI cracked Bitcoin private keys');
  assert.equal(res.publisher, 'The Block');

  const nonGoogle = extractGoogleNewsPublisher('BTC - ETH spread widens', 'Decrypt');
  assert.equal(nonGoogle.cleanTitle, 'BTC - ETH spread widens');
  assert.equal(nonGoogle.publisher, 'Decrypt');
});

test('classifyNewsVerification distinguishes denials, unverified rumors, official Tier-1 releases, and press reports', () => {
  const denied = classifyNewsVerification({
    title: 'OpenAI denies viral rumor claiming it broke Bitcoin private keys',
    source: 'The Block',
    tier: 2,
  });
  assert.equal(denied.status, 'DEBUNKED_DENIED');
  assert.equal(denied.isRumorOrDebunk, true);

  const rumor = classifyNewsVerification({
    title: 'Unconfirmed rumor claims quantum breakthrough could crack Bitcoin keys',
    source: 'Crypto Social',
    tier: 3,
  });
  assert.equal(rumor.status, 'UNVERIFIED_RUMOR');
  assert.equal(rumor.isRumorOrDebunk, true);

  const official = classifyNewsVerification({
    title: 'FOMC Statement: Federal Reserve maintains federal funds target range',
    source: 'Federal Reserve',
    tier: 1,
  });
  assert.equal(official.status, 'OFFICIAL_VERIFIED');
  assert.equal(official.isRumorOrDebunk, false);

  const press = classifyNewsVerification({
    title: 'Bitcoin spot ETFs record $320M net inflows on Tuesday',
    source: 'The Block',
    tier: 2,
  });
  assert.equal(press.status, 'DEVELOPING_REPORT');
});

test('buildDeterministicRumorCheck identifies OpenAI/Bitcoin quantum key rumor and matches live headlines', () => {
  const tracked = [
    {
      title: 'OpenAI researchers deny claim that AI can crack Bitcoin secp256k1 private keys',
      source: 'Decrypt',
      link: 'https://decrypt.co/example',
      tier: 2,
      verificationStatus: 'DEBUNKED_DENIED' as const,
    },
  ];
  const res = buildDeterministicRumorCheck('OpenAI เจาะคีย์ Bitcoin ได้แล้วจริงไหม', tracked);
  assert.equal(res.verdict, 'DEBUNKED_DENIED');
  assert.ok(res.confidencePct >= 85);
  assert.equal(res.matchedHeadlines.length, 1);
  assert.match(res.truthVsRumorTh, /ECDSA|ควอนตัม/i);
});

test('buildNewsLifecycleReport computes rumorAndDebunkItems and decodes HTML entities', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const report = buildNewsLifecycleReport({
    nowMs,
    liveFeedsCount: 5,
    rawItems: [
      {
        title: 'OpenAI&#x2019;s team denies Bitcoin key hack hoax',
        source: 'The Block',
        tier: 2,
        publishedIso: '2026-12-25T10:00:00Z',
      },
      {
        title: 'Unverified rumor says major exchange faces insolvency',
        source: 'Cointelegraph',
        tier: 2,
        publishedIso: '2026-12-25T11:00:00Z',
      },
      {
        title: 'FOMC holds interest rates unchanged',
        source: 'Federal Reserve',
        tier: 1,
        publishedIso: '2026-12-25T08:00:00Z',
      },
    ],
  });

  assert.equal(report.rumorAndDebunkCount, 2);
  assert.equal(report.officialVerifiedCount, 1);
  assert.equal(report.items[0].title.includes('&#x2019;'), false);
});

test('factCheckRumorWithGemini uses Interactions API with google_search and extracts url_citation annotations', async () => {
  let capturedParams: Record<string, unknown> | null = null;
  const mockAi: GeminiClientLike = {
    models: {
      generateContent: async () => ({ text: '' }),
    },
    interactions: {
      create: async (params) => {
        capturedParams = params;
        return {
          output_text: JSON.stringify({
            verdict: 'DEBUNKED_DENIED',
            confidencePct: 95,
            summaryTh: 'ข่าวลือเรื่อง OpenAI เจาะคีย์ Bitcoin ไม่เป็นความจริงและถูกปฏิเสธแล้ว',
            truthVsRumorTh: 'ไม่มีหลักฐานการเจาะ ECDSA secp256k1 และต้นทางชี้แจงว่าเป็นการตีความผิด',
            marketImpactTh: 'เกิดแรงเทขายแพนิกสั้นๆ ก่อนราคาดีดกลับ',
            verifyNextStepsTh: ['เช็กประกาศทางการจาก OpenAI', 'ตรวจกระเป๋า On-chain'],
          }),
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: 'grounded',
                  annotations: [
                    {
                      type: 'url_citation',
                      url: 'https://www.theblock.co/post/example-bitcoin-quantum-denial',
                      title: 'Cryptographers debunk Bitcoin quantum rumor',
                    },
                  ],
                },
              ],
            },
          ],
        };
      },
    },
  };

  const result = await factCheckRumorWithGemini(
    { claim: 'OpenAI เจาะคีย์ Bitcoin จริงไหม' },
    mockAi
  );

  assert.equal(result.engine, 'gemini_grounded');
  assert.equal(result.verdict, 'DEBUNKED_DENIED');
  assert.equal(result.confidencePct, 95);
  assert.equal(result.webCitations.length, 1);
  assert.equal(result.webCitations[0].source, 'theblock.co');
  assert.ok(capturedParams);
  assert.equal(capturedParams['store'], false);
  assert.deepEqual(capturedParams['tools'], [{ type: 'google_search' }]);
});

test('curateNewsBatchWithGemini returns structured AI digest and per-headline verification updates', async () => {
  const report = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-25T12:00:00Z'),
    rawItems: [
      {
        id: 'n1',
        title: 'Viral claim suggests quantum hack on Bitcoin network',
        source: 'Decrypt',
        tier: 2,
        publishedIso: '2026-12-25T11:30:00Z',
      },
    ],
  });

  const mockAi: GeminiClientLike = {
    models: {
      generateContent: async () => ({ text: '' }),
    },
    interactions: {
      create: async () => ({
        output_text: JSON.stringify({
          headlineTh: 'ตลาดคริปโตผันผวนจากข่าวลือควอนตัมที่ยังไม่ยืนยัน ขณะที่มหภาคยังทรงตัว',
          rumorAlertTh: 'ระวังข่าวลือควอนตัมเจาะ Bitcoin ยังไม่มีการยืนยันทางการ',
          items: [
            {
              id: 'n1',
              verificationStatus: 'DEBUNKED_DENIED',
              factCheckNoteTh: 'ผู้เชี่ยวชาญยืนยันว่ายังไม่สามารถเจาะคีย์ Bitcoin ได้',
              aiSummaryTh: 'แรงขายสั้นจากข่าวลือ FUD ไม่ใช่ความเสียหายพื้นฐาน',
            },
          ],
        }),
      }),
    },
  };

  const curated = await curateNewsBatchWithGemini(report.items, mockAi);
  assert.equal(curated.digest.provider, 'gemini');
  assert.equal(curated.digest.status, 'ACTIVE');
  assert.equal(curated.updatesById['n1'].verificationStatus, 'DEBUNKED_DENIED');
  assert.match(curated.updatesById['n1'].aiSummaryTh, /FUD/);
});

test('analyzeScamPayload catches leetspeak phishing domains and crypto-doubling giveaways without false positives', () => {
  const phishing = analyzeScamPayload('https://binanc3-airdrop.xyz ส่ง 1 BTC รับคืน 2 BTC');
  assert.equal(phishing.verdict, 'HIGH_RISK');
  assert.ok(phishing.score >= 70);
  assert.ok(phishing.lookalikeDomains.length >= 1);

  const safeOfficial = analyzeScamPayload('ตรวจสอบราคาจาก https://binance.com และ https://set.or.th');
  assert.equal(safeOfficial.verdict, 'LOW_SIGNAL');
  assert.equal(safeOfficial.lookalikeDomains.length, 0);
});
