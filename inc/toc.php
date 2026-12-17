<?php
/**
 * Yoast table of contents: zine presentation, and no ✦ list marker when
 * every entry already opens with an emoji.
 *
 * Courtney asked on 2026-11-04 for the table of contents to drop its
 * visible bullets when the headings carry emoji ("it looks like double
 * emoji") and to look like the rest of the zine. Merge Conflicts posts put
 * one emoji at the start of every H2 and H3, so Yoast's list repeats a ✦
 * marker in front of an emoji on every line.
 *
 * Architecture: the block is Yoast's, so there's no Ollie primitive to
 * reuse. A block style was rejected because a style can't tell whether the
 * headings start with emoji. Selected: small integration PHP that adds two
 * classes through the HTML API and loads one sheet (cr-toc.css) only on
 * pages that render the block.
 *
 * Courtney chose on 2026-12-01 to collapse a Blog article's contents
 * behind a disclosure wherever the side rail doesn't show (below 80rem,
 * tablets included), closed by default and in the core Details block's
 * look. disclose() puts the entries in a native details element whose
 * summary holds the heading, so it opens with no script. At 80rem and up
 * the same markup is the always-open rail: cr-toc.css shows the entries
 * from first paint, and cr-toc.js sets the open attribute so the state
 * a screen reader announces matches. One markup serves both widths.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

namespace Courtneyr\Child\Toc;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const HANDLE      = 'courtneyr-toc';
const SCRIPT      = 'courtneyr-toc-rail';
const YOAST_BLOCK = 'yoast-seo/table-of-contents';
const TOC_OPEN    = '<!-- cr-blog-toc:open -->';
const TOC_CLOSE   = '<!-- cr-blog-toc:close -->';

/**
 * Code point ranges that open an emoji in heading text: the pictograph and
 * symbol planes, dingbats, miscellaneous symbols and technical, arrows, and
 * the single symbols that take an emoji presentation (©, ®, ‼, ⁉, ™, ℹ, Ⓜ,
 * 〰, 〽, ㊗, ㊙). A plain letter, digit or punctuation mark never matches.
 */
const EMOJI_RANGES = array(
	array( 0x1F000, 0x1FAFF ),
	array( 0x2600, 0x27BF ),
	array( 0x2300, 0x23FF ),
	array( 0x2B00, 0x2BFF ),
	array( 0x2190, 0x21FF ),
	array( 0x25A0, 0x25FF ),
	array( 0x00A9, 0x00A9 ),
	array( 0x00AE, 0x00AE ),
	array( 0x203C, 0x203C ),
	array( 0x2049, 0x2049 ),
	array( 0x2122, 0x2122 ),
	array( 0x2139, 0x2139 ),
	array( 0x24C2, 0x24C2 ),
	array( 0x3030, 0x3030 ),
	array( 0x303D, 0x303D ),
	array( 0x3297, 0x3297 ),
	array( 0x3299, 0x3299 ),
);

/**
 * Register the table of contents sheet and the rail's script.
 */
function register_style(): void {
	wp_register_style( HANDLE, COURTNEYR_CHILD_URI . '/assets/css/cr-toc.css', array(), COURTNEYR_CHILD_VERSION );
	wp_register_script(
		SCRIPT,
		COURTNEYR_CHILD_URI . '/assets/js/cr-toc.js',
		array(),
		COURTNEYR_CHILD_VERSION,
		array(
			'in_footer' => true,
			'strategy'  => 'defer',
		)
	);
}
add_action( 'init', __NAMESPACE__ . '\\register_style' );

/**
 * Whether text opens with an emoji.
 *
 * @param string $text Entry text, entities allowed.
 * @return bool
 */
