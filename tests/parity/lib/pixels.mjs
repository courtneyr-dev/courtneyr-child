// Pixel comparison of two element screenshots. Only unmasked pixels count, the masked share is capped,
// the best integer alignment within ±maxShift device px is used, and one large connected changed region
// fails the pair even when the changed share stays under the bar.
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

export const DEFAULTS = {
	maxDiffPct: 2,
	maxShift: 3,
	maskCapPct: 25,
	// A connected changed region at least this large (CSS px², device px divided by dpr²) fails the pair.
	// 100 is a 10×10 CSS px solid patch; a 20×20 icon or a 2 px outline of one is larger.
	regionMinCssPx2: 100,
	threshold: 0.1,
};

const DIFF = [ 255, 0, 0 ];
const MASKED = [ 255, 0, 255, 255 ];

export const readPng = ( buf ) => PNG.sync.read( buf );
export const writePng = ( png ) => PNG.sync.write( png );

// rects: [{ x, y, width, height }] in device px relative to the screenshot's top-left.
export function maskFor( width, height, rects = [] ) {
	const m = new Uint8Array( width * height );
	for ( const r of rects ) {
		const x0 = Math.max( 0, Math.floor( r.x ) );
		const y0 = Math.max( 0, Math.floor( r.y ) );
		const x1 = Math.min( width, Math.ceil( r.x + r.width ) );
		const y1 = Math.min( height, Math.ceil( r.y + r.height ) );
		for ( let y = y0; y < y1; y++ ) m.fill( 1, y * width + x0, y * width + x1 );
	}
	return m;
}

function crop( png, mask, x0, y0, w, h ) {
	const data = Buffer.alloc( w * h * 4 );
	const m = new Uint8Array( w * h );
	for ( let y = 0; y < h; y++ ) {
		const src = ( ( y + y0 ) * png.width + x0 ) * 4;
		png.data.copy( data, y * w * 4, src, src + w * 4 );
		m.set( mask.subarray( ( y + y0 ) * png.width + x0, ( y + y0 ) * png.width + x0 + w ), y * w );
	}
	return { data, mask: m };
}

// Largest 8-connected component of changed pixels: area in device px and its bounding box.
export function largestRegion( changed, width, height ) {
	const seen = new Uint8Array( width * height );
	const stack = new Int32Array( width * height );
	let best = { area: 0, bbox: null };
	for ( let start = 0; start < changed.length; start++ ) {
		if ( ! changed[ start ] || seen[ start ] ) continue;
		let top = 0;
		let area = 0;
		let x0 = width, y0 = height, x1 = 0, y1 = 0;
		stack[ top++ ] = start;
		seen[ start ] = 1;
		while ( top ) {
			const i = stack[ --top ];
			const x = i % width;
			const y = ( i - x ) / width;
			area++;
			if ( x < x0 ) x0 = x;
			if ( x > x1 ) x1 = x;
			if ( y < y0 ) y0 = y;
			if ( y > y1 ) y1 = y;
			for ( let dy = -1; dy <= 1; dy++ ) {
				for ( let dx = -1; dx <= 1; dx++ ) {
					const nx = x + dx;
					const ny = y + dy;
					if ( nx < 0 || ny < 0 || nx >= width || ny >= height ) continue;
					const j = ny * width + nx;
					if ( changed[ j ] && ! seen[ j ] ) {
						seen[ j ] = 1;
						stack[ top++ ] = j;
					}
				}
			}
		}
		if ( area > best.area ) best = { area, bbox: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } };
	}
	return best;
}

