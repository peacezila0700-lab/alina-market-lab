import test from 'node:test';
import assert from 'node:assert/strict';
import { paginateItems, resolveNavigationRoute } from './navigationRouting';
import { MASTER_CATALOG_500 } from './masterCatalog500';

test('resolveNavigationRoute routes settings and 500-catalog deep links into system modal', () => {
  assert.deepEqual(resolveNavigationRoute('chart', 'backup_settings'), {
    kind: 'system_modal',
    modalTab: 'settings',
  });
  assert.deepEqual(resolveNavigationRoute('chart', 'blueprint_200'), {
    kind: 'system_modal',
    modalTab: 'catalog_500',
  });
});

test('resolveNavigationRoute resolves 5-room routes and redirects legacy routes cleanly', () => {
  assert.deepEqual(resolveNavigationRoute('portfolio', 'portfolios_rebalance'), {
    kind: 'tab',
    mainTab: 'portfolio',
    subTab: 'portfolios_rebalance',
  });
  assert.deepEqual(resolveNavigationRoute('paper', 'journal'), {
    kind: 'tab',
    mainTab: 'paper',
    subTab: 'journal',
  });
  assert.deepEqual(resolveNavigationRoute('market', 'safety_news'), {
    kind: 'tab',
    mainTab: 'market',
    subTab: 'safety_news',
  });
  // Legacy chart -> market
  assert.deepEqual(resolveNavigationRoute('chart', 'alpha_vault'), {
    kind: 'tab',
    mainTab: 'market',
    subTab: 'derivatives_vault',
  });
  assert.deepEqual(resolveNavigationRoute('chart'), {
    kind: 'tab',
    mainTab: 'market',
    subTab: 'chart_flow',
  });
  // Legacy lab -> lab or paper
  assert.deepEqual(resolveNavigationRoute('lab', 'scoreboard'), {
    kind: 'tab',
    mainTab: 'lab',
    subTab: 'scoreboard',
  });
  assert.deepEqual(resolveNavigationRoute('lab', 'paper'), {
    kind: 'tab',
    mainTab: 'paper',
    subTab: 'desk',
  });
  // Legacy invest -> portfolio or market
  assert.deepEqual(resolveNavigationRoute('invest', 'tax_fire'), {
    kind: 'tab',
    mainTab: 'portfolio',
    subTab: 'tax_fire',
  });
  assert.deepEqual(resolveNavigationRoute('invest', 'forensics_th'), {
    kind: 'tab',
    mainTab: 'market',
    subTab: 'stocks_forensics',
  });
  assert.deepEqual(resolveNavigationRoute('invest', 'gurus'), {
    kind: 'tab',
    mainTab: 'market',
    subTab: 'stocks_forensics',
  });
  assert.deepEqual(resolveNavigationRoute('today'), {
    kind: 'tab',
    mainTab: 'today',
    subTab: undefined,
  });
});

test('paginateItems clamps pages accurately across the full 500-item catalog', () => {
  const first = paginateItems(MASTER_CATALOG_500, 1, 25);
  assert.equal(first.totalPages, 20);
  assert.equal(first.items.length, 25);
  assert.equal(first.page, 1);
  assert.equal(first.startIndex, 0);
  assert.equal(first.endIndex, 25);

  const clampedHigh = paginateItems(MASTER_CATALOG_500, 999, 25);
  assert.equal(clampedHigh.page, 20);
  assert.equal(clampedHigh.items.length, 25);
  assert.equal(clampedHigh.endIndex, 500);

  const empty = paginateItems([], 3, 25);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.page, 1);
  assert.equal(empty.items.length, 0);
});
