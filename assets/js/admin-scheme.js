/* wp-admin color scheme, printed inline in <head> after no-flash.js.
 * no-flash.js sets data-theme from the stored choice (light, dark or system);
 * this resolves it to data-cr-admin-scheme="light|dark" for admin-dark.css,
 * reading the OS setting for "system", and follows later changes to either. */
( function () {
	var root = document.documentElement;
	var query = window.matchMedia ? window.matchMedia( '(prefers-color-scheme: dark)' ) : null;
	function apply() {
		var theme = root.getAttribute( 'data-theme' );
		var dark = theme === 'dark' || ( theme !== 'light' && !! query && query.matches );
		var next = dark ? 'dark' : 'light';
		if ( root.getAttribute( 'data-cr-admin-scheme' ) !== next ) {
			root.setAttribute( 'data-cr-admin-scheme', next );
		}
	}
	apply();
	try {
		if ( query ) {
			query.addEventListener( 'change', apply );
		}
		new MutationObserver( apply ).observe( root, { attributes: true, attributeFilter: [ 'data-theme' ] } );
	} catch ( e ) {}
} )();
