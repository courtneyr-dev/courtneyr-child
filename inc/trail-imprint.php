<?php
/**
 * Render adapter for the Trail Imprint post colophon block.
 *
 * Wraps the collapsible summary label so the theme can present the yellow
 * Disclosure badge while keeping the editor's static save() markup valid.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\TrailImprint;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Wraps the collapsible colophon summary label in `.pcb-summary-label`.
 *
 * Normalizes the default "Show details" fallback to "Disclosure" so posts
 * saved before `labels.summary` was updated match the site badge immediately.
 *
 * @param string $block_content Rendered block HTML.
 * @return string Updated block HTML.
 */
function wrap_collapsible_summary_label( string $block_content ): string {
	if ( false === strpos( $block_content, 'pcb--collapsible' )
		|| false === strpos( $block_content, '<summary' )
		|| false !== strpos( $block_content, 'pcb-summary-label' )
	) {
		return $block_content;
	}

	$summary_open = strpos( $block_content, '<summary' );
	if ( false === $summary_open ) {
		return $block_content;
	}

	$summary_gt = strpos( $block_content, '>', $summary_open );
	if ( false === $summary_gt ) {
		return $block_content;
	}

	$summary_close = strpos( $block_content, '</summary>', $summary_gt + 1 );
	if ( false === $summary_close ) {
		return $block_content;
	}

	$inner     = substr( $block_content, $summary_gt + 1, $summary_close - $summary_gt - 1 );
	$hint_pos  = strpos( $inner, '<span class="pcb-summary-hint"' );
	$label_raw = false === $hint_pos ? trim( $inner ) : trim( substr( $inner, 0, $hint_pos ) );
	$hint_html = false === $hint_pos ? '' : substr( $inner, $hint_pos );

	if ( '' === $label_raw || 0 === strcasecmp( $label_raw, 'Show details' ) ) {
		$label_html = esc_html__( 'Disclosure', 'courtneyr-child' );
	} else {
		$label_html = $label_raw;
	}

	$replacement = '<span class="pcb-summary-label">' . $label_html . '</span>' . $hint_html;

	return substr( $block_content, 0, $summary_gt + 1 ) . $replacement . substr( $block_content, $summary_close );
}
add_filter( 'render_block_post-colophon-block/colophon', __NAMESPACE__ . '\\wrap_collapsible_summary_label' );
