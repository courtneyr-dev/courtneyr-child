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
 * Load the SWI paint for an imported LinkedIn comment, which gets the badge.
 *
 * @param mixed $classes Comment classes.
 * @return mixed
 */
function linkedin_comment_class( $classes ) {
	if ( is_array( $classes ) && in_array( 'swi-provider-linkedin', $classes, true ) ) {
		enqueue_sheet( SWI_HANDLE, SWI_FILE );
	}
	return $classes;
}
add_filter( 'comment_class', __NAMESPACE__ . '\\linkedin_comment_class', 20 );

/**
 * Load the SWI paint when a comment's text carries the visible source label.
 *
 * SWI appends the label at comment_text priority 20, only for curated
 * imports. A verified webmention gets screen-reader text instead, so an X-only
 * webmention loads nothing.
 *
 * @param mixed $text Comment text.
 * @return mixed
 */
function source_label_comment_text( $text ) {
	if ( ! is_string( $text ) || ! str_contains( $text, 'swi-source-label' ) ) {
		return $text;
	}
	$tags = new \WP_HTML_Tag_Processor( $text );
	while ( $tags->next_tag( array( 'class_name' => 'swi-source-label' ) ) ) {
		if ( 'P' === $tags->get_tag() ) {
			enqueue_sheet( SWI_HANDLE, SWI_FILE );
			break;
		}
	}
	return $text;
}
add_filter( 'comment_text', __NAMESPACE__ . '\\source_label_comment_text', 30 );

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
