// The runner sweep's verdict, from a branch run and its control run: the same screens on the same
// runner with the theme's admin dark mode unhooked (boot.mjs --variant no-admin-dark).
//
//   node tests/sweep/ci/gate.mjs --set <name> --control <results.json> [--control ...]
//        [--baseline <file>] [--gone] [--fail-unused] [--write <out.json>] <branch results.json...>
//
// A failure is the theme's when the CSS trace names the theme, when the control run shows no
// failure for the same screen, mode, check, state and element, or when the control fails it at a
// better ratio (by more than 0.05), on a page that carries the theme's admin dark mode. The trace
// stays in the record as evidence, never as the verdict: a translucent fill hid the theme's
// backdrop from it (Search Kinds, run 46550612577). A page with none of it (no admin-dark.css,
// no scheme attribute, no body class) runs the same code in both runs; there the trace decides.
//
// Fails (exit 1) on: a theme-owned failure; an unowned failure no baseline waiver covers; a run
// problem in either run; a screen whose control is missing, didn't load, or was cut short.
// A waiver (baseline-gaps.json) covers a failure only on the screens it lists, with the same cause
// (colors, or the note) and a ratio no worse than the one recorded. Dated waivers cover findings
// through their expiry date in UTC. Third-party failures no waiver
// covers are reported, not gated. --gone reports unmatched screens. --fail-unused requires a
// complete comparison of each waiver’s screens and rejects rows that match none. --write writes
// the rows this run would need, for review.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identityProblem } from '../identity.mjs';
import { runProblems } from '../report.mjs';
import { normalizeSelector } from '../sweep.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );
const take = ( n, flag = false ) => {
	const out = [];
	for ( let i = args.indexOf( `--${ n }` ); i >= 0; i = args.indexOf( `--${ n }` ) ) {
		out.push( flag ? true : args[ i + 1 ] );
		args.splice( i, flag ? 1 : 2 );
	}
	return out;
};
const [ set ] = take( 'set' );
const controlFiles = take( 'control' );
const [ baselineFile = path.join( HERE, 'baseline-gaps.json' ) ] = take( 'baseline' );
const gone = take( 'gone', true ).length > 0;
const failUnused = take( 'fail-unused', true ).length > 0;
const [ write ] = take( 'write' );
const files = args;

export const classOf = ( f ) => ( f.owner === 'theme' && ! f.ownerUnresolved ? 'theme' : f.ownerUnresolved || ! f.owner ? 'unowned' : 'third-party' );
export const causeOf = ( f ) => ( f.fg && f.bg ? `${ f.fg } on ${ f.bg }` : String( f.note || '' ).replace( /\d+(?:\.\d+)?/g, 'N' ) );
const instanceKey = ( row, f ) => [ row.route, row.mode, f.check, f.state || '', normalizeSelector( f.selector ) ].join( '|' );

const problems = [];
const load = ( list, label ) => {
	const rows = [];
	for ( const file of list ) {
		try {
			rows.push( ...JSON.parse( fs.readFileSync( file, 'utf8' ) ).results );
		} catch ( e ) {
			problems.push( `${ label } ${ file }: ${ e.message }` );
		}
	}
	return rows;
};
const branch = load( files, 'branch' );
const control = load( controlFiles, 'control' );
if ( ! files.length ) {
	problems.push( 'no branch results files' );
}
if ( ! controlFiles.length ) {
	problems.push( 'no control run: theme attribution needs one' );
}
problems.push( ...runProblems( { surfaces: [ 'admin-screen' ] }, branch ) );
problems.push( ...runProblems( { surfaces: [ 'admin-screen' ] }, control ).map( ( p ) => `control: ${ p }` ) );

