// Coverage gate for the runner sweep: every screen of a set (screens.json) must have been swept in
// the set's mode and answered 200. The sweep finds screens through the admin menu, so a plugin
// that didn't install drops its screens without an error; this turns that into a failure.
//
//   node tests/sweep/ci/coverage.mjs --set <name> [--shard i --shards n] --summary <out.json> <results.json...>
//
// Exit 1 when a screen is missing, didn't load, or a results file is missing or unreadable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identityProblem } from '../identity.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const CONF = JSON.parse( fs.readFileSync( path.join( HERE, 'screens.json' ), 'utf8' ) );
const args = process.argv.slice( 2 );
const opt = ( n, d ) => {
	const i = args.indexOf( `--${ n }` );
	return i < 0 ? d : args.splice( i, 2 )[ 1 ];
};
const setName = opt( 'set' );
const shard = opt( 'shard' );
const shards = opt( 'shards' );
const summaryPath = opt( 'summary' );
const set = CONF.sets[ setName ];
if ( ! set ) {
	console.error( `coverage: unknown set ${ setName }` );
	process.exit( 1 );
}
export function shardScreens( screens, i, n ) {
	return screens.filter( ( _, k ) => k % Number( n ) === Number( i ) );
}
const screens = set.screens || CONF.sets[ set.screensFrom ].screens;
const expected = shard === undefined ? screens : shardScreens( screens, shard, shards );
const problems = [];
const banned = expected.filter( ( s ) => s in CONF.unavailable );
for ( const s of banned ) {
	problems.push( `${ s }: listed as unavailable (${ CONF.unavailable[ s ] }) but in set ${ setName }` );
}
const rows = [];
for ( const file of args ) {
	try {
		rows.push( ...JSON.parse( fs.readFileSync( file, 'utf8' ) ).results );
	} catch ( e ) {
		problems.push( `${ file }: ${ e.message }` );
	}
}
if ( ! args.length ) {
	problems.push( 'no results files' );
}
const perScreen = {};
for ( const s of expected ) {
	const hits = rows.filter( ( r ) => r.surface === 'admin-screen' && r.route === s && r.mode === set.mode );
	if ( ! hits.length ) {
		problems.push( `${ s }: not swept in ${ set.mode } (not in the admin menu: its plugin or fixture is missing)` );
		perScreen[ s ] = { status: 'missing' };
		continue;
	}
	// A 200 isn't the screen: a followed login redirect answers 200. The final URL, the admin shell,
	// the logged-in toolbar and the admin screen id must match what was asked for.
	const wrong = hits.map( ( r ) => [ r, identityProblem( r.path, r.identity ) ] ).find( ( [ , p ] ) => p );
	if ( wrong ) {
		problems.push( `${ s }: wrong page: ${ wrong[ 1 ] }` );
	}
	const bad = hits.find( ( r ) => r.status !== 200 || r.error ) || ( wrong && wrong[ 0 ] );
	if ( bad && ! wrong ) {
		problems.push( `${ s }: answered ${ bad.status }${ bad.error ? ` (${ bad.error })` : '' }` );
	}
	const fails = hits.flatMap( ( r ) => r.failures || [] );
	const by = {};
	for ( const f of fails ) {
		const k = f.ownerUnresolved || ! f.owner ? 'no-owner' : f.owner === 'theme' ? 'theme' : 'third-party';
		by[ k ] = ( by[ k ] || 0 ) + 1;
	}
	perScreen[ s ] = { status: bad ? 'not-loaded' : fails.length ? 'fail' : 'pass', http: hits[ 0 ].status, failures: fails.length, ...by };
}
const totals = { screens: expected.length, pass: 0, fail: 0, missing: 0, 'not-loaded': 0, themeOwned: 0, noOwner: 0, thirdParty: 0 };
for ( const v of Object.values( perScreen ) ) {
	totals[ v.status ]++;
	totals.themeOwned += v.theme || 0;
	totals.noOwner += v[ 'no-owner' ] || 0;
	totals.thirdParty += v[ 'third-party' ] || 0;
}
const out = { set: setName, mode: set.mode, shard: shard ?? null, totals, problems, perScreen };
if ( summaryPath ) {
	fs.writeFileSync( summaryPath, JSON.stringify( out, null, '\t' ) );
}
console.log( `coverage ${ setName } (${ set.mode })${ shard !== undefined ? ` shard ${ shard }/${ shards }` : '' }: ${ JSON.stringify( totals ) }` );
for ( const p of problems ) {
	console.log( `  FAIL ${ p }` );
}
process.exit( problems.length ? 1 : 0 );
