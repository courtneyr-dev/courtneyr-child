// Per-entry waiver (Courtney, 2026-12-05 3:35 p.m.): cr-tape fails attempt 1 at desktop dark and passes
// on rerun at a fixed SHA, past the 4% quarantine cap and on a pinned check, which NEVER lists. One
// quarantine entry may lift both, for that one subject and view, bounded to what was measured. These
// fail on c90f3c6d, which has no waiver: allowlist.mjs exports no waived() or settlePinned(), checkPins()
// reports no findings, and allowlist.json has no waiver entry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import * as A from '../lib/allowlist.mjs';
import { comparePixels } from '../lib/pixels.mjs';
import { pin, checkPins } from '../lib/pins.mjs';
import { staleEntries } from '../lib/ratchet.mjs';
import { subjects } from '../subjects.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const PARITY = path.resolve( HERE, '..' );
const TODAY = '2026-12-05';
const real = A.loadAllowlist( path.join( PARITY, 'allowlist.json' ), TODAY );
const gaps = A.loadAllowlist( path.join( PARITY, 'baseline-gaps.json' ), TODAY );
const all = [ ...real.entries, ...gaps.entries ];

const SUBJECT = 'style-core-group--cr-tape';
const VIEW = 'desktop dark';
const GAP = 'gap-style-core-group--cr-tape-pixels';
const ID = 'quarantine-style-core-group--cr-tape-desktop-dark-pinned-waiver';
const VIEWS = [ 'desktop light', 'desktop dark', 'pixel7 light', 'pixel7 dark' ];

// Attempt 1 of runs 47465267229, 47537049923 and 47546228933 (shard 6 results JSON), the same in all three.
const BAND = { x: 2, y: 130, width: 517, height: 3 };
const COMPONENT = { x: 573, y: 1, width: 77, height: 1 };
const observed = () => ( {
	failures: [
		{ scope: 'pixel', key: 'root', kind: 'diff', value: 5.4044, editor: '5.4044%', front: 'bar 2%' },
		{ scope: 'pixel', key: 'root', kind: 'region', value: 1032, editor: '1032 CSS px²', front: 'limit 100', bbox: { ...BAND }, areaCssPx2: 96159 },
	],
	check: {
		ok: false,
		reasons: [ `editor: the pinned component at ${ JSON.stringify( COMPONENT ) } moved by a mean of 12.3,8.7,-0.9 per channel (limit 4): a recolor, not jitter` ],
		findings: [ { kind: 'recolor', side: 'editor', bbox: { ...COMPONENT }, mean: [ 12.3, 8.7, -0.9 ] } ],
		outside: { diffPct: 0.0056, cssPx2: 5 },
	},
} );
const waivedBy = ( o, { subject = SUBJECT, view = VIEW, gap = GAP, entries = all } = {} ) => A.waived( entries, subject, view, o.failures, gap, o.check )?.id ?? null;

// --- (a) the waiver accepts the recorded failure, and only through the pinned check ------------------

test( 'Waiver (a): the cr-tape entry is valid and accepts the recorded attempt-1 failure at desktop dark', () => {
	assert.deepEqual( real.problems, [] );
	const e = real.entries.find( ( x ) => x.id === ID );
	assert.ok( e, `allowlist.json has ${ ID }` );
	assert.equal( e.expires <= '2027-01-15', true );
	assert.match( e.followUp, /find why the 77×1 component at y=1 recolors/ );
	assert.deepEqual( e.bounds.region.bbox, BAND );
	assert.deepEqual( e.bounds.pinned.component, COMPONENT );
	assert.equal( e.bounds.pinned.maxMeanShift, 12.3 );
	assert.equal( e.bounds.diff.maxPct, 5.5 );
	// The gap it names exists, pins this view, and is the one run.mjs checks for this subject.
	assert.equal( A.pixelGap( all, SUBJECT )?.id, GAP );
	assert.ok( A.pixelGap( all, SUBJECT ).views[ VIEW ] );
	assert.equal( waivedBy( observed() ), ID );
	// What run.mjs records: every failure allowed by the waiver, each naming the gap; nothing fails.
	const s = A.settlePinned( all, SUBJECT, VIEW, observed().failures, GAP, observed().check );
	assert.equal( s.waived, ID );
	assert.deepEqual( s.failures, [] );
	assert.deepEqual( s.allowed.map( ( a ) => `${ a.entry }|${ a.gap }|${ a.kind }` ), [ 'diff', 'region', 'pinned' ].map( ( k ) => `${ ID }|${ GAP }|${ k }` ) );
} );

