// Capture half of the published-page baseline. Pages render natively: no font-display rewrite, no
// scrollbar styling, no forced theme. What a check can't see in a resting screenshot gets its own
// record: font faces and the fonts that painted key text, the theme the stored preference produced,
// horizontal overflow, a keyboard focus pass and a text-style inventory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { decodePng } from './png.mjs';
import { AUTHS, FORMAT, InputError, SCHEMES, VIEWS, assertDisk, decodeEntities, feedItems, inventory, keyOf, readJson, sha1, treeHash, volatile, writeJson } from './common.mjs';

const CHANNEL_TOLERANCE = 24;
const ALTERNATES_MAX = 2500;
const FOCUS_STEPS = 8;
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
// Only the caret and smooth scrolling are neutralized; motion stays off through reducedMotion and
// screenshot({ animations: 'disabled' }).
const FREEZE_CSS = '*,*::before,*::after{scroll-behavior:auto!important;caret-color:transparent!important}';

// ---------------------------------------------------------------- lock and temporary admin

// One capture per site at a time, wherever its output goes: the lock file is named after the site
// origin and created with O_EXCL. A lock left by a dead process is moved aside atomically first.
function acquireLock( base ) {
	const origin = new URL( base ).origin;
	const file = path.join( os.tmpdir(), `cr-baseline-${ sha1( origin ).slice( 0, 12 ) }.lock` );
	for ( let attempt = 0; attempt < 3; attempt++ ) {
		try {
			const fd = fs.openSync( file, 'wx' );
			fs.writeSync( fd, String( process.pid ) );
			fs.closeSync( fd );
			return () => {
				try {
					if ( fs.readFileSync( file, 'utf8' ) === String( process.pid ) ) {
						fs.unlinkSync( file );
					}
				} catch {}
			};
		} catch ( e ) {
			if ( e.code !== 'EEXIST' ) {
				throw e;
			}
			const pid = Number( fs.readFileSync( file, 'utf8' ) || 0 );
			let alive = false;
			try {
				alive = pid > 0 && process.kill( pid, 0 );
			} catch {}
			if ( alive ) {
				throw new InputError( `Another capture (pid ${ pid }) is running against ${ origin }.` );
			}
			try {
				fs.renameSync( file, `${ file }.stale-${ process.pid }` );
				fs.unlinkSync( `${ file }.stale-${ process.pid }` );
			} catch {}
		}
	}
	throw new InputError( `Could not take the capture lock for ${ origin }.` );
}

const wpCli = ( args ) => execFileSync( process.env.CR_BASELINE_WP, args, { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } ).trim();

// The temporary administrator has the same login, email and display name on every run, because
// pages print them (the comment form's "logged in as" link). Only the run holding the site lock
// creates or deletes it, so runs can't log each other out.
const ADMIN_LOGIN = 'cr-baseline-admin';
function createAdmin() {
	const passFile = process.env.CR_BASELINE_ADMIN_PASS_FILE;
	if ( ! process.env.CR_BASELINE_WP || ! passFile || ! fs.existsSync( passFile ) ) {
		throw new InputError( '--auth in needs CR_BASELINE_WP and CR_BASELINE_ADMIN_PASS_FILE.' );
	}
	const pass = fs.readFileSync( passFile, 'utf8' ).trim();
	const login = ADMIN_LOGIN;
	try {
		const old = wpCli( [ 'user', 'get', login, '--field=ID' ] );
		if ( old ) {
			wpCli( [ 'user', 'delete', old, '--yes', '--reassign=1' ] );
		}
	} catch {}
	const id = wpCli( [ 'user', 'create', login, `${ login }@example.invalid`, '--role=administrator', '--display_name=Baseline Admin', `--user_pass=${ pass }`, '--porcelain' ] ).split( /\s+/ ).pop();
	return { id, login, pass };
}
function deleteAdmin( admin ) {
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

// ---------------------------------------------------------------- environment and fingerprint

// Scrollbar style follows a macOS setting that flips when a mouse connects. Captures record it and
// diff refuses to compare different environments instead of styling it away.
async function environment( browser ) {
	const page = await browser.newPage( { viewport: { width: 400, height: 300 } } );
	await page.setContent( '<style>html{scrollbar-gutter:stable}body{margin:0}</style><div style="height:2000px"></div><div id="s" style="width:100px;height:50px;overflow:scroll"></div>' );
	const env = await page.evaluate( () => ( { scrollbar: document.getElementById( 's' ).offsetWidth - document.getElementById( 's' ).clientWidth, gutter: innerWidth - Math.round( document.body.getBoundingClientRect().width ) } ) );
	await page.close();
	return { chromium: browser.version(), ...env };
}

async function fetchText( url ) {
	const r = await fetch( url, { redirect: 'manual' } );
	return { status: r.status, text: await r.text() };
}

function gitSha( dir ) {
	try {
		return execFileSync( 'git', [ '-C', dir, 'rev-parse', 'HEAD' ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'ignore' ] } ).trim();
	} catch {
		return null;
	}
}

