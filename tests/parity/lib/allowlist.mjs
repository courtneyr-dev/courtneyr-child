// Allowlist: written exceptions to parity, each with an owner, a reason, a date and an expiry.
import fs from 'node:fs';
import { gapAllows } from './ratchet.mjs';

const REQUIRED = [ 'id', 'scope', 'subject', 'owner', 'reason', 'date', 'expires' ];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function loadAllowlist( file, today = new Date().toISOString().slice( 0, 10 ) ) {
	const { entries = [] } = JSON.parse( fs.readFileSync( file, 'utf8' ) );
	const problems = [];
	const ids = new Set();
	for ( const e of entries ) {
		for ( const f of REQUIRED ) if ( e[ f ] === undefined || e[ f ] === '' ) problems.push( `${ e.id || '(no id)' }: missing ${ f }` );
		if ( ids.has( e.id ) ) problems.push( `${ e.id }: duplicate id` );
		ids.add( e.id );
		if ( ! [ 'context', 'style', 'pixel', 'render', 'quarantine' ].includes( e.scope ) ) problems.push( `${ e.id }: scope must be context, style, pixel, render or quarantine` );
		for ( const f of [ 'date', 'expires' ] ) if ( e[ f ] && ! DATE.test( e[ f ] ) ) problems.push( `${ e.id }: ${ f } must be YYYY-MM-DD` );
		if ( e.expires && e.expires < today ) problems.push( `${ e.id }: expired on ${ e.expires }; review it, then renew or delete it` );
		if ( String( e.id ).startsWith( 'gap-' ) && ( ! e.views || Array.isArray( e.views ) || ! Object.keys( e.views ).length ) ) problems.push( `${ e.id }: a gap entry records its values per view ({ "desktop light": … }); re-record it with merge.mjs --record-gaps` );
		if ( e.scope === 'quarantine' && ( ! Array.isArray( e.views ) || ! e.views.length || ! Array.isArray( e.kinds ) || ! e.kinds.length ) ) problems.push( `${ e.id }: a quarantine entry names its views and failure kinds` );
		if ( e.scope === 'quarantine' && e.kinds?.some( ( k ) => ! QUARANTINABLE.has( k ) ) ) problems.push( `${ e.id }: quarantine covers only ${ [ ...QUARANTINABLE ].join( ', ' ) }` );
	}
	return { entries, problems };
}

const subjectMatches = ( pattern, id ) => pattern === '*' || pattern === id || ( pattern.endsWith( '*' ) && id.startsWith( pattern.slice( 0, -1 ) ) );

// What a quarantine may cover: unstable measurements, including which face painted and a capture that
// never repeated itself (unstable). Never a missing root or node, an ambiguous key,
// a render or run error, or a failed font.
const QUARANTINABLE = new Set( [ 'size-mismatch', 'diff', 'region', 'style', 'painted-font', 'context', 'unstable' ] );
const quarantineKind = ( d ) => ( d.scope === 'render' && d.kind === 'unstable' ? 'unstable' : d.scope === 'pixel' ? d.kind : d.scope === 'style' && [ 'style', 'painted-font' ].includes( d.kind ) ? d.kind : d.scope === 'context' ? 'context' : null );

// Which entry allows this difference in this view, or null. Run errors and failed fonts are never allowed.
// Gap entries (baseline-gaps.json) match only a view they recorded, with its values. Quarantine entries
// match only their subject, views and kinds. Hand-written entries (allowlist.json) describe editor
// chrome that holds in every view.
export function allowed( entries, subjectId, diff, view ) {
	if ( diff.scope === 'run' || diff.kind === 'font-failed' ) return null;
	return entries.find( ( e ) => {
		if ( e.scope === 'quarantine' ) {
			const k = quarantineKind( diff );
			return e.subject === subjectId && k !== null && e.kinds?.includes( k ) && e.views?.includes( view );
		}
		if ( e.views && ! Array.isArray( e.views ) ) return gapAllows( e, subjectId, diff, view );
		if ( e.scope !== diff.scope || ! subjectMatches( e.subject, subjectId ) ) return false;
		if ( diff.scope === 'render' ) return false;
		if ( diff.scope === 'context' ) return e.class === diff.class && e.editor === diff.editor && e.front === diff.front;
		// An entry that names a cause matches only a difference shown to have that cause.
		if ( diff.scope === 'style' ) return diff.kind === 'style' && ( e.key === '*' || e.key === diff.key ) && e.property === diff.property && e.editor === diff.editor && e.front === diff.front && ( ! e.cause || e.cause === diff.cause );
		return false;
	} ) || null;
}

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
