// Council round 3 reproductions, without a browser. Each fails on #409 00227ea / #410 9ecc4d6.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { comparePixels } from '../lib/pixels.mjs';
import { pin, checkPins } from '../lib/pins.mjs';

const W = 300;
const H = 200;
const hex = ( h ) => [ 1, 3, 5 ].map( ( i ) => parseInt( h.slice( i, i + 2 ), 16 ) );
const blank = ( w = W, h = H ) => {
	const p = new PNG( { width: w, height: h } );
	for ( let i = 0; i < w * h; i++ ) p.data.set( [ 251, 250, 245, 255 ], i * 4 );
	return p;
};
const rect = ( p, x0, y0, w, h, rgb ) => {
	for ( let y = y0; y < y0 + h; y++ ) for ( let x = x0; x < x0 + w; x++ ) p.data.set( [ ...rgb, 255 ], ( y * p.width + x ) * 4 );
	return p;
};
const cmp = ( e, f ) => comparePixels( { png: e, masks: [] }, { png: f, masks: [] } );
const record = ( e, f ) => pin( [ cmp( e(), f() ).evidence, cmp( e(), f() ).evidence, cmp( e(), f() ).evidence ] );
const check = ( p, e, f ) => checkPins( p.view, p, cmp( e, f ).evidence );

// Text-like glyph rows: 3 px strokes with a lighter antialiased pixel at each end, as text paints.
function text( p, color, x0 = 40, y0 = 60 ) {
	for ( let row = 0; row < 4; row++ ) {
		for ( let g = 0; g < 12; g++ ) {
			const x = x0 + g * 18;
			const y = y0 + row * 14;
			rect( p, x, y, 12, 3, color );
			rect( p, x - 1, y, 1, 3, color.map( ( c ) => Math.round( ( c + 251 ) / 2 ) ) );
			rect( p, x + 12, y, 1, 3, color.map( ( c ) => Math.round( ( c + 251 ) / 2 ) ) );
		}
	}
	return p;
}

test( 'M1 (Claude): front text #767676 turned #8a8a8a inside a reflow gap fails (4.54:1 → 3.45:1)', () => {
	const p = record( () => blank(), () => text( blank(), hex( '#767676' ) ) );
	assert.equal( p.ok, true, p.reason );
	assert.equal( check( p, blank(), text( blank(), hex( '#767676' ) ) ).ok, true );
	const r = check( p, blank(), text( blank(), hex( '#8a8a8a' ) ) );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /a recolor, not jitter|solid pinned px changed/ );
} );

test( 'M1 (Sol): a 40×5 mark #747474 turned #888888 fails (4.67:1 → 3.54:1)', () => {
	const p = record( () => blank(), () => rect( blank(), 100, 100, 40, 5, hex( '#747474' ) ) );
	const r = check( p, blank(), rect( blank(), 100, 100, 40, 5, hex( '#888888' ) ) );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /solid pinned px changed color/ );
} );

test( 'M1: a link #0066cc turned #147ae0 fails', () => {
	const p = record( () => blank(), () => text( blank(), hex( '#0066cc' ) ) );
	const r = check( p, blank(), text( blank(), hex( '#147ae0' ) ) );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /moved by a mean of 20\.0,20\.0,20\.0|solid pinned px/ );
} );

test( 'M1 control: antialiasing jitter that averages zero still passes', () => {
	// A checker gap has no solid pixel; each pixel moves by ±12, alternating, so the mean stays at 0.
	const checker = ( jitter = 0 ) => {
		const p = blank();
		for ( let y = 80; y < 110; y++ ) for ( let x = 60; x < 240; x++ ) {
			const base = ( x + y ) % 2 ? 90 : 170;
			const j = jitter * ( ( x + 2 * y ) % 2 ? 1 : -1 );
			p.data.set( [ base + j, base + j, base + j, 255 ], ( y * W + x ) * 4 );
		}
		return p;
	};
	const p = record( () => blank(), () => checker() );
	assert.equal( p.ok, true, p.reason );
	const r = check( p, blank(), checker( 12 ) );
	assert.equal( r.ok, true, r.reasons.join( '; ' ) );
} );