// Everything that decides what the pages look like. Same parts, same fingerprint; any change
// refuses a resume and makes diff refuse the pair.
async function fingerprint( { base, routes, views, schemes, auths, themeDir, env } ) {
	const parts = { format: FORMAT, base, env, inventory: { routes: routes.map( ( r ) => `${ r.name } ${ r.path }` ), views, schemes, auths } };
	parts.theme = themeDir ? { sha: gitSha( themeDir ), tree: treeHash( themeDir ), version: ( fs.readFileSync( path.join( themeDir, 'style.css' ), 'utf8' ).match( /^Version:\s*(.+)$/m ) || [] )[ 1 ]?.trim() || null } : null;
	if ( process.env.CR_BASELINE_WP ) {
		parts.wordpress = {
			core: wpCli( [ 'core', 'version' ] ),
			plugins: wpCli( [ 'plugin', 'list', '--status=active', '--fields=name,version', '--format=csv' ] ),
			mustUse: wpCli( [ 'plugin', 'list', '--status=must-use', '--fields=name,version', '--format=csv' ] ),
			stylesheet: wpCli( [ 'option', 'get', 'stylesheet' ] ),
		};
	}
	parts.html = {};
	for ( const r of routes ) {
		const p = await fetchText( base + r.path );
		parts.html[ r.name ] = `${ p.status } ${ sha1( volatile( p.text ) ) }`;
	}
	const feed = await fetchText( `${ base }/feed/` );
	parts.html._feed = `${ feed.status } ${ sha1( volatile( feed.text.replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' ) ) ) }`;
	return { fingerprint: sha1( JSON.stringify( parts ) ), parts };
}

