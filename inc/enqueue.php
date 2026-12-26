<?php
/**
 * Enqueue strategy — per-block CSS only.
 *
 * The design system's components.css is broken up by block, then attached
 * via wp_enqueue_block_style(). WordPress will only inject the CSS when
 * the matching block actually renders on the page. This is the same
 * performance discipline Perfmatters Script Manager applies to JS, but
 * native to the block system and not dependent on any plugin.
 *
 * Adding a new block style:
 *   1. Save the CSS file in assets/css/blocks/{block-namespace}-{block-name}.css
 *      e.g. assets/css/blocks/core-quote.css
 *   2. Add an entry to BLOCK_STYLE_MAP below.
 *
 * The entire components.css from the design system is also enqueued as a
 * baseline for the front end so global tokens, typography, and utility
 * classes are available even on pages that have no blocks at all (e.g.
 * legacy posts from the 2007 archive that still use raw HTML).
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\Enqueue;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Map of WordPress block names to per-block CSS files.
 *
 * Key:   the canonical block name ("namespace/block").
 * Value: the filename inside assets/css/blocks/ (without extension).
 */
const BLOCK_STYLE_MAP = array(
	'core/button'                      => 'core-button',
	'core/buttons'                     => 'core-buttons',
	'core/quote'                       => 'core-quote',
	'core/pullquote'                   => 'core-pullquote',
	'core/code'                        => 'core-code',
	'core/group'                       => 'core-group',
	'core/columns'                     => 'core-columns',
	'core/image'                       => 'core-image',
	'core/gallery'                     => 'core-gallery',
	'core/separator'                   => 'core-separator',
	'core/heading'                     => 'core-heading',
	'core/list'                        => 'core-list',
	'core/table'                       => 'core-table',
	'core/embed'                       => 'core-embed',
	'courtneyr/key-takeaways'          => 'key-takeaways',
	'post-colophon-block/colophon'     => 'trail-imprint',
	'yoast-seo/ai-summarize'           => 'key-takeaways',
	'post-kinds-indieweb/venue-detail' => 'pkiw-venue-detail',
	'post-kinds-indieweb/reply-card'   => 'pkiw-reply-card',
);

/**
 * Header rules the first paint needs, printed inline.
 *
 * The components.css sheet loads async (media="print", swapped on load), so
 * the header paints from Perfmatters' used CSS for the page type until the
 * full sheet arrives, about 2 s after first paint on a throttled phone. When that used
 * CSS lacked the header rules (live /blog/, 2026-10-23), the theme switcher
 * painted as the three-button desktop control and the header stood 21-23 px
 * taller, then main jumped up when components.css landed (CLS 0.155 there;
 * 0.207 when reproduced with a used CSS built without components.css). These
 * are copies of the components.css header rules, enough to hold the header
 * at its final size at 390, 768 and 1280 px with neither sheet (0.0025 in
 * the same reproduction). They print after core's block styles, where
 * wp_add_inline_style() puts them, and before the used CSS, which still wins
 * every tie. The wordmark mask needs an absolute URL because inline CSS has
 * no stylesheet to resolve a relative one against.
 *
 * @return string CSS.
 */
