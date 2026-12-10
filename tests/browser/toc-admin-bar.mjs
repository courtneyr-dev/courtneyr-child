// Blog contents disclosure, the contents rail's hidden scrollbar and the admin bar's icons-only
// mode (Courtney's three picks, 2026-12-01), checked in headless Chromium against a running site:
// CI's Playground fixture (.github/workflows/toc-admin-bar.yml boots it with
// tests/browser/fixtures/admin-bar-links.php, four plugin-style links on the bar).
//
//   CR_BASE_URL=http://127.0.0.1:9400 CR_ADMIN_LOGIN=<login> CR_ADMIN_PASS_FILE=<file> \
//     [CR_SHOTS=<dir>] node tests/browser/toc-admin-bar.mjs
//
// Prints one PASS or FAIL line per check and exits 1 on any FAIL. CR_SHOTS saves the crops the
// pull request shows. The route is the baseline's long-form article (/w0-long-form/, six H2s).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = ( process.env.CR_BASE_URL || '' ).replace( /\/+$/, '' );
const LOGIN = process.env.CR_ADMIN_LOGIN;
const PASS = process.env.CR_ADMIN_PASS_FILE ? fs.readFileSync( process.env.CR_ADMIN_PASS_FILE, 'utf8' ).trim() : '';
const SHOTS = process.env.CR_SHOTS || '';
const ROUTE = '/w0-long-form/';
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

// Contrast of an element's (or pseudo-element's) text against its own background, or the first
// opaque one up the tree. A canvas resolves any CSS color syntax to sRGB.
const contrastIn = ( page, selector, pseudo = null ) =>
	page.evaluate(
		( [ sel, pseudoEl ] ) => {
			const el = document.querySelector( sel );
			if ( ! el ) {
				return null;
			}
			const ctx = document.createElement( 'canvas' ).getContext( '2d', { willReadFrequently: true } );
			const rgba = ( c ) => {
				ctx.clearRect( 0, 0, 1, 1 );
				ctx.fillStyle = '#000';
				ctx.fillStyle = c;
				ctx.fillRect( 0, 0, 1, 1 );
				return Array.from( ctx.getImageData( 0, 0, 1, 1 ).data );
			};
			const lum = ( [ r, g, b ] ) => {
				const f = ( v ) => ( ( v /= 255 ) <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 );
				return 0.2126 * f( r ) + 0.7152 * f( g ) + 0.0722 * f( b );
			};
			// Background: the element's own fill, then each ancestor's, composited until opaque.
			const layers = [ rgba( getComputedStyle( el, pseudoEl ).backgroundColor ) ];
			for ( let n = pseudoEl ? el : el.parentElement; n && layers[ layers.length - 1 ][ 3 ] < 255; n = n.parentElement ) {
				if ( n !== el || pseudoEl ) {
					layers.push( rgba( getComputedStyle( n ).backgroundColor ) );
				}
			}
			let bg = [ 255, 255, 255 ];
			for ( const [ r, g, b, a ] of layers.reverse() ) {
				const t = a / 255;
				bg = [ r * t + bg[ 0 ] * ( 1 - t ), g * t + bg[ 1 ] * ( 1 - t ), b * t + bg[ 2 ] * ( 1 - t ) ];
			}
			const [ fr, fgG, fb, fa ] = rgba( getComputedStyle( el, pseudoEl ).color );
			const ft = fa / 255;
			const fg = [ fr * ft + bg[ 0 ] * ( 1 - ft ), fgG * ft + bg[ 1 ] * ( 1 - ft ), fb * ft + bg[ 2 ] * ( 1 - ft ) ];
			const [ a, b ] = [ lum( fg ), lum( bg ) ].sort( ( x, y ) => y - x );
			return Math.round( ( ( a + 0.05 ) / ( b + 0.05 ) ) * 100 ) / 100;
		},
		[ selector, pseudo ]
	);

// Schemes: the theme toggle's stored choice, or no stored choice and the OS in dark mode.
const SCHEME = { light: [ 'light', 'light' ], dark: [ 'dark', 'light' ], 'os-dark': [ null, 'dark' ] };

