// Plants for #417's approval manifest: each one makes a change the reviewed run didn't have, in a copy
// of real captures, reruns the diff with this ledger, and checks the plant fails. The manifest must
// approve the exact reviewed records and pixel regions only: not another value, DOM node or view.
//
//   node tests/baseline/plant-rows.mjs <captures dir with main/ and candidate/> --base <main sha> --pr <n>
//   node tests/baseline/plant-rows.mjs <captures dir> --base <main sha> --pr <n> --apply-all
//   (--routes-file and --ledger default to ci/routes.json and intended-changes.json)
//
// The first form applies each plant alone, runs `baseline.mjs diff`, restores every file it touched
// byte for byte, and exits 1 when a plant passes or the unplanted control fails. --apply-all leaves
// every capture plant applied, for a gate run that must go red.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const dir = path.resolve( args[ 0 ] );
const opt = ( n, fallback ) => ( args.includes( `--${ n }` ) ? args[ args.indexOf( `--${ n }` ) + 1 ] : fallback );
const routesFile = path.resolve( opt( 'routes-file', path.join( here, 'ci', 'routes.json' ) ) );
const ledgerFile = path.resolve( opt( 'ledger', path.join( here, 'intended-changes.json' ) ) );
const { decodePng, encodePng } = await import( path.join( here, 'png.mjs' ) );
const { loadLedger, recordKey } = await import( path.join( here, 'diff.mjs' ) );

