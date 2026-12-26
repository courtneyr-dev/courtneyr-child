<?php
/**
 * Theme supports — declares what the editor should expose.
 *
 * Most modern theme support is driven by theme.json (schema v3 with
 * appearanceTools: true), but a few features still require explicit
 * add_theme_support() calls. This file collects all of them.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\ThemeSupports;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Register theme features that are not driven by theme.json.
 */
function setup(): void {
	// Title tag (required for proper <title> output).
	add_theme_support( 'title-tag' );

	// Featured images for posts and the 18 custom-template post types.
	add_theme_support( 'post-thumbnails' );

	// Block editor wide and full alignment.
	add_theme_support( 'align-wide' );

	// Allow themes to add HTML5 markup for these elements.
	add_theme_support(
		'html5',
		array( 'search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script' )
	);

	// Editor styles. The actual file is enqueued via wp_enqueue_block_style;
	// this support flag tells the editor to load editor-specific CSS.
	add_theme_support( 'editor-styles' );

	// Custom logo for the site identity block.
	add_theme_support(
		'custom-logo',
		array(
			'height'      => 80,
			'width'       => 80,
			'flex-height' => true,
			'flex-width'  => true,
		)
	);

	// Responsive embeds (YouTube, Vimeo, etc. fluid in containers).
	add_theme_support( 'responsive-embeds' );

	// Automatic feed links in <head>.
	add_theme_support( 'automatic-feed-links' );

	// IndieWeb-friendly: support post formats so plugins like Post Formats
	// for Block Themes have a stable surface to extend.
	add_theme_support(
		'post-formats',
		array( 'aside', 'gallery', 'link', 'image', 'quote', 'status', 'video', 'audio', 'chat' )
	);
}
add_action( 'after_setup_theme', __NAMESPACE__ . '\\setup' );

/**
 * Remove WP-default emoji and other legacy bloat the zine aesthetic
 * does not need. Per-feature, easy to comment out individually.
 */
function trim_default_head_output(): void {
	remove_action( 'wp_head', 'print_emoji_detection_script', 7 );
	remove_action( 'wp_print_styles', 'print_emoji_styles' );
	remove_action( 'admin_print_scripts', 'print_emoji_detection_script' );
	remove_action( 'admin_print_styles', 'print_emoji_styles' );
	remove_filter( 'the_content_feed', 'wp_staticize_emoji' );
	remove_filter( 'comment_text_rss', 'wp_staticize_emoji' );
	remove_filter( 'wp_mail', 'wp_staticize_emoji_for_email' );

	// wp-i18n inline localization is left intact — Perfmatters handles
	// the targeted ReferenceError fix on courtneyr.dev. See the design
	// system tokens.css for context.
}
add_action( 'init', __NAMESPACE__ . '\\trim_default_head_output' );

/**
 * Add aria-current="page" to the active navigation item — both forms.
 *
 * V0.5.84/v0.5.85: screen-reader users can't tell which page they're
 * on while navigating the menu without aria-current. This theme uses
 * the block-based navigation (core/navigation), which does NOT fire
 * the legacy nav_menu_link_attributes filter, so we register both:
 *
 *   1. nav_menu_link_attributes — for any wp_nav_menu()-based menus
 *      (widgets, classic menus, custom code paths). Cheap to register;
 *      no-op when not used.
 *
 *   2. render_block (core/navigation-link) — fires for the block-based
 *      navigation. We compare the link's URL with the current request
 *      URL and inject aria-current="page" into the rendered <a> tag
 *      when they match.
 *
 * WCAG SC 4.1.2 (Name, Role, Value) — orientation cue.
 *
 * @param array         $atts HTML attributes applied to the menu item's <a> element.
 * @param \WP_Post|null $item Menu item data object.
 * @return array Filtered attributes with aria-current added when active.
 */
function add_aria_current_to_nav( $atts, $item ) {
	if ( isset( $item->classes ) && is_array( $item->classes ) ) {
		if ( in_array( 'current-menu-item', $item->classes, true ) ) {
			$atts['aria-current'] = 'page';
		} elseif ( in_array( 'current-menu-ancestor', $item->classes, true ) ) {
			$atts['aria-current'] = 'true';
		}
	}
	return $atts;
}
add_filter( 'nav_menu_link_attributes', __NAMESPACE__ . '\\add_aria_current_to_nav', 10, 2 );

