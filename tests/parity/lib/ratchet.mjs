// The gap ratchet: differences main already had, recorded per subject and per view. An entry allows a
// difference only in a view it recorded, with the same observed values; a pixel share or region may not
// exceed the value measured in that view. Entries a full matrix no longer uses are stale.
export const viewOf = ( r ) => `${ r.viewport } ${ r.scheme }`;
export const VALUE_KINDS = new Set( [ 'diff', 'region', 'mask-cap' ] );
// Never recorded: a run error or a font that failed to load is a fault, not a known gap.
const UNRECORDABLE = ( f ) => f.scope === 'run' || f.kind === 'font-failed';

const what = ( f ) => f.property || f.class || f.kind;

// Several attempts of one matrix go in together: a share or region keeps the highest value any attempt
// measured in a view. An exact difference whose values disagree between attempts, or that only some attempts
// showed, is pushed onto `conflicts` (it would fail one of them, or go stale), not recorded as it stands.
export function recordGaps( results, { sha, date, expires = '2027-03-31', conflicts = [] } ) {
	const byKey = new Map();
	const ran = new Map(); // subject|view -> results
	const hits = new Map(); // entry key|view -> results that showed the exact difference
	for ( const r of results ) {
		const rv = `${ r.subject }|${ viewOf( r ) }`;
		ran.set( rv, ( ran.get( rv ) || 0 ) + 1 );
		const counted = new Set();
		const items = [ ...r.failures, ...( r.allowed || [] ).filter( ( a ) => String( a.entry ).startsWith( 'gap-' ) ) ];
		for ( const f of items ) {
			if ( UNRECORDABLE( f ) ) continue;
			const k = [ r.subject, f.scope, f.key || '', what( f ), f.side || '' ].join( '|' );
			if ( ! byKey.has( k ) ) {
				byKey.set( k, {
					id: `gap-${ r.subject }-${ f.scope }-${ ( f.key ? `${ f.key }-` : '' ) + what( f ) }${ f.side ? `-${ f.side }` : '' }`.replace( /[^a-z0-9-]+/gi, '-' ).toLowerCase(),
					scope: f.scope,
					subject: r.subject,
					...( f.key ? { key: f.key } : {} ),
					...( f.scope === 'style' ? { kind: f.kind, ...( f.property ? { property: f.property } : {} ) } : {} ),
					...( f.scope === 'context' ? { class: f.class } : {} ),
					...( f.scope === 'pixel' || f.scope === 'render' ? { kind: f.kind } : {} ),
					...( f.side ? { side: f.side } : {} ),
					views: {},
					owner: 'courtneyr-dev',
					reason: `Pre-existing on main at ${ sha } when the parity harness landed (full matrix ${ date }). Fix it in the wave that owns this subject, then delete this entry.`,
					date,
					expires,
				} );
			}
			const entry = byKey.get( k );
			const view = viewOf( r );
			if ( f.scope === 'pixel' && VALUE_KINDS.has( f.kind ) ) {
				entry.views[ view ] = { max: Math.max( entry.views[ view ]?.max ?? 0, f.value ) };
			} else {
				if ( ! counted.has( k ) ) counted.add( k ), hits.set( `${ k }|${ view }`, ( hits.get( `${ k }|${ view }` ) || 0 ) + 1 );
				const v = { editor: f.editor, front: f.front, ...( f.count !== undefined ? { count: f.count } : {} ) };
				const had = entry.views[ view ];
				if ( had && JSON.stringify( had ) !== JSON.stringify( v ) ) conflicts.push( { id: entry.id, view, values: [ had, v ] } );
				else entry.views[ view ] = v;
			}
		}
	}
	for ( const [ hv, n ] of hits ) {
		const [ subject, , , , , view ] = hv.split( '|' );
		const of = ran.get( `${ subject }|${ view }` );
		if ( n < of ) {
			const k = hv.slice( 0, hv.lastIndexOf( '|' ) );
			conflicts.push( { id: byKey.get( k ).id, view, values: [ byKey.get( k ).views[ view ] ], shown: `${ n } of ${ of } attempts` } );
		}
	}
	const seen = new Map();
	return [ ...byKey.values() ].map( ( e ) => {
		const n = ( seen.get( e.id ) || 0 ) + 1;
		seen.set( e.id, n );
		return n > 1 ? { ...e, id: `${ e.id }-${ n }` } : e;
	} );
}

// Does a recorded gap entry allow this difference in this view?
export function gapAllows( e, subjectId, diff, view ) {
	if ( e.subject !== subjectId || e.scope !== diff.scope || ( e.key || '' ) !== ( diff.key || '' ) ) return false;
	if ( what( e ) !== what( diff ) || ( e.side || '' ) !== ( diff.side || '' ) ) return false;
	if ( e.scope === 'style' && e.kind && e.kind !== diff.kind ) return false;
	const v = e.views?.[ view ];
	if ( ! v ) return false;
	if ( diff.scope === 'pixel' && VALUE_KINDS.has( diff.kind ) ) return typeof v.max === 'number' && diff.value <= v.max;
	return v.editor === diff.editor && v.front === diff.front && ( v.count === undefined || v.count === diff.count );
}

// Gap entries with a recorded view that a result for that subject and view didn't use. Only exact
// differences (a style, context, render or size value) go stale this way: a share or region that drops
// under its bar in one run hasn't shown its gap is fixed, so those are left to idleEntries().
export function staleEntries( entries, results ) {
	return unused( entries.filter( ( e ) => ! ( e.scope === 'pixel' && VALUE_KINDS.has( e.kind ) ) ), results );
}

export function idleEntries( entries, results ) {
	return unused( entries.filter( ( e ) => e.scope === 'pixel' && VALUE_KINDS.has( e.kind ) ), results );
}

function unused( entries, results ) {
	const used = new Set();
	const ran = new Set();
	for ( const r of results ) {
		ran.add( `${ r.subject }|${ viewOf( r ) }` );
		for ( const a of r.allowed || [] ) used.add( `${ a.entry }|${ viewOf( r ) }` );
	}
	const stale = [];
	for ( const e of entries ) {
		if ( ! e.views || Array.isArray( e.views ) ) continue;
		const views = Object.keys( e.views ).filter( ( v ) => ran.has( `${ e.subject }|${ v }` ) && ! used.has( `${ e.id }|${ v }` ) );
		if ( views.length ) stale.push( { ...e, staleViews: views } );
	}
	return stale;
}
