// The Blog contents rail stays in the gutter beside the prose column (Courtney, 2026-12-01). On
// courtneyr.dev an article with evidence labels widened Post Kinds' .pkiw-singular-entry to 1100px
// and the rail, offset from that wrapper's edge, started at -166px at 1280px and -38px at 1536px.
//
//   CR_BASE_URL=http://127.0.0.1:9400 [CR_SHOTS=<dir>] node tests/browser/toc-rail-position.mjs
//
// Runs on the published-page baseline's Playground fixture (.github/workflows/toc-rail.yml):
// /w0-evidence/ (default single template, evidence label, wide wrapper) and /w0-long-form/ (the
// wrapper at the prose width), logged out and in. Draws scrollbars, as a desktop browser does.
// Prints one PASS or FAIL line per check and exits 1 on any FAIL.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = ( process.env.CR_BASE_URL || '' ).replace( /\/+$/, '' );
const LOGIN = process.env.CR_ADMIN_LOGIN || '';
const PASS = process.env.CR_ADMIN_PASS_FILE ? fs.readFileSync( process.env.CR_ADMIN_PASS_FILE, 'utf8' ).trim() : '';
const SHOTS = process.env.CR_SHOTS || '';
if ( ! BASE || ! LOGIN || ! PASS ) {
	console.error( 'CR_BASE_URL, CR_ADMIN_LOGIN and CR_ADMIN_PASS_FILE are required.' );
	process.exit( 2 );
}
if ( SHOTS ) {
	fs.mkdirSync( SHOTS, { recursive: true } );
}

let failures = 0;
const check = ( ok, label, detail = '' ) => {
	console.log( `${ ok ? 'PASS' : 'FAIL' } ${ label }${ detail ? ` (${ detail })` : '' }` );
	if ( ! ok ) {
		failures++;
	}
};

const RAIL = '.single-post__content .cr-toc.cr-toc--blog';
const GAP = 32; // --cr-space-xl, the gap the rail keeps from the prose.
const ROUTES = [
	{ path: '/w0-evidence/', wide: true },
	{ path: '/w0-long-form/', wide: false },
];

const browser = await chromium.launch( { ignoreDefaultArgs: [ '--hide-scrollbars' ] } );
let loggedIn;
{
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto( `${ BASE }/wp-login.php`, { waitUntil: 'load' } );
	await page.fill( '#user_login', LOGIN );
	await page.fill( '#user_pass', PASS );
	await Promise.all( [ page.waitForURL( ( u ) => ! u.pathname.includes( 'wp-login.php' ), { timeout: 60000 } ), page.click( '#wp-submit' ) ] );
	loggedIn = await context.storageState();
	await context.close();
}

async function measure( route, width, auth ) {
	const context = await browser.newContext( { viewport: { width, height: 900 }, deviceScaleFactor: 1, storageState: auth === 'in' ? loggedIn : undefined } );
	const page = await context.newPage();
	const response = await page.goto( BASE + route.path, { waitUntil: 'load' } );
	await page.evaluate( () => document.fonts.ready );
	const tag = `${ route.path } ${ width } ${ auth }`;
	const where = new URL( page.url() ).pathname;
	const admin = await page.evaluate( () => !! document.getElementById( 'wpadminbar' ) );
	const loaded = response && response.status() === 200 && where === route.path && admin === ( auth === 'in' );
	check( loaded, `${ tag }: answers 200 ${ auth === 'in' ? 'logged in' : 'logged out' }`, `${ response?.status() } ${ where } admin bar ${ admin }` );
	const m = await page.evaluate( ( sel ) => {
		const nav = document.querySelector( sel );
		const wrap = nav?.closest( '.h-entry.pkiw-singular-entry' );
		// The prose column: the first paragraph of the entry content without an alignment.
		const prose = document.querySelector( '.single-post__content .e-content > p:not([class*="align"]), .single-post__content > p:not([class*="align"])' );
		const main = document.querySelector( 'main.single-post' );
		if ( ! nav || ! prose ) {
			return { nav: !! nav, prose: !! prose };
		}
		const r = nav.getBoundingClientRect();
		const p = prose.getBoundingClientRect();
		const cs = getComputedStyle( nav );
		return {
			nav: true,
			prose: true,
			wrapped: !! wrap,
			wrapWidth: wrap ? wrap.getBoundingClientRect().width : 0,
			proseLeft: p.left,
			proseWidth: p.width,
			left: r.left,
			right: r.right,
			position: cs.position,
			float: cs.float,
			pad: main ? parseFloat( getComputedStyle( main ).paddingLeft ) : 0,
			layout: document.documentElement.clientWidth,
		};
	}, RAIL );
	return { page, context, tag, m };
}

