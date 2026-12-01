/**
 * Front-end admin bar, 783px and up (admin.css). Courtney's bar at about
 * 830px cut its links to "E.", "C...", "Clear..." and "Pe..." (2026-12-01).
 * When the primary items no longer fit, this file puts the bar in
 * cr-ab-compact mode: each item with an icon (an .ab-icon or a dashicon
 * on ::before) shows its icon alone, and its label stays in the markup,
 * clipped, as the link's accessible name (a bare text label is first
 * wrapped in a span.cr-ab-text). Items without an icon keep their
 * text, with admin.css's ellipsis as the last resort.
 *
 * Why measure instead of a breakpoint or a container query: the room the
 * bar needs depends on how many plugins add links, which differs by site
 * and over time, and a size query can't tell whether the items fit. So
 * this file checks the real thing: it lays the bar out without the compact
 * mode, with no item allowed to shrink, and turns it on only when the
 * items overflow, that is, when a label would be cut. It runs again
 * whenever the bar's width changes and once the fonts have loaded.
 *
 * In compact mode a focused or hovered icon shows its full label as a
 * tooltip (admin.css), which WCAG 1.4.13 asks to be dismissable, hoverable
 * and persistent: Escape hides it until pointer and focus have both left
 * the item, the pointer can move onto it, and it stays until then.
 */
( () => {
	const bar = document.getElementById( 'wpadminbar' );
	const list = document.getElementById( 'wp-admin-bar-root-default' );
	if ( ! bar || ! list || typeof ResizeObserver === 'undefined' ) {
		return;
	}
	const desktop = window.matchMedia( '(min-width: 783px)' );
	const items = () => Array.from( list.children ).filter( ( li ) => li.tagName === 'LI' );
	const linkOf = ( li ) => li.querySelector( ':scope > .ab-item' );
	const itemOf = ( node ) => ( node instanceof Element ? node.closest( '#wp-admin-bar-root-default > li' ) : null );

	const hasIcon = ( a ) => {
		if ( a.querySelector( ':scope > .ab-icon' ) ) {
			return true;
		}
		const before = window.getComputedStyle( a, '::before' );
		return ! [ 'none', 'normal', '""', "''" ].includes( before.content ) && /dashicons/i.test( before.fontFamily );
	};

	// The words a sighted visitor sees on the item, without the icon.
	const visibleText = ( a ) => {
		const copy = a.cloneNode( true );
		copy.querySelectorAll( '.ab-icon, .screen-reader-text' ).forEach( ( n ) => n.remove() );
		return copy.textContent.replace( /\s+/g, ' ' ).trim();
	};

	// The tooltip says what a screen reader says: "3 updates available", not "3".
	const tipText = ( a ) => {
		const spoken = a.querySelector( '.screen-reader-text' );
		return ( spoken ? spoken.textContent : visibleText( a ) ).replace( /\s+/g, ' ' ).trim();
	};

	let compact = false;
	const setCompact = ( on ) => {
		if ( on === compact ) {
			return;
		}
		compact = on;
		bar.classList.toggle( 'cr-ab-compact', on );
		for ( const li of items() ) {
			const a = linkOf( li );
			const iconic = on && !! a && hasIcon( a ) && visibleText( a ) !== '';
			li.classList.toggle( 'cr-ab-iconic', iconic );
			if ( iconic ) {
				// A label that is bare text (the site name, Edit Post) gets a span, so
				// admin.css can clip it like an .ab-label. Only in compact mode.
				for ( const node of Array.from( a.childNodes ) ) {
					if ( node.nodeType === Node.TEXT_NODE && node.textContent.trim() ) {
						const span = document.createElement( 'span' );
						span.className = 'cr-ab-text';
						a.replaceChild( span, node );
						span.appendChild( node );
					}
				}
				li.setAttribute( 'data-cr-ab-tip', tipText( a ) );
			} else {
				li.removeAttribute( 'data-cr-ab-tip' );
				li.classList.remove( 'cr-ab-tip-off' );
			}
		}
	};

	// Would a label be cut? With cr-ab-measure (admin.css) no primary item may
	// shrink, so an item runs past the list's end exactly when the items don't
	// fit at full width. Item boxes, not scrollWidth: hidden submenus and
	// screen-reader text are positioned and would count as overflow.
	const cut = () => {
		bar.classList.add( 'cr-ab-measure' );
		const box = list.getBoundingClientRect();
		const rtl = window.getComputedStyle( list ).direction === 'rtl';
		const over = items().some( ( li ) => {
			if ( ! li.getClientRects().length ) {
				return false;
			}
			const r = li.getBoundingClientRect();
			return rtl ? r.left < box.left - 1 : r.right > box.right + 1;
		} );
		bar.classList.remove( 'cr-ab-measure' );
		return over;
	};

	const fit = () => {
		if ( ! desktop.matches ) {
			setCompact( false );
			return;
		}
		// Lay the bar out in full; class changes and these reads happen
		// before the next paint, so nothing flickers.
		const was = compact;
		setCompact( false );
		const needed = cut();
		setCompact( needed );
		if ( was !== needed ) {
			bar.dispatchEvent( new CustomEvent( 'cr-ab-fit', { detail: { compact: needed } } ) );
		}
	};

	new ResizeObserver( fit ).observe( bar );
	desktop.addEventListener( 'change', fit );
	if ( document.fonts && document.fonts.ready ) {
		document.fonts.ready.then( fit );
	}
	// Plugins that add their links after load.
	new MutationObserver( fit ).observe( list, { childList: true } );
	fit();

	// Escape hides the tooltip of the item that has the pointer or focus.
	document.addEventListener( 'keydown', ( event ) => {
		if ( event.key !== 'Escape' || ! compact ) {
			return;
		}
		for ( const li of items() ) {
			if ( li.classList.contains( 'cr-ab-iconic' ) && ( li.matches( ':hover' ) || li.contains( document.activeElement ) ) ) {
				li.classList.add( 'cr-ab-tip-off' );
			}
		}
	} );
	list.addEventListener( 'pointerout', ( event ) => {
		const li = itemOf( event.target );
		if ( li && ! li.contains( event.relatedTarget ) && ! li.contains( document.activeElement ) ) {
			li.classList.remove( 'cr-ab-tip-off' );
		}
	} );
	list.addEventListener( 'focusout', ( event ) => {
		const li = itemOf( event.target );
		if ( li && ! li.contains( event.relatedTarget ) && ! li.matches( ':hover' ) ) {
			li.classList.remove( 'cr-ab-tip-off' );
		}
	} );
} )();
