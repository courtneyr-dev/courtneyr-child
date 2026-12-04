// Capture half of the published-page baseline. The gate compares structured records, so each
// capture keeps them: every rendered element's box and paint properties, every text run's painted
// background and contrast, every keyboard focus stop, the fonts each page fetched and how, the
// third-party origins it asked for, and the theme the stored preference produced. The full-page
// PNG feeds an advisory pixel report only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { AUTHS, FORMAT, InputError, SCHEMES, VIEWS, assertDisk, decodeEntities, feedItems, inventory, keyOf, readJson, sha1, treeHash, volatile, writeJson } from './common.mjs';

const FOCUS_MAX = 400;
const HOVER_MAX = 600;
// Deterministic rasterization. Skia picks CPU-specific code paths at runtime, so shards on runners
// with different CPUs antialiased the same edges 1 to 3 levels apart (run 46494064360: 432 pixel
// regions in 64 of 576 same-build captures, every one on an icon, glyph or image edge). These pin
// one code path, sRGB output, synchronous image decode and full-tile raster.
export const LAUNCH_ARGS = [ '--disable-skia-runtime-opts', '--force-color-profile=srgb', '--disable-partial-raster', '--disable-checker-imaging', '--font-render-hinting=none', '--disable-gpu' ];
// A font slower than this to arrive from the served build (fastest of 3 fetches) fails: on a cold
// visit it misses font-display's window and paints the fallback.
const FONT_SLOW_MS = 500;
const PRIVACY_WATCH_MS = 5000;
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
export const PROPS = [ 'display', 'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-decoration-line', 'text-align', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-color', 'border-top-left-radius', 'outline-color', 'box-shadow', 'gap', 'width', 'max-width' ];
const FREEZE_CSS = '*,*::before,*::after{scroll-behavior:auto!important;caret-color:transparent!important}';

const WATCH_ROW = 'nav.pk-sources--watch, .cr-watch-sources';

function inspectWatchRow( selector ) {
	return Array.from( document.querySelectorAll( selector ), ( row ) => {
		const bounds = row.getBoundingClientRect();
		const style = getComputedStyle( row );
		return {
			href: location.href,
			className: row.className,
			text: row.innerText,
			links: Array.from( row.querySelectorAll( 'a' ), ( link ) => link.href ),
			box: { x: bounds.x, y: bounds.y + scrollY, width: bounds.width, height: bounds.height },
			display: style.display,
			visibility: style.visibility,
			contentVisibility: style.contentVisibility,
			opacity: style.opacity,
			visible: row.checkVisibility( { visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true } ),
		};
	} );
}

// Gzipped JSON under the plain .json name, so a recapture overwrites an older capture in place.
export const captureFile = ( root, key ) => path.join( root, `${ key }.json` );
export const readCapture = ( file ) => {
	if ( ! fs.existsSync( file ) ) {
		return null;
	}
	const buf = fs.readFileSync( file );
	return JSON.parse( ( buf[ 0 ] === 0x1f && buf[ 1 ] === 0x8b ? zlib.gunzipSync( buf ) : buf ).toString( 'utf8' ) );
};
const writeCapture = ( file, v ) => {
	fs.mkdirSync( path.dirname( file ), { recursive: true } );
	fs.writeFileSync( file, zlib.gzipSync( JSON.stringify( v ) ) );
};

// ---------------------------------------------------------------- lock and temporary admin

// One capture per site at a time. The lock is published with link(), which fails if the name
// exists, from a temp file that already holds the PID, so no reader ever sees an empty lock. An
// empty or unreadable lock (another tool, or a crash mid-write) counts as live until it is a
// minute old. A dead owner's lock is moved aside by rename, and put back if the moved file turns
// out to be someone else's newer lock.
function acquireLock( base ) {
	const origin = new URL( base ).origin;
	const file = path.join( os.tmpdir(), `cr-baseline-${ sha1( origin ).slice( 0, 12 ) }.lock` );
	for ( let attempt = 0; attempt < 5; attempt++ ) {
		const tmp = `${ file }.${ process.pid }.${ crypto.randomBytes( 4 ).toString( 'hex' ) }`;
		fs.writeFileSync( tmp, String( process.pid ) );
		try {
			fs.linkSync( tmp, file );
			fs.unlinkSync( tmp );
			return () => {
				try {
					if ( fs.readFileSync( file, 'utf8' ) === String( process.pid ) ) {
						fs.unlinkSync( file );
					}
				} catch {}
			};
		} catch ( e ) {
			fs.unlinkSync( tmp );
			if ( e.code !== 'EEXIST' ) {
				throw e;
			}
		}
		let content = '';
		let age = 0;
		try {
			content = fs.readFileSync( file, 'utf8' );
			age = Date.now() - fs.statSync( file ).mtimeMs;
		} catch {
			continue;
		}
		const pid = Number( content );
		let alive = ! ( pid > 0 ) && age < 60000;
		try {
			alive = alive || ( pid > 0 && process.kill( pid, 0 ) );
		} catch {}
		if ( alive ) {
			throw new InputError( `Another capture (${ pid > 0 ? `pid ${ pid }` : 'lock still being written' }) is running against ${ origin }.` );
		}
		const aside = `${ file }.stale.${ process.pid }`;
		try {
			fs.renameSync( file, aside );
		} catch {
			continue;
		}
		if ( fs.readFileSync( aside, 'utf8' ) !== content ) {
			try {
				fs.linkSync( aside, file );
			} catch {}
			fs.unlinkSync( aside );
			throw new InputError( `Another capture took the lock for ${ origin } while a stale one was cleared.` );
		}
		fs.unlinkSync( aside );
	}
	throw new InputError( `Could not take the capture lock for ${ origin }.` );
}

const wpCli = ( args ) => execFileSync( process.env.CR_BASELINE_WP, args, { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } ).trim();

// The temporary administrator has the same login, email and display name on every run, because
// pages print them (the comment form's "logged in as" link). Only the run holding the site lock
// creates or deletes it.
const ADMIN_LOGIN = 'cr-baseline-admin';
function createAdmin() {
	const passFile = process.env.CR_BASELINE_ADMIN_PASS_FILE;
	// A disposable site without wp-cli (Playground in CI) creates the account in its Blueprint;
	// CR_BASELINE_ADMIN_LOGIN names it, and the run neither creates nor deletes it.
	if ( process.env.CR_BASELINE_ADMIN_LOGIN && ! process.env.CR_BASELINE_WP ) {
		if ( ! passFile || ! fs.existsSync( passFile ) ) {
			throw new InputError( 'CR_BASELINE_ADMIN_LOGIN needs CR_BASELINE_ADMIN_PASS_FILE.' );
		}
		return { id: null, login: process.env.CR_BASELINE_ADMIN_LOGIN, pass: fs.readFileSync( passFile, 'utf8' ).trim() };
	}
	if ( ! process.env.CR_BASELINE_WP || ! passFile || ! fs.existsSync( passFile ) ) {
		throw new InputError( '--auth in needs CR_BASELINE_WP and CR_BASELINE_ADMIN_PASS_FILE.' );
	}
	const pass = fs.readFileSync( passFile, 'utf8' ).trim();
	try {
		const old = wpCli( [ 'user', 'get', ADMIN_LOGIN, '--field=ID' ] );
		if ( old ) {
			wpCli( [ 'user', 'delete', old, '--yes', '--reassign=1' ] );
		}
	} catch {}
	const id = wpCli( [ 'user', 'create', ADMIN_LOGIN, `${ ADMIN_LOGIN }@example.invalid`, '--role=administrator', '--display_name=Baseline Admin', `--user_pass=${ pass }`, '--porcelain' ] ).split( /\s+/ ).pop();
	return { id, login: ADMIN_LOGIN, pass };
}
function deleteAdmin( admin ) {
	if ( ! admin.id ) {
		return;
	}
	try {
		wpCli( [ 'user', 'delete', admin.id, '--yes', '--reassign=1' ] );
	} catch ( e ) {
		console.error( `Could not delete the temporary admin ${ admin.login }: ${ e.message }` );
	}
}
async function login( browser, base, admin ) {
	let last = null;
	for ( let attempt = 1; attempt <= 3; attempt++ ) {
		const ctx = await browser.newContext();
		try {
			const page = await ctx.newPage();
			await page.goto( `${ base }/wp-login.php`, { waitUntil: 'load' } );
			await page.fill( '#user_login', admin.login );
			await page.fill( '#user_pass', admin.pass );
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

// ---------------------------------------------------------------- environment, fonts, network

// Scrollbar style follows a macOS setting that flips when a mouse connects. Captures record it and
// diff refuses to compare different environments.
async function environment( browser ) {
	const page = await browser.newPage( { viewport: { width: 400, height: 300 } } );
	await page.setContent( '<style>html{scrollbar-gutter:stable}body{margin:0}</style><div style="height:2000px"></div><div id="s" style="width:100px;height:50px;overflow:scroll"></div>' );
	const env = await page.evaluate( () => ( { scrollbar: document.getElementById( 's' ).offsetWidth - document.getElementById( 's' ).clientWidth, gutter: innerWidth - Math.round( document.body.getBoundingClientRect().width ) } ) );
	await page.close();
	return { chromium: browser.version(), launch: LAUNCH_ARGS.join( ' ' ), ...env };
}

// A 503 means the local server was busy (WordPress Playground has a few request workers), not
// something the page says: retried with a growing wait, up to 8 times (about 70 s).
const BUSY_TRIES = 8;
const pause = ( ms ) => new Promise( ( ok ) => setTimeout( ok, ms ) );
async function fetchText( url ) {
	for ( let i = 1; ; i++ ) {
		const r = await fetch( url, { redirect: 'manual' } );
		const text = await r.text();
		if ( r.status !== 503 || i >= BUSY_TRIES ) {
			return { status: r.status, text };
		}
		await pause( 2000 * i );
	}
}

function gitSha( dir ) {
	try {
		return execFileSync( 'git', [ '-C', dir, 'rev-parse', 'HEAD' ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'ignore' ] } ).trim();
	} catch {
		return null;
	}
}

// Font files are fetched from the served build once per run, with their status and how long
// they took, then replayed from memory so every capture paints the same fonts. The status and
// timing of that real fetch are what each capture's font check reads.
function fontRoute( fontCache ) {
	return async ( route ) => {
		const url = route.request().url();
		if ( ! fontCache.has( url ) ) {
			const t0 = Date.now();
			let res = await route.fetch();
			for ( let i = 1; res.status() === 503 && i < BUSY_TRIES; i++ ) {
				await pause( 2000 * i );
				res = await route.fetch();
			}
			fontCache.set( url, { status: res.status(), headers: res.headers(), body: await res.body(), ms: Date.now() - t0 } );
		}
		const f = fontCache.get( url );
		await route.fulfill( { status: f.status, headers: { ...f.headers, 'content-length': String( f.body.length ) }, body: f.body } );
	};
}

// Requests to any other origin are aborted, so captures stay offline and repeatable; each
// capture records the set of origins the page asked for.
async function blockThirdParty( ctx, base ) {
	const origin = new URL( base ).origin;
	ctx.crOrigins = new Set();
	await ctx.route( ( u ) => u.origin !== origin && /^https?:$/.test( u.protocol ), ( route ) => {
		ctx.crOrigins.add( new URL( route.request().url() ).origin );
		return route.abort( 'blockedbyclient' );
	} );
}

function declaredFaces( css ) {
	const out = [];
	for ( const m of String( css ).matchAll( /@font-face\s*\{([^}]*)\}/gi ) ) {
		const d = {};
		for ( const decl of m[ 1 ].split( ';' ) ) {
			const i = decl.indexOf( ':' );
			if ( i > 0 ) {
				d[ decl.slice( 0, i ).trim().toLowerCase() ] = decl.slice( i + 1 ).replace( /\s+/g, ' ' ).trim();
			}
		}
		out.push( `declared ${ d[ 'font-family' ] }|${ d[ 'font-weight' ] || 'normal' }|${ d[ 'font-style' ] || 'normal' }|display ${ d[ 'font-display' ] || 'auto' }|src ${ d.src || '' }|range ${ d[ 'unicode-range' ] || 'all' }` );
	}
	return out;
}

async function newContext( browser, { base, view, scheme, auth, state, fontCache } ) {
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
	await ctx.route( /\.(woff2?|ttf|otf)(\?|$)/i, fontRoute( fontCache ) );
	await blockThirdParty( ctx, base );
	// The theme's faces use font-display: optional, so which font paints depends on whether its
	// bytes arrive inside the block period: on CI the same italic run measured 356 px in one
	// capture and 351 px in the next. Captures paint every face as loaded (optional becomes block
	// in the site's HTML and CSS); the served-font check and the raw <head> diff still read the
	// build as served.
	// Each @font-face as declared (family, weight, style, display, src, range) is recorded from the
	// response before that rewrite, so a display or source change still fails.
	const origin = new URL( base ).origin;
	ctx.crFaces = new Set();
	await ctx.route( ( u ) => u.origin === origin, async ( route ) => {
		if ( ! [ 'document', 'stylesheet' ].includes( route.request().resourceType() ) ) {
			return route.fallback();
		}
		const res = await route.fetch( { maxRedirects: 0 } );
		const body = await res.text();
		declaredFaces( body ).forEach( ( f ) => ctx.crFaces.add( f ) );
		const next = body.replace( /font-display\s*:\s*optional/gi, 'font-display:block' );
		if ( next === body ) {
			return route.fulfill( { response: res } );
		}
		const headers = { ...res.headers() };
		delete headers[ 'content-encoding' ];
		headers[ 'content-length' ] = String( Buffer.byteLength( next ) );
		return route.fulfill( { response: res, body: next, headers } );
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
	}, { light: 'light', dark: 'dark', 'system-dark': 'system' }[ scheme ] );
	return ctx;
}

// Everything that decides what the pages look like: theme files, plugins, WordPress, the browser
// environment, every route's HTML, and the bytes of every same-origin stylesheet, script and font
// those pages load. Any change refuses a resume. The pass also fills the run's font cache.
async function fingerprint( { browser, base, routes, views, schemes, auths, themeDir, env, fontCache } ) {
	const parts = { format: FORMAT, base, env, inventory: { routes: routes.map( ( r ) => `${ r.name } ${ r.path }` ), views, schemes, auths } };
	parts.theme = themeDir ? { sha: process.env.CR_BASELINE_ARCHIVED_THEME_SHA || gitSha( themeDir ), tree: treeHash( themeDir ), version: ( fs.readFileSync( path.join( themeDir, 'style.css' ), 'utf8' ).match( /^Version:\s*(.+)$/m ) || [] )[ 1 ]?.trim() || null } : null;
	if ( process.env.CR_BASELINE_PROVENANCE ) {
		// Versions of WordPress, PHP, theme and plugins as the site reports them (CI's Blueprint
		// writes this file); stands in for wp-cli.
		parts.wordpress = JSON.parse( fs.readFileSync( process.env.CR_BASELINE_PROVENANCE, 'utf8' ) );
	} else if ( process.env.CR_BASELINE_WP ) {
		parts.wordpress = {
			core: wpCli( [ 'core', 'version' ] ),
			plugins: wpCli( [ 'plugin', 'list', '--status=active', '--fields=name,version', '--format=csv' ] ),
			mustUse: wpCli( [ 'plugin', 'list', '--status=must-use', '--fields=name,version', '--format=csv' ] ),
			stylesheet: wpCli( [ 'option', 'get', 'stylesheet' ] ),
		};
	}
	parts.html = {};
	const assets = new Map();
	const origin = new URL( base ).origin;
	for ( const r of routes ) {
		// Two consecutive fetches must agree, so a response the server misrouted under load can't
		// become part of the fingerprint.
		let html = null;
		for ( let i = 1; i <= BUSY_TRIES; i++ ) {
			const p = await fetchText( base + r.path );
			const h = `${ p.status } ${ sha1( volatile( p.text ) ) }`;
			if ( h === html ) {
				break;
			}
			html = h;
		}
		parts.html[ r.name ] = html;
		for ( let attempt = 1; ; attempt++ ) {
			const ctx = await newContext( browser, { base, view: '1280x800', scheme: 'light', auth: 'out', fontCache } );
			const page = await ctx.newPage();
			const pending = [];
			const seen = new Map();
			let busy = 0;
			page.on( 'response', ( res ) => {
				busy += res.status() === 503 ? 1 : 0;
				const t = res.request().resourceType();
				if ( [ 'stylesheet', 'script', 'image' ].includes( t ) && new URL( res.url() ).origin === origin ) {
					pending.push( res.body().then( ( b ) => seen.set( res.url(), `${ res.status() } ${ sha1( b ) }` ) ).catch( () => seen.set( res.url(), `${ res.status() } unreadable` ) ) );
				}
			} );
			await page.goto( base + r.path, { waitUntil: 'load', timeout: 90000 } ).catch( () => {} );
			await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
			// Load every face the page declares (every unicode-range subset too), so no capture is
			// the first to fetch a font.
			await page.evaluate( () => Promise.all( [ ...document.fonts ].map( ( f ) => f.load().catch( () => {} ) ) ) ).catch( () => {} );
			await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
			await Promise.all( pending );
			await ctx.close();
			if ( ! busy || attempt >= BUSY_TRIES ) {
				seen.forEach( ( v, k ) => assets.set( k, v ) );
				break;
			}
			await pause( 1000 * attempt );
		}
	}
	for ( const [ url, f ] of fontCache ) {
		if ( new URL( url ).origin === origin ) {
			assets.set( url, `${ f.status } ${ sha1( f.body ) }` );
		}
	}
	parts.assets = [ ...assets ].map( ( [ u, h ] ) => `${ u } ${ h }` ).sort();
	const feed = await fetchText( `${ base }/feed/` );
	parts.html._feed = `${ feed.status } ${ sha1( volatile( feed.text.replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' ) ) ) }`;
	return { fingerprint: sha1( JSON.stringify( parts ) ), parts };
}

export function explainMismatch( a, b, prefix = '' ) {
	const out = [];
	for ( const k of new Set( [ ...Object.keys( a || {} ), ...Object.keys( b || {} ) ] ) ) {
		const x = a?.[ k ];
		const y = b?.[ k ];
		if ( JSON.stringify( x ) === JSON.stringify( y ) ) {
			continue;
		}
		if ( x && y && typeof x === 'object' && typeof y === 'object' && ! Array.isArray( x ) ) {
			out.push( ...explainMismatch( x, y, `${ prefix }${ k }.` ) );
		} else {
			out.push( `${ prefix }${ k }` );
		}
	}
	return out;
}

// ---------------------------------------------------------------- in-page collectors

function collect( { selectors, props, per } ) {
	const sig = ( el ) => el.tagName.toLowerCase() + ( el.id ? `#${ el.id }` : '' ) + [ ...el.classList ].filter( ( c ) => ! /^wp-container-|^is-layout-|-is-layout-/.test( c ) ).slice( 0, 3 ).map( ( c ) => `.${ c }` ).join( '' );
	const text = ( s ) => ( s || '' ).replace( /\s+/g, ' ' ).trim();
	const r2 = ( n ) => Math.round( n * 100 ) / 100;
	// Element identity for the diff: the child index at each level below <body>. The diff pairs an
	// old record with a new one by this path, so two runs with the same text are never confused.
	const pathOf = ( el ) => {
		const p = [];
		for ( let e = el; e && e !== document.body && e.parentElement; e = e.parentElement ) {
			p.push( [ ...e.parentElement.children ].indexOf( e ) );
		}
		return [ 'body', ...p.reverse() ].join( '>' );
	};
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
	const label = ( el ) => text( el.getAttribute( 'aria-label' ) || ( el.getAttribute( 'aria-labelledby' ) || '' ).split( /\s+/ ).filter( Boolean ).map( ( id ) => document.getElementById( id )?.textContent ).join( ' ' ) );
	const landmark = 'header,nav,main,footer,aside,form,search,section[aria-label],section[aria-labelledby],[role=banner],[role=navigation],[role=main],[role=contentinfo],[role=complementary],[role=search],[role=region],[role=form]';
	const outline = [];
	for ( const el of document.querySelectorAll( `${ landmark },h1,h2,h3,h4,h5,h6,[role=heading]` ) ) {
		const hidden = el.checkVisibility && ! el.checkVisibility() ? ' (hidden)' : '';
		let depth = 0;
		for ( let p = el.parentElement; p; p = p.parentElement ) {
			depth += p.matches( landmark ) ? 1 : 0;
		}
		const pad = '  '.repeat( depth );
		if ( /^H[1-6]$/.test( el.tagName ) || el.getAttribute( 'role' ) === 'heading' ) {
			outline.push( `${ pad }h${ el.getAttribute( 'aria-level' ) || el.tagName.slice( 1 ) } ${ text( el.textContent ).slice( 0, 160 ) }${ hidden }` );
		} else {
			outline.push( `${ pad }[${ el.getAttribute( 'role' ) || el.tagName.toLowerCase() }]${ label( el ) ? ` "${ label( el ) }"` : '' }${ hidden }` );
		}
	}

	// Every rendered element with a box, in document order: geometry in page coordinates and every
	// property that paints it. Compared exactly.
	const elements = [];
	const elementPaths = [];
	const scroll = [ `document|${ document.documentElement.scrollWidth > document.documentElement.clientWidth ? 'overflows' : 'fits' }|${ document.documentElement.scrollWidth }x${ document.documentElement.clientWidth }` ];
	const texts = [];
	for ( const el of document.querySelectorAll( 'body, body *' ) ) {
		if ( el.closest( 'script,style,noscript,template,defs,clipPath,mask,symbol,pattern' ) ) {
			continue;
		}
		const cs = getComputedStyle( el );
		if ( cs.display === 'none' ) {
			continue;
		}
		const r = el.getBoundingClientRect();
		if ( ! r.width && ! r.height ) {
			continue;
		}
		const sides = [ 'top', 'right', 'bottom', 'left' ].map( ( s ) => `${ cs.getPropertyValue( `border-${ s }-width` ) } ${ cs.getPropertyValue( `border-${ s }-style` ) } ${ cs.getPropertyValue( `border-${ s }-color` ) }` );
		elements.push( [
			sig( el ),
			`${ r2( r.left + scrollX ) },${ r2( r.top + scrollY ) },${ r2( r.width ) },${ r2( r.height ) }`,
			`bg ${ cs.backgroundColor }${ cs.backgroundImage !== 'none' ? ` ${ cs.backgroundImage.slice( 0, 240 ) }` : '' }`,
			`border ${ new Set( sides ).size === 1 ? sides[ 0 ] : sides.join( ' / ' ) }`,
			`outline ${ cs.outlineStyle } ${ cs.outlineWidth } ${ cs.outlineColor } ${ cs.outlineOffset }`,
			`shadow ${ cs.boxShadow }`,
			`color ${ cs.color }`,
			`font ${ cs.fontFamily.split( ',' )[ 0 ].trim() } ${ cs.fontWeight } ${ cs.fontStyle } ${ cs.fontSize }/${ cs.lineHeight }`,
			`opacity ${ cs.opacity } ${ cs.visibility }`,
			// Inside an icon: SVG shapes paint with fill and stroke; an image or video paints its source.
			...( el instanceof SVGElement ? [ `svg fill ${ cs.fill } stroke ${ cs.stroke } ${ cs.strokeWidth }` ] : [] ),
			...( el.currentSrc || el.src ? [ `src ${ ( () => {
				try {
					return new URL( el.currentSrc || el.src ).pathname;
				} catch {
					return el.currentSrc || el.src;
				}
			} )() }` ] : [] ),
			...( cs.backgroundImage !== 'none' ? [ `bgpos ${ cs.backgroundPosition } ${ cs.backgroundSize } ${ cs.backgroundRepeat }` ] : [] ),
		].join( '|' ) );
		elementPaths.push( pathOf( el ) );
		// ::before and ::after paint content of their own (icons, rules, badges).
		for ( const pe of [ '::before', '::after' ] ) {
			const ps = getComputedStyle( el, pe );
			if ( ps.content && ! [ 'none', 'normal' ].includes( ps.content ) && ps.display !== 'none' ) {
				elements.push( [ `${ sig( el ) }${ pe }`, `content ${ ps.content.slice( 0, 80 ) }`, `size ${ ps.width } ${ ps.height }`, `bg ${ ps.backgroundColor }${ ps.backgroundImage !== 'none' ? ` ${ ps.backgroundImage.slice( 0, 160 ) }` : '' }`, `border ${ ps.borderTopWidth } ${ ps.borderTopStyle } ${ ps.borderTopColor }`, `color ${ ps.color }`, `font ${ ps.fontSize } ${ ps.fontWeight }`, `opacity ${ ps.opacity }`, `transform ${ ps.transform }` ].join( '|' ) );
				elementPaths.push( `${ pathOf( el ) }${ pe }` );
			}
		}
		if ( el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && scroll.length < 150 ) {
			scroll.push( `${ sig( el ) }|${ cs.overflowX }|${ el.scrollWidth }x${ el.clientWidth }` );
		}
		const own = [ ...el.childNodes ].filter( ( n ) => n.nodeType === 3 && n.textContent.trim() );
		if ( own.length && cs.visibility === 'visible' ) {
			const range = document.createRange();
			range.selectNodeContents( own[ 0 ] );
			const tr = range.getClientRects()[ 0 ] || r;
			texts.push( { el, cs, text: text( own.map( ( n ) => n.textContent ).join( ' ' ) ).slice( 0, 60 ), x: tr.left + Math.min( tr.width, 4 ) / 2 + scrollX, y: tr.top + tr.height / 2 + scrollY } );
		}
	}

	// Each text run's painted background: the elements under its first glyph in paint order
	// (document.elementsFromPoint, so positioned layers count, not only ancestors), composited
	// down to the first opaque fill; a background image on the way makes it "image". Then the WCAG
	// contrast ratio of the text color over that background.
	// Any CSS color (rgb, hex, oklch(), color(display-p3 ...), system colors) to sRGB through a
	// 1x1 canvas, so the ratio doesn't depend on the syntax a stylesheet used.
	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = 1;
	const c2d = canvas.getContext( '2d', { willReadFrequently: true } );
	const parse = ( c ) => {
		if ( ! c || c === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test( c ) ) {
			return [ 0, 0, 0, 0 ];
		}
		c2d.clearRect( 0, 0, 1, 1 );
		c2d.fillStyle = 'rgba(0, 0, 0, 0)';
		c2d.fillStyle = c;
		c2d.fillRect( 0, 0, 1, 1 );
		const d = c2d.getImageData( 0, 0, 1, 1 ).data;
		return d[ 3 ] ? [ d[ 0 ], d[ 1 ], d[ 2 ], d[ 3 ] / 255 ] : [ 0, 0, 0, 0 ];
	};
	// Colors of a gradient's stops, in any syntax.
	const stops = ( img ) => [ ...img.matchAll( /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*(?:\([^()]*\)[^()]*)*\)|#[0-9a-f]{3,8}\b/gi ) ].map( ( m ) => m[ 0 ] );
	const over = ( top, bottom ) => {
		const a = top[ 3 ] + bottom[ 3 ] * ( 1 - top[ 3 ] );
		return a ? [ 0, 1, 2 ].map( ( i ) => ( top[ i ] * top[ 3 ] + bottom[ i ] * bottom[ 3 ] * ( 1 - top[ 3 ] ) ) / a ).concat( a ) : [ 0, 0, 0, 0 ];
	};
	const lum = ( c ) => {
		const [ r, g, b ] = c.slice( 0, 3 ).map( ( v ) => ( v / 255 <= 0.03928 ? v / 255 / 12.92 : ( ( v / 255 + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const ratio = ( a, b ) => {
		const [ x, y ] = [ lum( a ), lum( b ) ].sort( ( p, q ) => q - p );
		return ( x + 0.05 ) / ( y + 0.05 );
	};
	// The backgrounds painted under a point, top first, composited down to the first opaque fill.
	// A gradient layer is evaluated at each of its stops (one candidate background per stop); an
	// url() image makes the background unknown ("image").
	const backdrops = ( stack ) => {
		const layers = [];
		for ( const e of stack ) {
			const s = getComputedStyle( e );
			if ( /url\(/.test( s.backgroundImage ) ) {
				return null;
			}
			const g = s.backgroundImage !== 'none' ? stops( s.backgroundImage ).map( parse ) : [];
			const c = parse( s.backgroundColor );
			layers.push( { fill: c, stops: g } );
			if ( c[ 3 ] >= 1 || g.some( ( x ) => x[ 3 ] >= 1 ) ) {
				break;
			}
		}
		let colors = [ [ 255, 255, 255, 1 ] ];
		for ( let i = layers.length - 1; i >= 0; i-- ) {
			colors = colors.map( ( c ) => ( layers[ i ].fill[ 3 ] > 0 ? over( layers[ i ].fill, c ) : c ) );
			if ( layers[ i ].stops.length ) {
				colors = colors.flatMap( ( c ) => layers[ i ].stops.map( ( st ) => over( st, c ) ) );
			}
		}
		return colors;
	};
	// Opacity on the element or any ancestor fades its text toward what is behind it.
	const fade = ( el ) => {
		let o = 1;
		for ( let p = el; p; p = p.parentElement ) {
			o *= Number( getComputedStyle( p ).opacity );
		}
		return o;
	};
	// The hover pass measures hovered text with the same arithmetic.
	window.__crPaint = { sig, pathOf, parse, backdrops, over, ratio, fade };
	const sx = scrollX;
	const sy = scrollY;
	const step = innerHeight;
	const textStyles = new Array( texts.length );
	for ( let top = 0; top < document.documentElement.scrollHeight; top += step ) {
		window.scrollTo( 0, top );
		const y0 = scrollY;
		texts.forEach( ( t, i ) => {
			if ( textStyles[ i ] || t.y < y0 || t.y >= y0 + step ) {
				return;
			}
			const stack = document.elementsFromPoint( t.x - scrollX, t.y - y0 );
			const at = stack.findIndex( ( e ) => e === t.el || t.el.contains( e ) );
			const under = at > -1 ? stack.slice( stack.indexOf( t.el ) > -1 ? stack.indexOf( t.el ) : at ) : ( () => {
				const chain = [];
				for ( let p = t.el; p; p = p.parentElement ) {
					chain.push( p );
				}
				return chain;
			} )();
			const bgs = backdrops( under );
			const fg = parse( t.cs.color );
			fg[ 3 ] *= fade( t.el );
			// The lowest ratio across the candidate backgrounds (a gradient's worst stop).
			const worst = bgs ? bgs.map( ( bg ) => [ bg, ratio( over( fg, bg ), bg ) ] ).sort( ( p, q ) => p[ 1 ] - q[ 1 ] )[ 0 ] : null;
			textStyles[ i ] = `${ sig( t.el ) }|${ t.text }|${ t.cs.color }|bg ${ worst ? `rgb(${ worst[ 0 ].slice( 0, 3 ).map( Math.round ).join( ', ' ) })${ bgs.length > 1 ? ' worst of gradient' : '' }` : 'image' }|contrast ${ worst ? worst[ 1 ].toFixed( 2 ) : 'n/a' }|${ t.cs.fontSize } ${ t.cs.fontWeight } ${ t.cs.fontStyle }|${ t.cs.fontFamily.split( ',' )[ 0 ].trim() }|${ t.cs.textDecorationLine }|${ t.cs.opacity }`;
		} );
	}
	window.scrollTo( sx, sy );
	texts.forEach( ( t, i ) => {
		if ( ! textStyles[ i ] ) {
			textStyles[ i ] = `${ sig( t.el ) }|${ t.text }|${ t.cs.color }|bg unknown|contrast n/a|${ t.cs.fontSize } ${ t.cs.fontWeight } ${ t.cs.fontStyle }|${ t.cs.fontFamily.split( ',' )[ 0 ].trim() }|${ t.cs.textDecorationLine }|${ t.cs.opacity }`;
		}
	} );

	// Microformats with their values and owning entry, in document order.
	const isRoot = ( el ) => [ ...el.classList ].some( ( c ) => /^h-[a-z0-9-]+$/.test( c ) );
	const roots = [ ...document.querySelectorAll( '[class]' ) ].filter( isRoot );
	const microformats = [];
	for ( const el of document.querySelectorAll( '[class]' ) ) {
		const types = [ ...el.classList ].filter( ( c ) => /^h-[a-z0-9-]+$/.test( c ) );
		let owner = null;
		for ( let p = el.parentElement; p && ! owner; p = p.parentElement ) {
			owner = p.classList && isRoot( p ) ? p : null;
		}
		const ownerId = owner ? `${ roots.indexOf( owner ) }:${ [ ...owner.classList ].filter( ( c ) => /^h-/.test( c ) ).join( ' ' ) }` : 'top';
		for ( const c of el.classList ) {
			let value = null;
			if ( /^u-/.test( c ) ) {
				value = el.getAttribute( 'href' ) || el.getAttribute( 'src' ) || el.getAttribute( 'value' ) || el.getAttribute( 'content' ) || text( el.textContent );
			} else if ( /^dt-/.test( c ) ) {
				value = el.getAttribute( 'datetime' ) || el.getAttribute( 'value' ) || text( el.textContent );
			} else if ( /^p-/.test( c ) ) {
				value = el.getAttribute( 'value' ) || el.getAttribute( 'alt' ) || el.getAttribute( 'title' ) || text( el.textContent ).slice( 0, 80 );
			} else if ( /^e-/.test( c ) ) {
				value = `${ text( el.textContent ).length } chars ${ text( el.textContent ).slice( 0, 40 ) }`;
			}
			if ( value !== null && microformats.length < 600 ) {
				microformats.push( `${ ownerId }|${ c }|${ value }` );
			}
		}
		if ( types.length && microformats.length < 600 ) {
			microformats.push( `${ roots.indexOf( el ) }:${ types.join( ' ' ) }|root|in ${ ownerId }` );
		}
	}
	const fontFaces = [ ...new Set( [ ...document.fonts ].map( ( f ) => `${ f.family }|${ f.weight }|${ f.style }|${ f.display }|${ f.status }` ) ) ].sort();
	const textPaths = texts.map( ( t ) => pathOf( t.el ) );
	return { styles, outline, elements, elementPaths, textStyles, textPaths, scroll, microformats, fontFaces, title: document.title, adminBar: !! document.getElementById( 'wpadminbar' ), height: document.documentElement.scrollHeight };
}

// The theme the stored preference produced, measured, never forced.
function themeState( scheme ) {
	const lum = ( c ) => {
		const m = c.match( /[\d.]+/g )?.map( Number ) || [ 255, 255, 255, 0 ];
		const [ r, g, b ] = m.slice( 0, 3 ).map( ( v ) => ( v / 255 <= 0.03928 ? v / 255 / 12.92 : ( ( v / 255 + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const opaque = ( c ) => c && ! /rgba\(.*,\s*0\)$/.test( c ) && c !== 'transparent';
	const bg = [ document.body, document.documentElement ].map( ( e ) => getComputedStyle( e ).backgroundColor ).find( opaque ) || 'rgb(255, 255, 255)';
	const luminance = Number( lum( bg ).toFixed( 3 ) );
	const dataTheme = document.documentElement.getAttribute( 'data-theme' );
	const pressed = document.querySelector( '[data-theme-set][aria-pressed="true"]' )?.getAttribute( 'data-theme-set' ) || null;
	const wantDark = scheme !== 'light';
	const problems = [];
	if ( wantDark ? luminance > 0.2 : luminance < 0.5 ) {
		problems.push( `background luminance ${ luminance } for ${ scheme }` );
	}
	const wantAttr = { light: 'light', dark: 'dark', 'system-dark': 'system' }[ scheme ];
	if ( dataTheme !== null && dataTheme !== wantAttr ) {
		problems.push( `data-theme ${ dataTheme }, stored preference ${ wantAttr }` );
	}
	if ( pressed !== null && pressed !== wantAttr ) {
		problems.push( `toggle shows ${ pressed }, stored preference ${ wantAttr }` );
	}
	return { dataTheme, pressed, background: bg, luminance, ok: ! problems.length, problems };
}

function inlineBytes() {
	const enc = new TextEncoder();
	let css = 0;
	let js = 0;
	for ( const s of document.querySelectorAll( 'style' ) ) {
		css += enc.encode( s.textContent ).length;
	}
	for ( const s of document.querySelectorAll( 'script:not([src])' ) ) {
		if ( ! /json|importmap/.test( s.type ) ) {
			js += enc.encode( s.textContent ).length;
		}
	}
	return { inlineCss: css, inlineJs: js };
}

// Which fonts painted a few key elements (CSS.getPlatformFontsForNode). Advisory: the gate checks
// how each font arrived, not which glyphs a given load happened to paint.
async function paintedFonts( page ) {
	const marks = await page.evaluate( () => {
		const out = [];
		const seen = new Set();
		for ( const sel of [ 'h1', 'h2', 'h3', '.wp-block-site-title a', 'nav a', 'main p', 'main a', 'button', 'footer p', 'li' ] ) {
			const el = [ ...document.querySelectorAll( sel ) ].find( ( e ) => ! seen.has( e ) && e.checkVisibility?.() && [ ...e.childNodes ].some( ( n ) => n.nodeType === 3 && n.textContent.trim() ) );
			if ( el ) {
				seen.add( el );
				el.setAttribute( 'data-cr-font', String( out.length ) );
				out.push( { sel, declared: getComputedStyle( el ).fontFamily.split( ',' )[ 0 ].trim().replace( /^["']|["']$/g, '' ) } );
			}
		}
		return out;
	} );
	const cdp = await page.context().newCDPSession( page );
	await cdp.send( 'DOM.enable' );
	await cdp.send( 'CSS.enable' );
	const { root } = await cdp.send( 'DOM.getDocument', { depth: 0 } );
	const { nodeIds } = await cdp.send( 'DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-cr-font]' } );
	for ( const nodeId of nodeIds ) {
		const { attributes } = await cdp.send( 'DOM.getAttributes', { nodeId } );
		const m = marks[ Number( attributes[ attributes.indexOf( 'data-cr-font' ) + 1 ] ) ];
		const { fonts } = await cdp.send( 'CSS.getPlatformFontsForNode', { nodeId } );
		m.painted = fonts.map( ( f ) => f.familyName );
	}
	await cdp.detach();
	await page.evaluate( () => document.querySelectorAll( '[data-cr-font]' ).forEach( ( e ) => e.removeAttribute( 'data-cr-font' ) ) );
	return marks;
}

// Every keyboard focus stop, from the top until focus returns to a node already visited (node
// identity: each stop is kept and stamped data-cr-stop, so two links with the same tag, class and
// label are two stops), leaves the page twice, or FOCUS_MAX stops. Reaching FOCUS_MAX is recorded
// and fails the diff. Per stop: the element and what draws its focus (outline, shadow, background,
// color), plus the outline's contrast against what is painted behind it.
async function focusPass( page ) {
	await page.evaluate( () => {
		window.scrollTo( 0, 0 );
		document.activeElement?.blur?.();
		window.__crStops = [];
	} );
	const out = [];
	let capped = true;
	for ( let i = 0; i < FOCUS_MAX; i++ ) {
		await page.keyboard.press( 'Tab' );
		const info = await page.evaluate( () => {
			const el = document.activeElement;
			if ( ! el || el === document.body ) {
				return null;
			}
			if ( window.__crStops.includes( el ) ) {
				return { again: true };
			}
			window.__crStops.push( el );
			el.setAttribute( 'data-cr-stop', String( window.__crStops.length - 1 ) );
			const cs = getComputedStyle( el );
			const parse = ( c ) => ( c.match( /[\d.]+/g ) || [ 0, 0, 0, 0 ] ).map( Number ).concat( 1 ).slice( 0, 4 );
			let bg = [ 255, 255, 255 ];
			for ( let p = el.parentElement; p; p = p.parentElement ) {
				const s = getComputedStyle( p );
				const c = parse( s.backgroundColor );
				if ( s.backgroundImage !== 'none' ) {
					bg = null;
					break;
				}
				if ( c[ 3 ] >= 1 ) {
					bg = c.slice( 0, 3 );
					break;
				}
			}
			const lum = ( c ) => {
				const [ r, g, b ] = c.map( ( v ) => ( v / 255 <= 0.03928 ? v / 255 / 12.92 : ( ( v / 255 + 0.055 ) / 1.055 ) ** 2.4 ) );
				return 0.2126 * r + 0.7152 * g + 0.0722 * b;
			};
			const oc = parse( cs.outlineColor ).slice( 0, 3 );
			const [ x, y ] = bg ? [ lum( oc ), lum( bg ) ].sort( ( p, q ) => q - p ) : [ 0, 0 ];
			return {
				id: el.tagName.toLowerCase() + ( el.id ? `#${ el.id }` : '' ) + [ ...el.classList ].slice( 0, 2 ).map( ( c ) => `.${ c }` ).join( '' ) + ` "${ ( el.getAttribute( 'aria-label' ) || el.textContent || '' ).replace( /\s+/g, ' ' ).trim().slice( 0, 40 ) }"`,
				draw: `visible ${ el.matches( ':focus-visible' ) }|outline ${ cs.outlineStyle } ${ cs.outlineWidth } ${ cs.outlineColor } ${ cs.outlineOffset }|outline contrast ${ bg && cs.outlineStyle !== 'none' ? ( ( x + 0.05 ) / ( y + 0.05 ) ).toFixed( 2 ) : 'n/a' }|shadow ${ cs.boxShadow }|bg ${ cs.backgroundColor }|color ${ cs.color }|border ${ cs.borderTopColor }`,
			};
		} );
		if ( ! info ) {
			if ( out[ out.length - 1 ] === '(no focus)' ) {
				capped = false;
				break;
			}
			out.push( '(no focus)' );
			continue;
		}
		if ( info.again ) {
			capped = false;
			break;
		}
		out.push( `${ info.id }|${ info.draw }` );
	}
	await page.evaluate( () => document.activeElement?.blur?.() );
	return { stops: out, capped };
}

// Hover state: every element a same-origin :hover rule can style (the compound that carries
// :hover) plus every focus stop, outside the WordPress admin bar. Chromium's CSS.forcePseudoState
// turns :hover on for one node at a time, so no pointer event fires and no script (the admin bar's
// hover intent, a menu's timer) makes the result depend on timing. Per target, each node in its
// subtree whose paint changed under hover, with the contrast of its text over what is painted
// behind it. Transitions and animations are off during the pass, so values are end states.
async function hoverPass( page ) {
	const found = await page.evaluate( ( max ) => {
		const split = ( s, sep ) => {
			const parts = [];
			let depth = 0;
			let cur = '';
			for ( const ch of s ) {
				depth += '([{'.includes( ch ) ? 1 : ')]}'.includes( ch ) ? -1 : 0;
				if ( depth === 0 && sep.includes( ch ) ) {
					parts.push( cur );
					cur = '';
				} else {
					cur += ch;
				}
			}
			parts.push( cur );
			return parts;
		};
		const bases = new Set();
		const walk = ( rules ) => {
			for ( const r of rules ) {
				if ( r.selectorText && r.selectorText.includes( ':hover' ) ) {
					for ( const sel of split( r.selectorText, ',' ) ) {
						const at = sel.indexOf( ':hover' );
						if ( at < 0 ) {
							continue;
						}
						let end = at;
						let depth = 0;
						for ( ; end < sel.length; end++ ) {
							const ch = sel[ end ];
							depth += '([{'.includes( ch ) ? 1 : ')]}'.includes( ch ) ? -1 : 0;
							if ( depth === 0 && ' >+~'.includes( ch ) ) {
								break;
							}
						}
						const b = sel.slice( 0, end ).replace( /:hover/g, '' ).trim();
						bases.add( ! b || /[\s>+~]$/.test( b ) ? `${ b }*` : b );
					}
				}
				try {
					if ( r.cssRules ) {
						walk( r.cssRules );
					}
				} catch {}
			}
		};
		for ( const sheet of document.styleSheets ) {
			try {
				walk( sheet.cssRules );
			} catch {}
		}
		const targets = new Set( document.querySelectorAll( '[data-cr-stop]' ) );
		for ( const b of bases ) {
			try {
				document.querySelectorAll( b ).forEach( ( e ) => targets.add( e ) );
			} catch {}
		}
		const list = [ ...document.querySelectorAll( 'body *' ) ].filter( ( e ) => targets.has( e ) && ! e.closest( '#wpadminbar' ) && e.getClientRects().length && ( ! e.checkVisibility || e.checkVisibility() ) );
		list.slice( 0, max ).forEach( ( e, i ) => e.setAttribute( 'data-cr-hover', String( i ) ) );
		const style = document.createElement( 'style' );
		style.id = 'cr-hover-freeze';
		style.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
		document.head.append( style );
		return { count: Math.min( list.length, max ), capped: list.length > max };
	}, HOVER_MAX );
	const lines = [];
	const paths = [];
	if ( found.count ) {
		const cdp = await page.context().newCDPSession( page );
		await cdp.send( 'DOM.enable' );
		await cdp.send( 'CSS.enable' );
		const { root } = await cdp.send( 'DOM.getDocument', { depth: 0 } );
		const { nodeIds } = await cdp.send( 'DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-cr-hover]' } );
		const byIndex = [];
		for ( const nodeId of nodeIds ) {
			const { attributes } = await cdp.send( 'DOM.getAttributes', { nodeId } );
			byIndex[ Number( attributes[ attributes.indexOf( 'data-cr-hover' ) + 1 ] ) ] = nodeId;
		}
		const snap = ( { i, measure } ) => {
			const t = document.querySelector( `[data-cr-hover="${ i }"]` );
			const P = window.__crPaint;
			const r2 = ( n ) => Math.round( n * 100 ) / 100;
			const paint = ( el ) => {
				const cs = getComputedStyle( el );
				const r = el.getBoundingClientRect();
				return [ `size ${ r2( r.width ) }x${ r2( r.height ) }`, `bg ${ cs.backgroundColor }${ cs.backgroundImage !== 'none' ? ` ${ cs.backgroundImage.slice( 0, 160 ) }` : '' }`, `color ${ cs.color }`, `border ${ cs.borderTopWidth } ${ cs.borderTopStyle } ${ cs.borderTopColor } / ${ cs.borderRightColor } / ${ cs.borderBottomColor } / ${ cs.borderLeftColor }`, `outline ${ cs.outlineStyle } ${ cs.outlineWidth } ${ cs.outlineColor }`, `shadow ${ cs.boxShadow }`, `decoration ${ cs.textDecorationLine } ${ cs.textDecorationColor } ${ cs.textDecorationThickness }`, `opacity ${ cs.opacity } ${ cs.visibility }`, `transform ${ cs.transform }`, `filter ${ cs.filter }`, ...( el instanceof SVGElement ? [ `svg fill ${ cs.fill } stroke ${ cs.stroke }` ] : [] ) ].join( '|' );
			};
			const nodes = [ t, ...t.querySelectorAll( '*' ) ].slice( 0, 200 );
			if ( ! measure ) {
				t.scrollIntoView( { block: 'center', inline: 'nearest' } );
				window.__crBefore = nodes.map( paint );
				return null;
			}
			const label = `${ P.sig( t ) } "${ ( t.getAttribute( 'aria-label' ) || t.textContent || '' ).replace( /\s+/g, ' ' ).trim().slice( 0, 40 ) }"`;
			// Each line's identity: the hover target's DOM path and the changed node's, since a node can
			// sit under more than one target.
			const out = [];
			const paths = [];
			nodes.forEach( ( el, k ) => {
				const now = paint( el );
				if ( now === window.__crBefore[ k ] ) {
					return;
				}
				let contrast = 'no text';
				const own = [ ...el.childNodes ].filter( ( n ) => n.nodeType === 3 && n.textContent.trim() );
				if ( own.length ) {
					const range = document.createRange();
					range.selectNodeContents( own[ 0 ] );
					const tr = range.getClientRects()[ 0 ];
					const x = tr ? tr.left + Math.min( tr.width, 4 ) / 2 : -1;
					const y = tr ? tr.top + tr.height / 2 : -1;
					if ( x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ) {
						contrast = 'contrast offscreen';
					} else {
						const stack = document.elementsFromPoint( x, y );
						const at = stack.findIndex( ( e ) => e === el || el.contains( e ) );
						const chain = [];
						for ( let p = el; p; p = p.parentElement ) {
							chain.push( p );
						}
						const under = at > -1 ? stack.slice( stack.indexOf( el ) > -1 ? stack.indexOf( el ) : at ) : chain;
						const bgs = P.backdrops( under );
						const fg = P.parse( getComputedStyle( el ).color );
						fg[ 3 ] *= P.fade( el );
						const worst = bgs ? bgs.map( ( bg ) => [ bg, P.ratio( P.over( fg, bg ), bg ) ] ).sort( ( p, q ) => p[ 1 ] - q[ 1 ] )[ 0 ] : null;
						contrast = worst ? `bg rgb(${ worst[ 0 ].slice( 0, 3 ).map( Math.round ).join( ', ' ) })|contrast ${ worst[ 1 ].toFixed( 2 ) }` : 'bg image|contrast n/a';
					}
				}
				out.push( `${ label } > ${ k ? P.sig( el ) : '(self)' }|${ now }|${ contrast }` );
				paths.push( `${ P.pathOf( t ) } > ${ P.pathOf( el ) }` );
			} );
			return out.length ? { out, paths } : { out: [ `${ label }|no hover change` ], paths: [ P.pathOf( t ) ] };
		};
		for ( let i = 0; i < found.count; i++ ) {
			if ( byIndex[ i ] === undefined ) {
				continue;
			}
			await page.evaluate( snap, { i, measure: false } );
			await cdp.send( 'CSS.forcePseudoState', { nodeId: byIndex[ i ], forcedPseudoClasses: [ 'hover' ] } );
			const got = await page.evaluate( snap, { i, measure: true } );
			lines.push( ...got.out );
			paths.push( ...got.paths );
			await cdp.send( 'CSS.forcePseudoState', { nodeId: byIndex[ i ], forcedPseudoClasses: [] } );
		}
		await cdp.detach();
	}
	await page.evaluate( () => {
		document.getElementById( 'cr-hover-freeze' )?.remove();
		window.scrollTo( 0, 0 );
	} );
	return { lines, paths, capped: found.capped };
}

// ---------------------------------------------------------------- one capture

class BusyError extends Error {}

async function shoot( browser, base, route, view, scheme, auth, state, inject, fontCache ) {
	const ctx = await newContext( browser, { base, view, scheme, auth, state, fontCache } );
	const page = await ctx.newPage();
	// The pointer starts at (0,0), over the admin bar's first menu, and the menu opened during load
	// in some logged-in captures and not others. Parked off-page here and again once the page has
	// loaded (below).
	await page.mouse.move( -1, -1 );
	const errors = [];
	const files = { css: 0, js: 0, font: 0, cssFiles: 0, jsFiles: 0, fontFiles: 0 };
	const fontsFetched = new Set();
	const pending = [];
	let busy = 0;
	page.on( 'response', ( res ) => {
		busy += res.status() === 503 ? 1 : 0;
	} );
	page.on( 'console', ( m ) => m.type() === 'error' && errors.push( m.text() ) );
	page.on( 'pageerror', ( e ) => errors.push( `pageerror: ${ e.message }` ) );
	page.on( 'requestfinished', ( req ) => {
		const t = { stylesheet: 'css', script: 'js', font: 'font' }[ req.resourceType() ];
		if ( t === 'font' ) {
			fontsFetched.add( req.url() );
		}
		if ( t ) {
			pending.push( req.sizes().then( ( s ) => {
				files[ t ] += s.responseBodySize;
				files[ `${ t }Files` ]++;
			} ).catch( () => {
				files[ `${ t }Files` ]++;
			} ) );
		}
	} );
	page.on( 'requestfailed', ( req ) => req.resourceType() === 'font' && fontsFetched.add( req.url() ) );
	try {
		const response = await page.goto( base + route.path, { waitUntil: 'load', timeout: 90000 } );
		await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
		if ( busy ) {
			throw new BusyError( `${ busy } responses were 503` );
		}
		// A mouse move inside the loaded document: if it saw the pointer over a menu, this is the
		// mouseout, and the admin bar's hover intent closes the menu after its 180 ms timeout. A
		// menu the page opens by itself stays open.
		await page.mouse.move( -1, -1 );
		await page.waitForTimeout( 400 );
		const lab = await page.evaluate( () => ( { lcp: window.__crLab?.lcp ?? null, cls: Number( ( window.__crLab?.cls || 0 ).toFixed( 4 ) ) } ) );
		await Promise.all( pending );
		const bytes = { ...files, ...( await page.evaluate( inlineBytes ) ) };
		const theme = await page.evaluate( themeState, scheme );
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
			const waiting = [ ...document.images ].filter( ( i ) => ! i.complete ).map( ( i ) => new Promise( ( ok ) => {
				i.addEventListener( 'load', ok, { once: true } );
				i.addEventListener( 'error', ok, { once: true } );
			} ) );
			await Promise.race( [ Promise.all( waiting ), new Promise( ( ok ) => setTimeout( ok, 8000 ) ) ] );
			// Every declared face loads (or errors) before its status is read. Otherwise a face the
			// page needs only while another font is still arriving, such as the 404's local()
			// "Barlow Fallback", reads "loaded" or "unloaded" depending on timing. Extra faces paint
			// nothing a family doesn't ask for.
			await Promise.all( [ ...document.fonts ].map( ( f ) => f.load().catch( () => {} ) ) );
			await document.fonts.ready;
		} );
		// The PNG feeds the advisory pixel report: the last of up to 6 screenshots, once two match.
		const watch = route.name === 'kind-watch' ? { before: await page.evaluate( inspectWatchRow, WATCH_ROW ) } : null;
		let png = null;
		let stable = false;
		for ( let i = 0; i < 6 && ! stable; i++ ) {
			const next = await page.screenshot( { fullPage: true, animations: 'disabled', caret: 'hide' } );
			stable = !! png && png.equals( next );
			png = next;
		}
		if ( watch ) watch.after = await page.evaluate( inspectWatchRow, WATCH_ROW );
		const data = await page.evaluate( collect, { selectors: SELECTORS, props: PROPS, per: PER_SELECTOR } );
		// Forced colors (Windows High Contrast): the text inventory again under forced-colors: active,
		// once per route and view, on the light logged-out capture.
		let forced = null;
		let forcedPaths = null;
		if ( scheme === 'light' && auth === 'out' ) {
			await page.emulateMedia( { forcedColors: 'active' } );
			( { textStyles: forced, textPaths: forcedPaths } = await page.evaluate( collect, { selectors: {}, props: [], per: 0 } ) );
			await page.emulateMedia( { forcedColors: 'none' } );
		}
		const painted = await paintedFonts( page );
		const names = await page.locator( 'body' ).ariaSnapshot( { timeout: 30000 } ).catch( ( e ) => `ariaSnapshot failed: ${ e.message }` );
		const focusRun = await focusPass( page );
		const hoverRun = await hoverPass( page );
		await page.mouse.move( -1, -1 );
		const faceErrors = data.fontFaces.filter( ( f ) => f.endsWith( '|error' ) );
		const fonts = [ ...fontsFetched ].sort().map( ( u ) => {
			const f = fontCache.get( u );
			const status = f ? f.status : 'failed';
			return { url: u, status, ms: f?.ms ?? null, ok: !! f && f.status < 400 && f.ms <= FONT_SLOW_MS };
		} );
		let watchPng = null;
		if ( watch ) {
			const row = page.locator( WATCH_ROW );
			if ( await row.count() === 1 && await row.isVisible() ) {
				watchPng = await row.screenshot( { animations: 'disabled', caret: 'hide', timeout: 5000 } ).catch( ( error ) => {
					watch.rowScreenshotError = error.message;
					return null;
				} );
			}
			watch.final = await page.evaluate( inspectWatchRow, WATCH_ROW );
		}
		return {
			watch,
			watchPng,
			png,
			meta: { route: route.name, path: route.path, view, scheme, auth, cpu: os.cpus()[ 0 ]?.model ?? null, status: response?.status() ?? null, stable, lab, bytes, errors, names, theme, painted, focus: focusRun.stops, focusCapped: focusRun.capped, hover: hoverRun.lines, hoverPaths: hoverRun.paths, hoverCapped: hoverRun.capped, declaredFaces: [ ...ctx.crFaces ].sort(), forced, forcedPaths, fonts, faceErrors, origins: [ ...ctx.crOrigins ].sort(), ...data },
		};
	} finally {
		await ctx.close();
	}
}

// ---------------------------------------------------------------- per route and per build

async function capturePage( base, route, inject ) {
	const page = await fetchText( base + route.path );
	const out = { status: page.status, head: ( page.text.match( /<head[\s>][\s\S]*?<\/head>/i ) || [ '' ] )[ 0 ] };
	if ( route.single ) {
		const feed = await fetchText( `${ base }${ route.path }${ route.path.includes( '?' ) ? '&' : '?' }feed=rss2&withoutcomments=1` );
		out.feedStatus = feed.status;
		out.feed = feed.text.replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' );
	}
	return inject?.page ? inject.page( out, route ) : out;
}

// The private check-in on each surface: the response succeeds, the post itself is there (its own
// heading on the single, a link to it on the stream, its own item in the feed), and no private
// string appears in the raw or entity-decoded response, nor in the rendered DOM, its visible text
// or any attribute: scanned at network idle and again on every DOM mutation for 5 seconds.
async function privacyCheck( browser, base, spec, state ) {
	const strings = Object.entries( spec.strings );
	const results = [];
	const leaksIn = ( texts ) => strings.filter( ( [ , s ] ) => texts.some( ( t ) => String( t ).includes( s ) ) ).map( ( [ k ] ) => k );
	const html = async ( where, url, kind, storage ) => {
		const raw = await fetchText( base + url );
		const ctx = await browser.newContext( storage ? { storageState: storage } : {} );
		await blockThirdParty( ctx, base );
		await ctx.addInitScript( ( list ) => {
			window.__crLeaks = new Set();
			window.__crScan = () => {
				if ( ! document.documentElement ) {
					return;
				}
				const hay = [ document.documentElement.outerHTML, document.body?.innerText || '', [ ...document.querySelectorAll( '*' ) ].flatMap( ( e ) => [ ...e.attributes ].map( ( a ) => a.value ) ).join( '\n' ) ];
				for ( const [ k, s ] of list ) {
					if ( hay.some( ( h ) => h.includes( s ) ) ) {
						window.__crLeaks.add( k );
					}
				}
			};
			new MutationObserver( () => window.__crScan() ).observe( document, { subtree: true, childList: true, attributes: true, characterData: true } );
		}, strings );
		try {
			const page = await ctx.newPage();
			let res = await page.goto( base + url, { waitUntil: 'load' } );
			for ( let i = 1; res?.status() === 503 && i < BUSY_TRIES; i++ ) {
				await pause( 2000 * i );
				res = await page.goto( base + url, { waitUntil: 'load' } );
			}
			await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
			await page.evaluate( () => window.__crScan() );
			await page.waitForTimeout( PRIVACY_WATCH_MS );
			const dom = await page.evaluate( ( { title, single, kind: k } ) => {
				window.__crScan();
				const t = ( s ) => ( s || '' ).replace( /\s+/g, ' ' ).trim();
				const present = k === 'single'
					? [ ...document.querySelectorAll( 'h1' ) ].some( ( h ) => t( h.textContent ) === title )
					: [ ...document.querySelectorAll( 'a[href]' ) ].some( ( a ) => {
						try {
							return new URL( a.href ).pathname === single && t( ( a.closest( 'article, li, .wp-block-post' ) || a ).textContent ).includes( title );
						} catch {
							return false;
						}
					} );
				return { present, leaks: [ ...window.__crLeaks ] };
			}, { title: spec.title, single: spec.single, kind } );
			const status = res?.status() ?? null;
			results.push( { where, status, present: status === 200 && dom.present, leaks: [ ...new Set( [ ...leaksIn( [ raw.text, decodeEntities( raw.text ) ] ), ...dom.leaks ] ) ] } );
		} finally {
			await ctx.close();
		}
	};
	await html( `out ${ spec.single }`, spec.single, 'single' );
	await html( `out ${ spec.stream }`, spec.stream, 'stream' );
	const feed = await fetchText( base + spec.feed );
	const item = feedItems( feed.text ).find( ( i ) => {
		try {
			return new URL( i.fields.link, base ).pathname === spec.single;
		} catch {
			return false;
		}
	} );
	results.push( { where: `out ${ spec.feed }`, status: feed.status, present: feed.status === 200 && item?.fields.title === spec.title, leaks: leaksIn( [ feed.text, decodeEntities( feed.text ), ...feedItems( feed.text ).flatMap( ( i ) => Object.values( i.fields ) ) ] ) } );
	if ( state ) {
		await html( `in ${ spec.single }`, spec.single, 'single', state );
	}
	return { ok: results.every( ( r ) => r.status === 200 && r.present && ! r.leaks.length ), results };
}

// opts: base, dir, build, routes (the whole inventory), only (route names to shoot this run;
// default all), views, schemes, auths, themeDir, privacySpec, fresh, inject (self-test hook), log.
export async function capture( opts ) {
	const { base, dir, build, routes, views = Object.keys( VIEWS ), schemes = SCHEMES, auths = AUTHS, themeDir = null, privacySpec, fresh = false, inject = null, log = console.log } = opts;
	const only = opts.only ? routes.filter( ( r ) => opts.only.includes( r.name ) ) : routes;
	const root = path.join( dir, build );
	assertDisk( dir );
	const release = acquireLock( base );
	const browser = await chromium.launch( { args: LAUNCH_ARGS } );
	let admin = null;
	let shot = 0;
	let skipped = 0;
	try {
		const env = await environment( browser );
		const fontCache = new Map();
		const fp = await fingerprint( { browser, base, routes, views, schemes, auths, themeDir, env, fontCache } );
		// Time each font on its own: the fastest of 3 sequential fetches from the served build, so
		// a busy local server during the page loads above doesn't read as a slow font.
		for ( const [ url, f ] of fontCache ) {
			let best = Infinity;
			for ( let i = 0; i < 3; i++ ) {
				const t0 = Date.now();
				const r = await fetch( url );
				await r.arrayBuffer();
				best = Math.min( best, Date.now() - t0 );
				f.status = r.status;
			}
			f.ms = best;
		}
		const manifestFile = path.join( root, 'manifest.json' );
		const old = readJson( manifestFile, null );
		if ( old && old.fingerprint !== fp.fingerprint && ! fresh ) {
			throw new InputError( `${ build } was captured from a different site state (${ explainMismatch( old.parts, fp.parts ).join( ', ' ) }). Pass --fresh to recapture every output, or use a new build label.` );
		}
		const manifest = old && old.fingerprint === fp.fingerprint ? old : { build, startedAt: new Date().toISOString(), runs: [] };
		Object.assign( manifest, { format: FORMAT, base, fingerprint: fp.fingerprint, parts: fp.parts, views, schemes, auths, routes: routes.map( ( r ) => r.name ), inventory: inventory( routes, views, schemes, auths ) } );
		writeJson( manifestFile, manifest );
		if ( auths.includes( 'in' ) ) {
			admin = createAdmin();
		}
		const state = admin ? await login( browser, base, admin ) : null;
		const site = path.join( root, '_site' );
		const feed = await fetchText( `${ base }/feed/` );
		writeJson( path.join( site, 'feed.json' ), { fingerprint: fp.fingerprint, status: feed.status, xml: feed.text.replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' ) } );
		if ( privacySpec ) {
			const p = await privacyCheck( browser, base, privacySpec, auths.includes( 'in' ) ? state : null );
			writeJson( path.join( site, 'privacy.json' ), { fingerprint: fp.fingerprint, scope: { surfaces: [ privacySpec.single, privacySpec.stream, privacySpec.feed ], loggedIn: auths.includes( 'in' ), watchMs: PRIVACY_WATCH_MS }, ...p } );
			if ( ! p.ok ) {
				console.error( `PRIVACY FAILURE in ${ build }: ${ JSON.stringify( p.results.filter( ( r ) => r.status !== 200 || ! r.present || r.leaks.length ) ) }` );
				process.exitCode = 1;
			} else {
				log( `privacy: ${ p.results.length } surfaces return 200, show the post, and leak nothing for ${ PRIVACY_WATCH_MS / 1000 } s after network idle` );
			}
		}
		for ( const route of only ) {
			const rdir = path.join( root, route.name );
			const pageFile = path.join( rdir, '_page.json' );
			if ( fresh || readJson( pageFile, {} ).fingerprint !== fp.fingerprint ) {
				writeJson( pageFile, { fingerprint: fp.fingerprint, ...( await capturePage( base, route, inject ) ) } );
			}
			for ( const auth of auths ) {
				for ( const view of views ) {
					for ( const scheme of schemes ) {
						const key = keyOf( view, scheme, auth );
						const file = captureFile( rdir, key );
						if ( ! fresh && readCapture( file )?.fingerprint === fp.fingerprint ) {
							skipped++;
							continue;
						}
						if ( shot % 25 === 0 ) {
							assertDisk( dir );
						}
						const now = await environment( browser );
						if ( JSON.stringify( now ) !== JSON.stringify( env ) ) {
							throw new InputError( `The browser environment changed mid-run (${ JSON.stringify( env ) } to ${ JSON.stringify( now ) }); recapture with --fresh.` );
						}
						const t0 = Date.now();
						let shot1;
						for ( let attempt = 1; ; attempt++ ) {
							try {
								shot1 = await shoot( browser, base, route, view, scheme, auth, state, inject, fontCache );
								break;
							} catch ( e ) {
								if ( ! ( e instanceof BusyError ) || attempt >= 3 ) {
									throw e;
								}
								log( `${ build } ${ route.name } ${ key }: ${ e.message }, retrying` );
								await pause( 3000 * attempt );
							}
						}
						const { png, meta, watch, watchPng } = shot1;
						if ( auth === 'in' && ! meta.adminBar ) {
							throw new InputError( `${ route.name } ${ key }: logged in but no admin bar; the session ended, nothing saved.` );
						}
						fs.mkdirSync( rdir, { recursive: true } );
						fs.writeFileSync( path.join( rdir, `${ key }.png` ), png );
						if ( watch ) {
							writeJson( path.join( rdir, `${ key }-row-trace.json` ), watch );
							if ( watchPng ) fs.writeFileSync( path.join( rdir, `${ key }-row.png` ), watchPng );
						}
						writeCapture( file, { fingerprint: fp.fingerprint, format: FORMAT, capturedAt: new Date().toISOString(), ...meta, ms: Date.now() - t0 } );
						shot++;
						const flags = [ meta.theme.ok ? '' : 'THEME', meta.fonts.some( ( f ) => ! f.ok ) || meta.faceErrors.length ? 'FONT-LOAD' : '' ].filter( Boolean ).join( ' ' );
						log( `${ build } ${ route.name } ${ key } ${ meta.status } ${ flags || 'ok' } ${ meta.elements.length } elements ${ meta.focus.length } stops ${ meta.hover.length } hover ${ Date.now() - t0 }ms` );
					}
				}
			}
		}
		manifest.runs.push( { at: new Date().toISOString(), shot, skipped, only: only.map( ( r ) => r.name ) } );
		writeJson( manifestFile, manifest );
	} finally {
		await browser.close();
		if ( admin ) {
			deleteAdmin( admin );
		}
		release();
	}
	return { shot, skipped };
}
