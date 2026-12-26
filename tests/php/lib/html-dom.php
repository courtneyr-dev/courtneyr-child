<?php
/**
 * HTML parsing and CSS queries for the tests that read rendered pages.
 *
 * PHP 8.4+ parses with Dom\HTMLDocument and answers with its own
 * querySelectorAll. Older PHP (the theme's minimum is 8.2) parses with
 * libxml's DOMDocument and answers through DOMXPath. The XPath side covers
 * only the selectors the tests use: type, class and ID selectors, `[attr]`,
 * `:last-child`, the descendant combinator, and comma lists. Anything else
 * throws, so a new selector can't quietly match nothing on one PHP.
 *
 * @package CourtneyrChild
 */

declare( strict_types = 1 );

/** Parse a fragment of body HTML into a document. */
function cr_html_parse( string $html ): object {
	if ( class_exists( '\Dom\HTMLDocument' ) ) {
		return \Dom\HTMLDocument::createFromString( '<!doctype html><body>' . $html, LIBXML_NOERROR );
	}
	$doc      = new \DOMDocument();
	$previous = libxml_use_internal_errors( true );
	// Numeric references keep non-ASCII text intact whatever charset libxml assumes.
	$doc->loadHTML( '<!doctype html><html><body>' . mb_encode_numericentity( $html, array( 0x80, 0x10FFFF, 0, 0x1FFFFF ), 'UTF-8' ) . '</body></html>', LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_COMPACT );
	libxml_clear_errors();
	libxml_use_internal_errors( $previous );
	return $doc;
}

/** Every element under $context (a document or an element) that matches $selector, in document order. */
function cr_html_all( object $context, string $selector ): array {
	if ( method_exists( $context, 'querySelectorAll' ) ) {
		return iterator_to_array( $context->querySelectorAll( $selector ), false );
	}
	$doc = $context instanceof \DOMDocument ? $context : $context->ownerDocument;
	return iterator_to_array( ( new \DOMXPath( $doc ) )->query( cr_html_xpath( $selector, './/' ), $context ), false );
}

/** The first element under $context that matches $selector, or null. */
function cr_html_one( object $context, string $selector ): ?object {
	if ( method_exists( $context, 'querySelector' ) ) {
		return $context->querySelector( $selector );
	}
	return cr_html_all( $context, $selector )[0] ?? null;
}

/** The nearest of $node and its ancestors that matches $selector, or null. */
function cr_html_closest( object $node, string $selector ): ?object {
	if ( method_exists( $node, 'closest' ) ) {
		return $node->closest( $selector );
	}
	if ( preg_match( '/[\s,]/', trim( $selector ) ) ) {
		throw new \InvalidArgumentException( "cr_html_closest: unsupported selector \"$selector\"" );
	}
	$hits = ( new \DOMXPath( $node->ownerDocument ) )->query( cr_html_xpath( $selector, 'ancestor-or-self::' ) . '[1]', $node );
	return $hits->item( 0 );
}

/** An attribute's value, or null when the element has no such attribute (as Dom\Element answers). */
function cr_html_attr( object $node, string $name ): ?string {
	return $node->hasAttribute( $name ) ? $node->getAttribute( $name ) : null;
}

/** The element's own markup. */
function cr_html_outer( object $node ): string {
	return $node instanceof \DOMNode ? (string) $node->ownerDocument->saveHTML( $node ) : $node->outerHTML;
}

/** XPath for a CSS selector list, each step starting on $axis. */
function cr_html_xpath( string $selector, string $axis ): string {
	$paths = array();
	foreach ( explode( ',', $selector ) as $complex ) {
		$steps = preg_split( '/\s+/', trim( $complex ) );
		$path  = '';
		foreach ( $steps as $i => $compound ) {
			if ( ! preg_match( '/^([a-z][a-z0-9-]*|\*)?((?:[.#][A-Za-z0-9_-]+|\[[a-z-]+\]|:last-child)*)$/', $compound, $m ) || '' === $compound ) {
				throw new \InvalidArgumentException( "cr_html_xpath: unsupported selector \"$selector\"" );
			}
			$test = '' !== $m[1] ? $m[1] : '*';
			preg_match_all( '/\.([A-Za-z0-9_-]+)|\[([a-z-]+)\]|(:last-child)|#([A-Za-z0-9_-]+)/', $m[2], $parts, PREG_SET_ORDER );
			foreach ( $parts as $part ) {
				if ( isset( $part[4] ) ) {
					$test .= "[@id='" . $part[4] . "']";
				} elseif ( isset( $part[3] ) && '' !== $part[3] ) {
					$test .= '[not(following-sibling::*)]';
				} elseif ( isset( $part[2] ) && '' !== $part[2] ) {
					$test .= '[@' . $part[2] . ']';
				} else {
					$test .= "[contains(concat(' ', normalize-space(@class), ' '), ' " . $part[1] . " ')]";
				}
			}
			$path .= ( 0 === $i ? $axis : '//' ) . $test;
		}
		$paths[] = $path;
	}
	return implode( ' | ', $paths );
}