test( 'M2 (Sol): 15×15 patches at x=40 in one attempt and x=140 in another are not pinned as one gap', () => {
	const at = ( x ) => rect( blank(), x, 90, 15, 15, [ 200, 30, 30 ] );
	const r = pin( [ cmp( blank(), at( 40 ) ).evidence, cmp( blank(), at( 140 ) ).evidence, cmp( blank(), at( 40 ) ).evidence ] );
	assert.equal( r.ok, false );
	assert.match( r.reason, /disagree on the gap's footprint/ );
	assert.equal( pin( [ cmp( blank(), at( 40 ) ).evidence, cmp( blank(), at( 40 ) ).evidence ] ).ok, false, 'two attempts are not enough' );
} );

test( 'M3 (Sol): a 4×20 red patch on each side of a pinned 1×110 line is one 160 px change, and fails', () => {
	const line = () => rect( blank(), 150, 40, 1, 110, [ 40, 40, 40 ] );
	const p = record( () => blank(), line );
	const planted = rect( rect( line(), 146, 80, 4, 20, [ 220, 0, 0 ] ), 151, 80, 4, 20, [ 220, 0, 0 ] );
	const r = check( p, blank(), planted );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /new pixels in one connected change \(pinned pixels included\) cover 160 CSS px²/ );
} );

// settleFonts in a DOM mock: the family's loaded faces, and one keyed node asking for family, weight, style.
async function fontsFor( faces, family, weight, style = 'normal' ) {
	const { settleFonts } = await import( '../lib/capture.mjs' );
	const nodes = [ { getAttribute: () => 'title' } ];
	const saved = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, requestAnimationFrame: globalThis.requestAnimationFrame };
	globalThis.document = {
		querySelectorAll: ( sel ) => ( sel.includes( 'img' ) ? [] : nodes ),
		fonts: Object.assign( faces.map( ( f ) => ( { status: 'loaded', style: 'normal', ...f } ) ), { load: async () => [], ready: Promise.resolve() } ),
	};
	globalThis.getComputedStyle = () => ( { fontFamily: `"${ family }", serif`, fontStyle: style, fontWeight: String( weight ), fontSize: '16px' } );
	globalThis.requestAnimationFrame = ( f ) => setTimeout( f, 0 );
	try {
		return await settleFonts( { webfonts: [ 'Roboto Slab', 'Barlow', 'Rock Salt' ] } );
	} finally {
		Object.assign( globalThis, saved );
	}
}

test( 'Fonts: Roboto Slab 700 against a 400-only face is a synthesized bold, and fails', async () => {
	const { fontSynthesisFailures } = await import( '../lib/allowlist.mjs' );
	const r = await fontsFor( [ { family: '"Roboto Slab"', weight: '400' } ], 'Roboto Slab', 700 );
	assert.deepEqual( r.synthesized, [ 'roboto slab|bold|title' ] );
	assert.equal( fontSynthesisFailures( r.synthesized, [], 'front' )[ 0 ]?.kind, 'font-synthesized' );
} );

test( 'Fonts: Barlow 430 against Barlow 400 and 700 is ordinary matching, and passes', async () => {
	const r = await fontsFor( [ { family: 'Barlow', weight: '400' }, { family: 'Barlow', weight: '400', style: 'italic' }, { family: 'Barlow', weight: '700' } ], 'Barlow', 430 );
	assert.deepEqual( r.synthesized, [] );
	assert.deepEqual( r.undeclared, [] );
	assert.deepEqual( ( await fontsFor( [ { family: '"Roboto Slab"', weight: '100 900' } ], 'Roboto Slab', 700 ) ).synthesized, [], 'a variable face covers bold' );
} );

