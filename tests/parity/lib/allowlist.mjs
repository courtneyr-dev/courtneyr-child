// Allowlist: written exceptions to parity, each with an owner, a reason, a date and an expiry.
//
// Three kinds of entry live in allowlist.json, and recorded gaps live in baseline-gaps.json:
// - Hand-written entries (scope context or style): editor chrome that holds in every view.
// - Quarantine: a pair that changes between identical runs. Each entry names its views and failure kinds
//   and bounds every kind (see BOUNDS): the side it cites, a largest share or area, the size change, or the
//   keys, properties and classes it covers. A failure outside the bounds fails.
// - Unavailable: a surface the parity site can't produce (a root or key missing on one side, a canvas that
//   never settles, a capture that never repeats). The pair is reported as excluded with its reason, never
//   as passed, and the entry goes stale when the surface comes back.
// Gap entries (baseline-gaps.json) match only a view they recorded, with its values; pixel gaps are pinned
// (pins.mjs) and checked in run.mjs, never here.
// - Waiver: a quarantine entry with `waiver` lifts the MAX_QUARANTINE_PCT cap and the NEVER rule for the
//   pinned check, for one subject in one view, until WAIVER_LAST_EXPIRY at the latest. It never matches in
//   allowed(), so the pinned gap is still checked; waived() accepts that check's failure only when every
//   pixel failure and every pin finding is one the entry names, at or under its recorded values.
import fs from 'node:fs';
import { gapAllows } from './ratchet.mjs';

const REQUIRED = [ 'id', 'scope', 'subject', 'owner', 'reason', 'date', 'expires' ];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = ( s ) => typeof s === 'string' && DATE.test( s ) && ! Number.isNaN( Date.parse( `${ s }T00:00:00Z` ) ) && new Date( `${ s }T00:00:00Z` ).toISOString().slice( 0, 10 ) === s;
// A quarantine bounds what it cites. A share over twice the 2% bar is not a flap of a known gap but a
// render that differs wholesale: that is an unavailable entry of kind flicker, reported as excluded.
export const MAX_QUARANTINE_PCT = 4;
const box = ( b ) => b && [ 'x', 'y', 'width', 'height' ].every( ( k ) => Number.isFinite( b[ k ] ) );

// Never waived by any entry: the pair has nothing comparable, or a check of the harness itself failed.
export const NEVER = new Set( [ 'wrong-page', 'font-synthesized', 'font-failed', 'font-undeclared', 'mask-cap', 'no-unmasked-pixels', 'empty-capture', 'symbol-unresolved', 'image-unloaded', 'pinned' ] );
// A missing or unusable surface: only an unavailable entry covers it (and a quarantine, for unstable).
export const SURFACE = new Set( [ 'subject-missing', 'root-count', 'invalid-block', 'unstable', 'unpaired', 'ambiguous' ] );

// What a quarantine may cover, and the bound each kind needs.
const BOUNDS = {
	'size-mismatch': ( b ) => Number.isFinite( b?.maxDeltaWidth ) && Number.isFinite( b?.maxDeltaHeight ),
	diff: ( b ) => Number.isFinite( b?.maxPct ) && b.maxPct <= MAX_QUARANTINE_PCT,
	region: ( b ) => Number.isFinite( b?.maxCssPx2 ) && box( b.within ),
	style: ( b ) => Array.isArray( b?.values ) && b.values.length && b.values.every( ( v ) => v && v.key && v.property && v.editor !== undefined && v.front !== undefined ),
	'painted-font': ( b ) => Array.isArray( b?.keys ) && b.keys.length,
	context: ( b ) => Array.isArray( b?.classes ) && b.classes.length,
	unstable: ( b ) => [ 'editor', 'front' ].includes( b?.side ),
};
const UNAVAILABLE = [ 'subject-missing', 'root-count', 'invalid-block', 'unstable', 'unpaired', 'ambiguous', 'flicker' ];

// Waivers (Courtney, 2026-12-05 3:35 p.m.): the latest expiry any waiver may carry, and the kinds it covers.
export const WAIVER_LAST_EXPIRY = '2027-01-15';
const WAIVER_KINDS = [ 'diff', 'region', 'pinned' ];
const sameBox = ( a, b ) => box( a ) && box( b ) && [ 'x', 'y', 'width', 'height' ].every( ( k ) => a[ k ] === b[ k ] );
const finite = ( ...v ) => v.every( ( x ) => Number.isFinite( x ) );

