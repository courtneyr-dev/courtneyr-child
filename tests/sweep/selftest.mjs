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
// CR_SWEEP_IMPL runs these cases against another copy of the sweep (an earlier commit's), to show
// a new case failing there.
const impl = process.env.CR_SWEEP_IMPL ? path.resolve( process.env.CR_SWEEP_IMPL ) : here;
const { measurePage, normalizeSelector, CAP = null } = await import( path.join( impl, 'sweep.mjs' ) );
const { runProblems, report } = await import( path.join( impl, 'report.mjs' ) );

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

// 3b2. A control that keeps Tab: an editor Escape releases, then one that keeps every key. The
// scan leaves both, finishes the page under the cap, and fails only the second (WCAG 2.1.2).
r = await sweepPage( 'trap.html', 1280, trackFocus );
f = r.failures.filter( ( x ) => x.check === 'keyboard-trap' );
check( 'Tab held by an editor is left with Escape then Tab; a control that keeps every key fails 2.1.2; the scan reaches the last control without hitting the cap', f.length === 1 && /t-trap/.test( f[ 0 ].selector ) && ! ( r.cutoffs || [] ).length && r.seen.includes( 't-after' ) && ( r.limits || [] ).some( ( x ) => /t-editor.*Escape then Tab left it/.test( x ) ), `${ brief( r.failures ) }; cutoffs ${ ( r.cutoffs || [] ).join( '; ' ) }; limits ${ ( r.limits || [] ).join( '; ' ) }; focused ${ r.seen.join( ', ' ) }` );

// 3b2b. A dialog that keeps Tab among its own controls and never returns to the first stop: the
// scan presses Escape after 200 presses with no new stop. One that closes on Escape lets the scan
// finish; one that doesn't fails 2.1.2 on the loop. Neither is a cap cut.
r = await sweepPage( 'loop.html', 1280, trackFocus );
check( 'a dialog that contains focus and closes on Escape: the scan leaves it and reaches the control after it, no failure, no cut', ! r.failures.some( ( x ) => x.check === 'keyboard-trap' ) && ! ( r.cutoffs || [] ).length && r.seen.includes( 't-after' ), `${ brief( r.failures ) }; cutoffs ${ ( r.cutoffs || [] ).join( '; ' ) }; focused ${ [ ...new Set( r.seen ) ].join( ', ' ) }` );
r = await sweepPage( 'loop-hard.html', 1280 );
f = r.failures.filter( ( x ) => x.check === 'keyboard-trap' );
check( 'a dialog that contains focus and ignores Escape fails 2.1.2 on its loop, and the scan ends without a cap cut', f.length === 1 && /2 stops/.test( f[ 0 ].note ) && ! ( r.cutoffs || [] ).length, `${ brief( r.failures ) }; cutoffs ${ ( r.cutoffs || [] ).join( '; ' ) }` );

// 3b2c. Focus that comes back to the first stop without leaving the page is a loop, not the end of
// a cycle: A, B, A with C never reached fails 2.1.2. A full cycle (out of the page and back to the
// first stop, every control reached) passes, as many-controls.html and focus.html show.
r = await sweepPage( 'cycle-first.html', 1280, trackFocus );
f = r.failures.filter( ( x ) => x.check === 'keyboard-trap' );
check( 'Tab that cycles back to the first stop without leaving the page, with a control never reached, fails 2.1.2', f.length === 1 && /2 stops/.test( f[ 0 ].note ) && /t-c/.test( f[ 0 ].note ) && ! r.seen.includes( 't-c' ), `${ brief( r.failures ) }; cutoffs ${ ( r.cutoffs || [] ).join( '; ' ) }; focused ${ [ ...new Set( r.seen ) ].join( ', ' ) }` );
r = await sweepPage( 'many-controls.html', 1280 );
check( 'a full Tab cycle, out of the page and back to the first stop, ends with every control reached and no cut', ! ( r.cutoffs || [] ).length && r.stats?.unreached === 0 && ! r.failures.some( ( x ) => x.check === 'keyboard-trap' ), `unreached ${ r.stats?.unreached }; cutoffs ${ ( r.cutoffs || [] ).join( '; ' ) }` );

