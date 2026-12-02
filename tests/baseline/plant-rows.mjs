// Self-check 10 for #417: plants a different change on a route the ledger rows cover, one per row
// group, into a copy of real captures, reruns the diff with this ledger, and checks each plant fails.
// The rows must approve the exact recorded changes only, not any change of the same kind.
//
//   node tests/baseline/plant-rows.mjs <captures dir with main/ and candidate/> --base <main sha> --pr <n>
//
// Each plant edits one candidate file, runs `baseline.mjs diff`, restores the file byte for byte,
// and reads the report. Exit 1 when a plant passes or the control fails.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const dir = path.resolve( args[ 0 ] );
const opt = ( n ) => args[ args.indexOf( `--${ n }` ) + 1 ];
const { decodePng, encodePng } = await import( path.join( here, 'png.mjs' ) );

const cand = ( ...p ) => path.join( dir, 'candidate', ...p );
const readGz = ( f ) => JSON.parse( zlib.gunzipSync( fs.readFileSync( f ) ) );
const writeGz = ( f, j ) => fs.writeFileSync( f, zlib.gzipSync( JSON.stringify( j ) ) );
const box = ( line, edit ) => {
	const parts = line.split( '|' );
	const b = parts[ 1 ].split( ',' ).map( Number );
	edit( b );
	parts[ 1 ] = b.map( ( v ) => +v.toFixed( 2 ) ).join( ',' );
	return parts.join( '|' );
};
const element = ( route, view, prefix, edit ) => () => {
	const f = cand( route, `${ view }.json` );
	const j = readGz( f );
	const i = j.elements.findIndex( ( l ) => l.startsWith( prefix ) );
	if ( i < 0 ) {
		throw new Error( `no ${ prefix } on ${ route } ${ view }` );
	}
	j.elements[ i ] = box( j.elements[ i ], edit );
	writeGz( f, j );
	return f;
};
const bytes = ( route, view, key, delta ) => () => {
	const f = cand( route, `${ view }.json` );
	const j = readGz( f );
	j.bytes[ key ] += delta;
	writeGz( f, j );
	return f;
};
const pixel = ( route, view ) => () => {
	const f = cand( route, `${ view }.png` );
	const img = decodePng( fs.readFileSync( f ) );
	img.data[ 0 ] = img.data[ 0 ] > 127 ? 0 : 255;
	fs.writeFileSync( f, encodePng( img ) );
	return f;
};
const head = ( route, edit ) => () => {
	const f = cand( route, '_page.json' );
	const j = JSON.parse( fs.readFileSync( f, 'utf8' ) );
	const was = j.head;
	j.head = edit( j.head );
	if ( j.head === was ) {
		throw new Error( `head edit on ${ route } changed nothing` );
	}
	fs.writeFileSync( f, JSON.stringify( j ) );
	return f;
};
const feed = ( from, to ) => () => {
	const f = cand( '_site', 'feed.json' );
	const j = JSON.parse( fs.readFileSync( f, 'utf8' ) );
	if ( ! j.xml.includes( from ) ) {
		throw new Error( `feed has no ${ from }` );
	}
	j.xml = j.xml.replace( from, to );
	fs.writeFileSync( f, JSON.stringify( j ) );
	return f;
};

