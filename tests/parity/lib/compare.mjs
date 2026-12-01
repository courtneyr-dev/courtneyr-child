// Computed-style comparator. Nodes pair by their data-parity-key and nothing else: a key on one side
// only, or a key that matched more than one node, is a failure, never a fallback to tag or class order.
const SIDES = [ 'top', 'right', 'bottom', 'left' ];

export const COLOR_PROPS = [ 'color', 'background-color', ...SIDES.map( ( s ) => `border-${ s }-color` ) ];
// painted-background: the composited color (or gradient over color) behind the node, read in capture.mjs.
export const EXACT_PROPS = [ 'font-family', 'font-weight', 'background-image', 'painted-background', 'display', 'position', 'vertical-align', ...SIDES.map( ( s ) => `border-${ s }-style` ) ];
export const LENGTH_PROPS = [ 'font-size', 'line-height',
	...SIDES.flatMap( ( s ) => [ `margin-${ s }`, `padding-${ s }`, `border-${ s }-width` ] ),
	'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius' ];
// transform is a matrix: its scale and rotation terms compare exactly, its translation as a length.
export const TRANSFORM_PROPS = [ 'transform' ];
export const PROPS = [ ...EXACT_PROPS, ...COLOR_PROPS, ...LENGTH_PROPS, ...TRANSFORM_PROPS ];
export const LENGTH_TOLERANCE_PX = 0.5;

const NUM = /-?\d*\.?\d+(?:e-?\d+)?/gi;
const TOKEN = /(-?\d*\.?\d+(?:e-?\d+)?)([a-z%]*)/gi;

// Compare two length values: same skeleton and units, px numbers within the tolerance, every other
// number (%, em, unitless) exact. A percentage of a wide box can move many px.
function lengthsMatch( a, b, tol ) {
	if ( a === b ) return true;
	if ( a.replace( NUM, '#' ) !== b.replace( NUM, '#' ) ) return false;
	const ta = [ ...a.matchAll( TOKEN ) ];
	const tb = [ ...b.matchAll( TOKEN ) ];
	if ( ta.length !== tb.length ) return false;
	return ta.every( ( m, i ) => m[ 2 ] === tb[ i ][ 2 ] && Math.abs( Number( m[ 1 ] ) - Number( tb[ i ][ 1 ] ) ) <= ( m[ 2 ] === 'px' ? tol : 1e-9 ) );
}

function transformsMatch( a, b, tol ) {
	if ( a === b ) return true;
	const m = ( v ) => /^matrix(3d)?\(([^)]*)\)$/.exec( v );
	const ma = m( a );
	const mb = m( b );
	if ( ! ma || ! mb || ma[ 1 ] !== mb[ 1 ] ) return false;
	const na = ma[ 2 ].split( ',' ).map( Number );
	const nb = mb[ 2 ].split( ',' ).map( Number );
	if ( na.length !== nb.length ) return false;
	const translation = na.length === 6 ? [ 4, 5 ] : [ 12, 13, 14 ];
	return na.every( ( v, i ) => Math.abs( v - nb[ i ] ) <= ( translation.includes( i ) ? tol : 1e-6 ) );
}

export function propertyMatches( prop, editor, front, tol = LENGTH_TOLERANCE_PX ) {
	if ( editor === undefined || front === undefined ) return editor === front;
	if ( LENGTH_PROPS.includes( prop ) ) return lengthsMatch( editor, front, tol );
	if ( TRANSFORM_PROPS.includes( prop ) ) return transformsMatch( editor, front, tol );
	return editor === front;
}

// editorNodes / frontNodes: { [key]: { count, styles: { [prop]: value } } } as probe() in capture.mjs
// returns them. Returns a list of differences; an empty list is a pass.
export function compareStyles( editorNodes, frontNodes, { props = PROPS, tol = LENGTH_TOLERANCE_PX } = {} ) {
	const diffs = [];
	const keys = [ ...new Set( [ ...Object.keys( editorNodes ), ...Object.keys( frontNodes ) ] ) ].sort();
	for ( const key of keys ) {
		const e = editorNodes[ key ];
		const f = frontNodes[ key ];
		if ( ! e || ! f || ! e.count || ! f.count ) {
			diffs.push( { key, kind: 'unpaired', editor: e?.count ?? 0, front: f?.count ?? 0 } );
			continue;
		}
		if ( e.count !== 1 || f.count !== 1 ) {
			diffs.push( { key, kind: 'ambiguous', editor: e.count, front: f.count } );
			continue;
		}
		for ( const prop of props ) {
			if ( ! propertyMatches( prop, e.styles[ prop ], f.styles[ prop ], tol ) ) {
				const d = { key, kind: 'style', property: prop, editor: e.styles[ prop ], front: f.styles[ prop ] };
				// Removing core's block wrapper class gives the front's value: the difference is core's, not the theme's.
				if ( prop === 'position' && e.positionWithoutWrapper !== undefined && e.positionWithoutWrapper === f.styles[ prop ] ) d.cause = 'core-wrapper';
				diffs.push( d );
			}
		}
	}
	return diffs;
}