// What is wrong with a waiver entry, as a list; empty when it is well formed.
export function waiverProblems( e ) {
	const id = e.id || '(no id)';
	const out = [];
	if ( e.waiver?.cap !== true || e.waiver?.pinned !== true ) out.push( `${ id }: a waiver says what it lifts: waiver.cap and waiver.pinned, both true` );
	if ( typeof e.subject !== 'string' || ! e.subject || e.subject.includes( '*' ) ) out.push( `${ id }: a waiver names exactly one subject, no wildcard` );
	if ( ! Array.isArray( e.views ) || e.views.length !== 1 || typeof e.views[ 0 ] !== 'string' ) out.push( `${ id }: a waiver names exactly one view` );
	if ( typeof e.expires !== 'string' || ! realDate( e.expires ) || e.expires > WAIVER_LAST_EXPIRY ) out.push( `${ id }: a waiver expires on or before ${ WAIVER_LAST_EXPIRY }` );
	for ( const f of [ 'owner', 'reason', 'followUp' ] ) if ( typeof e[ f ] !== 'string' || ! e[ f ].trim() ) out.push( `${ id }: a waiver needs ${ f }` );
	if ( ! Array.isArray( e.kinds ) || e.kinds.length !== WAIVER_KINDS.length || ! WAIVER_KINDS.every( ( k ) => e.kinds.includes( k ) ) ) out.push( `${ id }: a waiver covers exactly ${ WAIVER_KINDS.join( ', ' ) }` );
	const b = e.bounds || {};
	if ( ! finite( b.diff?.maxPct ) ) out.push( `${ id }: a waiver needs bounds.diff.maxPct` );
	if ( ! finite( b.region?.maxCssPx2 ) || ! box( b.region?.bbox ) ) out.push( `${ id }: a waiver needs bounds.region: maxCssPx2 and the exact bbox it was seen at` );
	const p = b.pinned;
	if ( typeof p?.gap !== 'string' || ! [ 'editor', 'front' ].includes( p?.side ) || ! box( p?.component ) || ! finite( p?.maxMeanShift, p?.outside?.maxDiffPct, p?.outside?.maxCssPx2 ) ) out.push( `${ id }: a waiver needs bounds.pinned: gap, side, component, maxMeanShift and outside { maxDiffPct, maxCssPx2 }` );
	return out;
}

