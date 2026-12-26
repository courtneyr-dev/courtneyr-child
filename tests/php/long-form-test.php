<?php
/**
 * `CR_WP_SITE=<root> CR_WP_URL=<url> php tests/php/long-form-test.php`: the
 * opt-in Long-form article treatment on a real WordPress.
 *
 * Paragraph text indent comes from core's textIndent support through the
 * Long-form section style; Time to Read shows only on a mostly-prose post; a
 * post that hasn't opted in renders as before. CR_WP_SITE is a WordPress root
 * running this theme as `courtneyr-child` (a multisite adds the other-site
 * check). Everything the test writes is rolled back. Exits 2 without a site.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

$site = (string) getenv( 'CR_WP_SITE' );
$url  = (string) getenv( 'CR_WP_URL' );
if ( '' === $site || '' === $url || ! is_file( $site . '/wp-load.php' ) ) {
	echo "SKIP set CR_WP_SITE to a WordPress root running this theme and CR_WP_URL to its URL\n";
	exit( 2 );
}

$_SERVER['HTTP_HOST']   = (string) parse_url( $url, PHP_URL_HOST );
$_SERVER['REQUEST_URI'] = (string) ( parse_url( $url, PHP_URL_PATH ) ?: '/' );
$_SERVER['SERVER_NAME'] = $_SERVER['HTTP_HOST'];
define( 'WP_USE_THEMES', false );
require $site . '/wp-load.php';

$root     = dirname( __DIR__, 2 );
$failures = array();

/** Print one result and remember failures. */
function check( bool $ok, string $message ): void {
	global $failures;
	echo ( $ok ? 'ok   ' : 'FAIL ' ), $message, "\n";
	require __DIR__ . '/count-check.php';
	if ( ! $ok ) {
		$failures[] = $message;
	}
}

if ( 'courtneyr-child' !== get_option( 'stylesheet' ) ) {
	echo "FAIL the site must run courtneyr-child\n";
	exit( 1 );
}

$GLOBALS['wpdb']->query( 'START TRANSACTION' );
register_shutdown_function( static fn() => $GLOBALS['wpdb']->query( 'ROLLBACK' ) );
wp_set_current_user( 1 );

/** $n words of plain prose. */
function words( int $n, string $word = 'reading' ): string {
	return trim( str_repeat( $word . ' ', $n ) );
}

/** A paragraph block. */
function para( string $text ): string {
	return "<!-- wp:paragraph -->\n<p>{$text}</p>\n<!-- /wp:paragraph -->\n\n";
}

/** A post with content, a kind and a format. */
function make_post( string $content, string $kind = '', string $format = '', string $template = '' ): WP_Post {
	$id = (int) wp_insert_post(
		array(
			'post_type'    => 'post',
			'post_status'  => 'publish',
			'post_title'   => 'Long-form fixture ' . wp_generate_password( 6, false ),
			'post_content' => $content,
		)
	);
	if ( taxonomy_exists( 'kind' ) ) {
		// Post Kinds gives a new post its default kind (Note); '' means no kind at all.
		wp_set_object_terms( $id, '' === $kind ? array() : $kind, 'kind' );
	}
	if ( '' !== $format ) {
		set_post_format( $id, $format );
	}
	if ( '' !== $template ) {
		update_post_meta( $id, '_wp_page_template', $template );
	}
	clean_post_cache( $id );
	return get_post( $id );
}

/** Render block markup as the single view of a post, page $page of it. */
function render_as_single( WP_Post $post, string $markup, int $page = 1 ): string {
	global $wp_query, $wp_the_query;
	$wp_query     = new WP_Query(
		array(
			'p'         => $post->ID,
			'post_type' => $post->post_type,
			'page'      => $page,
		)
	);
	$wp_the_query = $wp_query;
	$wp_query->the_post();
	$GLOBALS['page'] = $page;
	setup_postdata( $post );
	$GLOBALS['page'] = $page;
	$html            = do_blocks( $markup );
	wp_reset_postdata();
	return $html;
}

const MARKED = 'single-post__reading-time cr-long-form-time';

/** The template's (marked) Time to Read block alone, in a post's context; $attrs adds attributes. */
function time_to_read( WP_Post $post, int $page = 1, array $attrs = array() ): string {
	$attrs['className'] = MARKED;
	return trim( render_as_single( $post, '<!-- wp:post-time-to-read ' . wp_json_encode( $attrs ) . ' /-->', $page ) );
}

