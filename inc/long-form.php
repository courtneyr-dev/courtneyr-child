<?php
/**
 * Long-form article treatment, opt-in.
 *
 * An author opts a post in by picking the "Long-form article" template
 * (templates/long-form-article.html), or opts a Group in with the "Long-form"
 * section style (styles/sections/long-form.json). The section style sets core's
 * Paragraph `textIndent` support, so paragraphs after the first in a run indent
 * by the `lg` spacing token and a paragraph after a heading, image or list does
 * not. The template adds core's Time to Read block, marked with MARKER, which
 * this file shows only where the post is mostly prose. Nothing here touches a
 * post that hasn't opted in, or any other Time to Read block.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\LongForm;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const TEMPLATE = 'long-form-article';
const HANDLE   = 'courtneyr-long-form-editor';

/**
 * Class that marks the Time to Read block the Long-form article template owns.
 * Every other Time to Read block is core's, untouched, in the editor and on
 * the front end.
 */
const MARKER = 'cr-long-form-time';

/**
 * Post Kinds slugs that are prose. A post with no kind counts as prose too.
 */
const PROSE_KINDS = array( 'article' );

/**
 * Blocks whose own markup is reading text. Inner blocks are walked separately,
 * so a list counts through its items and a quote through its paragraphs.
 */
const PROSE_BLOCKS = array(
	'core/paragraph',
	'core/heading',
	'core/list-item',
	'core/quote',
	'core/pullquote',
	'core/verse',
);

/**
 * Elements dropped from classic (freeform) content before counting.
 */
const NON_PROSE_ELEMENTS = array( 'pre', 'figure', 'table', 'script', 'style', 'iframe', 'object', 'svg' );

/**
 * Minutes of prose, at the block's reading speed, before Time to Read shows.
 */
const MIN_MINUTES = 2;

/**
 * Share of core's word count that must be prose before Time to Read shows.
 */
const MIN_PROSE_SHARE = 0.5;

/**
 * Core's default `averageReadingSpeed` on the Time to Read block.
 */
const DEFAULT_RATE = 189;

/**
 * True when this site runs this theme. Another site in a multisite network, or
 * a preview of another theme, never gets the treatment.
 *
 * @return bool
 */
function is_active_theme(): bool {
	return 'courtneyr-child' === get_option( 'stylesheet' );
}

/**
 * Count words the way the Time to Read block does.
 *
 * @param string $text Text or markup.
 * @return int
 */
function count_words( string $text ): int {
	if ( ! function_exists( 'block_core_post_time_to_read_word_count' ) ) {
		return str_word_count( wp_strip_all_tags( $text ) );
	}
	return (int) block_core_post_time_to_read_word_count( $text, wp_get_word_count_type() );
}

/**
 * The NON_PROSE_ELEMENTS tag that starts at $lt in $html, or null for any other
 * tag or text: its name, whether it closes, where it ends and whether it
 * closes itself.
 *
 * @param string $html Markup.
 * @param int    $lt   Offset of a `<`.
 * @return array{0: string, 1: bool, 2: int, 3: bool}|null
 */
