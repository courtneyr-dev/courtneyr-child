<?php
/**
 * `CR_WP_SITE=<root> CR_WP_URL=<url> php tests/php/core-block-markup-test.php`:
 * the theme's filters still find what they look for in core's own block HTML.
 *
 * Each filter matches core's markup by class or tag and leaves it alone when
 * nothing matches, so a WordPress release that renames one would drop an
 * accessible name or an icon without an error. Every block here is rendered by
 * the site's WordPress, never by a stand-in.
 *
 * CR_WP_SITE is a WordPress root whose main site runs this theme as
 * `courtneyr-child` with Post Kinds for IndieWeb active. Everything the test
 * writes is rolled back. Exits 2 without a site.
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

$_SERVER['HTTP_HOST']   = (string) parse_url( $url, PHP_URL_HOST ) . ( parse_url( $url, PHP_URL_PORT ) ? ':' . parse_url( $url, PHP_URL_PORT ) : '' );
$_SERVER['REQUEST_URI'] = (string) ( parse_url( $url, PHP_URL_PATH ) ?: '/' );
$_SERVER['SERVER_NAME'] = (string) parse_url( $url, PHP_URL_HOST );
define( 'WP_USE_THEMES', false );
require $site . '/wp-load.php';
require __DIR__ . '/lib/html-dom.php';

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

if ( 'courtneyr-child' !== get_option( 'stylesheet' ) || ! taxonomy_exists( 'kind' ) ) {
	echo "FAIL the site must run courtneyr-child with Post Kinds for IndieWeb active\n";
	exit( 1 );
}

$GLOBALS['wpdb']->query( 'START TRANSACTION' );
register_shutdown_function( static fn() => $GLOBALS['wpdb']->query( 'ROLLBACK' ) );
wp_set_current_user( 0 );

/** The text of the first match, or null when nothing matches. */
function text_of( object $context, string $selector ): ?string {
	$node = cr_html_one( $context, $selector );
	return $node ? trim( (string) $node->textContent ) : null;
}

/** Whether an element carries a class. */
function has_class( ?object $node, string $class ): bool {
	return $node && in_array( $class, preg_split( '/\s+/', (string) cr_html_attr( $node, 'class' ) ), true );
}

/** A published note at a fixed time. */
function note( string $title, string $date ): int {
	$id = (int) wp_insert_post(
		array(
			'post_type'     => 'post',
			'post_status'   => 'publish',
			'post_title'    => $title,
			'post_content'  => '<!-- wp:paragraph --><p>Body.</p><!-- /wp:paragraph -->',
			'post_date'     => $date,
			'post_date_gmt' => $date,
		)
	);
	wp_set_object_terms( $id, 'note', 'kind' );
	update_post_meta( $id, '_pkiw_surface', 'stream' );
	clean_post_cache( $id );
	return $id;
}

// inc/gallery-zine.php: names on core's lightbox buttons before an image opens.
$image   = '<!-- wp:image {"id":1,"lightbox":{"enabled":true}} --><figure class="wp-block-image"><img src="https://example.org/a.png" alt="A"/></figure><!-- /wp:image -->';
$gallery = cr_html_parse( do_blocks( '<!-- wp:gallery --><figure class="wp-block-gallery has-nested-images">' . $image . $image . '</figure><!-- /wp:gallery -->' ) );
$names   = array_map( static fn( object $button ) => cr_html_attr( $button, 'aria-label' ), cr_html_all( $gallery, 'button.lightbox-trigger' ) );
check( array( 'Enlarge', 'Enlarge' ) === $names, 'gallery: each image\'s lightbox button is named Enlarge (' . json_encode( $names ) . ')' );

ob_start();
do_action( 'wp_footer' );
$footer = cr_html_parse( (string) ob_get_clean() );
check( 1 === count( cr_html_all( $footer, '.wp-lightbox-overlay' ) ), 'lightbox: the footer prints one overlay' );
$buttons = array(
	'Close'    => '.wp-lightbox-close-button',
	'Previous' => '.wp-lightbox-navigation-button-prev',
	'Next'     => '.wp-lightbox-navigation-button-next',
);
foreach ( $buttons as $name => $selector ) {
	$button = cr_html_one( $footer, ".wp-lightbox-overlay button$selector" );
	$id     = $button ? (string) cr_html_attr( $button, 'aria-labelledby' ) : '';
	$label  = '' !== $id ? text_of( $footer, "#$id" ) : null;
	check( $name === $label, "lightbox: core's $name button points at the name $name (" . json_encode( $label ) . ')' );
}

// inc/social-services.php: the footer's services core has no icon for.
preg_match_all( '#<!-- wp:social-link \{[^}]*"service":"chain"[^}]*\} /-->#', (string) file_get_contents( dirname( __DIR__, 2 ) . '/parts/footer.html' ), $links );
$icons = \Courtneyr\Child\SocialServices\get_custom_services();
check( count( $icons ) === count( $links[0] ), 'social links: the footer has one link for each custom service (' . count( $links[0] ) . ')' );
$list = cr_html_parse( do_blocks( '<!-- wp:social-links --><ul class="wp-block-social-links">' . implode( '', $links[0] ) . '</ul><!-- /wp:social-links -->' ) );
foreach ( $icons as $slug => $service ) {
	$item = cr_html_one( $list, "li.wp-social-link-$slug" );
	check( $item && $service['label'] === text_of( $item, 'a' ), "social links: the $slug link is named {$service['label']}" );
	$path = $item ? cr_html_one( $item, 'svg path' ) : null;
	check( $path && str_contains( $service['svg'], 'd="' . cr_html_attr( $path, 'd' ) . '"' ) && 1 === count( cr_html_all( $item, 'svg' ) ), "social links: the $slug link shows its own icon, not core's chain" );
}

