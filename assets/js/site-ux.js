/**
 * Site UX — small interactions that don't warrant the full Interactivity API.
 *
 * Complianz close button (B-7 / WCAG 4.1.2): the plugin renders close as
 * <div tabindex="0" role="button"> instead of <button>. Native <button> handles
 * Space-key activation; <div role="button"> needs explicit JS. Trigger click()
 * on Space to match expected button semantics.
 *
 * The v0.5.49 header search disclosure handler is gone: parts/header.html
 * renders the search as a plain <form>, so `details.site-header__search`
 * never matched.
 *
 * Watch shelf covers (0.7.75): a face-out cover that fails to load drops
 * its media box so the case shows the title sleeve. Listen shelf covers
 * (PKIW #226) do the same, so the cassette prints its typographic label.
 *
 * Comic covers (0.7.77): a cover that fails to load leaves its bag, and
 * the card is marked so the stylesheet prints the title on the board.
 *
 * Any cover (PKIW W1): a container that carries data-cr-cover-fallback is
 * marked cr-cover--failed and loses its image, so the kind's stylesheet
 * draws its own fallback there. Kind adapters add the attribute and style
 * the class; this file stays the same for each new kind.
 *
 * Complianz dialog (courtneyr-child#109, WCAG 2.2 SC 2.4.11, W3C C43): the
 * dialog is fixed to the window edge and its height depends on its text, so
 * CSS can't know how much of the window it covers. This file measures it and
 * publishes --cr-consent-covered; components.css puts that into the root's
 * scroll-padding-bottom, so focus scrolls a link out from under the dialog,
 * and into its padding-bottom, so the last links on the page have room to
 * scroll that far.
 */