// Each branch screen needs its control: same route and mode, loaded, not cut short.
const controlRows = new Map( control.map( ( r ) => [ `${ r.route }|${ r.mode }`, r ] ) );
const controlled = new Set();
const compared = new Set();
for ( const r of branch ) {
	const c = controlRows.get( `${ r.route }|${ r.mode }` );
	if ( ! c ) {
		problems.push( `${ r.route } ${ r.mode }: no control row, so the theme's share of its failures is unknown` );
	} else if ( c.error || c.status !== 200 || ( c.cutoffs || [] ).length ) {
		problems.push( `${ r.route } ${ r.mode }: control incomplete (${ c.error || ( c.cutoffs || [] ).join( '; ' ) || `HTTP ${ c.status }` })` );
	} else {
		controlled.add( `${ r.route }|${ r.mode }` );
		if ( failUnused && ! r.error && r.status === 200 && ! ( r.cutoffs || [] ).length && ! identityProblem( r.path, r.identity ) && ! identityProblem( c.path, c.identity ) ) {
			compared.add( `${ r.route }|${ r.mode }` );
		}
	}
}
const inControl = new Map();
for ( const r of control ) {
	for ( const f of r.failures || [] ) {
		const k = instanceKey( r, f );
		const prev = inControl.get( k );
		inControl.set( k, typeof f.ratio === 'number' ? Math.min( prev ?? Infinity, f.ratio ) : prev ?? null );
	}
}

// Waivers: groups share a set, class and owner; each row is { mode, check, selector, screens,
// cause, ratio }.
const baseline = JSON.parse( fs.readFileSync( baselineFile, 'utf8' ) );
const today = new Date().toISOString().slice( 0, 10 );
const waivers = [];
for ( const [ group, g ] of Object.entries( baseline.groups || {} ) ) {
	if ( g.set !== set ) {
		continue;
	}
	for ( const w of g.rows || [] ) {
		if ( w.expires !== undefined ) {
			const date = new Date( w.expires );
			if ( typeof w.expires !== 'string' || ! Number.isFinite( date.getTime() ) || date.toISOString().slice( 0, 10 ) !== w.expires ) {
				problems.push( `invalid waiver expiry in ${ group } for ${ w.selector }: ${ w.expires }` );
				continue;
			}
		}
		waivers.push( { ...w, group, class: g.class, owner: g.owner, used: new Set() } );
	}
}
const waive = ( row, f, cls ) => {
	const sel = normalizeSelector( f.selector );
	const near = waivers.filter( ( w ) => w.class === cls && w.owner === ( f.owner || null ) && w.mode === row.mode && w.check === f.check && w.selector === sel );
	if ( ! near.length ) {
		return { ok: false, why: 'no waiver for this element and check' };
	}
	const why = [];
	for ( const w of near ) {
		if ( ! w.screens.includes( row.route ) ) {
			why.push( `waiver covers ${ w.screens.join( ', ' ) }, not ${ row.route }` );
		} else if ( w.cause !== causeOf( f ) ) {
			why.push( `cause ${ causeOf( f ) } isn't the waived ${ w.cause }` );
		} else if ( typeof w.ratio === 'number' && typeof f.ratio === 'number' && f.ratio < w.ratio - 0.01 ) {
			why.push( `${ f.ratio.toFixed( 2 ) }:1 is worse than the waived ${ w.ratio }:1` );
		} else if ( w.expires && w.expires < today ) {
			why.push( `waiver expired on ${ w.expires } UTC` );
		} else {
			w.used.add( row.route );
			return { ok: true };
		}
	}
	return { ok: false, why: why.join( '; ' ) };
};

const theme = [];
const unwaived = [];
const newThird = [];
const need = new Map();
for ( const r of branch ) {
	if ( ! controlled.has( `${ r.route }|${ r.mode }` ) ) {
		continue;
	}
	for ( const f of r.failures || [] ) {
		const k = instanceKey( r, f );
		const traced = classOf( f );
		const inC = inControl.has( k );
		const cRatio = inControl.get( k );
		const worse = inC && typeof cRatio === 'number' && typeof f.ratio === 'number' && f.ratio < cRatio - 0.05;
		const at = { route: r.route, mode: r.mode, check: f.check, state: f.state, selector: f.selector, ratio: f.ratio, fg: f.fg, bg: f.bg, trace: f.owner || null, bgLayers: f.bgLayers };
		// A page that carries none of the theme's admin dark mode (no admin-dark.css, no scheme
		// attribute, no body class: a third-party screen outside the allowlist) renders the same code
		// in both runs, so a difference there is the run's timing, not the theme.
		const themeFree = ! r.adminDarkScreen && ! r.adminScheme && ! ( r.themeSheets || [] ).length;
		if ( traced === 'theme' || ( ! themeFree && ( ! inC || worse ) ) ) {
			theme.push( { ...at, by: traced === 'theme' ? 'the CSS trace' : inC ? `worse than the control's ${ cRatio.toFixed( 2 ) }:1` : 'absent from the control run' } );
			continue;
		}
		const w = waive( r, f, traced );
		if ( ! w.ok ) {
			( traced === 'unowned' ? unwaived : newThird ).push( { ...at, why: w.why } );
		}
		const nk = [ traced, f.owner || null, r.mode, f.check, normalizeSelector( f.selector ), causeOf( f ) ].join( '|' );
		const n = need.get( nk ) || { class: traced, owner: f.owner || null, mode: r.mode, check: f.check, selector: normalizeSelector( f.selector ), cause: causeOf( f ), ratio: null, screens: new Set() };
		n.screens.add( r.route );
		if ( typeof f.ratio === 'number' ) {
			n.ratio = Math.min( n.ratio ?? Infinity, Math.round( f.ratio * 100 ) / 100 );
		}
		need.set( nk, n );
	}
}

