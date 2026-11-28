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

// The status a page should answer with: 404 for the front end's 404 route, 200 everywhere else.
const expectedStatus = ( row ) => ( row.surface.startsWith( 'front' ) && row.route === '404' ? 404 : 200 );

// What makes a run incomplete or untrustworthy, whoever owns the page: no pages, a wanted surface
// with no pages, a page that didn't load or answered with an unexpected status, and a focused
// control that paints no change at all (screenshots match).
export function runProblems( meta, results ) {
	const out = [];
	const at = ( r ) => `${ r.surface } ${ r.route } ${ r.width } ${ r.mode }`;
	if ( ! results.length ) {
		out.push( 'no pages ran' );
	}
	for ( const surface of meta.surfaces || [] ) {
		if ( results.length && ! results.some( ( r ) => r.surface === surface ) ) {
			out.push( `${ surface }: no pages ran` );
		}
	}
	for ( const r of results ) {
		if ( r.error ) {
			out.push( `${ at( r ) }: didn't load (${ r.error })` );
		} else if ( r.status !== expectedStatus( r ) ) {
			out.push( `${ at( r ) }: HTTP ${ r.status }, expected ${ expectedStatus( r ) }` );
		}
		for ( const f of r.failures || [] ) {
			if ( f.noVisibleChange ) {
				out.push( `${ at( r ) }: focus on \`${ f.selector }\` paints nothing (${ f.owner })` );
			}
		}
	}
	return out;
}

export function report( meta, results ) {
	const uniq = unique( results );
	const errors = results.filter( ( r ) => r.error );
	const problems = runProblems( meta, results );
	const themeOwned = uniq.filter( ( u ) => u.owner === 'theme' ).length;
	const lines = [];
	lines.push( `# Contrast and WCAG 2.2 AA sweep: ${ meta.label }`, '' );
	lines.push( `Target ${ meta.base }, theme commit \`${ meta.commit }\`, ${ meta.at }. axe tags: ${ meta.tags.join( ', ' ) }. ${ results.length } pages.`, '' );
	lines.push( `**${ themeOwned } unique theme-owned failures.** ${ uniq.length - themeOwned } unique failures owned elsewhere. ${ errors.length } pages didn't load. ${ problems.length } run problems.`, '' );
	if ( problems.length ) {
		lines.push( '## Run problems', '', 'Each one makes the sweep exit nonzero, whoever owns the page.', '' );
		problems.slice( 0, 200 ).forEach( ( x ) => lines.push( `- ${ cell( x ) }` ) );
		if ( problems.length > 200 ) {
			lines.push( `- and ${ problems.length - 200 } more in results.json` );
		}
		lines.push( '' );
	}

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
			const at = ( x ) => `${ x.source || '' }${ x.line ? ':' + x.line : '' } \`${ ( x.selector || '' ).slice( 0, 70 ) }\` ${ x.value ? '= ' + x.value : '' }`;
			const src = [ u.fgSource && at( u.fgSource ), u.bgSource && u.bgSource.owner !== 'user-agent' && `fill ${ at( u.bgSource ) }`, u.layoutSource && `layout ${ at( u.layoutSource ) }` ].filter( Boolean ).join( '; ' ) || u.note || '';
			const where = u.where.slice( 0, 4 ).join( ', ' ) + ( u.where.length > 4 ? ` +${ u.where.length - 4 }` : '' );
			lines.push( `| ${ u.surface } | ${ u.mode } | ${ u.check } | ${ u.sc || '' } | \`${ cell( u.selector ).slice( -110 ) }\` ${ cell( u.label || '' ).slice( 0, 30 ) } | ${ r2( u.ratio ) } | ${ u.required ?? '' } | ${ u.fg || '' } on ${ u.bg || '' } | ${ cell( src ) } | ${ cell( where ) } |` );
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
	const limits = new Map();
	for ( const r of results ) {
		for ( const l of r.limits || [] ) {
			const k = `${ r.surface }|${ l.replace( /: \d+ not measured$/, '' ).replace( /on \d+ covered/, 'on covered' ) }`;
			limits.set( k, ( limits.get( k ) || 0 ) + 1 );
		}
	}
	lines.push( '', '### Coverage limits', '', 'What the sweep did not measure on these pages. Caps: ' + Object.entries( meta.caps || {} ).map( ( [ k, v ] ) => `${ k } ${ v }` ).join( ', ' ) + '.', '', '| Surface | Limit | Pages |', '| --- | --- | --- |' );
	[ ...limits.entries() ].sort().forEach( ( [ k, n ] ) => lines.push( `| ${ k.split( '|' ).join( ' | ' ) } | ${ n } |` ) );
	if ( ! limits.size ) {
		lines.push( '| (none) | | |' );
	}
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
	return { markdown: lines.join( '\n' ), themeOwned, errors: errors.length, problems, uniq };
}