( function () {
	'use strict';

	// Watch and listen shelf covers (PKIW #227, #226): a cover that fails to
	// load leaves the case, so the stylesheet's no-media rules show the
	// title sleeve or the cassette's typographic label instead of an empty
	// recess. `error` doesn't bubble, so listen in capture.
	function dropFailedCover( img ) {
		// Marked containers (W1 contract): the image leaves, and a <picture>
		// around it goes too, so no empty <source> frame stays behind.
		const fallback = img.closest( '[data-cr-cover-fallback]' );
		if ( fallback ) {
			fallback.classList.add( 'cr-cover--failed' );
			const picture = img.parentElement && img.parentElement.tagName === 'PICTURE' && img.parentElement !== fallback ? img.parentElement : null;
			( picture || img ).remove();
			return;
		}
		const media = img.closest( '.cr-vhs-shelf .pk-media, .pk-card.cr-cassette.cr-media--shelf .pk-media' );
		if ( media ) {
			media.remove();
			return;
		}
		// Comics (PKIW #228): the bag stays. cr-comic.css turns the board
		// into a typographic cover and, on the rack, shows the title link's
		// text there, so a comic never stands as a blank board.
		const comic = img.closest( '.pk-card.cr-comic' );
		if ( comic && img.closest( '.pk-media' ) ) {
			comic.classList.add( 'cr-comic--no-art' );
			img.remove();
			return;
		}
		// A strip on the comic rack has no bag: its picture leaves and its
		// title tag stands on the shelf.
		const strip = img.closest( '.pk-card.cr-comic-strip .pk-media' );
		if ( strip ) strip.remove();
	}
	document.addEventListener( 'error', function ( e ) {
		if ( e.target && e.target.tagName === 'IMG' ) dropFailedCover( e.target );
	}, true );
	document.querySelectorAll( '[data-cr-cover-fallback] img, .cr-vhs-shelf .pk-media img, .pk-card.cr-cassette.cr-media--shelf .pk-media img, .pk-card.cr-comic .pk-media img, .pk-card.cr-comic-strip .pk-media img' ).forEach( function ( img ) {
		if ( img.complete && img.naturalWidth === 0 && ! img.classList.contains( 'perfmatters-lazy' ) ) dropFailedCover( img );
	} );

	function landmarkTopic( block ) {
		const intro = block.previousElementSibling;
		if ( block.matches( 'figure' ) && intro && intro.matches( 'p' ) ) {
			const link = intro.querySelector( 'a[href*="youtube.com/watch"][title]' );
			if ( link ) return link.title;
			const text = intro.innerText.trim();
			if ( text.length <= 90 && text.endsWith( ':' ) ) return text.slice( 0, -1 );
		}

		for ( let el = intro; el; el = el.previousElementSibling ) {
			if ( ! el.matches( 'h2, h3, h4, h5, h6' ) ) continue;
			const heading = el.cloneNode( true );
			heading.querySelectorAll( '[aria-hidden="true"]' ).forEach( node => node.remove() );
			return heading.textContent.trim();
		}
		return '';
	}

	const originalLabels = new WeakMap();
	function distinguishRegions( selector ) {
		const regions = document.querySelectorAll( '.wp-block-post-content ' + selector );
		if ( regions.length < 2 ) return;

		regions.forEach( ( region, index ) => {
			const label = originalLabels.get( region ) || region.getAttribute( 'aria-label' );
			if ( ! label || region.hasAttribute( 'aria-labelledby' ) ) return;
			originalLabels.set( region, label );
			const block = region.closest( 'figure, .wp-block-chatlog-conversation, .wp-block-embed' ) || region.closest( '.able' ) || region;
			const topic = landmarkTopic( block );
			region.setAttribute( 'aria-label', label + ' ' + ( index + 1 ) + ( topic ? ' — ' + topic : '' ) );
		} );
	}

	distinguishRegions( '.chatlog[role="region"]' );

	const player = '.able-player.able-video[role="region"]';
	const media = document.querySelectorAll( '.wp-block-post-content video[data-able-player], .wp-block-post-content ' + player );
	const videos = new Set( Array.from( media, node => node.closest( '.able' ) || node ) );
	if ( videos.size > 1 ) {
		const observer = new MutationObserver( updatePlayers );
		function updatePlayers() {
			const count = document.querySelectorAll( '.wp-block-post-content ' + player ).length;
			if ( count === videos.size ) observer.disconnect();
			if ( count > 1 ) distinguishRegions( player );
		}
		videos.forEach( video => observer.observe( video.closest( '.wp-block-post-content' ), { childList: true, subtree: true } ) );
		updatePlayers();
	}

	// Complianz close button — Space key activation
	document.addEventListener( 'keydown', function ( e ) {
		if ( e.key !== ' ' && e.key !== 'Spacebar' ) return;
		const target = e.target;
		if ( ! target || ! target.classList ) return;
		if ( target.classList.contains( 'cmplz-close' ) && target.getAttribute( 'role' ) === 'button' ) {
			e.preventDefault();
			target.click();
		}
	} );

	// Complianz dialog — publish the part of the window it covers. The
	// observer fires when the dialog shows, changes size or goes away
	// (dismissed, display: none, removed).
	const root = document.documentElement;
	function publishConsentCovered() {
		let covered = 0;
		document.querySelectorAll( '.cmplz-cookiebanner' ).forEach( function ( dialog ) {
			const box = dialog.getBoundingClientRect();
			if ( box.height > 0 ) covered = Math.max( covered, root.clientHeight - box.top );
		} );
		// A dialog covering most of the window can't be scrolled around.
		if ( covered > 0 ) root.style.setProperty( '--cr-consent-covered', Math.min( covered, root.clientHeight * 0.6 ) + 'px' );
		else root.style.removeProperty( '--cr-consent-covered' );
	}
	if ( 'ResizeObserver' in window ) {
		const consentObserver = new ResizeObserver( publishConsentCovered );
		const watchConsent = function () {
			document.querySelectorAll( '.cmplz-cookiebanner' ).forEach( function ( dialog ) {
				consentObserver.observe( dialog );
			} );
			publishConsentCovered();
		};
		watchConsent();
		// Complianz fires this after it shows the dialog.
		document.addEventListener( 'cmplz_cookie_warning_loaded', watchConsent );
		window.addEventListener( 'resize', publishConsentCovered );
	}
} )();
