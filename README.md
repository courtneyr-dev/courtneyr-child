## Evidence for the wp-admin dark mode

Fixture: WordPress 7.2-RC3 on SQLite, `php -S 127.0.0.1:18842`, this branch as `courtneyr-child`, theme-test.xml content, network disabled. Plugins copied from `car-courtneyr-dev`: Accessibility Checker 1.51.1 and Pro 2.6.1, Site Kit 1.190.0, WS Form 1.12.15, Complianz 7.5.6, Yoast SEO 28.7, Perfmatters 2.7.1, IndieWeb 5.3.0, My Calendar 3.8.13, Progress Planner, Podlove 4.5.8, Newsletter 9.5.0, Pantheon Content Publisher 1.4.2, Post Kinds 1.10.7. Accessibility Checker's Full Site Scan ran for real on the fixture (84 of 84 pages) before the screenshots.

Screenshots (deployed 0.7.176.1, main, this branch; light and dark; 10 screens): the `evidence/admin-dark-mode` branch, folder `screenshots/`.

### Prototypes: 15 third-party screens in dark mode

| Approach | Theme-owned | No owner |
| --- | --- | --- |
| P1: background and ink paired in every rule, no runtime guard | 303 | 32 |
| P2: `color-scheme: dark`, paired rules, surface guard (first cut) | 14 | 35 |
| main (no dark mode; light rendering in dark) | 1 (the scheme check) | 34 |

P2 won. CSS can't see a plugin box's own background, so a canvas that sets ivory ink hands it to every white plugin card (the Accessibility Checker bug); the guard measures each fill in the browser and marks it.

### Full sweep: 113 admin menu and submenu screens plus the editor chrome, 458 pages

| Run | Mode | Theme-owned | No owner | New third-party | Worse third-party |
| --- | --- | --- | --- | --- | --- |
| main | light / dark / dark-os / forced | 1 / 1 / 1 / 0 (scheme check) | 38 / 38 / 38 / 8 | 5622 in all | 12 |
| branch | light / dark / dark-os / forced | 0 / 0 / 0 / 0 | 38 / 38 / 38 / 8 | 4994 in all | 12, the same 12 as main |

"No owner" failures are the same set in both runs and in light (Newsletter's inline styles and the like). Against a third-party baseline admitted from these two runs with `baseline.mjs` (8,828 entries reproduced on main's pages with none of the theme's CSS), the branch has 61 new in light, 176 in dark and 179 in dark-os. In dark, 134 of the 176 also fail in light on the same page at the same or a lower ratio, and 42 are dark-only, all third-party: Newsletter focus covered by its own panel (10), core target-size on edit-comments (6, axe's 25-node sample), WS Form footer links covered by WS Form's own app (11), Post Kinds badges (3, 4.24:1 in dark against 2.71:1 in light), Post Kinds API toggles without labels (3, axe's sample), Newsletter buttons and Complianz's wizard item (4, the same ratios as in light), Complianz's switch and Yoast's links (5, the same rendering in both modes when probed). The baseline is not committed: 3.7 MB for one fixture's plugin set; it is in the evidence folder.

Keyboard (WCAG 2.4.7, 1.4.11): 21,251 Tab stops per mode. Focus failures: 1,024 in light, 926 in dark, 925 in dark-os; none theme-owned. Every focusable element outside a plugin's own surface gets a 2px sky-blue outline in dark (9.98:1 on the canvas, 9.09:1 on cards); core's #3858e9, My Calendar's #005fcc and Yoast's #a61e69 rings measured 2.56 to 2.98:1 on the dark surfaces.

### The original bug, reproduced and caught

- The deployed 0.7.176.1 `admin.css` in wp-admin: the sweep fails the Full Site Scan card's "Check Complete!" heading at 1.04:1 (#fbfaf5 on #ffffff), theme-owned. This branch: 0 theme-owned on the same screen.
- A scratch worktree of this branch with the 0.7.176.1 rules added to `admin-dark.css` (`body.wp-admin { color }` and `.wrap p, .wrap li, … { color }`): `npm run lint:admin-dark` exits 1 with 2 violations; the sweep finds 38 theme-owned failures on the Accessibility Checker screens (welcome and settings cards at 1.04:1). This branch: lint 0 violations, 0 theme-owned.
- The deployed `admin.css` itself fails the lint 132 times.

### Screens covered and not covered

