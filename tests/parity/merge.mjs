#!/usr/bin/env node
// One report for a sharded full-matrix run: `node tests/parity/merge.mjs <dir with shard results>`.
// Prints Markdown and exits 1 when any shard failed, crashed or left no results.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[ 2 ];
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
const lines = [ '# Editor parity full matrix', '' ];
if ( ! runs.length ) {
	lines.push( 'No shard left results.' );
	console.log( lines.join( '\n' ) );
	process.exit( 1 );
}
const expected = Number( runs[ 0 ].shard.split( '/' )[ 1 ] );
const results = runs.flatMap( ( r ) => r.results );
const failed = results.filter( ( r ) => ! r.pass );
const problems = runs.flatMap( ( r ) => r.problems );
const coverage = runs.find( ( r ) => r.coverage )?.coverage;
const p = runs[ 0 ].provenance;
const pass = runs.length === expected && ! failed.length && ! problems.length;
lines.push( `**${ pass ? 'pass' : 'FAIL' }**: ${ results.length } pairs from ${ runs.length } of ${ expected } shards, ${ results.length - failed.length } passed, ${ failed.length } failed.`, '' );
lines.push( `WordPress ${ p.wordpress.version }, PHP ${ p.php.version }, child ${ p.child.sha.slice( 0, 12 ) }, Ollie ${ p.ollie.sha.slice( 0, 12 ) }, Post Kinds ${ p.postKinds.sha.slice( 0, 12 ) }, Post Formats ${ p.postFormats.sha.slice( 0, 12 ) }.`, '' );
if ( coverage ) lines.push( `Coverage: ${ coverage.rows } rows, ${ coverage.required } required, ${ coverage.covered } covered, ${ coverage.excluded } excluded, ${ coverage.missing } missing.`, '' );
lines.push( '| Shard | Pairs | Failed | Boot | Wall clock |', '|---|---|---|---|---|' );
for ( const r of runs.sort( ( a, b ) => a.shard.localeCompare( b.shard ) ) ) {
	lines.push( `| ${ r.shard } | ${ r.summary.pairs } | ${ r.summary.failed } | ${ ( r.timing.bootMs / 1000 ).toFixed( 1 ) } s | ${ ( r.timing.totalMs / 60000 ).toFixed( 1 ) } min |` );
}
lines.push( '' );
if ( problems.length ) lines.push( '## Run problems', '', ...problems.map( ( x ) => `- ${ x }` ), '' );
if ( failed.length ) {
	lines.push( '## Failed pairs', '', '| Subject | View | First failure |', '|---|---|---|' );
	for ( const r of failed ) {
		const f = r.failures[ 0 ];
		lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | ${ f.scope } ${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind || '' }: ${ String( f.editor ?? '' ).replace( /\|/g, '\\|' ).slice( 0, 80 ) } / ${ String( f.front ?? '' ).replace( /\|/g, '\\|' ).slice( 0, 60 ) }${ r.failures.length > 1 ? ` (+${ r.failures.length - 1 })` : '' } |` );
	}
}
console.log( lines.join( '\n' ) );
process.exit( pass ? 0 : 1 );