export function loadAllowlist( file, today = new Date().toISOString().slice( 0, 10 ) ) {
	const { entries = [] } = JSON.parse( fs.readFileSync( file, 'utf8' ) );
	const problems = [];
	const ids = new Set();
	for ( const e of entries ) {
		const id = e.id || '(no id)';
		for ( const f of REQUIRED ) if ( e[ f ] === undefined || e[ f ] === null || e[ f ] === '' ) problems.push( `${ id }: missing ${ f }` );
		if ( ids.has( e.id ) ) problems.push( `${ id }: duplicate id` );
		ids.add( e.id );
		if ( ! [ 'context', 'style', 'pixel', 'quarantine', 'unavailable' ].includes( e.scope ) ) problems.push( `${ id }: scope must be context, style, pixel, quarantine or unavailable` );
		for ( const f of [ 'date', 'expires' ] ) if ( ! realDate( e[ f ] ) ) problems.push( `${ id }: ${ f } must be a real YYYY-MM-DD date` );
		if ( typeof e.expires === 'string' && e.expires < today ) problems.push( `${ id }: expired on ${ e.expires }; review it, then renew or delete it` );
		if ( String( e.id ).startsWith( 'gap-' ) ) {
			if ( ! e.views || Array.isArray( e.views ) || ! Object.keys( e.views ).length ) problems.push( `${ id }: a gap entry records its values per view ({ "desktop light": … }); re-record it with merge.mjs --record-gaps` );
			if ( e.scope === 'pixel' && ( e.kind !== 'pinned' || Object.values( e.views || {} ).some( ( v ) => ! v?.dir || ! v?.shift || ! v?.size ) ) ) problems.push( `${ id }: a pixel gap is pinned (its pixels and colors, not an area or share); re-record it with merge.mjs --record-gaps` );
			if ( SURFACE.has( e.kind ) || e.scope === 'render' ) problems.push( `${ id }: a missing or unusable surface is never a recorded gap; write an unavailable entry with its reason` );
		}
		if ( e.waiver !== undefined ) {
			if ( e.scope !== 'quarantine' ) problems.push( `${ id }: only a quarantine entry carries a waiver` );
			else problems.push( ...waiverProblems( e ) );
			continue;
		}
		if ( e.scope === 'quarantine' ) {
			if ( ! Array.isArray( e.views ) || ! e.views.length || ! Array.isArray( e.kinds ) || ! e.kinds.length ) problems.push( `${ id }: a quarantine entry names its views and failure kinds` );
			for ( const k of e.kinds || [] ) {
				if ( ! BOUNDS[ k ] ) problems.push( `${ id }: quarantine covers only ${ Object.keys( BOUNDS ).join( ', ' ) }` );
				else if ( ! BOUNDS[ k ]( e.bounds?.[ k ] ) ) problems.push( `${ id }: quarantine kind ${ k } needs bounds.${ k } (${ k === 'unstable' ? 'side' : k === 'diff' ? `maxPct, at most ${ MAX_QUARANTINE_PCT }; a larger share is a flicker exclusion` : k === 'region' ? 'maxCssPx2 and the within box it was seen in' : k === 'size-mismatch' ? 'maxDeltaWidth and maxDeltaHeight' : k === 'context' ? 'classes' : k === 'style' ? 'values: each key, property, editor and front value' : 'keys' })` );
			}
		}
		if ( e.scope === 'unavailable' ) {
			if ( ! Array.isArray( e.views ) || ! e.views.length || ! UNAVAILABLE.includes( e.kind ) || ( e.kind !== 'flicker' && ! e.key ) ) problems.push( `${ id }: an unavailable entry names its views, key and kind (${ UNAVAILABLE.join( ', ' ) })` );
			if ( e.kind === 'flicker' ) continue;
			if ( [ 'unpaired', 'ambiguous' ].includes( e.kind ) ? ! ( Number.isInteger( e.editor ) && Number.isInteger( e.front ) ) : ! [ 'editor', 'front' ].includes( e.side ) ) problems.push( `${ id }: an unavailable ${ e.kind } names ${ [ 'unpaired', 'ambiguous' ].includes( e.kind ) ? 'its editor and front counts' : 'its side' }` );
		}
	}
	return { entries, problems };
}

const subjectMatches = ( pattern, id ) => pattern === '*' || pattern === id || ( pattern.endsWith( '*' ) && id.startsWith( pattern.slice( 0, -1 ) ) );
const deltas = ( d ) => {
	const [ ew, eh ] = String( d.editor ).split( '×' ).map( Number );
	const [ fw, fh ] = String( d.front ).split( '×' ).map( Number );
	return { w: Math.abs( ew - fw ), h: Math.abs( eh - fh ) };
};

const quarantineKind = ( d ) => ( d.scope === 'render' && d.kind === 'unstable' ? 'unstable' : d.scope === 'pixel' && [ 'size-mismatch', 'diff', 'region' ].includes( d.kind ) ? d.kind : d.scope === 'style' && [ 'style', 'painted-font' ].includes( d.kind ) ? d.kind : d.scope === 'context' ? 'context' : null );

// Is this difference inside the quarantine's bound for its kind?
function withinBounds( e, k, d ) {
	const b = e.bounds?.[ k ];
	if ( ! BOUNDS[ k ]?.( b ) ) return false;
	if ( k === 'unstable' ) return d.side === b.side;
	if ( k === 'diff' ) return typeof d.value === 'number' && d.value <= b.maxPct;
	if ( k === 'region' ) {
		// Inside the cited box, under the cited area, and that area below the whole element's.
		const r = d.bbox;
		const inside = r && r.x >= b.within.x && r.y >= b.within.y && r.x + r.width <= b.within.x + b.within.width && r.y + r.height <= b.within.y + b.within.height;
		return typeof d.value === 'number' && d.value <= b.maxCssPx2 && inside && Number.isFinite( d.areaCssPx2 ) && b.maxCssPx2 < d.areaCssPx2;
	}
	if ( k === 'size-mismatch' ) {
		const { w, h } = deltas( d );
		return w <= b.maxDeltaWidth && h <= b.maxDeltaHeight;
	}
	if ( k === 'style' ) return b.values.some( ( v ) => v.key === d.key && v.property === d.property && v.editor === d.editor && v.front === d.front );
	if ( k === 'painted-font' ) return b.keys.includes( d.key );
	if ( k === 'context' ) return b.classes.includes( d.class );
	return false;
}