// inc/a11y-output.php: "Aside posts", not "Aside", in the Browse all list.
$aside = note( 'Aside', '2001-03-01 04:05:06' );
set_post_format( $aside, 'aside' );
preg_match( '#<!-- wp:categories \{[^}]*"taxonomy":"post_format"[^}]*\} /-->#', (string) file_get_contents( dirname( __DIR__, 2 ) . '/patterns/cr-browse-all.php' ), $categories );
$formats = cr_html_parse( do_blocks( $categories[0] ?? '' ) );
$format  = cr_html_one( $formats, 'li.cat-item a' );
check( $format && 'Aside posts' === trim( (string) $format->textContent ) && 'posts' === text_of( $format, '.screen-reader-text' ), 'post formats: the Aside link is named "Aside posts" (' . json_encode( $format ? trim( (string) $format->textContent ) : null ) . ')' );

// inc/a11y-output.php: a comment avatar is decoration, and none is better than a broken one.
$comment = (int) wp_insert_comment(
	array(
		'comment_post_ID'      => $aside,
		'comment_author'       => 'Ada',
		'comment_author_email' => 'ada@example.org',
		'comment_content'      => 'Hello.',
		'comment_approved'     => 1,
	)
);
/** A comment's avatar block. */
$avatar = static fn( array $attrs = array() ) => ( new WP_Block(
	array(
		'blockName'    => 'core/avatar',
		'attrs'        => $attrs,
		'innerBlocks'  => array(),
		'innerHTML'    => '',
		'innerContent' => array(),
	),
	array( 'commentId' => $comment )
) )->render();
$img = cr_html_one( cr_html_parse( $avatar() ), 'img' );
check( $img && '' === cr_html_attr( $img, 'alt' ) && 'true' === cr_html_attr( $img, 'aria-hidden' ), 'avatar: beside the commenter\'s name it has an empty alt and is hidden from assistive technology' );
// esc_url() empties an address it doesn't allow, and core still prints the image.
$bad_url = static fn( $args ) => array_merge( (array) $args, array( 'url' => 'unusable:avatar' ) );
add_filter( 'pre_get_avatar_data', $bad_url );
check( str_contains( (string) get_avatar( $comment ), "src=''" ), 'avatar: core prints an empty src for an unusable address' );
check( ! str_contains( $avatar(), '<img' ), 'avatar: the theme drops the image with an empty src' );
remove_filter( 'pre_get_avatar_data', $bad_url );

// inc/nav.php: the adjacent post's title is hidden visually but stays in the link's name.
$older   = note( 'Older note', '2001-02-03 04:05:06' );
$current = note( 'Current note', '2001-02-04 04:05:06' );
$newer   = note( '', '2001-02-05 04:05:06' );
global $wp_query, $wp_the_query, $_wp_current_template_id, $_wp_current_template_content;
$wp_query                     = new WP_Query( array( 'p' => $current ) );
$wp_the_query                 = $wp_query;
$_wp_current_template_id      = get_stylesheet() . '//single';
$_wp_current_template_content = (string) file_get_contents( dirname( __DIR__, 2 ) . '/templates/single.html' );
$single                       = cr_html_parse( get_the_block_template_html() );
$titles                       = array(
	'previous' => 'Older note',
	'next'     => \Courtneyr\Child\Nav\kind_date_name( get_post( $newer ) ),
);
foreach ( $titles as $type => $title ) {
	$span = cr_html_one( $single, ".cr-post-nav .post-navigation-link-$type a .post-navigation-link__title" );
	check( $span && $title === trim( (string) $span->textContent ), "post navigation: the $type link's name includes \"$title\" (" . json_encode( $span ? trim( (string) $span->textContent ) : null ) . ')' );
	check( has_class( $span, 'screen-reader-text' ), "post navigation: the $type post's title is visually hidden" );
}

// inc/interactivity.php: a Page List inside the menu sits in a list item, as a list requires.
wp_insert_post(
	array(
		'post_type'   => 'page',
		'post_status' => 'publish',
		'post_title'  => 'Page',
	)
);
$menu   = cr_html_parse( do_blocks( '<!-- wp:navigation {"overlayMenu":"never"} --><!-- wp:page-list /--><!-- /wp:navigation -->' ) );
$pages  = cr_html_one( $menu, 'ul.wp-block-page-list' );
$parent = $pages ? strtolower( $pages->parentNode->nodeName ) : null;
check( 'li' === $parent, 'navigation: a Page List is wrapped in a list item (' . json_encode( $parent ) . ')' );

if ( $failures ) {
	echo count( $failures ), " failed\n";
	exit( 1 );
}
echo "all passed\n";
