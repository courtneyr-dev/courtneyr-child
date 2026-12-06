// Round-2 review checks, without a browser: the gate fails closed (A), quarantines are bounded (C), and
// the round-1 items C3, C4 and D1 (D). Each one fails on the round-2 heads (#409 495a1e6, #410 cc13fd9).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { allowed, loadAllowlist } from '../lib/allowlist.mjs';
import { recordGaps } from '../lib/ratchet.mjs';
import { changedSelection } from '../lib/select.mjs';
import { settleFonts } from '../lib/capture.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const PARITY = path.resolve( HERE, '..' );
const ALLOWLIST = path.join( PARITY, 'allowlist.json' );
const real = loadAllowlist( ALLOWLIST, '2026-11-30' ).entries;

// --- A: the gate fails closed -------------------------------------------------------------------

const VIEWS = [ 'desktop light', 'desktop dark', 'pixel7 light', 'pixel7 dark' ];
const prov = { wordpress: { version: '7.2' }, php: { version: '8.4' }, child: { sha: 'c'.repeat( 40 ) }, ollie: { sha: 'o'.repeat( 40 ) }, postKinds: { sha: 'k'.repeat( 40 ) }, postFormats: { sha: 'f'.repeat( 40 ) } };
const pair = ( subject, view, extra = {} ) => {
	const [ viewport, scheme ] = view.split( ' ' );
	return { subject, viewport, scheme, pass: true, status: 'pass', failures: [], allowed: [], ...extra };
};
const shardFile = ( results, { shard = '1/1', selection = 'all', planned } = {} ) => ( {
	shard, selection, record: false, provenance: prov, problems: [], results,
	instance: crypto.randomUUID(),
	planned: planned || [ ...new Set( results.map( ( r ) => r.subject ) ) ].sort( ( a, b ) => a.localeCompare( b ) ),
	summary: { pairs: results.length, failed: results.filter( ( r ) => ! r.pass ).length },
	timing: { bootMs: 1, totalMs: 1 },
} );
function merge( layout, expected, ...flags ) {
	const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'parity-merge-' ) );
	for ( const [ rel, body ] of Object.entries( layout ) ) {
		fs.mkdirSync( path.dirname( path.join( dir, rel ) ), { recursive: true } );
		fs.writeFileSync( path.join( dir, rel ), JSON.stringify( body ) );
	}
	const args = [ path.join( PARITY, 'merge.mjs' ), dir, '--gaps', 'none' ];
	if ( expected ) {
		fs.writeFileSync( path.join( dir, 'expected.json' ), JSON.stringify( expected ) );
		args.push( '--expect', path.join( dir, 'expected.json' ) );
	}
	let out;
	let code = 0;
	try {
		out = execFileSync( process.execPath, [ ...args, ...flags ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } );
	} catch ( e ) {
		out = e.stdout;
		code = e.status;
	}
	return { code, out, dir };
}
const expect1 = { subjects: [ 'a' ], viewports: [ 'desktop', 'pixel7' ], schemes: [ 'light', 'dark' ], shards: 1 };
const full = ( extra = {} ) => VIEWS.map( ( v ) => pair( 'a', v, extra ) );

test( 'A3: the merger checks the pairs against the plan: a complete matrix passes, an empty or short one fails', () => {
	assert.equal( merge( { 'results.json': shardFile( full() ) }, expect1 ).code, 0 );
	assert.equal( merge( { 'results.json': shardFile( [] ) }, expect1 ).code, 1, 'zero pairs' );
	assert.equal( merge( { 'results.json': shardFile( full().slice( 1 ) ) }, expect1 ).code, 1, 'one view missing' );
	assert.equal( merge( { 'results.json': shardFile( [ ...full(), pair( 'a', 'desktop light' ) ] ) }, expect1 ).code, 1, 'a pair twice' );
	assert.equal( merge( { 'results.json': shardFile( full(), { shard: '99/1' } ) }, expect1 ).code, 1, 'shard 99/1' );
	assert.equal( merge( { 'results.json': shardFile( full() ) }, null ).code, 1, 'no expected pairs' );
	assert.equal( merge( { 'results.json': shardFile( full() ) }, { ...expect1, subjects: [] } ).code, 1, 'an empty selection' );
} );