test( 'Waiver (a): attempt 2 passes on the gap alone, and the waiver is never a pre-pin quarantine', () => {
	const ok = { ok: true, reasons: [], findings: [], outside: { diffPct: 0, cssPx2: 0 } };
	const attempt2 = observed().failures.map( ( f ) => ( f.kind === 'diff' ? { ...f, value: 5.4025 } : f ) );
	const s = A.settlePinned( all, SUBJECT, VIEW, attempt2, GAP, ok );
	assert.equal( s.waived, null );
	assert.deepEqual( s.allowed.map( ( a ) => a.entry ), [ GAP, GAP ] );
	// allowed() runs before the pins: if it matched, the pins would never be read and any recolor would pass.
	for ( const f of observed().failures ) assert.equal( A.allowed( all, SUBJECT, f, VIEW ), null, f.kind );
	assert.equal( A.allowed( all, SUBJECT, { scope: 'pixel', key: 'root', kind: 'pinned', editor: 'x', front: '' }, VIEW ), null );
} );

test( 'Waiver (a): a waived pair still uses its gap, so a full matrix does not call the gap stale', () => {
	const gap = gaps.entries.find( ( e ) => e.id === GAP );
	assert.ok( gap );
	const s = A.settlePinned( all, SUBJECT, VIEW, observed().failures, GAP, observed().check );
	const results = VIEWS.map( ( v ) => {
		const [ viewport, scheme ] = v.split( ' ' );
		return { subject: SUBJECT, viewport, scheme, failures: [], allowed: v === VIEW ? s.allowed : [ { entry: GAP } ] };
	} );
	assert.deepEqual( staleEntries( [ gap ], results ), [] );
	// Without the gap on each record, the view would read as unused.
	const bare = results.map( ( r ) => ( { ...r, allowed: r.allowed.map( ( { gap: _g, ...a } ) => a ) } ) );
	assert.deepEqual( staleEntries( [ gap ], bare ).map( ( e ) => e.staleViews ), [ [ VIEW ] ] );
} );

// --- (b) only that subject, that view, that gap ---------------------------------------------------

test( 'Waiver (b): the same failure on any other subject, view or gap fails', () => {
	assert.equal( waivedBy( observed(), { subject: 'pattern-cr-tape-label' } ), null );
	const others = subjects.map( ( s ) => s.id ).filter( ( id ) => id !== SUBJECT );
	assert.ok( others.length > 100, `${ others.length } other subjects` );
	for ( const id of others ) {
		assert.equal( waivedBy( observed(), { subject: id } ), null, id );
		assert.equal( waivedBy( observed(), { subject: id, gap: `gap-${ id }-pixels` } ), null, id );
	}
	for ( const v of VIEWS.filter( ( x ) => x !== VIEW ) ) assert.equal( waivedBy( observed(), { view: v } ), null, v );
	assert.equal( waivedBy( observed(), { gap: 'gap-pattern-cr-tape-label-pixels' } ), null );
	assert.equal( A.settlePinned( all, 'pattern-cr-tape-label', VIEW, observed().failures, 'gap-pattern-cr-tape-label-pixels', observed().check ).failures.map( ( f ) => f.kind ).join( ',' ), 'diff,region,pinned' );
} );

// --- (c) nothing past the recorded values ---------------------------------------------------------