test( 'Fonts: a synthesized italic fails unless font-exceptions.json lists that family and style', async () => {
	const { fontSynthesisFailures, loadFontExceptions } = await import( '../lib/allowlist.mjs' );
	const listed = loadFontExceptions( path.join( PARITY, 'font-exceptions.json' ), '2026-12-01' );
	assert.deepEqual( listed.problems, [] );
	const slab = await fontsFor( [ { family: '"Roboto Slab"', weight: '100 900' } ], 'Roboto Slab', 500, 'italic' );
	assert.deepEqual( slab.synthesized, [ 'roboto slab|italic|title' ] );
	assert.deepEqual( fontSynthesisFailures( slab.synthesized, listed.entries, 'front' ), [], 'the reviewed Roboto Slab italic' );
	// Rock Salt's synthesized italic and bold are listed (Courtney, 2026-12-01).
	const salt = await fontsFor( [ { family: '"Rock Salt"', weight: '400' } ], 'Rock Salt', 400, 'italic' );
	assert.deepEqual( fontSynthesisFailures( salt.synthesized, listed.entries, 'editor' ), [] );
	assert.deepEqual( fontSynthesisFailures( [ 'rock salt|bold|root' ], listed.entries, 'editor' ), [] );
	// An unlisted family that synthesizes italic fails: here Barlow with only a normal face loaded.
	const barlow = await fontsFor( [ { family: 'Barlow', weight: '400' } ], 'Barlow', 400, 'italic' );
	assert.deepEqual( barlow.synthesized, [ 'barlow|italic|title' ] );
	assert.equal( fontSynthesisFailures( barlow.synthesized, listed.entries, 'editor' )[ 0 ]?.kind, 'font-synthesized' );
	// The exception names a style: a synthesized Roboto Slab bold is still a failure.
	assert.equal( fontSynthesisFailures( [ 'roboto slab|bold|title' ], listed.entries, 'front' ).length, 1 );
	// Its expiry is enforced.
	assert.ok( loadFontExceptions( path.join( PARITY, 'font-exceptions.json' ), '2027-03-02' ).problems.some( ( p ) => p.includes( 'expired' ) ) );
} );

// --- M4, M5, M6, M7 ---------------------------------------------------------------------------------
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allowed, loadAllowlist } from '../lib/allowlist.mjs';
import * as capture from '../lib/capture.mjs';
import { changedSelection } from '../lib/select.mjs';

const PARITY = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..' );
const real = loadAllowlist( path.join( PARITY, 'allowlist.json' ), '2026-12-01' ).entries;
const problemsOf = ( entries, today = '2026-12-01' ) => {
	const f = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-' ) ), 'a.json' );
	fs.writeFileSync( f, JSON.stringify( { entries } ) );
	return loadAllowlist( f, today ).problems;
};
const base = { owner: 'o', reason: 'r', date: '2026-12-01', expires: '2027-02-01' };

test( 'M4 (Claude): the checkin dashboard and field notes quarantines, which waived any share, are refused; both are flicker exclusions now', () => {
	const old = { ...base, id: 'quarantine-plugin-post-kinds-indieweb-checkin-dashboard', scope: 'quarantine', subject: 'plugin-post-kinds-indieweb-checkin-dashboard', views: [ 'desktop light' ], kinds: [ 'diff', 'region' ], bounds: { diff: { maxPct: 100 }, region: { maxCssPx2: 220626 } } };
	const p = problemsOf( [ old ] );
	assert.ok( p.some( ( x ) => x.includes( 'maxPct, at most 4' ) ), p.join( '; ' ) );
	assert.ok( p.some( ( x ) => x.includes( 'within box' ) ), p.join( '; ' ) );
	for ( const subject of [ 'plugin-post-kinds-indieweb-checkin-dashboard', 'pattern-cr-home-field-notes' ] ) {
		assert.equal( real.some( ( e ) => e.scope === 'quarantine' && e.subject === subject ), false, subject );
		const d = { scope: 'pixel', key: 'root', kind: 'diff', value: 91.2 };
		assert.equal( allowed( real, subject, d, 'desktop light' )?.kind, 'flicker', subject );
	}
	// The one waiver lifts the cap for cr-tape desktop dark only (waiver.test.mjs holds it to that entry).
	assert.ok( real.filter( ( e ) => e.scope === 'quarantine' && e.waiver === undefined ).every( ( e ) => ! e.bounds.diff || e.bounds.diff.maxPct <= 4 ) );
	assert.ok( real.filter( ( e ) => e.waiver !== undefined ).length <= 1 );
} );

