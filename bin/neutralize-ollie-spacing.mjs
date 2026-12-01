#!/usr/bin/env node
// Keep today's spacing where this theme's own markup names one of Ollie's old spacing slugs.
//
// Until wave 1 of the design-system audit, theme.json didn't define Ollie's spacing slugs (small,
// medium, large, x-large, xx-large), so every block attribute naming one compiled to an undefined
// custom property. A declaration with an undefined var() is invalid at computed-value time and acts
// as `unset`: padding and margin render 0, and a flex or grid gap renders `normal`. theme.json now
// defines those slugs again (Ollie's patterns need them), which would move every such block.
// Courtney's call (2026-11-29): keep the spacing as it renders today.
//
// This codemod rewrites each reference to the value that renders the same. In templates/, parts/
// and patterns/:
//   - style.spacing.padding and style.spacing.margin: "0", in the block comment and in the saved
//     inline style (`padding-top:var(--wp--preset--spacing--small)` -> `padding-top:0`), so the
//     editor's block validation still matches.
//   - style.spacing.blockGap: "unset" (the editor doesn't serialize gap into the saved HTML); in a
//     side object ({"top","left"}) each slug becomes "0", because `gap: unset unset` is invalid CSS.
// In assets/css/*.css: a var() with a fallback becomes its fallback (what rendered); a declaration
// with a bare var() becomes `unset`.
// Ollie's templates and parts that render here (this theme doesn't override them; WooCommerce's and
// an outranked index.html excepted) are expanded through their patterns, and any reference left in
// them counts as left: copy that file into templates/ or parts/ and this script rewrites the copy.
// templates/page-with-sidebar.html (Ollie's ollie/template-page-right-sidebar, inlined) and
// parts/sidebar.html are those copies.
// Ollie's own styles keep rendering as they did, too:
//   - theme.json sets the six Ollie block-style paths that use these slugs to "unset" (same path,
//     same selector, so the cascade is unchanged).
//   - theme.json styles.css gets generated rules for every rule in Ollie's style.css and
//     assets/styles/core-*.css that uses one of these slugs: on the elements that rule matches, the
//     slug's custom property is `initial` (the guaranteed-invalid value), so Ollie's declaration
//     keeps its own specificity and order and evaluates to `unset` exactly as before; where a rule of
//     this theme beat it, that rule still wins. Descendants get the real value back from a :root copy
//     (`:where(<selector>) *`, specificity 0), so nested blocks keep the slug. Needs Ollie at
//     $OLLIE_DIR or ../ollie; WooCommerce's sheet is skipped (no WooCommerce on courtneyr.dev).
//
// Deterministic and idempotent: files and matches are processed in sorted order, and a second run
// changes nothing. Usage: node bin/neutralize-ollie-spacing.mjs [--check]
//   --check  exits 1 if any reference is left, changing nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..' );
const SLUGS = [ 'small', 'medium', 'large', 'x-large', 'xx-large' ];
const SLUG = `(?:${ SLUGS.join( '|' ) })`;
const check = process.argv.includes( '--check' );

function files( dir, exts ) {
	const abs = path.join( root, dir );
	if ( ! fs.existsSync( abs ) ) {
		return [];
	}
	return fs.readdirSync( abs, { withFileTypes: true } ).flatMap( ( e ) => {
		const rel = path.join( dir, e.name );
		if ( e.isDirectory() ) {
			return files( rel, exts );
		}
		return exts.some( ( x ) => e.name.endsWith( x ) ) ? [ rel ] : [];
	} ).sort();
}

const counts = { padding: 0, margin: 0, blockGap: 0, inlineStyle: 0, files: 0 };
const comment = new RegExp( `(<!--\\s+wp:[a-z0-9/-]+\\s+)(\\{[\\s\\S]*?\\})(\\s+/?-->)`, 'g' );

// Rewrite inside one spacing key's value (a string or an object of sides).
// A side object ({"top": ..., "left": ...}) takes objectReplacement: WordPress joins the sides into
// one declaration (`gap: <top> <left>`), and a CSS-wide keyword such as unset is only valid alone,
// so `gap: unset unset` is dropped and a lower rule's gap applies. On main the undefined var() made
// the joined declaration compute to normal (0 for flex and grid), which `0 0` reproduces.
function rewriteKey( attrs, key, replacement, objectReplacement = replacement ) {
	const re = new RegExp( `("${ key }"\\s*:\\s*)(\\{[^{}]*\\}|"[^"]*")`, 'g' );
	return attrs.replace( re, ( m, head, value ) => {
		const isObject = value.startsWith( '{' );
		const swap = isObject ? objectReplacement : replacement;
		let out = value.replace( new RegExp( `"var:preset\\|spacing\\|${ SLUG }"`, 'g' ), () => {
			counts[ key ]++;
			return `"${ swap }"`;
		} );
		// An earlier run of this script wrote "unset" into side objects; correct it.
		if ( isObject && swap !== replacement ) {
			out = out.replace( new RegExp( `"${ replacement }"`, 'g' ), () => {
				counts[ key ]++;
				return `"${ swap }"`;
			} );
		}
		return head + out;
	} );
}

