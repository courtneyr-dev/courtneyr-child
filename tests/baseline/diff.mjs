// Diff half of the published-page baseline. A gate run compares two complete, fresh captures of
// the same inventory in the same environment and fails on every difference the ledger doesn't
// approve, region by region.
import fs from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from './png.mjs';
import { PROPS, explainMismatch } from './capture.mjs';
import { AUTHS, FORMAT, InputError, SCHEMES, VIEWS, feedItems, inventory, orderedDiff, readJson, sha1, volatile, writeJson } from './common.mjs';

const CHANNEL_TOLERANCE = 24;
// Most pixels one capture may have suppressed as baseline noise. Past it, nothing is suppressed.
const NOISE_BUDGET = 2500;
// Changed components closer than this merge into one region.
const REGION_GAP = 8;
const REGIONS_PER_CAPTURE = 200;
const LCP_FLOOR_MS = 250;
const LCP_FLOOR_SHARE = 0.25;
const CLS_FLOOR = 0.02;

export const KINDS = [ 'pixels', 'style', 'outline', 'names', 'text', 'focus', 'scroll', 'fonts', 'font-fallback', 'theme', 'theme-check', 'microformats', 'console', 'requests', 'bytes', 'lcp', 'cls', 'feed', 'head', 'privacy', 'status' ];
// Failures of a check, not changes a ledger can approve.
const UNAPPROVABLE = [ 'privacy', 'status', 'theme-check', 'font-fallback' ];

// ---------------------------------------------------------------- pixels

const close = ( d, o, rgb ) => Math.abs( d[ o ] - rgb[ 0 ] ) <= CHANNEL_TOLERANCE && Math.abs( d[ o + 1 ] - rgb[ 1 ] ) <= CHANNEL_TOLERANCE && Math.abs( d[ o + 2 ] - rgb[ 2 ] ) <= CHANNEL_TOLERANCE;
const differs = ( a, oa, b, ob ) => Math.abs( a[ oa ] - b[ ob ] ) > CHANNEL_TOLERANCE || Math.abs( a[ oa + 1 ] - b[ ob + 1 ] ) > CHANNEL_TOLERANCE || Math.abs( a[ oa + 2 ] - b[ ob + 2 ] ) > CHANNEL_TOLERANCE;

// Appearances the baseline itself showed at each pixel: the alternates its own capture recorded,
// and the repeat's value wherever the repeat differs. Returns null when the evidence is larger than
// the budget, so a broad disagreement can't turn into a broad mask.
function evidenceFor( A, jsonA, R ) {
	const ev = new Map();
	const add = ( x, y, rgb ) => {
		const k = y * A.width + x;
		( ev.get( k ) || ev.set( k, [] ).get( k ) ).push( rgb );
	};
	if ( jsonA.alternates?.overflow ) {
		return null;
	}
	for ( const p of jsonA.alternates?.pixels || [] ) {
		const [ x, y, r, g, b ] = p.split( ',' ).map( Number );
		add( x, y, [ r, g, b ] );
	}
	if ( R ) {
		if ( R.width !== A.width || R.height !== A.height ) {
			return null;
		}
		for ( let o = 0; o < A.data.length; o += 4 ) {
			if ( differs( A.data, o, R.data, o ) ) {
				add( ( o / 4 ) % A.width, Math.floor( o / 4 / A.width ), [ R.data[ o ], R.data[ o + 1 ], R.data[ o + 2 ] ] );
				if ( ev.size > NOISE_BUDGET ) {
					return null;
				}
			}
		}
	}
	return ev.size > NOISE_BUDGET ? null : ev;
}

