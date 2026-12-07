'use strict';

/**
 * demo/server.js — interactive, zero-dependency demo of the whole failure and
 * the whole fix, runnable without a WordPress site.
 *
 *   node demo/server.js          → http://localhost:8787/
 *
 * The page plays the role of the client's fitness-studio Schedule page. It
 * simulates, end to end:
 *
 *   BROKEN mode (the day the client wrote the job post):
 *     - "Save in Elementor" (top toolbar) POSTs the page JSON with the pasted
 *       MINDBODY <script>/<iframe> inside → the WAF model (diagnostics/shared.js,
 *       same functions the CLI uses) rejects it → editor shows "Server Error".
 *     - "View public page" renders the sanitized HTML for a logged-out visitor
 *       → the embed is stripped → blank section.
 *     - The toggle for logged-in/logged-out visitors shows exactly why it
 *       "works in the editor" but not publicly.
 *
 *   FIXED mode (after applying the plugin):
 *     - The page content is just [mindbody_schedule]; the save POST contains
 *       only that string → passes with the WAF on.
 *     - The public page renders the validated container and our real loader
 *       (a local copy of wordpress-plugin/assets/mbembedfix-loader.js) injects
 *       the widget script → the mock schedule appears, lazily, with a
 *       fallback link and a health ping if the script is blocked.
 *
 * Everything client-side talks to this server's mock endpoints:
 *   POST /wp-admin/admin-ajax.php    — Elementor save (WAF model applied)
 *   GET  /wp-admin/admin-ajax.php    — health ping from the loader (no-op here)
 *   GET  /healcode/schedules/:id.js  — the mock MINDBODY widget script
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const shared = require('../diagnostics/shared');

const PORT = Number(process.env.PORT || 8787);
const STRICT_WAF = process.argv.includes('--waf', 'strict') || process.argv.includes('--waf') && process.argv[process.argv.indexOf('--waf') + 1] === 'strict';

const ROOT = __dirname;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};


// The exact snippet the client had pasted into an Elementor HTML widget —
// served to the demo page so it plays with the same strings the real site had.
const MINDBODY_SNIPPET = [
  '<script src="https://widgets.healcode.com/widgets/js/schedules/128974.js"></script>',
  '<iframe src="https://cart.mindbodyonline.com/link.html?token=xyz" width="100%" height="600"></iframe>',
].join('');

// Builder for the mock Elementor save payload (page JSON). Exported to the
// demo page via /__state so client JS uses the exact server-side model.
function pageJson(contentsHtml) {
  const filler =
    '"sections":[{"id":"a1b2c3d","elType":"section","settings":{},"elements":[{"id":"e4f5g6h","elType":"widget","widgetType":"heading","settings":{"title":"Schedule"}},{"id":"h7i8j9k","elType":"widget","widgetType":"html","settings":{"html":' + JSON.stringify(contentsHtml) + '}}]}],"settings":{"template":"default"},"version":"3.21.0","pad":"' + 'x'.repeat(1400) + '"';
  return '{"actions":"save_builder","post_id":4120,"editor_post_id":4120,"data":{"content":' + JSON.stringify(contentsHtml) + ',' + filler + '}}';
}

const scheduleData = require('./schedule-data.json');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (status, type, body) => {
    res.writeHead(status, {
      'content-type': type,
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    });
    res.end(body);
  };

  // Elementor save (mock admin-ajax POST) — WAF model in front of it.
  if (req.method === 'POST' && url.pathname === '/wp-admin/admin-ajax.php') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const decision = shared.wafDecision({ url: req.url, body });
      if (!decision.allowed) {
        // SiteGround's WAF layer answers 500 to the editor; mod_security 403.
        // The Elementor UI shows the same "Server Error" either way.
        const status = STRICT_WAF ? 403 : 500;
        return send(status, 'application/json', JSON.stringify({
          success: false,
          error: 'waf_rejected',
          rule: 'sgwaf-modsec-like rule (simulated)',
          score: decision.score,
          hits: decision.hits,
        }));
      }
      return send(200, 'application/json', JSON.stringify({ success: true, config: { last_edited: new Date().toISOString() } }));
    });
    return;
  }

  // Health ping from the loader (AJAX endpoint the plugin registers in WP).
  if (req.method === 'GET' && url.pathname === '/wp-admin/admin-ajax.php' && url.searchParams.get('action') === 'mbembedfix_status') {
    const state = url.searchParams.get('state') || 'unknown';
    console.log(`[health] loader reported: ${state}`);
    return send(200, 'application/json', JSON.stringify({ success: true, state }));
  }

  // Demo state (mode + payloads) so the page and the server share one model.
  if (url.pathname === '/__state') {
    return send(200, 'application/json', JSON.stringify({
      waf: { strict: STRICT_WAF, threshold: shared.WAF_BLOCK_THRESHOLD },
      snippet: MINDBODY_SNIPPET,
      payloads: {
        broken: pageJson(MINDBODY_SNIPPET),
        paragraph: pageJson('<p>Just a paragraph</p>' + MINDBODY_SNIPPET),
        fixed: pageJson('<p>[mindbody_schedule]</p>'),
      },
      plan: shared.repairPlan(),
    }));
  }

  // Mock MINDBODY (healcode) widget script — what the loader injects.
  const heal = url.pathname.match(/^\/healcode\/(schedules|appointments|classes|enrollments)\/(\d+)\.js$/);
  if (heal) {
    const widgetType = heal[1];
    const siteId = heal[2];
    const payload = `(function(){
  "use strict";
  var data = ${JSON.stringify(scheduleData)};
  var host = document.querySelector('.mbembedfix-container[data-site-id="${siteId}"]');
  if (!host) return;
  var wrap = document.createElement('div');
  wrap.className = 'hc-widget hc-${widgetType}';
  wrap.innerHTML =
    '<div class="hc-tabs">' +
    data.days.map(function (d, i) { return '<button class="hc-tab" data-day="' + i + '"' + (i === 0 ? ' aria-pressed="true"' : '') + '>' + d.label + '</button>'; }).join('') +
    '</div><div class="hc-grid" role="table">' +
    data.days.map(function (d, i) {
      return '<div class="hc-day" data-day="' + i + '"' + (i === 0 ? '' : ' hidden') + '>' +
        '<h4 class="hc-day-title">' + d.label + ' <span>' + d.date + '</span></h4>' +
        d.classes.map(function (c) {
          return '<div class="hc-class"><div class="hc-time">' + c.time + '</div>' +
            '<div class="hc-name">' + c.name + '</div>' +
            '<div class="hc-coach">' + c.coach + '</div>' +
            '<a class="hc-book" href="' + data.bookUrl + '" target="_blank" rel="noopener noreferrer">Book</a></div>';
        }).join('') + '</div>';
    }).join('') +
    '</div>';
  host.appendChild(wrap);
  if (typeof host.setAttribute === 'function') host.setAttribute('data-widget-ready', '1');
  var tabs = wrap.querySelectorAll('.hc-tab');
  for (var i = 0; i < tabs.length; i++) {
    tabs[i].addEventListener('click', function () {
      var day = this.getAttribute('data-day');
      for (var j = 0; j < tabs.length; j++) tabs[j].setAttribute('aria-pressed', String(j === Number(day)));
      var panes = wrap.querySelectorAll('.hc-day');
      for (var k = 0; k < panes.length; k++) panes[k].hidden = String(k) !== day;
    });
  }
})();`;
    return send(200, TYPES['.js'], payload);
  }

  // The demo page loads the SAME pure model the CLI uses…
  if (url.pathname === '/shared.js') {
    return send(200, TYPES['.js'], fs.readFileSync(path.join(ROOT, '..', 'diagnostics', 'shared.js')));
  }
  // …and the REAL plugin loader file (no re-implementation in the demo).
  if (url.pathname === '/loader.js') {
    return send(200, TYPES['.js'], fs.readFileSync(path.join(ROOT, '..', 'wordpress-plugin', 'assets', 'mbembedfix-loader.js')));
  }

  // Static files.
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  file = path.normalize(file).replace(/^([/\\])+/, '');
  const abs = path.join(ROOT, file);
  if (!abs.startsWith(ROOT)) {
    return send(403, 'text/plain', 'forbidden');
  }
  fs.readFile(abs, (err, buf) => {
    if (err) {
      return send(404, 'text/plain', 'not found');
    }
    const type = TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    send(200, type, buf);
  });
});

server.listen(PORT, () => {
  console.log(`Elementor + Mindbody demo → http://localhost:${PORT}/`);
  console.log(`WAF mode: ${STRICT_WAF ? 'strict (403 replies)' : 'lenient (500 replies — what the editor shows as "Server Error")'}`);
  console.log('Try: toggle FIXED / BROKEN, save in the mock editor, then view the public page as logged-out visitor.');
});
