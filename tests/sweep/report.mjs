// Markdown report and exit code for `npm run sweep`. One row per unique failure: the same check on
// the same selector in the same mode counts once, with the routes, widths and logins it showed up on.
//
// Each failure gets a status. `theme`: the theme owns it. `unresolved`: no owner could be found.
// Third-party failures (core, a plugin, post content) are `reviewed` when an entry in the baseline
// matches its owner and that owner's version, surface, screen, mode, check and selector, and its
// ratio is no worse than the entry's; `worsened` when it is worse; `new` when no entry matches.
// Exit 1 on any theme, unresolved, new or worsened failure; else 2 on a run problem; else 0.
import fs from 'node:fs';
import { round2 } from './contrast.mjs';

const r2 = ( n ) => ( typeof n === 'number' ? round2( n ).toFixed( 2 ) : n ?? '' );
const cell = ( s ) => String( s ?? '' ).replace( /\|/g, '\\|' ).replace( /\n/g, ' ' );

const RANK = { theme: 0, unresolved: 1, worsened: 2, new: 3, reviewed: 4 };

export function unique( results ) {
	const map = new Map();
	for ( const row of results ) {
		for ( const f of row.failures || [] ) {
			const key = [ f.owner, row.surface.replace( /-logged-in$/, '' ), row.mode, f.check, f.selector, f.check.startsWith( 'axe:' ) && f.check !== 'axe:color-contrast' ? '' : r2( f.ratio ) ].join( '|' );
			if ( ! map.has( key ) ) {
				map.set( key, { ...f, surface: row.surface.replace( /-logged-in$/, '' ), mode: row.mode, where: new Set(), count: 0, inLight: true } );
			}
			const u = map.get( key );
			u.inLight = u.inLight && !! f.inLight;
			u.count++;
			u.where.add( `${ row.route }@${ row.width }${ row.logged ? '+admin' : '' }` );
			if ( f.status && ( ! u.status || RANK[ f.status ] < RANK[ u.status ] ) ) {
				u.status = f.status;
			}
		}
	}
	return [ ...map.values() ].map( ( u ) => ( { ...u, where: [ ...u.where ] } ) );
}

// The reviewed third-party exceptions. A missing file is an empty baseline.
export function loadBaseline( file ) {
	if ( ! file || ! fs.existsSync( file ) ) {
		return { entries: [] };
	}
	const data = JSON.parse( fs.readFileSync( file, 'utf8' ) );
	return { ...data, entries: data.entries || [] };
}

// The block editor's chrome keeps core's light scheme, so OS dark mode there is light mode for the
// baseline. Admin screens have the theme's dark mode: dark and dark-os are checked as themselves.
export const baselineMode = ( surface, mode ) => ( mode === 'dark-os' && surface === 'editor-chrome' ? 'light' : mode );

export const baselineKey = ( x ) => [ x.owner, x.version ?? '', x.surface, x.screen, x.mode, x.check, x.selector ].join( '|' );

