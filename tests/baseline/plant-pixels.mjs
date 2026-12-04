// Check the pixel gate on a copy of real captures. Preserve the two #422 fingerprint plants when
// the comparison approves those pixels. Otherwise add a visible pixel change to the same view.
// The plant functions are #417's (tests/baseline/plant-rows.mjs at a33026a), aimed at
// long-form-evidence 1280x800 light, logged out.
//
//   node tests/baseline/plant-pixels.mjs <captures dir with main/ and candidate/> --base <main sha> --pr <n>
// Use --partial long-form-evidence only to replay archived captures of the target route.
//
// Each plant edits one candidate PNG, runs `baseline.mjs diff`, and restores the file byte for byte.
// Exits 1 when the control fails, a plant passes, or the restored captures don't pass again.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const dir = path.resolve( args[ 0 ] );
const opt = ( n, fallback ) => ( args.includes( `--${ n }` ) ? args[ args.indexOf( `--${ n }` ) + 1 ] : fallback );
const routesFile = path.resolve( opt( 'routes-file', path.join( here, 'ci', 'routes.json' ) ) );
const ledgerFile = path.resolve( opt( 'ledger', path.join( here, 'intended-changes.json' ) ) );
const { decodePng, encodePng } = await import( path.join( here, 'png.mjs' ) );

const ROUTE = 'long-form-evidence';
const VIEW = '1280x800-light-out';
const at = ( build, ...p ) => path.join( dir, build, ...p );
const touched = new Map();
const touch = ( f ) => {
	if ( ! touched.has( f ) ) {
		touched.set( f, fs.readFileSync( f ) );
	}
	return f;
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
	if ( moved.length !== n ) throw new Error( `found ${ moved.length } changed pixels to move, need ${ n }` );
	let k = 0;
	for ( let x = to[ 0 ]; x < B.width && k < moved.length; x++ ) {
		const o = ( to[ 1 ] * B.width + x ) * 4;
		const c = moved[ k ];
		if ( same( o ) && ( c[ 0 ] !== A.data[ o ] || c[ 1 ] !== A.data[ o + 1 ] || c[ 2 ] !== A.data[ o + 2 ] ) ) {
			B.data.set( c, o );
			k++;
		}
	}
	if ( k !== n ) throw new Error( `found ${ k } destination pixels for ${ n } moved pixels` );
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
			console.log( `      recolored ${ hit.length } changed pixels in the 16x16 patch at ${ x0 },${ y0 }` );
			return;
		}
	}
	throw new Error( `no ${ size }x${ size } patch with ${ least } changed pixels on ${ route } ${ view }` );
};

const addPixels = () => {
	const file = at( 'candidate', ROUTE, `${ VIEW }.png` );
	const png = decodePng( fs.readFileSync( file ) );
	if ( png.width < 516 || png.height < 71 ) throw new Error( 'the screenshot does not contain the 16x16 test area' );
	for ( let y = 55; y < 71; y++ ) {
		for ( let x = 500; x < 516; x++ ) {
			const offset = ( y * png.width + x ) * 4;
			const value = png.data[ offset ] + png.data[ offset + 1 ] + png.data[ offset + 2 ] < 384 ? 255 : 0;
			png.data.fill( value, offset, offset + 3 );
		}
	}
	fs.writeFileSync( touch( file ), encodePng( png ) );
};

const onTarget = ( d ) => d.kind === 'pixels' && d.route === ROUTE && `${ d.view }-${ d.scheme }-${ d.auth }` === VIEW;
const failing = ( report ) => ( report?.diffs || [] ).filter( ( d ) => d.approved === null && ! d.advisory );
const pixelsFail = ( report ) => failing( report ).some( onTarget );
const run = () => {
	const partial = opt( 'partial' );
	const reportFile = path.join( dir, 'diffs', 'main--candidate', 'report.json' );
	fs.rmSync( reportFile, { force: true } );
	const r = spawnSync( process.execPath, [ path.join( here, 'baseline.mjs' ), 'diff', 'main', 'candidate', '--routes-file', routesFile, '--ledger', ledgerFile, '--base', opt( 'base' ), '--pr', opt( 'pr' ), ...( partial ? [ '--partial', partial ] : [] ) ], { encoding: 'utf8', env: { ...process.env, CR_BASELINE_DIR: dir } } );
	if ( ! [ 0, 1 ].includes( r.status ) ) throw new Error( r.error?.message || r.stderr?.trim() || `baseline diff exited ${ r.status }` );
	const report = JSON.parse( fs.readFileSync( reportFile, 'utf8' ) );
	return { code: r.status, report };
};
const restore = () => {
	for ( const [ f, b ] of touched ) {
		fs.writeFileSync( f, b );
	}
	touched.clear();
};

const fingerprintPlants = [
	{ plant: `4 changed pixels moved to (500,55) on ${ ROUTE } ${ VIEW } (count unchanged)`, apply: movePixels( ROUTE, VIEW ) },
	{ plant: `the changed pixels of a 16x16 patch recolored inside the approved change on ${ ROUTE } ${ VIEW } (count unchanged)`, apply: recolorInside( ROUTE, VIEW ) },
];

let bad = 0;
const control = run();
const ok = control.code === 0 && ! failing( control.report ).length;
console.log( `${ ok ? 'PASS' : 'FAIL' }  control: unplanted captures (exit ${ control.code }, ${ failing( control.report ).length } failing)` );
if ( ! ok ) process.exit( 1 );
const hasFingerprint = control.report.diffs.some( ( d ) => onTarget( d ) && d.fingerprint && Number.isInteger( d.manifestRow ) && d.approved !== null );
const plants = hasFingerprint ? fingerprintPlants : [ { plant: `new 16x16 change on ${ ROUTE } ${ VIEW }`, apply: addPixels } ];
console.log( `Pixel control: ${ hasFingerprint ? 'approved fingerprint' : 'new visible change' }` );
for ( const p of plants ) {
	try {
		try {
			p.apply();
		} catch ( e ) {
			console.log( `FAIL  ${ p.plant } -> not applied: ${ e.message }` );
			bad++;
			continue;
		}
		const r = run();
		const caught = r.code !== 0 && pixelsFail( r.report );
		console.log( `${ caught ? 'PASS' : 'FAIL' }  ${ p.plant } -> exit ${ r.code }, ${ caught ? 'caught' : 'not caught' } (${ failing( r.report ).length } failing)` );
		bad += caught ? 0 : 1;
	} finally {
		restore();
	}
}
const after = run();
const okAfter = after.code === 0 && ! failing( after.report ).length;
console.log( `${ okAfter ? 'PASS' : 'FAIL' }  restored: unplanted captures again (exit ${ after.code })` );
bad += okAfter ? 0 : 1;
process.exitCode = bad ? 1 : 0;