function header_first_paint_css(): string {
	$css = <<<'CSS'
	.site-header > .site-header__inner > .site-header__brand { padding-left: var(--cr-space-md, 1rem); }
	.site-header__brand .wp-block-site-title { font-family: var(--wp--preset--font-family--accent); letter-spacing: 0.01em; }
	.site-header__controls { flex-wrap: nowrap !important; align-items: center; gap: var(--cr-space-sm, 0.75rem); flex-shrink: 0; min-height: 3.95rem; }
	.cr-theme-cycle { display: none; }
	.cr-theme-cycle__icon { display: none; line-height: 0; }
	.cr-theme-cycle__icon svg { width: 22px; height: 22px; }
	.cr-theme-cycle__icon[data-theme-icon="light"] svg, .cr-theme-cycle__icon[data-theme-icon="system"] svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
	.cr-theme-cycle__icon[data-theme-icon="dark"] svg { fill: currentColor; stroke: none; }
	:root[data-theme="light"] .cr-theme-cycle__icon[data-theme-icon="light"], :root[data-theme="dark"] .cr-theme-cycle__icon[data-theme-icon="dark"], :root[data-theme="system"] .cr-theme-cycle__icon[data-theme-icon="system"], :root:not([data-theme]) .cr-theme-cycle__icon[data-theme-icon="system"] { display: inline-block; }
	@media (max-width: 1024px) {
		.cr-theme-segments { display: none !important; }
		.cr-theme-cycle { display: inline-flex; align-items: center; justify-content: center; inline-size: 44px; min-block-size: 44px; padding: 0; background: var(--cr-surface-elevated, #fbfaf5); color: var(--cr-glaucous, #5d72a3); border: none; border-radius: 12px; cursor: pointer; }
		:where(.site-header) .site-header__search { display: none !important; }
		.site-header__nav .wp-block-navigation__responsive-container-open { display: flex !important; }
		.site-header__nav .wp-block-navigation__responsive-container:not(.is-menu-open) { display: none !important; }
	}
	.wp-block-site-title.is-style-cr-wordmark { margin: 0; line-height: 1; }
	.wp-block-site-title.is-style-cr-wordmark a:any-link { position: relative; display: block; inline-size: 8.6em; padding: 0.1em 0.05em 0.2em; overflow: hidden; font-size: clamp(1.5rem, 1.2rem + 0.8vw, 2rem); line-height: 1; white-space: nowrap; text-indent: 110%; color: var(--cr-ink, #241c4a); text-decoration: none; }
	.wp-block-site-title.is-style-cr-wordmark a:any-link::before { content: ""; position: absolute; inset: 0; background-color: currentcolor; -webkit-mask: url("{wordmark}") left center / contain no-repeat; mask: url("{wordmark}") left center / contain no-repeat; }
	@media (forced-colors: active) { .wp-block-site-title.is-style-cr-wordmark a:any-link { inline-size: auto; text-indent: 0; } }
	.site-header > .site-header__inner { gap: 0; align-items: center; flex-wrap: wrap !important; }
	.site-header, .wp-block-group:has(> .site-header), .wp-block-group.is-position-sticky, header.is-position-sticky { position: sticky !important; top: calc(0px + var(--wp-admin--admin-bar--position-offset, 0px)) !important; z-index: 50 !important; border-bottom: 1px solid rgba(36, 28, 74, 0.12); box-shadow: 0 4px 12px rgba(36, 28, 74, 0.08); overflow: visible !important; }
	.wp-block-group.is-position-sticky.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }
	.wp-block-group.is-position-sticky > *, .wp-block-group.is-position-sticky .site-header, .wp-block-group.is-position-sticky .site-header__inner { max-width: none !important; width: 100% !important; margin-left: 0 !important; margin-right: 0 !important; box-sizing: border-box !important; }
	.site-header__appearance { display: contents; }
	.cr-theme-segments { position: relative !important; display: inline-flex; align-items: center; gap: 2px; padding: 5px; border-radius: 14px; isolation: isolate; }
	.cr-theme-segments .cr-theme-segment { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 36px; padding: 0; border: 0; border-radius: 10px; background: none; }
	.cr-theme-segment__icon { width: 19px; height: 19px; }
	.site-header__search { margin: 0 !important; display: inline-flex; align-items: center; gap: 0.4rem; flex: none; padding: 0.3rem 0.6rem; border: 2px solid var(--cr-ink, #241c4a); }
	.wp-block-search.is-style-cr-header-search .wp-block-search__inside-wrapper { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0; border: 0; }
	.wp-block-search.is-style-cr-header-search .wp-block-search__inside-wrapper::before { content: ""; flex: none; inline-size: 18px; block-size: 18px; }
	.wp-block-search.is-style-cr-header-search .wp-block-search__input { flex: 1 1 auto; min-width: 0; width: 100%; margin: 0; padding: 0.5em 1em !important; border: 0 !important; font-family: var(--cr-font-body); font-size: var(--wp--preset--font-size--small) !important; line-height: 1.4; }
	.site-header .site-header__nav .wp-block-navigation-item__content { font-family: var(--cr-font-accent, serif); font-weight: 500; font-size: 1.125rem; padding: 0.4rem; min-height: 24px; display: inline-flex; align-items: center; }
	.site-header__nav, .site-header__nav .wp-block-navigation__container { flex-wrap: nowrap !important; }
	@media (min-width: 1024px) { .site-header__controls, .site-header__nav .wp-block-navigation__container { gap: var(--cr-space-md, 1.25rem) !important; } }
	.cr-mobile-search-item { display: none !important; }
	.site-header__nav .wp-block-navigation-submenu__toggle { display: inline-flex; align-items: center; justify-content: center; min-inline-size: 24px; min-block-size: 24px; padding: 0; }
	.site-header__nav .wp-block-navigation-submenu__toggle svg { width: 12px; height: 12px; }
	.site-header__nav .wp-block-navigation-item { flex-shrink: 0; }
	CSS;
	return str_replace( '{wordmark}', esc_url( COURTNEYR_CHILD_URI . '/assets/brand/wordmark.svg' ), $css );
}

/**
 * Enqueue the global tokens + components baseline on the front end.
 *
 * Tokens.css comes first (defines --cr-*); components.css depends on it.
 * Both are versioned with the theme version so cache-busting on deploy
 * works the same way it does for the design system kit.
 */
function enqueue_baseline(): void {
	wp_enqueue_style(
		'courtneyr-tokens',
		COURTNEYR_CHILD_URI . '/assets/css/tokens.css',
		array(),
		COURTNEYR_CHILD_VERSION
	);

	wp_enqueue_style(
		'courtneyr-components',
		COURTNEYR_CHILD_URI . '/assets/css/components.css',
		array( 'courtneyr-tokens' ),
		COURTNEYR_CHILD_VERSION
	);

	// Site chrome stays off paper. media="print" keeps the sheet from blocking rendering on screen.
	wp_enqueue_style(
		'courtneyr-print',
		COURTNEYR_CHILD_URI . '/assets/css/cr-print.css',
		array(),
		COURTNEYR_CHILD_VERSION,
		'print'
	);

	foreach ( missing_form_elements() as $sheet ) {
		wp_enqueue_style(
			'courtneyr-' . $sheet,
			COURTNEYR_CHILD_URI . '/assets/css/cr-' . $sheet . '.css',
			array( 'courtneyr-components' ),
			COURTNEYR_CHILD_VERSION
		);
	}

	// 404 comic layer — only loaded on the Not Found template.
	if ( is_404() ) {
		wp_enqueue_style(
			'courtneyr-404',
			COURTNEYR_CHILD_URI . '/assets/css/cr-404.css',
			array( 'courtneyr-components' ),
			COURTNEYR_CHILD_VERSION
		);
	}

	// Contact page — comic-zine "Let's talk" hero + Field Notes postcard form.
	if ( is_page( 'contact' ) ) {
		wp_enqueue_style(
			'courtneyr-contact',
			COURTNEYR_CHILD_URI . '/assets/css/cr-contact.css',
			array( 'courtneyr-components' ),
			COURTNEYR_CHILD_VERSION
		);
	}

	// Blog index + all archives + search — the unified wide zine card grid.
	if ( is_home() || is_archive() || is_search() ) {
		wp_enqueue_style(
			'courtneyr-blog',
			COURTNEYR_CHILD_URI . '/assets/css/cr-blog.css',
			array( 'courtneyr-components' ),
			COURTNEYR_CHILD_VERSION
		);
	}

	// The header's first-paint rules ride on the components handle too.
	wp_add_inline_style( 'courtneyr-components', header_first_paint_css() );

	/*
	 * V0.5.76 — emit the per-format tint rules as INLINE CSS attached
	 * to the components handle. Perfmatters' Used CSS optimizer
	 * silently prunes the body.single-format-{slug} main.single-post
	 * selectors out of the optimized inline stylesheet (its analyzer
	 * doesn't seem to recognize compound body-class + element-class
	 * chains as matched). Outputting these rules as inline CSS via
	 * wp_add_inline_style sidesteps the Used CSS pipeline — inline
	 * <style> tags aren't touched.
	 *
	 * Same rules already exist in components.css for the case when
	 * Used CSS is disabled or the rule survives pruning; this is a
	 * redundant inline copy that always wins.
	 */
	wp_add_inline_style(
		'courtneyr-components',
		'body.single-format-aside main.single-post   { background-color: var(--cr-type-aside-bg); }
		body.single-format-audio main.single-post   { background-color: var(--cr-type-audio-bg); }
		body.single-format-chat main.single-post    { background-color: var(--cr-type-chat-bg); }
		body.single-format-gallery main.single-post { background-color: var(--cr-type-gallery-bg); }
		body.single-format-image main.single-post   { background-color: var(--cr-type-image-bg); }
		body.single-format-link main.single-post    { background-color: var(--cr-type-link-bg); }
		body.single-format-quote main.single-post   { background-color: var(--cr-type-quote-bg); }
		body.single-format-status main.single-post  { background-color: var(--cr-type-status-bg); }
		body.single-format-video main.single-post   { background-color: var(--cr-type-video-bg); }
		/* 0.7.149: single posts use the theme.json content and wide sizes
		   (720px / 1100px), the same as pages. The body.single 80vw stage
		   from v0.5.77-v0.5.89 is gone at the request of Courtney (2026-11-02):
		   post and page widths stay uniform. Post prose sits inside the
		   .e-content wrapper, so the 65ch reading measure would stop it
		   short of the column; the measure follows the content size here. */
		body.single {
			--cr-measure: var(--wp--style--global--content-size);
		}
		/* v0.5.81: hide the thin separator HRs on the homepage that
		   create faint horizontal lines (image #182, #185, #191). The
		   <hr is-style-separator-thin> elements are baked into a DB
		   template customization (wp_template post 37371). CSS-hide is
		   the non-destructive fix — when the DB customization is later
		   removed, this rule is harmless because the file template
		   has no separators. */
		body.home hr.wp-block-separator.is-style-separator-thin {
			display: none !important;
		}
		/* v0.5.82 — restore index-card sizing for groups containing
		   multiple .is-style-cr-card.is-nowrap siblings (the audience
		   cards on the homepage and similar patterns). v0.5.81 site-wide
		   width override ballooned each card to fill 80vw, stacking
		   them as horizontal bars (image #193). Put the parent in
		   flex-row+wrap and cap each card at ~25% of a 1100px container,
		   so 4 fit per row at index-card proportions. Below 1024px the
		   cards stack naturally. */
		@media (min-width: 1024px) {
			.wp-block-group:has(> .is-style-cr-card.is-nowrap) {
				display: flex !important;
				flex-direction: row !important;
				flex-wrap: wrap !important;
				gap: var(--wp--preset--spacing--md);
				justify-content: center;
				max-width: 1100px !important;
				margin-inline: auto !important;
			}
			.wp-block-group:has(> .is-style-cr-card.is-nowrap) > .is-style-cr-card {
				flex: 0 1 calc(25% - 0.75rem);
				max-width: 17rem;
				min-width: 14rem;
				margin: 0 !important;
			}
		}
		/* v0.5.86 — v0.5.84 prose cap rule reverted. The clamp(45ch, 90ch)
		   cap on .wp-block-post-content > * cascaded into Query Loop
		   archives (image #197 — empty boxes per post) and centered
		   prose narrowly within the 80vw wrapper, leaving dead space
		   on About and other pages (image #196). User feedback (image
		   #198): "I actually loved the width of things on home" —
		   restore the wider prose stage; revisit WCAG 1.4.8 line-length
		   compliance later via theme.json contentSize per template part
		   instead of bolt-on override CSS. */

		/* v0.5.88 — v0.5.87 layout/spacing refinements reverted per user
		   request (image #201): "make the homepage look like this again"
		   — image #201 matches image #198 (the loved state). Reverted:
		   hero column gap reduction, audience-cards 2x2 grid, Field
		   Notes row centering, closer body margin-bottom override.
		   KEPT (per "keep the larger font though"): the medium-size
		   font bumps on the four homepage prose paragraphs that read
		   too small at the v0.5.86 site-wide width. */

		/* Hero: bump "Join my newsletter…" intro paragraph. */
		.cr-home-hero .has-border-dark-color {
			font-size: var(--wp--preset--font-size--lg);
			line-height: 1.5;
		}

		/* Newsletter Features left column: bump "Every Saturday…" intro
		   paragraph + "Looking for personalized guidance?" text-box copy. */
		.cr-home-features .wp-block-column:first-child p {
			font-size: var(--wp--preset--font-size--lg);
			line-height: 1.55;
		}

		/* Closer ("Start your journey today" CTA): bump "Every Saturday…"
		   body paragraph. */
		.cr-home-closer p.has-glaucous-color,
		.cr-home-closer .wp-block-column:first-child > p {
			font-size: var(--wp--preset--font-size--lg);
			line-height: 1.55;
		}'
	);

	/*
	 * V0.5.210 — Atmosphere reactions facepile: quiet labels + avatar ring.
	 * Same pipeline problem as the format tints above: the scoped
	 * .reaction-label override exists in components.css but reaches the
	 * browser with declarations pruned (Used CSS / host minify). Inline
	 * copy sidesteps the pipeline and always wins. Without it the
	 * "6 likes"/"6 reposts" buttons inherit the theme.json hard button
	 * shadow, which reads far too heavy beside a row of avatars.
	 *
	 * Syndication Links (plugin) sizes its list items at 0.8em of a 12px block,
	 * 9.6px, under the Checker's 10px text floor; the last rule floors them.
	 */
	wp_add_inline_style(
		'courtneyr-components',
		'.wp-block-atmosphere-reactions .reaction-label { box-shadow: none !important; background: none !important; border: 0 !important; text-transform: none !important; letter-spacing: normal !important; font-family: var(--cr-font-body, inherit) !important; font-weight: 600 !important; color: var(--cr-ink, #241c4a) !important; padding: 0.25rem 0 !important; }
		.wp-block-atmosphere-reactions .reaction-label:hover { color: var(--cr-prussian-blue, #023047) !important; text-decoration: underline; }
		.wp-block-atmosphere-reactions .reaction-label:focus-visible { outline: 3px solid var(--cr-selective-yellow, #ffb703); outline-offset: 2px; box-shadow: none !important; }
		.wp-block-atmosphere-reactions .reaction-avatar { border: 2px solid var(--cr-printer-ivory, #fbfaf5) !important; box-shadow: 0 1px 2px rgba(36, 28, 74, 0.25) !important; }
		.wp-block-atmosphere-reactions ul.reaction-avatars > li { margin-right: -6px !important; }
		.single-post__content .syndication-links .relsyn li { font-size: max(var(--cr-text-floor, 0.7rem), 0.75rem); }
		.cr-media--ableplayer { margin: 1.5rem 0; }
		.cr-media--ableplayer .cr-media__transcript { margin-top: 0.5rem; font-size: max(var(--cr-text-floor, 0.7rem), 0.8125rem); }'
	);
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_baseline' );

/**
 * Register a per-block stylesheet for every block in BLOCK_STYLE_MAP.
 *
 * Wp_enqueue_block_style() only loads the CSS when WordPress renders the
 * named block on the current page. For posts that contain only a heading
 * and a paragraph, only core-heading.css is loaded. For pages with the
 * full chip taxonomy, the relevant block CSS is loaded on demand.
 */
function register_per_block_styles(): void {
	foreach ( BLOCK_STYLE_MAP as $block_name => $file_basename ) {
		$file_path = COURTNEYR_CHILD_DIR . "/assets/css/blocks/{$file_basename}.css";

		// Skip blocks whose CSS file has not been written yet.
		// Allows incremental rollout without breaking the site.
		if ( ! is_readable( $file_path ) ) {
			continue;
		}

		wp_enqueue_block_style(
			$block_name,
			array(
				'handle' => "courtneyr-block-{$file_basename}",
				'src'    => COURTNEYR_CHILD_URI . "/assets/css/blocks/{$file_basename}.css",
				'path'   => $file_path,
				'ver'    => COURTNEYR_CHILD_VERSION,
			)
		);
	}
}
add_action( 'init', __NAMESPACE__ . '\\register_per_block_styles' );

/**
 * Post Kinds card blocks (post-kinds-for-indieweb). Each renders the shared
 * `.pk-card` structure; this theme paints them via cr-post-kinds.css.
 */
const POST_KINDS_CARD_BLOCKS = array(
	'post-kinds-indieweb/listen-card',
	'post-kinds-indieweb/jam-card',
	'post-kinds-indieweb/watch-card',
	'post-kinds-indieweb/read-card',
	'post-kinds-indieweb/comic-card',
	'post-kinds-indieweb/play-card',
	'post-kinds-indieweb/checkin-card',
	'post-kinds-indieweb/eat-card',
	'post-kinds-indieweb/drink-card',
	'post-kinds-indieweb/mood-card',
	'post-kinds-indieweb/acquisition-card',
	'post-kinds-indieweb/like-card',
	'post-kinds-indieweb/favorite-card',
	'post-kinds-indieweb/reply-card',
	'post-kinds-indieweb/repost-card',
	'post-kinds-indieweb/bookmark-card',
	'post-kinds-indieweb/rsvp-card',
	'post-kinds-indieweb/wish-card',
	// The Stream's own card block. Its render_callback falls back to a
	// generic card — plain markup, not a nested card block — for any kind
	// without a dedicated one, photo among them. Without this entry nothing
	// enqueues the paint for those, so --pk-* stays undefined and the card
	// draws its text invisibly against the page. Two photo posts read as
	// blank white boxes on /stream until this was added.
	'post-kinds-indieweb/stream-card',
);

/**
 * Attach the courtneyr.dev card paint to every Post Kinds card block.
 *
 * One shared stylesheet (cr-post-kinds.css) maps the plugin's --pk-* paint
 * variables to the site's --cr-* tokens. wp_enqueue_block_style() loads it
 * only on pages where a card actually renders — same on-demand discipline as
 * the per-block styles above.
 */
function register_post_kinds_card_paint(): void {
	$file_path = COURTNEYR_CHILD_DIR . '/assets/css/cr-post-kinds.css';

	if ( ! is_readable( $file_path ) ) {
		return;
	}

	foreach ( POST_KINDS_CARD_BLOCKS as $block_name ) {
		wp_enqueue_block_style(
			$block_name,
			array(
				'handle' => 'courtneyr-post-kinds',
				'src'    => COURTNEYR_CHILD_URI . '/assets/css/cr-post-kinds.css',
				'path'   => $file_path,
				'ver'    => COURTNEYR_CHILD_VERSION,
			)
		);
	}
}
add_action( 'init', __NAMESPACE__ . '\\register_post_kinds_card_paint' );

/**
 * A Quote single has no card block (its quote is a core block), so nothing
 * above would load the paint; the pinned note (inc/quote-note.php) needs it.
 */
function enqueue_card_paint_for_quote_single(): void {
	// Quote and Note singles have no card block, but their handwriting and
	// the Quote sheet live in cr-post-kinds.css.
	if ( ! is_singular( 'post' ) || ( ! has_term( array( 'quote', 'note' ), 'kind', get_queried_object_id() ) && ! \Courtneyr\Child\AsideScrap\is_aside_single() ) ) {
		return;
	}
	// wp_enqueue_block_style() registers the handle only when one of its
	// blocks renders, so register it here with the same handle and version.
	wp_enqueue_style( 'courtneyr-post-kinds', COURTNEYR_CHILD_URI . '/assets/css/cr-post-kinds.css', array(), COURTNEYR_CHILD_VERSION );
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_card_paint_for_quote_single' );

/**
 * Load the shelf boards (cr-shelf-boards.css, PKIW W1) on the play, read and video
 * archives, and in the editor where their templates are edited. Those
 * templates wrap their sectioned Query in .cr-shelf-boards.
 *
 * @return void
 */
function enqueue_shelf_boards(): void {
	if ( ! is_admin() && ! is_tax( 'kind', array( 'play', 'read', 'video' ) ) ) {
		return;
	}
	wp_enqueue_style( 'courtneyr-shelf-boards', COURTNEYR_CHILD_URI . '/assets/css/cr-shelf-boards.css', array(), COURTNEYR_CHILD_VERSION );
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\enqueue_shelf_boards' );

/**
 * Load podcast paint on the podcast archive view, podcast singles and Stream.
 *
 * Those are the only three surfaces that render podcast objects; every other
 * archive, single, page and editor request keeps the stylesheet unloaded.
 * The sheet belongs to the podcast lane, so nothing is enqueued while the file
 * is missing (a link to it would 404).
 *
 * @return void
 */
function enqueue_podcast_styles(): void {
	if ( is_admin() ) {
		return;
	}

	$is_podcast_view = is_tax( 'kind', 'listen' ) && function_exists( 'get_query_var' ) && 'podcast' === get_query_var( 'pkiw_listen_type' );
	$is_podcast_post = false;
	if ( is_singular( 'post' ) && function_exists( '\\PKIW\\kind_facts' ) ) {
		$facts           = \PKIW\kind_facts( (int) get_queried_object_id() );
		$is_podcast_post = is_array( $facts ) && ! empty( $facts['is_podcast'] );
	}
	$is_stream = function_exists( '\\Courtneyr\\Child\\HomeSections\\is_stream_surface' ) && \Courtneyr\Child\HomeSections\is_stream_surface();
	if ( ! $is_podcast_view && ! $is_podcast_post && ! $is_stream ) {
		return;
	}
	if ( ! is_readable( get_theme_file_path( 'assets/css/cr-podcast.css' ) ) ) {
		return;
	}

	wp_enqueue_style( 'courtneyr-podcast', COURTNEYR_CHILD_URI . '/assets/css/cr-podcast.css', array(), COURTNEYR_CHILD_VERSION );
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\enqueue_podcast_styles' );

/**
 * Register the shared paper sheet for kind modules and load it in the editor.
 *
 * On the front end this only registers the handle so kind-specific sheets can
 * depend on `courtneyr-paper` without loading it globally. In the editor it is
 * enqueued so templates and patterns using the shared sheet match the front
 * end while they are edited.
 *
 * @return void
 */
function register_paper_style(): void {
	wp_register_style( 'courtneyr-paper', COURTNEYR_CHILD_URI . '/assets/css/cr-paper.css', array(), COURTNEYR_CHILD_VERSION );
	if ( is_admin() ) {
		wp_enqueue_style( 'courtneyr-paper' );
	}
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\register_paper_style' );

/**
 * Register shared kind object sheets and load them in the editor.
 *
 * On the front end these handles are dependencies for kind-specific sheets.
 * In the editor they load directly so shared tickets and stickers preview
 * anywhere their markup appears.
 *
 * @return void
 */
function register_shared_kind_styles(): void {
	wp_register_style( 'courtneyr-ticket', COURTNEYR_CHILD_URI . '/assets/css/cr-ticket.css', array(), COURTNEYR_CHILD_VERSION );
	wp_register_style( 'courtneyr-sticker', COURTNEYR_CHILD_URI . '/assets/css/cr-sticker.css', array(), COURTNEYR_CHILD_VERSION );
	if ( is_admin() ) {
		wp_enqueue_style( 'courtneyr-ticket' );
		wp_enqueue_style( 'courtneyr-sticker' );
	}
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\register_shared_kind_styles' );

/**
 * Calendar blocks that load the shared calendar sheet (PKIW W4, P5).
 *
 * The sleep night block is not here: sleep opts out of the shared sheet.
 */
const CALENDAR_BLOCKS = array(
	'post-kinds-indieweb/mood-year-grid',
	'post-kinds-indieweb/almanac-month',
	'post-kinds-indieweb/exercise-entry',
);

/**
 * Attach cr-calendar.css to each calendar block under one handle.
 *
 * The handle is registered and enqueued by wp_enqueue_block_style() when the
 * block renders (and in the editor), so the sheet loads only where a calendar
 * exists and the call does nothing before the block does. Dependencies
 * resolve at print time, so call order doesn't decide the print order. A kind
 * sheet that lists 'courtneyr-calendar' as a dependency must attach to one of
 * these three calendar blocks (mood-year-grid, almanac-month,
 * exercise-entry), or it is dropped on requests where no calendar block
 * renders. The call stays on init at priority 9, ahead of the kind files'
 * priority-10 calls.
 *
 * @return void
 */
function register_calendar_styles(): void {
	$file_path = COURTNEYR_CHILD_DIR . '/assets/css/cr-calendar.css';

	if ( ! is_readable( $file_path ) ) {
		return;
	}

	foreach ( CALENDAR_BLOCKS as $block_name ) {
		wp_enqueue_block_style(
			$block_name,
			array(
				'handle' => 'courtneyr-calendar',
				'src'    => COURTNEYR_CHILD_URI . '/assets/css/cr-calendar.css',
				'path'   => $file_path,
				'ver'    => COURTNEYR_CHILD_VERSION,
			)
		);
	}
}
add_action( 'init', __NAMESPACE__ . '\\register_calendar_styles', 9 );

/**
 * Load the evidence-margin patterns' shared presentation in both editors.
 *
 * The patterns use native Group and Paragraph blocks. Their label words
 * remain live links; this stylesheet supplies only layout and decoration.
 *
 * @return void
 */
function register_evidence_label_styles(): void {
	wp_enqueue_block_style(
		'core/group',
		array(
			'handle' => 'courtneyr-evidence-labels',
			'src'    => COURTNEYR_CHILD_URI . '/assets/css/cr-evidence-labels.css',
			'path'   => COURTNEYR_CHILD_DIR . '/assets/css/cr-evidence-labels.css',
			'ver'    => COURTNEYR_CHILD_VERSION,
		)
	);
}
add_action( 'init', __NAMESPACE__ . '\\register_evidence_label_styles', 9 );

/**
 * Enqueue editor-specific styles so the block editor preview matches
 * the front end. Same per-block files are reused; this hook adds them
 * to the editor iframe.
 */
function add_editor_assets(): void {
	add_editor_style(
		array(
			'assets/css/tokens.css',
			'assets/css/components.css',
			'assets/css/cr-post-kinds.css',
			'assets/css/cr-watch-sources.css',
			'assets/css/cr-evidence-labels.css',
			'assets/css/cr-editor-wrapped.css',
			'assets/css/cr-editor-search.css',
			'assets/css/cr-editor-quote.css',
		)
	);
	foreach ( missing_form_elements() as $sheet ) {
		add_editor_style( 'assets/css/cr-' . $sheet . '.css' );
	}
}
add_action( 'after_setup_theme', __NAMESPACE__ . '\\add_editor_assets' );

/**
 * The fallback sheets for the theme.json form features the Global Styles
 * engine in use drops. WordPress 7.2 added the label element and the
 * textInput :focus-visible, :user-invalid and ::placeholder states; 7.1
 * has neither, and Gutenberg 24.2 (WP_Theme_JSON_Gutenberg, which replaces
 * core's engine while active) has the label but not the states.
 *
 * @param string $engine Theme JSON class to read; defaults to the active engine.
 * @return string[] Sheet names under assets/css/cr-<name>.css.
 */
function missing_form_elements( string $engine = '' ): array {
	if ( '' === $engine ) {
		$engine = class_exists( 'WP_Theme_JSON_Gutenberg' ) ? 'WP_Theme_JSON_Gutenberg' : 'WP_Theme_JSON';
	}
	$sheets = array();
	if ( ! isset( $engine::ELEMENTS['label'] ) ) {
		$sheets[] = 'forms-label-fallback';
	}
	if ( ! in_array( '::placeholder', $engine::VALID_ELEMENT_PSEUDO_SELECTORS['textInput'] ?? array(), true ) ) {
		$sheets[] = 'forms-fallback';
	}
	return $sheets;
}

/**
 * Ollie 1.6.5's style.css styles input:not([type="submit"]):not([type="radio"])
 * at 0,2,1, comment-form fields at up to 0,4,1, and input:focus-visible at
 * 0,1,1. WordPress prints theme.json and saved Global Styles for the Search
 * block and comment form text fields at :root :where() (0,1,0), so those two
 * Ollie rules would beat a site owner's edit. Appending OLLIE_FIELD_SCOPE to
 * each of their selectors drops just those fields; :where() keeps every other
 * field at the specificity Ollie gave it.
 */
const OLLIE_FIELD_SCOPE = ':not(:where(:is(.wp-block-search, .wp-block-post-comments-form) :is(textarea, [type="email"], [type="number"], [type="password"], [type="search"], [type="text"], [type="tel"], [type="url"])))';

/**
 * Selectors of the Ollie 1.6.5 rules OLLIE_FIELD_SCOPE narrows, one list per
 * rule, in the order its style.css has them.
 */
const OLLIE_FIELD_RULES = array(
	array(
		'input:not([type="submit"]):not([type="radio"])',
		'select',
		'textarea',
		'.wp-block-post-comments-form input:not([type="submit"]):not([type="checkbox"]):not([type="radio"])',
		'.wp-block-post-comments-form textarea',
	),
	array( 'input:focus-visible', 'textarea:focus-visible', 'select:focus-visible' ),
);

/**
 * Ollie's stylesheet with OLLIE_FIELD_SCOPE on every selector of the rules in
 * OLLIE_FIELD_RULES, or null when any of them is not there exactly once.
 * Whitespace inside and between the selectors, and around the brackets and
 * operator of an attribute selector, may differ from the list; any other
 * change to a rule's selectors leaves the stylesheet alone.
 *
 * @param string $css Ollie's style.css.
 */
function scope_ollie_field_rules( string $css ): ?string {
	$spacing = array(
		'\\[' => '\\[\\s*',
		'\\]' => '\\s*\\]',
		'\\=' => '\\s*\\=\\s*',
	);
	foreach ( array( '~', '\\|', '\\^', '\\$', '\\*' ) as $operator ) {
		$spacing[ $operator . '\\=' ] = '\\s*' . $operator . '\\=\\s*';
	}
	foreach ( OLLIE_FIELD_RULES as $selectors ) {
		$tokens  = array_map(
			static fn( string $selector ): string => implode( '\\s+', array_map( static fn( string $part ): string => strtr( preg_quote( $part, '/' ), $spacing ), preg_split( '/\\s+/', $selector ) ) ),
			$selectors
		);
		$pattern = '/(^|\\}|\\*\\/)(\\s*)' . implode( '\\s*,\\s*', $tokens ) . '\\s*\\{/';
		if ( 1 !== preg_match_all( $pattern, $css ) ) {
			return null;
		}
		$scoped = implode( OLLIE_FIELD_SCOPE . ",\n", $selectors ) . OLLIE_FIELD_SCOPE . ' {';
		$css    = (string) preg_replace_callback( $pattern, static fn( array $m ): string => $m[1] . $m[2] . $scoped, $css );
	}
	return $css;
}

/**
 * Serve Ollie's stylesheet inline with its field rules narrowed. When Ollie's
 * text no longer matches OLLIE_FIELD_RULES, its file loads as before.
 */
function enqueue_scoped_ollie_sheet(): void {
	$style = wp_styles()->query( 'ollie', 'registered' );
	if ( ! $style ) {
		return;
	}
	$file = get_template_directory() . '/style.css';
	if ( ! is_readable( $file ) ) {
		return;
	}
	$css = scope_ollie_field_rules( (string) file_get_contents( $file ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local parent theme file.
	if ( null === $css ) {
		return;
	}
	$style->src = false;
	wp_add_inline_style( 'ollie', $css );
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_scoped_ollie_sheet', 20 );


/**
 * Print the no-flash theme initializer inline in <head> at priority 1
 * — BEFORE any stylesheet links so the data-theme attribute is set on
 * <html> before the first paint. This prevents the dark-flash that
 * happens when a user has chosen "dark" but the page renders light first.
 *
 * The script is ~550 bytes; small enough to inline. Reads the same
 * localStorage key (courtneyr-theme) that view.js writes to.
 */
function print_no_flash_theme_script(): void {
	$path = COURTNEYR_CHILD_DIR . '/assets/js/theme-toggle/no-flash.js';
	if ( ! is_readable( $path ) ) {
		return;
	}
	$contents = file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	if ( false === $contents ) {
		return;
	}
	echo '<script id="courtneyr-theme-no-flash">' . $contents . "</script>\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
}
add_action( 'wp_head', __NAMESPACE__ . '\\print_no_flash_theme_script', 1 );
// 0.7.46 (issue 17): the admin reads the same stored preference before first paint.
add_action( 'admin_head', __NAMESPACE__ . '\\print_no_flash_theme_script', 1 );

/**
 * G-07: mirror the document's data-theme into the iframed editor canvas.
 */
function enqueue_editor_canvas_theme(): void {
	wp_enqueue_script( 'courtneyr-editor-canvas-theme', COURTNEYR_CHILD_URI . '/assets/js/editor-canvas-theme.js', array(), COURTNEYR_CHILD_VERSION, true );
}
add_action( 'enqueue_block_editor_assets', __NAMESPACE__ . '\\enqueue_editor_canvas_theme' );

/**
 * Keep Able Player's JS-built preference dialogs hidden until opened.
 *
 * Able Player creates the Captions / Audio Description / Keyboard / Transcript
 * Preferences forms client-side and relies on its OWN stylesheet to keep them
 * display:none. During navigation that stylesheet can apply late, so the raw
 * forms flash visible at the bottom of the page (image reported 2026-06-23).
 *
 * This inline <head> rule is present before first paint and — unlike an enqueued
 * stylesheet — is not deferred or pruned by Perfmatters, so the forms are hidden
 * the instant Able Player builds them. Able Player sets an inline display:block to
 * OPEN a dialog, which overrides this stylesheet rule, so dialogs still work.
 * Same priority-1 inline-head technique as the no-flash theme script above.
 *
 * The second rule collapses the interactive transcript until a reader opens it.
 * The plugin's "Insert interactive transcript container" setting gives every
 * player with a captions track an external .ableplayer-transcript div, and Able
 * Player never hides an external transcript on load. Hidden before the controls
 * are built, the Transcript button starts as "Show transcript", and its toggle
 * opens and closes the panel with the same inline display override.
 */
function print_able_player_dialog_guard(): void {
	echo '<style id="cr-ableplayer-dialog-guard">.able-prefs-form,.ableplayer-transcript>.able-transcript-area{display:none;}</style>' . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
}
add_action( 'wp_head', __NAMESPACE__ . '\\print_able_player_dialog_guard', 1 );

/**
 * Let a keyboard reach Able Player's transcript scroll box.
 *
 * .able-transcript is a 350px scroll box whose cues are only tab stops when a
 * reader turns on Able Player's "Keyboard-enable transcript" preference (one
 * stop per cue, 105 on a one-hour talk). Without it the box holds nothing
 * focusable, so arrow keys cannot scroll it (axe: scrollable-region-focusable).
 * One tab stop on the box itself, named as a region, fixes that. Able Player
 * builds the box at runtime, so the script labels any that exist and watches for
 * new ones; 'before' keeps the plugin's deferred loading strategy intact.
 */
function able_player_transcript_scroll_focus(): void {
	if ( ! wp_script_is( 'ableplayer', 'enqueued' ) ) {
		return;
	}
	$label = wp_json_encode( __( 'Transcript', 'courtneyr-child' ) );
	wp_add_inline_script(
		'ableplayer',
		'(function(){function f(){document.querySelectorAll(".able-transcript:not([tabindex])").forEach(function(el){el.tabIndex=0;el.setAttribute("role","region");el.setAttribute("aria-label",' . $label . ');});}f();new MutationObserver(f).observe(document.body,{childList:true,subtree:true});})();',
		'before'
	);
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\able_player_transcript_scroll_focus', 20 );

/**
 * Send a sane Cache-Control header for front-end page HTML.
 *
 * The host serves pages with `Cache-Control: public, max-age=2678400` (31 DAYS),
 * so returning visitors' BROWSERS keep showing weeks-old HTML — which references
 * older ?ver CSS/JS — long after a content/style update + server cache flush. That
 * is why edits "show in the editor but not on the published page" (the editor is a
 * fresh wp-admin render; the front end is the browser's month-old cached copy).
 *
 * Override it on document responses: logged-in users (editing/previewing) get a
 * non-cached, always-fresh page; anonymous visitors get a 10-minute revalidating
 * cache instead of 31 days. Versioned assets (?ver=) stay long-cached untouched.
 * Runs on uncached responses (logged-in, or origin hits). `s-maxage` lets the
 * Pantheon edge keep a page for a day; Pantheon Advanced Page Cache purges it
 * when its content changes, and browsers still revalidate after 10 minutes.
 */
function revalidate_page_html(): void {
	if ( is_admin() || is_feed() || is_robots() ) {
		return;
	}

	$post_password_set = false;
	if ( is_singular() ) {
		$post              = get_post();
		$post_password_set = $post && '' !== (string) $post->post_password;
	}

	$grid_has_password_cookie = ( is_home() || is_archive() || is_search() ) && isset( $_COOKIE[ 'wp-postpass_' . COOKIEHASH ] );
	// A logged-out commenter's pending-comment preview (wp_get_unapproved_comment_author_email()).
	$pending_comment_preview = ! empty( $_GET['unapproved'] ) && ! empty( $_GET['moderation-hash'] ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only cache decision.
	if ( $post_password_set || $grid_has_password_cookie || $pending_comment_preview ) {
		// R-09: a password-protected post must never be shared-cacheable. Gate on
		// the post HAVING a password, not post_password_required() — that helper
		// returns false once the visitor's wp-postpass_ cookie is valid, but the
		// response still varies by that cookie (form vs. content), so it's still
		// a per-visitor response. Grid images and chips vary by the cookie too.
		// The host replaces Cache-Control on HTML unless
		// the value contains "private" (/wp-login.php keeps its "...private"
		// suffix; this branch previously didn't, and reached browsers as
		// "public, max-age=2678400" — staging evidence 2026-09-14, FAIL 3), so
		// "private" here is load-bearing, not decorative.
		header( 'Cache-Control: private, no-cache, no-store, must-revalidate, max-age=0', true );
	} elseif ( is_user_logged_in() ) {
		header( 'Cache-Control: no-cache, must-revalidate, max-age=0', true );
	} else {
		header( 'Cache-Control: public, max-age=600, s-maxage=86400, must-revalidate', true );
	}
}
add_action( 'send_headers', __NAMESPACE__ . '\\revalidate_page_html', 99 );

/**
 * Preload the self-hosted theme.json fonts on every theme-rendered HTML route:
 * pages, singles, archives, search and 404. This is the only font preload
 * owner. site-performance-security 1.7.2 dropped its singular/home copy, so
 * each file gets one link. wp_head doesn't run for admin, login, REST, AJAX,
 * feeds, sitemaps, embeds or Web Stories documents, so those get none.
 *
 * theme.json declares font-display:optional. Hosted output currently serves
 * Barlow and Roboto Slab as swap and Rock Salt as optional; the fixture without
 * Perfmatters keeps optional. Either way the preload lets the file arrive
 * before first paint. Fonts are CORS-fetched, so the preload needs crossorigin
 * even though same-origin.
 */
function preload_critical_fonts(): void {
	$fonts = array(
		'assets/fonts/barlow-400.woff2',
		'assets/fonts/barlow-700.woff2',
		'assets/fonts/roboto-slab-variable.woff2',
		/* v0.7.6: the wordmark's Rock Salt was declared font-display:optional
		   but never preloaded, so on a cold load it missed the ~100ms window
		   and the browser committed to Bradley Hand for the whole visit. */
		'assets/fonts/rock-salt-400.woff2',
	);
	foreach ( $fonts as $rel ) {
		printf(
			'<link rel="preload" href="%s" as="font" type="font/woff2" crossorigin>' . "\n",
			esc_url( COURTNEYR_CHILD_URI . '/' . $rel )
		);
	}
}
add_action( 'wp_head', __NAMESPACE__ . '\\preload_critical_fonts', 1 );

/**
 * Fix WCAG 2.5.3 (Label in Name) on Complianz cookie-banner "read more" links.
 * Complianz outputs e.g. visible "Read more about these purposes" with
 * aria-label "Read more about TCF purposes on Cookie Database" — the accessible
 * name doesn't contain the visible text, which fails voice-control activation
 * and misleads screen-reader users. Where the aria-label doesn't contain the
 * visible text, drop it so the visible text becomes the accessible name. Links
 * that open a new tab get "(opens in a new tab)" appended to their name (WCAG
 * 3.2.5, G201), which the checker's new-window rule looks for. The
 * banner is plugin-rendered (and re-renders on interaction), so a small script
 * that re-runs on Complianz's status event is the cleanest seam.
 */
function fix_consent_link_labels(): void {
	?>
<script id="cr-consent-a11y">
(function(){
	function fix(){
		document.querySelectorAll('a.cmplz-link, a[class*="cmplz-read-more"]').forEach(function(a){
			var visText=(a.textContent||'').trim();
			var vis=visText.toLowerCase();
			var lab=(a.getAttribute('aria-label')||'').trim().toLowerCase();
			var blank=a.getAttribute('target')==='_blank';
			if(vis && lab && lab.indexOf(vis)===-1){ a.removeAttribute('aria-label'); lab=''; }
			// WCAG 3.2.5 / G201: a link that opens a new tab says so in its name.
			if(vis && blank && !/new (tab|window)|opens in/i.test(lab||vis)){ a.setAttribute('aria-label', visText+' (opens in a new tab)'); }
		});
	}
	if(document.readyState!=='loading'){fix();}else{document.addEventListener('DOMContentLoaded',fix);}
	document.addEventListener('cmplz_banner_status',fix);
	[600,1500,3000].forEach(function(t){setTimeout(fix,t);});
})();
</script>
	<?php
}
add_action( 'wp_footer', __NAMESPACE__ . '\\fix_consent_link_labels', 100 );

/**
 * Register and enqueue the theme-toggle Interactivity API module.
 * Pairs with the inline no-flash script above.
 */
function enqueue_theme_toggle(): void {
	wp_register_script_module(
		'courtneyr/theme-toggle',
		COURTNEYR_CHILD_URI . '/assets/js/interactivity/theme-toggle/view.js',
		array( '@wordpress/interactivity' ),
		COURTNEYR_CHILD_VERSION
	);
	wp_enqueue_script_module( 'courtneyr/theme-toggle' );
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_theme_toggle' );

/**
 * Print the post-type icon sprite once, server-side, as the first child
 * of <body> (R-26). icons-inject.js used to insert the same markup there
 * after DOMContentLoaded; printing it keeps that DOM position and makes
 * `<use href="#post-icon-*">` resolve without JavaScript. wp_footer is the
 * fallback for a template that never calls wp_body_open.
 */
function print_icon_sprite(): void {
	static $printed = false;
	if ( $printed ) {
		return;
	}
	$path = COURTNEYR_CHILD_DIR . '/assets/svg/icons.svg';
	if ( ! is_readable( $path ) ) {
		return;
	}
	$svg   = (string) file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	$start = strpos( $svg, '<svg' );
	if ( false === $start ) {
		return;
	}
	$printed = true;
	echo substr( $svg, $start ) . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- the theme's own static sprite file.
}
add_action( 'wp_body_open', __NAMESPACE__ . '\\print_icon_sprite', 0 );
add_action( 'wp_footer', __NAMESPACE__ . '\\print_icon_sprite', 0 );

/**
 * Point sprite references at the printed sprite, once, on the finished
 * HTML document. Mirrors the rewrite icons-inject.js ran after
 * DOMContentLoaded: a `<use>` whose href contains `icons.svg#` becomes the
 * same-document fragment. Running on the whole document rather than per
 * block keeps every render_block filter seeing the file URLs it matches
 * on (transform_stream_item_avatar() and transform_related_post_avatar()
 * key off them). Documents without the printed sprite (embeds) are left
 * alone, and REST, admin and feed responses never reach this filter.
 *
 * @param string $html Buffered template output.
 * @return string Output with same-document sprite references.
 */
function localize_icon_sprite_refs( string $html ): string {
	if ( ! str_contains( $html, 'icons.svg#' ) || ! str_contains( $html, '<symbol id="post-icon-blog"' ) ) {
		return $html;
	}
	$tags = new \WP_HTML_Tag_Processor( $html );
	while ( $tags->next_tag( 'use' ) ) {
		foreach ( array( 'href', 'xlink:href' ) as $attribute ) {
			$value = $tags->get_attribute( $attribute );
			if ( ! is_string( $value ) || ! str_contains( $value, 'icons.svg#' ) ) {
				continue;
			}
			$tags->set_attribute( 'href', substr( $value, (int) strpos( $value, '#' ) ) );
			if ( 'xlink:href' === $attribute ) {
				$tags->remove_attribute( 'xlink:href' );
			}
		}
	}
	return $tags->get_updated_html();
}
add_filter( 'wp_template_enhancement_output_buffer', __NAMESPACE__ . '\\localize_icon_sprite_refs' );

/**
 * Small site-UX a11y polish module (v0.5.49): Complianz close-button
 * Space-key activation. See assets/js/site-ux.js for full rationale.
 *
 * Footer-deferred — not render-blocking, and it degrades gracefully
 * (Space on Complianz close still works via the Enter fallback).
 */
function enqueue_site_ux(): void {
	wp_enqueue_script(
		'courtneyr-site-ux',
		COURTNEYR_CHILD_URI . '/assets/js/site-ux.js',
		array(),
		COURTNEYR_CHILD_VERSION,
		array(
			'in_footer' => true,
			'strategy'  => 'defer',
		)
	);
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_site_ux' );


/*
 * wp-admin dark mode (audit ticket 06, amended 2026-11-30). Dark mode covers
 * core's admin screens and the admin screens of the plugins this site's owner
 * builds; every other screen, third-party plugin screens included, stays core's
 * light admin with nothing from this theme loaded. On an allowlisted screen,
 * admin-dark.css pairs a background with every ink it sets, on the same element,
 * and leaves containers' ink alone, so a third-party notice or meta box keeps
 * core's light paint or its own (the contract is at the top of the sheet).
 * The block and Site Editor keep core's light chrome; the canvas follows the
 * stored choice through editor-canvas-theme.js. admin.css still styles only
 * the front end's admin bar.
 */

// Core screens by WP_Screen->base. The editors are left out: their chrome stays light.
const ADMIN_DARK_CORE_SCREENS = array(
	'dashboard',
	'edit',
	'upload',
	'edit-tags',
	'term',
	'edit-comments',
	'comment',
	'themes',
	'theme-install',
	'nav-menus',
	'plugins',
	'plugin-install',
	'plugin-editor',
	'theme-editor',
	'users',
	'user',
	'user-edit',
	'profile',
	'tools',
	'import',
	'export',
	'site-health',
	'export-personal-data',
	'erase-personal-data',
	'privacy',
	'options-general',
	'options-writing',
	'options-reading',
	'options-discussion',
	'options-media',
	'options-permalink',
	'options-privacy',
	'options-connectors',
	'update-core',
);

// Admin page slugs of the owner's plugins: Outpost, Link Extension for XFN, Post Formats
// for Block Themes, Post Kinds for IndieWeb, RSS Chat Routing, Social Webmention Importer.
// Exact slugs, so another plugin's page that shares a prefix stays core light.
const ADMIN_DARK_OWN_PAGES = array(
	'outpost',
	'outpost-appearance',
	'outpost-oauth',
	'outpost-settings',
	'outpost-ios-shortcut',
	'xfn-link-extension',
	'pfbt-settings',
	'pfbt-repair-tool',
	'pfbt-block-templates',
	'post-kinds-for-indieweb-in-block-themes',
	'post-kinds-indieweb-apis',
	'post-kinds-indieweb-import',
	'post-kinds-indieweb-webhooks',
	'post-kinds-indieweb-quick-post',
	'post-kinds-indieweb-syndication',
	'post-kinds-indieweb-checkins',
	'rss-chat-routing',
	'social-webmention-importer',
);

/**
 * Whether the current admin screen gets dark mode.
 */
function admin_dark_screen(): bool {
	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( ! $screen || $screen->is_block_editor() ) {
		return false;
	}
	$ok = in_array( $screen->base, ADMIN_DARK_CORE_SCREENS, true );
	$at = strrpos( (string) $screen->base, '_page_' );
	if ( ! $ok && false !== $at ) {
		$ok = in_array( substr( (string) $screen->base, $at + 6 ), ADMIN_DARK_OWN_PAGES, true );
	}
	/**
	 * Filters whether an admin screen gets the theme's dark mode.
	 *
	 * @param bool       $ok     True on core screens and the owner's plugin screens.
	 * @param \WP_Screen $screen The current screen.
	 */
	return (bool) apply_filters( 'courtneyr_child_admin_dark_screen', $ok, $screen );
}

/**
 * Mark an allowlisted screen for admin-dark.css.
 *
 * @param string $classes Space-separated body classes.
 */
function admin_dark_body_class( string $classes ): string {
	return admin_dark_screen() ? $classes . ' cr-admin-dark ' : $classes;
}
add_filter( 'admin_body_class', __NAMESPACE__ . '\\admin_dark_body_class' );

/**
 * Resolve the stored choice to data-cr-admin-scheme before first paint, on allowlisted screens.
 */
function print_admin_scheme_script(): void {
	if ( ! admin_dark_screen() ) {
		return;
	}
	$path = COURTNEYR_CHILD_DIR . '/assets/js/admin-scheme.js';
	if ( ! is_readable( $path ) ) {
		return;
	}
	$contents = file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	if ( false === $contents ) {
		return;
	}
	echo '<script id="courtneyr-admin-scheme">' . $contents . "</script>\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
}
add_action( 'admin_head', __NAMESPACE__ . '\\print_admin_scheme_script', 2 );

/**
 * Load the dark sheet on allowlisted screens only.
 */
function enqueue_admin_dark_mode(): void {
	if ( ! admin_dark_screen() ) {
		return;
	}
	wp_enqueue_style(
		'courtneyr-admin-dark',
		COURTNEYR_CHILD_URI . '/assets/css/admin-dark.css',
		array(),
		COURTNEYR_CHILD_VERSION
	);
}
add_action( 'admin_enqueue_scripts', __NAMESPACE__ . '\\enqueue_admin_dark_mode', 100 );

/**
 * Load admin.css on the front end when the admin bar (v0.5.26) is
 * showing (logged-in user viewing the public site), so the bar matches
 * the courtneyr.dev palette. Every rule in it is scoped to #wpadminbar.
 */
function enqueue_admin_bar_styles_frontend(): void {
	if ( ! is_admin_bar_showing() ) {
		return;
	}
	wp_enqueue_style(
		'courtneyr-admin-bar',
		COURTNEYR_CHILD_URI . '/assets/css/admin.css',
		array(),
		COURTNEYR_CHILD_VERSION
	);
	// Icons-only mode when the bar's links don't fit (header of the file).
	wp_enqueue_script(
		'courtneyr-admin-bar-fit',
		COURTNEYR_CHILD_URI . '/assets/js/admin-bar-fit.js',
		array(),
		COURTNEYR_CHILD_VERSION,
		array(
			'in_footer' => true,
			'strategy'  => 'defer',
		)
	);
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_admin_bar_styles_frontend' );

/**
 * Body class for the stream page so cr-post-kinds.css can scope the
 * scrapbook collage layout to /stream/ without touching kind cards
 * embedded in single posts.
 *
 * @param string[] $classes Body classes.
 * @return string[]
 */
function stream_body_class( array $classes ): array {
	if ( is_page( 'stream' ) ) {
		$classes[] = 'cr-stream-page';
	}
	return $classes;
}
add_filter( 'body_class', __NAMESPACE__ . '\\stream_body_class' );

/**
 * The slug of a post's first kind term: the one its `kind-{slug}` body class carries.
 *
 * Anything that must agree with that class (the wide column's filter) asks here
 * instead of matching any of the post's terms.
 *
 * @param int $post_id Post ID.
 * @return string Empty when the post has no kind.
 */
function primary_kind_slug( int $post_id ): string {
	$terms = get_the_terms( $post_id, 'kind' );
	return $terms && ! is_wp_error( $terms ) ? (string) $terms[0]->slug : '';
}

/**
 * Adds `kind-{slug}` on singular posts so the single-post kind styling
 * (cr-post-kinds.css) can scope per kind — PKIW's post_class filter never
 * runs here because single.html has no post_class wrapper.
 *
 * @param string[] $classes Body classes.
 * @return string[]
 */
function kind_body_class( array $classes ): array {
	if ( is_singular( 'post' ) ) {
		$slug = primary_kind_slug( get_queried_object_id() );
		if ( '' !== $slug ) {
			$classes[] = 'kind-' . $slug;
		}
	}
	return $classes;
}
add_filter( 'body_class', __NAMESPACE__ . '\\kind_body_class' );

/**
 * Words a Note or Quote single may run to and still be set in handwriting.
 *
 * Rock Salt is a caps-only marker face: a sticky note's worth reads fine,
 * an article's worth does not. Above this count the single keeps the body
 * face (body.cr-hand-long); at or below it, body.cr-hand-short lets
 * cr-post-kinds.css set the thought in Rock Salt.
 */
const HAND_MAX_WORDS = 120;

/**
 * Adds `cr-hand-short` or `cr-hand-long` on Note and Quote singles.
 *
 * @param string[] $classes Body classes.
 * @return string[]
 */
function hand_length_body_class( array $classes ): array {
	if ( ! is_singular( 'post' ) ) {
		return $classes;
	}
	$post  = get_post( get_queried_object_id() );
	$terms = $post instanceof \WP_Post ? get_the_terms( $post, 'kind' ) : false;
	if ( ! $terms || is_wp_error( $terms ) || ! in_array( $terms[0]->slug, array( 'note', 'quote' ), true ) ) {
		return $classes;
	}
	// An Aside is typeset (inc/aside-scrap.php): no handwriting class at all.
	if ( \Courtneyr\Child\AsideScrap\applies( $post ) ) {
		return $classes;
	}
	$words     = str_word_count( wp_strip_all_tags( strip_shortcodes( (string) $post->post_content ), true ) );
	$classes[] = $words > HAND_MAX_WORDS ? 'cr-hand-long' : 'cr-hand-short';
	return $classes;
}
add_filter( 'body_class', __NAMESPACE__ . '\\hand_length_body_class' );

/**
 * Icons for the site's custom kind terms in the editor's kind picker,
 * via PKIW's postKindsIndieweb.kindIcons filter.
 */
function enqueue_kind_icons(): void {
	wp_enqueue_script(
		'courtneyr-kind-icons',
		get_stylesheet_directory_uri() . '/assets/js/cr-kind-icons.js',
		array( 'wp-hooks', 'wp-element' ),
		COURTNEYR_CHILD_VERSION,
		true
	);
}
add_action( 'enqueue_block_editor_assets', __NAMESPACE__ . '\\enqueue_kind_icons' );

/**
 * Keep the theme's own CSS and JS out of Perfmatters' minify/combine.
 *
 * Perfmatters writes each minified file under wp-content/cache with a
 * content hash and links it with a `?ver=…&` query. A deploy purges that
 * cache while the host's page cache still serves HTML naming the old
 * hashes; those misses fall through to WordPress, which answers with a
 * canonical 301 that Sucuri then caches, and every theme stylesheet loops
 * until the page cache refreshes (seen on 2026-09-10 after three deploys).
 * The theme's files live at stable paths and are already versioned, so
 * they are excluded and load directly.
 *
 * @param array<int, string> $exclusions URL fragments Perfmatters skips.
 * @return array<int, string>
 */
function perfmatters_exclusions( $exclusions ): array {
	$exclusions   = is_array( $exclusions ) ? $exclusions : array();
	$exclusions[] = 'themes/courtneyr-child/';
	return array_values( array_unique( $exclusions ) );
}
add_filter( 'perfmatters_minify_css_exclusions', __NAMESPACE__ . '\\perfmatters_exclusions' );
add_filter( 'perfmatters_minify_js_exclusions', __NAMESPACE__ . '\\perfmatters_exclusions' );

/**
 * Keep the shelf and pager stylesheets whole under Perfmatters' Remove
 * Unused CSS.
 *
 * Perfmatters builds one used-CSS file per URL type (CSS.php,
 * `{url_type}.used.css`), from whichever page of that type renders first.
 * Every /kind/* archive shares one file, so a copy built from a note
 * archive drops the listen archive's shelf rules, and one built from an
 * archive with a single page drops the pager chips (seen as a risk on
 * 2026-10-01 when the kind file was built from /kind/listen/). The site
 * option already excludes cr-post-kinds.css, cr-archives.css and
 * cr-home-sections.css for the same reason; these join them in code.
 * cr-print.css joins them as a precaution: none of its rules match on
 * screen. That one isn't verified against Perfmatters. cr-shelf-boards.css
 * paints the play and read archives. Their own sheets (cr-play.css,
 * cr-play-board.css, cr-play-video.css and cr-read-shelf.css, PKIW W1) and
 * the shared-kind sheets (cr-review.css, cr-letters.css, cr-like.css,
 * cr-bookmark.css and cr-paper.css, PKIW W2) are joined by the plugin's W3
 * kind sheets (cr-chicken.css, chicken-entry.css, cr-photo.css,
 * photo-projector.css, cr-favorite.css, cr-acquisition.css, cr-repost.css and
 * article-stream-card.css) plus their shared theme dependencies
 * (cr-ticket.css and cr-sticker.css). Several W3 files are listed before their
 * files exist, so the kind lanes that add them don't edit this list.
 * The W4 sheets join the same way: the shared cr-calendar.css, the kind sheets
 * (cr-mood-year.css, cr-weather.css, cr-exercise.css, cr-sleep.css,
 * cr-craft.css and cr-note-board.css) and the plugin's mood-year-grid.css,
 * exercise-entry.css, medal-row.css and sleep-night.css. The plugin's
 * note-entry.css stays off the list: every rule in it sits under the note
 * board block style, which paints nothing on this site.
 * The W5 sheets are the six theme sheets cr-video.css, cr-audio.css,
 * cr-jam.css, cr-podcast.css, cr-wish.css and cr-question.css, plus the
 * plugin's podcast-lineup.css and question-answers.css. Several are listed
 * before their files exist, so the kind lanes don't edit this list.
 * The W/X-lane cr-on-this-day.css sheet stays whole across its conditional surfaces.
 *
 * @param array<int, string> $exclusions URL fragments Remove Unused CSS skips.
 * @return array<int, string>
 */
function perfmatters_rucss_exclusions( $exclusions ): array {
	$exclusions = is_array( $exclusions ) ? $exclusions : array();
	foreach ( array( 'cr-media-shelf.css', 'cr-nav.css', 'cr-comic.css', 'cr-recipe.css', 'cr-recipe-matrix.css', 'cr-print.css', 'cr-menu.css', 'cr-checkin-archive.css', 'cr-shelf-boards.css', 'cr-play.css', 'cr-play-board.css', 'cr-play-video.css', 'cr-read-shelf.css', 'cr-review.css', 'cr-letters.css', 'cr-like.css', 'cr-bookmark.css', 'cr-paper.css', 'cr-chicken.css', 'chicken-entry.css', 'cr-photo.css', 'photo-projector.css', 'cr-favorite.css', 'cr-sticker.css', 'cr-acquisition.css', 'cr-ticket.css', 'cr-repost.css', 'article-stream-card.css', 'cr-calendar.css', 'cr-mood-year.css', 'mood-year-grid.css', 'cr-weather.css', 'cr-exercise.css', 'exercise-entry.css', 'medal-row.css', 'cr-sleep.css', 'sleep-night.css', 'cr-craft.css', 'cr-note-board.css', 'cr-video.css', 'cr-audio.css', 'cr-jam.css', 'cr-podcast.css', 'cr-wish.css', 'cr-question.css', 'podcast-lineup.css', 'question-answers.css', 'cr-on-this-day.css', 'leaflet.css', 'MarkerCluster.css', 'checkins-feed/style.css' ) as $file ) {
		$exclusions[] = $file;
	}
	return array_values( array_unique( $exclusions ) );
}
add_filter( 'perfmatters_rucss_excluded_stylesheets', __NAMESPACE__ . '\\perfmatters_rucss_exclusions' );

/**
 * Keep consent-gated and Able Player embeds out of Perfmatters' lazy load.
 *
 * Complianz renders a gated iframe with `src="about:blank"` and the real
 * URL in `data-src-cmplz`. Perfmatters' iframe lazy load then stores that
 * blank source in `data-src`, and when the frame scrolls into view it
 * writes it back, undoing the source Complianz set on consent: the
 * Spotify player on /stream/ and on listen singles ends as a black box
 * (verified 2026-09-10). Able Player builds its own frames at runtime.
 *
 * @param array<int, string> $exclusions Markup fragments Perfmatters skips.
 * @return array<int, string>
 */
function perfmatters_lazyload_exclusions( $exclusions ): array {
	$exclusions = is_array( $exclusions ) ? $exclusions : array();
	foreach ( array( 'cmplz-placeholder-element', 'data-src-cmplz', 'data-able-player' ) as $needle ) {
		$exclusions[] = $needle;
	}
	return array_values( array_unique( $exclusions ) );
}
add_filter( 'perfmatters_lazyload_exclusions', __NAMESPACE__ . '\\perfmatters_lazyload_exclusions' );
add_filter( 'perfmatters_lazyload_iframe_exclusions', __NAMESPACE__ . '\\perfmatters_lazyload_exclusions' );
