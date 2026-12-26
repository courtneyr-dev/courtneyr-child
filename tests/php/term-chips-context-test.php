<?php
/**
 * `CR_WP_SITE=<root> CR_WP_URL=<url> php tests/php/term-chips-context-test.php`:
 * courtneyr/term-chips lists the terms of the post in its block context, not
 * those of the global post, and leaves later blocks' context alone.
 *
 * CR_WP_SITE is a WordPress root running this theme as `courtneyr-child`.
 * Everything the test writes is rolled back. Exits 2 without a site.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

$site = (string) getenv( 'CR_WP_SITE' );
$url  = (string) getenv( 'CR_WP_URL' );
if ( '' === $site || '' === $url || ! is_file( $site . '/wp-load.php' ) ) {
	echo "SKIP set CR_WP_SITE to a WordPress root running this theme and CR_WP_URL to its URL\n";
	exit( 2 );
}

$_SERVER['HTTP_HOST']   = (string) parse_url( $url, PHP_URL_HOST );
$_SERVER['REQUEST_URI'] = (string) ( parse_url( $url, PHP_URL_PATH ) ?: '/' );
$_SERVER['SERVER_NAME'] = $_SERVER['HTTP_HOST'];
define( 'WP_USE_THEMES', false );
require $site . '/wp-load.php';

$failures = 0;

/** Print one result and count failures. */
function check( bool $ok, string $message ): void {
	global $failures;
	echo ( $ok ? 'ok   ' : 'FAIL ' ), $message, "\n";
	require __DIR__ . '/count-check.php';
	$failures += $ok ? 0 : 1;
}

$GLOBALS['wpdb']->query( 'START TRANSACTION' );
register_shutdown_function( static fn() => $GLOBALS['wpdb']->query( 'ROLLBACK' ) );
wp_set_current_user( 1 );

$ids = array();
foreach ( array( 'Chipcontext', 'Chipglobal' ) as $name ) {
	$term         = wp_insert_term( $name, 'category' );
	$ids[ $name ] = (int) wp_insert_post(
		array(
			'post_status'   => 'publish',
			'post_title'    => $name,
			'post_content'  => 'x',
			'post_category' => array( (int) $term['term_id'] ),
		)
	);
}

$GLOBALS['post'] = get_post( $ids['Chipglobal'] );
$chips           = array(
	'blockName'    => 'courtneyr/term-chips',
	'attrs'        => array(),
	'innerBlocks'  => array(),
	'innerHTML'    => '',
	'innerContent' => array(),
);
$html            = ( new WP_Block(
	$chips,
	array(
		'postId'   => $ids['Chipcontext'],
		'postType' => 'post',
	)
) )->render();
check( str_contains( $html, 'Chipcontext' ), 'the chips list the context post\'s category' );
check( ! str_contains( $html, 'Chipglobal' ), 'the chips leave out the global post\'s category' );

$after = render_block( array_merge( $chips, array( 'blockName' => 'core/post-terms', 'attrs' => array( 'term' => 'category' ) ) ) );
check( str_contains( $after, 'Chipglobal' ) && ! str_contains( $after, 'Chipcontext' ), 'a later block still gets the global post' );

exit( $failures ? 1 : 0 );
