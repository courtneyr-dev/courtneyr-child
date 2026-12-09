# Changelog

## 0.7.204

- Let a table set to Wide take the wide size (1100px) on a post. The post content and the Post Kinds wrapper both capped at 720px, so the setting did nothing; the wrappers now widen when a wide table is in the post, and other blocks keep the prose measure.
- Nest the Blog contents' H3 entries under their H2 and, on the 80rem side rail, open only the section being read. The current entry takes `aria-current="location"`, a bold label and a bar. The rail fades out while a wide block passes under it, and tabbing into it brings it back. Below 80rem, or without script, every entry shows.

## 0.7.203

- Add Settings > Reading choices for Daymark Marks: Daymark or the theme presents a Mark's own page, and Marks join or leave the Stream page and the homepage Stream lane. Singles, kind archives and feeds stay as they are; nothing registers while Daymark is inactive.
- Give a Mark's page an h-entry root when Post Kinds leaves its microformats to Daymark (it parsed as no entry), and keep a password-protected Mark's reply target and copy links off its page until the password is entered.
- Under the theme presentation with Post Kinds owning a Mark's microformats, keep the Mark's u-photo, u-video and u-audio, its Bridgy Fed link and a published Check In location, which left with Daymark's mf2 wrapper.

## 0.7.198

- Collapse the Blog contents below 80rem, hide the sticky rail scrollbar, and keep admin bar links reachable when their labels no longer fit.

## 0.7.195

- Keep the Blog contents rail beside the prose column when Post Kinds' wrapper is wider than the prose (articles with evidence labels), and keep the contents in the page flow when the gutter can't hold the rail.

## 0.7.187

- Let the Pantheon edge keep logged-out page HTML for a day (`s-maxage=86400`); browsers still revalidate after 10 minutes.
- Skip Ollie's WooCommerce pattern cleanup that loaded every pattern file on each request, and remove the same `ollie/woo-*` patterns by name.

## 0.7.186