test( 'M4 (Sol): a region bound at the element\'s area, and a patch outside the cited box, are refused', () => {
	const blogroll = { ...base, id: 'quarantine-b', scope: 'quarantine', subject: 'b', views: [ 'desktop light' ], kinds: [ 'region' ], bounds: { region: { maxCssPx2: 68495, within: { x: 0, y: 0, width: 721, height: 95 } } } };
	const repaint = { scope: 'pixel', key: 'root', kind: 'region', value: 900, bbox: { x: 100, y: 20, width: 30, height: 30 }, areaCssPx2: 68495 };
	assert.equal( allowed( [ blogroll ], 'b', repaint, 'desktop light' ), null, 'a 30×30 red repaint under a bound as large as the element' );
	const patch = { scope: 'pixel', key: 'root', kind: 'region', value: 225, bbox: { x: 400, y: 300, width: 39, height: 39 }, areaCssPx2: 108771 };
	assert.equal( allowed( real, 'style-core-image--media-boxed', patch, 'pixel7 light' ), null, 'a 15×15 CSS px patch away from the boxed image edge' );
	assert.equal( allowed( real, 'style-core-image--media-boxed', { ...patch, value: 144.69, bbox: { x: 0, y: 189, width: 997, height: 1 } }, 'pixel7 light' )?.id, 'quarantine-style-core-image--media-boxed' );
} );

test( 'M4: a style quarantine names its values, not only its properties', () => {
	const q = { ...base, id: 'quarantine-s', scope: 'quarantine', subject: 's', views: [ 'pixel7 dark' ], kinds: [ 'style' ], bounds: { style: { values: [ { key: 'root', property: 'margin-left', editor: '0px', front: '46px' } ] } } };
	assert.deepEqual( problemsOf( [ q ] ), [] );
	assert.ok( problemsOf( [ { ...q, bounds: { style: { keys: [ 'root' ], properties: [ 'margin-left' ] } } } ] ).some( ( x ) => x.includes( 'values' ) ) );
	const d = { scope: 'style', key: 'root', kind: 'style', property: 'margin-left', editor: '0px', front: '46px' };
	assert.equal( allowed( [ q ], 's', d, 'pixel7 dark' )?.id, 'quarantine-s' );
	assert.equal( allowed( [ q ], 's', { ...d, front: '200px' }, 'pixel7 dark' ), null );
} );

test( 'M4 (Sol): an editor-side failure still checks the front page\'s identity', async () => {
	const unstable = { scope: 'render', key: 'root', kind: 'unstable', side: 'editor', count: 5 };
	const wrong = await capture.otherSideIdentity( unstable, async () => 'front: asked for http://x/p/, landed on http://x/wp-login.php' );
	assert.equal( wrong?.kind, 'wrong-page' );
	assert.equal( allowed( real, 'style-core-quote--comment-card', wrong, 'desktop light' ), null );
	assert.equal( await capture.otherSideIdentity( unstable, async () => null ), null );
	let probed = false;
	assert.equal( await capture.otherSideIdentity( { ...unstable, side: 'front' }, async () => ( probed = true, 'x' ) ), null );
	assert.equal( probed, false, 'a front-side failure already reached the front' );
} );

test( 'Dates: a date that is not on the calendar is refused', () => {
	const e = { ...base, id: 'unavailable-x', scope: 'unavailable', subject: 'x', views: [ 'desktop light' ], kind: 'flicker' };
	assert.deepEqual( problemsOf( [ e ] ), [] );
	assert.ok( problemsOf( [ { ...e, expires: '2027-99-99' } ] ).some( ( x ) => x.includes( 'real YYYY-MM-DD' ) ) );
	assert.ok( problemsOf( [ { ...e, expires: '2027-02-30' } ] ).some( ( x ) => x.includes( 'real YYYY-MM-DD' ) ) );
} );

