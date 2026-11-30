// Published-page baseline: capture what visitors and a logged-in admin see on every route, then diff
// two captures and fail on any difference the intended-change ledger doesn't approve.
//
//   node tests/baseline/baseline.mjs capture --build <label> [--routes a,b] [--views 1280x800,...]
//        [--schemes light,dark,system-dark] [--auth out,in] [--theme-dir <checkout the site serves>]
//   node tests/baseline/baseline.mjs diff <buildA> <buildB> [--ledger <file>] [--out <report.md>]
//        [--noise <repeat build>] [--strict-lab] [--routes a,b]
//
// Config (environment):
//   CR_BASE_URL                  local site (tests/routes.mjs refuses a remote host)
//   CR_BASELINE_DIR              where captures live, outside git; --dir overrides it
//   CR_BASELINE_WP               a wp-cli executable for the site; needed for --auth in
//   CR_BASELINE_ADMIN_PASS_FILE  file holding the temporary admin's password; needed for --auth in
//
// capture: for each route in routes.json x view (1280x800, 412x839, 320x800) x scheme (light; dark
// through the theme's stored data-theme preference, falling back to the toggle; system-dark through
// prefers-color-scheme) x auth (logged out; logged in as a temporary administrator with the admin
// bar, created with `wp user create --porcelain` and deleted when the run ends): a full-page PNG,
// taken once two consecutive screenshots match (after 6 tries, the box that kept changing is saved
// as the capture's flicker boxes), and a JSON with the landmark and heading outline,
// Chromium's ARIA snapshot (accessible names), computed styles for a fixed selector list, console
// errors, CSS/JS/font bytes and lab LCP and CLS (PerformanceObserver in headless Chromium: lab
// numbers, not field data). Per route, logged out: the <head> HTML and the microformats class
// inventory; per single, its feed item. Per build: the site feed and the privacy assertion from
// privacy.json, which exits 1 when a private check-in string reaches the single, /stream/ or /feed/.
// Animations off, locale en-US, timezone UTC, font-display: optional read as swap so fonts always
// load, and fonts ready before the first screenshot. Outputs that exist are skipped,
// so a stopped run resumes.
//
// diff: per route and view, whole-page pixel diff with the largest connected changed region. A
// pixel differs when any channel moves by more than 24 of 255; changes inside either capture's
// flicker boxes (2500 px² each at most) are ignored, and a comparison whose largest region is 2
// pixels or fewer counts as specks; both are listed, neither fails. Computed-style diffs (lengths
// within 0.5px count as equal), outline and name diffs, byte deltas, new console errors, feed, head
// and microformats diffs, with numeric suffixes on identifiers (able_player_88) and nonces read as
// N. When <buildA>-repeat exists (a second capture of A) or --noise names one, regions of at most
// 2500 px² that differ between A and that repeat are masked: some text runs render differently
// from run to run. Lab LCP and CLS per route on the median of its captures: CLS fails past +0.02;
// LCP past +250 ms and +25% is listed but fails only with --strict-lab, because identical builds
// moved up to 2.7x when the machine was busy. Writes report.md and report.json under <dir>/diffs/<A>--<B>/. Exits 1 when any
// difference has no matching ledger row, 2 on bad input.
//
// Ledger rows (intended-changes.json, an array): { route, view, kind, target, before, after, reason,
// approved_by }. route globs the route name or path; view globs "<viewport>/<scheme>/<auth>", for
// example "*/dark/*"; kind is one of the KINDS below; target is "<selector>|<property>" for style,
// "x,y,w,h" for pixels (the box must contain the changed region), the byte type for bytes, and a
// glob on the changed line for text kinds; before and after glob the old and new values. reason and
// approved_by must not be empty. Privacy, missing and status differences can't be approved.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { decodePng, encodePng } from './png.mjs';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const repoRoot = path.resolve( here, '..', '..' );

