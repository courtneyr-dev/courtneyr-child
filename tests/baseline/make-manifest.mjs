// Writes an approval manifest from a reviewed run: every record the reviewed ledger rows for one pull
// request approved, exactly as the diff produced it, and for each capture where those rows approved
// pixels, the fingerprint of every changed pixel (plus its region boxes, for review only). The manifest then replaces those rows.
//
//   node tests/baseline/make-manifest.mjs <captures dir with main/ and candidate/> \
//     --ledger <reviewed ledger> --base <reviewed main sha> --pr <n> \
//     --bind-base <main sha the manifest is bound to> --approved-by <text> --run <reviewed run id> \
//     --head <reviewed head sha> --routes <the reviewed run's ci/routes.json> --out <directory>
//
// It also checks the rebuilt records against the reviewed report (--report): the same records, field
// for field, apart from the element DOM paths this diff adds. Exit 1 when they differ.
//
// --all (no --ledger or --report) proposes a manifest from a run nothing approved yet: every record
// it can approve, for a reviewer to check and sign. --approved-by stays whatever the reviewer writes.
// --compare <manifest dir> prints how the new records differ from an existing manifest's.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { diff, loadLedger, pixelFingerprint, pixelRegions } from './diff.mjs';
import { decodePng } from './png.mjs';
import { readJson } from './common.mjs';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const opt = ( n ) => ( args.includes( `--${ n }` ) ? args[ args.indexOf( `--${ n }` ) + 1 ] : undefined );
const dir = path.resolve( args[ 0 ] );
const pr = Number( opt( 'pr' ) );
const routes = readJson( path.resolve( opt( 'routes' ) || path.join( here, 'ci', 'routes.json' ) ) );
const all = args.includes( '--all' );
const ledger = all ? [] : loadLedger( path.resolve( opt( 'ledger' ) ) );
const { report } = diff( { dir, a: 'main', b: 'candidate', routes, ledger, binding: { base: opt( 'base' ), pr }, cropLimit: 0, log: () => {} } );
const mine = new Set( ledger.map( ( r, i ) => ( r.binding?.pr === pr ? i : -1 ) ).filter( ( i ) => i >= 0 ) );
const NEVER = [ 'privacy', 'status', 'theme-check', 'font-load', 'coverage', 'pairing', 'ledger', 'stale-cache' ];
const approved = all ? report.diffs.filter( ( d ) => ! d.advisory && ! NEVER.includes( d.kind ) ) : report.diffs.filter( ( d ) => d.approved !== null && d.approved !== undefined && mine.has( d.approved ) );
const failing = all ? report.diffs.filter( ( d ) => ! d.advisory && NEVER.includes( d.kind ) ) : report.diffs.filter( ( d ) => d.approved === null && ! d.advisory );
if ( failing.length ) {
	console.error( `The reviewed comparison has ${ failing.length } failing records; a manifest records an approved run only.` );
	process.exit( 1 );
}

// Same records as the reviewed report, minus DOM paths and region-only pixel records.
const strip = ( d ) => JSON.stringify( [ d.route, d.view, d.scheme, d.auth, d.kind, d.fields || [ d.kind ], d.target, d.before, d.after, d.at, d.path ] );
const reviewed = all ? approved.filter( ( d ) => d.kind !== 'pixels' ).map( strip ).sort() : readJson( path.resolve( opt( 'report' ) ) ).diffs.filter( ( d ) => d.approved !== null && d.approved !== undefined && d.kind !== 'pixels' ).map( strip ).sort();
const rebuilt = approved.filter( ( d ) => d.kind !== 'pixels' ).map( strip ).sort();
if ( JSON.stringify( reviewed ) !== JSON.stringify( rebuilt ) ) {
	const a = new Set( reviewed );
	const b = new Set( rebuilt );
	console.error( `Rebuilt records differ from the reviewed report: ${ reviewed.length } reviewed, ${ rebuilt.length } rebuilt; ${ reviewed.filter( ( x ) => ! b.has( x ) ).length } only reviewed, ${ rebuilt.filter( ( x ) => ! a.has( x ) ).length } only rebuilt.` );
	process.exit( 1 );
}

