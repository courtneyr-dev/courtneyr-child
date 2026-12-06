#!/usr/bin/env node
// One report for a sharded run:
//   node tests/parity/merge.mjs <dir with shard results> --expect <expected.json> [--attempts <n>]
//        [--record-gaps <out dir>] [--note <text>] [--gaps <file>|none]
//
// expected.json comes from the plan (node tests/parity/lib/select.mjs --expect): the selected subject ids,
// the viewports and schemes, and the shard count. The report passes only when every expected shard ran
// once per attempt with the same provenance, the pairs are exactly the expected subjects × views (none
// missing, extra or repeated), no pair failed, no shard reported a problem, and, on a full matrix, no gap
// or unavailable entry went unused in a view it names. It lists excluded pairs and coverage exclusions
// with their reasons.
//
// --record-gaps (record mode, --attempts 2): builds the gap ratchet from both attempts. It refuses, writes
// nothing and exits 1 when any pair failed in a way that can't be a gap (a run, seed, font or surface
// failure, an empty or masked capture), failed outside its quarantine's bounds, showed an exact or pixel
// difference in only some attempts, or moved its alignment or size between attempts. Otherwise it writes
// <out dir>/baseline-gaps.json and the pinned pixels under <out dir>/gaps/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordGaps, staleEntries, unusable, viewOf } from './lib/ratchet.mjs';
import { loadAllowlist } from './lib/allowlist.mjs';
import { comparePixels, readPng } from './lib/pixels.mjs';
import { pin, writePins, MIN_ATTEMPTS } from './lib/pins.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const argv = process.argv.slice( 2 );
const arg = ( name ) => ( argv.includes( name ) ? argv[ argv.indexOf( name ) + 1 ] : null );
const dir = argv[ 0 ];
const outDir = arg( '--record-gaps' );
const attempts = Number( arg( '--attempts' ) || 1 );
const note = arg( '--note' );
const expectFile = arg( '--expect' );

const lines = [ '# Editor parity', '' ];
const problems = [];
// Exit only once stdout has drained: process.exit() right after a large write to a pipe cuts it short.
const finish = ( ok ) => {
	process.exitCode = ok ? 0 : 1;
	process.stdout.write( lines.join( '\n' ) + '\n', () => process.exit( ok ? 0 : 1 ) );
	return new Promise( () => {} );
};

const files = [];
const walk = ( d ) => {
	for ( const e of fs.readdirSync( d, { withFileTypes: true } ) ) {
		const p = path.join( d, e.name );
		if ( e.isDirectory() ) walk( p );
		else if ( /^results(-shard-\d+-of-\d+)?\.json$/.test( e.name ) ) files.push( p );
	}
};
if ( dir && fs.existsSync( dir ) ) walk( dir );
const runs = files.map( ( f ) => ( { ...JSON.parse( fs.readFileSync( f, 'utf8' ) ), file: f, dir: path.dirname( f ), attempt: Number( /attempt-(\d+)/.exec( f )?.[ 1 ] || 1 ) } ) );
if ( ! runs.length ) {
	lines.push( 'No shard left results.' );
	await finish( false );
}

// What the plan selected: the pairs and shards this report has to see, exactly.
let expected = null;
try {
	expected = JSON.parse( fs.readFileSync( expectFile, 'utf8' ) );
	if ( ! Array.isArray( expected.subjects ) || ! expected.subjects.length || ! expected.viewports?.length || ! expected.schemes?.length || ! Number.isInteger( expected.shards ) || expected.shards < 1 ) throw new Error( 'needs subjects, viewports, schemes and shards' );
} catch ( e ) {
	problems.push( `expected pairs: ${ expectFile ? `${ expectFile }: ${ e.message }` : 'no --expect file' }; a report can't pass without the plan's selection` );
	expected = null;
}