Covered (113): core 38 (Dashboard, Posts, Pages, Media, Comments, taxonomies, Appearance, Plugins, Users, Tools, every Settings screen), Accessibility Checker 4, Complianz 6, Yoast SEO 12, WS Form 6, My Calendar 10, Newsletter 10, Podlove 11, Post Kinds 7, IndieWeb 3, Perfmatters 1, Progress Planner 1, Site Kit 1 (splash), Pantheon Content Publisher 1 (setup), Action Scheduler 1. The post editor and Site Editor chrome: light, dark-os, forced colors (it keeps core's light scheme).

Not covered: Site Kit's dashboards (need a Google account), Pantheon Content Publisher past setup (needs Google Workspace), upgrade links that leave wp-admin (WS Form pricing and integrations, Complianz pricing), the Customizer. Run problems in both runs: the Tab cap (1,500) on the theme and plugin file editors and Podlove's templates screen.

### Checks run locally

`npm run lint` steps as the Lint workflow runs them: lint:php, lint:css (no new violations), lint:theme-json, lint:dark-tokens, lint:contrast, lint:admin-dark, build:css:check, lint:css-guardrails, lint:preg all pass. `npm run sweep:selftest`: 49 of 49. `tests/php/*-test.php` with the fixture's core: 161 files, 2,999 passing checks on this branch against 2,993 on main; the same 18 files fail or skip on both for dependencies the fixture lacks (php-mf2, the multisite), so CI is the authority there.
## Round 2: Sol's review of 53c9902

Branch head after this round: see the PR. Sweep reports in `reports/round-2/`; screenshots of the branch retaken at this round's code.

### Each case Sol reproduced, as a self-test

`npm run sweep:selftest` with the new cases, run on a worktree of 53c9902 (its own theme and sweep code, the new tests and fixtures copied in) and on this branch. Full output: `reports/round-2/selftest-on-53c9902.txt` (52 of 65 pass) and `selftest-on-fix.txt` (65 of 65 at that commit; 68 of 68 at the head).

| Case | 53c9902 | This branch |
| --- | --- | --- |
| White card while the guard script is still loading | fails, 1.05:1 | passes: content stays core's light admin until the guard runs |
| `.card` with a white gradient | fails, 1.05:1, no mark | passes |
| `color(srgb 1 1 1)` fill | fails, 1.05:1, no mark | passes |
| 49% white fill over the canvas | fails, 3.35:1 | passes |
| Card repainted from white to black | fails, 1.26:1, stale light mark | passes |
| Button filled with `--wp-admin-theme-color` | marked as a plugin fill | not marked |
| One class change on one of 5,000 cells | 51,028 style reads | under 300 |
| Focus hidden by a cover the theme places only in dark | owned by the plugin screen | theme |
| Cover changes from the plugin's (light) to the theme's (dark) | owner taken from light | theme |
| Theme color 4.4897 to 4.4845:1 in dark, plugin entries seeded | reviewed, passes | theme, exit 1 |
| Plugin failure with other colors than its baseline entry | not worse within 0.01 | worse at any lower ratio |
| Lint: `.wrap:not(#adminmenu)` | 0 violations | rejected |
| Lint: `:where(<dark> #wpbody, .wrap)` | 0 violations | rejected |
| Lint: `background-color` then `background: none` | 0 violations | rejected |
| Lint: ink on content without the canvas gate | 0 violations | rejected |

### Design change

Inherited ink can't be made safe after the fact, as Sol's premise said. Content rules now also need `[data-cr-admin-canvas="ready"]`, which `admin-surfaces.js` sets in the same task as its first scan, with no paint in between. Until then wp-admin's content is core's light admin; only the menu and toolbar go dark from CSS. The guard reads any color syntax through a 1x1 canvas, composites translucent fills over what is behind them, reads gradient stops, treats images as light, re-marks added or restyled subtrees in the mutation observer callback before the next paint, and stays off under forced colors.

### Sweep, all admin screens, 571 pages per run

| Mode | main: theme-owned / no owner / new | branch: theme-owned / no owner / new |
| --- | --- | --- |
| light | 1 / 38 / 1366 | 0 / 38 / 1372 |
| dark | 1 / 38 / 1366 | 1 / 38 / 1060 |
| dark-os | 1 / 38 / 1367 | 2 / 38 / 1069 |
| forced colors, stored light | 1 / 8 / 875 | 0 / 8 / 904 |
| forced colors, stored dark | 1 / 39 / 2225 | 0 / 39 / 2231 |

Main's theme-owned row is the scheme check (main has no dark mode). Worse third-party: 12 on both, the same 12. Forced-color rows for the branch come from the rerun at 939a65d, after the guard stopped running under forced colors. The 3 branch theme-owned failures in dark and dark-os are "nothing changes on focus" captures under 5 parallel pages: the Categories Apply button passes run alone, and the Newsletter menu link on Post Kinds' import screen fails in light too there (core), so the report gives it core's owner (`reports/round-2/sweep-branch-focus-rerun.md`: 0 theme-owned).

The dark-mode admin entries are not committed to `tests/sweep/third-party-baseline.json`: admitting them from this fixture with `baseline.mjs` writes 9,524 entries (3.7 MB) for one fixture's plugin set and versions, none reviewed by a person. The entries now record their colors, so a reviewed entry can't absorb a recolor.
