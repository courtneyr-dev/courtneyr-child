<?php
/**
 * Seed for the w9-dark sweep set (boot.mjs --seed w9-admin): content the Wave 9 admin screens need
 * before their dark-canvas notes and pagination render. Throws, failing the boot, when the plugins
 * don't see it the way the set expects.
 *
 * - Post Format Repair: one format mismatch and one template issue, so every note on the screen
 *   renders. The mismatch is a quote-format post that opens with a paragraph (PFBT's e2e recipe). The
 *   template issue is a quote post that opens with a quote block but still points at the plugin's
 *   quote template, which format templates (off by default) no longer use.
 * - nav-menus.php: one saved menu with one custom link, and menu support for the theme (an
 *   mu-plugin), so the screen opens with an item whose settings panel is white.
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

$cr_mismatch = wp_insert_post(
	array(
		'post_title'   => 'Sweep format mismatch',
		'post_status'  => 'publish',
		'post_content' => '<!-- wp:paragraph --><p>Not a quote.</p><!-- /wp:paragraph -->',
	),
	true
);
if ( is_wp_error( $cr_mismatch ) ) {
	throw new RuntimeException( $cr_mismatch->get_error_message() );
}
set_post_format( $cr_mismatch, 'quote' );

file_put_contents(
	WPMU_PLUGIN_DIR . '/cr-sweep-w9-menus.php',
	"<?php\n// w9-dark seed: classic menus, so nav-menus.php opens on a block theme.\nadd_action( 'after_setup_theme', static function () { add_theme_support( 'menus' ); }, 20 );\n"
);
$cr_menu = wp_create_nav_menu( 'Sweep menu' );
if ( is_wp_error( $cr_menu ) ) {
	throw new RuntimeException( $cr_menu->get_error_message() );
}
$cr_item = wp_update_nav_menu_item(
	$cr_menu,
	0,
	array(
		'menu-item-title'  => 'Sweep link',
		'menu-item-url'    => 'https://example.invalid/',
		'menu-item-type'   => 'custom',
		'menu-item-status' => 'publish',
	)
);
if ( is_wp_error( $cr_item ) || 1 !== count( (array) wp_get_nav_menu_items( $cr_menu ) ) ) {
	throw new RuntimeException( 'w9-admin seed: the saved menu item did not stick' );
}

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
if ( 1 !== $cr_posts['mismatch_count'] || 1 !== $cr_templates['issue_count'] ) {
	throw new RuntimeException( sprintf( 'w9-admin seed: expected 1 format mismatch and 1 template issue, got %d and %d', $cr_posts['mismatch_count'], $cr_templates['issue_count'] ) );
}
