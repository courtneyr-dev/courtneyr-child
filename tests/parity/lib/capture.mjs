// Capture one subject in the editor iframe and on its permalink, with the same viewport and scheme.
// Both sides: font-display forced to block, animations and transitions off, CSS mask and background
// images decoded, fonts loaded, nodes keyed
// by the subject's selectors, and a capture repeated until two in a row are identical.
import { chromium, devices } from 'playwright';
import { readPng } from './pixels.mjs';
import { PROPS } from './compare.mjs';
import { ADMIN } from './environment.mjs';

export const VIEWPORTS = {
	desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
	pixel7: devices[ 'Pixel 7' ],
};
export const SCHEMES = [ 'light', 'dark' ];
const CANVAS = 'iframe[name="editor-canvas"]';
const MAX_ATTEMPTS = 5;
const STILL = `*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}`;

export const launch = () => chromium.launch();

// Log in once per worker through wp-login.php and reuse the cookies for every editor context.
export async function login( browser, url ) {
	const ctx = await browser.newContext();
	ctx.setDefaultTimeout( 120000 );
	const page = await ctx.newPage();
	await page.goto( `${ url }/wp-login.php` );
	await page.fill( '#user_login', ADMIN.user );
	await page.fill( '#user_pass', ADMIN.pass );
	await Promise.all( [ page.waitForURL( /wp-admin/, { waitUntil: 'commit' } ), page.click( '#wp-submit' ) ] );
	const state = await ctx.storageState();
	await ctx.close();
	return state;
}