const at = ( build, ...p ) => path.join( dir, build, ...p );
const touched = new Map();
const touch = ( f ) => {
	if ( ! touched.has( f ) ) {
		touched.set( f, fs.readFileSync( f ) );
	}
	return f;
};
const readGz = ( f ) => JSON.parse( zlib.gunzipSync( fs.readFileSync( f ) ) );
const writeGz = ( f, j ) => fs.writeFileSync( touch( f ), zlib.gzipSync( JSON.stringify( j ) ) );
const box = ( line, edit ) => {
	const parts = line.split( '|' );
	const b = parts[ 1 ].split( ',' ).map( Number );
	edit( b );
	parts[ 1 ] = b.map( ( v ) => +v.toFixed( 2 ) ).join( ',' );
	return parts.join( '|' );
};
// The element at one DOM path, its x,y,width,height edited.
const element = ( route, view, node, edit ) => () => {
	const f = at( 'candidate', route, `${ view }.json` );
	const j = readGz( f );
	const i = j.elementPaths.indexOf( node );
	if ( i < 0 ) {
		throw new Error( `no element at ${ node } on ${ route } ${ view }` );
	}
	j.elements[ i ] = box( j.elements[ i ], edit );
	writeGz( f, j );
};
const bytes = ( route, view, key, delta ) => () => {
	const f = at( 'candidate', route, `${ view }.json` );
	const j = readGz( f );
	j.bytes[ key ] += delta;
	writeGz( f, j );
};
// A filled rectangle in one candidate screenshot.
const paint = ( route, view, [ x0, y0, w, h ], rgb ) => () => {
	const f = at( 'candidate', route, `${ view }.png` );
	const img = decodePng( fs.readFileSync( f ) );
	for ( let y = y0; y < Math.min( y0 + h, img.height ); y++ ) {
		for ( let x = x0; x < Math.min( x0 + w, img.width ); x++ ) {
			img.data.set( rgb, ( y * img.width + x ) * 4 );
		}
	}
	fs.writeFileSync( touch( f ), encodePng( img ) );
};
// Sol (#422): the changed-pixel count stays, the change moves. Four changed pixels go back to main's
// colors, and four unchanged pixels near (500,55) take their candidate colors.
const movePixels = ( route, view, n = 4, to = [ 500, 55 ] ) => () => {
	const fa = at( 'main', route, `${ view }.png` );
	const fb = at( 'candidate', route, `${ view }.png` );
	const A = decodePng( fs.readFileSync( fa ) );
	const B = decodePng( fs.readFileSync( fb ) );
	const same = ( o ) => A.data[ o ] === B.data[ o ] && A.data[ o + 1 ] === B.data[ o + 1 ] && A.data[ o + 2 ] === B.data[ o + 2 ];
	const moved = [];
	for ( let o = ( Math.min( A.height, B.height ) - 1 ) * B.width * 4; o >= 0 && moved.length < n; o -= 4 ) {
		if ( ( o / 4 ) % B.width < A.width && ! same( o ) ) {
			moved.push( Buffer.from( B.data.subarray( o, o + 4 ) ) );
			B.data.set( A.data.subarray( o, o + 4 ), o );
		}
	}
	let k = 0;
	for ( let x = to[ 0 ]; k < moved.length; x++ ) {
		const o = ( to[ 1 ] * B.width + x ) * 4;
		const c = moved[ k ];
		if ( same( o ) && ( c[ 0 ] !== A.data[ o ] || c[ 1 ] !== A.data[ o + 1 ] || c[ 2 ] !== A.data[ o + 2 ] ) ) {
			B.data.set( c, o );
			k++;
		}
	}
	fs.writeFileSync( touch( fb ), encodePng( B ) );
};
// Sol (#422): a 16x16 patch inside the reviewed change: its changed pixels (at least 64 of them)
// take other colors that still differ from main. The same pixels change, to other colors.
const recolorInside = ( route, view, size = 16, least = 64 ) => () => {
	const A = decodePng( fs.readFileSync( at( 'main', route, `${ view }.png` ) ) );
	const fb = at( 'candidate', route, `${ view }.png` );
	const B = decodePng( fs.readFileSync( fb ) );
	const diff = ( o ) => A.data[ o ] !== B.data[ o ] || A.data[ o + 1 ] !== B.data[ o + 1 ] || A.data[ o + 2 ] !== B.data[ o + 2 ];
	for ( let y0 = 0; y0 + size <= Math.min( A.height, B.height ); y0 += size ) {
		for ( let x0 = 0; x0 + size <= Math.min( A.width, B.width ); x0 += size ) {
			const hit = [];
			for ( let y = y0; y < y0 + size; y++ ) {
				for ( let x = x0; x < x0 + size; x++ ) {
					if ( diff( ( y * B.width + x ) * 4 ) ) {
						hit.push( ( y * B.width + x ) * 4 );
					}
				}
			}
			if ( hit.length < least ) {
				continue;
			}
			for ( const o of hit ) {
				const c = [ 255 - B.data[ o ], 255 - B.data[ o + 1 ], 255 - B.data[ o + 2 ] ];
				// Inverted, unless that lands on main's color: then a nudge off it.
				if ( c[ 0 ] === A.data[ o ] && c[ 1 ] === A.data[ o + 1 ] && c[ 2 ] === A.data[ o + 2 ] ) {
					c[ 0 ] = ( c[ 0 ] + 1 ) % 256;
				}
				B.data.set( c, o );
			}
			fs.writeFileSync( touch( fb ), encodePng( B ) );
			return;
		}
	}
	throw new Error( `no ${ size }x${ size } patch with ${ least } changed pixels on ${ route } ${ view }` );
};
const head = ( route, edit ) => () => {
	const f = at( 'candidate', route, '_page.json' );
	const j = JSON.parse( fs.readFileSync( f, 'utf8' ) );
	const was = j.head;
	j.head = edit( j.head );
	if ( j.head === was ) {
		throw new Error( `head edit on ${ route } changed nothing` );
	}
	fs.writeFileSync( touch( f ), JSON.stringify( j ) );
};
const feed = ( from, to ) => () => {
	const f = at( 'candidate', '_site', 'feed.json' );
	const j = JSON.parse( fs.readFileSync( f, 'utf8' ) );
	if ( ! j.xml.includes( from ) ) {
		throw new Error( `feed has no ${ from }` );
	}
	j.xml = j.xml.replace( from, to );
	fs.writeFileSync( touch( f ), JSON.stringify( j ) );
};
// Both builds: the display container stays, its message text runs and list items go. Identical in
// both builds, so no diff record shows it; only the route's transcript check can.
const emptyDisplay = ( route, view, container ) => () => {
	for ( const build of [ 'main', 'candidate' ] ) {
		const f = at( build, route, `${ view }.json` );
		const j = readGz( f );
		const i = j.elements.findIndex( ( l ) => l.split( '|' )[ 0 ] === container );
		if ( i < 0 ) {
			throw new Error( `no ${ container } on ${ build } ${ route } ${ view }` );
		}
		const root = `${ j.elementPaths[ i ] }>`;
		const keepT = j.textStyles.map( ( l, k ) => ! String( j.textPaths[ k ] ).startsWith( root ) );
		j.textStyles = j.textStyles.filter( ( l, k ) => keepT[ k ] );
		j.textPaths = j.textPaths.filter( ( l, k ) => keepT[ k ] );
		const keepE = j.elements.map( ( l, k ) => ! ( String( j.elementPaths[ k ] ).startsWith( root ) && l.startsWith( 'li.' ) ) );
		j.elements = j.elements.filter( ( l, k ) => keepE[ k ] );
		j.elementPaths = j.elementPaths.filter( ( l, k ) => keepE[ k ] );
		writeGz( f, j );
	}
};