function non_prose_tag( string $html, int $lt ): ?array {
	$close = '/' === ( $html[ $lt + 1 ] ?? '' );
	$from  = $lt + ( $close ? 2 : 1 );
	$name  = strtolower( substr( $html, $from, strspn( $html, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-', $from ) ) );
	if ( ! in_array( $name, NON_PROSE_ELEMENTS, true ) ) {
		return null;
	}
	$gt = strpos( $html, '>', $from );
	return array( $name, $close, false === $gt ? strlen( $html ) : $gt + 1, ! $close && false !== $gt && '/' === $html[ $gt - 1 ] );
}

/**
 * Drop the elements in NON_PROSE_ELEMENTS, each with its whole balanced
 * subtree, from markup: a figure inside a figure goes with its caption, and an
 * element left open runs to the end. long-form-editor.js stripNonProse() is
 * the same scan.
 *
 * @param string $html Classic content.
 * @return string
 */
function strip_non_prose( string $html ): string {
	$out = '';
	$at  = 0;
	$lt  = strpos( $html, '<' );
	while ( false !== $lt ) {
		$tag = non_prose_tag( $html, $lt );
		if ( null === $tag || $tag[1] ) {
			$lt = strpos( $html, '<', $lt + 1 );
			continue;
		}
		$out .= substr( $html, $at, $lt - $at ) . ' ';
		$at   = $tag[3] ? $tag[2] : element_end( $html, $lt, $tag[0] );
		$lt   = strpos( $html, '<', $at );
	}
	return $out . substr( $html, $at );
}

/**
 * Where the $name element opened at $lt ends, counting nested $name elements.
 *
 * @param string $html Markup.
 * @param int    $lt   Offset of the opening tag.
 * @param string $name Tag name.
 * @return int Offset after its closing tag, or the end of $html.
 */
function element_end( string $html, int $lt, string $name ): int {
	$depth = 0;
	while ( false !== $lt ) {
		$tag = non_prose_tag( $html, $lt );
		if ( null !== $tag && $name === $tag[0] && ! $tag[3] ) {
			$depth += $tag[1] ? -1 : 1;
			if ( 0 === $depth ) {
				return $tag[2];
			}
		}
		$lt = strpos( $html, '<', $lt + 1 );
	}
	return strlen( $html );
}

/**
 * The published synced pattern a `core/block` reference renders, as core's
 * Pattern block resolves it, or null when it renders nothing.
 *
 * @param int $ref Pattern post ID.
 * @return \WP_Post|null
 */
function synced_pattern( int $ref ): ?\WP_Post {
	$pattern = $ref > 0 ? get_post( $ref ) : null;
	if ( ! $pattern instanceof \WP_Post || 'wp_block' !== $pattern->post_type || 'publish' !== $pattern->post_status || '' !== $pattern->post_password ) {
		return null;
	}
	return $pattern;
}

/**
 * Reading text from parsed blocks: the prose (prose blocks at any depth, and
 * classic content without code, figures and tables) and all the text, with
 * each synced pattern replaced by its own blocks.
 *
 * @param array<int, array<string, mixed>> $blocks Parsed blocks.
 * @param array<int, int>                  $seen   Pattern IDs already being read, so a pattern that contains itself stops.
 * @return array{0: string, 1: string} Prose markup, all markup.
 */
function reading_texts( array $blocks, array $seen = array() ): array {
	$prose = '';
	$all   = '';
	foreach ( $blocks as $block ) {
		$name       = $block['blockName'] ?? null;
		$html       = (string) ( $block['innerHTML'] ?? '' );
		$inner      = ! empty( $block['innerBlocks'] ) && is_array( $block['innerBlocks'] ) ? $block['innerBlocks'] : array();
		$inner_seen = $seen;
		if ( 'core/block' === $name ) {
			$ref        = (int) ( $block['attrs']['ref'] ?? 0 );
			$pattern    = in_array( $ref, $seen, true ) ? null : synced_pattern( $ref );
			$inner      = $pattern ? parse_blocks( $pattern->post_content ) : array();
			$inner_seen = array_merge( $seen, array( $ref ) );
		} elseif ( null === $name || 'core/freeform' === $name ) {
			$all   .= ' ' . $html;
			$prose .= ' ' . strip_non_prose( $html );
		} else {
			$all   .= ' ' . $html;
			$prose .= in_array( $name, PROSE_BLOCKS, true ) ? ' ' . $html : '';
		}
		if ( $inner ) {
			list( $inner_prose, $inner_all ) = reading_texts( $inner, $inner_seen );
			$prose                          .= ' ' . $inner_prose;
			$all                            .= ' ' . $inner_all;
		}
	}
	return array( $prose, $all );
}

/**
 * What a post gives a reader: its prose markup, the words in that prose, and
 * the words in all its text. Registered shortcodes, and what they enclose,
 * are stripped from both counts with strip_shortcodes(), so no shortcode
 * handler runs to count a post, a Shortcode block and a shortcode typed into
 * a Classic block count alike (as nothing), and markup a shortcode would print
 * never counts as prose. long-form-editor.js reading() strips the same tags.
 *
 * @param \WP_Post $post Post.
 * @return array{text: string, prose: int, total: int}
 */
function reading( \WP_Post $post ): array {
	list( $prose, $all ) = reading_texts( parse_blocks( $post->post_content ) );
	$text                = strip_shortcodes( $prose );
	return array(
		'text'  => $text,
		'prose' => count_words( $text ),
		'total' => count_words( strip_shortcodes( $all ) ),
	);
}

/**
 * True when the post's kind and format are prose: kind `article` or none, and
 * the standard format.
 *
 * @param \WP_Post $post Post.
 * @return bool
 */
function is_prose_type( \WP_Post $post ): bool {
	if ( 'post' !== $post->post_type ) {
		return false;
	}
	if ( false !== get_post_format( $post ) ) {
		return false;
	}
	$kinds = taxonomy_exists( 'kind' ) ? get_the_terms( $post, 'kind' ) : array();
	if ( is_array( $kinds ) ) {
		foreach ( $kinds as $kind ) {
			if ( ! in_array( $kind->slug, PROSE_KINDS, true ) ) {
				return false;
			}
		}
	}
	return true;
}

/**
 * A Time to Read `averageReadingSpeed` as a usable rate: a positive number,
 * else core's default. Core divides by the attribute, so 0 or text would throw.
 *
 * @param mixed $speed Attribute value.
 * @return float Words per minute.
 */
function reading_rate( $speed ): float {
	return is_numeric( $speed ) && (float) $speed > 0 ? (float) $speed : (float) DEFAULT_RATE;
}

/**
 * Whether reading() is long and prose-heavy enough for Time to Read: at least
 * MIN_MINUTES of prose at the block's speed, and prose at least
 * MIN_PROSE_SHARE of all the words.
 *
 * @param array{text: string, prose: int, total: int} $reading From reading().
 * @param float                                       $rate    Words per minute.
 * @return bool
 */
function passes( array $reading, float $rate ): bool {
	$rate = reading_rate( $rate );
	return $reading['prose'] >= MIN_MINUTES * $rate && $reading['total'] > 0 && $reading['prose'] >= MIN_PROSE_SHARE * $reading['total'];
}

/**
 * Whether Time to Read shows for a post: a prose kind and format that passes().
 *
 * @param \WP_Post $post Post.
 * @param float    $rate Words per minute.
 * @return bool
 */
function shows_time_to_read( \WP_Post $post, float $rate ): bool {
	return is_prose_type( $post ) && passes( reading( $post ), $rate );
}

/**
 * Whether a Time to Read block is the one the Long-form article template owns.
 *
 * @param array<string, mixed> $attributes Block attributes.
 * @return bool
 */
function is_marked( array $attributes ): bool {
	return in_array( MARKER, explode( ' ', (string) ( $attributes['className'] ?? '' ) ), true );
}

/**
 * Render a Time to Read block: core's, untouched, unless it carries MARKER.
 *
 * The marked block prints nothing unless the post is mostly prose. When it
 * prints, core counts the prose alone, so the estimate matches the gate and
 * code doesn't lengthen it, and counts the whole post, so page 2 of a post
 * split with `<!--nextpage-->` prints what page 1 and the editor print. Core
 * counts `get_the_content()`, which reads the `$pages` global; the prose
 * replaces it for core's callback only and is put back however that ends.
 * The output gets a screen-reader label, since "3–5 minutes" beside a date
 * says nothing on its own.
 *
 * @param callable  $core       Core's render callback.
 * @param array     $attributes Block attributes.
 * @param string    $content    Block content.
 * @param \WP_Block $block      Block instance.
 * @return string
 */
function render_time_to_read( callable $core, array $attributes, string $content, \WP_Block $block ): string {
	if ( ! is_active_theme() || ! is_marked( $attributes ) ) {
		return (string) $core( $attributes, $content, $block );
	}
	$post_id = (int) ( $block->context['postId'] ?? 0 );
	$post    = $post_id ? get_post( $post_id ) : null;
	// A protected post shows only its password form until the reader enters the password.
	if ( ! $post instanceof \WP_Post || post_password_required( $post ) || ! is_prose_type( $post ) ) {
		return '';
	}
	// One rate for the gate and for core's callback, which divides by it.
	$attributes['averageReadingSpeed'] = reading_rate( $attributes['averageReadingSpeed'] ?? DEFAULT_RATE );
	$reading                           = reading( $post );
	if ( ! passes( $reading, $attributes['averageReadingSpeed'] ) ) {
		return '';
	}

	global $pages, $page;
	$saved_pages = $pages;
	$saved_page  = $page;
	// phpcs:disable WordPress.WP.GlobalVariablesOverride.Prohibited -- put back in finally, below.
	$pages = array( $reading['text'] );
	$page  = 1;
	try {
		$html = (string) $core( $attributes, $content, $block );
	} finally {
		$pages = $saved_pages;
		$page  = $saved_page;
	}
	// phpcs:enable

	$open = strpos( $html, '>' );
	if ( false === $open ) {
		return $html;
	}
	$label = '<span class="screen-reader-text">' . esc_html__( 'Estimated reading time:', 'courtneyr-child' ) . ' </span>';
	return substr_replace( $html, $label, $open + 1, 0 );
}

/**
 * Route core's Time to Read render callback through render_time_to_read().
 *
 * @param array  $args Block type arguments.
 * @param string $name Block type name.
 * @return array
 */
function wrap_time_to_read( $args, $name ): array {
	$args = (array) $args;
	if ( 'core/post-time-to-read' !== $name || ! isset( $args['render_callback'] ) || ! is_callable( $args['render_callback'] ) ) {
		return $args;
	}
	$core                    = $args['render_callback'];
	$args['render_callback'] = static fn( $attributes, $content, $block ) => render_time_to_read( $core, (array) $attributes, (string) $content, $block );
	return $args;
}
add_filter( 'register_block_type_args', __NAMESPACE__ . '\\wrap_time_to_read', 10, 2 );

/**
 * Editor rules for the post editor's default "post only" view of a post that
 * uses the Long-form article template.
 *
 * That view leaves out the template's Post Content block, so core never prints
 * the section style there. long-form-editor.js marks the canvas body with
 * `cr-long-form` while the template is selected, and these rules repeat the
 * section style's paragraph styles under it: the values from
 * styles/sections/long-form.json and the indent selector from core's Paragraph
 * block.json, so neither is restated here.
 *
 * @return string CSS, or '' when a value or the selector is missing.
 */
function editor_indent_css(): string {
	$json      = wp_json_file_decode( dirname( __DIR__ ) . '/styles/sections/long-form.json', array( 'associative' => true ) );
	$styles    = is_array( $json ) ? (array) ( $json['styles']['blocks']['core/paragraph'] ?? array() ) : array();
	$value     = (string) ( $styles['typography']['textIndent'] ?? '' );
	$paragraph = \WP_Block_Type_Registry::get_instance()->get_registered( 'core/paragraph' );
	$selector  = $paragraph && is_array( $paragraph->selectors ) ? (string) ( $paragraph->selectors['typography']['textIndent'] ?? '' ) : '';
	if ( str_starts_with( $value, 'var:preset|' ) ) {
		$value = 'var(--wp--preset--' . str_replace( '|', '--', substr( $value, strlen( 'var:preset|' ) ) ) . ')';
	}
	$indent = '' === $value ? '' : safecss_filter_attr( 'text-indent: ' . $value );
	// The theme's own file; braces and tags are dropped so it can't open a rule. safecss_filter_attr() has no overflow-wrap.
	$extra = trim( str_replace( array( '{', '}' ), '', wp_strip_all_tags( (string) ( $styles['css'] ?? '' ) ) ) );
	if ( '' === $indent || '' === $selector || str_contains( $selector, ',' ) ) {
		return '';
	}
	$scope = 'body.cr-long-form .wp-block-post-content ';
	return $scope . $selector . '{' . $indent . '}' . ( '' === $extra ? '' : $scope . 'p{' . $extra . '}' );
}

/**
 * Print editor_indent_css() into the editor canvas.
 *
 * @return void
 */
function enqueue_editor_canvas(): void {
	if ( ! is_admin() || ! is_active_theme() ) {
		return;
	}
	$css = editor_indent_css();
	if ( '' === $css ) {
		return;
	}
	wp_register_style( HANDLE, false, array(), COURTNEYR_CHILD_VERSION );
	wp_add_inline_style( HANDLE, $css );
	wp_enqueue_style( HANDLE );
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\enqueue_editor_canvas' );

/**
 * Settings the editor needs to apply the same rule as the server.
 *
 * @return array<string, mixed>
 */
function editor_data(): array {
	$ids = array();
	if ( taxonomy_exists( 'kind' ) ) {
		foreach ( PROSE_KINDS as $slug ) {
			$term = get_term_by( 'slug', $slug, 'kind' );
			if ( $term instanceof \WP_Term ) {
				$ids[] = (int) $term->term_id;
			}
		}
	}
	$tax = get_taxonomy( 'kind' );
	return array(
		'template'      => TEMPLATE,
		'marker'        => MARKER,
		'bodyClass'     => 'cr-long-form',
		'proseKindIds'  => $ids,
		'kindRestBase'  => $tax && ! empty( $tax->show_in_rest ) ? ( $tax->rest_base ? $tax->rest_base : 'kind' ) : '',
		'proseBlocks'   => PROSE_BLOCKS,
		'nonProseTags'  => NON_PROSE_ELEMENTS,
		'minMinutes'    => MIN_MINUTES,
		'minProseShare' => MIN_PROSE_SHARE,
		'defaultRate'   => DEFAULT_RATE,
		'shortcodeTags' => array_keys( (array) ( $GLOBALS['shortcode_tags'] ?? array() ) ),
	);
}

/**
 * Load the editor rule for Time to Read in the post and Site Editors.
 *
 * @return void
 */
function enqueue_editor(): void {
	if ( ! is_active_theme() ) {
		return;
	}
	wp_register_script(
		HANDLE,
		COURTNEYR_CHILD_URI . '/assets/js/long-form-editor.js',
		array( 'wp-hooks', 'wp-compose', 'wp-element', 'wp-data', 'wp-block-editor', 'wp-components', 'wp-block-serialization-default-parser', 'wp-wordcount', 'wp-i18n', 'wp-shortcode', 'wp-a11y' ),
		COURTNEYR_CHILD_VERSION,
		array( 'in_footer' => true )
	);
	$json = wp_json_encode( editor_data(), JSON_HEX_TAG | JSON_HEX_AMP );
	wp_add_inline_script( HANDLE, 'window.courtneyrLongForm = ' . ( false === $json ? '{}' : $json ) . ';', 'before' );
	wp_set_script_translations( HANDLE, 'courtneyr-child' );
	wp_enqueue_script( HANDLE );
}
add_action( 'enqueue_block_editor_assets', __NAMESPACE__ . '\\enqueue_editor' );
