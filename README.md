# Fix Elementor Pro “Server Error” + Embed Mindbody Schedule on WordPress

[![Tests](https://img.shields.io/badge/tests-node--test%2022%2F22-brightgreen)](#run-the-tests)
[![No dependencies](https://img.shields.io/badge/dependencies-none-blue)](#implementation-details)
[![WP](https://img.shields.io/badge/WordPress-6.0%2B%20·%20PHP%207.4%2B-21759b)](#the-wordpress-plugin)

Portfolio sample of the exact deliverable from a real Upwork job posting
($150, fitness studio on WordPress + Elementor Pro + OceanWP + SiteGround):

> “The Mindbody widget shows in the Elementor editor but not on the public page,
> and we get a **Server Error** on *every* page update — even adding a simple
> paragraph. Deliverable: a fully functioning public schedule for logged-out
> visitors on desktop + mobile, **plus a written explanation of the root cause**.”

> **Live demo (no WordPress site needed):** `node demo/server.js` → http://localhost:8787/
> — a simulated editor + public page where you can toggle BROKEN / FIXED and watch
> the save requests and the schedule react, powered by the same model the CLI uses
> and the real plugin loader file.

---

## The diagnosis (root cause, in one paragraph)

The Mindbody `<script>`/`<iframe>` embed had been pasted into an Elementor HTML
widget, so the raw script/iframe strings live **inside the page’s Elementor JSON**
(`_elementor_data`). Every editor save re-sends that whole JSON to
`admin-ajax.php`; a hosting WAF/mod_security rule (SiteGround serves thousands of
WordPress sites) scores the large POST with raw `<script>`/`<iframe>` tokens as an
injection attempt and rejects it **before WordPress runs** — the editor shows
“Server Error” no matter what you changed, because *the paragraph isn’t the
payload; the stored embed is*. Meanwhile the “works in the editor, blank on the
public page” symptom is the other half: the editor preview renders your session’s
markup as-is, but the optimizer/sanitizer/caching path strips raw script tags from
content served to **logged-out** visitors — exactly the people who need the schedule.

**The fix removes the trigger, it never disables the firewall:** the embed moves out
of page JSON into a small plugin — the page stores only `[mindbody_schedule]`, the
plugin prints a *validated* container (digits-only site id, whitelisted widget type,
clamped height — nothing script-shaped for a WAF to key on) and injects the real
healcode widget script client-side, on the frontend only, lazily, with a visible
fallback + admin-visible health status when a visitor-side blocker kills it.

## What’s in this repo

```
wordpress-plugin/            installable WordPress plugin (the fix itself)
  mindbody-embed-fix.php     loader (header, constants, requires)
  includes/
    settings.php             Settings → Mindbody Embed (validated save, nonce + caps)
    embed-code.php           MBEmbedFix_Embed_Code — the only thing that prints markup
    render.php               [mindbody_schedule] shortcode + frontend enqueue
    elementor-widget.php     native Elementor “Mindbody Schedule” widget
    health.php               ok/blocked/empty status endpoint + admin health box
  assets/
    mbembedfix-loader.js     frontend loader: lazy-inject, fallback link, health ping
    mbembedfix.css           container skeleton + fallback styles (no layout shift)
diagnostics/
  shared.js                  pure model: WAF scoring, sanitizer, container builder,
                             legacy-snippet parser, repair plan (unit-tested)
  diagnose.js                headless repro: 7 modeled steps must reproduce the job’s
                             reported symptoms, then pass after the fix
demo/
  server.js                  zero-dependency server: mock admin-ajax (WAF in front),
                             mock healcode widget endpoint, static hosting
  app.js · index.html · …    the interactive before/after page
tests/
  shared.test.cjs            node --test suite (22 tests)
INSTALL.md                   copy-paste installation on a real WordPress site
```

## Run the demo

```bash
node demo/server.js          # → http://localhost:8787/
```

Things to try, in order:

1. **BROKEN mode is default.** Press **Update** → the editor shows *Server Error*;
   the detail box shows the WAF score (18), the tokens that triggered it
   (`<script>`, `<iframe>`), and the modeled 403/500.
2. **“Try saving just a plain paragraph”** → *still* rejected: every save re-sends
   the stored embed. This is the client’s exact complaint, reproduced.
3. **View the public pane** → logged-out visitors get a stripped, empty section;
   tick *logged-in* → the embed “appears” (why it worked while editing).
4. **Switch to FIXED** → the widget content is now just `[mindbody_schedule]`.
   Save → accepted **with the WAF on**. The public pane renders the schedule
   through the *real* plugin loader (`wordpress-plugin/assets/mbembedfix-loader.js`,
   no re-implementation), lazy-safe, with day tabs and Book links; the health box
   records `ok` for the visitor and `save accepted` for the editor.

Headless version (CI-friendly): `npm run diagnose` → 7 assertions must reproduce
the reported symptoms and pass after the fix, or the exit code is 1.

## Run the tests

```bash
npm test          # node --test tests/
```

```
✔ save with pasted Mindbody embed is rejected (the reported "Server Error")
✔ "just a paragraph" update is STILL rejected while the old embed lives in the page JSON
✔ after the fix (page holds only the shortcode) the save passes with the WAF on
✔ non-Elementor POSTs with the same body are not judged by the Elementor rule
✔ tiny bodies are never inspected (normal comment/paragraph saves stay fast and green)
✔ scoring: weights accumulate and unknown bodies score 0
✔ non-string and missing bodies are safe (no throw, score 0)
✔ logged-out visitor: script and iframe are stripped → blank section
✔ logged-in viewer (editor preview path): markup survives untouched
✔ sanitizer keeps surrounding content, only strips the embed tags
✔ container: attributes are validated, never interpolated raw
✔ container: site id garbage is reduced to digits (xss-shaped input cannot echo back)
✔ container: unconfigured site renders a notice, not a broken embed
✔ container: unknown widget type falls back to schedules; height clamps to [200,4000]
✔ container: lazy=false omits the lazy attribute
✔ fallback: derived MINDBODY classic URL from site id
✔ fallback: explicit https URL wins; non-http schemes are ignored
✔ fallback: no site id → generic MINDBODY entry point
✔ parser: extracts site id + widget type from the real healcode script form
✔ parser: accepts the non-script healcode form too
✔ parser: junk and empty input return null (no false migration)
✔ repair plan: four ordered, non-empty steps covering save-fix, embed, verification
```

## Requirement → deliverable map

| Job-post requirement | Where it is delivered |
|---|---|
| Fix the “Server Error” on every Elementor save | Trigger (embed payload in page JSON) removed: `settings.php` stores the embed outside page content; `diagnose.js` step 2 + demo BROKEN→FIXED prove saves pass with the WAF fully on |
| Schedule must work for **logged-out** visitors | The page holds only the shortcode; the loader injects the healcode script client-side after render — nothing for the sanitizer/caching layer to strip (`render.php`, `assets/mbembedfix-loader.js`) |
| Desktop + mobile | Container is fluid, min-height reserved (no CLS); loader uses IntersectionObserver with immediate fallback; mock widget CSS collapses to two columns < 640px |
| Not merely an iframe hack | Native Elementor widget + shortcode, validated inputs (digits-only id, whitelisted type, clamped height), `noscript` + fallback link for blocked-script visitors |
| **Written explanation of the root cause** | This README §diagnosis, the demo’s step-by-step plan pane, and `diagnose.js`’ printed hosting checklist + repair plan (the exact deliverable text for the client) |

## Implementation details

- **No dependencies.** Plugin: plain PHP 7.4+, no libraries. Demo/tests: Node built-ins only.
- **One source of truth.** `diagnostics/shared.js` is the model used by the CLI, the
  demo server, *and* the browser demo; the PHP builder in
  `wordpress-plugin/includes/embed-code.php` mirrors `buildEmbedContainer` attribute
  for attribute, and the demo loads the plugin’s real `mbembedfix-loader.js` — the
  behavior you see demonstrated is the behavior that ships.
- **Fail loudly, not silently.** The loader reports `ok` / `blocked` / `empty` to the
  plugin’s (nopriv) AJAX endpoint; the settings screen shows the last visitor’s
  outcome — the difference between “it’s broken somewhere” and a diagnosis.
- **Security posture.** Nonce + `manage_options` on settings save; digits-only site
  id; widget type whitelist; height clamped; fallback URL forced https; the browser
  never receives an unvalidated string.
- **Honest simulation.** The demo does not pretend to be Elementor or MINDBODY; it
  models the documented request shapes (Elementor save JSON → `admin-ajax.php`,
  healcode widget script) with the reported symptom as the acceptance test. On a
  real site, evidence comes from SiteGround Site Tools → Devs → Error Log first —
  that ordering is step 1 of the repair plan, and the plan says why.

## Notes for the client’s site specifically (ascendfitnesslifestyle.com)

1. Backup/staging first (Site Tools → Devs → Staging or a WP backup).
2. Read the error log at the save timestamps — confirm the 403/500 on
   `admin-ajax.php` and note any mod_security rule id; that distinguishes a WAF
   rejection (this repo’s model) from a PHP fatal (different fix).
3. Install the plugin, paste the old healcode snippet into
   Settings → Mindbody Embed (the parser extracts site id + type), replace the
   HTML widget content with `[mindbody_schedule]`, update the page — the save goes
   through.
4. Flush SiteGround static cache once; verify in a private window, desktop + mobile.
5. If a specific WAF rule still fires: a *scoped* exception for that rule on
   `admin-ajax.php` via SiteGround support — never a site-wide WAF disable.

## License

MIT — use it, learn from it, ship it to your own fitness studio.
