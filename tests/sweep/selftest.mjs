// `npm run sweep:selftest`: proves the sweep catches what it claims to. Static pages in
// tests/sweep/selftest/ go through the sweep's own page measurement from a local server that maps
// /wp-content/themes/courtneyr-child/ to this repo and /wp-includes/ to selftest/core/, so owners
// resolve as on a real site. Each case names the failure the sweep must report; the admin-bar
// case loads the theme's real admin.css and must come out clean. Then the run-problem rules, the
// route guard and published-diff's incomplete-capture exit. No WordPress needed. Exit 1 on a miss.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const root = path.resolve( here, '..', '..' );
const fixtures = path.join( here, 'selftest' );
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

const server = http.createServer( ( req, res ) => {
	const url = decodeURIComponent( new URL( req.url, 'http://x' ).pathname );
	let file = null;
	if ( url.startsWith( '/wp-content/themes/courtneyr-child/' ) ) {
		file = path.join( root, url.slice( '/wp-content/themes/courtneyr-child/'.length ) );
	} else if ( url.startsWith( '/wp-content/plugins/fixture/' ) ) {
		file = path.join( fixtures, 'plugin', url.slice( '/wp-content/plugins/fixture/'.length ) );
	} else if ( url.startsWith( '/wp-includes/css/' ) ) {
		file = path.join( fixtures, 'core', url.slice( '/wp-includes/css/'.length ) );
	} else {
		file = path.join( fixtures, url.slice( 1 ) );
	}
	if ( ! file.startsWith( root ) || ! fs.existsSync( file ) || fs.statSync( file ).isDirectory() ) {
		res.writeHead( 404 ).end( 'not found' );
		return;
	}
	res.writeHead( 200, { 'content-type': TYPES[ path.extname( file ) ] || 'application/octet-stream' } ).end( fs.readFileSync( file ) );
} );
await new Promise( ( ok ) => server.listen( 0, '127.0.0.1', ok ) );
const base = `http://127.0.0.1:${ server.address().port }`;
process.env.CR_BASE_URL = base;
const { measurePage, normalizeSelector, CAP = null } = await import( './sweep.mjs' );
const { runProblems, report } = await import( './report.mjs' );

const probeSource = fs.readFileSync( path.join( here, 'probe.js' ), 'utf8' );
const results = [];
const check = ( name, ok, detail ) => {
	results.push( { name, ok } );
	console.log( `${ ok ? 'PASS' : 'FAIL' }  ${ name }${ ok ? '' : `\n      ${ detail }` }` );
};
const brief = ( fails ) => fails.map( ( f ) => `${ f.check } ${ f.owner } ${ f.selector } ${ f.ratio ? f.ratio.toFixed( 2 ) : f.note || '' }` ).join( ' | ' ) || 'no failures';

const browser = await chromium.launch();
async function sweepPage( file, width, before ) {
	const context = await browser.newContext( { viewport: { width, height: 700 }, reducedMotion: 'reduce', deviceScaleFactor: 1 } );
	const page = await context.newPage();
	const response = await page.goto( `${ base }/${ file }`, { waitUntil: 'load' } );
	if ( before ) {
		await page.evaluate( before );
	}
	const res = await measurePage( page, { surface: 'front-end', route: file, path: `/${ file }`, logged: false, width, mode: 'light', status: response.status() } );
	res.seen = await page.evaluate( () => window.__seen || [] );
	// The last plugin link's submenu, opened after Tab has brought that link into view: it opens
	// inside the viewport and starts within its trigger's span.
	res.lastMenu = await page.evaluate( () => {
		const li = document.getElementById( 'wp-admin-bar-plugin-link-8' );
		const w = li && li.querySelector( '.ab-sub-wrapper' );
		if ( ! w || li.getBoundingClientRect().width === 0 ) {
			return null;
		}
		li.querySelector( 'a' ).focus();
		li.classList.add( 'hover' );
		const t = li.getBoundingClientRect();
		const q = w.getBoundingClientRect();
		li.classList.remove( 'hover' );
		const inView = q.left >= 0 && q.right <= window.innerWidth + 1 && q.height > 0;
		const anchored = q.left >= t.left - 1 && q.left <= t.right + 1;
		return inView && anchored ? 'anchored' : `trigger ${ Math.round( t.left ) }-${ Math.round( t.right ) }, submenu ${ Math.round( q.left ) }-${ Math.round( q.right ) }`;
	} );
	// The site menu's dropdown with the list scrolled back to its start: open, and painted under the bar.
	res.dropdown = await page.evaluate( () => {
		const li = document.getElementById( 'wp-admin-bar-site-name' );
		const w = li && li.querySelector( '.ab-sub-wrapper' );
		if ( ! w ) {
			return null;
		}
		li.parentElement.scrollLeft = 0;
		li.classList.add( 'hover' );
		const q = w.getBoundingClientRect();
		const hit = document.elementFromPoint( q.left + Math.min( q.width / 2, 20 ), q.top + q.height / 2 );
		return q.height > 0 && w.contains( hit ) ? 'visible' : `clipped (${ Math.round( q.height ) }px tall, ${ hit ? hit.id || hit.tagName : 'nothing' } at its middle)`;
	} );
	await context.close();
	return res;
}
const trackFocus = () => {
	window.__seen = [];
	document.addEventListener( 'focusin', ( e ) => window.__seen.push( e.target.id || e.target.closest( 'li[id]' )?.id || e.target.className ) );
};

