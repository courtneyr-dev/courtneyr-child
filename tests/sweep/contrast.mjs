// Color math shared by the sweep (Node side) and the token lint. WCAG 2.2 relative
// luminance and contrast ratio: https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
export function parseHex( hex ) {
	const h = hex.replace( '#', '' );
	const full = h.length === 3 || h.length === 4 ? [ ...h ].map( ( c ) => c + c ).join( '' ) : h;
	const n = ( i ) => parseInt( full.slice( i, i + 2 ), 16 );
	return [ n( 0 ), n( 2 ), n( 4 ), full.length === 8 ? n( 6 ) / 255 : 1 ];
}

// rgb(), rgba(), color(srgb ...) and #hex, as Chromium serializes computed colors.
export function parseColor( value ) {
	if ( ! value ) {
		return null;
	}
	const v = value.trim().toLowerCase();
	if ( v === 'transparent' ) {
		return [ 0, 0, 0, 0 ];
	}
	if ( v.startsWith( '#' ) ) {
		return parseHex( v );
	}
	let m = v.match( /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/ );
	if ( m ) {
		const a = m[ 4 ] === undefined ? 1 : m[ 4 ].endsWith( '%' ) ? parseFloat( m[ 4 ] ) / 100 : parseFloat( m[ 4 ] );
		return [ +m[ 1 ], +m[ 2 ], +m[ 3 ], a ];
	}
	m = v.match( /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+%?))?\s*\)$/ );
	if ( m ) {
		const a = m[ 4 ] === undefined ? 1 : m[ 4 ].endsWith( '%' ) ? parseFloat( m[ 4 ] ) / 100 : parseFloat( m[ 4 ] );
		return [ +m[ 1 ] * 255, +m[ 2 ] * 255, +m[ 3 ] * 255, a ];
	}
	return null;
}

export function composite( top, bottom ) {
	const a = top[ 3 ] + bottom[ 3 ] * ( 1 - top[ 3 ] );
	if ( a === 0 ) {
		return [ 0, 0, 0, 0 ];
	}
	const ch = ( i ) => ( top[ i ] * top[ 3 ] + bottom[ i ] * bottom[ 3 ] * ( 1 - top[ 3 ] ) ) / a;
	return [ ch( 0 ), ch( 1 ), ch( 2 ), a ];
}

export function luminance( [ r, g, b ] ) {
	const lin = ( c ) => {
		const s = c / 255;
		return s <= 0.04045 ? s / 12.92 : ( ( s + 0.055 ) / 1.055 ) ** 2.4;
	};
	return 0.2126 * lin( r ) + 0.7152 * lin( g ) + 0.0722 * lin( b );
}

export function ratio( fg, bg ) {
	const solidFg = fg[ 3 ] < 1 ? composite( fg, bg ) : fg;
	const [ hi, lo ] = [ luminance( solidFg ), luminance( bg ) ].sort( ( x, y ) => y - x );
	return ( hi + 0.05 ) / ( lo + 0.05 );
}

export const round2 = ( n ) => Math.floor( n * 100 ) / 100;

export function hex( [ r, g, b ] ) {
	return '#' + [ r, g, b ].map( ( c ) => Math.round( c ).toString( 16 ).padStart( 2, '0' ) ).join( '' );
}
