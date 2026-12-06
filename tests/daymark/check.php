<?php
/**
 * `wp eval-file tests/daymark/check.php`: the Daymark Marks checks.
 *
 * Fetches the seeded site over HTTP as an anonymous visitor (and as the
 * administrator for the Daymark app and Settings > Reading), parses each page
 * with php-mf2, and prints one line per check: "ok - ..." or "FAIL - ...".
 * Exits 1 when any check fails.
 *
 * CR_DM_PHASE=active runs with Daymark 0.23.0 active: the presentation and
 * Post Kinds semantics matrix on single Marks (with the media, Bridgy Fed
 * and Check In location properties only Daymark's wrapper prints), the
 * Stream switch on the Stream page, the homepage Stream lane and kind
 * archives, core visibility, the app shell, and the setting itself.
 * CR_DM_PHASE=inactive runs after Daymark is deactivated and compares
 * against what the active phase saved. CR_DM_PHASE=outpost runs last, with
 * Daymark and Outpost active: it creates a Mark with a copy both plugins
 * recorded and an Outpost-only copy, and a password-protected one, and checks
 * each copy shows once under each of Outpost's receipt renderers.
 *
 * Env: CR_DM_PHASE, CR_DM_FIXTURE_JSON (seed output), CR_DM_OUT_DIR (pages
 * saved for the inactive phase and as evidence), CR_DM_HTTP_LOG, MF2_AUTOLOAD.
 *
 * @package CourtneyrChild
 */

require_once (string) getenv( 'MF2_AUTOLOAD' );