// Every font-display: optional in theme.json (printed CSS and the editor's settings JSON) becomes block,
// so a slow webfont can't leave one side on the fallback face for the page's lifetime.
async function forceFontBlock( ctx, url, counter ) {
	const origin = new URL( url ).origin;
	await ctx.route( ( u ) => u.origin === origin && ! /\.(woff2?|ttf|otf|png|jpe?g|gif|svg|webp|avif|ico)$/i.test( u.pathname ), async ( route ) => {
		// A page or context that closes mid-request disposes the response; drop that request quietly.
		try {
			const res = await route.fetch();
			const type = res.headers()[ 'content-type' ] || '';
			if ( ! /html|javascript|json|css/.test( type ) ) return await route.fulfill( { response: res } );
			const raw = await res.text();
			const body = raw.replace( /font-display:(\s*)optional/g, 'font-display:$1block' ).replace( /(\\?"fontDisplay\\?":\s*\\?")optional/g, '$1block' );
			if ( body !== raw ) counter.rewrites++;
			return await route.fulfill( { response: res, body } );
		} catch {
			return route.continue().catch( () => {} );
		}
	} );
}

export async function newContext( browser, { url, device, scheme, storageState } ) {
	const ctx = await browser.newContext( { ...device, colorScheme: 'light', reducedMotion: 'reduce', storageState } );
	ctx.setDefaultTimeout( 60000 );
	await ctx.addInitScript( ( s ) => {
		try {
			localStorage.setItem( 'courtneyr-theme', s );
		} catch {}
		// settleCssImages reads this document's resource timing entries. The default buffer holds 250, and
		// an entry past it is dropped.
		performance.setResourceTimingBufferSize( 10000 );
	}, scheme );
	const counter = { rewrites: 0 };
	await forceFontBlock( ctx, url, counter );
	ctx.fontRewrites = counter;
	ctx.scheme = scheme;
	return ctx;
}

// Runs in the subject's document. Stamps data-parity-key on each keyed node and reads its styles.
export function stampAndProbe( { container, root, keys, masks, props, extraClasses = [], glyphOnly = false, requireStamp = false, trackGlyph = false } ) {
	const box = document.querySelector( container );
	// Nested matches (a server-rendered block inside its editor wrapper): the innermost is the root.
	const candidates = ! box ? [] : root === ':scope' ? [ box ] : [ ...box.querySelectorAll( root ) ];
	const innermost = candidates.filter( ( c ) => ! candidates.some( ( o ) => o !== c && c.contains( o ) ) );
	const rootEl = innermost.length === 1 ? innermost[ 0 ] : null;
	if ( glyphOnly ) {
		if ( ! rootEl || ( requireStamp && rootEl.getAttribute( 'data-parity-key' ) !== 'root' ) ) return false;
		const glyph = rootEl.querySelector( 'svg > use' )?.getBBox();
		return Boolean( glyph?.width && glyph?.height );
	}
	document.querySelectorAll( '[data-parity-key]' ).forEach( ( el ) => el.removeAttribute( 'data-parity-key' ) );
	const out = { nodes: {}, rootFound: Boolean( rootEl ), rootCandidates: innermost.length };
	if ( ! rootEl ) return trackGlyph ? { root: null } : out;
	// Any CSS color (rgb, oklch(), color(), a system color under forced colors) as sRGB 0-255 + alpha 0-1,
	// resolved by painting it on a canvas.
	const cv = document.createElement( 'canvas' );
	cv.width = cv.height = 1;
	const cx = cv.getContext( '2d', { willReadFrequently: true } );
	const rgba = ( css ) => {
		cx.clearRect( 0, 0, 1, 1 );
		cx.fillStyle = 'rgba(0, 0, 0, 0)';
		cx.fillStyle = css;
		cx.fillRect( 0, 0, 1, 1 );
		const d = cx.getImageData( 0, 0, 1, 1 ).data;
		return [ d[ 0 ], d[ 1 ], d[ 2 ], d[ 3 ] / 255 ];
	};
	// The background text actually sits on: walk the ancestors to the first opaque fill, compositing every
	// translucent layer on the way. A gradient or image in the way can't be reduced to one color; it is
	// reported as such, with the solid color under it.
	const painted = ( el ) => {
		const layers = [];
		let image = '';
		for ( let n = el; n; n = n.parentElement ) {
			const ncs = getComputedStyle( n );
			if ( ! image && ncs.backgroundImage && ncs.backgroundImage !== 'none' ) image = ncs.backgroundImage;
			const c = rgba( ncs.backgroundColor );
			if ( c[ 3 ] > 0 ) layers.push( c );
			if ( c[ 3 ] >= 1 ) break;
		}
		let base = layers.length && layers[ layers.length - 1 ][ 3 ] >= 1 ? layers.pop() : rgba( 'Canvas' );
		for ( const c of layers.reverse() ) base = [ 0, 1, 2 ].map( ( i ) => Math.round( c[ i ] * c[ 3 ] + base[ i ] * ( 1 - c[ 3 ] ) ) ).concat( 1 );
		const solid = `rgb(${ base[ 0 ] }, ${ base[ 1 ] }, ${ base[ 2 ] })`;
		return image ? `${ image } over ${ solid }` : solid;
	};
	for ( const [ key, sel ] of Object.entries( { root: ':scope', ...keys } ) ) {
		const found = sel === ':scope' ? [ rootEl ] : [ ...rootEl.querySelectorAll( sel ) ];
		out.nodes[ key ] = { count: found.length, styles: {} };
		if ( found.length === 1 ) {
			found[ 0 ].setAttribute( 'data-parity-key', key );
			const cs = getComputedStyle( found[ 0 ] );
			for ( const p of props ) out.nodes[ key ].styles[ p ] = p === 'painted-background' ? painted( found[ 0 ] ) : cs.getPropertyValue( p );
			// Is an editor-only position caused by core's block wrapper classes? A block with inner blocks also
			// carries the layout class, which core positions too. Read position without them, then put them back
			// in the same task, before anything can render.
			const wrappers = [ 'block-editor-block-list__block', 'block-editor-block-list__layout' ].filter( ( c ) => found[ 0 ].classList.contains( c ) );
			if ( wrappers.includes( 'block-editor-block-list__block' ) ) {
				found[ 0 ].classList.remove( ...wrappers );
				out.nodes[ key ].positionWithoutWrapper = getComputedStyle( found[ 0 ] ).position;
				found[ 0 ].classList.add( ...wrappers );
			}
		}
	}
	const r = rootEl.getBoundingClientRect();
	out.box = { x: r.x, y: r.y, width: r.width, height: r.height };
	const search = rootEl.matches( '.is-style-cr-header-search' ) && rootEl.querySelector( 'input' );
	if ( search ) {
		const geometry = ( el ) => {
			const css = getComputedStyle( el );
			const { width, height } = el.getBoundingClientRect();
			return { width, height, boxSizing: css.boxSizing, padding: css.padding, borderWidth: css.borderWidth, maxWidth: css.maxWidth };
		};
		const wrapper = search.closest( '.wp-block-search__inside-wrapper' );
		const wrapperChildren = [ ...( wrapper?.children || [] ) ].map( ( child ) => {
			const css = getComputedStyle( child );
			const details = { tag: child.tagName, className: child.className, display: css.display, position: css.position, ...geometry( child ) };
			if ( child === search || child.contains( search ) || css.display === 'none' ) {
				return details;
			}
			const style = child.getAttribute( 'style' );
			try {
				child.style.setProperty( 'display', 'none', 'important' );
				return { ...details, wrapperWidthWithoutChild: geometry( wrapper ).width, rootWidthWithoutChild: geometry( rootEl ).width };
			} finally {
				if ( style === null ) child.removeAttribute( 'style' );
				else child.setAttribute( 'style', style );
			}
		} );
		const placeholder = getComputedStyle( search, '::placeholder' );
		out.searchLayout = {
			root: geometry( rootEl ),
			input: geometry( search ),
			value: search.value,
			placeholderText: search.placeholder,
			wrapperGap: wrapper ? getComputedStyle( wrapper ).columnGap : null,
			wrapperChildren,
			children: [ ...rootEl.children ].map( ( child ) => ( {
				tag: child.tagName,
				className: child.className,
				display: getComputedStyle( child ).display,
				...geometry( child ),
			} ) ),
			placeholder: { color: placeholder.color, font: placeholder.font, opacity: placeholder.opacity },
		};
	}
	// The solid color just outside the root, for the pixel stage's edge rule.
	out.backdrop = rootEl.parentElement ? ( /rgb\((\d+), (\d+), (\d+)\)$/.exec( painted( rootEl.parentElement ) ) || [] ).slice( 1 ).map( Number ) : [];
	out.masks = masks.flatMap( ( sel ) => [ ...rootEl.querySelectorAll( sel ) ] ).map( ( el ) => {
		const m = el.getBoundingClientRect();
		return { x: m.x - r.x, y: m.y - r.y, width: m.width, height: m.height };
	} );
	// Body classes, and which of them any loaded stylesheet names: the context the subject renders in.
	const bodyClasses = [ ...document.body.classList ];
	const tested = [ ...new Set( [ ...bodyClasses, ...extraClasses ] ) ];
	const referenced = new Set();
	for ( const sheet of document.styleSheets ) {
		let rules;
		try {
			rules = sheet.cssRules;
		} catch {
			continue;
		}
		const walk = ( list ) => {
			for ( const rule of list ) {
				if ( rule.selectorText ) {
					for ( const c of tested ) {
						if ( ! referenced.has( c ) && rule.selectorText.includes( `.${ c }` ) && new RegExp( `\\.${ c.replace( /[-]/g, '\\-' ) }(?![\\w-])` ).test( rule.selectorText ) ) referenced.add( c );
					}
				}
				if ( rule.cssRules ) walk( rule.cssRules );
			}
		};
		walk( rules );
	}
	out.context = { bodyClasses, referenced: [ ...referenced ].sort(), dataTheme: document.documentElement.getAttribute( 'data-theme' ) };
	if ( ! trackGlyph ) return out;

	const glyph = rootEl.querySelector( 'svg > use' );
	const hasGeometry = () => {
		const box = glyph?.getBBox();
		return Boolean( box?.width && box?.height );
	};
	if ( ! r.width || ! r.height || ! hasGeometry() ) return { root: null };

	// Bind the screenshot and its probe to the same nodes, even if a remount copies the stamp.
	let changed = false;
	const recordChanges = ( records ) => {
		changed ||= records.some( ( record ) => rootEl.contains( record.target ) ||
			[ ...record.removedNodes ].some( ( node ) => node.contains( rootEl ) ) );
	};
	const observer = new MutationObserver( recordChanges );
	observer.observe( document, { childList: true, subtree: true } );
	observer.observe( rootEl, { attributes: true, characterData: true, childList: true, subtree: true } );
	return {
		root: rootEl,
		probe: out,
		check() {
			recordChanges( observer.takeRecords() );
			return ! changed && rootEl.isConnected && rootEl.querySelector( 'svg > use' ) === glyph && hasGeometry();
		},
		stop() { observer.disconnect(); },
	};
}

// Load every image in the subject (lazy ones made eager) and every face the keyed nodes use, then let
// two frames pass. Returns the font specs it loaded, every font face whose load failed, and every keyed
// node whose first font family is one of the theme's webfonts (args.webfonts, from theme.json fontFace)
// with no loaded face of that family: a declaration missing on both sides falls back alike and would
// otherwise compare equal. Either fails the pair.
export function settleFonts( args = {} ) {
	return ( async () => {
		const imgs = [ ...document.querySelectorAll( '.parity-subject img' ) ];
		for ( const img of imgs ) if ( img.loading === 'lazy' ) img.loading = 'eager';
		await Promise.all( imgs.map( ( img ) => ( img.complete ? Promise.resolve() : new Promise( ( r ) => {
			img.addEventListener( 'load', r, { once: true } );
			img.addEventListener( 'error', r, { once: true } );
			setTimeout( r, 15000 );
		} ) ).then( () => img.decode?.().catch( () => {} ) ) ) );
		const specs = [ ...new Set( [ ...document.querySelectorAll( '[data-parity-key]' ) ].map( ( el ) => {
			const cs = getComputedStyle( el );
			return `${ cs.fontStyle } ${ cs.fontWeight } ${ cs.fontSize } ${ cs.fontFamily }`;
		} ) ) ];
		const failed = new Set();
		for ( const spec of specs ) {
			try {
				await document.fonts.load( spec );
			} catch ( e ) {
				failed.add( `${ spec }: ${ e?.name || 'load error' }` );
			}
		}
		await document.fonts.ready;
		const unquote = ( f ) => f.trim().replace( /^["']|["']$/g, '' ).toLowerCase();
		const loaded = new Set();
		for ( const face of document.fonts ) {
			if ( face.status === 'error' ) failed.add( `${ face.family.replace( /^["']|["']$/g, '' ) } ${ face.weight } ${ face.style }: failed to load` );
			if ( face.status === 'loaded' ) loaded.add( unquote( face.family ) );
		}
		// The faces each keyed node can use, by CSS font matching over the family's loaded faces. No loaded
		// face at all is undeclared. Otherwise only synthesis counts: Chrome synthesizes bold for a requested
		// weight of 600 or more when the best face is under 600, and an oblique for italic or oblique when the
		// family has no italic or oblique face. Picking 400 for a request of 430 is ordinary matching.
		const byFamily = new Map();
		for ( const face of document.fonts ) if ( face.status === 'loaded' ) {
			const fam = unquote( face.family );
			if ( ! byFamily.has( fam ) ) byFamily.set( fam, [] );
			byFamily.get( fam ).push( face );
		}
		const top = ( f ) => Number( String( f.weight ).trim().split( /\s+/ ).pop() );
		const webfonts = new Set( ( args.webfonts || [] ).map( unquote ) );
		const undeclared = new Set();
		const synthesized = new Set();
		for ( const el of document.querySelectorAll( '[data-parity-key]' ) ) {
			const cs = getComputedStyle( el );
			const first = unquote( cs.fontFamily.split( ',' )[ 0 ] || '' );
			if ( ! webfonts.has( first ) ) continue;
			const key = el.getAttribute( 'data-parity-key' );
			const faces = byFamily.get( first ) || [];
			if ( ! faces.length ) {
				undeclared.add( `${ first } (${ key }): no loaded face` );
				continue;
			}
			const slanted = cs.fontStyle !== 'normal';
			const sameStyle = faces.filter( ( f ) => ( String( f.style ) !== 'normal' ) === slanted );
			if ( slanted && ! sameStyle.length ) synthesized.add( `${ first }|italic|${ key }` );
			const pool = sameStyle.length ? sameStyle : faces;
			if ( Number( cs.fontWeight ) >= 600 && ! pool.some( ( f ) => top( f ) >= 600 ) ) synthesized.add( `${ first }|bold|${ key }` );
		}
		await new Promise( ( r ) => requestAnimationFrame( () => requestAnimationFrame( r ) ) );
		return { specs, failed: [ ...failed ].sort(), undeclared: [ ...undeclared ].sort(), synthesized: [ ...synthesized ].sort() };
	} )();
}

// Wait for every URL in mask-image, -webkit-mask-image, background-image, border-image-source and
// list-style-image on the stamped root, its descendants and their ::before and ::after. An unloaded mask
// paints nothing, and a block the editor mounts after load gets no wait from the load event. A URL on a
// rendered element waits for this document's own fetch of it to finish: a resource timing entry that is
// not one of this step's probes. A second load of the same URL can finish while the element's request is
// still stalled, so the probe only catches a URL that fails to load or decode. A URL only under
// display:none, or on a ::before or ::after with no content, gets the probe alone: Chromium doesn't fetch
// it. newContext raises the resource timing buffer so no entry is dropped. Returns the URLs it waited on
// and each one that failed or was still loading after args.imageTimeout (15 s by default). settleFonts'
// two frames follow this in stable().
export function settleCssImages( args = {} ) {
	return ( async () => {
		const root = document.querySelector( '[data-parity-key="root"]' );
		const here = location.href.split( '#' )[ 0 ];
		const bare = ( u ) => u.split( '#' )[ 0 ];
		const urls = new Map();
		for ( const el of root ? [ root, ...root.querySelectorAll( '*' ) ] : [] ) {
			const rendered = el.checkVisibility?.() ?? true;
			for ( const pseudo of [ null, '::before', '::after' ] ) {
				const cs = getComputedStyle( el, pseudo );
				// A ::before or ::after with no content is never generated, so nothing fetches its images.
				const shown = rendered && ( ! pseudo || ( ! [ 'none', 'normal' ].includes( cs.content ) && cs.display !== 'none' ) );
				for ( const prop of [ 'mask-image', '-webkit-mask-image', 'background-image', 'border-image-source', 'list-style-image' ] ) {
					for ( const [ , , url ] of cs.getPropertyValue( prop ).matchAll( /url\(\s*(["']?)(.*?)\1\s*\)/g ) ) {
						// url(#id) names an SVG <mask> in this document, not an image to load.
						if ( ! ( url.includes( '#' ) && bare( url ) === here ) ) urls.set( url, urls.get( url ) || shown );
					}
				}
			}
		}
		// Fetched URLs persist for the document across attempts. The probes' own entries (initiatorType img
		// for a URL this step has probed) never count as the element's fetch.
		const state = ( window.__parityCssImages ||= { probed: new Set(), fetched: new Set() } );
		const waiters = new Map();
		const note = ( entry ) => {
			const key = bare( entry.name );
			if ( ! ( entry.responseEnd > 0 ) || ( entry.initiatorType === 'img' && state.probed.has( key ) ) ) return;
			state.fetched.add( key );
			( waiters.get( key ) || [] ).forEach( ( r ) => r() );
		};
		const observer = new PerformanceObserver( ( list ) => list.getEntries().forEach( note ) );
		observer.observe( { type: 'resource' } );
		performance.getEntriesByType( 'resource' ).forEach( note );
		const timeout = args.imageTimeout ?? 15000;
		const unloaded = [];
		await Promise.all( [ ...urls ].map( async ( [ url, rendered ] ) => {
			const key = bare( url );
			const own = ! rendered || /^(data|blob):/.test( url ) || state.fetched.has( key ) ? null : new Promise( ( r ) => waiters.set( key, [ ...( waiters.get( key ) || [] ), r ] ) );
			state.probed.add( key );
			const img = new Image();
			img.src = url;
			let timer;
			const outcome = await Promise.race( [
				Promise.all( [ img.decode(), own ] ).then( () => null, ( e ) => `failed to load (${ e?.name || 'error' })` ),
				new Promise( ( r ) => {
					timer = setTimeout( () => r( `still loading after ${ timeout / 1000 } s` ), timeout );
				} ),
			] );
			clearTimeout( timer );
			if ( outcome ) unloaded.push( `${ url }: ${ outcome }` );
		} ) );
		observer.disconnect();
		return { urls: [ ...urls ].map( ( [ url, rendered ] ) => ( rendered ? url : `${ url } (not rendered: probe only)` ) ).sort(), unloaded: unloaded.sort() };
	} )();
}

function unloadedImage( side, unloaded ) {
	const error = new Error( `${ side }: CSS image ${ unloaded.join( '; ' ) }` );
	error.parity = { scope: 'render', key: 'root', kind: 'image-unloaded', side, count: unloaded.length };
	return error;
}

function addStill( css ) {
	if ( ! document.getElementById( 'parity-still' ) ) {
		const s = document.createElement( 'style' );
		s.id = 'parity-still';
		s.textContent = css;
		document.head.appendChild( s );
	}
	if ( document.activeElement && document.activeElement !== document.body ) document.activeElement.blur();
}

// CDP: which platform font painted each keyed node's text. inFrame picks the editor canvas document.
// The Search block's editor shows its stored placeholder as the field's value. Chromium reports fonts two
// element levels down, which reaches a search field's shadow placeholder but stops above its value text, so
// this subject also reads the text inside each keyed field's user-agent shadow tree.
const SHADOW_TEXT_SUBJECTS = new Set( [ 'style-core-search--cr-header-search' ] );

export async function paintedFonts( cdp, inFrame, subjectId ) {
	const measureWrappedSubtree = subjectId === 'plugin-post-kinds-indieweb-wrapped-strip';
	await cdp.send( 'DOM.enable' );
	await cdp.send( 'CSS.enable' );
	const { root } = await cdp.send( 'DOM.getDocument', { depth: -1, pierce: true } );
	let docNode = root;
	if ( inFrame ) {
		const find = ( n ) => {
			if ( n.nodeName === 'IFRAME' && n.contentDocument && ( n.attributes || [] ).join( ' ' ).includes( 'editor-canvas' ) ) return n.contentDocument;
			for ( const c of n.children || [] ) {
				const r = find( c );
				if ( r ) return r;
			}
			return null;
		};
		docNode = find( root );
		if ( ! docNode ) return {};
	}
	const keyed = [];
	const walk = ( n ) => {
		if ( n.nodeName === 'IFRAME' ) return;
		const a = n.attributes || [];
		const i = a.indexOf( 'data-parity-key' );
		if ( i !== -1 && i % 2 === 0 ) keyed.push( [ a[ i + 1 ], n ] );
		for ( const c of n.children || [] ) walk( c );
	};
	for ( const c of docNode.children || [] ) walk( c );
	const fontFamilies = async ( nodeId ) => {
		const { fonts } = await cdp.send( 'CSS.getPlatformFontsForNode', { nodeId } );
		return fonts.map( ( font ) => `${ font.familyName }${ font.isCustomFont ? ' (webfont)' : '' }` );
	};
	const subtreeNodeIds = ( node ) => {
		if ( node.nodeName === 'IFRAME' ) return [];
		const ids = node.nodeType === 1 || ( node.nodeType === 3 && node.nodeValue.trim() ) ? [ node.nodeId ] : [];
		for ( const child of [ ...( node.children || [] ), ...( node.pseudoElements || [] ), ...( node.shadowRoots || [] ) ] ) {
			ids.push( ...subtreeNodeIds( child ) );
		}
		return ids;
	};
	const out = {};
	const shadowText = SHADOW_TEXT_SUBJECTS.has( subjectId );
	for ( const [ key, node ] of keyed ) {
		if ( measureWrappedSubtree && key === 'root' ) {
			// Chromium limits a single font probe to two layout levels, which misses text behind editor wrappers.
			const ids = subtreeNodeIds( node );
			const families = new Set( ( await Promise.all( ids.map( fontFamilies ) ) ).flat() );
			out[ key ] = [ ...families ].sort();
			continue;
		}
		try {
			const ids = [ node.nodeId ];
			if ( shadowText && [ 'INPUT', 'TEXTAREA' ].includes( node.nodeName ) ) {
				const add = ( n ) => {
					if ( n.nodeType === 1 ) ids.push( n.nodeId );
					for ( const c of n.children || [] ) add( c );
				};
				for ( const shadow of node.shadowRoots || [] ) for ( const c of shadow.children || [] ) add( c );
			}
			const lists = await Promise.all( ids.map( fontFamilies ) );
			const families = ids.length === 1 ? lists[ 0 ] : [ ...new Set( lists.flat() ) ];
			if ( families.length ) out[ key ] = families.sort();
		} catch ( error ) {
			if ( measureWrappedSubtree ) throw error;
		}
	}
	return out;
}

const scaled = ( rects, dpr ) => rects.map( ( r ) => ( { x: r.x * dpr, y: r.y * dpr, width: r.width * dpr, height: r.height * dpr } ) );

function unresolvedGlyph( side ) {
	const error = new Error( `${ side }: the Post Glyph SVG symbol is missing or did not resolve` );
	error.parity = { scope: 'render', key: 'icon', kind: 'symbol-unresolved', side };
	return error;
}

const screenshotOptions = { animations: 'disabled', caret: 'hide', scale: 'device' };

async function captureGlyphFrame( frame, args ) {
	const capture = await frame.evaluateHandle( stampAndProbe, { ...args, trackGlyph: true } );
	let rootHandle;
	try {
		rootHandle = await capture.getProperty( 'root' );
		const root = rootHandle.asElement();
		if ( ! root ) return null;
		let png;
		try {
			png = await root.screenshot( { ...screenshotOptions, timeout: 5000 } );
		} catch ( error ) {
			if ( ! await capture.evaluate( ( tracked ) => tracked.check() ) ) return null;
			throw error;
		}
		return await capture.evaluate( ( tracked ) => tracked.check() )
			? { probe: await capture.evaluate( ( tracked ) => tracked.probe ), png }
			: null;
	} finally {
		try {
			await capture.evaluate( ( tracked ) => tracked.stop?.() );
		} finally {
			await rootHandle?.dispose();
			await capture.dispose();
		}
	}
}

// Repeat probe + screenshot until two consecutive results are identical.
export async function stable( frame, locate, args, dpr, side ) {
	const deadline = Date.now() + 30000;
	let keysDeadline = 0;
	for ( ;; ) {
		const probe = await frame.evaluate( stampAndProbe, args );
		// Wait for the root, then give every configured key up to 15 s to appear (a block that loads its
		// data after mount, such as Post Terms in the editor). A key still missing after that is reported.
		if ( probe.rootFound ) {
			if ( Object.values( probe.nodes ).every( ( n ) => n.count > 0 ) ) break;
			keysDeadline ||= Date.now() + 15000;
			if ( Date.now() > keysDeadline ) break;
			await new Promise( ( r ) => setTimeout( r, 250 ) );
			continue;
		}
		if ( Date.now() > deadline ) {
			const err = new Error( `${ side }: subject root ${ args.root }: ${ probe.rootCandidates || 0 } innermost matches in ${ args.container } after 30 s (need 1)` );
			err.parity = { scope: 'render', key: 'root', kind: 'root-count', side, count: probe.rootCandidates || 0 };
			throw err;
		}
		await new Promise( ( r ) => setTimeout( r, 250 ) );
	}
	const glyphArgs = { ...args, glyphOnly: true };
	let prev = null;
	let glyphInvalidated = false;
	const fontFailures = new Set();
	const fontUndeclared = new Set();
	const fontSynthesized = new Set();
	const cssImages = new Set();
	for ( let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++ ) {
		const images = await frame.evaluate( settleCssImages, { imageTimeout: args.imageTimeout } );
		if ( images.unloaded.length ) throw unloadedImage( side, images.unloaded );
		images.urls.forEach( ( u ) => cssImages.add( u ) );
		const fonts = await frame.evaluate( settleFonts, { webfonts: args.webfonts } );
		fonts.failed.forEach( ( f ) => fontFailures.add( f ) );
		fonts.undeclared.forEach( ( f ) => fontUndeclared.add( f ) );
		( fonts.synthesized || [] ).forEach( ( f ) => fontSynthesized.add( f ) );
		let probe;
		let png;
		if ( args.requireGlyphSymbol ) {
			try {
				const ready = await frame.waitForFunction( stampAndProbe, glyphArgs, { timeout: 10000 } );
				await ready.dispose();
			} catch ( error ) {
				if ( error.name !== 'TimeoutError' ) throw error;
				throw unresolvedGlyph( side );
			}
			const capture = await captureGlyphFrame( frame, args );
			glyphInvalidated = ! capture;
			if ( glyphInvalidated ) {
				prev = null;
				continue;
			}
			( { probe, png } = capture );
		} else {
			probe = await frame.evaluate( stampAndProbe, args );
			if ( ! probe.rootFound ) throw new Error( `${ side }: subject root ${ args.root } went away during capture` );
			png = probe.box.width && probe.box.height ? await locate().screenshot( screenshotOptions ) : Buffer.alloc( 0 );
		}
		const empty = ! probe.box.width || ! probe.box.height;
		const sig = JSON.stringify( probe.nodes ) + JSON.stringify( probe.masks );
		if ( prev && prev.sig === sig && prev.png.equals( png ) ) {
			let originSample;
			const canvasSamples = [];
			if ( args.root === '.wp-block-xfn-relationship-directory' ) {
				const target = locate();
				const page = target.page();
				const nodes = side === 'editor' ? [ page.locator( CANVAS ), target ] : [ target ];
				const restore = [];
				try {
					for ( const node of nodes ) {
						const style = await node.getAttribute( 'style' );
						restore.unshift( { node, style } );
						const rect = await node.evaluate( ( el ) => {
							const before = el.getBoundingClientRect().top;
							const css = getComputedStyle( el );
							const top = css.position === 'static' ? 0 : parseFloat( css.top ) || 0;
							if ( css.position === 'static' ) el.style.position = 'relative';
							el.style.top = ( top + Math.ceil( before / 8 ) * 8 - before ) + 'px';
							return { before, after: el.getBoundingClientRect().top, scroll: window.scrollY };
						} );
						console.log( 'Directory local coordinates', side, JSON.stringify( rect ) );
					}
					if ( side === 'front' ) await isolateArticleCornerStar( page );
					originSample = await target.screenshot( screenshotOptions );
					const field = target.locator( '.xfn-directory__search-input' );
					const box = await field.boundingBox();
					const paint = await field.evaluate( ( el ) => {
						const css = getComputedStyle( el );
						return { border: css.borderTop, background: css.backgroundColor, shadow: css.boxShadow, transform: css.transform, scale: window.visualViewport.scale, scroll: window.scrollY };
					} );
					const viewport = readPng( await page.screenshot( screenshotOptions ) );
					const element = readPng( originSample );
					function rows( image, x, y, start ) {
						const colors = [];
						for ( let offset = start; offset < 8; offset++ ) {
							const i = 4 * ( ( y + offset ) * image.width + x );
							colors.push( image.data.toString( 'hex', i, i + 3 ) );
						}
						return colors;
					}
					const x = Math.round( box.x * dpr ) + 80;
					const y = Math.round( box.y * dpr );
					console.log( 'Directory border', side, JSON.stringify( { box, paint, dpr, x, y, viewport: rows( viewport, x, y, -3 ), element: rows( element, 80, 0, 0 ) } ) );
					if ( dpr > 1 && side === 'editor' ) {
						const canvas = nodes[ 0 ];
						const shift = await canvas.evaluate( el => parseFloat( el.style.top ) );
						const parents = await canvas.evaluate( el => {
							const list = [];
							for ( let p = el.parentElement; p; p = p.parentElement ) {
								const css = getComputedStyle( p );
								list.push( { cls: p.className, y: p.getBoundingClientRect().y, position: css.position, overflow: css.overflow, transform: css.transform } );
							}
							return list;
						} );
						console.log( 'Directory parents', shift, JSON.stringify( parents ) );
						await canvas.evaluate( ( el, value ) => el.style.top = value + 'px', shift - 2 );
						let node = canvas;
						for ( const [ i, parent ] of parents.entries() ) {
							node = node.locator( '..' );
							if ( parent.y === 0 ) continue;
							const saved = await node.getAttribute( 'style' );
							try {
								await node.evaluate( el => {
									const css = getComputedStyle( el );
									const top = css.position === 'static' ? 0 : parseFloat( css.top ) || 0;
									if ( css.position === 'static' ) el.style.position = 'relative';
									el.style.top = ( top + 2 ) + 'px';
								} );
								const rect = await field.boundingBox();
								if ( JSON.stringify( rect ) !== JSON.stringify( box ) ) {
									console.log( 'Directory shifted field', i, JSON.stringify( rect ) );
									continue;
								}
								const plane = readPng( await page.screenshot( screenshotOptions ) );
								console.log( 'Directory ancestor', i, JSON.stringify( { parent, rect, pixels: rows( plane, x, y, -3 ) } ) );
								canvasSamples.push( { i, png: await target.screenshot( screenshotOptions ) } );
							} finally {
								await node.evaluate( ( el, value ) => {
									if ( value === null ) el.removeAttribute( 'style' );
									else el.setAttribute( 'style', value );
								}, saved );
							}
						}
					}
				} finally {
					for ( const { node, style } of restore ) {
						await node.evaluate( ( el, value ) => {
							if ( value === null ) el.removeAttribute( 'style' );
							else el.setAttribute( 'style', value );
						}, style );
					}
				}
			}
			return { canvasSamples, originSample, probe, png, empty, masks: scaled( probe.masks, dpr ), attempts: attempt, fontFailures: [ ...fontFailures ].sort(), fontUndeclared: [ ...fontUndeclared ].sort(), fontSynthesized: [ ...fontSynthesized ].sort(), cssImages: [ ...cssImages ].sort() };
		}
		prev = { sig, png };
	}
	if ( glyphInvalidated ) throw unresolvedGlyph( side );
	const err = new Error( `${ side }: no two consecutive captures matched in ${ MAX_ATTEMPTS } attempts` );
	err.parity = { scope: 'render', key: 'root', kind: 'unstable', side, count: MAX_ATTEMPTS };
	throw err;
}

// The theme's webfont families (theme.json fontFamilies with a fontFace), set once by run.mjs.
let WEBFONTS = [];
export const setWebfonts = ( families ) => {
	WEBFONTS = families;
};

function probeArgs( subject, extraClasses = [] ) {
	return { container: '.parity-subject', root: subject.root, keys: subject.keys || {}, masks: subject.masks || [], props: PROPS, extraClasses, webfonts: WEBFONTS, requireGlyphSymbol: subject.id === 'block-post-glyph--blog' };
}

// Did the route land on the page it asked for? A login page or a redirect can answer 200, so the status
// proves nothing: the final URL has to be the one requested and the page has to carry the post's own
// marker (front: body.postid-<id>; editor: the editor's current post ID). Returns a reason, or null.
const bare = ( u ) => {
	try {
		const x = new URL( u );
		return `${ x.origin }${ x.pathname.replace( /\/+$/, '' ) }${ x.search }`;
	} catch {
		return String( u );
	}
};
export function pageIdentity( { side, requested, final, postId, marker } ) {
	if ( side === 'front' ) {
		if ( bare( final ) !== bare( requested ) ) return `front: asked for ${ requested }, landed on ${ final }`;
		if ( marker !== postId ) return `front: ${ final } carries post marker ${ marker ?? 'none' }, not ${ postId }`;
		return null;
	}
	let u;
	try {
		u = new URL( final );
	} catch {
		return `editor: landed on ${ final }`;
	}
	if ( ! u.pathname.endsWith( '/wp-admin/post.php' ) || u.searchParams.get( 'post' ) !== String( postId ) ) return `editor: asked for post ${ postId }, landed on ${ final }`;
	if ( marker !== postId ) return `editor: the editor holds post ${ marker ?? 'none' }, not ${ postId }`;
	return null;
}
const wrongPage = ( side, reason ) => {
	const err = new Error( reason );
	err.parity = { scope: 'run', key: 'root', kind: 'wrong-page', side, count: 0 };
	return err;
};

// The front page's identity alone, for a pair whose editor side already failed: a side-specific waiver on
// the editor must not leave the front unchecked. Returns a reason, or null.
export async function frontIdentity( ctx, subject ) {
	const page = await ctx.newPage();
	try {
		const res = await page.goto( subject.link );
		if ( ! res || res.status() !== 200 ) return `front: HTTP ${ res && res.status() } for ${ subject.link }`;
		const marker = await page.evaluate( () => Number( ( /(?:^|\s)postid-(\d+)(?:\s|$)/.exec( document.body?.className || '' ) || [] )[ 1 ] ) || null );
		return pageIdentity( { side: 'front', requested: subject.link, final: page.url(), postId: subject.postId, marker } );
	} finally {
		await page.close();
	}
}

// After a failure that stopped one side (d), check the identity of the side that was never reached. The
// editor is captured first, so an editor-side failure leaves the front unchecked. probe() returns a reason
// or null. Returns a wrong-page failure, or null.
export async function otherSideIdentity( d, probe ) {
	if ( d?.side !== 'editor' ) return null;
	const reason = await probe();
	return reason ? { scope: 'run', key: 'root', kind: 'wrong-page', side: 'front', count: 0, editor: '', front: reason } : null;
}

// The single-post template can paint a star over the block crop at desktop widths.
async function isolateArticleCornerStar( page ) {
	if ( ! await page.evaluate( () => matchMedia( '(min-width: 1100px)' ).matches ) ) return;

	const selector = 'body.single .single-post__content:has(.parity-subject)';
	const article = page.locator( selector );
	const content = await article.evaluate( ( element ) => getComputedStyle( element, '::before' ).content );
	if ( content !== '"✺"' ) throw new Error( `front: expected the article corner star, got ${ content }` );

	await page.addStyleTag( { content: `${ selector }::before { visibility: hidden !important; }` } );
	const visibility = await article.evaluate( ( element ) => getComputedStyle( element, '::before' ).visibility );
	if ( visibility !== 'hidden' ) throw new Error( 'front: article corner star remained visible' );
}

export async function captureFront( ctx, url, subject, dpr, extraClasses = [] ) {
	const t0 = Date.now();
	const page = await ctx.newPage();
	try {
		const res = await page.goto( subject.link );
		if ( ! res || res.status() !== 200 ) throw new Error( `front: HTTP ${ res && res.status() } for ${ subject.link }` );
		const frontMarker = await page.evaluate( () => Number( ( /(?:^|\s)postid-(\d+)(?:\s|$)/.exec( document.body?.className || '' ) || [] )[ 1 ] ) || null );
		const frontWrong = pageIdentity( { side: 'front', requested: subject.link, final: page.url(), postId: subject.postId, marker: frontMarker } );
		if ( frontWrong ) throw wrongPage( 'front', frontWrong );
		await page.evaluate( addStill, STILL );
		try {
			await page.locator( '.parity-subject' ).first().waitFor();
		} catch {
			const err = new Error( 'front: the post printed no .parity-subject group' );
			err.parity = { scope: 'render', key: 'root', kind: 'subject-missing', side: 'front', count: 0 };
			throw err;
		}
		await page.mouse.move( 0, 0 );
		if ( subject.isolateArticleCornerStar ) await isolateArticleCornerStar( page );
		const shot = await stable( page, () => page.locator( '[data-parity-key="root"]' ), probeArgs( subject, extraClasses ), dpr, 'front' );
		const cdp = await ctx.newCDPSession( page );
		shot.painted = await paintedFonts( cdp, false, subject.id );
		shot.ms = Date.now() - t0;
		return shot;
	} catch ( e ) {
		e.shot = await page.screenshot().catch( () => null );
		throw e;
	} finally {
		await page.close();
	}
}

export async function captureEditor( ctx, url, subject, postId, dpr, { expectWrapper = false } = {} ) {
	const t0 = Date.now();
	const page = await ctx.newPage();
	try {
		await page.goto( `${ url }/wp-admin/post.php?post=${ postId }&action=edit` );
		const early = pageIdentity( { side: 'editor', requested: '', final: page.url(), postId, marker: postId } );
		if ( early ) throw wrongPage( 'editor', early );
		await page.waitForFunction( () => window.wp?.data?.select( 'core/editor' )?.getCurrentPostId() );
		const editorWrong = pageIdentity( { side: 'editor', requested: '', final: page.url(), postId, marker: await page.evaluate( () => wp.data.select( 'core/editor' ).getCurrentPostId() ) } );
		if ( editorWrong ) throw wrongPage( 'editor', editorWrong );
		ctx.lastPage = page;
		await page.evaluate( () => {
			const d = wp.data.dispatch;
			d( 'core/interface' ).disableComplementaryArea( 'core' );
			d( 'core/editor' ).setIsListViewOpened?.( false );
			d( 'core/editor' ).setIsInserterOpened?.( false );
			d( 'core/block-editor' ).clearSelectedBlock();
		} );
		const canvas = page.frameLocator( CANVAS );
		const step = async ( what, locator ) => {
			try {
				await locator.waitFor();
			} catch {
				throw new Error( `editor: waited 60 s for ${ what }` );
			}
		};
		try {
			await step( 'the subject group in the canvas', canvas.locator( '.parity-subject' ).first() );
		} catch ( error ) {
			const state = await page.evaluate( ( selector ) => {
				const frame = document.querySelector( selector );
				const doc = frame?.contentDocument;
				const groups = '.parity-subject';
				const root = '.is-style-cr-header-search';
				return {
					frame: Boolean( frame ),
					frameReady: doc?.readyState,
					frameGroups: doc?.querySelectorAll( groups ).length,
					frameSearch: doc?.querySelectorAll( root ).length,
					pageGroups: document.querySelectorAll( groups ).length,
					pageSearch: document.querySelectorAll( root ).length,
				};
			}, CANVAS ).catch( () => null );
			throw new Error( `${ error.message }: ${ JSON.stringify( state ) }` );
		}
		await step( `html[data-theme="${ ctx.scheme }"] in the canvas`, canvas.locator( `html[data-theme="${ ctx.scheme }"]` ) );
		await step( 'body[data-cr-editor-parity] (editor-parity.js)', canvas.locator( 'body[data-cr-editor-parity]' ) );
		// editor-parity.js sets the attribute before the kind terms load; wait for the classes themselves.
		if ( subject.postKind ) await step( `body.kind-${ subject.postKind } (editor-parity.js)`, canvas.locator( `body.kind-${ subject.postKind }` ) );
		await step( `body.single-format-${ subject.format || 'standard' } (editor-parity.js)`, canvas.locator( `body.single-format-${ subject.format || 'standard' }` ) );
		if ( expectWrapper ) await step( 'the format wrapper around the canvas root', canvas.locator( '[data-cr-editor-parity-wrap] [data-cr-editor-parity-root]' ) );
		try {
			await page.waitForFunction( ( sel ) => {
				const doc = document.querySelector( sel )?.contentDocument;
				return doc && ! doc.querySelector( '.components-spinner, .block-editor-warning' ) && ! doc.querySelector( '.is-selected' );
			}, CANVAS, { timeout: 60000 } );
		} catch ( e ) {
			const held = await page.evaluate( ( sel ) => {
				const doc = document.querySelector( sel )?.contentDocument;
				return doc ? { spinners: doc.querySelectorAll( '.components-spinner' ).length, warnings: [ ...doc.querySelectorAll( '.block-editor-warning' ) ].map( ( w ) => w.textContent.trim().slice( 0, 80 ) ), selected: doc.querySelectorAll( '.is-selected' ).length } : 'no canvas document';
			}, CANVAS );
			const err = new Error( `editor: canvas never settled: ${ JSON.stringify( held ) }` );
			if ( held.warnings?.length ) err.parity = { scope: 'render', key: 'root', kind: 'invalid-block', side: 'editor', count: held.warnings.length };
			throw err;
		}
		const frame = page.frame( { name: 'editor-canvas' } );
		const invalid = await frame.evaluate( () => document.querySelectorAll( '.block-editor-warning' ).length );
		if ( invalid ) throw new Error( `editor: ${ invalid } invalid block warning(s)` );
		await frame.evaluate( addStill, STILL );
		await page.mouse.move( 0, 0 );
		const shot = await stable( frame, () => canvas.locator( '[data-parity-key="root"]' ), probeArgs( subject ), dpr, 'editor' );
		const cdp = await ctx.newCDPSession( page );
		shot.painted = await paintedFonts( cdp, true, subject.id );
		shot.canvas = await frame.evaluate( () => ( {
			wrapped: Boolean( document.querySelector( '[data-cr-editor-parity-wrap]' ) ),
			wrapChain: [ ...document.querySelectorAll( '[data-cr-editor-parity-wrap], [data-cr-editor-parity-wrap] div:has([data-cr-editor-parity-root])' ) ].map( ( el ) => el.className ),
		} ) );
		shot.ms = Date.now() - t0;
		return shot;
	} catch ( e ) {
		e.shot = await page.screenshot().catch( () => null );
		throw e;
	} finally {
		await page.close();
	}
}