function unavailableMatches( e, d ) {
	// A render that differs wholesale between runs: nothing in it is compared, so the pair is excluded.
	if ( e.kind === 'flicker' ) return [ 'style', 'context', 'pixel' ].includes( d.scope ) || ( d.scope === 'render' && d.kind === 'unstable' );
	if ( e.kind !== d.kind || ( e.key || 'root' ) !== ( d.key || 'root' ) ) return false;
	if ( [ 'unpaired', 'ambiguous' ].includes( d.kind ) ) return d.scope === 'style' && e.editor === d.editor && e.front === d.front;
	return d.scope === 'render' && e.side === d.side && ( e.count === undefined || e.count === d.count );
}

// Which entry allows this difference in this view, or null.
export function allowed( entries, subjectId, diff, view ) {
	if ( diff.scope === 'run' || NEVER.has( diff.kind ) ) return null;
	return entries.find( ( e ) => {
		// A waiver is applied after the pinned check (waived()), never here, so the pins are always read.
		if ( e.waiver !== undefined ) return false;
		if ( e.scope === 'unavailable' ) return e.subject === subjectId && e.views?.includes( view ) && unavailableMatches( e, diff );
		if ( e.scope === 'quarantine' ) {
			const k = quarantineKind( diff );
			return e.subject === subjectId && k !== null && e.kinds?.includes( k ) && e.views?.includes( view ) && withinBounds( e, k, diff );
		}
		if ( SURFACE.has( diff.kind ) || diff.scope === 'render' || diff.scope === 'pixel' ) return false;
		if ( e.views && ! Array.isArray( e.views ) ) return gapAllows( e, subjectId, diff, view );
		if ( e.scope !== diff.scope || ! subjectMatches( e.subject, subjectId ) ) return false;
		if ( diff.scope === 'context' ) return e.class === diff.class && e.editor === diff.editor && e.front === diff.front;
		// An entry that names a cause matches only a difference shown to have that cause.
		if ( diff.scope === 'style' ) return diff.kind === 'style' && ( e.key === '*' || e.key === diff.key ) && e.property === diff.property && e.editor === diff.editor && e.front === diff.front && ( ! e.cause || e.cause === diff.cause );
		return false;
	} ) || null;
}

// The waiver that accepts this failed pinned check, or null. failures: the pixel failures no quarantine
// took (diff, region); check: checkPins() of gapId's pins. Each failure and each pin finding must be one
// the entry names: the diff share at or under maxPct, the region at exactly its bbox and at or under its
// area, and only recolors of the named component on the named side, each channel's mean (to the 0.1
// checkPins reports) at or under maxMeanShift; new pixels outside the pins at or under the recorded ones.
export function waived( entries, subjectId, view, failures, gapId, check ) {
	if ( ! check || check.ok || ! Array.isArray( check.findings ) || ! check.findings.length || ! failures.length ) return null;
	return entries.find( ( e ) => {
		if ( e.scope !== 'quarantine' || e.waiver === undefined || waiverProblems( e ).length ) return false;
		if ( e.subject !== subjectId || e.views[ 0 ] !== view ) return false;
		const b = e.bounds;
		if ( b.pinned.gap !== gapId ) return false;
		const failureOk = ( d ) => d.scope === 'pixel' && ( d.kind === 'diff'
			? typeof d.value === 'number' && d.value <= b.diff.maxPct
			: d.kind === 'region' && typeof d.value === 'number' && d.value <= b.region.maxCssPx2 && sameBox( d.bbox, b.region.bbox ) );
		const findingOk = ( f ) => f.kind === 'recolor' && f.side === b.pinned.side && sameBox( f.bbox, b.pinned.component ) && Array.isArray( f.mean ) && f.mean.length === 3 && f.mean.every( ( m ) => Number.isFinite( m ) && Math.abs( m ) <= b.pinned.maxMeanShift );
		const outsideOk = finite( check.outside?.diffPct, check.outside?.cssPx2 ) && check.outside.diffPct <= b.pinned.outside.maxDiffPct && check.outside.cssPx2 <= b.pinned.outside.maxCssPx2;
		return failures.every( failureOk ) && check.findings.every( findingOk ) && outsideOk;
	} ) || null;
}

