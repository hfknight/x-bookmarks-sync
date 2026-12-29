export const AUTO_SYNC_INTERVAL_OPTIONS = [0, 30, 60, 360, 720, 1440] as const;

export type AutoSyncIntervalMinutes = typeof AUTO_SYNC_INTERVAL_OPTIONS[number];

export interface ScheduledSyncReadiness {
  enabled: boolean;
  coverageProven: boolean;
  syncFromLast: boolean;
  forceFullScanOnNextSync: boolean;
  hasImportedBookmarks: boolean;
  activeView: boolean;
  windowFocused: boolean;
  documentVisible: boolean;
  bookmarksPage: boolean;
  scanning: boolean;
  importing: boolean;
  selectionOpen: boolean;
}

export function normalizeAutoSyncInterval(value: unknown): AutoSyncIntervalMinutes {
  const minutes = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return AUTO_SYNC_INTERVAL_OPTIONS.find(option => option === minutes) ?? 0;
}

export function canStartScheduledSync(state: ScheduledSyncReadiness): boolean {
  return state.enabled
    && state.coverageProven
    && state.syncFromLast
    && !state.forceFullScanOnNextSync
    && state.hasImportedBookmarks
    && state.activeView
    && state.windowFocused
    && state.documentVisible
    && state.bookmarksPage
    && !state.scanning
    && !state.importing
    && !state.selectionOpen;
}
