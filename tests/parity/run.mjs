#!/usr/bin/env node
// Editor-to-front parity run.
//
//   node tests/parity/run.mjs [--subjects all|smoke|changed|changed+smoke|<id,id>] [--base <git ref>]
//        [--viewports desktop,pixel7] [--schemes light,dark] [--shard 1/4] [--concurrency 2]
//        [--out <dir>] [--work <dir>] [--port 9500] [--coverage-check] [--record]
//
// Boots a disposable WordPress 7.2 Playground with the minified child, Ollie, Post Kinds and Post Formats
// at the SHAs in parity.lock.json, seeds one post per subject, captures each subject in the editor iframe
// and on its permalink, and compares computed styles (exact colors, families and weights; ±0.5px lengths)
// and pixels (unmasked pixels only, ±3 device px alignment, connected-region check, 2% bar). A comparison
// failure is never retried. Exit 0 only when every pair passes or matches an allowlist entry.
// --record (record mode): baseline-gaps.json is not loaded, and every pair whose pixel stage failed saves
// both captures under <out>/pixels/ so merge.mjs --record-gaps can pin them.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, REPO, LOCK, pinRepos, exportChild, boot, provenance } from './lib/environment.mjs';
import crypto from 'node:crypto';
import { VIEWPORTS, SCHEMES, launch, login, newContext, captureFront, captureEditor, setWebfonts, frontIdentity, otherSideIdentity } from './lib/capture.mjs';
import { compareStyles } from './lib/compare.mjs';
import { comparePixels, readPng, writePng } from './lib/pixels.mjs';
import { loadAllowlist, allowed, contextDiffs, pixelGap, settlePinned, loadFontExceptions, fontSynthesisFailures } from './lib/allowlist.mjs';
import { readPins, checkPins } from './lib/pins.mjs';
import { changedFiles, changedSelection } from './lib/select.mjs';
import { seed } from './lib/seed.mjs';

const args = process.argv.slice( 2 );
const opt = ( name, fallback ) => ( args.includes( name ) ? args[ args.indexOf( name ) + 1 ] : fallback );
const list = ( v ) => v.split( ',' ).map( ( x ) => x.trim() ).filter( Boolean );

const OUT = path.resolve( opt( '--out', path.join( HERE, 'results' ) ) );
const WORK = path.resolve( opt( '--work', path.join( HERE, '.work' ) ) );
const PORT = Number( opt( '--port', '9500' ) );
const CONCURRENCY = Number( opt( '--concurrency', '2' ) );
const viewports = list( opt( '--viewports', Object.keys( VIEWPORTS ).join( ',' ) ) );
const schemes = list( opt( '--schemes', SCHEMES.join( ',' ) ) );
const [ shardIndex, shardCount ] = opt( '--shard', '1/1' ).split( '/' ).map( Number );
const RECORD = args.includes( '--record' );
let fontExceptions = [];