if ( failUnused ) {
	for ( const w of waivers ) {
		const label = `waiver (${ w.group }) ${ w.mode } ${ w.check } ${ w.selector }`;
		const missing = w.screens.filter( ( screen ) => ! compared.has( `${ screen }|${ w.mode }` ) );
		if ( missing.length ) {
			problems.push( `${ label }: screens not compared: ${ missing.join( ', ' ) }` );
		} else if ( ! w.used.size ) {
			problems.push( `unused ${ label }: matched no finding` );
		}
	}
}

const show = ( x ) => `${ x.route } ${ x.mode } ${ x.check }${ x.state ? `:${ x.state }` : '' } \`${ String( x.selector ).slice( -100 ) }\`${ typeof x.ratio === 'number' ? ` ${ x.ratio.toFixed( 2 ) }:1` : '' }${ x.fg ? ` ${ x.fg } on ${ x.bg }` : '' }`;
console.log( `gate ${ set }: ${ branch.length } branch rows, ${ controlled.size } with a complete control; ${ theme.length } theme-owned, ${ unwaived.length } unowned without a waiver, ${ newThird.length } third-party without a waiver (reported), ${ problems.length } run problems` );
theme.forEach( ( x ) => console.log( `  FAIL theme-owned (${ x.by }; trace: ${ x.trace }): ${ show( x ) }${ x.bgLayers ? ` behind ${ x.bgLayers.join( ' < ' ) }` : '' }` ) );
unwaived.forEach( ( x ) => console.log( `  FAIL unowned, no waiver (${ x.why }): ${ show( x ) }` ) );
problems.forEach( ( p ) => console.log( `  FAIL run problem: ${ p }` ) );
newThird.slice( 0, 40 ).forEach( ( x ) => console.log( `  third-party, no waiver (${ x.why }): ${ show( x ) }` ) );
if ( newThird.length > 40 ) {
	console.log( `  and ${ newThird.length - 40 } more` );
}
if ( gone ) {
	const left = waivers.filter( ( w ) => w.screens.some( ( s ) => ! w.used.has( s ) ) );
	console.log( `gate ${ set }: ${ left.length } waivers with a screen nothing matched (fixed or moved; reported)` );
	left.slice( 0, 60 ).forEach( ( w ) => console.log( `  gone (${ w.group }): ${ w.mode } ${ w.check } \`${ w.selector.slice( -100 ) }\` on ${ w.screens.filter( ( s ) => ! w.used.has( s ) ).join( ', ' ) }` ) );
}
if ( write ) {
	const groups = {};
	for ( const n of need.values() ) {
		const g = `${ set } ${ n.class } ${ n.owner || 'none' }`;
		groups[ g ] = groups[ g ] || { set, class: n.class, owner: n.owner, reason: '', rows: [] };
		groups[ g ].rows.push( { mode: n.mode, check: n.check, selector: n.selector, screens: [ ...n.screens ].sort(), cause: n.cause, ratio: n.ratio } );
	}
	fs.writeFileSync( write, JSON.stringify( { groups, theme, unwaived, newThird, problems }, null, '\t' ) );
	console.log( `wrote ${ Object.keys( groups ).length } groups to ${ write }` );
}
process.exit( theme.length || unwaived.length || problems.length ? 1 : 0 );
