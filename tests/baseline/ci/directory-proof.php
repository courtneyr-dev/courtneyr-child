<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }
if ( ! WP_Block_Type_Registry::get_instance()->is_registered( 'xfn/relationship-directory' ) ) {
	throw new RuntimeException( 'Missing directory block' );
}
foreach ( array(
	'people' => '<p><a href="https://example.org/alex" rel="friend">Alex</a> <a href="https://example.org/sam" rel="met">Sam</a></p>',
	'plugin-paint-fixture' => '<!-- wp:xfn/relationship-directory /-->',
) as $slug => $content ) {
	$id = wp_insert_post( array( 'post_title' => 'people' === $slug ? 'People' : 'Directory', 'post_name' => $slug, 'post_status' => 'publish', 'post_content' => $content ), true );
	if ( is_wp_error( $id ) ) { throw new RuntimeException( $id->get_error_message() ); }
}
global $wp_rewrite;
$wp_rewrite->init();
flush_rewrite_rules( false );
