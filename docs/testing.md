# Tests and lint

The theme source is unminified and nothing builds it in place: `tools/minify-css.mjs` runs on the deploy repo's export at sync time (see [CSS minify](#css-minify)). Six gates run in CI on every push and pull request: PHPCS, PHPStan, stylelint, a `theme.json` schema check, the CSS minify check and the CSS guardrails check. Two more commands, `npm run evidence` and `npm run captures`, need a running copy of the site, so you run them locally.

## Setup

```sh
composer install   # PHPCS 3.13.6, WordPress Coding Standards 3.4.1, PHPStan 2.4.1
npm install        # stylelint 16.26.1, ajv 8.20.0, Playwright 1.62.1, axe-core 4.13.0
npx playwright install chromium   # once, for evidence and captures only
```

Versions are pinned exactly in `composer.json` and `package.json`. The repo ignores `composer.lock`, and it has no `package-lock.json` yet (see [CI](#ci)).

## Commands

| Command | What it does | CI |
| --- | --- | --- |
| `npm run lint:php` | PHPCS with the `WordPress` ruleset from `phpcs.xml.dist`, compared with `tests/lint/phpcs-baseline.json` | yes |
| `vendor/bin/phpstan analyse --memory-limit=2G` | PHPStan level 5 from `phpstan.neon.dist` on `functions.php`, `index.php`, `inc/`, `blocks/` and `patterns/`, with no baseline. `tests/phpstan/stubs.php` holds the Post Kinds and Daymark signatures the theme calls; update it when those change | yes |
| `npm run lint:css` | stylelint on `assets/css/**/*.css` with `stylelint.config.mjs`, compared with `tests/lint/stylelint-baseline.json` | yes |
| `npm run lint:theme-json` | Validates `theme.json` and `styles/**/*.json` against the pinned schema in `tests/schemas/` | yes |
| `npm run build:css:check` | Minifies every `assets/css/**/*.css` in memory with the pinned esbuild and fails on a parse error, a larger output, a lost `@font-face`, `@keyframes`, `@supports`, `@container` or `url()`, or a changed class-token set; writes nothing | yes |
| `npm run lint:css-guardrails` | Fails when a sheet over 30 KiB is not in `tools/css-guardrails.baseline.json` or grows past its recorded size, when a selector list names two kinds (`.kind-watch, .kind-read`) beyond the baseline count, when `RUCSS_INLINE_HANDLES` names a `courtneyr-*` handle with no sheet, when a selector list has `:root:not([data-theme])` and no `[data-theme="system"]` beyond the baseline `dataThemeGaps` count, or when a new `assets/css/cr-*.css` is neither in that list nor in the baseline's `notInRucssHandles`. `--write-baseline` records today's state; review the diff by hand | yes |
| `npm run lint:admin-dark` | Fails a selector in `assets/css/admin-dark.css` that doesn't start with `:root[data-cr-admin-scheme="dark"] body.cr-admin-dark`, a `--wp-*` declaration, a rule that sets `color` without an opaque background winning in the same rule (`!important` and source order counted), `color` on a container instead of a text-level element, or a focus ring under 3:1 on a fill the file paints on a focused item in `#adminmenu` or `#wpadminbar`, where core insets the ring onto that fill | yes |
| `npm run lint:contrast` | Resolves the theme's color tokens in light, dark and dark-from-the-OS and fails when a token pair or a listed state rule (hover, focus, current item) misses WCAG 2.2 AA; see [Contrast sweep](#contrast-sweep) | yes |
| `npm run lint` | Runs the lint gates above; stops at the first failure | no |
| `npm run lint:php:baseline` | Rewrites the PHPCS baseline from the current results | no |
| `npm run lint:css:baseline` | Rewrites the stylelint baseline from the current results | no |
| `npm run evidence` | Loads eleven routes, saves screenshots and console errors, runs axe; fails on serious or critical violations | no |
| `npm run captures` | Playwright screenshots of eleven routes at 390 and 1280 px, light and dark | no |
| `npm run sweep` | WCAG 2.2 AA sweep of the front end (logged out and in), the post editor and Site Editor canvases, the editor chrome and plugin admin screens; needs a login | no |
| `npm run sweep:diff` | Screenshots the logged-out front end at two commits and reports the pixel difference per page | no |
| `npm run sweep:selftest` | Runs the sweep against static pages built to fail, so a check that stops catching its case fails; see [Self-test](#self-test) | yes |

## Baseline policy

The theme had lint violations before these gates existed. Fixing them all at once would reformat files that other branches are editing, so each gate starts from a baseline instead.

- A baseline stores a count per file per rule (the PHPCS sniff code or the stylelint rule name). The check fails when any file/rule count rises above its baseline, which includes a rule appearing in a file for the first time and any violation in a new file. Existing violations pass.
- Counts, not line numbers, because an edit above a violation moves its line. When a count rises, the report lists every match of that rule in the file, and the new one is among them.
- When you fix violations, the check prints the file/rule pairs now below the baseline. Run `npm run lint:php:baseline` or `npm run lint:css:baseline` and commit the smaller baseline with the fix, so the count can't creep back.
- Don't regenerate a baseline to get a new violation past CI. A commit that raises a baseline count names the rule and the reason in its message.
- Renaming or moving a file gives its violations a new key. Regenerate the baseline in the same commit.
- Don't run `phpcbf` or `stylelint --fix` across the tree as part of a lint change. Fix files you're already editing.

Starting counts, taken on 2026-09-13 at `d51d160` (theme 0.7.46):

| Gate | Violations | Files with violations | Files scanned |
| --- | --- | --- | --- |
| PHPCS | 478 (235 errors, 243 warnings) | 45 | 67 |
| stylelint | 3,772 | 11 | 11 |
| `theme.json` schema | 0 | 0 | 2 |

## PHPCS scope

`phpcs.xml.dist` scans every `.php` file in the theme except `vendor/`, `node_modules/`, `tests/` and any `_archive/` folder. It sets the text domain to `courtneyr-child`, the global prefixes to `Courtneyr\Child` and `courtneyr_child`, and `minimum_wp_version` to 7.1, the theme's `Requires at least`.

`_handoffs/` stays in scope. Its scripts run through `wp eval-file` against staging and live and write options, terms and post meta, so the `WordPress.Security` and `WordPress.DB` sniffs matter more there than anywhere else in the theme. One sniff is off for that folder: `WordPress.NamingConventions.PrefixAllGlobals`, because `wp eval-file` includes the script inside a function, so its top-level variables aren't globals.

## stylelint rules

`stylelint.config.mjs` extends `@wordpress/stylelint-config` 23.42.0 and changes two rules:

- `selector-class-pattern` allows BEM names (`block__element--modifier`) and single underscores. The theme names classes this way, as WordPress core does (`.components-panel__body`), and WordPress emits `.taxonomy-post_tag`. The stock pattern flagged 3,330 selectors, 3,328 of them BEM.
- `selector-id-pattern` allows underscores, for wp-admin ids the theme styles but doesn't own (`#dashboard_right_now`).

Every other rule stays on, and the baseline holds its existing hits. The WordPress config has no rule limiting `!important`, so nothing needed disabling for it.

## theme.json schema

`theme.json` and `styles/dark.json` declare `"$schema": "https://schemas.wp.org/trunk/theme.json"`. That URL redirects to Gutenberg trunk and changes without notice, so the check never fetches it. `tests/lint/theme-json-schema.mjs` maps the URL to `tests/schemas/theme.json`, a copy of `schemas/json/theme.json` from WordPress/gutenberg commit `0138948f3618701daabd2ab1e77044e0dab45522` (2026-11-25), and validates with ajv 8.20.0 and ajv-formats 2.1.1 (JSON Schema draft-07). A file that declares another `$schema` URL fails until you add a pinned copy for it.

To refresh the pinned copy:

```sh
sha=$(gh api "repos/WordPress/gutenberg/commits?path=schemas/json/theme.json&sha=trunk&per_page=1" --jq '.[0].sha')
curl -fsS -o tests/schemas/theme.json "https://raw.githubusercontent.com/WordPress/gutenberg/$sha/schemas/json/theme.json"
```

Then put the new SHA in `PINNED` in `tests/lint/theme-json-schema.mjs`, run `npm run lint:theme-json`, and commit both files.

## Evidence and captures

Both commands read the target from `CR_BASE_URL`, which defaults to `http://localhost:8894`, the WordPress Studio replica `courtneyr-audit`. They send GET requests only and never log in. They refuse any host other than `localhost`, `127.0.0.1`, `[::1]` or `*.local` unless you set `CR_ALLOW_REMOTE=1`; don't point them at staging or live.

Routes, from `tests/routes.mjs`:

| Name | Path | Override |
| --- | --- | --- |
| `home` | `/` | none |
| `stream` | `/stream/` | none |
| `single-post` | newest post from `/wp-json/wp/v2/posts` | `CR_SINGLE_POST_PATH` |
| `kind-archive` | `/kind/mood/` | `CR_KIND_ARCHIVE_PATH` |
| `story-archive` | `/web-stories/` | `CR_STORY_ARCHIVE_PATH` |
| `play-archive` | `/kind/play/` | `CR_PLAY_ARCHIVE_PATH` |
| `read-archive` | `/kind/read/` | `CR_READ_ARCHIVE_PATH` |
| `review-archive` | `/kind/review/` | `CR_REVIEW_ARCHIVE_PATH` |
| `reply-archive` | `/kind/reply/` | `CR_REPLY_ARCHIVE_PATH` |
| `like-archive` | `/kind/like/` | `CR_LIKE_ARCHIVE_PATH` |
| `bookmark-archive` | `/kind/bookmark/` | `CR_BOOKMARK_ARCHIVE_PATH` |

The story archive uses `templates/archive-web-story.html`, which needs the Web Stories plugin. The replica doesn't have it active, so `/web-stories/` returns 404 there.

### `npm run evidence`

Opens each route in Chromium at 1280 px, in light and dark mode, saves a viewport screenshot, records console errors and `data-theme`, and runs axe-core 4.13.0 with its default rule set. It writes `summary.json` and the screenshots to `tests/output/evidence/<timestamp>/` (override with `CR_EVIDENCE_OUT`).

- Exit 1: a route has a serious or critical axe violation. This is the gate.
- Exit 2: no gating violation, but a route didn't load with HTTP 200.
- Moderate and minor violations appear in the table and `summary.json` but don't fail the run yet.

The script is adapted from the SG-10 accessibility harness in the vault, `1. Projects/courtneyr.dev/homepage-newsletter-field-notes/evidence/implementation/harness/` (`a11y-common.mjs`, `a11y-axe-matrix.mjs`, `shoot.mjs`).

### `npm run captures`

Runs `tests/playwright/captures.spec.mjs` in four projects, `390-light`, `390-dark`, `1280-light` and `1280-dark`, which gives 28 full-page PNGs in `tests/output/captures/`, named `<route>-<width>-<scheme>.png`. `CR_CAPTURE_FULL_PAGE=0` captures the viewport only. A test fails when its route doesn't return HTTP 200, and it saves the screenshot first.

Dark and light mode set both the browser color scheme and the theme's `courtneyr-theme` localStorage value, which the no-flash script reads before first paint.

`tests/output/` is gitignored.

## Contrast sweep

`npm run sweep` checks every surface a logged-in author sees against WCAG 2.2 AA and names who owns each failure. It needs a running site and an administrator login, so it stays out of CI. `npm run lint:contrast` is the part CI can run.

```sh
# A throwaway administrator on the local site; delete it afterwards.
pass=$(openssl rand -hex 16)
wp user create cr-sweep cr-sweep@example.invalid --role=administrator --user_pass="$pass"
CR_BASE_URL=http://127.0.0.1:18837 CR_SWEEP_USER=cr-sweep CR_SWEEP_PASS="$pass" npm run sweep
wp user delete cr-sweep --yes
```

The script never prints or writes the password. Like `evidence` and `captures`, it refuses a host that isn't local unless `CR_ALLOW_REMOTE=1`.

### What it loads

| Surface | Widths | Modes |
| --- | --- | --- |
| Front end, logged out, every route in `tests/routes.mjs` plus a Stream note, a blog post (`article` kind), a page, a kind archive with posts, search and a 404 | 390, 1280 | light, dark, dark from the OS (1280 only) |
| The same routes logged in, with the admin bar | 390, 1280 | light, dark, dark from the OS (1280 only) |
| Post editor canvas (newest post) and Site Editor canvas | 1280 | light, dark, dark from the OS |
| Post editor and Site Editor chrome around the canvas, List View open | 1280 | light, dark from the OS setting, forced colors |
| Dashboard, Posts, Plugins and every screen the admin menu and its submenus link to in wp-admin (the editors, the Customizer and links off the site excluded) | 1280 | light, dark, dark from the OS, forced colors with stored light, forced colors with stored dark |

Dark sets `courtneyr-theme=dark` in `localStorage`, the value the header toggle writes. Dark from the OS clears it and sets the browser's color scheme, which `no-flash.js` turns into `data-theme="system"`. A route that resolves to no path is listed as skipped, and a route that returns 404 is skipped because the `404` route covers that template.

### What it checks on each page

- axe-core with the `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` tags. Inside the editor canvas, axe runs on the canvas document; on the chrome it skips the canvas.
- Every visible link, button and field: text contrast when hovered and, for links, when visited. Hover uses the real pointer: the script scrolls the element into view, moves the mouse onto it and reads the text color and every fill behind it while the pointer rests there, so a `:hover` fill on the link or on a parent counts. When something covers the element, the script names the element on top and forces `:hover` through the Chrome DevTools Protocol on the element and every ancestor, as the pointer would, then measures the same way. A control parked outside the viewport (a skip link at y -14000) isn't hovered alone, since its hover colors only ever show over its focused fill: the Tab pass measures it focused, with the real pointer on it, as `contrast:focus+hover`. `:visited`, which `getComputedStyle` hides from page scripts, is forced through DevTools on the element and measured over the background behind it at rest. Every contrast row names the box whose fill it measured. An inactive control (disabled, `aria-disabled="true"`, inside a disabled fieldset) has no contrast requirement for its text, boundary or focus indicator (SC 1.4.3, 1.4.11), so only the paints-nothing check applies to it.
- Fields: placeholder contrast (SC 1.4.3) and a boundary of 3:1 from the field's own border or fill, or from a wrapper up to three levels out that hugs it, as the header search box does (SC 1.4.11).
- Real Tab presses until focus leaves the page or comes back to the first stop. At each stop: text contrast while focused; what changed to show focus (outline, box-shadow, underline, fill, border, text color) on the element or its tight wrapper, measured against the color next to it (3:1, SC 1.4.11); a zero-size element or one outside the viewport (SC 2.4.7); and whether a sticky bar covers all five sample points on it (SC 2.4.11). It also screenshots the element and 12 px around it focused and blurred: identical pixels fail SC 2.4.7 as "nothing changes on focus" whatever the computed styles say, as a zero-size shadow or a transparent outline does. In forced colors, box-shadows don't paint, so only a system outline, border or fill counts. The editor canvases get no Tab traversal, because focus there belongs to the block editor. The editor chrome keeps core's light scheme, so its OS-dark failures match the light-mode baseline entries, and a block editor page that loads `admin-dark.css` fails as `theme-admin-scheme`. Dark mode reaches only the admin screens on the allowlist in `admin_dark_screen()` (`inc/enqueue.php`): core's admin screens and the admin pages of the owner's plugins, which get `body.cr-admin-dark` and `assets/css/admin-dark.css` (contract at its top). There, in dark and dark from the OS, screens are judged as themselves, and a page whose `<html data-cr-admin-scheme>` doesn't match the mode (forced colors included) fails as `theme-admin-scheme`. Any other admin screen, a third-party plugin's included, that loads `admin-dark.css` or carries `data-cr-admin-scheme` fails as `theme-admin-scheme`: it keeps core's light admin in every mode. Under forced colors the sheet's rules don't apply (`@media (forced-colors: none)`), so forced colors with stored dark measures as core's admin. A focus something covers belongs to whoever placed or painted the cover: the sweep tags the covering box and its ancestors and asks DevTools for their placement, size and paint rules, the theme's first. A "nothing changes on focus" failure on a covered stop takes the cover's owner. Any wp-admin page that loads the front end's admin-bar sheet `admin.css` fails as `theme-admin-css` (0.7.176.1 loaded it on every admin screen and left Accessibility Checker's scan card ivory on white). A third-party failure in a dark mode that fails the same way in light on the same page, at the same or a lower ratio there, is listed apart under "Third-party failures also in light". A dark failure named for the theme's sheet takes its light-mode owner only when the cause matches: same colors, indicator and note, a ratio no lower, and no cover or layout traced to the theme. Baseline entries record their colors, and a failure with other colors than its entry is worse at any lower ratio. Tab stops are told apart by element, not selector and label, so two identical controls count twice.
- Caps on controls per page and Tab presses per page (1,500 each, `CR_SWEEP_COLLECT_CAP`, `CR_SWEEP_TAB_CAP`) are safety nets, not sampling: a page that reaches one is cut short and the run exits 2.

Backgrounds are composited up the ancestor chain. A gradient (the ruled-paper and grid backgrounds) adds each color stop as a candidate: a failure only against a stop goes to "needs review", as does text over a photo, video or other URL image. Text pushed out of its box with `text-indent`, as the masked wordmark does, is a logo and has no contrast requirement.

### Owners

For each failure the script asks DevTools which rule set the failing color, outline or border, with the state forced (hover owners are read while the real pointer still rests on the element), and maps the stylesheet to an owner: `theme` for this theme, Ollie and `global-styles` (theme.json); `core` for `wp-includes` and `wp-admin`; `plugin:<slug>` for a plugin. A browser default counts as the theme's on the front end and in the canvas, and as the screen's owner in the admin. axe failures other than contrast take the owner of the markup: the admin bar, admin menu, footer and Screen Options are core's on every screen, Yoast and Post Kinds markup is the plugin's, and the rest of an admin screen is its plugin's. A stylesheet from another host is `external:<host>`. On a surface the theme doesn't style, a color no stylesheet can be named for (CSS-in-JS, an inline `<style>` with no handle, a lookup that failed) takes the owner of the markup by the same rule, and has no owner when the markup rule doesn't apply either.

A contrast pair is the theme's when the theme set either side: the text color, or the fill behind it on the element or the nearest ancestor with one. A focus outside the viewport or under a bar is the theme's when a theme rule sets a layout property (display, position, flex, width, margin, overflow, white-space and the like) on the focused element or one of its five nearest ancestors; the report names that rule. Only then does an admin-bar row fall back to `core`. On the p36 fixture this is how admin.css's single-row toolbar, which pushed the search off screen beside a long display name, shows up as the theme's.

### Output and exit code

`tests/output/sweep/<label>-<time>/` (`CR_SWEEP_LABEL`, `CR_SWEEP_OUT`) gets `results.json`, every page with its failures, and `report.md`: the exit code and why, run problems, unique failures by surface, mode, owner and status, a table per owner with the status, selector, ratio, colors and the box the background came from, the rules that set them (text, fill and layout: file, line, selector, value) and where it showed up, the needs-review counts, coverage, coverage limits (hovers forced because something covered the element and what covered it, off-screen controls focus never showed, the canvases' skipped Tab traversal), baseline entries that matched nothing, and skipped routes. The header records the active theme and the core and plugin versions.

Each failure gets a status:

- `theme`: the theme owns it.
- `unresolved`: no owner could be found.
- `reviewed`: a third-party failure (core, a plugin, external content, post content) that matches an entry in `tests/sweep/third-party-baseline.json` on owner, that owner's version, surface, screen (route or admin page), mode, check and selector, with a ratio no worse than the entry's.
- `worsened`: as `reviewed`, but the ratio is now more than 0.01 lower than the entry's (two runs of the same page differ by up to that).
- `new`: a third-party failure no entry matches, including one whose core or plugin version changed since the review.

Exit 1 on any `theme`, `unresolved`, `new` or `worsened` failure. Otherwise exit 2 when the evidence is incomplete: no pages ran, a selected surface ran no pages, a page didn't load, a page answered with a status other than 200 (404 for the `404` route), or a cap cut a page short. Otherwise 0, with `reviewed` failures still listed in the report. A focus that paints nothing is a failure (SC 2.4.7) with an owner and a status, not a run problem. An unknown name in `CR_SWEEP_ROUTES` or `CR_SWEEP_SURFACES` stops the run before it starts, with exit 2.

### Third-party baseline

`tests/sweep/third-party-baseline.json` holds the reviewed third-party failures. An entry gets in only when the same failure shows up with the theme's styles excluded from that screen. The sweep records, per page, every stylesheet from this theme or Ollie it loaded (`themeSheets` in `results.json`: their URLs, inline blocks for their handles, and `global-styles` for theme.json), and only a page with none counts as a reproduction.

Two ways to get such pages. Another theme active excludes everything, but changes what the Site Editor shows. This theme active with its stylesheets dequeued (a temporary mu-plugin that deregisters every style under `/themes/courtneyr-child/` or `/themes/ollie/` and calls `remove_editor_styles()`) keeps the content, for the editor chrome and wp-admin; a screen that still prints theme.json's global styles doesn't count.

```sh
CR_SWEEP_OUT=/tmp/with npm run sweep                                   # this theme, styled
CR_SWEEP_SURFACES=editor-chrome,admin-screen CR_SWEEP_OUT=/tmp/dropped npm run sweep   # with the mu-plugin
wp theme activate twentytwentyfive
CR_SWEEP_OUT=/tmp/other npm run sweep
wp theme activate courtneyr-child
node tests/sweep/baseline.mjs --with /tmp/with/results.json --without /tmp/dropped/results.json --without /tmp/other/results.json
```

`baseline.mjs` admits each third-party failure that a `--without` run of the same site (one per core is fine; runs pair by `CR_BASE_URL`) shows on a clean page, prints every one it leaves out, and merges the admitted entries into the file with the run that reproduced them. It never admits a theme-owned failure, one with no owner, or one whose styled ratio is worse than the clean run's (the theme made it worse; the entry keeps the clean ratio). Run it on a disposable fixture, never a site anyone uses, since the steps above switch themes; run `--dry-run` first and read what it admits and leaves out, then write and review the diff by hand before committing it. A core or plugin update turns its entries' failures `new` until they are reviewed again; drop entries the report lists as matching nothing once you've confirmed the failure is gone.

| Variable | Default | Use |
| --- | --- | --- |
| `CR_SWEEP_SURFACES` | all | Comma list: `front-end`, `front-end-logged-in`, `post-editor-canvas`, `site-editor-canvas`, `editor-chrome`, `admin-screen` |
| `CR_SWEEP_ROUTES` | all | Comma list of route names |
| `CR_SWEEP_SCREENS` | all | Regular expression over admin screen names (the `page` slug, or the core file and query, e.g. `edit-post_type=page`) |
| `CR_SWEEP_MODES` | all | Comma list: `light`, `dark`, `dark-os`, `forced-colors`, `forced-colors-dark` |
| `CR_SWEEP_WORKERS` | 4 | Pages at a time. `php -S` needs `PHP_CLI_SERVER_WORKERS` at least this high |
| `CR_SWEEP_EDIT_POST` | newest post | Post ID for the post editor |
| `CR_SWEEP_THEME_DIR` | this repo | The checkout the site serves, for the commit recorded in the report when the scripts run from a copy |
| `CR_SWEEP_BASELINE` | `tests/sweep/third-party-baseline.json` | The reviewed third-party failures |
| `CR_SWEEP_COLLECT_CAP`, `CR_SWEEP_TAB_CAP` | 1500 | Controls measured and Tab presses per page before the page counts as cut short |
| `CR_STREAM_NOTE_PATH`, `CR_BLOG_POST_PATH`, `CR_PAGE_PATH`, `CR_KIND_WITH_POSTS_PATH`, `CR_SEARCH_PATH` | found through the REST API | Paths for the extra routes |

A full run on the p36 fixture is 364 pages per core; both cores at once, three workers each, take about 20 minutes. No page there reaches a cap.

### Self-test

`npm run sweep:selftest` needs no WordPress. It serves the pages in `tests/sweep/selftest/` from a local server that maps `/wp-content/themes/courtneyr-child/` to this repo and `/wp-includes/` to `selftest/core/`, so owners resolve as on a real site, and runs them through the sweep's own page measurement. Each page carries a failure the sweep must report: a hover fill from a parent's `:hover` (1.37:1 under the pointer), a theme fill under core's text color, a focus that paints nothing, 110 controls with a ring and then a 111th whose focus paints nothing, a covered link whose parent's `:hover` sets #777 on #888, a skip link whose hover color fails only over its focused fill (next to one that would fail only over the resting page), and a toolbar the theme lays out past the edge. A low Tab cap on the 111-control page must be recorded as a cut and a run problem. The admin-bar page loads the theme's real `tokens.css` and `admin.css` with a 75-character display name and must come out with every toolbar stop in view at 783 and 1280 px. A second admin-bar page adds eight plugin links: at 781, 782, 783, 1024 and 1280 px each one must be in view when focused (core hides them at 782 px and below), the site menu's dropdown must open below the bar, and the last link's submenu must open in view under that link. Two buttons with the same selector and label followed by one whose focus paints nothing must still reach and fail the third. The admin dark-mode page (`admin-dark.html`, static `data-cr-admin-scheme="dark"` and `body.cr-admin-dark`) must read at 4.5:1 or more with scripts on and off, core text and every third-party box (notice, meta box, a card with an `oklch()` gradient) alike; a card that a sibling's class turns white after load must read at 4.5:1 or more; a plugin label in `--wp-admin-theme-color` must read at the same ratio in dark as in light; and without `cr-admin-dark` every element must compute byte-identical styles in light and dark. Each of those pages must load with all its measured elements, so a missing fixture fails instead of passing on nothing; gradients count at their worst stop. Behind two plugin scripts that throw around `no-flash.js`, the real `admin-scheme.js` must still set the stored dark scheme; with JavaScript off no scheme is set and core's light admin must read. In forced colors with stored dark, the sweep's own measurement of that page must find nothing the theme owns. Core ink left on the theme's dark canvas must fail as the theme's at rest, hovered, visited and focused, since the theme painted the fill. A baseline seeded with plugin entries for Sol's three cases in every mode must leave them the theme's and fail the run. Eight lint bypasses (ink on `#adminmenu ~ .wrap`, `background: none !important` before a later `background-color`, a later shorthand that cancels the fill, two selectors without the screen scope (one behind `:not(#adminmenu)`), `:where()`, a global `--wp-admin-theme-color`, the 0.7.176.1 `body.wp-admin` rule) must each fail the lint, and the shipped sheet must pass it. It also checks the exit policy against a baseline (reviewed, new, another plugin version, worse ratio, no owner, theme-owned, run problem, OS dark mode on admin screens matching light entries but not on the front end), that `baseline.mjs` refuses a failure the theme makes worse than the clean run, the run-problem rules, the misspelled-route stop and that `sweep:diff` fails on an incomplete capture or two empty ones and passes a complete pair. Exit 1 when any case misses. CI runs it in the Lint workflow's `Sweep self-test` job, with the Chromium build of the exactly pinned `@playwright/test`.

### `npm run lint:contrast`

`tests/lint/contrast-tokens.mjs` reads the tokens from `assets/css/tokens.css` in the three schemes and checks two lists: token pairs (ink, link, hover and visited link on the surface at 4.5:1, the focus halo at 3:1) and `RULES`, the state rules the sweep caught. A rule entry names a selector as written in a selector list; the check takes the last rule in the file that lists it and sets the property, so an override later in the file is what counts. A selector that no longer exists fails the run instead of skipping. When you fix a sweep failure that comes down to a token in a rule, add the rule to `RULES`.

Two cascade checks run with it. The first scans every sheet in `assets/css/` for a button (`button`, `[type="submit"]`, `__button`, `.wp-element-button`, `.wp-block-button__link`, `.cr-cta`) whose `:hover` rule sets `box-shadow`, or whose resting rule sets one with `!important`. Either shadow covers the global `:focus-visible` halo, so the button needs its own `:focus-visible` rule whose `box-shadow` beats both on `!important`, then specificity, then file order, with a color at 3:1 on `--cr-surface` in all three schemes. Without one, a focused button, hovered or not, shows the yellow ring alone: 1.67:1 on ivory on the comment, homepage, newsletter and header search submits. A shadow that folds in a custom property a `:focus-visible` rule in the same sheet sets (`var(--cr-event-calendar-focus)`) counts as its halo. A band rule in `components.css` that colors every link on `:hover` or `:visited` fails unless it leaves out `.wp-element-button`, `.wp-block-button__link` and `.cr-cta`, because its specificity beats a Button block's own colors (2.45:1 in light, 1.02:1 in dark on the homepage).

### `npm run sweep:diff`

```sh
npm run sweep:diff -- capture --ref before --out /tmp/diff   # at the old commit
git checkout <new>                                             # in the checkout the site serves
npm run sweep:diff -- capture --ref after --out /tmp/diff
npm run sweep:diff -- compare --out /tmp/diff --a before --b after
```

Full-page screenshots of the logged-out routes at 390 and 1280 px, light and dark. The first capture writes `routes.json` and later ones reuse it, so both commits are shot on the same paths. `compare` writes `diff-<a>-<b>.md` and `.json`: changed pixels per screenshot (a channel moving more than 24 of 255), the page height before and after, and each band of changed rows with the regions it crosses (header, overlay, breadcrumbs, forms, main, footer). A JPEG per changed pair shows the changes in magenta. Delete the PNGs when you're done.

`compare` checks both manifests against the matrix `routes.json` sets, every route at both widths in both modes, and exits 1 when `routes.json` is missing or empty, a manifest is missing, or an expected screenshot is missing, errored or answered with the wrong status in either capture. Two empty captures fail rather than pass.

## Storybook

The site Storybook lives in `storybook/` and shows HTML that WordPress rendered from a commit of this repo. Nothing in a story is copied by hand. The directory has its own `package.json`, so the root `npm install` and the exported root `package.json` don't change. `.gitattributes` keeps `/storybook` out of the deploy archive, and the directory holds no PHP, `block.json` or `theme.json` for WordPress to pick up.

| Command | What it does | Needs |
| --- | --- | --- |
| `node storybook/capture/capture.mjs` | Renders every entry of `storybook/recipes.mjs` on the verify site and replaces `storybook/fixtures/<environment>/` | WordPress Studio. No install and no browser |
| `node storybook/check.mjs` | Fails when a fixture is stale or was changed by hand | git and Node. CI runs it |
| `npm --prefix storybook test` | Tests capture asset paths, file writes, CI path rules, and the theme export | Node. CI runs it |
| `node storybook/prove-harness.mjs` | Runs 20 checks on a live verify site: 17 requests the capture's must-use plugin has to refuse or serve, where its key hash sits, and what teardown leaves | WordPress Studio |
| `npm --prefix storybook ci` | Installs Storybook 10.6.6 and Vitest into `storybook/node_modules` (90 MB) | |
| `npm --prefix storybook run export-theme` | Generates the gitignored `storybook/theme-tokens-and-variations.json` from the current theme and recorded style inventory | Node |
| `npm --prefix storybook run storybook` | Storybook on port 6006 | the install |
| `npm --prefix storybook run build-storybook` | Static build in `storybook/storybook-static/` (13 MB) | the install |
| `npm --prefix storybook run test-storybook` | Opens every story in headless Chrome and fails on an axe violation | the install, Google Chrome |

The dev, build, and browser test commands run `export-theme` first. Restart the dev server to pick up theme settings changes.

`capture.mjs` takes `--commit <rev>` (default `HEAD`), `--site <studio-site>` (default `courtneyr-verify`) and `--env <name>`. When another session holds `courtneyr-verify`, pass `--site courtneyr-verify-<suffix>` and the skill provisions that site.

### What a capture does

1. It adds a clean detached worktree of the commit at `<repo>.capture`, next to the repo. Doctor fails after any write inside the checkout a site serves, so the capture never renders from the worktree it writes to.
2. It launches the `verify-courtneyr-child` skill on that worktree. Launch returns only when Doctor passes.
3. It writes a must-use plugin, the harness, into the verify site and asks WordPress for each recipe entry with two GETs. Both must give the same bytes after normalizing. A page's second GET sends no harness header, so the fixture is what a browser receives.
4. It checks the `X-Verify-Live` header of every response it keeps, fetches the stylesheets, fonts and images the documents load that the theme doesn't own, and runs Doctor again.
5. It removes the harness, stops the site, removes the worktree, and swaps the new `fixtures/<environment>/` directory into place in one rename.

A rerun at the same commit on the same site writes the same bytes. `git diff --exit-code storybook/fixtures` after a rerun is the proof.

### Recipe entries

`storybook/recipes.mjs` is the one file to edit. An entry names a route and, for a block or pattern, where WordPress renders it:

- With `in: 'template'`, the route's own template holds the block. The harness keeps that block and the wrappers above it and drops the rest of the template.
- With `in: 'content'`, the default, WordPress renders the block as the content of the route's post, inside the template's own Post Content block. Nothing writes to the database.
- With no `block` and no `pattern`, the fixture is the whole page.

`empty` gives the reason a state prints nothing. The capture fails when a state with `empty` prints markup, and when a state without it prints none. After a recipe change, commit, capture, add a `fixtureStory( '<environment>/<id>' )` line to a file in `storybook/stories/`, and commit the fixtures with it.

### What a fixture is

A fixture is the whole response body after seven rules in `storybook/capture/format.mjs`: scripts and `noscript` elements removed, four spellings of the site origin replaced with `http://fixture.invalid`, WP Recipe Maker's random comment-rating id set to `0`, and a 10-digit file-time `ver=` set to `0`. The capture fails if a normalized document still holds the site's host, the home directory or the run's key.

`fixtures/<environment>/manifest.json` records the commit, verify's tree hash and the theme Version, the WordPress and PHP versions, Ollie's Version and tree hash, each active plugin's Version, git HEAD and tree hash, the site name and its seed, a fingerprint of the site's posts, terms and nine options, and for each fixture its route, render request, SHA-256, the template and the blocks, patterns and parts WordPress rendered, and the theme files those came from.

### When the check fails

`storybook/check.mjs` reads theme files from `HEAD`, never from the working tree. Its lines start with one of five words:

- `STALE` means a file in the deploy archive, the recipe, or `storybook/capture/` changed since the capture. Run the capture and commit the result. In advisory fixture mode, CI reports this as a warning so a theme change can merge before a separate recapture. The theme input is the file set `git archive HEAD` exports, minus `*.md`, `LICENSE`, `package.json` and `tools/`, so a change to tests, docs, CI or a root dependency doesn't count.
- `TAMPERED` means a file under `storybook/fixtures/` isn't the one the manifest records. Never edit a fixture by hand.
- `UNRESOLVED` means a document loads a file that neither the theme nor the mirror holds, or names a source file the theme dropped.
- `UNLINKED` means a fixture has no story, or a story names a fixture that doesn't exist.
- `UNSAFE` means `git archive` would export `storybook/`, or a `.php`, `block.json` or `theme.json` file sits in it.

The manifest records the commit the fixtures came from, and a squash merge replaces that commit. The check doesn't read it. It compares git blob ids, which a squash keeps.

### The harness

The harness acts only on a front-end `GET` from `127.0.0.1` or `::1`, for the site's own `Host`, that carries the run's key. The key is 32 random bytes held in the capture's memory. The site gets its SHA-256, in a mode-600 file in a temporary directory outside the site. The harness grants `edit_posts` or `read` at most, to the anonymous visitor only, and only inside `template_include`, which the REST API, admin, AJAX, XML-RPC and cron never reach. Teardown deletes the plugin file and the key hash, on a normal exit and on `SIGINT`, `SIGTERM` and `SIGHUP`. A hard kill leaves both behind, inert without the key, until the next capture removes them.

Page and stylesheet content is site data. Every asset path goes through `assetSitePath()` in `storybook/capture/format.mjs`, which rejects a backslash, a NUL, an encoded dot or slash, another origin, and any path that resolves outside `wp-content` and `wp-includes`. Every file the capture writes goes through `writeInside()`, which refuses a path that resolves outside its directory.

### Limits

- Stories are static. A control that needs JavaScript, such as the theme toggle or a callout's collapse button, shows its server-rendered state.
- A fixture sits inside Storybook's root element, so a `body >` child selector doesn't match. `assets/css/components.css` has one such rule today.
- `in: 'template'` reaches a block in a template file, not a block inside a template part.
- On the `courtneyr-x-t269` seed, `series-guide` and a visitor's `contact-form` print nothing, and `weather-log` prints a date row only. PublishPress Series, the site's contact-form plugin and a weather post aren't on the seed.
- Page stories skip one axe rule, `list`, that fails in WordPress's own output on this seed. Each page's Overview story names it and the reason.

## CSS minify

The sources in `assets/css/` are never minified in this repo. `private/bin/sync-theme.sh` in the deploy repo exports HEAD with `git archive`, runs `tools/minify-css.mjs` on the export's `assets/css/`, then rsyncs it, so deployed stylesheets keep their names and paths. That matters because `prunable_sheets()` in `inc/stream-style-pruning.php` matches on file names, and the sync writes `css-build.txt` (tool, version, source commit, per-file sha256) next to `source-sha.txt`.

- The sync reads the esbuild version from the exported `package.json` and aborts, before copying anything, if the copy in `node_modules` differs. Run `npm install --ignore-scripts` in the checkout you pass to the sync.
- `CR_MINIFY_CSS=0 private/bin/sync-theme.sh <checkout>` copies the sources unchanged (the rollback switch; revert the sync commit for a full rollback).
- Perfmatters' own minify skips this theme on purpose (`perfmatters_exclusions()` in `inc/enqueue.php`), so there is one minifier, not two.
- Bump the theme version in the same release: the sheets keep their URLs, and `?ver=` is what makes browsers and edge caches fetch the new bytes.

## CI

`.github/workflows/lint.yml` runs on push and pull request with `actions/checkout@v7`, `shivammathur/setup-php@v2` (PHP 8.5) and `actions/setup-node@v7` (Node 24). All three actions declare the `node24` runtime. The PHPCS and stylelint steps each run even when an earlier gate fails, so one run reports all three.

`.github/workflows/storybook.yml` has two more jobs. One runs `node storybook/check.mjs` with no install. The other runs `npm ci` in `storybook/`, builds the Storybook, and runs axe on every story in the runner's Chrome. Neither publishes anything.

`storybook/ci-mode.mjs` picks the checks from the changed paths. Changes to Storybook, its workflow, the parity subject list, or the four export paths listed in `STRICT_PATHS` run strict fixture checks, the build, and axe. Changes to `theme.json` or JSON files under `styles/` also run the build and axe, with advisory fixture checks. All other changes run advisory fixture checks and skip the build and axe. Advisory checks report stale or unresolved capture inputs with the recapture command and still fail on other findings. For a new branch or a force push whose previous commit is unavailable, CI uses the merge base of `HEAD` and the default branch. If Git can't compare the commits, CI runs in strict mode.

The workflow installs with `composer install` and `npm install` against the exact pins. There's no `package-lock.json` because the machine that set this up had too little disk on 2026-09-13 to resolve one. Adding it and switching the step to `npm ci` is a follow-up.
