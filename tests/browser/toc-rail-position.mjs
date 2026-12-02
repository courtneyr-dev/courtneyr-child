// The Blog contents rail stays in the gutter beside the prose column (Courtney, 2026-12-01). On
// courtneyr.dev an article with evidence labels widened Post Kinds' .pkiw-singular-entry to 1100px
// and the rail, offset from that wrapper's edge, started at -166px at 1280px and -38px at 1536px.
//
//   CR_BASE_URL=http://127.0.0.1:9400 [CR_SHOTS=<dir>] node tests/browser/toc-rail-position.mjs
//
// Runs on the published-page baseline's Playground fixture (.github/workflows/toc-rail.yml):
// /w0-evidence/ (default single template, evidence label, wide wrapper) and /w0-long-form/ (the
// wrapper at the prose width), logged out and in, from 1280 to 1760px and one pixel under each
// route's rail threshold. Draws scrollbars, as a desktop browser does.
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
let renderFailures = 0;
const check = ( ok, label, detail = '' ) => {
	console.log( `${ ok ? 'PASS' : 'FAIL' } ${ label }${ detail ? ` (${ detail })` : '' }` );
	if ( ! ok ) {
		failures++;
	}
};
// Render checks prove the fixture rendered, in either build, apart from what the comparison says.
// Any failure here exits 3, which fails main's leg too (.github/workflows/toc-rail.yml).
const renderCheck = ( ok, label, detail = '' ) => {
	console.log( `${ ok ? 'PASS' : 'FAIL' } render: ${ label }${ detail ? ` (${ detail })` : '' }` );
	if ( ! ok ) {
		renderFailures++;
	}
};

// CR_PLANT (dispatch only): hide or cover the rail after load, one way per run, to show the
// visibility check catches it. Every plant must fail the head leg.
// A round tag before the name (r1a-ul-opacity) keeps each run's plant branch name new.
const PLANT = ( process.env.CR_PLANT || '' ).replace( /^r\d+[a-z]*-/, '' );
const PLANTS = {
	cover: ( sel ) => {
		const r = document.querySelector( sel ).getBoundingClientRect();
		const d = document.createElement( 'div' );
		d.style.cssText = `position:fixed;left:${ r.left }px;top:${ r.top }px;width:${ r.width }px;height:${ r.height }px;background:#fbfaf5;z-index:99999;pointer-events:none`;
		document.body.append( d );
	},
	'ancestor-opacity': ( sel ) => ( document.querySelector( sel ).parentElement.style.opacity = '0' ),
	'text-fill': ( sel ) => document.querySelectorAll( `${ sel } a, ${ sel } h2` ).forEach( ( e ) => e.style.setProperty( '-webkit-text-fill-color', 'transparent' ) ),
	'clip-path': ( sel ) => ( document.querySelector( sel ).style.clipPath = 'inset(50%)' ),
	'self-before': ( sel ) => {
		const st = document.createElement( 'style' );
		st.textContent = `${ sel }::before{content:"";position:absolute;inset:0;background:#fbfaf5;z-index:5}`;
		document.head.append( st );
	},
	// Council round 1 on #422: hiding inside the nav.
	'link-visibility': ( sel ) => css( `${ sel } a{visibility:hidden}` ),
	'ul-opacity': ( sel ) => css( `${ sel } ul{opacity:0}` ),
	'ul-clip-path': ( sel ) => css( `${ sel } ul{clip-path:inset(50%)}` ),
	'ul-after-cover': ( sel ) => css( `${ sel } ul{position:relative}${ sel } ul::after{content:"";position:absolute;inset:0;background:#fbfaf5;z-index:5}` ),
	'children-opacity': ( sel ) => css( `${ sel } > *{opacity:0}` ),
	'fixed-after-cover': ( sel ) => {
		const r = document.querySelector( sel ).getBoundingClientRect();
		css( `body::after{content:"";position:fixed;left:${ r.left }px;top:${ r.top }px;width:${ r.width }px;height:${ r.height }px;background:#fbfaf5;z-index:99999;pointer-events:none}` );
	},
};
// Plants run inside the page, so css() is defined there too (see the page.evaluate call).
function css( text ) {
	const st = document.createElement( 'style' );
	st.textContent = text;
	document.head.append( st );
}
if ( PLANT && ! PLANTS[ PLANT ] ) {
	console.error( `Unknown CR_PLANT ${ PLANT }` );
	process.exit( 2 );
}

