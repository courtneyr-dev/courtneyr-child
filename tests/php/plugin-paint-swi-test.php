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
	$run = function ( string $hook, $value ): array {
		$GLOBALS['cr_swi_enqueued'] = array();
		foreach ( $GLOBALS['cr_swi_filters'][ $hook ] ?? array() as list( $callback ) ) {
			$value = $callback( $value );
		}
		return array_values( array_filter( $GLOBALS['cr_swi_enqueued'], fn( $h ) => 'courtneyr-swi-linkedin' === $h ) );
	};

	$label = '<p>Reply.</p><p class="swi-source-label"><a href="https://x.com/sam_example/status/1" rel="nofollow ugc noopener">Originally posted on X<span class="screen-reader-text"> (external)</span></a></p>';

	$check( array() === $run( 'comment_class', array( 'comment', 'swi-provider-x', 'swi-no-avatar' ) ), 'an X comment class alone loads no SWI paint' );
	$check( array() === $run( 'comment_text', '<p>Reply.</p><span class="screen-reader-text">via X</span>' ), 'an X-only verified webmention loads no SWI paint' );
	$check( array() === $run( 'comment_text', '<p>The class swi-source-label is mentioned in text.</p>' ), 'the class name in comment text loads no SWI paint' );
	$check( array() === $run( 'comment_text', '<p>Reply <span class="swi-source-label">not a label</span></p>' ), 'a non-paragraph with the class loads no SWI paint' );
	$check( array() === $run( 'comment_text', 42 ), 'a non-string comment text loads no SWI paint' );
	$check( array( 'courtneyr-swi-linkedin' ) === $run( 'comment_text', $label ), 'a visible source label loads the SWI paint once' );
	$check( array( 'courtneyr-swi-linkedin' ) === $run( 'comment_class', array( 'comment', 'swi-provider-linkedin' ) ), 'a LinkedIn comment loads the SWI paint once' );
	$check( $label === ( function () use ( $label ) {
		$value = $label;
		foreach ( $GLOBALS['cr_swi_filters']['comment_text'] ?? array() as list( $callback ) ) {
			$value = $callback( $value );
		}
		return $value;
	} )(), 'comment text passes through unchanged' );

	exit( $fails ? 1 : 0 );
}