function explainMismatch( a, b, prefix = '' ) {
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
export { explainMismatch };

// ---------------------------------------------------------------- in-page collectors

function collect( { selectors, props, per } ) {
	const sig = ( el ) => el.tagName.toLowerCase() + ( el.id ? `#${ el.id }` : '' ) + [ ...el.classList ].filter( ( c ) => ! /^wp-container-|^is-layout-|-is-layout-/.test( c ) ).slice( 0, 3 ).map( ( c ) => `.${ c }` ).join( '' );
	const text = ( s ) => ( s || '' ).replace( /\s+/g, ' ' ).trim();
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
	// Every visible element with text of its own: what it says and how it's drawn, in document
	// order. Catches color changes below the pixel threshold and content past PER_SELECTOR.
	const textStyles = [];
	// Horizontal overflow: the document and every element whose content is wider than its box,
	// with the overflow mode that decides whether the rest is reachable (auto, scroll) or cut
	// (hidden, clip).
	const scroll = [ `document|${ document.documentElement.scrollWidth > document.documentElement.clientWidth ? 'overflows' : 'fits' }|${ document.documentElement.scrollWidth }x${ document.documentElement.clientWidth }` ];
	for ( const el of document.querySelectorAll( 'body *' ) ) {
		if ( el.closest( 'script,style,noscript,template,svg' ) ) {
			continue;
		}
		const cs = getComputedStyle( el );
		if ( el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && scroll.length < 150 ) {
			scroll.push( `${ sig( el ) }|${ cs.overflowX }|${ el.scrollWidth }x${ el.clientWidth }` );
		}
		const own = text( [ ...el.childNodes ].filter( ( n ) => n.nodeType === 3 ).map( ( n ) => n.textContent ).join( ' ' ) );
		if ( ! own || textStyles.length >= 2500 || cs.visibility !== 'visible' || cs.display === 'none' ) {
			continue;
		}
		const r = el.getBoundingClientRect();
		if ( ! r.width || ! r.height ) {
			continue;
		}
		textStyles.push( `${ sig( el ) }|${ own.slice( 0, 60 ) }|${ cs.color }|${ cs.fontSize }|${ cs.fontWeight }|${ cs.fontStyle }|${ cs.fontFamily.split( ',' )[ 0 ].trim() }|${ cs.textDecorationLine }|${ cs.opacity }` );
	}
	// Microformats with their values and owning entry, in document order.
	const isRoot = ( el ) => [ ...el.classList ].some( ( c ) => /^h-[a-z0-9-]+$/.test( c ) );
	const roots = [ ...document.querySelectorAll( '[class]' ) ].filter( isRoot );
	const microformats = [];
	for ( const el of document.querySelectorAll( '[class]' ) ) {
		const types = [ ...el.classList ].filter( ( c ) => /^h-[a-z0-9-]+$/.test( c ) );
		const owner = el.parentElement?.closest( '[class]' ) ? ( () => {
			for ( let p = el.parentElement; p; p = p.parentElement ) {
				if ( p.classList && isRoot( p ) ) {
					return p;
				}
			}
			return null;
		} )() : null;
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
	return {
		styles,
		outline,
		textStyles,
		scroll,
		microformats,
		fontFaces,
		title: document.title,
		adminBar: !! document.getElementById( 'wpadminbar' ),
		height: document.documentElement.scrollHeight,
	};
}

// The theme the stored preference produced, measured, never forced: the root data-theme, the
// page background's luminance and the toggle's pressed state.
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

// Which fonts painted the text of a few key elements (Chromium's CSS.getPlatformFontsForNode).
// The declared first family must have painted: a web font must show as a custom font, a local
// family by name. A fallback fails the capture's font check.
async function paintedFonts( page ) {
	const marks = await page.evaluate( () => {
		const generic = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|BlinkMacSystemFont|emoji|math)$/i;
		const out = [];
		const seen = new Set();
		for ( const sel of [ 'h1', 'h2', 'h3', '.wp-block-site-title a', 'nav a', 'main p', 'main a', 'button', 'footer p', 'li' ] ) {
			const el = [ ...document.querySelectorAll( sel ) ].find( ( e ) => ! seen.has( e ) && e.checkVisibility?.() && [ ...e.childNodes ].some( ( n ) => n.nodeType === 3 && n.textContent.trim() ) );
			if ( ! el ) {
				continue;
			}
			seen.add( el );
			const declared = getComputedStyle( el ).fontFamily.split( ',' )[ 0 ].trim().replace( /^["']|["']$/g, '' );
			el.setAttribute( 'data-cr-font', String( out.length ) );
			out.push( { sel, declared, generic: generic.test( declared ), webFont: [ ...document.fonts ].some( ( f ) => f.family.replace( /^["']|["']$/g, '' ) === declared ) } );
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
		m.painted = fonts.map( ( f ) => ( { family: f.familyName, custom: f.isCustomFont, glyphs: f.glyphCount } ) );
		m.fallback = ! m.generic && ( m.webFont ? ! fonts.some( ( f ) => f.isCustomFont ) : ! fonts.some( ( f ) => f.familyName.toLowerCase() === m.declared.toLowerCase() ) );
	}
	await cdp.detach();
	await page.evaluate( () => document.querySelectorAll( '[data-cr-font]' ).forEach( ( e ) => e.removeAttribute( 'data-cr-font' ) ) );
	return marks;
}

// Keyboard focus: Tab from the top through the first FOCUS_STEPS stops. For each, the focused
// element, its outline and box-shadow, and how many pixels around it change between focused and
// blurred (0 means no visible indicator).
async function focusPass( page, width, height ) {
	const out = [];
	await page.evaluate( () => {
		window.scrollTo( 0, 0 );
		document.activeElement?.blur?.();
	} );
	for ( let i = 0; i < FOCUS_STEPS; i++ ) {
		await page.keyboard.press( 'Tab' );
		const info = await page.evaluate( () => {
			const el = document.activeElement;
			if ( ! el || el === document.body ) {
				return null;
			}
			el.scrollIntoView( { block: 'center', inline: 'nearest' } );
			const r = el.getBoundingClientRect();
			const cs = getComputedStyle( el );
			return {
				el: el.tagName.toLowerCase() + ( el.id ? `#${ el.id }` : '' ) + [ ...el.classList ].slice( 0, 2 ).map( ( c ) => `.${ c }` ).join( '' ),
				name: ( el.getAttribute( 'aria-label' ) || el.textContent || '' ).replace( /\s+/g, ' ' ).trim().slice( 0, 40 ),
				rect: [ r.x, r.y, r.width, r.height ],
				outline: `${ cs.outlineStyle } ${ cs.outlineWidth } ${ cs.outlineColor } ${ cs.outlineOffset }`,
				shadow: cs.boxShadow,
				focusVisible: el.matches( ':focus-visible' ),
			};
		} );
		if ( ! info ) {
			out.push( null );
			continue;
		}
		// The focused element's box plus 8px, clamped to the viewport. An element with no box inside
		// the viewport (hidden, or fixed off-screen) records "offscreen" instead of a pixel count.
		const [ rx, ry, rw, rh ] = info.rect;
		const x0 = Math.max( 0, Math.floor( rx - 8 ) );
		const y0 = Math.max( 0, Math.floor( ry - 8 ) );
		const x1 = Math.min( width, Math.ceil( rx + rw + 8 ) );
		const y1 = Math.min( height, Math.ceil( ry + rh + 8 ) );
		delete info.rect;
		if ( rw <= 0 || rh <= 0 || x1 - x0 < 1 || y1 - y0 < 1 ) {
			await page.evaluate( () => document.activeElement?.blur?.() );
			out.push( { ...info, indicatorPx: 'offscreen' } );
			continue;
		}
		const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
		let on;
		let off;
		try {
			on = decodePng( await page.screenshot( { clip, animations: 'disabled', caret: 'hide', timeout: 15000 } ) );
			await page.evaluate( () => document.activeElement?.blur?.() );
			off = decodePng( await page.screenshot( { clip, animations: 'disabled', caret: 'hide', timeout: 15000 } ) );
		} catch ( e ) {
			out.push( { ...info, indicatorPx: `error: ${ e.message.split( '\n' )[ 0 ] }` } );
			continue;
		}
		let px = 0;
		for ( let o = 0; o < on.data.length; o += 4 ) {
			if ( Math.abs( on.data[ o ] - off.data[ o ] ) > CHANNEL_TOLERANCE || Math.abs( on.data[ o + 1 ] - off.data[ o + 1 ] ) > CHANNEL_TOLERANCE || Math.abs( on.data[ o + 2 ] - off.data[ o + 2 ] ) > CHANNEL_TOLERANCE ) {
				px++;
			}
		}
		out.push( { ...info, indicatorPx: px } );
	}
	return out;
}

// ---------------------------------------------------------------- one capture

// Font files come from a run-wide cache filled while the routes are warmed, so a font that loads
// at all loads inside font-display: optional's window on every capture, as for a returning visitor.
function fontRoute( fontCache ) {
	return async ( route ) => {
		const url = route.request().url();
		if ( ! fontCache.has( url ) ) {
			const res = await route.fetch();
			fontCache.set( url, { status: res.status(), headers: res.headers(), body: await res.body() } );
		}
		const f = fontCache.get( url );
		await route.fulfill( { status: f.status, headers: { ...f.headers, 'content-length': String( f.body.length ) }, body: f.body } );
	};
}

// Requests to any other origin are aborted and recorded (host and path), so captures stay offline
// and repeatable and a new third-party request still shows up in the diff.
async function blockThirdParty( ctx, base ) {
	const origin = new URL( base ).origin;
	ctx.crBlocked = [];
	await ctx.route( ( u ) => u.origin !== origin && /^https?:$/.test( u.protocol ), ( route ) => {
		const u = new URL( route.request().url() );
		ctx.crBlocked.push( `${ route.request().resourceType() } ${ u.host }${ u.pathname }` );
		return route.abort( 'blockedbyclient' );
	} );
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

async function shoot( browser, base, route, view, scheme, auth, state, inject, fontCache ) {
	const [ width, height ] = VIEWS[ view ];
	const ctx = await newContext( browser, { base, view, scheme, auth, state, fontCache } );
	const page = await ctx.newPage();
	const errors = [];
	const files = { css: 0, js: 0, font: 0, cssFiles: 0, jsFiles: 0, fontFiles: 0 };
	const pending = [];
	page.on( 'console', ( m ) => m.type() === 'error' && errors.push( m.text() ) );
	page.on( 'pageerror', ( e ) => errors.push( `pageerror: ${ e.message }` ) );
	page.on( 'requestfinished', ( req ) => {
		const t = { stylesheet: 'css', script: 'js', font: 'font' }[ req.resourceType() ];
		if ( t ) {
			pending.push( req.sizes().then( ( s ) => {
				files[ t ] += s.responseBodySize;
				files[ `${ t }Files` ]++;
			} ).catch( () => {
				files[ `${ t }Files` ]++;
			} ) );
		}
	} );
	try {
		const response = await page.goto( base + route.path, { waitUntil: 'load', timeout: 90000 } );
		await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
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
			await document.fonts.ready;
		} );
		// At least 4 full-page screenshots, until the last two match (at most 6). Pixels that still
		// change after the second are this capture's alternates: the values diff may accept at
		// those exact pixels when this capture is the baseline. A candidate's own alternates are
		// never used.
		const shots = [];
		let stable = false;
		while ( shots.length < 6 && ! ( stable && shots.length >= 4 ) ) {
			const png = await page.screenshot( { fullPage: true, animations: 'disabled', caret: 'hide' } );
			stable = shots.length > 0 && shots[ shots.length - 1 ].equals( png );
			shots.push( png );
			await page.waitForTimeout( 200 );
		}
		const final = shots[ shots.length - 1 ];
		const alternates = alternatesOf( shots.slice( 2 ), final );
		const data = await page.evaluate( collect, { selectors: SELECTORS, props: PROPS, per: PER_SELECTOR } );
		const fonts = await paintedFonts( page );
		const names = await page.locator( 'body' ).ariaSnapshot( { timeout: 30000 } ).catch( ( e ) => `ariaSnapshot failed: ${ e.message }` );
		const focus = await focusPass( page, width, height );
		return {
			png: final,
			meta: { route: route.name, path: route.path, view, scheme, auth, status: response?.status() ?? null, stable, shots: shots.length, alternates, lab, bytes, errors, names, theme, fonts, focus, blocked: [ ...new Set( ctx.crBlocked ) ].sort(), ...data },
		};
	} finally {
		await ctx.close();
	}
}

function alternatesOf( shots, final ) {
	const F = decodePng( final );
	const seen = new Map();
	for ( const s of shots ) {
		if ( s.equals( final ) ) {
			continue;
		}
		const S = decodePng( s );
		if ( S.width !== F.width || S.height !== F.height ) {
			return { overflow: true, size: [ S.width, S.height ] };
		}
		for ( let o = 0; o < F.data.length; o += 4 ) {
			if ( Math.abs( S.data[ o ] - F.data[ o ] ) > CHANNEL_TOLERANCE || Math.abs( S.data[ o + 1 ] - F.data[ o + 1 ] ) > CHANNEL_TOLERANCE || Math.abs( S.data[ o + 2 ] - F.data[ o + 2 ] ) > CHANNEL_TOLERANCE ) {
				const k = `${ ( o / 4 ) % F.width },${ Math.floor( o / 4 / F.width ) },${ S.data[ o ] },${ S.data[ o + 1 ] },${ S.data[ o + 2 ] }`;
				seen.set( k, true );
				if ( seen.size > ALTERNATES_MAX ) {
					return { overflow: true, count: seen.size };
				}
			}
		}
	}
	return { pixels: [ ...seen.keys() ] };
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
// heading on the single, a link to it on the stream, its own item in the feed), and none of the
// private strings appear in the raw or entity-decoded response, the rendered DOM, its visible text,
// any attribute, or any decoded feed field.
async function privacyCheck( browser, base, spec, state ) {
	const strings = Object.entries( spec.strings );
	const results = [];
	const leaksIn = ( texts ) => strings.filter( ( [ , s ] ) => texts.some( ( t ) => String( t ).includes( s ) ) ).map( ( [ k ] ) => k );
	const html = async ( where, url, kind, storage ) => {
		const raw = await fetchText( base + url );
		const ctx = await browser.newContext( storage ? { storageState: storage } : {} );
		await blockThirdParty( ctx, base );
		try {
			const page = await ctx.newPage();
			const res = await page.goto( base + url, { waitUntil: 'load' } );
			await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
			await page.waitForTimeout( 500 );
			const dom = await page.evaluate( ( { title, single, kind: k } ) => {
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
				return {
					present,
					text: document.body.innerText,
					attrs: [ ...document.querySelectorAll( '*' ) ].flatMap( ( e ) => [ ...e.attributes ].map( ( a ) => a.value ) ).join( '\n' ),
					html: document.documentElement.outerHTML,
				};
			}, { title: spec.title, single: spec.single, kind } );
			const status = res?.status() ?? null;
			results.push( { where, status, present: status === 200 && dom.present, leaks: leaksIn( [ raw.text, decodeEntities( raw.text ), dom.html, dom.text, dom.attrs ] ) } );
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
	const browser = await chromium.launch();
	let admin = null;
	let shot = 0;
	let skipped = 0;
	try {
		const env = await environment( browser );
		const fp = await fingerprint( { base, routes, views, schemes, auths, themeDir, env } );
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
		// Warm the font cache from every route this run shoots: load every face each page declares
		// (every unicode-range subset too), so no capture fetches a font for the first time.
		const fontCache = new Map();
		for ( const route of only ) {
			const ctx = await newContext( browser, { base, view: '1280x800', scheme: 'light', auth: 'out', fontCache } );
			const page = await ctx.newPage();
			await page.goto( base + route.path, { waitUntil: 'load', timeout: 90000 } ).catch( () => {} );
			await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
			await page.evaluate( () => Promise.all( [ ...document.fonts ].map( ( f ) => f.load().catch( () => {} ) ) ) ).catch( () => {} );
			await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
			await ctx.close();
		}
		const site = path.join( root, '_site' );
		const feed = await fetchText( `${ base }/feed/` );
		writeJson( path.join( site, 'feed.json' ), { fingerprint: fp.fingerprint, status: feed.status, xml: feed.text.replace( /<lastBuildDate>.*?<\/lastBuildDate>/, '' ) } );
		if ( privacySpec ) {
			const p = await privacyCheck( browser, base, privacySpec, auths.includes( 'in' ) ? state : null );
			writeJson( path.join( site, 'privacy.json' ), { fingerprint: fp.fingerprint, scope: { surfaces: [ privacySpec.single, privacySpec.stream, privacySpec.feed ], loggedIn: auths.includes( 'in' ) }, ...p } );
			if ( ! p.ok ) {
				console.error( `PRIVACY FAILURE in ${ build }: ${ JSON.stringify( p.results.filter( ( r ) => r.status !== 200 || ! r.present || r.leaks.length ) ) }` );
				process.exitCode = 1;
			} else {
				log( `privacy: ${ p.results.length } surfaces return 200, show the post, and leak nothing` );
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
						const jsonFile = path.join( rdir, `${ key }.json` );
						if ( ! fresh && readJson( jsonFile, {} ).fingerprint === fp.fingerprint ) {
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
						const { png, meta } = await shoot( browser, base, route, view, scheme, auth, state, inject, fontCache );
						if ( auth === 'in' && ! meta.adminBar ) {
							throw new InputError( `${ route.name } ${ key }: logged in but no admin bar; the session ended, nothing saved.` );
						}
						fs.mkdirSync( rdir, { recursive: true } );
						fs.writeFileSync( path.join( rdir, `${ key }.png` ), png );
						writeJson( jsonFile, { fingerprint: fp.fingerprint, format: FORMAT, capturedAt: new Date().toISOString(), ...meta, ms: Date.now() - t0 } );
						shot++;
						const flags = [ meta.theme.ok ? '' : 'THEME', meta.fonts.some( ( f ) => f.fallback ) ? 'FONT-FALLBACK' : '', meta.stable ? '' : `alternates ${ meta.alternates.pixels?.length ?? 'overflow' }` ].filter( Boolean ).join( ' ' );
						log( `${ build } ${ route.name } ${ key } ${ meta.status } ${ flags || 'ok' } ${ Date.now() - t0 }ms` );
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
