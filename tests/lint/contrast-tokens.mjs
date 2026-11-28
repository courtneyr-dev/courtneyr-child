// `npm run lint:contrast`: the colors the theme's own rules pick must meet WCAG 2.2 AA in light,
// dark (the data-theme toggle) and dark from the OS setting.
//
// Tokens come from assets/css/tokens.css: the top-level :root blocks for light, the last
// :root[data-theme="dark"] block and the @media (prefers-color-scheme: dark) block for the two
// darks. A RULES entry names a selector exactly as it appears in a selector list; the check takes
// the last rule in the file that lists it and sets the property, resolves its var() chain in each
// scheme and measures it against the background token. A selector that is missing fails the run
// rather than skipping, so a rename can't quietly drop a check.
import { readFileSync, readdirSync } from 'node:fs';
import { ratio, parseColor, composite, round2 } from '../sweep/contrast.mjs';

const read = ( f ) => readFileSync( new URL( `../../${ f }`, import.meta.url ), 'utf8' ).replace( /\/\*[\s\S]*?\*\//g, '' );
const tokensCss = read( 'assets/css/tokens.css' );

function blockAt( css, open ) {
	let depth = 0;
	for ( let j = open; j < css.length; j++ ) {
		if ( css[ j ] === '{' ) {
			depth++;
		} else if ( css[ j ] === '}' && --depth === 0 ) {
			return css.slice( open + 1, j );
		}
	}
	return '';
}
const decls = ( body ) => Object.fromEntries( [ ...body.matchAll( /(--[\w-]+)\s*:\s*([^;]+);/g ) ].map( ( m ) => [ m[ 1 ], m[ 2 ].trim() ] ) );

function topLevelRoots( css ) {
	const out = {};
	let depth = 0;
	for ( let i = 0; i < css.length; i++ ) {
		if ( css[ i ] === '{' ) {
			if ( depth === 0 && /(^|[\s}]):root\s*$/.test( css.slice( Math.max( 0, i - 40 ), i ).replace( /\s+$/, ' ' ).trimEnd() ) ) {
				Object.assign( out, decls( blockAt( css, i ) ) );
			}
			depth++;
		} else if ( css[ i ] === '}' ) {
			depth--;
		}
	}
	return out;
}
function lastBlock( css, re ) {
	let m;
	let last = null;
	const g = new RegExp( re.source, 'g' );
	while ( ( m = g.exec( css ) ) ) {
		last = m;
	}
	return last ? blockAt( css, css.indexOf( '{', last.index ) ) : '';
}