const failing = ( r ) => r.diffs.filter( ( d ) => d.approved === null && ! d.advisory );
const elementFails = ( route, node ) => ( r ) => failing( r ).some( ( d ) => d.kind === 'element' && d.route === route && d.node === node );
const pixelsFail = ( route, view ) => ( r ) => failing( r ).some( ( d ) => d.kind === 'pixels' && d.route === route && `${ d.view }-${ d.scheme }-${ d.auth }` === view );
const L = '1280x800-light-out';
const D = '1280x800-dark-out';
const HEADER_A = 'body>2>0>0>0>0>0>0>0';
const FOOTER = 'body>2>3';
const FOOTER_A = 'body>2>3>0>1>0>0';
const TITLE_SVG = 'body>2>2>0>2>0>0';
const INTRO_P = 'body>2>2>1>0>0>0';
const BUBBLE_P0 = 'body>2>2>1>0>0>1>0>0>0>1>0';
const BUBBLE_P2 = 'body>2>2>1>0>0>1>0>0>2>1>0';
const BUBBLE_OL = 'body>2>2>1>0>0>1>0>0';
const plants = [
	// Round 2, Claude: unchanged elements that share a selector with approved records.
	{ by: 'Claude', plant: 'header site-title a +70px (y) on chatlog 1280x800 light', apply: element( 'chatlog', L, HEADER_A, ( b ) => ( b[ 1 ] += 70 ) ), fails: elementFails( 'chatlog', HEADER_A ) },
	{ by: 'Claude', plant: 'footer link -300px (y)', apply: element( 'chatlog', L, FOOTER_A, ( b ) => ( b[ 1 ] -= 300 ) ), fails: elementFails( 'chatlog', FOOTER_A ) },
	{ by: 'Claude', plant: 'title svg +70px (y)', apply: element( 'chatlog', L, TITLE_SVG, ( b ) => ( b[ 1 ] += 70 ) ), fails: elementFails( 'chatlog', TITLE_SVG ) },
	{ by: 'Claude', plant: 'intro p +70px (y)', apply: element( 'chatlog', L, INTRO_P, ( b ) => ( b[ 1 ] += 70 ) ), fails: elementFails( 'chatlog', INTRO_P ) },
	{ by: 'Claude', plant: 'Chat Log p +40px x and -40px width', apply: element( 'chatlog', L, BUBBLE_P0, ( b ) => {
		b[ 0 ] += 40;
		b[ 2 ] -= 40;
	} ), fails: elementFails( 'chatlog', BUBBLE_P0 ) },
	// Round 2, Sol.
	{ by: 'Sol', plant: 'footer y -> 0', apply: element( 'chatlog', L, FOOTER, ( b ) => ( b[ 1 ] = 0 ) ), fails: elementFails( 'chatlog', FOOTER ) },
	{ by: 'Sol', plant: 'solid magenta 1280x800 block at 0,0 on chatlog 1280x800 light', apply: paint( 'chatlog', L, [ 0, 0, 1280, 800 ], [ 255, 0, 255, 255 ] ), fails: pixelsFail( 'chatlog', L ) },
	// #422 review, Sol: pixel count and region boxes kept, the change itself different.
	{ by: 'Sol #422', plant: '4 changed pixels moved to (500,55) on chatlog 1280x800 light (count unchanged)', apply: movePixels( 'chatlog', L ), fails: pixelsFail( 'chatlog', L ) },
	{ by: 'Sol #422', plant: 'the changed pixels of a 16x16 patch recolored on chatlog 1280x800 light (count unchanged)', apply: recolorInside( 'chatlog', L ), fails: pixelsFail( 'chatlog', L ) },
	// Round 2, Claude: "?" in a feed row is a literal character.
	{ by: 'Claude', plant: 'feed "proposal?" becomes "proposal!"', apply: feed( 'proposal?', 'proposal!' ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'feed' && d.after.includes( 'proposal!' ) ) },
	// Round 2, Gemini.
	{ by: 'Gemini', plant: 'Bubbles p (message 2) +30px (y)', apply: element( 'chatlog', L, BUBBLE_P2, ( b ) => ( b[ 1 ] += 30 ) ), fails: elementFails( 'chatlog', BUBBLE_P2 ) },
	{ by: 'Gemini', plant: 'ol.chatlog-messages +300px height', apply: element( 'chatlog', L, BUBBLE_OL, ( b ) => ( b[ 3 ] += 300 ) ), fails: elementFails( 'chatlog', BUBBLE_OL ) },
	{ by: 'Gemini', plant: 'intro p +150px (y) on 1280x800 dark', apply: element( 'chatlog', D, INTRO_P, ( b ) => ( b[ 1 ] += 150 ) ), fails: elementFails( 'chatlog', INTRO_P ) },
	{ by: 'Gemini', plant: 'header a +70px (y) on 1280x800 dark', apply: element( 'chatlog', D, HEADER_A, ( b ) => ( b[ 1 ] += 70 ) ), fails: elementFails( 'chatlog', HEADER_A ) },
	// Round 2: the transcript must render in both builds.
	{ by: 'should-fix', plant: 'Bubbles display empty in both builds (container kept)', apply: emptyDisplay( 'chatlog', L, 'div.chatlog.chatlog--bubbles' ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'status' && /^transcript in div\.chatlog\.chatlog--bubbles/.test( d.target ) ) },
	// Round 1 plants, one per record group.
	{ by: 'round 1', plant: 'a footer link moved 5px sideways (x)', apply: element( 'chatlog', L, FOOTER_A, ( b ) => ( b[ 0 ] += 5 ) ), fails: elementFails( 'chatlog', FOOTER_A ) },
	{ by: 'round 1', plant: 'a Chat Log timestamp 3px wider', apply: element( 'chatlog', L, 'body>2>2>1>0>0>1>0>0>0>0>1>1', ( b ) => ( b[ 2 ] += 3 ) ), fails: elementFails( 'chatlog', 'body>2>2>1>0>0>1>0>0>0>0>1>1' ) },
	{ by: 'round 1', plant: 'one pixel at 0,0 on stream (no approved pixels)', apply: paint( 'stream', L, [ 0, 0, 1, 1 ], [ 255, 0, 255, 255 ] ), fails: pixelsFail( 'stream', L ) },
	{ by: 'round 1', plant: 'one pixel at 0,0 on chatlog 1280x800 light, outside the reviewed change', apply: paint( 'chatlog', L, [ 0, 0, 1, 1 ], [ 255, 0, 255, 255 ] ), fails: pixelsFail( 'chatlog', L ) },
	{ by: 'round 1', plant: 'one pixel at 0,0 on chatlog 1280x800 dark (the reviewed change is the Chat Log only)', apply: paint( 'chatlog', D, [ 0, 0, 1, 1 ], [ 255, 0, 255, 255 ] ), fails: pixelsFail( 'chatlog', D ) },
	{ by: 'round 1', plant: 'Courtney\'s avatar color #f43f5e becomes #f43f5f in the site feed', apply: feed( '#f43f5e', '#f43f5f' ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'feed' ) },
	{ by: 'round 1', plant: 'the new chatlog-block-style <link> duplicated on chatlog', apply: head( 'chatlog', ( h ) => {
		const m = h.match( /<link rel='stylesheet' id='chatlog-block-style-css'[^>]*>/ );
		return m ? h.replace( m[ 0 ], `${ m[ 0 ] }\n${ m[ 0 ] }` ) : h;
	} ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'head' && /chatlog-block-style/.test( d.target ) ) },
	{ by: 'round 1', plant: 'the added quote rule removed from stream', apply: head( 'stream', ( h ) => h.replace( /\.wp-block-quote\.is-style-pfbt-quote\{[^}]*\}/, '' ) ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'ledger' && /is-style-pfbt-quote/.test( d.before ) ) },
	{ by: 'round 1', plant: 'chatlog css 1 byte more in one view', apply: bytes( 'chatlog', L, 'css', 1 ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'bytes' && d.route === 'chatlog' && d.target === 'css' ) },
	{ by: 'round 1', plant: 'one more CSS file on chatlog in one view', apply: bytes( 'chatlog', L, 'cssFiles', 1 ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'bytes' && d.target === 'cssFiles' ) },
	{ by: 'round 1', plant: 'stream inline CSS 1 byte more in one view', apply: bytes( 'stream', L, 'inlineCss', 1 ), fails: ( r ) => failing( r ).some( ( d ) => d.kind === 'bytes' && d.route === 'stream' && d.target === 'inlineCss' ) },
];