// 1. A hover fill the theme sets on the link through a :hover on its parent.
let r = await sweepPage( 'hover.html', 1280 );
let f = r.failures.filter( ( x ) => x.check === 'contrast:hover' && /t-parent-hover/.test( x.selector ) );
check( 'hover fill on the link from a parent :hover is measured under the real pointer and owned by the theme', f.length === 1 && f[ 0 ].owner === 'theme' && f[ 0 ].ratio < 2, brief( r.failures ) );
// 2. A hover fill on the parent with the text color from core: the theme set one side of the pair.
f = r.failures.filter( ( x ) => x.check === 'contrast:hover' && /t-card-link/.test( x.selector ) );
check( 'hover fill on the parent counts, and a theme fill under core text is the theme\'s', f.length === 1 && f[ 0 ].owner === 'theme' && f[ 0 ].ratio < 2, brief( r.failures ) );

// 3. A focus whose computed style changes but paints nothing; the buttons around it paint a ring.
r = await sweepPage( 'focus.html', 1280, trackFocus );
f = r.failures.filter( ( x ) => x.check === 'focus-visible' );
check( 'a focus that paints nothing fails on screenshots; painted rings, one drawn on a card through :has(), pass and Tab moves on', f.length === 1 && /t-none/.test( f[ 0 ].selector ) && f[ 0 ].noVisibleChange && r.seen.filter( ( x ) => /t-ring|t-none/.test( x ) ).length >= 3, `${ brief( r.failures ) }; focused ${ r.seen.join( ', ' ) }` );
r = await sweepPage( 'same-label.html', 1280, trackFocus );
f = r.failures.filter( ( x ) => x.check === 'focus-visible' );
check( 'two controls with the same selector and label don\'t end the Tab scan: the third, which paints nothing, fails', f.length === 1 && /t-none/.test( f[ 0 ].selector ), `${ brief( r.failures ) }; focused ${ r.seen.join( ', ' ) }` );
r = await sweepPage( 'focus.html', 1280, trackFocus );
const paints = report( { surfaces: [ 'front-end' ], tags: [], routes: [], adminScreens: [], skipped: [] }, [ r ] );
check( 'a focus that paints nothing is a blocking failure (exit 1), not a run problem', paints.exitCode === 1 && paints.counts?.theme >= 1 && ! paints.problems.length, `exit ${ paints.exitCode }; problems ${ paints.problems.join( '; ' ) }` );

// 3b. 110 controls with a ring, then one whose focus paints nothing: Tab reaches the 111th.
r = await sweepPage( 'many-controls.html', 1280 );
f = r.failures.filter( ( x ) => x.check === 'focus-visible' );
check( 'Tab reaches a 111th control whose focus paints nothing, past the old 110-stop cap', f.length === 1 && /t-last/.test( f[ 0 ].selector ) && ! ( r.cutoffs || [] ).length, `${ brief( r.failures ) }; ${ r.stats?.tabStops } stops; cutoffs ${ ( r.cutoffs || r.limits || [] ).join( '; ' ) }` );
if ( CAP ) {
	const saved = CAP.tab;
	CAP.tab = 20;
	r = await sweepPage( 'many-controls.html', 1280 );
	CAP.tab = saved;
}
check( 'a Tab cap that cuts a page short is recorded and is a run problem (exit 2)', ( r.cutoffs || [] ).some( ( c ) => /Tab cap \(20\)/.test( c ) ) && runProblems( { surfaces: [ 'front-end' ] }, [ r ] ).some( ( x ) => /cut short/.test( x ) ), `cutoffs ${ ( r.cutoffs || [] ).join( '; ' ) }` );

// 3c. A covered link whose parent's hover sets #777 on #888: :hover forced on the whole chain.
r = await sweepPage( 'covered.html', 1280 );
f = r.failures.filter( ( x ) => x.check === 'contrast:hover' && /t-covered/.test( x.selector ) );
check( 'a covered link is hovered with its ancestors, so the parent\'s #777 on #888 fails, and the cover is named', f.length === 1 && f[ 0 ].ratio < 1.5 && f[ 0 ].owner === 'theme' && /t-cover-sheet/.test( ( r.covered || [] ).join( ' ' ) ), `${ brief( r.failures ) }; covered ${ ( r.covered || [] ).join( ', ' ) }` );

// 3d. Pale text fails on an active button and is exempt on an aria-disabled one (SC 1.4.3).
r = await sweepPage( 'inactive.html', 1280 );
f = r.failures.filter( ( x ) => /^contrast:/.test( x.check ) );
check( 'pale text fails on an active button and not on an aria-disabled one', f.some( ( x ) => /t-active/.test( x.selector ) ) && ! f.some( ( x ) => /t-off/.test( x.selector ) ), brief( f ) );

// 4. Skip links parked off screen: not hovered alone; measured focused under the real pointer.
r = await sweepPage( 'skip.html', 1280 );
f = r.failures.filter( ( x ) => x.check === 'contrast:hover' && /t-skip/.test( x.selector ) );
check( 'an off-screen skip link is not hovered alone over the resting background', ! f.length, brief( f ) );
f = r.failures.filter( ( x ) => x.check === 'contrast:focus+hover' );
check( 'skip links are measured focused under the pointer, against the fill they show: #222 on #000 fails, #eee passes', f.length === 1 && /t-skip-bad/.test( f[ 0 ].selector ) && f[ 0 ].owner === 'theme' && /t-skip-bad/.test( f[ 0 ].bgFrom || '' ), brief( r.failures ) );