test( 'A3: shards that disagree on provenance fail', () => {
	const two = { ...expect1, subjects: [ 'a', 'b' ], shards: 2 };
	const b = shardFile( VIEWS.map( ( v ) => pair( 'b', v ) ), { shard: '2/2' } );
	b.provenance = { ...prov, child: { sha: 'd'.repeat( 40 ) } };
	assert.equal( merge( { 's1/results-shard-1-of-2.json': shardFile( full(), { shard: '1/2' } ), 's2/results-shard-2-of-2.json': b }, two ).code, 1 );
} );

test( 'A1: a missing subject, root, seed or font fails; only an unavailable entry with its reason excludes it', () => {
	const missing = { scope: 'render', key: 'root', kind: 'subject-missing', side: 'front', count: 0, editor: 'present', front: 'front: the post printed no .parity-subject group' };
	const gap = [ { id: 'gap-x-render-root-subject-missing-front', scope: 'render', subject: 'x', key: 'root', kind: 'subject-missing', side: 'front', views: { 'desktop light': { editor: missing.editor, front: missing.front, count: 0 } } } ];
	assert.equal( allowed( gap, 'x', missing, 'desktop light' ), null, 'a recorded missing subject' );
	const bookmark = real.find( ( e ) => e.id === 'unavailable-style-post-kinds-indieweb-bookmark-card--cr-bookmark-index-card' );
	assert.ok( bookmark?.reason );
	assert.equal( allowed( real, bookmark.subject, missing, 'desktop light' )?.id, bookmark.id );
	assert.equal( allowed( real, bookmark.subject, { ...missing, side: 'editor' }, 'desktop light' ), null, 'the other side' );
	assert.equal( allowed( real, bookmark.subject, { ...missing, kind: 'root-count' }, 'desktop light' ), null, 'another kind' );
	for ( const kind of [ 'font-failed', 'font-undeclared', 'empty-capture', 'mask-cap', 'pinned' ] ) assert.equal( allowed( real, bookmark.subject, { scope: 'render', key: 'root', kind, side: 'front' }, 'desktop light' ), null, kind );
	assert.equal( allowed( real, bookmark.subject, { scope: 'run', kind: 'seed', editor: 'seed: no result' }, 'desktop light' ), null, 'seed' );
	const g = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-' ) ), 'g.json' );
	fs.writeFileSync( g, JSON.stringify( { entries: gap.map( ( e ) => ( { ...e, owner: 'o', reason: 'r', date: '2026-11-30', expires: '2027-03-31' } ) ) } ) );
	assert.ok( loadAllowlist( g, '2026-11-30' ).problems.some( ( p ) => p.includes( 'never a recorded gap' ) ) );
} );