let left = 0;
for ( const rel of [ ...files( 'templates', [ '.html' ] ), ...files( 'parts', [ '.html' ] ), ...files( 'patterns', [ '.php' ] ) ] ) {
	const file = path.join( root, rel );
	const before = fs.readFileSync( file, 'utf8' );
	let after = before.replace( comment, ( m, open, attrs, close ) => {
		let a = rewriteKey( attrs, 'padding', '0' );
		a = rewriteKey( a, 'margin', '0' );
		a = rewriteKey( a, 'blockGap', 'unset', '0' );
		return open + a + close;
	} );
	// Saved inline styles of static blocks: every padding or margin declaration, longhand or
	// shorthand (`padding:0 var(--wp--preset--spacing--medium)`). On main any undefined var() made
	// the whole declaration render 0, so each one becomes 0.
	after = after.replace( /((?:padding|margin)(?:-(?:top|right|bottom|left))?\s*:\s*)([^;"]*)/g, ( m, prop, value ) => prop + value.replace( new RegExp( `var\\(--wp--preset--spacing--${ SLUG }\\)`, 'g' ), () => {
		counts.inlineStyle++;
		return '0';
	} ) );
	const remaining = ( after.match( new RegExp( `var:preset\\|spacing\\|${ SLUG }"|--wp--preset--spacing--${ SLUG }\\)`, 'g' ) ) || [] ).length;
	if ( remaining ) {
		left += remaining;
		console.log( `LEFT ${ rel }: ${ remaining } reference(s) outside padding, margin and blockGap` );
	}
	if ( after !== before ) {
		counts.files++;
		if ( ! check ) {
			fs.writeFileSync( file, after );
		}
	}
}

// ---- assets/css: this theme's own var() references.
counts.cssFallback = 0;
counts.cssUnset = 0;
for ( const rel of files( 'assets/css', [ '.css' ] ).filter( ( f ) => ! f.endsWith( '.min.css' ) ) ) {
	const file = path.join( root, rel );
	const before = fs.readFileSync( file, 'utf8' );
	let after = before.replace( new RegExp( `var\\(\\s*--wp--preset--spacing--${ SLUG }\\s*,\\s*([^()]+?)\\s*\\)`, 'g' ), ( m, fallback ) => {
		counts.cssFallback++;
		return fallback;
	} );
	after = after.replace( new RegExp( `(?<=[;{]\\s*[a-z-]+\\s*:\\s*)(?=\\S)([^;{}]*var\\(\\s*--wp--preset--spacing--${ SLUG }\\s*\\)[^;{}]*?)(\\s*!important)?(?=\\s*[;}])`, 'g' ), ( m, value, imp ) => {
		counts.cssUnset++;
		return `unset${ imp || '' }`;
	} );
	if ( after !== before ) {
		counts.files++;
		if ( ! check ) {
			fs.writeFileSync( file, after );
		}
	}
}