// 4. A toolbar the theme lays out in one unshrinking row: the field past the edge is the theme's.
r = await sweepPage( 'layout.html', 1280 );
f = r.failures.filter( ( x ) => x.check === 'focus-visible' && /t-bar-search/.test( x.selector ) );
check( 'focus pushed out of the viewport by a theme layout rule is the theme\'s, in the admin bar too', f.length === 1 && f[ 0 ].owner === 'theme' && /flex-shrink/.test( f[ 0 ].layoutSource?.value || '' ), brief( r.failures ) );

// 5. The theme's real admin.css with a 75-character display name: every toolbar stop in view.
for ( const width of [ 783, 1280 ] ) {
	r = await sweepPage( 'admin-bar.html', width, trackFocus );
	f = r.failures.filter( ( x ) => /^focus-(visible|obscured)$/.test( x.check ) && /wpadminbar|adminbar/.test( x.selector ) );
	check( `admin.css keeps the toolbar search and My account in view with a long name at ${ width }px`, ! f.length && r.seen.includes( 'adminbar-search' ), `${ brief( f ) }; focused ${ r.seen.join( ', ' ) }` );
}
// 5b. Eight plugin links: every link stays reachable and in view when focused (core hides them at
// 782px and below), and the site menu's dropdown still opens unclipped under the bar.
for ( const width of [ 781, 782, 783, 1024, 1280 ] ) {
	r = await sweepPage( 'admin-bar-populated.html', width, trackFocus );
	f = r.failures.filter( ( x ) => /^focus-(visible|obscured)$/.test( x.check ) );
	const links = [ ...new Set( r.seen.filter( ( x ) => /^wp-admin-bar-plugin-link-/.test( x ) ) ) ];
	check( `admin.css keeps all eight plugin links in view when focused at ${ width }px`, ! f.length && links.length === ( width > 782 ? 8 : 0 ) && r.seen.includes( 'wp-admin-bar-my-account' ), `${ brief( f ) }; focused ${ r.seen.join( ', ' ) }` );
	if ( width > 782 ) {
		check( `the site menu's dropdown opens unclipped below the bar at ${ width }px`, r.dropdown === 'visible', `dropdown ${ r.dropdown }` );
		check( `the last plugin link's submenu opens in view under its link at ${ width }px`, r.lastMenu === 'anchored', `last submenu ${ r.lastMenu }` );
	}
}

