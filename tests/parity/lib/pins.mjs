// Pinned pixel gaps. A ceiling that stores only an area or a share can't tell a known gap from new paint
// in the same place: a red strip of 348 CSS px² passed under a 416.65 CSS px² region ceiling. A pinned gap
// records what the known difference is instead: the alignment, both sizes, and for each side every pixel
// that took part in it (a pixel that changed, or the pixel of this side a changed pixel of the other side
// was compared with), with its color and a per-pixel tolerance taken from the attempts it was recorded
// from, never under COLOR_FLOOR and never over COLOR_CAP. A pinned pixel whose color leaves its range fails.
//
// The per-pixel range only absorbs antialiasing jitter, which moves pixels both ways. It can't see a recolor:
// #767676 text turned #8a8a8a moves every pixel by 20, inside a floor of 20 (round 3). So two more checks run
// on the pixels that were stable when recorded (tolerance at the floor): the mean signed shift per channel,
// over a side and over each connected pinned component, may not pass MEAN_SHIFT; and a solid pixel (one
// whose 8 neighbours were all pinned within FLAT of it when recorded) may not move more than FLAT at all.
//
// New pixels are judged per connected component of the whole current difference, pinned pixels included,
// so a change that touches the known gap on both sides is one region, not two small ones.
//
// Recording needs MIN_ATTEMPTS attempts that agree on the gap's footprint (each attempt's pixel set covered
// at FOOTPRINT_OVERLAP by every other's, dilated by 1 px). Attempts that flicker between different patterns
// are refused, not merged into one wider gap.
//
// On disk: <dir>/editor.png and <dir>/front.png, the size of that side's capture. Alpha 0 is not pinned;
// otherwise RGB is the recorded color and 255 - alpha is the tolerance per channel.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { DEFAULTS } from './pixels.mjs';

// The least tolerance a pinned pixel gets, per channel out of 255. Antialiasing along a rotated edge moved
// up to 18 between runs that the record's two attempts agreed on (cr-tape, run 46585609218); a repaint
// such as the planted red strip moves about 127.
export const COLOR_FLOOR = 20;
export const COLOR_CAP = 40;
export const MEAN_SHIFT = 4;
export const FLAT = 2;
export const MIN_ATTEMPTS = 3;
export const FOOTPRINT_OVERLAP = 0.9;
const MIN_COMPONENT = 16;
const tolOf = ( alpha ) => Math.min( COLOR_CAP, Math.max( 255 - alpha, COLOR_FLOOR ) );

// 0/1 array dilated by one pixel (8-neighbourhood).
function dilate( m, W, H ) {
	const out = new Uint8Array( W * H );
	for ( let y = 0; y < H; y++ ) for ( let x = 0; x < W; x++ ) {
		if ( ! m[ y * W + x ] ) continue;
		for ( let dy = -1; dy <= 1; dy++ ) for ( let dx = -1; dx <= 1; dx++ ) {
			const nx = x + dx;
			const ny = y + dy;
			if ( nx >= 0 && ny >= 0 && nx < W && ny < H ) out[ ny * W + nx ] = 1;
		}
	}
	return out;
}

