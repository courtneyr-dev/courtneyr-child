// The gap ratchet: differences the recorded checkout already had, per subject and per view. An exact entry
// (a style or context difference) allows that difference only in a view it recorded, with the same observed
// values. A pixel gap is pinned (pins.mjs): its pixels and colors, never an area or a share. Every entry
// a full matrix doesn't use in a view it recorded is stale, and so is an unavailable entry whose surface
// came back.
export const viewOf = ( r ) => `${ r.viewport } ${ r.scheme }`;

// Never recorded: a run error, a font that failed or has no face, a missing or unusable surface, a masked
// or empty capture, and the pixel stage (recorded as pins by merge.mjs, not here).
const NOT_A_GAP = new Set( [ 'wrong-page', 'font-synthesized', 'font-failed', 'font-undeclared', 'mask-cap', 'no-unmasked-pixels', 'empty-capture', 'symbol-unresolved', 'image-unloaded', 'pinned', 'subject-missing', 'root-count', 'invalid-block', 'unstable', 'unpaired', 'ambiguous' ] );
export const unrecordable = ( f ) => f.scope === 'run' || NOT_A_GAP.has( f.kind );
const exact = ( f ) => ( f.scope === 'style' || f.scope === 'context' ) && ! unrecordable( f );

const what = ( f ) => f.property || f.class || f.kind;

// The pair failures recording can't turn into a gap: the record has to stop on any of them.
export function unusable( results ) {
	const out = [];
	for ( const r of results ) for ( const f of r.failures ) if ( unrecordable( f ) ) out.push( { subject: r.subject, view: viewOf( r ), failure: f } );
	return out;
}

// Several attempts of one matrix go in together. An exact difference whose values disagree between
// attempts, or that only some attempts showed, is pushed onto `conflicts` (it would fail one of them, or
// go stale), not recorded as it stands.
export function recordGaps( results, { checkout, date, expires = '2027-03-31', conflicts = [] } ) {
	const byKey = new Map();
	const ran = new Map(); // subject|view -> results
	const hits = new Map(); // entry key|view -> results that showed the exact difference
	for ( const r of results ) {
		const rv = `${ r.subject }|${ viewOf( r ) }`;
		ran.set( rv, ( ran.get( rv ) || 0 ) + 1 );
		const counted = new Set();
		const items = [ ...r.failures, ...( r.allowed || [] ).filter( ( a ) => String( a.entry ).startsWith( 'gap-' ) ) ];
		for ( const f of items ) {
			if ( ! exact( f ) ) continue;
			const k = [ r.subject, f.scope, f.key || '', what( f ), f.side || '' ].join( '|' );
			if ( ! byKey.has( k ) ) {
				byKey.set( k, {
					id: `gap-${ r.subject }-${ f.scope }-${ ( f.key ? `${ f.key }-` : '' ) + what( f ) }${ f.side ? `-${ f.side }` : '' }`.replace( /[^a-z0-9-]+/gi, '-' ).toLowerCase(),
					scope: f.scope,
					subject: r.subject,
					...( f.key ? { key: f.key } : {} ),
					...( f.scope === 'style' ? { kind: f.kind, ...( f.property ? { property: f.property } : {} ) } : {} ),
					...( f.scope === 'context' ? { class: f.class } : {} ),
					...( f.side ? { side: f.side } : {} ),
					views: {},
					owner: 'courtneyr-dev',
					reason: `Recorded from ${ checkout } on ${ date }. Fix it in the wave that owns this subject, then delete this entry.`,
					date,
					expires,
				} );
			}
			const entry = byKey.get( k );
			const view = viewOf( r );
			if ( ! counted.has( k ) ) counted.add( k ), hits.set( `${ k }|${ view }`, ( hits.get( `${ k }|${ view }` ) || 0 ) + 1 );
			const v = { editor: f.editor, front: f.front, ...( f.count !== undefined ? { count: f.count } : {} ) };
			const had = entry.views[ view ];
			if ( had && JSON.stringify( had ) !== JSON.stringify( v ) ) conflicts.push( { id: entry.id, view, values: [ had, v ] } );
			else entry.views[ view ] = v;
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

// Does a recorded exact gap entry allow this difference in this view? Pixel gaps never match here.
export function gapAllows( e, subjectId, diff, view ) {
	if ( e.scope === 'pixel' || diff.scope === 'pixel' || ! exact( diff ) ) return false;
	if ( e.subject !== subjectId || e.scope !== diff.scope || ( e.key || '' ) !== ( diff.key || '' ) ) return false;
	if ( what( e ) !== what( diff ) || ( e.side || '' ) !== ( diff.side || '' ) ) return false;
	if ( e.scope === 'style' && e.kind && e.kind !== diff.kind ) return false;
	const v = e.views?.[ view ];
	if ( ! v ) return false;
	return v.editor === diff.editor && v.front === diff.front && ( v.count === undefined || v.count === diff.count );
}

// Gap and unavailable entries with a view a result for that subject and view didn't use.
export function staleEntries( entries, results ) {
	const used = new Set();
	const ran = new Set();
	for ( const r of results ) {
		ran.add( `${ r.subject }|${ viewOf( r ) }` );
		for ( const a of r.allowed || [] ) {
			used.add( `${ a.entry }|${ viewOf( r ) }` );
			// A waived pinned check still read the gap's pins: the gap is in use.
			if ( a.gap ) used.add( `${ a.gap }|${ viewOf( r ) }` );
		}
	}
	// A view a flicker exclusion covers compares nothing, so no entry is expected to fire there.
	const flicker = new Set( entries.filter( ( e ) => e.scope === 'unavailable' && e.kind === 'flicker' ).flatMap( ( e ) => e.views.map( ( v ) => `${ e.subject }|${ v }` ) ) );
	const stale = [];
	for ( const e of entries ) {
		if ( ! String( e.id ).startsWith( 'gap-' ) && e.scope !== 'unavailable' ) continue;
		// A flicker exclusion needn't fire every run: the render sometimes matches by chance.
		if ( e.kind === 'flicker' ) continue;
		const views = Array.isArray( e.views ) ? e.views : Object.keys( e.views || {} );
		const left = views.filter( ( v ) => ran.has( `${ e.subject }|${ v }` ) && ! used.has( `${ e.id }|${ v }` ) && ! flicker.has( `${ e.subject }|${ v }` ) );
		if ( left.length ) stale.push( { ...e, staleViews: left } );
	}
	return stale;
}
