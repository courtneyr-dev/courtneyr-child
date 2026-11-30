<?php
/**
 * Editor parity: mirror front-end kind classes and kind template parts in the editor.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\EditorParity;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const HANDLE       = 'courtneyr-editor-parity';
const KINDS_FILTER = 'courtneyr_child_editor_parity_kinds';

/**
 * Editor parity registry keyed by kind slug.
 *
 * Kind lanes can use the `courtneyr_child_editor_parity_kinds` filter to add an
 * entry for a kind, or append to an existing entry's `classes`.
 *
 * @return array<string, array{classes: array<int, string>, part: string}>
 */
function kinds(): array {
	$base = array();
	foreach ( \Courtneyr\Child\KindParts\kind_slugs() as $slug ) {
		$base[ $slug ] = array(
			'classes' => array( 'single-post', 'kind-' . $slug ),
		);
	}

	// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.DynamicHooknameFound -- KINDS_FILTER stores the prefixed hook name.
	$filtered = apply_filters( KINDS_FILTER, $base );
	if ( ! is_array( $filtered ) ) {
		$filtered = $base;
	}

	$registered = array();
	foreach ( $filtered as $key => $entry ) {
		$slug = sanitize_key( (string) $key );
		if ( '' === $slug || ! is_array( $entry ) ) {
			continue;
		}

		$classes = array();
		$raw     = isset( $entry['classes'] ) && is_array( $entry['classes'] ) ? $entry['classes'] : array();
		foreach ( $raw as $class ) {
			if ( ! is_string( $class ) ) {
				continue;
			}
			$class = sanitize_html_class( $class );
			if ( '' === $class || in_array( $class, $classes, true ) ) {
				continue;
			}
			$classes[] = $class;
		}

		$registered[ $slug ] = array(
			'classes' => $classes,
			'part'    => \Courtneyr\Child\KindParts\part_slug_for_kind( $slug ),
		);
	}

	return $registered;
}

/**
 * Canvas body classes for a kind.
 *
 * @param string $kind Kind slug.
 * @return array<int, string> Classes for the editor iframe body.
 */
function canvas_classes( string $kind ): array {
	$registered = kinds();
	$slug       = sanitize_key( $kind );
	return $registered[ $slug ]['classes'] ?? array();
}

/**
 * Classes the single template's post-content block prints on the front.
 *
 * The editor canvas root plays the post-content block, so it takes these.
 * `single-post__content` is the className in templates/single.html; core
 * adds `entry-content`.
 *
 * @return array<int, string>
 */
function post_content_classes(): array {
	return array( 'entry-content', 'single-post__content' );
}

/**
 * Editor parity registry keyed by post format slug.
 *
 * `classes` are the body classes the front prints for a singular post in
 * that format: core's `single-format-{slug}`, plus Post Formats for Block
 * Themes' own when the plugin is active. `wrappers` lists, outermost first,
 * the elements the theme's server filters print between the post-content
 * block and the post's blocks, and `kinds` names the kinds they apply to
 * (an empty string is a post with no kind). The aside scrap comes from
 * inc/aside-scrap.php.
 *
 * Kind lanes can use the `courtneyr_child_editor_parity_formats` filter.
 *
 * @param \WP_Post|null $post Post being edited, for seeded wrapper styles.
 * @return array<string, array{classes: array<int, string>, kinds: array<int, string>, wrappers: array<int, array{className: string, style: string}>}>
 */