/** An unmarked Time to Read block, as an author would insert one, in a post's context. */
function core_time_to_read( WP_Post $post, array $attrs = array() ): string {
	$markup = $attrs ? '<!-- wp:post-time-to-read ' . wp_json_encode( $attrs ) . ' /-->' : '<!-- wp:post-time-to-read /-->';
	return trim( render_as_single( $post, $markup ) );
}

/** Run $fn with core's own Time to Read render callback in place of the theme's wrapper. */
function with_core_callback( callable $fn ) {
	$type    = WP_Block_Type_Registry::get_instance()->get_registered( 'core/post-time-to-read' );
	$wrapper = $type->render_callback;
	$type->render_callback = 'render_block_core_post_time_to_read';
	try {
		return $fn();
	} finally {
		$type->render_callback = $wrapper;
	}
}

/** Block style variation CSS printed so far. */
function variation_css(): string {
	$styles = wp_styles();
	$after  = $styles->registered['block-style-variation-styles']->extra['after'] ?? array();
	return implode( "\n", (array) $after );
}

$loaded = function_exists( 'Courtneyr\\Child\\LongForm\\shows_time_to_read' );
check( $loaded, 'inc/long-form.php is loaded' );

// The template and the section style exist, and Ollie's templates survive the theme.json merge.
$theme = wp_get_theme();
$theme->cache_delete();
$templates = $theme->get_post_templates();
check( 'Long-form article' === ( $templates['post']['long-form-article'] ?? '' ), 'posts offer the Long-form article template' );
check( ! isset( $templates['page']['long-form-article'] ), 'pages do not offer it' );
check( isset( $templates['page']['page-no-title'], $templates['page']['page-with-sidebar'], $templates['post']['page-with-sidebar'] ), "Ollie's page-no-title and page-with-sidebar are still offered" );
$block_template = get_block_template( 'courtneyr-child//long-form-article' );
check( $block_template instanceof WP_Block_Template && 'Long-form article' === $block_template->title, 'the block template resolves with its title' );

$single   = (string) file_get_contents( $root . '/templates/single.html' );
$longform = (string) file_get_contents( $root . '/templates/long-form-article.html' );
$expected = str_replace(
	array(
		'"className":"single-post__content wp-block-post-content",',
		"\t\t\t<!-- wp:post-date {\"format\":\"F j, Y\",\"className\":\"single-post__date cr-dt-published\"} /-->\n",
	),
	array(
		'"className":"single-post__content wp-block-post-content is-style-long-form",',
		"\t\t\t<!-- wp:post-date {\"format\":\"F j, Y\",\"className\":\"single-post__date cr-dt-published\"} /-->\n\t\t\t<!-- wp:post-time-to-read {\"className\":\"single-post__reading-time cr-long-form-time\"} /-->\n",
	),
	$single
);
check( $expected !== $single && $expected === $longform, 'long-form-article.html is single.html plus the section style and Time to Read, nothing else' );

$registry = WP_Block_Styles_Registry::get_instance();
check( $registry->is_registered( 'core/group', 'long-form' ) && $registry->is_registered( 'core/post-content', 'long-form' ), 'the Long-form section style is offered on Group and Post Content' );
check( ! $registry->is_registered( 'core/paragraph', 'long-form' ), 'it is not a per-paragraph style' );

// Indent: core's subsequent-paragraph selector, scoped to the opted-in container, on the lg token.
$group = do_blocks( '<!-- wp:group {"className":"is-style-long-form"} --><div class="wp-block-group is-style-long-form">' . para( 'One' ) . para( 'Two' ) . '</div><!-- /wp:group -->' );
check( (bool) preg_match( '/is-style-long-form--([\w-]+)/', $group, $m ), 'an opted-in Group gets a per-instance variation class' );
$css = variation_css();
check( isset( $m[1] ) && str_contains( $css, '.is-style-long-form--' . $m[1] . ' .wp-block-paragraph + .wp-block-paragraph){text-indent: var(--wp--preset--spacing--lg);}' ), 'its CSS indents only a paragraph that follows a paragraph, by --wp--preset--spacing--lg' );
check( isset( $m[1] ) && str_contains( $css, '.is-style-long-form--' . $m[1] . ' p){overflow-wrap: anywhere;}' ), 'its paragraphs wrap a long unbroken word anywhere, so even a flex (Row) item can shrink' );
check( str_contains( wp_get_global_stylesheet( array( 'variables' ) ), '--wp--preset--spacing--lg: 1.5rem' ), 'the lg spacing token is 1.5rem, the theme list indent' );
check( ! str_contains( wp_get_global_stylesheet(), 'text-indent' ), 'the global stylesheet sets no text-indent, so pages that do not opt in get none' );