export function comparePixels( A, B, evidence ) {
	const W = Math.max( A.width, B.width );
	const H = Math.max( A.height, B.height );
	const mask = new Uint8Array( W * H );
	const maybe = [];
	let changed = 0;
	for ( let y = 0; y < H; y++ ) {
		for ( let x = 0; x < W; x++ ) {
			const inside = x < A.width && y < A.height && x < B.width && y < B.height;
			const oa = ( y * A.width + x ) * 4;
			const ob = ( y * B.width + x ) * 4;
			if ( inside && ! differs( A.data, oa, B.data, ob ) ) {
				continue;
			}
			// Suppress only when B shows an appearance the baseline already showed at this pixel.
			if ( inside && evidence?.get( y * A.width + x )?.some( ( rgb ) => close( B.data, ob, rgb ) ) ) {
				maybe.push( y * W + x );
			} else {
				mask[ y * W + x ] = 1;
				changed++;
			}
		}
	}
	let suppressed = maybe.length;
	if ( suppressed > NOISE_BUDGET ) {
		for ( const i of maybe ) {
			mask[ i ] = 1;
		}
		changed += suppressed;
		suppressed = 0;
	}
	// Connected components (8-neighbour), then regions: components within REGION_GAP merged.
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
		regions.sort( ( p, q ) => p.y0 - q.y0 || p.x0 - q.x0 );
		const next = [];
		for ( const r of regions ) {
			const hit = next.find( ( n ) => r.x0 - REGION_GAP <= n.x1 && n.x0 - REGION_GAP <= r.x1 && r.y0 - REGION_GAP <= n.y1 && n.y0 - REGION_GAP <= r.y1 );
			if ( hit ) {
				hit.x0 = Math.min( hit.x0, r.x0 );
				hit.y0 = Math.min( hit.y0, r.y0 );
				hit.x1 = Math.max( hit.x1, r.x1 );
				hit.y1 = Math.max( hit.y1, r.y1 );
				hit.pixels += r.pixels;
				merged = true;
			} else {
				next.push( { ...r } );
			}
		}
		regions = next;
	}
	return { W, H, mask, changed, suppressed, regions: regions.map( ( r ) => ( { box: [ r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1 ], pixels: r.pixels } ) ) };
}

