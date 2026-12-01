// Pixel comparison of two element screenshots. Only unmasked pixels count, the masked share is capped,
// the best integer alignment within ±maxShift device px is used, and one large connected changed region
// fails the pair even when the changed share stays under the bar. Sizes more than maxShift apart fail as
// size-mismatch and are still compared: every pixel past the other image's edge counts as changed.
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

// Lines of a's coordinates (rows for axis 'y', columns for 'x') where a and b differ at shift (dx, dy).
function mismatchLines( a, b, dx, dy, axis ) {
	const ax = Math.max( dx, 0 );
	const ay = Math.max( dy, 0 );
	const bx = Math.max( -dx, 0 );
	const by = Math.max( -dy, 0 );
	const w = Math.min( a.width - ax, b.width - bx );
	const h = Math.min( a.height - ay, b.height - by );
	const out = new Set();
	for ( let y = 0; y < h; y++ ) for ( let x = 0; x < w; x++ ) {
		const i = ( ( y + ay ) * a.width + x + ax ) * 4;
		const j = ( ( y + by ) * b.width + x + bx ) * 4;
		if ( Math.abs( a.data[ i ] - b.data[ j ] ) > 24 || Math.abs( a.data[ i + 1 ] - b.data[ j + 1 ] ) > 24 || Math.abs( a.data[ i + 2 ] - b.data[ j + 2 ] ) > 24 ) out.add( axis === 'y' ? y + ay : x + ax );
	}
	return out;
}
// Is line n of png (a row for 'y', a column for 'x') one color, within 8 per channel?
function uniformLine( png, n, axis ) {
	const len = axis === 'y' ? png.width : png.height;
	if ( n < 0 || n >= ( axis === 'y' ? png.height : png.width ) ) return true;
	const lo = [ 255, 255, 255 ];
	const hi = [ 0, 0, 0 ];
	for ( let k = 0; k < len; k++ ) {
		const i = ( axis === 'y' ? n * png.width + k : k * png.width + n ) * 4;
		for ( let c = 0; c < 3; c++ ) {
			lo[ c ] = Math.min( lo[ c ], png.data[ i + c ] );
			hi[ c ] = Math.max( hi[ c ], png.data[ i + c ] );
		}
	}
	return hi.every( ( v, c ) => v - lo[ c ] <= 8 );
}
// Does the shift along `axis` line up anything but uniform lines?
function explains2d( a, b, dx, dy, axis ) {
	const unshifted = mismatchLines( a, b, axis === 'x' ? 0 : dx, axis === 'y' ? 0 : dy, axis );
	const shifted = mismatchLines( a, b, dx, dy, axis );
	const helped = [ ...unshifted ].filter( ( n ) => ! shifted.has( n ) );
	return helped.some( ( n ) => ! uniformLine( a, n, axis ) || ! uniformLine( b, n, axis ) );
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
	// Sizes more than maxShift apart: the content reflowed, so there is no drift to absorb. The images are
	// compared unshifted (a search there only lands on near-ties that flip between runs), and nothing past
	// the shorter image is taken for surroundings.
	const sizeMismatch = Math.abs( a.width - b.width ) > o.maxShift || Math.abs( a.height - b.height ) > o.maxShift;
	const S = sizeMismatch ? 0 : o.maxShift;
	// options.shift: compare at this alignment only (a pinned gap's recorded one), with no search.
	const shifts = o.shift ? [ o.shift ] : Array.from( { length: ( 2 * S + 1 ) ** 2 }, ( _x, i ) => ( { dx: ( i % ( 2 * S + 1 ) ) - S, dy: Math.floor( i / ( 2 * S + 1 ) ) - S } ) );
	if ( sizeMismatch ) {
		fail( 'size-mismatch', `size-mismatch: editor ${ a.width }×${ a.height }, front ${ b.width }×${ b.height } device px (more than ${ o.maxShift } px apart)`, { editor: `${ a.width }×${ a.height }`, front: `${ b.width }×${ b.height }` } );
	}
	const maskA = maskFor( a.width, a.height, editor.masks );
	const maskB = maskFor( b.width, b.height, front.masks );
	let best = null;
	for ( const { dx, dy } of shifts ) {
		{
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
			// Equal shares prefer the smaller shift, so an unrelated change elsewhere can't flip the alignment.
			const better = ! best || pct < best.pct - 1e-9 || ( pct <= best.pct + 1e-9 && Math.abs( dx ) + Math.abs( dy ) < Math.abs( best.dx ) + Math.abs( best.dy ) );
			if ( better ) best = { dx, dy, ax, ay, bx, by, w, h, pct, changed, masked, unmasked, out };
		}
	}
	// A shift has to explain 2D content. Along each same-size axis, the lines (rows for dy, columns for dx) that
	// mismatch unshifted but match shifted are what the shift explains; when every one of them is a
	// uniform line in both images, the shift only slid a uniform edge into place (a 4 px edge over a 2 px
	// one, round 3 M6), so that axis is compared unshifted.
	if ( ! o.shift && best && ( best.dx || best.dy ) ) {
		// Only along an axis where both images are the same size: where they differ by up to maxShift, the
		// shift is the box taking in its surroundings, and the backdrop rule already judges those rows.
		const keepAxis = ( axis, d ) => ! d || ( axis === 'x' ? a.width !== b.width : a.height !== b.height ) || explains2d( a, b, best.dx, best.dy, axis );
		const keep = { dx: keepAxis( 'x', best.dx ) ? best.dx : 0, dy: keepAxis( 'y', best.dy ) ? best.dy : 0 };
		if ( keep.dx !== best.dx || keep.dy !== best.dy ) return comparePixels( editor, front, { dpr, ...options, shift: keep } );
	}
	// The search may crop up to maxShift px off each edge. Judge every pixel of both images instead: each
	// image is compared with the other aligned by the best shift. Where the shift leaves the other with no
	// pixel (the strip it moved out), the pixel is compared with the other's pixel at the same position,
	// unshifted, and never excused by the edge band: a pure drift then shows the same background on both
	// sides, while an edge the shift slid into place (4 px thinned to 1 px) still differs. A strip pixel
	// past the other image's edge entirely counts as changed.
	const isDiff = ( out, i ) => out[ i * 4 + 3 ] && out[ i * 4 ] === DIFF[ 0 ] && out[ i * 4 + 1 ] === DIFF[ 1 ] && out[ i * 4 + 2 ] === DIFF[ 2 ];
	const clamp = ( v, n ) => ( v < 0 ? 0 : v >= n ? n - 1 : v );
	// self (and its mask) against other placed at offset (ox, oy) in self's coordinates. A pixel the shift
	// moved out that is self's backdrop color (the solid color just outside the element) is outside the
	// element: the box took in up to maxShift px of surroundings (Pixel 7's sub-pixel drift). Any other
	// color there is compared, so an added or thinned edge still fails.
	const near = ( d, i, c ) => c && c.length === 3 && Math.abs( d[ i ] - c[ 0 ] ) <= 2 && Math.abs( d[ i + 1 ] - c[ 1 ] ) <= 2 && Math.abs( d[ i + 2 ] - c[ 2 ] ) <= 2;
	const frame = ( self, selfMask, other, otherMask, ox, oy, backdrop ) => {
		const W = self.width;
		const H = self.height;
		const A = Buffer.from( self.data );
		const B = Buffer.alloc( W * H * 4 );
		const masked = new Uint8Array( W * H );
		let authorMasked = 0;
		const strip = new Uint8Array( W * H );
		const beyond = new Uint8Array( W * H );
		const partner = new Int32Array( W * H ).fill( -1 );
		for ( let y = 0; y < H; y++ ) {
			for ( let x = 0; x < W; x++ ) {
				const i = y * W + x;
				const shifted = x + ox >= 0 && y + oy >= 0 && x + ox < other.width && y + oy < other.height;
				const inOther = x < other.width && y < other.height;
				let j;
				if ( shifted ) j = ( y + oy ) * other.width + x + ox;
				else {
					strip[ i ] = 1;
					if ( inOther ) j = y * other.width + x;
					else {
						beyond[ i ] = 1;
						j = clamp( y, other.height ) * other.width + clamp( x, other.width );
					}
				}
				if ( ! beyond[ i ] ) partner[ i ] = j;
				if ( beyond[ i ] ) self.data.copy( B, i * 4, i * 4, i * 4 + 4 );
				else other.data.copy( B, i * 4, j * 4, j * 4 + 4 );
				const outside = ! sizeMismatch && strip[ i ] && near( self.data, i * 4, backdrop );
				const authored = selfMask[ i ] || ( ! beyond[ i ] && otherMask[ j ] );
				if ( authored ) authorMasked++;
				if ( authored || outside ) {
					masked[ i ] = 1;
					for ( let c = 0; c < 4; c++ ) {
						A[ i * 4 + c ] = MASKED[ c ];
						B[ i * 4 + c ] = MASKED[ c ];
					}
				}
			}
		}
		const out = Buffer.alloc( W * H * 4 );
		pixelmatch( A, B, out, W, H, { threshold: o.threshold, diffColor: DIFF, aaColor: [ 255, 255, 0 ], diffMask: true } );
		const changed = new Uint8Array( W * H );
		let count = 0;
		let maskedCount = 0;
		// Sub-pixel phase: the element's box lands at a fractional position, so only its outermost device row or
		// column is partly covered. A flagged pixel on that line counts only when no pixel of the aligned other
		// image within 1 px has a close color. A wider band let a uniform edge thinned by up to 3 px pass
		// (round 3 M6).
		const R = 1;
		const matchedNearby = ( x, y ) => {
			const i = ( y * W + x ) * 4;
			for ( let dy = -R; dy <= R; dy++ ) {
				for ( let dx = -R; dx <= R; dx++ ) {
					const nx = x + dx;
					const ny = y + dy;
					if ( nx < 0 || ny < 0 || nx >= W || ny >= H ) continue;
					const j = ( ny * W + nx ) * 4;
					if ( Math.abs( A[ i ] - B[ j ] ) <= 24 && Math.abs( A[ i + 1 ] - B[ j + 1 ] ) <= 24 && Math.abs( A[ i + 2 ] - B[ j + 2 ] ) <= 24 ) return true;
				}
			}
			return false;
		};
		for ( let i = 0; i < W * H; i++ ) {
			if ( masked[ i ] ) maskedCount++;
			else if ( beyond[ i ] || isDiff( out, i ) ) {
				const x = i % W;
				const y = ( i - x ) / W;
				const band = x === 0 || y === 0 || x === W - 1 || y === H - 1;
				if ( ! strip[ i ] && band && matchedNearby( x, y ) ) continue;
				changed[ i ] = 1;
				count++;
			}
		}
		return { W, H, changed, masked, partner, count, maskedCount, authorMasked, unmasked: W * H - maskedCount };
	};
	// Editor pixel (x, y) pairs with front pixel (x - ax + bx, y - ay + by), and the reverse.
	const fa = frame( a, maskA, b, maskB, best.bx - best.ax, best.by - best.ay, editor.backdrop );
	const fb = frame( b, maskB, a, maskA, best.ax - best.bx, best.ay - best.by, front.backdrop );
	const ra = largestRegion( fa.changed, fa.W, fa.H );
	const rb = largestRegion( fb.changed, fb.W, fb.H );
	const pa = fa.unmasked ? ( 100 * fa.count ) / fa.unmasked : 100;
	const pb = fb.unmasked ? ( 100 * fb.count ) / fb.unmasked : 100;
	const worse = pa >= pb ? fa : fb;
	const region = ra.area >= rb.area ? ra : rb;
	const unmasked = Math.min( fa.unmasked, fb.unmasked );
	result.shift = { dx: best.dx, dy: best.dy };
	result.diffPct = +Math.max( pa, pb ).toFixed( 4 );
	// The cap is on what the subject asked to mask; a backdrop strip set aside as surroundings doesn't count.
	result.maskedPct = +( 100 * Math.max( fa.authorMasked / ( fa.W * fa.H ), fb.authorMasked / ( fb.W * fb.H ) ) ).toFixed( 4 );
	result.largestRegion = { devicePx: region.area, cssPx2: +( region.area / ( dpr * dpr ) ).toFixed( 2 ), bbox: region.bbox };
	const diffPng = new PNG( { width: worse.W, height: worse.H } );
	for ( let i = 0; i < worse.W * worse.H; i++ ) if ( worse.changed[ i ] ) diffPng.data.set( [ ...DIFF, 255 ], i * 4 );
	result.diffPng = diffPng;
	// What a pinned gap (pins.mjs) records and checks: the alignment and, per side, which pixels changed
	// and which pixel of the other image each one was compared with.
	result.evidence = { shift: result.shift, size: { editor: `${ a.width }×${ a.height }`, front: `${ b.width }×${ b.height }` }, editor: fa, front: fb, editorPng: a, frontPng: b };
	best.unmasked = unmasked;
	if ( result.maskedPct > o.maskCapPct ) fail( 'mask-cap', `mask-cap: ${ result.maskedPct }% of the element is masked (cap ${ o.maskCapPct }%)`, { value: result.maskedPct, editor: `${ result.maskedPct }%`, front: `cap ${ o.maskCapPct }%` } );
	if ( ! best.unmasked ) fail( 'no-unmasked-pixels', 'no-unmasked-pixels', { value: 100, editor: '0 px', front: '' } );
	if ( result.diffPct > o.maxDiffPct ) fail( 'diff', `diff: ${ result.diffPct }% of unmasked pixels differ (bar ${ o.maxDiffPct }%)`, { value: result.diffPct, editor: `${ result.diffPct }%`, front: `bar ${ o.maxDiffPct }%` } );
	if ( result.largestRegion.cssPx2 >= o.regionMinCssPx2 ) {
		fail( 'region', `region: one connected change of ${ result.largestRegion.cssPx2 } CSS px² at ${ JSON.stringify( region.bbox ) } (limit ${ o.regionMinCssPx2 })`, { value: result.largestRegion.cssPx2, editor: `${ result.largestRegion.cssPx2 } CSS px²`, front: `limit ${ o.regionMinCssPx2 }`, bbox: region.bbox, areaCssPx2: +( Math.max( a.width * a.height, b.width * b.height ) / ( dpr * dpr ) ).toFixed( 2 ) } );
	}
	result.pass = result.reasons.length === 0;
	return result;
}