if ( expected ) {
	const views = expected.viewports.flatMap( ( v ) => expected.schemes.map( ( s ) => `${ v } ${ s }` ) );
	for ( let a = 1; a <= attempts; a++ ) {
		const mine = runs.filter( ( r ) => r.attempt === a );
		const labels = mine.map( ( r ) => r.shard ).sort();
		const want = Array.from( { length: expected.shards }, ( _x, i ) => `${ i + 1 }/${ expected.shards }` ).sort();
		if ( JSON.stringify( labels ) !== JSON.stringify( want ) ) problems.push( `attempt ${ a }: shards ${ labels.join( ', ' ) || 'none' }; expected ${ want.join( ', ' ) }` );
		const seen = new Map();
		for ( const r of mine.flatMap( ( x ) => x.results ) ) seen.set( `${ r.subject }|${ viewOf( r ) }`, ( seen.get( `${ r.subject }|${ viewOf( r ) }` ) || 0 ) + 1 );
		const want2 = new Set( expected.subjects.flatMap( ( s ) => views.map( ( v ) => `${ s }|${ v }` ) ) );
		const missing = [ ...want2 ].filter( ( k ) => ! seen.has( k ) );
		const extra = [ ...seen.keys() ].filter( ( k ) => ! want2.has( k ) );
		const twice = [ ...seen ].filter( ( [ , n ] ) => n > 1 ).map( ( [ k ] ) => k );
		if ( missing.length ) problems.push( `attempt ${ a }: ${ missing.length } of ${ want2.size } expected pairs have no result (${ missing.slice( 0, 5 ).join( '; ' ) }${ missing.length > 5 ? '; …' : '' })` );
		if ( extra.length ) problems.push( `attempt ${ a }: ${ extra.length } pairs the plan did not select (${ extra.slice( 0, 5 ).join( '; ' ) })` );
		if ( twice.length ) problems.push( `attempt ${ a }: ${ twice.length } pairs reported more than once (${ twice.slice( 0, 5 ).join( '; ' ) })` );
	}
	if ( runs.some( ( r ) => r.attempt < 1 || r.attempt > attempts ) ) problems.push( `results from an attempt outside 1..${ attempts }` );
}
const prov = ( r ) => JSON.stringify( [ r.provenance?.child?.sha, r.provenance?.ollie?.sha, r.provenance?.postKinds?.sha, r.provenance?.postFormats?.sha, r.provenance?.xfn?.sha, r.provenance?.wordpress?.version, r.provenance?.php?.version, r.selection, r.record ] );
if ( new Set( runs.map( prov ) ).size > 1 ) problems.push( `shards disagree on the child, Ollie, plugin SHAs, WordPress, PHP, selection or record mode: ${ [ ...new Set( runs.map( prov ) ) ].join( ' vs ' ) }` );
// Each result file is one run: the same results submitted twice (as two attempts or two shards) fail.
const instances = runs.map( ( r ) => r.instance );
if ( instances.some( ( x ) => typeof x !== 'string' || ! x ) ) problems.push( 'a shard result has no run instance id' );
else if ( new Set( instances ).size !== instances.length ) problems.push( `the same run was submitted more than once (${ instances.length - new Set( instances ).size } duplicate instance ids)` );
// Each shard ran exactly the subjects the plan assigned to it, and says so.
if ( expected ) {
	const order = expected.subjects.slice().sort( ( a, b ) => a.localeCompare( b ) );
	for ( const r of runs ) {
		const [ i, n ] = String( r.shard ).split( '/' ).map( Number );
		const want = order.filter( ( _s, k ) => k % n === i - 1 );
		const got = [ ...new Set( r.results.map( ( x ) => x.subject ) ) ].sort( ( a, b ) => a.localeCompare( b ) );
		if ( JSON.stringify( r.planned ) !== JSON.stringify( want ) ) problems.push( `shard ${ r.shard }${ attempts > 1 ? ` attempt ${ r.attempt }` : '' }: planned ${ ( r.planned || [] ).length } subjects that are not its share of the plan (${ want.length })` );
		if ( JSON.stringify( got ) !== JSON.stringify( want ) ) problems.push( `shard ${ r.shard }${ attempts > 1 ? ` attempt ${ r.attempt }` : '' }: its rows hold ${ got.length } subjects, not its ${ want.length } planned ones` );
	}
}
// A row's verdict has to agree with its own failures.
for ( const r of runs ) {
	for ( const x of r.results ) {
		const failing = ( x.failures || [] ).length > 0;
		if ( x.pass === failing || ( failing ? x.status !== 'fail' : x.status === 'fail' ) ) problems.push( `shard ${ r.shard }: ${ x.subject } ${ viewOf( x ) } is marked ${ x.pass ? 'pass' : 'fail' } (${ x.status }) with ${ ( x.failures || [] ).length } failures` );
	}
}

