<?php
/**
 * wp-admin keeps core's light scheme: the theme's admin.css loads on the front end only, where it
 * styles the admin bar, and never on admin screens (audit ticket 06, contrast sweep).
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

$failures  = array();
$theme_dir = dirname( __DIR__, 2 );
$enqueue   = (string) file_get_contents( $theme_dir . '/inc/enqueue.php' );

function cr_admin_chrome_assert( bool $ok, string $message ): void {
	global $failures;
	echo ( $ok ? 'ok   ' : 'FAIL ' ) . $message . "\n";
	if ( ! $ok ) {
		$failures[] = $message;
	}
}

cr_admin_chrome_assert(
	! preg_match( '/add_action\(\s*[\'"]admin_enqueue_scripts[\'"]\s*,[^;]*enqueue_admin_styles/', $enqueue ),
	'admin.css is not enqueued on admin_enqueue_scripts'
);
cr_admin_chrome_assert(
	! preg_match( '/function\s+enqueue_admin_styles\s*\(/', $enqueue ),
	'the admin-screen enqueue function is gone, not just unhooked'
);
cr_admin_chrome_assert(
	(bool) preg_match( '/add_action\(\s*[\'"]wp_enqueue_scripts[\'"]\s*,[^;]*enqueue_admin_bar_styles_frontend/', $enqueue ),
	'the front end still styles the admin bar with admin.css'
);
cr_admin_chrome_assert(
	(bool) preg_match( '/function\s+enqueue_admin_bar_styles_frontend\(\)[^{]*\{\s*if\s*\(\s*!\s*is_admin_bar_showing\(\)\s*\)/', $enqueue ),
	'the front-end admin bar sheet still loads only when the admin bar shows'
);
// The editor canvas still follows the stored scheme: no-flash sets data-theme on the admin
// document and editor-canvas-theme.js mirrors it into the iframe.
cr_admin_chrome_assert(
	str_contains( $enqueue, "add_action( 'admin_head', __NAMESPACE__ . '\\\\print_no_flash_theme_script', 1 );" ),
	'the admin document still gets data-theme for the editor canvas'
);

if ( $failures ) {
	exit( 1 );
}
echo "all passed\n";
