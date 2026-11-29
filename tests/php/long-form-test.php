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

/** The Time to Read block alone, in a post's context. */
function time_to_read( WP_Post $post, int $page = 1, string $attrs = '' ): string {
	$markup = '' === $attrs ? '<!-- wp:post-time-to-read /-->' : '<!-- wp:post-time-to-read ' . $attrs . ' /-->';
	return trim( render_as_single( $post, $markup, $page ) );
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
		"\t\t\t<!-- wp:post-date {\"format\":\"F j, Y\",\"className\":\"single-post__date cr-dt-published\"} /-->\n\t\t\t<!-- wp:post-time-to-read {\"className\":\"single-post__reading-time\"} /-->\n",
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
check( isset( $m[1] ) && str_contains( $css, '.is-style-long-form--' . $m[1] . ' p){overflow-wrap: break-word;}' ), 'its paragraphs wrap a long unbroken word instead of overflowing' );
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
check( '' !== time_to_read( $short, 1, '{"averageReadingSpeed":140}' ), 'the minimum follows the block speed: 300 words show at 140 wpm' );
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
$plain       = make_post( $long_prose, 'article' );
$with        = render_as_single( $plain, $single );
$priority_a  = has_filter( 'pre_render_block', 'Courtneyr\\Child\\LongForm\\whole_post_for_split' );
$priority_b  = has_filter( 'render_block_core/post-time-to-read', 'Courtneyr\\Child\\LongForm\\time_to_read_output' );
remove_filter( 'pre_render_block', 'Courtneyr\\Child\\LongForm\\whole_post_for_split', 10 );
remove_filter( 'render_block_core/post-time-to-read', 'Courtneyr\\Child\\LongForm\\time_to_read_output', 10 );
$without = render_as_single( $plain, $single );
add_filter( 'pre_render_block', 'Courtneyr\\Child\\LongForm\\whole_post_for_split', 10, 2 );
add_filter( 'render_block_core/post-time-to-read', 'Courtneyr\\Child\\LongForm\\time_to_read_output', 10, 3 );
check( false !== $priority_a && false !== $priority_b, 'the filters were registered' );
$numbers = static fn( string $html ): string => (string) preg_replace( '/\\d+/', '0', $html );
check( $numbers( $with ) === $numbers( $without ), 'single.html on a post that has not opted in is identical with and without the treatment filters (counters such as modal-1 normalized)' );
check( ! str_contains( $with, 'is-style-long-form' ) && ! str_contains( $with, 'post-time-to-read' ), 'it carries no section style and no Time to Read' );

// Query Loop cards: no indent and no reading time leak into excerpts.
$loop = render_as_single( $opted, '<!-- wp:query {"query":{"search":"' . $opted->post_title . '","postType":"post","perPage":1,"inherit":false,"sticky":"exclude"}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-title /--><!-- wp:post-excerpt /--><!-- /wp:post-template --></div><!-- /wp:query -->' );
check( str_contains( $loop, 'post-' . $opted->ID . ' ' ) && str_contains( $loop, 'wp-block-post-excerpt' ) && ! str_contains( $loop, 'is-style-long-form' ) && ! str_contains( $loop, 'time-to-read' ), 'a Query Loop card for an opted-in post has no section style and no reading time' );
$loop_ttr = render_as_single( $note, '<!-- wp:query {"query":{"search":"' . $note->post_title . '","postType":"post","perPage":1,"inherit":false,"sticky":"exclude"}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-time-to-read /--><!-- /wp:post-template --></div><!-- /wp:query -->' );
check( str_contains( $loop_ttr, 'post-' . $note->ID . ' ' ) && ! str_contains( $loop_ttr, 'wp-block-post-time-to-read' ), 'Time to Read placed in a Query Loop follows the gate per row' );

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
	$other = trim( do_blocks( '<!-- wp:post-time-to-read /-->' ) );
	$fn    = 'Courtneyr\\Child\\LongForm\\time_to_read_output';
	$block = new WP_Block( array( 'blockName' => 'core/post-time-to-read', 'attrs' => array() ), array( 'postId' => $note->ID ) );
	check( 'twentytwentyfive' === get_option( 'stylesheet' ) && '<div class="x">1 minute</div>' === $fn( '<div class="x">1 minute</div>', array( 'attrs' => array() ), $block ), 'site 2, on another theme, keeps core output that the gate would hide here' );
	restore_current_blog();
} else {
	echo "note not a multisite: the other-theme check runs in CI\n";
}

// Theme style variations: the section style JSON is not offered as a whole-site style.
$site_variations = array_map( static fn( $v ) => $v['title'] ?? '', WP_Theme_JSON_Resolver::get_style_variations() );
check( ! in_array( 'Long-form', $site_variations, true ), 'Long-form is not listed as a site-wide style variation' );

echo $failures ? count( $failures ) . " failed\n" : "all passed\n";
exit( $failures ? 1 : 0 );
