<?php
/**
 * Seed for the w9-dark sweep set (boot.mjs --seed w9-admin): content the Wave 9 admin screens need
 * before their dark-canvas notes and pagination render. Throws, failing the boot, when the plugins
 * don't see it the way the set expects.
 *
 * - Post Format Repair: one template-only repair. A quote post that opens with a quote block (no
 *   format mismatch) still points at the plugin's quote template, which format templates (off by
 *   default) no longer use.
 * - RSS Chat routing preview: 141 posts, so the preview has 8 pages and page 1 shows an ellipsis.
 */

$cr_quote = wp_insert_post(
	array(
		'post_title'   => 'Sweep template-only repair',
		'post_status'  => 'publish',
		'post_content' => '<!-- wp:quote --><blockquote class="wp-block-quote"><!-- wp:paragraph --><p>Quoted.</p><!-- /wp:paragraph --></blockquote><!-- /wp:quote -->',
	),
	true
);
if ( is_wp_error( $cr_quote ) ) {
	throw new RuntimeException( $cr_quote->get_error_message() );
}
set_post_format( $cr_quote, 'quote' );
update_post_meta( $cr_quote, '_wp_page_template', 'post-formats-for-block-themes//single-format-quote' );

for ( $cr_i = 1; $cr_i <= 141; $cr_i++ ) {
	$cr_id = wp_insert_post(
		array(
			'post_title'   => "Sweep post $cr_i",
			'post_status'  => 'publish',
			'post_content' => '<!-- wp:paragraph --><p>Body.</p><!-- /wp:paragraph -->',
		),
		true
	);
	if ( is_wp_error( $cr_id ) ) {
		throw new RuntimeException( $cr_id->get_error_message() );
	}
}

$cr_scan = static function ( $method ) {
	$m = new ReflectionMethod( 'PFBT_Repair_Tool', $method );
	$m->setAccessible( true );
	return $m->invoke( null );
};
$cr_posts     = $cr_scan( 'scan_posts' );
$cr_templates = $cr_scan( 'scan_templates' );
if ( 0 !== $cr_posts['mismatch_count'] || 1 !== $cr_templates['issue_count'] ) {
	throw new RuntimeException( sprintf( 'w9-admin seed: expected 0 format mismatches and 1 template issue, got %d and %d', $cr_posts['mismatch_count'], $cr_templates['issue_count'] ) );
}
