<?php
/**
 * Long-form article treatment, opt-in.
 *
 * An author opts a post in by picking the "Long-form article" template
 * (templates/long-form-article.html), or opts a Group in with the "Long-form"
 * section style (styles/sections/long-form.json). The section style sets core's
 * Paragraph `textIndent` support, so paragraphs after the first in a run indent
 * by the `lg` spacing token and a paragraph after a heading, image or list does
 * not. The template adds core's Time to Read block, which this file shows only
 * where the post is mostly prose. Nothing here touches a post that hasn't
 * opted in.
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
 * Drop the elements in NON_PROSE_ELEMENTS, with their content, from markup.
 *
 * @param string $html Classic content.
 * @return string
 */
function strip_non_prose( string $html ): string {
	foreach ( NON_PROSE_ELEMENTS as $tag ) {
		$open  = '<' . $tag;
		$close = '</' . $tag . '>';
		$at    = stripos( $html, $open );
		while ( false !== $at ) {
			$end  = stripos( $html, $close, $at );
			$end  = false === $end ? strlen( $html ) : $end + strlen( $close );
			$html = substr( $html, 0, $at ) . ' ' . substr( $html, $end );
			$at   = stripos( $html, $open, $at );
		}
	}
	return $html;
}

/**
 * Reading text from parsed blocks: the markup of prose blocks, at any depth,
 * and classic content without code, figures and tables.
 *
 * @param array<int, array<string, mixed>> $blocks Parsed blocks.
 * @return string
 */
function prose_text( array $blocks ): string {
	$text = '';
	foreach ( $blocks as $block ) {
		$name = $block['blockName'] ?? null;
		if ( null === $name ) {
			$text .= ' ' . strip_non_prose( (string) ( $block['innerHTML'] ?? '' ) );
		} elseif ( in_array( $name, PROSE_BLOCKS, true ) ) {
			$text .= ' ' . (string) ( $block['innerHTML'] ?? '' );
		}
		if ( ! empty( $block['innerBlocks'] ) && is_array( $block['innerBlocks'] ) ) {
			$text .= ' ' . prose_text( $block['innerBlocks'] );
		}
	}
	return $text;
}

/**
 * Words of prose in post content.
 *
 * @param string $content Raw post content.
 * @return int
 */
