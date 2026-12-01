#!/usr/bin/env node
// One report for a sharded run: `node tests/parity/merge.mjs <dir with shard results> [--record-gaps <file>] [--attempts <n>]`.
// Prints Markdown and exits 1 when any shard failed, crashed or left no results, or when a full matrix
// leaves a gap entry unused in a view it recorded (the gap is gone; delete or re-record the entry).
// --record-gaps writes every difference the run found (run errors and failed fonts excepted) as the
// per-view gap ratchet. Review the file before committing it. --attempts <n>: the directory holds n complete
// attempts of the matrix (record mode runs each shard twice); a share or region keeps the highest value any
// attempt measured, and an exact difference the attempts disagree on is listed as a conflict. When recording,
// the exit code reports a missing shard, a run problem or a conflict, not the differences being recorded.
import fs from 'node:fs';
import path from 'node:path';
import { recordGaps, staleEntries, idleEntries } from './lib/ratchet.mjs';

const dir = process.argv[ 2 ];
const arg = ( name ) => ( process.argv.includes( name ) ? process.argv[ process.argv.indexOf( name ) + 1 ] : null );
const gapsFile = arg( '--record-gaps' );
const attempts = Number( arg( '--attempts' ) || 1 );
const note = arg( '--note' );
const files = [];
const walk = ( d ) => {
	for ( const e of fs.readdirSync( d, { withFileTypes: true } ) ) {
		const p = path.join( d, e.name );
		if ( e.isDirectory() ) walk( p );
		else if ( /^results(-shard-\d+-of-\d+)?\.json$/.test( e.name ) ) files.push( p );
	}
};
if ( dir && fs.existsSync( dir ) ) walk( dir );
const runs = files.map( ( f ) => JSON.parse( fs.readFileSync( f, 'utf8' ) ) ).filter( Boolean );
const lines = [ '# Editor parity', '' ];
if ( ! runs.length ) {
	lines.push( 'No shard left results.' );
	console.log( lines.join( '\n' ) );
	process.exit( 1 );
}

const expected = Number( runs[ 0 ].shard.split( '/' )[ 1 ] );
const results = runs.flatMap( ( r ) => r.results );
const failed = results.filter( ( r ) => ! r.pass );
const quarantined = results.filter( ( r ) => r.status === 'quarantined' );
const problems = runs.flatMap( ( r ) => r.problems );
const coverage = runs.find( ( r ) => r.coverage )?.coverage;
const p = runs[ 0 ].provenance;

// A full matrix that no longer needs a gap entry in a view it recorded means the gap is fixed or moved.
const gapsPath = path.join( path.dirname( new URL( import.meta.url ).pathname ), 'baseline-gaps.json' );
const perShard = runs.reduce( ( m, r ) => m.set( r.shard, ( m.get( r.shard ) || 0 ) + 1 ), new Map() );
const complete = perShard.size === expected && runs.length === expected * attempts && [ ...perShard.values() ].every( ( n ) => n === attempts );
const fullMatrix = complete && runs.every( ( r ) => r.selection === 'all' );
const gapEntries = fullMatrix && fs.existsSync( gapsPath ) ? JSON.parse( fs.readFileSync( gapsPath, 'utf8' ) ).entries : [];
const stale = staleEntries( gapEntries, results );
const idle = idleEntries( gapEntries, results );
const pass = complete && ! failed.length && ! problems.length && ! stale.length;

