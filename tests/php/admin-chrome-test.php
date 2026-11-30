<?php
/**
 * wp-admin dark mode contract (audit ticket 06, amended 2026-11-29). Light mode is core's admin:
 * admin.css (the front end's admin-bar sheet) never loads in wp-admin. Dark mode comes from
 * admin-dark.css, scoped to data-cr-admin-scheme="dark", which admin-scheme.js sets in <head>
 * from the stored choice, and admin-surfaces.js keeps plugin-painted light boxes in light ink.
 * The editors' chrome stays core's light scheme. tests/lint/admin-dark-pairs.mjs checks the
 * sheet's ink rules; the sweep measures the result.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

$failures  = array();
$theme_dir = dirname( __DIR__, 2 );
$enqueue   = (string) file_get_contents( $theme_dir . '/inc/enqueue.php' );
$package   = json_decode( (string) file_get_contents( $theme_dir . '/package.json' ), true );
$sheet     = (string) file_get_contents( $theme_dir . '/assets/css/admin-dark.css' );
$scheme    = (string) file_get_contents( $theme_dir . '/assets/js/admin-scheme.js' );
$surfaces  = (string) file_get_contents( $theme_dir . '/assets/js/admin-surfaces.js' );

function cr_admin_chrome_assert( bool $ok, string $message ): void {
	global $failures;
	echo ( $ok ? 'ok   ' : 'FAIL ' ) . $message . "\n";
	if ( ! $ok ) {
		$failures[] = $message;
	}
}

// The body of a named function in inc/enqueue.php, or '' when it is missing.
function cr_admin_chrome_body( string $source, string $name ): string {
	if ( ! preg_match( '/function\s+' . preg_quote( $name, '/' ) . '\s*\([^)]*\)[^{]*\{/', $source, $m, PREG_OFFSET_CAPTURE ) ) {
		return '';
	}
	$start = $m[0][1] + strlen( $m[0][0] );
	$depth = 1;
	$len   = strlen( $source );
	for ( $i = $start; $i < $len && $depth; $i++ ) {
		$depth += ( '{' === $source[ $i ] ) - ( '}' === $source[ $i ] );
	}
	return substr( $source, $start, $i - $start );
}

// Light mode: the front end's admin-bar sheet stays out of wp-admin.
cr_admin_chrome_assert(
	! preg_match( '/function\s+enqueue_admin_styles\s*\(/', $enqueue ) && ! preg_match( '/admin_enqueue_scripts[^;]*\n?[^;]*admin\.css/', $enqueue ),
	'admin.css (the admin-bar sheet) is not enqueued in wp-admin'
);
cr_admin_chrome_assert(
	(bool) preg_match( '/function\s+enqueue_admin_bar_styles_frontend\(\)[^{]*\{\s*if\s*\(\s*!\s*is_admin_bar_showing\(\)\s*\)/', $enqueue )
		&& (bool) preg_match( '/add_action\(\s*[\'"]wp_enqueue_scripts[\'"]\s*,[^;]*enqueue_admin_bar_styles_frontend/', $enqueue ),
	'the front end still styles the admin bar with admin.css, only when the bar shows'
);

// The scheme is resolved before first paint, after no-flash has set data-theme.
cr_admin_chrome_assert(
	str_contains( $enqueue, "add_action( 'admin_head', __NAMESPACE__ . '\\\\print_no_flash_theme_script', 1 );" )
		&& str_contains( $enqueue, "add_action( 'admin_head', __NAMESPACE__ . '\\\\print_admin_scheme_script', 2 );" ),
	'admin_head prints no-flash at priority 1 and the scheme resolver at 2'
);
cr_admin_chrome_assert(
	str_contains( cr_admin_chrome_body( $enqueue, 'print_admin_scheme_script' ), "'/assets/js/admin-scheme.js'" ),
	'print_admin_scheme_script inlines assets/js/admin-scheme.js'
);
cr_admin_chrome_assert(
	str_contains( $scheme, "getAttribute( 'data-theme' )" ) && str_contains( $scheme, '(prefers-color-scheme: dark)' ) && str_contains( $scheme, "'data-cr-admin-scheme'" ) && str_contains( $scheme, "theme !== 'light'" ),
	'admin-scheme.js maps a stored dark, or system with an OS in dark, to data-cr-admin-scheme="dark"'
);

// Dark mode loads on admin screens, not in the editors.
$dark = cr_admin_chrome_body( $enqueue, 'enqueue_admin_dark_mode' );
cr_admin_chrome_assert(
	(bool) preg_match( '/add_action\(\s*[\'"]admin_enqueue_scripts[\'"]\s*,\s*__NAMESPACE__\s*\.\s*[\'"]\\\\\\\\enqueue_admin_dark_mode[\'"]/', $enqueue ),
	'enqueue_admin_dark_mode runs on admin_enqueue_scripts'
);
cr_admin_chrome_assert(
	str_contains( $dark, "'/assets/css/admin-dark.css'" ) && str_contains( $dark, "'/assets/js/admin-surfaces.js'" ),
	'it loads admin-dark.css and the surface guard admin-surfaces.js'
);
cr_admin_chrome_assert(
	(bool) preg_match( '/is_block_editor\(\)[^;]*site-editor[^;]*\)\s*\)\s*\{\s*return;/s', $dark ),
	'it returns before enqueueing on block editor and Site Editor screens'
);

// Split a selector list on the commas outside :is() and :not().
function cr_admin_chrome_selectors( string $list ): array {
	$out   = array();
	$cur   = '';
	$depth = 0;
	foreach ( str_split( $list ) as $ch ) {
		$depth += ( '(' === $ch ) - ( ')' === $ch );
		if ( ',' === $ch && 0 === $depth ) {
			$out[] = trim( $cur );
			$cur   = '';
			continue;
		}
		$cur .= $ch;
	}
	$out[] = trim( $cur );
	return $out;
}

// Every rule in the sheet waits for the dark scheme; the lint covers the ink rules in detail.
preg_match_all( '/(?:^|\})\s*([^{}@]+)\{/', (string) preg_replace( '#/\*.*?\*/#s', '', $sheet ), $heads );
$unscoped = array_filter(
	array_map( 'trim', $heads[1] ),
	static fn( string $head ): bool => (bool) array_filter(
		cr_admin_chrome_selectors( $head ),
		static fn( string $sel ): bool => ! str_starts_with( $sel, ':root[data-cr-admin-scheme="dark"]' ) && ! str_starts_with( $sel, ':where(:root[data-cr-admin-scheme="dark"]' )
	)
);
cr_admin_chrome_assert( count( $heads[1] ) > 20 && ! $unscoped, 'every rule in admin-dark.css is scoped to :root[data-cr-admin-scheme="dark"] (' . count( $heads[1] ) . ' rules)' );

