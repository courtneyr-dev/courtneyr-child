<?php
/**
 * `php tests/php/plugin-paint-swi-test.php`: the SWI sheets load only for comments that use them,
 * decided from each comment's import data. The LinkedIn badge sheet loads for swi-provider-linkedin;
 * the label sheet loads for a curated social-linkback import with a source URL, at the comment's
 * classes or, when its classes never run, from the footer. Webmention imports, plain comments and
 * wp-admin load neither.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace {
	define( 'ABSPATH', __DIR__ . '/' );
	define( 'COURTNEYR_CHILD_URI', 'https://example.test/wp-content/themes/courtneyr-child' );
	define( 'COURTNEYR_CHILD_VERSION', 'test' );

	$GLOBALS['cr_swi_enqueued'] = array();
	$GLOBALS['cr_swi_filters']  = array();
	$GLOBALS['cr_swi_meta']     = array();
	$GLOBALS['cr_swi_admin']    = false;

	/** Stub: record filters with their priority. */
	function add_filter( $hook, $callback, $priority = 10, $args = 1 ) {
		$GLOBALS['cr_swi_filters'][ $hook ][] = array( $callback, $priority, $args );
		return true;
	}
	/** Stub. */
	function add_action( $hook, $callback, $priority = 10, $args = 1 ) {
		return add_filter( $hook, $callback, $priority, $args );
	}
	/** Stub: record enqueued handles. */
	function wp_enqueue_style( $handle ) {
		$GLOBALS['cr_swi_enqueued'][] = $handle;
	}
	/** Stub. */
	function wp_style_is() {
		return false;
	}
	/** Stub: comment meta from the fixture table. */
	function get_comment_meta( $id, $key, $single = false ) {
		return $GLOBALS['cr_swi_meta'][ (int) $id ][ $key ] ?? '';
	}
	/** Stub: http(s) URLs only. */
	function wp_http_validate_url( $url ) {
		return preg_match( '#^https?://[^\s/]+#', (string) $url ) ? $url : false;
	}
	/** Stub. */
	function is_admin() {
		return $GLOBALS['cr_swi_admin'];
	}

	require dirname( __DIR__, 2 ) . '/inc/plugin-paint.php';

	$fails = 0;
	$check = function ( bool $ok, string $label ) use ( &$fails ): void {
		echo $ok ? 'PASS ' : 'FAIL ', $label, "\n";
		require __DIR__ . '/count-check.php';
		$fails += $ok ? 0 : 1;
	};
	$swi = fn( array $handles ) => array_values( array_filter( $handles, fn( $h ) => str_starts_with( $h, 'courtneyr-swi-' ) ) );
	$run = function ( string $hook, $value, array $args = array() ) use ( $swi ): array {
		$GLOBALS['cr_swi_enqueued'] = array();
		$callbacks                  = $GLOBALS['cr_swi_filters'][ $hook ] ?? array();
		usort( $callbacks, fn( $a, $b ) => $a[1] <=> $b[1] );
		foreach ( $callbacks as list( $callback, , $accepted ) ) {
			$value = $callback( $value, ...array_slice( $args, 0, max( 0, $accepted - 1 ) ) );
		}
		return array( $swi( $GLOBALS['cr_swi_enqueued'] ), $value );
	};
	$import  = function ( int $id, string $mode, string $provider, string $url ): void {
		$GLOBALS['cr_swi_meta'][ $id ] = array( '_swi_import_mode' => $mode, '_swi_provider' => $provider, 'url' => $url );
	};
	$comment = fn( int $id ) => (object) array( 'comment_ID' => (string) $id );
	$text    = fn( int $id ) => $run( 'comment_text', '<p>Reply.</p>', array( $comment( $id ), array() ) )[0];
	$classes = fn( int $id, string $provider = '' ) => $run( 'comment_class', array_filter( array( 'comment', $provider ? "swi-provider-$provider" : '' ) ), array( '', (string) $id, $comment( $id ) ) )[0];
	$footer  = fn() => $run( 'wp_footer', null )[0];
	$badge   = array( 'courtneyr-swi-linkedin' );
	$sheet   = array( 'courtneyr-swi-label' );

	$import( 11, 'social-linkback', 'x', 'https://x.com/a/status/1' );
	$import( 12, 'webmention', 'x', 'https://x.com/a/status/2' );
	$import( 14, 'social-linkback', 'x', 'not a url' );
	$import( 21, 'social-linkback', 'linkedin', 'https://www.linkedin.com/feed/update/urn:li:activity:1/' );
	$import( 22, 'webmention', 'linkedin', 'https://www.linkedin.com/feed/update/urn:li:activity:2/' );
	$import( 31, 'social-linkback', 'x', 'https://x.com/a/status/3' );
	$import( 41, 'social-linkback', 'x', 'https://x.com/a/status/4' );

	// Block order: text, then classes.
	$check( array() === $text( 11 ) && $sheet === $classes( 11, 'x' ), 'social-linkback X import with a source: the label sheet, at its classes' );
	$check( array() === $text( 12 ) && array() === $classes( 12, 'x' ), 'webmention X import: nothing' );
	$check( array() === $text( 13 ) && array() === $classes( 13 ), 'plain comment: nothing' );
	$check( array() === $text( 14 ) && array() === $classes( 14, 'x' ), 'social-linkback import with no valid source: nothing' );
	$check( array() === $text( 21 ) && array( 'courtneyr-swi-linkedin', 'courtneyr-swi-label' ) === $classes( 21, 'linkedin' ), 'social-linkback LinkedIn import: the badge sheet, then the label sheet' );
	$check( $badge === $classes( 22, 'linkedin' ), 'webmention LinkedIn import: the badge sheet only' );
	$check( array( '<p>Reply.</p>' ) === array( $run( 'comment_text', '<p>Reply.</p>', array( $comment( 11 ), array() ) )[1] ), 'comment text passes through unchanged' );
	$check( array() === $footer(), 'the footer loads nothing when every labelled comment ran its classes' );
	// wp-admin (edit-comments.php): neither sheet, from any path.
	$GLOBALS['cr_swi_admin'] = true;
	$check( array() === $text( 31 ) && array() === $classes( 31, 'linkedin' ) && array() === $footer(), 'wp-admin loads neither sheet' );
	$GLOBALS['cr_swi_admin'] = false;
	// A custom loop: text rendered, classes never run.
	$check( array() === $text( 41 ), 'custom loop: the import is noted at its text' );
	$check( $sheet === $footer(), 'custom loop: the footer loads the label sheet' );

	exit( $fails ? 1 : 0 );
}
