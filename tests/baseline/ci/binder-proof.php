<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }
if ( ! class_exists( 'WPRM_Recipe_Manager' ) || ! taxonomy_exists( 'kind' ) ) { throw new RuntimeException( 'Missing plugin.' ); }
$recipe = wp_insert_post( array( 'post_type' => 'wprm_recipe', 'post_title' => 'Espresso Brownies', 'post_status' => 'publish' ), true );
if ( is_wp_error( $recipe ) ) { throw new RuntimeException( $recipe->get_error_message() ); }
$items = array();
foreach ( array( 'butter', 'cocoa', 'espresso powder', 'dark chocolate', 'sugar', 'eggs', 'vanilla', 'flour', 'salt' ) as $i => $name ) {
	$items[] = array( 'uid' => $i, 'amount' => '1', 'unit' => '', 'name' => $name, 'notes' => '', 'type' => 'ingredient' );
}
$steps = array();
foreach ( array(
	'Preheat oven.' => array(),
	'Line the pan.' => array(),
	'Melt butter.' => array( 0 ),
	'Stir in cocoa, espresso and chocolate.' => range( 0, 3 ),
	'Stir sugar into the chocolate mixture.' => range( 0, 4 ),
	'Beat in eggs and vanilla. Fold in flour and salt.' => range( 0, 8 ),
	'Bake and cool.' => range( 0, 8 ),
) as $text => $ids ) {
	$steps[] = array( 'uid' => count( $steps ), 'type' => 'instruction', 'text' => $text, 'name' => explode( ' ', $text, 2 )[0], 'ingredients' => $ids );
}
update_post_meta( $recipe, 'wprm_ingredients', array( array( 'name' => '', 'ingredients' => $items ) ) );
update_post_meta( $recipe, 'wprm_instructions', array( array( 'name' => '', 'instructions' => $steps ) ) );
update_option( 'permalink_structure', '/%year%/%monthnum%/%day%/%postname%/' );
$post_id = wp_insert_post( array( 'post_type' => 'post', 'post_title' => 'Espresso Brownies', 'post_name' => 'espresso-brownies', 'post_status' => 'publish', 'post_date' => '2026-08-15 12:00:00', 'post_content' => '[wprm-recipe id="' . $recipe . '"]' ), true );
if ( is_wp_error( $post_id ) ) { throw new RuntimeException( $post_id->get_error_message() ); }
wp_set_object_terms( $post_id, 'recipe', 'kind' );
update_post_meta( $recipe, 'wprm_parent_post_id', $post_id );
global $wp_rewrite;
$wp_rewrite->init();
flush_rewrite_rules( false );