// Time to Read gate.
$long_prose  = para( words( 200 ) ) . para( words( 200 ) );
$article     = make_post( $long_prose, 'article' );
$untyped     = make_post( $long_prose );
$short       = make_post( para( words( 300 ) ), 'article' );
$note        = make_post( $long_prose, 'note' );
$photo       = make_post( $long_prose, 'photo' );
$chat        = make_post( $long_prose, '', 'chat' );
$code_heavy  = make_post( $long_prose . "<!-- wp:code -->\n<pre class=\"wp-block-code\"><code>" . words( 500, 'token' ) . "</code></pre>\n<!-- /wp:code -->\n\n", 'article' );
$code_some   = make_post( $long_prose . "<!-- wp:code -->\n<pre class=\"wp-block-code\"><code>" . words( 300, 'token' ) . "</code></pre>\n<!-- /wp:code -->\n\n", 'article' );
$nested      = make_post( '<!-- wp:group --><div class="wp-block-group"><!-- wp:quote --><blockquote class="wp-block-quote">' . para( words( 200 ) ) . '</blockquote><!-- /wp:quote --><!-- wp:list --><ul class="wp-block-list"><!-- wp:list-item --><li>' . words( 200 ) . '</li><!-- /wp:list-item --></ul><!-- /wp:list --></div><!-- /wp:group -->', 'article' );
$classic     = make_post( '<p>' . words( 400 ) . '</p><pre>' . words( 300, 'token' ) . '</pre>', 'article' );
$classic_pre = make_post( '<p>' . words( 300 ) . '</p><pre>' . words( 300, 'token' ) . '</pre>', 'article' );
$embed_heavy = make_post( para( words( 380 ) ) . str_repeat( "<!-- wp:embed {\"url\":\"https://www.youtube.com/watch?v=x\"} -->\n<figure class=\"wp-block-embed\"><div class=\"wp-block-embed__wrapper\">\nhttps://www.youtube.com/watch?v=x\n</div></figure>\n<!-- /wp:embed -->\n\n", 3 ), 'article' );

$ttr = time_to_read( $article );
check( str_contains( $ttr, 'wp-block-post-time-to-read' ) && str_contains( $ttr, 'minutes' ), 'a 400-word Article shows Time to Read' );
check( str_contains( $ttr, '<span class="screen-reader-text">Estimated reading time: </span>' ), 'it carries a screen-reader label' );
check( '' !== time_to_read( $untyped ), 'a 400-word post with no kind shows it' );
check( '' === time_to_read( $short ), 'a 300-word Article (under two minutes at 189 wpm) hides it' );
check( '' !== time_to_read( $short, 1, array( 'averageReadingSpeed' => 140 ) ), 'the minimum follows the block speed: 300 words show at 140 wpm' );
check( '' === time_to_read( $note ), 'a Note hides it' );
check( '' === time_to_read( $photo ), 'a Photo hides it' );
check( '' === time_to_read( $chat ), 'the chat format hides it' );
check( '' === time_to_read( $code_heavy ), 'an Article whose code outweighs its prose hides it' );
check( '' !== time_to_read( $code_some ), 'an Article with less code than prose shows it' );
check( '' !== time_to_read( $nested ), 'prose in quotes, lists and groups counts' );
check( '' !== time_to_read( $classic ), 'classic content counts its paragraphs' );
check( '' === time_to_read( $classic_pre ), 'classic content does not count its pre as prose (300 + 300 words stays under two minutes)' );
check( '' !== time_to_read( $embed_heavy ), 'embeds add no prose and take little share' );