// 5b. The admin dark mode guard (Sol's PR 407 review): plugin cards stay readable before the
// guard script arrives, after it runs, after a card is repainted and after a card is inserted;
// a fill in the theme's own admin color is not taken for a plugin's; one cell's class change
// doesn't rescan the page.
{
	const context = await browser.newContext( { viewport: { width: 1280, height: 900 }, colorScheme: 'dark' } );
	const page = await context.newPage();
	let release;
	const held = new Promise( ( ok ) => ( release = ok ) );
	await page.route( '**/assets/js/admin-surfaces.js', async ( route ) => {
		await held;
		await route.continue();
	} );
	await page.goto( `${ base }/admin-dark.html`, { waitUntil: 'commit' } );
	await page.waitForSelector( '#repaint p' );
	await page.waitForFunction( () => [ ...document.styleSheets ].some( ( s ) => /admin-dark\.css/.test( s.href || '' ) ) );
	// Inherited ink on each card against the paint the plugin gave it.
	const cards = () => page.evaluate( () => {
		const c = document.createElement( 'canvas' ).getContext( '2d', { willReadFrequently: true } );
		const parse = ( v ) => {
			c.clearRect( 0, 0, 1, 1 );
			c.fillStyle = 'rgba(0,0,0,0)';
			c.fillStyle = v;
			c.fillRect( 0, 0, 1, 1 );
			const d = c.getImageData( 0, 0, 1, 1 ).data;
			return [ d[ 0 ], d[ 1 ], d[ 2 ], d[ 3 ] / 255 ];
		};
		const over = ( t, b ) => [ 0, 1, 2 ].map( ( i ) => t[ i ] * t[ 3 ] + b[ i ] * ( 1 - t[ 3 ] ) ).concat( 1 );
		const lum = ( x ) => {
			const v = x.slice( 0, 3 ).map( ( n ) => ( n /= 255 ) <= 0.03928 ? n / 12.92 : ( ( n + 0.055 ) / 1.055 ) ** 2.4 );
			return 0.2126 * v[ 0 ] + 0.7152 * v[ 1 ] + 0.0722 * v[ 2 ];
		};
		const ratio = ( a, b ) => ( Math.max( lum( a ), lum( b ) ) + 0.05 ) / ( Math.min( lum( a ), lum( b ) ) + 0.05 );
		const behind = ( el ) => {
			const chain = [];
			for ( let n = el; n; n = n.parentElement ) {
				chain.unshift( n );
			}
			return chain.reduce( ( acc, n ) => {
				const bg = parse( getComputedStyle( n ).backgroundColor );
				return bg[ 3 ] > 0 ? over( bg, acc ) : acc;
			}, [ 255, 255, 255, 1 ] );
		};
		return [ ...document.querySelectorAll( '.wrap > div' ) ].map( ( card ) => {
			const p = card.querySelector( 'p' );
			const paint = card.dataset.paint ? parse( card.dataset.paint ) : over( parse( getComputedStyle( card ).backgroundColor ), behind( card.parentElement ) );
			return { id: card.id, ratio: Math.round( ratio( parse( getComputedStyle( p ).color ), paint ) * 100 ) / 100, mark: card.getAttribute( 'data-cr-surface' ) };
		} );
	} );
	const low = ( list ) => list.filter( ( x ) => x.ratio < 4.5 );
	const pending = await cards();
	check( 'admin dark mode: plugin cards are readable while the guard script is still loading', ! low( pending ).length, JSON.stringify( low( pending ) ) );
	release();
	await page.waitForLoadState( 'load' );
	await page.waitForTimeout( 300 );
	const ran = await cards();
	check( 'admin dark mode: a white solid, gradient, color(srgb) and 49% white card read at 4.5:1 or more once the guard runs', ! low( ran ).length, JSON.stringify( low( ran ) ) );
	const themed = await page.evaluate( () => document.getElementById( 'themed' ).getAttribute( 'data-cr-surface' ) );
	check( 'admin dark mode: a control filled with --wp-admin-theme-color is not marked as a plugin fill', themed === null, `marked ${ themed }` );
	await page.evaluate( () => {
		document.getElementById( 'repaint' ).style.background = '#000';
	} );
	await page.evaluate( () => new Promise( ( ok ) => requestAnimationFrame( () => requestAnimationFrame( ok ) ) ) );
	const repainted = ( await cards() ).find( ( x ) => x.id === 'repaint' );
	check( 'admin dark mode: a light card repainted black drops its light mark and reads at 4.5:1 or more', repainted.ratio >= 4.5, JSON.stringify( repainted ) );
	const inserted = await page.evaluate( () => new Promise( ( ok ) => {
		const card = document.createElement( 'div' );
		card.className = 'plain';
		card.id = 'inserted';
		card.style.background = '#fff';
		card.dataset.paint = '#ffffff';
		card.innerHTML = '<p>Card an AJAX response inserted</p>';
		document.querySelector( '.wrap' ).appendChild( card );
		// The first frame after the insert is the first paint that can show it.
		requestAnimationFrame( () => ok( getComputedStyle( card.querySelector( 'p' ) ).color ) );
	} ) );
	const ins = ( await cards() ).find( ( x ) => x.id === 'inserted' );
	check( 'admin dark mode: a card inserted after load reads at 4.5:1 or more on the first frame', ins.ratio >= 4.5, `${ inserted }; ${ JSON.stringify( ins ) }` );
	const cost = await page.evaluate( () => new Promise( ( ok ) => {
		const body = document.querySelector( '#big tbody' );
		body.innerHTML = Array.from( { length: 1000 }, ( _, r ) => `<tr>${ Array.from( { length: 5 }, ( __, c ) => `<td><span>r${ r }c${ c }</span></td>` ).join( '' ) }</tr>` ).join( '' );
		requestAnimationFrame( () => requestAnimationFrame( () => {
			let calls = 0;
			const real = window.getComputedStyle;
			window.getComputedStyle = function ( ...a ) {
				calls++;
				return real.apply( this, a );
			};
			body.querySelector( 'td' ).classList.add( 'picked' );
			requestAnimationFrame( () => requestAnimationFrame( () => {
				window.getComputedStyle = real;
				ok( calls );
			} ) );
		} ) );
	} ) );
	check( 'admin dark mode: one class change on one of 5,000 cells costs under 300 style reads, not a page rescan', cost < 300, `${ cost } getComputedStyle calls` );
	await context.close();
}
{
	// Forced colors with the stored dark choice: the browser's palette rules, so the content layer stays off.
	const context = await browser.newContext( { viewport: { width: 1280, height: 900 }, colorScheme: 'dark', forcedColors: 'active' } );
	const page = await context.newPage();
	await page.goto( `${ base }/admin-dark.html`, { waitUntil: 'load' } );
	const state = await page.evaluate( () => ( { scheme: document.documentElement.getAttribute( 'data-cr-admin-scheme' ), canvas: document.documentElement.getAttribute( 'data-cr-admin-canvas' ), marks: document.querySelectorAll( '[data-cr-surface]' ).length } ) );
	check( 'admin dark mode: under forced colors the content layer and its marks stay off', state.scheme === 'dark' && state.canvas === null && state.marks === 0, JSON.stringify( state ) );
	await context.close();
}


