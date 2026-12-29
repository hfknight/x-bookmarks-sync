import assert from 'node:assert';
import { canStartScheduledSync, normalizeAutoSyncInterval } from '../obsidian-plugin/scheduled-sync';
import type { ScheduledSyncReadiness } from '../obsidian-plugin/scheduled-sync';

const defaults: ScheduledSyncReadiness = {
  enabled: true,
  coverageProven: true,
  syncFromLast: true,
  forceFullScanOnNextSync: false,
  hasImportedBookmarks: true,
  activeView: true,
  windowFocused: true,
  documentVisible: true,
  bookmarksPage: true,
  scanning: false,
  importing: false,
  selectionOpen: false,
};

assert.equal(normalizeAutoSyncInterval(0), 0);
assert.equal(normalizeAutoSyncInterval('360'), 360);
assert.equal(normalizeAutoSyncInterval(30), 30);
assert.equal(normalizeAutoSyncInterval(15), 0);
assert.equal(normalizeAutoSyncInterval('invalid'), 0);

assert.equal(canStartScheduledSync(defaults), true);
for (const [key, value] of [
  ['enabled', false],
  ['coverageProven', false],
  ['syncFromLast', false],
  ['forceFullScanOnNextSync', true],
  ['hasImportedBookmarks', false],
  ['activeView', false],
  ['windowFocused', false],
  ['documentVisible', false],
  ['bookmarksPage', false],
  ['scanning', true],
  ['importing', true],
  ['selectionOpen', true],
] as const) {
  assert.equal(canStartScheduledSync({ ...defaults, [key]: value }), false, `${key} must block a scheduled scan`);
}

console.log('scheduled-sync: interval normalization and all safety gates passed');
