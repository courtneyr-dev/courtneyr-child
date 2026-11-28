// `npm run sweep`: WCAG 2.2 AA sweep of every surface a logged-in author sees. See docs/testing.md.
//
//   CR_BASE_URL=http://127.0.0.1:18837 CR_SWEEP_USER=... CR_SWEEP_PASS=... npm run sweep
//
// Front end (logged out and logged in with the admin bar) at 390 and 1280 px in light, dark (the
// data-theme toggle) and dark from the OS setting; the post editor and Site Editor canvases in light
// and dark; the editor chrome and each plugin's admin screens in core's light scheme and in forced
// colors. Each page gets axe (WCAG 2.0/2.1/2.2 A and AA tags) and measured contrast of links,
// buttons and fields at rest, hovered (the real pointer), visited and focused (by real Tab presses),
// plus field boundaries, placeholders, focus indicators, focus that paints nothing (screenshots
// before and after) and focus hidden under sticky bars.
//
// Writes results.json and report.md to tests/output/sweep/<label>-<time>/ (CR_SWEEP_OUT).
// Exit 1 when a failure the theme owns remains; else 2 when the run is incomplete (no pages, a page
// that didn't load or returned an unexpected status) or a focused control paints no change; else 0.
// The password is read from the environment and never printed or written.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { BASE_URL, ROUTE_NAMES, assertLocalTarget, resolveRoute } from '../routes.mjs';
import { openCdp, docNode, markedNodes, forcedStyle, declOwner, nodeBy, isThemeOwner, themeLayoutRule } from './cdp.mjs';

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
const TAGS = [ 'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa' ];
const CAP = { collect: 160, hover: 160, tab: Number( env.CR_SWEEP_TAB_CAP || 110 ), adminTab: 70 };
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
};

// ---------------------------------------------------------------- page work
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

async function focusPaints( page, rect ) {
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
		return ! on.equals( off );
	} catch {
		return null;
	}
}

