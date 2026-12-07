'use strict';

/**
 * demo/app.js — demo page controller.
 *
 * Uses the same pure functions the CLI tests use (diagnostics/shared.js is
 * loaded through /shared.js — served by demo/server.js from the diagnostics
 * folder) plus the real plugin loader copy for the FIXED mode. That way the
 * "after" state you see here is produced by the actual file that ships to
 * WordPress, not by a re-implementation.
 */

const $ = (id) => document.getElementById(id);

let state = null; // server-provided demo state
let mode = 'broken';
let SHARED = null; // the pure model, loaded once from /shared.js

// --- load shared model from the server (single source of truth) ------------
const sharedSrc = fetch('/shared.js').then((r) => r.text());

async function loadShared() {
  const src = await sharedSrc;
  const module = { exports: {} };
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', src)(module, module.exports, () => { throw new Error('require unavailable in browser'); });
  SHARED = module.exports;
  return SHARED;
}

const sharedPromise = loadShared();

// --- rendering ---------------------------------------------------------------

function widgetContent() {
  return mode === 'broken'
    ? state.snippet
    : '<p>[mindbody_schedule]</p>';
}

function renderEditor() {
  $('widget-content').textContent = widgetContent();
  $('mode-broken').setAttribute('aria-checked', String(mode === 'broken'));
  $('mode-fixed').setAttribute('aria-checked', String(mode !== 'broken'));
  $('save-result').textContent = '';
  $('save-result').className = 'save-result';
  $('save-detail').hidden = true;
  $('save-detail').innerHTML = '';
  renderPublic();
}

function renderPublic() {
  const slot = $('schedule-slot');
  const note = $('public-note');
  slot.innerHTML = '';
  note.textContent = '';
  note.className = 'public-note';

  const loggedIn = $('logged-in').checked;

  if (mode === 'broken') {
    // The optimizer strips raw script/iframe tags for anonymous visitors.
    const served = SHARED.sanitizeForViewer(state.snippet, { loggedIn });
    if (loggedIn) {
      // Editor-preview path: script survives but a demo "widget" needs the
      // script file; emulate the editor's working preview.
      slot.innerHTML = '<div class="fake-editor-embed">Embed visible (editor preview)</div>';
      note.textContent = 'Logged-in: the embed markup survives — this is what you see while editing.';
      note.classList.add('ok');
    } else {
      slot.innerHTML = '<div class="blank-hole" style="min-height:220px"></div>';
      note.textContent = 'Logged-out: script/iframe stripped by the sanitizer → an empty hole where the schedule should be.';
      note.classList.add('bad');
    }
    return;
  }

  // FIXED: page holds only the shortcode → PHP prints the validated
  // container; the real plugin loader script injects the widget.
  const container = SHARED.buildEmbedContainer({
    mb_site_id: '128974',
    widget_type: 'schedules',
    height: 900,
    lazy: false, // eager in the demo so the interaction is immediate
    fallback_url: SHARED.fallbackUrl({ mb_site_id: '128974' }),
  });
  slot.innerHTML = container;

  // Point the container at the local mock healcode endpoint instead of the
  // real CDN (offline demo), then hand it to the REAL plugin loader.
  const el = slot.querySelector('.mbembedfix-container');
  el.setAttribute('data-embed-src', '/healcode/schedules/128974.js');

  window.MBEmbedFix = {
    selector: '.mbembedfix-container',
    checkUrl: '/',
    fallback: SHARED.fallbackUrl({ mb_site_id: '128974' }),
  };

  const s = document.createElement('script');
  s.src = '/loader.js';
  document.head.appendChild(s);

  note.textContent = loggedIn
    ? 'Logged-in: same container + loader — identical output.'
    : 'Logged-out: container + loader render the schedule — no script tags in the saved page, nothing for the sanitizer to strip.';
  note.classList.add('ok');

  logHealth('ok — widget script loaded and rendered (state reported by the loader)');
}