$GLOBALS['cr_dm'] = array(
	'phase'    => (string) getenv( 'CR_DM_PHASE' ),
	'fixtures' => json_decode( (string) file_get_contents( (string) getenv( 'CR_DM_FIXTURE_JSON' ) ), true ), // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	'out'      => rtrim( (string) getenv( 'CR_DM_OUT_DIR' ), '/' ),
	'failed'   => 0,
	'passed'   => 0,
);
$cr_dm = $GLOBALS['cr_dm'];
if ( ! is_array( $cr_dm['fixtures'] ) || ! in_array( $cr_dm['phase'], array( 'active', 'inactive', 'outpost' ), true ) || '' === $cr_dm['out'] ) {
	fwrite( STDERR, "check: set CR_DM_PHASE, CR_DM_FIXTURE_JSON and CR_DM_OUT_DIR\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite
	exit( 1 );
}
const CR_DM_THEME_OPTION = 'courtneyr_child_daymark_marks';
const CR_DM_PKIW_OPTION  = 'pkiw_daymark_marks';
const CR_DM_TARGETS      = array( 'in-reply-to', 'repost-of', 'like-of', 'bookmark-of' );

/**
 * Record one check.
 *
 * @param bool   $ok     Result.
 * @param string $label  What was checked.
 * @param mixed  $detail Shown on failure.
 */
function cr_dm_check( bool $ok, string $label, $detail = '' ): void {
	if ( $ok ) {
		++$GLOBALS['cr_dm']['passed'];
		echo "ok - {$label}\n";
		return;
	}
	++$GLOBALS['cr_dm']['failed'];
	echo "FAIL - {$label}", ( '' === $detail ? '' : ': ' . ( is_string( $detail ) ? $detail : wp_json_encode( $detail, JSON_UNESCAPED_SLASHES ) ) ), "\n";
}

/**
 * GET a URL from the test server without WordPress's HTTP API (the guard
 * refuses that). Redirects are not followed.
 *
 * @param string               $url     URL.
 * @param array<string,string> $cookies Cookies.
 * @return array{status:int, body:string, location:string}
 */
function cr_dm_get( string $url, array $cookies = array() ): array {
	$headers = array( 'User-Agent: cr-daymark-check' );
	if ( array() !== $cookies ) {
		$pairs = array();
		foreach ( $cookies as $name => $value ) {
			$pairs[] = $name . '=' . rawurlencode( $value );
		}
		$headers[] = 'Cookie: ' . implode( '; ', $pairs );
	}
	$context = stream_context_create(
		array(
			'http' => array(
				'method'          => 'GET',
				'header'          => implode( "\r\n", $headers ),
				'ignore_errors'   => true,
				'follow_location' => 0,
				'timeout'         => 300,
			),
		)
	);
	$body     = (string) file_get_contents( $url, false, $context ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	$status   = 0;
	$location = '';
	foreach ( $http_response_header ?? array() as $line ) { // phpcs:ignore WordPress.WP.GlobalVariablesOverride
		if ( preg_match( '#^HTTP/\S+\s+(\d{3})#', $line, $m ) ) {
			$status = (int) $m[1];
		} elseif ( 0 === stripos( $line, 'Location:' ) ) {
			$location = trim( substr( $line, 9 ) );
		}
	}
	return array(
		'status'   => $status,
		'body'     => $body,
		'location' => $location,
	);
}

/**
 * Store both choices for the next request the server answers.
 *
 * @param string $presentation daymark|theme.
 * @param string $stream       include|exclude.
 * @param string $semantics    post-kinds|daymark (Post Kinds' option).
 */
function cr_dm_set( string $presentation, string $stream, string $semantics ): void {
	update_option(
		CR_DM_THEME_OPTION,
		array(
			'presentation' => $presentation,
			'stream'       => $stream,
		)
	);
	$pkiw              = (array) get_option( CR_DM_PKIW_OPTION, array() );
	$pkiw['semantics'] = $semantics;
	update_option( CR_DM_PKIW_OPTION, $pkiw );
	wp_cache_flush();
}

/**
 * Every mf2 item on a page: top level, children and embedded property values.
 *
 * @param array<int, array<string, mixed>> $items Items.
 * @return array<int, array<string, mixed>>
 */
function cr_dm_all_items( array $items ): array {
	$all = array();
	foreach ( $items as $item ) {
		$all[] = $item;
		foreach ( (array) ( $item['properties'] ?? array() ) as $values ) {
			foreach ( (array) $values as $value ) {
				if ( is_array( $value ) && isset( $value['type'] ) ) {
					$all = array_merge( $all, cr_dm_all_items( array( $value ) ) );
				}
			}
		}
		$all = array_merge( $all, cr_dm_all_items( (array) ( $item['children'] ?? array() ) ) );
	}
	return $all;
}

/**
 * A property's values as strings: embedded items give their value or URL.
 *
 * @param array<string, mixed> $item Item.
 * @param string               $prop Property.
 * @return array<int, string>
 */
function cr_dm_values( array $item, string $prop ): array {
	$out = array();
	foreach ( (array) ( $item['properties'][ $prop ] ?? array() ) as $value ) {
		if ( is_array( $value ) ) {
			$value = $value['properties']['url'][0] ?? ( $value['value'] ?? '' );
		}
		$out[] = (string) $value;
	}
	return $out;
}

/**
 * Whether an element in the HTML carries a class token.
 *
 * @param string $html  HTML.
 * @param string $token Class token.
 */
function cr_dm_has_class( string $html, string $token ): bool {
	return 1 === preg_match( '/class="(?:[^"]*\s)?' . preg_quote( $token, '/' ) . '(?:\s[^"]*)?"/', $html );
}

/**
 * The HTML of the first element matching a selector, or ''.
 *
 * @param string $html     Page.
 * @param string $selector CSS selector.
 */
function cr_dm_region( string $html, string $selector ): string {
	$doc  = \Dom\HTMLDocument::createFromString( $html, LIBXML_NOERROR );
	$node = $doc->querySelector( $selector );
	return null === $node ? '' : $doc->saveHtml( $node );
}

/**
 * How many links in some HTML point at a URL.
 *
 * @param string $html HTML.
 * @param string $url  URL.
 */
function cr_dm_links_to( string $html, string $url ): int {
	return substr_count( $html, 'href="' . esc_url( $url ) . '"' );
}

/**
 * What a visitor and a parser get from a page, for before/after comparison:
 * status, title, canonical, robots, headings, landmarks, every link and the
 * parsed mf2. Same page, same fingerprint.
 *
 * @param array{status:int, body:string} $page Page.
 * @param string                         $url  Its URL.
 * @return array<string, mixed>
 */
function cr_dm_fingerprint( array $page, string $url ): array {
	$doc   = \Dom\HTMLDocument::createFromString( $page['body'], LIBXML_NOERROR );
	$texts = static function ( string $selector ) use ( $doc ): array {
		$out = array();
		foreach ( $doc->querySelectorAll( $selector ) as $node ) {
			$out[] = trim( preg_replace( '/\s+/', ' ', (string) $node->textContent ) );
		}
		return $out;
	};
	$attrs = static function ( string $selector, string $attr ) use ( $doc ): array {
		$out = array();
		foreach ( $doc->querySelectorAll( $selector ) as $node ) {
			$out[] = (string) $node->getAttribute( $attr );
		}
		return $out;
	};
	return array(
		'status'    => $page['status'],
		'title'     => $texts( 'title' ),
		'canonical' => $attrs( 'link[rel="canonical"]', 'href' ),
		'robots'    => $attrs( 'meta[name="robots"]', 'content' ),
		'headings'  => $texts( 'h1, h2, h3' ),
		'landmarks' => array_merge( $attrs( 'main, nav, header, footer, [role]', 'aria-label' ), array( count( $doc->querySelectorAll( 'main' ) ) ) ),
		'links'     => $attrs( 'a[href]', 'href' ),
		'mf2'       => '' === trim( $page['body'] ) ? array() : Mf2\parse( $page['body'], $url ),
	);
}

/**
 * Which parts of two fingerprints differ, with the links each side has alone.
 *
 * @param array<string, mixed> $a Before.
 * @param array<string, mixed> $b After.
 * @return array<string, mixed>
 */
function cr_dm_diff( array $a, array $b ): array {
	$out = array();
	foreach ( array_unique( array_merge( array_keys( $a ), array_keys( $b ) ) ) as $key ) {
		if ( ( $a[ $key ] ?? null ) !== ( $b[ $key ] ?? null ) ) {
			$out[ $key ] = 'links' === $key
				? array(
					'only_before' => array_values( array_diff( (array) $a[ $key ], (array) $b[ $key ] ) ),
					'only_after'  => array_values( array_diff( (array) $b[ $key ], (array) $a[ $key ] ) ),
				)
				: 'differs';
		}
	}
	return $out;
}

/**
 * Save a page body under CR_DM_OUT_DIR.
 *
 * @param string $name File name.
 * @param string $body Body.
 */
function cr_dm_save( string $name, string $body ): void {
	file_put_contents( $GLOBALS['cr_dm']['out'] . '/' . $name, $body ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
}

$cr_dm_marks   = $cr_dm['fixtures']['marks'];
foreach ( $cr_dm_marks as $cr_dm_key => $cr_dm_mark ) {
	$cr_dm_marks[ $cr_dm_key ]['kind_url'] = (string) get_term_link( $cr_dm_mark['kind'], 'kind' );
}
$cr_dm_props   = $cr_dm['fixtures']['props'] ?? array();
$cr_dm_other   = $cr_dm['fixtures']['other'];
$cr_dm_pages   = $cr_dm['fixtures']['pages'];
$cr_dm_control = $cr_dm_other['control']['url'];

/**
 * Single Mark checks for one presentation × semantics pair.
 *
 * @param array<string, array<string, mixed>> $cr_dm_marks  Seeded public Marks.
 * @param string                              $presentation daymark|theme.
 * @param string                              $semantics    post-kinds|daymark.
 */
function cr_dm_single_checks( array $cr_dm_marks, string $presentation, string $semantics ): void {
	$daymark_meta = 'daymark' === $presentation || 'daymark' === $semantics;
	foreach ( $cr_dm_marks as $key => $mark ) {
		$label = "single {$key}, presentation {$presentation}, semantics {$semantics}";
		$page  = cr_dm_get( $mark['url'] );
		cr_dm_save( "single-{$key}-{$presentation}-{$semantics}.html", $page['body'] );
		cr_dm_check( 200 === $page['status'], "{$label}: HTTP 200", $page['status'] );
		$all     = cr_dm_all_items( Mf2\parse( $page['body'], $mark['url'] )['items'] );
		$entries = array_values(
			array_filter(
				$all,
				static fn( array $item ): bool => in_array( 'h-entry', (array) $item['type'], true ) && in_array( $mark['url'], cr_dm_values( $item, 'url' ), true )
			)
		);
		cr_dm_check( 1 === count( $entries ), "{$label}: one h-entry with this URL", count( $entries ) . ' found' );
		if ( 1 !== count( $entries ) ) {
			continue;
		}
		$entry = $entries[0];
		foreach ( CR_DM_TARGETS as $prop ) {
			$expected = isset( $mark['target'][ $prop ] ) ? array( $mark['target'][ $prop ] ) : array();
			$carriers = array_filter( $all, static fn( array $item ): bool => array() !== cr_dm_values( $item, $prop ) );
			cr_dm_check(
				cr_dm_values( $entry, $prop ) === $expected && count( $carriers ) === count( $expected ),
				"{$label}: {$prop} " . ( array() === $expected ? 'absent' : 'is ' . $expected[0] . ', once' ),
				array(
					'entry'          => cr_dm_values( $entry, $prop ),
					'items_carrying' => count( $carriers ),
				)
			);
		}
		$copies = cr_dm_values( $entry, 'syndication' );
		$sorted = $copies;
		sort( $sorted );
		$want = $mark['copies'];
		sort( $want );
		cr_dm_check( $sorted === $want, "{$label}: each recorded copy once in u-syndication", $copies );
		$carriers = array_filter( $all, static fn( array $item ): bool => array() !== cr_dm_values( $item, 'syndication' ) );
		cr_dm_check( 1 === count( $carriers ), "{$label}: only the entry carries u-syndication", count( $carriers ) );
		// What only Daymark's mf2 wrapper prints: media, the Bridgy Fed link, a public Check In's location.
		foreach ( (array) ( $mark['props'] ?? array() ) as $prop => $expected ) {
			$carriers = array_filter( $all, static fn( array $item ): bool => array() !== cr_dm_values( $item, $prop ) );
			cr_dm_check(
				cr_dm_values( $entry, $prop ) === $expected && 1 === count( $carriers ),
				"{$label}: {$prop} is " . implode( ', ', $expected ) . ', once',
				array(
					'entry'          => cr_dm_values( $entry, $prop ),
					'items_carrying' => count( $carriers ),
				)
			);
		}
		if ( null !== ( $mark['geo'] ?? null ) ) {
			$geo      = array();
			$carriers = array_filter( $all, static fn( array $item ): bool => array() !== (array) ( $item['properties']['geo'] ?? array() ) );
			foreach ( (array) ( $entry['properties']['geo'] ?? array() ) as $value ) {
				$geo[] = is_array( $value ) ? array(
					'latitude'  => (string) ( $value['properties']['latitude'][0] ?? '' ),
					'longitude' => (string) ( $value['properties']['longitude'][0] ?? '' ),
				) : (string) $value;
			}
			cr_dm_check( array( $mark['geo'] ) === $geo && 1 === count( $carriers ), "{$label}: the published location is one h-geo at {$mark['geo']['latitude']}, {$mark['geo']['longitude']}", $geo );
		}
		cr_dm_check(
			( 'daymark' === $presentation ) === cr_dm_has_class( $page['body'], 'daymark-syndication-links' )
				&& ( 'theme' === $presentation ) === cr_dm_has_class( $page['body'], 'cr-mark-copies' ),
			"{$label}: the " . ( 'daymark' === $presentation ? 'Daymark "Also on"' : 'theme "Also posted on"' ) . ' line, and not the other'
		);
		cr_dm_check(
			$daymark_meta === cr_dm_has_class( $page['body'], 'daymark-h-entry-meta' ),
			"{$label}: Daymark's mf2 metadata " . ( $daymark_meta ? 'present' : 'absent' )
		);
	}
}

if ( 'active' === $cr_dm['phase'] ) {
	// 1. The single-page matrix, with the Stream included.
	cr_dm_check( array( 'bridged', 'checkin' ) === array_keys( $cr_dm_props ), 'the fixture has the Bridgy Fed Repost and the public Check In', array_keys( $cr_dm_props ) );
	foreach ( array( 'post-kinds', 'daymark' ) as $cr_dm_semantics ) {
		foreach ( array( 'daymark', 'theme' ) as $cr_dm_presentation ) {
			cr_dm_set( $cr_dm_presentation, 'include', $cr_dm_semantics );
			cr_dm_single_checks( array_merge( $cr_dm_marks, $cr_dm_props ), $cr_dm_presentation, $cr_dm_semantics );
		}
	}

	// 1b. With the site's location publishing off, no cell prints the Check In's coordinates.
	update_option( Daymark_Settings::PUBLISH_LOCATION, '' );
	foreach ( array( 'post-kinds', 'daymark' ) as $cr_dm_semantics ) {
		foreach ( array( 'daymark', 'theme' ) as $cr_dm_presentation ) {
			cr_dm_set( $cr_dm_presentation, 'include', $cr_dm_semantics );
			$cr_dm_page = cr_dm_get( $cr_dm_props['checkin']['url'] );
			$cr_dm_geo  = array_filter( cr_dm_all_items( Mf2\parse( $cr_dm_page['body'], $cr_dm_props['checkin']['url'] )['items'] ), static fn( array $item ): bool => isset( $item['properties']['geo'] ) || isset( $item['properties']['latitude'] ) );
			cr_dm_check(
				200 === $cr_dm_page['status'] && array() === $cr_dm_geo && ! cr_dm_has_class( $cr_dm_page['body'], 'p-latitude' ),
				"location publishing off, presentation {$cr_dm_presentation}, semantics {$cr_dm_semantics}: the Check In prints no coordinates",
				array( $cr_dm_page['status'], count( $cr_dm_geo ) )
			);
		}
	}
	update_option( Daymark_Settings::PUBLISH_LOCATION, '1' );

	// 2. The Stream switch: off and back on, under each presentation.
	$cr_dm_lists = array(
		'stream page'         => array( $cr_dm_pages['stream'], '.cr-archive-stream__query' ),
		'homepage Stream lane' => array( $cr_dm_pages['home'], '.cr-home-stream__query' ),
	);
	$cr_dm_singles = array_merge( array_column( $cr_dm_marks, 'url' ), array( $cr_dm_control, $cr_dm_other['locked']['url'] ) );
	$cr_dm_kinds   = array_unique( array_column( $cr_dm_marks, 'kind_url' ) );
	foreach ( array( 'daymark', 'theme' ) as $cr_dm_presentation ) {
		$cr_dm_before = array();
		foreach ( array( 'include', 'exclude', 'include' ) as $cr_dm_step => $cr_dm_stream ) {
			cr_dm_set( $cr_dm_presentation, $cr_dm_stream, 'post-kinds' );
			$cr_dm_label = "presentation {$cr_dm_presentation}, Stream {$cr_dm_stream}" . ( 2 === $cr_dm_step ? ' again' : '' );
			foreach ( $cr_dm_lists as $cr_dm_list => list( $cr_dm_url, $cr_dm_selector ) ) {
				$cr_dm_page   = cr_dm_get( $cr_dm_url );
				$cr_dm_region = cr_dm_region( $cr_dm_page['body'], $cr_dm_selector );
				cr_dm_check( 200 === $cr_dm_page['status'] && '' !== $cr_dm_region, "{$cr_dm_label}: {$cr_dm_list} renders its list" );
				$cr_dm_counts = array();
				foreach ( $cr_dm_marks as $cr_dm_key => $cr_dm_mark ) {
					$cr_dm_counts[ $cr_dm_key ] = cr_dm_links_to( $cr_dm_region, $cr_dm_mark['url'] );
				}
				if ( 'include' === $cr_dm_stream ) {
					cr_dm_check( array() === array_filter( $cr_dm_counts, static fn( int $n ): bool => 0 === $n ), "{$cr_dm_label}: {$cr_dm_list} lists every public Mark", $cr_dm_counts );
				} else {
					cr_dm_check( array() === array_filter( $cr_dm_counts ), "{$cr_dm_label}: {$cr_dm_list} lists no Mark", $cr_dm_counts );
				}
				if ( 'stream page' === $cr_dm_list ) {
					cr_dm_check( cr_dm_links_to( $cr_dm_region, $cr_dm_control ) > 0, "{$cr_dm_label}: stream page still lists the ordinary post" );
				}
				cr_dm_check( 0 === cr_dm_links_to( $cr_dm_page['body'], $cr_dm_other['private']['url'] ), "{$cr_dm_label}: {$cr_dm_list} never shows the private Mark to a visitor" );
				foreach ( $cr_dm_other['locked']['secrets'] as $cr_dm_secret ) {
					cr_dm_check( ! str_contains( $cr_dm_page['body'], $cr_dm_secret ), "{$cr_dm_label}: {$cr_dm_list} shows nothing of the locked Mark's {$cr_dm_secret}" );
				}
				$cr_dm_before[ $cr_dm_step ][ $cr_dm_list ] = cr_dm_fingerprint( array( 'status' => $cr_dm_page['status'], 'body' => $cr_dm_region ), $cr_dm_url );
			}
			foreach ( $cr_dm_kinds as $cr_dm_url ) {
				$cr_dm_page                                   = cr_dm_get( $cr_dm_url );
				$cr_dm_before[ $cr_dm_step ][ $cr_dm_url ] = cr_dm_fingerprint( $cr_dm_page, $cr_dm_url );
				$cr_dm_listed = array_filter( $cr_dm_marks, static fn( array $mark ): bool => $mark['kind_url'] === $cr_dm_url && cr_dm_links_to( $cr_dm_page['body'], $mark['url'] ) > 0 );
				cr_dm_check( 200 === $cr_dm_page['status'] && array() !== $cr_dm_listed, "{$cr_dm_label}: kind archive {$cr_dm_url} lists its Mark" );
				cr_dm_check( 0 === cr_dm_links_to( $cr_dm_page['body'], $cr_dm_other['private']['url'] ), "{$cr_dm_label}: kind archive {$cr_dm_url} never shows the private Mark to a visitor" );
			}
			foreach ( $cr_dm_singles as $cr_dm_url ) {
				$cr_dm_before[ $cr_dm_step ][ $cr_dm_url ] = cr_dm_fingerprint( cr_dm_get( $cr_dm_url ), $cr_dm_url );
			}
		}
		foreach ( array_merge( $cr_dm_kinds, $cr_dm_singles ) as $cr_dm_url ) {
			cr_dm_check(
				$cr_dm_before[0][ $cr_dm_url ] === $cr_dm_before[1][ $cr_dm_url ] && $cr_dm_before[1][ $cr_dm_url ] === $cr_dm_before[2][ $cr_dm_url ],
				"presentation {$cr_dm_presentation}: {$cr_dm_url} keeps its title, canonical, robots, headings, landmarks, links and mf2 with the Stream off and back on",
				array( cr_dm_diff( $cr_dm_before[0][ $cr_dm_url ], $cr_dm_before[1][ $cr_dm_url ] ), cr_dm_diff( $cr_dm_before[1][ $cr_dm_url ], $cr_dm_before[2][ $cr_dm_url ] ) )
			);
		}
		foreach ( array_keys( $cr_dm_lists ) as $cr_dm_list ) {
			cr_dm_check( $cr_dm_before[0][ $cr_dm_list ] === $cr_dm_before[2][ $cr_dm_list ], "presentation {$cr_dm_presentation}: {$cr_dm_list} is the same list after the Stream is switched back on" );
		}
	}

	// 3. Core visibility first: the private Mark is a 404, the locked Mark shows only its form.
	foreach ( array( 'daymark', 'theme' ) as $cr_dm_presentation ) {
		foreach ( array( 'post-kinds', 'daymark' ) as $cr_dm_semantics ) {
			cr_dm_set( $cr_dm_presentation, 'include', $cr_dm_semantics );
			$cr_dm_label = "presentation {$cr_dm_presentation}, semantics {$cr_dm_semantics}";
			$cr_dm_page  = cr_dm_get( $cr_dm_other['private']['url'] );
			cr_dm_check( 404 === $cr_dm_page['status'] && ! str_contains( $cr_dm_page['body'], 'private-target.example' ), "{$cr_dm_label}: private Mark is a 404 to a visitor", $cr_dm_page['status'] );
			$cr_dm_page = cr_dm_get( $cr_dm_other['locked']['url'] );
			cr_dm_save( "single-locked-{$cr_dm_presentation}-{$cr_dm_semantics}.html", $cr_dm_page['body'] );
			cr_dm_check( 200 === $cr_dm_page['status'] && str_contains( $cr_dm_page['body'], 'post_password' ), "{$cr_dm_label}: locked Mark shows its password form" );
			cr_dm_check( ! cr_dm_has_class( $cr_dm_page['body'], 'cr-mark-copies' ), "{$cr_dm_label}: locked Mark gets no theme receipt line" );
			foreach ( $cr_dm_other['locked']['secrets'] as $cr_dm_secret ) {
				cr_dm_check( ! str_contains( $cr_dm_page['body'], $cr_dm_secret ), "{$cr_dm_label}: locked Mark shows nothing of {$cr_dm_secret} before its password" );
			}
		}
	}

	// 4. The Daymark app stays Daymark's: no theme asset, whichever presentation.
	$cr_dm_expire = time() + HOUR_IN_SECONDS;
	$cr_dm_admin  = array(
		LOGGED_IN_COOKIE => wp_generate_auth_cookie( 1, $cr_dm_expire, 'logged_in' ),
		AUTH_COOKIE      => wp_generate_auth_cookie( 1, $cr_dm_expire, 'auth' ),
	);
	$cr_dm_app = array();
	foreach ( array( 'daymark', 'theme' ) as $cr_dm_presentation ) {
		cr_dm_set( $cr_dm_presentation, 'exclude', 'post-kinds' );
		$cr_dm_page = cr_dm_get( $cr_dm['fixtures']['app'], $cr_dm_admin );
		cr_dm_save( "app-{$cr_dm_presentation}.html", $cr_dm_page['body'] );
		cr_dm_check( 200 === $cr_dm_page['status'] && str_contains( $cr_dm_page['body'], 'daymark' ), "presentation {$cr_dm_presentation}: the Daymark app answers its owner", $cr_dm_page['status'] );
		cr_dm_check( ! str_contains( $cr_dm_page['body'], '/themes/courtneyr-child/' ) && ! str_contains( $cr_dm_page['body'], '/themes/ollie/' ), "presentation {$cr_dm_presentation}: the Daymark app loads no theme asset" );
		// The CSP nonce changes on every request; nothing else may.
		$cr_dm_app[] = preg_replace( '/ nonce="[^"]*"/', ' nonce=""', $cr_dm_page['body'] );
	}
	cr_dm_check( $cr_dm_app[0] === $cr_dm_app[1], 'the Daymark app shell is the same under both presentations' );
	$cr_dm_page = cr_dm_get( $cr_dm['fixtures']['app'] );
	cr_dm_check( 200 !== $cr_dm_page['status'] || ! str_contains( $cr_dm_page['body'], 'restNonce' ), 'the Daymark app gives a visitor no app state', $cr_dm_page['status'] );

	// 5. The setting: REST-visible, a partial write keeps the other choice, a bad value is refused.
	wp_set_current_user( 1 );
	cr_dm_set( 'daymark', 'include', 'post-kinds' );
	$cr_dm_request  = new WP_REST_Request( 'GET', '/wp/v2/settings' );
	$cr_dm_response = rest_do_request( $cr_dm_request );
	cr_dm_check(
		array(
			'presentation' => 'daymark',
			'stream'       => 'include',
		) === ( $cr_dm_response->get_data()[ CR_DM_THEME_OPTION ] ?? null ),
		'REST settings list the choices',
		$cr_dm_response->get_data()[ CR_DM_THEME_OPTION ] ?? 'missing'
	);
	$cr_dm_request = new WP_REST_Request( 'POST', '/wp/v2/settings' );
	$cr_dm_request->set_body_params( array( CR_DM_THEME_OPTION => array( 'stream' => 'exclude' ) ) );
	$cr_dm_response = rest_do_request( $cr_dm_request );
	cr_dm_check(
		! $cr_dm_response->is_error() && array(
			'presentation' => 'daymark',
			'stream'       => 'exclude',
		) === get_option( CR_DM_THEME_OPTION ),
		'a REST write of one choice keeps the other',
		get_option( CR_DM_THEME_OPTION )
	);
	$cr_dm_request = new WP_REST_Request( 'POST', '/wp/v2/settings' );
	$cr_dm_request->set_body_params( array( CR_DM_THEME_OPTION => array( 'presentation' => 'plugin' ) ) );
	$cr_dm_response = rest_do_request( $cr_dm_request );
	cr_dm_check( $cr_dm_response->is_error() && 'exclude' === ( get_option( CR_DM_THEME_OPTION )['stream'] ?? '' ), 'REST refuses an unknown presentation and keeps the stored choices', $cr_dm_response->get_status() );
	update_option( CR_DM_THEME_OPTION, array( 'presentation' => 'nonsense' ) );
	cr_dm_check(
		array(
			'presentation' => 'daymark',
			'stream'       => 'exclude',
		) === get_option( CR_DM_THEME_OPTION ),
		'a stored unknown value keeps the stored choices',
		get_option( CR_DM_THEME_OPTION )
	);
	cr_dm_set( 'theme', 'exclude', 'post-kinds' );
	$cr_dm_page = cr_dm_get( admin_url( 'options-reading.php' ), $cr_dm_admin );
	cr_dm_save( 'options-reading.html', $cr_dm_page['body'] );
	$cr_dm_form = cr_dm_region( $cr_dm_page['body'], 'form[action="options.php"]' );
	cr_dm_check(
		200 === $cr_dm_page['status']
			&& 1 === preg_match( '#<input type="radio" name="' . CR_DM_THEME_OPTION . '\[presentation\]" value="theme" checked=[\'"]checked[\'"]#', $cr_dm_form )
			&& 1 === preg_match( '#<input type="radio" name="' . CR_DM_THEME_OPTION . '\[stream\]" value="exclude" checked=[\'"]checked[\'"]#', $cr_dm_form )
			&& 2 === substr_count( $cr_dm_form, 'name="' . CR_DM_THEME_OPTION . '[presentation]"' )
			&& 2 === substr_count( $cr_dm_form, 'name="' . CR_DM_THEME_OPTION . '[stream]"' ),
		'Settings > Reading shows both radio groups with the stored choices checked',
		$cr_dm_page['status']
	);
	cr_dm_check(
		str_contains( $cr_dm_form, '<legend class="screen-reader-text"><span>Mark presentation</span></legend>' )
			&& str_contains( $cr_dm_form, '<legend class="screen-reader-text"><span>Marks in the Stream</span></legend>' ),
		'each radio group has a legend naming it'
	);

	// 6. Save the default-choice control pages for the inactive phase.
	cr_dm_set( 'daymark', 'include', 'post-kinds' );
	cr_dm_save( 'control-active.json', (string) wp_json_encode( cr_dm_fingerprint( cr_dm_get( $cr_dm_control ), $cr_dm_control ) ) );
	cr_dm_save( 'stream-active.json', (string) wp_json_encode( cr_dm_fingerprint( array( 'status' => 200, 'body' => cr_dm_region( cr_dm_get( $cr_dm_pages['stream'] )['body'], '.cr-archive-stream__query' ) ), $cr_dm_pages['stream'] ) ) );
	cr_dm_set( 'theme', 'exclude', 'daymark' );
}

if ( 'inactive' === $cr_dm['phase'] ) {
	// Daymark deactivated; its Mark meta and the theme's stored choices (theme, exclude) remain.
	cr_dm_check( ! defined( 'DAYMARK_VERSION' ), 'Daymark is inactive for this phase' );
	wp_set_current_user( 1 );
	$cr_dm_response = rest_do_request( new WP_REST_Request( 'GET', '/wp/v2/settings' ) );
	cr_dm_check( ! array_key_exists( CR_DM_THEME_OPTION, (array) $cr_dm_response->get_data() ), 'the setting is not registered without Daymark' );
	foreach ( $cr_dm_marks as $cr_dm_key => $cr_dm_mark ) {
		$cr_dm_page = cr_dm_get( $cr_dm_mark['url'] );
		cr_dm_check( 200 === $cr_dm_page['status'] && ! cr_dm_has_class( $cr_dm_page['body'], 'cr-mark-copies' ), "without Daymark: single {$cr_dm_key} gets no theme receipt line" );
	}
	$cr_dm_region = cr_dm_region( cr_dm_get( $cr_dm_pages['stream'] )['body'], '.cr-archive-stream__query' );
	$cr_dm_counts = array_map( static fn( array $mark ): int => cr_dm_links_to( $cr_dm_region, $mark['url'] ), $cr_dm_marks );
	cr_dm_check( array() === array_filter( $cr_dm_counts, static fn( int $n ): bool => 0 === $n ), 'without Daymark: the stream page lists every former Mark despite the stored "exclude"', $cr_dm_counts );
	$cr_dm_saved = json_decode( (string) file_get_contents( $cr_dm['out'] . '/control-active.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	$cr_dm_now   = json_decode( (string) wp_json_encode( cr_dm_fingerprint( cr_dm_get( $cr_dm_control ), $cr_dm_control ) ), true );
	// Daymark advertises its own endpoints (rel="webmention") on every page; set those aside and name them.
	$cr_dm_own = static function ( array $fingerprint ): array {
		$rels = (array) ( $fingerprint['mf2']['rels'] ?? array() );
		foreach ( $rels as $rel => $urls ) {
			$rels[ $rel ] = array_values( array_filter( (array) $urls, static fn( string $url ): bool => ! str_contains( $url, '/wp-json/daymark/' ) ) );
			if ( array() === $rels[ $rel ] ) {
				unset( $rels[ $rel ] );
			}
		}
		$fingerprint['mf2']['rels']     = $rels;
		$fingerprint['mf2']['rel-urls'] = array_filter( (array) ( $fingerprint['mf2']['rel-urls'] ?? array() ), static fn( string $url ): bool => ! str_contains( $url, '/wp-json/daymark/' ), ARRAY_FILTER_USE_KEY );
		return $fingerprint;
	};
	foreach ( array_keys( (array) ( $cr_dm_saved['mf2']['rel-urls'] ?? array() ) ) as $cr_dm_url ) {
		if ( str_contains( $cr_dm_url, '/wp-json/daymark/' ) ) {
			echo "note - set aside Daymark's own discovery link on the ordinary post: {$cr_dm_url} rel=", implode( ' ', (array) $cr_dm_saved['mf2']['rel-urls'][ $cr_dm_url ]['rels'] ), "\n";
		}
	}
	cr_dm_check( $cr_dm_own( (array) $cr_dm_saved ) === $cr_dm_own( (array) $cr_dm_now ), "the ordinary post matches its Daymark-inactive control apart from Daymark's own discovery links (title, canonical, robots, headings, landmarks, links, mf2)", cr_dm_diff( $cr_dm_own( (array) $cr_dm_saved ), $cr_dm_own( (array) $cr_dm_now ) ) );
	$cr_dm_saved = json_decode( (string) file_get_contents( $cr_dm['out'] . '/stream-active.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	$cr_dm_now   = json_decode( (string) wp_json_encode( cr_dm_fingerprint( array( 'status' => 200, 'body' => $cr_dm_region ), $cr_dm_pages['stream'] ) ), true );
	cr_dm_check( $cr_dm_saved['links'] === $cr_dm_now['links'], 'the stream list under the default choices matches its Daymark-inactive control' );
}

/**
 * Count the links to each recorded copy by Daymark's address key, so
 * `https://mastodon.example/@a/1/` and `https://mastodon.example/@a/1` are
 * one copy. Every copy in $want is counted, 0 included; other URLs are not.
 *
 * @param array<int, string> $urls URLs found.
 * @param array<string, int> $want Copy key => 1.
 * @return array<string, int>
 */
function cr_dm_copy_counts( array $urls, array $want ): array {
	$counts = array_fill_keys( array_keys( $want ), 0 );
	foreach ( $urls as $url ) {
		$key = Daymark_Plugin_Copies::url_key( $url );
		if ( isset( $counts[ $key ] ) ) {
			++$counts[ $key ];
		}
	}
	ksort( $counts );
	return $counts;
}

/**
 * The hrefs of links a reader sees: not inside an element with `hidden`.
 *
 * @param string $html Page or region.
 * @return array<int, string>
 */
function cr_dm_visible_hrefs( string $html ): array {
	$doc = \Dom\HTMLDocument::createFromString( '' === trim( $html ) ? '<p></p>' : $html, LIBXML_NOERROR );
	$out = array();
	foreach ( $doc->querySelectorAll( 'a[href]' ) as $node ) {
		if ( null === $node->closest( '[hidden]' ) ) {
			$out[] = (string) $node->getAttribute( 'href' );
		}
	}
	return $out;
}

if ( 'outpost' === $cr_dm['phase'] ) {
	// Daymark and Outpost #385 active: Outpost's `outpost_receipt_renderer`
	// picks who prints a Mark's copies (Outpost_Receipt_Renderer_Choice).
	cr_dm_check( defined( 'DAYMARK_VERSION' ) && class_exists( 'Outpost_Receipt_Renderer_Choice' ) && class_exists( 'Outpost_Syndication_Links_Renderer' ), 'Daymark and Outpost with its receipt renderer choice are active' );
	wp_set_current_user( 1 );
	$cr_dm_mark_ids = array();
	foreach ( array( 'copies' => 'Synthetic receipts Mark', 'locked' => 'Synthetic locked receipts Mark' ) as $cr_dm_key => $cr_dm_caption ) {
		( new Daymark_Rate_Limiter() )->reset( Daymark_Rate_Limiter::ACTION_PUBLISH );
		$cr_dm_request = new WP_REST_Request( 'POST', '/daymark/v1/marks' );
		$cr_dm_request->set_header( 'Content-Type', 'application/json' );
		$cr_dm_request->set_header( 'X-WP-Nonce', wp_create_nonce( 'wp_rest' ) );
		$cr_dm_request->set_body(
			(string) wp_json_encode(
				array(
					'caption'     => $cr_dm_caption,
					'targets_set' => true,
				)
			)
		);
		$cr_dm_id = (int) ( rest_do_request( $cr_dm_request )->get_data()['id'] ?? 0 );
		cr_dm_check( $cr_dm_id > 0 && '1' === get_post_meta( $cr_dm_id, '_daymark_is_mark', true ), "Daymark creates the {$cr_dm_key} Mark", $cr_dm_id );
		// Two copies: Daymark's Mastodon result (also Share on Mastodon's
		// URL, with a trailing slash, and Outpost's capture of the same
		// toot), and an Instagram post only Outpost recorded.
		$cr_dm_toot = "https://mastodon.example/@fixture/cr-{$cr_dm_key}-copy";
		$cr_dm_gram = "https://www.instagram.com/p/cr-{$cr_dm_key}-copy";
		update_post_meta(
			$cr_dm_id,
			'_daymark_external_posts',
			wp_slash(
				(string) wp_json_encode(
					array(
						array(
							'external_url' => $cr_dm_toot,
							'label'        => 'Mastodon',
						),
					)
				)
			)
		);
		update_post_meta( $cr_dm_id, '_share_on_mastodon_url', $cr_dm_toot . '/' );
		update_post_meta(
			$cr_dm_id,
			'outpost_syndication_links',
			array(
				array(
					'platform_id' => 'instagram-feed',
					'url'         => $cr_dm_gram,
					'added_at'    => '2026-12-06T10:00:00+00:00',
					'source'      => 'manual_share',
				),
				array(
					'platform_id' => 'mastodon',
					'url'         => $cr_dm_toot,
					'added_at'    => '2026-12-06T10:01:00+00:00',
					'source'      => 'capture_syndication',
				),
			)
		);
		$cr_dm_mark_ids[ $cr_dm_key ] = $cr_dm_id;
	}
	wp_update_post(
		array(
			'ID'            => $cr_dm_mark_ids['locked'],
			'post_password' => 'fixture-password',
		)
	);
	$cr_dm_url  = (string) get_permalink( $cr_dm_mark_ids['copies'] );
	$cr_dm_want = array(
		Daymark_Plugin_Copies::url_key( 'https://mastodon.example/@fixture/cr-copies-copy' ) => 1,
		Daymark_Plugin_Copies::url_key( 'https://www.instagram.com/p/cr-copies-copy' )      => 1,
	);
	ksort( $cr_dm_want );

	// Each copy once for readers and once for a parser. Under the theme's
	// presentation for every renderer; under Daymark's for the two that
	// merge, whose output this theme leaves alone.
	$cr_dm_cells = array(
		'theme'   => array( 'outpost', 'daymark', 'separate' ),
		'daymark' => array( 'outpost', 'daymark' ),
	);
	foreach ( $cr_dm_cells as $cr_dm_presentation => $cr_dm_renderers ) {
		foreach ( $cr_dm_renderers as $cr_dm_renderer ) {
			cr_dm_set( $cr_dm_presentation, 'include', 'post-kinds' );
			update_option( 'outpost_receipt_renderer', $cr_dm_renderer );
			wp_cache_flush();
			$cr_dm_label = "presentation {$cr_dm_presentation}, Outpost renderer {$cr_dm_renderer}";
			$cr_dm_page  = cr_dm_get( $cr_dm_url );
			cr_dm_save( "receipts-{$cr_dm_presentation}-{$cr_dm_renderer}.html", $cr_dm_page['body'] );
			$cr_dm_all     = cr_dm_all_items( Mf2\parse( $cr_dm_page['body'], $cr_dm_url )['items'] );
			$cr_dm_entries = array_filter( $cr_dm_all, static fn( array $item ): bool => in_array( 'h-entry', (array) $item['type'], true ) && in_array( $cr_dm_url, cr_dm_values( $item, 'url' ), true ) );
			cr_dm_check( 200 === $cr_dm_page['status'] && 1 === count( $cr_dm_entries ), "{$cr_dm_label}: HTTP 200 and one h-entry for the Mark", array( $cr_dm_page['status'], count( $cr_dm_entries ) ) );
			$cr_dm_line = cr_dm_region( $cr_dm_page['body'], '.cr-mark-copies' );
			if ( 'theme' === $cr_dm_presentation ) {
				$cr_dm_counts = cr_dm_copy_counts( cr_dm_visible_hrefs( $cr_dm_line ), $cr_dm_want );
				cr_dm_check( $cr_dm_want === $cr_dm_counts, "{$cr_dm_label}: the theme's \"Also posted on\" line links each recorded copy once", $cr_dm_counts );
			} else {
				cr_dm_check( '' === $cr_dm_line, "{$cr_dm_label}: no theme receipt line" );
			}
			$cr_dm_counts = cr_dm_copy_counts( cr_dm_visible_hrefs( $cr_dm_page['body'] ), $cr_dm_want );
			cr_dm_check( $cr_dm_want === $cr_dm_counts, "{$cr_dm_label}: a reader sees each recorded copy once on the page", $cr_dm_counts );
			$cr_dm_parsed = array();
			foreach ( $cr_dm_all as $cr_dm_item ) {
				$cr_dm_parsed = array_merge( $cr_dm_parsed, cr_dm_values( $cr_dm_item, 'syndication' ) );
			}
			$cr_dm_counts = cr_dm_copy_counts( $cr_dm_parsed, $cr_dm_want );
			cr_dm_check( $cr_dm_want === $cr_dm_counts && count( $cr_dm_parsed ) === count( $cr_dm_want ), "{$cr_dm_label}: a full mf2 parse finds each recorded copy once in u-syndication", $cr_dm_parsed );
		}
	}

	// Core visibility first: before its password, the locked Mark links no copy.
	$cr_dm_locked = (string) get_permalink( $cr_dm_mark_ids['locked'] );
	foreach ( array( 'outpost', 'daymark', 'separate' ) as $cr_dm_renderer ) {
		cr_dm_set( 'theme', 'include', 'post-kinds' );
		update_option( 'outpost_receipt_renderer', $cr_dm_renderer );
		wp_cache_flush();
		$cr_dm_label = "presentation theme, Outpost renderer {$cr_dm_renderer}";
		$cr_dm_page  = cr_dm_get( $cr_dm_locked );
		cr_dm_save( "receipts-locked-theme-{$cr_dm_renderer}.html", $cr_dm_page['body'] );
		cr_dm_check( 200 === $cr_dm_page['status'] && str_contains( $cr_dm_page['body'], 'name="post_password"' ), "{$cr_dm_label}: the locked Mark shows its password form", $cr_dm_page['status'] );
		cr_dm_check(
			0 === substr_count( $cr_dm_page['body'], 'cr-locked-copy' ) && ! cr_dm_has_class( $cr_dm_page['body'], 'cr-mark-copies' ) && ! cr_dm_has_class( $cr_dm_page['body'], 'outpost-syndication-links' ),
			"{$cr_dm_label}: the locked Mark links none of its copies before its password",
			substr_count( $cr_dm_page['body'], 'cr-locked-copy' ) . ' copy URLs'
		);
	}
}

// The guard refused every request; list each, and fail on any from this
// theme's Daymark code or to a recorded copy (nothing may syndicate).
$cr_dm_log   = (string) getenv( 'CR_DM_HTTP_LOG' );
$cr_dm_tried = '' !== $cr_dm_log && is_file( $cr_dm_log ) ? array_values( array_filter( array_map( 'trim', (array) file( $cr_dm_log ) ) ) ) : array();
foreach ( $cr_dm_tried as $cr_dm_line ) {
	echo "note - refused outbound request: {$cr_dm_line}\n";
}
$cr_dm_bad = array_filter( $cr_dm_tried, static fn( string $line ): bool => str_contains( $line, 'DaymarkMarks' ) || 1 === preg_match( '#^https?://(bsky|mastodon)\.example/#', $line ) );
cr_dm_check( array() === $cr_dm_bad, 'no outbound request from the theme\'s Daymark code or to a recorded copy', array_values( $cr_dm_bad ) );

echo "{$cr_dm['phase']}: {$GLOBALS['cr_dm']['passed']} passed, {$GLOBALS['cr_dm']['failed']} failed\n";
exit( $GLOBALS['cr_dm']['failed'] > 0 ? 1 : 0 );