async function newPage( browser, { width, height, scheme = 'light', auth = 'out', js = true, forcedColors = 'none', route = ROUTE } ) {
	const [ stored, os ] = SCHEME[ scheme ];
	const context = await browser.newContext( {
		viewport: { width, height },
		deviceScaleFactor: 1,
		javaScriptEnabled: js,
		colorScheme: os,
		forcedColors,
		storageState: auth === 'in' ? loggedIn : undefined,
	} );
	if ( stored ) {
		await context.addInitScript( ( s ) => {
			try {
				localStorage.setItem( 'courtneyr-theme', s );
			} catch {}
		}, stored );
	}
	const page = await context.newPage();
	const response = await page.goto( BASE + route, { waitUntil: 'load' } );
	await page.evaluate( () => document.fonts.ready );
	// Fail closed: a 404, an error page or a redirect (to the login page, say) is a missing page.
	const where = new URL( page.url() ).pathname;
	const status = response ? response.status() : 0;
	const admin = await page.evaluate( () => !! document.getElementById( 'wpadminbar' ) );
	check( status === 200 && where === route && admin === ( auth === 'in' ), `page ${ width }x${ height } ${ scheme } ${ auth }${ js ? '' : ' no-js' }: ${ route } answers 200${ auth === 'in' ? ' logged in' : ' logged out' }`, `${ status } ${ where } admin bar ${ admin }` );
	return page;
}

// Tab from `start` (focused by script; null starts at the top of the document) until `target`
// has focus, so the target gets keyboard focus.
async function tabTo( page, start, target, max = 80 ) {
	if ( start ) {
		await page.focus( start );
	} else {
		await page.evaluate( () => document.activeElement?.blur() );
	}
	for ( let i = 0; i < max; i++ ) {
		if ( await page.evaluate( ( t ) => document.activeElement === document.querySelector( t ), target ) ) {
			return true;
		}
		await page.keyboard.press( 'Tab' );
	}
	return page.evaluate( ( t ) => document.activeElement === document.querySelector( t ), target );
}

// Headless Chromium hides scrollbars by default (--hide-scrollbars); the rail check needs them drawn.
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