// Each 8-connected component of `member` as a list of indices.
function components( member, W, H ) {
	const seen = new Uint8Array( W * H );
	const out = [];
	const stack = [];
	for ( let s = 0; s < W * H; s++ ) {
		if ( ! member[ s ] || seen[ s ] ) continue;
		const comp = [];
		stack.push( s );
		seen[ s ] = 1;
		while ( stack.length ) {
			const i = stack.pop();
			comp.push( i );
			const x = i % W;
			const y = ( i - x ) / W;
			for ( let dy = -1; dy <= 1; dy++ ) for ( let dx = -1; dx <= 1; dx++ ) {
				const nx = x + dx;
				const ny = y + dy;
				if ( nx < 0 || ny < 0 || nx >= W || ny >= H ) continue;
				const j = ny * W + nx;
				if ( member[ j ] && ! seen[ j ] ) {
					seen[ j ] = 1;
					stack.push( j );
				}
			}
		}
		out.push( comp );
	}
	return out;
}
const bboxOf = ( comp, W ) => {
	let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
	for ( const i of comp ) {
		const x = i % W;
		const y = ( i - x ) / W;
		x0 = Math.min( x0, x ); y0 = Math.min( y0, y ); x1 = Math.max( x1, x ); y1 = Math.max( y1, y );
	}
	return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
};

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
	if ( evidences.length < MIN_ATTEMPTS ) return { ok: false, reason: `a gap needs ${ MIN_ATTEMPTS } attempts, got ${ evidences.length }` };
	const g = geometry( evidences[ 0 ] );
	for ( const ev of evidences.slice( 1 ) ) {
		if ( ! sameGeometry( ev, g ) ) return { ok: false, reason: `attempts disagree on alignment or size: ${ JSON.stringify( g ) } vs ${ JSON.stringify( geometry( ev ) ) }` };
	}
	const sets = evidences.map( involved );
	for ( const side of [ 'editor', 'front' ] ) {
		const W = evidences[ 0 ][ side ].W;
		const H = evidences[ 0 ][ side ].H;
		const grown = sets.map( ( s ) => dilate( s[ side ], W, H ) );
		for ( let a = 0; a < sets.length; a++ ) for ( let b = 0; b < sets.length; b++ ) {
			if ( a === b ) continue;
			let n = 0;
			let hit = 0;
			for ( let i = 0; i < W * H; i++ ) if ( sets[ a ][ side ][ i ] ) {
				n++;
				if ( grown[ b ][ i ] ) hit++;
			}
			if ( n && hit / n < FOOTPRINT_OVERLAP ) return { ok: false, reason: `attempts disagree on the gap's footprint (${ side }): ${ ( 100 * hit / n ).toFixed( 1 ) }% of attempt ${ a + 1 }'s pixels lie within 1 px of attempt ${ b + 1 }'s (need ${ 100 * FOOTPRINT_OVERLAP }%)` };
		}
	}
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
			const tol = Math.min( COLOR_CAP, Math.max( spread, COLOR_FLOOR ) );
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
// pins: readPins(); ev: comparePixels().evidence of this capture. Returns { ok, reasons, findings, outside }:
// one finding per reason, with the side, kind and where, so a waiver can name exactly what it accepts.
export function checkPins( view, pins, ev, { dpr = 1, ...options } = {} ) {
	const o = { ...DEFAULTS, ...options };
	const reasons = [];
	const findings = [];
	if ( ! sameGeometry( ev, { shift: view.shift, size: view.size } ) ) {
		reasons.push( `alignment or size moved: recorded ${ JSON.stringify( { shift: view.shift, size: view.size } ) }, now ${ JSON.stringify( geometry( ev ) ) }` );
		findings.push( { kind: 'geometry' } );
		return { ok: false, reasons, findings };
	}
	const out = {};
	for ( const side of [ 'editor', 'front' ] ) {
		const rec = pins[ side ];
		const cur = ev[ `${ side }Png` ];
		const f = ev[ side ];
		const N = f.W * f.H;
		const pinned = new Uint8Array( N );
		const stable = new Uint8Array( N );
		let left = 0;
		let first = null;
		for ( let i = 0; i < N; i++ ) {
			const a = rec.data[ i * 4 + 3 ];
			if ( ! a ) continue;
			pinned[ i ] = 1;
			const tol = tolOf( a );
			if ( 255 - a <= COLOR_FLOOR ) stable[ i ] = 1;
			for ( let c = 0; c < 3; c++ ) {
				if ( Math.abs( cur.data[ i * 4 + c ] - rec.data[ i * 4 + c ] ) > tol ) {
					left++;
					first ||= { x: i % f.W, y: Math.floor( i / f.W ), was: [ ...rec.data.subarray( i * 4, i * 4 + 3 ) ], now: [ ...cur.data.subarray( i * 4, i * 4 + 3 ) ] };
					break;
				}
			}
		}
		if ( left ) {
			reasons.push( `${ side }: ${ left } pinned px left their recorded color, first at ${ first.x },${ first.y } (${ first.was.join( ',' ) } → ${ first.now.join( ',' ) })` );
			findings.push( { kind: 'left', side, n: left } );
		}
		// A recolor: the stable pinned pixels moving the same way, over the side and over each component.
		// Every group that moved is reported, not only the first, so one recolor can't hide another.
		const meanShift = ( idx ) => {
			const sum = [ 0, 0, 0 ];
			let n = 0;
			for ( const i of idx ) {
				if ( ! stable[ i ] ) continue;
				n++;
				for ( let c = 0; c < 3; c++ ) sum[ c ] += cur.data[ i * 4 + c ] - rec.data[ i * 4 + c ];
			}
			return { n, mean: sum.map( ( v ) => ( n ? v / n : 0 ) ) };
		};
		const all = [];
		for ( let i = 0; i < N; i++ ) if ( pinned[ i ] ) all.push( i );
		const groups = [ { idx: all, bbox: null }, ...components( pinned, f.W, f.H ).filter( ( c ) => c.length >= MIN_COMPONENT ).map( ( c ) => ( { idx: c, bbox: bboxOf( c, f.W ) } ) ) ];
		for ( const g of groups ) {
			const { n, mean } = meanShift( g.idx );
			if ( n >= MIN_COMPONENT && mean.some( ( m ) => Math.abs( m ) > MEAN_SHIFT ) ) {
				reasons.push( `${ side }: ${ g.bbox ? `the pinned component at ${ JSON.stringify( g.bbox ) }` : 'all pinned px' } moved by a mean of ${ mean.map( ( m ) => m.toFixed( 1 ) ).join( ',' ) } per channel (limit ${ MEAN_SHIFT }): a recolor, not jitter` );
				findings.push( { kind: 'recolor', side, bbox: g.bbox, mean: mean.map( ( m ) => +m.toFixed( 1 ) ) } );
			}
		}
		// A solid fill: a stable pixel whose recorded neighbours are all pinned and flat may not move at all.
		let solidMoved = 0;
		let solidFirst = null;
		for ( let i = 0; i < N; i++ ) {
			if ( ! stable[ i ] ) continue;
			const x = i % f.W;
			const y = ( i - x ) / f.W;
			if ( x === 0 || y === 0 || x === f.W - 1 || y === f.H - 1 ) continue;
			let flat = true;
			for ( let dy = -1; dy <= 1 && flat; dy++ ) for ( let dx = -1; dx <= 1 && flat; dx++ ) {
				const j = i + dy * f.W + dx;
				if ( ! pinned[ j ] ) flat = false;
				else for ( let c = 0; c < 3; c++ ) if ( Math.abs( rec.data[ j * 4 + c ] - rec.data[ i * 4 + c ] ) > FLAT ) flat = false;
			}
			if ( ! flat ) continue;
			for ( let c = 0; c < 3; c++ ) if ( Math.abs( cur.data[ i * 4 + c ] - rec.data[ i * 4 + c ] ) > FLAT ) {
				solidMoved++;
				solidFirst ||= { x, y, was: [ ...rec.data.subarray( i * 4, i * 4 + 3 ) ], now: [ ...cur.data.subarray( i * 4, i * 4 + 3 ) ] };
				break;
			}
		}
		if ( solidMoved ) {
			reasons.push( `${ side }: ${ solidMoved } solid pinned px changed color, first at ${ solidFirst.x },${ solidFirst.y } (${ solidFirst.was.join( ',' ) } → ${ solidFirst.now.join( ',' ) }; limit ${ FLAT })` );
			findings.push( { kind: 'solid', side, n: solidMoved } );
		}
		// New pixels, per connected component of the whole current difference.
		let fresh = 0;
		let freshUnmasked = 0;
		for ( let i = 0; i < N; i++ ) {
			if ( pinned[ i ] || f.masked[ i ] ) continue;
			freshUnmasked++;
			if ( f.changed[ i ] ) fresh++;
		}
		const whole = new Uint8Array( N );
		for ( let i = 0; i < N; i++ ) if ( f.changed[ i ] || ( pinned[ i ] && f.changed[ i ] ) ) whole[ i ] = 1;
		let worst = { n: 0, bbox: null };
		for ( const comp of components( whole, f.W, f.H ) ) {
			let n = 0;
			for ( const i of comp ) if ( ! pinned[ i ] ) n++;
			if ( n > worst.n ) worst = { n, bbox: bboxOf( comp, f.W ) };
		}
		out[ side ] = { pct: freshUnmasked ? ( 100 * fresh ) / freshUnmasked : 0, cssPx2: worst.n / ( dpr * dpr ), bbox: worst.bbox };
	}
	const pct = +Math.max( out.editor.pct, out.front.pct ).toFixed( 4 );
	const reg = out.editor.cssPx2 >= out.front.cssPx2 ? out.editor : out.front;
	if ( pct > o.maxDiffPct ) {
		reasons.push( `outside the pinned pixels ${ pct }% differ (bar ${ o.maxDiffPct }%)` );
		findings.push( { kind: 'outside-diff', pct } );
	}
	if ( reg.cssPx2 >= o.regionMinCssPx2 ) {
		reasons.push( `new pixels in one connected change (pinned pixels included) cover ${ +reg.cssPx2.toFixed( 2 ) } CSS px² at ${ JSON.stringify( reg.bbox ) } (limit ${ o.regionMinCssPx2 })` );
		findings.push( { kind: 'outside-region', cssPx2: +reg.cssPx2.toFixed( 2 ), bbox: reg.bbox } );
	}
	return { ok: ! reasons.length, reasons, findings, outside: { diffPct: pct, cssPx2: +reg.cssPx2.toFixed( 2 ) } };
}