const failing = ( r ) => r.diffs.filter( ( d ) => d.approved === null && ! d.advisory );
const plants = [
	{ group: 'element rows (content moving down: y, height)', plant: 'the header moved 70px down on chatlog 1280x800 light', apply: element( 'chatlog', '1280x800-light-out', 'header.wp-block-template-part|', ( b ) => ( b[ 1 ] += 70 ) ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'element' && d.target.startsWith( 'header.wp-block-template-part|' ) ) },
	{ group: 'element rows (content moving down: y, height)', plant: 'a footer link moved 5px sideways (x) on chatlog', apply: element( 'chatlog', '1280x800-light-out', 'a.wp-block-social-link-anchor|', ( b ) => ( b[ 0 ] += 5 ) ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'element' && d.target.startsWith( 'a.wp-block-social-link-anchor|' ) && d.fields.includes( 'x' ) ) },
	{ group: 'element rows (Chat Log elements)', plant: 'a Chat Log timestamp 3px wider (its row names x and y only)', apply: element( 'chatlog', '1280x800-light-out', 'time.chatlog-timestamp|', ( b ) => ( b[ 2 ] += 3 ) ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'element' && d.target.startsWith( 'time.chatlog-timestamp|' ) && d.fields.includes( 'width' ) ) },
	{ group: 'pixel row (chatlog only)', plant: 'one pixel at 0,0 on stream', apply: pixel( 'stream', '1280x800-light-out' ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'pixels' && d.route === 'stream' ) },
	{ group: 'pixel row (chatlog only)', plant: 'one pixel at 0,0 on chatlog, beside its approved changes (known limit: no regions)', apply: pixel( 'chatlog', '1280x800-light-out' ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'pixels' && d.route === 'chatlog' ), limit: true },
	{ group: 'feed rows', plant: 'Courtney\'s avatar color #f43f5e becomes #f43f5f in the site feed', apply: feed( '#f43f5e', '#f43f5f' ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'feed' ) },
	{ group: 'head rows (Chat Log <link>)', plant: 'the new chatlog-block-style <link> duplicated on chatlog', apply: head( 'chatlog', ( h ) => {
		const m = h.match( /<link rel='stylesheet' id='chatlog-block-style-css'[^>]*>/ );
		return m ? h.replace( m[ 0 ], `${ m[ 0 ] }\n${ m[ 0 ] }` ) : h;
	} ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'head' && /chatlog-block-style/.test( d.target ) ) },
	{ group: 'head rows (quote rule)', plant: 'the added quote rule removed from stream', apply: head( 'stream', ( h ) => h.replace( /\.wp-block-quote\.is-style-pfbt-quote\{[^}]*\}/, '' ) ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'ledger' && /is-style-pfbt-quote/.test( d.after ) ) },
	{ group: 'byte rows (Chat Log css)', plant: 'chatlog css 1 byte more in one view', apply: bytes( 'chatlog', '1280x800-light-out', 'css', 1 ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'bytes' && d.route === 'chatlog' && d.target === 'css' ) },
	{ group: 'byte rows (cssFiles)', plant: 'one more CSS file on chatlog in one view', apply: bytes( 'chatlog', '1280x800-light-out', 'cssFiles', 1 ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'bytes' && d.target === 'cssFiles' ) },
	{ group: 'byte rows (inlineCss)', plant: 'stream inline CSS 1 byte more in one view', apply: bytes( 'stream', '1280x800-light-out', 'inlineCss', 1 ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'bytes' && d.route === 'stream' && d.target === 'inlineCss' ) },
];

const run = () => {
	const r = spawnSync( process.execPath, [ path.join( here, 'baseline.mjs' ), 'diff', 'main', 'candidate', '--routes-file', path.join( here, 'ci', 'routes.json' ), '--base', opt( 'base' ), '--pr', opt( 'pr' ) ], { encoding: 'utf8', env: { ...process.env, CR_BASELINE_DIR: dir } } );
	const report = JSON.parse( fs.readFileSync( path.join( dir, 'diffs', 'main--candidate', 'report.json' ), 'utf8' ) );
	return { code: r.status, report };
};

let bad = 0;
const control = run();
const controlFailing = failing( control.report ).length;
console.log( `${ control.code === 0 && ! controlFailing ? 'PASS' : 'FAIL' }  control: unplanted captures (exit ${ control.code }, ${ controlFailing } failing)` );
bad += control.code === 0 && ! controlFailing ? 0 : 1;
for ( const p of plants ) {
	let file;
	let saved;
	try {
		file = null;
		saved = null;
		const before = new Map();
		const snapshot = ( f ) => before.set( f, fs.readFileSync( f ) );
		// Snapshot every file a plant may touch, then apply it.
		for ( const f of [ cand( 'chatlog', '1280x800-light-out.json' ), cand( 'chatlog', '1280x800-light-out.png' ), cand( 'stream', '1280x800-light-out.json' ), cand( 'stream', '1280x800-light-out.png' ), cand( 'chatlog', '_page.json' ), cand( 'stream', '_page.json' ), cand( '_site', 'feed.json' ) ] ) {
			snapshot( f );
		}
		saved = before;
		file = p.apply();
		const r = run();
		const caught = r.code !== 0 && p.fails( r.report );
		const ok = p.limit ? ! caught : caught;
		console.log( `${ ok ? 'PASS' : 'FAIL' }  ${ p.group }: ${ p.plant } -> exit ${ r.code }, ${ caught ? 'caught' : 'not caught' }${ p.limit ? ' (expected: not caught)' : '' }` );
		bad += ok ? 0 : 1;
	} finally {
		for ( const [ f, b ] of saved || [] ) {
			fs.writeFileSync( f, b );
		}
	}
}
const after = run();
console.log( `${ after.code === 0 && ! failing( after.report ).length ? 'PASS' : 'FAIL' }  restored: unplanted captures again (exit ${ after.code })` );
bad += after.code === 0 && ! failing( after.report ).length ? 0 : 1;
process.exitCode = bad ? 1 : 0;