function prose_words( string $content ): int {
	return count_words( prose_text( parse_blocks( $content ) ) );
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
 * Whether Time to Read shows for a post.
 *
 * It shows for a prose kind and format, when the prose alone reads for at least
 * MIN_MINUTES at the block's speed and is at least MIN_PROSE_SHARE of the words
 * core counts, so the estimate core prints is mostly reading time.
 *
 * @param \WP_Post $post Post.
 * @param float    $rate Words per minute.
 * @return bool
 */
function shows_time_to_read( \WP_Post $post, float $rate ): bool {
	if ( ! is_prose_type( $post ) ) {
		return false;
	}
	$rate  = $rate > 0 ? $rate : DEFAULT_RATE;
	$prose = prose_words( $post->post_content );
	if ( $prose < MIN_MINUTES * $rate ) {
		return false;
	}
	$total = count_words( $post->post_content );
	return $total > 0 && $prose >= MIN_PROSE_SHARE * $total;
}

/**
 * The pages of a split post, set aside while Time to Read counts the whole post.
 *
 * @var array{pages: mixed, page: mixed}|null
 */
$GLOBALS['courtneyr_child_long_form_pages'] = null;

/**
 * Before Time to Read renders on a split post, hand core the whole post.
 *
 * The block counts `get_the_content()`, which on a post split with
 * `<!--nextpage-->` is the current page only. The editor counts the whole
 * post, so page 2 would print a shorter time than the editor shows.
 *
 * @param string|null          $pre   Short-circuit output.
 * @param array<string, mixed> $block Parsed block.
 * @return string|null
 */
function whole_post_for_split( $pre, array $block ) {
	if ( null !== $pre || 'core/post-time-to-read' !== ( $block['blockName'] ?? '' ) || ! is_active_theme() ) {
		return $pre;
	}
	global $multipage, $pages, $page;
	$post = get_post();
	if ( empty( $multipage ) || ! $post instanceof \WP_Post ) {
		return $pre;
	}
	$GLOBALS['courtneyr_child_long_form_pages'] = array(
		'pages' => $pages,
		'page'  => $page,
	);
	// phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- restored in time_to_read_output().
	$pages = array( implode( ' ', (array) $pages ) );
	// phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- restored in time_to_read_output().
	$page = 1;
	return $pre;
}
add_filter( 'pre_render_block', __NAMESPACE__ . '\\whole_post_for_split', 10, 2 );

/**
 * Put back the pages whole_post_for_split() set aside.
 *
 * @return void
 */
function restore_pages(): void {
	$saved = $GLOBALS['courtneyr_child_long_form_pages'];
	if ( ! is_array( $saved ) ) {
		return;
	}
	// phpcs:disable WordPress.WP.GlobalVariablesOverride.Prohibited -- restoring what whole_post_for_split() replaced.
	$GLOBALS['pages'] = $saved['pages'];
	$GLOBALS['page']  = $saved['page'];
	// phpcs:enable
	$GLOBALS['courtneyr_child_long_form_pages'] = null;
}

/**
 * Time to Read output: empty unless the post is mostly prose, and labelled for
 * screen readers, since "3–5 minutes" beside a date says nothing on its own.
 *
 * @param string    $content  Rendered block.
 * @param array     $block    Parsed block.
 * @param \WP_Block $instance Block instance.
 * @return string
 */
function time_to_read_output( $content, $block, $instance ) {
	restore_pages();
	if ( ! is_active_theme() || '' === (string) $content ) {
		return $content;
	}
	$post_id = (int) ( $instance->context['postId'] ?? 0 );
	$post    = $post_id ? get_post( $post_id ) : null;
	$rate    = (float) ( $block['attrs']['averageReadingSpeed'] ?? DEFAULT_RATE );
	if ( ! $post instanceof \WP_Post || ! shows_time_to_read( $post, $rate ) ) {
		return '';
	}
	$open = strpos( (string) $content, '>' );
	if ( false === $open ) {
		return $content;
	}
	$label = '<span class="screen-reader-text">' . esc_html__( 'Estimated reading time:', 'courtneyr-child' ) . ' </span>';
	return substr_replace( (string) $content, $label, $open + 1, 0 );
}
add_filter( 'render_block_core/post-time-to-read', __NAMESPACE__ . '\\time_to_read_output', 10, 3 );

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
		'bodyClass'     => 'cr-long-form',
		'proseKindIds'  => $ids,
		'kindRestBase'  => $tax && ! empty( $tax->show_in_rest ) ? ( $tax->rest_base ? $tax->rest_base : 'kind' ) : '',
		'proseBlocks'   => PROSE_BLOCKS,
		'nonProseTags'  => NON_PROSE_ELEMENTS,
		'minMinutes'    => MIN_MINUTES,
		'minProseShare' => MIN_PROSE_SHARE,
		'defaultRate'   => DEFAULT_RATE,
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
		array( 'wp-hooks', 'wp-compose', 'wp-element', 'wp-data', 'wp-block-editor', 'wp-block-serialization-default-parser', 'wp-wordcount', 'wp-i18n' ),
		COURTNEYR_CHILD_VERSION,
		array( 'in_footer' => true )
	);
	$json = wp_json_encode( editor_data(), JSON_HEX_TAG | JSON_HEX_AMP );
	wp_add_inline_script( HANDLE, 'window.courtneyrLongForm = ' . ( false === $json ? '{}' : $json ) . ';', 'before' );
	wp_set_script_translations( HANDLE, 'courtneyr-child' );
	wp_enqueue_script( HANDLE );
}
add_action( 'enqueue_block_editor_assets', __NAMESPACE__ . '\\enqueue_editor' );