function formats( ?\WP_Post $post = null ): array {
	$titleless = class_exists( '\PFBT_Format_Classes' ) && defined( 'PFBT_Format_Classes::TITLELESS_FORMATS' ) ? (array) \PFBT_Format_Classes::TITLELESS_FORMATS : array();
	$slugs     = get_post_format_slugs();
	unset( $slugs['standard'] );

	$base = array();
	foreach ( array_keys( $slugs ) as $slug ) {
		$classes = array( 'single-format-' . $slug );
		if ( class_exists( '\PFBT_Format_Classes' ) ) {
			$classes[] = 'has-post-format';
			$classes[] = 'pfbt-format-' . $slug;
			if ( in_array( $slug, $titleless, true ) ) {
				$classes[] = 'pfbt-format-titleless';
			}
		}
		$base[ $slug ] = array(
			'classes'  => $classes,
			'kinds'    => array(),
			'wrappers' => array(),
		);
	}
	$base['standard'] = array(
		'classes'  => array( 'single-format-standard' ),
		'kinds'    => array(),
		'wrappers' => array(),
	);

	if ( isset( $base['aside'] ) && function_exists( '\Courtneyr\Child\AsideScrap\scrap_style' ) ) {
		$base['aside']['kinds'] = \Courtneyr\Child\AsideScrap\TEXT_KINDS;
		// editor-parity.js seeds the paper and tilt from the saved title, as scrap_style() does.
		$base['aside']['scrap']    = array(
			'papers'     => \Courtneyr\Child\AsideScrap\PAPERS,
			'tilts'      => \Courtneyr\Child\AsideScrap\TILTS,
			'paperShift' => 4,
			'tiltShift'  => 6,
		);
		$base['aside']['wrappers'] = array(
			array(
				'className' => 'cr-scrap-artifact cr-scrap-artifact--single',
				'style'     => '',
			),
			array(
				'className' => 'cr-scrap cr-scrap--single',
				'style'     => '',
			),
			array(
				'className' => 'cr-scrap__body',
				'style'     => '',
			),
		);
	}

	// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.DynamicHooknameFound -- the hook name is prefixed.
	$filtered = apply_filters( 'courtneyr_child_editor_parity_formats', $base, $post );
	return is_array( $filtered ) ? $filtered : $base;
}

/**
 * The h-entry wrapper Post Kinds prints around a singular post's content,
 * per kind: the root classes and the class of the inner content element.
 *
 * Read from the plugin's own kind formats so the editor follows the plugin
 * (PKIW\Microformats::wrap_singular_content()).
 *
 * @return array<string, array{root: array<int, string>, content: string}>
 */
function entry_wrappers(): array {
	if ( ! class_exists( '\PKIW\Plugin' ) || ! method_exists( '\PKIW\Plugin', 'get_instance' ) ) {
		return array();
	}
	$microformats = \PKIW\Plugin::get_instance()->get_microformats();
	if ( ! $microformats ) {
		return array();
	}
	$out = array();
	foreach ( \Courtneyr\Child\KindParts\kind_slugs() as $slug ) {
		$format       = $microformats->get_kind_format( $slug );
		$content      = (string) ( $format['properties']['content'] ?? '' );
		$out[ $slug ] = array(
			'root'    => array_merge( (array) ( $format['root'] ?? array( 'h-entry' ) ), array( 'kind-' . $slug, 'pkiw-singular-entry' ) ),
			'content' => in_array( 'e-content', explode( ' ', $content ), true ) ? $content : '',
		);
	}
	return $out;
}

/**
 * Data passed to the editor script.
 *
 * @return array<string, mixed> Editor parity data.
 */
function editor_data(): array {
	$post = get_post();
	return array(
		'kinds'       => kinds(),
		'routerSlug'  => \Courtneyr\Child\KindParts\ROUTER_SLUG,
		'formats'     => formats( $post instanceof \WP_Post ? $post : null ),
		'entries'     => entry_wrappers(),
		'postContent' => post_content_classes(),
		'postBody'    => array( 'wp-singular', 'single', 'single-post' ),
	);
}

/**
 * Inline editor parity data.
 *
 * @return string Inline JavaScript.
 */
function inline_script(): string {
	$data            = editor_data();
	$data['kinds']   = (object) $data['kinds'];
	$data['formats'] = (object) $data['formats'];
	$data['entries'] = (object) $data['entries'];
	$json            = wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP );
	if ( false === $json ) {
		$json = '{}';
	}
	return 'window.courtneyrEditorParity = ' . $json . ';';
}

/**
 * Enqueue editor parity assets for post editing surfaces.
 *
 * @return void
 */
function enqueue(): void {
	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( ! is_object( $screen ) ) {
		return;
	}

	$is_post_editor = 'post' === ( $screen->base ?? '' ) && 'post' === ( $screen->post_type ?? '' );
	$is_site_editor = 'site-editor' === ( $screen->base ?? '' );
	if ( ! $is_post_editor && ! $is_site_editor ) {
		return;
	}

	wp_register_script(
		HANDLE,
		COURTNEYR_CHILD_URI . '/assets/js/editor-parity.js',
		array( 'wp-data', 'wp-hooks', 'wp-element', 'wp-core-data', 'wp-compose', 'wp-editor' ),
		COURTNEYR_CHILD_VERSION,
		array( 'in_footer' => true )
	);
	wp_add_inline_script( HANDLE, inline_script(), 'before' );
	wp_enqueue_script( HANDLE );
}
add_action( 'enqueue_block_editor_assets', __NAMESPACE__ . '\\enqueue' );
