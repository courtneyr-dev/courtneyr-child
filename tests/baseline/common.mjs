// Shared by capture.mjs and diff.mjs: the capture inventory, storage layout, the only text
// normalization the tool applies (nonces and two known generated-ID patterns), an ordered line diff
// and the build fingerprint.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = path.dirname( fileURLToPath( import.meta.url ) );
export const repoRoot = path.resolve( here, '..', '..' );

// Bump when what a capture records changes; diff refuses to compare different formats. 5: fonts
// paint as loaded (optional becomes block), the pointer is parked, every face loads before status.
// 6: deterministic raster flags, hover states, declared font faces, focus by node identity.
// 7: a DOM path beside every element, text run and forced-colors run, so the diff pairs records
// by node instead of by text. 8: the same for every hover line (the target's path and the node's).
export const FORMAT = 8;
export const VIEWS = { '1280x800': [ 1280, 800 ], '412x839': [ 412, 839 ], '320x800': [ 320, 800 ] };
export const SCHEMES = [ 'light', 'dark', 'system-dark' ];
export const AUTHS = [ 'out', 'in' ];
// Free-disk floor for captures: 8 GiB, or CR_BASELINE_MIN_FREE_GIB (at least 1) when the host
// runs one heavy job at a time.
const FLOOR_GIB = Math.max( 1, Number( process.env.CR_BASELINE_MIN_FREE_GIB ) || 8 );
export const MIN_FREE_BYTES = FLOOR_GIB * 1024 ** 3;

export class InputError extends Error {}

export const keyOf = ( view, scheme, auth ) => `${ view }-${ scheme }-${ auth }`;
export const sha1 = ( s ) => crypto.createHash( 'sha1' ).update( s ).digest( 'hex' );
export const readJson = ( f, fallback ) => ( fs.existsSync( f ) ? JSON.parse( fs.readFileSync( f, 'utf8' ) ) : fallback );
export function writeJson( f, v ) {
	fs.mkdirSync( path.dirname( f ), { recursive: true } );
	fs.writeFileSync( f, JSON.stringify( v, null, 1 ) );
}

export function baselineDir( explicit ) {
	const dir = explicit || process.env.CR_BASELINE_DIR;
	if ( ! dir ) {
		throw new InputError( 'Set CR_BASELINE_DIR (or pass --dir) to a folder outside git for the captures.' );
	}
	const abs = path.resolve( dir );
	if ( abs === repoRoot || abs.startsWith( repoRoot + path.sep ) ) {
		throw new InputError( `Captures stay out of git: ${ abs } is inside ${ repoRoot }.` );
	}
	return abs;
}

export function assertDisk( dir ) {
	const s = fs.statfsSync( fs.existsSync( dir ) ? dir : '/' );
	const free = s.bavail * s.bsize;
	if ( free < MIN_FREE_BYTES ) {
		throw new InputError( `Stopping: ${ ( free / 1024 ** 3 ).toFixed( 1 ) } GiB free, under the ${ FLOOR_GIB } GiB floor.` );
	}
}

// The expected capture inventory: every route x view x scheme x auth.
export function inventory( routes, views, schemes, auths ) {
	return routes.flatMap( ( r ) => auths.flatMap( ( a ) => views.flatMap( ( v ) => schemes.map( ( s ) => `${ r.name }/${ keyOf( v, s, a ) }` ) ) ) );
}

