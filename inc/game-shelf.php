<?php
/**
 * Games: the game shelf, and the game fact board play cards read.
 *
 * Post Kinds owns the data. `\PKIW\Catalog_Collection::render()` prints the
 * game_ref snapshots of public activity posts only, so a private or
 * password-protected record never reaches it. The theme places those items
 * inside a cabinet group and checks every link before it does: any catalog
 * post type, relative URL or own-site URL drops the whole shelf.
 *
 * Board play cards read the classification and snapshot title from a
 * `cr_game` fact added through `pkiw_kind_facts`, which runs only for posts
 * Post Kinds already cleared for display.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\GameShelf;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Class on the section group that holds the heading and the cabinet. */
const SECTION_CLASS = 'cr-game-shelf';

/** Class on the inner cabinet group the items fill. */
const CABINET_CLASS = 'cr-game-shelf__cabinet';

/** Exact wrapper `Catalog_Collection::render()` prints around its items. */
const QUERY_OPEN = '<div class="pkiw-collection pkiw-collection--query">';

/** Fact key the theme adds to a play's facts. */
const GAME_FACT = 'cr_game';

/**
 * Add a play's game classification and snapshot title to its facts.
 *
 * Post Kinds applies `pkiw_kind_facts` only after its visibility check, so a
 * hidden or password-protected play never gets here. The game_ref goes
 * through `\PKIW\Game_Ref::sanitize()`; the catalog link is left out.
 *
 * @param mixed $facts   Facts from the kind's reader.
 * @param mixed $post_id Post ID.
 * @param mixed $kind    Kind slug.
 * @return mixed Facts, with `cr_game` for a play.
 */
function add_game_fact( $facts, $post_id, $kind ) {
	if ( 'play' !== $kind || ! is_array( $facts ) || array() === $facts || ! class_exists( '\\PKIW\\Game_Ref' ) ) {
		return $facts;
	}

	$ref   = \PKIW\Game_Ref::sanitize( get_post_meta( (int) $post_id, \PKIW\Game_Ref::META_KEY, true ) );
	$title = $ref['snapshot']['title'] ?? '';

	$facts[ GAME_FACT ] = array(
		'classification' => is_string( $ref['classification'] ?? null ) ? $ref['classification'] : '',
		'title'          => is_string( $title ) ? trim( wp_strip_all_tags( $title ) ) : '',
	);

	return $facts;
}
add_filter( 'pkiw_kind_facts', __NAMESPACE__ . '\\add_game_fact', 10, 3 );

/** Attributes that carry a URL in the plugin's item markup. */
const URL_ATTRIBUTES = array( 'href', 'src', 'srcset', 'action', 'cite', 'poster', 'formaction', 'data-src', 'xlink:href' );

/**
 * Whether a parsed block's className holds a class token.
 *
 * @param array<string, mixed> $block Parsed block.
 * @param string               $token Class token.
 * @return bool
 */
function has_class_token( array $block, string $token ): bool {
	$class_name = $block['attrs']['className'] ?? '';
	if ( ! is_string( $class_name ) ) {
		return false;
	}

	return in_array( $token, explode( ' ', $class_name ), true );
}

/**
 * Hosts that belong to this site: home, site and uploads.
 *
 * @return string[] Lowercase host names.
 */
function own_hosts(): array {
	$urls = array( home_url( '/' ), site_url( '/' ) );
	if ( function_exists( 'wp_get_upload_dir' ) ) {
		$uploads = wp_get_upload_dir();
		$urls[]  = (string) ( $uploads['baseurl'] ?? '' );
	}

	$hosts = array();
	foreach ( $urls as $url ) {
		$host = wp_parse_url( $url, PHP_URL_HOST );
		if ( is_string( $host ) && '' !== $host ) {
			$host    = strtolower( $host );
			$hosts[] = $host;
			$hosts[] = str_starts_with( $host, 'www.' ) ? substr( $host, 4 ) : 'www.' . $host;
		}
	}

	return array_values( array_unique( $hosts ) );
}

