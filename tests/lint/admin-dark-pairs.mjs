// `npm run lint:admin-dark`: the contract of assets/css/admin-dark.css (see the top of that file).
//
//   node tests/lint/admin-dark-pairs.mjs [file.css ...]   (default: assets/css/admin-dark.css)
//
// Scope. Every selector starts with :root[data-cr-admin-scheme="dark"] body.cr-admin-dark, the
// dark scheme on an allowlisted screen (more classes on body narrow it further), so light mode
// and every other screen are untouched. No
// :where() and no other root: a selector that can match outside that scope is a violation.
// Tokens. No rule sets a --wp-* custom property: core's and plugins' colors stay theirs.
// Ink. A rule that sets `color`:
//   - leaves an opaque background color once its declarations are read as the cascade reads
//     them: !important beats normal, a later declaration beats an earlier one of the same
//     priority, and the background shorthand resets the color to its own or to transparent;
//   - targets leaf elements only: the subject of every selector names a text-level or control
//     element (LEAF_TAGS) or a core leaf class (LEAF_CLASSES), so no container hands its ink to
//     a box a third-party plugin prints inside it.
// Focus rings in the chrome. In #adminmenu and #wpadminbar core's ID selectors set a negative
// outline-offset (-1px on #adminmenu a:focus, -4px on the toolbar's items), which beats the
// ring rule's offset, so the ring is drawn on the element's own fill. Every fill a rule here
// paints on a focused item there must keep the ring that applies there at 3:1 or more.
// 0.7.176.1 failed all three: body.wp-admin { color } and .wrap p { color } with no fill, and no
// screen scope. Exit 1 on any violation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..', '..' );
export const SCOPE = ':root[data-cr-admin-scheme="dark"] body.cr-admin-dark';
const LEAF_TAGS = [ 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'label', 'legend', 'li', 'button', 'input', 'select', 'textarea', 'summary', 'span', 'strong', 'em', 'code', 'dt', 'dd', 'th', 'option' ];
// checkin-loading: Post Kinds' text-only status div on its check-in dashboard.
const LEAF_CLASSES = [ 'nav-tab', 'nav-tab-active', 'wp-heading-inline', 'displaying-num', 'count', 'button', 'page-title-action', 'ab-item', 'notice-dismiss', 'checkin-loading' ];
const LEAF_IDS = [ 'collapse-button' ];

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