const results = runs.flatMap( ( r ) => r.results.map( ( x ) => ( { ...x, attempt: r.attempt, runDir: r.dir } ) ) );
const failed = results.filter( ( r ) => ! r.pass );
const quarantined = results.filter( ( r ) => r.status === 'quarantined' );
const excluded = results.filter( ( r ) => r.status === 'excluded' );
problems.push( ...runs.flatMap( ( r ) => r.problems.map( ( x ) => `shard ${ r.shard }${ attempts > 1 ? ` attempt ${ r.attempt }` : '' }: ${ x }` ) ) );
const coverage = runs.find( ( r ) => r.coverage )?.coverage;
const p = runs[ 0 ].provenance;

// Stale entries: on a complete full matrix, every gap or unavailable entry must be used in each view it names.
const allow = loadAllowlist( path.join( HERE, 'allowlist.json' ) );
problems.push( ...allow.problems.map( ( x ) => `allowlist.json: ${ x }` ) );
const gapsPath = arg( '--gaps' ) ? ( arg( '--gaps' ) === 'none' ? null : path.resolve( arg( '--gaps' ) ) ) : path.join( HERE, 'baseline-gaps.json' );
const gapFile = ! outDir && gapsPath && fs.existsSync( gapsPath ) ? loadAllowlist( gapsPath ) : { entries: [], problems: [] };
const gaps = gapFile.entries;
problems.push( ...gapFile.problems.map( ( x ) => `baseline-gaps.json: ${ x }` ) );
const complete = !! expected && ! problems.some( ( x ) => /^attempt|^shards disagree|^expected pairs|^shard .*(planned|rows hold)|instance|submitted more than once/.test( x ) );
const fullMatrix = complete && runs.every( ( r ) => r.selection === 'all' );
const stale = fullMatrix ? Array.from( { length: attempts }, ( _x, i ) => staleEntries( [ ...gaps, ...allow.entries ], results.filter( ( r ) => r.attempt === i + 1 ) ) ).flat() : [];
const pass = complete && ! failed.length && ! problems.length && ! stale.length;

