import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_ZONES,
  WORKSPACE_PAGES,
  MOBILE_QUICK_PAGES,
  buildHashRoute,
  parseHashRoute,
  getWorkspacePage,
  getHubChildPages,
  getSiblingPages,
  getActiveSidebarId,
  resolvePageId,
  searchWorkspacePages,
} from './pageRegistry.ts';

test('pageRegistry: every page has a unique ID, unique routePath, and valid zone', () => {
  const ids = new Set(WORKSPACE_PAGES.map((p) => p.id));
  const paths = new Set(WORKSPACE_PAGES.map((p) => p.routePath));
  assert.equal(ids.size, WORKSPACE_PAGES.length);
  assert.equal(paths.size, WORKSPACE_PAGES.length);

  const zoneIds = new Set(WORKSPACE_ZONES.map((z) => z.id));
  for (const page of WORKSPACE_PAGES) {
    assert.ok(zoneIds.has(page.zoneId), `Invalid zoneId ${page.zoneId} on ${page.id}`);
    assert.ok(page.routePath.startsWith('/'), `routePath must start with / on ${page.id}`);
    if (page.kind === 'tool') {
      assert.ok(page.parentHubId, `Tool page ${page.id} must declare a parentHubId`);
    }
  }
});

test('pageRegistry: hash URL routing round-trips cleanly including detail params and legacy aliases', () => {
  for (const page of WORKSPACE_PAGES) {
    const hash = buildHashRoute(page.id);
    const parsed = parseHashRoute(hash);
    assert.equal(parsed.pageId, page.id, `Round-trip failed for ${page.id} (${hash})`);
  }

  const deep = parseHashRoute(buildHashRoute('market_stocks', 'NVDA'));
  assert.equal(deep.pageId, 'market_stocks');
  assert.equal(deep.detailParam, 'NVDA');

  assert.equal(parseHashRoute('#/xray').pageId, 'portfolio_xray');
  assert.equal(parseHashRoute('').pageId, 'overview');
  assert.equal(parseHashRoute('#/unknown/path').pageId, 'overview');
  assert.equal(resolvePageId('lab_bots'), 'lab_indicators');
});

test('pageRegistry: Hub-and-Spoke hierarchy covers all 4 category hubs and siblings cleanly', () => {
  assert.equal(getHubChildPages('pulse').length, 5);
  assert.equal(getHubChildPages('portfolio').length, 5);
  assert.equal(getHubChildPages('market').length, 4);
  assert.equal(getHubChildPages('lab').length, 7);

  const siblings = getSiblingPages('portfolio_tax');
  assert.equal(siblings.length, 5);
  assert.equal(getActiveSidebarId('portfolio_tax'), 'portfolio');
  assert.equal(getActiveSidebarId('lab_paper'), 'lab_paper');
});

test('pageRegistry: search finds hubs and dedicated tools by Thai and English keywords', () => {
  const rumorHits = searchWorkspacePages('ข่าวลือ');
  assert.ok(rumorHits.some((p) => p.id === 'pulse_rumors'));

  const taxHits = searchWorkspacePages('FIRE');
  assert.ok(taxHits.some((p) => p.id === 'portfolio_tax'));

  const copilotHits = searchWorkspacePages('copilot');
  assert.ok(copilotHits.some((p) => p.id === 'copilot'));

  for (const id of MOBILE_QUICK_PAGES) {
    assert.equal(getWorkspacePage(id).id, id);
  }
});