// Status on every raw failure (see the top of this file); returns the baseline entries nothing
// matched, so a fixed or moved failure shows up as a stale entry.
// A third-party failure in a dark mode that fails the same way in light mode on the same page
// (owner, surface, route, width, check, selector), at a ratio no better in light than in dark,
// isn't the dark mode's doing.
// A dark-mode failure the theme's sheet is named for gets the light-mode owner back only when its
// cause is the same as in light mode, where the admin dark sheet is inert: the same element and
// check on the same page under a third-party owner, with the same colors, indicator and note (for
// a ratio-less failure), and a ratio no lower. The theme's rule was then only the declared source
// (ink under a plugin's 50% opacity). A cover or layout the sweep traced to the theme never moves,
// nor does any change of color, however small. Such failures carry ownerFrom: 'light'.
export function markInLight( results ) {
	const at = ( row, f, mode = row.mode ) => [ mode, f.owner, row.surface, row.route, row.width, row.logged, f.check, f.selector ].join( '|' );
	const where = ( row, f, mode = row.mode ) => [ mode, row.surface, row.route, row.width, row.logged, f.check, f.selector ].join( '|' );
	// Each dark mode against its light counterpart in the same run, where the admin dark sheet is
	// inert: dark and dark-os against light, forced colors with stored dark against stored light.
	const ref = { dark: 'light', 'dark-os': 'light', 'forced-colors-dark': 'forced-colors' };
	const light = new Map();
	const lightOwner = new Map();
	for ( const row of results ) {
		if ( row.mode === 'light' || row.mode === 'forced-colors' ) {
			( row.failures || [] ).forEach( ( f ) => {
				light.set( at( row, f ), f.ratio );
				if ( f.owner !== 'theme' && ! f.ownerUnresolved ) {
					lightOwner.set( where( row, f ), f );
				}
			} );
		}
	}
	for ( const row of results ) {
		if ( ! ref[ row.mode ] ) {
			continue;
		}
		for ( const f of row.failures || [] ) {
			const lf = f.owner === 'theme' && row.surface === 'admin-screen' && ! f.layoutSource && ! f.ownerBy && f.check !== 'focus-obscured' ? lightOwner.get( where( row, f, ref[ row.mode ] ) ) : null;
			if ( lf && sameCause( f, lf ) ) {
				f.owner = lf.owner;
				f.ownerFrom = 'light';
			}
			const k = at( row, f, ref[ row.mode ] );
			f.inLight = f.owner !== 'theme' && ! f.ownerUnresolved && light.has( k ) && ( typeof f.ratio !== 'number' || typeof light.get( k ) !== 'number' || light.get( k ) <= f.ratio + 0.01 );
		}
	}
}

// Two failures of one element have one cause when what the sweep recorded about them matches.
export function sameCause( f, lf ) {
	const same = ( k ) => ( f[ k ] ?? null ) === ( lf[ k ] ?? null );
	if ( ! [ 'fg', 'bg', 'indicator', 'note' ].every( same ) ) {
		return false;
	}
	return typeof f.ratio !== 'number' || typeof lf.ratio !== 'number' || f.ratio >= lf.ratio;
}

// Worse than its baseline entry: any lower ratio when the entry recorded other colors (a different
// cause, however small the change); otherwise lower by more than the 0.01 two runs of one page differ by.
export function worse( f, entry ) {
	if ( typeof entry.ratio !== 'number' || typeof f.ratio !== 'number' ) {
		return false;
	}
	const recolored = ( entry.fg && f.fg && entry.fg !== f.fg ) || ( entry.bg && f.bg && entry.bg !== f.bg );
	return recolored ? f.ratio < entry.ratio : f.ratio < entry.ratio - 0.01;
}

export function classify( meta, results, baseline ) {
	markInLight( results );
	const entries = new Map( ( baseline?.entries || [] ).map( ( e ) => [ baselineKey( e ), e ] ) );
	const used = new Set();
	for ( const row of results ) {
		for ( const f of row.failures || [] ) {
			if ( f.owner === 'theme' ) {
				f.status = 'theme';
				continue;
			}
			if ( f.ownerUnresolved ) {
				f.status = 'unresolved';
				continue;
			}
			const key = baselineKey( { owner: f.owner, version: meta.versions?.[ f.owner ] ?? null, surface: row.surface, screen: row.route, mode: baselineMode( row.surface, row.mode ), check: f.check, selector: f.selector } );
			const entry = entries.get( key );
			if ( ! entry ) {
				f.status = 'new';
				continue;
			}
			used.add( key );
			// Worse by more than the 0.01 two runs of the same page can differ by.
			f.status = worse( f, entry ) ? 'worsened' : 'reviewed';
		}
	}
	// Entries for a core or plugin version this run didn't see (the other fixture's core) aren't stale.
	return [ ...entries.entries() ].filter( ( [ k, e ] ) => ! used.has( k ) && ( meta.versions?.[ e.owner ] ?? null ) === ( e.version ?? null ) ).map( ( [ , e ] ) => e );
}

// The status a page should answer with: 404 for the front end's 404 route, 200 everywhere else.
const expectedStatus = ( row ) => ( row.surface.startsWith( 'front' ) && row.route === '404' ? 404 : 200 );

