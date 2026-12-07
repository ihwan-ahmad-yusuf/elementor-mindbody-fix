'use strict';

/**
 * Unit tests for the pure diagnosis/fix logic in diagnostics/shared.js.
 * Run: node --test tests/   (or npm test)
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const shared = require('../diagnostics/shared');

const MINDBODY_SNIPPET = [
  '<script src="https://widgets.healcode.com/widgets/js/schedules/128974.js"></script>',
  '<iframe src="https://cart.mindbodyonline.com/link.html?token=xyz" width="100%" height="600"></iframe>',
].join('');

// A realistic Elementor save payload: JSON with the page content embedded
// and enough padding to cross the WAF inspection size.
function pageJson(contentsHtml, pad = 1400) {
  return (
    '{"actions":"save_builder","post_id":4120,"data":{"content":' +
    JSON.stringify(contentsHtml) +
    ',"sections":[{"id":"a1b2c3d","elType":"section","elements":[{"id":"e4f5g6h","widgetType":"html","settings":{"html":' +
    JSON.stringify(contentsHtml) + '}}]}],"pad":"' + 'x'.repeat(pad) + '"}}'
  );
}

const SAVE_URL = '/wp-admin/admin-ajax.php?action=elementor_ajax';

// ---------------------------------------------------------------------------
// WAF model — the "Server Error"
// ---------------------------------------------------------------------------

test('save with pasted Mindbody embed is rejected (the reported "Server Error")', () => {
  const d = shared.wafDecision({ url: SAVE_URL, body: pageJson(MINDBODY_SNIPPET) });
  assert.equal(d.allowed, false);
  assert.equal(d.status, 403);
  assert.ok(d.score >= shared.WAF_BLOCK_THRESHOLD, `score ${d.score} >= threshold`);
  const tokens = d.hits.map((h) => h.token);
  assert.ok(tokens.includes('<script'));
  assert.ok(tokens.includes('<iframe'));
});

test('"just a paragraph" update is STILL rejected while the old embed lives in the page JSON', () => {
  const d = shared.wafDecision({ url: SAVE_URL, body: pageJson('<p>Just a paragraph</p>' + MINDBODY_SNIPPET) });
  assert.equal(d.allowed, false, 'the paragraph re-sends the stored embed → same server error');
});

test('after the fix (page holds only the shortcode) the save passes with the WAF on', () => {
  const d = shared.wafDecision({ url: SAVE_URL, body: pageJson('<p>[mindbody_schedule]</p>') });
  assert.equal(d.allowed, true);
  assert.equal(shared.scorePostBody(pageJson('<p>[mindbody_schedule]</p>')).score, 0, 'nothing suspicious in the payload');
});

test('non-Elementor POSTs with the same body are not judged by the Elementor rule', () => {
  const d = shared.wafDecision({ url: '/wp-json/wp/v2/pages/4120', body: pageJson(MINDBODY_SNIPPET) });
  assert.equal(d.allowed, true);
});

test('tiny bodies are never inspected (normal comment/paragraph saves stay fast and green)', () => {
  const d = shared.wafDecision({ url: SAVE_URL, body: '<p>hi</p><script>alert(1)</script>' });
  assert.equal(d.allowed, true, 'below WAF_INSPECT_MIN_SIZE the model does not fire');
});

test('scoring: weights accumulate and unknown bodies score 0', () => {
  assert.equal(shared.scorePostBody('').score, 0);
  assert.equal(shared.scorePostBody('x'.repeat(2000)).score, 0);
  const s = shared.scorePostBody(pageJson('<script>eval(' + 'x'.repeat(1200) + ')</script>'));
  assert.ok(s.score >= 10 + 7); // <script> + eval(
});

test('non-string and missing bodies are safe (no throw, score 0)', () => {
  assert.equal(shared.scorePostBody(null).score, 0);
  assert.equal(shared.scorePostBody(undefined).score, 0);
});

// ---------------------------------------------------------------------------
// Sanitizer model — "works in editor, blank for visitors"
// ---------------------------------------------------------------------------

test('logged-out visitor: script and iframe are stripped → blank section', () => {
  const out = shared.sanitizeForViewer(MINDBODY_SNIPPET, { loggedIn: false });
  assert.equal(out.trim(), '');
});

test('logged-in viewer (editor preview path): markup survives untouched', () => {
  const out = shared.sanitizeForViewer(MINDBODY_SNIPPET, { loggedIn: true });
  assert.equal(out, MINDBODY_SNIPPET);
});

test('sanitizer keeps surrounding content, only strips the embed tags', () => {
  const out = shared.sanitizeForViewer('<h2>Schedule</h2>' + MINDBODY_SNIPPET + '<p>See you in class.</p>', { loggedIn: false });
  assert.equal(out, '<h2>Schedule</h2><p>See you in class.</p>');
});

// ---------------------------------------------------------------------------
// Embed container builder — mirrors wordpress-plugin/includes/embed-code.php
// ---------------------------------------------------------------------------

test('container: attributes are validated, never interpolated raw', () => {
  const html = shared.buildEmbedContainer({ mb_site_id: '128974', widget_type: 'schedules', height: 900, lazy: true });
  assert.ok(html.includes('class="mbembedfix-container"'));
  assert.equal(html.includes('<script'), false, 'no raw script tag in the saved content — the core of the fix');
  assert.ok(html.includes('data-embed-src="https://widgets.healcode.com/widgets/js/schedules/128974.js"'));
  assert.ok(html.includes('data-site-id="128974"'));
  assert.ok(html.includes('data-lazy="1"'));
  assert.ok(html.includes('min-height:900px'));
});

test('container: site id garbage is reduced to digits (xss-shaped input cannot echo back)', () => {
  const html = shared.buildEmbedContainer({ mb_site_id: '" onmouseover="alert(1)', widget_type: 'schedules' });
  assert.equal(html.includes('" onmouseover='), false);
  assert.equal(html.includes('alert(1)'), false);
  // digits-only reduction salvages the literal digit → a valid, harmless site id
  assert.ok(html.includes('data-site-id="1"'));
  assert.ok(html.includes('data-embed-src="https://widgets.healcode.com/widgets/js/schedules/1.js"'));
});

test('container: unconfigured site renders a notice, not a broken embed', () => {
  const html = shared.buildEmbedContainer({ mb_site_id: '', widget_type: 'schedules' });
  assert.ok(html.includes('mbembedfix-notice'));
  assert.equal(html.includes('data-embed-src'), false);
});

test('container: unknown widget type falls back to schedules; height clamps to [200,4000]', () => {
  assert.ok(shared.buildEmbedContainer({ mb_site_id: '1', widget_type: 'DROP TABLE' }).includes('/schedules/1.js'));
  const low = shared.buildEmbedContainer({ mb_site_id: '1', height: 5 });
  const high = shared.buildEmbedContainer({ mb_site_id: '1', height: 99999 });
  assert.ok(low.includes('min-height:200px'));
  assert.ok(high.includes('min-height:4000px'));
});

test('container: lazy=false omits the lazy attribute', () => {
  const html = shared.buildEmbedContainer({ mb_site_id: '1', lazy: false });
  assert.equal(html.includes('data-lazy'), false);
});

// ---------------------------------------------------------------------------
// Fallback URL
// ---------------------------------------------------------------------------

test('fallback: derived MINDBODY classic URL from site id', () => {
  assert.equal(
    shared.fallbackUrl({ mb_site_id: '128974' }),
    'https://clients.mindbodyonline.com/classic/main?studioid=128974'
  );
});

test('fallback: explicit https URL wins; non-http schemes are ignored', () => {
  assert.equal(shared.fallbackUrl({ fallback_url: 'https://example.com/book' }), 'https://example.com/book');
  assert.ok(shared.fallbackUrl({ fallback_url: 'javascript:alert(1)' }).startsWith('https://clients.mindbodyonline.com'));
});

test('fallback: no site id → generic MINDBODY entry point', () => {
  assert.equal(shared.fallbackUrl({}), 'https://clients.mindbodyonline.com');
});

// ---------------------------------------------------------------------------
// Legacy snippet parser (migration helper)
// ---------------------------------------------------------------------------

test('parser: extracts site id + widget type from the real healcode script form', () => {
  assert.deepEqual(
    shared.parseLegacySnippet('<script src="https://widgets.healcode.com/widgets/js/schedules/128974.js"></script>'),
    { siteId: '128974', widgetType: 'schedules' }
  );
});

test('parser: accepts the non-script healcode form too', () => {
  assert.deepEqual(
    shared.parseLegacySnippet('<iframe src="https://healcode.com/appointments/4411" width="100%"></iframe>'),
    { siteId: '4411', widgetType: 'appointments' }
  );
});

test('parser: junk and empty input return null (no false migration)', () => {
  assert.equal(shared.parseLegacySnippet(''), null);
  assert.equal(shared.parseLegacySnippet('<p>nothing here</p>'), null);
  assert.equal(shared.parseLegacySnippet(null), null);
});

// ---------------------------------------------------------------------------
// Repair plan (the deliverable the client asked for: explain the root cause)
// ---------------------------------------------------------------------------

test('repair plan: four ordered, non-empty steps covering save-fix, embed, verification', () => {
  const plan = shared.repairPlan();
  assert.equal(plan.length, 4);
  assert.deepEqual(plan.map((s) => s.step), [1, 2, 3, 4]);
  for (const step of plan) {
    assert.ok(step.title.length > 5);
    assert.ok(step.action.length > 20);
    assert.ok(step.why.length > 20);
  }
  const joined = plan.map((s) => s.title + ' ' + s.action).join(' ').toLowerCase();
  assert.ok(joined.includes('error log'), 'plan must start from evidence');
  assert.ok(joined.includes('verify'), 'plan must include the logged-out verification the client asked for');
});
