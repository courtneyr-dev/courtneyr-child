/**
 * Blog contents rail (inc/toc.php). The entries sit in a details element
 * that stays closed below 80rem. At 80rem and up the same element is the
 * sticky side rail, which is always open: cr-toc.css shows the entries
 * from first paint, and this file sets the open attribute so the state a
 * screen reader announces matches, reopens the rail if something closes
 * it, and takes its summary out of the tab order (it toggles nothing
 * there). Crossing back under 80rem closes it again.
 *
 * Scroll-spy (2026-12-06): when the contents nest H3 entries under H2
 * entries (div.cr-toc__sub), the rail at 80rem and up opens only the
 * section being read. The current entry takes .is-active and
 * aria-current="location"; its H2 item takes .is-open. data-spy on the nav
 * is what cr-toc.css keys on, so a page without script keeps the full list.
 * The rail also takes .is-clashing while a wide block overlaps it, and
 * cr-toc.css fades it out until the block passes.
 */
( () => {
	const wide = window.matchMedia( '(min-width: 80rem)' );
	const RAIL = '.single-post__content .cr-toc--blog > .cr-toc__details';

	const sync = () => {
		for ( const details of document.querySelectorAll( RAIL ) ) {
			details.open = wide.matches;
			const summary = details.querySelector( ':scope > summary' );
			if ( ! summary ) {
				continue;
			}
			if ( wide.matches ) {
				summary.setAttribute( 'tabindex', '-1' );
			} else {
				summary.removeAttribute( 'tabindex' );
			}
		}
	};

	// toggle doesn't bubble; a capturing listener still sees it.
	document.addEventListener(
		'toggle',
		( event ) => {
			const details = event.target;
			if ( wide.matches && details instanceof HTMLDetailsElement && ! details.open && details.matches( RAIL ) ) {
				details.open = true;
			}
		},
		true
	);

	const NAV = '.single-post__content .cr-toc--blog';
	let ticking = false;

	const spy = () => {
		ticking = false;
		const line = Math.round( window.innerHeight * 0.28 );
		for ( const nav of document.querySelectorAll( NAV ) ) {
			const entries = [];
			for ( const link of nav.querySelectorAll( 'li > a[href^="#"]' ) ) {
				let id = '';
				try {
					id = decodeURIComponent( link.getAttribute( 'href' ).slice( 1 ) );
				} catch ( e ) {
					continue;
				}
				const heading = document.getElementById( id );
				if ( heading ) {
					entries.push( { heading, link, item: link.parentElement, parent: link.parentElement.parentElement.closest( 'li' ) } );
				}
			}
			if ( ! entries.length ) {
				continue;
			}

			let active = entries[ 0 ];
			for ( const entry of entries ) {
				if ( entry.heading.getBoundingClientRect().top - line > 0 ) {
					break;
				}
				active = entry;
			}
			for ( const entry of entries ) {
				entry.item.classList.remove( 'is-active', 'is-open' );
				entry.link.removeAttribute( 'aria-current' );
			}
			active.item.classList.add( 'is-active' );
			active.link.setAttribute( 'aria-current', 'location' );
			( active.parent || active.item ).classList.add( 'is-open' );

			const rail = nav.getBoundingClientRect();
			let clash = false;
			for ( const block of document.querySelectorAll( '.single-post__content .alignwide' ) ) {
				if ( nav.contains( block ) ) {
					continue;
				}
				const box = block.getBoundingClientRect();
				if ( box.left < rail.right && box.right > rail.left && box.top < rail.bottom && box.bottom > rail.top ) {
					clash = true;
					break;
				}
			}
			nav.classList.toggle( 'is-clashing', clash );
		}
	};

	const queue = () => {
		if ( ! ticking ) {
			ticking = true;
			window.requestAnimationFrame( spy );
		}
	};

	const watch = () => {
		for ( const nav of document.querySelectorAll( NAV ) ) {
			if ( ! wide.matches ) {
				nav.classList.remove( 'is-clashing' );
			}
			if ( wide.matches && nav.querySelector( '.cr-toc__sub' ) ) {
				nav.setAttribute( 'data-spy', '' );
			} else {
				nav.removeAttribute( 'data-spy' );
			}
		}
		window.removeEventListener( 'scroll', queue );
		window.removeEventListener( 'resize', queue );
		if ( wide.matches ) {
			window.addEventListener( 'scroll', queue, { passive: true } );
			window.addEventListener( 'resize', queue );
			spy();
		}
	};

	wide.addEventListener( 'change', () => {
		sync();
		watch();
	} );
	sync();
	watch();
} )();