// What makes the evidence incomplete, whoever owns the page: no pages, a wanted surface with no
// pages, a page that didn't load or answered with an unexpected status, and a page a coverage cap
// cut short. A focused control that paints nothing is a failure (SC 2.4.7) with an owner, not this.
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
		for ( const c of r.cutoffs || [] ) {
			out.push( `${ at( r ) }: coverage cut short: ${ c }` );
		}
	}
	return out;
}

export function report( meta, results, baseline = { entries: [] } ) {
	const stale = classify( meta, results, baseline );
	const uniq = unique( results );
	const errors = results.filter( ( r ) => r.error );
	const problems = runProblems( meta, results );
	const counts = Object.fromEntries( Object.keys( RANK ).map( ( k ) => [ k, uniq.filter( ( u ) => u.status === k ).length ] ) );
	const blocking = counts.theme + counts.unresolved + counts.new + counts.worsened;
	const exitCode = blocking ? 1 : problems.length ? 2 : 0;
	const themeOwned = counts.theme;
	const darkThird = uniq.filter( ( u ) => ( u.mode === 'dark' || u.mode === 'dark-os' ) && u.owner !== 'theme' && u.status !== 'unresolved' );
	const sameInLight = darkThird.filter( ( u ) => u.inLight );
	const fromLight = uniq.filter( ( u ) => u.ownerFrom === 'light' );
	const lines = [];
	lines.push( `# Contrast and WCAG 2.2 AA sweep: ${ meta.label }`, '' );
	lines.push( `Target ${ meta.base }, theme commit \`${ meta.commit }\`, active theme \`${ meta.theme ?? 'unknown' }\`, ${ meta.at }. Versions: ${ Object.entries( meta.versions || {} ).map( ( [ k, v ] ) => `${ k } ${ v }` ).join( ', ' ) || 'unknown' }. axe tags: ${ meta.tags.join( ', ' ) }. ${ results.length } pages.`, '' );
	lines.push( `**Exit ${ exitCode }.** Unique failures: ${ counts.theme } theme-owned, ${ counts.unresolved } with no owner, ${ counts.new } new and ${ counts.worsened } worse third-party (exit 1 if any); ${ counts.reviewed } reviewed third-party in the baseline (listed, not blocking). ${ errors.length } pages didn't load. ${ problems.length } run problems (exit 2 if no failure blocks). ${ stale.length } baseline entries matched nothing.`, '' );
	if ( darkThird.length ) {
		lines.push( `Dark modes: ${ darkThird.length } unique third-party failures, ${ sameInLight.length } of them also failing in light mode on the same page at the same or a lower ratio (listed under "Third-party failures also in light"); ${ darkThird.length - sameInLight.length } only in a dark mode.`, '' );
	}
	if ( problems.length ) {
		lines.push( '## Run problems', '', 'Each one means the evidence is incomplete, whoever owns the page.', '' );
		problems.slice( 0, 200 ).forEach( ( x ) => lines.push( `- ${ cell( x ) }` ) );
		if ( problems.length > 200 ) {
			lines.push( `- and ${ problems.length - 200 } more in results.json` );
		}
		lines.push( '' );
	}

	// counts by surface, mode, owner and status
	const bySurface = new Map();
	for ( const u of uniq ) {
		const k = `${ u.surface }|${ u.mode }|${ u.owner }|${ u.status }`;
		bySurface.set( k, ( bySurface.get( k ) || 0 ) + 1 );
	}
	lines.push( '## Unique failures by surface, mode, owner and status', '', '| Surface | Mode | Owner | Status | Unique failures |', '| --- | --- | --- | --- | --- |' );
	[ ...bySurface.entries() ].sort().forEach( ( [ k, n ] ) => lines.push( `| ${ k.split( '|' ).join( ' | ' ) } | ${ n } |` ) );
	if ( ! bySurface.size ) {
		lines.push( '| (none) | | | | 0 |' );
	}
	lines.push( '' );

	const table = ( list ) => {
		lines.push( '| Status | Surface | Mode | Check | SC | Selector | Ratio | Needs | Colors (background from) | Set by | Seen on |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |' );
		for ( const u of list ) {
			const at = ( x ) => `${ x.source || '' }${ x.line ? ':' + x.line : '' } \`${ ( x.selector || '' ).slice( 0, 70 ) }\` ${ x.value ? '= ' + x.value : '' }`;
			const src = [ u.fgSource && at( u.fgSource ), u.bgSource && u.bgSource.owner !== 'user-agent' && `fill ${ at( u.bgSource ) }`, u.layoutSource && `layout ${ at( u.layoutSource ) }` ].filter( Boolean ).join( '; ' ) || u.note || '';
			const where = u.where.slice( 0, 4 ).join( ', ' ) + ( u.where.length > 4 ? ` +${ u.where.length - 4 }` : '' );
			lines.push( `| ${ u.status || '' } | ${ u.surface } | ${ u.mode } | ${ u.check } | ${ u.sc || '' } | \`${ cell( u.selector ).slice( -110 ) }\` ${ cell( u.label || '' ).slice( 0, 30 ) } | ${ r2( u.ratio ) } | ${ u.required ?? '' } | ${ u.fg || '' } on ${ u.bg || '' }${ u.bgFrom ? ` (${ cell( u.bgFrom ).slice( 0, 70 ) })` : '' } | ${ cell( src ) } | ${ cell( where ) } |` );
		}
		lines.push( '' );
	};
	const byOwner = new Map();
	uniq.forEach( ( u ) => byOwner.set( u.owner, [ ...( byOwner.get( u.owner ) || [] ), u ] ) );
	const order = [ 'theme', ...[ ...byOwner.keys() ].filter( ( o ) => o !== 'theme' ).sort() ];
	for ( const owner of order ) {
		const list = ( byOwner.get( owner ) || [] ).sort( ( a, b ) => RANK[ a.status ] - RANK[ b.status ] || ( a.surface + a.mode + a.check ).localeCompare( b.surface + b.mode + b.check ) );
		lines.push( `## Owner: ${ owner } (${ list.length })`, '' );
		if ( list.length ) {
			table( list );
		} else {
			lines.push( 'None.', '' );
		}
	}

	if ( fromLight.length ) {
		lines.push( '## Owner taken from light mode', '', 'Dark-mode failures the theme\'s sheet was named for that fail on the same element and check in light mode, under the owner shown and at a ratio no better than in dark.', '' );
		table( fromLight );
	}
	if ( sameInLight.length ) {
		lines.push( '## Third-party failures also in light', '', 'Dark-mode failures a core or plugin rule causes that fail the same way in light mode on the same page, at the same or a lower ratio there.', '' );
		table( sameInLight );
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
	const covered = results.filter( ( r ) => r.covered?.length ).slice( 0, 40 );
	if ( covered.length ) {
		lines.push( '', '### Covered controls', '', 'Hovered by forcing :hover on the control and its ancestors; the element on top is named.', '' );
		covered.forEach( ( r ) => lines.push( `- ${ r.surface } ${ r.route } ${ r.width } ${ r.mode }: ${ cell( r.covered.slice( 0, 6 ).join( '; ' ) ) }${ r.covered.length > 6 ? ` and ${ r.covered.length - 6 } more` : '' }` ) );
	}
	if ( stale.length ) {
		lines.push( '', '### Baseline entries that matched nothing', '', 'Fixed, moved or on a version this run did not see. Remove them from the baseline once confirmed.', '' );
		stale.slice( 0, 60 ).forEach( ( e ) => lines.push( `- ${ e.owner } ${ e.version ?? '' } ${ e.surface } ${ e.screen } ${ e.mode } ${ e.check } \`${ cell( e.selector ).slice( -100 ) }\`` ) );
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
	return { markdown: lines.join( '\n' ), themeOwned, counts, exitCode, errors: errors.length, problems, uniq, stale, darkThird: darkThird.length, sameInLight: sameInLight.length, fromLight: fromLight.length };
}
