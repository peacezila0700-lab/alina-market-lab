import type { MasterTargetTab } from './masterCatalog500';

export type AppRoomTab = 'today' | 'portfolio' | 'lab' | 'paper' | 'market';
export type MainTab = AppRoomTab;
export type SystemModalTab = 'settings' | 'catalog_500';
export type ChartMarketSubTab = 'chart_radar' | 'derivatives_macro' | 'alpha_vault';

export interface RouteResolution {
  kind: 'tab' | 'system_modal';
  mainTab?: AppRoomTab;
  subTab?: string;
  modalTab?: SystemModalTab;
}

/**
 * Pure route resolver for the 5-Room Mode Architecture ("1 ประตูต่อ 1 ห้อง จบในเพจเดียว").
 * Maps both direct AppRoomTab links and legacy 500-catalog MasterTargetTab deep links
 * cleanly into their single authoritative room without overlapping tabs.
 */
export function resolveNavigationRoute(
  tab: MasterTargetTab | AppRoomTab,
  sub?: string
): RouteResolution {
  if (tab === 'chart' && sub === 'backup_settings') {
    return { kind: 'system_modal', modalTab: 'settings' };
  }
  if (tab === 'chart' && sub === 'blueprint_200') {
    return { kind: 'system_modal', modalTab: 'catalog_500' };
  }

  if (tab === 'portfolio') {
    const validSub =
      sub === 'crash_matrix' ||
      sub === 'portfolios_rebalance' ||
      sub === 'money_mgmt' ||
      sub === 'tax_fire'
        ? sub
        : 'crash_matrix';
    return { kind: 'tab', mainTab: 'portfolio', subTab: validSub };
  }

  if (tab === 'paper') {
    const validSub = sub === 'journal' || sub === 'desk' ? sub : 'desk';
    return { kind: 'tab', mainTab: 'paper', subTab: validSub };
  }

  if (tab === 'market') {
    const validSub =
      sub === 'chart_flow' ||
      sub === 'stocks_forensics' ||
      sub === 'safety_news' ||
      sub === 'derivatives_vault'
        ? sub
        : 'chart_flow';
    return { kind: 'tab', mainTab: 'market', subTab: validSub };
  }

  // Legacy 'invest' routes map strictly to their authoritative room (Portfolio vs Market)
  if (tab === 'invest') {
    if (sub === 'wealth_plan') {
      return { kind: 'tab', mainTab: 'portfolio', subTab: 'portfolios_rebalance' };
    }
    if (sub === 'tax_fire') {
      return { kind: 'tab', mainTab: 'portfolio', subTab: 'tax_fire' };
    }
    if (sub === 'forensics_th') {
      return { kind: 'tab', mainTab: 'market', subTab: 'stocks_forensics' };
    }
    if (sub === 'dca_gold') {
      return { kind: 'tab', mainTab: 'portfolio', subTab: 'money_mgmt' };
    }
    if (sub === 'safety_news') {
      return { kind: 'tab', mainTab: 'market', subTab: 'safety_news' };
    }
    return { kind: 'tab', mainTab: 'market', subTab: 'stocks_forensics' };
  }

  // Legacy 'chart' routes map cleanly into Room #4 (Market & Charts)
  if (tab === 'chart') {
    if (sub === 'alpha_vault' || sub === 'derivatives_macro') {
      return { kind: 'tab', mainTab: 'market', subTab: 'derivatives_vault' };
    }
    return { kind: 'tab', mainTab: 'market', subTab: 'chart_flow' };
  }

  // 'lab' routes map into Room #2 (Bot Lab) except legacy 'paper' which redirects to Room #3
  if (tab === 'lab') {
    if (sub === 'paper') {
      return { kind: 'tab', mainTab: 'paper', subTab: 'desk' };
    }
    if (sub === 'scoreboard' || sub === 'pro_stress' || sub === 'squads' || sub === 'evolution' || sub === 'memory' || sub === 'squads_evolution' || sub === 'theories') {
      return { kind: 'tab', mainTab: 'lab', subTab: sub };
    }
    return { kind: 'tab', mainTab: 'lab', subTab: 'theories' };
  }

  return { kind: 'tab', mainTab: 'today', subTab: sub };
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/** Pure pagination helper for dense catalogs (e.g. 500-Capability Hub) */
export function paginateItems<T>(
  allItems: readonly T[],
  requestedPage: number,
  pageSize = 25
): PaginatedResult<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(allItems.length / safeSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage || 1)));
  const startIndex = (page - 1) * safeSize;
  const endIndex = Math.min(allItems.length, startIndex + safeSize);
  return {
    items: allItems.slice(startIndex, endIndex),
    page,
    totalPages,
    startIndex,
    endIndex,
  };
}