lines.push( `**${ pass ? 'pass' : 'FAIL' }**: ${ results.length } pairs from ${ runs.length } shard runs (${ runs[ 0 ].selection }${ attempts > 1 ? `, ${ attempts } attempts` : '' }), ${ results.filter( ( r ) => r.status === 'pass' ).length } passed clean, ${ results.filter( ( r ) => r.status === 'gap' ).length } passed on a recorded gap, ${ quarantined.length } quarantined, ${ excluded.length } excluded, ${ failed.length } failed.`, '' );
if ( expected ) lines.push( `Expected ${ expected.subjects.length } subjects × ${ expected.viewports.length * expected.schemes.length } views = ${ expected.subjects.length * expected.viewports.length * expected.schemes.length } pairs per attempt over ${ expected.shards } shards.`, '' );
lines.push( `WordPress ${ p.wordpress.version }, PHP ${ p.php.version }, child ${ p.child.sha.slice( 0, 12 ) }, Ollie ${ p.ollie.sha.slice( 0, 12 ) }, Post Kinds ${ p.postKinds.sha.slice( 0, 12 ) }, Post Formats ${ p.postFormats.sha.slice( 0, 12 ) }${ p.xfn ? `, XFN ${ p.xfn.sha.slice( 0, 12 ) }` : '' }.`, '' );
if ( coverage ) {
	// A row counts as covered only when one of its fixtures had a pair actually compared (passed, passed on a
	// gap, quarantined within bounds, or failed). A row whose every fixture pair was excluded isn't covered.
	const compared = new Set( results.filter( ( r ) => [ 'pass', 'gap', 'quarantined', 'fail' ].includes( r.status ) ).map( ( r ) => r.subject ) );
	const rows = coverage.coveredRows || [];
	const onlyExcluded = rows.filter( ( x ) => ! x.fixtures.some( ( f ) => compared.has( f ) ) );
	lines.push( `Coverage: ${ coverage.required } required rows, ${ coverage.covered - onlyExcluded.length } covered by a compared pair, ${ onlyExcluded.length } covered only by excluded pairs, ${ coverage.excluded } excluded, ${ coverage.missing } missing.`, '' );
	if ( onlyExcluded.length ) lines.push( `Rows covered only by excluded pairs: ${ onlyExcluded.map( ( x ) => x.id ).join( ', ' ) }.`, '' );
}
lines.push( '| Shard | Pairs | Failed | Quarantined | Excluded | Boot | Wall clock |', '|---|---|---|---|---|---|---|' );
for ( const r of runs.slice().sort( ( a, b ) => a.attempt - b.attempt || a.shard.localeCompare( b.shard ) ) ) {
	lines.push( `| ${ r.shard }${ attempts > 1 ? ` (${ r.attempt })` : '' } | ${ r.summary.pairs } | ${ r.summary.failed } | ${ r.summary.quarantined ?? 0 } | ${ r.summary.excluded ?? 0 } | ${ ( r.timing.bootMs / 1000 ).toFixed( 1 ) } s | ${ ( r.timing.totalMs / 60000 ).toFixed( 1 ) } min |` );
}
lines.push( '' );
if ( problems.length ) lines.push( '## Run problems', '', ...problems.map( ( x ) => `- ${ x }` ), '' );
const cell = ( v ) => String( v ?? '' ).replace( /\|/g, '\\|' );
if ( failed.length ) {
	lines.push( '## Failed pairs', '', '| Subject | View | First failure |', '|---|---|---|' );
	for ( const r of failed ) {
		const f = r.failures[ 0 ];
		lines.push( `| ${ r.subject } | ${ viewOf( r ) }${ attempts > 1 ? ` (${ r.attempt })` : '' } | ${ f.scope } ${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind || '' }: ${ cell( f.editor ?? f.value ).slice( 0, 160 ) } / ${ cell( f.front ).slice( 0, 60 ) }${ r.failures.length > 1 ? ` (+${ r.failures.length - 1 })` : '' } |` );
	}
	lines.push( '' );
}
if ( quarantined.length ) {
	lines.push( '## Quarantined pairs (bounded, not gating)', '', '| Subject | View | Differences |', '|---|---|---|' );
	for ( const r of quarantined ) lines.push( `| ${ r.subject } | ${ viewOf( r ) } | ${ r.allowed.filter( ( a ) => a.entry.startsWith( 'quarantine-' ) ).map( ( a ) => `${ a.scope } ${ a.property || a.kind }${ typeof a.value === 'number' ? ` ${ a.value }` : '' }` ).join( ', ' ) } |` );
	lines.push( '' );
}
const reasonOf = ( id ) => allow.entries.find( ( e ) => e.id === id )?.reason || '';
if ( excluded.length ) {
	lines.push( '## Excluded pairs (nothing to compare; not passed)', '', '| Subject | View | Why |', '|---|---|---|' );
	for ( const r of excluded ) for ( const a of r.allowed.filter( ( x ) => x.entry.startsWith( 'unavailable-' ) ) ) lines.push( `| ${ r.subject } | ${ viewOf( r ) } | ${ a.kind } ${ a.side || a.key }: ${ cell( reasonOf( a.entry ) ) } |` );
	lines.push( '' );
}
if ( coverage?.exclusions?.length ) {
	lines.push( `## Coverage exclusions (${ coverage.exclusions.length }): no fixture, with the reason`, '', '| Row | Kind | Why |', '|---|---|---|' );
	for ( const x of coverage.exclusions ) lines.push( `| ${ x.id } | ${ x.kind } | ${ cell( x.reason ) } |` );
	lines.push( '' );
}
if ( stale.length ) lines.push( `## Stale entries (${ stale.length }): the surface or gap is gone in these views; delete or re-record them`, '', ...stale.map( ( e ) => `- ${ e.id } (${ e.staleViews.join( ', ' ) })` ), '' );

