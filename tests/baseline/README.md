# Published-page baseline

`baseline.mjs` captures every route of two theme builds and fails on any difference that a row in `intended-changes.json` doesn't approve. The header of `baseline.mjs` covers capture and diff. This page covers the ledger.

## Plugin and WordPress pins

`ci/lock.json` pins WordPress, PHP, Ollie, the plugins and the test data. Each build boots with the `lock.json` at its own commit: main with main's pins, the candidate with the pull request's. A pull request that bumps a pin is compared against main running the old pin, so any change the bump makes to a published page fails the gate like any other change.

## Who approves a row

Only Courtney fills in `approved_by`. An agent or contributor can propose rows in a pull request with `approved_by` empty; the gate refuses to load a ledger with an empty `approved_by`, so a proposed row can't pass a run until Courtney signs it.

## Row format

```json
{
  "binding": { "base": "e4d7f91", "pr": 405 },
  "route": "*",
  "view": "*",
  "kind": "style",
  "target": "*|font-size",
  "fields": [ "font-size" ],
  "before": "*px",
  "after": "*px",
  "reason": "Type canon (2026-11-29): body 17px to 16px.",
  "approved_by": "Courtney"
}
```

- `binding.base`: the main commit the run captured as the old build, 7 to 40 hex characters. The workflow passes it as `--base`.
- `binding.pr`: the pull request the row is for. The workflow passes it as `--pr`.
- `route`, `view`, `target`, `before`, `after`: globs (`*`, `?`) over the record, as before. `view` is `<viewport>/<scheme>/<auth>`, for example `1280x800/dark/out`.
- `views` (optional): the exact views the row may approve, each `<viewport>/<scheme>/<auth>`, no globs. A record in any other view, scheme or login state doesn't match, whatever `view` says.
- `kind`: one record kind, or `*`.
- `fields`: every field the row approves. No globs.

## What a row approves

A row approves a record only when all of these hold:

1. **The binding matches the run.** A row bound to another base commit or pull request is stale: the gate ignores it and lists it under "Stale ledger rows" in the report. When main moves, the next run captures a new base, so every row goes stale until you check the new diff and update `binding.base`. After the pull request merges, its rows stay stale on every later run; delete them whenever convenient.
2. **The row names every field the record changed.** The diff pairs each old element line, text run, forced-colors run and hover line with the new one at the same DOM path and lists the fields that differ. The report's "Fields" column shows them. A row naming `font-size` approves a record that changed only `font-size`. The same element repainted shows `color` too, and that row doesn't approve it.
3. **Pixels have structure behind them.** A `pixels` row whose `view` contains a glob approves pixels only on a capture (route and view) that also holds a structured record the ledger approved. To approve pixels on a capture with no structured change, name the view outright, one row per view.

An active row that matches no record fails the run as `ledger`, the same as an unused baseline entry.

## Fields

Layout and type fields move or resize what paints:
`x`, `y`, `width`, `height`, `font-size`, `line-height`, `font-family`, `font-weight`, `font-style`, `transform`, and the style properties `display`, `letter-spacing`, `text-transform`, `text-align`, `padding-*`, `margin-*`, `border-*-width`, `gap`, `max-width`.

Paint fields change what a pixel looks like. A row has to name each one it approves:
`presence` (an element, text run or hover line that appeared or disappeared, or one the diff couldn't pair), `identity` (tag, id or class changed), `text`, `color`, `background`, `background-color`, `border`, `border-top-color`, `border-top-left-radius`, `outline`, `outline-color`, `shadow`, `box-shadow`, `opacity`, `svg-paint`, `src`, `content`, `filter`, `text-decoration`, `text-decoration-line`, `contrast`.

Kinds without fields of their own name their kind: `focus`, `scroll`, `outline`, `names`, `fonts`, `microformats`, `requests`, `console`, `theme`, `bytes`, `head`, `feed`, `cls`, `lcp`, `pixels`.

## Never approvable

`privacy`, `status`, `theme-check`, `font-load` and `coverage` are failures of a check. So are these three:

- `pairing`: a new text run with no old run at its DOM path, where the old runs with the same element and text have different contrast ratios and the verdict depends on which one it was. The gate reports every candidate ratio and doesn't pick one.
- `ledger`: an active row that matched nothing.
- `stale-cache`: an asset whose URL has a `ver` query and is the same in both builds, but whose bytes differ. A browser that cached the old file keeps serving it, so the change has to bump the theme version.

## Version bumps need no row

A theme asset URL in `<head>` (under `/wp-content/themes/`) whose only change is its `ver` value, moving from the old build's theme version to the new build's as each `style.css` declares it, is recorded as `version`. It's reported and passes without a row. Any other `ver` change fails as `head`: a plugin's or core's asset, or a theme URL whose `ver` isn't the theme version on both sides. A row can approve those like any other `head` record.