export async function measurePage( page, job ) {
	const res = { ...job, failures: [], review: [], stats: {} };
	const canvasSurface = /canvas$/.test( job.surface );
	const forced = job.mode === 'forced-colors';
	let target = page;
	if ( job.editor ) {
		await dismissEditorModals( page );
		const frame = await frameOf( page );
		await page.waitForTimeout( 800 );
		if ( canvasSurface ) {
			target = frame;
			res.canvasTheme = await frame.evaluate( () => document.documentElement.getAttribute( 'data-theme' ) );
		}
	}
	res.dataTheme = await page.evaluate( () => document.documentElement.getAttribute( 'data-theme' ) );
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
	if ( items.length >= CAP.collect ) {
		res.limits.push( `collect cap (${ CAP.collect }) hit` );
	}
	const session = await openCdp( page );
	const docId = await docNode( session, canvasSurface ? CANVAS : null );
	const ids = await markedNodes( session, docId, 'data-cr-sweep-i' );
	const frameBox = canvasSurface ? await ( await page.$( CANVAS ) ).boundingBox() : { x: 0, y: 0 };
	const states = forced ? [] : [ [ 'hover', ( it ) => it.text ], [ 'visited', ( it ) => it.link && it.text ] ];
	for ( const [ state, wanted ] of states ) {
		let count = 0;
		let forcedHover = 0;
		const eligible = items.filter( wanted );
		for ( const it of eligible ) {
			if ( count >= CAP.hover ) {
				break;
			}
			const nodeId = ids.get( String( it.i ) );
			if ( ! nodeId ) {
				continue;
			}
			count++;
			// Hover with the real pointer and read text and fill while it rests there, so :hover rules
			// on the link's parents count. :visited colors stay hidden from page scripts, so that state
			// (and an element something covers) is forced through DevTools instead.
			let m = null;
			let live = false;
			if ( state === 'hover' ) {
				const pt = await target.evaluate( ( i ) => window.__crSweep.hoverPoint( i ), it.i );
				if ( pt && ! pt.covered ) {
					await page.mouse.move( pt.x + frameBox.x, pt.y + frameBox.y );
					m = await target.evaluate( ( i ) => window.__crSweep.liveRatio( i ), it.i );
					live = true;
				} else {
					forcedHover++;
				}
			}
			if ( ! live ) {
				const style = await forcedStyle( session, nodeId, [ state ] ).catch( () => null );
				if ( ! style ) {
					continue;
				}
				m = await target.evaluate( ( [ info, st ] ) => window.__crSweep.stateRatio( info, st ), [ it, style ] );
			}
			if ( ! m ) {
				res.review.push( { check: `contrast:${ state } (image or gradient behind)`, selector: it.selector } );
				continue;
			}
			if ( m.ratio < required( it.large ) ) {
				const fail = { check: `contrast:${ state }`, sc: '1.4.3', selector: it.selector, label: it.label, i: it.i, state, ratio: m.ratio, required: required( it.large ), fg: m.fg, bg: m.bg };
				if ( live ) {
					// Owners now, while the pointer still holds :hover on the element and its ancestors.
					fail.fgSource = await declOwner( session, nodeId, 'color' ).catch( () => null );
					const bgNode = m.bgMark ? await nodeBy( session, docId, `[data-cr-sweep-b="${ m.bgMark }"]` ) : null;
					fail.bgSource = bgNode ? await declOwner( session, bgNode, 'background-color' ).catch( () => null ) : null;
					fail.ownersLive = true;
				}
				res.failures.push( fail );
			} else if ( m.worst < required( it.large ) ) {
				res.review.push( { check: `contrast:${ state } over a gradient stop`, selector: it.selector, ratio: m.worst } );
			}
		}
		res.stats[ state ] = count;
		if ( eligible.length > count ) {
			res.limits.push( `${ state } cap (${ CAP.hover }) hit: ${ eligible.length - count } not measured` );
		}
		if ( forcedHover ) {
			res.limits.push( `hover forced through DevTools on ${ forcedHover } covered elements` );
		}
	}
	await page.mouse.move( 0, page.viewportSize().height - 1 );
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
		const cap = job.surface.startsWith( 'front' ) ? CAP.tab : CAP.adminTab;
		const seen = new Set();
		let first = null;
		let stops = 0;
		let f = 0;
		let k = 0;
		let cycled = false;
		for ( ; k < cap; k++ ) {
			await page.keyboard.press( 'Tab' );
			const s = await page.evaluate( ( fc ) => window.__crSweep.focusState( fc ), forced ).catch( () => ( { none: true } ) );
			if ( s.none || s.iframe ) {
				if ( s.none && k > 2 ) {
					break;
				}
				continue;
			}
			const key = s.selector + '|' + s.label;
			if ( key === first ) {
				cycled = true;
				break;
			}
			first = first || key;
			if ( seen.has( key ) ) {
				continue;
			}
			seen.add( key );
			stops++;
			const fails = [];
			if ( s.text && s.text.ratio < required( s.large ) ) {
				fails.push( { check: 'contrast:focus', sc: '1.4.3', ratio: s.text.ratio, required: required( s.large ), fg: s.text.fg, bg: s.text.bg } );
			}
			// Screenshots of the element and 12px around it, focused and blurred: identical pixels mean
			// the focus paints nothing, whatever the computed styles say.
			const paints = s.clipped || s.offscreen ? null : await focusPaints( page, s.rect );
			if ( s.clipped || s.offscreen ) {
				fails.push( { check: 'focus-visible', sc: '2.4.7', note: s.clipped ? 'focused element has no size' : 'focused element is outside the viewport', inAdminBar: s.inAdminBar } );
			} else if ( paints === false ) {
				fails.push( { check: 'focus-visible', sc: '2.4.7', note: 'nothing changes on focus (screenshots match)', noVisibleChange: true, inAdminBar: s.inAdminBar } );
			} else if ( ! s.indicators.length ) {
				res.review.push( { check: 'focus changes pixels but no measurable indicator', selector: s.selector } );
			} else if ( ! forced ) {
				const best = s.indicators.reduce( ( a, b ) => ( ( b.ratio || 0 ) > ( a.ratio || 0 ) ? b : a ) );
				if ( best.ratio !== null && best.ratio < 3 ) {
					fails.push( { check: 'focus-indicator-contrast', sc: '1.4.11', ratio: best.ratio, required: 3, fg: best.color, bg: best.against, note: `${ best.kind } on ${ best.where }`, indicator: best.kind } );
				}
			}
			if ( s.obscured ) {
				fails.push( { check: 'focus-obscured', sc: '2.4.11', note: `covered by ${ s.coveredBy }`, inAdminBar: s.inAdminBar } );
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
		res.stats.tabStops = stops;
		if ( k >= cap && ! cycled ) {
			res.limits.push( `Tab cap (${ cap }) hit before focus cycled` );
		}
	}

	// owners: which stylesheet set the failing color, outline or border
	await attachOwners( session, res, canvasSurface, page );
	await session.cdp.detach().catch( () => {} );
	return res;
}

async function attachOwners( session, res, canvasSurface, page ) {
	const lookup = {};
	const docId = await docNode( session, canvasSurface ? CANVAS : null ).catch( () => null );
	for ( const attr of [ 'data-cr-sweep-i', 'data-cr-sweep-f', 'data-cr-sweep-a' ] ) {
		lookup[ attr ] = await markedNodes( session, docId, attr ).catch( () => new Map() );
	}
	const defaultOwner = res.surface.startsWith( 'front' ) ? 'theme' : canvasSurface ? 'core' : res.screenOwner || 'core';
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
		if ( fail.ownersLive ) {
			fail.owner = pairOwner( fail.fgSource, fail.bgSource, res, fail );
		} else if ( layoutLike ) {
			// Focus outside the viewport or under a bar: the theme owns it when one of its rules lays
			// out the element or an ancestor (the admin bar's single row pushed its search off screen).
			let rule = null;
			// Only the front end loads the theme's layout; an admin screen keeps its own owner.
			for ( let depth = 0; depth < 6 && ! rule && fail.fmark !== undefined && res.surface.startsWith( 'front' ); depth++ ) {
				const node = await nodeBy( session, docId, `[data-cr-sweep-l~="${ fail.fmark }:${ depth }"]` );
				rule = node ? await themeLayoutRule( session, node ).catch( () => null ) : null;
			}
			fail.layoutSource = rule;
			fail.owner = rule ? 'theme' : fail.inAdminBar ? 'core' : defaultOwner;
		} else if ( nodeId && contrastLike ) {
			const fg = await declOwner( session, nodeId, prop, states ).catch( () => null );
			const bg = /contrast|placeholder/.test( fail.check ) ? await declOwner( session, nodeId, 'background-color', states ).catch( () => null ) : null;
			fail.fgSource = fg;
			fail.bgSource = bg;
			fail.owner = pairOwner( fg, bg, res, fail );
		} else {
			fail.owner = fail.axeOwner || defaultOwner;
		}
		delete fail.axeOwner;
		delete fail.inAdminBar;
		delete fail.ownersLive;
	}
	void page;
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
	// Plugin admin screens, from the admin menu.
	const screens = await page.evaluate( () => [ ...document.querySelectorAll( '#adminmenu a' ) ].map( ( a ) => a.getAttribute( 'href' ) ).filter( ( h ) => h && /[?&]page=/.test( h ) ) );
	const state = await context.storageState();
	await context.close();
	return { state, screens: [ ...new Set( screens ) ] };
}