// Hash of an image's pixels inside a box, so a ledger row can pin exactly which before and after
// it approves.
function cropHash( img, [ x, y, w, h ] ) {
	const parts = [];
	for ( let yy = y; yy < y + h; yy++ ) {
		if ( yy >= img.height ) {
			parts.push( 'out' );
			continue;
		}
		const x0 = Math.min( x, img.width );
		const x1 = Math.min( x + w, img.width );
		parts.push( img.data.subarray( ( yy * img.width + x0 ) * 4, ( yy * img.width + x1 ) * 4 ).toString( 'base64' ), String( x + w - x1 ) );
	}
	return sha1( parts.join( '|' ) ).slice( 0, 16 );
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

const glob = ( pattern, value ) => new RegExp( `^${ String( pattern ?? '*' ).replace( /[.+^${}()|[\]\\]/g, '\\$&' ).replace( /\*/g, '.*' ).replace( /\?/g, '.' ) }$`, 's' ).test( String( value ?? '' ) );
const contains = ( o, i ) => o[ 0 ] <= i[ 0 ] && o[ 1 ] <= i[ 1 ] && o[ 0 ] + o[ 2 ] >= i[ 0 ] + i[ 2 ] && o[ 1 ] + o[ 3 ] >= i[ 1 ] + i[ 3 ];

// A row approves one difference record: one pixel region whose box it contains (before and after
// glob the crop hashes), one style property, one line, one byte counter.
export function matchRow( row, d ) {
	if ( UNAPPROVABLE.includes( d.kind ) || ( row.kind !== '*' && row.kind !== d.kind ) ) {
		return false;
	}
	if ( ! glob( row.route, d.route ) && ! glob( row.route, d.path ) ) {
		return false;
	}
	if ( ! glob( row.view, `${ d.view }/${ d.scheme }/${ d.auth }` ) ) {
		return false;
	}
	if ( d.kind === 'pixels' ) {
		const box = String( row.target ).split( ',' ).map( Number );
		if ( box.length !== 4 || box.some( Number.isNaN ) || ! contains( box, d.region ) ) {
			return false;
		}
	} else if ( ! glob( row.target, d.target ) ) {
		return false;
	}
	return glob( row.before, d.before ) && glob( row.after, d.after );
}

export function loadLedger( file ) {
	const rows = readJson( file, null );
	if ( ! Array.isArray( rows ) ) {
		throw new InputError( `${ file }: the ledger must be a JSON array.` );
	}
	rows.forEach( ( r, i ) => {
		for ( const f of [ 'route', 'view', 'kind', 'target', 'before', 'after', 'reason', 'approved_by' ] ) {
			const must = [ 'reason', 'approved_by' ].includes( f );
			if ( typeof r[ f ] !== 'string' || ( must && ! r[ f ].trim() ) ) {
				throw new InputError( `${ file } row ${ i }: "${ f }" must be a${ must ? ' non-empty' : '' } string.` );
			}
		}
		if ( r.kind !== '*' && ! KINDS.includes( r.kind ) ) {
			throw new InputError( `${ file } row ${ i }: unknown kind "${ r.kind }".` );
		}
	} );
	return rows;
}

// ---------------------------------------------------------------- inputs

function checkBuild( dir, build, expected, partial ) {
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
	const routes = [ ...new Set( expected.map( ( k ) => k.split( '/' )[ 0 ] ) ) ];
	for ( const k of expected ) {
		const j = readJson( path.join( root, `${ k }.json` ), null );
		if ( ! j || ! fs.existsSync( path.join( root, `${ k }.png` ) ) ) {
			problems.push( `${ build }: ${ k } missing` );
		} else if ( j.fingerprint !== m.fingerprint ) {
			problems.push( `${ build }: ${ k } is stale (captured from a different site state)` );
		}
	}
	for ( const r of routes ) {
		if ( readJson( path.join( root, r, '_page.json' ), {} ).fingerprint !== m.fingerprint ) {
			problems.push( `${ build }: ${ r }/_page.json missing or stale` );
		}
	}
	if ( readJson( path.join( root, '_site', 'feed.json' ), {} ).fingerprint !== m.fingerprint ) {
		problems.push( `${ build }: _site/feed.json missing or stale` );
	}
	const priv = readJson( path.join( root, '_site', 'privacy.json' ), null );
	if ( ! partial && ( ! priv || priv.fingerprint !== m.fingerprint || priv.scope?.surfaces?.length !== 3 || ( m.auths.includes( 'in' ) && ! priv.scope.loggedIn ) ) ) {
		problems.push( `${ build }: _site/privacy.json missing, stale or narrower than the inventory` );
	}
	return { root, m, priv, problems };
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
// Chromium logs a permissions-policy line when the YouTube embed probes a blocked API; it comes and
// goes between identical runs.
const browserNoise = ( m ) => ! /^Permissions policy violation:/.test( m );
const median = ( xs ) => {
	const v = xs.filter( ( x ) => x != null ).sort( ( p, q ) => p - q );
	return v.length ? ( v.length % 2 ? v[ ( v.length - 1 ) / 2 ] : ( v[ v.length / 2 - 1 ] + v[ v.length / 2 ] ) / 2 ) : null;
};

// opts: dir, a, b, routes (the inventory's routes), shape ({ views, schemes, auths }: the full
// matrix unless the caller declares a smaller one), ledger, noise (repeat build name, 'none', or
// null for <a>-repeat when it exists), strictLab, partial (route names: diagnostic, not a gate).
export function diff( { dir, a, b, routes, shape = {}, ledger = [], noise = null, strictLab = false, partial = null, cropLimit = 150, log = console.log } ) {
	const { views = Object.keys( VIEWS ), schemes = SCHEMES, auths = AUTHS } = shape;
	const useRoutes = partial ? routes.filter( ( r ) => partial.includes( r.name ) ) : routes;
	const expected = inventory( useRoutes, views, schemes, auths );
	const A = checkBuild( dir, a, expected, !! partial );
	const B = checkBuild( dir, b, expected, !! partial );
	const problems = [ ...A.problems, ...B.problems ];
	if ( JSON.stringify( A.m.parts.env ) !== JSON.stringify( B.m.parts.env ) ) {
		problems.push( `environments differ: ${ JSON.stringify( A.m.parts.env ) } vs ${ JSON.stringify( B.m.parts.env ) }` );
	}
	const noiseBuild = noise === 'none' ? null : noise || ( b !== `${ a }-repeat` && fs.existsSync( path.join( dir, `${ a }-repeat`, 'manifest.json' ) ) ? `${ a }-repeat` : null );
	let R = null;
	if ( noiseBuild ) {
		R = checkBuild( dir, noiseBuild, expected, true );
		problems.push( ...R.problems );
		if ( R.m.fingerprint !== A.m.fingerprint ) {
			problems.push( `${ noiseBuild } isn't a repeat of ${ a }: ${ explainMismatch( A.m.parts, R.m.parts ).join( ', ' ) }` );
		}
		if ( noiseBuild === b ) {
			problems.push( `${ b } can't be both the candidate and the repeat` );
		}
	}
	if ( problems.length ) {
		throw new InputError( `Refusing to compare:\n  ${ problems.slice( 0, 25 ).join( '\n  ' ) }${ problems.length > 25 ? `\n  and ${ problems.length - 25 } more` : '' }` );
	}

	const outDir = path.join( dir, 'diffs', `${ a }--${ b }` );
	fs.mkdirSync( path.join( outDir, 'crops' ), { recursive: true } );
	const diffs = [];
	const pixelStats = [];
	const perf = [];
	let crops = 0;
	const push = ( base, kind, target, before, after, extra = {} ) => diffs.push( { ...base, kind, target, before: String( before ?? '' ), after: String( after ?? '' ), ...extra } );
	const lines = ( base, kind, la, lb ) => {
		const { removed, added } = orderedDiff( la.map( volatile ), lb.map( volatile ) );
		removed.forEach( ( r ) => push( base, kind, r.line, r.line, '', { at: r.at } ) );
		added.forEach( ( r ) => push( base, kind, r.line, '', r.line, { at: r.at } ) );
	};

	for ( const k of expected ) {
		const [ route, key ] = k.split( '/' );
		const [ view, ...rest ] = key.split( '-' );
		const auth = rest.pop();
		const scheme = rest.join( '-' );
		const ja = readJson( path.join( A.root, `${ k }.json` ) );
		const jb = readJson( path.join( B.root, `${ k }.json` ) );
		const base = { route, path: ja.path, view, scheme, auth };
		if ( ja.status !== jb.status ) {
			push( base, 'status', 'http', ja.status, jb.status );
		}
		const imgA = decodePng( fs.readFileSync( path.join( A.root, `${ k }.png` ) ) );
		const imgB = decodePng( fs.readFileSync( path.join( B.root, `${ k }.png` ) ) );
		const imgR = R ? decodePng( fs.readFileSync( path.join( R.root, `${ k }.png` ) ) ) : null;
		const evidence = evidenceFor( imgA, ja, imgR );
		const pd = comparePixels( imgA, imgB, evidence );
		pixelStats.push( { ...base, changed: pd.changed, suppressed: pd.suppressed, evidence: evidence ? evidence.size : 'over budget', regions: pd.regions.length, sizeA: [ imgA.width, imgA.height ], sizeB: [ imgB.width, imgB.height ] } );
		const regions = [ ...pd.regions ].sort( ( p, q ) => q.pixels - p.pixels );
		if ( regions.length > REGIONS_PER_CAPTURE ) {
			const rest2 = regions.splice( REGIONS_PER_CAPTURE - 1 );
			const x0 = Math.min( ...rest2.map( ( r ) => r.box[ 0 ] ) );
			const y0 = Math.min( ...rest2.map( ( r ) => r.box[ 1 ] ) );
			regions.push( { box: [ x0, y0, Math.max( ...rest2.map( ( r ) => r.box[ 0 ] + r.box[ 2 ] ) ) - x0, Math.max( ...rest2.map( ( r ) => r.box[ 1 ] + r.box[ 3 ] ) ) - y0 ], pixels: rest2.reduce( ( s, r ) => s + r.pixels, 0 ) } );
		}
		for ( const r of regions ) {
			let crop = null;
			if ( crops < cropLimit ) {
				crop = `crops/${ route }__${ key }__${ r.box.join( '-' ) }.png`;
				writeCrop( path.join( outDir, crop ), imgB, pd.mask, pd.W, r.box );
				crops++;
			}
			push( base, 'pixels', r.box.join( ',' ), cropHash( imgA, r.box ), cropHash( imgB, r.box ), { region: r.box, pixels: r.pixels, crop } );
		}
		for ( const name of new Set( [ ...Object.keys( ja.styles || {} ), ...Object.keys( jb.styles || {} ) ] ) ) {
			const la = ja.styles?.[ name ] || [];
			const lb = jb.styles?.[ name ] || [];
			for ( let i = 0; i < Math.max( la.length, lb.length ); i++ ) {
				const ea = la[ i ];
				const eb = lb[ i ];
				const sel = `${ name }[${ i }]`;
				if ( ! ea || ! eb ) {
					push( base, 'style', `${ sel }|element`, ea ? volatile( ea._el ) : '(none)', eb ? volatile( eb._el ) : '(none)' );
					continue;
				}
				if ( volatile( ea._el ) !== volatile( eb._el ) ) {
					push( base, 'style', `${ sel }|element`, volatile( ea._el ), volatile( eb._el ) );
				}
				// Properties are compared whether or not the element's identity changed.
				for ( const p of PROPS ) {
					if ( ! sameLength( ea[ p ], eb[ p ] ) ) {
						push( base, 'style', `${ sel } ${ volatile( eb._el ) }|${ p }`, ea[ p ], eb[ p ] );
					}
				}
			}
		}
		lines( base, 'outline', ja.outline || [], jb.outline || [] );
		lines( base, 'names', String( ja.names ).split( '\n' ), String( jb.names ).split( '\n' ) );
		lines( base, 'text', ja.textStyles || [], jb.textStyles || [] );
		lines( base, 'scroll', ja.scroll || [], jb.scroll || [] );
		lines( base, 'fonts', ja.fontFaces || [], jb.fontFaces || [] );
		lines( base, 'microformats', ja.microformats || [], jb.microformats || [] );
		lines( base, 'requests', ja.blocked || [], jb.blocked || [] );
		const focusLine = ( f ) => ( f ? `${ f.el } "${ f.name }" outline ${ f.outline } shadow ${ f.shadow } indicator ${ typeof f.indicatorPx !== 'number' ? f.indicatorPx : f.indicatorPx > 0 ? 'visible' : 'none' }` : '(no focus)' );
		lines( base, 'focus', ( ja.focus || [] ).map( focusLine ), ( jb.focus || [] ).map( focusLine ) );
		const paint = ( f ) => `${ f.sel }|${ f.declared }|${ f.painted?.map( ( p ) => p.family ).join( ', ' ) }`;
		lines( base, 'fonts', ( ja.fonts || [] ).map( paint ), ( jb.fonts || [] ).map( paint ) );
		for ( const f of ( jb.fonts || [] ).filter( ( x ) => x.fallback ) ) {
			push( base, 'font-fallback', f.sel, f.declared, f.painted?.map( ( p ) => p.family ).join( ', ' ) );
		}
		const themeLine = ( t ) => `data-theme ${ t?.dataTheme } toggle ${ t?.pressed } background ${ t?.background }`;
		if ( themeLine( ja.theme ) !== themeLine( jb.theme ) ) {
			push( base, 'theme', 'state', themeLine( ja.theme ), themeLine( jb.theme ) );
		}
		if ( ! jb.theme?.ok ) {
			push( base, 'theme-check', 'stored preference', '', ( jb.theme?.problems || [ 'no theme record' ] ).join( '; ' ) );
		}
		const { added } = orderedDiff( ( ja.errors || [] ).filter( browserNoise ), ( jb.errors || [] ).filter( browserNoise ) );
		added.forEach( ( r ) => push( base, 'console', r.line, '', r.line ) );
		for ( const t of [ 'css', 'js', 'font', 'cssFiles', 'jsFiles', 'fontFiles', 'inlineCss', 'inlineJs' ] ) {
			if ( ( ja.bytes?.[ t ] ?? 0 ) !== ( jb.bytes?.[ t ] ?? 0 ) ) {
				push( base, 'bytes', t, ja.bytes?.[ t ] ?? 0, jb.bytes?.[ t ] ?? 0, { delta: ( jb.bytes?.[ t ] ?? 0 ) - ( ja.bytes?.[ t ] ?? 0 ) } );
			}
		}
		perf.push( { ...base, lcpA: ja.lab?.lcp ?? null, lcpB: jb.lab?.lcp ?? null, clsA: ja.lab?.cls ?? null, clsB: jb.lab?.cls ?? null, bytesA: ja.bytes, bytesB: jb.bytes } );
	}

	// Lab LCP and CLS on the median of each route and view (6 captures: 3 schemes x 2 auth states).
	// LCP fails only with strictLab: identical builds crossed the LCP floor on 16 of 32 routes.
	const labMedians = [];
	for ( const rv of new Set( perf.map( ( p ) => `${ p.route } ${ p.view }` ) ) ) {
		const rows = perf.filter( ( p ) => `${ p.route } ${ p.view }` === rv );
		const base = { route: rows[ 0 ].route, path: rows[ 0 ].path, view: rows[ 0 ].view, scheme: '*', auth: '*' };
		const [ la, lb, ca, cb ] = [ 'lcpA', 'lcpB', 'clsA', 'clsB' ].map( ( k ) => median( rows.map( ( p ) => p[ k ] ) ) );
		labMedians.push( { ...base, lcpA: la, lcpB: lb, clsA: ca, clsB: cb } );
		if ( la !== null && ( lb === null || ( lb - la > LCP_FLOOR_MS && lb > la * ( 1 + LCP_FLOOR_SHARE ) ) ) ) {
			push( base, 'lcp', 'lab', Math.round( la ), lb === null ? 'missing' : Math.round( lb ), { advisory: ! strictLab } );
		}
		if ( ca !== null && ( cb === null || cb - ca > CLS_FLOOR ) ) {
			push( base, 'cls', 'lab', ca, cb === null ? 'missing' : cb );
		}
	}

	// Per route, logged out: head in order, and each single's feed item field by field.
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
		lines( base, 'head', splitHtml( pa.head ), splitHtml( pb.head ) );
		if ( r.single ) {
			if ( pa.feedStatus !== pb.feedStatus ) {
				push( base, 'status', 'feed', pa.feedStatus, pb.feedStatus );
			}
			feedFields( base, pa.feed, pb.feed );
		}
	}
	const site = { route: '_site', path: '/feed/', view: '*', scheme: '*', auth: 'out' };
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

	for ( const d of diffs ) {
		const row = ledger.findIndex( ( r ) => matchRow( r, d ) );
		d.approved = row > -1 ? row : null;
	}
	const unmatched = diffs.filter( ( d ) => d.approved === null && ! d.advisory );
	const report = { a, b, noise: noiseBuild, partial, strictLab, at: new Date().toISOString(), compared: expected.length, manifests: { [ a ]: { theme: A.m.parts.theme, env: A.m.parts.env }, [ b ]: { theme: B.m.parts.theme, env: B.m.parts.env } }, counts: countBy( diffs ), unmatchedCounts: countBy( unmatched ), diffs, pixelStats, labMedians, perf };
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
	out.push( `${ r.partial ? '**Partial diagnostic run, not a gate result.** ' : '' }${ r.compared } captures compared on ${ r.at.slice( 0, 10 ) }. ${ r.diffs.length } differences, ${ unmatched.length } failing${ r.strictLab ? '' : ' (lab LCP is advisory)' }. ${ r.noise ? `Baseline noise evidence from ${ r.noise } and ${ r.a }'s own alternates.` : `Baseline noise evidence from ${ r.a }'s own alternates only.` }`, '' );
	out.push( '| Build | Theme SHA | Theme version | Chromium | Scrollbar px |', '| --- | --- | --- | --- | --- |' );
	for ( const k of [ r.a, r.b ] ) {
		const m = r.manifests[ k ];
		out.push( `| ${ k } | ${ m.theme?.sha ?? 'n/a' } | ${ m.theme?.version ?? 'n/a' } | ${ m.env?.chromium } | ${ m.env?.scrollbar } |` );
	}
	out.push( '', '## Differences by kind', '', '| Kind | All | Failing |', '| --- | --- | --- |' );
	for ( const k of KINDS.filter( ( x ) => r.counts[ x ] ) ) {
		out.push( `| ${ k } | ${ r.counts[ k ] } | ${ r.unmatchedCounts[ k ] || 0 } |` );
	}
	const sup = r.pixelStats.filter( ( p ) => p.suppressed );
	out.push( '', `## Pixel noise`, '', `${ sup.length } comparisons suppressed ${ sup.reduce( ( s, p ) => s + p.suppressed, 0 ) } pixels in total, each showing a value the baseline itself showed at that pixel; at most 2500 per capture. ${ r.pixelStats.filter( ( p ) => p.evidence === 'over budget' ).length } captures had more baseline disagreement than that, so nothing was suppressed in them.`, '' );
	out.push( '## Lab LCP and CLS, median per route and view', '', '| Route | View | LCP ms | CLS |', '| --- | --- | --- | --- |' );
	for ( const m of r.labMedians ) {
		out.push( `| ${ m.route } | ${ m.view } | ${ fmt( m.lcpA && Math.round( m.lcpA ), m.lcpB && Math.round( m.lcpB ) ) } | ${ fmt( m.clsA, m.clsB ) } |` );
	}
	out.push( '', '## Bytes, logged out at 1280x800 light', '', 'Response body bytes and file counts (php -S sends no compression); inline CSS and JS in UTF-8 bytes.', '', '| Route | CSS | CSS files | JS | JS files | Font | Inline CSS | Inline JS |', '| --- | --- | --- | --- | --- | --- | --- | --- |' );
	for ( const p of r.perf.filter( ( x ) => x.view === '1280x800' && x.scheme === 'light' && x.auth === 'out' ) ) {
		const f = ( t ) => fmt( p.bytesA?.[ t ], p.bytesB?.[ t ] );
		out.push( `| ${ p.route } | ${ f( 'css' ) } | ${ f( 'cssFiles' ) } | ${ f( 'js' ) } | ${ f( 'jsFiles' ) } | ${ f( 'font' ) } | ${ f( 'inlineCss' ) } | ${ f( 'inlineJs' ) } |` );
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
			const s = `${ d.kind }|${ d.target }|${ d.before }|${ d.after }`;
			( seen.get( s ) || seen.set( s, { d, views: [] } ).get( s ) ).views.push( `${ d.view }/${ d.scheme }/${ d.auth }` );
		}
		out.push( '| Kind | Target | Before | After | Views |', '| --- | --- | --- | --- | --- |' );
		let shown = 0;
		for ( const { d, views } of seen.values() ) {
			if ( shown++ >= 40 ) {
				out.push( `| | ${ seen.size - 40 } more rows in report.json | | | |` );
				break;
			}
			out.push( `| ${ d.kind } | ${ cell( d.target ) } | ${ cell( d.before, 60 ) } | ${ cell( d.after, 60 ) } | ${ views.length > 3 ? `${ views.length } views` : views.join( ', ' ) }${ d.crop ? ` ([crop](${ d.crop }))` : '' } |` );
		}
		out.push( '' );
	}
	return out.join( '\n' ) + '\n';
}