/**
 * Whether one URL is an absolute http(s) link to another site.
 *
 * @param string   $url   URL from the plugin's markup.
 * @param string[] $hosts This site's hosts.
 * @return bool
 */
function is_external_url( string $url, array $hosts ): bool {
	$url = trim( $url );
	if ( '' === $url || str_contains( $url, '\\' ) || null !== wp_parse_url( $url, PHP_URL_USER ) || null !== wp_parse_url( $url, PHP_URL_PASS ) ) {
		return false;
	}
	$scheme = wp_parse_url( $url, PHP_URL_SCHEME );
	if ( ! is_string( $scheme ) || ! in_array( strtolower( $scheme ), array( 'http', 'https' ), true ) ) {
		return false;
	}

	$raw_host = wp_parse_url( $url, PHP_URL_HOST );
	$host     = is_string( $raw_host ) ? rtrim( strtolower( $raw_host ), '.' ) : '';
	return '' !== $host && ! in_array( $host, $hosts, true );
}

/**
 * Every URL in one attribute value; srcset lists several.
 *
 * @param string $name  Attribute name.
 * @param string $value Attribute value.
 * @return string[]
 */
function attribute_urls( string $name, string $value ): array {
	if ( 'srcset' !== $name ) {
		return array( $value );
	}

	$urls = array();
	foreach ( explode( ',', $value ) as $candidate ) {
		$candidate = trim( $candidate );
		$url       = substr( $candidate, 0, strcspn( $candidate, " \t\n\r\f" ) );
		if ( '' !== $url ) {
			$urls[] = $url;
		}
	}

	return $urls;
}

/**
 * Normalize semicolon-less HTML numeric entities (such as `&#95game` or
 * `&#x5fgame`) so `html_entity_decode()` decodes them the way browsers do,
 * without adding a regex call.
 *
 * @param string $text Raw or partially decoded markup.
 * @return string Text with semicolons added to numeric character references.
 */
function normalize_numeric_entities( string $text ): string {
	$out    = '';
	$offset = 0;
	$len    = strlen( $text );
	while ( $offset < $len ) {
		$pos = strpos( $text, '&#', $offset );
		if ( false === $pos ) {
			$out .= substr( $text, $offset );
			break;
		}
		$out  .= substr( $text, $offset, $pos - $offset );
		$start = $pos + 2;
		$hex   = $start < $len && ( 'x' === $text[ $start ] || 'X' === $text[ $start ] );
		$cur   = $hex ? $start + 1 : $start;
		$chars = $hex ? '0123456789abcdefABCDEF' : '0123456789';
		$span  = strspn( $text, $chars, $cur );
		if ( $span > 0 ) {
			$digits = substr( $text, $cur, $span );
			$code   = $hex ? hexdec( $digits ) : (int) $digits;
			$end    = $cur + $span;
			if ( $end < $len && ';' === $text[ $end ] ) {
				++$end;
			}
			$out   .= ( $code > 0 && $code <= 0x10FFFF ) ? '&#' . $code . ';' : substr( $text, $pos, $end - $pos );
			$offset = $end;
			continue;
		}
		$out   .= '&#';
		$offset = $start;
	}

	return $out;
}

/**
 * Take the items out of the plugin's live-query markup, or '' to drop the shelf.
 *
 * Fails closed: an unexpected wrapper, markup after it, any catalog post type
 * and any link that isn't an absolute link to another site all return ''.
 *
 * @param string $html Output of `Catalog_Collection::render()`.
 * @return string Item markup, or ''.
 */