// ---- theme.json: Ollie's block-style paths and Ollie's stylesheets.
const ollieDir = process.env.OLLIE_DIR ? path.resolve( process.env.OLLIE_DIR ) : path.resolve( root, '..', 'ollie' );
if ( ! fs.existsSync( path.join( ollieDir, 'style.css' ) ) ) {
	console.log( `FAIL Ollie not found at ${ ollieDir }. Set OLLIE_DIR to an unzipped Ollie.` );
	process.exit( 1 );
}
// ---- Ollie templates and parts that render here because this theme doesn't override them. Their
// spacing references were undefined on main too, so they move unless this theme overrides the file
// (and the loop above rewrites the copy). WooCommerce's are skipped (no WooCommerce on
// courtneyr.dev), and so is index.html while this theme has every template that outranks it.
const ollieFiles = ( dir ) => ( fs.existsSync( path.join( ollieDir, dir ) ) ? fs.readdirSync( path.join( ollieDir, dir ) ).filter( ( f ) => f.endsWith( '.html' ) ).sort() : [] );
for ( const dir of [ 'templates', 'parts', 'patterns' ] ) {
	if ( ! fs.existsSync( path.join( ollieDir, dir ) ) || ! fs.readdirSync( path.join( ollieDir, dir ) ).length ) {
		console.log( `FAIL Ollie at ${ ollieDir } has no ${ dir }/; its templates can't be checked.` );
		process.exit( 1 );
	}
}
const olliePatterns = new Map();
for ( const f of fs.existsSync( path.join( ollieDir, 'patterns' ) ) ? fs.readdirSync( path.join( ollieDir, 'patterns' ) ).filter( ( x ) => x.endsWith( '.php' ) ) : [] ) {
	const src = fs.readFileSync( path.join( ollieDir, 'patterns', f ), 'utf8' );
	const slug = src.match( /^\s*\*\s*Slug:\s*(\S+)/m );
	if ( slug ) {
		olliePatterns.set( slug[ 1 ], { file: `patterns/${ f }`, src: src.replace( /^<\?php[\s\S]*?\?>\s*/, '' ) } );
	}
}
const ours = ( dir, f ) => fs.existsSync( path.join( root, dir, f ) );
const outranksIndex = [ '404', 'archive', 'home', 'page', 'search', 'single' ].every( ( t ) => ours( 'templates', `${ t }.html` ) );
const expand = ( src, depth = 0 ) => src.replace( /<!--\s+wp:pattern\s+\{"slug":"([^"]+)"\}\s*\/-->/g, ( m, slug ) => ( depth < 8 && olliePatterns.has( slug ) ? expand( olliePatterns.get( slug ).src, depth + 1 ) : m ) );
const isWoo = ( f, src ) => /woo|product|cart|checkout|order-confirmation|coming-soon/.test( f ) || /"slug":"ollie\/woo-/.test( src );
const rendered = [];
for ( const f of ollieFiles( 'templates' ) ) {
	const src = fs.readFileSync( path.join( ollieDir, 'templates', f ), 'utf8' );
	if ( ! ours( 'templates', f ) && ! isWoo( f, src ) && ! ( f === 'index.html' && outranksIndex ) ) {
		rendered.push( [ `templates/${ f }`, expand( src ) ] );
	}
}
const partSlugs = new Set();
for ( const src of [ ...rendered.map( ( r ) => r[ 1 ] ), ...[ ...files( 'templates', [ '.html' ] ), ...files( 'parts', [ '.html' ] ), ...files( 'patterns', [ '.php' ] ) ].map( ( rel ) => fs.readFileSync( path.join( root, rel ), 'utf8' ) ) ] ) {
	for ( const m of src.matchAll( /<!--\s+wp:template-part\s+\{"slug":"([^"]+)"/g ) ) {
		partSlugs.add( m[ 1 ] );
	}
}
for ( const slug of [ ...partSlugs ].sort() ) {
	const f = `${ slug }.html`;
	if ( ! ours( 'parts', f ) && fs.existsSync( path.join( ollieDir, 'parts', f ) ) ) {
		const src = fs.readFileSync( path.join( ollieDir, 'parts', f ), 'utf8' );
		if ( ! isWoo( f, src ) ) {
			rendered.push( [ `parts/${ f }`, expand( src ) ] );
		}
	}
}
for ( const [ rel, src ] of rendered ) {
	const n = ( src.match( new RegExp( `var:preset\\|spacing\\|${ SLUG }"|--wp--preset--spacing--${ SLUG }\\)`, 'g' ) ) || [] ).length;
	if ( n ) {
		left += n;
		console.log( `LEFT Ollie's ${ rel } renders here with ${ n } reference(s); copy it into this theme (patterns inlined) and rerun.` );
	}
}