// ---------- 1. The rail at 80rem and up: open, no scrollbar, scrolls a focused entry into view ----------
for ( const auth of [ 'out', 'in' ] ) {
	// 300px tall, so six entries overflow the rail.
	const page = await newPage( browser, { width: 1280, height: 300, auth } );
	const tag = `rail 1280x300 ${ auth }`;
	await page.evaluate( () => window.scrollTo( 0, 200 ) );
	await page.waitForTimeout( 200 );
	await page.locator( RAIL ).hover();
	const rail = await page.evaluate( ( sel ) => {
		const el = document.querySelector( sel );
		if ( ! el ) {
			return null;
		}
		const cs = getComputedStyle( el );
		const details = el.querySelector( ':scope > details' );
		const links = [ ...el.querySelectorAll( 'a[href^="#"]' ) ];
		return {
			position: cs.position,
			overflowing: el.scrollHeight > el.clientHeight + 1,
			bar: el.offsetWidth - el.clientWidth - parseFloat( cs.borderLeftWidth ) - parseFloat( cs.borderRightWidth ),
			details: !! details,
			open: !! details && details.open,
			shown: links.length > 0 && links.every( ( a ) => a.checkVisibility() ),
			links: links.length,
		};
	}, RAIL );
	check( !! rail && rail.position === 'fixed', `${ tag }: the contents render as the pinned top-left zine tab`, rail && rail.position );
	if ( ! rail ) {
		await page.context().close();
		continue;
	}
	check( rail.overflowing, `${ tag }: precondition, the rail's entries overflow it` );
	check( rail.bar === 0, `${ tag }: no visible scrollbar width`, `${ rail.bar }px` );
	check( rail.details && rail.open, `${ tag }: the contents are an open details element` );
	check( rail.shown && rail.links >= 6, `${ tag }: every entry renders`, `${ rail.links } links` );

	// Keyboard: Tab from the first entry to the last; the rail scrolls it into view.
	const first = `${ RAIL } a[href^="#"]`;
	const lastIndex = rail.links;
	const reached = await tabTo( page, first, `${ RAIL } li:nth-last-child(1) > a[href^="#"]` );
	const seen = await page.evaluate( ( sel ) => {
		const el = document.querySelector( sel );
		const a = document.activeElement;
		const r = a.getBoundingClientRect();
		const box = el.getBoundingClientRect();
		return { top: el.scrollTop, inside: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 };
	}, RAIL );
	check( reached && seen.top > 0 && seen.inside, `${ tag }: Tab to the last entry scrolls it into view inside the rail`, `scrollTop ${ seen.top }, entry ${ lastIndex }` );

	// Wheel over the rail scrolls it.
	await page.evaluate( ( sel ) => {
		document.activeElement.blur();
		document.querySelector( sel ).scrollTop = 0;
	}, RAIL );
	const box = await page.locator( RAIL ).boundingBox();
	const [ wx, wy ] = [ box.x + box.width / 2, box.y + box.height / 2 ];
	const under = ( x, y ) => page.evaluate( ( [ px, py ] ) => {
		const el = document.elementFromPoint( px, py );
		const item = el?.closest( '#wpadminbar li[id]' );
		return el ? `${ el.tagName.toLowerCase() }${ el.id ? `#${ el.id }` : '' }${ el.classList.length ? `.${ [ ...el.classList ].join( '.' ) }` : '' }${ item ? ` in #${ item.id }` : '' }` : 'nothing';
	}, [ x, y ] );
	const overRail = () => page.evaluate( ( [ px, py, sel ] ) => !! document.elementFromPoint( px, py )?.closest( sel ), [ wx, wy, RAIL ] );
	// The pointer starts at 0,0, over the admin bar's W menu, which can open there and reach down over
	// the rail (#wp-admin-bar-support-forums covered it in run 47480712787). Moving straight onto the rail
	// would land on that menu and hold it open, so the pointer first goes to the article beside the rail,
	// as the tooltip check below starts at 5,300, and the menu gets a bounded wait to close.
	const before = await under( wx, wy );
	const open = () => page.evaluate( () => [ ...document.querySelectorAll( '#wpadminbar li.hover' ) ].map( ( li ) => `#${ li.id }` ).join( ' ' ) );
	const opened = await open();
	await page.mouse.move( Math.min( box.x + box.width + 120, 1270 ), wy );
	const start = Date.now();
	while ( await open() && Date.now() - start < 3000 ) {
		await page.waitForTimeout( 100 );
	}
	// Moving off the rail collapses the hover-expanded card back to the compact
	// tab; hover the tab and wait for the card to cover (wx, wy) before moving.
	await page.locator( RAIL ).hover();
	await page.waitForFunction(
		( [ sel, px, py ] ) => {
			const r = document.querySelector( sel )?.getBoundingClientRect();
			return !! r && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
		},
		[ RAIL, wx, wy ],
		{ timeout: 2000 }
	);
	await page.mouse.move( wx, wy );
	console.log( `     pointer over ${ before } before the move, open admin-bar menus "${ opened }", closed after ${ Date.now() - start } ms` );
	check( await overRail(), `${ tag }: precondition, the pointer is over the rail before the wheel`, `pointer over ${ await under( wx, wy ) }` );
	await page.mouse.wheel( 0, 120 );
	await page.waitForTimeout( 400 );
	const wheeled = await page.evaluate( ( sel ) => document.querySelector( sel ).scrollTop, RAIL );
	check( wheeled > 0, `${ tag }: the wheel scrolls the rail`, `scrollTop ${ wheeled }, pointer over ${ await under( wx, wy ) }, rail ${ Math.round( box.y ) }+${ Math.round( box.height ) }` );

	// The heading is not a control here: the rail stays open when it's clicked.
	await page.evaluate( ( sel ) => document.querySelector( sel ).scrollTop = 0, RAIL );
	const h2 = await page.locator( `${ RAIL } h2` ).boundingBox();
	const hit = h2 ? await under( h2.x + h2.width / 2, h2.y + h2.height / 2 ) : 'no heading';
	if ( h2 ) {
		await page.mouse.click( h2.x + h2.width / 2, h2.y + h2.height / 2 );
	}
	const still = await page.evaluate( ( sel ) => document.querySelector( `${ sel } > details` )?.open ?? false, RAIL );
	check( still, `${ tag }: clicking the heading leaves the rail open`, `pointer over ${ hit }` );
	await page.context().close();
}