function screenOwner( href ) {
	const slug = ( href.match( /[?&]page=([^&]+)/ ) || [] )[ 1 ] || '';
	if ( /^wpseo|yoast/.test( slug ) ) {
		return { owner: 'plugin:wordpress-seo', slug };
	}
	if ( /kind|pkiw/.test( slug ) ) {
		return { owner: 'plugin:post-kinds-for-indieweb', slug };
	}
	if ( /^courtneyr|^cr-/.test( slug ) ) {
		return { owner: 'theme', slug };
	}
	return { owner: `plugin:${ slug }`, slug };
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
		for ( const mode of [ 'light', 'dark' ] ) {
			if ( want( `${ name }-canvas` ) ) {
				jobs.push( { surface: `${ name }-canvas`, route: name, path: p, logged: true, width: 1280, mode, editor: true } );
			}
		}
		for ( const mode of [ 'light', 'forced-colors' ] ) {
			if ( want( 'editor-chrome' ) ) {
				jobs.push( { surface: 'editor-chrome', route: name, path: p, logged: true, width: 1280, mode, editor: true } );
			}
		}
	}
	const adminScreens = [ [ 'dashboard', '/wp-admin/index.php', 'core' ], [ 'posts-list', '/wp-admin/edit.php', 'core' ], [ 'plugins', '/wp-admin/plugins.php', 'core' ] ];
	for ( const href of auth.screens ) {
		const { owner, slug } = screenOwner( href );
		adminScreens.push( [ slug, `/wp-admin/${ href.replace( /^.*wp-admin\//, '' ) }`, owner ] );
	}
	for ( const [ name, p, owner ] of adminScreens ) {
		for ( const mode of [ 'light', 'forced-colors' ] ) {
			if ( want( 'admin-screen' ) ) {
				jobs.push( { surface: 'admin-screen', route: name, path: p, logged: true, width: 1280, mode, screenOwner: owner } );
			}
		}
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
				forcedColors: job.mode === 'forced-colors' ? 'active' : 'none',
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
			}, job.mode === 'forced-colors' ? 'light' : m.stored );
			const page = await context.newPage();
			const t0 = Date.now();
			let row;
			try {
				const response = await page.goto( BASE_URL + job.path, { waitUntil: 'load', timeout: 90000 } );
				await settle( page );
				row = await measurePage( page, { ...job, status: response?.status() ?? null } );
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
	const meta = { base: BASE_URL, label: LABEL, commit, at: new Date().toISOString(), tags: TAGS, caps: CAP, surfaces, skipped, routes: routes.map( ( r ) => ( { name: r.name, path: r.path, aliases: r.aliases } ) ), adminScreens };
	fs.writeFileSync( path.join( OUT, 'results.json' ), JSON.stringify( { meta, results }, null, 1 ) );
	const { markdown, themeOwned, problems } = await import( './report.mjs' ).then( ( m ) => m.report( meta, results ) );
	fs.writeFileSync( path.join( OUT, 'report.md' ), markdown );
	console.log( `sweep: ${ themeOwned } theme-owned failures (unique), ${ problems.length } run problems\n  ${ path.relative( process.cwd(), path.join( OUT, 'report.md' ) ) }` );
	problems.slice( 0, 10 ).forEach( ( x ) => console.log( `  problem: ${ x }` ) );
	process.exit( themeOwned ? 1 : problems.length ? 2 : 0 );
}

if ( process.argv[ 1 ] && path.resolve( process.argv[ 1 ] ) === fileURLToPath( import.meta.url ) ) {
	main().catch( ( error ) => {
		console.error( String( error ).replace( env.CR_SWEEP_PASS || '\u0000', '***' ) );
		process.exit( 2 );
	} );
}