- Add the Key takeaways block and share its styling with existing Yoast summaries. (#384)

## 0.7.185

- Restore contrast for Blog contents headings, links, and keyboard focus. (#382)

## 0.7.184

- Style quoted Reply sources as torn Periwinkle paper with a Russian Violet speech bubble. (#379)
- Add Yoast breadcrumbs to public singles and a sticky table of contents to Blog articles. (#380)

## 0.7.183

- Register Pegboard tag for Craft and Catalog clipping for Wish. (#373, #374)
- Match Jam singles to the folded J-card mockup and keep the source on the nested citation. (#375)
- Keep Comics credits and shelf titles within their rack bays and register the Bagged comic style. (#376, #377)

## 0.7.182

- Give Reply singles an article layout with a distinct source panel and optional quote. (#370)
- Keep Sleep duration bars legible in dark mode with JavaScript disabled. (#371)

## 0.7.181

- Group Favorite and Repost single content around their cards. (#363, #364)
- Match the Sleep dark palette to the approved mockups. (#368)
- Give untitled Check-in Stream cards a date link. (#366)

## 0.7.180

- Match the Read journal mockup's notes heading, torn edge, and dark-mode shadows. (#362)
- Register the Book style for Read cards. (#365)

## 0.7.179

- Give untitled Watch shelf links a visible and accessible name. (#356)
- Keep locked Watch cards on the spine shelf with their visitor-safe title links. (#358)
- Register the Event ticket style for RSVP cards. (#359)

## 0.7.178

- Keep Read metadata under the main title and render autosaved metadata in previews. (#352)
- Render one book and one link for mixed Read and Check-in shelf rows. (#353)
- Match the approved Read archive shelf headings and desktop book stacks. (#354)

## 0.7.177

- Keep default note callout headings on the callout palette in light and dark themes.
- Give eligible Read singles a wider reading record while keeping the divider and sample text in their existing layout. (#338)
- Test the layout and stylesheet hooks and cover incomplete reading record data. (#341)

## 0.7.176

- Keep a Favorite archive card that also carries a check-in on its printer-ivory paper and violet ink in dark mode, and match its unvisited link colours to plain Favorite clippings (cerulean at rest, violet on hover). Mixed visited links stay cerulean off hover; plain visited links keep the global visited colour. Light-mode colours are preserved; forced colours and plain clippings are unchanged. (#332, merged as 3f1f92f)

## 0.7.175

- Add an "Also a check-in" label to Like, Repost, Favorite and Jam archive cards for posts that also carry Check-in. The label appears only when Post Kinds for IndieWeb 1.10.3 or later (the selected-card API from its PR #604) is active and the card is a selected mixed row that is public, eligible and not hidden, not a protected shell, and whose check-in name tier allows it. With an older plugin the archives render the same markup as before. (#330)

## 0.7.174

- Register the Flyer style for Event cards and apply it to the existing single flyer and Stream tab. (#327)

## 0.7.173

- Register the Letter, Index card, Pin-back button, and Race bib styles for Reply, Bookmark, Mood, and Exercise. The existing archive, single, and Stream layouts stay the same. (#323, #324, #325)

## 0.7.172

- Add the Order Ticket and Coaster styles to Eat and Drink cards. The site keeps the existing single and Stream layouts. (#320)
- Give the 404 page a comic illustration and a control to pause the rotating rays. (#319)

## 0.7.171

Wave X: On This Day, yearly Wrapped posts and printable zines get their paint. All three need Post Kinds for IndieWeb 1.10.0, and each prints only what the plugin returns for published, password-free posts that ActivityPub doesn't mark quiet public. (#268, #267, #269)

- On This Day (#296). `/on-this-day/` uses the new `on-this-day` template: a cut-paper heading, today's date in the site's timezone, and earlier years' posts grouped by year. The Stream card and the single-post card get their paint too.
- Yearly Wrapped (#297). A Wrapped post's single gets a cut-paper title and its metric paint. The kind archive strip and the one-link Stream card show up to three metrics, and a Wrapped post that ActivityPub marks quiet public gets no Stream card.
- Printable zines (#306). The Export as Zine panel and the 8- and 16-page booklets are painted for screen, dark mode, forced colors and paper, and the new `zine-export` template part holds the panel. The 16-page contents page lists all 14 entries, and booklet text breaks between lines instead of cutting a line in half above the footer. A single post prints as ink on light paper with its byline and permalink, without comments, forms, the facepile, the newsletter banner or the reading bar.
- Every kind archive (#307). The 42 `taxonomy-kind*.html` templates print the Wrapped strip and the zine panel between the archive header and the archive's own content. The strip prints nothing until that kind has a published Wrapped post.

Under the hood: new `cr-on-this-day.css`, `cr-wrapped.css` and `cr-zine.css` load only where they're used, and `cr-print.css` grows by appended rules only. The `Version` change to 0.7.171 is also what clears each environment's `wp_theme_files_patterns-*` cache. CSS linting moves to stylelint 17 and `@wordpress/stylelint-config` 27, and the `q` quotes rule in `tokens.css` now parses (#305). The repository adds a GPL-2.0 license file (#295), Playground previews, dependency review, a Composer audit and Dependabot (#298), and dependency bumps (#299, #300, #304). `tools/` stays in `git archive` output, because courtneyr.dev's theme sync runs `tools/minify-css.mjs` from the archive.

## 0.7.170

Wave 8: tag posts and follow posts get their own pages. Both need Post Kinds for IndieWeb 1.9.2, and every new renderer reads only the facts PKIW returns for a public post, so a private, draft, scheduled, password-protected or trashed tag or follow post prints nothing new. (#261, #260)

- Tag posts (#289, #290). `/kind/tag/` shows one paper sheet per label, with the label on a strip of tape and each tag post as a die-cut "HELLO / my name is" sticker linking to the single and naming the tagged host, 12 a page. The single shows the first tag card as a tilted name-tag sticker beside an upright clipping, 64rem wide on desktop with Post Formats active, while the post text keeps the 720px reading measure. On the Stream a tag post is a one-link name-tag card.
- Follow posts (#291, #293). `/kind/follow/` is a Rolodex: the plugin's A to Z letters with its "Follows as OPML" link, then follow cards, 8 a page in 4, 2 or 1 columns. A follow single is one card (photo or initial tile, name, one site link, Followed date, note) over a flat wheel from 40rem, and on the Stream a follow is a one-link card. A visited follow name keeps the card ink at 8.1:1.
- The two XFN block styles from Link Extension for XFN 1.1.3 (`pills`, `plain`) and its blogroll and badge are painted to match the site.
- The old `.k-follow` and `.k-tag` Stream paint is gone from `cr-post-kinds.css`, now that both kinds render through their own cards (#292).

Under the hood: new templates and patterns `cr-tag-sheets-loop` and `cr-follow-rolodex-loop`; `cr-tag.css` (handle `courtneyr-tag`), `cr-follow.css` (`courtneyr-follow`, 21.7 KB) and `cr-xfn.css` (`courtneyr-xfn`, 5.0 KB) load only where they're used and join `RUCSS_INLINE_HANDLES`. `inc/series.php` passes series part IDs through `Public_Eligibility::filter_ids()`, and `purge_urls()` on `pkiw_public_eligibility_purge_urls` adds a post's series pages and the collections that reference it. `cr-post-kinds.css` goes from 381,725 to 379,753 bytes. The `Version` change is also what clears the `wp_theme_files_patterns-*` cache: core rebuilds it when the theme version changes, and without that the two new patterns don't register and both archives show no cards.

## 0.7.169

- On the Merge Conflicts series page, the tape above "Alongside the main series" sits on the card's torn top edge, like the reading desk's. It had ridden 11 px below the edge at 1440 px wide (4 px below at 720), because the label was centered against the taller book-stack drawing beside it.

Under the hood: `.cr-mc__companion > .cr-mc__eyebrow` is `align-self: start` instead of `center` in `cr-series-publication.css`. Measured on local: the tape starts 8 px above the card top in both cards at 1440, 720 and 375 px.

## 0.7.168

What changes on the Merge Conflicts series page (`/series/merge-conflicts/`) once its series categories exist in wp-admin:

- The sidebar card is "Alongside the main series": one block per child category of the `merge-conflicts` series category, in term order. The companion block names "Democratizing Publishing, Without a Process" and lists its four arcs, each stamped Planned until it has a published part, then linked with its count. The extras block lists the five newest extras by title and links the extras archive, so the /random/ case study is reachable from the series page. A block with nothing published ends on "Follow the investigation to hear when the first piece publishes," linked to the follow block. The hard-coded "First-person pieces run alongside the main series" sentence and the "Upcoming" line are gone; each block's description comes from its category term. Closes #269.
- Season 1 has a name. Parts filed on the landing show "What open source is" and its description on the season fold, as the Season 1 heading in the parts list, and in the post header tape ("Merge Conflicts · Season 1 · Part 9 of 9"), the way a Season 2 post reads.
- "Planned" replaces "Upcoming" on season folds and "Coming later" in the season index, matching the contents view.
- Seasons, arcs and child categories with no order set in wp-admin sort by slug, so `merge-conflicts-season-2` comes before `-season-5`. By name, "Community health" sorted before "Who decides". An order set in wp-admin still wins.
- Archives and headers away from the series page print the child category's own name: an extras archive reads "Extras" and "Alongside Merge Conflicts", not "Companion series to Merge Conflicts". The contents view's companion tape prints the category name.
- Extras carry no part numbers: no "Part 1 of 1" in the header tape, no number or "Part 1:" in the "In this series" drawer, no numeral or "Part 1" on archive rows, no part in the previous and next links. PublishPress Series stores a part for every published post, so the theme leaves it unprinted for a series that is alone in its child category.

Nothing changes on live until Courtney creates the `merge-conflicts` series category: term 1175 has none today, so the page keeps its flat parts list.

Under the hood: `collection()` returns the companion's own child category as `child`. New `landing_season()` holds Season 1's name and description as translatable strings for the `merge-conflicts` landing and returns them only once it has seasons. New `is_unnumbered()` is true for the only series in a child category. `order_terms()` breaks `term_order` ties by natural slug. `render_publication_companion()` renders the blocks, reusing `contents_item()` for arcs. In `cr-series-publication.css` the unused `.cr-mc__state` stamp rules are gone and the card's rules are rewritten (26,535 bytes, cap 30,720). `cr-series.css` hides an empty drawer number chip.

## 0.7.167

- The Merge Conflicts series feed (`/series/merge-conflicts/feed/`) keeps working when Season 2 starts. Once the series category `merge-conflicts` exists, the feed carries the parts filed on the landing, every season's parts and the extras, newest first. Before, a post filed on a season term or on `merge-conflicts-extras` never reached the series feed, because the feed read the landing term alone. Companion pieces stay out of it; each companion arc keeps its own feed. Season and extras feeds are unchanged.

Under the hood: `landing_feed_query()` in `inc/series.php` runs on `pre_get_posts` at priority 20 for a landing's main feed query and swaps the single `series` term for an exact `tax_query` on the landing, its seasons and the series in each child category named by the `courtneyr_child_series_feed_child_groups` filter (default `array( 'mc-extras' )`). It reads the queried object first, so the feed's channel title stays the landing's. A series with no category keeps core's feed query.

## 0.7.166

- On phones narrower than 374 px, the Event calendar (`/kind/event/`) shows My Calendar's day-by-day list, as it already did at 320 px. The seven-column grid starts at 374 px. Between 321 and 373 px the grid had split nine-letter words such as "Sentinel", "Recurring" and "Cancelled:" across two lines; a 360 px Android phone is in that range. Measured in Chromium and WebKit: both keep those words whole from 374 px up and split them at 372 px and below. iPhones (375 px and wider) keep the grid. (#231)

Under the hood: the two `@container mcmain` rules in `cr-event-calendar.css` start at a 344px content box, up from 312px. The container is 30px narrower than the viewport. `event-231.spec.mjs` runs its stacked-layout checks (hidden header row, block cells, tab order, 44 px targets, no horizontal scroll) at 360 px as well as 320 px.

## 0.7.165

- Nothing visible. On the Event calendar (`/kind/event/`), My Calendar's day numbers and weekday abbreviations carry `role="presentation"` beside their `aria-hidden`, like every other hidden ornament on the site since 0.7.138. Each still has its screen-reader text next to it ("November 14, 2026", "Monday"). Without the role, Accessibility Checker Pro flagged 42 elements on a month view (35 day numbers, 7 weekday headers). (#231)

Under the hood: `inc/event-calendar.php` runs `A11yOutput\hidden_is_presentational()` on the `post-kinds-indieweb/event-calendar` block at priority 999, after the calendar has rendered. A month loaded by My Calendar's own navigation script after the page loads is not covered; the first render is.

## 0.7.164

What you see change on courtneyr.dev:

- Events have a calendar. `/kind/event/` shows the My Calendar month grid under the same header as every other kind archive: a framed paper grid with tape at two corners and the month on a torn strip. It keeps seven columns down to 375 px wide and becomes a day-by-day list at 320 px, where seven 44 px targets don't fit. Each event in a day cell is a button that opens its details. The grid appears once My Calendar is active on the site. (#231)
- An event post is a flyer: the event name, one date line, the time, and the location hang below it as tear-off tabs. A cancelled event carries a notched "Cancelled" sticker. In the Stream an event is one tear-off tab with its name and date, and the whole tab is the link. The Stream tab never prints a location. (#231)
- RSVPs have their own archive, a ticket on the single post and a ticket stub in the Stream. (#251, #277)
- Presentations show as a badge wall on their archive, a record on the single post and a badge in the Stream. (#262)
- Trips show as passports and itineraries as wallets, with travel cards in the Stream. (#244)
- New Relic's browser agent loads under the site's enforced security policy, so it stops logging a blocked-script error on every page. (#280, shipped to the site first as 0.7.162.1)

Under the hood: each kind paints from its own sheet, all in `RUCSS_INLINE_HANDLES` and all under the 30,720-byte cap: `cr-rsvp.css` (29,586), `cr-presentation.css` (24,680), `cr-travel.css` (30,650), `cr-event.css` (14,246) and `cr-event-calendar.css` (19,369). The older Stream paint for `.k-event`, `.k-rsvp`, `.k-trip` and `.k-itinerary` leaves `cr-post-kinds.css`: 36 rules and three grouped selectors, which takes that sheet from 389,402 to 381,725 bytes. The calendar region comes from Post Kinds' event-calendar block and renders only when My Calendar is active and the calendar setting is on; the theme styles My Calendar's own markup and adds no calendar markup of its own. An event's location prints exactly as Post Kinds' event card prints it, so the plugin's "Hide location" rules decide what shows. A password-protected RSVP, trip, itinerary or event now shows in the Stream as its "Protected:" title link with no paper card behind it, the way protected jam, wish, like, question and presentation cards already do; the older rules were the only thing drawing that paper.

## 0.7.163

- X posts embedded in a post show as live X cards for readers who accept marketing cookies, the way they look in the editor. The site's security policy had blocked X's embed script, so every reader saw the plain quote. The X hosts are added only on posts that hold an X embed; readers who decline cookies still get the quote.

## 0.7.162

- In dark mode, the table of contents on Merge Conflicts posts keeps its light-orange card. Dark mode had turned the card cerulean behind violet links (2.45:1, below the 4.5:1 WCAG 1.4.3 floor); violet on light orange is 12.6:1. Light mode is unchanged.

## 0.7.161

- Web story cards in the Stream show as paper cards (border, hard shadow, tilt, padding). The Stream page strips every Post Kinds card bare, and that rule outranked the story card's own. Posters keep their 3:4 shape instead of a 9:16 crop that left a blank strip.

## 0.7.160

Under the hood: the zine table sheet (`courtneyr-block-core-table`) joins `RUCSS_INLINE_HANDLES`. It loads only on pages with a Table block, and Perfmatters builds one used CSS per URL type from the first page it sees, so a post without a table could have left the tables in other posts unstyled.

## 0.7.159

What you see change on courtneyr.dev:

- Tables in posts look like the rest of the zine: a paper sheet with an ink border and the hard shadow, the caption on a strip of tape above it, an ink header row with each column's name on its own paper strip, dashed ruled lines between rows, and the first column set as the row's question. On a phone each row becomes its own small card, and every value carries its column's name. Screen readers still read a table at every width.
- The Merge Conflicts "Follow the investigation" band is periwinkle paper in light, dark and system mode alike, the way the home page's closing band keeps its color.
- The Merge Conflicts contents are ready for seasons. While the series has only its own parts, the page keeps today's Part 1 to 3 list. Once a season series is added to the Merge Conflicts group, the contents become folding seasons, like "In this series" on a post: the parts filed on Merge Conflicts itself are Season 1, each season series counts on from 2, a season with published parts opens with its parts listed, and an upcoming one stays closed and points to the follow band.

Under the hood: `inc/table.php` copies each header cell's text onto the body cells of its column as `data-cr-label` and states the table roles through the HTML API; `assets/css/blocks/core-table.css` loads only where a Table block renders. `render_season_folds()` in `inc/series-views.php` draws native `details` rows styled by `cr-mc-seasons.css` (in `RUCSS_INLINE_HANDLES`); `landing_season_offset()` keeps `season_number()` in step on post tapes and labels. Tests: `php tests/php/table-test.php` (needs `CR_WP_CORE`), `php tests/php/series-test.php`.

## 0.7.158

What you see change on courtneyr.dev:

- Published web stories show in the Stream (`/stream/`) in date order among the other entries, each as a paper card with its 9:16 poster, a "Web story" tape label, the title and the date. The whole card is one link to the story. Drafts never show. (#268)
- Previous/Next rows keep a gap below them everywhere (singles, archive pagers), so the lavender "More from the blog" band no longer touches the chips.
- The lavender band at the foot of a post has a torn paper top edge, the same tear as the Merge Conflicts follow band. Any full-width periwinkle group gets the same edge.
- On the Merge Conflicts page, the cut-paper title is the same size as the Stream's and every other archive's (68 px tiles, was 35 px). On wide screens the "A field guide to decisions" tape and the "Twelve projects" patch sit to the right of the title, centered on it; on narrow screens they stack under it. The "Follow the investigation" band runs edge to edge, torn on top only, and meets the footer with no ivory gap.

Under the hood: `inc/stream-stories.php` flags the Stream page's Query Loop, adds `web-story` after every other `pre_get_posts` filter, and moves the surface meta clause into a subquery so stories pass by post type while posts keep the routing policy's own SQL. The card comes from Post Kinds' `pkiw_stream_card_kind_render` filter; `cr-stream-story.css` loads only when a story card renders and is in `RUCSS_INLINE_HANDLES`. The tear is `assets/img/paper-edge-top.svg`, an 8 px strip cut from `mc-paper-edge.svg`, used as a mask layer so the depth stays fixed at any band height. The follow section's pattern alignment is now `full`. Tests: `php tests/php/stream-stories-test.php`, `php tests/php/toc-test.php`.

## 0.7.157

What you see change on courtneyr.dev:

- A post's table of contents is a paper card with a hard shadow, its heading on a strip of tape, and each entry on a dashed ruled line with the marker highlight on hover and keyboard focus. When every entry already opens with an emoji, as Merge Conflicts headings do, the ✦ bullet drops so the emoji isn't doubled.
- Footnote numbers sit inside the footnotes box; two-digit numbers no longer cross its border.
- Post bodies get one blank line, the text's own line height, between paragraphs, lists, quotes and evidence groups, so spacer blocks aren't needed between them.

Under the hood: `inc/toc.php` adds `cr-toc` and `cr-toc--emoji` to Yoast's block through the HTML API (no new `preg_` lines) and loads `cr-toc.css` only where the block renders; the handle is in `RUCSS_INLINE_HANDLES`. The prose rhythm rule and the footnote padding live in `components.css`. Test: `php tests/php/toc-test.php`.

## 0.7.156

Presentation saved on site through temporary Additional CSS; equivalent theme deployment remains pending:

- Post-content containers containing evidence groups, including Post Kinds semantic wrappers, can use the theme's wide measure. Ordinary paragraphs retain the normal reading measure; other post-content containers keep their existing width.
- Evidence groups override the legacy generic wide-alignment cap, allowing labels to reach their margin layout when space permits.
- All 24 existing labels were migrated, saved, and reopened across three posts. Canonical content matches the expected migration, statuses remain Draft/Published/Published, and all three native visual editors show zero invalid-block warnings.
- Live checks verified the wide margin layout, stacked layouts at 375px and 720px, the draft's dark appearance, and visible keyboard focus on a label link. Actual 200% zoom, forced colors, print, and axe remain untested; see the integration handoff for the precise scope and measurements.

## 0.7.155

Prepared presentation changes; deployment and existing-post migration require verification:

- Six evidence-margin patterns use distinct stamps and stickers with live, linked label text. The account bubble points toward its passage; hypothesis uses a thought cloud.
- Labels occupy a separate margin when the content area has room and move above their passages on narrow layouts. A passage can contain multiple native blocks.
- The patterns use the same presentation in the editor and frontend. Existing tape labels keep their current behavior until their posts are migrated.

## 0.7.154

What you see change on courtneyr.dev:

- The handwritten masking-tape note sits in the horizontal center of the blue Methods & Sources box, retaining its overlap along the top edge on desktop and phones.

## 0.7.153

What you see change on courtneyr.dev:

- The Merge Conflicts Reading Desk links to Part 1 on a quiet paper surface instead of an orange box, with an underlined title and no heavy frame or offset shadow.
- Its text uses the paired surface and ink colors in light and dark appearance, including hover, active and keyboard focus. Text contrast is 15.00:1 in light appearance and 17.08:1 in dark appearance; keyboard focus keeps the two-color outline.

## 0.7.152

What you see change on courtneyr.dev:

- The “In this series” drawer uses the approved quiet paper treatment: a periwinkle label, an inked chevron, and numbered reading links. It starts closed and keeps native keyboard controls, with no outer frame or hard shadow.
- The featured image has 48px of space after the drawer on desktop and 32px on phones, whether the contents are open or closed. Other details blocks and images keep their existing layout.

## 0.7.151

What you see change on courtneyr.dev:

- Able Player transcripts start closed. The Transcript control opens and closes them, and keyboard users can focus and scroll the transcript panel. The open panel follows your light or dark appearance instead of showing a white box.
- The Merge Conflicts contents list fills with published series posts when no seasons are configured. It updates from WordPress as you publish, using the same reading order as the article list.

## 0.7.150

What you see change on courtneyr.dev:

- The Merge Conflicts series archive follows the approved zine mockup: a cut-paper masthead, a decision collage, the embroidered concert patch, and a handwritten annotation above Methods & Sources.
- Methods & Sources, the reading desk, companion research, and Follow the investigation use torn-paper surfaces, hand-drawn illustrations, tape labels, and rough marker accents. The layout adapts to phones and light or dark appearance.
- The contents list uses the seasons announced in WordPress. The reading desk and companion links show published, password-free articles only; Methods stays unlinked until its page is public. Later archive pages skip the Methods introduction.

## 0.7.149

What you see change on courtneyr.dev:

- Body text is a little bigger everywhere: the base size goes from 16px to 17px (`--cr-text-base`, 1rem to 1.0625rem).
- Blog posts use the same column as pages: 720px for text and 1100px for wide blocks, instead of 80% of the window on screens 1024px and wider.
- Footnotes sit in a closed "Footnotes (N)" details block at the end of a post, in 14px type. Following a footnote marker opens it and jumps to the note.

## 0.7.148

What you see change on courtneyr.dev:

- Merge Conflicts evidence labels ("Label: verified." and the rest) sit left of the claim they label, tilted twice as far as a plain tape label, with the claim's text wrapping beside them. It applies to a Tape label paragraph that also has the class `cr-evidence-label`; other tape labels don't change.

Version 0.7.147 is taken by the Able Player transcript PR (#258).

## 0.7.146

What you see change on courtneyr.dev:

- A post in a series loses the dark line between its series header (tape, description, "In this series") and the featured image.

## 0.7.145

What you see change on courtneyr.dev:

- The image set in PublishPress Series' "Series featured image" field now shows on the Merge Conflicts landing, taped under the cut-paper title on wide screens and after the start line on phones, with the media library's alt text. Nothing changes until an image is set.
- That image becomes the series page's share preview (Open Graph), in place of the site-wide default card. A social image set on the series term in Yoast still wins. A season archive uses its own image, or its collection's.

Under the hood: `Series\series_image()` reads the plugin's `orgseriesicons` table through `series_get_icons()` (read-only) and rebuilds the URL with `seriesicons_url()`; `Series\series_share_image()` hooks `wpseo_add_opengraph_additional_images`, which Yoast 28.5 fires after the term's own image and before its default. New `cover` view in `courtneyr/series-guide`, placed in the masthead pattern.

## 0.7.144

What you see change on courtneyr.dev (Merge Conflicts landing, copy only, Courtney's decisions of 2026-11-02):

- "How the series is organized" says the series is planned in eight seasons, without the 100-part total, which the outline still moves.
- The methods file's "why it matters" uses the methods page draft's own wording: "Every post in the series links to it. When a count or a claim changes, its log says what changed and when."

Kept as shipped in 0.7.143: the twelve-project list with the Season 3 sentence, and "Every part will link to it." under the "Not published yet" stamp.

## 0.7.143

What you see change on courtneyr.dev (the Merge Conflicts landing; other series archives only lose the sticky note):

- The masthead sets the thesis as a statement beside the cut-paper title, with its three questions (who decides, how they decide, who can review) marked in orange, and a way in under it: "Start with Part 1" and, once there are two parts, the latest one. With nothing published it says so and links to Follow along.
- Methods & Sources becomes a compact research file: why it matters, what the methods page holds (what the series compares, the six evidence labels, the twelve fairness rules, right of reply and corrections, who's writing), and the link, or a "Not published yet" stamp until the page is public.
- A new "How the series is organized" section: the planned scale (100 parts in eight seasons), the twelve projects Season 2 compares, the companion series, then a contents page that lists every season and companion arc that exists as a series term, with published counts or a "Planned" stamp.
- One Follow along block at the end replaces the launch card's links.
- Page 2 on skips the methods file and the introduction.
- Removed: the postmark, the postage stamp, the field-guide tape, the hash, the notebook drawing, the margin note and arrow, the dried flowers, the registration marks, the paperclip and the handwritten note over the parts. Row dates and reading times move from 12 px capitals to 14 px text, and rows in a season section no longer repeat the season.

Under the hood: `courtneyr/series-guide` trades the three art views for `start`, `contents` and `follow`; `cr-series-art.css` is replaced by `cr-series-front.css` (13 KB, in `RUCSS_INLINE_HANDLES`). New patterns `cr-series-mc-masthead` and `cr-series-contents`; `cr-series-methods` is rewritten from the methods page draft. Once the contents view renders, the season chips, the bottom companion list and the launch note step aside so each fact appears once. `Series\skip_front_matter_when_paged()` drops the methods file and introduction on later pages. `series-test.php` checks the landing order, the front matter and the removals.

## 0.7.142

What you see change on courtneyr.dev:

- Series archives group their parts by season, the way the Merge Conflicts mockup lays them out: each season gets a tape label ("Season 1"), its title and description, and a white panel of numbered rows. A row shows a big numeral (yellow for a season's first part), the date, season and reading time, the title, the excerpt and an arrow, and the whole row is the link. A featured image on a season's first part sits taped in the panel's left gutter on wide screens. A series without seasons gets one panel. A handwritten note on the first panel says only published essays appear and new parts join as they come out.
- The season index under the orange rule becomes one line of chips; seasons with nothing out say "Coming later" and don't link.
- The archive header puts the cut-paper title on the left and the description on the right on wide screens, and drops the parts and seasons counts (Courtney, 2026-11-02). A season's header still links back to its collection.
- Merge Conflicts only: a torn sky-blue Methods & Sources band with a notebook drawing and a pen arrow; a postmark ("Open source · People · Processes · Power"), a postage stamp and a "A field guide to decisions" tape label in the header's top-right corner; a hand-drawn hash beside the title; and, in the wide margins once parts exist, a handwritten "Same questions, different projects" with its arrow, a sprig of dried flowers, registration marks and a paperclip on the first panel. All of it is decoration, hidden from screen readers, and none of it shows where the margins can't hold it.
- The launch card gets a strip of tape.

Under the hood: `Series\group_parts()` filters `core/post-template` on series archives and wraps its rendered rows in season sections, so the main query, its ten-per-page pagination and the post template stay core blocks; it reads each row's post ID with `WP_HTML_Tag_Processor` (no new `preg_` calls). The `courtneyr/series-part` bindings source gains `numeral` ("03") and `read` ("12 min read", 238 words a minute) keys; the numeral paragraph is `aria-hidden` with `role="presentation"` and the "Part 3" label stays in the text, visually hidden. Part titles are `h3` under the season `h2`. `courtneyr/series-guide` gains `hero-art`, `methods-art` and `margin-art` views; the postmark comes from `inc/stamps.php`. New `cr-series-art.css` (9 KB) loads only where an art view renders and is in `RUCSS_INLINE_HANDLES`. `series-test.php` adds 14 checks.

## 0.7.141

What you see change on courtneyr.dev:

- Nothing visible. Accessibility Checker Pro stops flagging the dot between "Merge Conflicts" and "Part N" in a series post's tape label, and the arrows on the previous/next part cards.

Under the hood: the three `aria-hidden` spans in `inc/series-views.php` now carry `role="presentation"`, the rule 0.7.138 set for every decorative element. `series-test.php` fails if one goes back without it.

## 0.7.140

What you see change on courtneyr.dev:

- Series archives (`/series/<slug>/`) get their own page: the cut-paper title and description, a published-parts count, the published parts as numbered cards in part order, ten per page, and a launch note instead of the Stream's "No posts in this stream yet" when nothing is out. The Merge Conflicts landing adds a sky-blue Methods & Sources callout before the parts; its link appears only once the methods page is published.
- Posts in a series replace PublishPress Series' two boxes with one header (a tape label such as "Merge Conflicts · Part 1 of 1", the series description, and a collapsed "In this series" list of published parts) and add previous/next part cards after the footnotes.
- `/series-toc/` and the series category pages (`/series-category/<slug>/`) use the theme's archive layout.

Under the hood: `inc/series.php` turns the plugin's `the_content` insertions off through its own `pp_series_add_series_content` filter, dequeues its stylesheets, and orders series archives by `_series_part_{term_id}` in `pre_get_posts`. A series group with the same slug as a series makes that series a collection landing whose other group members are seasons and whose child groups hold companion arcs; groups are read through the plugin's `series_grouping` shadow posts without calling `get_groups_in_series()`, which inserts missing ones. Everything lists published, password-free posts only. New: `courtneyr/series-guide` block, `courtneyr/series-part` bindings source, `cr-series.css` (in `RUCSS_INLINE_HANDLES`), templates `taxonomy-series`, `taxonomy-series-merge-conflicts`, `taxonomy-series_group`, `series-toc`, and `tests/php/series-test.php`.

## 0.7.139

What you see change on courtneyr.dev:

- Nothing visible. This release exists to carry the theme's PHP tests into continuous integration and to prove the autopilot's release gates on a real deploy (Wave 0 rehearsal 3).

Under the hood: the new "PHP unit tests" GitHub Actions job runs all 114 `tests/php/*-test.php` files against WordPress 7.1.4 and Post Kinds for IndieWeb's `develop` branch, and fails on any nonzero exit or `SKIP` line; branch protection now requires it (#248). `collection-template-test` checks `functions.php` for its two collection requires directly, instead of a diff against `origin/main` that only held on the PR that added them.

## 0.7.138

What you see change on courtneyr.dev:

- Nothing visible. Accessibility Checker Pro stops flagging decorative icons and covers on the Stream, singles and kind archives: every `aria-hidden` ornament now also carries `role="presentation"`, as the theme's own ornaments already did.

Under the hood: `hidden_is_presentational()` in `inc/a11y-output.php` adds `role="presentation"` to each `aria-hidden="true"` element that has no role (an `<img>` excepted) on `core/post-content`, `core/post-template`, the stream card and `courtneyr/archive-identity`, at priority 999 after every adapter. The checker's `aria_hidden_valid_usage` rule tests each element on its own, so an icon `<svg>` inside a hidden badge failed too (#245). `stream-style-pruning.spec.mjs` reads a deferred sheet's `data-cr-href`.

## 0.7.137

What you see change on courtneyr.dev:

- While the cookie consent dialog is open, tabbing to a link scrolls it above the dialog instead of leaving it hidden underneath (WCAG 2.4.11, #109). The page also gains room at the end so the last links can scroll clear of the dialog.

Under the hood: `site-ux.js` watches `.cmplz-cookiebanner` with a ResizeObserver and sets `--cr-consent-covered` on `<html>` (the dialog's height, capped at 60% of the viewport) while it shows, rerunning on Complianz's `cmplz_cookie_warning_loaded` event and on resize. The `html` rule uses that variable for `padding-bottom` and `scroll-padding-bottom`, falling back to the Manage consent button's 50px (#241). The Playwright a11y spec skips tests whose dev-only fixture is missing locally instead of failing, and the focus-ring test writes its inline outline after focus (#242, #108, #110, #113).

## 0.7.136

What you see change on courtneyr.dev:

- The theme switcher in the header shows which option is on again (Light, Dark or System) and tells screen readers which one is pressed. Since #207 it lost that state as soon as the page finished loading, though clicking still changed the theme.
- /stream/, the kind archives and the home page start drawing sooner: the collection and pagination stylesheets no longer block first paint on pages that don't use them (indicative throttled Lighthouse on dev: /stream/ LCP 4.6-4.8 s vs 5.2-5.4 s on 0.7.135).
- Tables, code blocks, separators and figure captions in posts keep their styling when a post is the first of its type that Perfmatters sees.

Under the hood: the theme toggle store read `getElement().ref` in its `pressed` and `isActive` getters, which is null while bindings render; it now reads `getElement().attributes` (#237). `cr-collection.css` loads only where a collection card or group renders, `cr-nav.css` joins the deferred sheets on the front page, and Syndication Links' and IndieWeb's stylesheets are dequeued on the stream, /blog/ and kind archives (#236). `RUCSS_KEEP_SELECTORS` keeps `hr`, `figcaption`, table and code rules in post used CSS and `ol>li` markers in tax used CSS (#236). CI also checks for `:root:not([data-theme])` rules with no system variant (#238).

## 0.7.135

What you see change on courtneyr.dev:

- Dark mode, default setting: the yellow highlighter on the home page, About and the blog intro is a solid yellow block again, so the dark text stays readable (it was dark navy on near-black over the top half of each line, 1.04 to 1.37:1; now 8.98:1).
- Numbered lists in posts sit inside the text column with the numbers visible, on phones and desktop.
- Windows High Contrast: highlighted text keeps its highlight.
- The header keeps its final size while the page loads, so /blog/ no longer jumps when the main stylesheet arrives (it could shift 0.2 when the page type's used CSS lacked the header rules).

Under the hood: the highlight's dark rule matched `:root:not([data-theme])`, but `no-flash.js` writes `data-theme="system"` for every visitor with no stored choice, so it never applied; the dark-mode selector lists in `components.css` and `cr-post-kinds.css` now use `:root:not([data-theme="light"])`, as `tokens.css` does, and the twelve `cr-post-kinds.css` rules that had a separate `[data-theme="system"]` copy lose the copy. Core's `ol:where(.wp-block-list)` padding names a spacing preset this theme doesn't define, so `components.css` adds a scoped rule and `wp-block-list` joins the post keep classes. `inc/enqueue.php` prints the header's first-paint rules inline with `components.css`'s handle (#232, fix/blog-header-first-paint).

## 0.7.134

What you see change on courtneyr.dev:

- Each quote on /kind/quote/ is now the single quote's pinned notecard: the same paper color, pin, tilt, quote mark, handwriting and highlights as the quote's own page. Long quotes show their first nine lines.

Under the hood: inc/quote-book.php draws the notecard on each quote-book entry from the single's helpers in inc/quote-note.php and the post's own quote block, and cr-quote-book.css carries the single's notecard rules (#233).

## Unreleased

What you see change on courtneyr.dev:

- Nothing. This is a CI check; no stylesheet changed, so there is no version bump and nothing to deploy.

Under the hood: `tools/css-guardrails.mjs` (`npm run lint:css-guardrails`, a new CI step) enforces the 30 KiB sheet budget with a ceiling on today's oversized sheets, no new selector list naming two kinds, `RUCSS_INLINE_HANDLES` entries that resolve to a sheet, and a decision on purpose for every new `cr-*.css`. The baseline is `tools/css-guardrails.baseline.json`. `CLAUDE.md` carries the rules.

## 0.7.133

What you see change on courtneyr.dev:

- The listen archive's header sits centered over the boombox, with a short orange marker under its description, and the boombox still life is redrawn as torn-paper collage.

Under the hood: cr-archives.css composes the listen header on the boombox axis and restores the 8rem short marker; the still-life SVGs use the palette's paper-fibre, halftone, torn-edge and hard-shadow vocabulary (#229, PKIW #226, Codex mockup fidelity 98).

## 0.7.132

What you see change on courtneyr.dev:

- Quote, issue, collection and drawn-comic posts get their own designs: a commonplace book at /kind/quote/, repair-shop claim tickets for issue posts, a museum display cabinet for collections, and a sketchbook with an open spread for comics you drew. Before this release those files were in the theme but never loaded, so the plugin's default layouts showed.
- Issue posts and collections appear on /stream/, and drawn comics preview there (with the site's cr-content-surfaces 1.6.0).

Under the hood: functions.php requires inc/issue.php, single-issue.php, stream-issue.php and comic-strip.php, and tests/php/functions-requires-test.php fails if an inc/ file isn't required. The quote book's dark-mode rule uses a new --cr-paper-rule token instead of a raw hex. Each kind passed a Codex mockup-fidelity loop on the local stack (#257 99, #264 97, #240 97, #266 97). Carries 0.7.131's sync-time CSS minify, which dev and test already serve; the version moves past it so caches fetch the new sheets.

## 0.7.131

What you see change on courtneyr.dev:

- Nothing you can see. Every page looks the same; the theme's stylesheets are smaller on the wire.

Under the hood: `private/bin/sync-theme.sh` in the deploy repo now runs `tools/minify-css.mjs` (esbuild 0.28.2, pinned) on its export of this repo before it copies the theme, so deployed stylesheets are minified with the same names and paths. The sources here stay commented. CI runs the same script with `--check`. `CR_MINIFY_CSS=0` makes a sync copy the sources unchanged.

## 0.7.121

What you see change on courtneyr.dev:

- Gallery singles carry more of the zine page at every width, not only in wide margins. A contour-map fragment peeks past the masthead on wide screens and as a torn tab under its corner on narrower ones. A short torn violet scrap sits at the start edge and a gridded blue strip at the end edge. Beside the sheet: a handwritten note with a heart above it, a stamp sticker on its bottom corner, a one-line word strip from 1024 px, and a doodle (star, ring, film strip or arrow) chosen per post. The margin postmark is gone, so the masthead postmark and the sticker are the page's two stamps (#197, #199).
- Quotes come on five papers: Lavender, Ivory, Peach, Sky and Butter, each a block style on the Quote block. A quote with no paper picked gets one seeded by its post ID, and the same quote shows the same paper on its single, /kind/quote/ and the Stream (#189).
- The new keepsakes block beside the gallery sheet carries role="presentation" with aria-hidden, like the other zine ornaments since 0.7.120, so Accessibility Checker accepts it (#198).

Under the hood: the note, sticker, word strip and doodle text lives in data-text attributes and CSS draws it, so none of it joins the post content, its microformats or the accessibility tree. The release bump gives the served stylesheets a new ?ver= on test and live, which ran an earlier 0.7.120 build.

## 0.7.118

What you see change on courtneyr.dev:

- A photo post with a single image prints it in a photo-frame block style: Polaroid, Taped print, Photo corners, Postcard or Film frame. The author picks one on the Image block, or the post's seed picks one. The projector bars are gone from these singles (#190).
- A gallery-format single, and a photo post whose gallery the projector would take, prints as a zine photo essay. The H1 sits in a photocopier-black masthead with the kind patch, category stickers and a postmark of the post's date and frame count. The panels are numbered and laid out by each picture's real shape without cropping, and core's lightbox steps through all of them (#190).
- Gallery singles carry zine and field-journal pieces in the page margins on wide screens: halftone, a taped legal-pad scrap, ink spatter, a postmark, a sewn patch, index ticks and a fold. The post ID picks one of three arrangements. The gallery sits on a second sheet of graph paper held with washi tape, and related posts open on a torn, taped edge. Phones keep the paper and tape and drop the margin pieces (#192).
- On a gallery single with likes, bookmarks or reposts, the reactions sit on a taped scrap beside the newsletter band, which turns to graph paper. The scrap shows a count for each kind ("3 likes" to a screen reader) above the avatar pile, which keeps each response's link (#192).
- A single with no likes, bookmarks or reposts no longer leaves an empty band between the post and the newsletter (#191).
- A wish clipping on the Stream shows its torn top edge in light mode, and its chips and date line up with the title (#185).
- On the Stream, a single photo prints as a polaroid again and a gallery photo post as a photo booth strip, as before W3. "+N more frames" on a strip is text, so each Stream item keeps one link (#186).
- /kind/quote/ prints each quote as the single's pinned sheet: pin, the full quote with its citation, handwritten at 120 words or fewer, and the date. The Stream keeps its preview note (#187).

Under the hood: the empty-reactions drop moved from inc/like.php to the shared single filters in inc/post-kinds.php. inc/gallery-zine.php and assets/css/cr-gallery-zine.css are new, and assets/css/cr-photo-frames.css adds the frame styles. On gallery singles, IndieBlocks' facepile gets three count-only blocks ahead of its avatar block through render_block_data.

## 0.7.117

What you see change on courtneyr.dev:

- The front page also loads cr-home-sections.css, cr-paper.css and the kind sheets that survive pruning without blocking the first paint. Measured on Pantheon test, the front page went from 30 cr-* stylesheets to 7, none render-blocking, and throttled LCP from 4.26 s to about 2.5 s (#193).

## 0.7.116

What you see change on courtneyr.dev:

- The front page loads cr-post-kinds.css without blocking the first paint: the stylesheet swaps in from print media, with a `<noscript>` copy. With the sheet blocked outright, the first viewport at 412 and 1440 px stayed pixel-identical, so nothing on screen waits for it. /stream/ keeps it render-blocking (#193).

## 0.7.115

What you see change on courtneyr.dev:

- The front page and /stream/ load only the kind stylesheets their cards use, not all of them. On 2026-10-19 that was 26 render-blocking cr-*.css files on the front page for cards of five kinds (#193).

Under the hood: inc/stream-style-pruning.php records the classes of every rendered block and dequeues a kind sheet when none of its distinctive classes rendered. Shared sheets, generic classes and sheets with no distinctive class are never pruned. tests/playwright/stream-style-pruning.spec.mjs is the contract.

## 0.7.114

What you see change on courtneyr.dev:

- Video posts leave the generic archive template. /kind/video/ prints year shelves of camcorder tapes, 12 a page, with one link on each tape and a year heading that repeats when a year runs onto the next page. The video single puts its title in a tape-label strip above the player, as the page's one H1, with the date and run time beside it. On the Stream a video is a compact tape spine.
- The listen shelf at /kind/listen/ gains a type nav, All and Podcasts. Podcasts at /kind/listen/?pkiw_listen_type=podcast print as a lineup with a station for each show, 12 lines a page. A podcast single opens with a record (kind label, Show, Episode, Tuned in, rating and a listen or find-it link) ahead of the post, and a podcast on the Stream is a call-sign card with one link. Music listens keep their cassette.
- Audio posts print as a cassette log at /kind/audio/, grouped by month, with the answering machine in the header. The audio single lifts its player into an answering machine and opens the transcript as a sheet beside it when a transcript is stored. An audio cassette on the Stream grows with a long title instead of cutting it off.
- Jams print as a jukebox at /kind/jam/, with a Now Playing lead on page 1, month shelves and three, two or one columns. The jam single is a J-card with insert, details, spine and note panels, and the embedded player follows the card once. A jam on the Stream is a strip.
- Wishes print as a catalog at /kind/wish/, grouped by type in three, two or one columns, with the priority as text and a circle on high-priority items. The wish single drops its repeated picture. A clipping for the Stream is in the theme and appears once the site repo adds wish to the Stream kinds at release.
- Questions print as slips at /kind/question/, grouped by answer status, with the answers listed on each question. A question slip for the Stream is in the theme and appears once the site repo adds question to the Stream kinds at release.
- Video and audio players on video and audio posts no longer autoplay. They show controls and load metadata only.
- An untitled audio, jam or question post prints a real H1 that reads "<Kind>, <date> at <time>". An untitled wish prints its item name.

Under the hood: cr-post-kinds.css no longer paints the video, jam, wish and question Stream cards, since each kind's own stylesheet does. functions.php requires the 13 new kind files (inc/video.php, single-video.php, stream-video.php, audio.php, single-audio.php, jam.php, single-jam.php, single-podcast.php, wish.php, single-wish.php, stream-wish.php, question.php and stream-question.php). tests/routes.mjs adds the video, audio, jam, podcast, wish and question archives, page 2 for video, audio and question, and 26 seeded singles named by fixture key. a11y-markup.spec.mjs puts the six archives through the cut-paper title, header, pager and one-link tests, and checks that each seeded single prints one H1.

## 0.7.113

What you see change on courtneyr.dev:

- Mood posts print as a year grid at /kind/mood/, one cell per day coloured by mood family, with a legend and a card for each day. The mood single gains the family name and an "Intensity N of 5" line beside the pin.
- Weather posts print as an almanac month at /kind/weather/, with one station log per weather single. A thermometer card for the Stream is in the theme and appears once the site repo adds weather to the Stream kinds at release.
- Exercise posts print as a training log at /kind/exercise/, four weeks a page, with a medal row for personal bests and a race bib for each workout. The bib has a matching corner on the Stream.
- Sleep posts print as monthly chart sheets at /kind/sleep/, 31 nights a page, with a night record and moon phase on each single. A sleep sticker for the Stream is in the theme and appears once the site repo adds sleep to the Stream kinds at release.
- Craft posts print as a pegboard at /kind/craft/, with a three-column project single (cover and facts, materials and tools, numbered steps) and a tool tag on the Stream. Craft posts of 4,000 characters or more stay on the Blog until the site repo's long-post exemption for craft ships at release.
- Notes print as week boards of sticky notes at /kind/note/.
- The Previous and Next links on an untitled exercise or sleep post name it by kind and date, without the time. A note keeps its time.
- An untitled sleep post on a Blog card reads "Sleep, <date>". An untitled note keeps "Entry from <date>".
- Untitled mood posts, and protected or private untitled singles, print a real H1 (#170).
- An Aside scrap on the Stream has one link, its Read more chip, and an untitled scrap's heading reads "Aside" again (#176). An image-heavy note or scrap shows its "+N" image count as text.

Under the hood: functions.php requires the 10 new kind files (note needs no new file). tests/routes.mjs adds the mood, weather, exercise, sleep, craft and note archives, page 2 for weather, exercise, sleep, craft and note, and 18 seeded singles across the six kinds (named by fixture key, including the weather privacy singles A12 and M01). a11y-markup.spec.mjs covers the new archives and points the generic-template checks at /kind/article/, which still serves taxonomy-kind.html.

## 0.7.112

What you see change on courtneyr.dev:

- Chicken posts print as an egg-carton archive, with a coop-board single and an egg on the Stream.
- Photo posts print as contact sheets at /kind/photo/, with the photo single and a slide on the Stream. The polaroid and the booth strip are retired for photo posts.
- Favorites print as a star chart, with a scrapbook single and a clipping on the Stream.
- Acquisitions print as receipts, one bag per post, with a receipt single and a stub on the Stream.
- Reposts print as zine spreads, with a taped-clipping single and a clipping on the Stream.
- Photo singles 3925, 1820 and 1332 start printing their featured image. The file for 1332 is missing on dev, so that single shows the missing-image state there.
- The map alt text from Simple Location drops the street address on every kind unless the street is visible on the page.
- Article cards lose the Read more link and the meta strip. They keep their hero captions (W3-G10 answer).

Under the hood: functions.php requires the 14 new kind files, tests/routes.mjs adds the six W3 kind archives plus page 2 for photo, favorite, acquisition and repost, and a11y-markup.spec.mjs covers the new archives and the one-link article card.