if ( ! outDir ) await finish( pass );

// Record mode.
const refusals = [];
if ( attempts < MIN_ATTEMPTS ) refusals.push( `record mode needs --attempts ${ MIN_ATTEMPTS } or more` );
if ( ! complete ) refusals.push( 'the matrix is incomplete (see Run problems)' );
if ( problems.length ) refusals.push( `${ problems.length } run problems` );
for ( const u of unusable( results ) ) refusals.push( `${ u.subject } (${ u.view }): ${ u.failure.scope } ${ u.failure.kind } can't be a gap: ${ cell( u.failure.editor || u.failure.front ).slice( 0, 120 ) }` );
// A waiver keeps its view pinned: it accepts only a failed check of that view's recorded pins.
const quarantines = allow.entries.filter( ( e ) => e.scope === 'quarantine' && e.waiver === undefined );
const quarantinedView = ( r ) => quarantines.some( ( e ) => e.subject === r.subject && e.views.includes( viewOf( r ) ) );
// A quarantined view isn't pinned (it changes between runs): a pixel failure there is outside the bounds.
// Its exact differences are recorded like any other, conflicts included.
for ( const r of results.filter( ( x ) => quarantinedView( x ) ) ) {
	const px = r.failures.filter( ( f ) => f.scope === 'pixel' );
	if ( px.length ) refusals.push( `${ r.subject } (${ viewOf( r ) }, attempt ${ r.attempt }): outside its quarantine's bounds: ${ px.map( ( f ) => `${ f.kind } ${ f.value ?? `${ f.editor } / ${ f.front }` }` ).join( '; ' ).slice( 0, 200 ) }` );
}
const conflicts = [];
const date = new Date().toISOString().slice( 0, 10 );
const checkout = `${ p.child.sha.slice( 0, 12 ) } (the checkout ${ note || 'record mode ran' })`;
const exactEntries = recordGaps( results, { checkout, date, conflicts } );
for ( const c of conflicts ) refusals.push( `${ c.id } (${ c.view }): ${ c.shown ? `shown in ${ c.shown }` : `attempts disagree: ${ c.values.map( ( v ) => `${ v.editor } / ${ v.front }` ).join( ' vs ' ) }` }` );

