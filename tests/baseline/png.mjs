// Minimal PNG codec for baseline diffs: decodes the 8-bit, non-interlaced RGB and RGBA files
// Chromium writes, and encodes RGBA. No dependency beyond node:zlib.
import zlib from 'node:zlib';

const SIG = Buffer.from( [ 137, 80, 78, 71, 13, 10, 26, 10 ] );

export function decodePng( buf ) {
	if ( ! buf.subarray( 0, 8 ).equals( SIG ) ) {
		throw new Error( 'not a PNG' );
	}
	let off = 8;
	let width = 0;
	let height = 0;
	let channels = 0;
	const idat = [];
	while ( off < buf.length ) {
		const len = buf.readUInt32BE( off );
		const type = buf.toString( 'ascii', off + 4, off + 8 );
		const data = buf.subarray( off + 8, off + 8 + len );
		if ( type === 'IHDR' ) {
			width = data.readUInt32BE( 0 );
			height = data.readUInt32BE( 4 );
			const depth = data[ 8 ];
			const color = data[ 9 ];
			if ( depth !== 8 || data[ 12 ] !== 0 || ! [ 2, 6 ].includes( color ) ) {
				throw new Error( `unsupported PNG: depth ${ depth }, color ${ color }, interlace ${ data[ 12 ] }` );
			}
			channels = color === 6 ? 4 : 3;
		} else if ( type === 'IDAT' ) {
			idat.push( data );
		} else if ( type === 'IEND' ) {
			break;
		}
		off += 12 + len;
	}
	const raw = zlib.inflateSync( Buffer.concat( idat ) );
	const stride = width * channels;
	const out = Buffer.alloc( width * height * 4 );
	let prev = Buffer.alloc( stride );
	for ( let y = 0; y < height; y++ ) {
		const filter = raw[ y * ( stride + 1 ) ];
		const line = Buffer.from( raw.subarray( y * ( stride + 1 ) + 1, ( y + 1 ) * ( stride + 1 ) ) );
		for ( let x = 0; x < stride; x++ ) {
			const a = x >= channels ? line[ x - channels ] : 0;
			const b = prev[ x ];
			const c = x >= channels ? prev[ x - channels ] : 0;
			let v = line[ x ];
			if ( filter === 1 ) {
				v += a;
			} else if ( filter === 2 ) {
				v += b;
			} else if ( filter === 3 ) {
				v += ( a + b ) >> 1;
			} else if ( filter === 4 ) {
				const p = a + b - c;
				const pa = Math.abs( p - a );
				const pb = Math.abs( p - b );
				const pc = Math.abs( p - c );
				v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			}
			line[ x ] = v & 255;
		}
		for ( let x = 0; x < width; x++ ) {
			const o = ( y * width + x ) * 4;
			out[ o ] = line[ x * channels ];
			out[ o + 1 ] = line[ x * channels + 1 ];
			out[ o + 2 ] = line[ x * channels + 2 ];
			out[ o + 3 ] = channels === 4 ? line[ x * channels + 3 ] : 255;
		}
		prev = line;
	}
	return { width, height, data: out };
}

const CRC_TABLE = Array.from( { length: 256 }, ( _, n ) => {
	let c = n;
	for ( let k = 0; k < 8; k++ ) {
		c = c & 1 ? 0xedb88320 ^ ( c >>> 1 ) : c >>> 1;
	}
	return c >>> 0;
} );
function crc32( buf ) {
	let c = 0xffffffff;
	for ( const byte of buf ) {
		c = CRC_TABLE[ ( c ^ byte ) & 255 ] ^ ( c >>> 8 );
	}
	return ( c ^ 0xffffffff ) >>> 0;
}
function chunk( type, data ) {
	const len = Buffer.alloc( 4 );
	len.writeUInt32BE( data.length );
	const body = Buffer.concat( [ Buffer.from( type, 'ascii' ), data ] );
	const crc = Buffer.alloc( 4 );
	crc.writeUInt32BE( crc32( body ) );
	return Buffer.concat( [ len, body, crc ] );
}

export function encodePng( { width, height, data } ) {
	const ihdr = Buffer.alloc( 13 );
	ihdr.writeUInt32BE( width, 0 );
	ihdr.writeUInt32BE( height, 4 );
	ihdr[ 8 ] = 8;
	ihdr[ 9 ] = 6;
	const raw = Buffer.alloc( ( width * 4 + 1 ) * height );
	for ( let y = 0; y < height; y++ ) {
		data.copy( raw, y * ( width * 4 + 1 ) + 1, y * width * 4, ( y + 1 ) * width * 4 );
	}
	return Buffer.concat( [ SIG, chunk( 'IHDR', ihdr ), chunk( 'IDAT', zlib.deflateSync( raw ) ), chunk( 'IEND', Buffer.alloc( 0 ) ) ] );
}