// Rail crop at a normal height, light and dark.
if ( SHOTS ) {
	for ( const scheme of [ 'light', 'dark' ] ) {
		const page = await newPage( browser, { width: 1280, height: 800, scheme } );
		const rail = page.locator( RAIL );
		if ( await rail.count() ) {
			await rail.screenshot( { path: path.join( SHOTS, `rail-1280x800-${ scheme }.png` ) } );
		}
		await page.context().close();
	}
}

// ---------- 2. Below 80rem: a closed disclosure that the keyboard opens, with no script needed ----------
for ( const [ width, height ] of [ [ 412, 839 ], [ 1024, 768 ] ] ) {
	for ( const scheme of [ 'light', 'dark', 'os-dark' ] ) {
		for ( const auth of [ 'out', 'in' ] ) {
			const page = await newPage( browser, { width, height, scheme, auth } );
			const tag = `toc ${ width }x${ height } ${ scheme } ${ auth }`;
			const state = await page.evaluate( () => {
				const toc = document.querySelector( '.cr-toc.cr-toc--blog' );
				const details = toc?.querySelector( ':scope > details' );
				const summary = details?.querySelector( ':scope > summary' );
				const links = toc ? [ ...toc.querySelectorAll( 'a[href^="#"]' ) ] : [];
				return {
					toc: !! toc,
					details: !! details,
					open: !! details && details.open,
					summary: summary ? summary.textContent.trim() : null,
					hidden: links.length > 0 && links.every( ( a ) => ! a.checkVisibility() ),
				};
			} );
			check( state.toc, `${ tag }: the article renders its contents` );
			check( state.details && ! state.open && state.hidden, `${ tag }: closed by default, entries hidden` );
			check( state.summary === 'Table of contents', `${ tag }: the summary carries the heading text`, String( state.summary ) );
			if ( ! state.details ) {
				// Main's card, as the "before" crop.
				if ( state.toc && scheme === 'light' && auth === 'out' && width === 412 && SHOTS ) {
					await page.locator( '.cr-toc.cr-toc--blog' ).screenshot( { path: path.join( SHOTS, 'toc-412x839-closed.png' ) } );
				}
				await page.context().close();
				continue;
			}
			const ratio = await contrastIn( page, '.cr-toc--blog summary' );
			check( ratio >= 4.5, `${ tag }: summary text contrast at least 4.5:1`, `${ ratio }:1` );

			if ( scheme === 'light' && auth === 'out' && width === 412 && SHOTS ) {
				await page.locator( '.cr-toc.cr-toc--blog' ).screenshot( { path: path.join( SHOTS, `toc-412x839-closed.png` ) } );
			}

			// Keyboard: reach the summary with Tab; Enter opens, Space closes; focus stays visible.
			const reached = await tabTo( page, null, '.cr-toc--blog summary', 150 );
			const ring = await page.evaluate( () => {
				const s = document.querySelector( '.cr-toc--blog summary' );
				const cs = getComputedStyle( s );
				return { visible: s.matches( ':focus-visible' ) && cs.outlineStyle !== 'none' && parseFloat( cs.outlineWidth ) >= 2, width: cs.outlineWidth };
			} );
			check( reached && ring.visible, `${ tag }: Tab reaches the summary with a visible focus ring`, `outline ${ ring.width }` );
			await page.keyboard.press( 'Enter' );
			const opened = await page.evaluate( () => {
				const d = document.querySelector( '.cr-toc--blog details' );
				return d.open && [ ...d.querySelectorAll( 'a' ) ].every( ( a ) => a.checkVisibility() );
			} );
			check( opened, `${ tag }: Enter opens it and shows every entry` );
			if ( scheme === 'light' && auth === 'out' && width === 412 && SHOTS ) {
				await page.locator( '.cr-toc.cr-toc--blog' ).screenshot( { path: path.join( SHOTS, `toc-412x839-open.png` ) } );
			}
			await page.keyboard.press( 'Space' );
			const closed = await page.evaluate( () => ! document.querySelector( '.cr-toc--blog details' ).open );
			const still = await page.evaluate( () => document.activeElement === document.querySelector( '.cr-toc--blog summary' ) );
			check( closed && still, `${ tag }: Space closes it and focus stays on the summary` );
			await page.context().close();
		}
	}
}