const light = topLevelRoots( tokensCss );
// admin.css keeps its own tokens on #wpadminbar; the bar is the same in every scheme.
const adminCss = read( 'assets/css/admin.css' );
const adminOpen = adminCss.match( /(^|\})\s*#wpadminbar\s*\{/ );
const adminBar = adminOpen ? decls( blockAt( adminCss, adminOpen.index + adminOpen[ 0 ].length - 1 ) ) : {};
const SCHEMES = {
	light,
	dark: { ...light, ...decls( lastBlock( tokensCss, /:root\[data-theme="dark"\]\s*\{/ ) ) },
	// The first rule inside the media block: `:root:not([data-theme]), :root[data-theme="system"]`.
	'dark-os': ( () => {
		const media = tokensCss.indexOf( '{', tokensCss.search( /@media \(prefers-color-scheme: dark\)/ ) );
		return { ...light, ...decls( blockAt( tokensCss, tokensCss.indexOf( '{', media + 1 ) ) ) };
	} )(),
};

function resolve( value, tokens, depth = 0 ) {
	if ( depth > 20 ) {
		throw new Error( `var() loop at ${ value }` );
	}
	const m = value.match( /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/ );
	if ( ! m ) {
		return value.replace( /\s*!important$/, '' );
	}
	if ( tokens[ m[ 1 ] ] !== undefined ) {
		return resolve( tokens[ m[ 1 ] ], tokens, depth + 1 );
	}
	if ( m[ 2 ] ) {
		return resolve( m[ 2 ].trim(), tokens, depth + 1 );
	}
	throw new Error( `${ m[ 1 ] } is not defined` );
}
// The color inside a shorthand (`0 0 0 7px var(--cr-focus-halo)`, `2px solid var(--cr-ink)`).
function colorPart( value ) {
	const v = value.replace( /\s*!important$/, '' ).trim();
	const m = v.match( /var\(\s*--[\w-]+\s*(?:,(?:[^()]|\([^()]*\))*)?\)|#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/i );
	return m ? m[ 0 ] : v;
}
const color = ( value, tokens ) => {
	const c = parseColor( resolve( colorPart( value ), tokens ) );
	if ( ! c ) {
		throw new Error( `can't read ${ value } as a color` );
	}
	return c;
};

// The last rule in `file` whose selector list holds `selector` and sets `prop`: its value and
// its position among the file's rules.
function lastRule( file, selector, prop ) {
	const css = read( file );
	const norm = ( s ) => s.replace( /\s+/g, ' ' ).trim();
	let found = null;
	let index = -1;
	for ( const m of css.matchAll( /([^{}]+)\{([^{}]*)\}/g ) ) {
		index++;
		const sels = m[ 1 ].split( ',' ).map( norm );
		if ( ! sels.includes( norm( selector ) ) ) {
			continue;
		}
		const d = [ ...m[ 2 ].matchAll( new RegExp( `(?:^|;)\\s*${ prop }\\s*:\\s*([^;]+)`, 'g' ) ) ].pop();
		if ( d ) {
			found = { value: d[ 1 ].trim(), index };
		}
	}
	return found;
}
const ruleValue = ( file, selector, prop ) => lastRule( file, selector, prop )?.value || null;

// Token pairs every scheme must hold.
const PAIRS = [
	[ '--cr-ink', '--cr-surface', 4.5, 'body text' ],
	[ '--cr-link', '--cr-surface', 4.5, 'links' ],
	[ '--cr-link-hover', '--cr-surface', 4.5, 'hovered and focused links' ],
	[ '--cr-link-visited', '--cr-surface', 4.5, 'visited links' ],
	[ '--cr-focus-halo', '--cr-surface', 3, 'the focus ring halo' ],
	[ '--cr-band-link-hover', '--cr-surface', 4.5, 'hovered links in an ivory band' ],
];

// Theme rules that pick a color for a state; each was a sweep failure before its fix.
export const RULES = [
	// #391: header links hovered, focused or current turned marker orange, 2.38:1 on ivory.
	{ file: 'assets/css/components.css', selector: '.site-header__nav .wp-block-navigation-item__content:hover', prop: 'color', against: '--cr-surface', min: 4.5, sc: '1.4.3' },
	{ file: 'assets/css/components.css', selector: '.site-header__nav .wp-block-navigation-item__content:focus-visible', prop: 'color', against: '--cr-surface', min: 4.5, sc: '1.4.3' },
	{ file: 'assets/css/components.css', selector: '.site-header__nav .current-menu-item .wp-block-navigation-item__content', prop: 'color', against: '--cr-surface', min: 4.5, sc: '1.4.3' },
	// The header nav's blanket box-shadow: none stripped the ink halo from the menu button's ring (1.67:1).
	{ file: 'assets/css/components.css', selector: '.site-header__nav :focus-visible', prop: 'box-shadow', against: '--cr-surface', min: 3, sc: '1.4.11' },
	// Hard offset shadows and box-shadow: none replaced the halo on submit buttons, the 404 search
	// button and the kind chip link (1.39:1 to 1.75:1).
	{ file: 'assets/css/components.css', selector: 'body.single input[type="submit"]:focus-visible', prop: 'box-shadow', against: '--cr-surface', min: 3, sc: '1.4.11' },
	{ file: 'assets/css/components.css', selector: 'body.single-post[class*="kind-"].single .single-post__kind a:focus-visible', prop: 'box-shadow', against: '--cr-surface', min: 3, sc: '1.4.11' },
	{ file: 'assets/css/cr-404.css', selector: '.cr-404 .cr-404__search-card .wp-block-search__button:focus-visible', prop: 'box-shadow', against: '--cr-surface', min: 3, sc: '1.4.11' },
	// Ollie's field rule won over this one and drew a 1px peach border, 1.75:1 on white. The dark
	// schemes have their own, more specific :root[data-theme] rules in cr-zine.css.
	{ file: 'assets/css/cr-zine.css', selector: '.pkiw-zine-export.pkiw-zine-export input[type="date"]', prop: 'border', against: '--cr-white', min: 3, sc: '1.4.11', schemes: [ 'light' ] },
	// The admin bar search on the front end: 30% ivory measured 2.59:1 on the bar.
	{ file: 'assets/css/admin.css', selector: '#wpadminbar #adminbarsearch input.adminbar-input', prop: 'border', against: '--cr-admin-chrome', min: 3, sc: '1.4.11', tokens: 'adminBar' },
	// Its !important fill hides core's focus change, so the theme draws the ring.
	{ file: 'assets/css/admin.css', selector: '#wpadminbar #adminbarsearch input.adminbar-input:focus', prop: 'outline', against: '--cr-admin-chrome', min: 3, sc: '1.4.11', tokens: 'adminBar' },
];

const failures = [];
let checks = 0;
for ( const [ scheme, tokens ] of Object.entries( SCHEMES ) ) {
	const bgOf = ( t ) => composite( color( `var(${ t })`, tokens ), [ 255, 255, 255, 1 ] );
	for ( const [ fg, bg, min, what ] of PAIRS ) {
		checks++;
		const r = ratio( color( `var(${ fg })`, tokens ), bgOf( bg ) );
		if ( r < min ) {
			failures.push( `${ scheme }: ${ fg } on ${ bg } (${ what }) is ${ round2( r ) }:1, needs ${ min }:1` );
		}
	}
	for ( const rule of RULES ) {
		if ( rule.schemes && ! rule.schemes.includes( scheme ) ) {
			continue;
		}
		checks++;
		const t = rule.tokens === 'adminBar' ? { ...tokens, ...adminBar } : tokens;
		const value = ruleValue( rule.file, rule.selector, rule.prop );
		if ( ! value ) {
			failures.push( `${ scheme }: no rule in ${ rule.file } lists \`${ rule.selector }\` with ${ rule.prop } (renamed? update RULES)` );
			continue;
		}
		let r;
		try {
			r = ratio( color( value, t ), composite( color( `var(${ rule.against })`, t ), [ 255, 255, 255, 1 ] ) );
		} catch ( error ) {
			failures.push( `${ scheme }: \`${ rule.selector }\` ${ rule.prop }: ${ error.message }` );
			continue;
		}
		if ( r < rule.min ) {
			failures.push( `${ scheme }: \`${ rule.selector }\` ${ rule.prop }: ${ value } on ${ rule.against } is ${ round2( r ) }:1, needs ${ rule.min }:1 (SC ${ rule.sc })` );
		}
	}
}

// A button whose resting or :hover rule draws a box-shadow (the theme's hard offset shadows) needs
// its own :focus-visible halo that beats both, or a focused button, hovered or not, keeps the hard
// shadow and shows the yellow ring alone: 1.67:1 on ivory (the comment, homepage, newsletter and
// header search submits). Every theme sheet is scanned, so a new button with a hard shadow is
// checked without a RULES entry. A rule wins on !important, then specificity, then file order.
const splitList = ( s ) => s.split( /,(?![^()]*\))/ ).map( ( x ) => x.replace( /\s+/g, ' ' ).trim() ).filter( Boolean );
function specificity( sel ) {
	const add = ( x, y ) => x.map( ( v, k ) => v + y[ k ] );
	let extra = [ 0, 0, 0 ];
	let s = sel.replace( /:where\((?:[^()]|\([^()]*\))*\)/g, '' );
	s = s.replace( /:(?:not|is|has)\(((?:[^()]|\([^()]*\))*)\)/g, ( _, inner ) => {
		extra = add( extra, splitList( inner ).map( specificity ).sort( compareSpec ).pop() || [ 0, 0, 0 ] );
		return '';
	} );
	const attrs = s.match( /\[[^\]]*\]/g ) || [];
	s = s.replace( /\[[^\]]*\]/g, '' );
	const ids = ( s.match( /#[\w-]+/g ) || [] ).length;
	const classes = ( s.match( /\.[\w-]+|:(?!:)[\w-]+/g ) || [] ).length + attrs.length;
	const types = ( s.match( /(?:^|[\s>+~])[a-z][\w-]*|::[\w-]+/gi ) || [] ).length;
	return add( [ ids, classes, types ], extra );
}
function compareSpec( x, y ) {
	return x[ 0 ] - y[ 0 ] || x[ 1 ] - y[ 1 ] || x[ 2 ] - y[ 2 ];
}
const important = ( v ) => /!important\s*$/.test( v );
// Does declaration `a` (value, selector, index in its file) beat `b` for the same element?
const beats = ( a, b ) => important( a.value ) !== important( b.value ) ? important( a.value ) : ( compareSpec( specificity( a.selector ), specificity( b.selector ) ) || a.index - b.index ) > 0;
const BUTTON = /(\bbutton\b|\[type="?(submit|button|reset)"?\]|__button\b|\.wp-element-button|\.wp-block-button__link|\.cr-cta\b)/;
function lastWithSelector( file, selector, prop ) {
	const r = lastRule( file, selector, prop );
	return r ? { ...r, selector } : null;
}
const sheets = readdirSync( new URL( '../../assets/css/', import.meta.url ) ).filter( ( f ) => f.endsWith( '.css' ) ).map( ( f ) => `assets/css/${ f }` );
// The best ratio of any color in a shadow list against the surface: the halo layer is the one
// that counts, whatever else the list holds.
function shadowRatio( value, tokens ) {
	const colors = value.match( /var\(\s*--[\w-]+\s*(?:,(?:[^()]|\([^()]*\))*)?\)|#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi ) || [];
	return Math.max( 0, ...colors.map( ( c ) => {
		try {
			return ratio( color( c, tokens ), composite( color( 'var(--cr-surface)', tokens ), [ 255, 255, 255, 1 ] ) );
		} catch {
			return 0;
		}
	} ) );
}
for ( const file of sheets ) {
	const shadowed = new Map();
	// Custom properties a :focus-visible rule sets (cr-event-calendar.css folds
	// `var(--cr-event-calendar-focus)` into each resting shadow and sets it to the halo on focus).
	const focusVars = new Map();
	for ( const m of read( file ).matchAll( /([^{}]+)\{([^{}]*)\}/g ) ) {
		if ( /:focus-visible/.test( m[ 1 ] ) ) {
			for ( const v of m[ 2 ].matchAll( /(?:^|;)\s*(--[\w-]+)\s*:\s*([^;]+)/g ) ) {
				focusVars.set( v[ 1 ], v[ 2 ].trim() );
			}
		}
		const d = m[ 2 ].match( /(?:^|;)\s*box-shadow\s*:\s*([^;]+)/ );
		if ( ! d || /^none\b/.test( d[ 1 ].trim() ) ) {
			continue;
		}
		for ( const sel of splitList( m[ 1 ] ) ) {
			if ( ! BUTTON.test( sel ) ) {
				continue;
			}
			let key = null;
			if ( /:hover$/.test( sel ) ) {
				key = sel.replace( /:hover$/, '' );
			} else if ( important( d[ 1 ] ) && ! /:(hover|focus|focus-visible|focus-within|active|disabled|checked)\b/.test( sel ) ) {
				// A resting !important shadow beats the global :focus-visible halo, hovered or not.
				key = sel;
			}
			if ( key ) {
				shadowed.set( key, [ ...( shadowed.get( key ) || [] ), d[ 1 ].trim() ] );
			}
		}
	}
	for ( const [ sel, values ] of shadowed ) {
		checks++;
		const composed = values.map( ( v ) => ( v.match( /var\(\s*(--[\w-]+)/g ) || [] ).map( ( x ) => x.replace( /^var\(\s*/, '' ) ).find( ( name ) => focusVars.has( name ) ) );
		if ( composed.every( Boolean ) ) {
			for ( const [ scheme, tokens ] of Object.entries( SCHEMES ) ) {
				for ( const name of new Set( composed ) ) {
					const best = shadowRatio( focusVars.get( name ), tokens );
					if ( best < 3 ) {
						failures.push( `${ scheme }: \`${ sel }\` (${ file }) takes its focus halo from ${ name } (${ focusVars.get( name ) }), ${ round2( best ) }:1 on --cr-surface, needs 3:1 (SC 1.4.11)` );
					}
				}
			}
			continue;
		}
		const focus = lastWithSelector( file, `${ sel }:focus-visible`, 'box-shadow' );
		if ( ! focus ) {
			failures.push( `\`${ sel }\` (${ file }): its hover or resting box-shadow covers the global focus halo and no \`${ sel }:focus-visible\` rule sets one (SC 1.4.11)` );
			continue;
		}
		for ( const rival of [ lastWithSelector( file, sel, 'box-shadow' ), lastWithSelector( file, `${ sel }:hover`, 'box-shadow' ) ].filter( Boolean ) ) {
			if ( ! beats( focus, rival ) ) {
				failures.push( `\`${ focus.selector }\` (${ file }): \`${ rival.selector }\` sets box-shadow (${ rival.value }) and wins, so a focused button${ /:hover$/.test( rival.selector ) ? ' under the pointer' : '' } loses the halo (SC 1.4.11)` );
			}
		}
		for ( const [ scheme, tokens ] of Object.entries( SCHEMES ) ) {
			const best = shadowRatio( focus.value, tokens );
			if ( best < 3 ) {
				failures.push( `${ scheme }: \`${ focus.selector }\` (${ file }) box-shadow ${ focus.value } is ${ round2( best ) }:1 on --cr-surface, needs 3:1 (SC 1.4.11)` );
			}
		}
	}
}
// A band rule that colors every link on :hover or :visited outranks a Button block's own colors
// (0,1,1 beats .wp-block-button__link), so it has to leave buttons out: the homepage band hover
// turned a native button's text 2.45:1 in light and 1.02:1 in dark.
for ( const m of read( 'assets/css/components.css' ).matchAll( /([^{}]+)\{[^{}]*\bcolor\s*:/g ) ) {
	for ( const sel of m[ 1 ].split( /,(?![^()]*\))/ ).map( ( x ) => x.replace( /\s+/g, ' ' ).trim() ) ) {
		if ( /-background-color[^()]*(?:\([^()]*\))?[^()]*\)\s*a:(hover|visited)/.test( sel ) ) {
			checks++;
			if ( ! /:not\(\.wp-element-button, \.wp-block-button__link, \.cr-cta\)/.test( sel ) ) {
				failures.push( `\`${ sel.slice( 0, 120 ) }\` recolors Button blocks too; add :where(:not(.wp-element-button, .wp-block-button__link, .cr-cta)) (SC 1.4.3)` );
			}
		}
	}
}

if ( failures.length ) {
	console.error( `contrast-tokens: ${ failures.length } of ${ checks } checks fail\n  ${ failures.join( '\n  ' ) }` );
	process.exit( 1 );
}
console.log( `contrast-tokens: ${ checks } checks pass in light, dark and dark-os` );
