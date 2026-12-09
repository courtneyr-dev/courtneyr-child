// Admit reviewed third-party failures to tests/sweep/third-party-baseline.json. See docs/testing.md.
//
//   node tests/sweep/baseline.mjs --with <results.json> [--with …] --without <results.json> [--without …]
//
// `--with` is a sweep run with this theme active and styled. `--without` is a run of the same site
// with the theme's styles excluded: another theme active, or this one with its stylesheets
// dequeued. A third-party failure from a --with run is admitted only when a --without run of the
// same site shows the same failure (owner and version, surface, screen, mode, check, selector) on a
// page that loaded none of this theme's CSS, as the sweep records it per page (`themeSheets`).
// Theme-owned failures and failures with no owner are never admitted. Prints what it admits and
// what it leaves out, then merges the admitted entries into the baseline (an entry with the same
// key is replaced). --dry-run prints without writing; --write <file> picks another file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineKey, baselineMode, classify, loadBaseline } from './report.mjs';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const all = ( name ) => args.flatMap( ( a, i ) => ( a === `--${ name }` ? [ args[ i + 1 ] ] : [] ) );
const withRuns = all( 'with' ).map( ( f ) => JSON.parse( fs.readFileSync( f, 'utf8' ) ) );
const withoutRuns = all( 'without' ).map( ( f ) => JSON.parse( fs.readFileSync( f, 'utf8' ) ) );
const file = all( 'write' )[ 0 ] || path.join( here, 'third-party-baseline.json' );
if ( ! withRuns.length || ! withoutRuns.length ) {
	console.error( 'usage: baseline.mjs --with <results.json> [...] --without <results.json> [...] [--write <file>] [--dry-run]' );
	process.exit( 2 );
}

// A page carries none of this theme's CSS: no sheet from its folders or handles, and no theme.json
// global styles while it is the active theme. A run from before `themeSheets` existed proves nothing.
const clean = ( run, row ) => Array.isArray( row.themeSheets ) && ! row.themeSheets.some( ( x ) => x !== 'global-styles' || run.meta.theme === 'courtneyr-child' );

// Every raw failure of a run, keyed as the baseline keys it, with the worst ratio seen.
function failures( run, onlyClean ) {
	classify( run.meta, run.results, { entries: [] } );
	const out = new Map();
	for ( const row of run.results ) {
		if ( onlyClean && ! clean( run, row ) ) {
			continue;
		}
		for ( const f of row.failures || [] ) {
			const e = { owner: f.owner, version: run.meta.versions?.[ f.owner ] ?? null, surface: row.surface, screen: row.route, mode: baselineMode( row.surface, row.mode ), check: f.check, selector: f.selector, ratio: typeof f.ratio === 'number' ? Math.round( f.ratio * 100 ) / 100 : null, ...( f.fg ? { fg: f.fg } : {} ), ...( f.bg ? { bg: f.bg } : {} ), status: f.status };
			const key = baselineKey( e );
			const seen = out.get( key );
			if ( ! seen || ( e.ratio !== null && ( seen.ratio === null || e.ratio < seen.ratio ) ) ) {
				out.set( key, e );
			}
		}
	}
	return out;
}

const reproducedBy = withoutRuns.map( ( run ) => ( { run, seen: failures( run, true ) } ) );
const merged = new Map( loadBaseline( file ).entries.map( ( e ) => [ baselineKey( e ), e ] ) );
const admitted = new Set();
const left = [];
for ( const run of withRuns ) {
	for ( const [ key, e ] of failures( run, false ) ) {
		if ( e.status === 'theme' || e.status === 'unresolved' ) {
			continue;
		}
		const by = reproducedBy.find( ( x ) => x.run.meta.base === run.meta.base && x.seen.has( key ) );
		if ( ! by ) {
			left.push( `${ e.owner } ${ e.version ?? '' } ${ e.surface } ${ e.screen } ${ e.mode } ${ e.check } ${ e.selector }` );
			continue;
		}
		// The theme made it worse (an opacity, a background behind core's color): the styled ratio is
		// the theme's failure, so it stays out; an admitted entry keeps the clean run's ratio.
		const cleanRatio = by.seen.get( key ).ratio;
		if ( typeof e.ratio === 'number' && typeof cleanRatio === 'number' && e.ratio < cleanRatio - 0.01 ) {
			left.push( `${ e.owner } ${ e.version ?? '' } ${ e.surface } ${ e.screen } ${ e.mode } ${ e.check } ${ e.selector } (worse with the theme: ${ e.ratio } styled, ${ cleanRatio } clean)` );
			continue;
		}
		e.ratio = cleanRatio ?? e.ratio;
		// The reviewed colors are the clean run's: a later run with other colors is a new cause.
		const clean = by.seen.get( key );
		delete e.fg;
		delete e.bg;
		if ( clean.fg ) {
			e.fg = clean.fg;
		}
		if ( clean.bg ) {
			e.bg = clean.bg;
		}
		delete e.status;
		const how = by.run.meta.theme === 'courtneyr-child' ? 'courtneyr-child active, its stylesheets dequeued' : `${ by.run.meta.theme } active`;
		merged.set( key, { ...e, reproduced: `${ how }; ${ by.run.meta.base }, core ${ by.run.meta.versions?.core ?? '?' }, ${ String( by.run.meta.at ).slice( 0, 10 ) }` } );
		admitted.add( key );
	}
}
const entries = [ ...merged.values() ].sort( ( x, y ) => baselineKey( x ).localeCompare( baselineKey( y ) ) );
console.log( `baseline: ${ admitted.size } admitted (reproduced on pages with none of this theme's CSS), ${ left.length } left out (not reproduced, or worse with the theme), ${ entries.length } entries in all` );
left.forEach( ( x ) => console.log( `  left out: ${ x }` ) );
if ( ! args.includes( '--dry-run' ) ) {
	fs.writeFileSync( file, JSON.stringify( { note: 'Reviewed third-party sweep failures. Each one reproduced on a page with none of this theme\'s CSS; written by tests/sweep/baseline.mjs. A new core or plugin version needs a fresh review.', entries }, null, '\t' ) + '\n' );
}
