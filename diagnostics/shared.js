'use strict';

/**
 * Shared diagnosis logic (pure functions, no I/O) used by:
 *  - diagnostics/diagnose.js  — the "why did the Elementor save 500?" report
 *  - demo/server.js           — the browser demo of the failure + the fix
 *  - tests/shared.test.cjs    — the unit suite
 *
 * The failure being modeled, exactly as reported in the job post:
 *  1. Widget renders in the Elementor editor but NOT on the public page.
 *  2. "Server Error" on every page update — even a plain paragraph.
 *
 * Root cause this models: the MINDBODY embed (<script>/<iframe> strings)
 * pasted into an Elementor HTML widget rides along inside the JSON POST the
 * editor sends to admin-ajax.php. A hosting WAF/mod_security rule sees a
 * large POST with raw script/iframe tags and responds 403/500 before
 * WordPress ever runs — so EVERY later save fails, including "just a
 * paragraph", because the payload still contains the previously-saved embed
 * HTML. The frontend never gets a working script because the sanitizer /
 * optimization path strips or mangles it for logged-out visitors.
 */

// ---------------------------------------------------------------------------
// WAF model
// ---------------------------------------------------------------------------

const SUSPICIOUS_TOKENS = [
  { token: '<script', weight: 10, reason: 'raw <script> tag in POST body' },
  { token: 'javascript:', weight: 6, reason: 'javascript: URI' },
  { token: '<iframe', weight: 8, reason: 'raw <iframe> tag in POST body' },
  { token: 'document.write', weight: 4, reason: 'DOM-writing script text' },
  { token: 'eval(', weight: 7, reason: 'eval() call' },
  { token: 'onerror=', weight: 5, reason: 'inline error handler' },
];

/** Score threshold above which the modeled WAF rejects the request. */
const WAF_BLOCK_THRESHOLD = 10;

/** POST bodies above this size (bytes, UTF-16 chars as proxy) get inspected. */
const WAF_INSPECT_MIN_SIZE = 1024;

/**
 * Score one POST body the way a paranoid WAF rule would: sum weights of
 * suspicious tokens; only bodies large enough (Elementor saves are 50 KB+)
 * get inspected at all.
 *
 * @param {string} body - raw POST body (Elementor sends JSON).
 * @returns {{score: number, hits: Array<{token: string, weight: number, reason: string}>}}
 */
function scorePostBody(body) {
  const hits = [];
  if (typeof body !== 'string' || body.length < WAF_INSPECT_MIN_SIZE) {
    return { score: 0, hits };
  }
  const hay = body.toLowerCase();
  for (const { token, weight, reason } of SUSPICIOUS_TOKENS) {
    const first = hay.indexOf(token);
    if (first !== -1) {
      hits.push({ token, weight, reason });
    }
  }
  const score = hits.reduce((n, h) => n + h.weight, 0);
  return { score, hits };
}

/**
 * WAF decision for an Elementor save request.
 *
 * @param {{url: string, body: string, method?: string}} req
 * @returns {{allowed: true} | {allowed: false, status: 403|500, score: number, hits: Array}}
 */