// Values that change on every request or login and mean nothing about the page: WordPress nonces
// and the element IDs Able Player numbers per request (able_player_88) or at random
// (modalTitle-293886302). Everything else, including other numbers in text and URLs, stays exact.
export function volatile( s ) {
	return String( s ?? '' )
		.replace( /(_wpnonce(?:=|%3D))[0-9a-f]{10}\b/gi, '$1<nonce>' )
		.replace( /(name="_wpnonce"\s+value=")[0-9a-f]{10}"/g, '$1<nonce>"' )
		.replace( /("[A-Za-z_]*[Nn]once"\s*:\s*")[0-9a-f]{10}"/g, '$1<nonce>"' )
		.replace( /\b(able_player_)\d+\b/g, '$1<id>' )
		.replace( /\b(modalTitle-)\d+\b/g, '$1<id>' );
}

// Ordered diff of two line lists (longest common subsequence after trimming the shared prefix and
// suffix), so a moved line shows up as removed in one place and added in another.
export function orderedDiff( a, b ) {
	let start = 0;
	while ( start < a.length && start < b.length && a[ start ] === b[ start ] ) {
		start++;
	}
	let endA = a.length;
	let endB = b.length;
	while ( endA > start && endB > start && a[ endA - 1 ] === b[ endB - 1 ] ) {
		endA--;
		endB--;
	}
	const x = a.slice( start, endA );
	const y = b.slice( start, endB );
	const removed = [];
	const added = [];
	if ( ! x.length || ! y.length || x.length * y.length > 3e7 ) {
		// Past 30 million cells, fall back to reporting the whole middle block as replaced.
		x.forEach( ( l, i ) => removed.push( { line: l, at: start + i } ) );
		y.forEach( ( l, i ) => added.push( { line: l, at: start + i } ) );
		return { removed, added };
	}
	const n = x.length;
	const m = y.length;
	const t = new Uint32Array( ( n + 1 ) * ( m + 1 ) );
	for ( let i = n - 1; i >= 0; i-- ) {
		for ( let j = m - 1; j >= 0; j-- ) {
			t[ i * ( m + 1 ) + j ] = x[ i ] === y[ j ] ? t[ ( i + 1 ) * ( m + 1 ) + j + 1 ] + 1 : Math.max( t[ ( i + 1 ) * ( m + 1 ) + j ], t[ i * ( m + 1 ) + j + 1 ] );
		}
	}
	let i = 0;
	let j = 0;
	while ( i < n && j < m ) {
		if ( x[ i ] === y[ j ] ) {
			i++;
			j++;
		} else if ( t[ ( i + 1 ) * ( m + 1 ) + j ] >= t[ i * ( m + 1 ) + j + 1 ] ) {
			removed.push( { line: x[ i ], at: start + i } );
			i++;
		} else {
			added.push( { line: y[ j ], at: start + j } );
			j++;
		}
	}
	for ( ; i < n; i++ ) {
		removed.push( { line: x[ i ], at: start + i } );
	}
	for ( ; j < m; j++ ) {
		added.push( { line: y[ j ], at: start + j } );
	}
	return { removed, added };
}

// Hash of every file under a theme folder (path and content), so an uncommitted edit changes it.
export function treeHash( dir ) {
	if ( ! dir || ! fs.existsSync( dir ) ) {
		return null;
	}
	const h = crypto.createHash( 'sha1' );
	const walk = ( d ) => {
		for ( const name of fs.readdirSync( d ).sort() ) {
			if ( [ 'node_modules', '.git' ].includes( name ) ) {
				continue;
			}
			const f = path.join( d, name );
			const st = fs.statSync( f );
			if ( st.isDirectory() ) {
				walk( f );
			} else {
				h.update( path.relative( dir, f ) );
				h.update( fs.readFileSync( f ) );
			}
		}
	};
	walk( fs.realpathSync( dir ) );
	return h.digest( 'hex' );
}

// RSS items keyed by GUID, each field decoded, so a diff compares fields within the item they
// belong to.
export function decodeEntities( s ) {
	return String( s ?? '' )
		.replace( /&#x([0-9a-f]+);/gi, ( _, h ) => String.fromCodePoint( parseInt( h, 16 ) ) )
		.replace( /&#(\d+);/g, ( _, d ) => String.fromCodePoint( Number( d ) ) )
		.replace( /&(quot|apos|lt|gt|nbsp|amp);/g, ( _, n ) => ( { quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', amp: '&' } )[ n ] );
}
export function feedItems( xml ) {
	const items = [];
	for ( const m of String( xml ?? '' ).matchAll( /<item>([\s\S]*?)<\/item>/g ) ) {
		const fields = {};
		for ( const f of m[ 1 ].matchAll( /<([a-zA-Z:]+)(\s[^>]*)?>([\s\S]*?)<\/\1>/g ) ) {
			const value = decodeEntities( f[ 3 ].replace( /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1' ).trim() );
			const key = f[ 1 ];
			fields[ key ] = key in fields ? `${ fields[ key ] }\n${ value }` : value;
		}
		items.push( { guid: fields.guid || fields.link || `#${ items.length }`, fields } );
	}
	return items;
}