function query_items( string $html ): string {
	$html = trim( $html );
	if ( '' === $html || ! str_starts_with( $html, QUERY_OPEN ) || ! str_ends_with( $html, '</div>' ) ) {
		return '';
	}
	$decoded = $html;
	for ( $i = 0; $i < 3; $i++ ) {
		$next = rawurldecode( html_entity_decode( normalize_numeric_entities( $decoded ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
		if ( $next === $decoded ) {
			break;
		}
		$decoded = $next;
	}
	if ( false !== stripos( $html, 'gc_game' ) || false !== stripos( $decoded, 'gc_game' ) ) {
		return '';
	}

	$hosts = own_hosts();
	$tags  = new \WP_HTML_Tag_Processor( $html );
	$depth = 0;
	$ended = false;
	while ( $tags->next_tag( array( 'tag_closers' => 'visit' ) ) ) {
		if ( $ended ) {
			return '';
		}
		if ( 'DIV' === $tags->get_tag() ) {
			$depth += $tags->is_tag_closer() ? -1 : 1;
			$ended  = 0 === $depth;
		}
		if ( $tags->is_tag_closer() ) {
			continue;
		}
		$style = (string) $tags->get_attribute( 'style' );
		if ( '' !== $style ) {
			$compact_style = str_replace( array( ' ', "\t", "\n", "\r", "\f" ), '', strtolower( $style ) );
			if ( str_contains( $style, '\\' ) || str_contains( $compact_style, 'url(' ) || str_contains( $compact_style, 'image-set(' ) ) {
				return '';
			}
		}
		foreach ( URL_ATTRIBUTES as $name ) {
			$value = $tags->get_attribute( $name );
			if ( null === $value || true === $value ) {
				continue;
			}
			foreach ( attribute_urls( $name, (string) $value ) as $url ) {
				if ( ! is_external_url( $url, $hosts ) ) {
					return '';
				}
			}
		}
	}
	if ( ! $ended ) {
		return '';
	}

	return trim( substr( $html, strlen( QUERY_OPEN ), -strlen( '</div>' ) ) );
}

/**
 * Fill the shelf's cabinet group with the live catalog query.
 *
 * The items become direct children of the cabinet group, so the existing
 * `is-style-cr-cabinet` paint reaches them. On page 2 or later, with no plugin,
 * no public record or any failed check, the group renders nothing.
 *
 * @param string               $html  Rendered group HTML.
 * @param array<string, mixed> $block Parsed block.
 * @return string
 */
function fill_cabinet( string $html, array $block ): string {
	if ( ! has_class_token( $block, CABINET_CLASS ) ) {
		return $html;
	}
	// Page 1 only: the query reads up to 3,000 posts on each uncached view.
	if ( is_paged() || ! class_exists( '\\PKIW\\Catalog_Collection' ) ) {
		return '';
	}

	/**
	 * Filter the live-query filter the game shelf passes to Post Kinds.
	 *
	 * An empty array asks for every public record. Post Kinds normalizes the
	 * value through `Catalog_Collection::filter()`.
	 *
	 * @param array<string, mixed> $filter Catalog query filter.
	 */
	$filter = apply_filters( 'courtneyr_child_game_shelf_filter', array() );
	$items  = query_items( (string) \PKIW\Catalog_Collection::render( $filter, 3 ) );
	$close  = strrpos( $html, '</div>' );
	if ( '' === $items || false === $close ) {
		return '';
	}

	if ( function_exists( '\\Courtneyr\\Child\\Collection\\enqueue_style' ) ) {
		\Courtneyr\Child\Collection\enqueue_style();
	}

	return substr( $html, 0, $close ) . $items . substr( $html, $close );
}
add_filter( 'render_block_core/group', __NAMESPACE__ . '\\fill_cabinet', 10, 2 );

/**
 * Drop the whole shelf section, heading included, once its cabinet is empty.
 *
 * Inner blocks render first, so an emptied cabinet is already gone here.
 *
 * @param string               $html  Rendered group HTML.
 * @param array<string, mixed> $block Parsed block.
 * @return string
 */
function drop_empty_section( string $html, array $block ): string {
	if ( ! has_class_token( $block, SECTION_CLASS ) ) {
		return $html;
	}

	return str_contains( $html, CABINET_CLASS ) ? $html : '';
}
add_filter( 'render_block_core/group', __NAMESPACE__ . '\\drop_empty_section', 10, 2 );