test( 'Waiver (c): a larger recolor, another recolor, another side or more new pixels fails', () => {
	const plant = ( edit ) => {
		const o = observed();
		edit( o );
		return waivedBy( o );
	};
	assert.equal( plant( ( o ) => ( o.check.findings[ 0 ].mean = [ 12.4, 8.7, -0.9 ] ) ), null, 'R 12.4' );
	assert.equal( plant( ( o ) => ( o.check.findings[ 0 ].mean = [ 12.3, 8.7, -12.4 ] ) ), null, 'B -12.4' );
	assert.equal( plant( ( o ) => ( o.check.findings[ 0 ].mean = [ 12.3, 12.3, -12.3 ] ) ), ID, 'each channel at the bound' );
	assert.equal( plant( ( o ) => ( o.check.findings[ 0 ].side = 'front' ) ), null, 'front side' );
	assert.equal( plant( ( o ) => ( o.check.findings[ 0 ].bbox = { ...COMPONENT, x: 574 } ) ), null, 'component moved 1 px' );
	assert.equal( plant( ( o ) => ( o.check.findings[ 0 ].bbox = { ...COMPONENT, width: 78 } ) ), null, 'component 1 px wider' );
	assert.equal( plant( ( o ) => o.check.findings.push( { kind: 'recolor', side: 'editor', bbox: { x: 10, y: 60, width: 20, height: 1 }, mean: [ 5, 0, 0 ] } ) ), null, 'a second recolored component' );
	assert.equal( plant( ( o ) => o.check.findings.push( { kind: 'recolor', side: 'editor', bbox: null, mean: [ 4.1, 0, 0 ] } ) ), null, 'all pinned px recolored' );
	assert.equal( plant( ( o ) => o.check.findings.push( { kind: 'left', side: 'editor', n: 1 } ) ), null, 'a pinned px left its range' );
	assert.equal( plant( ( o ) => o.check.findings.push( { kind: 'solid', side: 'editor', n: 1 } ) ), null, 'a solid px moved' );
	assert.equal( plant( ( o ) => ( o.check.outside.cssPx2 = 5.01 ) ), null, 'new pixels outside the pins 5.01 CSS px²' );
	assert.equal( plant( ( o ) => ( o.check.outside.diffPct = 0.0057 ) ), null, 'new pixels outside the pins 0.0057%' );
	assert.equal( plant( ( o ) => ( o.check.findings = [] ) ), null, 'no finding to waive' );
	assert.equal( plant( ( o ) => ( o.check.findings = [ { kind: 'geometry' } ] ) ), null, 'alignment moved' );
} );

test( 'Waiver (c): an extra region, a region elsewhere or a larger share fails', () => {
	const plant = ( edit ) => {
		const o = observed();
		edit( o );
		return waivedBy( o );
	};
	assert.equal( plant( ( o ) => o.failures.push( { scope: 'pixel', key: 'root', kind: 'region', value: 120, bbox: { x: 300, y: 40, width: 12, height: 10 }, areaCssPx2: 96159 } ) ), null, 'an extra region' );
	assert.equal( plant( ( o ) => ( o.failures[ 1 ].bbox = { ...BAND, y: 131 } ) ), null, 'the band 1 px lower' );
	assert.equal( plant( ( o ) => ( o.failures[ 1 ].bbox = { x: 2, y: 130, width: 100, height: 3 } ) ), null, 'a smaller change inside the band' );
	assert.equal( plant( ( o ) => ( o.failures[ 1 ].value = 1033 ) ), null, 'region 1033 CSS px²' );
	assert.equal( plant( ( o ) => ( o.failures[ 0 ].value = 5.5001 ) ), null, 'share 5.5001%' );
	assert.equal( plant( ( o ) => ( o.failures[ 0 ].value = 5.5 ) ), ID, 'share at 5.5%' );
	assert.equal( plant( ( o ) => o.failures.push( { scope: 'pixel', key: 'root', kind: 'size-mismatch', editor: '723×133', front: '723×126' } ) ), null, 'a size mismatch' );
	assert.equal( plant( ( o ) => ( o.failures = [] ) ), null, 'no failure to waive' );
} );

