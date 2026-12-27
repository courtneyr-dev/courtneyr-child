<?php
/**
 * About and résumé page templates.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\Profile;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const ABOUT_PAGE = 'about-courtney-robertson';

/**
 * Apply cut-paper lettering to the page title.
 *
 * @param string               $html  Rendered post title.
 * @param array<string, mixed> $block Parsed block.
 */
function cutout_title( string $html, array $block ): string {
	$classes = explode( ' ', (string) ( $block['attrs']['className'] ?? '' ) );
	if ( ! in_array( 'cr-profile__title', $classes, true ) || is_admin() || wp_is_serving_rest_request() || ! is_page( ABOUT_PAGE ) ) {
		return $html;
	}
	return \Courtneyr\Child\Archives\cutout_heading( $html );
}
add_filter( 'render_block_core/post-title', __NAMESPACE__ . '\\cutout_title', 10, 2 );

/** Load the two page layouts and their editor styles. */
function enqueue_styles(): void {
	$cutout = is_admin() || is_page( ABOUT_PAGE );
	if ( ! $cutout && ! is_page( 'courtney-robertson-resume' ) ) {
		return;
	}
	if ( $cutout ) {
		wp_enqueue_style(
			'courtneyr-cutout',
			COURTNEYR_CHILD_URI . '/assets/css/cr-cutout.css',
			array(),
			COURTNEYR_CHILD_VERSION
		);
	}
	wp_enqueue_style(
		'courtneyr-profile',
		COURTNEYR_CHILD_URI . '/assets/css/cr-profile.css',
		$cutout ? array( 'courtneyr-cutout' ) : array(),
		COURTNEYR_CHILD_VERSION
	);
}
add_action( 'enqueue_block_assets', __NAMESPACE__ . '\\enqueue_styles' );