// 5c. Admin ownership (Sol's PR 407 review): a cover the theme places only in dark mode owns the
// focus it hides there, and the light-mode owner (the plugin's own overlay) doesn't carry over; a
// color the theme changes by 0.005:1 in dark stays the theme's and fails the run.
{
	const measureAdmin = async ( file, mode ) => {
		const context = await browser.newContext( { viewport: { width: 1280, height: 700 }, reducedMotion: 'reduce', deviceScaleFactor: 1, colorScheme: mode === 'light' ? 'light' : 'dark' } );
		const page = await context.newPage();
		const response = await page.goto( `${ base }/${ file }`, { waitUntil: 'load' } );
		if ( mode !== 'light' ) {
			await page.evaluate( () => document.documentElement.setAttribute( 'data-cr-admin-scheme', 'dark' ) );
		}
		const res = await measurePage( page, { surface: 'admin-screen', route: file, path: `/${ file }`, logged: true, width: 1280, mode, status: response.status(), screenOwner: 'plugin:fixture' } );
		await context.close();
		return res;
	};
	const adminMeta = { surfaces: [ 'admin-screen' ], tags: [], routes: [], adminScreens: [], skipped: [], versions: {} };
	const coverLight = await measureAdmin( 'admin-cover.html', 'light' );
	const coverDark = await measureAdmin( 'admin-cover.html', 'dark' );
	const darkCover = coverDark.failures.filter( ( f ) => /focus-obscured|focus-visible/.test( f.check ) );
	check( 'a focus cover the theme places only in dark mode is the theme\'s', darkCover.some( ( f ) => f.check === 'focus-obscured' ) && darkCover.every( ( f ) => f.owner === 'theme' ), brief( darkCover ) );
	const lightCover = coverLight.failures.filter( ( f ) => f.check === 'focus-obscured' );
	check( 'the plugin\'s own overlay covering the same control in light mode is the plugin\'s', lightCover.length && lightCover.every( ( f ) => f.owner === 'plugin:fixture' ), brief( lightCover ) );
	// As Sol isolated it: the dark rows carry the theme as owner, so only markInLight() can move them.
	const darkTheme = { ...coverDark, failures: coverDark.failures.map( ( f ) => ( /focus-obscured|focus-visible/.test( f.check ) ? { ...f, owner: 'theme' } : { ...f } ) ) };
	const changed = report( adminMeta, [ { ...coverLight, failures: coverLight.failures.map( ( f ) => ( { ...f } ) ) }, darkTheme ], { entries: [] } );
	const moved = changed.uniq.filter( ( u ) => u.mode === 'dark' && /focus-obscured|focus-visible/.test( u.check ) );
	check( 'a dark-mode cover whose cause changed from the plugin to the theme keeps the theme as owner', moved.length && moved.every( ( u ) => u.owner === 'theme' && u.ownerFrom !== 'light' ), brief( moved ) );
	const tintLight = await measureAdmin( 'admin-contrast.html', 'light' );
	const tintDark = await measureAdmin( 'admin-contrast.html', 'dark' );
	// Reviewed plugin entries seeded at the light-mode ratios, for light and dark, as a baseline built
	// from a light-only run would hold them.
	const seeded = [ 'light', 'dark' ].flatMap( ( mode ) => tintLight.failures.filter( ( f ) => f.owner === 'plugin:fixture' ).map( ( f ) => ( { owner: f.owner, version: null, surface: 'admin-screen', screen: 'admin-contrast.html', mode, check: f.check, selector: f.selector, ratio: f.ratio, ...( f.fg ? { fg: f.fg } : {} ), ...( f.bg ? { bg: f.bg } : {} ) } ) ) );
	const tint = report( adminMeta, [ tintLight, tintDark ], { entries: seeded } );
	const darkRows = tint.uniq.filter( ( u ) => u.mode === 'dark' );
	check( 'a theme color 0.005:1 worse in dark (4.4897 to 4.4845) stays the theme\'s and fails the run', tint.exitCode === 1 && darkRows.length && darkRows.every( ( u ) => u.status === 'theme' ), `exit ${ tint.exitCode }; ${ darkRows.map( ( u ) => `${ u.check } ${ u.status } ${ u.ratio }` ).join( ' | ' ) }` );
	const faded = await measureAdmin( 'admin-faded.html', 'dark' );
	const pf = faded.failures.filter( ( f ) => f.check === 'axe:color-contrast' && /pf|plugin-faded/.test( f.selector + ( f.html || '' ) ) );
	const tf = faded.failures.filter( ( f ) => f.check === 'axe:color-contrast' && /tf|theme-faded/.test( f.selector + ( f.html || '' ) ) );
	check( 'theme ink that fails only through a plugin\'s 50% opacity is the plugin\'s; through the theme\'s own opacity it stays the theme\'s', pf.length && pf.every( ( f ) => f.owner === 'plugin:fixture' ) && tf.length && tf.every( ( f ) => f.owner === 'theme' ), `plugin-faded: ${ brief( pf ) }; theme-faded: ${ brief( tf ) }` );
	{
		const context = await browser.newContext( { viewport: { width: 1280, height: 700 } } );
		const page = await context.newPage();
		await page.goto( `${ base }/field-scroll.html`, { waitUntil: 'load' } );
		await page.addScriptTag( { content: probeSource } );
		const field = await page.evaluate( () => {
			const items = window.__crSweep.collect( 100 );
			const it = items.find( ( x ) => /field/.test( x.selector ) );
			window.scrollTo( 0, 2500 );
			return window.__crSweep.fieldChecks( it ).find( ( f ) => f.check === 'field-boundary' );
		} );
		check( 'a field scrolled out of view by the hover pass is measured on screen: its 1px #8a8178 border reads 4.67:1', field && field.ratio > 4.6, JSON.stringify( field ) );
		await context.close();
	}
	const { worse = () => false } = await import( './report.mjs' );
	check( 'a plugin failure with other colors than its baseline entry is worse at any lower ratio', worse( { ratio: 4.4845, fg: '#6e7884', bg: '#ffffff' }, { ratio: 4.4897, fg: '#6e7883', bg: '#ffffff' } ) && ! worse( { ratio: 4.4845, fg: '#6e7883', bg: '#ffffff' }, { ratio: 4.4897, fg: '#6e7883', bg: '#ffffff' } ), 'worse() missed the recolor' );
}

