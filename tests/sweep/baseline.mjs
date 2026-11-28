// Admit reviewed third-party failures to tests/sweep/third-party-baseline.json. See docs/testing.md.
//
//   node tests/sweep/baseline.mjs --with <results.json> --without <results.json> [--with … --without …]
//
// `--with` is a sweep run with this theme active; `--without` is the same site with the theme's
// styles excluded (another theme active). Pairs go in order. A third-party failure from a --with
// run is admitted only when its --without run shows the same failure: same owner and version,
// surface, screen, mode, check and selector. Theme-owned failures and failures with no owner are
// never admitted. Prints what it admits and what it leaves out, then merges the admitted entries
// into the baseline (an entry with the same key is replaced). --dry-run prints without writing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineKey, classify, loadBaseline } from './report.mjs';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const all = ( name ) => args.flatMap( ( a, i ) => ( a === `--${ name }` ? [ args[ i + 1 ] ] : [] ) );
const withRuns = all( 'with' );
const withoutRuns = all( 'without' );
const file = all( 'write' )[ 0 ] || path.join( here, 'third-party-baseline.json' );
if ( ! withRuns.length || withRuns.length !== withoutRuns.length ) {
	console.error( 'usage: baseline.mjs --with <results.json> --without <results.json> [...pairs] [--write <file>] [--dry-run]' );
	process.exit( 2 );
}

const read = ( f ) => JSON.parse( fs.readFileSync( f, 'utf8' ) );
// Every raw failure of a run, keyed as the baseline keys it, with the worst ratio seen.
function failures( run ) {
	classify( run.meta, run.results, { entries: [] } );
	const out = new Map();
	for ( const row of run.results ) {
		for ( const f of row.failures || [] ) {
			const e = { owner: f.owner, version: run.meta.versions?.[ f.owner ] ?? null, surface: row.surface, screen: row.route, mode: row.mode, check: f.check, selector: f.selector, ratio: typeof f.ratio === 'number' ? Math.round( f.ratio * 100 ) / 100 : null, status: f.status };
			const key = baselineKey( e );
			const seen = out.get( key );
			if ( ! seen || ( e.ratio !== null && ( seen.ratio === null || e.ratio < seen.ratio ) ) ) {
				out.set( key, e );
			}
		}
	}
	return out;
}

const baseline = loadBaseline( file );
const merged = new Map( baseline.entries.map( ( e ) => [ baselineKey( e ), e ] ) );
let admitted = 0;
const left = [];
withRuns.forEach( ( w, k ) => {
	const a = read( w );
	const b = read( withoutRuns[ k ] );
	if ( a.meta.theme && b.meta.theme && a.meta.theme === b.meta.theme ) {
		console.error( `baseline: ${ withoutRuns[ k ] } ran with the same theme (${ a.meta.theme }); it can't show a failure without the theme's styles` );
		process.exit( 2 );
	}
	const without = failures( b );
	for ( const [ key, e ] of failures( a ) ) {
		if ( e.status === 'theme' || e.status === 'unresolved' ) {
			continue;
		}
		if ( ! without.has( key ) ) {
			left.push( `${ e.owner } ${ e.surface } ${ e.screen } ${ e.mode } ${ e.check } ${ e.selector }` );
			continue;
		}
		delete e.status;
		merged.set( key, { ...e, reproduced: `${ b.meta.theme } active, ${ b.meta.base }, core ${ b.meta.versions?.core ?? '?' }, ${ String( b.meta.at ).slice( 0, 10 ) }` } );
		admitted++;
	}
} );
const entries = [ ...merged.values() ].sort( ( x, y ) => baselineKey( x ).localeCompare( baselineKey( y ) ) );
console.log( `baseline: ${ admitted } admitted (reproduced with the theme's styles excluded), ${ left.length } left out (not reproduced), ${ entries.length } entries in all` );
left.slice( 0, 50 ).forEach( ( x ) => console.log( `  left out: ${ x }` ) );
if ( ! args.includes( '--dry-run' ) ) {
	fs.writeFileSync( file, JSON.stringify( { note: 'Reviewed third-party sweep failures. Each one reproduced with the theme\'s styles excluded; written by tests/sweep/baseline.mjs. A new core or plugin version needs a fresh review.', entries }, null, '\t' ) + '\n' );
}
