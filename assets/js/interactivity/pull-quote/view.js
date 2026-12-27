/**
 * Interactivity API store for the pull-quote copy-to-clipboard button.
 *
 * Markup: a "Copy quote" button injected by inc/interactivity.php
 * after each blockquote inside .is-style-cr-pull-quote (or
 * .cr-pull-quote). Click → reads the quote text from the closest
 * blockquote in the DOM → writes to clipboard → flips context.copied
 * for 2 seconds so the button label swaps "Copy quote" → "Copied".
 *
 * Reading the quote text from the DOM at click time avoids
 * serializing the full quote text into context (which would balloon
 * page HTML for long quotes), and stays accurate if anyone edits
 * the quote inline.
 */

import { store, getContext, withSyncEvent } from '@wordpress/interactivity';

store( 'courtneyr/pull-quote', {
	state: {
		// v0.5.32 — string the visually-hidden status span renders. AT
		// announces the value when it transitions from "" to non-empty
		// because the span carries aria-live="polite". Empty default
		// keeps the page silent until the user actually copies.
		get copyStatus() {
			return getContext().copied ? 'Quote copied to clipboard' : '';
		},
		// The button's own visible label, bound with data-wp-text. Kept
		// as one real text node instead of two aria-hidden spans so the
		// button's accessible name always matches what's rendered.
		get copyLabel() {
			return getContext().copied ? 'Copied' : 'Copy quote';
		},
	},
	actions: {
		// v0.5.39 — WP 7.0 changed `data-wp-on--click` to fire actions
		// asynchronously by default (was sync in 6.6). The Clipboard
		// API requires synchronous user activation: by the time an
		// async handler runs, browsers have lost the "user gesture"
		// flag and `navigator.clipboard.writeText()` rejects silently.
		// withSyncEvent() forces this action to run synchronously
		// inside the click event so clipboard write succeeds.
		copyQuote: withSyncEvent( ( event ) => {
			// The wrapper can contain a hidden label ahead of the blockquote.
			// Read a DOM copy so the citation and line breaks stay intact on the page.
			const wrapper = event.currentTarget.closest( '.cr-pull-quote-wrap' );
			const quote = wrapper?.querySelector( 'blockquote' )?.cloneNode( true );
			if ( ! quote || ! navigator.clipboard ) return;

			quote.querySelectorAll( 'cite' ).forEach( ( cite ) => cite.remove() );
			quote.querySelectorAll( 'br' ).forEach( ( br ) => br.replaceWith( '\n' ) );
			const text = Array.from( quote.querySelectorAll( 'p' ), ( paragraph ) => paragraph.textContent.trim() )
				.filter( Boolean )
				.join( '\n\n' );
			if ( ! text ) return;

			const ctx = getContext();
			navigator.clipboard.writeText( text ).then( () => {
				ctx.copied = true;
				clearTimeout( ctx.copyTimer );
				ctx.copyTimer = setTimeout( () => {
					ctx.copied = false;
				}, 2000 );
			} ).catch( () => {
				// Clipboard API failed (likely insecure context or
				// no permission). Stay silent — no fallback needed
				// for a nice-to-have feature.
			} );
		} ),
	},
} );
