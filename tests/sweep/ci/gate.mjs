// The runner sweep's verdict. Fails on: a theme-owned failure; a failure with no owner that isn't
// a row of the reviewed baseline (baseline-gaps.json); a run problem (a page that didn't load or
// that a coverage cap cut short). Third-party failures are compared with the baseline too, and a
// new one is reported, not gated: their owners fix them, and the plugin set is pinned in
// lock.json, so a new one means the theme or the harness changed what the sweep sees. Coverage
// gaps are coverage.mjs's.
//
//   node tests/sweep/ci/gate.mjs --set <name> [--gone] [--write <out.json>] <results.json...>
//
// --gone also lists the set's baseline rows no result matched (run it over every shard of the
// set); --write writes the rows these results produce, grouped by class and owner, for review.
// Exit 1 when the gate fails.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProblems } from '../report.mjs';
import { normalizeSelector } from '../sweep.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const BASELINE = path.join( HERE, 'baseline-gaps.json' );
const args = process.argv.slice( 2 );
const opt = ( n ) => {
	const i = args.indexOf( `--${ n }` );
	return i < 0 ? undefined : args.splice( i, n === 'gone' ? 1 : 2 )[ 1 ] ?? true;
};
const set = opt( 'set' );
const gone = opt( 'gone' );
const write = opt( 'write' );
const files = args;

export const classOf = ( f ) => ( f.owner === 'theme' && ! f.ownerUnresolved ? 'theme' : f.ownerUnresolved || ! f.owner ? 'unowned' : 'third-party' );
export const rowKey = ( r ) => [ r.set, r.mode, r.class, r.owner || '', r.check, r.selector ].join( '|' );

const results = [];
const problems = [];
for ( const file of files ) {
	try {
		results.push( ...JSON.parse( fs.readFileSync( file, 'utf8' ) ).results );
	} catch ( e ) {
		problems.push( `${ file }: ${ e.message }` );
	}
}
if ( ! files.length ) {
	problems.push( 'no results files' );
}
problems.push( ...runProblems( { surfaces: [ 'admin-screen' ] }, results ) );

// Groups share a set, class and owner; each row is [ mode, check, selector, ratio ].
const baseline = JSON.parse( fs.readFileSync( BASELINE, 'utf8' ) );
const known = new Map();
for ( const [ group, g ] of Object.entries( baseline.groups || {} ) ) {
	for ( const [ mode, check, selector, ratio ] of g.rows || [] ) {
		const r = { set: g.set, class: g.class, owner: g.owner, mode, check, selector, ratio };
		known.set( rowKey( r ), { ...r, group } );
	}
}
const gated = JSON.parse( fs.readFileSync( path.join( HERE, 'screens.json' ), 'utf8' ) ).sets[ set ]?.gate !== false;

// One row per class, owner, mode, check and normalized selector, with the screens it showed on.
const rows = new Map();
for ( const res of results ) {
	for ( const f of res.failures || [] ) {
		const r = { set, mode: res.mode, class: classOf( f ), owner: f.owner || null, check: f.check, selector: normalizeSelector( f.selector ) };
		const k = rowKey( r );
		if ( ! rows.has( k ) ) {
			rows.set( k, { ...r, ratio: typeof f.ratio === 'number' ? Math.round( f.ratio * 100 ) / 100 : undefined, screens: new Set() } );
		}
		rows.get( k ).screens.add( res.route );
	}
}
const theme = [];
const newUnowned = [];
const newThird = [];
for ( const [ k, r ] of rows ) {
	if ( r.class === 'theme' ) {
		theme.push( r );
	} else if ( ! known.has( k ) ) {
		( r.class === 'unowned' ? newUnowned : newThird ).push( r );
	}
}
const show = ( r ) => `${ r.mode } ${ r.check } ${ r.owner || '(no owner)' } \`${ r.selector.slice( -110 ) }\`${ r.ratio !== undefined ? ` ${ r.ratio }:1` : '' } on ${ [ ...r.screens ].slice( 0, 4 ).join( ', ' ) }${ r.screens.size > 4 ? ` +${ r.screens.size - 4 }` : '' }`;
console.log( `gate ${ set }: ${ rows.size } unique rows; ${ theme.length } theme-owned, ${ newUnowned.length } unowned not in the baseline, ${ newThird.length } new third-party (reported), ${ problems.length } run problems` );
theme.forEach( ( r ) => console.log( `  FAIL theme-owned: ${ show( r ) }` ) );
newUnowned.forEach( ( r ) => console.log( `  FAIL unowned, not in ${ path.basename( BASELINE ) }: ${ show( r ) }` ) );
problems.forEach( ( p ) => console.log( `  FAIL run problem: ${ p }` ) );
newThird.slice( 0, 40 ).forEach( ( r ) => console.log( `  new third-party: ${ show( r ) }` ) );
if ( newThird.length > 40 ) {
	console.log( `  and ${ newThird.length - 40 } more new third-party rows` );
}
if ( gone ) {
	const seen = new Set( rows.keys() );
	const left = [ ...known.entries() ].filter( ( [ k, r ] ) => r.set === set && ! seen.has( k ) );
	console.log( `gate ${ set }: ${ left.length } baseline rows matched nothing (fixed, or moved; reported, not gated)` );
	left.slice( 0, 60 ).forEach( ( [ , r ] ) => console.log( `  gone (${ r.group }): ${ r.mode } ${ r.check } ${ r.owner || '(no owner)' } \`${ r.selector.slice( -110 ) }\`` ) );
}
if ( write ) {
	const groups = {};
	for ( const r of rows.values() ) {
		if ( r.class === 'theme' ) {
			continue;
		}
		const g = `${ set } ${ r.class } ${ r.owner || 'none' }`;
		groups[ g ] = groups[ g ] || { set, class: r.class, owner: r.owner, reason: '', screens: [], rows: [] };
		groups[ g ].rows.push( [ r.mode, r.check, r.selector, r.ratio ?? null ] );
		groups[ g ].screens = [ ...new Set( [ ...groups[ g ].screens, ...r.screens ] ) ].sort();
	}
	fs.writeFileSync( write, JSON.stringify( { groups }, null, '\t' ) );
	console.log( `wrote ${ Object.keys( groups ).length } groups to ${ write }` );
}
if ( ! gated ) {
	console.log( `gate ${ set }: evidence only (screens.json gate: false), not gated` );
	process.exit( 0 );
}
process.exit( theme.length || newUnowned.length || problems.length ? 1 : 0 );
