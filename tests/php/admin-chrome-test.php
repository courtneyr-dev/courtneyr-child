<?php
/**
 * wp-admin dark mode contract (audit ticket 06, amended 2026-11-30). Dark mode covers core's admin
 * screens and the admin screens of the owner's plugins; on every other screen nothing of it loads.
 * There admin_dark_screen() is true, the body gets cr-admin-dark, admin-scheme.js resolves the
 * stored choice in <head> and admin-dark.css loads; elsewhere none of them happen. No script finds
 * plugin boxes at runtime. admin.css (the front end's admin-bar sheet) never loads in wp-admin.
 * tests/lint/admin-dark-pairs.mjs checks the sheet's rules; the sweep measures the result.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace {
	define( 'ABSPATH', __DIR__ . '/' );
	define( 'COURTNEYR_CHILD_DIR', dirname( __DIR__, 2 ) );
	define( 'COURTNEYR_CHILD_URI', 'https://example.test/wp-content/themes/courtneyr-child' );
	define( 'COURTNEYR_CHILD_VERSION', 'test' );

	// Just enough of WordPress to load inc/enqueue.php and run its admin functions.
	$GLOBALS['cr_hooks']    = array();
	$GLOBALS['cr_screen']   = null;
	$GLOBALS['cr_enqueued'] = array();
	$GLOBALS['cr_filter']   = null;
	function add_action( string $hook, $callback, int $priority = 10 ): void {
		$GLOBALS['cr_hooks'][] = array( $hook, $callback, $priority );
	}
	function add_filter( string $hook, $callback, int $priority = 10 ): void {
		$GLOBALS['cr_hooks'][] = array( $hook, $callback, $priority );
	}
	function apply_filters( string $hook, $value, ...$args ) {
		return $GLOBALS['cr_filter'] ? ( $GLOBALS['cr_filter'] )( $value, ...$args ) : $value;
	}
	function get_current_screen() {
		return $GLOBALS['cr_screen'];
	}
	function wp_enqueue_style( string $handle, string $src ): void {
		$GLOBALS['cr_enqueued'][] = $src;
	}
	function wp_enqueue_script( string $handle, string $src ): void {
		$GLOBALS['cr_enqueued'][] = $src;
	}
	function is_admin_bar_showing(): bool {
		return true;
	}

	// A WP_Screen stand-in: its base and whether it is the block editor.
	final class CR_Test_Screen {
		public function __construct( public string $base, private bool $editor = false ) {}
		public function is_block_editor(): bool {
			return $this->editor;
		}
	}
}

namespace CourtneyrChild\Tests\AdminChrome {
	use CR_Test_Screen;
	use function Courtneyr\Child\Enqueue\admin_dark_screen;
	use function Courtneyr\Child\Enqueue\admin_dark_body_class;
	use function Courtneyr\Child\Enqueue\enqueue_admin_dark_mode;
	use function Courtneyr\Child\Enqueue\print_admin_scheme_script;

	require dirname( __DIR__, 2 ) . '/inc/enqueue.php';

	$failures  = array();
	$theme_dir = dirname( __DIR__, 2 );
	$enqueue   = (string) file_get_contents( $theme_dir . '/inc/enqueue.php' );
	$package   = json_decode( (string) file_get_contents( $theme_dir . '/package.json' ), true );
	$sheet     = (string) file_get_contents( $theme_dir . '/assets/css/admin-dark.css' );

	function check( bool $ok, string $message ): void {
		global $failures;
		echo ( $ok ? 'ok   ' : 'FAIL ' ) . $message . "\n";
		require __DIR__ . '/count-check.php';
		if ( ! $ok ) {
			$failures[] = $message;
		}
	}

	// What an admin page gets on a screen: dark mode or not, the body class, the head script, the sheet.
	function on_screen( ?CR_Test_Screen $screen ): array {
		$GLOBALS['cr_screen']   = $screen;
		$GLOBALS['cr_enqueued'] = array();
		ob_start();
		print_admin_scheme_script();
		$head = (string) ob_get_clean();
		enqueue_admin_dark_mode();
		return array(
			'dark'   => admin_dark_screen(),
			'class'  => str_contains( admin_dark_body_class( 'wp-admin' ), 'cr-admin-dark' ),
			'script' => str_contains( $head, 'courtneyr-admin-scheme' ),
			'sheet'  => in_array( COURTNEYR_CHILD_URI . '/assets/css/admin-dark.css', $GLOBALS['cr_enqueued'], true ),
			'other'  => array_values( array_diff( $GLOBALS['cr_enqueued'], array( COURTNEYR_CHILD_URI . '/assets/css/admin-dark.css' ) ) ),
		);
	}
	$all_on  = static fn( array $r ): bool => $r['dark'] && $r['class'] && $r['script'] && $r['sheet'] && ! $r['other'];
	$all_off = static fn( array $r ): bool => ! $r['dark'] && ! $r['class'] && ! $r['script'] && ! $r['sheet'] && ! $r['other'];

	// Core screens and the owner's plugin screens get dark mode.
	foreach ( array( 'dashboard', 'edit', 'edit-tags', 'upload', 'edit-comments', 'plugins', 'users', 'profile', 'tools', 'site-health', 'options-general', 'options-permalink', 'themes', 'update-core' ) as $base ) {
		check( $all_on( on_screen( new CR_Test_Screen( $base ) ) ), "core screen {$base} gets the body class, the head script and admin-dark.css" );
	}
	foreach ( array( 'toplevel_page_outpost', 'outpost_page_outpost-settings', 'settings_page_xfn-link-extension', 'tools_page_pfbt-repair-tool', 'settings_page_pfbt-settings', 'toplevel_page_post-kinds-for-indieweb-in-block-themes', 'post-kinds-for-indieweb-in-block-themes_page_post-kinds-indieweb-import', 'settings_page_rss-chat-routing', 'tools_page_social-webmention-importer' ) as $base ) {
		check( $all_on( on_screen( new CR_Test_Screen( $base ) ) ), "the owner's plugin screen {$base} gets dark mode" );
	}

	// Third-party plugin screens, the editors and an unknown screen get nothing.
	foreach ( array( 'toplevel_page_complianz', 'toplevel_page_wpseo_dashboard', 'toplevel_page_accessibility_checker', 'toplevel_page_ws-form', 'settings_page_perfmatters', 'tools_page_webmention-tools', 'toplevel_page_outpost-fork', 'post', 'site-editor', 'customize' ) as $base ) {
		$editor = 'post' === $base;
		check( $all_off( on_screen( new CR_Test_Screen( $base, $editor ) ) ), "{$base} gets no dark mode: no body class, no head script, no stylesheet" );
	}
	check( $all_off( on_screen( new CR_Test_Screen( 'edit', true ) ) ), 'a block editor screen gets no dark mode even on a core base' );
	check( $all_off( on_screen( null ) ), 'no screen (a request outside wp-admin) gets no dark mode' );

	// The filter can add or remove a screen.
	$GLOBALS['cr_filter'] = static fn( bool $ok, $screen ): bool => 'toplevel_page_complianz' === $screen->base ? true : $ok;
	check( $all_on( on_screen( new CR_Test_Screen( 'toplevel_page_complianz' ) ) ), 'courtneyr_child_admin_dark_screen can add a screen' );
	$GLOBALS['cr_filter'] = null;

	// Hooks: the head script after no-flash, the sheet on admin_enqueue_scripts, the body class.
	$hooked = static fn( string $hook, string $fn, ?int $priority = null ): bool => (bool) array_filter( $GLOBALS['cr_hooks'], static fn( array $h ): bool => $h[0] === $hook && $h[1] === 'Courtneyr\\Child\\Enqueue\\' . $fn && ( null === $priority || $h[2] === $priority ) );
	check( $hooked( 'admin_head', 'print_no_flash_theme_script', 1 ) && $hooked( 'admin_head', 'print_admin_scheme_script', 2 ), 'admin_head prints no-flash at priority 1 and the scheme resolver at 2' );
	check( $hooked( 'admin_enqueue_scripts', 'enqueue_admin_dark_mode' ) && $hooked( 'admin_body_class', 'admin_dark_body_class' ), 'the sheet loads on admin_enqueue_scripts and the body class comes from admin_body_class' );

	// No runtime surface detection, and the front end's admin-bar sheet stays out of wp-admin.
	check( ! file_exists( $theme_dir . '/assets/js/admin-surfaces.js' ) && ! str_contains( $enqueue, 'admin-surfaces' ), 'no script looks for plugin boxes at runtime (admin-surfaces.js is gone)' );
	check( ! preg_match( '/function\s+enqueue_admin_styles\s*\(/', $enqueue ) && $hooked( 'wp_enqueue_scripts', 'enqueue_admin_bar_styles_frontend' ), 'admin.css loads on the front end only, for the admin bar' );

	// Every rule in the sheet waits for the dark scheme on an allowlisted screen.
	preg_match_all( '/([^{}]+)\{/', (string) preg_replace( '#/\*.*?\*/#s', '', $sheet ), $heads );
	$outside = array();
	$heads[1] = array_values( array_filter( $heads[1], static fn( string $h ): bool => ! str_starts_with( trim( $h ), '@' ) ) );
	foreach ( $heads[1] as $head ) {
		foreach ( preg_split( '/,\s*\n/', trim( $head ) ) as $sel ) {
			if ( ! str_starts_with( trim( $sel ), ':root[data-cr-admin-scheme="dark"] body.cr-admin-dark' ) ) {
				$outside[] = trim( $sel );
			}
		}
	}
	check( count( $heads[1] ) > 10 && ! $outside, 'every rule in admin-dark.css starts with :root[data-cr-admin-scheme="dark"] body.cr-admin-dark (' . count( $heads[1] ) . ' rules)' . ( $outside ? ': ' . $outside[0] : '' ) );
	check( ! preg_match( '/--wp-[\w-]+\s*:/', $sheet ), 'admin-dark.css sets no --wp-* token' );
	check( 1 === preg_match_all( '/@media\s*\(forced-colors:\s*none\)\s*\{/', $sheet ) && ! preg_match( '/@media/', (string) preg_replace( '/@media\s*\(forced-colors:\s*none\)/', '', $sheet ) ), 'admin-dark.css applies only outside forced colors, in one @media (forced-colors: none) block' );
	check(
		isset( $package['scripts']['lint:admin-dark'] ) && str_contains( (string) ( $package['scripts']['lint'] ?? '' ), 'lint:admin-dark' ),
		'npm run lint runs the admin-dark lint'
	);

	if ( $failures ) {
		exit( 1 );
	}
	echo "all passed\n";
}