function wafDecision(req) {
  const isAjaxSave =
    typeof req.url === 'string' &&
    req.url.includes('admin-ajax.php') &&
    /action=elementor[^&]*|elementor[_-]?(ajax|save)|actions=save_builder/i.test(req.url + '&' + (req.body || ''));
  if (!isAjaxSave && !(req.method === 'POST' && /elementor/i.test(req.url))) {
    return { allowed: true };
  }
  const { score, hits } = scorePostBody(req.body || '');
  if (score >= WAF_BLOCK_THRESHOLD) {
    // mod_security habitually answers 403; SiteGround's WAF layer reports
    // 500 to the editor — both surface to the user as "Server Error".
    return { allowed: false, status: 403, score, hits };
  }
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// Sanitizer model — why the editor shows it but visitors don't
// ---------------------------------------------------------------------------

/**
 * Model the frontend content pipeline: an optimization/sanitizer layer strips
 * raw script tags from rendered content for logged-out visitors (caches are
 * usually built by a crawler/anonymous request). The editor preview path is
 * exempt (it renders through admin-ajax with the user's session).
 *
 * @param {string} html - saved page content
 * @param {{loggedIn: boolean}} viewer
 * @returns {string} HTML actually served to that viewer
 */
function sanitizeForViewer(html, viewer) {
  if (viewer && viewer.loggedIn) {
    return html; // editor preview / logged-in bypass
  }
  if (typeof html !== 'string') {
    return '';
  }
  // strip <script …>…</script>, <iframe …></iframe> entirely
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
}

// ---------------------------------------------------------------------------
// The fix: build clean container markup (mirrors wordpress-plugin/includes/embed-code.php)
// ---------------------------------------------------------------------------

const VALID_WIDGET_TYPES = ['schedules', 'appointments', 'classes', 'enrollments'];
const HEALCODE_SCRIPT_BASE = 'https://widgets.healcode.com/widgets/js/';

/**
 * @param {object} settings
 * @param {string} settings.mb_site_id - digits only
 * @param {string} [settings.widget_type] - one of VALID_WIDGET_TYPES
 * @param {number} [settings.height]
 * @param {boolean} [settings.lazy]
 * @param {string} [settings.fallback_url]
 */
function buildEmbedContainer(settings) {
  const s = settings || {};
  const siteId = String(s.mb_site_id || '').replace(/[^0-9]/g, '');
  const widgetType = VALID_WIDGET_TYPES.includes(s.widget_type) ? s.widget_type : 'schedules';
  let height = Number.parseInt(String(s.height ?? 900), 10);
  if (!Number.isFinite(height)) height = 900;
  height = Math.min(4000, Math.max(200, height));
  const lazy = s.lazy !== false && s.lazy !== undefined ? true : Boolean(s.lazy);
  const lazyAttr = lazy ? ' data-lazy="1"' : '';

  if (siteId === '') {
    return '<div class="mbembedfix-notice">Mindbody embed is not configured yet — set the MINDBODY site ID in Settings → Mindbody Embed.</div>';
  }

  const src = HEALCODE_SCRIPT_BASE + widgetType + '/' + siteId + '.js';
  return (
    '<div class="mbembedfix-container" style="min-height:' + height + 'px" ' +
    'data-widget-type="' + widgetType + '" data-site-id="' + siteId + '" ' +
    'data-embed-src="' + src + '"' + lazyAttr + '></div>'
  );
}

/**
 * @param {object} settings
 * @returns {string} MINDBODY classic "book now" fallback URL
 */
function fallbackUrl(settings) {
  const s = settings || {};
  if (s.fallback_url && /^https:\/\//i.test(String(s.fallback_url))) {
    return String(s.fallback_url);
  }
  const siteId = String(s.mb_site_id || '').replace(/[^0-9]/g, '');
  if (siteId === '') {
    return 'https://clients.mindbodyonline.com';
  }
  return 'https://clients.mindbodyonline.com/classic/main?studioid=' + siteId;
}

/**
 * Extract the healcode site id + widget type from a pasted embed snippet, so
 * migrating the old broken page is a copy → paste step, not archaeology.
 *
 * @param {string} snippet - old embed code pasted into Elementor
 * @returns {{siteId: string, widgetType: string|null} | null}
 */
function parseLegacySnippet(snippet) {
  if (typeof snippet !== 'string' || snippet.trim() === '') {
    return null;
  }
  const m = snippet.match(/widgets\.healcode\.com\/widgets\/js\/(schedules|appointments|classes|enrollments)\/(\d+)\.js/i)
    || snippet.match(/healcode\.com\/(schedules|appointments|classes|enrollments)\/(\d+)/i);
  if (!m) {
    return null;
  }
  return { siteId: m[2], widgetType: m[1].toLowerCase() };
}

/**
 * The whole repair recipe as one machine-readable plan (the demo renders it
 * step by step; diagnose.js prints it).
 *
 * @returns {Array<{step: number, title: string, action: string, why: string}>}
 */
function repairPlan() {
  return [
    {
      step: 1,
      title: 'Read the evidence before touching anything',
      action: "Site Tools → Devs → Error Log: confirm 403/500 lines on /wp-admin/admin-ajax.php with 'action=elementor' at the exact save timestamps; note the mod_security rule id if present.",
      why: 'Distinguishes a WAF rejection from a PHP fatal (a fatal prints a stack; a WAF rejection does not). The rest of the plan depends on which one it is.',
    },
    {
      step: 2,
      title: 'Make pages saveable again — remove the trigger, not the firewall',
      action: 'Move the MINDBODY <script> out of the Elementor HTML widget: install the plugin, copy the healcode snippet into Settings → Mindbody Embed (or paste [mindbody_schedule] into the widget), update the page — the save payload no longer contains raw script tags.',
      why: 'WAF rules key on script/iframe tokens in large POST bodies. With the embed payload gone from _elementor_data, saves pass with the firewall fully on. Never disable mod_security site-wide.',
    },
    {
      step: 3,
      title: 'Rebuild the public schedule for logged-out visitors',
      action: 'The shortcode/widget renders a validated container + our loader; the healcode script is injected on the frontend only, lazily, with a fallback link if a visitor-side blocker kills it.',
      why: 'The sanitizer/optimization path that strips raw scripts for anonymous visitors has nothing to strip: the page content holds only the shortcode, and the script is added by wp_enqueue + loader after render.',
    },
    {
      step: 4,
      title: 'Verify as an actual visitor',
      action: 'Private window, desktop + mobile: schedule renders; network tab shows exactly one healcode script per container; Elementor editor still saves a plain paragraph cleanly (regression check).',
      why: "The client's acceptance line was 'fully functioning public schedule, not merely fixing the server error' — so verification is done logged-out, both layouts, plus an editor regression test.",
    },
  ];
}

module.exports = {
  SUSPICIOUS_TOKENS,
  WAF_BLOCK_THRESHOLD,
  WAF_INSPECT_MIN_SIZE,
  VALID_WIDGET_TYPES,
  HEALCODE_SCRIPT_BASE,
  scorePostBody,
  wafDecision,
  sanitizeForViewer,
  buildEmbedContainer,
  fallbackUrl,
  parseLegacySnippet,
  repairPlan,
};
