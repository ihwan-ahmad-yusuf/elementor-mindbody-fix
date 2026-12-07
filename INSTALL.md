# Installing the fix on a real WordPress site

Time: ~15 minutes. Work on a backup or staging copy first (SiteGround Site Tools →
Devs → Staging, or Dashboard → WP Staging/backup plugin). Everything below is
reversible by uninstalling the plugin — no database surgery.

## 0. Confirm the diagnosis before installing anything (5 min)

1. Site Tools → **Devs → Error Log**: reproduce one failing save in Elementor,
   then read the newest lines. You are looking for a **403/500 on
   `/wp-admin/admin-ajax.php`** at that timestamp, with no PHP stack trace.
   - WAF-style lines (mod_security / “blocked”, rule id) → this repo’s fix applies.
   - PHP fatal/stack trace → different problem; stop and fix that first.
2. Optional: Site Tools → Security → WAF — leave everything ON. The fix removes
   the trigger, not the firewall.

## 1. Install the plugin (3 min)

Option A — upload zip:

1. Zip the `wordpress-plugin` folder (so the zip contains `mindbody-embed-fix/…`).
2. WP Admin → Plugins → Add New → **Upload Plugin** → choose the zip → Install →
   **Activate**.

Option B — SFTP: copy the `wordpress-plugin` folder to `wp-content/plugins/`
(rename it `mindbody-embed-fix`), then activate in Plugins.

## 2. Move the Mindbody embed out of the page (5 min)

1. WP Admin → **Settings → Mindbody Embed**:
   - **MINDBODY site ID**: digits only (from your current healcode snippet URL —
     `widgets.healcode.com/widgets/js/schedules/`**`128974`**`.js` → `128974`).
   - Widget type: `schedules` (or classes/appointments/enrollments as yours is).
   - Height: 900 px is a good default for the /schedule/ page.
   - Save.
2. Edit the Schedule page in Elementor:
   - Find the HTML widget holding the old `<script src="https://widgets.healcode.com/…">`
     / `<iframe …>` code.
   - Replace its content with exactly: `[mindbody_schedule]`
     (or delete the HTML widget and drop in the **Mindbody Schedule** widget —
     Elementor sidebar → “Mindbody Schedule”, set the same values there).
3. Press **Update**. This save should go through — the payload no longer contains
   raw script/iframe strings. If it still fails, re-run step 0: a different rule
   (or a PHP fatal) is in play; capture the log lines before touching anything else.

## 3. Verify as a visitor, not as an admin (5 min)

1. Private/incognito window (logged out): open the /schedule/ page on **desktop
   and mobile** (or Chrome DevTools → device toolbar).
   - Schedule renders; network tab shows exactly **one** `widgets.healcode.com`
     script per container, loaded only when scrolled near.
2. Still in the private window, block scripts for the domain (DevTools →
   Network conditions / an ad-blocker on a test profile): the container shows the
   fallback link to your MINDBODY client portal instead of an empty hole —
   visitors are never left with nothing.
3. Admin regression check: in the Elementor editor, add a plain paragraph on any
   page and Update — saves stay clean.
4. Settings → Mindbody Embed shows “Last frontend load” from the private-window
   visit (`ok` = rendered; `blocked` = script never arrived; `empty` = script ran
   but site id is wrong).

## 4. Flush caches once

Site Tools → Speed → Caching → **flush static cache** (and any page-cache plugin),
so logged-out visitors get the rebuilt page immediately.

## 5. If hosting still rejects a save

- Do **not** disable the WAF site-wide.
- Note the exact rule id from the error log and ask SiteGround support for a
  scoped exception for that rule on `admin-ajax.php` (POST) only. The embed is
  already out of the payload, so the exception is belt-and-suspenders, not a hole.

## Uninstall / rollback

Deactivate + delete the plugin. The shortcode/widget disappears; paste your old
healcode snippet back into the HTML widget if you want the previous (broken)
behavior — nothing else was changed: no theme edits, no .htaccess edits, no
database rows besides one plugin option.