// 5d. The admin dark ink lint (Sol's PR 407 review): each bypass yields a violation.
{
	const { lint } = await import( '../lint/admin-dark-pairs.mjs' );
	const bypasses = {
		'a :not() of a chrome id': ':root[data-cr-admin-scheme="dark"] .wrap:not(#adminmenu) { color: #fbfaf5 }',
		'a :where() with a light-mode branch': ':where(:root[data-cr-admin-scheme="dark"] #wpbody, .wrap) { color: #fbfaf5; background: #1a1714 }',
		'a shorthand that cancels its fill': ':root[data-cr-admin-scheme="dark"][data-cr-admin-canvas="ready"] #wpcontent { color: #fbfaf5; background-color: #1a1714; background: none }',
		'ink on content before the guard has run': ':root[data-cr-admin-scheme="dark"] #wpbody-content { color: #fbfaf5; background-color: #1a1714 }',
	};
	for ( const [ name, css ] of Object.entries( bypasses ) ) {
		check( `admin dark lint rejects ${ name }`, lint( css ).length > 0, 'no violation' );
	}
	check( 'admin dark lint passes the shipped sheet', ! lint( fs.readFileSync( path.join( root, 'assets/css/admin-dark.css' ), 'utf8' ) ).length, 'violations in admin-dark.css' );
}

await browser.close();
server.close();