const run = () => {
	const r = spawnSync( process.execPath, [ path.join( here, 'baseline.mjs' ), 'diff', 'main', 'candidate', '--routes-file', routesFile, '--ledger', ledgerFile, '--base', opt( 'base' ), '--pr', opt( 'pr' ) ], { encoding: 'utf8', env: { ...process.env, CR_BASELINE_DIR: dir } } );
	const report = JSON.parse( fs.readFileSync( path.join( dir, 'diffs', 'main--candidate', 'report.json' ), 'utf8' ) );
	return { code: r.status, report };
};
const restore = () => {
	for ( const [ f, b ] of touched ) {
		fs.writeFileSync( f, b );
	}
	touched.clear();
};
const manifestLine = ( r ) => ( r.ledger.manifests || [] ).map( ( m ) => `manifest ${ m.records - m.missing }/${ m.records } records used, ${ m.pixelCapturesSeen }/${ m.pixelCaptures } pixel fingerprints checked` ).join( '; ' );

if ( args.includes( '--apply-all' ) ) {
	for ( const p of plants ) {
		p.apply();
	}
	const r = run();
	let missed = 0;
	for ( const p of plants ) {
		const caught = p.fails( r.report );
		missed += caught ? 0 : 1;
		console.log( `${ caught ? 'caught' : 'MISSED' }  ${ p.by }: ${ p.plant }` );
	}
	console.log( `all ${ plants.length } plants applied: diff exit ${ r.code }, ${ failing( r.report ).length } failing records, ${ missed } plants missed` );
	process.exit( r.code === 1 && missed === 0 ? 0 : 1 );
}

