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
const { measurePage } = await import( './sweep.mjs' );
const { runProblems } = await import( './report.mjs' );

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
check( 'a focus that paints nothing is a run problem', runProblems( { surfaces: [ 'front-end' ] }, [ r ] ).some( ( x ) => /paints nothing/.test( x ) ), runProblems( { surfaces: [ 'front-end' ] }, [ r ] ).join( '; ' ) );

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
	}
}
await browser.close();
server.close();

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