const r1 = ( n ) => Math.round( n * 10 ) / 10;
for ( const route of ROUTES ) {
	for ( const auth of [ 'out', 'in' ] ) {
		for ( const width of [ 1280, 1440, 1536, 1600 ] ) {
			const { page, context, tag, m } = await measure( route, width, auth );
			check( m.nav && m.prose, `${ tag }: the article renders its contents and prose` );
			if ( m.nav && m.prose ) {
				check( m.wrapped, `${ tag }: precondition, the contents sit inside .h-entry.pkiw-singular-entry` );
				if ( route.wide ) {
					check( m.wrapWidth > m.proseWidth + 100, `${ tag }: precondition, the evidence label widens the wrapper past the prose`, `wrapper ${ r1( m.wrapWidth ) }px, prose ${ r1( m.proseWidth ) }px` );
				}
				const detail = `rail ${ r1( m.left ) }-${ r1( m.right ) }, prose from ${ r1( m.proseLeft ) }, root padding ${ m.pad }px, layout ${ m.layout }px`;
				check( m.position === 'sticky', `${ tag }: the contents render as the sticky rail`, m.position );
				check( m.left >= 0 && m.left >= m.pad - 0.5, `${ tag }: the rail starts on screen, at or past the root padding`, detail );
				check( m.right <= m.proseLeft - GAP + 0.5, `${ tag }: the rail ends a gap before the prose, no overlap`, detail );
				// The rail takes no room: hiding it moves nothing in the article.
				const moved = await page.evaluate( ( sel ) => {
					const nav = document.querySelector( sel );
					const blocks = [ ...document.querySelectorAll( '.single-post__content .e-content > *, .single-post__content .cr-evidence' ) ].slice( 0, 12 );
					const at = () => blocks.map( ( b ) => b.getBoundingClientRect() ).map( ( r ) => [ r.left, r.top ] );
					const before = at();
					nav.style.setProperty( 'display', 'none', 'important' );
					const after = at();
					nav.style.removeProperty( 'display' );
					return blocks.map( ( b, i ) => ( Math.abs( before[ i ][ 0 ] - after[ i ][ 0 ] ) > 0.5 || Math.abs( before[ i ][ 1 ] - after[ i ][ 1 ] ) > 0.5 ? `${ b.tagName.toLowerCase() }.${ [ ...b.classList ].slice( 0, 2 ).join( '.' ) } ${ Math.round( after[ i ][ 1 ] - before[ i ][ 1 ] ) }px` : null ) ).filter( Boolean );
				}, RAIL );
				check( moved.length === 0, `${ tag }: the rail pushes nothing in the article`, moved.join( ', ' ) );
				if ( SHOTS && auth === 'out' && route.wide && ( width === 1280 || width === 1536 ) ) {
					await page.screenshot( { path: path.join( SHOTS, `rail-evidence-${ width }.png` ), clip: { x: 0, y: 0, width: Math.min( width, Math.ceil( m.proseLeft + 200 ) ), height: 900 } } );
				}
			}
			await context.close();
		}
	}
}

// Guard: one pixel under the rail's threshold the contents stay in the page flow.
for ( const route of ROUTES ) {
	const { context, tag, m } = await measure( route, 1279, 'out' );
	check( m.nav && m.position !== 'sticky' && m.float === 'none', `${ tag }: under the threshold the contents stay in the page flow`, `${ m.position } float ${ m.float }` );
	await context.close();
}

await browser.close();
console.log( failures ? `${ failures } check(s) failed` : 'All checks passed' );
process.exit( failures ? 1 : 0 );
