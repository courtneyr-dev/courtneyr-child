<?php
/**
 * `php tests/php/plugin-paint-swi-test.php`: the SWI paint sheet loads only for a
 * LinkedIn badge or a visible source label, never for an X-only verified webmention.
 * Needs CR_WP_CORE (a WordPress checkout) for the HTML API.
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

	/** Stub: record filters. */
	function add_filter( $hook, $callback, $priority = 10 ) {
		$GLOBALS['cr_swi_filters'][ $hook ][] = array( $callback, $priority );
		return true;
	}
	/** Stub. */
	function add_action( $hook, $callback, $priority = 10 ) {
		return add_filter( $hook, $callback, $priority );
	}
	/** Stub: record enqueued handles. */
	function wp_enqueue_style( $handle ) {
		$GLOBALS['cr_swi_enqueued'][] = $handle;
	}
	/** Stub. */
	function wp_style_is() {
		return false;
	}

	$core = getenv( 'CR_WP_CORE' ) ?: (string) getenv( 'HOME' ) . '/.wp-tests/wordpress';
	$api  = $core . '/wp-includes/html-api';
	if ( ! is_dir( $api ) ) {
		echo "FAIL: set CR_WP_CORE to a WordPress checkout\n";
		exit( 1 );
	}
	require_once $core . '/wp-includes/compat.php';
	require_once $core . '/wp-includes/utf8.php';
	require_once $core . '/wp-includes/kses.php';
	foreach ( array( 'class-wp-html-span.php', 'class-wp-html-text-replacement.php', 'class-wp-html-decoder.php', 'class-wp-html-attribute-token.php', 'class-wp-html-tag-processor.php' ) as $file ) {
		require_once $api . '/' . $file;
	}
	require dirname( __DIR__, 2 ) . '/inc/plugin-paint.php';

	$fails = 0;
	$check = function ( bool $ok, string $label ) use ( &$fails ): void {
		echo $ok ? 'PASS ' : 'FAIL ', $label, "\n";
		$fails += $ok ? 0 : 1;
	};
	// Runs one hook's callbacks with its real arguments; returns the SWI handles enqueued.
	$run = function ( string $hook, $value, ...$args ): array {
		$GLOBALS['cr_swi_enqueued'] = array();
		foreach ( $GLOBALS['cr_swi_filters'][ $hook ] ?? array() as list( $callback ) ) {
			$value = $callback( $value, ...$args );
		}
		return array_values( array_filter( $GLOBALS['cr_swi_enqueued'], fn( $h ) => 'courtneyr-swi-linkedin' === $h ) );
	};
	$comment = function ( int $id ) {
		return (object) array( 'comment_ID' => (string) $id );
	};
	$sheet = array( 'courtneyr-swi-linkedin' );
	$label = '<p>Reply.</p><p class="swi-source-label"><a href="https://x.com/sam_example/status/1" rel="nofollow ugc noopener">Originally posted on X<span class="screen-reader-text"> (external)</span></a></p>';
	$x     = array( 'comment', 'swi-provider-x', 'swi-no-avatar' );

	// An X-only verified webmention, in block order (text, then classes): nothing.
	$check( array() === $run( 'comment_text', '<p>Reply.</p><span class="screen-reader-text">via X</span>', $comment( 11 ), array() ), 'X-only webmention text loads no SWI paint' );
	$check( array() === $run( 'comment_class', $x, '', '11', $comment( 11 ) ), 'X-only webmention classes load no SWI paint' );
	// Look-alikes: the class name as text, a non-paragraph, a non-string.
	$check( array() === $run( 'comment_text', '<p>The class swi-source-label is mentioned in text.</p>', $comment( 12 ), array() ), 'the class name in comment text loads no SWI paint' );
	$check( array() === $run( 'comment_class', $x, '', '12', $comment( 12 ) ), '... nor at its classes' );
	$check( array() === $run( 'comment_text', '<p>Reply <span class="swi-source-label">not a label</span></p>', $comment( 13 ), array() ), 'a non-paragraph with the class loads no SWI paint' );
	$check( array() === $run( 'comment_class', $x, '', '13', $comment( 13 ) ), '... nor at its classes' );
	$check( array() === $run( 'comment_text', 42, $comment( 14 ), array() ), 'a non-string comment text loads no SWI paint' );
	// A curated X reply in block order: noted at its text, loaded at its classes, once.
	$check( array() === $run( 'comment_text', $label, $comment( 21 ), array() ), 'block order: the label is noted, not loaded, at the text' );
	$check( $sheet === $run( 'comment_class', $x, '', '21', $comment( 21 ) ), 'block order: the label loads the SWI paint at the classes, once' );
	// The same in classic order: classes first, loaded at the text.
	$check( array() === $run( 'comment_class', $x, '', '22', $comment( 22 ) ), 'classic order: an X class alone loads nothing' );
	$check( $sheet === $run( 'comment_text', $label, $comment( 22 ), array() ), 'classic order: the label loads the SWI paint at the text, once' );
	// A label with no comment object loads at once; a LinkedIn comment loads at its classes.
	$check( $sheet === $run( 'comment_text', $label ), 'a label with no comment loads the SWI paint once' );
	$check( $sheet === $run( 'comment_class', array( 'comment', 'swi-provider-linkedin' ), '', '31', $comment( 31 ) ), 'a LinkedIn comment loads the SWI paint once' );
	$check( $label === ( function () use ( $label, $comment ) {
		$value = $label;
		foreach ( $GLOBALS['cr_swi_filters']['comment_text'] ?? array() as list( $callback ) ) {
			$value = $callback( $value, $comment( 41 ), array() );
		}
		return $value;
	} )(), 'comment text passes through unchanged' );

	exit( $fails ? 1 : 0 );
}
