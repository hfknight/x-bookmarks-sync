import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

// The interceptor and pagination scripts run inside X's page as template-literal strings on a class
// that needs Obsidian at runtime, so read them out of the source and run them against a stub page.
const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '..', 'obsidian-plugin', 'view.ts'), 'utf8');
const scriptOf = (method: string): string => {
  const m = new RegExp(`private ${method}\\(\\): string \\{\\s*return \`([\\s\\S]*?)\`;\\r?\\n\\s*\\}`).exec(source);
  assert.ok(m, `could not find ${method}`);
  return (0, eval)('`' + m![1] + '`') as string;
};

let passed = 0;
const check = (label: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${label}`);
};

type Page = Record<string, any>;
type Sent = { url: string; headers: Record<string, string> };

function makePage(pages: unknown[]): { win: Page; sent: Sent[] } {
  const sent: Sent[] = [];
  let next = 0;
  const win: Page = {
    document: { cookie: 'ct0=freshcsrf' },
    fetch: async (url: string, init?: { headers?: Record<string, string> }) => {
      sent.push({ url, headers: init?.headers ?? {} });
      const body = JSON.stringify(pages[Math.min(next++, pages.length - 1)]);
      const resp = { status: 200, json: async () => JSON.parse(body), text: async () => body, clone: () => resp };
      return resp;
    },
  };
  class XHR {
    open() {}
    setRequestHeader() {}
    send() {}
    addEventListener() {}
  }
  win.window = win;
  win.XMLHttpRequest = XHR;
  win.URL = URL;
  win.JSON = JSON;
  const ctx = vm.createContext(win);
  vm.runInContext(scriptOf('getInterceptorScript'), ctx);
  vm.runInContext(scriptOf('getPaginationScript'), ctx);
  return { win, sent };
}

// --- X's Relay-shape response. Field names recorded from live responses (Nov 2026); values invented.
const relayUser = { result: { __typename: 'User', core: { name: 'Alice', screen_name: 'alice' }, rest_id: '42' } };
const relayEntry = (id: string, tweet: Record<string, unknown>, wrap = false) => {
  const result = { __typename: 'Tweet', rest_id: id, core: { user_results: relayUser }, legacy: { entities: {}, lang: 'en' },
    details: { full_text: `tweet ${id}` }, url_entities: [], media_entities2: [], ...tweet };
  return {
    entry_id: `tweet-${id}`,
    sort_index: id,
    content: {
      __typename: 'TimelineTimelineItem',
      content: { __typename: 'TimelineTweet', tweet_results: { id: 'opaque', rest_id: id,
        result: wrap ? { __typename: 'TweetWithVisibilityResults', tweet: result } : result } },
    },
  };
};
const relayCursor = (kind: string, value: string) => ({
  entry_id: `cursor-${kind.toLowerCase()}-1`,
  sort_index: '1',
  content: { __typename: 'TimelineTimelineCursor', cursor_type: kind, value },
});
const relayPage = (...entries: unknown[]) => ({
  data: { bookmark_timeline_v2: { timeline: { id: 'x', response_objects: {}, instructions: [{ __typename: 'TimelineAddEntries', entries }] } } },
});

const QUOTED_ID = '2000000000000000099';
const relayPage1 = relayPage(
  relayCursor('Top', 'TOPCURSOR'),
  relayEntry('2000000000000000003', {
    details: { full_text: 'read https://t.co/link now https://t.co/media' },
    url_entities: [{ url: 'https://t.co/link', expanded_url: 'https://example.com/post', display_url: 'example.com/post' }],
    media_entities2: [
      { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/PHOTO.jpg' },
      { type: 'video', media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/POSTER.jpg' },
    ],
    quoted_tweet_results: { rest_id: QUOTED_ID, result: { __typename: 'Tweet', rest_id: QUOTED_ID, core: { user_results: relayUser }, details: { full_text: 'the quote' } } },
  }),
  relayEntry('2000000000000000002', {
    details: { full_text: 'truncated pre https://t.co/note' },
    note_tweet: { note_tweet_results: { result: { text: 'the whole long post https://t.co/note', entity_set: { urls: [{ url: 'https://t.co/note', expanded_url: 'https://example.com/note' }] } } } },
  }, true),
  relayCursor('Bottom', 'BOTTOM1'),
);
const relayPage2 = relayPage(relayEntry('2000000000000000001', {}), relayCursor('Top', 'TOP2'), relayCursor('Bottom', 'BOTTOM2'));
const relayEmpty = relayPage(relayCursor('Top', 'TOP3'), relayCursor('Bottom', 'BOTTOM3'));

const RELAY_URL = 'https://api.x.com/graphql/abc/bookmarksQuery?variables=' +
  encodeURIComponent(JSON.stringify({ count: 20, cursor: 'OLD', __relay_internal__pv__x: true }));
const HEADERS = { authorization: 'Bearer b', 'x-client-transaction-id': 'tx', 'x-csrf-token': 'stale' };

const walk = async (win: Page, cursor: string | null) =>
  JSON.parse(await (win.__xbsFetchBookmarkPage(cursor) as Promise<string>)) as
    { status: number; cursor: string | null; ids: string[]; newCount: number; error?: string };

(async () => {
  console.log('Relay-shape responses (api.x.com/graphql/…/bookmarksQuery)');
  {
    const { win, sent } = makePage([relayPage2, relayPage1, relayPage2, relayEmpty]);
    await win.fetch(RELAY_URL, { headers: HEADERS }); // X's own page load, through the hook
    await new Promise(resolve => setImmediate(resolve));
    check('captures the request as the replay template', () => assert.equal(win.__xbsReqTemplate.url, RELAY_URL));

    win.__xbsApiCollected = {};
    win.__xbsOrder = {};
    win.__xbsSawItems = false;
    const p1 = await walk(win, null);
    const c = win.__xbsApiCollected as Record<string, Record<string, unknown>>;

    check('replay: keeps variables, drops cursor/tx id, adds no undeclared variable, refreshes csrf', () => {
      const req = sent[1];
      const vars = JSON.parse(new URL(req.url).searchParams.get('variables')!) as Record<string, unknown>;
      assert.equal(vars.count, 100);
      assert.equal(vars.cursor, undefined);
      assert.equal(vars.__relay_internal__pv__x, true);
      assert.equal('includePromotedContent' in vars, false);
      assert.equal(req.headers['x-client-transaction-id'], undefined);
      assert.equal(req.headers['x-csrf-token'], 'freshcsrf');
    });
    check('follows the Bottom cursor, not Top', () => assert.equal(p1.cursor, 'BOTTOM1'));
    check('page ids come from entries, cursors excluded', () =>
      assert.deepEqual(p1.ids, ['2000000000000000003', '2000000000000000002']));
    check('quoted tweet is not collected as its own bookmark', () => assert.equal(c[QUOTED_ID], undefined));
    check('quote presence is flagged for the recovery pass', () => assert.equal(c['2000000000000000003'].hasQuote, true));
    check('text from details.full_text, url expanded, trailing media link stripped', () =>
      assert.equal(c['2000000000000000003'].text, 'read https://example.com/post now'));
    check('media_entities2 → images and video posters', () => {
      assert.deepEqual(c['2000000000000000003'].images, ['https://pbs.twimg.com/media/PHOTO.jpg?format=jpg&name=large']);
      assert.deepEqual(c['2000000000000000003'].videoPosters, ['https://pbs.twimg.com/ext_tw_video_thumb/POSTER.jpg?format=jpg&name=large']);
    });
    check('TweetWithVisibilityResults unwraps, note_tweet wins with its own entities', () => {
      assert.equal(c['2000000000000000002'].text, 'the whole long post https://example.com/note');
      assert.equal(c['2000000000000000002'].fromNote, true);
      assert.equal(c['2000000000000000002'].username, '@alice');
    });
    check('bookmark order is recorded from sort_index', () =>
      assert.equal(win.__xbsOrder['2000000000000000003'], '2000000000000000003'));
    check('a page with items does not latch end-of-list', () => assert.equal(!!win.__xbsSawEndOfList, false));

    const p2 = await walk(win, p1.cursor);
    assert.equal(p2.cursor, 'BOTTOM2');
    const p3 = await walk(win, p2.cursor);
    check('walk reaches 3 tweets, and a zero-item page latches end-of-list', () => {
      assert.equal(Object.keys(c).length, 3);
      assert.deepEqual(p3.ids, []);
      assert.equal(win.__xbsSawEndOfList, true);
    });
  }

  console.log('Template is chosen by response, not operation name');
  {
    const renamed = 'https://api.x.com/graphql/def/BookmarkTimeline?variables=' + encodeURIComponent(JSON.stringify({ count: 20 }));
    const folder = 'https://api.x.com/graphql/ghi/BookmarkFolderTimeline?variables=' + encodeURIComponent(JSON.stringify({ count: 20, bookmark_collection_id: '1' }));
    const folderPage = { data: { bookmark_collection_timeline: { timeline: relayPage2.data.bookmark_timeline_v2.timeline } } };
    const other = 'https://api.x.com/graphql/jkl/fetchNotificationBadgeCountsQuery?variables=%7B%7D';
    const { win } = makePage([{ data: { viewer: {} } }, folderPage, relayPage2]);
    const settle = () => new Promise(resolve => setImmediate(resolve)).then(() => new Promise(resolve => setImmediate(resolve)));
    await win.fetch(other, { headers: HEADERS });
    await settle();
    check('an unrelated GraphQL response is not the template', () => assert.equal(win.__xbsReqTemplate, undefined));
    await win.fetch(folder, { headers: HEADERS });
    await settle();
    check('a bookmark folder timeline is not the template', () => assert.equal(win.__xbsReqTemplate, undefined));
    await win.fetch(renamed, { headers: HEADERS });
    await settle();
    check('a renamed operation (BookmarkTimeline) is still captured', () => assert.equal(win.__xbsReqTemplate.url, renamed));
  }

  console.log('Only tweets from a bookmarks response are handed to capture');
  {
    const homeUrl = 'https://api.x.com/graphql/mno/HomeTimeline?variables=%7B%7D';
    const homePage = { data: { home: { home_timeline_urt: { instructions: [{ __typename: 'TimelineAddEntries', entries: [
      relayEntry('3000000000000000001', {}),
    ] }] } } } };
    const { win } = makePage([relayPage2, homePage]);
    const settle = () => new Promise(resolve => setImmediate(resolve)).then(() => new Promise(resolve => setImmediate(resolve)));
    await win.fetch(RELAY_URL, { headers: HEADERS }); // X's own bookmarks load
    await settle();
    // A sync resets the per-run order map after the page has loaded; bookmarks the page already
    // fetched must still count.
    win.__xbsOrder = {};
    await win.fetch(homeUrl, { headers: HEADERS }); // any other GraphQL traffic on the page
    await settle();
    check('the hook parses both responses', () =>
      assert.deepEqual(Object.keys(win.__xbsApiCollected).sort(), ['2000000000000000001', '3000000000000000001']));
    check('only the bookmark is returned for capture', () =>
      assert.deepEqual((win.__xbsBookmarkTweets() as { id: string }[]).map(t => t.id), ['2000000000000000001']));
  }

  console.log('Empty first page');
  {
    const { win } = makePage([relayEmpty]);
    win.__xbsReqTemplate = { url: RELAY_URL, headers: {} };
    const p = await walk(win, null);
    check('no items seen yet → not proof of end-of-list', () => {
      assert.deepEqual(p.ids, []);
      assert.equal(!!win.__xbsSawEndOfList, false);
    });
  }

  console.log('Legacy-shape responses (x.com/i/api/graphql/…/Bookmarks)');
  {
    const legacyEntry = (id: string) => ({
      entryId: `tweet-${id}`,
      sortIndex: id,
      content: {
        entryType: 'TimelineTimelineItem',
        itemContent: { tweet_results: { result: { __typename: 'Tweet', rest_id: id,
          core: { user_results: { result: { legacy: { name: 'Bob', screen_name: 'bob' } } } },
          legacy: { id_str: id, full_text: 'old https://t.co/a',
            entities: { urls: [{ url: 'https://t.co/a', expanded_url: 'https://example.com/a' }] },
            extended_entities: { media: [{ type: 'photo', url: 'https://t.co/m', media_url_https: 'https://pbs.twimg.com/media/OLD.jpg' }] } },
          quoted_status_result: { result: { rest_id: '1999', core: { user_results: { result: { legacy: { screen_name: 'q' } } } }, legacy: { id_str: '1999' } } } } } },
      },
    });
    const legacyPage = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [
      legacyEntry('1000000000000000001'), { entryId: 'cursor-bottom-1', sortIndex: '1', content: { entryType: 'TimelineTimelineCursor', cursorType: 'Bottom', value: 'LEGACYB' } },
    ] }] } } } };
    const url = 'https://x.com/i/api/graphql/abc/Bookmarks?variables=' + encodeURIComponent(JSON.stringify({ count: 20, includePromotedContent: true }));
    const { win, sent } = makePage([legacyPage]);
    await win.fetch(url, { headers: {} });
    await new Promise(resolve => setImmediate(resolve));
    win.__xbsApiCollected = {};
    const p = await walk(win, null);
    const c = win.__xbsApiCollected as Record<string, Record<string, unknown>>;
    check('still parsed, cursor still found, quote still skipped', () => {
      assert.equal(p.cursor, 'LEGACYB');
      assert.deepEqual(Object.keys(c), ['1000000000000000001']);
      assert.equal(c['1000000000000000001'].text, 'old https://example.com/a');
      assert.equal(c['1000000000000000001'].hasQuote, true);
      assert.deepEqual(c['1000000000000000001'].images, ['https://pbs.twimg.com/media/OLD.jpg?format=jpg&name=large']);
    });
    check('a variable the request does declare is still forced off', () => {
      const vars = JSON.parse(new URL(sent[1].url).searchParams.get('variables')!) as Record<string, unknown>;
      assert.equal(vars.includePromotedContent, false);
    });
  }

  console.log(`\n${passed} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
