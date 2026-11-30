// `npm run lint:admin-dark`: the ink contract of assets/css/admin-dark.css (see the top of that file).
//
//   node tests/lint/admin-dark-pairs.mjs [file.css ...]   (default: assets/css/admin-dark.css)
//
// Every selector is scoped to :root[data-cr-admin-scheme="dark"], so light mode stays core's admin.
// A rule that sets `color` passes when one of these holds for it:
//   - it also sets an opaque background-color (or background) in the same rule;
//   - every selector excludes light surfaces: its last compound carries
//     :not([data-cr-surface], [data-cr-surface] *), so a box a plugin painted, and everything
//     in it, keeps the plugin's ink or the one chosen for its fill;
//   - every selector stays inside core's chrome (the admin menu and toolbar), where no plugin
//     paints its own surface;
//   - its selector list is in ALLOWED below, with the reason.
// 0.7.176.1 failed the second test: body.wp-admin { color: var(--cr-admin-ink) } and
// .wrap p { color: ... } gave a plugin's white card ivory ink. Exit 1 on any violation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..', '..' );
const SCOPE = ':root[data-cr-admin-scheme="dark"]';
const EXCLUDE = ':not([data-cr-surface], [data-cr-surface] *)';
// A rule may also be the zero-specificity form :where(<scope> ...), which any plugin color beats.
const scoped = ( sel ) => sel.startsWith( SCOPE ) || sel.startsWith( `:where(${ SCOPE }` );
const CHROME_IDS = /^(adminmenu|adminmenuwrap|adminmenuback|wpadminbar|wp-toolbar|adminbarsearch|collapse-button|wp-admin-bar-[\w-]+)$/;

// Exact selector lists that set ink without a fill or the exclusion, and why that is safe.
export const ALLOWED = new Map( [
	[ ':where(:root[data-cr-admin-scheme="dark"] [data-cr-surface="light"])', 'the light surface itself: admin-surfaces.js marked it after measuring the fill the plugin painted, and this ink is chosen for that fill; with no specificity it yields to any color the plugin set' ],
	[ ':where(:root[data-cr-admin-scheme="dark"] [data-cr-surface="fill"])', 'a control a plugin filled in a color ivory reads best on, measured by admin-surfaces.js; with no specificity it yields to any color the plugin set' ],
] );

function strip( css ) {
	return css.replace( /\/\*[\s\S]*?\*\//g, '' );
}

// Top-level and @media-nested rules: { selector, body, line }.
export function rules( css ) {
	const out = [];
	const src = strip( css );
	const walk = ( text, offset ) => {
		let i = 0;
		while ( i < text.length ) {
			const open = text.indexOf( '{', i );
			if ( open < 0 ) {
				break;
			}
			let depth = 1;
			let j = open + 1;
			while ( j < text.length && depth ) {
				if ( text[ j ] === '{' ) {
					depth++;
				} else if ( text[ j ] === '}' ) {
					depth--;
				}
				j++;
			}
			const head = text.slice( i, open ).trim();
			const body = text.slice( open + 1, j - 1 );
			if ( head.startsWith( '@' ) ) {
				if ( /^@(media|supports|layer)/.test( head ) ) {
					walk( body, offset + open + 1 );
				}
			} else {
				out.push( { selector: head.replace( /\s+/g, ' ' ), body, line: src.slice( 0, offset + i ).split( '\n' ).length + ( text.slice( i, open ).match( /^\s*/ )[ 0 ].split( '\n' ).length - 1 ) } );
			}
			i = j;
		}
	};
	walk( src, 0 );
	return out;
}

export function declarations( body ) {
	const out = {};
	for ( const part of body.split( ';' ) ) {
		const k = part.indexOf( ':' );
		if ( k > 0 ) {
			out[ part.slice( 0, k ).trim().toLowerCase() ] = part.slice( k + 1 ).trim();
		}
	}
	return out;
}

// Split a selector list on top-level commas (not those inside :is() or :not()).
export function selectors( list ) {
	const out = [];
	let depth = 0;
	let cur = '';
	for ( const ch of list ) {
		if ( ch === '(' ) {
			depth++;
		} else if ( ch === ')' ) {
			depth--;
		}
		if ( ch === ',' && ! depth ) {
			out.push( cur.trim() );
			cur = '';
		} else {
			cur += ch;
		}
	}
	if ( cur.trim() ) {
		out.push( cur.trim() );
	}
	return out;
}

function opaque( value, tokens ) {
	if ( ! value ) {
		return false;
	}
	const v = value.replace( /!important/, '' ).trim().toLowerCase();
	if ( /^(transparent|none|inherit|initial|unset|revert|currentcolor)$/.test( v ) ) {
		return false;
	}
	const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec( v );
	if ( m ) {
		return tokens.has( m[ 1 ] ) ? opaque( tokens.get( m[ 1 ] ), tokens ) : !! m[ 2 ] && opaque( m[ 2 ], tokens );
	}
	if ( /^#([0-9a-f]{3}|[0-9a-f]{6})$/.test( v ) ) {
		return true;
	}
	const a = /^(?:rgba?|hsla?)\(([^)]*)\)$/.exec( v );
	if ( a ) {
		const parts = a[ 1 ].split( /[\s,/]+/ ).filter( Boolean );
		return parts.length < 4 || parseFloat( parts[ 3 ] ) >= 1;
	}
	// A shorthand background: opaque when its color part is.
	return v.split( /\s+/ ).some( ( w ) => w !== v && opaque( w, tokens ) );
}