test( 'Expiry: the quarantine and unavailable entries do not all expire on one day', () => {
	const days = new Set( real.filter( ( e ) => [ 'quarantine', 'unavailable' ].includes( e.scope ) ).map( ( e ) => e.expires ) );
	assert.ok( days.size >= 8, `${ days.size } expiry dates` );
} );

// merge.mjs, run as the gate runs it.
const VIEWS = [ 'desktop light', 'desktop dark', 'pixel7 light', 'pixel7 dark' ];
const prov = { wordpress: { version: '7.2' }, php: { version: '8.4' }, child: { sha: 'c'.repeat( 40 ) }, ollie: { sha: 'o'.repeat( 40 ) }, postKinds: { sha: 'k'.repeat( 40 ) }, postFormats: { sha: 'f'.repeat( 40 ) }, xfn: { sha: 'x'.repeat( 40 ) } };
const pair = ( subject, view, extra = {} ) => {
	const [ viewport, scheme ] = view.split( ' ' );
	return { subject, viewport, scheme, pass: true, status: 'pass', failures: [], allowed: [], ...extra };
};
const shard = ( subjects, label, extra = {} ) => ( {
	shard: label, selection: 'all', record: false, provenance: prov, problems: [], instance: crypto.randomUUID(), planned: subjects,
	results: subjects.flatMap( ( s ) => VIEWS.map( ( v ) => pair( s, v ) ) ),
	summary: { pairs: subjects.length * 4, failed: 0 }, timing: { bootMs: 1, totalMs: 1 }, ...extra,
} );
function merge( files, subjects, shards ) {
	const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'parity-merge-' ) );
	files.forEach( ( f, i ) => {
		fs.mkdirSync( path.join( dir, `s${ i }` ) );
		fs.writeFileSync( path.join( dir, `s${ i }`, `results-shard-${ i + 1 }-of-${ shards }.json` ), JSON.stringify( f ) );
	} );
	fs.writeFileSync( path.join( dir, 'expected.json' ), JSON.stringify( { subjects, viewports: [ 'desktop', 'pixel7' ], schemes: [ 'light', 'dark' ], shards } ) );
	try {
		return { code: 0, out: execFileSync( process.execPath, [ path.join( PARITY, 'merge.mjs' ), dir, '--gaps', 'none', '--expect', path.join( dir, 'expected.json' ) ], { encoding: 'utf8' } ) };
	} catch ( e ) {
		return { code: e.status, out: e.stdout };
	}
}

test( 'M5 control: two shards that match the plan pass', () => {
	const r = merge( [ shard( [ 'a' ], '1/2' ), shard( [ 'b' ], '2/2' ) ], [ 'a', 'b' ], 2 );
	assert.equal( r.code, 0, r.out );
} );

test( 'M5 (Sol): a shard whose rows are not its planned share fails', () => {
	const r = merge( [ shard( [ 'b' ], '1/2' ), shard( [ 'a' ], '2/2' ) ], [ 'a', 'b' ], 2 );
	assert.equal( r.code, 1 );
	assert.match( r.out, /not its share of the plan|not its 1 planned/ );
} );

test( 'M5 (Sol): shards built from different dependency SHAs fail', () => {
	const b = shard( [ 'b' ], '2/2' );
	b.provenance = { ...prov, ollie: { sha: 'e'.repeat( 40 ) } };
	const r = merge( [ shard( [ 'a' ], '1/2' ), b ], [ 'a', 'b' ], 2 );
	assert.equal( r.code, 1 );
	assert.match( r.out, /disagree on the child, Ollie, plugin SHAs/ );
} );

test( 'M5 (Sol): the same results submitted twice fail', () => {
	const a = shard( [ 'a' ], '1/2' );
	const b = shard( [ 'b' ], '2/2', { instance: a.instance } );
	const r = merge( [ a, b ], [ 'a', 'b' ], 2 );
	assert.equal( r.code, 1 );
	assert.match( r.out, /submitted more than once/ );
} );