// Pixel gaps: a pair whose pixel stage failed in every attempt is pinned; in some attempts only, refused.
const pixelKinds = new Set( [ 'diff', 'region', 'size-mismatch' ] );
const byPair = new Map();
for ( const r of results ) {
	if ( quarantinedView( r ) ) continue;
	const k = `${ r.subject }|${ viewOf( r ) }`;
	if ( ! byPair.has( k ) ) byPair.set( k, [] );
	byPair.get( k ).push( r );
}
const pinnedEntries = new Map();
const toWrite = [];
for ( const [ k, rs ] of byPair ) {
	const withPixels = rs.filter( ( r ) => r.failures.some( ( f ) => f.scope === 'pixel' && pixelKinds.has( f.kind ) ) );
	if ( ! withPixels.length ) continue;
	if ( withPixels.length < attempts ) {
		refusals.push( `${ k.replace( '|', ' (' ) }): a pixel difference in ${ withPixels.length } of ${ attempts } attempts` );
		continue;
	}
	// Every attempt is compared at the first attempt's alignment: a near-tie between two shifts must not
	// decide what the gap is.
	let evidences;
	try {
		let shift = null;
		evidences = rs.map( ( r ) => {
			const i = r.pixelInput;
			if ( ! i ) throw new Error( `attempt ${ r.attempt } saved no captures` );
			const load = ( side ) => readPng( fs.readFileSync( path.join( r.runDir, i.dir, `${ side }.png` ) ) );
			const ev = comparePixels( { png: load( 'editor' ), masks: i.masks.editor, backdrop: i.backdrop.editor }, { png: load( 'front' ), masks: i.masks.front, backdrop: i.backdrop.front }, { dpr: i.dpr, ...( shift ? { shift } : {} ) } ).evidence;
			shift ||= ev.shift;
			return ev;
		} );
	} catch ( e ) {
		refusals.push( `${ k }: ${ e.message }` );
		continue;
	}
	const pinned = pin( evidences );
	if ( ! pinned.ok ) {
		refusals.push( `${ k }: ${ pinned.reason }` );
		continue;
	}
	const [ subject, view ] = k.split( '|' );
	const slug = `${ subject }--${ view.replace( ' ', '-' ) }`;
	if ( ! pinnedEntries.has( subject ) ) pinnedEntries.set( subject, { id: `gap-${ subject }-pixels`, scope: 'pixel', kind: 'pinned', subject, views: {}, owner: 'courtneyr-dev', reason: `Recorded from ${ checkout } on ${ date }: the pixels and colors of the difference, pinned. Fix it in the wave that owns this subject, then delete this entry.`, date, expires: '2027-03-31' } );
	pinnedEntries.get( subject ).views[ view ] = { ...pinned.view, failures: [ ...new Set( withPixels.flatMap( ( r ) => r.failures.filter( ( f ) => f.scope === 'pixel' && pixelKinds.has( f.kind ) ).map( ( f ) => f.kind ) ) ) ].sort(), dir: `gaps/${ slug }` };
	toWrite.push( { slug, pinned } );
}

// What the quarantined pairs measured, for setting and reviewing their bounds.
const observed = new Map();
for ( const r of results.filter( quarantinedView ) ) {
	for ( const f of [ ...r.failures, ...r.allowed ] ) {
		const k = `${ r.subject } | ${ viewOf( r ) } | ${ f.kind }`;
		const v = typeof f.value === 'number' ? f.value : f.kind === 'size-mismatch' ? `${ f.editor } / ${ f.front }` : f.kind === 'unstable' ? f.side : f.key ? `${ f.key }.${ f.property || '' }` : f.class;
		if ( ! observed.has( k ) ) observed.set( k, new Set() );
		observed.get( k ).add( String( v ) );
	}
}
if ( observed.size ) lines.push( '## Quarantined pairs measured', '', '| Subject | View | Kind | Values |', '|---|---|---|---|', ...[ ...observed ].sort().map( ( [ k, v ] ) => `| ${ k } | ${ [ ...v ].slice( 0, 12 ).join( ', ' ) } |` ), '' );

if ( refusals.length ) {
	lines.push( `## Record refused (${ refusals.length }): nothing written`, '', ...refusals.map( ( x ) => `- ${ x }` ), '' );
	await finish( false );
}
fs.mkdirSync( outDir, { recursive: true } );
for ( const w of toWrite ) writePins( path.join( outDir, 'gaps', w.slug ), w.pinned );
const entries = [ ...exactEntries, ...pinnedEntries.values() ];
fs.writeFileSync( path.join( outDir, 'baseline-gaps.json' ), JSON.stringify( { $comment: `Generated by merge.mjs --record-gaps from ${ note || 'a full-matrix run' } (${ attempts } attempts) at ${ checkout }. An exact entry allows a difference only in a view it recorded, with the same values. A pixel entry pins the difference: its alignment, sizes, and each pixel's color and tolerance (gaps/<subject>--<view>/editor.png and front.png); a pinned pixel that changes, or a change outside them beyond the ordinary rules, fails. Every entry a full matrix leaves unused is stale. Delete an entry when its gap is fixed.`, entries }, null, '\t' ) + '\n' );
lines.push( `Recorded ${ exactEntries.length } exact entries and ${ toWrite.length } pinned pixel views (${ pinnedEntries.size } subjects) in ${ outDir }.` );
await finish( true );