// No script: still a working disclosure on a phone.
{
	const page = await newPage( browser, { width: 412, height: 839, js: false } );
	const before = await page.evaluate( () => document.querySelector( '.cr-toc--blog details' )?.open ?? null );
	if ( before !== null ) {
		await page.locator( '.cr-toc--blog summary' ).click();
	}
	const after = await page.evaluate( () => document.querySelector( '.cr-toc--blog details' )?.open ?? null );
	check( before === false && after === true, 'toc 412x839 JavaScript off: closed, and a tap on the summary opens it' );
	await page.context().close();
}

// ---------- 3. Admin bar: icons only when it runs out of room, a tooltip, every link on screen ----------
const PRIMARY = '#wpadminbar #wp-admin-bar-root-default > li';
for ( const width of [ 783, 830, 1024 ] ) {
	for ( const scheme of [ 'light', 'dark', 'os-dark' ] ) {
		const page = await newPage( browser, { width, height: 800, scheme, auth: 'in' } );
		const tag = `admin bar ${ width } ${ scheme }`;
		await page.waitForTimeout( 300 );
		const fixture = await page.evaluate( () => document.querySelectorAll( '[id^="wp-admin-bar-cr-fixture-"]' ).length );
		check( fixture === 4, `${ tag }: the fixture's four plugin links are on the bar`, `${ fixture } found` );

		// Every top-level link and the search field stay fully on screen when focused (WCAG 2.4.11).
		const offscreen = await page.evaluate( () => {
			const out = [];
			for ( const el of document.querySelectorAll( '#wpadminbar .ab-top-menu > li > .ab-item, #wpadminbar #adminbarsearch input' ) ) {
				if ( ! el.getClientRects().length ) {
					continue;
				}
				el.focus();
				const r = el.getBoundingClientRect();
				if ( r.left < -0.5 || r.right > window.innerWidth + 0.5 ) {
					out.push( `${ el.closest( 'li' )?.id || el.id } ${ Math.round( r.left ) }-${ Math.round( r.right ) }` );
				}
				el.blur();
			}
			return out;
		} );
		check( offscreen.length === 0, `${ tag }: every focused link stays fully on screen`, offscreen.join( ', ' ) );

		// No label is cut to a fragment: an item shows its whole label, or its icon alone.
		const items = await page.evaluate( ( sel ) =>
			[ ...document.querySelectorAll( sel ) ].map( ( li ) => {
				const a = li.querySelector( ':scope > .ab-item' );
				if ( ! a || ! a.getClientRects().length ) {
					return null;
				}
				const box = a.getBoundingClientRect();
				// Painted words: text nodes outside .ab-icon and .screen-reader-text, measured where they render.
				const walker = document.createTreeWalker( a, NodeFilter.SHOW_TEXT );
				let painted = '';
				for ( let n = walker.nextNode(); n; n = walker.nextNode() ) {
					if ( ! n.textContent.trim() || n.parentElement.closest( '.ab-icon, .screen-reader-text' ) ) {
						continue;
					}
					const range = document.createRange();
					range.selectNodeContents( n );
					const r = range.getBoundingClientRect();
					const clip = getComputedStyle( n.parentElement ).clipPath;
					const inBox = r.width > 1 && r.left < box.right - 1 && r.right > box.left + 1 && r.top < box.bottom - 1 && r.bottom > box.top + 1 && clip !== 'inset(50%)';
					if ( inBox ) {
						painted += n.textContent;
					}
				}
				return {
					id: li.id,
					iconic: li.classList.contains( 'cr-ab-iconic' ),
					cut: a.scrollWidth - a.clientWidth > 1,
					painted: painted.trim(),
				};
			} ).filter( Boolean ),
		PRIMARY );
		const fragments = items.filter( ( i ) => ( i.iconic ? i.painted !== '' : i.cut ) ).map( ( i ) => `${ i.id }${ i.iconic ? ` paints "${ i.painted }"` : ' cut' }` );
		check( fragments.length === 0, `${ tag }: no label cut to a fragment`, fragments.join( ', ' ) );
		if ( width === 830 ) {
			check( items.some( ( i ) => i.iconic ), `${ tag }: the fixture's bar runs out of room, so items show icons only` );
		}

		if ( width === 830 ) {
			if ( SHOTS && scheme === 'light' ) {
				await page.screenshot( { path: path.join( SHOTS, 'admin-bar-830.png' ), clip: { x: 0, y: 0, width: 830, height: 40 } } );
			}
			// Tooltip on keyboard focus.
			const target = '#wp-admin-bar-cr-fixture-perf > .ab-item';
			const reached = await tabTo( page, '#wp-admin-bar-root-default > li:first-child > .ab-item', target, 80 );
			const tip = () =>
				page.evaluate( () => {
					const li = document.querySelector( '#wp-admin-bar-cr-fixture-perf' );
					const cs = getComputedStyle( li, '::after' );
					return { content: cs.content, display: cs.display, height: parseFloat( cs.height ) || 0 };
				} );
			const shown = await tip();
			check( reached && shown.content.includes( 'Perfmatters' ) && shown.display !== 'none' && shown.height > 0, `${ tag }: keyboard focus on an icon shows its label as a tooltip`, shown.content );
			if ( reached && shown.content.includes( 'Perfmatters' ) ) {
				const ratio = await contrastIn( page, '#wp-admin-bar-cr-fixture-perf', '::after' );
				check( ratio >= 4.5, `${ tag }: tooltip text contrast at least 4.5:1`, `${ ratio }:1` );
				if ( SHOTS && scheme === 'light' ) {
					await page.screenshot( { path: path.join( SHOTS, 'admin-bar-830-tooltip.png' ), clip: { x: 0, y: 0, width: 830, height: 72 } } );
				}
			}
			await page.keyboard.press( 'Escape' );
			const dismissed = await tip();
			check( dismissed.content === 'none' || dismissed.display === 'none', `${ tag }: Escape dismisses the tooltip`, dismissed.content );
			const focusKept = await page.evaluate( ( t ) => document.querySelector( t ).closest( 'li' ).contains( document.activeElement ), target );
			check( focusKept, `${ tag }: Escape leaves focus on the item` );

			// Hover: the tooltip shows, and stays while the pointer moves onto it.
			await page.evaluate( () => document.activeElement.blur() );
			const li = await page.locator( '#wp-admin-bar-cr-fixture-perf' ).boundingBox();
			await page.mouse.move( 5, 300 );
			await page.mouse.move( li.x + li.width / 2, li.y + li.height / 2 );
			const hovered = await tip();
			await page.mouse.move( li.x + 4, li.y + li.height + 10 );
			const onTip = await tip();
			check( hovered.content.includes( 'Perfmatters' ) && onTip.content.includes( 'Perfmatters' ), `${ tag }: the tooltip shows on hover and stays with the pointer on it` );
			await page.keyboard.press( 'Escape' );
			const hoverDismissed = await tip();
			check( hoverDismissed.content === 'none', `${ tag }: Escape dismisses the hover tooltip` );
		}
		await page.context().close();
	}
}