test( 'M5 (Sol): a row marked pass that carries failures fails', () => {
	const a = shard( [ 'a' ], '1/1' );
	a.results[ 0 ].failures = [ { scope: 'style', key: 'root', kind: 'style', property: 'color', editor: 'x', front: 'y' } ];
	const r = merge( [ a ], [ 'a' ], 1 );
	assert.equal( r.code, 1 );
	assert.match( r.out, /is marked pass \(pass\) with 1 failures/ );
} );

test( 'Report: passes that rest on a recorded gap are counted apart from clean passes', () => {
	const a = shard( [ 'a' ], '1/1' );
	a.results[ 0 ] = { ...a.results[ 0 ], status: 'gap', allowed: [ { entry: 'gap-a-style-root-color' } ] };
	const r = merge( [ a ], [ 'a' ], 1 );
	assert.match( r.out, /3 passed clean, 1 passed on a recorded gap/ );
} );

const edge = ( rows, width = 100 ) => {
	const p = new PNG( { width, height: 100 } );
	for ( let i = 0; i < width * 100; i++ ) p.data.set( [ 255, 255, 255, 255 ], i * 4 );
	for ( let y = 0; y < rows; y++ ) for ( let x = 0; x < width; x++ ) p.data.set( [ 0, 0, 0, 255 ], ( y * width + x ) * 4 );
	return p;
};

test( 'M6 (Gemini): a thinner uniform edge is measured, not slid into place (4→2, 6→3, 4→3, 3→2, 2→1)', () => {
	for ( const [ t1, t2 ] of [ [ 4, 2 ], [ 6, 3 ], [ 4, 3 ], [ 3, 2 ], [ 2, 1 ] ] ) {
		const r = comparePixels( { png: edge( t1 ), masks: [] }, { png: edge( t2 ), masks: [] } );
		const want = ( t1 - t2 ) * 100;
		assert.deepEqual( r.shift, { dx: 0, dy: 0 }, `${ t1 }→${ t2 } shift` );
		assert.ok( r.largestRegion.cssPx2 >= want - 2, `${ t1 }→${ t2 }: ${ r.largestRegion.cssPx2 } CSS px², expected about ${ want }` );
		if ( want >= 200 ) assert.equal( r.pass, false, `${ t1 }→${ t2 } passed` );
		// On a 300 px wide element even a 1 px thinning is a 300 CSS px² change.
		assert.equal( comparePixels( { png: edge( t1, 300 ), masks: [] }, { png: edge( t2, 300 ), masks: [] } ).pass, false, `${ t1 }→${ t2 } at 300 px` );
	}
} );

test( 'M6 control: a real 1 px reflow of 2D content still aligns and passes', () => {
	const textAt = ( dy ) => {
		const p = edge( 0, 200 );
		for ( let g = 0; g < 8; g++ ) for ( let y = 40 + dy; y < 52 + dy; y++ ) for ( let x = 10 + g * 22; x < 24 + g * 22; x++ ) if ( x % 3 && ( y - dy ) % 4 ) p.data.set( [ 30, 30, 30, 255 ], ( y * 200 + x ) * 4 );
		return p;
	};
	const r = comparePixels( { png: textAt( 1 ), masks: [] }, { png: textAt( 0 ), masks: [] } );
	assert.deepEqual( r.shift, { dx: 0, dy: 1 } );
	assert.equal( r.pass, true, r.reasons.join( '; ' ) );
} );

test( 'M7 (Gemini): editing storybook/recipes.mjs or .gitattributes selects every subject', () => {
	const all = Array.from( { length: 214 }, ( _x, i ) => ( { id: `s${ i }`, smoke: i < 4 } ) );
	for ( const f of [ 'storybook/recipes.mjs', '.gitattributes' ] ) assert.equal( changedSelection( [ f ], all ).length, 214, f );
	assert.equal( changedSelection( [ 'storybook/README.md' ], all ).length, 4 );
} );