test( 'A1: an excluded pair is reported with its reason and never counted as passed; an unused unavailable entry is stale', () => {
	const bookmark = real.find( ( e ) => e.id.startsWith( 'unavailable-style-post-kinds-indieweb-bookmark-card' ) );
	const ex = ( v ) => pair( bookmark.subject, v, { status: 'excluded', allowed: [ { entry: bookmark.id, scope: 'render', kind: 'subject-missing', side: 'front' } ] } );
	const e = { subjects: [ bookmark.subject ], viewports: [ 'desktop', 'pixel7' ], schemes: [ 'light', 'dark' ], shards: 1 };
	const ok = merge( { 'results.json': shardFile( VIEWS.map( ex ) ) }, e );
	assert.equal( ok.code, 0, ok.out );
	assert.match( ok.out, /0 passed clean, 0 passed on a recorded gap, 0 quarantined, 4 excluded/ );
	assert.match( ok.out, /## Excluded pairs[\s\S]*printed no \.parity-subject group/ );
	const back = merge( { 'results.json': shardFile( VIEWS.map( ( v ) => pair( bookmark.subject, v ) ) ) }, e );
	assert.equal( back.code, 1 );
	assert.match( back.out, /Stale entries[\s\S]*unavailable-style-post-kinds-indieweb-bookmark-card/ );
} );

const attemptsOf = ( list, subjects = [ 'a' ] ) => [
	Object.fromEntries( list.map( ( rs, i ) => [ `editor-parity-shard-1-attempt-${ i + 1 }/results.json`, { ...shardFile( rs, { planned: subjects } ), record: true } ] ) ),
	{ subjects, viewports: [ 'desktop', 'pixel7' ], schemes: [ 'light', 'dark' ], shards: 1 },
];
// Three attempts (round 3, M2): the third repeats the first unless given.
const record = ( a1, a2, a3 = a1 ) => {
	const [ layout, e ] = attemptsOf( [ a1, a2, a3 ] );
	const out = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-out-' ) ), 'ceilings' );
	const r = merge( layout, e, '--attempts', '3', '--record-gaps', out );
	return { ...r, wrote: fs.existsSync( path.join( out, 'baseline-gaps.json' ) ) };
};
const fail = ( f ) => ( { pass: false, status: 'fail', failures: [ f ] } );
const style = { scope: 'style', key: 'root', kind: 'style', property: 'color', editor: 'x', front: 'y' };

test( 'A2: record mode writes the ceilings when all three attempts agree', () => {
	const r = record( full( fail( style ) ), full( fail( style ) ) );
	assert.equal( r.code, 0, r.out );
	assert.equal( r.wrote, true );
} );

test( 'A2: record mode exits 1 and writes nothing after a one-attempt difference, an omitted pair, a seed error or a failed font', () => {
	const region = { scope: 'pixel', key: 'root', kind: 'region', value: 250 };
	const cases = {
		'one-attempt pixel difference': [ full( fail( region ) ), full() ],
		'one-attempt exact difference': [ full( fail( style ) ), full() ],
		'an omitted pair': [ full(), full().slice( 1 ) ],
		'an empty attempt': [ full(), [] ],
		'a seed error': [ full(), [ ...full().slice( 1 ), pair( 'a', 'desktop light', fail( { scope: 'run', kind: 'seed', editor: 'seed: no result' } ) ) ] ],
		'a failed font': [ full(), [ ...full().slice( 1 ), pair( 'a', 'desktop light', fail( { scope: 'render', key: 'root', kind: 'font-failed', side: 'front', front: 'Barlow 400 normal: failed to load' } ) ) ] ],
	};
	for ( const [ name, [ a1, a2 ] ] of Object.entries( cases ) ) {
		const r = record( a1, a2 );
		assert.equal( r.code, 1, `${ name }: ${ r.out.split( '\n' ).slice( -6 ).join( ' / ' ) }` );
		assert.equal( r.wrote, false, `${ name } wrote ceilings` );
	}
} );

test( 'A4: a missing root seen in both attempts is refused, never recorded as a waiver', () => {
	const missing = { scope: 'render', key: 'root', kind: 'root-count', side: 'front', count: 0, editor: 'present', front: 'front: subject root …' };
	const r = record( full( fail( missing ) ), full( fail( missing ) ) );
	assert.equal( r.code, 1 );
	assert.equal( r.wrote, false );
	assert.match( r.out, /render root-count can't be a gap/ );
	assert.deepEqual( recordGaps( full( fail( missing ) ), { checkout: 'x', date: '2026-11-30' } ), [] );
} );

// --- C: quarantines are bounded --------------------------------------------------------------------

test( 'C: each new quarantine covers only its cited side, kind, view and size, and nothing past it', () => {
	// A region failure carries where it is and how large the element is (pixels.mjs).
	const edge = { x: 0, y: 189, width: 997, height: 1 };
	const px = ( kind, value, bbox = edge ) => ( { scope: 'pixel', key: 'root', kind, value, bbox, areaCssPx2: 108771 } );
	// Boxed image: region at Pixel 7 light, up to the 144.69 CSS px² cited, inside the box it was seen in.
	assert.equal( allowed( real, 'style-core-image--media-boxed', px( 'region', 144.69 ), 'pixel7 light' )?.id, 'quarantine-style-core-image--media-boxed' );
	assert.equal( allowed( real, 'style-core-image--media-boxed', px( 'region', 144.7 ), 'pixel7 light' ), null );
	assert.equal( allowed( real, 'style-core-image--media-boxed', px( 'region', 12500 ), 'pixel7 light' ), null );
	assert.equal( allowed( real, 'style-core-image--media-boxed', px( 'diff', 1 ), 'pixel7 light' ), null );
	assert.equal( allowed( real, 'style-core-image--media-boxed', px( 'region', 200 ), 'pixel7 dark' ), null );
	// Dark code differs wholesale: it is a flicker exclusion now, not a quarantine.
	assert.equal( real.some( ( e ) => e.id === 'quarantine-style-core-code--dark-code' ), false );
	assert.equal( real.find( ( e ) => e.id === 'unavailable-style-core-code--dark-code-flicker' )?.kind, 'flicker' );
	// Comment Card: editor instability at desktop light only.
	const unstable = ( side ) => ( { scope: 'render', key: 'root', kind: 'unstable', side, count: 5 } );
	assert.equal( allowed( real, 'style-core-quote--comment-card', unstable( 'editor' ), 'desktop light' )?.id, 'quarantine-style-core-quote--comment-card' );
	assert.equal( allowed( real, 'style-core-quote--comment-card', unstable( 'front' ), 'desktop light' ), null );
} );

test( 'C2: a same-kind regression past a quarantine bound fails, for every quarantine', () => {
	// A waiver entry never matches in allowed(); waiver.test.mjs plants past each of its bounds.
	for ( const e of real.filter( ( x ) => x.scope === 'quarantine' && x.waiver === undefined ) ) {
		const v = e.views[ 0 ];
		for ( const k of e.kinds ) {
			const b = e.bounds[ k ];
			const past = {
				diff: () => ( { scope: 'pixel', key: 'root', kind: 'diff', value: b.maxPct + 0.01 } ),
				region: () => ( { scope: 'pixel', key: 'root', kind: 'region', value: b.maxCssPx2 + 1, bbox: b.within, areaCssPx2: 1e9 } ),
				'size-mismatch': () => ( { scope: 'pixel', key: 'root', kind: 'size-mismatch', editor: '100×100', front: `${ 100 + b.maxDeltaWidth + 1 }×100` } ),
				style: () => ( { scope: 'style', key: b.keys[ 0 ], kind: 'style', property: 'z-index', editor: '1', front: '2' } ),
				'painted-font': () => ( { scope: 'style', key: 'never-a-key', kind: 'painted-font', property: 'painted-font', editor: 'a', front: 'b' } ),
				context: () => ( { scope: 'context', class: 'never-a-class', editor: 'present', front: 'absent' } ),
				unstable: () => ( { scope: 'render', key: 'root', kind: 'unstable', side: b.side === 'editor' ? 'front' : 'editor', count: 5 } ),
			}[ k ]();
			assert.equal( allowed( real.filter( ( x ) => x.id === e.id ), e.subject, past, v ), null, `${ e.id } ${ k }` );
		}
	}
} );

test( 'C: a quarantine without bounds, a null expiry or an expired date is refused', () => {
	const file = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-' ) ), 'a.json' );
	const base = { id: 'quarantine-x', scope: 'quarantine', subject: 'x', views: [ 'pixel7 light' ], kinds: [ 'region' ], bounds: { region: { maxCssPx2: 10, within: { x: 0, y: 0, width: 10, height: 10 } } }, owner: 'o', reason: 'r', date: '2026-11-30', expires: '2027-01-31' };
	const problems = ( e, today = '2026-11-30' ) => ( fs.writeFileSync( file, JSON.stringify( { entries: [ e ] } ) ), loadAllowlist( file, today ).problems );
	assert.deepEqual( problems( base ), [] );
	assert.ok( problems( { ...base, bounds: {} } ).some( ( p ) => p.includes( 'needs bounds.region' ) ) );
	assert.ok( problems( { ...base, expires: null } ).length );
	assert.ok( problems( base, '2027-02-01' ).some( ( p ) => p.includes( 'expired' ) ) );
	const quarantined = { region: { scope: 'pixel', key: 'root', kind: 'region', value: 5 } };
	assert.equal( allowed( [ { ...base, bounds: undefined } ], 'x', quarantined.region, 'pixel7 light' ), null );
} );

// --- D: round-1 items still open ---------------------------------------------------------------------

test( 'D1: editing the coverage exclusions, the coverage generator or the merger selects every subject', () => {
	const all = Array.from( { length: 10 }, ( _x, i ) => ( { id: `s${ i }`, smoke: i < 2 } ) );
	for ( const f of [ 'tests/parity/coverage/exclusions.json', 'tests/parity/coverage/generate.mjs', 'tests/parity/merge.mjs' ] ) assert.equal( changedSelection( [ f ], all ).length, 10, f );
} );

test( 'C4: the gate lists every coverage exclusion with its reason, the contact form among them', () => {
	const exclusions = JSON.parse( fs.readFileSync( path.join( PARITY, 'coverage', 'exclusions.json' ), 'utf8' ) ).exclusions.map( ( x ) => ( { id: x.id, kind: x.kind, reason: x.reason } ) );
	const s = shardFile( full() );
	s.coverage = { rows: 1, required: 0, covered: 0, excluded: exclusions.length, missing: 0, exclusions };
	const r = merge( { 'results.json': s }, expect1 );
	assert.equal( r.code, 0, r.out );
	assert.match( r.out, /\| block:courtneyr\/contact-form \| dependency-absent \| Renders the cr_contact_form shortcode/ );
} );

test( 'C3: a theme webfont with no loaded face fails on both sides, even when both fall back alike', async () => {
	const el = ( key, family, weight ) => ( { getAttribute: () => key, family, weight } );
	const run = async ( faces, family = '"Roboto Slab", Georgia, serif', weight = '400' ) => {
		const nodes = [ el( 'title', family, weight ) ];
		const saved = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, requestAnimationFrame: globalThis.requestAnimationFrame };
		globalThis.document = {
			querySelectorAll: ( sel ) => ( sel.includes( 'img' ) ? [] : nodes ),
			// load() returns the declared faces of the requested family, as the browser's FontFaceSet does.
			fonts: Object.assign( faces, { load: async ( spec ) => faces.filter( ( f ) => spec.includes( f.family.replace( /"/g, '' ) ) ), ready: Promise.resolve() } ),
		};
		globalThis.getComputedStyle = ( n ) => ( { fontFamily: n.family, fontStyle: 'normal', fontWeight: n.weight || '400', fontSize: '16px' } );
		globalThis.requestAnimationFrame = ( f ) => setTimeout( f, 0 );
		try {
			return await settleFonts( { webfonts: [ 'Barlow', 'Roboto Slab', 'Rock Salt' ] } );
		} finally {
			Object.assign( globalThis, saved );
		}
	};
	assert.deepEqual( ( await run( [] ) ).undeclared, [ 'roboto slab (title): no loaded face' ] );
	assert.deepEqual( ( await run( [ { family: '"Roboto Slab"', status: 'loaded', weight: '400', style: 'normal' } ] ) ).undeclared, [] );
	assert.deepEqual( ( await run( [], 'Georgia, serif' ) ).undeclared, [], 'a system font is not a webfont' );
} );

test( 'Fixtures: every seeded post has a fixed, distinct date on one day, so dates and post order render alike every run', async () => {
	const { SEED_DATE, seedDates } = await import( '../lib/seed.mjs' );
	assert.match( SEED_DATE, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/ );
	const ids = Array.from( { length: 300 }, ( _x, i ) => `s${ 299 - i }` );
	const d = seedDates( ids );
	assert.deepEqual( d, seedDates( ids.slice().reverse() ), 'independent of seeding order' );
	assert.equal( new Set( Object.values( d ) ).size, 300, 'no two posts share a timestamp' );
	assert.ok( Object.values( d ).every( ( x ) => x.startsWith( SEED_DATE.slice( 0, 10 ) ) ), 'all on one day' );
	const src = fs.readFileSync( path.join( PARITY, 'lib', 'seed.mjs' ), 'utf8' );
	assert.match( src, /status: 'publish', date,/ );
	assert.match( src, /String\( back\.date \)\.slice\( 0, 10 \) !== date\.slice\( 0, 10 \)/ );
	assert.ok( ! Object.values( d ).includes( SEED_DATE ), 'noon itself stays free for a plugin that moves a post there' );
} );

test( 'Fixtures: posts are seeded one at a time in subject-id order, so each subject gets the same post ID every run', async () => {
	const { SEED_CONCURRENCY } = await import( '../lib/seed.mjs' );
	assert.equal( SEED_CONCURRENCY, 1 );
	const src = fs.readFileSync( path.join( PARITY, 'lib', 'seed.mjs' ), 'utf8' );
	assert.match( src, /subjects\.slice\(\)\.sort\( \( a, b \) => a\.id\.localeCompare\( b\.id \) \)/ );
	assert.match( src, /length: concurrency/ );
} );

test( 'Self-check 7: a route that lands on a login page or a redirect fails, even with a 200', async () => {
	const { pageIdentity } = await import( '../lib/capture.mjs' );
	const link = 'http://127.0.0.1:9500/2026/11/15/a-subject/';
	assert.equal( pageIdentity( { side: 'front', requested: link, final: link, postId: 12, marker: 12 } ), null );
	assert.equal( pageIdentity( { side: 'front', requested: link, final: link.replace( /\/$/, '' ), postId: 12, marker: 12 } ), null, 'a trailing slash is the same page' );
	assert.match( pageIdentity( { side: 'front', requested: link, final: 'http://127.0.0.1:9500/wp-login.php?redirect_to=x', postId: 12, marker: null } ), /landed on .*wp-login/ );
	assert.match( pageIdentity( { side: 'front', requested: link, final: 'http://127.0.0.1:9500/2026/11/15/another/', postId: 12, marker: 13 } ), /landed on/ );
	assert.match( pageIdentity( { side: 'front', requested: link, final: link, postId: 12, marker: 13 } ), /marker 13, not 12/ );
	const edit = 'http://127.0.0.1:9500/wp-admin/post.php?post=12&action=edit';
	assert.equal( pageIdentity( { side: 'editor', final: edit, postId: 12, marker: 12 } ), null );
	assert.match( pageIdentity( { side: 'editor', final: 'http://127.0.0.1:9500/wp-login.php?redirect_to=%2Fwp-admin%2Fpost.php', postId: 12, marker: 12 } ), /landed on/ );
	assert.match( pageIdentity( { side: 'editor', final: edit, postId: 12, marker: 99 } ), /holds post 99/ );
	// Nothing waives it or records it, an unavailable entry for a missing subject included.
	const wrong = { scope: 'run', key: 'root', kind: 'wrong-page', side: 'front', editor: 'present', front: 'front: landed on wp-login.php' };
	const bookmark = real.find( ( e ) => e.id === 'unavailable-style-post-kinds-indieweb-bookmark-card--cr-bookmark-index-card' );
	assert.equal( allowed( real, bookmark.subject, wrong, 'desktop light' ), null );
	const r = record( full( fail( wrong ) ), full( fail( wrong ) ) );
	assert.equal( r.code, 1 );
	assert.equal( r.wrote, false );
} );