/**
 * Block-nav variant — adds aria-current="page" to the rendered <a>
 * when its URL matches the current request URL.
 *
 * @param string $block_content Rendered block HTML.
 * @param array  $block         Parsed block data.
 * @return string Block HTML with aria-current added on a match.
 */
function add_aria_current_to_navigation_link( $block_content, $block ) {
	if ( ! isset( $block['blockName'] ) || 'core/navigation-link' !== $block['blockName'] ) {
		return $block_content;
	}
	$url = $block['attrs']['url'] ?? '';
	if ( '' === $url ) {
		return $block_content;
	}
	$current_path = isset( $_SERVER['REQUEST_URI'] )
		? \wp_parse_url( \esc_url_raw( \wp_unslash( $_SERVER['REQUEST_URI'] ) ), PHP_URL_PATH )
		: '/';
	$link_path    = \wp_parse_url( $url, PHP_URL_PATH );
	if ( null === $link_path ) {
		return $block_content;
	}
	$current_path = '/' . trim( (string) $current_path, '/' );
	$link_path    = '/' . trim( (string) $link_path, '/' );
	if ( $current_path !== $link_path ) {
		return $block_content;
	}
	// Inject aria-current="page" into the first <a ...> in the block output.
	$replaced = \preg_replace(
		'/<a\b(?![^>]*\baria-current=)/',
		'<a aria-current="page"',
		$block_content,
		1
	);
	return is_string( $replaced ) ? $replaced : $block_content;
}
add_filter( 'render_block', __NAMESPACE__ . '\\add_aria_current_to_navigation_link', 10, 2 );

/**
 * Offer Core's random redirect on a category's first archive page.
 *
 * @param string $content Rendered Query Title block.
 * @param array  $block   Parsed Query Title block.
 */
function append_random_category_link( string $content, array $block ): string {
	global $wp_the_query;

	if ( ! function_exists( 'wp_is_random_content_redirect_enabled' ) || ! wp_is_random_content_redirect_enabled()
		|| is_admin() || wp_is_serving_rest_request() || ! is_category() || is_paged()
		|| ! in_array( 'cr-archive__title', explode( ' ', (string) ( $block['attrs']['className'] ?? '' ) ), true ) ) {
		return $content;
	}

	$eligible_types = wp_get_random_content_post_types( $wp_the_query );
	if ( ! $eligible_types ) {
		return $content;
	}

	$category      = get_queried_object();
	$has_candidate = array_any(
		$wp_the_query->posts,
		static fn( $post ) => $post instanceof \WP_Post && 'publish' === $post->post_status
			&& '' === $post->post_password && in_array( $post->post_type, $eligible_types, true )
	);
	if ( ! $has_candidate ) {
		$has_candidate = (bool) get_posts(
			array(
				'cat'                    => $category->term_id,
				'post_type'              => $eligible_types,
				'post_status'            => 'publish',
				'has_password'           => false,
				'posts_per_page'         => 1,
				'fields'                 => 'ids',
				'update_post_meta_cache' => false,
				'update_post_term_cache' => false,
			)
		);
	}
	if ( ! $has_candidate ) {
		return $content;
	}

	return $content . sprintf(
		'<p class="has-small-font-size"><a href="%1$s" aria-label="%2$s">%3$s</a></p>',
		esc_url( add_query_arg( 'random', '1', get_category_link( $category ) ) ),
		/* translators: %s: category name. */
		esc_attr( sprintf( __( 'Surprise me in %s', 'courtneyr-child' ), $category->name ) ),
		esc_html__( 'Surprise me', 'courtneyr-child' )
	);
}
add_filter( 'render_block_core/query-title', __NAMESPACE__ . '\\append_random_category_link', 20, 2 );

/**
 * Posts per page on the card grid: a featured card and two full rows.
 */
const CARD_GRID_POSTS = 5;

/**
 * Fill the zine card grid so it never ends on a lone card.
 *
 * The card grid (patterns/cr-blog-grid.php) renders a full-width featured lead
 * (`li:first-child`) on EVERY page, then the rest as a 2-up grid. With the
 * default 4 posts/page that is featured + 3 = one full row + a single lone card,
 * leaving the lower-right cell empty. Bumping to 5 makes it featured + 4 = two
 * full rows. 5 is odd, and the featured always consumes one slot, so the parity
 * holds on paginated pages too (page 2+ = featured + 4 as well).
 *
 * Scoped to the surfaces that use the grid: blog home, archives, search. A
 * kind archive with a size in kind_archive_page_sizes() is left to
 * size_kind_archive().
 *
 * @param \WP_Query $query The query about to run.
 */