// The theme's webfonts: every theme.json and style variation font family that declares a fontFace.
function webfonts() {
	const files = [ path.join( REPO, 'theme.json' ) ];
	const walk = ( d ) => fs.existsSync( d ) && fs.readdirSync( d, { withFileTypes: true } ).forEach( ( e ) => ( e.isDirectory() ? walk( path.join( d, e.name ) ) : e.name.endsWith( '.json' ) && files.push( path.join( d, e.name ) ) ) );
	walk( path.join( REPO, 'styles' ) );
	const out = new Set();
	for ( const f of files ) {
		let ff = JSON.parse( fs.readFileSync( f, 'utf8' ) ).settings?.typography?.fontFamilies || [];
		if ( ! Array.isArray( ff ) ) ff = Object.values( ff ).flat();
		for ( const x of ff ) if ( x.fontFace?.length ) out.add( String( x.fontFamily ).split( ',' )[ 0 ].trim().replace( /^["']|["']$/g, '' ) );
	}
	return [ ...out ].sort();
}
fs.mkdirSync( OUT, { recursive: true } );
fs.mkdirSync( WORK, { recursive: true } );

async function select( all ) {
	const mode = opt( '--subjects', 'all' );
	const parts = new Set( mode.split( '+' ) );
	if ( parts.has( 'all' ) ) return { mode, picked: all };
	const picked = new Map();
	if ( parts.has( 'changed' ) ) {
		const files = changedFiles( REPO, opt( '--base', 'origin/main' ) );
		const chosen = changedSelection( files, all );
		for ( const s of chosen ) picked.set( s.id, s );
		console.log( files === null ? `changed: git could not diff against ${ opt( '--base', 'origin/main' ) }; every subject` : `changed: ${ files.length } files; ${ chosen.length === all.length ? 'a render-affecting file changed: every subject' : 'no render-affecting file: smoke set only' }` );
	}
	if ( parts.has( 'smoke' ) ) for ( const s of all.filter( ( x ) => x.smoke ) ) picked.set( s.id, s );
	if ( ! [ ...parts ].some( ( p ) => [ 'smoke', 'changed' ].includes( p ) ) ) {
		for ( const id of list( mode ) ) {
			const s = all.find( ( x ) => x.id === id );
			if ( ! s ) throw new Error( `unknown subject ${ id }` );
			picked.set( id, s );
		}
	}
	return { mode, picked: [ ...picked.values() ] };
}

async function pool( items, size, fn ) {
	const results = [];
	let next = 0;
	await Promise.all( Array.from( { length: Math.min( size, items.length ) }, async () => {
		while ( next < items.length ) {
			const i = next++;
			results[ i ] = await fn( items[ i ], i );
		}
	} ) );
	return results;
}

const stats = ( xs ) => {
	const v = xs.filter( ( x ) => typeof x === 'number' ).sort( ( a, b ) => a - b );
	if ( ! v.length ) return null;
	return { n: v.length, min: v[ 0 ], median: v[ Math.floor( v.length / 2 ) ], max: v[ v.length - 1 ], total: v.reduce( ( a, b ) => a + b, 0 ) };
};

function publishedSearchSnapshot() {
	const summarize = ( el ) => {
		const { x, y, width, height } = el.getBoundingClientRect();
		const style = getComputedStyle( el );
		return {
			tag: el.tagName,
			id: el.id,
			classes: [ ...el.classList ],
			role: el.getAttribute( 'role' ),
			ariaHidden: el.getAttribute( 'aria-hidden' ),
			open: el.hasAttribute( 'open' ),
			display: style.display,
			visibility: style.visibility,
			box: [ x, y, width, height ],
		};
	};
	return {
		viewport: [ innerWidth, innerHeight ],
		overlays: [ ...document.querySelectorAll( '.wp-block-navigation__responsive-container, dialog' ) ].map( summarize ),
		searches: [ ...document.querySelectorAll( 'input[type="search"]' ) ].map( ( field ) => {
			const ancestors = [];
			for ( let el = field.parentElement; el && el !== document.body; el = el.parentElement ) {
				ancestors.push( summarize( el ) );
			}
			return { ...summarize( field ), ancestors };
		} ),
	};
}

async function probePublishedHeaderSearch( context, url, viewport ) {
	const page = await context.newPage();
	let step = 'load the source page';
	try {
		const response = await page.goto( url );
		if ( ! response?.ok() ) throw new Error( 'Header Search source page failed to load' );
		const header = page.locator( '.site-header' );
		const desktop = header.locator( '.site-header__search' );
		const mobile = 'form.cr-nav-overlay__search:visible, form.cr-mobile-search:visible';
		step = 'find desktop search';
		await desktop.waitFor( { state: 'attached' } );
		step = 'confirm mobile search starts hidden';
		await page.locator( mobile ).waitFor( { state: 'hidden' } );
		const narrow = viewport === 'pixel7';
		if ( narrow ) {
			step = 'confirm desktop search is hidden at mobile width';
			await desktop.waitFor( { state: 'hidden' } );
			step = 'open the mobile navigation with Enter';
			await header.locator( '.wp-block-navigation__responsive-container-open' ).press( 'Enter' );
		}
		// The custom Navigation Overlay has its own Search block. The fallback form can remain in
		// Core's hidden default menu, so require one visible form inside the opened container.
		const form = narrow ? page.locator( '.wp-block-navigation__responsive-container.is-menu-open' ).locator( mobile ) : desktop;
		step = 'wait for the active search form';
		await form.waitFor( { state: 'visible' } );
		const search = form.getByRole( 'searchbox', { name: 'Search the site', exact: true } );
		if ( narrow ) console.log( 'mobile-search-dom', JSON.stringify( await page.evaluate( publishedSearchSnapshot ) ) );
		const surface = narrow ? await form.evaluate( ( el ) => el.classList.contains( 'cr-nav-overlay__search' ) ? 'mobile overlay' : 'mobile fallback' ) : 'desktop header';
		step = 'fill the named searchbox';
		await search.fill( 'parity search fixture' );
		const origin = new URL( url ).origin;
		const results = ( target ) => target.origin === origin && target.searchParams.get( 's' ) === 'parity search fixture';
		step = 'submit the search and load the results';
		const [ navigation ] = await Promise.all( [
			page.waitForResponse( ( result ) => result.request().isNavigationRequest() && results( new URL( result.url() ) ) ),
			search.press( 'Enter' ),
		] );
		if ( ! navigation.ok() ) throw new Error( `Header Search results returned HTTP ${ navigation.status() }` );
		return { surface, status: navigation.status() };
	} catch ( cause ) {
		const snapshot = await page.evaluate( publishedSearchSnapshot ).catch( () => null );
		console.log( 'search-failure-dom', JSON.stringify( { viewport, step, snapshot } ) );
		const error = new Error( `published Header Search: could not ${ step } (${ cause.message.split( '\n' )[ 0 ] })`, { cause } );
		error.shot = await page.screenshot().catch( () => null );
		throw error;
	} finally {
		await page.close();
	}
}

async function comparePair( browser, url, state, subject, viewport, scheme, allow ) {
	const device = VIEWPORTS[ viewport ];
	const dpr = device.deviceScaleFactor || 1;
	const tag = `${ subject.id }--${ viewport }-${ scheme }`;
	const r = { subject: subject.id, viewport, scheme, pass: false, failures: [], allowed: [] };
	const view = `${ viewport } ${ scheme }`;
	const t0 = Date.now();
	const frontCtx = await newContext( browser, { url, device, scheme } );
	const editorCtx = await newContext( browser, { url, device, scheme, storageState: state } );
	try {
		if ( subject.id === 'style-core-search--cr-header-search' ) {
			r.headerSearch = await probePublishedHeaderSearch( frontCtx, subject.link, viewport );
			console.log( 'published-header-search', JSON.stringify( { viewport, scheme, ...r.headerSearch } ) );
		}
		// Editor first, so the front's stylesheets can say which of the editor's body classes they name.
		const editor = await captureEditor( editorCtx, url, subject, subject.postId, dpr, { expectWrapper: subject.expectWrapper } );
		const front = await captureFront( frontCtx, url, subject, dpr, editor.probe.context.bodyClasses );
		r.timing = { frontMs: front.ms, editorMs: editor.ms };
		r.attempts = { front: front.attempts, editor: editor.attempts };
		// Every CSS image URL the capture waited on, so a run shows the readiness step found it.
		r.cssImages = { editor: editor.cssImages, front: front.cssImages };
		r.fontRewrites = { front: frontCtx.fontRewrites.rewrites, editor: editorCtx.fontRewrites.rewrites };
		r.painted = { editor: editor.painted, front: front.painted };
		r.canvas = editor.canvas;
		r.searchLayout = { editor: editor.probe.searchLayout, front: front.probe.searchLayout };
		const diffs = [
			// A webfont that failed to load fails the pair on its own, even when both sides fell back alike.
			...( editor.fontFailures.length ? [ { scope: 'render', key: 'root', kind: 'font-failed', side: 'editor', editor: editor.fontFailures.join( '; ' ), front: '' } ] : [] ),
			...( front.fontFailures.length ? [ { scope: 'render', key: 'root', kind: 'font-failed', side: 'front', editor: '', front: front.fontFailures.join( '; ' ) } ] : [] ),
			// A webfont with no loaded face fails too, even when both sides lost its declaration alike.
			...( editor.fontUndeclared.length ? [ { scope: 'render', key: 'root', kind: 'font-undeclared', side: 'editor', editor: editor.fontUndeclared.join( '; ' ), front: '' } ] : [] ),
			...( front.fontUndeclared.length ? [ { scope: 'render', key: 'root', kind: 'font-undeclared', side: 'front', editor: '', front: front.fontUndeclared.join( '; ' ) } ] : [] ),
			// A synthesized bold or italic fails unless font-exceptions.json lists that family and style.
			...fontSynthesisFailures( editor.fontSynthesized, fontExceptions, 'editor' ),
			...fontSynthesisFailures( front.fontSynthesized, fontExceptions, 'front' ),
			...compareStyles( editor.probe.nodes, front.probe.nodes ).map( ( d ) => ( { scope: 'style', ...d } ) ),
			...contextDiffs( editor.probe.context, front.probe.context ),
		];
		for ( const key of new Set( [ ...Object.keys( editor.painted ), ...Object.keys( front.painted ) ] ) ) {
			const e = ( editor.painted[ key ] || [] ).join( ', ' );
			const f = ( front.painted[ key ] || [] ).join( ', ' );
			if ( e !== f ) diffs.push( { scope: 'style', key, kind: 'painted-font', property: 'painted-font', editor: e, front: f } );
		}
		// An empty root (0 px wide or tall) has nothing to compare: it fails, on one side or both.
		const box = ( p ) => `${ Math.round( p.box.width * dpr ) }×${ Math.round( p.box.height * dpr ) }`;
		const pixel = editor.empty || front.empty
			? { pass: false, failures: [ { kind: 'empty-capture', editor: box( editor.probe ), front: box( front.probe ) } ], reasons: [ 'nothing to compare: an empty root' ] }
			: comparePixels( { png: readPng( editor.png ), masks: editor.masks, backdrop: editor.probe.backdrop }, { png: readPng( front.png ), masks: front.masks, backdrop: front.probe.backdrop }, { dpr } );
		if ( subject.id === 'plugin-xfn-relationship-directory' ) {
			const changed = comparePixels( { png: readPng( editor.fault ), masks: editor.masks, backdrop: editor.probe.backdrop }, { png: readPng( editor.png ), masks: editor.masks, backdrop: editor.probe.backdrop }, { dpr } );
			console.log( 'Directory border control', view, JSON.stringify( { real: pixel.diffPct, fault: changed.diffPct, reasons: changed.reasons } ) );
			const original = readPng( editor.png );
			const restored = readPng( editor.restored );
			const delta = comparePixels( { png: restored, masks: editor.masks, backdrop: editor.probe.backdrop }, { png: original, masks: editor.masks, backdrop: editor.probe.backdrop }, { dpr } );
			console.log( 'Directory restoration', view, JSON.stringify( { real: pixel.reasons, diff: delta.diffPct, size: delta.size, largest: delta.largestRegion } ) );
			const sameSize = original.width === restored.width && original.height === restored.height;
			const samePixels = sameSize && original.data.equals( restored.data );
			console.log( 'Directory exact restoration', view, { samePixels, sameFile: editor.png.equals( editor.restored ) } );
			if ( ! samePixels ) {
				const rows = {};
				let changedCount = 0, maxChannel = 0;
				for ( let k = 0; k < original.data.length; k += 4 ) {
					const diff = Math.max( ...[ 0, 1, 2, 3 ].map( c => Math.abs( original.data[ k + c ] - restored.data[ k + c ] ) ) );
					if ( ! diff ) continue;
					const y = Math.floor( k / 4 / original.width );
					rows[ y ] = ( rows[ y ] || 0 ) + 1;
					maxChannel = Math.max( maxChannel, diff );
					changedCount++;
				}
				console.log( 'Exact difference', view, JSON.stringify( { changedCount, maxChannel, rows } ) );
				const offset = original.data.findIndex( ( value, i ) => value !== restored.data[ i ] );
				throw new Error( 'Directory restoration failed at RGBA byte ' + offset );
			}
			if ( changed.pass || ! changed.failures.length ) throw new Error( 'Missed the changed directory border' );
		}
		r.pixel = { compared: ! ( editor.empty || front.empty ), diffPct: pixel.diffPct, shift: pixel.shift, maskedPct: pixel.maskedPct, largestRegion: pixel.largestRegion, size: pixel.size, reasons: pixel.reasons };
		for ( const d of diffs ) {
			const entry = allowed( allow, subject.id, d, view );
			if ( entry ) r.allowed.push( { entry: entry.id, ...d } );
			else r.failures.push( d );
		}
		// Pixel failures: a bounded quarantine first, then this view's pinned gap, which accepts them only
		// when the capture shows the recorded pixels and colors and nothing else.
		const left = [];
		for ( const d of pixel.failures.map( ( f ) => ( { scope: 'pixel', key: 'root', ...f } ) ) ) {
			const entry = allowed( allow, subject.id, d, view );
			if ( entry ) r.allowed.push( { entry: entry.id, ...d } );
			else left.push( d );
		}
		const gap = pixelGap( allow, subject.id );
		const gv = gap?.views?.[ view ];
		if ( left.length && gv && pixel.evidence && left.every( ( d ) => [ 'diff', 'region', 'size-mismatch' ].includes( d.kind ) ) ) {
			let check;
			try {
				// Compared at the recorded alignment, so a near-tie in the search can't move the gap.
				const at = pixel.evidence.size.editor === gv.size.editor && pixel.evidence.size.front === gv.size.front
					? comparePixels( { png: pixel.evidence.editorPng, masks: editor.masks, backdrop: editor.probe.backdrop }, { png: pixel.evidence.frontPng, masks: front.masks, backdrop: front.probe.backdrop }, { dpr, shift: gv.shift } ).evidence
					: pixel.evidence;
				check = checkPins( gv, readPins( path.join( HERE, gv.dir ) ), at, { dpr } );
			} catch ( e ) {
				check = { ok: false, reasons: [ `pinned files unreadable: ${ e.message }` ] };
			}
			// A failed check fails the pair, unless a waiver names this subject, view and every finding.
			const settled = settlePinned( allow, subject.id, view, left, gap.id, check );
			r.pinned = { entry: gap.id, ok: check.ok, reasons: check.reasons, findings: check.findings, outside: check.outside, waived: settled.waived };
			r.allowed.push( ...settled.allowed );
			r.failures.push( ...settled.failures );
		} else r.failures.push( ...left );
		if ( RECORD && pixel.failures.length && pixel.evidence ) {
			const dir = path.join( OUT, 'pixels', tag );
			fs.mkdirSync( dir, { recursive: true } );
			fs.writeFileSync( path.join( dir, 'editor.png' ), editor.png );
			fs.writeFileSync( path.join( dir, 'front.png' ), front.png );
			r.pixelInput = { dir: `pixels/${ tag }`, dpr, masks: { editor: editor.masks, front: front.masks }, backdrop: { editor: editor.probe.backdrop, front: front.probe.backdrop } };
		}
		r.pass = r.failures.length === 0;
		if ( ! r.pass ) {
			const dir = path.join( OUT, 'artifacts', tag );
			fs.mkdirSync( dir, { recursive: true } );
			if ( editor.png.length ) fs.writeFileSync( path.join( dir, 'editor.png' ), editor.png );
			if ( front.png.length ) fs.writeFileSync( path.join( dir, 'front.png' ), front.png );
			if ( pixel.diffPng ) fs.writeFileSync( path.join( dir, 'diff.png' ), writePng( pixel.diffPng ) );
		}
	} catch ( e ) {
		// A root that renders on one side only is a parity failure; anything else is a run error.
		if ( e.parity ) {
			const d = { ...e.parity, editor: e.parity.side === 'editor' ? String( e.message ).split( '\n' )[ 0 ] : 'present', front: e.parity.side === 'front' ? String( e.message ).split( '\n' )[ 0 ] : 'not reached' };
			const entry = allowed( allow, subject.id, d, view );
			if ( entry ) r.allowed.push( { entry: entry.id, ...d } );
			else r.failures.push( d );
			// A waiver for one side never skips the other side's identity check.
			const wrong = await otherSideIdentity( d, () => frontIdentity( frontCtx, subject ) ).catch( ( x ) => ( { scope: 'run', kind: 'error', editor: '', front: `front identity: ${ String( x.message ).split( '\n' )[ 0 ] }` } ) );
			if ( wrong ) r.failures.push( wrong );
		} else {
			// A crash is never allowed, quarantined subject or not.
			r.failures.push( { scope: 'run', kind: 'error', editor: String( e.message ).split( '\n' )[ 0 ], front: '' } );
		}
		if ( e.shot ) {
			const dir = path.join( OUT, 'artifacts', tag );
			fs.mkdirSync( dir, { recursive: true } );
			fs.writeFileSync( path.join( dir, 'error-viewport.png' ), e.shot );
		}
	} finally {
		await frontCtx.close();
		await editorCtx.close();
	}
	r.ms = Date.now() - t0;
	// pass, fail, excluded (an unavailable entry: part of the pair has nothing to compare), or quarantined
	// (a quarantine entry absorbed at least one difference). Only pass counts as passed.
	r.pass = r.failures.length === 0;
	const by = ( p ) => r.allowed.some( ( a ) => String( a.entry ).startsWith( p ) );
	// gap: passed only because a recorded gap entry matched; pass: clean (editor chrome entries aside).
	r.status = ! r.pass ? 'fail' : by( 'unavailable-' ) ? 'excluded' : by( 'quarantine-' ) ? 'quarantined' : by( 'gap-' ) ? 'gap' : 'pass';
	return r;
}

function report( result ) {
	const lines = [ `# Editor parity: ${ result.summary.pass ? 'pass' : 'FAIL' }`, '' ];
	const p = result.provenance;
	lines.push( `WordPress ${ p.wordpress.version }, PHP ${ p.php.version }, child ${ p.child.sha.slice( 0, 12 ) }${ p.child.dirty ? ' (dirty)' : '' } v${ p.child.version }, Ollie ${ p.ollie.sha.slice( 0, 12 ) } v${ p.ollie.version }, Post Kinds ${ p.postKinds.sha.slice( 0, 12 ) } v${ p.postKinds.version }, Post Formats ${ p.postFormats.sha.slice( 0, 12 ) } v${ p.postFormats.version }.`, '' );
	const s = result.summary;
	lines.push( `Subjects ${ s.subjects } (${ result.selection }), pairs ${ s.pairs }, passed clean ${ s.passed }, passed on a gap ${ s.gap }, quarantined ${ s.quarantined }, excluded ${ s.excluded }, failed ${ s.failed }. Boot ${ ( result.timing.bootMs / 1000 ).toFixed( 1 ) } s, total ${ ( result.timing.totalMs / 1000 ).toFixed( 1 ) } s, shard ${ result.shard }.`, '' );
	const quarantined = result.results.filter( ( r ) => r.status === 'quarantined' );
	if ( quarantined.length ) {
		lines.push( '## Quarantined (recorded, not gating)', '', '| Subject | View | Difference |', '|---|---|---|' );
		for ( const r of quarantined ) for ( const a of r.allowed.filter( ( x ) => x.entry.startsWith( 'quarantine-' ) ) ) lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | ${ a.scope } ${ a.key ? `${ a.key }.` : '' }${ a.property || a.class || a.kind }: ${ String( a.editor ?? a.value ?? '' ).replace( /\|/g, '\\|' ) } / ${ String( a.front ?? '' ).replace( /\|/g, '\\|' ) } |` );
		lines.push( '' );
	}
	if ( result.coverage ) lines.push( `Coverage: ${ result.coverage.rows } rows, ${ result.coverage.required } required, ${ result.coverage.covered } covered, ${ result.coverage.excluded } excluded, ${ result.coverage.missing } missing.`, '' );
	if ( result.problems.length ) lines.push( '## Run problems', '', ...result.problems.map( ( x ) => `- ${ x }` ), '' );
	const failed = result.results.filter( ( r ) => ! r.pass );
	if ( failed.length ) {
		lines.push( '## Failures', '', '| Subject | View | What | Editor | Front |', '|---|---|---|---|---|' );
		for ( const r of failed ) {
			for ( const f of r.failures.slice( 0, 12 ) ) lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | ${ f.scope } ${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind || '' } | ${ String( f.editor ?? '' ).replace( /\|/g, '\\|' ) } | ${ String( f.front ?? '' ).replace( /\|/g, '\\|' ) } |` );
			if ( r.failures.length > 12 ) lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | … ${ r.failures.length - 12 } more | | |` );
		}
		lines.push( '' );
	}
	return lines.join( '\n' );
}

async function main() {
	const t0 = Date.now();
	const problems = [];
	// allowlist.json: hand-written exceptions. baseline-gaps.json: differences main already had when the
	// harness landed, recorded by merge.mjs --record-gaps; any change to either observed value fails.
	const allow = { entries: [], problems: [] };
	for ( const file of RECORD ? [ 'allowlist.json' ] : [ 'allowlist.json', 'baseline-gaps.json' ] ) {
		if ( ! fs.existsSync( path.join( HERE, file ) ) ) continue;
		const a = loadAllowlist( path.join( HERE, file ) );
		allow.entries.push( ...a.entries );
		problems.push( ...a.problems.map( ( p ) => `${ file }: ${ p }` ) );
	}
	setWebfonts( webfonts() );
	const fx = loadFontExceptions( path.join( HERE, 'font-exceptions.json' ) );
	fontExceptions = fx.entries;
	problems.push( ...fx.problems.map( ( p ) => `font-exceptions.json: ${ p }` ) );
	const { subjects } = await import( './subjects.mjs' );
	const { mode, picked } = await select( subjects );
	const mine = picked.slice().sort( ( a, b ) => a.id.localeCompare( b.id ) ).filter( ( _s, i ) => i % shardCount === shardIndex - 1 );
	console.log( `subjects: ${ mine.length } of ${ picked.length } selected (${ mode }), shard ${ shardIndex }/${ shardCount }; ${ viewports.join( '+' ) } × ${ schemes.join( '+' ) }` );

	// --pin post-kinds=<sha>[,xfn=<sha>]: a plugin pull request's candidate SHAs replace the lock's for this run.
	const pins = Object.fromEntries( list( opt( '--pin', '' ) ).map( ( x ) => x.split( '=' ) ) );
	const deps = pinRepos( WORK, LOCK, pins );
	const child = exportChild( WORK );
	const srv = await boot( { workDir: WORK, port: PORT, child, deps } );
	console.log( `boot: ${ ( srv.bootMs / 1000 ).toFixed( 1 ) } s at ${ srv.url }` );
	const browser = await launch();
	let result;
	try {
		const probeCtx = await browser.newContext();
		const prov = await provenance( probeCtx.request, srv.url, { child, deps } );
		await probeCtx.close();
		fs.writeFileSync( path.join( WORK, 'provenance.json' ), JSON.stringify( prov ) );
		if ( prov.wordpress.version !== LOCK.wordpress ) problems.push( `WordPress ${ prov.wordpress.version } booted; parity.lock.json asks for ${ LOCK.wordpress }` );
		if ( ! prov.postKinds.active || ! prov.postFormats.active || ! prov.xfn.active ) problems.push( 'Post Kinds, Post Formats or Link Extension for XFN is not active' );
		if ( prov.image !== 'gd' ) problems.push( 'no GD in Playground PHP: the image fixtures have no image' );

		let coverage = null;
		if ( args.includes( '--coverage-check' ) ) {
			const { generate } = await import( './coverage/generate.mjs' );
			const manifest = await generate( { depsDir: path.join( WORK, 'deps' ), runtimeFile: path.join( WORK, 'provenance.json' ) } );
			fs.writeFileSync( path.join( OUT, 'coverage-manifest.json' ), JSON.stringify( manifest, null, '\t' ) );
			coverage = { ...manifest.counts, exclusions: manifest.rows.filter( ( x ) => x.status === 'excluded' ).map( ( x ) => ( { id: x.id, kind: x.exclusionKind, reason: x.reason } ) ), coveredRows: manifest.rows.filter( ( x ) => x.status === 'covered' ).map( ( x ) => ( { id: x.id, fixtures: x.fixtures } ) ) };
			for ( const r of manifest.rows.filter( ( x ) => x.status === 'missing' ) ) problems.push( `coverage: required row ${ r.id } has no fixture (${ r.sources.join( ', ' ) })` );
			for ( const f of manifest.stale ) problems.push( `coverage: ${ f } is stale; run node tests/parity/coverage/generate.mjs --deps <deps> --runtime <provenance.json> --write` );
			for ( const id of manifest.unusedExclusions ) problems.push( `coverage: exclusion ${ id } names no row` );
			for ( const id of manifest.unknownCovers ) problems.push( `coverage: a subject covers ${ id }, which is not a row` );
		}

		const state = await login( browser, srv.url );
		const tSeed = Date.now();
		// Every run seeds every subject's post, so blocks that list other posts (dashboards, feeds) see the
		// same site in every shard and in the pull-request job; only this run's subjects are captured.
		const seeded = await seed( browser, srv.url, state, subjects );
		const seedMs = Date.now() - tSeed;
		const jobs = [];
		const results = [];
		for ( const s of mine ) {
			const info = seeded[ s.id ] || { error: 'seed: no result' };
			if ( info.error ) {
				for ( const viewport of viewports ) for ( const scheme of schemes ) results.push( { subject: s.id, viewport, scheme, pass: false, status: 'fail', failures: [ { scope: 'run', kind: 'seed', editor: info.error, front: '' } ], allowed: [] } );
				continue;
			}
			const subject = { ...s, postId: info.id, link: info.link };
			for ( const viewport of viewports ) for ( const scheme of schemes ) jobs.push( { subject, viewport, scheme } );
		}
		const tPairs = Date.now();
		results.push( ...await pool( jobs, CONCURRENCY, async ( j, i ) => {
			const r = await comparePair( browser, srv.url, state, j.subject, j.viewport, j.scheme, allow.entries );
			console.log( `${ String( i + 1 ).padStart( 3 ) }/${ jobs.length } ${ r.pass ? 'pass' : 'FAIL' } ${ r.subject } ${ r.viewport } ${ r.scheme } ${ ( r.ms / 1000 ).toFixed( 1 ) }s${ r.pass ? '' : `  ${ r.failures.slice( 0, 3 ).map( ( f ) => `${ f.scope }:${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind }` ).join( ' ' ) }` }` );
			return r;
		} ) );
		const pairsMs = Date.now() - tPairs;
		const passed = results.filter( ( r ) => r.status === 'pass' ).length;
		const quarantined = results.filter( ( r ) => r.status === 'quarantined' ).length;
		const excluded = results.filter( ( r ) => r.status === 'excluded' ).length;
		const gapBacked = results.filter( ( r ) => r.status === 'gap' ).length;
		const failedPairs = results.filter( ( r ) => ! r.pass ).length;
		result = {
			schema: 'courtneyr-child/editor-parity@1',
			when: new Date().toISOString(),
			selection: mode,
			record: RECORD,
			// Which run this is: merge.mjs refuses the same results submitted as two attempts.
			instance: crypto.randomUUID(),
			// The subjects this shard was planned to run, for merge.mjs to check its rows against.
			planned: mine.map( ( s ) => s.id ),
			webfonts: webfonts(),
			shard: `${ shardIndex }/${ shardCount }`,
			provenance: { ...prov, blockStyles: undefined },
			coverage,
			problems,
			summary: { pass: ! problems.length && ! failedPairs, subjects: mine.length, pairs: results.length, passed, quarantined, excluded, gap: gapBacked, failed: failedPairs },
			timing: {
				bootMs: srv.bootMs, seedMs, pairsMs, totalMs: Date.now() - t0, concurrency: CONCURRENCY,
				pairMs: stats( results.map( ( r ) => r.ms ) ), editorMs: stats( results.map( ( r ) => r.timing?.editorMs ) ), frontMs: stats( results.map( ( r ) => r.timing?.frontMs ) ),
			},
			results,
		};
	} finally {
		await browser.close();
		await srv.stop();
	}
	const name = shardCount > 1 ? `results-shard-${ shardIndex }-of-${ shardCount }` : 'results';
	fs.writeFileSync( path.join( OUT, `${ name }.json` ), JSON.stringify( result, null, '\t' ) );
	fs.writeFileSync( path.join( OUT, `${ name }.md` ), report( result ) );
	console.log( '\n' + report( result ).split( '\n' ).slice( 0, 8 ).join( '\n' ) );
	console.log( `\nresults: ${ path.join( OUT, `${ name }.json` ) }` );
	process.exitCode = result.summary.pass ? 0 : 1;
}

main().catch( ( e ) => {
	console.error( e );
	process.exitCode = 2;
} );
