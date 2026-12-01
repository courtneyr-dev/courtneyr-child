// Page identity for an admin screen: what the sweep measured has to be the screen it asked for.
// A followed login redirect answers 200 too, so the status alone can't say that.
//
// identity: { url (path and query after redirects), wpwrap, loggedIn, adminpage } as the page
// reports it (sweep.mjs records it on every admin-screen row). Returns a problem string, or null.

// WordPress's hook suffix for a screen: `<parent>_page_<slug>` for a plugin page (admin.php?page=,
// tools.php?page=), and the file with `.php` as `-php` for a core screen (edit-tags-php).
export function expectedAdminpage( requested ) {
	const u = new URL( requested.replace( /#.*$/, '' ), 'http://x' );
	const page = u.searchParams.get( 'page' );
	if ( page ) {
		return { suffix: `_page_${ page.replace( /\.php$/, '' ) }`.toLowerCase() };
	}
	return { exact: u.pathname.replace( /^.*\//, '' ).replace( /\.php$/, '-php' ).toLowerCase() };
}

export function identityProblem( requested, identity ) {
	if ( ! identity ) {
		return 'no page identity recorded';
	}
	const want = new URL( requested.replace( /#.*$/, '' ), 'http://x' );
	let got;
	try {
		got = new URL( identity.url || '', 'http://x' );
	} catch {
		return `final URL unreadable (${ identity.url })`;
	}
	if ( got.pathname !== want.pathname ) {
		return `landed on ${ got.pathname }${ got.search }, asked for ${ want.pathname }${ want.search }`;
	}
	for ( const [ k, v ] of want.searchParams ) {
		if ( got.searchParams.get( k ) !== v ) {
			return `landed on ${ got.pathname }${ got.search }: ${ k } isn't ${ v }`;
		}
	}
	if ( ! identity.wpwrap ) {
		return 'no admin shell (#wpwrap) on the page';
	}
	if ( ! identity.loggedIn ) {
		return 'not logged in (no account menu in the toolbar, or no body.wp-admin)';
	}
	const e = expectedAdminpage( requested );
	const id = String( identity.adminpage || '' ).toLowerCase();
	if ( e.suffix ? ! id.endsWith( e.suffix ) : id !== e.exact ) {
		return `admin screen id ${ identity.adminpage || '(none)' }, expected ${ e.suffix ? `*${ e.suffix }` : e.exact }`;
	}
	return null;
}
