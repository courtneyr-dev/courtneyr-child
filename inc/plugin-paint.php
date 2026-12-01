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
 * Load the SWI paint (source label size, LinkedIn badge) when an imported comment renders.
 *
 * @param mixed $classes Comment classes.
 * @return mixed
 */
function linkedin_comment_class( $classes ) {
	if ( ! is_array( $classes ) ) {
		return $classes;
	}
	foreach ( $classes as $class ) {
		if ( is_string( $class ) && str_starts_with( $class, 'swi-provider-' ) ) {
			enqueue_sheet( SWI_HANDLE, SWI_FILE );
			break;
		}
	}
	return $classes;
}
add_filter( 'comment_class', __NAMESPACE__ . '\\linkedin_comment_class', 20 );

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