// The same limits, measured: synthetic captures through comparePixels() and checkPins(), as run.mjs does.
const W = 300;
const H = 200;
const blank = () => {
	const p = new PNG( { width: W, height: H } );
	for ( let i = 0; i < W * H; i++ ) p.data.set( [ 200, 200, 200, 255 ], i * 4 );
	return p;
};
const paint = ( p, x0, y0, w, h, rgb ) => {
	for ( let y = y0; y < y0 + h; y++ ) for ( let x = x0; x < x0 + w; x++ ) p.data.set( [ ...rgb, 255 ], ( y * W + x ) * 4 );
	return p;
};
// The known gap: three front-only marks the editor lacks: a 77×2 line, a 200×3 band and a 10×2 line. Marks
// are 2 px or more tall so pixelmatch never reads them as antialiasing, and clear of the edges so the
// alignment stays at 0,0.
const LINE = { x: 100, y: 20, width: 77, height: 2 };
const SMALL = { x: 250, y: 60, width: 10, height: 2 };
const SYN_BAND = { x: 10, y: 150, width: 200, height: 3 };
const mark = ( p, b ) => paint( p, b.x, b.y, b.width, b.height, [ 120, 120, 120 ] );
const front = () => mark( mark( mark( blank(), LINE ), SMALL ), SYN_BAND );
const cmp = ( e, f, o = {} ) => comparePixels( { png: e, masks: [] }, { png: f, masks: [] }, o );
const synEntry = {
	id: 'quarantine-s-desktop-dark-pinned-waiver', scope: 'quarantine', subject: 's', views: [ VIEW ], kinds: [ 'diff', 'region', 'pinned' ], waiver: { cap: true, pinned: true },
	bounds: { diff: { maxPct: 5.5 }, region: { maxCssPx2: 600, bbox: SYN_BAND }, pinned: { gap: 'gap-s-pixels', side: 'editor', component: LINE, maxMeanShift: 12.3, outside: { maxDiffPct: 0.0056, maxCssPx2: 5 } } },
	owner: 'o', reason: 'r', followUp: 'f', date: TODAY, expires: '2027-01-15',
};
const measure = ( editor ) => {
	const p = pin( [ 1, 2, 3 ].map( () => cmp( blank(), front() ).evidence ) );
	assert.equal( p.ok, true, p.reason );
	const now = cmp( editor, front(), { shift: p.view.shift } );
	const failures = now.failures.map( ( f ) => ( { scope: 'pixel', key: 'root', ...f } ) );
	return { failures, check: checkPins( p.view, p, now.evidence ) };
};

test( 'Waiver (a, c) measured: the recolor of the named line passes; past 12.3, a second line or new paint fails', () => {
	assert.deepEqual( A.waiverProblems( synEntry ), [] );
	const base = measure( blank() );
	assert.equal( base.check.ok, true, base.check.reasons.join( '; ' ) );
	assert.deepEqual( base.failures.map( ( f ) => `${ f.kind } ${ JSON.stringify( f.bbox ) }` ), [ `region ${ JSON.stringify( SYN_BAND ) }` ] );
	const recolor = ( e, d, at = LINE ) => paint( e, at.x, at.y, at.width, at.height, [ 200 + d[ 0 ], 200 + d[ 1 ], 200 + d[ 2 ] ] );
	const m = measure( recolor( blank(), [ 12, 8, -1 ] ) );
	assert.deepEqual( m.check.findings, [ { kind: 'recolor', side: 'editor', bbox: LINE, mean: [ 12, 8, -1 ] } ] );
	assert.equal( A.waived( [ synEntry ], 's', VIEW, m.failures, 'gap-s-pixels', m.check )?.id, synEntry.id );
	const s = A.settlePinned( [ synEntry ], 's', VIEW, m.failures, 'gap-s-pixels', m.check );
	assert.deepEqual( s.failures, [] );
	const past = measure( recolor( blank(), [ 13, 8, -1 ] ) );
	assert.equal( A.waived( [ synEntry ], 's', VIEW, past.failures, 'gap-s-pixels', past.check ), null, 'R +13' );
	assert.equal( A.settlePinned( [ synEntry ], 's', VIEW, past.failures, 'gap-s-pixels', past.check ).failures.at( -1 ).kind, 'pinned' );
	// A second recolored line: checkPins reports every moved component, not only the first it finds.
	const two = measure( recolor( recolor( blank(), [ 12, 8, -1 ] ), [ 12, 0, 0 ], SMALL ) );
	assert.deepEqual( two.check.findings.map( ( f ) => JSON.stringify( f.bbox ) ), [ JSON.stringify( LINE ), JSON.stringify( SMALL ) ] );
	assert.equal( A.waived( [ synEntry ], 's', VIEW, two.failures, 'gap-s-pixels', two.check ), null, 'a second recolored line' );
	// New paint away from the gap, under the 100 CSS px² region limit: outside the recorded 5 CSS px².
	const fresh = measure( paint( recolor( blank(), [ 12, 8, -1 ] ), 120, 80, 8, 8, [ 0, 0, 0 ] ) );
	assert.equal( fresh.check.outside.cssPx2, 64 );
	assert.equal( A.waived( [ synEntry ], 's', VIEW, fresh.failures, 'gap-s-pixels', fresh.check ), null, 'an 8×8 patch' );
} );

