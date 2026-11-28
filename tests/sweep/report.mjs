// Markdown report for `npm run sweep`. One row per unique failure: the same check on the same
// selector in the same mode counts once, with the routes, widths and logins it showed up on.
import { round2 } from './contrast.mjs';

const r2 = ( n ) => ( typeof n === 'number' ? round2( n ).toFixed( 2 ) : n ?? '' );
const cell = ( s ) => String( s ?? '' ).replace( /\|/g, '\\|' ).replace( /\n/g, ' ' );

export function unique( results ) {
	const map = new Map();
	for ( const row of results ) {
		for ( const f of row.failures || [] ) {
			const key = [ f.owner, row.surface.replace( /-logged-in$/, '' ), row.mode, f.check, f.selector, f.check.startsWith( 'axe:' ) && f.check !== 'axe:color-contrast' ? '' : r2( f.ratio ) ].join( '|' );
			if ( ! map.has( key ) ) {
				map.set( key, { ...f, surface: row.surface.replace( /-logged-in$/, '' ), mode: row.mode, where: new Set(), count: 0 } );
			}
			const u = map.get( key );
			u.count++;
			u.where.add( `${ row.route }@${ row.width }${ row.logged ? '+admin' : '' }` );
		}
	}
	return [ ...map.values() ].map( ( u ) => ( { ...u, where: [ ...u.where ] } ) );
}

export function report( meta, results ) {
	const uniq = unique( results );
	const errors = results.filter( ( r ) => r.error );
	const themeOwned = uniq.filter( ( u ) => u.owner === 'theme' ).length;
	const lines = [];
	lines.push( `# Contrast and WCAG 2.2 AA sweep: ${ meta.label }`, '' );
	lines.push( `Target ${ meta.base }, theme commit \`${ meta.commit }\`, ${ meta.at }. axe tags: ${ meta.tags.join( ', ' ) }. ${ results.length } pages.`, '' );
	lines.push( `**${ themeOwned } unique theme-owned failures.** ${ uniq.length - themeOwned } unique failures owned elsewhere. ${ errors.length } pages didn't load.`, '' );

	// counts by surface, mode and owner
	const counts = new Map();
	for ( const u of uniq ) {
		const k = `${ u.surface }|${ u.mode }|${ u.owner }`;
		counts.set( k, ( counts.get( k ) || 0 ) + 1 );
	}
	lines.push( '## Unique failures by surface, mode and owner', '', '| Surface | Mode | Owner | Unique failures |', '| --- | --- | --- | --- |' );
	[ ...counts.entries() ].sort().forEach( ( [ k, n ] ) => lines.push( `| ${ k.split( '|' ).join( ' | ' ) } | ${ n } |` ) );
	if ( ! counts.size ) {
		lines.push( '| (none) | | | 0 |' );
	}
	lines.push( '' );

	const table = ( list ) => {
		lines.push( '| Surface | Mode | Check | SC | Selector | Ratio | Needs | Colors | Set by | Seen on |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |' );
		for ( const u of list ) {
			const src = u.fgSource ? `${ u.fgSource.source || '' }${ u.fgSource.line ? ':' + u.fgSource.line : '' } \`${ ( u.fgSource.selector || '' ).slice( 0, 70 ) }\` ${ u.fgSource.value ? '= ' + u.fgSource.value : '' }` : u.note || '';
			const where = u.where.slice( 0, 4 ).join( ', ' ) + ( u.where.length > 4 ? ` +${ u.where.length - 4 }` : '' );
			lines.push( `| ${ u.surface } | ${ u.mode } | ${ u.check } | ${ u.sc || '' } | \`${ cell( u.selector ).slice( 0, 90 ) }\` ${ cell( u.label || '' ).slice( 0, 30 ) } | ${ r2( u.ratio ) } | ${ u.required ?? '' } | ${ u.fg || '' } on ${ u.bg || '' } | ${ cell( src ) } | ${ cell( where ) } |` );
		}
		lines.push( '' );
	};
	const byOwner = new Map();
	uniq.forEach( ( u ) => byOwner.set( u.owner, [ ...( byOwner.get( u.owner ) || [] ), u ] ) );
	const order = [ 'theme', ...[ ...byOwner.keys() ].filter( ( o ) => o !== 'theme' ).sort() ];
	for ( const owner of order ) {
		const list = ( byOwner.get( owner ) || [] ).sort( ( a, b ) => ( a.surface + a.mode + a.check ).localeCompare( b.surface + b.mode + b.check ) );
		lines.push( `## Owner: ${ owner } (${ list.length })`, '' );
		if ( list.length ) {
			table( list );
		} else {
			lines.push( 'None.', '' );
		}
	}

	const review = new Map();
	for ( const row of results ) {
		for ( const r of row.review || [] ) {
			const k = `${ row.surface.replace( /-logged-in$/, '' ) }|${ r.check }`;
			review.set( k, ( review.get( k ) || 0 ) + ( r.count || 1 ) );
		}
	}
	lines.push( '## Needs review (not failures)', '', 'Text over an image, video or gradient: axe and this sweep can\'t compute a ratio there.', '', '| Surface | Check | Elements |', '| --- | --- | --- |' );
	[ ...review.entries() ].sort().forEach( ( [ k, n ] ) => lines.push( `| ${ k.split( '|' ).join( ' | ' ) } | ${ n } |` ) );
	lines.push( '' );

	lines.push( '## Coverage', '', '| Surface | Pages | Tab stops | Hovered | Visited |', '| --- | --- | --- | --- | --- |' );
	const cov = new Map();
	for ( const r of results ) {
		const c = cov.get( r.surface ) || { pages: 0, tab: 0, hover: 0, visited: 0 };
		c.pages++;
		c.tab += r.stats?.tabStops || 0;
		c.hover += r.stats?.hover || 0;
		c.visited += r.stats?.visited || 0;
		cov.set( r.surface, c );
	}
	[ ...cov.entries() ].forEach( ( [ s, c ] ) => lines.push( `| ${ s } | ${ c.pages } | ${ c.tab } | ${ c.hover } | ${ c.visited } |` ) );
	lines.push( '', `Routes swept: ${ meta.routes.map( ( r ) => `\`${ r.name }\` ${ r.path }${ r.aliases.length ? ` (also ${ r.aliases.join( ', ' ) })` : '' }` ).join( '; ' ) }.`, '' );
	lines.push( `Admin screens: ${ meta.adminScreens.map( ( a ) => `\`${ a[ 0 ] }\` (${ a[ 2 ] })` ).join( ', ' ) }.`, '' );
	if ( meta.skipped.length ) {
		lines.push( `Skipped: ${ meta.skipped.map( ( s ) => `\`${ s.name }\` (${ s.reason })` ).join( '; ' ) }.`, '' );
	}
	if ( errors.length ) {
		lines.push( '## Pages that did not load', '' );
		errors.forEach( ( e ) => lines.push( `- ${ e.surface } ${ e.route } ${ e.width } ${ e.mode }: ${ cell( e.error ) }` ) );
		lines.push( '' );
	}
	return { markdown: lines.join( '\n' ), themeOwned, errors: errors.length, uniq };
}
