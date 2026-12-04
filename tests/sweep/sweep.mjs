// `npm run sweep`: WCAG 2.2 AA sweep of every surface a logged-in author sees. See docs/testing.md.
//
//   CR_BASE_URL=http://127.0.0.1:18837 CR_SWEEP_USER=... CR_SWEEP_PASS=... npm run sweep
//
// Front end (logged out and logged in with the admin bar) at 390 and 1280 px in light, dark (the
// data-theme toggle) and dark from the OS setting; the post editor and Site Editor canvases in light
// and dark; the editor chrome (List View open) in core's light scheme, in OS dark mode (it stays
// light) and in forced colors; and every admin menu and submenu screen in light, dark (the stored
// toggle), dark from the OS and forced colors, checking that the theme's admin dark mode follows
// the stored choice and that the front end's admin-bar sheet stays out of wp-admin. Each page gets axe (WCAG 2.0/2.1/2.2 A and AA tags) and measured contrast of links,
// buttons and fields at rest, hovered (the real pointer), visited and focused (by real Tab presses),
// plus field boundaries, placeholders, focus indicators, focus that paints nothing (screenshots
// before and after) and focus hidden under sticky bars.
//
// Writes results.json and report.md to tests/output/sweep/<label>-<time>/ (CR_SWEEP_OUT).
// Exit 1 for a theme-owned failure, a failure whose owner couldn't be resolved, or a third-party
// failure that is new or worse than its entry in tests/sweep/third-party-baseline.json; else 2
// when the evidence is incomplete (a page that didn't load or answered with an unexpected status,
// a surface with no pages, a coverage cap cut a page short); else 0, with reviewed third-party
// failures still listed in the report. The password is read from the environment and never
// printed or written.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { BASE_URL, ROUTE_NAMES, assertLocalTarget, resolveRoute } from '../routes.mjs';
import { openCdp, docNode, markedNodes, forcedStyle, declOwner, nodeBy, isThemeOwner, themeLayoutRule, themeSheets, coverRule } from './cdp.mjs';
import { loadBaseline } from './report.mjs';
import { identityProblem } from './identity.mjs';

assertLocalTarget();

const here = path.dirname( fileURLToPath( import.meta.url ) );
const root = path.resolve( here, '..', '..' );
const axeSource = fs.readFileSync( createRequire( import.meta.url ).resolve( 'axe-core/axe.min.js' ), 'utf8' );
const probeSource = fs.readFileSync( path.join( here, 'probe.js' ), 'utf8' );
const env = process.env;
const LABEL = ( env.CR_SWEEP_LABEL || new URL( BASE_URL ).port || 'site' ).replace( /[^\w.-]+/g, '-' );
const OUT = env.CR_SWEEP_OUT || path.join( root, 'tests', 'output', 'sweep', `${ LABEL }-${ new Date().toISOString().replace( /[:.]/g, '-' ) }` );
const WORKERS = Number( env.CR_SWEEP_WORKERS || 4 );
const ONLY_SURFACES = env.CR_SWEEP_SURFACES ? env.CR_SWEEP_SURFACES.split( ',' ) : null;
const ONLY_ROUTES = env.CR_SWEEP_ROUTES ? env.CR_SWEEP_ROUTES.split( ',' ) : null;
// A regular expression over admin screen names (the page slug or the screen's file), for a partial run.
const ONLY_SCREENS = env.CR_SWEEP_SCREENS ? new RegExp( env.CR_SWEEP_SCREENS ) : null;
// Comma list of modes (light, dark, dark-os, forced-colors, forced-colors-dark), for a partial run.
const ONLY_MODES = env.CR_SWEEP_MODES ? env.CR_SWEEP_MODES.split( ',' ) : null;
const TAGS = [ 'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa' ];
// Safety nets, not sampling: a page that reaches one is cut short, and the run exits 2.
export const CAP = { collect: Number( env.CR_SWEEP_COLLECT_CAP || 1500 ), tab: Number( env.CR_SWEEP_TAB_CAP || 1500 ) };
const CANVAS = 'iframe[name="editor-canvas"]';
export const SURFACES = [ 'front-end', 'front-end-logged-in', 'post-editor-canvas', 'site-editor-canvas', 'editor-chrome', 'admin-screen' ];

// ---------------------------------------------------------------- routes and jobs
async function restJson( p ) {
	try {
		const r = await fetch( BASE_URL + p );
		return r.ok ? r.json() : null;
	} catch {
		return null;
	}
}
async function newestInKind( slug ) {
	const [ term ] = ( await restJson( `/wp-json/wp/v2/kind?slug=${ slug }&_fields=id` ) ) || [];
	if ( ! term ) {
		return null;
	}
	const [ post ] = ( await restJson( `/wp-json/wp/v2/posts?kind=${ term.id }&per_page=1&_fields=link` ) ) || [];
	return post ? new URL( post.link ).pathname : null;
}
const EXTRA = {
	'stream-note': async () => env.CR_STREAM_NOTE_PATH || newestInKind( 'note' ),
	'blog-post': async () => env.CR_BLOG_POST_PATH || newestInKind( 'article' ),
	page: async () => {
		if ( env.CR_PAGE_PATH ) {
			return env.CR_PAGE_PATH;
		}
		const [ p ] = ( await restJson( '/wp-json/wp/v2/pages?per_page=1&orderby=id&order=asc&_fields=link' ) ) || [];
		return p ? new URL( p.link ).pathname : null;
	},
	'kind-archive-with-posts': async () => env.CR_KIND_WITH_POSTS_PATH || '/kind/note/',
	search: async () => env.CR_SEARCH_PATH || '/?s=block',
	404: async () => '/cr-sweep-no-such-page/',
};

async function frontRoutes() {
	const seen = new Map();
	const skipped = [];
	for ( const name of [ ...ROUTE_NAMES, ...Object.keys( EXTRA ) ] ) {
		if ( ONLY_ROUTES && ! ONLY_ROUTES.includes( name ) ) {
			continue;
		}
		const p = name in EXTRA ? await EXTRA[ name ]() : await resolveRoute( name );
		if ( ! p ) {
			skipped.push( { name, reason: 'no path on this site' } );
			continue;
		}
		if ( seen.has( p ) ) {
			seen.get( p ).aliases.push( name );
			continue;
		}
		const status = await fetch( BASE_URL + p, { redirect: 'manual' } ).then( ( r ) => r.status ).catch( () => null );
		if ( status === 404 && name !== '404' ) {
			skipped.push( { name, path: p, reason: '404 here; the 404 route covers that template' } );
			continue;
		}
		seen.set( p, { name, path: p, status, aliases: [] } );
	}
	return { routes: [ ...seen.values() ], skipped };
}

const MODES = {
	light: { colorScheme: 'light', stored: 'light' },
	dark: { colorScheme: 'dark', stored: 'dark' },
	'dark-os': { colorScheme: 'dark', stored: null },
	'forced-colors': { colorScheme: 'light', stored: 'light', forced: true },
	'forced-colors-dark': { colorScheme: 'dark', stored: 'dark', forced: true },
};

// ---------------------------------------------------------------- page work
// Parks the pointer off the page, as the published-page capture does (tests/baseline, PR #406).
// The old park, (0, bottom of the viewport), sat on an admin menu item, whose hover intent opened
// its flyout over the content: on the Post Kinds screens Yoast's flyout covered the focused
// control, and the focus screenshots matched. The move inside the document is the mouseout; the
// wait outlasts hover intent's 180 ms close timeout.
async function parkPointer( page, wait = 400 ) {
	await page.mouse.move( -1, -1 );
	if ( wait ) {
		await page.waitForTimeout( wait );
	}
}
async function settle( page ) {
	await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
	await page.evaluate( () => document.fonts && document.fonts.ready ).catch( () => {} );
	await page.waitForTimeout( 400 );
}