// --- (d) every other pair keeps the cap and NEVER; a waiver entry is narrow or refused -------------

const problemsOf = ( entries, today = TODAY ) => {
	const f = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-' ) ), 'a.json' );
	fs.writeFileSync( f, JSON.stringify( { entries } ) );
	return A.loadAllowlist( f, today ).problems;
};

test( 'Waiver (d): exactly one entry carries a waiver; every other quarantine keeps the 4% cap and never cites pinned', () => {
	assert.deepEqual( all.filter( ( e ) => e.waiver !== undefined ).map( ( e ) => e.id ), [ ID ] );
	assert.equal( A.MAX_QUARANTINE_PCT, 4 );
	assert.equal( A.NEVER.has( 'pinned' ), true );
	for ( const e of all.filter( ( x ) => x.scope === 'quarantine' && x.waiver === undefined ) ) {
		assert.ok( ! e.bounds.diff || e.bounds.diff.maxPct <= A.MAX_QUARANTINE_PCT, e.id );
		assert.equal( e.kinds.includes( 'pinned' ), false, e.id );
	}
	// allowed() never takes a pinned failure, for any subject in any view, cr-tape desktop dark included.
	const pinnedFailure = { scope: 'pixel', key: 'root', kind: 'pinned', editor: 'editor: …', front: '' };
	for ( const s of subjects ) for ( const v of VIEWS ) assert.equal( A.allowed( all, s.id, pinnedFailure, v ), null, `${ s.id } ${ v }` );
	// A failed pinned check with no waiver for the pair fails, whatever the finding.
	const tape = A.settlePinned( all, SUBJECT, 'desktop light', observed().failures, GAP, observed().check );
	assert.deepEqual( tape.failures.map( ( f ) => f.kind ), [ 'diff', 'region', 'pinned' ] );
} );

test( 'Waiver (d): without a waiver, a quarantine over 4% or citing pinned is refused', () => {
	const q = { id: 'quarantine-x', scope: 'quarantine', subject: 'x', views: [ VIEW ], kinds: [ 'diff' ], bounds: { diff: { maxPct: 4 } }, owner: 'o', reason: 'r', date: TODAY, expires: '2027-01-15' };
	assert.deepEqual( problemsOf( [ q ] ), [] );
	assert.ok( problemsOf( [ { ...q, bounds: { diff: { maxPct: 4.01 } } } ] ).some( ( p ) => p.includes( 'at most 4' ) ) );
	assert.ok( problemsOf( [ { ...q, bounds: { diff: { maxPct: 5.5 } } } ] ).some( ( p ) => p.includes( 'at most 4' ) ) );
	assert.ok( problemsOf( [ { ...q, kinds: [ 'pinned' ], bounds: { pinned: {} } } ] ).some( ( p ) => p.includes( 'quarantine covers only' ) ) );
	// The cr-tape entry with its waiver taken away is refused on both counts.
	const { waiver: _w, ...bare } = real.entries.find( ( e ) => e.id === ID ) || {};
	const p = problemsOf( [ bare ] );
	assert.ok( p.some( ( x ) => x.includes( 'quarantine covers only' ) ), p.join( '; ' ) );
	assert.ok( p.some( ( x ) => x.includes( 'at most 4' ) ), p.join( '; ' ) );
	assert.equal( A.waived( [ bare ], SUBJECT, VIEW, observed().failures, GAP, observed().check ), null );
} );