function fill_card_grid_post_count( $query ): void {
	if ( is_admin() || ! $query->is_main_query() || kind_archive_page_size( $query ) > 0 ) {
		return;
	}
	if ( $query->is_home() || $query->is_archive() || $query->is_search() ) {
		$query->set( 'posts_per_page', CARD_GRID_POSTS );
	}
}
add_action( 'pre_get_posts', __NAMESPACE__ . '\\fill_card_grid_post_count' );

/**
 * The Site Editor previews a kind archive with the same page size.
 *
 * Runs before preview_kind_archive_page_size(), which gives a kind with a
 * size of its own that size.
 *
 * @return int
 */
function preview_card_grid_post_count(): int {
	return CARD_GRID_POSTS;
}
add_filter( 'pkiw_kind_archive_preview_per_page', __NAMESPACE__ . '\\preview_card_grid_post_count', 5 );

/**
 * Posts per page on each kind archive whose template sets its own size.
 *
 * A kind's module adds its slug and size on the
 * `courtneyr_child_kind_archive_page_sizes` filter: comic.php (the rack),
 * recipe.php (the binder), media-shelf.php (the listen and watch shelves).
 * Eat, drink and check-in stay out: the plugin sizes those archives from a
 * block attribute in the template (the menu entry's linesPerPage, the
 * Check-ins Feed's count), so the number stays editable in the Site Editor.
 *
 * @return array<string, int> Sizes above zero, keyed by kind slug.
 */
function kind_archive_page_sizes(): array {
	/**
	 * Filters the posts per page of kind archives.
	 *
	 * @param array<string, int> $sizes Kind slug => posts per page.
	 */
	$sizes = apply_filters( 'courtneyr_child_kind_archive_page_sizes', array() );
	$clean = array();
	foreach ( is_array( $sizes ) ? $sizes : array() as $kind => $size ) {
		if ( is_string( $kind ) && '' !== $kind && (int) $size > 0 ) {
			$clean[ $kind ] = (int) $size;
		}
	}
	return $clean;
}

/**
 * The registered size of the kind archive a query is for.
 *
 * The podcast view is paged by the plugin block's 12-item attribute, so
 * size_kind_archive() at priority 11 must not replace it with the listen
 * shelf's 5. The literal query var keeps the theme safe without the plugin,
 * and without the var (every plugin before W5) the result is unchanged.
 * Returning 0 lets fill_card_grid_post_count() run at priority 10, where the
 * plugin's own callback, registered later, sets 12 after it.
 *
 * @param \WP_Query $query Query.
 * @return int Posts per page, or 0 when the query isn't for a kind archive with a size.
 */
function kind_archive_page_size( $query ): int {
	if ( $query->is_tax( 'kind', 'listen' ) && 'podcast' === $query->get( 'pkiw_listen_type' ) ) {
		return 0;
	}
	foreach ( kind_archive_page_sizes() as $kind => $size ) {
		if ( $query->is_tax( 'kind', $kind ) ) {
			return $size;
		}
	}
	return 0;
}

/**
 * Page a kind archive by its registered size.
 *
 * Priority 11 runs after fill_card_grid_post_count() and the plugin's
 * maybe_group_main_query() at 10. Main query only, and never a feed (core
 * pages feeds by posts_per_rss), wp-admin or a REST request.
 *
 * @param \WP_Query $query The query about to run.
 * @return void
 */
function size_kind_archive( $query ): void {
	if ( is_admin() || wp_is_rest_endpoint() || ! $query->is_main_query() || $query->is_feed() ) {
		return;
	}
	$size = kind_archive_page_size( $query );
	if ( $size > 0 ) {
		$query->set( 'posts_per_page', $size );
	}
}
add_action( 'pre_get_posts', __NAMESPACE__ . '\\size_kind_archive', 11 );

/**
 * The Site Editor previews a kind archive with its registered size.
 *
 * @param int    $per_page Posts per page. Zero keeps the editor's own size.
 * @param string $kind     Kind slug.
 * @return int
 */
function preview_kind_archive_page_size( $per_page, $kind ): int {
	return kind_archive_page_sizes()[ (string) $kind ] ?? (int) $per_page;
}
add_filter( 'pkiw_kind_archive_preview_per_page', __NAMESPACE__ . '\\preview_kind_archive_page_size', 10, 2 );