function scOf( tags ) {
	const t = ( tags || [] ).find( ( x ) => /^wcag\d{3,4}$/.test( x ) );
	return t ? t.replace( /^wcag(\d)(\d)(\d+)$/, '$1.$2.$3' ) : '';
}

async function runAxe( target, isCanvas ) {
	await target.addScriptTag( { content: axeSource } );
	return target.evaluate( async ( [ tags, canvasSel, isCanvasDoc ] ) => {
		const context = isCanvasDoc ? document : { exclude: [ [ canvasSel ] ] };
		const r = await window.axe.run( context, { runOnly: { type: 'tag', values: tags }, resultTypes: [ 'violations', 'incomplete' ], iframes: false } );
		let n = 0;
		const pack = ( v ) => ( {
			id: v.id,
			impact: v.impact,
			tags: v.tags,
			help: v.help,
			nodes: v.nodes.slice( 0, 25 ).map( ( node ) => {
				const sel = node.target[ node.target.length - 1 ];
				let mark = null;
				try {
					const el = document.querySelector( sel );
					if ( el ) {
						mark = String( n++ );
						el.setAttribute( 'data-cr-sweep-a', mark );
					}
				} catch {}
				const d = ( node.any[ 0 ] || {} ).data || {};
				const owner = ( () => {
					const el = mark && document.querySelector( `[data-cr-sweep-a="${ mark }"]` );
					if ( ! el ) {
						return null;
					}
					// Core chrome on every admin screen: menu, toolbar, footer, Screen Options.
					if ( el.closest( '#wpadminbar, #adminmenumain, #wpfooter, #screen-meta, #screen-meta-links' ) ) {
						return 'core';
					}
					if ( el.closest( '[class*="yoast"], [id*="yoast"], [class*="wpseo"], [id*="wpseo"]' ) ) {
						return 'plugin:wordpress-seo';
					}
					if ( el.closest( '[class*="post-kinds"], [class*="pkiw"], [id*="pkiw"]' ) ) {
						return 'plugin:post-kinds-for-indieweb';
					}
					return null;
				} )();
				return { target: node.target.join( ' >>> ' ), mark, owner, html: node.html.slice( 0, 160 ), ratio: d.contrastRatio, fg: d.fgColor, bg: d.bgColor, expected: d.expectedContrastRatio, summary: ( node.failureSummary || '' ).slice( 0, 240 ) };
			} ),
		} );
		return { violations: r.violations.map( pack ), incomplete: r.incomplete.filter( ( v ) => v.id === 'color-contrast' ).map( ( v ) => ( { id: v.id, count: v.nodes.length, sample: v.nodes.slice( 0, 3 ).map( ( x ) => x.target.join( ' >>> ' ) ) } ) ) };
	}, [ TAGS, CANVAS, !! isCanvas ] );
}

async function frameOf( page ) {
	const handle = await page.waitForSelector( CANVAS, { timeout: 60000 } );
	const frame = await handle.contentFrame();
	await frame.waitForSelector( '.is-root-container, .block-editor-block-list__layout', { timeout: 60000 } );
	return frame;
}

async function dismissEditorModals( page ) {
	await page.evaluate( () => {
		try {
			const p = window.wp?.data?.dispatch( 'core/preferences' );
			[ 'core/edit-post', 'core/edit-site', 'core' ].forEach( ( scope ) => p?.set( scope, 'welcomeGuide', false ) );
			p?.set( 'core', 'welcomeGuide', false );
			window.wp?.data?.dispatch( 'core/edit-post' )?.disableComplementaryArea?.( 'core' );
		} catch {}
	} ).catch( () => {} );
	for ( let k = 0; k < 3; k++ ) {
		const modal = await page.$( '.components-modal__screen-overlay' );
		if ( ! modal ) {
			break;
		}
		await page.keyboard.press( 'Escape' );
		await page.waitForTimeout( 300 );
	}
}

function required( large ) {
	return large ? 3 : 4.5;
}

export async function focusPaints( page, rect0, at0 ) {
	// The area to capture (the element and every box whose indicator changed) moves with the element:
	// focus scrolled the page, and core's sticky admin menu moves itself after that scroll, so the
	// area read at the Tab press can point at pixels the element has left.
	await page.waitForTimeout( 100 );
	const now = at0 ? await page.evaluate( () => {
		const r = document.activeElement?.getBoundingClientRect();
		return r && r.width ? { x: r.left, y: r.top } : null;
	} ).catch( () => null ) : null;
	const rect = now ? { ...rect0, x: rect0.x + now.x - at0.x, y: rect0.y + now.y - at0.y } : rect0;
	const vp = page.viewportSize();
	const x = Math.max( 0, Math.floor( rect.x - 12 ) );
	const y = Math.max( 0, Math.floor( rect.y - 12 ) );
	const clip = { x, y, width: Math.min( vp.width, Math.ceil( rect.x + rect.width + 12 ) ) - x, height: Math.min( vp.height, Math.ceil( rect.y + rect.height + 12 ) ) - y };
	if ( clip.width < 1 || clip.height < 1 ) {
		return null;
	}
	try {
		const shot = () => page.screenshot( { clip, animations: 'disabled', caret: 'hide' } );
		const on = await shot();
		await page.evaluate( () => {
			window.__crSweepFocused = document.activeElement;
			document.activeElement.blur();
		} );
		const off = await shot();
		await page.evaluate( () => window.__crSweepFocused?.focus( { preventScroll: true } ) );
		if ( ! on.equals( off ) ) {
			return true;
		}
		// Five pages at a time on one PHP server, a focus ring can land after the first capture: look
		// again once before calling it a focus that paints nothing.
		await page.waitForTimeout( 150 );
		const again = await shot();
		await page.evaluate( () => document.activeElement.blur() );
		await page.waitForTimeout( 150 );
		const offAgain = await shot();
		await page.evaluate( () => window.__crSweepFocused?.focus( { preventScroll: true } ) );
		return ! again.equals( offAgain );
	} catch {
		return null;
	}
}

