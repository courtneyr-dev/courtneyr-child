<?php
/**
 * `php tests/php/toc-test.php`: checks the table of contents emoji test,
 * the details wrapper and the hooks in inc/toc.php without loading
 * WordPress.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace {
	define( 'ABSPATH', __DIR__ . '/' );
	define( 'COURTNEYR_CHILD_URI', 'https://example.test/wp-content/themes/courtneyr-child' );
	define( 'COURTNEYR_CHILD_VERSION', 'test' );

	$GLOBALS['cr_hooks'] = array();

	/** Record a hook callback. */
	function add_action( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
		$GLOBALS['cr_hooks'][ $hook ][] = $callback;
		return true;
	}

	/** Record a filter callback. */
	function add_filter( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
		return add_action( $hook, $callback, $priority, $accepted_args );
	}

	/** Translate and escape, as WordPress would for an English site. */
	function esc_html__( $text, $domain = 'default' ) {
		return htmlspecialchars( $text, ENT_QUOTES, 'UTF-8' );
	}

	require dirname( __DIR__, 2 ) . '/inc/toc.php';
}

namespace Courtneyr\Child\Toc\Tests {

	use function Courtneyr\Child\Toc\all_start_with_emoji;
	use function Courtneyr\Child\Toc\disclose;
	use function Courtneyr\Child\Toc\starts_with_emoji;

	$failures = 0;

	/** Report one check. */
	function check( bool $ok, string $label ): void {
		global $failures;
		echo ( $ok ? 'ok   ' : 'FAIL ' ) . $label . PHP_EOL;
		if ( ! $ok ) {
			++$failures;
		}
	}

	// The six 1.2 headings, as Yoast prints them.
	$headings = array(
		'🍺 What does free as in freedom mean, and where does the beer come in?',
		'📜 Why did the GNU Manifesto call its own wording careless?',
		'💸 Can free as in freedom software cost money?',
		'🧩 Is WordPress free as in freedom, free as in beer, or both?',
		'🏷️ How do free software and open source differ if the programs are the same?',
		'❓ Which free as in freedom questions can you ask about any tool?',
	);
	foreach ( $headings as $heading ) {
		check( starts_with_emoji( $heading ), 'emoji first: ' . mb_substr( $heading, 0, 12 ) );
	}
	check( all_start_with_emoji( $headings ), 'all six 1.2 headings open with an emoji' );

	check( starts_with_emoji( '  ✉️ Contact' ), 'leading space is ignored' );
	check( ! starts_with_emoji( 'Free as in freedom' ), 'a letter is not an emoji' );
	check( ! starts_with_emoji( '1. Price' ), 'a digit is not an emoji' );
	check( ! starts_with_emoji( '“Quoted” heading' ), 'a curly quote is not an emoji' );
	check( ! starts_with_emoji( '' ), 'empty text is not an emoji' );
	check( ! all_start_with_emoji( array() ), 'no entries keeps the bullets' );
	check( ! all_start_with_emoji( array( '🍺 One', 'Two' ) ), 'one plain heading keeps the bullets' );

	// The generated contents: the heading becomes the summary, the entries the details body.
	$nav = '<nav class="cr-toc--generated cr-toc cr-toc--blog" aria-label="Table of contents"><h2>Table of contents</h2><ul><li><a href="#a">A</a></li></ul></nav>';
	check(
		'<nav class="cr-toc--generated cr-toc cr-toc--blog" aria-label="Table of contents"><details class="cr-toc__details"><summary class="cr-toc__summary"><h2>Table of contents</h2></summary><ul><li><a href="#a">A</a></li></ul></details></nav>' === disclose( $nav ),
		'generated contents: heading in the summary, entries in the details'
	);
	// Yoast's block, with its own heading attributes and whitespace.
	$yoast = "<div class=\"wp-block-yoast-seo-table-of-contents yoast-table-of-contents cr-toc cr-toc--blog\" role=\"navigation\">\n<h2 class=\"x\">Contents</h2>\n<ul><li><a href=\"#b\">B</a></li></ul></div>";
	$out   = disclose( $yoast );
	check( str_contains( $out, '<details class="cr-toc__details"><summary class="cr-toc__summary"><h2 class="x">Contents</h2></summary>' ), 'Yoast block: its heading becomes the summary' );
	check( str_ends_with( $out, '</ul></details></div>' ), 'Yoast block: the details closes inside the wrapper' );
	check( 1 === substr_count( $out, '<h2' ), 'Yoast block: one heading' );
	// No heading: the summary still names the list.
	check( str_contains( disclose( '<div class="cr-toc"><ul><li>C</li></ul></div>' ), '<summary class="cr-toc__summary">Table of contents</summary><ul>' ), 'no heading: summary reads Table of contents' );
	// Already wrapped, or not a wrapper: unchanged.
	$wrapped = disclose( $nav );
	check( $wrapped === disclose( $wrapped ), 'a second pass changes nothing' );
	check( 'plain text' === disclose( 'plain text' ), 'markup without a wrapper is unchanged' );

	check( isset( $GLOBALS['cr_hooks']['render_block_yoast-seo/table-of-contents'] ), 'render filter registered' );
	check( isset( $GLOBALS['cr_hooks']['init'] ), 'style registered on init' );

	exit( $failures ? 1 : 0 );
}