const RAIL = '.single-post__content .cr-toc.cr-toc--blog';
const GAP = 32; // --cr-space-xl, the gap the rail keeps from the prose.
// The width from which each route shows the rail: the column plus two gutters of rail, gap and
// root padding, plus a 16px scrollbar (cr-toc.css). Evidence labels take the prose's gutter, so on
// /w0-evidence/ the rail sits outside the 1100px wrapper.
const ROUTES = [
	{ path: '/w0-evidence/', wide: true, from: 1660 },
	{ path: '/w0-long-form/', wide: false, from: 1280 },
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
	renderCheck( loaded, `${ tag }: answers 200 ${ auth === 'in' ? 'logged in' : 'logged out' }`, `${ response?.status() } ${ where } admin bar ${ admin }` );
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
		// What the rail must stay clear of: the prose and anything hanging in its gutter.
		const lefts = [ p.left, ...[ ...document.querySelectorAll( '.single-post__content .cr-evidence' ) ].map( ( e ) => e.getBoundingClientRect().left ) ];
		const labels = [ ...document.querySelectorAll( '.single-post__content .cr-evidence-label' ) ].map( ( e ) => e.getBoundingClientRect() );
		const hits = labels.filter( ( l ) => l.left < r.right && l.right > r.left && l.top < r.bottom && l.bottom > r.top ).length;
		return {
			columnLeft: Math.min( ...lefts ),
			labels: labels.length,
			hits,
			proseRight: p.right,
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


// Every way the rail can be hidden or covered (self-check 12), as a list of reasons; empty means
// visible. Covering is read with elementFromPoint after forcing pointer-events on everything, so a
// cover with pointer-events: none still counts. Known limit: a cover painted by an ancestor's
// background-image or a filter is not detected.
const visibility = ( page, sel ) =>
	page.evaluate( ( s ) => {
		const nav = document.querySelector( s );
		if ( ! nav ) {
			return [ 'missing' ];
		}
		const why = [];
		if ( ! nav.checkVisibility( { opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true } ) ) {
			why.push( 'checkVisibility false (display, visibility, opacity 0 or content-visibility)' );
		}
		let opacity = 1;
		for ( let n = nav; n && n !== document.documentElement; n = n.parentElement ) {
			const cs = getComputedStyle( n );
			opacity *= parseFloat( cs.opacity );
			if ( cs.clipPath !== 'none' ) {
				why.push( `clip-path ${ cs.clipPath } on ${ n.tagName.toLowerCase() }` );
			}
			if ( cs.clip && cs.clip !== 'auto' && cs.position === 'absolute' ) {
				why.push( `clip ${ cs.clip } on ${ n.tagName.toLowerCase() }` );
			}
			if ( cs.contentVisibility === 'hidden' ) {
				why.push( `content-visibility hidden on ${ n.tagName.toLowerCase() }` );
			}
		}
		if ( opacity < 0.99 ) {
			why.push( `ancestor opacity ${ opacity }` );
		}
		const box = nav.getBoundingClientRect();
		if ( box.width < 100 || box.height < 100 ) {
			why.push( `box ${ Math.round( box.width ) }x${ Math.round( box.height ) }` );
		}
		if ( box.right <= 0 || box.left >= innerWidth || box.bottom <= 0 || box.top >= innerHeight ) {
			why.push( 'outside the window' );
		}
		for ( const pseudo of [ '::before', '::after' ] ) {
			const ps = getComputedStyle( nav, pseudo );
			if ( ps.content !== 'none' && ps.content !== 'normal' && ps.position === 'absolute' ) {
				why.push( `rail ${ pseudo } paints over it` );
			}
		}
		const force = document.createElement( 'style' );
		force.textContent = '*,*::before,*::after{pointer-events:auto!important}';
		document.head.append( force );
		const texts = [ nav.querySelector( 'h2' ), ...nav.querySelectorAll( 'a' ) ].filter( Boolean );
		for ( const t of texts ) {
			const cs = getComputedStyle( t );
			const alpha = ( c ) => {
				const m = c.match( /rgba?\(([^)]+)\)/ );
				return m ? ( m[ 1 ].split( /[ ,/]+/ ).filter( Boolean )[ 3 ] ?? '1' ) * 1 : 1;
			};
			if ( alpha( cs.color ) === 0 || alpha( cs.webkitTextFillColor ) === 0 ) {
				why.push( `transparent text on "${ t.textContent.trim().slice( 0, 20 ) }"` );
			}
			const r = t.getBoundingClientRect();
			if ( r.top < 0 || r.bottom > innerHeight ) {
				continue; // Below the fold inside the scrolling rail; Tab scrolls it into view.
			}
			const hit = document.elementFromPoint( r.left + Math.min( 4, r.width / 2 ), r.top + r.height / 2 );
			if ( ! hit || ! ( nav.contains( hit ) ) ) {
				why.push( `"${ t.textContent.trim().slice( 0, 20 ) }" covered by ${ hit ? hit.tagName.toLowerCase() + ( hit.className ? '.' + String( hit.className ).split( ' ' )[ 0 ] : '' ) : 'nothing' }` );
			}
		}
		force.remove();
		return why;
	}, sel );

const r1 = ( n ) => Math.round( n * 10 ) / 10;
for ( const route of ROUTES ) {
	for ( const auth of [ 'out', 'in' ] ) {
		for ( const width of [ 1280, 1440, 1536, 1600, 1660, 1760 ] ) {
			const { page, context, tag, m } = await measure( route, width, auth );
			renderCheck( m.nav && m.prose, `${ tag }: the article renders its contents and prose` );
			if ( m.nav && m.prose ) {
				const counts = await page.evaluate( ( sel ) => ( {
					navs: document.querySelectorAll( sel ).length,
					links: document.querySelectorAll( `${ sel } a[href^="#"]` ).length,
					wrappers: document.querySelectorAll( '.single-post__content .h-entry.pkiw-singular-entry' ).length,
					labels: document.querySelectorAll( '.single-post__content .cr-evidence-label' ).length,
				} ), RAIL );
				renderCheck( counts.navs === 1 && counts.links === 6 && counts.wrappers === 1 && m.wrapped, `${ tag }: one contents nav with 6 entries inside one .h-entry.pkiw-singular-entry`, JSON.stringify( counts ) );
				if ( route.wide ) {
					renderCheck( counts.labels === 1 && m.wrapWidth > m.proseWidth + 100, `${ tag }: one evidence label, and it widens the wrapper past the prose`, `wrapper ${ r1( m.wrapWidth ) }px, prose ${ r1( m.proseWidth ) }px, ${ counts.labels } labels` );
				}
				if ( PLANT ) {
					await page.addScriptTag( { content: css.toString() } );
					await page.evaluate( PLANTS[ PLANT ], RAIL );
				}
				const detail = `rail ${ r1( m.left ) }-${ r1( m.right ) }, prose from ${ r1( m.proseLeft ) }, column from ${ r1( m.columnLeft ) }, root padding ${ m.pad }px, layout ${ m.layout }px`;
				check( m.left >= 0 && m.left >= m.pad - 0.5, `${ tag }: the contents start on screen, at or past the root padding`, detail );
				check( m.hits === 0, `${ tag }: the contents cover no evidence label`, `${ m.hits } covered` );
				if ( width >= route.from ) {
					check( m.position === 'sticky', `${ tag }: the contents render as the sticky rail`, m.position );
					const hidden = await visibility( page, RAIL );
					check( hidden.length === 0, `${ tag }: the rail is visible: not hidden, clipped, faded, transparent or covered`, hidden.join( '; ' ) );
					check( m.right <= m.columnLeft - GAP + 0.5, `${ tag }: the rail ends a gap before the prose and its gutter content`, detail );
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
				} else {
					check( m.position !== 'sticky' && m.float === 'none', `${ tag }: the gutter can't hold the rail, so the contents stay in the page flow`, `${ m.position } float ${ m.float }` );
					check( m.left >= m.proseLeft - 0.5 && m.right <= m.proseRight + 0.5, `${ tag }: in the flow the contents keep the prose column's width`, detail );
					const hidden = await visibility( page, RAIL );
					check( hidden.length === 0, `${ tag }: the in-flow contents are visible: not hidden, clipped, faded, transparent or covered`, hidden.join( '; ' ) );
				}
				if ( SHOTS && auth === 'out' && route.wide && [ 1280, 1536, 1660 ].includes( width ) ) {
					await page.screenshot( { path: path.join( SHOTS, `rail-evidence-${ width }.png` ), clip: { x: 0, y: 0, width: Math.min( width, Math.ceil( m.proseLeft + 200 ) ), height: 900 } } );
				}
			}
			await context.close();
		}
	}
}

// Guard: one pixel under each route's threshold the contents stay in the page flow.
for ( const route of ROUTES ) {
	const { context, tag, m } = await measure( route, route.from - 1, 'out' );
	check( m.nav && m.position !== 'sticky' && m.float === 'none', `${ tag }: under the threshold the contents stay in the page flow`, `${ m.position } float ${ m.float }` );
	await context.close();
}

await browser.close();
console.log( failures + renderFailures ? `${ failures + renderFailures } check(s) failed, ${ renderFailures } of them render checks` : 'All checks passed' );
process.exit( renderFailures ? 3 : failures ? 1 : 0 );