const out = path.resolve( opt( 'out' ) );
fs.mkdirSync( out, { recursive: true } );
const byRoute = new Map();
for ( const d of approved ) {
	( byRoute.get( d.route ) || byRoute.set( d.route, [] ).get( d.route ) ).push( d );
}
let total = 0;
for ( const [ route, list ] of [ ...byRoute ].sort() ) {
	const records = list.filter( ( d ) => d.kind !== 'pixels' ).map( ( d ) => ( {
		route,
		view: `${ d.view }/${ d.scheme }/${ d.auth }`,
		kind: d.kind,
		...( d.node !== undefined ? { node: d.node } : {} ),
		...( [ 'head', 'feed' ].includes( d.kind ) ? { at: d.at } : {} ),
		...( d.kind === 'feed' ? { path: d.path } : {} ),
		fields: d.fields || [ d.kind ],
		target: d.target,
		before: d.before,
		after: d.after,
	} ) );
	const pixels = {};
	for ( const key of [ ...new Set( list.filter( ( d ) => d.kind === 'pixels' ).map( ( d ) => `${ d.view }-${ d.scheme }-${ d.auth }` ) ) ].sort() ) {
		const png = ( build ) => decodePng( fs.readFileSync( path.join( dir, build, route, `${ key }.png` ) ) );
		const [ view, ...rest ] = key.split( '-' );
		const auth = rest.pop();
		const [ a, b ] = [ png( 'main' ), png( 'candidate' ) ];
		const { fingerprint, changed } = pixelFingerprint( a, b );
		pixels[ `${ view }/${ rest.join( '-' ) }/${ auth }` ] = { fingerprint, changed, boxes: pixelRegions( a, b ).regions.map( ( r ) => r.box ).sort( ( p, q ) => p[ 1 ] - q[ 1 ] || p[ 0 ] - q[ 0 ] ) };
	}
	const manifest = {
		route,
		binding: { base: opt( 'bind-base' ), pr },
		approved_by: opt( 'approved-by' ),
		reviewed: { run: Number( opt( 'run' ) ), base: opt( 'base' ), head: opt( 'head' ) },
		records,
		pixels,
	};
	// One record and one capture's boxes per line, so a review diff shows each change on its own line.
	const head = JSON.stringify( { ...manifest, records: [], pixels: {} }, null, '\t' ).replace( /\t"records": \[\],\n\t"pixels": \{\}\n\}$/, '' );
	const body = `\t"records": [\n${ records.map( ( r ) => `\t\t${ JSON.stringify( r ) }` ).join( ',\n' ) }\n\t],\n\t"pixels": {\n${ Object.entries( pixels ).map( ( [ k, v ] ) => `\t\t${ JSON.stringify( k ) }: ${ JSON.stringify( v ) }` ).join( ',\n' ) }\n\t}\n}\n`;
	fs.writeFileSync( path.join( out, `${ route }.json` ), head + body );
	total += records.length;
	console.log( `${ route }: ${ records.length } records, ${ Object.keys( pixels ).length } captures with a pixel fingerprint (${ Object.values( pixels ).reduce( ( n, p ) => n + p.changed, 0 ) } changed px, ${ Object.values( pixels ).reduce( ( n, p ) => n + p.boxes.length, 0 ) } review boxes)` );
}
console.log( `${ total } records in ${ byRoute.size } files; matches the reviewed report's ${ reviewed.length } non-pixel records.` );

// How the new records relate to an existing manifest's: identical, the same element and fields with
// other values, or only on one side.
if ( opt( 'compare' ) ) {
	const old = new Map();
	for ( const n of fs.readdirSync( path.resolve( opt( 'compare' ) ) ).filter( ( f ) => f.endsWith( '.json' ) ) ) {
		for ( const x of readJson( path.join( path.resolve( opt( 'compare' ) ), n ) ).records ) {
			old.set( JSON.stringify( x ), ( old.get( JSON.stringify( x ) ) || 0 ) + 1 );
		}
	}
	const slot = ( x ) => JSON.stringify( [ x.route, x.view, x.kind, x.node ?? null, x.fields, x.before ? 'before' : 'after', x.kind === 'element' ? '' : x.target.split( ':' )[ 0 ] ] );
	const records = fs.readdirSync( out ).filter( ( f ) => f.endsWith( '.json' ) ).flatMap( ( f ) => readJson( path.join( out, f ) ).records );
	const matches = records.map( ( x ) => {
		const k = JSON.stringify( x );
		const count = old.get( k ) || 0;
		if ( count ) {
			old.set( k, count - 1 );
		}
		return count > 0;
	} );
	const oldSlots = new Map();
	for ( const [ k, count ] of old ) {
		const key = slot( JSON.parse( k ) );
		oldSlots.set( key, ( oldSlots.get( key ) || 0 ) + count );
	}
	const tally = {};
	records.forEach( ( x, i ) => {
		const key = slot( x );
		const remaining = oldSlots.get( key ) || 0;
		const how = matches[ i ] ? 'identical' : remaining ? 'same element and fields, other values' : 'new';
		if ( ! matches[ i ] && remaining ) {
			oldSlots.set( key, remaining - 1 );
		}
		tally[ `${ x.route } ${ x.kind }: ${ how }` ] = ( tally[ `${ x.route } ${ x.kind }: ${ how }` ] || 0 ) + 1;
	} );
	console.log( JSON.stringify( tally, null, 2 ) );
}
