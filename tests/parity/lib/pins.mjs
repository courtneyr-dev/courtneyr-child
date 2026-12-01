// Pinned pixel gaps. A ceiling that stores only an area or a share can't tell a known gap from new paint
// in the same place: a red strip of 348 CSS px² passed under a 416.65 CSS px² region ceiling. A pinned gap
// records what the known difference is instead: the alignment, both sizes, and for each side every pixel
// that took part in it (a pixel that changed, or the pixel of this side a changed pixel of the other side
// was compared with), with its color and a per-pixel tolerance taken from the attempts it was recorded
// from, and never under COLOR_FLOOR. A pinned pixel whose color leaves its range fails. Pixels outside the pinned set are judged by the
// ordinary rules, exactly as on a pair with no gap.
//
// On disk: <dir>/editor.png and <dir>/front.png, the size of that side's capture. Alpha 0 is not pinned;
// otherwise RGB is the recorded color and 255 - alpha is the tolerance per channel.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { DEFAULTS, largestRegion } from './pixels.mjs';

// The least tolerance a pinned pixel gets, per channel out of 255. Antialiasing along a rotated edge moved
// up to 18 between runs that the record's two attempts agreed on (cr-tape, run 46585609218); a repaint
// such as the planted red strip moves about 127.
export const COLOR_FLOOR = 20;

const geometry = ( ev ) => ( { shift: { dx: ev.shift.dx, dy: ev.shift.dy }, size: { editor: ev.size.editor, front: ev.size.front } } );
const sameGeometry = ( a, b ) => JSON.stringify( geometry( a ) ) === JSON.stringify( b );

// The pixels of each side that took part in the difference, as 0/1 arrays in that side's coordinates.
function involved( ev ) {
	const e = ev.editor;
	const f = ev.front;
	const pe = new Uint8Array( e.W * e.H );
	const pf = new Uint8Array( f.W * f.H );
	for ( let i = 0; i < e.W * e.H; i++ ) if ( e.changed[ i ] ) {
		pe[ i ] = 1;
		if ( e.partner[ i ] >= 0 ) pf[ e.partner[ i ] ] = 1;
	}
	for ( let i = 0; i < f.W * f.H; i++ ) if ( f.changed[ i ] ) {
		pf[ i ] = 1;
		if ( f.partner[ i ] >= 0 ) pe[ f.partner[ i ] ] = 1;
	}
	return { editor: pe, front: pf };
}

// evidences: comparePixels().evidence from each attempt of one pair. Returns { ok, reason } or
// { ok, view, editor: PNG, front: PNG } with the union of the attempts' pixels and their color spread.
export function pin( evidences ) {
	const g = geometry( evidences[ 0 ] );
	for ( const ev of evidences.slice( 1 ) ) {
		if ( ! sameGeometry( ev, g ) ) return { ok: false, reason: `attempts disagree on alignment or size: ${ JSON.stringify( g ) } vs ${ JSON.stringify( geometry( ev ) ) }` };
	}
	const sets = evidences.map( involved );
	const out = { ok: true, view: { ...g, pinned: {} } };
	for ( const side of [ 'editor', 'front' ] ) {
		const base = evidences[ 0 ][ `${ side }Png` ];
		const png = new PNG( { width: base.width, height: base.height } );
		let n = 0;
		for ( let i = 0; i < base.width * base.height; i++ ) {
			if ( ! sets.some( ( s ) => s[ side ][ i ] ) ) continue;
			let spread = 0;
			for ( const ev of evidences.slice( 1 ) ) {
				const d = ev[ `${ side }Png` ].data;
				for ( let c = 0; c < 3; c++ ) spread = Math.max( spread, Math.abs( d[ i * 4 + c ] - base.data[ i * 4 + c ] ) );
			}
			const tol = Math.min( 254, Math.max( spread, COLOR_FLOOR ) );
			png.data[ i * 4 ] = base.data[ i * 4 ];
			png.data[ i * 4 + 1 ] = base.data[ i * 4 + 1 ];
			png.data[ i * 4 + 2 ] = base.data[ i * 4 + 2 ];
			png.data[ i * 4 + 3 ] = 255 - tol;
			n++;
		}
		out[ side ] = png;
		out.view.pinned[ side ] = n;
	}
	return out;
}

