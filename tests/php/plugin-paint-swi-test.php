<?php
/**
 * `php tests/php/plugin-paint-swi-test.php`: the SWI sheets load only where their markup renders.
 * The LinkedIn badge sheet loads for an imported LinkedIn comment; the label sheet loads for a
 * visible source label in the final comment text, whichever order a theme renders text and
 * classes in, and from the footer when a comment's classes never run. An X-only verified
 * webmention loads neither. Needs CR_WP_CORE (a WordPress checkout) for the HTML API.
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
	$swi = fn( array $handles ) => array_values( array_filter( $handles, fn( $h ) => str_starts_with( $h, 'courtneyr-swi-' ) ) );
	// Runs one hook's callbacks in priority order, with extra callbacks at given priorities;
	// returns the SWI handles enqueued and the filtered value.
	$run = function ( string $hook, $value, array $args = array(), array $extra = array() ) use ( $swi ): array {
		$GLOBALS['cr_swi_enqueued'] = array();
		$callbacks                  = array_merge( $GLOBALS['cr_swi_filters'][ $hook ] ?? array(), $extra );
		usort( $callbacks, fn( $a, $b ) => $a[1] <=> $b[1] );
		foreach ( $callbacks as list( $callback, , $accepted ) ) {
			$value = $callback( $value, ...array_slice( $args, 0, max( 0, $accepted - 1 ) ) );
		}
		return array( $swi( $GLOBALS['cr_swi_enqueued'] ), $value );
	};
	$comment = fn( int $id ) => (object) array( 'comment_ID' => (string) $id );
	$text    = fn( int $id, $value, array $extra = array() ) => $run( 'comment_text', $value, array( $comment( $id ), array() ), $extra )[0];
	$classes = fn( int $id, array $value ) => $run( 'comment_class', $value, array( '', (string) $id, $comment( $id ) ) )[0];
	$footer  = fn() => $run( 'wp_footer', null )[0];
	$label   = '<p>Reply.</p><p class="swi-source-label"><a href="https://x.com/sam_example/status/1" rel="nofollow ugc noopener">Originally posted on X<span class="screen-reader-text"> (external)</span></a></p>';
	$x       = array( 'comment', 'swi-provider-x', 'swi-no-avatar' );
	$li      = array( 'comment', 'swi-provider-linkedin', 'swi-no-avatar' );
	$badge   = array( 'courtneyr-swi-linkedin' );
	$sheet   = array( 'courtneyr-swi-label' );

	$hooked = array_column( $GLOBALS['cr_swi_filters']['comment_text'] ?? array(), 1 );
	$check( array( PHP_INT_MAX - 1 ) === $hooked, 'the label check runs at comment_text priority PHP_INT_MAX - 1' );

	// An X-only verified webmention, block order: nothing.
	$check( array() === $text( 11, '<p>Reply.</p><span class="screen-reader-text">via X</span>' ), 'X-only webmention text loads nothing' );
	$check( array() === $classes( 11, $x ), 'X-only webmention classes load nothing' );
	// Look-alikes.
	$check( array() === $text( 12, '<p>The class swi-source-label is mentioned in text.</p>' ) && array() === $classes( 12, $x ), 'the class name as text loads nothing' );
	$check( array() === $text( 13, '<p>Reply <span class="swi-source-label">not a label</span></p>' ) && array() === $classes( 13, $x ), 'a non-paragraph with the class loads nothing' );
	$check( array() === $run( 'comment_text', 42, array( $comment( 14 ), array() ) )[0], 'a non-string comment text loads nothing' );
	// A curated X reply, block order: noted at the text, the label sheet only at the classes.
	$check( array() === $text( 21, $label ), 'block order: the label is noted at the text' );
	$check( $sheet === $classes( 21, $x ), 'block order: the label sheet loads at the classes, without the badge sheet' );
	// Classic order: classes first, label sheet at the text.
	$check( array() === $classes( 22, $x ), 'classic order: an X class alone loads nothing' );
	$check( $sheet === $text( 22, $label ), 'classic order: the label sheet loads at the text' );
	// A label another filter adds at priority 40 counts; one a later filter removes doesn't.
	$add    = array( fn( $t ) => $t . '<p class="swi-source-label"><a href="https://x.com/a">Originally posted on X</a></p>', 40, 1 );
	$remove = array( fn( $t ) => str_replace( 'class="swi-source-label"', 'class="gone"', $t ), 50, 1 );
	$check( array() === $text( 23, '<p>Reply.</p>', array( $add ) ) && $sheet === $classes( 23, $x ), 'a label added at priority 40 loads the label sheet' );
	$check( array() === $text( 24, $label, array( $remove ) ) && array() === $classes( 24, $x ), 'a label removed at priority 50 loads nothing' );
	// A LinkedIn import: the badge sheet at its classes, plus the label sheet when it has a label.
	$check( $badge === $classes( 31, $li ), 'a LinkedIn comment without a label loads the badge sheet only' );
	$check( array() === $text( 32, $label ) && array( 'courtneyr-swi-linkedin', 'courtneyr-swi-label' ) === $classes( 32, $li ), 'a LinkedIn comment with a label loads the badge sheet, then the label sheet' );
	// Nothing left over yet, so the footer loads nothing.
	$check( array() === $footer(), 'the footer loads nothing when every labelled comment ran its classes' );
	// A custom loop: text with a label, classes never run; the footer loads the label sheet.
	$check( array() === $text( 41, $label ), 'custom loop: the label is noted at the text' );
	$check( $sheet === $footer(), 'custom loop: the footer loads the label sheet' );
	// A label with no comment object loads at once.
	$check( $sheet === $run( 'comment_text', $label )[0], 'a label with no comment loads the label sheet at once' );
	$check( $label === $run( 'comment_text', $label, array( $comment( 51 ), array() ) )[1], 'comment text passes through unchanged' );

	exit( $fails ? 1 : 0 );
}