export const VIEWS = { '1280x800': [ 1280, 800 ], '412x839': [ 412, 839 ], '320x800': [ 320, 800 ] };
export const SCHEMES = [ 'light', 'dark', 'system-dark' ];
export const AUTHS = [ 'out', 'in' ];
export const KINDS = [ 'pixels', 'style', 'outline', 'names', 'console', 'bytes', 'lcp', 'cls', 'feed', 'head', 'microformats', 'privacy', 'missing', 'status' ];
const UNAPPROVABLE = [ 'privacy', 'missing', 'status' ];
const SELECTORS = {
	body: 'body',
	h1: 'h1',
	h2: 'h2',
	h3: 'h3',
	a: 'a[href]',
	button: 'button',
	'button-link': '.wp-block-button__link',
	header: 'header',
	footer: 'footer',
	main: 'main',
	cards: '.wp-block-post, .card, .pk-card, [class*="wp-block-post-kinds-indieweb-"][class*="-card"]',
};
const PER_SELECTOR = 12;
const PROPS = [ 'display', 'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-decoration-line', 'text-align', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-color', 'border-top-left-radius', 'outline-color', 'box-shadow', 'gap', 'width', 'max-width' ];
const CHANNEL_TOLERANCE = 24;
const SPECK_PIXELS = 2;
const FLICKER_MAX_AREA = 2500;
const LCP_FLOOR_MS = 250;
const LCP_FLOOR_SHARE = 0.25;
const CLS_FLOOR = 0.02;
const MIN_FREE_BYTES = 8 * 1024 ** 3;
const ADMIN_LOGIN = 'cr-baseline-admin';
// Motion stays off through reducedMotion and screenshot({ animations: 'disabled' }). Zeroing
// transition-duration here kept the 320px logged-in wordmark repainting on every screenshot.
// macOS picks overlay or classic (15px) scrollbars from a system setting that flips when a mouse
// connects; scrollbar-width: none keeps every scroller's layout the same on any machine.
const FREEZE_CSS = '*,*::before,*::after{scroll-behavior:auto!important;caret-color:transparent!important;scrollbar-width:none!important}';

export function baselineDir( explicit ) {
	const dir = explicit || process.env.CR_BASELINE_DIR;
	if ( ! dir ) {
		throw new Error( 'Set CR_BASELINE_DIR (or pass --dir) to a folder outside git for the captures.' );
	}
	const abs = path.resolve( dir );
	if ( abs === repoRoot || abs.startsWith( repoRoot + path.sep ) ) {
		throw new Error( `Captures stay out of git: ${ abs } is inside ${ repoRoot }.` );
	}
	return abs;
}

const keyOf = ( view, scheme, auth ) => `${ view }-${ scheme }-${ auth }`;
const readJson = ( f, fallback ) => ( fs.existsSync( f ) ? JSON.parse( fs.readFileSync( f, 'utf8' ) ) : fallback );
const writeJson = ( f, v ) => {
	fs.mkdirSync( path.dirname( f ), { recursive: true } );
	fs.writeFileSync( f, JSON.stringify( v, null, 1 ) );
};
const normalizeHead = ( html ) => html.replace( /([?&]ver=)[^"'&\s]+/g, '$1*' ).replace( /(nonce["']?\s*[:=]\s*["'])[0-9a-f]{10}(["'])/gi, '$1*$2' );

function assertDisk( dir ) {
	const s = fs.statfsSync( fs.existsSync( dir ) ? dir : '/' );
	const free = s.bavail * s.bsize;
	if ( free < MIN_FREE_BYTES ) {
		throw new Error( `Stopping: ${ ( free / 1024 ** 3 ).toFixed( 1 ) } GiB free, under the 8 GiB floor.` );
	}
	return free;
}

function gitSha( dir ) {
	try {
		return execFileSync( 'git', [ '-C', dir, 'rev-parse', 'HEAD' ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'ignore' ] } ).trim();
	} catch {
		return null;
	}
}

function themeVersion( dir ) {
	const css = path.join( dir, 'style.css' );
	return fs.existsSync( css ) ? ( fs.readFileSync( css, 'utf8' ).match( /^Version:\s*(.+)$/m ) || [] )[ 1 ]?.trim() || null : null;
}

// Temporary administrator: same login, email and display name on every run, so the admin bar
// reads the same in every build. Deleted in capture()'s finally block.
function wpCli( args ) {
	const wp = process.env.CR_BASELINE_WP;
	return execFileSync( wp, args, { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } ).trim();
}
function createAdmin() {
	const wp = process.env.CR_BASELINE_WP;
	const passFile = process.env.CR_BASELINE_ADMIN_PASS_FILE;
	if ( ! wp || ! passFile || ! fs.existsSync( passFile ) ) {
		throw new Error( '--auth in needs CR_BASELINE_WP and CR_BASELINE_ADMIN_PASS_FILE.' );
	}
	const pass = fs.readFileSync( passFile, 'utf8' ).trim();
	try {
		const old = wpCli( [ 'user', 'get', ADMIN_LOGIN, '--field=ID' ] );
		if ( old ) {
			wpCli( [ 'user', 'delete', old, '--yes', '--reassign=1' ] );
		}
	} catch {}
	const id = wpCli( [ 'user', 'create', ADMIN_LOGIN, `${ ADMIN_LOGIN }@example.invalid`, '--role=administrator', '--display_name=Baseline Admin', `--user_pass=${ pass }`, '--porcelain' ] ).split( /\s+/ ).pop();
	return { id, pass };
}
function deleteAdmin( id ) {
	try {
		wpCli( [ 'user', 'delete', id, '--yes', '--reassign=1' ] );
	} catch ( e ) {
		console.error( `Could not delete the temporary admin ${ id }: ${ e.message }` );
	}
}
async function login( browser, base, pass ) {
	let last = null;
	for ( let attempt = 1; attempt <= 3; attempt++ ) {
		const ctx = await browser.newContext();
		try {
			const page = await ctx.newPage();
			await page.goto( `${ base }/wp-login.php`, { waitUntil: 'load' } );
			await page.fill( '#user_login', ADMIN_LOGIN );
			await page.fill( '#user_pass', pass );
			// A plugin may send admins somewhere other than wp-admin after login; the cookie is the proof.
			await Promise.all( [ page.waitForURL( ( u ) => ! u.pathname.includes( 'wp-login.php' ), { timeout: 30000 } ), page.click( '#wp-submit' ) ] );
			const state = await ctx.storageState();
			if ( state.cookies.some( ( c ) => c.name.startsWith( 'wordpress_logged_in_' ) ) ) {
				return state;
			}
			last = new Error( 'no logged-in cookie' );
		} catch ( e ) {
			last = e;
		} finally {
			await ctx.close();
		}
	}
	throw new Error( `Login failed after 3 attempts: ${ last.message }` );
}

// Runs in the page.
function collect( { selectors, props, per } ) {
	const sig = ( el ) => el.tagName.toLowerCase() + ( el.id ? `#${ el.id }` : '' ) + [ ...el.classList ].filter( ( c ) => ! /^wp-container-|^is-layout-|-is-layout-/.test( c ) ).slice( 0, 3 ).map( ( c ) => `.${ c }` ).join( '' );
	const styles = {};
	for ( const [ name, sel ] of Object.entries( selectors ) ) {
		styles[ name ] = [ ...document.querySelectorAll( sel ) ].slice( 0, per ).map( ( el ) => {
			const cs = getComputedStyle( el );
			const o = { _el: sig( el ) };
			for ( const p of props ) {
				o[ p ] = cs.getPropertyValue( p );
			}
			return o;
		} );
	}
	const text = ( s ) => ( s || '' ).replace( /\s+/g, ' ' ).trim();
	const label = ( el ) => text( el.getAttribute( 'aria-label' ) || ( el.getAttribute( 'aria-labelledby' ) || '' ).split( /\s+/ ).filter( Boolean ).map( ( id ) => document.getElementById( id )?.textContent ).join( ' ' ) );
	const landmark = 'header,nav,main,footer,aside,form,search,section[aria-label],section[aria-labelledby],[role=banner],[role=navigation],[role=main],[role=contentinfo],[role=complementary],[role=search],[role=region],[role=form]';
	const outline = [];
	for ( const el of document.querySelectorAll( `${ landmark },h1,h2,h3,h4,h5,h6,[role=heading]` ) ) {
		const hidden = el.checkVisibility && ! el.checkVisibility() ? ' (hidden)' : '';
		const depth = ( () => {
			let d = 0;
			for ( let p = el.parentElement; p; p = p.parentElement ) {
				d += p.matches( landmark ) ? 1 : 0;
			}
			return d;
		} )();
		const pad = '  '.repeat( depth );
		if ( /^H[1-6]$/.test( el.tagName ) || el.getAttribute( 'role' ) === 'heading' ) {
			const level = el.getAttribute( 'aria-level' ) || el.tagName.slice( 1 );
			outline.push( `${ pad }h${ level } ${ text( el.textContent ).slice( 0, 160 ) }${ hidden }` );
		} else {
			const role = el.getAttribute( 'role' ) || el.tagName.toLowerCase();
			outline.push( `${ pad }[${ role }]${ label( el ) ? ` "${ label( el ) }"` : '' }${ hidden }` );
		}
	}
	return {
		styles,
		outline,
		title: document.title,
		htmlTheme: document.documentElement.getAttribute( 'data-theme' ),
		adminBar: !! document.getElementById( 'wpadminbar' ),
		height: document.documentElement.scrollHeight,
	};
}

function measureBytes() {
	const out = { css: 0, js: 0, font: 0, cssFiles: 0, jsFiles: 0, fontFiles: 0, inlineCss: 0, inlineJs: 0 };
	for ( const e of performance.getEntriesByType( 'resource' ) ) {
		const u = e.name.split( /[?#]/ )[ 0 ];
		const t = /\.css$/.test( u ) ? 'css' : /\.m?js$/.test( u ) ? 'js' : /\.(woff2?|ttf|otf|eot)$/.test( u ) ? 'font' : null;
		if ( t ) {
			out[ t ] += e.encodedBodySize || e.transferSize || 0;
			out[ `${ t }Files` ]++;
		}
	}
	for ( const s of document.querySelectorAll( 'style' ) ) {
		out.inlineCss += s.textContent.length;
	}
	for ( const s of document.querySelectorAll( 'script:not([src])' ) ) {
		if ( ! /json|importmap/.test( s.type ) ) {
			out.inlineJs += s.textContent.length;
		}
	}
	return out;
}

async function shoot( browser, base, route, view, scheme, auth, state, inject ) {
	const [ width, height ] = VIEWS[ view ];
	const ctx = await browser.newContext( {
		viewport: { width, height },
		deviceScaleFactor: 1,
		locale: 'en-US',
		timezoneId: 'UTC',
		colorScheme: scheme === 'system-dark' ? 'dark' : 'light',
		reducedMotion: 'reduce',
		serviceWorkers: 'block',
		storageState: auth === 'in' ? state : undefined,
	} );
	await ctx.addInitScript( ( pref ) => {
		try {
			window.localStorage.setItem( 'courtneyr-theme', pref );
		} catch {}
		window.__crLab = { lcp: null, cls: 0 };
		try {
			new PerformanceObserver( ( l ) => {
				for ( const e of l.getEntries() ) {
					window.__crLab.lcp = e.startTime;
				}
			} ).observe( { type: 'largest-contentful-paint', buffered: true } );
			new PerformanceObserver( ( l ) => {
				for ( const e of l.getEntries() ) {
					window.__crLab.cls += e.hadRecentInput ? 0 : e.value;
				}
			} ).observe( { type: 'layout-shift', buffered: true } );
		} catch {}
	}, scheme === 'light' ? 'light' : scheme === 'dark' ? 'dark' : 'system' );
	// font-display: optional drops a font that misses its ~100 ms window, so a cold context against
	// a busy local server renders some text runs in the fallback font on some runs only. Swap
	// (padded to the same byte count) plus document.fonts.ready always ends with the font loaded.
	await ctx.route( ( u ) => u.origin === new URL( base ).origin, async ( route ) => {
		const req = route.request();
		if ( req.resourceType() !== 'document' || req.frame() !== req.frame().page()?.mainFrame() ) {
			return route.continue();
		}
		const res = await route.fetch( { maxRedirects: 0 } );
		const type = res.headers()[ 'content-type' ] || '';
		if ( ! type.includes( 'text/html' ) ) {
			return route.fulfill( { response: res } );
		}
		return route.fulfill( { response: res, body: ( await res.text() ).replace( /font-display:\s*optional/g, ( m ) => 'font-display:swap'.padEnd( m.length, ' ' ) ) } );
	} );
	const page = await ctx.newPage();
	const errors = [];
	page.on( 'console', ( m ) => m.type() === 'error' && errors.push( m.text().replace( /([?&]ver=)[^\s"'&)]+/g, '$1*' ) ) );
	page.on( 'pageerror', ( e ) => errors.push( `pageerror: ${ e.message }` ) );
	try {
		const response = await page.goto( base + route.path, { waitUntil: 'load', timeout: 90000 } );
		await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
		const lab = await page.evaluate( () => ( { lcp: window.__crLab?.lcp ?? null, cls: Number( ( window.__crLab?.cls || 0 ).toFixed( 4 ) ) } ) );
		const bytes = await page.evaluate( measureBytes );
		let schemeMethod = scheme === 'system-dark' ? 'prefers-color-scheme' : 'stored-preference';
		if ( scheme === 'dark' && ( await page.evaluate( () => document.documentElement.getAttribute( 'data-theme' ) ) ) !== 'dark' ) {
			const toggle = page.locator( '[data-theme-set="dark"]:visible' ).first();
			if ( await toggle.count() ) {
				await toggle.click();
				schemeMethod = 'toggle-click';
			} else {
				await page.evaluate( () => document.documentElement.setAttribute( 'data-theme', 'dark' ) );
				schemeMethod = 'attribute';
			}
		}
		if ( inject?.js ) {
			await page.evaluate( inject.js );
		}
		if ( inject?.css ) {
			await page.addStyleTag( { content: inject.css } );
		}
		await page.addStyleTag( { content: FREEZE_CSS } );
		await page.evaluate( async () => {
			for ( const img of document.querySelectorAll( 'img[loading="lazy"]' ) ) {
				img.loading = 'eager';
			}
			const pending = [ ...document.images ].filter( ( i ) => ! i.complete ).map( ( i ) => new Promise( ( ok ) => {
				i.addEventListener( 'load', ok, { once: true } );
				i.addEventListener( 'error', ok, { once: true } );
			} ) );
			await Promise.race( [ Promise.all( pending ), new Promise( ( ok ) => setTimeout( ok, 8000 ) ) ] );
			await document.fonts.ready;
		} );
		// Two identical consecutive screenshots, up to 6 tries. When they never match, flicker holds
		// the boxes of every region that changed between the later pairs (the first pair is
		// settling); diff() ignores changes inside a flicker box of at most FLICKER_MAX_AREA px².
		let png = null;
		let prev = null;
		let tries = 0;
		let stable = false;
		let flicker = [];
		while ( tries < 6 && ! stable ) {
			tries++;
			png = await page.screenshot( { fullPage: true, animations: 'disabled', caret: 'hide' } );
			stable = !! prev && prev.equals( png );
			if ( ! stable && prev && tries > 2 ) {
				const d = pixelDiff( prev, png );
				flicker = mergeBoxes( [ ...flicker, ...d.boxes ] );
			}
			prev = png;
			if ( ! stable ) {
				await page.waitForTimeout( 300 );
			}
		}
		const data = await page.evaluate( collect, { selectors: SELECTORS, props: PROPS, per: PER_SELECTOR } );
		const names = await page.locator( 'body' ).ariaSnapshot( { timeout: 30000 } ).catch( ( e ) => `ariaSnapshot failed: ${ e.message }` );
		return { png, meta: { route: route.name, path: route.path, view, scheme, auth, status: response?.status() ?? null, schemeMethod, stable, tries, flicker: stable ? null : flicker, lab, bytes, errors, names, ...data } };
	} finally {
		await ctx.close();
	}
}

async function fetchText( url ) {
	const r = await fetch( url, { redirect: 'manual' } );
	return { status: r.status, text: await r.text() };
}

function microformats( html ) {
	const counts = {};
	for ( const m of html.matchAll( /class\s*=\s*"([^"]*)"/g ) ) {
		for ( const c of m[ 1 ].split( /\s+/ ) ) {
			if ( /^(h|p|u|dt|e)-[a-z0-9-]+$/.test( c ) ) {
				counts[ c ] = ( counts[ c ] || 0 ) + 1;
			}
		}
	}
	return Object.fromEntries( Object.entries( counts ).sort() );
}

async function capturePage( base, route, inject ) {
	const page = await fetchText( base + route.path );
	const head = normalizeHead( ( page.text.match( /<head[\s>][\s\S]*?<\/head>/i ) || [ '' ] )[ 0 ] );
	const out = { status: page.status, head, microformats: microformats( page.text ) };
	if ( route.single ) {
		const feed = await fetchText( `${ base }${ route.path }${ route.path.includes( '?' ) ? '&' : '?' }feed=rss2&withoutcomments=1` );
		out.feedItem = ( feed.text.match( /<item>[\s\S]*?<\/item>/ ) || [ '' ] )[ 0 ].replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' );
	}
	return inject?.page ? inject.page( out, route ) : out;
}

// Logged out on every surface, logged in on the single: the private strings never appear, and the
// post itself does (so a missing post can't pass as a clean one).
async function privacyCheck( browser, base, state ) {
	const spec = readJson( path.join( here, 'privacy.json' ) );
	const results = [];
	const scan = ( where, html ) => {
		const leaks = Object.entries( spec.strings ).filter( ( [ , s ] ) => html.includes( s ) ).map( ( [ k ] ) => k );
		results.push( { where, present: html.includes( spec.title ), leaks } );
	};
	for ( const s of spec.surfaces ) {
		scan( `out ${ s }`, ( await fetchText( base + s ) ).text );
	}
	if ( state ) {
		const ctx = await browser.newContext( { storageState: state } );
		const page = await ctx.newPage();
		await page.goto( `${ base }/${ spec.slug }/`, { waitUntil: 'load' } );
		scan( `in /${ spec.slug }/`, await page.content() );
		await ctx.close();
	}
	const failed = results.filter( ( r ) => r.leaks.length || ! r.present );
	return { ok: failed.length === 0, results };
}

export async function capture( opts ) {
	const { base, dir, build, routes, views = Object.keys( VIEWS ), schemes = SCHEMES, auths = AUTHS, themeDir = null, inject = null, privacy = true, log = console.log } = opts;
	const root = path.join( dir, build );
	assertDisk( dir );
	// One capture at a time per baseline folder: each run deletes and recreates the temporary admin,
	// which logs out any other run.
	const lock = path.join( dir, '.capture.lock' );
	fs.mkdirSync( dir, { recursive: true } );
	if ( fs.existsSync( lock ) ) {
		const pid = Number( fs.readFileSync( lock, 'utf8' ) );
		let alive = false;
		try {
			alive = pid > 0 && process.kill( pid, 0 );
		} catch {}
		if ( alive ) {
			throw new Error( `Another capture (pid ${ pid }) is running against ${ dir }.` );
		}
	}
	fs.writeFileSync( lock, String( process.pid ) );
	const manifestFile = path.join( root, 'manifest.json' );
	const manifest = readJson( manifestFile, { build, base, startedAt: new Date().toISOString(), runs: [] } );
	manifest.theme = themeDir ? { dir: themeDir, sha: gitSha( themeDir ), version: themeVersion( themeDir ) } : manifest.theme || null;
	manifest.routes = routes.map( ( r ) => r.name );
	const browser = await chromium.launch();
	manifest.chromium = browser.version();
	let admin = null;
	let state = null;
	let shot = 0;
	let skipped = 0;
	try {
		if ( auths.includes( 'in' ) || ( privacy && process.env.CR_BASELINE_WP ) ) {
			admin = createAdmin();
			state = await login( browser, base, admin.pass );
		}
		const feedFile = path.join( root, '_site', 'feed.xml' );
		if ( ! fs.existsSync( feedFile ) ) {
			const site = await fetchText( `${ base }/feed/` );
			fs.mkdirSync( path.dirname( feedFile ), { recursive: true } );
			fs.writeFileSync( feedFile, site.text.replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' ) );
		}
		if ( privacy ) {
			const p = await privacyCheck( browser, base, state );
			writeJson( path.join( root, '_site', 'privacy.json' ), p );
			if ( ! p.ok ) {
				console.error( `PRIVACY FAILURE in build ${ build }: ${ JSON.stringify( p.results.filter( ( r ) => r.leaks.length || ! r.present ) ) }` );
				process.exitCode = 1;
			} else {
				log( `privacy: ${ p.results.length } surfaces clean, private check-in present on each` );
			}
		}
		for ( const route of routes ) {
			const rdir = path.join( root, route.name );
			fs.mkdirSync( rdir, { recursive: true } );
			const pageFile = path.join( rdir, '_page.json' );
			if ( ! fs.existsSync( pageFile ) ) {
				writeJson( pageFile, await capturePage( base, route, inject ) );
			}
			for ( const auth of auths ) {
				for ( const view of views ) {
					for ( const scheme of schemes ) {
						const key = keyOf( view, scheme, auth );
						const jsonFile = path.join( rdir, `${ key }.json` );
						if ( fs.existsSync( jsonFile ) ) {
							skipped++;
							continue;
						}
						if ( shot % 25 === 0 ) {
							assertDisk( dir );
						}
						const t0 = Date.now();
						const { png, meta } = await shoot( browser, base, route, view, scheme, auth, state, inject );
						if ( auth === 'in' && ! meta.adminBar ) {
							throw new Error( `${ route.name } ${ key }: logged in but no admin bar; the session ended, nothing saved.` );
						}
						fs.writeFileSync( path.join( rdir, `${ key }.png` ), png );
						writeJson( jsonFile, { ...meta, ms: Date.now() - t0 } );
						shot++;
						log( `${ build } ${ route.name } ${ key } ${ meta.status } ${ meta.stable ? 'stable' : `flicker ${ meta.flicker.map( ( b ) => b.join( ',' ) ).join( ' ' ) || 'none' }` } ${ Date.now() - t0 }ms` );
					}
				}
			}
		}
	} finally {
		await browser.close();
		if ( admin ) {
			deleteAdmin( admin.id );
		}
		fs.writeFileSync( lock, '' );
		manifest.runs.push( { at: new Date().toISOString(), shot, skipped } );
		writeJson( manifestFile, manifest );
	}
	return { shot, skipped };
}

// ---------------------------------------------------------------- diff

export function unionBox( a, b ) {
	if ( ! a ) {
		return b;
	}
	const x0 = Math.min( a[ 0 ], b[ 0 ] );
	const y0 = Math.min( a[ 1 ], b[ 1 ] );
	return [ x0, y0, Math.max( a[ 0 ] + a[ 2 ], b[ 0 ] + b[ 2 ] ) - x0, Math.max( a[ 1 ] + a[ 3 ], b[ 1 ] + b[ 3 ] ) - y0 ];
}

// Merge boxes that overlap or sit within 2px of each other.
export function mergeBoxes( list ) {
	const out = [];
	for ( const b of list ) {
		out.push( b );
	}
	let merged = true;
	while ( merged ) {
		merged = false;
		for ( let i = 0; i < out.length && ! merged; i++ ) {
			for ( let j = i + 1; j < out.length; j++ ) {
				const [ a, c ] = [ out[ i ], out[ j ] ];
				if ( a[ 0 ] - 2 <= c[ 0 ] + c[ 2 ] && c[ 0 ] - 2 <= a[ 0 ] + a[ 2 ] && a[ 1 ] - 2 <= c[ 1 ] + c[ 3 ] && c[ 1 ] - 2 <= a[ 1 ] + a[ 3 ] ) {
					out[ i ] = unionBox( a, c );
					out.splice( j, 1 );
					merged = true;
					break;
				}
			}
		}
	}
	return out;
}
const area = ( b ) => b[ 2 ] * b[ 3 ];

export function pixelDiff( bufA, bufB, ignore = [] ) {
	const A = decodePng( bufA );
	const B = decodePng( bufB );
	const W = Math.max( A.width, B.width );
	const H = Math.max( A.height, B.height );
	const mask = new Uint8Array( W * H );
	const skip = ( x, y ) => ignore.some( ( [ bx, by, bw, bh ] ) => x >= bx - 1 && y >= by - 1 && x <= bx + bw && y <= by + bh );
	let changed = 0;
	for ( let y = 0; y < H; y++ ) {
		for ( let x = 0; x < W; x++ ) {
			let diff = x >= A.width || y >= A.height || x >= B.width || y >= B.height;
			if ( ! diff ) {
				const oa = ( y * A.width + x ) * 4;
				const ob = ( y * B.width + x ) * 4;
				diff = Math.abs( A.data[ oa ] - B.data[ ob ] ) > CHANNEL_TOLERANCE || Math.abs( A.data[ oa + 1 ] - B.data[ ob + 1 ] ) > CHANNEL_TOLERANCE || Math.abs( A.data[ oa + 2 ] - B.data[ ob + 2 ] ) > CHANNEL_TOLERANCE;
			}
			if ( diff && ! ( ignore.length && skip( x, y ) ) ) {
				mask[ y * W + x ] = 1;
				changed++;
			}
		}
	}
	let largest = null;
	let regions = 0;
	const boxes = [];
	if ( changed ) {
		const stack = new Int32Array( changed + 8 );
		for ( let i = 0; i < mask.length; i++ ) {
			if ( mask[ i ] !== 1 ) {
				continue;
			}
			regions++;
			let top = 0;
			stack[ top++ ] = i;
			mask[ i ] = 2;
			const r = { pixels: 0, x0: W, y0: H, x1: 0, y1: 0 };
			while ( top ) {
				const p = stack[ --top ];
				const px = p % W;
				const py = ( p - px ) / W;
				r.pixels++;
				r.x0 = Math.min( r.x0, px );
				r.y0 = Math.min( r.y0, py );
				r.x1 = Math.max( r.x1, px );
				r.y1 = Math.max( r.y1, py );
				for ( let dy = -1; dy <= 1; dy++ ) {
					for ( let dx = -1; dx <= 1; dx++ ) {
						const nx = px + dx;
						const ny = py + dy;
						if ( nx >= 0 && ny >= 0 && nx < W && ny < H && mask[ ny * W + nx ] === 1 ) {
							mask[ ny * W + nx ] = 2;
							stack[ top++ ] = ny * W + nx;
						}
					}
				}
			}
			if ( boxes.length < 200 ) {
				boxes.push( [ r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1 ] );
			}
			if ( ! largest || r.pixels > largest.pixels ) {
				largest = r;
			}
		}
	}
	return { A, B, W, H, mask, changed, boxes, share: changed / ( W * H ), regions, largest: largest && { pixels: largest.pixels, box: [ largest.x0, largest.y0, largest.x1 - largest.x0 + 1, largest.y1 - largest.y0 + 1 ] }, sizeA: [ A.width, A.height ], sizeB: [ B.width, B.height ] };
}

function writeCrop( file, d ) {
	const [ bx, by, bw, bh ] = d.largest.box;
	const x0 = Math.max( 0, bx - 40 );
	const y0 = Math.max( 0, by - 40 );
	const w = Math.min( d.W - x0, bw + 80, 1400 );
	const h = Math.min( d.H - y0, bh + 80, 1400 );
	const data = Buffer.alloc( w * h * 4 );
	for ( let y = 0; y < h; y++ ) {
		for ( let x = 0; x < w; x++ ) {
			const sx = x0 + x;
			const sy = y0 + y;
			const o = ( y * w + x ) * 4;
			if ( sx < d.B.width && sy < d.B.height ) {
				d.B.data.copy( data, o, ( sy * d.B.width + sx ) * 4, ( sy * d.B.width + sx ) * 4 + 4 );
			}
			data[ o + 3 ] = 255;
			if ( d.mask[ sy * d.W + sx ] ) {
				data[ o ] = 255;
				data[ o + 1 ] = Math.round( data[ o + 1 ] * 0.3 );
				data[ o + 2 ] = 255;
			}
		}
	}
	fs.writeFileSync( file, encodePng( { width: w, height: h, data } ) );
}

// Plugins number elements per request or at random (Able Player's able_player_88, modalTitle-29388).
// The fixture's database is shared by every build, so post and attachment IDs match anyway.
// WordPress nonces (the admin bar's logout link) change with every login.
export const stableIds = ( s ) => String( s ?? '' ).replace( /\b([A-Za-z][\w-]*?[-_])\d{2,}\b/g, '$1N' ).replace( /(_wpnonce(?:=|%3D))[0-9a-f]{10}/gi, '$1N' );

// Chromium logs a permissions-policy line when an embedded third-party script probes a blocked
// API (compute-pressure from the YouTube embed); it comes and goes between identical runs.
const browserNoise = ( m ) => ! /^Permissions policy violation:/.test( m );

const lengths = ( v ) => ( /^-?[\d.]+px( -?[\d.]+px)*$/.test( v ) ? v.split( ' ' ).map( parseFloat ) : null );
function sameValue( a, b ) {
	if ( a === b ) {
		return true;
	}
	const la = lengths( a );
	const lb = lengths( b );
	return !! la && !! lb && la.length === lb.length && la.every( ( n, i ) => Math.abs( n - lb[ i ] ) <= 0.5 );
}

function lineDiff( a, b ) {
	const count = new Map();
	for ( const l of a ) {
		count.set( l, ( count.get( l ) || 0 ) + 1 );
	}
	const added = [];
	for ( const l of b ) {
		if ( count.get( l ) ) {
			count.set( l, count.get( l ) - 1 );
		} else {
			added.push( l );
		}
	}
	const removed = [];
	for ( const [ l, n ] of count ) {
		for ( let i = 0; i < n; i++ ) {
			removed.push( l );
		}
	}
	return { removed, added };
}

const glob = ( pattern, value ) => new RegExp( `^${ String( pattern ?? '*' ).replace( /[.+^${}()|[\]\\]/g, '\\$&' ).replace( /\*/g, '.*' ).replace( /\?/g, '.' ) }$`, 's' ).test( String( value ?? '' ) );
const contains = ( outer, inner ) => outer[ 0 ] <= inner[ 0 ] && outer[ 1 ] <= inner[ 1 ] && outer[ 0 ] + outer[ 2 ] >= inner[ 0 ] + inner[ 2 ] && outer[ 1 ] + outer[ 3 ] >= inner[ 1 ] + inner[ 3 ];

export function matchRow( row, d ) {
	if ( UNAPPROVABLE.includes( d.kind ) || ( row.kind !== '*' && row.kind !== d.kind ) ) {
		return false;
	}
	if ( ! glob( row.route, d.route ) && ! glob( row.route, d.path ) ) {
		return false;
	}
	if ( ! glob( row.view, `${ d.view }/${ d.scheme }/${ d.auth }` ) ) {
		return false;
	}
	if ( d.kind === 'pixels' ) {
		const box = String( row.target ).split( ',' ).map( Number );
		if ( row.target !== '*' && ( box.length !== 4 || box.some( Number.isNaN ) || ! contains( box, d.region ) ) ) {
			return false;
		}
	} else if ( ! glob( row.target, d.target ) ) {
		return false;
	}
	return glob( row.before, d.before ) && glob( row.after, d.after );
}

export function loadLedger( file ) {
	const rows = readJson( file, null );
	if ( ! Array.isArray( rows ) ) {
		throw new Error( `${ file }: the ledger must be a JSON array.` );
	}
	rows.forEach( ( r, i ) => {
		for ( const f of [ 'route', 'view', 'kind', 'target', 'before', 'after', 'reason', 'approved_by' ] ) {
			if ( typeof r[ f ] !== 'string' || ( [ 'reason', 'approved_by' ].includes( f ) && ! r[ f ].trim() ) ) {
				throw new Error( `${ file } row ${ i }: "${ f }" must be a${ [ 'reason', 'approved_by' ].includes( f ) ? ' non-empty' : '' } string.` );
			}
		}
		if ( r.kind !== '*' && ! KINDS.includes( r.kind ) ) {
			throw new Error( `${ file } row ${ i }: unknown kind "${ r.kind }".` );
		}
	} );
	return rows;
}

function listKeys( root, only = null ) {
	const out = new Map();
	if ( ! fs.existsSync( root ) ) {
		return out;
	}
	for ( const route of fs.readdirSync( root ) ) {
		const rdir = path.join( root, route );
		if ( route.startsWith( '_' ) || ! fs.statSync( rdir ).isDirectory() || ( only && ! only.includes( route ) ) ) {
			continue;
		}
		for ( const f of fs.readdirSync( rdir ) ) {
			if ( f.endsWith( '.json' ) && ! f.startsWith( '_' ) ) {
				out.set( `${ route }/${ f.slice( 0, -5 ) }`, path.join( rdir, f ) );
			}
		}
	}
	return out;
}

export function diff( { dir, a, b, ledger = [], noise = null, strictLab = false, routes = null, cropLimit = 150, log = console.log } ) {
	const rootA = path.join( dir, a );
	// Repeat mask: regions that already differ between A and a second capture of the same build.
	const noiseBuild = noise || ( fs.existsSync( path.join( dir, `${ a }-repeat` ) ) && a !== b && b !== `${ a }-repeat` ? `${ a }-repeat` : null );
	const keysN = noiseBuild ? listKeys( path.join( dir, noiseBuild ), routes ) : new Map();
	let masked = 0;
	const rootB = path.join( dir, b );
	const outDir = path.join( dir, 'diffs', `${ a }--${ b }` );
	fs.mkdirSync( path.join( outDir, 'crops' ), { recursive: true } );
	const keysA = listKeys( rootA, routes );
	const keysB = listKeys( rootB, routes );
	if ( ! keysA.size || ! keysB.size ) {
		throw new Error( `Nothing to compare: ${ a } has ${ keysA.size } captures, ${ b } has ${ keysB.size }.` );
	}
	const diffs = [];
	const pixelStats = [];
	const perf = [];
	const specks = [];
	const labMedians = [];
	let crops = 0;
	const push = ( base, kind, target, before, after, extra = {} ) => diffs.push( { ...base, kind, target, before, after, ...extra } );
	const allKeys = [ ...new Set( [ ...keysA.keys(), ...keysB.keys() ] ) ].sort();
	for ( const k of allKeys ) {
		const [ route, key ] = k.split( '/' );
		const [ view, ...rest ] = key.split( '-' );
		const auth = rest.pop();
		const scheme = rest.join( '-' );
		const ja = keysA.has( k ) && readJson( keysA.get( k ) );
		const jb = keysB.has( k ) && readJson( keysB.get( k ) );
		const base = { route, path: ( ja || jb ).path, view, scheme, auth };
		if ( ! ja || ! jb ) {
			push( base, 'missing', key, ja ? 'captured' : 'missing', jb ? 'captured' : 'missing' );
			continue;
		}
		if ( ja.status !== jb.status ) {
			push( base, 'status', 'http', String( ja.status ), String( jb.status ) );
		}
		const pngA = keysA.get( k ).replace( /\.json$/, '.png' );
		const pngB = keysB.get( k ).replace( /\.json$/, '.png' );
		const flick = [ ...( ja.flicker || [] ), ...( jb.flicker || [] ) ];
		const ignore = flick.filter( ( f ) => area( f ) <= FLICKER_MAX_AREA );
		if ( keysN.has( k ) ) {
			const nb = keysN.get( k ).replace( /\.json$/, '.png' );
			const nd = pixelDiff( fs.readFileSync( pngA ), fs.readFileSync( nb ), ignore );
			const small = nd.boxes.filter( ( x ) => area( x ) <= FLICKER_MAX_AREA );
			masked += small.length ? 1 : 0;
			ignore.push( ...small );
		}
		const pd = pixelDiff( fs.readFileSync( pngA ), fs.readFileSync( pngB ), ignore );
		pixelStats.push( { ...base, ignored: ignore, unstable: flick.some( ( f ) => area( f ) > FLICKER_MAX_AREA ), changed: pd.changed, share: pd.share, regions: pd.regions, largest: pd.largest, sizeA: pd.sizeA, sizeB: pd.sizeB } );
		if ( pd.changed && pd.largest.pixels <= SPECK_PIXELS ) {
			specks.push( { ...base, changed: pd.changed, box: pd.largest.box } );
		} else if ( pd.changed ) {
			let crop = null;
			if ( crops < cropLimit ) {
				crop = `crops/${ route }__${ key }.png`;
				writeCrop( path.join( outDir, crop ), pd );
				crops++;
			}
			push( base, 'pixels', pd.largest.box.join( ',' ), `${ pd.sizeA.join( 'x' ) }`, `${ pd.sizeB.join( 'x' ) }`, { region: pd.largest.box, changedPixels: pd.changed, share: Number( pd.share.toFixed( 6 ) ), regions: pd.regions, largestPixels: pd.largest.pixels, crop } );
		}
		for ( const name of new Set( [ ...Object.keys( ja.styles || {} ), ...Object.keys( jb.styles || {} ) ] ) ) {
			const la = ja.styles?.[ name ] || [];
			const lb = jb.styles?.[ name ] || [];
			for ( let i = 0; i < Math.max( la.length, lb.length ); i++ ) {
				const ea = la[ i ];
				const eb = lb[ i ];
				const sel = `${ name }[${ i }]`;
				if ( ! ea || ! eb || stableIds( ea._el ) !== stableIds( eb._el ) ) {
					push( base, 'style', `${ sel }|element`, ea?._el ?? '(none)', eb?._el ?? '(none)' );
					continue;
				}
				for ( const p of PROPS ) {
					if ( ! sameValue( ea[ p ], eb[ p ] ) ) {
						push( base, 'style', `${ sel } ${ ea._el }|${ p }`, ea[ p ], eb[ p ] );
					}
				}
			}
		}
		for ( const [ kind, la, lb ] of [ [ 'outline', ( ja.outline || [] ).map( stableIds ), ( jb.outline || [] ).map( stableIds ) ], [ 'names', stableIds( ja.names ).split( '\n' ), stableIds( jb.names ).split( '\n' ) ], [ 'console', ( ja.errors || [] ).filter( browserNoise ), ( jb.errors || [] ).filter( browserNoise ) ] ] ) {
			const { removed, added } = lineDiff( la, lb );
			if ( kind === 'console' ) {
				added.forEach( ( l ) => push( base, kind, l, '', l ) );
				continue;
			}
			removed.forEach( ( l ) => push( base, kind, l, l, '' ) );
			added.forEach( ( l ) => push( base, kind, l, '', l ) );
		}
		for ( const t of [ 'css', 'js', 'font', 'inlineCss', 'inlineJs' ] ) {
			const va = ja.bytes?.[ t ] ?? 0;
			const vb = jb.bytes?.[ t ] ?? 0;
			if ( va !== vb ) {
				push( base, 'bytes', t, String( va ), String( vb ), { delta: vb - va } );
			}
		}
		perf.push( { ...base, lcpA: ja.lab?.lcp, lcpB: jb.lab?.lcp, clsA: ja.lab?.cls, clsB: jb.lab?.cls, bytesA: ja.bytes, bytesB: jb.bytes } );
	}
	// Lab LCP and CLS per route, on the median of its captures: one headless page load under
	// php -S swings LCP by 300-500 ms between identical runs, the median of 18 doesn't.
	const median = ( xs ) => {
		const v = xs.filter( ( x ) => x != null ).sort( ( x, y ) => x - y );
		return v.length ? ( v.length % 2 ? v[ ( v.length - 1 ) / 2 ] : ( v[ v.length / 2 - 1 ] + v[ v.length / 2 ] ) / 2 ) : null;
	};
	for ( const route of new Set( perf.map( ( p ) => p.route ) ) ) {
		const rows = perf.filter( ( p ) => p.route === route );
		const base = { route, path: rows[ 0 ].path, view: '*', scheme: '*', auth: '*' };
		const [ la, lb, ca, cb ] = [ 'lcpA', 'lcpB', 'clsA', 'clsB' ].map( ( k ) => median( rows.map( ( p ) => p[ k ] ) ) );
		labMedians.push( { route, lcpA: la, lcpB: lb, clsA: ca, clsB: cb, n: rows.length } );
		if ( la != null && lb != null && lb - la > LCP_FLOOR_MS && lb > la * ( 1 + LCP_FLOOR_SHARE ) ) {
			push( base, 'lcp', 'lab', String( Math.round( la ) ), String( Math.round( lb ) ), { advisory: ! strictLab } );
		}
		if ( ( cb ?? 0 ) - ( ca ?? 0 ) > CLS_FLOOR ) {
			push( base, 'cls', 'lab', String( ca ), String( cb ) );
		}
	}
	// Per route, logged out: head, microformats, feed item.
	for ( const route of new Set( allKeys.map( ( k ) => k.split( '/' )[ 0 ] ) ) ) {
		const pa = readJson( path.join( rootA, route, '_page.json' ), null );
		const pb = readJson( path.join( rootB, route, '_page.json' ), null );
		const base = { route, path: '', view: '*', scheme: '*', auth: 'out' };
		if ( ! pa || ! pb ) {
			push( base, 'missing', '_page', pa ? 'captured' : 'missing', pb ? 'captured' : 'missing' );
			continue;
		}
		const split = ( s ) => stableIds( s ).replace( />\s*</g, '>\n<' ).split( '\n' ).map( ( l ) => l.trim() ).filter( Boolean );
		for ( const [ kind, la, lb ] of [ [ 'head', split( pa.head ), split( pb.head ) ], [ 'feed', split( pa.feedItem ), split( pb.feedItem ) ], [ 'microformats', Object.entries( pa.microformats || {} ).map( ( [ c, n ] ) => `${ c } x${ n }` ), Object.entries( pb.microformats || {} ).map( ( [ c, n ] ) => `${ c } x${ n }` ) ] ] ) {
			const { removed, added } = lineDiff( la, lb );
			removed.forEach( ( l ) => push( base, kind, l, l, '' ) );
			added.forEach( ( l ) => push( base, kind, l, '', l ) );
		}
	}
	// Site feed and privacy, per build.
	const feedA = fs.existsSync( path.join( rootA, '_site', 'feed.xml' ) ) ? fs.readFileSync( path.join( rootA, '_site', 'feed.xml' ), 'utf8' ) : null;
	const feedB = fs.existsSync( path.join( rootB, '_site', 'feed.xml' ) ) ? fs.readFileSync( path.join( rootB, '_site', 'feed.xml' ), 'utf8' ) : null;
	const items = ( x ) => [ ...stableIds( x ).matchAll( /<item>[\s\S]*?<\/item>/g ) ].flatMap( ( m ) => m[ 0 ].replace( />\s*</g, '>\n<' ).split( '\n' ).map( ( l ) => l.trim() ) ).filter( Boolean );
	const siteBase = { route: '_site', path: '/feed/', view: '*', scheme: '*', auth: 'out' };
	if ( ( feedA === null ) !== ( feedB === null ) ) {
		push( siteBase, 'missing', 'feed.xml', feedA === null ? 'missing' : 'captured', feedB === null ? 'missing' : 'captured' );
	}
	const fd = feedA !== null && feedB !== null ? lineDiff( items( feedA ), items( feedB ) ) : { removed: [], added: [] };
	fd.removed.forEach( ( l ) => push( siteBase, 'feed', l, l, '' ) );
	fd.added.forEach( ( l ) => push( siteBase, 'feed', l, '', l ) );
	for ( const [ label, root ] of [ [ a, rootA ], [ b, rootB ] ] ) {
		const p = readJson( path.join( root, '_site', 'privacy.json' ), null );
		if ( p && ! p.ok ) {
			push( { ...siteBase, path: '' }, 'privacy', label, '', JSON.stringify( p.results.filter( ( r ) => r.leaks.length || ! r.present ) ) );
		}
	}

	for ( const d of diffs ) {
		const row = ledger.findIndex( ( r ) => matchRow( r, d ) );
		d.approved = row > -1 ? row : null;
	}
	const unmatched = diffs.filter( ( d ) => d.approved === null && ! d.advisory );
	const report = { a, b, noise: noiseBuild, masked, strictLab, at: new Date().toISOString(), compared: allKeys.length, manifests: { [ a ]: readJson( path.join( rootA, 'manifest.json' ), null ), [ b ]: readJson( path.join( rootB, 'manifest.json' ), null ) }, counts: countBy( diffs ), unmatchedCounts: countBy( unmatched ), diffs, pixelStats, specks, labMedians, perf };
	writeJson( path.join( outDir, 'report.json' ), report );
	const md = renderMarkdown( report, unmatched );
	fs.writeFileSync( path.join( outDir, 'report.md' ), md );
	log( `${ a } vs ${ b }: ${ allKeys.length } captures, ${ diffs.length } differences, ${ unmatched.length } not in the ledger. ${ path.join( outDir, 'report.md' ) }` );
	return { report, unmatched, md, outDir };
}

function countBy( list ) {
	const c = {};
	for ( const d of list ) {
		c[ d.kind ] = ( c[ d.kind ] || 0 ) + 1;
	}
	return c;
}

const fmt = ( x, y ) => ( x === y ? String( x ?? '' ) : `${ x ?? '' } → ${ y ?? '' }` );
const cell = ( s, n = 90 ) => String( s ?? '' ).replace( /\|/g, '\\|' ).replace( /\n/g, ' ' ).slice( 0, n );

function renderMarkdown( r, unmatched ) {
	const m = r.manifests;
	const lines = [ `# Published-page diff: ${ r.a } vs ${ r.b }`, '' ];
	lines.push( `${ r.compared } captures compared on ${ r.at.slice( 0, 10 ) }. ${ r.diffs.length } differences, ${ unmatched.length } without a ledger row${ r.strictLab ? '' : ' (lab LCP is advisory and never counts)' }. ${ r.noise ? `Repeat mask from ${ r.noise }: ${ r.masked } comparisons had small regions that already differ between ${ r.a } and ${ r.noise }, masked.` : 'No repeat mask.' }`, '' );
	lines.push( '| Build | Theme SHA | Theme version | Chromium |', '| --- | --- | --- | --- |' );
	for ( const k of [ r.a, r.b ] ) {
		lines.push( `| ${ k } | ${ m[ k ]?.theme?.sha ?? 'n/a' } | ${ m[ k ]?.theme?.version ?? 'n/a' } | ${ m[ k ]?.chromium ?? 'n/a' } |` );
	}
	lines.push( '', '## Differences by kind', '', '| Kind | All | Not in ledger |', '| --- | --- | --- |' );
	for ( const k of KINDS.filter( ( x ) => r.counts[ x ] ) ) {
		lines.push( `| ${ k } | ${ r.counts[ k ] } | ${ r.unmatchedCounts[ k ] || 0 } |` );
	}
	const byRoute = {};
	for ( const d of unmatched ) {
		( byRoute[ d.route ] ||= [] ).push( d );
	}
	lines.push( '', '## Pixels by route', '', 'Captures with any changed pixel, out of the captures for the route, and the largest connected region (x,y,w,h).', '', '| Route | Changed captures | Largest region | Largest share |', '| --- | --- | --- | --- |' );
	const pr = {};
	for ( const p of r.pixelStats ) {
		const e = ( pr[ p.route ] ||= { n: 0, changed: 0, best: null } );
		e.n++;
		if ( p.changed ) {
			e.changed++;
			if ( ! e.best || p.largest.pixels > e.best.largest.pixels ) {
				e.best = p;
			}
		}
	}
	for ( const [ route, e ] of Object.entries( pr ) ) {
		lines.push( `| ${ route } | ${ e.changed } / ${ e.n } | ${ e.best ? `${ e.best.largest.box.join( ',' ) } at ${ e.best.view }-${ e.best.scheme }-${ e.best.auth }` : '' } | ${ e.best ? ( e.best.share * 100 ).toFixed( 2 ) + '%' : '' } |` );
	}
	const ign = r.pixelStats.filter( ( p ) => p.ignored.length );
	const bad = r.pixelStats.filter( ( p ) => p.unstable );
	lines.push( '', '## Unsettled captures', '', `${ ign.length } comparisons ignored flicker boxes of at most ${ FLICKER_MAX_AREA } px² each (screenshots that never matched twice, changing only inside those boxes). ${ bad.length } had a larger flicker box, so their pixel results include it.`, '' );
	for ( const p of [ ...bad, ...ign ].slice( 0, 30 ) ) {
		lines.push( `- ${ p.route } ${ p.view }-${ p.scheme }-${ p.auth }: ${ p.unstable ? 'large flicker' : `ignored ${ p.ignored.map( ( b ) => b.join( ',' ) ).join( ' and ' ) }` }` );
	}
	lines.push( '', `${ r.specks.length } comparisons differed only in specks of ${ SPECK_PIXELS } pixels or fewer, which don't count.`, '', '## Lab LCP and CLS, median per route', '', '| Route | LCP ms | CLS |', '| --- | --- | --- |' );
	for ( const m of r.labMedians ) {
		lines.push( `| ${ m.route } | ${ fmt( m.lcpA && Math.round( m.lcpA ), m.lcpB && Math.round( m.lcpB ) ) } | ${ fmt( m.clsA, m.clsB ) } |` );
	}
	lines.push( '', '## Bytes, logged out at 1280x800 light', '', 'Encoded body bytes per page (php -S sends no compression) and inline CSS and JS characters.', '', '| Route | CSS | JS | Font | Inline CSS | Inline JS |', '| --- | --- | --- | --- | --- | --- |' );
	for ( const p of r.perf.filter( ( x ) => x.view === '1280x800' && x.scheme === 'light' && x.auth === 'out' ) ) {
		lines.push( `| ${ p.route } | ${ fmt( p.bytesA?.css, p.bytesB?.css ) } | ${ fmt( p.bytesA?.js, p.bytesB?.js ) } | ${ fmt( p.bytesA?.font, p.bytesB?.font ) } | ${ fmt( p.bytesA?.inlineCss, p.bytesB?.inlineCss ) } | ${ fmt( p.bytesA?.inlineJs, p.bytesB?.inlineJs ) } |` );
	}
	lines.push( '', '## Not in the ledger, by route', '' );
	for ( const [ route, list ] of Object.entries( byRoute ) ) {
		lines.push( `### ${ route }`, '', `${ list.length } differences: ${ Object.entries( countBy( list ) ).map( ( [ k, n ] ) => `${ k } ${ n }` ).join( ', ' ) }.`, '' );
		const seen = new Map();
		for ( const d of list ) {
			const sig = `${ d.kind }|${ d.target }|${ d.before }|${ d.after }`;
			const e = seen.get( sig ) || { d, views: [] };
			e.views.push( `${ d.view }/${ d.scheme }/${ d.auth }` );
			seen.set( sig, e );
		}
		lines.push( '| Kind | Target | Before | After | Views |', '| --- | --- | --- | --- | --- |' );
		let shown = 0;
		for ( const { d, views } of seen.values() ) {
			if ( shown++ >= 40 ) {
				lines.push( `| | ${ seen.size - 40 } more rows in report.json | | | |` );
				break;
			}
			lines.push( `| ${ d.kind } | ${ cell( d.target ) } | ${ cell( d.before, 60 ) } | ${ cell( d.after, 60 ) } | ${ views.length > 3 ? `${ views.length } views` : views.join( ', ' ) }${ d.crop ? ` ([crop](${ d.crop }))` : '' } |` );
		}
		lines.push( '' );
	}
	return lines.join( '\n' ) + '\n';
}

// ---------------------------------------------------------------- CLI

async function main() {
	const args = process.argv.slice( 2 );
	const opt = ( name, fallback = null ) => {
		const i = args.indexOf( `--${ name }` );
		return i > -1 ? args[ i + 1 ] : fallback;
	};
	const list = ( name, all ) => {
		const v = opt( name );
		const out = v ? v.split( ',' ) : all;
		const bad = out.filter( ( x ) => ! all.includes( x ) );
		if ( bad.length ) {
			throw new Error( `--${ name }: unknown ${ bad.join( ', ' ) }` );
		}
		return out;
	};
	const dir = baselineDir( opt( 'dir' ) );
	if ( args[ 0 ] === 'capture' ) {
		const { BASE_URL, assertLocalTarget } = await import( '../routes.mjs' );
		assertLocalTarget();
		const build = opt( 'build' );
		if ( ! build || ! /^[\w.-]+$/.test( build ) ) {
			throw new Error( '--build <label> (letters, digits, dot, dash, underscore)' );
		}
		const all = readJson( path.join( here, 'routes.json' ) );
		const names = list( 'routes', all.map( ( r ) => r.name ) );
		await capture( { base: BASE_URL, dir, build, routes: all.filter( ( r ) => names.includes( r.name ) ), views: list( 'views', Object.keys( VIEWS ) ), schemes: list( 'schemes', SCHEMES ), auths: list( 'auth', AUTHS ), themeDir: opt( 'theme-dir' ), privacy: ! args.includes( '--no-privacy' ) } );
	} else if ( args[ 0 ] === 'diff' && args[ 1 ] && args[ 2 ] ) {
		const ledger = loadLedger( opt( 'ledger', path.join( here, 'intended-changes.json' ) ) );
		const { unmatched, md } = diff( { dir, a: args[ 1 ], b: args[ 2 ], ledger, noise: opt( 'noise' ), strictLab: args.includes( '--strict-lab' ), routes: opt( 'routes' ) ? opt( 'routes' ).split( ',' ) : null } );
		if ( opt( 'out' ) ) {
			fs.writeFileSync( opt( 'out' ), md );
		}
		process.exitCode = unmatched.length ? 1 : process.exitCode || 0;
	} else {
		console.error( 'usage: baseline.mjs capture --build <label> [...] | diff <buildA> <buildB> [--ledger f] [--out f]' );
		process.exitCode = 2;
	}
}

if ( process.argv[ 1 ] && path.resolve( process.argv[ 1 ] ) === fileURLToPath( import.meta.url ) ) {
	main().catch( ( e ) => {
		console.error( e.message );
		process.exitCode = 2;
	} );
}