// 5c. Exit policy against a baseline of reviewed third-party failures.
const meta = { surfaces: [ 'admin-screen' ], tags: [], routes: [], adminScreens: [], skipped: [], versions: { core: '7.2', 'plugin:wordpress-seo': '28.7' } };
const fail = ( extra ) => ( { check: 'focus-visible', sc: '2.4.7', selector: '#wpseo a', owner: 'plugin:wordpress-seo', ...extra } );
const adminRow = ( failures ) => ( { surface: 'admin-screen', route: 'wpseo_dashboard', width: 1280, mode: 'light', status: 200, failures } );
const entry = { owner: 'plugin:wordpress-seo', version: '28.7', surface: 'admin-screen', screen: 'wpseo_dashboard', mode: 'light', check: 'focus-visible', selector: '#wpseo a', ratio: null };
const exitOf = ( rows, entries, m = meta ) => report( m, rows, { entries } ).exitCode;
check( 'a reviewed third-party failure in the baseline exits 0 and stays in the report', exitOf( [ adminRow( [ fail() ] ) ], [ entry ] ) === 0 && /reviewed/.test( report( meta, [ adminRow( [ fail() ] ) ], { entries: [ entry ] } ).markdown ), 'not exit 0' );
check( 'a third-party failure missing from the baseline is new: exit 1', exitOf( [ adminRow( [ fail() ] ) ], [] ) === 1, 'not exit 1' );
check( 'the same failure on another plugin version is new: exit 1', exitOf( [ adminRow( [ fail() ] ) ], [ entry ], { ...meta, versions: { 'plugin:wordpress-seo': '28.8' } } ) === 1, 'not exit 1' );
check( 'a baselined contrast failure that got worse exits 1', exitOf( [ adminRow( [ fail( { check: 'contrast:hover', ratio: 2.1 } ) ] ) ], [ { ...entry, check: 'contrast:hover', ratio: 3.03 } ] ) === 1, 'not exit 1' );
check( 'a failure with no owner exits 1', exitOf( [ adminRow( [ fail( { ownerUnresolved: true } ) ] ) ], [ entry ] ) === 1, 'not exit 1' );
check( 'a theme-owned failure exits 1 whatever the baseline says', exitOf( [ adminRow( [ fail( { owner: 'theme' } ) ] ) ], [ { ...entry, owner: 'theme' } ] ) === 1, 'not exit 1' );
check( 'the editor chrome in OS dark mode matches its light entries: it keeps core\'s light scheme', exitOf( [ { ...adminRow( [ fail() ] ), surface: 'editor-chrome', mode: 'dark-os' } ], [ { ...entry, surface: 'editor-chrome' } ], { ...meta, surfaces: [ 'editor-chrome' ] } ) === 0, 'not exit 0' );
check( 'an admin screen in dark or OS dark mode doesn\'t match a light entry: it has the theme\'s dark mode', [ 'dark', 'dark-os' ].every( ( mode ) => exitOf( [ { ...adminRow( [ fail() ] ), mode } ], [ entry ] ) === 1 ), 'not exit 1' );
{
	const r = report( meta, [ adminRow( [ fail() ] ), { ...adminRow( [ fail(), fail( { selector: '#wpseo .card' } ) ] ), mode: 'dark' } ], { entries: [ entry ] } );
	const own = ( mode, owner, ratio ) => ( { ...adminRow( [ fail( { check: 'axe:color-contrast', selector: '.yst-text-tiny', owner, ratio } ) ] ), mode } );
	const back = report( meta, [ own( 'light', 'plugin:wordpress-seo', 2.34 ), own( 'dark', 'theme', 3.23 ) ], { entries: [] } );
	const kept = report( meta, [ own( 'light', 'plugin:wordpress-seo', 4.4 ), own( 'dark', 'theme', 3.23 ) ], { entries: [] } );
	check( 'a theme-named dark failure that fails no better in light under a plugin goes back to that plugin; one worse in dark stays the theme\'s', back.counts.theme === 0 && back.fromLight === 1 && kept.counts.theme === 1, `back theme ${ back.counts.theme } fromLight ${ back.fromLight }, kept theme ${ kept.counts.theme }` );
	check( 'a dark-mode third-party failure identical in light is listed apart; one only in dark is not', r.sameInLight === 1 && r.darkThird === 2 && /## Third-party failures also in light/.test( r.markdown ), `sameInLight ${ r.sameInLight }, darkThird ${ r.darkThird }` );
}
check( 'a front-end failure in OS dark mode doesn\'t match a light entry', exitOf( [ { ...adminRow( [ fail() ] ), surface: 'front-end', mode: 'dark-os' } ], [ { ...entry, surface: 'front-end' } ], { ...meta, surfaces: [ 'front-end' ] } ) === 1, 'not exit 1' );
check( 'reviewed failures plus a run problem exit 2', exitOf( [ adminRow( [ fail() ] ), { ...adminRow( [] ), route: 'plugins', status: 500 } ], [ entry ] ) === 2, 'not exit 2' );

// 5d. baseline.mjs admits a third-party failure only from a page that loaded none of the theme's CSS.
{
	const dir = path.join( root, 'tests', 'output', 'sweep-selftest', 'baseline' );
	fs.rmSync( dir, { recursive: true, force: true } );
	fs.mkdirSync( dir, { recursive: true } );
	const run = ( theme, rows ) => ( { meta: { ...meta, base: 'http://site', theme, at: '2026-11-28' }, results: rows } );
	const page = ( route, failures, themeSheets ) => ( { ...adminRow( failures ), route, themeSheets } );
	const write = ( name, data ) => {
		fs.writeFileSync( path.join( dir, name ), JSON.stringify( data ) );
		return path.join( dir, name );
	};
	const withFile = write( 'with.json', run( 'courtneyr-child', [ page( 'clean', [ fail() ], [ 'x' ] ), page( 'dirty', [ fail() ], [ 'x' ] ), page( 'mine', [ fail( { owner: 'theme' } ) ], [ 'x' ] ), page( 'dimmed', [ fail( { check: 'contrast:hover', ratio: 2.23 } ) ], [ 'x' ] ) ] ) );
	const withoutFile = write( 'without.json', run( 'courtneyr-child', [ page( 'clean', [ fail() ], [] ), page( 'dirty', [ fail() ], [ '/wp-content/themes/courtneyr-child/assets/css/admin.css' ] ), page( 'mine', [ fail( { owner: 'theme' } ) ], [] ), page( 'dimmed', [ fail( { check: 'contrast:hover', ratio: 4.48 } ) ], [] ) ] ) );
	const out = path.join( dir, 'baseline.json' );
	const b = spawnSync( process.execPath, [ path.join( here, 'baseline.mjs' ), '--with', withFile, '--without', withoutFile, '--write', out ], { encoding: 'utf8' } );
	const got = fs.existsSync( out ) ? JSON.parse( fs.readFileSync( out, 'utf8' ) ).entries.map( ( e ) => e.screen ) : [];
	check( 'baseline.mjs admits a failure reproduced on a page with none of the theme\'s CSS, and not one from a page with some, a theme-owned one, or one the theme makes worse (2.23:1 styled, 4.48:1 clean)', b.status === 0 && got.join() === 'clean', `exit ${ b.status }; admitted ${ got.join( ', ' ) || 'none' }; ${ ( b.stdout + b.stderr ).trim().slice( 0, 200 ) }` );
}

// 5e. Ids that change on every load don't change a baseline key.
{
	const pairs = [
		[ '#headlessui-dialog-panel-\\:r6\\: > a', '#headlessui-dialog-panel-\\:rb\\: > a' ],
		[ '#list-view-0-block-f9f7bec9-ed09-4ee2-ab87-4a68c6361863 > td', '#list-view-0-block-5397a6c9-8c2e-418c-bd93-5e8fee74cb5d > td' ],
		[ '#block-f9f7bec9-ed09-4ee2-ab87-4a68c6361863 p', '#block-5397a6c9-8c2e-418c-bd93-5e8fee74cb5d p' ],
	];
	const marks = [ [ '#tnp-body > .button-primary[data-cr-surface="light"][target="_blank"]', '#tnp-body > .button-primary[target="_blank"]' ], [ 'p[data-cr-ink="repair"] > a', 'p > a' ], [ '#html5_1k8l3p5hgrct1b9t78v17qo8983', '#html5_1k8kvste1a3e10bg1ruo1a381rtc3' ] ];
	check( 'the admin dark mode\'s marks and Plupload ids drop out of a selector, so dark and light keys match', marks.every( ( [ x, y ] ) => normalizeSelector( x ) === normalizeSelector( y ) ), marks.map( ( [ x, y ] ) => `${ normalizeSelector( x ) } vs ${ normalizeSelector( y ) }` ).join( '; ' ) );
	check( 'React useId values and block UUIDs in a selector normalize to one baseline key', pairs.every( ( [ x, y ] ) => normalizeSelector( x ) === normalizeSelector( y ) && normalizeSelector( x ) !== x ), pairs.map( ( [ x, y ] ) => `${ normalizeSelector( x ) } vs ${ normalizeSelector( y ) }` ).join( '; ' ) );
}

// 6. Incomplete runs.
const row = ( extra ) => ( { surface: 'front-end', route: 'home', width: 390, mode: 'light', status: 200, failures: [], ...extra } );
check( 'no pages is a run problem', runProblems( { surfaces: [ 'front-end' ] }, [] ).length > 0, 'no problem reported' );
check( 'a wanted surface with no pages is a run problem', runProblems( { surfaces: [ 'front-end', 'admin-screen' ] }, [ row() ] ).some( ( x ) => /admin-screen/.test( x ) ), 'no problem reported' );
check( 'an unexpected HTTP status is a run problem', runProblems( { surfaces: [ 'front-end' ] }, [ row( { status: 500 } ) ] ).some( ( x ) => /HTTP 500/.test( x ) ), 'no problem reported' );
check( 'the 404 route answering 404 is not a problem', ! runProblems( { surfaces: [ 'front-end' ] }, [ row( { route: '404', status: 404 } ) ] ).length, 'problem reported' );
const cli = spawnSync( process.execPath, [ path.join( here, 'sweep.mjs' ) ], { env: { ...process.env, CR_BASE_URL: base, CR_SWEEP_USER: 'selftest', CR_SWEEP_PASS: 'selftest', CR_SWEEP_ROUTES: 'spelled-wrong', CR_SWEEP_OUT: path.join( root, 'tests', 'output', 'sweep-selftest' ) }, encoding: 'utf8' } );
check( 'a misspelled route stops the sweep before it runs, with exit 2', cli.status === 2 && /unknown routes spelled-wrong/.test( cli.stderr ), `exit ${ cli.status }: ${ ( cli.stderr || '' ).trim().slice( 0, 200 ) }` );

// 7. published-diff checks both manifests against the routes.json matrix: a shot missing from one
// capture or errored fails, two empty captures fail, and a complete pair passes.
const out = path.join( root, 'tests', 'output', 'sweep-selftest', 'diff' );
const png = Buffer.from( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64' );
const matrix = ( names ) => Object.fromEntries( names.flatMap( ( route ) => [ 390, 1280 ].flatMap( ( width ) => [ 'light', 'dark' ].map( ( mode ) => [ `${ route }-${ width }-${ mode }`, { route, path: '/', width, mode, status: 200, regions: {} } ] ) ) ) );
function diffRun( routes, captures ) {
	fs.rmSync( out, { recursive: true, force: true } );
	fs.mkdirSync( out, { recursive: true } );
	if ( routes ) {
		fs.writeFileSync( path.join( out, 'routes.json' ), JSON.stringify( routes.map( ( name ) => ( { name, path: '/' } ) ) ) );
	}
	for ( const [ ref, shots ] of Object.entries( captures ) ) {
		fs.mkdirSync( path.join( out, ref ), { recursive: true } );
		fs.writeFileSync( path.join( out, ref, 'manifest.json' ), JSON.stringify( { ref, commit: ref, shots } ) );
		Object.keys( shots ).filter( ( n ) => ! shots[ n ].error ).forEach( ( n ) => fs.writeFileSync( path.join( out, ref, `${ n }.png` ), png ) );
	}
	return spawnSync( process.execPath, [ path.join( here, 'published-diff.mjs' ), 'compare', '--out', out, '--a', 'a', '--b', 'b' ], { env: { ...process.env, CR_BASE_URL: base }, encoding: 'utf8' } );
}
const broken = matrix( [ 'home', 'broken' ] );
broken[ 'broken-390-light' ] = { route: 'broken', error: 'net::ERR_ABORTED' };
const onlyA = matrix( [ 'home', 'only-a', 'broken' ] );
let diff = diffRun( [ 'home', 'only-a', 'broken' ], { a: onlyA, b: broken } );
check( 'published-diff exits 1 when a shot is missing from one capture or errored', diff.status === 1 && /only-a-390-light/.test( diff.stderr ) && /broken-390-light/.test( diff.stderr ), `exit ${ diff.status }: ${ ( diff.stderr || diff.stdout ).trim().slice( 0, 300 ) }` );
diff = diffRun( [], { a: {}, b: {} } );
check( 'published-diff exits 1 on two empty captures with no routes', diff.status === 1, `exit ${ diff.status }: ${ ( diff.stderr || diff.stdout ).trim().slice( 0, 300 ) }` );
diff = diffRun( [ 'home' ], { a: {}, b: {} } );
check( 'published-diff exits 1 on two empty captures of a nonempty matrix', diff.status === 1 && /home-1280-dark/.test( diff.stderr ), `exit ${ diff.status }: ${ ( diff.stderr || diff.stdout ).trim().slice( 0, 300 ) }` );
diff = diffRun( [ 'home' ], { a: matrix( [ 'home' ] ), b: matrix( [ 'home' ] ) } );
check( 'published-diff exits 0 on a complete pair', diff.status === 0, `exit ${ diff.status }: ${ ( diff.stderr || diff.stdout ).trim().slice( 0, 300 ) }` );
fs.rmSync( path.join( root, 'tests', 'output', 'sweep-selftest' ), { recursive: true, force: true } );

const missed = results.filter( ( x ) => ! x.ok ).length;
console.log( `sweep self-test: ${ results.length - missed } of ${ results.length } pass` );
process.exit( missed ? 1 : 0 );