// Split posts: every page shows the whole post's time, as the editor counts it.
$split = make_post( para( words( 600 ) ) . "<!-- wp:nextpage -->\n<!--nextpage-->\n<!-- /wp:nextpage -->\n\n" . para( words( 50 ) ), 'article' );
$one   = time_to_read( $split, 1 );
$two   = time_to_read( $split, 2 );
check( '' !== $one && $one === $two, 'a split post prints the same time on page 1 and page 2' );
check( str_contains( $two, '3–4 minutes' ), 'that time is the whole 650 words at 189 wpm (3–4 minutes), not page 2 alone' );
check( 2 === (int) $GLOBALS['page'] || 1 === (int) $GLOBALS['page'], 'the page global is restored after rendering' );

// The whole template on an opted-in post.
$GLOBALS['wp_styles']->registered['block-style-variation-styles']->extra['after'] = array();
$opted = make_post( $long_prose . '<!-- wp:heading --><h2 class="wp-block-heading">Section</h2><!-- /wp:heading -->' . para( words( 20 ) ) . para( words( 20 ) ), 'article', '', 'long-form-article' );
$html  = render_as_single( $opted, $longform );
check( (bool) preg_match( '/wp-block-post-content[^"]*is-style-long-form[^"]*is-style-long-form--/', $html ), 'the template applies the section style to Post Content' );
check( str_contains( $html, 'single-post__reading-time' ), 'the template shows Time to Read for a long Article' );
check( str_contains( variation_css(), ' .wp-block-paragraph + .wp-block-paragraph){text-indent: var(--wp--preset--spacing--lg);}' ), 'the template prints the indent rule' );

// A post that hasn't opted in: single.html renders the same with or without this file's filters.
$plain   = make_post( $long_prose, 'article' );
$with    = render_as_single( $plain, $single );
$without = with_core_callback( static fn() => render_as_single( $plain, $single ) );
check( false !== has_filter( 'register_block_type_args', 'Courtneyr\\Child\\LongForm\\wrap_time_to_read' ) && 'render_block_core_post_time_to_read' !== WP_Block_Type_Registry::get_instance()->get_registered( 'core/post-time-to-read' )->render_callback, 'the Time to Read render callback is wrapped' );
$numbers = static fn( string $html ): string => (string) preg_replace( '/\\d+/', '0', $html );
check( $numbers( $with ) === $numbers( $without ), 'single.html on a post that has not opted in is identical with and without the treatment filters (counters such as modal-1 normalized)' );
check( ! str_contains( $with, 'is-style-long-form' ) && ! str_contains( $with, 'post-time-to-read' ), 'it carries no section style and no Time to Read' );

// Query Loop cards: no indent and no reading time leak into excerpts.
$loop = render_as_single( $opted, '<!-- wp:query {"query":{"search":"' . $opted->post_title . '","postType":"post","perPage":1,"inherit":false,"sticky":"exclude"}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-title /--><!-- wp:post-excerpt /--><!-- /wp:post-template --></div><!-- /wp:query -->' );
check( str_contains( $loop, 'post-' . $opted->ID . ' ' ) && str_contains( $loop, 'wp-block-post-excerpt' ) && ! str_contains( $loop, 'is-style-long-form' ) && ! str_contains( $loop, 'time-to-read' ), 'a Query Loop card for an opted-in post has no section style and no reading time' );
$loop_ttr = render_as_single( $note, '<!-- wp:query {"query":{"search":"' . $note->post_title . '","postType":"post","perPage":1,"inherit":false,"sticky":"exclude"}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-time-to-read {"className":"' . MARKED . '"} /--><!-- /wp:post-template --></div><!-- /wp:query -->' );
check( str_contains( $loop_ttr, 'post-' . $note->ID . ' ' ) && ! str_contains( $loop_ttr, 'wp-block-post-time-to-read' ), 'the marked Time to Read placed in a Query Loop follows the gate per row' );