// 3b3. The pointer is parked off the page: a hover flyout at the old spot, the viewport's bottom-left
// corner, covered the focused control there and its ring read as painting nothing.
r = await sweepPage( 'flyout.html', 1280 );
f = r.failures.filter( ( x ) => /focus-visible|focus-obscured/.test( x.check ) );
check( 'with the pointer parked off the page no hover flyout covers the focused control', ! f.length, brief( r.failures ) );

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

// 5b. The admin dark mode on an allowlisted screen (Sol's PR 407 reviews): core text on the canvas
// and every third-party box read 4.5:1 or more with no script at all, an oklch() gradient card and a
// card a sibling restyles included; a plugin label in --wp-admin-theme-color reads as in light mode;
// a screen outside the allowlist computes the same styles in light and dark.
{
	const contrasts = ( page ) => page.evaluate( () => {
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
		// Every fill the text can sit on: each ancestor's color composited from the page down, and
		// for a gradient each of its stops in turn, translucent ones over what lies beneath.
		const fills = ( el ) => {
			const chain = [];
			for ( let n = el; n; n = n.parentElement ) {
				chain.unshift( n );
			}
			return chain.reduce( ( outs, n ) => {
				const cs = getComputedStyle( n );
				const bg = parse( cs.backgroundColor );
				let next = bg[ 3 ] > 0 ? outs.map( ( o ) => over( bg, o ) ) : outs;
				const stops = [ ...cs.backgroundImage.matchAll( /((?:oklch|oklab|lch|lab|rgba?|hsla?|color)\((?:[^()]|\([^()]*\))*\))/g ) ].map( ( m ) => parse( m[ 1 ] ) );
				if ( /gradient\(/.test( cs.backgroundImage ) && stops.length ) {
					next = next.flatMap( ( o ) => stops.map( ( st ) => over( st, o ) ) );
				}
				return next;
			}, [ [ 255, 255, 255, 1 ] ] );
		};
		return [ ...document.querySelectorAll( '.cr-check' ) ].map( ( el ) => {
			const ink = parse( getComputedStyle( el ).color );
			const worst = Math.min( ...fills( el ).map( ( f ) => ratio( ink[ 3 ] < 1 ? over( ink, f ) : ink, f ) ) );
			return { text: el.textContent.trim().slice( 0, 40 ), ratio: Math.round( worst * 100 ) / 100 };
		} );
	} );
	const low = ( list ) => list.filter( ( x ) => x.ratio < 4.5 && ! /label/.test( x.text ) );
	// A page that didn't load, or lost elements, has nothing to measure: that fails, it doesn't pass.
	const CHECKS = 13;
	for ( const [ js, forced ] of [ [ true, false ], [ false, false ], [ true, true ] ] ) {
		const context = await browser.newContext( { viewport: { width: 1280, height: 900 }, colorScheme: 'dark', javaScriptEnabled: js, forcedColors: forced ? 'active' : 'none' } );
		const page = await context.newPage();
		const response = await page.goto( `${ base }/admin-dark.html`, { waitUntil: 'load' } );
		const dark = await contrasts( page );
		const how = forced ? ' in forced colors' : js ? '' : ' with JavaScript off';
		check( `admin dark mode${ how }: the page loads with all ${ CHECKS } measured elements`, response.ok() && dark.length === CHECKS, `status ${ response.status() }, ${ dark.length } elements` );
		check( `admin dark mode${ how }: core text on the canvas and every third-party box (notice, meta box, white, translucent, rgb() and oklch() gradient fills at their worst stop) read 4.5:1 or more`, dark.length === CHECKS && ! low( dark ).length, JSON.stringify( low( dark ) ) );
		if ( js && ! forced ) {
			await page.evaluate( () => document.getElementById( 'trigger' )?.classList.add( 'on' ) );
			const sib = ( await contrasts( page ) ).find( ( x ) => /sibling/.test( x.text ) );
			check( 'admin dark mode: a card its previous sibling\'s class turns white reads 4.5:1 or more', !! sib && sib.ratio >= 4.5, JSON.stringify( sib ) );
			const label = ( list ) => list.find( ( x ) => /label/.test( x.text ) )?.ratio;
			const inDark = label( dark );
			await page.evaluate( () => document.documentElement.setAttribute( 'data-cr-admin-scheme', 'light' ) );
			const inLight = label( await contrasts( page ) );
			check( 'admin dark mode: a plugin label in --wp-admin-theme-color on #ddd reads the same in dark as in light', typeof inDark === 'number' && inDark === inLight, `dark ${ inDark }, light ${ inLight }` );
		}
		await context.close();
	}
	// A plugin script that throws before and after no-flash.js: the real admin-scheme.js still sets the
	// stored dark scheme and the page reads. With JavaScript off nothing sets it, and the page is core's
	// light admin, which reads too.
	for ( const js of [ true, false ] ) {
		const context = await browser.newContext( { viewport: { width: 1280, height: 900 }, colorScheme: 'light', javaScriptEnabled: js } );
		await context.addInitScript( () => localStorage.setItem( 'courtneyr-theme', 'dark' ) );
		const page = await context.newPage();
		const errors = [];
		page.on( 'pageerror', ( e ) => errors.push( e.message ) );
		const response = await page.goto( `${ base }/admin-scheme.html`, { waitUntil: 'load' } );
		const scheme = await page.evaluate( () => document.documentElement.getAttribute( 'data-cr-admin-scheme' ) );
		const list = await contrasts( page );
		if ( js ) {
			check( 'admin dark mode: two plugin scripts that throw around no-flash.js still leave the stored dark scheme set and every element at 4.5:1 or more', response.ok() && errors.length === 2 && scheme === 'dark' && list.length === 3 && ! low( list ).length, `status ${ response.status() }, ${ errors.length } errors, scheme ${ scheme }, ${ JSON.stringify( list ) }` );
		} else {
			check( 'admin dark mode with JavaScript off: no scheme is set and core\'s light admin reads 4.5:1 or more', response.ok() && scheme === null && list.length === 3 && ! low( list ).length, `status ${ response.status() }, scheme ${ scheme }, ${ JSON.stringify( list ) }` );
		}
		await context.close();
	}
	// Outside the allowlist: no body.cr-admin-dark, every element's computed style the same in light and dark.
	const context = await browser.newContext( { viewport: { width: 1280, height: 900 }, colorScheme: 'dark' } );
	const page = await context.newPage();
	await page.goto( `${ base }/admin-dark.html`, { waitUntil: 'load' } );
	const count = await page.evaluate( () => document.querySelectorAll( '*' ).length );
	const differ = await page.evaluate( () => {
		document.body.classList.remove( 'cr-admin-dark' );
		const snap = () => [ ...document.querySelectorAll( '*' ) ].map( ( el ) => {
			const cs = getComputedStyle( el );
			return [ ...cs ].map( ( p ) => `${ p }:${ cs.getPropertyValue( p ) }` ).join( ';' );
		} );
		document.documentElement.setAttribute( 'data-cr-admin-scheme', 'light' );
		const light = snap();
		document.documentElement.setAttribute( 'data-cr-admin-scheme', 'dark' );
		const dark = snap();
		return light.filter( ( x, i ) => x !== dark[ i ] ).length + ( light.length === dark.length ? 0 : 1 );
	} );
	check( 'admin dark mode: a screen outside the allowlist computes byte-identical styles for every element in light and dark', count > 30 && differ === 0, `${ count } elements, ${ differ } differ` );
	await context.close();
}

// 5c. Admin ownership (Sol's PR 407 review): a cover the theme places only in dark mode owns the
// focus it hides there, and the light-mode owner (the plugin's own overlay) doesn't carry over; a
// color the theme changes by 0.005:1 in dark stays the theme's and fails the run.
{
	const measureAdmin = async ( file, mode, extra = {} ) => {
		const context = await browser.newContext( { viewport: { width: 1280, height: 700 }, reducedMotion: 'reduce', deviceScaleFactor: 1, colorScheme: mode === 'light' ? 'light' : 'dark', ...extra } );
		const page = await context.newPage();
		const response = await page.goto( `${ base }/${ file }`, { waitUntil: 'load' } );
		if ( /dark/.test( mode ) ) {
			await page.evaluate( () => document.documentElement.setAttribute( 'data-cr-admin-scheme', 'dark' ) );
		}
		const res = await measurePage( page, { surface: 'admin-screen', route: file, path: `/${ file }`, logged: true, width: 1280, mode, status: response.status(), screenOwner: 'plugin:fixture' } );
		await context.close();
		return res;
	};
	const adminMeta = { surfaces: [ 'admin-screen' ], tags: [], routes: [], adminScreens: [], skipped: [], versions: {} };
	const dashboard = await browser.newPage();
	await dashboard.setContent( `
		<main>
			<div id="edac_dashboard_scan_summary"><div class="edac-widget">
				<div id="widget-progress" role="progressbar" aria-valuenow="50" style="width:100px;height:20px"></div>
			</div></div>
			<div id="other-progress" class="edac-widget" role="progressbar" aria-valuenow="50" style="width:100px;height:20px"></div>
		</main>
	` );
	const widget = await measurePage( dashboard, { surface: 'admin-screen', route: 'dashboard', path: '/wp-admin/index.php', logged: true, width: 1280, mode: 'light', status: 200, screenOwner: 'core' } );
	const widgetRows = widget.failures.filter( ( f ) => f.check === 'axe:aria-progressbar-name' );
	check( 'only the real Dashboard widget markup gets Accessibility Checker ownership', widgetRows.some( ( f ) => f.selector === '#widget-progress' && f.owner === 'plugin:accessibility-checker' ) && widgetRows.some( ( f ) => f.selector === '#other-progress' && f.owner === 'core' ), brief( widgetRows ) );
	await dashboard.close();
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
	// Sol's three round-2 counterfactuals: each failure goes away when the theme's planted rule does,
	// so each stays the theme's.
	const attr = await measureAdmin( 'admin-attr.html', 'forced-colors-dark', { forcedColors: 'active' } );
	const attrDark = await measureAdmin( 'admin-attr.html', 'dark' );
	const ownersOf = ( res, cls ) => res.failures.filter( ( f ) => /contrast/.test( f.check ) && ( f.selector + ( f.html || '' ) ).includes( cls ) );
	const solA = ownersOf( attr, 'sol-a' );
	const solB = ownersOf( attrDark, 'sol-b' );
	const solC = ownersOf( attrDark, 'sol-c' );
	check( 'Sol A: a fill the theme paints on a plugin button that opts out of forced colors is the theme\'s', solA.length && solA.every( ( f ) => f.owner === 'theme' ), brief( solA ) );
	check( 'Sol B: ink the theme sets through a plugin\'s variable is the theme\'s', solB.length && solB.every( ( f ) => f.owner === 'theme' ), brief( solB ) );
	check( 'Sol C: ink the theme sets under a plugin\'s 65% fade is the theme\'s', solC.length && solC.every( ( f ) => f.owner === 'theme' ), brief( solC ) );
	// Forced colors with stored dark: the system palette turns the theme's white card black, so the
	// sheet stays out of forced colors and the page measures as core's admin.
	const forcedDark = await measureAdmin( 'admin-dark.html', 'forced-colors-dark', { forcedColors: 'active' } );
	const forcedTheme = forcedDark.failures.filter( ( f ) => f.owner === 'theme' );
	check( 'admin dark mode in forced colors with stored dark: the page loads and nothing on it fails as the theme\'s', forcedDark.status === 200 && ! forcedTheme.length, `status ${ forcedDark.status }; ${ brief( forcedTheme ) }` );
	// Core's ink left on the theme's dark canvas: the theme painted the fill behind it, so each
	// contrast failure there is the theme's, at rest and in every state, whoever set the ink.
	const canvasLight = await measureAdmin( 'admin-canvas.html', 'light' );
	const canvasDark = await measureAdmin( 'admin-canvas.html', 'dark' );
	const onCanvas = canvasDark.failures.filter( ( f ) => /contrast/.test( f.check ) );
	check( 'core ink on the theme\'s dark canvas fails as the theme\'s, at rest and in every state', onCanvas.length >= 5 && onCanvas.some( ( f ) => Math.abs( f.ratio - 1.77 ) < 0.02 ) && [ 'axe:color-contrast', 'contrast:hover', 'contrast:visited', 'contrast:focus' ].every( ( c ) => onCanvas.some( ( f ) => f.check === c && Math.abs( f.ratio - 3.17 ) < 0.02 ) ) && onCanvas.every( ( f ) => f.owner === 'theme' ), brief( onCanvas ) );
	check( 'the same page in light mode has no contrast failure', ! canvasLight.failures.some( ( f ) => /contrast/.test( f.check ) ), brief( canvasLight.failures ) );
	// The deleted round-2 rules can't come back through the baseline: plugin entries for Sol's three
	// cases in every mode, at their own selectors, ratios and colors, still leave them the theme's.
	const attrLight = await measureAdmin( 'admin-attr.html', 'light' );
	const attrFc = await measureAdmin( 'admin-attr.html', 'forced-colors', { forcedColors: 'active' } );
	const sol = ( f ) => /sol-[abc]/.test( f.selector + ( f.html || '' ) );
	const planted = [ attrLight, attrDark, attrFc, attr ].flatMap( ( res ) => [ 'light', 'dark', 'forced-colors', 'forced-colors-dark' ].flatMap( ( mode ) => res.failures.filter( sol ).map( ( f ) => ( { owner: 'plugin:fixture', version: null, surface: 'admin-screen', screen: 'admin-attr.html', mode, check: f.check, selector: f.selector, ratio: f.ratio, ...( f.fg ? { fg: f.fg } : {} ), ...( f.bg ? { bg: f.bg } : {} ) } ) ) ) );
	const reattr = report( adminMeta, [ attrLight, attrDark, attrFc, attr ].map( ( r ) => ( { ...r, failures: r.failures.map( ( f ) => ( { ...f } ) ) } ) ), { entries: planted } );
	const solRows = reattr.uniq.filter( ( u ) => /dark/.test( u.mode ) && /sol-[abc]/.test( u.selector + ( u.html || '' ) ) );
	check( 'a baseline seeded with plugin entries for Sol A, B and C in every mode leaves them theme-owned and fails the run', planted.length > 0 && reattr.exitCode === 1 && solRows.length >= 3 && solRows.every( ( u ) => u.status === 'theme' && u.owner === 'theme' ), `${ planted.length } entries, exit ${ reattr.exitCode }; ${ solRows.map( ( u ) => `${ u.mode } ${ u.status } ${ u.owner }` ).join( ' | ' ) }` );
	const { worse = () => false } = await import( './report.mjs' );
	check( 'a plugin failure with other colors than its baseline entry is worse at any lower ratio', worse( { ratio: 4.4845, fg: '#6e7884', bg: '#ffffff' }, { ratio: 4.4897, fg: '#6e7883', bg: '#ffffff' } ) && ! worse( { ratio: 4.4845, fg: '#6e7883', bg: '#ffffff' }, { ratio: 4.4897, fg: '#6e7883', bg: '#ffffff' } ), 'worse() missed the recolor' );
}

// 5d. The admin dark lint (Sol's PR 407 reviews): each bypass yields a violation.
{
	const { lint } = await import( '../lint/admin-dark-pairs.mjs' );
	const S = ':root[data-cr-admin-scheme="dark"] body.cr-admin-dark';
	// Each case must fail for its own cause, so a lint that rejects it on another rule (round 2's
	// rejected these on scope and passed #adminmenu ~ .wrap and background: none !important in its
	// own scope) doesn't pass the test.
	const bypasses = {
		'ink on a container through a sibling of the menu (#adminmenu ~ .wrap)': [ `${ S } #adminmenu ~ .wrap { color: #fbfaf5; background-color: #1a1714 }`, /on a container/ ],
		'an !important background: none winning over a later fill': [ `${ S } .wrap > p { color: #fbfaf5; background: none !important; background-color: #1a1714 }`, /without an opaque background/ ],
		'a later shorthand that cancels the fill': [ `${ S } .wrap > p { color: #fbfaf5; background-color: #1a1714; background: none }`, /without an opaque background/ ],
		'a :not() of a menu id outside the screen scope': [ ':root[data-cr-admin-scheme="dark"] .wrap:not(#adminmenu) { color: #fbfaf5 }', /doesn't start with/ ],
		'a :where() with a light-mode branch': [ `:where(${ S } #wpbody, .wrap) p { color: #fbfaf5; background: #1a1714 }`, /doesn't start with/ ],
		'ink with no screen scope': [ ':root[data-cr-admin-scheme="dark"] .wrap > p { color: #fbfaf5; background: #1a1714 }', /doesn't start with/ ],
		'a global --wp-admin-theme-color': [ `${ S } { --wp-admin-theme-color: #5d72a3 }`, /--wp-admin-theme-color/ ],
		'the 0.7.176.1 rule': [ 'body.wp-admin { color: var(--cr-admin-ink) }', /doesn't start with/ ],
	};
	for ( const [ name, [ css, cause ] ] of Object.entries( bypasses ) ) {
		const found = lint( css );
		check( `admin dark lint rejects ${ name }`, found.some( ( p ) => cause.test( p ) ), JSON.stringify( found ) );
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