function starts_with_emoji( string $text ): bool {
	$text = trim( html_entity_decode( $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
	if ( '' === $text ) {
		return false;
	}
	$code_point = mb_ord( mb_substr( $text, 0, 1, 'UTF-8' ), 'UTF-8' );
	if ( false === $code_point ) {
		return false;
	}
	foreach ( EMOJI_RANGES as $range ) {
		if ( $code_point >= $range[0] && $code_point <= $range[1] ) {
			return true;
		}
	}
	return false;
}

/**
 * The text of each link in the rendered block, in order.
 *
 * @param string $html Rendered block HTML.
 * @return string[]
 */
function entry_texts( string $html ): array {
	$texts   = array();
	$current = null;
	$tokens  = new \WP_HTML_Tag_Processor( $html );
	while ( $tokens->next_token() ) {
		$type = $tokens->get_token_type();
		if ( '#tag' === $type && 'A' === $tokens->get_tag() ) {
			if ( $tokens->is_tag_closer() ) {
				if ( null !== $current ) {
					$texts[] = $current;
				}
				$current = null;
			} else {
				$current = '';
			}
		} elseif ( '#text' === $type && null !== $current ) {
			$current .= $tokens->get_modifiable_text();
		}
	}
	return $texts;
}

/**
 * Whether every entry opens with an emoji.
 *
 * @param string[] $texts Entry texts.
 * @return bool
 */
function all_start_with_emoji( array $texts ): bool {
	if ( array() === $texts ) {
		return false;
	}
	foreach ( $texts as $text ) {
		if ( ! starts_with_emoji( $text ) ) {
			return false;
		}
	}
	return true;
}

/**
 * Add the zine classes to the block wrapper and load its sheet.
 *
 * @param string $block_content Rendered block HTML.
 * @return string
 */
function decorate( string $block_content ): string {
	if ( '' === trim( $block_content ) ) {
		return $block_content;
	}

	wp_enqueue_style( HANDLE );

	$emoji = all_start_with_emoji( entry_texts( $block_content ) );
	$tags  = new \WP_HTML_Tag_Processor( $block_content );
	$move  = false;
	$blog  = false;
	if ( $tags->next_tag() ) {
		$tags->add_class( 'cr-toc' );
		$blog = is_blog_entry();
		if ( $blog ) {
			$tags->add_class( 'cr-toc--blog' );
			if ( 'NAV' !== $tags->get_tag() ) {
				$tags->set_attribute( 'role', 'navigation' );
			}
			if ( null === $tags->get_attribute( 'aria-label' ) ) {
				$tags->set_attribute( 'aria-label', __( 'Table of contents', 'courtneyr-child' ) );
			}
			$move = doing_filter( 'the_content' ) && ! $tags->has_class( 'cr-toc--generated' );
		}
		if ( $emoji ) {
			$tags->add_class( 'cr-toc--emoji' );
		}
	}
	$html = $tags->get_updated_html();
	if ( $blog ) {
		$html = disclose( $html );
		wp_enqueue_script( SCRIPT );
	}
	return $move ? TOC_OPEN . $html . TOC_CLOSE : $html;
}
add_filter( 'render_block_yoast-seo/table-of-contents', __NAMESPACE__ . '\\decorate' );

/**
 * Put a contents block's entries in a details element whose summary holds
 * its heading: `<wrapper><h2>…</h2><ul>…</ul></wrapper>` becomes
 * `<wrapper><details class="cr-toc__details"><summary class="cr-toc__summary"><h2>…</h2></summary><ul>…</ul></details></wrapper>`.
 * Without a leading h2 the summary reads "Table of contents". Markup that
 * already holds a details element, or has no wrapper, comes back as is.
 *
 * @param string $html Decorated block HTML.
 * @return string
 */
function disclose( string $html ): string {
	$open_end = strpos( $html, '>' );
	$close    = strrpos( $html, '</' );
	if ( false === $open_end || false === $close || $close <= $open_end || false !== stripos( $html, '<details' ) ) {
		return $html;
	}

	$inner   = substr( $html, $open_end + 1, $close - $open_end - 1 );
	$trimmed = ltrim( $inner );
	$h2_end  = 0 === stripos( $trimmed, '<h2' ) ? stripos( $trimmed, '</h2>' ) : false;
	if ( false !== $h2_end ) {
		$heading = substr( $trimmed, 0, $h2_end + 5 );
		$entries = substr( $trimmed, $h2_end + 5 );
	} else {
		$heading = esc_html__( 'Table of contents', 'courtneyr-child' );
		$entries = $inner;
	}

	return substr( $html, 0, $open_end + 1 )
		. '<details class="cr-toc__details"><summary class="cr-toc__summary">' . $heading . '</summary>' . $entries . '</details>'
		. substr( $html, $close );
}

/** Whether this is a public Blog article outside the specialty Kind and Stream lanes. */
function is_blog_entry(): bool {
	$post = \Courtneyr\Child\SingleNavigation\public_entry();
	if ( ! $post || 'post' !== $post->post_type || (int) get_the_ID() !== $post->ID ) {
		return false;
	}

	$kinds = taxonomy_exists( 'kind' ) ? get_the_terms( $post, 'kind' ) : false;
	if ( is_wp_error( $kinds ) || ( $kinds && array_diff( wp_list_pluck( $kinds, 'slug' ), array( 'article' ) ) ) ) {
		return false;
	}

	if ( 'stream' === get_post_meta( $post->ID, '_pkiw_surface', true ) || '1' === get_post_meta( $post->ID, '_cr_stream_preview', true ) ) {
		return false;
	}

	return ! ( class_exists( '\\PKIW\\Post_Type' ) && \PKIW\Post_Type::is_hidden_mode() && '' !== get_post_meta( $post->ID, '_pkiw_imported_from', true ) );
}

/**
 * Generate an article's table of contents from its rendered section headings.
 *
 * @param string $html Rendered post content.
 * @return string
 */
function add_blog_contents( string $html ): string {
	if ( ! is_blog_entry() ) {
		return $html;
	}

	// A sticky rail has to live in the article flow, outside a short Group.
	$open  = strpos( $html, TOC_OPEN );
	$close = false === $open ? false : strpos( $html, TOC_CLOSE, $open + strlen( TOC_OPEN ) );
	if ( false !== $open && false !== $close ) {
		$start = $open + strlen( TOC_OPEN );
		$toc   = substr( $html, $start, $close - $start );
		$body  = substr( $html, 0, $open ) . substr( $html, $close + strlen( TOC_CLOSE ) );
		return $toc . str_replace( array( TOC_OPEN, TOC_CLOSE ), '', $body );
	}
	if ( has_block( YOAST_BLOCK, get_queried_object_id() ) ) {
		return $html;
	}

	$used_ids = array();
	$tags     = new \WP_HTML_Tag_Processor( $html );
	while ( $tags->next_tag() ) {
		if ( $tags->has_class( 'cr-toc' ) ) {
			return $html;
		}
		$id = $tags->get_attribute( 'id' );
		if ( is_string( $id ) && '' !== $id ) {
			$used_ids[ $id ] = true;
		}
	}

	$headings = \WP_HTML_Processor::create_fragment( $html );
	if ( ! $headings ) {
		return $html;
	}
	$links  = array();
	$hidden = null;
	while ( $headings->next_token() ) {
		$hidden = hidden_depth( $headings, $hidden );
		if ( null !== $hidden || $headings->is_tag_closer() || 'H2' !== $headings->get_tag() || array_intersect( array( 'NAV', 'ASIDE', 'BLOCKQUOTE' ), $headings->get_breadcrumbs() ) ) {
			continue;
		}

		$id  = $headings->get_attribute( 'id' );
		$tag = $headings->get_tag();
		if ( ! $headings->set_bookmark( 'toc-heading' ) ) {
			return $html;
		}
		$label = heading_label( $headings );
		if ( '' === $label ) {
			$headings->release_bookmark( 'toc-heading' );
			continue;
		}

		if ( ! is_string( $id ) || '' === $id ) {
			$base = heading_id( $label );
			$id   = $base;
			for ( $n = 2; isset( $used_ids[ $id ] ); ++$n ) {
				$id = $base . '-' . $n;
			}
			if ( ! $headings->seek( 'toc-heading' ) || ! $headings->set_attribute( 'id', $id ) ) {
				return $html;
			}
			$used_ids[ $id ] = true;
		}
		$headings->release_bookmark( 'toc-heading' );
		$links[ $id ] ??= array( $label, $tag );
	}

	if ( array() === $links || null !== $headings->get_last_error() ) {
		return $html;
	}

	$title = __( 'Table of contents', 'courtneyr-child' );
	$nav   = '<nav class="cr-toc--generated" aria-label="' . esc_attr( $title ) . '"><h2>' . esc_html( $title ) . '</h2><ul>' . contents_items( $links ) . '</ul></nav>';
	return decorate( $nav ) . $headings->get_updated_html();
}
add_filter( 'the_content', __NAMESPACE__ . '\\add_blog_contents', 95 );

/**
 * Build an ASCII section anchor id from a heading's text.
 *
 * WordPress's `sanitize_title()` percent-encodes non-ASCII bytes (such as
 * leading emoji), which `rawurlencode()` in `contents_items()` would then
 * double-encode (`%f0` to `%25f0`) and break in-page anchor matching.
 * Stripping percent-encoded octets after `sanitize_title()` preserves
 * transliterated accents and yields clean ASCII fragment identifiers.
 *
 * @param string $label Visible heading text.
 * @return string Anchor id base without deduplication suffix.
 */
function heading_id( string $label ): string {
	$slug = sanitize_title( $label );
	$out  = '';
	$len  = strlen( $slug );
	for ( $i = 0; $i < $len; ++$i ) {
		if ( '%' === $slug[ $i ] && $i + 2 < $len && ctype_xdigit( substr( $slug, $i + 1, 2 ) ) ) {
			$i += 2;
			continue;
		}
		if ( '-' === $slug[ $i ] && ( '' === $out || '-' === substr( $out, -1 ) ) ) {
			continue;
		}
		$out .= $slug[ $i ];
	}
	$out = rtrim( $out, '-' );
	return 'section-' . ( '' !== $out ? $out : 'heading' );
}

/**
 * Build the list items for a generated contents: each H3 nests under the H2
 * before it, in a `div.cr-toc__sub` that cr-toc.css collapses and cr-toc.js
 * opens for the section being read (a grid row can animate from 0fr to 1fr;
 * a bare ul can't). An H3 with no H2 before it stays a top-level item. With
 * no script, or below 80rem, every entry shows.
 *
 * @param array<string|int, array{0: string, 1: string}> $items Heading id => array( label, tag name ).
 * @return string
 */
function contents_items( array $items ): string {
	$html = '';
	$open = false;
	$sub  = false;
	foreach ( $items as $id => $item ) {
		list( $label, $tag ) = $item;

		$link = '<a href="#' . esc_attr( rawurlencode( (string) $id ) ) . '">' . esc_html( $label ) . '</a>';
		if ( 'H3' === $tag && $open ) {
			$html .= ( $sub ? '' : '<div class="cr-toc__sub"><ul>' ) . '<li>' . $link . '</li>';
			$sub   = true;
			continue;
		}
		$html .= ( $sub ? '</ul></div>' : '' ) . ( $open ? '</li>' : '' ) . '<li>' . $link;
		$open  = true;
		$sub   = false;
	}
	return $html . ( $sub ? '</ul></div>' : '' ) . ( $open ? '</li>' : '' );
}

/**
 * Read a heading label, skipping its decorative and hidden children.
 *
 * @param \WP_HTML_Processor $heading Processor positioned on the heading.
 * @return string
 */
function heading_label( \WP_HTML_Processor $heading ): string {
	$depth  = $heading->get_current_depth();
	$hidden = null;
	$label  = '';
	while ( $heading->next_token() && $heading->get_current_depth() >= $depth ) {
		$hidden = hidden_depth( $heading, $hidden );
		if ( null !== $hidden ) {
			continue;
		}
		if ( '#text' === $heading->get_token_type() ) {
			$label .= $heading->get_modifiable_text();
		} elseif ( 'BR' === $heading->get_tag() ) {
			$label .= ' ';
		}
	}
	return trim( $label );
}

/**
 * Track the outermost hidden element while walking rendered heading tokens.
 *
 * @param \WP_HTML_Processor $tokens Processor at the current token.
 * @param int|null           $hidden Depth of the current hidden ancestor.
 * @return int|null
 */
function hidden_depth( \WP_HTML_Processor $tokens, ?int $hidden ): ?int {
	$depth = $tokens->get_current_depth();
	if ( null !== $hidden && $depth >= $hidden ) {
		return $hidden;
	}
	if ( '#tag' === $tokens->get_token_type() && ! $tokens->is_tag_closer() && $tokens->expects_closer() && ( 'true' === $tokens->get_attribute( 'aria-hidden' ) || null !== $tokens->get_attribute( 'hidden' ) ) ) {
		return $depth;
	}
	return null;
}
