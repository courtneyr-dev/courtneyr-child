/**
 * Blog contents rail (inc/toc.php). The entries sit in a details element
 * that stays closed below 80rem. At 80rem and up the same element is the
 * sticky side rail, which is always open: cr-toc.css shows the entries
 * from first paint, and this file sets the open attribute so the state a
 * screen reader announces matches, reopens the rail if something closes
 * it, and takes its summary out of the tab order (it toggles nothing
 * there). Crossing back under 80rem closes it again.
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
	wide.addEventListener( 'change', sync );
	sync();
} )();
