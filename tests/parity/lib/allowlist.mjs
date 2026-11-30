// Allowlist: written exceptions to parity, each with an owner, a reason, a date and an expiry.
import fs from 'node:fs';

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
	}
	return { entries, problems };
}

const subjectMatches = ( pattern, id ) => pattern === '*' || pattern === id || ( pattern.endsWith( '*' ) && id.startsWith( pattern.slice( 0, -1 ) ) );

// A difference is allowed when one entry matches its scope, subject, key, property or class, and both values.
export function allowed( entries, subjectId, diff ) {
	// A quarantined subject: every difference is recorded as allowed by that entry, never dropped.
	const q = entries.find( ( e ) => e.scope === 'quarantine' && e.subject === subjectId );
	if ( q ) return q;
	return entries.find( ( e ) => {
		if ( e.scope !== diff.scope || ! subjectMatches( e.subject, subjectId ) ) return false;
		if ( diff.scope === 'render' ) return e.kind === diff.kind && e.side === diff.side && e.count === diff.count && e.editor === diff.editor && e.front === diff.front;
		if ( diff.scope === 'context' ) return e.class === diff.class && e.editor === diff.editor && e.front === diff.front;
		if ( diff.scope === 'style' ) return ( e.key === '*' || e.key === diff.key ) && e.property === diff.property && e.editor === diff.editor && e.front === diff.front;
		// Pixel: same failure kind; sizes must match exactly, a share or a region must stay at or under the entry's max.
		if ( e.kind !== diff.kind ) return false;
		if ( diff.kind === 'size-mismatch' ) return e.editor === diff.editor && e.front === diff.front;
		return typeof e.max === 'number' && diff.value <= e.max;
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
