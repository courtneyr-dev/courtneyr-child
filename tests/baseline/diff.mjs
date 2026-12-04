// Diff half of the published-page baseline. The gate compares structured records exactly: every
// rendered element's box and paint, every text run's painted background and contrast, every focus
// stop, every hover state, declared and loaded fonts, third-party origins, theme, outline, names,
// feed, head and bytes. Pixels are compared exactly too: any changed pixel fails, reported as
// regions with a crop each, unless a ledger row approves that region. Records are paired by DOM path,
// and each names the fields that changed, so a ledger row approves only the fields it names.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from './png.mjs';
import { PROPS, captureFile, explainMismatch, readCapture } from './capture.mjs';
import { AUTHS, FORMAT, InputError, SCHEMES, VIEWS, feedItems, inventory, keyOf, orderedDiff, readJson, sha1, volatile, writeJson } from './common.mjs';

const REGION_GAP = 8;
const REGIONS_PER_CAPTURE = 200;
const LCP_FLOOR_MS = 250;
const LCP_FLOOR_SHARE = 0.25;
const CLS_FLOOR = 0.02;

export const KINDS = [ 'element', 'contrast', 'text', 'forced-colors', 'style', 'focus', 'hover', 'coverage', 'outline', 'names', 'scroll', 'fonts', 'font-load', 'theme', 'theme-check', 'microformats', 'console', 'requests', 'bytes', 'lcp', 'cls', 'feed', 'head', 'privacy', 'status', 'pixels', 'painted-fonts', 'pairing', 'ledger', 'version', 'stale-cache' ];
// Failures of a check, not changes a ledger can approve. "pairing": a text run the diff can't pair
// with one old run, where the contrast verdict depends on which. "ledger": an active row that
// matched nothing. "stale-cache": an asset whose bytes changed under an unchanged ver query, so a
// browser that cached the old file keeps serving it.
const UNAPPROVABLE = [ 'privacy', 'status', 'theme-check', 'font-load', 'coverage', 'pairing', 'ledger', 'stale-cache' ];
// The fields a record can name. Layout and type fields move or resize what paints; paint fields
// change what it looks like. A record is approved only when a row names every field it changed, so
// a row naming layout or type fields never approves a paint change. Kinds without fields of their
// own (focus, head, bytes and the rest) name their kind.
export const LAYOUT_FIELDS = [ 'x', 'y', 'width', 'height', 'font-size', 'line-height', 'font-family', 'font-weight', 'font-style', 'transform', 'display', 'letter-spacing', 'text-transform', 'text-align', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'gap', 'max-width' ];
export const PAINT_FIELDS = [ 'presence', 'identity', 'text', 'color', 'background', 'background-color', 'border', 'border-top-color', 'border-top-left-radius', 'outline', 'outline-color', 'shadow', 'box-shadow', 'opacity', 'svg-paint', 'src', 'content', 'filter', 'text-decoration', 'text-decoration-line', 'contrast' ];
export const FIELDS = [ ...new Set( [ ...LAYOUT_FIELDS, ...PAINT_FIELDS, ...PROPS, ...KINDS ] ) ];
// Reported, never failing. "version": a theme asset URL in <head> whose only change is its ver
// query moving from the old build's theme version to the new build's, as style.css declares them.
const ADVISORY = [ 'painted-fonts', 'version' ];

