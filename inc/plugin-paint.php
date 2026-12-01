<?php
/**
 * Site paint for plugin markup the plugins leave theme-neutral.
 *
 * Link Extension for XFN and Social Webmention Importer style only their own
 * structure. The courtneyr.dev look for the relationship directory, the XFN
 * link tooltip, the imported-comment source label and the LinkedIn comment badge lives here, and each sheet loads
 * only on a request that renders its markup.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\PluginPaint;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const XFN_LINKS_HANDLE = 'courtneyr-xfn-links';
const XFN_LINKS_FILE   = 'cr-xfn-links.css';
const XFN_PAIRS_HANDLE = 'courtneyr-xfn-pairs';
const XFN_PAIRS_FILE   = 'cr-xfn-pairs.css';
const SWI_HANDLE       = 'courtneyr-swi-linkedin';
const SWI_FILE         = 'cr-swi-linkedin.css';

/**
 * Enqueue one of this file's sheets.
 *
 * @param string $handle Style handle.
 * @param string $file   File name under assets/css.
 */
function enqueue_sheet( string $handle, string $file ): void {
	wp_enqueue_style( $handle, COURTNEYR_CHILD_URI . '/assets/css/' . $file, array(), COURTNEYR_CHILD_VERSION );
}

/**
 * Attach the directory paint to the XFN relationship directory block, and the generated
 * background pairs (tools/xfn-background-pairs.mjs) to the directory, blogroll and badge.
 */
function register_block_styles(): void {
	$registry = \WP_Block_Type_Registry::get_instance();
	foreach ( array( 'xfn/relationship-directory', 'xfn/blogroll', 'xfn/relationship-badge' ) as $block_name ) {
		if ( $registry->is_registered( $block_name ) ) {
			wp_enqueue_block_style(
				$block_name,
				array(
					'handle' => XFN_PAIRS_HANDLE,
					'src'    => COURTNEYR_CHILD_URI . '/assets/css/' . XFN_PAIRS_FILE,
					'deps'   => array(),
					'ver'    => COURTNEYR_CHILD_VERSION,
				)
			);
		}
	}
	if ( ! $registry->is_registered( 'xfn/relationship-directory' ) ) {
		return;
	}
	wp_enqueue_block_style(
		'xfn/relationship-directory',
		array(
			'handle' => XFN_LINKS_HANDLE,
			'src'    => COURTNEYR_CHILD_URI . '/assets/css/' . XFN_LINKS_FILE,
			'deps'   => array(),
			'ver'    => COURTNEYR_CHILD_VERSION,
		)
	);
}
add_action( 'init', __NAMESPACE__ . '\\register_block_styles', 20 );

/**
 * Load the tooltip paint when the plugin added a tooltip to this page.
 *
 * The plugin enqueues `xfn-tooltip` while the block template renders, which a
 * block theme does before `wp_enqueue_scripts`.
 */
function enqueue_tooltip_paint(): void {
	if ( wp_style_is( 'xfn-tooltip', 'enqueued' ) ) {
		enqueue_sheet( XFN_LINKS_HANDLE, XFN_LINKS_FILE );
	}
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_tooltip_paint', 20 );

/**
 * Comment IDs comment_class has seen, and IDs whose text carries a visible source label.
 *
 * @param string   $list 'classed' or 'labelled'.
 * @param int|null $id   Comment ID to add.
 * @return int[]
 */
function swi_seen( string $list, ?int $id = null ): array {
	static $seen = array(
		'classed'  => array(),
		'labelled' => array(),
	);
	if ( null !== $id ) {
		$seen[ $list ][ $id ] = $id;
	}
	return $seen[ $list ];
}

/**
 * Load the SWI paint for a LinkedIn comment (the badge) or a comment whose text carries a
 * visible source label. Block themes render a comment's text before its classes, so the label
 * is noted there and the sheet is enqueued here, where it prints for the badge alone too.
 *
 * @param mixed $classes    Comment classes.
 * @param mixed $css_class  Extra classes (unused).
 * @param mixed $comment_id Comment ID.
 * @return mixed
 */
function linkedin_comment_class( $classes, $css_class = '', $comment_id = 0 ) {
	unset( $css_class );
	$id = (int) $comment_id;
	if ( $id > 0 ) {
		swi_seen( 'classed', $id );
	}
	if ( ( is_array( $classes ) && in_array( 'swi-provider-linkedin', $classes, true ) ) || isset( swi_seen( 'labelled' )[ $id ] ) ) {
		enqueue_sheet( SWI_HANDLE, SWI_FILE );
	}
	return $classes;
}
add_filter( 'comment_class', __NAMESPACE__ . '\\linkedin_comment_class', 20, 3 );

/**
 * Note a comment whose text carries SWI's visible source label. SWI appends it at comment_text
 * priority 20 for curated imports only; a verified webmention gets screen-reader text, so an
 * X-only webmention loads nothing. Enqueue here only when this comment's classes already ran
 * (classic comment walkers) or the comment has no ID.
 *
 * @param mixed $text    Comment text.
 * @param mixed $comment Comment object.
 * @return mixed
 */
function source_label_comment_text( $text, $comment = null ) {
	if ( ! is_string( $text ) || ! str_contains( $text, 'swi-source-label' ) ) {
		return $text;
	}
	$tags = new \WP_HTML_Tag_Processor( $text );
	while ( $tags->next_tag( array( 'class_name' => 'swi-source-label' ) ) ) {
		if ( 'P' === $tags->get_tag() ) {
			$id = is_object( $comment ) && isset( $comment->comment_ID ) ? (int) $comment->comment_ID : 0;
			if ( $id > 0 && ! isset( swi_seen( 'classed' )[ $id ] ) ) {
				swi_seen( 'labelled', $id );
			} else {
				enqueue_sheet( SWI_HANDLE, SWI_FILE );
			}
			break;
		}
	}
	return $text;
}
add_filter( 'comment_text', __NAMESPACE__ . '\\source_label_comment_text', 30, 2 );

/**
 * Keep these conditional sheets out of shared used CSS.
 *
 * @param mixed $exclusions Existing exclusions.
 * @return string[]
 */
function rucss_exclusions( $exclusions ): array {
	$exclusions   = is_array( $exclusions ) ? $exclusions : array();
	$exclusions[] = XFN_LINKS_FILE;
	$exclusions[] = XFN_PAIRS_FILE;
	$exclusions[] = SWI_FILE;
	return array_values( array_unique( $exclusions ) );
}
add_filter( 'perfmatters_rucss_excluded_stylesheets', __NAMESPACE__ . '\\rucss_exclusions', 20 );