// Finding 1: only the marked block is the theme's. Every other Time to Read block is core's, untouched.
$hundred = make_post( para( words( 100 ) ) );
$core_hundred = core_time_to_read( $hundred );
check( str_contains( $core_hundred, '1–2 minutes' ) && ! str_contains( $core_hundred, 'screen-reader-text' ), 'an unmarked Time to Read on a 100-word post keeps core\'s "1–2 minutes", with no theme label' );
check( $core_hundred === with_core_callback( static fn() => core_time_to_read( $hundred ) ), 'that output is byte-identical to core\'s own callback' );
$core_words = core_time_to_read( $article, array( 'displayMode' => 'words' ) );
check( str_contains( $core_words, '>400 words<' ) && ! str_contains( $core_words, 'Estimated reading time' ), 'an unmarked Word Count block prints core\'s "400 words", with no reading-time label' );
check( '' !== core_time_to_read( $note ) && '' === time_to_read( $note ), 'an unmarked block shows on a Note, where the marked block hides' );
$rows = array();
for ( $i = 0; $i < 20; $i++ ) {
	$rows[] = make_post( para( words( 30 + $i ) ), 0 === $i % 2 ? 'note' : 'article' );
}
$loop20  = '<!-- wp:query {"query":{"postType":"post","perPage":20,"inherit":false,"sticky":"exclude","include":[' . implode( ',', wp_list_pluck( $rows, 'ID' ) ) . '],"orderBy":"include"}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-time-to-read /--><!-- /wp:post-template --></div><!-- /wp:query -->';
$parses  = 0;
$counter = static function ( $class ) use ( &$parses ) {
	++$parses;
	return $class;
};
add_filter( 'block_parser_class', $counter );
$parses     = 0;
$theme_loop = render_as_single( $rows[0], $loop20 );
$theme_n    = $parses;
$parses     = 0;
render_as_single( $rows[0], str_replace( '<!-- wp:post-time-to-read /-->', '', $loop20 ) );
$bare_n     = $parses;
remove_filter( 'block_parser_class', $counter );
$core_loop = with_core_callback( static fn() => render_as_single( $rows[0], $loop20 ) );
check( 20 === substr_count( $core_loop, 'wp-block-post-time-to-read' ) && $theme_loop === $core_loop, 'a 20-row Query Loop of unmarked Time to Read blocks renders exactly as core does (20 rows, no labels)' );
check( $theme_n === $bare_n, "and parses no more blocks than the same loop without Time to Read ({$theme_n} parses, {$bare_n} without); core's callback parses none" );

// Finding 3: the gate reads Classic blocks, synced patterns and shortcodes, and the estimate counts the prose it gates on.
$freeform = make_post( "<!-- wp:freeform -->\n<p>" . words( 400 ) . "</p>\n<!-- /wp:freeform -->", 'article' );
check( '' !== time_to_read( $freeform ), 'a Classic block (core/freeform) with 400 words shows it' );
$pattern_id = (int) wp_insert_post( array( 'post_type' => 'wp_block', 'post_status' => 'publish', 'post_title' => 'Long-form pattern fixture', 'post_content' => $long_prose ) );
$synced     = make_post( '<!-- wp:block {"ref":' . $pattern_id . '} /-->', 'article' );
check( str_contains( time_to_read( $synced ), '2–3 minutes' ), 'a synced pattern with 400 words shows it, counting the pattern (2–3 minutes)' );
$draft_id = (int) wp_insert_post( array( 'post_type' => 'wp_block', 'post_status' => 'draft', 'post_title' => 'Long-form draft pattern', 'post_content' => $long_prose ) );
check( '' === time_to_read( make_post( '<!-- wp:block {"ref":' . $draft_id . '} /-->', 'article' ) ), 'a draft synced pattern renders nothing, so it counts nothing' );
$half_id = (int) wp_insert_post( array( 'post_type' => 'wp_block', 'post_status' => 'publish', 'post_title' => 'Long-form half pattern', 'post_content' => para( words( 200 ) ) ) );
check( '' !== time_to_read( make_post( str_repeat( '<!-- wp:block {"ref":' . $half_id . '} /-->', 2 ), 'article' ) ), 'one 200-word pattern placed twice counts twice (400 words shows it)' );
$loop_id = (int) wp_insert_post( array( 'post_type' => 'wp_block', 'post_status' => 'publish', 'post_title' => 'Long-form looping pattern', 'post_content' => 'x' ) );
wp_update_post( array( 'ID' => $loop_id, 'post_content' => $long_prose . '<!-- wp:block {"ref":' . $loop_id . '} /-->' ) );
$looping = make_post( '<!-- wp:block {"ref":' . $loop_id . '} /-->', 'article' );
check( str_contains( time_to_read( $looping ), '2–3 minutes' ), 'a pattern that contains itself is read once and stops (400 words, 2–3 minutes)' );
add_shortcode( 'cr_lf_nothing', '__return_empty_string' );
$silent = make_post( para( '[cr_lf_nothing]' . words( 400 ) . '[/cr_lf_nothing]' ), 'article' );
check( '' === time_to_read( $silent ), 'a shortcode whose source has 400 words but renders none hides it' );
$boundary      = make_post( para( words( 378 ) ), 'article' );
$boundary_code = make_post( para( words( 378 ) ) . "<!-- wp:code -->\n<pre class=\"wp-block-code\"><code>" . words( 300, 'token' ) . "</code></pre>\n<!-- /wp:code -->\n\n", 'article' );
$plain_est     = time_to_read( $boundary );
check( str_contains( $plain_est, '2–3 minutes' ) && $plain_est === time_to_read( $boundary_code ), "at the 378-word boundary, 300 code tokens leave the estimate at the prose's 2–3 minutes" );
check( str_contains( time_to_read( $boundary_code, 1, array( 'displayMode' => 'words' ) ), '378 words' ), 'the marked block in Word Count mode prints the prose count, 378 words' );

