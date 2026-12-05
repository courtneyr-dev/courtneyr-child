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

// CR_PLANT (dispatch only): change one rail property after load. Every plant must fail the head leg.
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
	// No change from the test: the branch itself carries the planted fault (a CSS file).
	none: () => {},
	'self-before': ( sel ) => {
		const st = document.createElement( 'style' );
		st.textContent = `${ sel }::before{content:"";position:absolute;inset:0;background:#fbfaf5;z-index:5}`;
		document.head.append( st );
	},
	// Council round 1 on #422: hiding inside the nav.
	'fragment-alias': ( sel ) => {
		const [ first, second ] = document.querySelectorAll( `${ sel } a[href^="#"]` );
		const alias = first.getAttribute( 'href' ).replace( /^#([0-9a-z])/i, ( _, ch ) => `#%${ ch.charCodeAt( 0 ).toString( 16 ) }` );
		second.setAttribute( 'href', alias );
	},
	'link-visibility': ( sel ) => css( `${ sel } a{visibility:hidden}` ),
	'ul-opacity': ( sel ) => css( `${ sel } ul{opacity:0}` ),
	'ul-clip-path': ( sel ) => css( `${ sel } ul{clip-path:inset(50%)}` ),
	'ul-after-cover': ( sel ) => css( `${ sel } ul{position:relative}${ sel } ul::after{content:"";position:absolute;inset:0;background:#fbfaf5;z-index:5}` ),
	'children-opacity': ( sel ) => css( `${ sel } > *{opacity:0}` ),
	'fixed-after-cover': ( sel ) => {
		const r = document.querySelector( sel ).getBoundingClientRect();
		css( `body::after{content:"";position:fixed;left:${ r.left }px;top:${ r.top }px;width:${ r.width }px;height:${ r.height }px;background:#fbfaf5;z-index:99999;pointer-events:none}` );
	},
	// #420: one entry hidden only once a reader opens the disclosure under 80rem.
	'open-one-link': ( sel ) => css( `@media (width < 80rem){${ sel } > .cr-toc__details[open] > ul > li:nth-child(2) > a{visibility:hidden}}` ),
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
// entries: the contents' entry count. widths: each route's own boundary pair is added.
// CR_NO_POST_KINDS=1 (the workflow's head-no-post-kinds leg): no Post Kinds wrapper is expected.
const NO_PK = process.env.CR_NO_POST_KINDS === '1';
const ROUTES = [
	{ path: '/w0-evidence/', wide: true, from: 1660, entries: 6, widths: [ 1024, 1280, 1440, 1536, 1600, 1760 ] },
	{ path: '/w0-long-form/', wide: false, from: 1280, entries: 6, widths: [ 1440, 1600 ] },
	{ path: '/w0-long-toc/', wide: false, from: 1280, entries: 20, widths: [ 1536 ] },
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


// Every way the heading and each entry can be hidden or covered (self-check 12), as a list of
// reasons; empty means visible. Per element: checkVisibility (display, visibility, opacity 0,
// content-visibility); up its whole ancestor chain to the root: opacity, clip-path, clip, filter
// and a painted ::before or ::after that is absolute or fixed with a z-index of 0 or more; then the
// element is scrolled into view (inside the rail too) and the hit at its center, with
// pointer-events forced on everywhere, must be the element or a descendant. Under 80rem the entries
// sit in a native details element that stays closed until a reader opens it (inc/toc.php), so there
// the check runs after a click on its summary opens it; the closed state is checked on its own.
// Known limits: a cover
// painted by an ancestor's background-image is not detected, and the pseudo-element rule flags a
// painted ancestor pseudo-element even when it lies elsewhere on the page.
const visibility = ( page, sel ) =>
	page.evaluate( ( s ) => {
		const nav = document.querySelector( s );
		if ( ! nav ) {
			return [ 'missing' ];
		}
		const why = [];
		const alpha = ( c ) => {
			const m = String( c ).match( /rgba?\(([^)]+)\)/ );
			return m ? ( m[ 1 ].split( /[ ,/]+/ ).filter( Boolean )[ 3 ] ?? '1' ) * 1 : 1;
		};
		const name = ( n ) => n.tagName.toLowerCase() + ( n.id ? `#${ n.id }` : '' ) + ( n.classList.length ? `.${ [ ...n.classList ].slice( 0, 2 ).join( '.' ) }` : '' );
		const force = document.createElement( 'style' );
		force.textContent = '*,*::before,*::after{pointer-events:auto!important}';
		document.head.append( force );
		const scrolled = nav.scrollTop;
		const targets = [ nav.querySelector( 'h2' ), ...nav.querySelectorAll( 'a[href^="#"]' ) ].filter( Boolean );
		const seen = new Set();
		for ( const t of targets ) {
			const label = `"${ t.textContent.trim().slice( 0, 20 ) }"`;
			const add = ( reason ) => {
				if ( ! seen.has( reason ) ) {
					seen.add( reason );
					why.push( reason );
				}
			};
			if ( ! t.checkVisibility( { opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true } ) ) {
				add( `${ label } fails checkVisibility` );
			}
			const cs = getComputedStyle( t );
			if ( alpha( cs.color ) === 0 || alpha( cs.webkitTextFillColor ) === 0 ) {
				add( `${ label } has transparent text` );
			}
			let opacity = 1;
			for ( let n = t; n; n = n.parentElement ) {
				const c = getComputedStyle( n );
				opacity *= parseFloat( c.opacity );
				if ( c.clipPath !== 'none' ) {
					add( `clip-path ${ c.clipPath } on ${ name( n ) }` );
				}
				if ( c.clip && c.clip !== 'auto' && ( c.position === 'absolute' || c.position === 'fixed' ) ) {
					add( `clip ${ c.clip } on ${ name( n ) }` );
				}
				if ( c.filter !== 'none' ) {
					add( `filter ${ c.filter } on ${ name( n ) }` );
				}
				for ( const pseudo of [ '::before', '::after' ] ) {
					const ps = getComputedStyle( n, pseudo );
					const painted = alpha( ps.backgroundColor ) > 0 || ps.backgroundImage !== 'none' || ps.backdropFilter !== 'none';
					const z = parseInt( ps.zIndex, 10 );
					if ( ps.content !== 'none' && ps.content !== 'normal' && ( ps.position === 'absolute' || ps.position === 'fixed' ) && painted && parseFloat( ps.opacity ) > 0 && ! ( z < 0 ) ) {
						add( `${ name( n ) }${ pseudo } (${ ps.position }) paints over the contents` );
					}
				}
			}
			if ( opacity < 0.99 ) {
				add( `${ label } at opacity ${ opacity } through its ancestors` );
			}
			t.scrollIntoView( { block: 'nearest', inline: 'nearest', behavior: 'instant' } );
			const r = t.getBoundingClientRect();
			if ( r.width < 1 || r.height < 1 ) {
				add( `${ label } has no area` );
				continue;
			}
			const hit = document.elementFromPoint( r.left + r.width / 2, r.top + r.height / 2 );
			if ( ! hit || ! ( hit === t || t.contains( hit ) ) ) {
				add( `${ label } covered by ${ hit ? name( hit ) : 'nothing' }` );
			}
		}
		nav.scrollTop = scrolled;
		force.remove();
		return why;
	}, sel );

const r1 = ( n ) => Math.round( n * 10 ) / 10;
for ( const route of ROUTES ) {
	const widths = [ ...new Set( [ ...route.widths, route.from - 1, route.from ] ) ].sort( ( a, b ) => a - b );
	for ( const auth of [ 'out', 'in' ] ) {
		for ( const width of widths ) {
			const { page, context, tag, m } = await measure( route, width, auth );
			renderCheck( m.nav && m.prose, `${ tag }: the article renders its contents and prose` );
			if ( m.nav && m.prose ) {
				if ( PLANT ) {
					await page.addScriptTag( { content: css.toString() } );
					await page.evaluate( PLANTS[ PLANT ], RAIL );
				}
				const r = await page.evaluate( ( sel ) => {
					const links = [ ...document.querySelectorAll( `${ sel } a[href^="#"]` ) ].map( ( a ) => a.getAttribute( 'href' ) );
					const resolved = links.map( ( h ) => document.getElementById( decodeURIComponent( h.slice( 1 ) ) ) ).filter(
						( el ) => el && /^H[23]$/.test( el.tagName ) && el.closest( '.single-post__content' ) && ! el.closest( sel )
					);
					return {
						navs: document.querySelectorAll( sel ).length,
						links: links.length,
						distinct: new Set( resolved ).size,
						resolved: resolved.length,
						wrappers: document.querySelectorAll( '.single-post__content .h-entry.pkiw-singular-entry' ).length,
						labels: document.querySelectorAll( '.single-post__content .cr-evidence-label' ).length,
					};
				}, RAIL );
				renderCheck( r.navs === 1 && r.links === route.entries && r.distinct === route.entries && r.resolved === route.entries, `${ tag }: one contents nav with ${ route.entries } fragments resolving to distinct headings in the article`, JSON.stringify( r ) );
				const unwrapped = NO_PK; // Post Kinds wraps every post, kind or not; the head-no-post-kinds leg is the unwrapped case.
				renderCheck( unwrapped ? r.wrappers === 0 && ! m.wrapped : r.wrappers === 1 && m.wrapped, `${ tag }: ${ unwrapped ? 'no Post Kinds wrapper' : 'the contents sit inside one .h-entry.pkiw-singular-entry' }`, `${ r.wrappers } wrappers` );
				if ( route.wide ) {
					renderCheck( r.labels === 1, `${ tag }: one evidence label`, `${ r.labels } labels` );
				}
				const detail = `contents ${ r1( m.left ) }-${ r1( m.right ) }, prose ${ r1( m.proseLeft ) }-${ r1( m.proseRight ) }, column from ${ r1( m.columnLeft ) }, root padding ${ m.pad }px, layout ${ m.layout }px`;
				check( m.left >= 0 && m.left >= m.pad - 0.5, `${ tag }: the contents start on screen, at or past the root padding`, detail );
				check( m.hits === 0, `${ tag }: the contents cover no evidence label`, `${ m.hits } covered` );
				// The width at which cr-toc.css and cr-toc.js stop treating the contents as a closed disclosure.
				const narrow = await page.evaluate( () => ! window.matchMedia( '(min-width: 80rem)' ).matches );
				if ( ! narrow ) {
					const hidden = await visibility( page, RAIL );
					check( hidden.length === 0, `${ tag }: the heading and every entry are visible: not hidden, clipped, faded, transparent or covered`, hidden.join( '; ' ) );
				}
				// Hide the contents and see what moves: a rail moves nothing, the fallback gives back its room.
				const moved = await page.evaluate( ( sel ) => {
					const nav = document.querySelector( sel );
					const blocks = [ ...document.querySelectorAll( '.single-post__content .e-content > *, .single-post__content > p, .single-post__content .cr-evidence' ) ].filter( ( b ) => ! nav.contains( b ) ).slice( 0, 12 );
					const at = () => blocks.map( ( b ) => b.getBoundingClientRect() ).map( ( x ) => [ x.left, x.top ] );
					const before = at();
					const height = nav.getBoundingClientRect().height;
					nav.style.setProperty( 'display', 'none', 'important' );
					const after = at();
					nav.style.removeProperty( 'display' );
					return { height, shifts: blocks.map( ( b, i ) => ( { name: `${ b.tagName.toLowerCase() }.${ [ ...b.classList ].slice( 0, 2 ).join( '.' ) }`, dx: after[ i ][ 0 ] - before[ i ][ 0 ], dy: after[ i ][ 1 ] - before[ i ][ 1 ] } ) ) };
				}, RAIL );
				if ( width >= route.from ) {
					check( m.position === 'sticky', `${ tag }: the contents render as the sticky rail`, m.position );
					check( m.right <= m.columnLeft - GAP + 0.5, `${ tag }: the rail ends a gap before the prose and its gutter content`, detail );
					const pushed = moved.shifts.filter( ( x ) => Math.abs( x.dx ) > 0.5 || Math.abs( x.dy ) > 0.5 );
					check( pushed.length === 0, `${ tag }: the rail pushes nothing in the article`, pushed.map( ( x ) => `${ x.name } ${ Math.round( x.dy ) }px` ).join( ', ' ) );
					// Scroll the page 200px past the point where the rail must start to stick: it holds at its
					// offset (--cr-toc-offset, resolved by the browser as top). Fails closed if the page can't
					// scroll that far.
					const stuck = await page.evaluate( ( sel ) => {
						const nav = document.querySelector( sel );
						const top = parseFloat( getComputedStyle( nav ).top );
						const want = nav.getBoundingClientRect().top + window.scrollY - top + 200;
						window.scrollTo( { top: want, behavior: 'instant' } ); // the theme scrolls smoothly; read after a real jump
						return { want: top, got: nav.getBoundingClientRect().top, asked: Math.round( want ), scrolled: Math.round( window.scrollY ), overflow: nav.scrollHeight > nav.clientHeight + 1 };
					}, RAIL );
					check( stuck.scrolled >= stuck.asked - 1 && Math.abs( stuck.got - stuck.want ) <= 1, `${ tag }: scrolled 200px past the stick point, the rail holds at its offset`, `top ${ r1( stuck.got ) }px, offset ${ r1( stuck.want ) }px, scrolled ${ stuck.scrolled } of ${ stuck.asked }px` );
					if ( route.entries > 6 ) {
						check( stuck.overflow, `${ tag }: ${ route.entries } entries overflow the rail, which scrolls inside itself` );
					}
				} else {
					check( m.position !== 'sticky' && m.float === 'none', `${ tag }: the gutter can't hold the rail, so the contents stay in the page flow`, `${ m.position } float ${ m.float }` );
					const next = moved.shifts[ 0 ];
					check( !! next && next.dy < -( moved.height * 0.9 ), `${ tag }: the contents take their room in the flow: hiding them moves the next block up by their height`, next ? `${ next.name } ${ Math.round( next.dy ) }px, contents ${ Math.round( moved.height ) }px` : 'no next block' );
					if ( width >= 1280 && route.wide ) {
						check( Math.abs( m.left - m.proseLeft ) <= 0.5 && Math.abs( m.right - m.proseRight ) <= 0.5, `${ tag }: in the flow the contents take the prose column's width exactly`, `${ detail }, width ${ r1( m.right - m.left ) } of ${ r1( m.proseWidth ) }px` );
					}
				}
				if ( narrow ) {
					// Closed by default, so the entries are hidden as designed and the summary shows the heading.
					// A missing disclosure fails here and below; it doesn't skip the visibility check.
					const DETAILS = `${ RAIL } > .cr-toc__details`;
					const closed = await page.evaluate( ( d ) => {
						const details = document.querySelector( d );
						const summary = details?.querySelector( ':scope > summary.cr-toc__summary' );
						const heading = summary?.querySelector( 'h2' );
						const links = details ? [ ...details.querySelectorAll( 'a[href^="#"]' ) ] : [];
						return { details: !! details, summary: !! summary, open: !! details?.open, heading: !! heading && heading.checkVisibility(), links: links.length, shown: links.filter( ( a ) => a.checkVisibility() ).length };
					}, DETAILS );
					check( closed.details && closed.summary && ! closed.open && closed.heading && closed.links === route.entries && closed.shown === 0, `${ tag }: under 80rem the entries sit in a closed disclosure that hides them and shows the heading`, JSON.stringify( closed ) );
					let opened = false;
					let why = 'no disclosure to open';
					if ( closed.details && closed.summary ) {
						try {
							await page.click( `${ DETAILS } > summary`, { timeout: 5000 } );
							opened = await page.evaluate( ( d ) => document.querySelector( d ).open, DETAILS );
							why = opened ? '' : 'still closed after the click';
						} catch ( error ) {
							why = `the click failed: ${ error.message.split( '\n' )[ 0 ] }`;
						}
					}
					check( opened, `${ tag }: a click on the summary opens the disclosure`, why );
					const hidden = opened ? await visibility( page, RAIL ) : [ why ];
					check( hidden.length === 0, `${ tag }: opened, the heading and every entry are visible: not hidden, clipped, faded, transparent or covered`, hidden.join( '; ' ) );
				}
				if ( SHOTS && auth === 'out' && route.wide && [ 1280, 1536, 1660 ].includes( width ) ) {
					await page.screenshot( { path: path.join( SHOTS, `rail-evidence-${ width }.png` ), clip: { x: 0, y: 0, width: Math.min( width, Math.ceil( m.proseLeft + 200 ) ), height: 900 } } );
				}
			}
			await context.close();
		}
	}
}

await browser.close();
console.log( failures + renderFailures ? `${ failures + renderFailures } check(s) failed, ${ renderFailures } of them render checks` : 'All checks passed' );
process.exit( renderFailures ? 3 : failures ? 1 : 0 );