test( 'Waiver (d): the validator refuses a waiver without expiry, owner, reason or follow-up, wider than one subject or view, or past 2027-01-15', () => {
	const e = real.entries.find( ( x ) => x.id === ID );
	assert.ok( e );
	assert.equal( A.WAIVER_LAST_EXPIRY, '2027-01-15' );
	assert.deepEqual( problemsOf( [ e ] ), [] );
	const refused = ( change, why ) => {
		const p = problemsOf( [ change( structuredClone( e ) ) ] );
		assert.ok( p.length, `${ why }: accepted` );
		assert.equal( A.waived( [ change( structuredClone( e ) ) ], SUBJECT, VIEW, observed().failures, GAP, observed().check ), null, `${ why }: waived` );
		return p;
	};
	for ( const f of [ 'expires', 'owner', 'reason', 'followUp' ] ) {
		refused( ( x ) => ( delete x[ f ], x ), `no ${ f }` );
		refused( ( x ) => ( x[ f ] = '', x ), `empty ${ f }` );
	}
	assert.ok( refused( ( x ) => ( x.expires = '2027-01-16', x ), 'expires 2027-01-16' ).some( ( p ) => p.includes( 'on or before 2027-01-15' ) ) );
	assert.ok( refused( ( x ) => ( x.views = [ VIEW, 'desktop light' ], x ), 'two views' ).some( ( p ) => p.includes( 'exactly one view' ) ) );
	assert.ok( refused( ( x ) => ( x.subject = '*', x ), 'subject *' ).some( ( p ) => p.includes( 'exactly one subject' ) ) );
	refused( ( x ) => ( x.subject = 'style-core-group--*', x ), 'subject prefix' );
	refused( ( x ) => ( x.subject = [ SUBJECT, 'pattern-cr-tape-label' ], x ), 'two subjects' );
	refused( ( x ) => ( x.waiver = { cap: true }, x ), 'pinned not stated' );
	refused( ( x ) => ( x.kinds = [ ...x.kinds, 'font-failed' ], x ), 'another NEVER kind' );
	refused( ( x ) => ( delete x.bounds.pinned.component, x ), 'no component' );
	refused( ( x ) => ( delete x.bounds.region.bbox, x ), 'no region bbox' );
	refused( ( x ) => ( x.scope = 'style', x ), 'not a quarantine' );
	// Expired: the run fails on the day after, like any entry.
	assert.ok( problemsOf( [ e ], '2027-01-16' ).some( ( p ) => p.includes( 'expired' ) ) );
} );

// Record mode keeps the waived view pinned: it is not treated as a quarantined view, whose pixel failures
// are refused as outside the bounds and never pinned.
test( 'Waiver: record mode pins the waived view rather than refusing it as quarantined', () => {
	assert.ok( real.entries.find( ( x ) => x.id === ID ), `allowlist.json has ${ ID }` );
	const prov = { wordpress: { version: '7.2' }, php: { version: '8.4' }, child: { sha: 'c'.repeat( 40 ) }, ollie: { sha: 'o'.repeat( 40 ) }, postKinds: { sha: 'k'.repeat( 40 ) }, postFormats: { sha: 'f'.repeat( 40 ) }, xfn: { sha: 'x'.repeat( 40 ) } };
	const region = { scope: 'pixel', key: 'root', kind: 'region', value: 1032, bbox: BAND, areaCssPx2: 96159 };
	const results = VIEWS.map( ( v ) => {
		const [ viewport, scheme ] = v.split( ' ' );
		return v === VIEW
			? { subject: SUBJECT, viewport, scheme, pass: false, status: 'fail', failures: [ region ], allowed: [] }
			: { subject: SUBJECT, viewport, scheme, pass: true, status: 'pass', failures: [], allowed: [] };
	} );
	const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'parity-merge-' ) );
	for ( const i of [ 1, 2, 3 ] ) {
		const f = path.join( dir, `editor-parity-shard-1-attempt-${ i }`, 'results.json' );
		fs.mkdirSync( path.dirname( f ), { recursive: true } );
		fs.writeFileSync( f, JSON.stringify( { shard: '1/1', selection: 'all', record: true, provenance: prov, problems: [], results, instance: crypto.randomUUID(), planned: [ SUBJECT ], summary: { pairs: 4, failed: 1 }, timing: { bootMs: 1, totalMs: 1 } } ) );
	}
	fs.writeFileSync( path.join( dir, 'expected.json' ), JSON.stringify( { subjects: [ SUBJECT ], viewports: [ 'desktop', 'pixel7' ], schemes: [ 'light', 'dark' ], shards: 1 } ) );
	let out = '';
	try {
		out = execFileSync( process.execPath, [ path.join( PARITY, 'merge.mjs' ), dir, '--gaps', 'none', '--expect', path.join( dir, 'expected.json' ), '--attempts', '3', '--record-gaps', path.join( dir, 'ceilings' ) ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } );
	} catch ( e ) {
		out = e.stdout;
	}
	assert.doesNotMatch( out, /outside its quarantine's bounds/ );
	// It reached the pinning step, which needs the attempts' captures (these synthetic results have none).
	assert.match( out, /style-core-group--cr-tape\|desktop dark: attempt 1 saved no captures/ );
} );