// Declarations in order: { name, value, important }.
export function declarations( body ) {
	const out = [];
	for ( const part of strip( body ).split( ';' ) ) {
		const k = part.indexOf( ':' );
		if ( k > 0 ) {
			const raw = part.slice( k + 1 ).trim();
			out.push( { name: part.slice( 0, k ).trim().toLowerCase(), value: raw.replace( /\s*!important\s*$/i, '' ).trim(), important: /!important\s*$/i.test( raw ) } );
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

// The background color the cascade leaves: !important over normal, later over earlier.
export function effectiveFill( decls ) {
	let fill = null;
	for ( const d of decls ) {
		if ( d.name !== 'background-color' && d.name !== 'background' ) {
			continue;
		}
		if ( fill && fill.important && ! d.important ) {
			continue;
		}
		fill = d;
	}
	return fill ? fill.value : null;
}

function opaque( value, tokens ) {
	if ( ! value ) {
		return false;
	}
	const v = value.trim().toLowerCase();
	if ( /^(transparent|none|inherit|initial|unset|revert|revert-layer|currentcolor)$/.test( v ) ) {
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

// The compound the selector styles: its last one, with pseudo-classes and pseudo-elements set
// aside. Each alternative of an :is() subject counts on its own.
export function subjects( sel ) {
	let depth = 0;
	let start = 0;
	for ( let i = 0; i < sel.length; i++ ) {
		const ch = sel[ i ];
		depth += ( ch === '(' ) - ( ch === ')' );
		if ( ! depth && /[\s>+~]/.test( ch ) ) {
			start = i + 1;
		}
	}
	const last = sel.slice( start ).trim();
	const is = /^:is\((.*)\)(?::[\w-]+(?:\([^)]*\))?)*$/.exec( last );
	if ( is ) {
		return selectors( is[ 1 ] ).flatMap( subjects );
	}
	return [ last.replace( /::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?/g, '' ) ];
}

export function isLeaf( compound ) {
	const tag = ( /^([a-z][a-z0-9]*)/i.exec( compound ) || [] )[ 1 ];
	const classes = [ ...compound.matchAll( /\.([\w-]+)/g ) ].map( ( m ) => m[ 1 ] );
	const ids = [ ...compound.matchAll( /#([\w-]+)/g ) ].map( ( m ) => m[ 1 ] );
	return ( tag && LEAF_TAGS.includes( tag.toLowerCase() ) ) || classes.some( ( c ) => LEAF_CLASSES.includes( c ) ) || ids.some( ( id ) => LEAF_IDS.includes( id ) );
}

// More classes on body (a screen's own class) narrow the scope, so they count as inside it.
export const scoped = ( sel ) => sel.startsWith( SCOPE ) && /^(\.[\w-]+)*( |$)/.test( sel.slice( SCOPE.length ) );

const hexOf = ( value, tokens ) => {
	const v = String( value || '' ).trim().toLowerCase();
	const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec( v );
	if ( m ) {
		return tokens.has( m[ 1 ] ) ? hexOf( tokens.get( m[ 1 ] ), tokens ) : hexOf( m[ 2 ], tokens );
	}
	const h = /^#([0-9a-f]{6}|[0-9a-f]{3})$/.exec( v );
	return h ? ( h[ 1 ].length === 3 ? h[ 1 ].replace( /./g, '$&$&' ) : h[ 1 ] ) : null;
};
export function contrast( a, b ) {
	const lum = ( h ) => {
		const c = [ 0, 2, 4 ].map( ( i ) => parseInt( h.slice( i, i + 2 ), 16 ) / 255 ).map( ( v ) => ( v <= 0.04045 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 ) );
		return ( 0.2126 * c[ 0 ] ) + ( 0.7152 * c[ 1 ] ) + ( 0.0722 * c[ 2 ] );
	};
	const [ x, y ] = [ lum( a ), lum( b ) ].sort( ( p, q ) => q - p );
	return ( x + 0.05 ) / ( y + 0.05 );
}
const CHROME = [ 'adminmenu', 'wpadminbar' ];
// The ring color a :focus-visible rule sets (outline or outline-color), or null.
const ringOf = ( decls, tokens ) => {
	let ring = null;
	for ( const d of decls ) {
		if ( d.name === 'outline-color' ) {
			ring = hexOf( d.value, tokens ) || ring;
		} else if ( d.name === 'outline' ) {
			ring = d.value.split( /\s+(?![^(]*\))/ ).map( ( w ) => hexOf( w, tokens ) ).find( Boolean ) || ring;
		}
	}
	return ring;
};

export function chromeRings( css, file = 'admin-dark.css' ) {
	const all = rules( css );
	const tokens = new Map();
	for ( const r of all ) {
		for ( const d of declarations( r.body ) ) {
			if ( d.name.startsWith( '--' ) ) {
				tokens.set( d.name, d.value );
			}
		}
	}
	// Later rules win: the cascade's order for two !important rings of equal standing, and an
	// area ring (its selector names the area's id) outranks the page ring by specificity.
	let page = null;
	const area = {};
	for ( const r of all ) {
		const ring = ringOf( declarations( r.body ), tokens );
		if ( ! ring ) {
			continue;
		}
		for ( const s of selectors( r.selector ).filter( ( x ) => x.includes( ':focus-visible' ) ) ) {
			const ids = CHROME.filter( ( id ) => s.includes( `#${ id }` ) );
			if ( ids.length ) {
				ids.forEach( ( id ) => ( area[ id ] = ring ) );
			} else {
				page = ring;
			}
		}
	}
	const problems = [];
	for ( const r of all ) {
		const fill = hexOf( effectiveFill( declarations( r.body ) ), tokens );
		if ( ! fill ) {
			continue;
		}
		for ( const s of selectors( r.selector ) ) {
			if ( ! /:focus(?!-within)/.test( s ) ) {
				continue;
			}
			for ( const id of CHROME.filter( ( x ) => s.includes( `#${ x }` ) ) ) {
				const ring = area[ id ] || page;
				const ratio = ring ? contrast( ring, fill ) : 0;
				if ( ratio < 3 ) {
					problems.push( `${ file }:${ r.line } the focus ring in #${ id } (${ ring ? `#${ ring }` : 'none' }) is ${ ratio.toFixed( 2 ) }:1 on the focus fill #${ fill } it's inset onto (\`${ s.slice( 0, 90 ) }\`); 3:1 needed` );
				}
			}
		}
	}
	return problems;
}

export function lint( css, file = 'admin-dark.css' ) {
	const problems = [];
	const all = rules( css );
	const tokens = new Map();
	for ( const r of all ) {
		for ( const d of declarations( r.body ) ) {
			if ( d.name.startsWith( '--' ) ) {
				tokens.set( d.name, d.value );
			}
		}
	}
	for ( const r of all ) {
		const list = selectors( r.selector );
		const decls = declarations( r.body );
		const outside = list.filter( ( s ) => ! scoped( s ) );
		if ( outside.length ) {
			problems.push( `${ file }:${ r.line } \`${ outside[ 0 ].slice( 0, 100 ) }\` doesn't start with ${ SCOPE }, so it can style light mode or a screen outside the allowlist` );
		}
		const global = decls.filter( ( d ) => d.name.startsWith( '--wp-' ) );
		if ( global.length ) {
			problems.push( `${ file }:${ r.line } sets ${ global[ 0 ].name }: core's and plugins' tokens stay theirs` );
		}
		if ( ! decls.some( ( d ) => d.name === 'color' ) ) {
			continue;
		}
		if ( ! opaque( effectiveFill( decls ), tokens ) ) {
			problems.push( `${ file }:${ r.line } \`${ list[ 0 ].slice( 0, 100 ) }\` sets color without an opaque background winning in the same rule` );
		}
		const containers = list.filter( ( s ) => subjects( s ).some( ( c ) => ! isLeaf( c ) ) );
		if ( containers.length ) {
			problems.push( `${ file }:${ r.line } \`${ containers[ 0 ].slice( 0, 100 ) }\` sets color on a container, whose ink a third-party box inside it would inherit` );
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
		problems = problems.concat( lint( css, path.relative( root, f ) || f ), chromeRings( css, path.relative( root, f ) || f ) );
	}
	problems.forEach( ( p ) => console.log( `FAIL ${ p }` ) );
	console.log( `admin-dark-pairs: ${ count } rules, ${ problems.length } violations` );
	process.exit( problems.length ? 1 : 0 );
}