lines.push( `**${ pass ? 'pass' : 'FAIL' }**: ${ results.length } pairs from ${ runs.length } of ${ expected * attempts } shard runs (${ runs[ 0 ].selection }${ attempts > 1 ? `, ${ attempts } attempts` : '' }), ${ results.length - failed.length - quarantined.length } passed, ${ quarantined.length } quarantined, ${ failed.length } failed.`, '' );
lines.push( `WordPress ${ p.wordpress.version }, PHP ${ p.php.version }, child ${ p.child.sha.slice( 0, 12 ) }, Ollie ${ p.ollie.sha.slice( 0, 12 ) }, Post Kinds ${ p.postKinds.sha.slice( 0, 12 ) }, Post Formats ${ p.postFormats.sha.slice( 0, 12 ) }${ p.xfn ? `, XFN ${ p.xfn.sha.slice( 0, 12 ) }` : '' }.`, '' );
if ( coverage ) lines.push( `Coverage: ${ coverage.rows } rows, ${ coverage.required } required, ${ coverage.covered } covered, ${ coverage.excluded } excluded, ${ coverage.missing } missing.`, '' );
lines.push( '| Shard | Pairs | Failed | Quarantined | Boot | Wall clock |', '|---|---|---|---|---|---|' );
for ( const r of runs.sort( ( a, b ) => a.shard.localeCompare( b.shard ) ) ) {
	lines.push( `| ${ r.shard } | ${ r.summary.pairs } | ${ r.summary.failed } | ${ r.summary.quarantined ?? 0 } | ${ ( r.timing.bootMs / 1000 ).toFixed( 1 ) } s | ${ ( r.timing.totalMs / 60000 ).toFixed( 1 ) } min |` );
}
lines.push( '' );
if ( problems.length ) lines.push( '## Run problems', '', ...problems.map( ( x ) => `- ${ x }` ), '' );
const cell = ( v ) => String( v ?? '' ).replace( /\|/g, '\\|' );
if ( failed.length ) {
	lines.push( '## Failed pairs', '', '| Subject | View | First failure |', '|---|---|---|' );
	for ( const r of failed ) {
		const f = r.failures[ 0 ];
		lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | ${ f.scope } ${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind || '' }: ${ cell( f.editor ?? f.value ).slice( 0, 80 ) } / ${ cell( f.front ).slice( 0, 60 ) }${ r.failures.length > 1 ? ` (+${ r.failures.length - 1 })` : '' } |` );
	}
	lines.push( '' );
}
if ( quarantined.length ) {
	lines.push( '## Quarantined pairs (recorded, not gating)', '', '| Subject | View | Differences |', '|---|---|---|' );
	for ( const r of quarantined ) lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | ${ r.allowed.filter( ( a ) => a.entry.startsWith( 'quarantine-' ) ).map( ( a ) => `${ a.scope } ${ a.property || a.kind }` ).join( ', ' ) } |` );
	lines.push( '' );
}
if ( idle.length ) lines.push( `Pixel share or region entries under their bar this run (not stale; listed for review): ${ idle.length }.`, '' );
if ( stale.length ) lines.push( `## Stale gap entries (${ stale.length }): delete them or re-record`, '', ...stale.map( ( e ) => `- ${ e.id } (${ e.staleViews.join( ', ' ) })` ), '' );

let recordOk = true;
if ( gapsFile ) {
	const conflicts = [];
	const entries = recordGaps( results, { sha: p.child.sha.slice( 0, 12 ), date: new Date().toISOString().slice( 0, 10 ), conflicts } );
	fs.writeFileSync( gapsFile, JSON.stringify( { $comment: `Generated by merge.mjs --record-gaps from ${ note || 'a full-matrix run' } (${ attempts } attempt${ attempts > 1 ? 's' : '' }): differences main had when the parity harness landed, per view. An entry allows a difference only in a view it recorded, with the same values; a pixel share or region may not exceed the highest value measured in that view. Views a quarantine entry covers are left out. Delete an entry when its gap is fixed.`, entries }, null, '\t' ) + '\n' );
	lines.push( `Recorded ${ entries.length } gap entries in ${ gapsFile }.`, '' );
	if ( conflicts.length ) lines.push( `## Attempts disagree on ${ conflicts.length } exact values: quarantine the pair or fix the flap`, '', ...conflicts.map( ( c ) => `- ${ c.id } (${ c.view }): ${ c.values.map( ( v ) => cell( `${ v.editor } / ${ v.front }` ) ).join( ' vs ' ) }${ c.shown ? `, shown in ${ c.shown }` : '' }` ), '' );
	recordOk = fullMatrix && ! problems.length && ! conflicts.length;
}

console.log( lines.join( '\n' ) );
process.exit( ( gapsFile ? recordOk : pass ) ? 0 : 1 );