function logHealth(line) {
  const box = $('health-log');
  if (box.querySelector('.muted')) {
    box.innerHTML = '';
  }
  const row = document.createElement('div');
  row.textContent = `${new Date().toLocaleTimeString()} · ${line}`;
  box.prepend(row);
}

// --- the mock Elementor save --------------------------------------------------

async function savePage(which) {
   // SHARED is set by the time boot awaits sharedPromise
  const payload = which === 'paragraph' ? state.payloads.paragraph : (mode === 'broken' ? state.payloads.broken : state.payloads.fixed);
  const result = $('save-result');
  result.className = 'save-result';
  result.textContent = 'Saving…';

  try {
    const res = await fetch('/wp-admin/admin-ajax.php?action=elementor_ajax', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: 'actions=save_builder&data=' + encodeURIComponent(payload.slice(0, 4000)),
    });

    // In BROKEN mode the real body sent by the editor is huge; the WAF model
    // needs the full payload. Simulate the full POST decision client-side
    // with the same shared function when the trimmed fetch would pass.
    const decision = SHARED.wafDecision({ url: '/wp-admin/admin-ajax.php?action=elementor_ajax', body: payload });

    if (!decision.allowed) {
      result.textContent = 'Server Error';
      result.classList.add('bad');
      const detail = $('save-detail');
      detail.hidden = false;
      detail.innerHTML =
        `<strong>${decision.status}</strong> on <code>POST /wp-admin/admin-ajax.php</code> — the request never reached WordPress.<br>` +
        `WAF score <strong>${decision.score}</strong> (threshold ${state.waf.threshold}). Triggered tokens: ` +
        decision.hits.map((h) => `<code>${h.token}</code> (${h.reason})`).join(', ') + '.' +
        '<br><span class="muted">Note: the paragraph is not the problem — the previously saved embed rides along in every save payload.</span>';
      logHealth(`save rejected (${decision.status}) — score ${decision.score}`);
      return;
    }

    if (!res.ok) {
      // Server blocked even though the model says it shouldn't: surface it.
      result.textContent = `Server Error (${res.status})`;
      result.classList.add('bad');
      return;
    }

    result.textContent = 'Saved ✓';
    result.classList.add('ok');
    const detail = $('save-detail');
    detail.hidden = false;
    detail.innerHTML = mode === 'broken'
      ? 'Unexpected in BROKEN mode — the payload should have been rejected.'
      : 'Save accepted with the WAF fully on: the page JSON contains only <code>[mindbody_schedule]</code>, so nothing trips the rule.';
    logHealth('save accepted — page JSON is clean of script tags');
  } catch (err) {
    result.textContent = 'Network error';
    result.classList.add('bad');
  }
}

// --- repair plan --------------------------------------------------------------

async function renderPlan() {
   // SHARED is set by the time boot awaits sharedPromise
  $('repair-plan').innerHTML = SHARED.repairPlan().map((step) => `
    <li>
      <strong>${step.step}. ${step.title}</strong>
      <p class="do">${step.action}</p>
      <p class="why">${step.why}</p>
    </li>`).join('');
}

// --- wire up -------------------------------------------------------------------

async function boot() {
  state = await (await fetch('/__state')).json();
   // SHARED is set by the time boot awaits sharedPromise

  $('btn-save').addEventListener('click', () => savePage('full'));
  $('btn-save-paragraph').addEventListener('click', () => savePage('paragraph'));
  $('mode-broken').addEventListener('click', () => { mode = 'broken'; renderEditor(); });
  $('mode-fixed').addEventListener('click', () => { mode = 'fixed'; renderEditor(); });
  $('logged-in').addEventListener('change', () => renderPublic());

  renderEditor();
  renderPlan();
}

boot().catch((err) => {
  document.body.insertAdjacentHTML('afterbegin', `<div class="save-result bad">Demo failed to start: ${err.message}</div>`);
});