// Evidence articles share the pinned zine TOC tab at 80rem and up.
for ( const width of [ 1280, 1659, 1660 ] ) {
	const page = await newPage( browser, { width, height: 800, route: '/w0-evidence/' } );
	const rail = page.locator( RAIL );
	const details = rail.locator( '.cr-toc__details' );
	const open = await details.count() > 0 &&
		await details.evaluate( ( node ) => node.open );
	const box = await rail.boundingBox();
	const position = await rail.evaluate( ( node ) => getComputedStyle( node ).position );
	const tag = `evidence TOC ${ width }px`;
	check( open, `${ tag }: disclosure is expanded` );
	check( position === 'fixed', `${ tag }: renders as the pinned top-left zine tab`, position );
	check( box && box.x >= 0 && box.x + box.width <= width, `${ tag }: stays inside the viewport` );
	await page.context().close();
}

// A bar that fits keeps its labels: at 1280 the fixture's bar has room, so no icons-only mode.
{
	const page = await newPage( browser, { width: 1280, height: 800, auth: 'in' } );
	await page.waitForTimeout( 300 );
	const state = await page.evaluate( () => ( {
		compact: document.getElementById( 'wpadminbar' ).classList.contains( 'cr-ab-compact' ),
		iconic: document.querySelectorAll( '.cr-ab-iconic, .cr-ab-text' ).length,
		cut: [ ...document.querySelectorAll( '#wp-admin-bar-root-default > li > .ab-item' ) ].filter( ( a ) => a.getBoundingClientRect().width + 1 < a.scrollWidth ).length,
		free: document.getElementById( 'wp-admin-bar-top-secondary' ).getBoundingClientRect().left - document.getElementById( 'wp-admin-bar-root-default' ).getBoundingClientRect().right,
		// Diagnostics for a failure: each item's box against the list, measured unshrunk.
		measure: ( () => {
			const bar = document.getElementById( 'wpadminbar' );
			const list = document.getElementById( 'wp-admin-bar-root-default' );
			const had = bar.classList.contains( 'cr-ab-compact' );
			bar.classList.remove( 'cr-ab-compact' );
			bar.classList.add( 'cr-ab-measure' );
			const box = list.getBoundingClientRect();
			const out = `list ${ Math.round( box.left ) }-${ Math.round( box.right ) } scroll ${ list.scrollWidth }/${ list.clientWidth }; ` +
				[ ...list.children ].map( ( li ) => `${ li.id.replace( 'wp-admin-bar-', '' ) } ${ Math.round( li.getBoundingClientRect().right ) }` ).join( ', ' );
			bar.classList.remove( 'cr-ab-measure' );
			bar.classList.toggle( 'cr-ab-compact', had );
			return out;
		} )(),
	} ) );
	check( state.free > 0 && ! state.compact && state.iconic === 0, 'admin bar 1280: the items fit, so the bar keeps every label', `compact ${ state.compact }, ${ state.iconic } marked, ${ Math.round( state.free ) }px free${ state.compact ? `; ${ state.measure }` : '' }` );
	await page.context().close();
}