// editor / front: { png, masks: [rects] }. Returns the verdict and the evidence behind it.
export function comparePixels( editor, front, { dpr = 1, ...options } = {} ) {
	const o = { ...DEFAULTS, ...options };
	const a = editor.png;
	const b = front.png;
	const result = { pass: false, reasons: [], failures: [], size: { editor: [ a.width, a.height ], front: [ b.width, b.height ] } };
	const fail = ( kind, text, extra ) => {
		result.reasons.push( text );
		result.failures.push( { kind, ...extra } );
	};
	if ( Math.abs( a.width - b.width ) > o.maxShift || Math.abs( a.height - b.height ) > o.maxShift ) {
		fail( 'size-mismatch', `size-mismatch: editor ${ a.width }×${ a.height }, front ${ b.width }×${ b.height } device px (more than ${ o.maxShift } px apart)`, { editor: `${ a.width }×${ a.height }`, front: `${ b.width }×${ b.height }` } );
		return result;
	}
	const maskA = maskFor( a.width, a.height, editor.masks );
	const maskB = maskFor( b.width, b.height, front.masks );
	let best = null;
	for ( let dy = -o.maxShift; dy <= o.maxShift; dy++ ) {
		for ( let dx = -o.maxShift; dx <= o.maxShift; dx++ ) {
			const ax = Math.max( dx, 0 );
			const ay = Math.max( dy, 0 );
			const bx = Math.max( -dx, 0 );
			const by = Math.max( -dy, 0 );
			const w = Math.min( a.width - ax, b.width - bx );
			const h = Math.min( a.height - ay, b.height - by );
			if ( w <= 0 || h <= 0 ) continue;
			const A = crop( a, maskA, ax, ay, w, h );
			const B = crop( b, maskB, bx, by, w, h );
			let masked = 0;
			for ( let i = 0; i < w * h; i++ ) {
				if ( A.mask[ i ] || B.mask[ i ] ) {
					masked++;
					for ( let c = 0; c < 4; c++ ) {
						A.data[ i * 4 + c ] = MASKED[ c ];
						B.data[ i * 4 + c ] = MASKED[ c ];
					}
				}
			}
			const out = Buffer.alloc( w * h * 4 );
			const changed = pixelmatch( A.data, B.data, out, w, h, { threshold: o.threshold, diffColor: DIFF, aaColor: [ 255, 255, 0 ], diffMask: true } );
			const unmasked = w * h - masked;
			const pct = unmasked ? ( 100 * changed ) / unmasked : 100;
			if ( ! best || pct < best.pct ) best = { dx, dy, ax, ay, bx, by, w, h, pct, changed, masked, unmasked, out };
		}
	}
	// The search may crop up to maxShift px off each edge. Judge the whole shared frame instead: inside
	// the aligned overlap use the aligned comparison, and wherever either image's pixels were shifted out
	// use the unshifted comparison, so a change along an edge can't be cropped away.
	const isDiff = ( out, i ) => out[ i * 4 + 3 ] && out[ i * 4 ] === DIFF[ 0 ] && out[ i * 4 + 1 ] === DIFF[ 1 ] && out[ i * 4 + 2 ] === DIFF[ 2 ];
	const W = Math.min( a.width, b.width );
	const H = Math.min( a.height, b.height );
	const A0 = crop( a, maskA, 0, 0, W, H );
	const B0 = crop( b, maskB, 0, 0, W, H );
	const masked0 = new Uint8Array( W * H );
	for ( let i = 0; i < W * H; i++ ) {
		if ( A0.mask[ i ] || B0.mask[ i ] ) {
			masked0[ i ] = 1;
			for ( let c = 0; c < 4; c++ ) {
				A0.data[ i * 4 + c ] = MASKED[ c ];
				B0.data[ i * 4 + c ] = MASKED[ c ];
			}
		}
	}
	const zeroOut = Buffer.alloc( W * H * 4 );
	pixelmatch( A0.data, B0.data, zeroOut, W, H, { threshold: o.threshold, diffColor: DIFF, aaColor: [ 255, 255, 0 ], diffMask: true } );
	const changedMap = new Uint8Array( W * H );
	let changedCount = 0;
	let maskedCount = 0;
	const inside = ( x, y, ox, oy ) => x >= ox && x < ox + best.w && y >= oy && y < oy + best.h;
	for ( let y = 0; y < H; y++ ) {
		for ( let x = 0; x < W; x++ ) {
			const i = y * W + x;
			if ( masked0[ i ] ) {
				maskedCount++;
				continue;
			}
			let v = inside( x, y, best.ax, best.ay ) ? isDiff( best.out, ( y - best.ay ) * best.w + ( x - best.ax ) ) : isDiff( zeroOut, i );
			if ( ! inside( x, y, best.bx, best.by ) ) v = v || isDiff( zeroOut, i );
			if ( v ) {
				changedMap[ i ] = 1;
				changedCount++;
			}
		}
	}
	const unmasked = W * H - maskedCount;
	const region = largestRegion( changedMap, W, H );
	result.shift = { dx: best.dx, dy: best.dy };
	result.diffPct = +( unmasked ? ( 100 * changedCount ) / unmasked : 100 ).toFixed( 4 );
	result.maskedPct = +( ( 100 * maskedCount ) / ( W * H ) ).toFixed( 4 );
	result.largestRegion = { devicePx: region.area, cssPx2: +( region.area / ( dpr * dpr ) ).toFixed( 2 ), bbox: region.bbox };
	const diffPng = new PNG( { width: W, height: H } );
	for ( let i = 0; i < W * H; i++ ) if ( changedMap[ i ] ) diffPng.data.set( [ ...DIFF, 255 ], i * 4 );
	result.diffPng = diffPng;
	best.unmasked = unmasked;
	if ( result.maskedPct > o.maskCapPct ) fail( 'mask-cap', `mask-cap: ${ result.maskedPct }% of the element is masked (cap ${ o.maskCapPct }%)`, { value: result.maskedPct, editor: `${ result.maskedPct }%`, front: `cap ${ o.maskCapPct }%` } );
	if ( ! best.unmasked ) fail( 'no-unmasked-pixels', 'no-unmasked-pixels', { value: 100, editor: '0 px', front: '' } );
	if ( result.diffPct > o.maxDiffPct ) fail( 'diff', `diff: ${ result.diffPct }% of unmasked pixels differ (bar ${ o.maxDiffPct }%)`, { value: result.diffPct, editor: `${ result.diffPct }%`, front: `bar ${ o.maxDiffPct }%` } );
	if ( result.largestRegion.cssPx2 >= o.regionMinCssPx2 ) {
		fail( 'region', `region: one connected change of ${ result.largestRegion.cssPx2 } CSS px² at ${ JSON.stringify( region.bbox ) } (limit ${ o.regionMinCssPx2 })`, { value: result.largestRegion.cssPx2, editor: `${ result.largestRegion.cssPx2 } CSS px²`, front: `limit ${ o.regionMinCssPx2 }` } );
	}
	result.pass = result.reasons.length === 0;
	return result;
}
