// Sol's two pixel plants (#422 round 1) against #422's approved evidence-route pixel change, on a copy
// of real captures: each must fail the gate, and the unplanted captures must pass before and after.
// The plant functions are #417's (tests/baseline/plant-rows.mjs at a33026a), aimed at
// long-form-evidence 1280x800 light, logged out.
//
//   node tests/baseline/plant-pixels.mjs <captures dir with main/ and candidate/> --base <main sha> --pr <n>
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
			console.log( `      recolored ${ hit.length } changed pixels in the 16x16 patch at ${ x0 },${ y0 }` );
			return;
		}
	}
	throw new Error( `no ${ size }x${ size } patch with ${ least } changed pixels on ${ route } ${ view }` );
};

const failing = ( report ) => ( report?.diffs || [] ).filter( ( d ) => d.approved === null && ! d.advisory );
const pixelsFail = ( report ) => failing( report ).some( ( d ) => d.kind === 'pixels' && d.route === ROUTE && `${ d.view }-${ d.scheme }-${ d.auth }` === VIEW );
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

const plants = [
	{ plant: `4 changed pixels moved to (500,55) on ${ ROUTE } ${ VIEW } (count unchanged)`, apply: movePixels( ROUTE, VIEW ) },
	{ plant: `the changed pixels of a 16x16 patch recolored inside the approved change on ${ ROUTE } ${ VIEW } (count unchanged)`, apply: recolorInside( ROUTE, VIEW ) },
];

let bad = 0;
const control = run();
const ok = control.code === 0 && ! failing( control.report ).length;
console.log( `${ ok ? 'PASS' : 'FAIL' }  control: unplanted captures (exit ${ control.code }, ${ failing( control.report ).length } failing)` );
bad += ok ? 0 : 1;
for ( const p of plants ) {
	try {
		try {
			p.apply();
		} catch ( e ) {
			console.log( `FAIL  Sol #422: ${ p.plant } -> not applied: ${ e.message }` );
			bad++;
			continue;
		}
		const r = run();
		const caught = r.code !== 0 && pixelsFail( r.report );
		console.log( `${ caught ? 'PASS' : 'FAIL' }  Sol #422: ${ p.plant } -> exit ${ r.code }, ${ caught ? 'caught' : 'not caught' } (${ failing( r.report ).length } failing)` );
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