// ---------- 4. Without the scripts: the rail still shows its entries, the bar keeps links on screen ----------
{
	const page = await newPage( browser, { width: 1280, height: 800, js: false } );
	await page.locator( RAIL ).hover();
	const shown = await page.evaluate( ( sel ) => {
		const links = [ ...document.querySelectorAll( `${ sel } a[href^="#"]` ) ];
		return links.length >= 6 && links.every( ( a ) => a.checkVisibility() );
	}, RAIL );
	check( shown, 'rail 1280x800 JavaScript off: hovering the tab renders every entry' );
	await page.context().close();
}
{
	const page = await newPage( browser, { width: 830, height: 800, js: false, auth: 'in' } );
	const offscreen = await page.evaluate( () =>
		[ ...document.querySelectorAll( '#wpadminbar .ab-top-menu > li > .ab-item' ) ]
			.filter( ( el ) => el.getClientRects().length )
			.map( ( el ) => el.getBoundingClientRect() )
			.filter( ( r ) => r.left < -0.5 || r.right > window.innerWidth + 0.5 ).length
	);
	check( offscreen === 0, 'admin bar 830 JavaScript off: the ellipsis fallback keeps every link on screen', `${ offscreen } off screen` );
	await page.context().close();
}

// ---------- 5. Forced colors: the tooltip keeps a border, the summary keeps its text ----------
{
	const page = await newPage( browser, { width: 830, height: 800, auth: 'in', forcedColors: 'active' } );
	await page.waitForTimeout( 300 );
	const reached = await tabTo( page, '#wp-admin-bar-root-default > li:first-child > .ab-item', '#wp-admin-bar-cr-fixture-perf > .ab-item', 80 );
	const tip = await page.evaluate( () => {
		const cs = getComputedStyle( document.querySelector( '#wp-admin-bar-cr-fixture-perf' ), '::after' );
		return { content: cs.content, border: cs.borderTopStyle, width: parseFloat( cs.borderTopWidth ) };
	} );
	check( reached && tip.content.includes( 'Perfmatters' ) && tip.border === 'solid' && tip.width >= 1, 'admin bar 830 forced colors: the tooltip shows with a border', `${ tip.border } ${ tip.width }px` );
	await page.context().close();
}

await browser.close();
console.log( failures ? `${ failures } check(s) failed` : 'All checks passed' );
process.exit( failures ? 1 : 0 );