// Plugin content stays core's light admin until the guard has marked what plugins painted.
$painting = array();
preg_match_all( '/([^{}]+)\{([^{}]*)\}/', (string) preg_replace( '#/\*.*?\*/#s', '', $sheet ), $blocks, PREG_SET_ORDER );
foreach ( $blocks as $block ) {
	foreach ( cr_admin_chrome_selectors( trim( $block[1] ) ) as $sel ) {
		$content = ! preg_match( '/^:root\[data-cr-admin-scheme="dark"\] (?::is\()?(?:\.folded )?#(adminmenu|adminmenuback|adminmenuwrap|wpadminbar|collapse-button)\b/', $sel );
		$tokens  = ':root[data-cr-admin-scheme="dark"]' === $sel && ! preg_match( '/(^|;)\s*(?!--)[a-z-]+\s*:/', $block[2] );
		if ( $content && ! $tokens && ! str_contains( $sel, '[data-cr-admin-canvas="ready"]' ) ) {
			$painting[] = $sel;
		}
	}
}
cr_admin_chrome_assert( ! $painting, 'every admin-dark.css rule outside the admin menu and toolbar waits for data-cr-admin-canvas="ready"' . ( $painting ? ': ' . $painting[0] : '' ) );
cr_admin_chrome_assert(
	str_contains( $surfaces, "setAttribute( 'data-cr-admin-canvas', 'ready' )" ) && str_contains( $surfaces, "removeAttribute( 'data-cr-admin-canvas' )" ),
	'admin-surfaces.js sets the canvas gate in dark mode and removes it in light'
);

// The surface guard marks plugin surfaces only in dark mode and undoes its marks otherwise.
cr_admin_chrome_assert(
	str_contains( $surfaces, "getAttribute( 'data-cr-admin-scheme' ) === 'dark'" ) && str_contains( $surfaces, 'clear()' ) && str_contains( $surfaces, "setAttribute( 'data-cr-surface', want )" ) && str_contains( $surfaces, "? 'light' : 'fill'" ) && str_contains( $surfaces, 'MutationObserver' ),
	'admin-surfaces.js marks plugin-painted surfaces (light or fill) in dark mode only, follows DOM changes and clears its marks in light'
);
cr_admin_chrome_assert(
	isset( $package['scripts']['lint:admin-dark'] ) && str_contains( (string) ( $package['scripts']['lint'] ?? '' ), 'lint:admin-dark' ),
	'npm run lint runs the admin-dark ink lint'
);

if ( $failures ) {
	exit( 1 );
}
echo "all passed\n";
