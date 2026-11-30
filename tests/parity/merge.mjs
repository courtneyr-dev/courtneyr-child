#!/usr/bin/env node
// One report for a sharded full-matrix run: `node tests/parity/merge.mjs <dir with shard results>`.
// Prints Markdown and exits 1 when any shard failed, crashed or left no results.
import fs from 'node:fs';
import path from 'node:path';

// --record-gaps <file>: write every difference this matrix found (run errors excepted) as allowlist
// entries, the ratchet for gaps main already had. Review the file before committing it.
const dir = process.argv[ 2 ];
const gapsFile = process.argv.includes( '--record-gaps' ) ? process.argv[ process.argv.indexOf( '--record-gaps' ) + 1 ] : null;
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
// Ratchet entries that matched nothing in a full matrix are gaps since fixed: delete them.
const used = new Set( results.flatMap( ( r ) => ( r.allowed || [] ).map( ( a ) => a.entry ) ) );
const here = path.dirname( new URL( import.meta.url ).pathname );
const gapsPath = path.join( here, 'baseline-gaps.json' );
if ( fs.existsSync( gapsPath ) && runs.length === expected ) {
	const stale = JSON.parse( fs.readFileSync( gapsPath, 'utf8' ) ).entries.filter( ( e ) => ! used.has( e.id ) );
	if ( stale.length ) lines.push( '', `## Fixed gaps (${ stale.length }): delete these from baseline-gaps.json`, '', ...stale.map( ( e ) => `- ${ e.id }` ) );
}

if ( gapsFile ) {
	const sha = p.child.sha.slice( 0, 12 );
	const today = new Date().toISOString().slice( 0, 10 );
	const byKey = new Map();
	for ( const r of results ) {
		// New failures plus differences an earlier ratchet entry allowed; hand-written allowlist entries stay out.
		for ( const f of [ ...r.failures, ...( r.allowed || [] ).filter( ( a ) => a.entry.startsWith( 'gap-' ) ) ] ) {
			if ( f.scope === 'run' ) continue;
			const what = f.property || f.class || f.kind;
			const valueKind = f.scope === 'pixel' && f.kind !== 'size-mismatch';
			const k = [ r.subject, f.scope, f.key || '', what, f.side || '', valueKind ? '' : f.editor, valueKind ? '' : f.front, f.count ?? '' ].join( '|' );
			const prev = byKey.get( k );
			const views = new Set( [ ...( prev?.views || [] ), `${ r.viewport } ${ r.scheme }` ] );
			const entry = {
				id: `gap-${ r.subject }-${ f.scope }-${ ( f.key ? `${ f.key }-` : '' ) + what }`.replace( /[^a-z0-9-]+/gi, '-' ).toLowerCase(),
				scope: f.scope,
				subject: r.subject,
				...( f.key ? { key: f.key } : {} ),
				...( f.scope === 'style' ? { property: f.property } : {} ),
				...( f.scope === 'context' ? { class: f.class } : {} ),
				...( f.scope === 'pixel' || f.scope === 'render' ? { kind: f.kind } : {} ),
				...( f.scope === 'render' ? { side: f.side, count: f.count } : {} ),
				editor: f.editor,
				front: f.front,
				// A share or region may move a little between runs; anything past 120% of the worst observed fails.
				...( valueKind ? { observed: Math.max( f.value, prev?.observed ?? 0 ), max: +( Math.max( f.value, prev?.observed ?? 0 ) * 1.2 + 0.05 ).toFixed( 2 ) } : {} ),
				views: [ ...views ].sort(),
				owner: 'courtneyr-dev',
				reason: `Pre-existing on main at ${ sha } when the parity harness landed (full matrix ${ today }). Fix it in the wave that owns this subject, then delete this entry.`,
				date: today,
				expires: '2027-03-31',
			};
			byKey.set( k, entry );
		}
	}
	const seen = new Map();
	const entries = [ ...byKey.values() ].map( ( e ) => {
		const n = ( seen.get( e.id ) || 0 ) + 1;
		seen.set( e.id, n );
		return n > 1 ? { ...e, id: `${ e.id }-${ n }` } : e;
	} );
	fs.writeFileSync( gapsFile, JSON.stringify( { $comment: 'Generated by merge.mjs --record-gaps from a full-matrix run: differences main had when the parity harness landed. Each entry names both observed values; a change to either fails. Delete an entry when its gap is fixed.', entries }, null, '\t' ) + '\n' );
	lines.push( '', `Recorded ${ entries.length } gap entries in ${ gapsFile }.` );
}

console.log( lines.join( '\n' ) );
process.exit( pass ? 0 : 1 );