export function writePins( dir, pinned ) {
	fs.mkdirSync( dir, { recursive: true } );
	fs.writeFileSync( path.join( dir, 'editor.png' ), PNG.sync.write( pinned.editor ) );
	fs.writeFileSync( path.join( dir, 'front.png' ), PNG.sync.write( pinned.front ) );
}

export function readPins( dir ) {
	return { editor: PNG.sync.read( fs.readFileSync( path.join( dir, 'editor.png' ) ) ), front: PNG.sync.read( fs.readFileSync( path.join( dir, 'front.png' ) ) ) };
}

// Does this capture show the recorded difference and nothing else? view: the gap entry's view record;
// pins: readPins(); ev: comparePixels().evidence of this capture. Returns { ok, reasons }.
export function checkPins( view, pins, ev, { dpr = 1, ...options } = {} ) {
	const o = { ...DEFAULTS, ...options };
	const reasons = [];
	if ( ! sameGeometry( ev, { shift: view.shift, size: view.size } ) ) {
		reasons.push( `alignment or size moved: recorded ${ JSON.stringify( { shift: view.shift, size: view.size } ) }, now ${ JSON.stringify( geometry( ev ) ) }` );
		return { ok: false, reasons };
	}
	const out = {};
	for ( const side of [ 'editor', 'front' ] ) {
		const rec = pins[ side ];
		const cur = ev[ `${ side }Png` ];
		const f = ev[ side ];
		let left = 0;
		let first = null;
		const outside = new Uint8Array( f.W * f.H );
		let outsideCount = 0;
		let outsideUnmasked = 0;
		for ( let i = 0; i < f.W * f.H; i++ ) {
			const a = rec.data[ i * 4 + 3 ];
			if ( a ) {
				const tol = Math.max( 255 - a, COLOR_FLOOR );
				for ( let c = 0; c < 3; c++ ) {
					if ( Math.abs( cur.data[ i * 4 + c ] - rec.data[ i * 4 + c ] ) > tol ) {
						left++;
						first ||= { x: i % f.W, y: Math.floor( i / f.W ), was: [ ...rec.data.subarray( i * 4, i * 4 + 3 ) ], now: [ ...cur.data.subarray( i * 4, i * 4 + 3 ) ] };
						break;
					}
				}
				continue;
			}
			if ( f.masked[ i ] ) continue;
			outsideUnmasked++;
			if ( f.changed[ i ] ) {
				outside[ i ] = 1;
				outsideCount++;
			}
		}
		if ( left ) reasons.push( `${ side }: ${ left } pinned px left their recorded color, first at ${ first.x },${ first.y } (${ first.was.join( ',' ) } → ${ first.now.join( ',' ) })` );
		const region = largestRegion( outside, f.W, f.H );
		out[ side ] = { pct: outsideUnmasked ? ( 100 * outsideCount ) / outsideUnmasked : 0, cssPx2: region.area / ( dpr * dpr ), bbox: region.bbox };
	}
	const pct = +Math.max( out.editor.pct, out.front.pct ).toFixed( 4 );
	const reg = out.editor.cssPx2 >= out.front.cssPx2 ? out.editor : out.front;
	if ( pct > o.maxDiffPct ) reasons.push( `outside the pinned pixels ${ pct }% differ (bar ${ o.maxDiffPct }%)` );
	if ( reg.cssPx2 >= o.regionMinCssPx2 ) reasons.push( `outside the pinned pixels one connected change of ${ +reg.cssPx2.toFixed( 2 ) } CSS px² at ${ JSON.stringify( reg.bbox ) } (limit ${ o.regionMinCssPx2 })` );
	return { ok: ! reasons.length, reasons, outside: { diffPct: pct, cssPx2: +reg.cssPx2.toFixed( 2 ) } };
}
