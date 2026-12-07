#!/usr/bin/env node
'use strict';

/**
 * diagnostics/diagnose.js — reproducible diagnosis of the reported failure.
 *
 * Simulates, from the job post's facts alone:
 *   1. the Elementor editor saving the broken page (HTML widget containing
 *      the pasted MINDBODY embed) → WAF model rejects the save;
 *   2. the same editor saving a plain paragraph on a page that still holds
 *      the old embed in _elementor_data → rejected too ("even a simple
 *      paragraph" symptom);
 *   3. the public page render for a logged-out visitor → sanitizer strips
 *      the embed → blank section;
 *   4. the same three steps AFTER the fix → save passes (page JSON holds
 *      only the shortcode), frontend gets a working embed container.
 *
 * Then prints the hosting-level checklist (SiteGround Site Tools) and the
 * repair plan from shared.js. Exit code 0 unless a modeled step behaves
 * differently than the job described — i.e. the model must reproduce the
 * client's symptoms or the simulation itself is wrong.
 */

const shared = require('./shared');

// Realistic Elementor save payloads, condensed to what matters for the WAF
// model: size and the suspicious tokens. A production page JSON is 30–300 KB;
// we pad with genuine-looking section data to cross the inspection size.
function pageJson(contentsHtml) {
  const filler =
    '"sections":[{"id":"a1b2c3d","elType":"section","settings":{"_element_id":"","background_background":"classic"},' +
    '"elements":[{"id":"e4f5g6h","elType":"widget","widgetType":"heading","settings":{"title":"Schedule","align":"center"}}' +
    '],"isInner":false}],"settings":{"template":"default"},"version":"3.2x.x","widgets":{}';
  return (
    '{"actions":"save_builder","post_id":1234,' +
    '"data":{"content":' + JSON.stringify(contentsHtml) + ',' + filler +
    ',"pad":"' + 'x'.repeat(1200) + '"}}'
  );
}

const MINDBODY_SNIPPET = [
  '<script src="https://widgets.healcode.com/widgets/js/schedules/128974.js"></script>',
  '<iframe src="https://cart.mindbodyonline.com/link.html?token=xyz" width="100%" height="600"></iframe>',
].join('');

function outcome(label, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`  [${mark}] ${label}`);
  if (detail) {
    console.log(`        ${detail}`);
  }
  return ok;
}

let failures = 0;

console.log('='.repeat(72));
console.log('Elementor Pro "Server Error" + Mindbody schedule — diagnosis run');
console.log('='.repeat(72));

console.log('\n1) BEFORE THE FIX — symptoms as reported by the client');
const brokenSave = { url: '/wp-admin/admin-ajax.php?action=elementor_ajax', body: pageJson(MINDBODY_SNIPPET) };
const d1 = shared.wafDecision(brokenSave);
if (!outcome('page containing pasted Mindbody embed: editor save rejected', !d1.allowed,
  `WAF ${d1.allowed ? 'allowed' : 'blocked'} (score ${d1.score}) — rule sees: ${d1.hits.map((h) => h.token).join(', ')}`)) failures++;

const paragraphSave = { url: '/wp-admin/admin-ajax.php?action=elementor_ajax', body: pageJson('<p>Just a paragraph</p>' + MINDBODY_SNIPPET) };
const d2 = shared.wafDecision(paragraphSave);
if (!outcome('"just a paragraph" update STILL rejected (old embed still in page JSON)', !d2.allowed,
  'confirms the symptom: every save re-sends the stored embed HTML, so the paragraph is not the trigger')) failures++;

const stripped = shared.sanitizeForViewer(MINDBODY_SNIPPET, { loggedIn: false });
if (!outcome('logged-out visitor: embed stripped from public page', stripped.trim() === '',
  `served: ${stripped.length} chars of embed markup → blank section`)) failures++;

const editorView = shared.sanitizeForViewer(MINDBODY_SNIPPET, { loggedIn: true });
if (!outcome('logged-in editor preview: embed intact (why it "works in the editor")', editorView === MINDBODY_SNIPPET)) failures++;

console.log('\n2) AFTER THE FIX — page carries only [mindbody_schedule]');
const fixedSave = { url: '/wp-admin/admin-ajax.php?action=elementor_ajax', body: pageJson('<p>[mindbody_schedule]</p>') };
const d3 = shared.wafDecision(fixedSave);
if (!outcome('editor save now passes with the WAF fully on', d3.allowed,
  d3.allowed ? `payload score ${d3.score || 0} — nothing for the rule to key on` : `unexpected block (${d3.hits.map((h) => h.reason).join('; ')})`)) failures++;

const container = shared.buildEmbedContainer({ mb_site_id: '128974', widget_type: 'schedules', height: 900, lazy: true });
const okContainer = container.includes('data-embed-src="https://widgets.healcode.com/widgets/js/schedules/128974.js"')
  && container.includes('data-lazy="1"') && !container.includes('<script');
if (!outcome('frontend renders validated container + deferred script src', okContainer,
  'no raw <script> in page content; loader injects the widget script client-side')) failures++;

const parsed = shared.parseLegacySnippet(MINDBODY_SNIPPET);
if (!outcome('migration helper extracts site id + type from the old snippet', JSON.stringify(parsed) === JSON.stringify({ siteId: '128974', widgetType: 'schedules' }),
  `parsed: ${JSON.stringify(parsed)}`)) failures++;

console.log('\n3) HOSTING CHECKLIST (SiteGround Site Tools) — run before and after');
[
  'Staging or backup first (Site Tools → Devs → Staging / WP backup).',
  'Site Tools → Devs → Error Log: look for 403/500 entries on /wp-admin/admin-ajax.php at save time; note any mod_security rule id.',
  'Site Tools → Security → WAF: leave it ON. We remove the trigger (raw <script> in page JSON) instead of lowering security.',
  'If a rule id is reported: ask SiteGround support to add a scoped exception for that rule on admin-ajax.php — never disable the WAF site-wide.',
  'Site Tools → Speed → Caching: flush static cache once after the fix so logged-out pages rebuild with the container.',
].forEach((line, i) => console.log(`  ${i + 1}. ${line}`));

console.log('\n4) REPAIR PLAN');
for (const step of shared.repairPlan()) {
  console.log(`\n  Step ${step.step} — ${step.title}`);
  console.log(`    Do:    ${step.action}`);
  console.log(`    Why:   ${step.why}`);
}

console.log('\n' + '='.repeat(72));
if (failures > 0) {
  console.log(`MODEL MISMATCH: ${failures} step(s) did not reproduce the expected behavior.`);
  process.exit(1);
}
console.log('All modeled steps reproduced the reported symptoms, and pass after the fix.');
console.log('This is a simulation over the job facts — on the real site, evidence comes from');
console.log('the SiteGround error log first (step 3 above).');