// What the pixel failures a quarantine left (left) become once gapId's pins are checked: allowed by the
// gap, allowed by a waiver (each record names the gap too, so the gap counts as used), or failures with
// a pinned failure added.
export function settlePinned( entries, subjectId, view, left, gapId, check ) {
	if ( check.ok ) return { allowed: left.map( ( d ) => ( { entry: gapId, ...d } ) ), failures: [], waived: null };
	const pinned = { scope: 'pixel', key: 'root', kind: 'pinned', editor: check.reasons.join( '; ' ), front: '' };
	const w = waived( entries, subjectId, view, left, gapId, check );
	if ( w ) return { allowed: [ ...left, pinned ].map( ( d ) => ( { entry: w.id, gap: gapId, ...d } ) ), failures: [], waived: w.id };
	return { allowed: [], failures: [ ...left, pinned ], waived: null };
}

// font-exceptions.json: a reviewed list of synthesized faces the published theme uses on purpose, each a
// family plus a style (italic or bold), with a reason and an enforced expiry. Nothing else excuses one.
export function loadFontExceptions( file, today = new Date().toISOString().slice( 0, 10 ) ) {
	const { entries = [] } = JSON.parse( fs.readFileSync( file, 'utf8' ) );
	const problems = [];
	for ( const e of entries ) {
		const id = `${ e.family || '(no family)' } ${ e.style || '(no style)' }`;
		if ( ! e.family || ! [ 'italic', 'bold' ].includes( e.style ) ) problems.push( `${ id }: a font exception names a family and a style (italic or bold)` );
		for ( const f of [ 'reason', 'owner' ] ) if ( ! e[ f ] ) problems.push( `${ id }: missing ${ f }` );
		for ( const f of [ 'date', 'expires' ] ) if ( ! realDate( e[ f ] ) ) problems.push( `${ id }: ${ f } must be a real YYYY-MM-DD date` );
		if ( realDate( e.expires ) && e.expires < today ) problems.push( `${ id }: expired on ${ e.expires }; review it, then renew or delete it` );
	}
	return { entries, problems };
}

// Synthesized faces ("family|style|key" from settleFonts) that no exception lists: each fails its side.
export function fontSynthesisFailures( synthesized, exceptions, side ) {
	const listed = ( s ) => {
		const [ family, style ] = s.split( '|' );
		return exceptions.some( ( e ) => e.family.toLowerCase() === family && e.style === style );
	};
	const left = synthesized.filter( ( s ) => ! listed( s ) );
	if ( ! left.length ) return [];
	const text = left.map( ( s ) => {
		const [ family, style, key ] = s.split( '|' );
		return `${ family } ${ style } synthesized (${ key })`;
	} ).join( '; ' );
	return [ { scope: 'render', key: 'root', kind: 'font-synthesized', side, editor: side === 'editor' ? text : '', front: side === 'front' ? text : '' } ];
}

// The pinned pixel gap for this subject, if any (baseline-gaps.json).
export const pixelGap = ( entries, subjectId ) => entries.find( ( e ) => e.scope === 'pixel' && e.kind === 'pinned' && e.subject === subjectId ) || null;

// Body classes present on one side only that a front-end stylesheet names: the front's CSS can key on
// them, so the editor has to match. Editor-only classes no front stylesheet names don't count.
export function contextDiffs( editorCtx, frontCtx ) {
	const named = new Set( frontCtx.referenced );
	const e = new Set( editorCtx.bodyClasses );
	const f = new Set( frontCtx.bodyClasses );
	const out = [];
	for ( const c of [ ...named ].sort() ) {
		if ( e.has( c ) !== f.has( c ) ) out.push( { scope: 'context', class: c, editor: e.has( c ) ? 'present' : 'absent', front: f.has( c ) ? 'present' : 'absent' } );
	}
	if ( editorCtx.dataTheme !== frontCtx.dataTheme ) out.push( { scope: 'context', class: 'html[data-theme]', editor: String( editorCtx.dataTheme ), front: String( frontCtx.dataTheme ) } );
	return out;
}