// A theme asset URL's ver value, when it equals the theme version, replaced by a placeholder; any
// other ver (a plugin's, core's, or a theme URL with another value) stays as it is.
const THEME_VER = /((?:href|src)=["'][^"']*\/wp-content\/themes\/[^"'?]*\?(?:[^"']*?&(?:amp;)?)?ver=)([^&"'#]+)/g;
const themeVer = ( line, version ) => ( version ? line.replace( THEME_VER, ( m, pre, value ) => ( value === version ? `${ pre }<theme-version>` : m ) ) : line );
const assetMap = ( m ) => new Map( ( m?.parts?.assets || [] ).map( ( s ) => {
	const at = s.indexOf( ' ' );
	return [ s.slice( 0, at ), s.slice( at + 1 ) ];
} ) );

// ---------------------------------------------------------------- pixels

// A capture's pixel change, exactly: SHA-256 over both image sizes and, for every pixel that differs
// (the same test as pixelRegions, from the full diff, not the display-capped regions), its x and y
// and its RGBA in each build (zeros where an image doesn't reach). Region boxes and pixel counts
// stay the same when changed pixels move or are recolored inside a region; this doesn't.
export function pixelFingerprint( A, B ) {
	const W = Math.max( A.width, B.width );
	const H = Math.max( A.height, B.height );
	const hash = crypto.createHash( 'sha256' ).update( `${ A.width }x${ A.height } ${ B.width }x${ B.height }\n` );
	const buf = Buffer.alloc( 16 * 8192 );
	let at = 0;
	let changed = 0;
	for ( let y = 0; y < H; y++ ) {
		for ( let x = 0; x < W; x++ ) {
			const inA = x < A.width && y < A.height;
			const inB = x < B.width && y < B.height;
			const oa = ( y * A.width + x ) * 4;
			const ob = ( y * B.width + x ) * 4;
			if ( inA && inB && A.data[ oa ] === B.data[ ob ] && A.data[ oa + 1 ] === B.data[ ob + 1 ] && A.data[ oa + 2 ] === B.data[ ob + 2 ] ) {
				continue;
			}
			changed++;
			buf.writeUInt32BE( x, at );
			buf.writeUInt32BE( y, at + 4 );
			for ( let c = 0; c < 4; c++ ) {
				buf[ at + 8 + c ] = inA ? A.data[ oa + c ] : 0;
				buf[ at + 12 + c ] = inB ? B.data[ ob + c ] : 0;
			}
			at += 16;
			if ( at === buf.length ) {
				hash.update( buf );
				at = 0;
			}
		}
	}
	hash.update( buf.subarray( 0, at ) );
	return { fingerprint: hash.digest( 'hex' ), changed };
}

export function pixelRegions( A, B ) {
	const W = Math.max( A.width, B.width );
	const H = Math.max( A.height, B.height );
	const mask = new Uint8Array( W * H );
	let changed = 0;
	for ( let y = 0; y < H; y++ ) {
		for ( let x = 0; x < W; x++ ) {
			const inside = x < A.width && y < A.height && x < B.width && y < B.height;
			const oa = ( y * A.width + x ) * 4;
			const ob = ( y * B.width + x ) * 4;
			if ( ! inside || A.data[ oa ] !== B.data[ ob ] || A.data[ oa + 1 ] !== B.data[ ob + 1 ] || A.data[ oa + 2 ] !== B.data[ ob + 2 ] ) {
				mask[ y * W + x ] = 1;
				changed++;
			}
		}
	}
	const boxes = [];
	if ( changed ) {
		const stack = new Int32Array( changed + 8 );
		for ( let i = 0; i < mask.length; i++ ) {
			if ( mask[ i ] !== 1 ) {
				continue;
			}
			let top = 0;
			stack[ top++ ] = i;
			mask[ i ] = 2;
			const b = { x0: W, y0: H, x1: 0, y1: 0, pixels: 0 };
			while ( top ) {
				const p = stack[ --top ];
				const px = p % W;
				const py = ( p - px ) / W;
				b.pixels++;
				b.x0 = Math.min( b.x0, px );
				b.y0 = Math.min( b.y0, py );
				b.x1 = Math.max( b.x1, px );
				b.y1 = Math.max( b.y1, py );
				for ( let dy = -1; dy <= 1; dy++ ) {
					for ( let dx = -1; dx <= 1; dx++ ) {
						const nx = px + dx;
						const ny = py + dy;
						if ( nx >= 0 && ny >= 0 && nx < W && ny < H && mask[ ny * W + nx ] === 1 ) {
							mask[ ny * W + nx ] = 2;
							stack[ top++ ] = ny * W + nx;
						}
					}
				}
			}
			boxes.push( b );
		}
	}
	let regions = boxes;
	let merged = true;
	while ( merged ) {
		merged = false;
		const next = [];
		for ( const r of regions ) {
			const hit = next.find( ( n ) => r.x0 - REGION_GAP <= n.x1 && n.x0 - REGION_GAP <= r.x1 && r.y0 - REGION_GAP <= n.y1 && n.y0 - REGION_GAP <= r.y1 );
			if ( hit ) {
				Object.assign( hit, { x0: Math.min( hit.x0, r.x0 ), y0: Math.min( hit.y0, r.y0 ), x1: Math.max( hit.x1, r.x1 ), y1: Math.max( hit.y1, r.y1 ), pixels: hit.pixels + r.pixels } );
				merged = true;
			} else {
				next.push( { ...r } );
			}
		}
		regions = next;
	}
	return { W, mask, changed, regions: regions.map( ( r ) => ( { box: [ r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1 ], pixels: r.pixels } ) ) };
}

function writeCrop( file, B, mask, W, [ bx, by, bw, bh ] ) {
	const x0 = Math.max( 0, bx - 40 );
	const y0 = Math.max( 0, by - 40 );
	const w = Math.min( W - x0, bw + 80, 1400 );
	const h = Math.min( mask.length / W - y0, bh + 80, 1400 );
	const data = Buffer.alloc( w * h * 4 );
	for ( let y = 0; y < h; y++ ) {
		for ( let x = 0; x < w; x++ ) {
			const sx = x0 + x;
			const sy = y0 + y;
			const o = ( y * w + x ) * 4;
			if ( sx < B.width && sy < B.height ) {
				B.data.copy( data, o, ( sy * B.width + sx ) * 4, ( sy * B.width + sx ) * 4 + 4 );
			}
			data[ o + 3 ] = 255;
			if ( mask[ sy * W + sx ] ) {
				data[ o ] = 255;
				data[ o + 1 ] = Math.round( data[ o + 1 ] * 0.3 );
				data[ o + 2 ] = 255;
			}
		}
	}
	fs.writeFileSync( file, encodePng( { width: w, height: h, data } ) );
}

// ---------------------------------------------------------------- ledger

const globs = new Map();
const glob = ( pattern, value ) => {
	const p = String( pattern ?? '*' );
	if ( ! globs.has( p ) ) {
		globs.set( p, new RegExp( `^${ p.replace( /[.+^${}()|[\]\\]/g, '\\$&' ).replace( /\*/g, '.*' ).replace( /\?/g, '.' ) }$`, 's' ) );
	}
	return globs.get( p ).test( String( value ?? '' ) );
};
const hasGlob = ( p ) => /[*?]/.test( String( p ?? '' ) );
// Head and feed rows hold URLs and prose, where "?" is a character: there only "*" is a wildcard.
const literalGlobs = new Map();
const globLiteralQ = ( pattern, value ) => {
	const p = String( pattern ?? '*' );
	if ( ! literalGlobs.has( p ) ) {
		literalGlobs.set( p, new RegExp( `^${ p.replace( /[.+^${}()|[\]\\?]/g, '\\$&' ).replace( /\*/g, '.*' ) }$`, 's' ) );
	}
	return literalGlobs.get( p ).test( String( value ?? '' ) );
};


// A row approves one difference record: one element line, one contrast change, one style
// property, one focus stop, one byte counter, and only when it names every field the record changed.
export function matchRow( row, d ) {
	// A pixels row with a fingerprint approves a capture's pixel records only when that capture's
	// changed pixels hash to it.
	if ( row.fingerprint !== undefined && row.fingerprint !== d.fingerprint ) {
		return false;
	}
	if ( row.manifest !== undefined || UNAPPROVABLE.includes( d.kind ) || ( row.kind !== '*' && row.kind !== d.kind ) || ! Array.isArray( row.fields ) ) {
		return false;
	}
	if ( ! glob( row.route, d.route ) && ! glob( row.route, d.path ) ) {
		return false;
	}
	if ( ! ( d.fields || [ d.kind ] ).every( ( f ) => row.fields.includes( f ) ) ) {
		return false;
	}
	const view = `${ d.view }/${ d.scheme }/${ d.auth }`;
	if ( row.views !== undefined && ! row.views.includes( view ) ) {
		return false;
	}
	const g = d.kind === 'head' || d.kind === 'feed' ? globLiteralQ : glob;
	return glob( row.view, view ) && g( row.target, d.target ) && g( row.before, d.before ) && g( row.after, d.after );
}

// A row is active only for the comparison it was written for: the base commit captured as the old
// build and the pull request under test. Any other row is stale and ignored.
const sameSha = ( x, y ) => !! x && !! y && x.length >= 7 && y.length >= 7 && ( x.toLowerCase().startsWith( y.toLowerCase() ) || y.toLowerCase().startsWith( x.toLowerCase() ) );
export const isActive = ( row, binding ) => !! binding?.base && Number.isInteger( binding?.pr ) && sameSha( row.binding?.base, binding.base ) && row.binding?.pr === binding.pr;

export function loadLedger( file ) {
	const rows = readJson( file, null );
	if ( ! Array.isArray( rows ) ) {
		throw new InputError( `${ file }: the ledger must be a JSON array.` );
	}
	rows.forEach( ( r, i ) => {
		if ( r.manifest !== undefined ) {
			loadManifest( file, r, i );
			return;
		}
		for ( const f of [ 'route', 'view', 'kind', 'target', 'before', 'after', 'reason', 'approved_by' ] ) {
			const must = [ 'reason', 'approved_by' ].includes( f );
			if ( typeof r[ f ] !== 'string' || ( must && ! r[ f ].trim() ) ) {
				throw new InputError( `${ file } row ${ i }: "${ f }" must be a${ must ? ' non-empty' : '' } string.` );
			}
		}
		if ( r.kind !== '*' && ! KINDS.includes( r.kind ) ) {
			throw new InputError( `${ file } row ${ i }: unknown kind "${ r.kind }".` );
		}
		if ( typeof r.binding?.base !== 'string' || ! /^[0-9a-f]{7,40}$/i.test( r.binding.base ) || ! Number.isInteger( r.binding?.pr ) || r.binding.pr < 1 ) {
			throw new InputError( `${ file } row ${ i }: "binding" must be { "base": "<main commit the diff compares against, 7 to 40 hex>", "pr": <pull request number> }.` );
		}
		if ( r.fingerprint !== undefined && ( r.kind !== 'pixels' || typeof r.fingerprint !== 'string' || ! /^[0-9a-f]{64}$/.test( r.fingerprint ) ) ) {
			throw new InputError( `${ file } row ${ i }: "fingerprint" goes on a pixels row only, as the 64-hex SHA-256 the report gives the capture's pixel records.` );
		}
		if ( r.views !== undefined && ( ! Array.isArray( r.views ) || ! r.views.length || r.views.some( ( v ) => typeof v !== 'string' || ! /^[^/*?]+\/[^/*?]+\/[^/*?]+$/.test( v ) ) ) ) {
			throw new InputError( `${ file } row ${ i }: "views" must list exact views ("<viewport>/<scheme>/<auth>", no globs).` );
		}
		if ( r.count !== undefined && ( ! Number.isInteger( r.count ) || r.count < 1 ) ) {
			throw new InputError( `${ file } row ${ i }: "count" must be a positive integer: how many records the row approves on each capture.` );
		}
		if ( ! Array.isArray( r.fields ) || ! r.fields.length || r.fields.some( ( f ) => ! FIELDS.includes( f ) ) ) {
			throw new InputError( `${ file } row ${ i }: "fields" must list the fields the row approves, each one of: ${ FIELDS.join( ', ' ) }.` );
		}
	} );
	return rows;
}

// One record's identity in an approval manifest: the capture (route and exact view), the DOM path
// for element records, the kind, the changed fields, and the exact text before and after.
export const recordKey = ( d ) => JSON.stringify( [ d.route, `${ d.view }/${ d.scheme }/${ d.auth }`, d.kind, d.node ?? null, d.fields || [ d.kind ], d.target, d.before, d.after, [ 'head', 'feed' ].includes( d.kind ) ? d.at : null, d.kind === 'feed' ? d.path : null ] );

// A ledger row { "manifest": "<directory beside the ledger>", binding, reason, approved_by } approves
// exactly the records listed in that directory's JSON files, one candidate record per manifest record,
// and each capture's pixel change only when it hashes to the stored fingerprint.
function loadManifest( file, r, i ) {
	const at = `${ file } row ${ i }`;
	if ( typeof r.manifest !== 'string' || ! r.manifest.trim() ) {
		throw new InputError( `${ at }: "manifest" must name a directory beside the ledger.` );
	}
	for ( const f of [ 'reason', 'approved_by' ] ) {
		if ( typeof r[ f ] !== 'string' || ! r[ f ].trim() ) {
			throw new InputError( `${ at }: "${ f }" must be a non-empty string.` );
		}
	}
	if ( typeof r.binding?.base !== 'string' || ! /^[0-9a-f]{7,40}$/i.test( r.binding.base ) || ! Number.isInteger( r.binding?.pr ) || r.binding.pr < 1 ) {
		throw new InputError( `${ at }: "binding" must be { "base": "<main commit, 7 to 40 hex>", "pr": <pull request number> }.` );
	}
	const mdir = path.resolve( path.dirname( file ), r.manifest );
	const names = fs.existsSync( mdir ) ? fs.readdirSync( mdir ).filter( ( n ) => n.endsWith( '.json' ) ).sort() : [];
	if ( ! names.length ) {
		throw new InputError( `${ at }: manifest ${ mdir } holds no JSON files.` );
	}
	const records = [];
	const pixels = new Map();
	for ( const n of names ) {
		const m = readJson( path.join( mdir, n ), null );
		const where = `${ at }: manifest ${ n }`;
		if ( ! m || m.binding?.base !== r.binding.base || m.binding?.pr !== r.binding.pr ) {
			throw new InputError( `${ where }: its binding must equal the row's ${ JSON.stringify( r.binding ) }.` );
		}
		if ( m.approved_by !== r.approved_by ) {
			throw new InputError( `${ where }: "approved_by" must equal the row's "${ r.approved_by }".` );
		}
		if ( typeof m.route !== 'string' || ! Array.isArray( m.records ) || typeof m.pixels !== 'object' || ! m.pixels ) {
			throw new InputError( `${ where }: needs "route", a "records" array and a "pixels" object.` );
		}
		for ( const [ j, d ] of m.records.entries() ) {
			const ok = d && d.route === m.route && KINDS.includes( d.kind ) && ! UNAPPROVABLE.includes( d.kind ) && d.kind !== 'pixels' && /^[^/]+\/[^/]+\/[^/]+$/.test( d.view ) && Array.isArray( d.fields ) && [ 'target', 'before', 'after' ].every( ( f ) => typeof d[ f ] === 'string' );
			if ( ! ok ) {
				throw new InputError( `${ where } record ${ j }: needs this route, the record's own "view" (<viewport>/<scheme>/<auth>; page-level records hold "*" there, compared as text), an approvable kind, "fields", "target", "before" and "after".` );
			}
			if ( [ 'head', 'feed' ].includes( d.kind ) && ( ! Number.isInteger( d.at ) || d.at < 0 || ( d.kind === 'feed' && ( typeof d.path !== 'string' || ! d.path ) ) ) ) {
				throw new InputError( `${ where } record ${ j }: head and feed records need their line position, and feed records need their path.` );
			}
			const [ view, scheme, auth ] = d.view.split( '/' );
			records.push( { key: recordKey( { ...d, view, scheme, auth } ), file: n, index: j, d } );
		}
		for ( const [ view, px ] of Object.entries( m.pixels ) ) {
			if ( ! /^[^/*?]+\/[^/*?]+\/[^/*?]+$/.test( view ) || ! /^[0-9a-f]{64}$/.test( px?.fingerprint ?? '' ) || ! Number.isInteger( px.changed ) || px.changed < 1 || ( px.boxes !== undefined && ! Array.isArray( px.boxes ) ) ) {
				throw new InputError( `${ where }: pixels "${ view }" must map an exact view to { "fingerprint": <64 hex>, "changed": <pixels>, "boxes": [ review only ] }.` );
			}
			const key = `${ m.route }|${ view.split( '/' ).join( '|' ) }`;
			if ( pixels.has( key ) ) {
				throw new InputError( `${ where }: duplicate pixel approval for ${ key }.` );
			}
			pixels.set( key, px );
		}
	}
	Object.defineProperty( r, '_manifest', { value: { dir: mdir, files: names, records, pixels }, enumerable: false } );
}

// ---------------------------------------------------------------- inputs

function checkBuild( dir, build, expected, paths, partial ) {
	const root = path.join( dir, build );
	const m = readJson( path.join( root, 'manifest.json' ), null );
	const problems = [];
	if ( ! m ) {
		throw new InputError( `${ build }: no manifest.json under ${ root }.` );
	}
	if ( m.format !== FORMAT ) {
		throw new InputError( `${ build }: capture format ${ m.format }, this diff reads format ${ FORMAT }. Recapture.` );
	}
	if ( ! partial && JSON.stringify( [ ...m.inventory ].sort() ) !== JSON.stringify( [ ...expected ].sort() ) ) {
		problems.push( `${ build }: its inventory (${ m.inventory.length } captures) isn't the expected ${ expected.length }` );
	}
	for ( const k of expected ) {
		const [ route, key ] = k.split( '/' );
		const file = captureFile( path.join( root, route ), key );
		if ( ! fs.existsSync( file ) || ! fs.existsSync( path.join( root, `${ k }.png` ) ) ) {
			problems.push( `${ build }: ${ k } missing` );
			continue;
		}
		const rec = readCapture( file );
		if ( rec.format !== FORMAT ) {
			problems.push( `${ build }: ${ k } is a format ${ rec.format } record; this diff reads format ${ FORMAT }` );
		} else if ( rec.fingerprint !== m.fingerprint ) {
			problems.push( `${ build }: ${ k } is stale (captured from a different site state)` );
		} else if ( rec.route !== route || rec.path !== paths.get( route ) || keyOf( rec.view, rec.scheme, rec.auth ) !== key ) {
			problems.push( `${ build }: ${ k } has mismatched capture identity (${ rec.route } ${ rec.path } ${ keyOf( rec.view, rec.scheme, rec.auth ) })` );
		}
	}
	for ( const r of new Set( expected.map( ( k ) => k.split( '/' )[ 0 ] ) ) ) {
		if ( readJson( path.join( root, r, '_page.json' ), {} ).fingerprint !== m.fingerprint ) {
			problems.push( `${ build }: ${ r }/_page.json missing or stale` );
		}
	}
	if ( readJson( path.join( root, '_site', 'feed.json' ), {} ).fingerprint !== m.fingerprint ) {
		problems.push( `${ build }: _site/feed.json missing or stale` );
	}
	const priv = readJson( path.join( root, '_site', 'privacy.json' ), null );
	if ( ! partial && ( ! priv || priv.fingerprint !== m.fingerprint || priv.scope?.surfaces?.length !== 3 || ! ( priv.scope?.watchMs >= 5000 ) || ( m.auths.includes( 'in' ) && ! priv.scope.loggedIn ) ) ) {
		problems.push( `${ build }: _site/privacy.json missing, stale or narrower than the inventory` );
	}
	return { root, m, priv, problems };
}

// ---------------------------------------------------------------- fields

// A record line split into named fields. Element lines: sig, box, then keyword segments.
const FONT_RE = /^font (.+) (\S+) (\S+) (\S+)\/(\S+)$/;
function elementFields( line ) {
	const segs = line.split( '|' );
	const out = { identity: segs[ 0 ] };
	const pseudo = /::(before|after)$/.test( segs[ 0 ] );
	segs.slice( 1 ).forEach( ( seg, i ) => {
		const word = seg.split( ' ' )[ 0 ];
		const rest = seg.slice( word.length + 1 );
		if ( i === 0 && ! pseudo ) {
			[ out.x, out.y, out.width, out.height ] = seg.split( ',' );
		} else if ( word === 'size' ) {
			[ out.width, out.height ] = rest.split( ' ' );
		} else if ( word === 'font' ) {
			const m = seg.match( FONT_RE );
			if ( m && ! pseudo ) {
				[ , out[ 'font-family' ], out[ 'font-weight' ], out[ 'font-style' ], out[ 'font-size' ], out[ 'line-height' ] ] = m;
			} else {
				[ out[ 'font-size' ], out[ 'font-weight' ] ] = rest.split( ' ' );
			}
		} else {
			const name = { bg: 'background', bgpos: 'background', svg: 'svg-paint' }[ word ] || word;
			out[ name ] = out[ name ] === undefined ? rest : `${ out[ name ] }|${ rest }`;
		}
	} );
	return out;
}
// Text runs: sig|text|color|bg|contrast|size weight style|family|decoration|opacity. The text can
// hold "|", so the seven fixed fields are read from the end.
function textParts( line ) {
	const segs = line.split( '|' );
	const tail = segs.slice( -7 );
	const text = segs.slice( 1, -7 ).join( '|' );
	const [ size, weight, style ] = ( tail[ 3 ] || '' ).split( ' ' );
	return { sig: segs[ 0 ], text, fields: { identity: segs[ 0 ], text, color: tail[ 0 ], background: tail[ 1 ], contrast: tail[ 2 ], 'font-size': size, 'font-weight': weight, 'font-style': style, 'font-family': tail[ 4 ], 'text-decoration': tail[ 5 ], opacity: tail[ 6 ] } };
}
// Hover lines: `<target> > <node>|size WxH|bg ...|...|<painted bg>|contrast X`. The target label
// quotes text that can hold "|", so the key runs up to the first "size" segment.
function hoverParts( line ) {
	const segs = line.split( '|' );
	const at = segs.findIndex( ( x ) => x.startsWith( 'size ' ) );
	if ( at < 0 ) {
		return { key: line, fields: { presence: line } };
	}
	const fields = {};
	for ( const seg of segs.slice( at ) ) {
		const word = seg.split( ' ' )[ 0 ];
		const rest = seg.slice( word.length + 1 );
		if ( word === 'size' ) {
			[ fields.width, fields.height ] = rest.split( 'x' );
		} else {
			const name = { bg: 'background', svg: 'svg-paint', decoration: 'text-decoration', no: 'contrast' }[ word ] || word;
			fields[ name ] = fields[ name ] === undefined ? rest : `${ fields[ name ] }|${ rest }`;
		}
	}
	return { key: segs.slice( 0, at ).join( '|' ), fields };
}
const changedFields = ( x, y ) => [ ...new Set( [ ...Object.keys( x ), ...Object.keys( y ) ] ) ].filter( ( k ) => x[ k ] !== y[ k ] );

// Pairs each removed record with the added record at the same DOM path when the check agrees
// (same text for runs, same tag for elements). Returns the pairs and the lines left unpaired.
function pairByPath( removed, added, pathsA, pathsB, check ) {
	const byPath = new Map();
	for ( const r of removed ) {
		if ( pathsA?.[ r.at ] !== undefined ) {
			byPath.set( pathsA[ r.at ], r );
		}
	}
	const pairs = [];
	const used = new Set();
	const loneAdded = [];
	for ( const r of added ) {
		const o = pathsB?.[ r.at ] === undefined ? null : byPath.get( pathsB[ r.at ] );
		if ( o && ! used.has( o ) && check( o.line, r.line ) ) {
			used.add( o );
			pairs.push( [ o, r ] );
		} else {
			loneAdded.push( r );
		}
	}
	return { pairs, loneRemoved: removed.filter( ( r ) => ! used.has( r ) ), loneAdded };
}

// Changed lines, compared path by path. A line diff over the whole list lets identical text at
// different paths cancel out (#405 run 46581773002: four identical gallery hover lines swapped sizes,
// so the leftovers sat at different paths and failed as presence). Here a line counts as unchanged
// only when its path partner has the same text; lines without a path partner on the other side
// cancel only against an identical unpartnered line.
function pathFirst( la, lb, pathsA, pathsB ) {
	if ( ! pathsA || ! pathsB ) {
		return orderedDiff( la, lb );
	}
	const at = new Map( lb.map( ( l, j ) => [ pathsB[ j ], j ] ) );
	const partnered = new Set();
	const removed = [];
	const added = [];
	const loneA = [];
	la.forEach( ( l, i ) => {
		const j = at.get( pathsA[ i ] );
		if ( j === undefined ) {
			loneA.push( i );
			return;
		}
		partnered.add( j );
		if ( l !== lb[ j ] ) {
			removed.push( { line: l, at: i } );
			added.push( { line: lb[ j ], at: j } );
		}
	} );
	const loneB = new Map();
	lb.forEach( ( l, j ) => {
		if ( ! partnered.has( j ) ) {
			( loneB.get( l ) || loneB.set( l, [] ).get( l ) ).push( j );
		}
	} );
	for ( const i of loneA ) {
		if ( loneB.get( la[ i ] )?.length ) {
			loneB.get( la[ i ] ).shift();
		} else {
			removed.push( { line: la[ i ], at: i } );
		}
	}
	loneB.forEach( ( js, l ) => js.forEach( ( j ) => added.push( { line: l, at: j } ) ) );
	return { removed, added: added.sort( ( p, q ) => p.at - q.at ) };
}

// ---------------------------------------------------------------- diff

const sameLength = ( a, b ) => {
	if ( a === b ) {
		return true;
	}
	const l = ( v ) => ( /^-?[\d.]+px( -?[\d.]+px)*$/.test( v ) ? v.split( ' ' ).map( parseFloat ) : null );
	const x = l( a );
	const y = l( b );
	return !! x && !! y && x.length === y.length && x.every( ( n, i ) => Math.abs( n - y[ i ] ) <= 0.5 );
};
// Chromium logs a permissions-policy line when an embed probes a blocked API.
const browserNoise = ( m ) => ! /^Permissions policy violation:/.test( m );
const median = ( xs ) => {
	const v = xs.filter( ( x ) => x != null ).sort( ( p, q ) => p - q );
	return v.length ? ( v.length % 2 ? v[ ( v.length - 1 ) / 2 ] : ( v[ v.length / 2 - 1 ] + v[ v.length / 2 ] ) / 2 ) : null;
};
const contrastOf = ( line ) => {
	const m = line.match( /\|contrast ([\d.]+)\|/ );
	return m ? Number( m[ 1 ] ) : null;
};
const textKey = ( line ) => {
	const t = textParts( line );
	return `${ t.sig }|${ t.text }`;
};

// opts: dir, a, b, routes, shape ({ views, schemes, auths }: the full matrix unless declared),
// ledger, binding ({ base, pr }: the comparison under test; only rows bound to it are active),
// strictLab, partial (route names: diagnostic, not a gate).
export function diff( { dir, a, b, routes, shape = {}, ledger = [], binding = null, strictLab = false, partial = null, cropLimit = 600, log = console.log } ) {
	const { views = Object.keys( VIEWS ), schemes = SCHEMES, auths = AUTHS } = shape;
	if ( partial ) {
		const unknown = partial.filter( ( n ) => ! routes.some( ( r ) => r.name === n ) );
		if ( unknown.length || ! partial.length ) {
			throw new InputError( `--partial names no route in the routes file: ${ unknown.join( ', ' ) || '(empty)' }.` );
		}
	}
	const useRoutes = partial ? routes.filter( ( r ) => partial.includes( r.name ) ) : routes;
	const expected = inventory( useRoutes, views, schemes, auths );
	const paths = new Map( useRoutes.map( ( r ) => [ r.name, r.path ] ) );
	const A = checkBuild( dir, a, expected, paths, !! partial );
	const B = checkBuild( dir, b, expected, paths, !! partial );
	const problems = [ ...A.problems, ...B.problems ];
	// Antialiasing of rotated text varies with the CPU, so each pair of captures must come from one.
	const cpus = expected.filter( ( k ) => {
		const [ route, key ] = k.split( '/' );
		return readCapture( captureFile( path.join( A.root, route ), key ) )?.cpu !== readCapture( captureFile( path.join( B.root, route ), key ) )?.cpu;
	} );
	if ( ! problems.length && cpus.length ) {
		problems.push( `${ cpus.length } capture pairs were made on different CPUs (first: ${ cpus[ 0 ] }); capture both builds on one machine` );
	}
	if ( JSON.stringify( A.m.parts.env ) !== JSON.stringify( B.m.parts.env ) ) {
		problems.push( `environments differ: ${ JSON.stringify( A.m.parts.env ) } vs ${ JSON.stringify( B.m.parts.env ) }` );
	}
	if ( problems.length ) {
		throw new InputError( `Refusing to compare:\n  ${ problems.slice( 0, 25 ).join( '\n  ' ) }${ problems.length > 25 ? `\n  and ${ problems.length - 25 } more` : '' }` );
	}

	// The comparison under test and the ledger rows bound to it. Manifest rows hold pixel boxes the
	// capture loop needs, so they resolve here.
	const bound = { base: binding?.base || A.m.parts.theme?.sha || null, pr: Number.isInteger( binding?.pr ) ? binding.pr : null };
	const active = ledger.map( ( r, i ) => ( { r, i } ) ).filter( ( { r } ) => isActive( r, bound ) );
	const manifests = active.filter( ( { r } ) => r._manifest );
	const manifestRoutes = new Set();
	const pixelApprovals = new Map();
	for ( const { r, i } of manifests ) {
		for ( const { d } of r._manifest.records ) {
			manifestRoutes.add( d.route );
		}
		for ( const [ key, stored ] of r._manifest.pixels ) {
			if ( pixelApprovals.has( key ) ) {
				throw new InputError( `Duplicate active pixel approval for ${ key }.` );
			}
			pixelApprovals.set( key, { i, stored } );
			manifestRoutes.add( key.split( '|' )[ 0 ] );
		}
	}
	const boxesSeen = new Set();

	const outDir = path.join( dir, 'diffs', `${ a }--${ b }` );
	fs.mkdirSync( path.join( outDir, 'crops' ), { recursive: true } );
	const diffs = [];
	const pixelStats = [];
	const perf = [];
	let crops = 0;
	const push = ( base, kind, target, before, after, extra = {} ) => diffs.push( { ...base, kind, target, before: String( before ?? '' ), after: String( after ?? '' ), ...( ADVISORY.includes( kind ) ? { advisory: true } : {} ), ...extra } );
	const lines = ( base, kind, la, lb ) => {
		const { removed, added } = orderedDiff( la.map( volatile ), lb.map( volatile ) );
		removed.forEach( ( r ) => push( base, kind, r.line, r.line, '', { at: r.at } ) );
		added.forEach( ( r ) => push( base, kind, r.line, '', r.line, { at: r.at } ) );
		return { removed, added };
	};
	const diffLines = ( la, lb ) => orderedDiff( la.map( volatile ), lb.map( volatile ) );
	// Records for one kind of line: both records of a pair name the fields that changed; an
	// unpaired line is "presence".
	const emit = ( base, kind, { removed, added }, { pairs }, fieldsOf, pathsA = null, pathsB = null ) => {
		const f = new Map();
		for ( const [ o, n ] of pairs ) {
			const changed = fieldsOf( o.line, n.line );
			f.set( o, changed.length ? changed : [ 'presence' ] );
			f.set( n, f.get( o ) );
		}
		removed.forEach( ( r ) => push( base, kind, r.line, r.line, '', { at: r.at, fields: f.get( r ) || [ 'presence' ], ...( pathsA ? { node: pathsA[ r.at ] } : {} ) } ) );
		added.forEach( ( r ) => push( base, kind, r.line, '', r.line, { at: r.at, fields: f.get( r ) || [ 'presence' ], ...( pathsB ? { node: pathsB[ r.at ] } : {} ) } ) );
	};
	// For each added line, every unpaired removed line with the same key.
	const pairByKey = ( removed, added, keyOf, each ) => {
		const by = new Map();
		for ( const r of removed ) {
			const k = keyOf( r.line );
			( by.get( k ) || by.set( k, [] ).get( k ) ).push( r );
		}
		for ( const n of added ) {
			const c = by.get( keyOf( n.line ) );
			if ( c?.length ) {
				each( keyOf( n.line ), c, n );
			}
		}
	};
	const contrastDrop = ( base, key, ca, cb ) => {
		if ( ca !== null && cb !== null && cb < ca ) {
			push( base, 'contrast', key, ca, cb, { crossed: [ 4.5, 3 ].filter( ( x ) => ca >= x && cb < x ).map( ( x ) => `${ x }:1` ), fields: [ 'contrast' ] } );
		}
	};
	// A new run with several old candidates: no record when it isn't below any of them, a contrast
	// record when every candidate has one ratio above it, else "pairing".
	const judge = ( base, key, candidates, cb ) => {
		const ca = candidates.filter( ( x ) => x !== null );
		if ( cb === null || ! ca.length || ca.every( ( x ) => cb >= x ) ) {
			return;
		}
		if ( new Set( ca ).size === 1 ) {
			contrastDrop( base, key, ca[ 0 ], cb );
		} else {
			push( base, 'pairing', `ambiguous pairing: ${ key }`, ca.join( ', ' ), cb, { fields: [ 'pairing' ], candidates: ca.length } );
		}
	};

	for ( const k of expected ) {
		const [ route, key ] = k.split( '/' );
		const [ view, ...rest ] = key.split( '-' );
		const auth = rest.pop();
		const scheme = rest.join( '-' );
		const ja = readCapture( captureFile( path.join( A.root, route ), key ) );
		const jb = readCapture( captureFile( path.join( B.root, route ), key ) );
		const base = { route, path: ja.path, view, scheme, auth };
		if ( ja.status !== jb.status ) {
			push( base, 'status', 'http', ja.status, jb.status );
		}
		// A route can list elements its page must render ("require": "tag.class" selectors as the
		// capture writes them). Missing from either build, the route proves nothing: "status".
		for ( const req of useRoutes.find( ( r ) => r.name === route )?.require || [] ) {
			for ( const [ label, j ] of [ [ a, ja ], [ b, jb ] ] ) {
				const has = ( j.elements || [] ).some( ( l ) => {
					const sel = l.split( '|' )[ 0 ];
					return sel === req || sel.startsWith( `${ req }.` ) || sel.startsWith( `${ req }#` );
				} );
				if ( ! has ) {
					push( base, 'status', `required element ${ req } missing in ${ label }`, 'present', 'missing' );
				}
			}
		}
		// A route can name text its displays must hold ("transcript": { displays, messages }): each
		// message once inside each display container, in both builds. An empty container fails.
		// capture.mjs keeps a text run's first 60 characters, so a message compares by those.
		const tr = useRoutes.find( ( r ) => r.name === route )?.transcript;
		for ( const disp of tr?.displays || [] ) {
			for ( const [ label, j ] of [ [ a, ja ], [ b, jb ] ] ) {
				const roots = ( j.elements || [] ).map( ( l, i ) => [ l.split( '|' )[ 0 ], j.elementPaths?.[ i ] ] ).filter( ( [ sel, p ] ) => p !== undefined && ( sel === disp || sel.startsWith( `${ disp }.` ) || sel.startsWith( `${ disp }#` ) ) ).map( ( [ , p ] ) => p );
				for ( const msg of tr.messages || [] ) {
					const n = ( j.textStyles || [] ).filter( ( l, i ) => textParts( l ).text === msg.slice( 0, 60 ) && roots.some( ( p ) => String( j.textPaths?.[ i ] ?? '' ).startsWith( `${ p }>` ) ) ).length;
					if ( roots.length !== 1 || n !== 1 ) {
						push( base, 'status', `transcript in ${ disp } in ${ label }: "${ msg.slice( 0, 40 ) }"`, '1 container, 1 message', `${ roots.length } containers, ${ n } messages` );
					}
				}
			}
		}
		// Each build must serve the route's expected status (200 unless the route says otherwise),
		// so an error page in both builds can't stand in for the published page.
		const want = useRoutes.find( ( r ) => r.name === route )?.expect ?? 200;
		for ( const [ label, j ] of [ [ a, ja ], [ b, jb ] ] ) {
			if ( j.status !== want ) {
				push( base, 'status', `expected ${ want } in ${ label }`, want, j.status );
			}
		}

		// Elements: an old and a new line at the same DOM path, with the same tag, are one element;
		// their records name the fields that differ. A line with no partner is an element that
		// appeared or disappeared: "presence". Lines are compared path by path first, so identical
		// rows that moved can't cancel each other across paths (#417: two rows of footer links
		// shifted one row height and 408 records failed as presence).
		{
			const tag = ( l ) => l.split( '|' )[ 0 ].match( /^[^#.:]*/ )[ 0 ];
			const e = pathFirst( ja.elements || [], jb.elements || [], ja.elementPaths, jb.elementPaths );
			const pe = pairByPath( e.removed, e.added, ja.elementPaths, jb.elementPaths, ( x, y ) => tag( x ) === tag( y ) );
			emit( base, 'element', e, pe, ( o, n ) => changedFields( elementFields( o ), elementFields( n ) ), ja.elementPaths, jb.elementPaths );
		}
		// Text runs: every change fails as text. A run whose contrast fell also gets a contrast record
		// naming both ratios and any WCAG threshold (4.5:1, 3:1) it crossed. Old and new runs pair by
		// DOM path, the text checking the pair. A run without a path partner is compared with every
		// unpaired old run of the same element and text; when the verdict depends on which one, the
		// record is "pairing", which fails and can't be approved.
		{
			const t = diffLines( ja.textStyles || [], jb.textStyles || [] );
			const pt = pairByPath( t.removed, t.added, ja.textPaths, jb.textPaths, ( x, y ) => textParts( x ).text === textParts( y ).text );
			emit( base, 'text', t, pt, ( o, n ) => changedFields( textParts( o ).fields, textParts( n ).fields ), ja.textPaths, jb.textPaths );
			for ( const [ o, n ] of pt.pairs ) {
				contrastDrop( base, textKey( n.line ), contrastOf( o.line ), contrastOf( n.line ) );
			}
			pairByKey( pt.loneRemoved, pt.loneAdded, textKey, ( key, candidates, n ) => judge( base, key, candidates.map( ( c ) => contrastOf( c.line ) ), contrastOf( n.line ) ) );
		}
		for ( const name of new Set( [ ...Object.keys( ja.styles || {} ), ...Object.keys( jb.styles || {} ) ] ) ) {
			const la = ja.styles?.[ name ] || [];
			const lb = jb.styles?.[ name ] || [];
			for ( let i = 0; i < Math.max( la.length, lb.length ); i++ ) {
				const ea = la[ i ];
				const eb = lb[ i ];
				const sel = `${ name }[${ i }]`;
				if ( ! ea || ! eb ) {
					push( base, 'style', `${ sel }|element`, ea ? volatile( ea._el ) : '(none)', eb ? volatile( eb._el ) : '(none)', { fields: [ 'presence' ] } );
					continue;
				}
				if ( volatile( ea._el ) !== volatile( eb._el ) ) {
					push( base, 'style', `${ sel }|element`, volatile( ea._el ), volatile( eb._el ), { fields: [ 'identity' ] } );
				}
				for ( const p of PROPS ) {
					if ( ! sameLength( ea[ p ], eb[ p ] ) ) {
						push( base, 'style', `${ sel } ${ volatile( eb._el ) }|${ p }`, ea[ p ], eb[ p ], { fields: [ p ] } );
					}
				}
			}
		}
		lines( base, 'focus', ja.focus || [], jb.focus || [] );
		// Hover: every changed line fails; a hovered text run whose contrast fell also gets a contrast
		// record naming any WCAG threshold it crossed.
		// Hover lines pair like text runs: by the DOM path of the hover target and the changed node, the
		// target and node key checking the pair. A line with no partner is "presence". Hovered
		// contrast follows the text-run rule: paired lines compare their own ratios, and an unpaired
		// line whose verdict depends on which same-key line it was fails as "pairing".
		{
			const hoverKey = ( l ) => hoverParts( l ).key;
			const hv = pathFirst( ( ja.hover || [] ).map( volatile ), ( jb.hover || [] ).map( volatile ), ja.hoverPaths, jb.hoverPaths );
			const ph = pairByPath( hv.removed, hv.added, ja.hoverPaths, jb.hoverPaths, ( x, y ) => hoverKey( x ) === hoverKey( y ) );
			emit( base, 'hover', hv, ph, ( o, n ) => changedFields( hoverParts( o ).fields, hoverParts( n ).fields ), ja.hoverPaths, jb.hoverPaths );
			for ( const [ o, n ] of ph.pairs ) {
				contrastDrop( base, `hover ${ hoverKey( n.line ) }`, contrastOf( o.line + '|' ), contrastOf( n.line + '|' ) );
			}
			pairByKey( ph.loneRemoved, ph.loneAdded, hoverKey, ( key, candidates, n ) => judge( base, `hover ${ key }`, candidates.map( ( c ) => contrastOf( c.line + '|' ) ), contrastOf( n.line + '|' ) ) );
		}
		for ( const [ label, j ] of [ [ a, ja ], [ b, jb ] ] ) {
			if ( j.focusCapped ) {
				push( base, 'coverage', `focus in ${ label }`, '', 'the focus pass reached its stop limit before focus returned to a visited node' );
			}
			if ( j.hoverCapped ) {
				push( base, 'coverage', `hover in ${ label }`, '', 'the hover pass reached its target limit' );
			}
		}
		if ( ja.forced || jb.forced ) {
			const f = diffLines( ja.forced || [ '(not captured)' ], jb.forced || [ '(not captured)' ] );
			const pf = pairByPath( f.removed, f.added, ja.forcedPaths, jb.forcedPaths, ( x, y ) => textParts( x ).text === textParts( y ).text );
			emit( base, 'forced-colors', f, pf, ( o, n ) => changedFields( textParts( o ).fields, textParts( n ).fields ), ja.forcedPaths, jb.forcedPaths );
		}
		lines( base, 'outline', ja.outline || [], jb.outline || [] );
		lines( base, 'names', String( ja.names ).split( '\n' ), String( jb.names ).split( '\n' ) );
		lines( base, 'scroll', ja.scroll || [], jb.scroll || [] );
		lines( base, 'fonts', [ ...( ja.fontFaces || [] ), ...( ja.declaredFaces || [] ) ], [ ...( jb.fontFaces || [] ), ...( jb.declaredFaces || [] ) ] );
		lines( base, 'microformats', ja.microformats || [], jb.microformats || [] );
		lines( base, 'requests', ja.origins || [], jb.origins || [] );
		lines( base, 'painted-fonts', ( ja.painted || [] ).map( ( f ) => `${ f.sel }|${ f.declared }|${ f.painted?.join( ', ' ) }` ), ( jb.painted || [] ).map( ( f ) => `${ f.sel }|${ f.declared }|${ f.painted?.join( ', ' ) }` ) );
		for ( const f of ( jb.fonts || [] ).filter( ( x ) => ! x.ok ) ) {
			push( base, 'font-load', f.url, '', `status ${ f.status }, ${ f.ms } ms from the served build` );
		}
		for ( const f of jb.faceErrors || [] ) {
			push( base, 'font-load', f, '', 'face failed to load' );
		}
		const themeLine = ( th ) => `data-theme ${ th?.dataTheme } toggle ${ th?.pressed } background ${ th?.background }`;
		if ( themeLine( ja.theme ) !== themeLine( jb.theme ) ) {
			push( base, 'theme', 'state', themeLine( ja.theme ), themeLine( jb.theme ) );
		}
		if ( ! jb.theme?.ok ) {
			push( base, 'theme-check', 'stored preference', '', ( jb.theme?.problems || [ 'no theme record' ] ).join( '; ' ) );
		}
		const { added } = orderedDiff( ( ja.errors || [] ).filter( browserNoise ), ( jb.errors || [] ).filter( browserNoise ) );
		added.forEach( ( r ) => push( base, 'console', r.line, '', r.line ) );
		for ( const c of [ 'css', 'js', 'font', 'cssFiles', 'jsFiles', 'fontFiles', 'inlineCss', 'inlineJs' ] ) {
			if ( ( ja.bytes?.[ c ] ?? 0 ) !== ( jb.bytes?.[ c ] ?? 0 ) ) {
				push( base, 'bytes', c, ja.bytes?.[ c ] ?? 0, jb.bytes?.[ c ] ?? 0, { delta: ( jb.bytes?.[ c ] ?? 0 ) - ( ja.bytes?.[ c ] ?? 0 ) } );
			}
		}
		perf.push( { ...base, lcpA: ja.lab?.lcp ?? null, lcpB: jb.lab?.lcp ?? null, clsA: ja.lab?.cls ?? null, clsB: jb.lab?.cls ?? null, bytesA: ja.bytes, bytesB: jb.bytes } );

		// Exact pixel diff: every changed region fails unless a ledger row approves it.
		const imgA = decodePng( fs.readFileSync( path.join( A.root, `${ k }.png` ) ) );
		const imgB = decodePng( fs.readFileSync( path.join( B.root, `${ k }.png` ) ) );
		const pd = pixelRegions( imgA, imgB );
		const fp = pd.changed ? pixelFingerprint( imgA, imgB ).fingerprint : null;
		pixelStats.push( { ...base, changed: pd.changed, regions: pd.regions.length } );
		// A route under an approval manifest: a capture's pixel records pass only when its changed
		// pixels hash to the stored fingerprint. Any other pixel change, or none where one was
		// stored, fails. Region boxes are for crops and review.
		const pixelKey = `${ route }|${ view }|${ scheme }|${ auth }`;
		const mp = pixelApprovals.get( pixelKey ) ?? ( manifestRoutes.has( route ) ? { stored: null } : null );
		const pixelOk = !! mp?.stored && pd.changed > 0 && fp === mp.stored.fingerprint;
		const verdict = mp ? ( pixelOk ? { manifestRow: mp.i } : { manifestOutside: true } ) : {};
		if ( mp?.stored ) {
			boxesSeen.add( pixelKey );
		}
		if ( mp && pd.changed && ! pixelOk ) {
			push( base, 'pixels', `pixel fingerprint ${ fp.slice( 0, 12 ) } isn't the reviewed one`, mp.stored ? `${ mp.stored.fingerprint.slice( 0, 12 ) } (${ mp.stored.changed } px)` : 'no reviewed pixel change', `${ pd.changed } px`, { fields: [ 'pixels' ], fingerprint: fp, manifestOutside: true } );
		}
		if ( mp?.stored && ! pd.changed ) {
			push( base, 'ledger', `approved pixel change missing on ${ view }/${ scheme }/${ auth }`, `${ mp.stored.changed } px`, '0 px changed', { fields: [ 'ledger' ] } );
		}
		for ( const [ regionIndex, r ] of pd.regions.sort( ( p, q ) => q.pixels - p.pixels ).slice( 0, REGIONS_PER_CAPTURE ).entries() ) {
			let crop = null;
			if ( regionIndex < 3 && crops < cropLimit ) {
				crop = `crops/${ route }__${ key }__${ r.box.join( '-' ) }.png`;
				writeCrop( path.join( outDir, crop ), imgB, pd.mask, pd.W, r.box );
				crops++;
			}
			push( base, 'pixels', r.box.join( ',' ), '', `${ r.pixels } px`, { region: r.box, pixels: r.pixels, crop, fields: [ 'pixels' ], fingerprint: fp, ...verdict } );
		}
		if ( pd.regions.length > REGIONS_PER_CAPTURE ) {
			push( base, 'pixels', `${ pd.regions.length - REGIONS_PER_CAPTURE } more regions`, '', `${ pd.changed } px in all`, { fields: [ 'pixels' ], fingerprint: fp, ...verdict } );
		}
	}

	// Lab LCP and CLS on the median of each route and view. LCP fails only with strictLab.
	const labMedians = [];
	for ( const rv of new Set( perf.map( ( p ) => `${ p.route } ${ p.view }` ) ) ) {
		const rows = perf.filter( ( p ) => `${ p.route } ${ p.view }` === rv );
		const base = { route: rows[ 0 ].route, path: rows[ 0 ].path, view: rows[ 0 ].view, scheme: '*', auth: '*' };
		const [ la, lb, ca, cb ] = [ 'lcpA', 'lcpB', 'clsA', 'clsB' ].map( ( c ) => median( rows.map( ( p ) => p[ c ] ) ) );
		labMedians.push( { ...base, lcpA: la, lcpB: lb, clsA: ca, clsB: cb } );
		if ( la !== null && ( lb === null || ( lb - la > LCP_FLOOR_MS && lb > la * ( 1 + LCP_FLOOR_SHARE ) ) ) ) {
			push( base, 'lcp', 'lab', Math.round( la ), lb === null ? 'missing' : Math.round( lb ), { advisory: ! strictLab } );
		}
		if ( ca !== null && ( cb === null || cb - ca > CLS_FLOOR ) ) {
			push( base, 'cls', 'lab', ca, cb === null ? 'missing' : cb );
		}
	}

	const feedFields = ( base, xa, xb ) => {
		const ia = feedItems( xa );
		const ib = feedItems( xb );
		lines( base, 'feed', ia.map( ( i ) => `item ${ i.guid }` ), ib.map( ( i ) => `item ${ i.guid }` ) );
		for ( const item of ib ) {
			const other = ia.find( ( i ) => i.guid === item.guid );
			if ( ! other ) {
				continue;
			}
			for ( const f of new Set( [ ...Object.keys( other.fields ), ...Object.keys( item.fields ) ] ) ) {
				lines( { ...base, path: item.guid }, 'feed', String( other.fields[ f ] ?? '' ).split( '\n' ).map( ( l ) => `${ f }: ${ l }` ), String( item.fields[ f ] ?? '' ).split( '\n' ).map( ( l ) => `${ f }: ${ l }` ) );
			}
		}
	};
	const splitHtml = ( s ) => String( s || '' ).replace( />\s*</g, '>\n<' ).split( '\n' ).map( ( l ) => l.trim() ).filter( Boolean );
	for ( const r of useRoutes ) {
		const pa = readJson( path.join( A.root, r.name, '_page.json' ) );
		const pb = readJson( path.join( B.root, r.name, '_page.json' ) );
		const base = { route: r.name, path: r.path, view: '*', scheme: '*', auth: 'out' };
		// <head>: theme asset URLs whose ver moved from the old theme version to the new one are a
		// version bump, recorded as "version"; every other change fails as "head".
		{
			const ha = splitHtml( pa.head ).map( volatile );
			const hb = splitHtml( pb.head ).map( volatile );
			const na = ha.map( ( l ) => themeVer( l, A.m.parts.theme?.version ) );
			const nb = hb.map( ( l ) => themeVer( l, B.m.parts.theme?.version ) );
			const h = orderedDiff( na, nb );
			h.removed.forEach( ( r ) => push( base, 'head', ha[ r.at ], ha[ r.at ], '', { at: r.at } ) );
			h.added.forEach( ( r ) => push( base, 'head', hb[ r.at ], '', hb[ r.at ], { at: r.at } ) );
			const gone = new Set( h.removed.map( ( r ) => r.at ) );
			const came = new Set( h.added.map( ( r ) => r.at ) );
			const waiting = new Map();
			nb.forEach( ( l, j ) => {
				if ( ! came.has( j ) && l !== hb[ j ] ) {
					( waiting.get( l ) || waiting.set( l, [] ).get( l ) ).push( j );
				}
			} );
			na.forEach( ( l, i ) => {
				const j = ! gone.has( i ) && l !== ha[ i ] ? waiting.get( l )?.shift() : undefined;
				if ( j !== undefined && ha[ i ] !== hb[ j ] ) {
					push( base, 'version', l, ha[ i ], hb[ j ], { fields: [ 'version' ] } );
				}
			} );
		}
		if ( r.single ) {
			if ( pa.feedStatus !== pb.feedStatus ) {
				push( base, 'status', 'feed', pa.feedStatus, pb.feedStatus );
			}
			feedFields( base, pa.feed, pb.feed );
		}
	}
	const site = { route: '_site', path: '/feed/', view: '*', scheme: '*', auth: 'out' };
	// The cache-busting guard: an asset with a ver query whose URL is the same in both builds must
	// serve the same bytes.
	{
		const xa = assetMap( A.m );
		const xb = assetMap( B.m );
		for ( const [ url, hash ] of xa ) {
			if ( /[?&]ver=/.test( url ) && xb.has( url ) && xb.get( url ) !== hash ) {
				push( { ...site, path: '' }, 'stale-cache', url, hash, xb.get( url ), { fields: [ 'stale-cache' ] } );
			}
		}
	}
	const fa = readJson( path.join( A.root, '_site', 'feed.json' ) );
	const fb = readJson( path.join( B.root, '_site', 'feed.json' ) );
	if ( fa.status !== fb.status ) {
		push( site, 'status', 'feed', fa.status, fb.status );
	}
	feedFields( site, fa.xml, fb.xml );
	for ( const [ label, P ] of [ [ a, A.priv ], [ b, B.priv ] ] ) {
		if ( P && ! P.ok ) {
			push( { ...site, path: '' }, 'privacy', label, '', JSON.stringify( P.results.filter( ( x ) => x.status !== 200 || ! x.present || x.leaks.length ) ) );
		}
	}

	// Ledger. Rows bound to another base or pull request are stale and ignored. Structured records
	// are matched first, then pixels: a row approves pixels only on a capture that also holds an
	// approved structured change, unless its view names one view outright. An active row that
	// matched nothing fails.
	const stale = ledger.map( ( r, i ) => ( { row: i, binding: r.binding, reason: r.reason } ) ).filter( ( { row } ) => ! active.some( ( x ) => x.i === row ) );
	const used = new Set();
	const capKey = ( d ) => `${ d.route }|${ d.view }|${ d.scheme }|${ d.auth }`;
	// A row with "count" approves at most that many records on each capture, so a duplicated line
	// fails instead of riding on the row for the original one.
	const taken = new Map();
	// Manifest records, each usable once: an identical candidate record takes one.
	const pending = new Map();
	for ( const { r, i } of manifests ) {
		for ( const x of r._manifest.records ) {
			( pending.get( x.key ) || pending.set( x.key, [] ).get( x.key ) ).push( { i, x } );
		}
	}
	const approve = ( d, ok ) => {
		d.approved = null;
		// Pixels on a manifest route were judged against its boxes in the capture loop.
		if ( d.manifestRow !== undefined ) {
			d.approved = d.manifestRow;
			used.add( d.manifestRow );
			return;
		}
		if ( d.manifestOutside ) {
			return;
		}
		const take = pending.get( recordKey( d ) )?.shift();
		if ( take ) {
			d.approved = take.i;
			used.add( take.i );
			return;
		}
		for ( const { r, i } of active ) {
			if ( matchRow( r, d ) && ok( r ) ) {
				const key = `${ i }|${ capKey( d ) }`;
				if ( r.count !== undefined && ( taken.get( key ) || 0 ) >= r.count ) {
					continue;
				}
				// A row is used only by a record it approves: a second matching row isn't.
				if ( d.approved === null ) {
					used.add( i );
					d.approved = i;
					taken.set( key, ( taken.get( key ) || 0 ) + 1 );
				}
			}
		}
	};
	diffs.filter( ( d ) => d.kind !== 'pixels' ).forEach( ( d ) => approve( d, () => true ) );
	const structured = new Set( diffs.filter( ( d ) => d.kind !== 'pixels' && d.approved !== null ).map( capKey ) );
	diffs.filter( ( d ) => d.kind === 'pixels' ).forEach( ( d ) => approve( d, ( r ) => r.fingerprint !== undefined || ! hasGlob( r.view ) || structured.has( capKey( d ) ) ) );
	// A manifest record no candidate record took is a reviewed change that isn't there any more, or
	// is there with another value, path or view: it fails.
	const leftover = [ ...pending.values() ].flat();
	for ( const { i, x } of leftover ) {
		const d = x.d;
		push( { route: d.route, path: '', view: d.view.split( '/' )[ 0 ], scheme: d.view.split( '/' ).slice( 1, -1 ).join( '/' ), auth: d.view.split( '/' ).pop() }, 'ledger', `manifest ${ x.file } record ${ x.index } missing`, `${ d.kind } ${ d.node ?? '' } ${ d.fields.join( ',' ) }: ${ d.target.slice( 0, 120 ) }`, 'no identical record', { fields: [ 'ledger' ], approved: null, row: i, ...( partial ? { advisory: true } : {} ) } );
	}
	for ( const [ key, { i, stored } ] of pixelApprovals ) {
		const [ route, view, scheme, auth ] = key.split( '|' );
		if ( ! boxesSeen.has( key ) ) {
			push( { route, path: paths.get( route ) ?? '', view, scheme, auth }, 'ledger', 'approved pixel capture was not compared', stored.fingerprint, '', { fields: [ 'ledger' ], approved: null, row: i, ...( partial ? { advisory: true } : {} ) } );
		}
	}
	const manifestReport = manifests.map( ( { r, i } ) => {
		const total = r._manifest.records.length;
		const missing = leftover.filter( ( x ) => x.i === i ).length;
		return { row: i, dir: r.manifest, files: r._manifest.files, records: total, used: total - missing, missing, pixelCaptures: r._manifest.pixels.size, pixelCapturesSeen: [ ...r._manifest.pixels.keys() ].filter( ( k ) => boxesSeen.has( k ) ).length };
	} );
	const unused = active.filter( ( { i } ) => ! used.has( i ) );
	for ( const { r, i } of unused ) {
		// A partial run compares some routes only, so an unused row there is reported, not failed.
		push( { route: '_ledger', path: '', view: '*', scheme: '*', auth: '*' }, 'ledger', `row ${ i }`, '', `matched no difference (${ r.kind } ${ r.route } ${ r.target }: ${ r.reason })`, { fields: [ 'ledger' ], approved: null, ...( partial ? { advisory: true } : {} ) } );
	}
	// A row written for this pull request but against another main commit was checked against a
	// different diff: it fails, so a stale approval can't pass by being ignored.
	for ( const { row, binding: rb, reason } of stale ) {
		if ( Number.isInteger( bound.pr ) && rb?.pr === bound.pr ) {
			push( { route: '_ledger', path: '', view: '*', scheme: '*', auth: '*' }, 'ledger', `row ${ row }`, '', `stale base: bound to ${ rb.base }, this run compares main ${ bound.base } (${ reason })`, { fields: [ 'ledger' ], approved: null, ...( partial ? { advisory: true } : {} ) } );
		}
	}
	if ( stale.length ) {
		log( `${ stale.length } ledger rows are stale (bound to another base or pull request than ${ bound.base ?? '(no base)' } #${ bound.pr ?? '(no pr)' }) and were ignored.` );
	}
	const unmatched = diffs.filter( ( d ) => d.approved === null && ! d.advisory );
	const report = { a, b, partial, strictLab, at: new Date().toISOString(), compared: expected.length, manifests: { [ a ]: { theme: A.m.parts.theme, env: A.m.parts.env, pins: A.m.parts.wordpress?.pins ?? null }, [ b ]: { theme: B.m.parts.theme, env: B.m.parts.env, pins: B.m.parts.wordpress?.pins ?? null } }, ledger: { binding: bound, active: active.map( ( x ) => x.i ), stale, unused: unused.map( ( x ) => x.i ), manifests: manifestReport }, counts: countBy( diffs ), unmatchedCounts: countBy( unmatched ), diffs, pixelStats, labMedians, perf };
	writeJson( path.join( outDir, 'report.json' ), report );
	const md = renderMarkdown( report, unmatched );
	fs.writeFileSync( path.join( outDir, 'report.md' ), md );
	log( `${ a } vs ${ b }${ partial ? ' (PARTIAL: diagnostic, not a gate result)' : '' }: ${ expected.length } captures, ${ diffs.length } differences, ${ unmatched.length } failing. ${ path.join( outDir, 'report.md' ) }` );
	return { report, unmatched, md, outDir };
}

function countBy( list ) {
	const c = {};
	for ( const d of list ) {
		c[ d.kind ] = ( c[ d.kind ] || 0 ) + 1;
	}
	return c;
}
const fmt = ( x, y ) => ( x === y ? String( x ?? '' ) : `${ x ?? '' } → ${ y ?? '' }` );
const cell = ( s, n = 90 ) => String( s ?? '' ).replace( /\|/g, '\\|' ).replace( /\n/g, ' ' ).slice( 0, n );

function renderMarkdown( r, unmatched ) {
	const out = [ `# Published-page diff: ${ r.a } vs ${ r.b }`, '' ];
	const changedPx = r.pixelStats.reduce( ( n, p ) => n + p.changed, 0 );
	out.push( `${ r.partial ? '**Partial diagnostic run, not a gate result.** ' : '' }${ r.compared } captures compared on ${ r.at.slice( 0, 10 ) }. ${ r.diffs.length } differences, ${ unmatched.length } failing. ${ changedPx } changed pixels in all. Painted fonts are advisory${ r.strictLab ? '' : ', and so is lab LCP' }.`, '' );
	out.push( '| Build | Theme SHA | Theme version | Chromium | Scrollbar px |', '| --- | --- | --- | --- | --- |' );
	for ( const k of [ r.a, r.b ] ) {
		const m = r.manifests[ k ];
		out.push( `| ${ k } | ${ m.theme?.sha ?? 'n/a' } | ${ m.theme?.version ?? 'n/a' } | ${ m.env?.chromium } | ${ m.env?.scrollbar } |` );
	}
	// The commits each build actually booted (boot.mjs provenance), so a pin change is visible.
	const pinNames = [ ...new Set( [ r.a, r.b ].flatMap( ( k ) => Object.keys( r.manifests[ k ].pins?.repos || {} ) ) ) ].sort();
	out.push( '', '## Pins', '', `| Pin | ${ r.a } | ${ r.b } |`, '| --- | --- | --- |' );
	for ( const name of [ ...pinNames, 'wxr' ] ) {
		const at = ( k ) => ( name === 'wxr' ? r.manifests[ k ].pins?.wxr : r.manifests[ k ].pins?.repos?.[ name ] ) ?? 'n/a';
		out.push( `| ${ name } | ${ at( r.a ) } | ${ at( r.b ) }${ at( r.a ) !== at( r.b ) ? ' (changed)' : '' } |` );
	}
	if ( r.ledger.manifests?.length ) {
		out.push( '', '## Approval manifests', '', '| Row | Manifest | Records used | Missing | Pixel captures checked |', '| --- | --- | --- | --- | --- |' );
		for ( const m of r.ledger.manifests ) {
			out.push( `| ${ m.row } | ${ m.dir } (${ m.files.length } files) | ${ m.used } of ${ m.records } | ${ m.missing } | ${ m.pixelCapturesSeen } of ${ m.pixelCaptures } |` );
		}
	}
	out.push( '', '## Differences by kind', '', '| Kind | All | Failing |', '| --- | --- | --- |' );
	for ( const k of KINDS.filter( ( x ) => r.counts[ x ] ) ) {
		out.push( `| ${ k }${ ADVISORY.includes( k ) ? ' (advisory)' : '' } | ${ r.counts[ k ] } | ${ r.unmatchedCounts[ k ] || 0 } |` );
	}
	const px = r.pixelStats.filter( ( p ) => p.changed );
	out.push( '', '## Pixels', '', `${ px.length } of ${ r.pixelStats.length } captures differ by at least one pixel (exact comparison). Up to three crops per capture mark changed pixels in magenta, subject to the report-wide crop budget. Pixel fingerprints include every changed pixel.`, '' );
	for ( const p of px.slice( 0, 40 ) ) {
		const crops = r.diffs.filter( ( d ) => d.kind === 'pixels' && d.crop && d.route === p.route && d.view === p.view && d.scheme === p.scheme && d.auth === p.auth ).slice( 0, 3 ).map( ( d ) => `[${ d.target }](${ d.crop })` );
		out.push( `- ${ p.route } ${ p.view }-${ p.scheme }-${ p.auth }: ${ p.changed } px in ${ p.regions } regions ${ crops.join( ' ' ) }` );
	}
	out.push( '', '## Lab LCP and CLS, median per route and view', '', '| Route | View | LCP ms | CLS |', '| --- | --- | --- | --- |' );
	for ( const m of r.labMedians ) {
		out.push( `| ${ m.route } | ${ m.view } | ${ fmt( m.lcpA && Math.round( m.lcpA ), m.lcpB && Math.round( m.lcpB ) ) } | ${ fmt( m.clsA, m.clsB ) } |` );
	}
	if ( r.ledger?.stale.length ) {
		out.push( '', '## Stale ledger rows (ignored)', '', `Bound to another base or pull request than ${ r.ledger.binding.base ?? '(no base)' } #${ r.ledger.binding.pr ?? '(no pr)' }.`, '', '| Row | Base | PR | Reason |', '| --- | --- | --- | --- |' );
		for ( const s of r.ledger.stale ) {
			out.push( `| ${ s.row } | ${ cell( s.binding?.base, 12 ) } | ${ s.binding?.pr ?? '' } | ${ cell( s.reason, 80 ) } |` );
		}
	}
	const byRoute = {};
	for ( const d of unmatched ) {
		( byRoute[ d.route ] ||= [] ).push( d );
	}
	out.push( '', '## Failing, by route', '' );
	for ( const [ route, list ] of Object.entries( byRoute ) ) {
		out.push( `### ${ route }`, '', `${ list.length } differences: ${ Object.entries( countBy( list ) ).map( ( [ k, n ] ) => `${ k } ${ n }` ).join( ', ' ) }.`, '' );
		const seen = new Map();
		for ( const d of list ) {
			const s = `${ d.kind }|${ d.target }|${ d.before }|${ d.after }|${ ( d.fields || [] ).join( ',' ) }`;
			( seen.get( s ) || seen.set( s, { d, views: [] } ).get( s ) ).views.push( `${ d.view }/${ d.scheme }/${ d.auth }` );
		}
		out.push( '| Kind | Fields | Target | Before | After | Views |', '| --- | --- | --- | --- | --- | --- |' );
		let shown = 0;
		for ( const { d, views } of seen.values() ) {
			if ( shown++ >= 40 ) {
				out.push( `| | | ${ seen.size - 40 } more rows in report.json | | | |` );
				break;
			}
			out.push( `| ${ d.kind } | ${ cell( ( d.fields || [ d.kind ] ).join( ', ' ), 60 ) } | ${ cell( d.target ) } | ${ cell( d.before, 60 ) } | ${ cell( d.after, 60 ) } | ${ views.length > 3 ? `${ views.length } views` : views.join( ', ' ) } |` );
		}
		out.push( '' );
	}
	return out.join( '\n' ) + '\n';
}