// Block client ids (also inside List View row ids), React useId values (`:r6:`, escaped
// `\\:r6\\:`) and Plupload's input ids (`#html5_1k8…`) change on every load, and the admin
// dark mode's own marks (data-cr-surface, data-cr-ink, data-cr-opaque) exist only in dark mode,
// so the baseline and the light-mode comparison key on a selector without them.
export function normalizeSelector( selector ) {
	return String( selector || '' )
		.replace( /\[data-cr-(?:surface|surface-state|ink|opaque)(?:="[^"]*")?\]/g, '' )
		.replace( /#html5_[0-9a-z]+/g, '[id^="html5_"]' )
		.replace( /#block-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '[id^="block-"]' )
		.replace( /\\:r[0-9a-z]+\\:/g, '\\:r*\\:' )
		.replace( /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '*' );
}

function observeMenuFocus() {
	const menu = document.getElementById( 'adminmenuwrap' );
	const events = [];
	let dropped = 0;
	const record = ( type, target ) => {
		if ( events.length >= 3000 ) {
			dropped++;
			return;
		}
		events.push( {
			type,
			time: performance.now(),
			fid: target?.__crFid ?? null,
			menuItem: target?.id || target?.closest?.( 'li[id]' )?.id || null,
			inMenu: menu.contains( target ),
			scrollY: window.scrollY,
			menuPosition: menu.style.position,
			menuTop: menu.style.top,
			menuBottom: menu.style.bottom,
			sticky: document.body.classList.contains( 'sticky-menu' ),
		} );
	};
	const focus = ( event ) => record( event.type, event.target );
	const scroll = () => record( 'scroll', document.activeElement );
	const observer = new MutationObserver( () => record( 'menu-style', document.activeElement ) );
	observer.observe( menu, { attributes: true, attributeFilter: [ 'style' ] } );
	observer.observe( document.body, { attributes: true, attributeFilter: [ 'class' ] } );
	document.addEventListener( 'focusin', focus, true );
	document.addEventListener( 'focusout', focus, true );
	window.addEventListener( 'scroll', scroll, { capture: true, passive: true } );
	record( 'start', document.activeElement );
	window.__crSweepFinishMenuTrace = () => {
		observer.disconnect();
		document.removeEventListener( 'focusin', focus, true );
		document.removeEventListener( 'focusout', focus, true );
		window.removeEventListener( 'scroll', scroll, true );
		delete window.__crSweepFinishMenuTrace;
		return { events, dropped };
	};
}

export async function measurePage( page, job ) {
	const res = { ...job, failures: [], review: [], stats: {} };
	const traceKindFocus = job.route === 'edit-tags-taxonomy=kind' && job.mode === 'dark'
		&& process.env.CR_SWEEP_LABEL?.startsWith( 'dark-full-6-' );
	if ( traceKindFocus ) {
		res.menuFocusTrace = [];
	}
	const canvasSurface = /canvas$/.test( job.surface );
	const forced = /^forced-colors/.test( job.mode );
	let target = page;
	if ( job.editor ) {
		await dismissEditorModals( page );
		const frame = await frameOf( page );
		await page.waitForTimeout( 800 );
		if ( job.surface === 'editor-chrome' ) {
			// List View is where main's admin.css left near-white labels on a white panel in OS dark mode.
			await page.evaluate( () => window.wp?.data?.dispatch( 'core/editor' )?.setIsListViewOpened?.( true ) ).catch( () => {} );
			res.listView = !! ( await page.waitForSelector( '.editor-list-view-sidebar, .block-editor-list-view-tree', { timeout: 10000 } ).catch( () => null ) );
		}
		if ( canvasSurface ) {
			target = frame;
			res.canvasTheme = await frame.evaluate( () => document.documentElement.getAttribute( 'data-theme' ) );
		}
	}
	res.dataTheme = await page.evaluate( () => document.documentElement.getAttribute( 'data-theme' ) );
	res.adminScheme = await page.evaluate( () => document.documentElement.getAttribute( 'data-cr-admin-scheme' ) );
	res.adminWrap = await page.evaluate( () => !! document.getElementById( 'wpwrap' ) );
	res.adminDarkScreen = await page.evaluate( () => document.body.classList.contains( 'cr-admin-dark' ) );
	await target.addScriptTag( { content: probeSource } );

	// axe
	const axe = await runAxe( target, canvasSurface );
	for ( const v of axe.violations ) {
		for ( const n of v.nodes ) {
			res.failures.push( { check: `axe:${ v.id }`, impact: v.impact, sc: scOf( v.tags ), selector: n.target, mark: n.mark, axeOwner: n.owner, ratio: n.ratio, required: n.expected, fg: n.fg, bg: n.bg, note: v.help, html: n.html } );
		}
	}
	for ( const i of axe.incomplete ) {
		res.review.push( { check: 'axe:color-contrast (needs review)', count: i.count, sample: i.sample } );
	}

	// interactive elements at rest, hovered and visited
	const items = await target.evaluate( ( cap ) => window.__crSweep.collect( cap ), CAP.collect );
	res.stats.interactive = items.length;
	res.limits = [];
	res.cutoffs = [];
	if ( job.surface === 'editor-chrome' && ! res.listView ) {
		res.cutoffs.push( 'List View did not open, so its labels were not measured' );
	}
	if ( items.length >= CAP.collect ) {
		res.cutoffs.push( `collect cap (${ CAP.collect }) hit: controls past it were not measured` );
	}
	const session = await openCdp( page );
	const docId = await docNode( session, canvasSurface ? CANVAS : null );
	const ids = await markedNodes( session, docId, 'data-cr-sweep-i' );
	const frameBox = canvasSurface ? await ( await page.$( CANVAS ) ).boundingBox() : { x: 0, y: 0 };
	// Text contrast hovered and visited. Hover uses the real pointer: the element is scrolled into view,
	// the mouse rests on it and the text, its fill and every fill behind it are read live, so a :hover
	// rule on the element or a parent counts. A control something else covers gets :hover forced on it
	// and every ancestor, as the pointer would, and is measured the same way. A control parked off
	// screen (a skip link) is not hovered alone: it shows only when focused, so the Tab pass measures
	// it focused under the pointer. :visited stays hidden from page scripts, so it is forced through
	// DevTools on the element and measured over the resting background behind it.
	const states = forced ? [] : [ [ 'hover', ( it ) => it.text ], [ 'visited', ( it ) => it.link && it.text ] ];
	const offscreen = new Map();
	const covered = [];
	const judge = async ( it, nodeId, state, m, live ) => {
		if ( ! m ) {
			res.review.push( { check: `contrast:${ state } (image or gradient behind)`, selector: it.selector } );
			return;
		}
		if ( m.ratio < required( it.large ) ) {
			const fail = { check: `contrast:${ state }`, sc: '1.4.3', selector: it.selector, label: it.label, i: it.i, state, ratio: m.ratio, required: required( it.large ), fg: m.fg, bg: m.bg, bgFrom: m.bgFrom };
			if ( live ) {
				// Owners now, while :hover still holds on the element and its ancestors.
				fail.fgSource = await declOwner( session, nodeId, 'color' ).catch( () => null );
				const bgNode = m.bgMark ? await nodeBy( session, docId, `[data-cr-sweep-b="${ m.bgMark }"]` ) : null;
				fail.bgSource = bgNode ? await declOwner( session, bgNode, 'background-color' ).catch( () => null ) : null;
				fail.ownersLive = true;
			}
			res.failures.push( fail );
		} else if ( m.worst < required( it.large ) ) {
			res.review.push( { check: `contrast:${ state } over a gradient stop`, selector: it.selector, ratio: m.worst } );
		}
	};
	const forceChain = async ( i, on ) => {
		if ( on ) {
			await target.evaluate( ( n ) => window.__crSweep.markChain( n ), i );
		}
		const chain = await markedNodes( session, docId, 'data-cr-sweep-h' ).catch( () => new Map() );
		for ( const nodeId of chain.values() ) {
			await session.cdp.send( 'CSS.forcePseudoState', { nodeId, forcedPseudoClasses: on ? [ 'hover' ] : [] } ).catch( () => {} );
		}
		return chain.size;
	};
	for ( const [ state, wanted ] of states ) {
		let count = 0;
		for ( const it of items.filter( wanted ) ) {
			const nodeId = ids.get( String( it.i ) );
			if ( ! nodeId ) {
				continue;
			}
			if ( state === 'visited' ) {
				count++;
				const style = await forcedStyle( session, nodeId, [ 'visited' ] ).catch( () => null );
				if ( style ) {
					await judge( it, nodeId, state, await target.evaluate( ( [ info, st ] ) => window.__crSweep.stateRatio( info, st ), [ it, style ] ), false );
				}
				continue;
			}
			const pt = await target.evaluate( ( i ) => window.__crSweep.hoverPoint( i ), it.i );
			if ( ! pt ) {
				continue;
			}
			if ( pt.offscreen ) {
				offscreen.set( String( it.i ), { selector: it.selector, at: pt.at } );
				continue;
			}
			count++;
			if ( ! pt.covered ) {
				await page.mouse.move( pt.x + frameBox.x, pt.y + frameBox.y );
				await judge( it, nodeId, state, await target.evaluate( ( i ) => window.__crSweep.liveRatio( i ), it.i ), true );
				continue;
			}
			covered.push( `${ it.selector } under ${ pt.by }` );
			await parkPointer( page, 0 );
			if ( await forceChain( it.i, true ) ) {
				try {
					await judge( it, nodeId, state, await target.evaluate( ( i ) => window.__crSweep.liveRatio( i ), it.i ), true );
				} finally {
					await forceChain( it.i, false );
				}
			}
		}
		res.stats[ state ] = count;
	}
	if ( covered.length ) {
		res.limits.push( `hover forced on the element and its ancestors for ${ covered.length } covered controls` );
		res.covered = covered;
	}
	await parkPointer( page );
	if ( ! forced ) {
		for ( const it of items.filter( ( x ) => x.field ) ) {
			for ( const f of await target.evaluate( ( info ) => window.__crSweep.fieldChecks( info ), it ) ) {
				if ( f.ratio < f.required ) {
					res.failures.push( { ...f, selector: it.selector, label: it.label, i: it.i } );
				}
			}
		}
	}

	// real Tab traversal (not inside the editor canvas, where focus belongs to the block editor)
	if ( canvasSurface ) {
		res.limits.push( 'Tab traversal skipped inside the editor canvas' );
	} else {
		await page.evaluate( () => {
			document.activeElement?.blur?.();
			window.scrollTo( 0, 0 );
		} );
		if ( traceKindFocus ) {
			await page.evaluate( observeMenuFocus );
		}
		const cap = CAP.tab;
		const seen = new Set();
		const focusHovered = new Set();
		let first = null;
		let stops = 0;
		let f = 0;
		let k = 0;
		let cycled = false;
		let prev = null;
		let held = 0;
		const traps = new Set();
		// A focus loop that doesn't come back to the first stop (a dialog that contains focus)
		// never ends the scan the usual way: after LOOP presses with no new stop, Escape, the way
		// out of a dialog; LOOP more with no new stop and WCAG 2.1.2 fails on the loop, which ends
		// the scan as a cycle does.
		const LOOP = 200;
		let lastNew = 0;
		let escaped = false;
		const recent = [];
		// Exits. Focus leaving the page and coming back to the first stop is a full cycle. Coming back
		// to any earlier stop without leaving the page is a loop: Escape once, the way out of a
		// dialog, then WCAG 2.1.2 fails if focus loops again with controls left unreached. A cycle
		// that ends with controls Tab never reached, or focus that stays off the page, cuts the
		// scan short: a run problem that names them.
		let leftPage = false;
		let offPage = 0;
		let loopEscaped = false;
		let loopSize = 0;
		let lastKey = null;
		const order = [];
		for ( ; k < cap; k++ ) {
			await page.keyboard.press( 'Tab' );
			let s = await page.evaluate( ( fc ) => window.__crSweep.focusState( fc ), forced ).catch( () => ( { none: true } ) );
			// A control that keeps Tab (a code editor indents with it) holds focus, so focus never
			// cycles and the run ran into the cap. After 4 presses on one stop: Escape then Tab, the
			// usual way out of an editor; else WCAG 2.1.2 fails there and focus moves on by script.
			held = ! s.none && s.fid && s.fid === prev ? held + 1 : 0;
			prev = s.none ? null : s.fid;
			if ( held >= 4 && ! traps.has( s.fid ) ) {
				traps.add( s.fid );
				const trapped = s;
				await page.keyboard.press( 'Escape' );
				await page.keyboard.press( 'Tab' );
				s = await page.evaluate( ( fc ) => window.__crSweep.focusState( fc ), forced ).catch( () => ( { none: true } ) );
				if ( ! s.none && s.fid === trapped.fid ) {
					res.failures.push( { check: 'keyboard-trap', sc: '2.1.2', selector: trapped.selector, label: trapped.label, note: 'Tab, and Escape then Tab, keep focus here' } );
					await page.evaluate( () => {
						const all = [ ...document.querySelectorAll( 'a[href], button, input, select, textarea, summary, [tabindex]' ) ]
							.filter( ( e ) => e.tabIndex >= 0 && ! e.disabled && e.getClientRects().length );
						const at = all.indexOf( document.activeElement );
						( all[ at + 1 ] || all[ 0 ] )?.focus();
					} );
					s = await page.evaluate( ( fc ) => window.__crSweep.focusState( fc ), forced ).catch( () => ( { none: true } ) );
				} else {
					res.limits.push( `Tab stayed on ${ trapped.selector } for 5 presses; Escape then Tab left it` );
				}
				held = 0;
				prev = s.none ? null : s.fid;
			}
			if ( ! s.none && ! s.iframe ) {
				recent.push( s.selector );
				if ( recent.length > LOOP ) {
					recent.shift();
				}
			}
			if ( k - lastNew >= LOOP ) {
				const loop = [ ...new Set( recent ) ];
				if ( ! escaped ) {
					escaped = true;
					lastNew = k;
					await page.keyboard.press( 'Escape' );
					res.limits.push( `focus looped through ${ loop.length } stops for ${ LOOP } presses without returning to the first; pressed Escape` );
					continue;
				}
				res.failures.push( { check: 'keyboard-trap', sc: '2.1.2', selector: recent[ recent.length - 1 ] || '', note: `Tab loops through ${ loop.length } stops and Escape doesn't leave: ${ loop.slice( 0, 6 ).join( ' | ' ) }` } );
				cycled = true;
				break;
			}
			if ( s.none ) {
				leftPage = true;
				if ( ++offPage >= 5 ) {
					res.cutoffs.push( `focus left the page after ${ stops } stops and didn't come back in 5 presses` );
					break;
				}
				continue;
			}
			offPage = 0;
			if ( s.iframe ) {
				continue;
			}
			let key = s.fid;
			// The same stop twice running is a control keeping Tab (handled above), except the first
			// stop: on a page with one control Tab wraps straight back to it.
			if ( seen.has( key ) && ( key !== lastKey || key === first ) ) {
				if ( key === first && leftPage ) {
					cycled = true;
					break;
				}
				const left = await page.evaluate( () => window.__crSweep.unvisited() ).catch( () => ( { count: 0, sample: [] } ) );
				loopSize = loopEscaped ? loopSize : order.length - order.indexOf( key );
				if ( ! left.count ) {
					res.limits.push( `focus came back to ${ s.selector } without leaving the page, with every control reached` );
					cycled = true;
					break;
				}
				if ( loopEscaped ) {
					res.failures.push( { check: 'keyboard-trap', sc: '2.1.2', selector: s.selector, label: s.label, note: `Tab loops through ${ loopSize } stops without leaving the page, and Escape doesn't leave; ${ left.count } controls never reached: ${ left.sample.join( ' | ' ) }` } );
					cycled = true;
					break;
				}
				loopEscaped = true;
				res.limits.push( `Tab came back to ${ s.selector } after ${ loopSize } stops without leaving the page, ${ left.count } controls unreached; pressed Escape` );
				await page.keyboard.press( 'Escape' );
				s = await page.evaluate( ( fc ) => window.__crSweep.focusState( fc ), forced ).catch( () => ( { none: true } ) );
				if ( s.none || s.iframe || seen.has( s.fid ) ) {
					lastKey = s.none ? null : s.fid;
					continue;
				}
				key = s.fid;
			}
			lastKey = key;
			first = first || key;
			if ( seen.has( key ) ) {
				continue;
			}
			seen.add( key );
			order.push( key );
			lastNew = k;
			leftPage = false;
			loopEscaped = false;
			stops++;
			const fails = [];
			if ( s.text && s.text.ratio < required( s.large ) ) {
				fails.push( { check: 'contrast:focus', sc: '1.4.3', ratio: s.text.ratio, required: required( s.large ), fg: s.text.fg, bg: s.text.bg, bgFrom: s.text.bgFrom } );
			}
			// Screenshots of the element and 12px around it, focused and blurred: identical pixels mean
			// the focus paints nothing, whatever the computed styles say.
			const paints = s.clipped || s.offscreen ? null : await focusPaints( page, s.rect, s.at );
			if ( traceKindFocus ) {
				res.menuFocusTrace.push( { tab: k, fid: s.fid, selector: s.selector, at: s.at, offscreen: s.offscreen, coveredBy: s.coveredBy, paints } );
			}
			if ( s.clipped || s.offscreen ) {
				fails.push( { check: 'focus-visible', sc: '2.4.7', note: s.clipped ? 'focused element has no size' : 'focused element is outside the viewport', inAdminBar: s.inAdminBar } );
			} else if ( paints === false ) {
				fails.push( { check: 'focus-visible', sc: '2.4.7', note: 'nothing changes on focus (screenshots match)', noVisibleChange: true, inAdminBar: s.inAdminBar } );
			} else if ( ! s.indicators.length ) {
				res.review.push( { check: 'focus changes pixels but no measurable indicator', selector: s.selector } );
			} else if ( ! forced ) {
				const best = s.indicators.reduce( ( a, b ) => ( ( b.ratio || 0 ) > ( a.ratio || 0 ) ? b : a ) );
				if ( best.ratio !== null && best.ratio < 3 && ! s.inactive ) {
					fails.push( { check: 'focus-indicator-contrast', sc: '1.4.11', ratio: best.ratio, required: 3, fg: best.color, bg: best.against, note: `${ best.kind } on ${ best.where }`, indicator: best.kind } );
				}
			}
			if ( s.obscured ) {
				fails.push( { check: 'focus-obscured', sc: '2.4.11', note: `covered by ${ s.coveredBy }`, inAdminBar: s.inAdminBar, coverFid: s.coverFid } );
			}
			// A control parked off screen at rest shows when focused: measure it focused, under the
			// real pointer, against the background it shows on then.
			if ( s.i !== null && offscreen.has( s.i ) && ! focusHovered.has( s.i ) && ! forced ) {
				const pt = await page.evaluate( ( i ) => window.__crSweep.hoverPoint( i ), s.i );
				if ( pt && ! pt.offscreen && ! pt.covered ) {
					focusHovered.add( s.i );
					await page.mouse.move( pt.x, pt.y );
					const m = await page.evaluate( ( i ) => window.__crSweep.liveRatio( i ), s.i );
					const item = items.find( ( x ) => String( x.i ) === s.i );
					if ( m && item?.text && m.ratio < required( s.large ) ) {
						const nodeId = ids.get( s.i );
						const bgNode = m.bgMark ? await nodeBy( session, docId, `[data-cr-sweep-b="${ m.bgMark }"]` ) : null;
						fails.push( { check: 'contrast:focus+hover', sc: '1.4.3', ratio: m.ratio, required: required( s.large ), fg: m.fg, bg: m.bg, bgFrom: m.bgFrom, fgSource: nodeId ? await declOwner( session, nodeId, 'color' ).catch( () => null ) : null, bgSource: bgNode ? await declOwner( session, bgNode, 'background-color' ).catch( () => null ) : null, ownersLive: true } );
					}
					await parkPointer( page );
				}
			}
			if ( fails.length ) {
				const mark = String( f++ );
				await page.evaluate( ( m ) => {
					document.activeElement?.setAttribute( 'data-cr-sweep-f', m );
					window.__crSweep.markLayout( m );
				}, mark );
				fails.forEach( ( x ) => res.failures.push( { ...x, selector: s.selector, label: s.label, fmark: mark, state: 'focus' } ) );
			}
		}
		if ( traceKindFocus ) {
			res.menuFocusEvents = await page.evaluate( () => window.__crSweepFinishMenuTrace() );
		}
		res.stats.tabStops = stops;
		res.stats.focusHovered = focusHovered.size;
		if ( cycled ) {
			const left = await page.evaluate( () => window.__crSweep.unvisited() ).catch( () => ( { count: 0, sample: [] } ) );
			res.stats.unreached = left.count;
			if ( left.count && ! res.failures.some( ( x ) => x.check === 'keyboard-trap' ) ) {
				res.cutoffs.push( `Tab cycled after ${ stops } stops with ${ left.count } controls never reached: ${ left.sample.join( ' | ' ) }` );
			}
		}
		if ( k >= cap && ! cycled ) {
			res.cutoffs.push( `Tab cap (${ cap }) hit before focus cycled: ${ seen.size } distinct stops, the last at ${ recent.slice( -3 ).join( ' | ' ) || 'none' }` );
		}
		const unseen = [ ...offscreen.keys() ].filter( ( i ) => ! focusHovered.has( i ) );
		if ( unseen.length ) {
			res.limits.push( `${ unseen.length } off-screen controls never shown by focus, so never hovered` );
			res.offscreenUnmeasured = unseen.map( ( i ) => offscreen.get( i ) );
		}
	}
	if ( canvasSurface && offscreen.size ) {
		res.limits.push( `${ offscreen.size } off-screen controls in the canvas not hovered (no Tab traversal there)` );
	}

	// owners: which stylesheet set the failing color, outline or border
	await attachOwners( session, res, canvasSurface, page );
	// A focus that paints nothing on a stop something covers: the cover hides any indicator, so
	// the failure belongs to whoever owns the cover, not to whoever styled the indicator.
	for ( const f of res.failures ) {
		const cover = f.noVisibleChange && f.fmark !== undefined && res.failures.find( ( x ) => x.check === 'focus-obscured' && x.fmark === f.fmark );
		if ( cover ) {
			f.owner = cover.owner;
			f.ownerBy = 'obscured';
			f.ownerUnresolved = cover.ownerUnresolved;
		}
	}
	// What of this theme's CSS the page loaded: the baseline admits a failure only from a page with none.
	res.themeSheets = await themeSheets( session ).catch( () => null );
	// admin.css styles the front end's admin bar; in wp-admin it repainted every screen (0.7.176.1).
	if ( /^(editor-chrome|admin-screen)$/.test( job.surface ) && ( res.themeSheets || [] ).some( ( x ) => /assets\/css\/admin(\.min)?\.css/.test( x ) ) ) {
		res.failures.push( { check: 'theme-admin-css', sc: '1.4.3', owner: 'theme', selector: 'link[href*="courtneyr-child/assets/css/admin.css"]', note: 'the front end\'s admin-bar sheet loads in wp-admin, where it repaints every screen' } );
	}
	// Dark mode covers allowlisted screens only (body.cr-admin-dark): core's and the owner's plugins'.
	// There the scheme follows the stored choice and the OS; on the editors and every other screen
	// nothing of the admin dark mode loads.
	const darkSheet = ( res.themeSheets || [] ).some( ( x ) => /assets\/css\/admin-dark(\.min)?\.css/.test( x ) );
	if ( /^(editor-chrome|admin-screen)$/.test( job.surface ) && res.adminWrap && ! res.adminDarkScreen && ( darkSheet || res.adminScheme ) ) {
		res.failures.push( { check: 'theme-admin-scheme', sc: '1.4.3', owner: 'theme', selector: darkSheet ? 'link[href*="courtneyr-child/assets/css/admin-dark.css"]' : 'html[data-cr-admin-scheme]', note: 'admin dark mode loads on a screen outside the allowlist' } );
	}
	if ( job.surface === 'admin-screen' && res.adminWrap && res.adminDarkScreen ) {
		const want = /dark/.test( job.mode ) ? 'dark' : 'light';
		if ( res.adminScheme !== want ) {
			res.failures.push( { check: 'theme-admin-scheme', sc: '1.4.3', owner: 'theme', selector: 'html[data-cr-admin-scheme]', note: `admin scheme is ${ res.adminScheme ?? 'unset' } in ${ job.mode } mode, expected ${ want }` } );
		}
	}
	await session.cdp.detach().catch( () => {} );
	// Block client ids change on every load; the baseline needs a selector that doesn't.
	res.failures.forEach( ( f ) => {
		f.selector = normalizeSelector( f.selector );
	} );
	return res;
}

async function attachOwners( session, res, canvasSurface, page ) {
	const lookup = {};
	const docId = await docNode( session, canvasSurface ? CANVAS : null ).catch( () => null );
	for ( const attr of [ 'data-cr-sweep-i', 'data-cr-sweep-f', 'data-cr-sweep-a' ] ) {
		lookup[ attr ] = await markedNodes( session, docId, attr ).catch( () => new Map() );
	}
	const defaultOwner = res.surface.startsWith( 'front' ) ? 'theme' : canvasSurface ? 'core' : res.screenOwner || 'core';
	// Who set the fill the text is measured on: the element's own fill in the measured state when it
	// has one, else the nearest ancestor with an opaque-enough fill, at rest. A rule for the element's
	// own transparent background says nothing about the color behind it.
	let fills = 0;
	const fillSource = async ( attr, value, nodeId, states ) => {
		if ( canvasSurface || value === undefined ) {
			return null;
		}
		if ( nodeId && states.length ) {
			const own = await declOwner( session, nodeId, 'background-color', states ).catch( () => null );
			if ( own && own.value && ! /^(transparent|none|initial|inherit|unset)$|rgba?\([^)]*,\s*0\s*\)|\/\s*0%?\s*\)/i.test( String( own.value ).trim() ) ) {
				return own;
			}
		}
		const key = `o${ fills++ }`;
		const found = await page.evaluate( ( [ a, v, k ] ) => {
			const el = document.querySelector( `[${ a }~="${ CSS.escape( v ) }"]` );
			for ( let n = el; n && n.nodeType === 1; n = n.parentElement ) {
				const m = getComputedStyle( n ).backgroundColor.match( /[\d.]+/g );
				if ( m && ( m.length < 4 || Number( m[ 3 ] ) > 0 ) ) {
					n.setAttribute( 'data-cr-sweep-o', k );
					return true;
				}
			}
			return false;
		}, [ attr, String( value ), key ] ).catch( () => false );
		const node = found ? await nodeBy( session, docId, `[data-cr-sweep-o="${ key }"]` ) : null;
		return node ? declOwner( session, node, 'background-color' ).catch( () => null ) : null;
	};
	for ( const fail of res.failures ) {
		let nodeId = null;
		let states = [];
		if ( fail.fmark !== undefined ) {
			nodeId = lookup[ 'data-cr-sweep-f' ].get( fail.fmark );
			states = [ 'focus', 'focus-visible' ];
		} else if ( fail.i !== undefined ) {
			nodeId = lookup[ 'data-cr-sweep-i' ].get( String( fail.i ) );
			states = fail.state && fail.state !== 'focus' ? [ fail.state ] : [];
		} else if ( fail.mark ) {
			nodeId = lookup[ 'data-cr-sweep-a' ].get( fail.mark );
		}
		const prop = { 'focus-indicator-contrast': fail.indicator === 'outline' ? 'outline-color' : fail.indicator === 'box-shadow' ? 'box-shadow' : 'color', 'field-boundary': 'border-bottom-color', 'focus-visible': 'outline-style' }[ fail.check ] || 'color';
		const contrastLike = /contrast|placeholder|field-boundary|focus-visible/.test( fail.check );
		const layoutLike = fail.check === 'focus-obscured' || ( fail.check === 'focus-visible' && /outside|no size/.test( fail.note ) );
		const [ markAttr, markValue ] = fail.fmark !== undefined ? [ 'data-cr-sweep-f', fail.fmark ] : fail.i !== undefined ? [ 'data-cr-sweep-i', String( fail.i ) ] : [ 'data-cr-sweep-a', fail.mark ];
		if ( fail.ownersLive ) {
			if ( ! fail.bgSource && /contrast|placeholder/.test( fail.check ) ) {
				fail.bgSource = await fillSource( markAttr, markValue, nodeId, states );
			}
			fail.owner = pairOwner( fail.fgSource, fail.bgSource, res, fail );
			fail.ownerUnresolved = unresolved( fail.fgSource, fail.bgSource, res );
		} else if ( layoutLike ) {
			// Focus outside the viewport or under a bar: the theme owns it when one of its rules lays
			// out the element or an ancestor (the admin bar's single row pushed its search off screen).
			let rule = null;
			// Only the front end loads the theme's layout; an admin screen keeps its own owner.
			for ( let depth = 0; depth < 6 && ! rule && fail.fmark !== undefined && res.surface.startsWith( 'front' ); depth++ ) {
				const node = await nodeBy( session, docId, `[data-cr-sweep-l~="${ fail.fmark }:${ depth }"]` );
				rule = node ? await themeLayoutRule( session, node ).catch( () => null ) : null;
			}
			// The box on top: whoever placed or painted it owns a focus it hides, on any surface. A
			// cover the theme placed or painted only in dark mode is the theme's.
			let cover = null;
			if ( fail.check === 'focus-obscured' && fail.coverFid !== undefined ) {
				const { nodeIds = [] } = docId ? await session.cdp.send( 'DOM.querySelectorAll', { nodeId: docId, selector: `[data-cr-sweep-cover~="${ fail.coverFid }"]` } ).catch( () => ( {} ) ) : {};
				for ( const node of nodeIds ) {
					const r = await coverRule( session, node ).catch( () => null );
					if ( r && ( ! cover || ( isThemeOwner( r.owner ) && ! isThemeOwner( cover.owner ) ) ) ) {
						cover = r;
					}
				}
			}
			fail.layoutSource = rule;
			fail.coverSource = cover;
			if ( rule || ( cover && isThemeOwner( cover.owner ) ) ) {
				fail.owner = 'theme';
			} else if ( cover && cover.owner !== 'inline-style' && cover.owner !== 'unknown' ) {
				fail.owner = cover.owner;
			} else {
				fail.owner = fail.inAdminBar ? 'core' : defaultOwner;
			}
			fail.ownerBy = cover ? 'cover' : rule ? 'layout' : undefined;
		} else if ( nodeId && contrastLike ) {
			const fg = await declOwner( session, nodeId, prop, states ).catch( () => null );
			const bg = /contrast|placeholder/.test( fail.check ) ? ( await fillSource( markAttr, markValue, nodeId, states ) ) || ( await declOwner( session, nodeId, 'background-color', states ).catch( () => null ) ) : null;
			fail.fgSource = fg;
			fail.bgSource = bg;
			fail.owner = pairOwner( fg, bg, res, fail );
			fail.ownerUnresolved = unresolved( fg, bg, res );
		} else {
			fail.owner = fail.axeOwner || defaultOwner;
		}
		// A color no stylesheet DevTools can name (CSS-in-JS, an inline <style> with no handle) takes
		// the owner of the markup around it, as an axe failure does, when that is known.
		if ( fail.ownerUnresolved && ! canvasSurface ) {
			const byMarkup = markValue !== undefined ? await page.evaluate( ( [ a, v ] ) => window.__crSweep.markupOwner( a, v ), [ markAttr, markValue ] ).catch( () => null ) : null;
			if ( byMarkup ) {
				fail.owner = byMarkup;
				fail.ownerBy = 'markup';
				fail.ownerUnresolved = false;
			}
		}
		delete fail.axeOwner;
		delete fail.inAdminBar;
		delete fail.ownersLive;
	}
}

// Off the theme's own surfaces, a color pair whose text color has no stylesheet DevTools can name
// (a lookup that failed, a sheet it never reported, an inline <style> with no handle) has no owner;
// on the front end and in the canvas such a color is the theme's to set, so it counts there.
function unresolved( fg, bg, res ) {
	if ( res.surface.startsWith( 'front' ) || /canvas$/.test( res.surface ) ) {
		return false;
	}
	const known = ( x ) => x && x.owner && x.owner !== 'unknown' && ! String( x.owner ).startsWith( 'inline:' );
	return ! known( fg ) && ! ( bg && isThemeOwner( bg.owner ) );
}

// A color pair is the theme's when the theme set either side: the text color, or the fill behind it.
function pairOwner( fg, bg, res, fail ) {
	return bg && isThemeOwner( bg.owner ) ? 'theme' : normalizeOwner( fg?.owner, res, fail );
}

// user-agent defaults on a surface the theme styles count as the theme's to set.
function normalizeOwner( owner, res, fail ) {
	if ( ! owner || owner === 'unknown' ) {
		return res.surface.startsWith( 'front' ) || /canvas$/.test( res.surface ) ? 'theme' : res.screenOwner || 'core';
	}
	if ( owner === 'user-agent' || owner === 'inline-style' ) {
		if ( res.surface.startsWith( 'front' ) || /canvas$/.test( res.surface ) ) {
			return fail.selector && /post-content|entry-content/.test( fail.selector ) && owner === 'inline-style' ? 'content' : 'theme';
		}
		return res.screenOwner || 'core';
	}
	if ( owner.startsWith( 'theme' ) ) {
		return 'theme';
	}
	return owner;
}

// ---------------------------------------------------------------- run
async function login( browser ) {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto( `${ BASE_URL }/wp-login.php`, { waitUntil: 'load' } );
	await page.fill( '#user_login', env.CR_SWEEP_USER );
	await page.fill( '#user_pass', env.CR_SWEEP_PASS );
	await Promise.all( [ page.waitForNavigation( { timeout: 60000 } ), page.click( '#wp-submit' ) ] );
	if ( ! /wp-admin/.test( page.url() ) ) {
		throw new Error( 'Login failed: check CR_SWEEP_USER and CR_SWEEP_PASS.' );
	}
	// Every admin menu and submenu screen on this site. The editors have their own surfaces, the
	// Customizer is not an admin screen, and links that leave wp-admin (upgrade pages) are skipped.
	const screens = await page.evaluate( () => [ ...document.querySelectorAll( '#adminmenu a' ) ]
		.map( ( a ) => a.getAttribute( 'href' ) )
		.filter( ( h ) => h && ! /^[a-z]+:/i.test( h ) && ! /^(post-new\.php|site-editor\.php|customize\.php)/.test( h.replace( /^.*wp-admin\//, '' ) ) ) );
	// Versions key the third-party baseline: an update to core or a plugin needs a fresh review.
	await page.goto( `${ BASE_URL }/wp-admin/plugins.php`, { waitUntil: 'load' } );
	const versions = await page.evaluate( () => {
		const out = { core: ( document.querySelector( '#footer-upgrade' )?.textContent.match( /\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?/ ) || [] )[ 0 ] || null };
		document.querySelectorAll( 'tr[data-plugin].active' ).forEach( ( r ) => {
			out[ `plugin:${ r.dataset.plugin.split( '/' )[ 0 ] }` ] = ( r.querySelector( '.plugin-version-author-uri' )?.textContent.match( /Version ([^\s|]+)/ ) || [] )[ 1 ] || null;
		} );
		return out;
	} );
	await page.goto( `${ BASE_URL }/wp-admin/themes.php`, { waitUntil: 'load' } );
	const theme = await page.evaluate( () => document.querySelector( '.theme.active' )?.getAttribute( 'data-slug' ) || null );
	const state = await context.storageState();
	await context.close();
	return { state, screens: [ ...new Set( screens ) ], versions, theme };
}

function screenOwner( href ) {
	const file = href.replace( /^.*wp-admin\//, '' );
	const slug = ( file.match( /[?&]page=([^&#]+)/ ) || [] )[ 1 ] || '';
	if ( ! slug ) {
		// A core screen, named by its file and query: edit.php?post_type=page is edit-post_type=page.
		return { owner: 'core', slug: file.replace( /\.php/, '' ).replace( /[?&]/g, '-' ).replace( /[^\w#=-]+/g, '-' ) };
	}
	const hash = ( file.match( /#(.+)$/ ) || [] )[ 1 ];
	const named = hash ? `${ slug }#${ hash }` : slug;
	if ( /^wpseo|yoast/.test( slug ) ) {
		return { owner: 'plugin:wordpress-seo', slug: named };
	}
	if ( /kind|pkiw/.test( slug ) ) {
		return { owner: 'plugin:post-kinds-for-indieweb', slug: named };
	}
	if ( /^courtneyr|^cr-/.test( slug ) ) {
		return { owner: 'theme', slug: named };
	}
	return { owner: `plugin:${ slug }`, slug: named };
}

async function main() {
	if ( ! env.CR_SWEEP_USER || ! env.CR_SWEEP_PASS ) {
		console.error( 'Set CR_SWEEP_USER and CR_SWEEP_PASS to an administrator on the target site (docs/testing.md, "npm run sweep").' );
		process.exit( 2 );
	}
	// A misspelled route or surface would otherwise sweep nothing and pass.
	const badSurfaces = ( ONLY_SURFACES || [] ).filter( ( x ) => ! SURFACES.includes( x ) );
	const badRoutes = ( ONLY_ROUTES || [] ).filter( ( x ) => ! [ ...ROUTE_NAMES, ...Object.keys( EXTRA ) ].includes( x ) );
	if ( badSurfaces.length || badRoutes.length ) {
		console.error( `sweep: unknown ${ [ badSurfaces.length ? `surfaces ${ badSurfaces.join( ', ' ) } (known: ${ SURFACES.join( ', ' ) })` : '', badRoutes.length ? `routes ${ badRoutes.join( ', ' ) } (see tests/routes.mjs)` : '' ].filter( Boolean ).join( '; ' ) }` );
		process.exit( 2 );
	}
	fs.mkdirSync( OUT, { recursive: true } );
	const commit = ( () => {
		try {
			return execFileSync( 'git', [ '-C', env.CR_SWEEP_THEME_DIR || root, 'rev-parse', '--short', 'HEAD' ], { encoding: 'utf8' } ).trim();
		} catch {
			return null;
		}
	} )();
	const browser = await chromium.launch();
	const auth = await login( browser );
	const { routes, skipped } = await frontRoutes();
	const [ newest ] = ( await restJson( '/wp-json/wp/v2/posts?per_page=1&_fields=id' ) ) || [];
	const editPost = env.CR_SWEEP_EDIT_POST || newest?.id;

	const jobs = [];
	const want = ( s ) => ! ONLY_SURFACES || ONLY_SURFACES.includes( s );
	for ( const r of routes ) {
		for ( const logged of [ false, true ] ) {
			const surface = logged ? 'front-end-logged-in' : 'front-end';
			if ( ! want( surface ) ) {
				continue;
			}
			for ( const width of [ 390, 1280 ] ) {
				for ( const mode of [ 'light', 'dark', ...( width === 1280 ? [ 'dark-os' ] : [] ) ] ) {
					jobs.push( { surface, route: r.name, path: r.path, logged, width, mode } );
				}
			}
		}
	}
	const editorPages = [
		[ 'post-editor', `/wp-admin/post.php?post=${ editPost }&action=edit` ],
		[ 'site-editor', '/wp-admin/site-editor.php?canvas=edit' ],
	];
	for ( const [ name, p ] of editorPages ) {
		for ( const mode of [ 'light', 'dark', 'dark-os' ] ) {
			if ( want( `${ name }-canvas` ) ) {
				jobs.push( { surface: `${ name }-canvas`, route: name, path: p, logged: true, width: 1280, mode, editor: true } );
			}
		}
		for ( const mode of [ 'light', 'dark-os', 'forced-colors' ] ) {
			if ( want( 'editor-chrome' ) ) {
				jobs.push( { surface: 'editor-chrome', route: name, path: p, logged: true, width: 1280, mode, editor: true } );
			}
		}
	}
	const adminScreens = [ [ 'dashboard', '/wp-admin/index.php', 'core' ], [ 'posts-list', '/wp-admin/edit.php', 'core' ], [ 'plugins', '/wp-admin/plugins.php', 'core' ] ];
	const aliases = { index: 'dashboard', edit: 'posts-list', plugins: 'plugins' };
	for ( const href of auth.screens ) {
		const { owner, slug } = screenOwner( href );
		const name = aliases[ slug ] || slug;
		if ( ! adminScreens.some( ( a ) => a[ 0 ] === name ) ) {
			adminScreens.push( [ name, `/wp-admin/${ href.replace( /^.*wp-admin\//, '' ) }`, owner ] );
		}
	}
	for ( const [ name, p, owner ] of adminScreens ) {
		if ( ONLY_SCREENS && ! ONLY_SCREENS.test( name ) ) {
			continue;
		}
		for ( const mode of [ 'light', 'dark', 'dark-os', 'forced-colors', 'forced-colors-dark' ] ) {
			if ( want( 'admin-screen' ) ) {
				jobs.push( { surface: 'admin-screen', route: name, path: p, logged: true, width: 1280, mode, screenOwner: owner } );
			}
		}
	}

	if ( ONLY_MODES ) {
		jobs.splice( 0, jobs.length, ...jobs.filter( ( j ) => ONLY_MODES.includes( j.mode ) ) );
	}
	console.log( `sweep: ${ jobs.length } pages on ${ BASE_URL } (${ LABEL }), ${ WORKERS } at a time; ${ skipped.length } routes skipped` );
	const results = [];
	let next = 0;
	let done = 0;
	async function worker() {
		while ( next < jobs.length ) {
			const job = jobs[ next++ ];
			const m = MODES[ job.mode ] || MODES.light;
			const context = await browser.newContext( {
				viewport: { width: job.width, height: job.width === 390 ? 844 : 900 },
				colorScheme: m.colorScheme,
				forcedColors: m.forced ? 'active' : 'none',
				reducedMotion: 'reduce',
				deviceScaleFactor: 1,
				...( job.logged ? { storageState: auth.state } : {} ),
			} );
			await context.addInitScript( ( stored ) => {
				try {
					if ( stored ) {
						localStorage.setItem( 'courtneyr-theme', stored );
					} else {
						localStorage.removeItem( 'courtneyr-theme' );
					}
				} catch {}
			}, m.stored );
			const page = await context.newPage();
			const t0 = Date.now();
			let row;
			try {
				const response = await page.goto( BASE_URL + job.path, { waitUntil: 'load', timeout: 90000 } );
				await settle( page );
				// What page this is, after redirects: a login page answers 200 too.
				const identity = job.surface === 'admin-screen' ? await page.evaluate( () => ( {
					url: location.pathname + location.search,
					wpwrap: !! document.getElementById( 'wpwrap' ),
					loggedIn: !! document.querySelector( '#wpadminbar #wp-admin-bar-my-account' ) && document.body.classList.contains( 'wp-admin' ),
					adminpage: window.adminpage || null,
					pagenow: window.pagenow || null,
					darkHref: document.getElementById( 'courtneyr-admin-dark-css' )?.getAttribute( 'href' ) || null,
				} ) ) : null;
				const wrong = identity ? identityProblem( job.path, identity ) : null;
				row = wrong
					? { ...job, status: response?.status() ?? null, identity, error: `wrong page: ${ wrong }`, failures: [], review: [] }
					: { ...( await measurePage( page, { ...job, status: response?.status() ?? null } ) ), ...( identity ? { identity } : {} ) };
			} catch ( error ) {
				row = { ...job, error: String( error ).split( '\n' )[ 0 ].slice( 0, 240 ), failures: [], review: [] };
			}
			row.ms = Date.now() - t0;
			results.push( row );
			await context.close();
			done++;
			if ( done % 20 === 0 || done === jobs.length ) {
				console.log( `  ${ done }/${ jobs.length }` );
			}
		}
	}
	await Promise.all( Array.from( { length: WORKERS }, worker ) );
	await browser.close();

	const surfaces = SURFACES.filter( ( x ) => ! ONLY_SURFACES || ONLY_SURFACES.includes( x ) );
	const meta = { base: BASE_URL, label: LABEL, commit, at: new Date().toISOString(), tags: TAGS, caps: CAP, surfaces, skipped, routes: routes.map( ( r ) => ( { name: r.name, path: r.path, aliases: r.aliases } ) ), adminScreens, versions: auth.versions, theme: auth.theme };
	fs.writeFileSync( path.join( OUT, 'results.json' ), JSON.stringify( { meta, results }, null, 1 ) );
	const baseline = loadBaseline( env.CR_SWEEP_BASELINE || path.join( here, 'third-party-baseline.json' ) );
	const { markdown, counts, problems, exitCode } = await import( './report.mjs' ).then( ( m ) => m.report( meta, results, baseline ) );
	fs.writeFileSync( path.join( OUT, 'report.md' ), markdown );
	console.log( `sweep: unique failures ${ counts.theme } theme-owned, ${ counts.unresolved } with no owner, ${ counts.new } new and ${ counts.worsened } worse third-party, ${ counts.reviewed } reviewed third-party; ${ problems.length } run problems\n  ${ path.relative( process.cwd(), path.join( OUT, 'report.md' ) ) }` );
	problems.slice( 0, 10 ).forEach( ( x ) => console.log( `  problem: ${ x }` ) );
	process.exit( exitCode );
}

if ( process.argv[ 1 ] && path.resolve( process.argv[ 1 ] ) === fileURLToPath( import.meta.url ) ) {
	main().catch( ( error ) => {
		console.error( String( error ).replace( env.CR_SWEEP_PASS || '\u0000', '***' ) );
		process.exit( 2 );
	} );
}