let bad = 0;
const control = run();
const controlFailing = failing( control.report ).length;
console.log( `${ control.code === 0 && ! controlFailing ? 'PASS' : 'FAIL' }  control: unplanted captures (exit ${ control.code }, ${ controlFailing } failing; ${ manifestLine( control.report ) })` );
bad += control.code === 0 && ! controlFailing ? 0 : 1;

// Sol: an approved record replayed at a view the reviewed run never had. 640x900 isn't in the
// capture matrix (common.mjs VIEWS), so this replays every manifest record through the key the
// diff approves by, at 640x900 and under a sepia scheme.
{
	const ledger = loadLedger( ledgerFile );
	const rows = ledger.filter( ( r ) => r._manifest );
	const keys = new Set( rows.flatMap( ( r ) => r._manifest.records.map( ( x ) => x.key ) ) );
	let replays = 0;
	let hits = 0;
	for ( const x of rows.flatMap( ( r ) => r._manifest.records ) ) {
		const [ view, scheme, auth ] = x.d.view.split( '/' );
		for ( const v of [ [ '640x900', scheme, auth ], [ view, 'sepia', auth ] ] ) {
			replays++;
			hits += keys.has( recordKey( { ...x.d, view: v[ 0 ], scheme: v[ 1 ], auth: v[ 2 ] } ) ) ? 1 : 0;
		}
	}
	const own = rows.flatMap( ( r ) => r._manifest.records ).every( ( x ) => {
		const [ view, scheme, auth ] = x.d.view.split( '/' );
		return keys.has( recordKey( { ...x.d, view, scheme, auth } ) );
	} );
	const ok = replays > 0 && hits === 0 && own;
	console.log( `${ ok ? 'PASS' : 'FAIL' }  Sol: every manifest record replayed at 640x900 and under a sepia scheme -> ${ hits } of ${ replays } replays approved (control: each record at its own view ${ own ? 'approved' : 'NOT approved' })` );
	bad += ok ? 0 : 1;
}

for ( const p of plants ) {
	try {
		try {
			p.apply();
		} catch ( e ) {
			console.log( `FAIL  ${ p.by }: ${ p.plant } -> not applied: ${ e.message }` );
			bad++;
			continue;
		}
		const r = run();
		const caught = r.code !== 0 && p.fails( r.report );
		console.log( `${ caught ? 'PASS' : 'FAIL' }  ${ p.by }: ${ p.plant } -> exit ${ r.code }, ${ caught ? 'caught' : 'not caught' } (${ failing( r.report ).length } failing)` );
		bad += caught ? 0 : 1;
	} finally {
		restore();
	}
}
const after = run();
console.log( `${ after.code === 0 && ! failing( after.report ).length ? 'PASS' : 'FAIL' }  restored: unplanted captures again (exit ${ after.code }; ${ manifestLine( after.report ) })` );
bad += after.code === 0 && ! failing( after.report ).length ? 0 : 1;
process.exitCode = bad ? 1 : 0;