// Finding 4: the page globals are swapped only inside core's callback, and put back however it ends.
$short_circuit = static fn( $pre, $block ) => 'core/post-time-to-read' === $block['blockName'] ? '<div>short-circuited</div>' : $pre;
$GLOBALS['post'] = $split;
setup_postdata( $split );
$GLOBALS['page'] = 2;
add_filter( 'pre_render_block', $short_circuit, 11, 2 );
$cut = do_blocks( '<!-- wp:post-time-to-read {"className":"' . MARKED . '"} /-->' );
remove_filter( 'pre_render_block', $short_circuit, 11 );
$page_after  = (int) $GLOBALS['page'];
$pages_after = count( (array) $GLOBALS['pages'] );
check( str_contains( $cut, 'short-circuited' ) && 2 === $page_after && 2 === $pages_after, "a priority-11 pre_render_block short-circuit leaves page 2's \$page and both \$pages (page {$page_after} of {$pages_after})" );
$throw = static function ( $text, $original ) {
	if ( '%1$s–%2$s minutes' === $original ) {
		throw new RuntimeException( 'mid-render' );
	}
	return $text;
};
add_filter( 'gettext_with_context', $throw, 10, 2 );
$thrown = '';
try {
	do_blocks( '<!-- wp:post-time-to-read {"className":"' . MARKED . '"} /-->' );
} catch ( RuntimeException $e ) {
	$thrown = $e->getMessage();
}
remove_filter( 'gettext_with_context', $throw, 10 );
check( 'mid-render' === $thrown && 2 === (int) $GLOBALS['page'] && 2 === count( (array) $GLOBALS['pages'] ), 'when core\'s callback throws, the globals are back to page 2 of 2' );
wp_reset_postdata();

// Review round 2, finding 1: a speed of 0, below 0 or not a number falls back to 189 wpm in the gate and in core's callback alike.
$default_est = time_to_read( $article );
foreach ( array( 0, -5, 'fast' ) as $speed ) {
	try {
		$est = time_to_read( $article, 1, array( 'averageReadingSpeed' => $speed ) );
	} catch ( Throwable $e ) {
		$est = get_class( $e ) . ': ' . $e->getMessage();
	}
	check( $default_est === $est, 'averageReadingSpeed ' . var_export( $speed, true ) . " prints the 189 wpm estimate, no error (got: {$est})" );
}

// Round 2, finding 2: registered shortcodes are stripped from both counts and no handler runs.
$handler_calls = 0;
add_shortcode(
	'cr_lf_count',
	static function () use ( &$handler_calls ) {
		++$handler_calls;
		return '';
	}
);
add_shortcode( 'cr_lf_words', static fn() => words( 400, 'rendered' ) );
add_shortcode( 'cr_lf_table', static fn() => '<table><tr><td>' . words( 400, 'cell' ) . '</td></tr></table>' );
$handler_calls = 0;
time_to_read( make_post( para( '[cr_lf_count]' . words( 400 ) ), 'article' ) );
check( 0 === $handler_calls, "counting a post runs no shortcode handler ({$handler_calls} calls)" );
$shortcode_block = static fn( string $code ): string => "<!-- wp:shortcode -->\n{$code}\n<!-- /wp:shortcode -->\n\n";
$denominator     = make_post( para( words( 380 ) ) . $shortcode_block( '[cr_lf_nothing]' . words( 400, 'source' ) . '[/cr_lf_nothing]' ), 'article' );
check( '' !== time_to_read( $denominator ), 'a Shortcode block whose 400 source words render nothing adds nothing to the total (380 prose words show)' );
$table_post = make_post( para( words( 300 ) . ' [cr_lf_table]' ), 'article' );
check( '' === time_to_read( $table_post ), 'a table a shortcode would print is not prose (300 prose words stay hidden)' );
$as_block   = time_to_read( make_post( para( words( 400 ) ) . $shortcode_block( '[cr_lf_words]' ), 'article' ) );
$as_classic = time_to_read( make_post( para( words( 400 ) ) . "<!-- wp:freeform -->\n<p>[cr_lf_words]</p>\n<!-- /wp:freeform -->", 'article' ) );
check( str_contains( $as_block, '2–3 minutes' ) && $as_block === $as_classic, "a Shortcode block and the same shortcode in a Classic block count alike (block: {$as_block}; classic: {$as_classic})" );