const excludesLight = ( sel ) => sel.replace( /::?(before|after|placeholder|marker|selection)$/, '' ).endsWith( EXCLUDE );
const inChrome = ( sel ) => {
	if ( ! sel.startsWith( SCOPE ) ) {
		return false;
	}
	const rest = sel.slice( SCOPE.length );
	const ids = [ ...rest.matchAll( /#([\w-]+)/g ) ].map( ( m ) => m[ 1 ] );
	return ids.length > 0 && ids.every( ( id ) => CHROME_IDS.test( id ) ) && ! /\[data-cr-surface/.test( rest );
};

export function lint( css, file = 'admin-dark.css' ) {
	const problems = [];
	const all = rules( css );
	const tokens = new Map();
	for ( const r of all ) {
		for ( const [ k, v ] of Object.entries( declarations( r.body ) ) ) {
			if ( k.startsWith( '--' ) ) {
				tokens.set( k, v );
			}
		}
	}
	for ( const r of all ) {
		const list = selectors( r.selector );
		const unscoped = list.filter( ( s ) => ! scoped( s ) );
		if ( unscoped.length ) {
			problems.push( `${ file }:${ r.line } \`${ unscoped[ 0 ].slice( 0, 90 ) }\` is not scoped to ${ SCOPE }, so it would repaint light mode` );
		}
		const d = declarations( r.body );
		if ( ! ( 'color' in d ) ) {
			continue;
		}
		if ( opaque( d[ 'background-color' ], tokens ) || opaque( d.background, tokens ) ) {
			continue;
		}
		if ( ALLOWED.has( r.selector ) ) {
			continue;
		}
		const bad = list.filter( ( s ) => ! excludesLight( s ) && ! inChrome( s ) );
		if ( bad.length ) {
			problems.push( `${ file }:${ r.line } \`${ bad[ 0 ].slice( 0, 110 ) }\` sets color without a background in the same rule and without ${ EXCLUDE }: a plugin box painted light inside it gets this ink` );
		}
	}
	return problems;
}

if ( process.argv[ 1 ] && path.resolve( process.argv[ 1 ] ) === fileURLToPath( import.meta.url ) ) {
	const files = process.argv.slice( 2 ).length ? process.argv.slice( 2 ) : [ path.join( root, 'assets/css/admin-dark.css' ) ];
	let problems = [];
	let count = 0;
	for ( const f of files ) {
		const css = fs.readFileSync( f, 'utf8' );
		count += rules( css ).length;
		problems = problems.concat( lint( css, path.relative( root, f ) || f ) );
	}
	problems.forEach( ( p ) => console.log( `FAIL ${ p }` ) );
	console.log( `admin-dark-pairs: ${ count } rules, ${ problems.length } violations` );
	process.exit( problems.length ? 1 : 0 );
}
