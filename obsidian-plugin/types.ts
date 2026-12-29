import { Platform } from 'obsidian';

export const VIEW_TYPE = 'x-bookmarks-webview';

// Dedicated Electron session partition for all plugin webviews (visible + hidden), isolating the
// X session from the rest of Obsidian. Effectively frozen — see docs/adr/0001-dedicated-session-partition.md;
// changing this string logs every existing user out again.
export const X_SESSION_PARTITION = 'persist:x-bookmarks-sync';

// Stock-Chrome user agent for all plugin webviews. X's login flow (the "Confirm your account" bot
// check in particular) silently rejects clients whose UA advertises Electron/Obsidian — see issue
// #8. Chrome's UA is frozen per-OS, so the only live part is the Chrome version, taken from the
// bundled Chromium via process.versions (always present — the plugin is desktop-only). Applied to
// every webview so the shared session presents one consistent identity.
declare const process: { versions: { chrome: string } };
const CHROME_OS_TOKEN = Platform.isMacOS ? 'Macintosh; Intel Mac OS X 10_15_7'
  : Platform.isWin ? 'Windows NT 10.0; Win64; x64'
  : 'X11; Linux x86_64';
export const X_WEBVIEW_UA =
  `Mozilla/5.0 (${CHROME_OS_TOKEN}) AppleWebKit/537.36 (KHTML, like Gecko) ` +
  `Chrome/${process.versions.chrome} Safari/537.36`;

export interface ArticleCard {
  url: string;
  title: string;
  excerpt: string;
}

export interface QuotedTweet {
  name: string;
  username: string;
  text: string;
  url: string;
  images?: string[];
  videoPosters?: string[];
}

export interface Tweet {
  id: string;
  name: string;
  username: string;
  text: string;
  url: string;
  article?: ArticleCard;
  images?: string[];
  // Poster-frame image URLs for video / animated_gif media (captured from the API,
  // rendered as a clickable thumbnail that links out to the tweet).
  videoPosters?: string[];
  // DOM showed a "Show more" affordance for this tweet — its extracted text is X's
  // truncated timeline preview, not the full body. Used to drive the recovery backstop.
  truncated?: boolean;
  // DOM showed a video/GIF player for this tweet. When set but videoPosters is empty,
  // the API interceptor missed the poster frame — drives the poster recovery backstop.
  hasVideo?: boolean;
  // An embedded quoted tweet, folded into the parent note. Populated by the syndication
  // recovery pass; the quote is never imported as its own bookmark.
  quoted?: QuotedTweet;
  // DOM/interceptor saw an embedded quoted tweet — drives the quote recovery pass
  // (parallel to hasVideo). High-recall flag; syndication is the authority on whether
  // a quote actually exists.
  hasQuote?: boolean;
  // Real title of a native X article shared as a post (its tweet text is just the article link).
  // Resolved from syndication so the note filename is meaningful instead of the raw article URL.
  articleTitle?: string;
}

export type FileNameFormat = 'date-author-title' | 'author-title' | 'date-title' | 'title-author';

export interface XBookmarksSyncData {
  importedIds: string[];
  defaultFolder: string;
  defaultTags: string[];
  fileNameFormat: FileNameFormat;
  lastSyncAt: string | null;
  lastShownVersion: string | null;
  forceFullScanOnNextSync: boolean;
  // Did the last capture prove it reached the end of the bookmarks list (X returned a page with
  // zero tweet entries)? The "Sync from last" waterline stops at the first fully-imported page,
  // which is only sound if everything below it was actually scanned — so the shortcut is gated on
  // this. False after any run that stopped without seeing the end, forcing one full scan to
  // re-establish the baseline. Internal bookkeeping; not exposed in the settings panel.
  coverageProven: boolean;
  // Last value used by the selection modal's "First N" button. Remembered because working through
  // a large backlog means repeating the same batch size many times. Internal; the modal input is
  // the only place it's set, so there's no settings-panel entry to disagree with.
  selectBatchSize: number;
  // The "Sync from last" checkbox, remembered. Set by the user ticking it, and by an import: taking
  // everything offered turns it on, leaving bookmarks behind turns it off, because the shortcut
  // would stop at exactly that leftover backlog and hide it. Persisted because the toolbar is
  // rebuilt on every view open, so otherwise a reload mid-backlog silently re-enables the shortcut.
  syncFromLast: boolean;
  // Screen name of the signed-in X account, cached from the most recent sync. Deliberately stale
  // (never probed live) — shown in the settings tab's signed-in indicator, and cleared on sign out.
  signedInHandle: string | null;
  // Optional periodic extraction. Zero disables it; scheduled runs only use a proven incremental
  // waterline and still open the ordinary selection modal rather than writing notes automatically.
  autoSyncIntervalMinutes: number;
}