const bare = new RegExp( `var\\(\\s*--wp--preset--spacing--${ SLUG }\\s*\\)` );
function parityRules( css ) {
	css = css.replace( /\/\*[\s\S]*?\*\//g, '' );
	const out = [];
	let i = 0;
	const media = [];
	while ( i < css.length ) {
		const open = css.indexOf( '{', i );
		const close = css.indexOf( '}', i );
		if ( close !== -1 && ( open === -1 || close < open ) ) {
			media.pop();
			i = close + 1;
			continue;
		}
		if ( open === -1 ) {
			break;
		}
		const prelude = css.slice( i, open ).trim();
		if ( prelude.startsWith( '@' ) ) {
			media.push( prelude );
			i = open + 1;
			continue;
		}
		const end = css.indexOf( '}', open );
		const used = [ ...new Set( [ ...css.slice( open + 1, end ).matchAll( new RegExp( `var\\(\\s*--wp--preset--spacing--(${ SLUG })\\s*\\)`, 'g' ) ) ].map( ( m ) => m[ 1 ] ) ) ].sort();
		if ( used.length ) {
			const selectors = prelude.split( ',' ).map( ( sel ) => sel.trim() );
			const plain = selectors.filter( ( sel ) => ! sel.includes( '::' ) );
			let rule = `${ selectors.join( ', ' ) } { ${ used.map( ( q ) => `--wp--preset--spacing--${ q }: initial;` ).join( ' ' ) } }`;
			if ( plain.length ) {
				rule += ` :where(${ plain.join( ', ' ) }) * { ${ used.map( ( q ) => `--wp--preset--spacing--${ q }: var(--cr-ollie-spacing-${ q });` ).join( ' ' ) } }`;
			}
			for ( const m of [ ...media ].reverse() ) {
				rule = `${ m } { ${ rule } }`;
			}
			out.push( rule );
		}
		i = end + 1;
	}
	return out;
}
const sheets = [ path.join( ollieDir, 'style.css' ), ...fs.readdirSync( path.join( ollieDir, 'assets', 'styles' ) ).filter( ( f ) => /^core-.*\.css$/.test( f ) ).sort().map( ( f ) => path.join( ollieDir, 'assets', 'styles', f ) ) ];
const parity = sheets.flatMap( ( f ) => parityRules( fs.readFileSync( f, 'utf8' ) ) );
counts.ollieRules = parity.length;
const themeFile = path.join( root, 'theme.json' );
const themeBefore = fs.readFileSync( themeFile, 'utf8' );
const theme = JSON.parse( themeBefore );
let themeAfter = themeBefore;
const keep = `:root { ${ SLUGS.map( ( q ) => `--cr-ollie-spacing-${ q }: var(--wp--preset--spacing--${ q });` ).join( ' ' ) } }`;
const cssValue = JSON.stringify( `/* Generated by bin/neutralize-ollie-spacing.mjs: Ollie's spacing rules render as they did before the slugs were restored. */ ${ keep } ${ parity.join( ' ' ) }` );
if ( theme.styles.css !== JSON.parse( cssValue ) ) {
	themeAfter = theme.styles.css === undefined
		? themeAfter.replace( /\n\t"styles": \{\n/, `\n\t"styles": {\n\t\t"css": ${ cssValue },\n` )
		: themeAfter.replace( /\n\t\t"css": "(?:[^"\\]|\\.)*",\n/, `\n\t\t"css": ${ cssValue },\n` );
}
// Ollie theme.json block styles that use the slugs, at paths this theme leaves unset.
const blockPaths = {
	'core/comments-title': '{\n\t\t\t\t"spacing": {\n\t\t\t\t\t"margin": {\n\t\t\t\t\t\t"bottom": "unset"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}',
	'core/list-item': '{\n\t\t\t\t"spacing": {\n\t\t\t\t\t"margin": {\n\t\t\t\t\t\t"bottom": "unset"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}',
	'core/paragraph': '{\n\t\t\t\t"css": "&.has-background { padding: unset; }"\n\t\t\t}',
};
for ( const [ name, body ] of Object.entries( blockPaths ) ) {
	if ( ! theme.styles.blocks[ name ] ) {
		const at = themeAfter.indexOf( '\n\t\t"blocks": {\n', themeAfter.indexOf( '\n\t"styles": {\n' ) ) + '\n\t\t"blocks": {\n'.length;
		themeAfter = `${ themeAfter.slice( 0, at ) }\t\t\t"${ name }": ${ body },\n${ themeAfter.slice( at ) }`;
		counts.ollieRules++;
	}
}
if ( ! theme.styles.blocks[ 'core/preformatted' ]?.spacing ) {
	themeAfter = themeAfter.replace( /(\n\t\t\t"core\/preformatted": \{\n)/, '$1\t\t\t\t"spacing": {\n\t\t\t\t\t"padding": {\n\t\t\t\t\t\t"top": "unset",\n\t\t\t\t\t\t"right": "unset",\n\t\t\t\t\t\t"bottom": "unset",\n\t\t\t\t\t\t"left": "unset"\n\t\t\t\t\t}\n\t\t\t\t},\n' );
	counts.ollieRules++;
}
if ( theme.styles.blocks[ 'core/quote' ]?.spacing?.padding && ! theme.styles.blocks[ 'core/quote' ].spacing.padding.right ) {
	themeAfter = themeAfter.replace( /(\n\t\t\t"core\/quote": \{[\s\S]*?"left": "var:preset\|spacing\|lg")\n/, '$1,\n\t\t\t\t\t\t"right": "unset"\n' );
	counts.ollieRules++;
}
if ( themeAfter !== themeBefore ) {
	JSON.parse( themeAfter );
	counts.files++;
	if ( ! check ) {
		fs.writeFileSync( themeFile, themeAfter );
	}
}

console.log( `${ check ? 'would change' : 'changed' } ${ counts.files } files: padding ${ counts.padding }, margin ${ counts.margin }, blockGap ${ counts.blockGap } in block attributes; ${ counts.inlineStyle } saved inline declarations; CSS ${ counts.cssFallback } fallbacks, ${ counts.cssUnset } unset; Ollie parity ${ counts.ollieRules } rules.` );
if ( check && ( counts.files || left ) ) {
	process.exit( 1 );
}
if ( left ) {
	process.exit( 1 );
}
