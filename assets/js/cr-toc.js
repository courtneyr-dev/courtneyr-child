/**
 * Blog contents zine tab (inc/toc.php). Below 80rem the entries sit in a
 * closed details disclosure. At 80rem and up the same element is the pinned
 * top-left zine tab that expands on :hover or :focus-within: this script
 * keeps details.open synced for assistive tech, takes the summary out of
 * the tab order at 80rem+, marks the current H2 with .is-active and
 * aria-current="location", and lets Escape dismiss keyboard focus.
 */
( () => {
	const wide = window.matchMedia( '(min-width: 80rem)' );
	const RAIL = '.single-post__content .cr-toc--blog > .cr-toc__details';
	const NAV = '.single-post__content .cr-toc--blog';
	const HEADER = '.wp-block-group.is-position-sticky:has(.site-header), header.is-position-sticky, .site-header';
	let headerObserver = null;
	let lastOffset = '';

	const syncOffset = () => {
		const navs = document.querySelectorAll( NAV );
		const clear = () => {
			if ( '' !== lastOffset ) {
				lastOffset = '';
				for ( const nav of navs ) {
					nav.style.removeProperty( '--cr-toc-offset' );
				}
			}
		};
		if ( ! wide.matches ) {
			clear();
			return;
		}
		const header = document.querySelector( HEADER );
		if ( ! header ) {
			clear();
			return;
		}
		const height = header.getBoundingClientRect().height;
		if ( height <= 0 || height >= 320 ) {
			clear();
			return;
		}
		// 12px gap clears the sticky header's border and the -1.2deg tab tilt.
		const offset = `calc(var(--wp-admin--admin-bar--height, 0px) + ${ Math.ceil( height + 12 ) }px)`;
		if ( offset === lastOffset ) {
			return;
		}
		lastOffset = offset;
		for ( const nav of navs ) {
			nav.style.setProperty( '--cr-toc-offset', offset );
		}
	};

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

	// WCAG 1.4.13: Escape dismisses the focus-expanded desktop TOC card.
	document.addEventListener( 'keydown', ( event ) => {
		if ( ! wide.matches || 'Escape' !== event.key ) {
			return;
		}
		const active = document.activeElement;
		if ( active instanceof HTMLElement && active.closest( NAV ) ) {
			active.blur();
		}
	} );

	let ticking = false;

	const spy = () => {
		ticking = false;
		const line = Math.round( window.innerHeight * 0.28 );
		for ( const nav of document.querySelectorAll( NAV ) ) {
			const entries = [];
			for ( const link of nav.querySelectorAll( ':scope > details > ul > li > a[href^="#"], :scope > ul > li > a[href^="#"]' ) ) {
				let id = '';
				try {
					id = decodeURIComponent( link.getAttribute( 'href' ).slice( 1 ) );
				} catch ( e ) {
					continue;
				}
				const heading = document.getElementById( id );
				if ( heading ) {
					entries.push( { heading, link, item: link.parentElement } );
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
				entry.item.classList.remove( 'is-active' );
				entry.link.removeAttribute( 'aria-current' );
			}
			active.item.classList.add( 'is-active' );
			active.link.setAttribute( 'aria-current', 'location' );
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
			if ( wide.matches ) {
				nav.setAttribute( 'data-spy', '' );
			} else {
				nav.removeAttribute( 'data-spy' );
			}
		}
		window.removeEventListener( 'scroll', queue );
		window.removeEventListener( 'resize', queue );
		window.removeEventListener( 'resize', syncOffset );
		if ( headerObserver ) {
			headerObserver.disconnect();
			headerObserver = null;
		}
		syncOffset();
		if ( wide.matches ) {
			window.addEventListener( 'scroll', queue, { passive: true } );
			window.addEventListener( 'resize', queue );
			window.addEventListener( 'resize', syncOffset );
			const header = document.querySelector( HEADER );
			if ( header && typeof ResizeObserver === 'function' ) {
				headerObserver = new ResizeObserver( syncOffset );
				headerObserver.observe( header );
			}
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
