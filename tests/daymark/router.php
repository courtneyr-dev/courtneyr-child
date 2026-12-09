<?php
/**
 * Router for `php -S`: serve existing static files, run an existing PHP file
 * (wp-admin, wp-login.php) directly, and send everything else to WordPress's
 * front controller. CR_DM_SITE is the WordPress root.
 *
 * @package CourtneyrChild
 */

$cr_dm_root = rtrim( (string) getenv( 'CR_DM_SITE' ), '/' );
$cr_dm_path = (string) parse_url( (string) $_SERVER['REQUEST_URI'], PHP_URL_PATH );
if ( '/' !== $cr_dm_path && is_dir( $cr_dm_root . $cr_dm_path ) && is_file( $cr_dm_root . rtrim( $cr_dm_path, '/' ) . '/index.php' ) ) {
	$cr_dm_path = rtrim( $cr_dm_path, '/' ) . '/index.php';
}
$cr_dm_file = $cr_dm_root . $cr_dm_path;
if ( '/' !== $cr_dm_path && is_file( $cr_dm_file ) && ! str_ends_with( $cr_dm_path, '.php' ) ) {
	return false;
}
if ( ! str_ends_with( $cr_dm_path, '.php' ) || ! is_file( $cr_dm_file ) ) {
	$cr_dm_path = '/index.php';
	$cr_dm_file = $cr_dm_root . '/index.php';
}
$_SERVER['SCRIPT_NAME']     = $cr_dm_path;
$_SERVER['PHP_SELF']        = $cr_dm_path;
$_SERVER['SCRIPT_FILENAME'] = $cr_dm_file;
chdir( dirname( $cr_dm_file ) );
require $cr_dm_file;