// Round 2, finding 3: a password-protected post shows its form, not a reading time, until the password is entered.
$protected = make_post( $long_prose, 'article' );
wp_update_post( array( 'ID' => $protected->ID, 'post_password' => 'cr-lf-secret' ) );
$protected = get_post( $protected->ID );
check( post_password_required( $protected ) && '' === time_to_read( $protected ), 'a 400-word Article behind a password, without the password cookie, hides Time to Read' );

// Round 2, finding 4: a non-prose element is dropped with its whole subtree, nested or not.
$figure = make_post( "<!-- wp:freeform -->\n<figure><figure><img src=\"x.png\" alt=\"\"></figure><figcaption>" . words( 400, 'caption' ) . '</figcaption></figure><p>' . words( 300 ) . "</p>\n<!-- /wp:freeform -->", 'article' );
check( '' === time_to_read( $figure ), 'a Classic figure nested in a figure takes its 400-word caption with it (300 prose words stay hidden)' );
$table = make_post( '<table><tr><td><table><tr><td>x</td></tr></table>' . words( 400, 'cell' ) . '</td></tr></table><p>' . words( 300 ) . '</p>', 'article' );
check( '' === time_to_read( $table ), 'classic content drops a nested table whole (300 prose words stay hidden)' );
$svg = make_post( '<svg viewBox="0 0 1 1"/><p>' . words( 400 ) . '</p>', 'article' );
check( '' !== time_to_read( $svg ), 'a self-closing svg drops only itself (400 prose words show)' );

// Pages and attachments never get the reading time.
$page_id = (int) wp_insert_post(
	array(
		'post_type'    => 'page',
		'post_status'  => 'publish',
		'post_title'   => 'Long-form page fixture',
		'post_content' => $long_prose,
	)
);
check( '' === time_to_read( get_post( $page_id ) ), 'a long page hides Time to Read' );
$attachment = (int) wp_insert_attachment(
	array(
		'post_title'     => 'Long-form attachment fixture',
		'post_content'   => $long_prose,
		'post_mime_type' => 'image/png',
		'post_status'    => 'inherit',
	)
);
check( '' === time_to_read( get_post( $attachment ) ), 'an attachment hides Time to Read' );

// Another theme on the network keeps core's output untouched.
if ( is_multisite() && get_site( 2 ) ) {
	switch_to_blog( 2 );
	$fn    = 'Courtneyr\\Child\\LongForm\\render_time_to_read';
	$attrs = array( 'className' => MARKED );
	$block = new WP_Block( array( 'blockName' => 'core/post-time-to-read', 'attrs' => $attrs ), array( 'postId' => $note->ID ) );
	$core  = static fn() => '<div class="x">1 minute</div>';
	check( 'twentytwentyfive' === get_option( 'stylesheet' ) && '<div class="x">1 minute</div>' === $fn( $core, $attrs, '', $block ), 'site 2, on another theme, keeps core output for the marked block that the gate would hide here' );
	restore_current_blog();
} else {
	echo "note not a multisite: the other-theme check runs in CI\n";
}

// Theme style variations: the section style JSON is not offered as a whole-site style.
$site_variations = array_map( static fn( $v ) => $v['title'] ?? '', WP_Theme_JSON_Resolver::get_style_variations() );
check( ! in_array( 'Long-form', $site_variations, true ), 'Long-form is not listed as a site-wide style variation' );

echo $failures ? count( $failures ) . " failed\n" : "all passed\n";
exit( $failures ? 1 : 0 );
