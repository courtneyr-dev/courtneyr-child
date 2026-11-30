// `npm run lint:presets`: every preset slug the rendered site asks for must be defined by the merged
// theme.json, this theme's over Ollie's.
//
// WordPress merges a child theme.json over its parent's by path, so a preset array the child sets
// (say settings.spacing.spacingSizes) replaces Ollie's whole array at that path. A slug that only
// Ollie defined is then gone, and every reference to it resolves to nothing (spacing) or to core's
// default value (font sizes: `small` was 13px). This check finds those references.
//
// References read:
//   - block attributes in every `<!-- wp:… {…} -->` comment: `var:preset|<type>|<slug>` values and
//     the named-slug attributes (fontSize, fontFamily, textColor, backgroundColor, borderColor,
//     overlayColor, gradient)
//   - `var:preset|…` values in this theme's theme.json and styles/*.json, and in the `styles` of
//     Ollie's theme.json at every path this theme leaves unset (those render under the child)
//   - `var(--wp--preset--<type>--<slug>)` in this theme's CSS and PHP, and in Ollie's style.css and
//     assets/styles/*.css, which Ollie enqueues under the child
// Markup scanned: this theme's templates/, parts/, patterns/, blocks/ and inc/, and Ollie's
// templates/, parts/ and patterns/, which register beside the child's.
//
// Core's default presets don't count as defined. They print CSS but carry core's values, not the
// design system's, and the theme turns them off in the editor.
//
// Ollie is found at $OLLIE_DIR, else ../ollie (the sibling folder when this theme sits in
// wp-content/themes). With neither, the run fails rather than skipping.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..', '..' );
const ollieDir = process.env.OLLIE_DIR ? path.resolve( process.env.OLLIE_DIR ) : path.resolve( root, '..', 'ollie' );
if ( ! fs.existsSync( path.join( ollieDir, 'theme.json' ) ) ) {
	console.log( `FAIL Ollie's theme.json not found at ${ ollieDir }. Set OLLIE_DIR to an unzipped Ollie.` );
	process.exit( 1 );
}

// WordPress's _wp_to_kebab_case: split letter runs from digit runs, join with "-".
const kebab = ( s ) => ( s.match( /[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+/g ) || [] ).map( ( w ) => w.toLowerCase() ).join( '-' );

// Preset type in a `var:preset|type|slug` reference -> where theme.json keeps its presets.
const PRESET_PATHS = {
	color: [ 'color', 'palette' ],
	gradient: [ 'color', 'gradients' ],
	duotone: [ 'color', 'duotone' ],
	'font-size': [ 'typography', 'fontSizes' ],
	'font-family': [ 'typography', 'fontFamilies' ],
	spacing: [ 'spacing', 'spacingSizes' ],
	shadow: [ 'shadow', 'presets' ],
	'border-radius': [ 'border', 'radiusSizes' ],
};
// Block attribute -> preset type.
const NAMED_ATTRS = {
	fontSize: 'font-size',
	fontFamily: 'font-family',
	textColor: 'color',
	backgroundColor: 'color',
	borderColor: 'color',
	overlayColor: 'color',
	gradient: 'gradient',
};

const readJson = ( file ) => JSON.parse( fs.readFileSync( file, 'utf8' ) );
const child = readJson( path.join( root, 'theme.json' ) );
const ollie = readJson( path.join( ollieDir, 'theme.json' ) );
const dig = ( obj, keys ) => keys.reduce( ( o, k ) => ( o && typeof o === 'object' ? o[ k ] : undefined ), obj );

// Merged theme origin: the child's array wins at any path it sets, Ollie's otherwise. Per-block
// settings (settings.blocks.<name>.<path>) add presets for that block; they are unioned here.
const defined = {};
for ( const [ type, keys ] of Object.entries( PRESET_PATHS ) ) {
	const slugs = new Set();
	const own = dig( child.settings, keys );
	const list = Array.isArray( own ) ? own : dig( ollie.settings, keys );
	for ( const p of Array.isArray( list ) ? list : [] ) {
		slugs.add( p.slug );
	}
	for ( const source of [ child, ollie ] ) {
		for ( const block of Object.values( source.settings?.blocks ?? {} ) ) {
			for ( const p of dig( block, keys ) ?? [] ) {
				slugs.add( p.slug );
			}
		}
	}
	defined[ type ] = { slugs, css: new Set( [ ...slugs ].map( kebab ) ) };
}

const refs = [];
const add = ( type, slug, where, viaCss = false ) => refs.push( { type, slug, where, viaCss } );

function walkFiles( dir, exts ) {
	if ( ! fs.existsSync( dir ) ) {
		return [];
	}
	return fs.readdirSync( dir, { withFileTypes: true } ).flatMap( ( entry ) => {
		const full = path.join( dir, entry.name );
		if ( entry.isDirectory() ) {
			return [ 'node_modules', 'vendor', 'build' ].includes( entry.name ) ? [] : walkFiles( full, exts );
		}
		return exts.some( ( e ) => entry.name.endsWith( e ) ) && ! entry.name.endsWith( '.min.css' ) ? [ full ] : [];
	} );
}
const lineOf = ( text, index ) => text.slice( 0, index ).split( '\n' ).length;
const label = ( file, line ) => `${ file.startsWith( root ) ? path.relative( root, file ) : 'ollie:' + path.relative( ollieDir, file ) }:${ line }`;

// `var:preset|type|slug` anywhere in a string.
function scanPresetVars( text, file, offset = 0 ) {
	for ( const m of text.matchAll( /var:preset\|([a-z-]+)\|([A-Za-z0-9_-]+)/g ) ) {
		add( m[ 1 ], m[ 2 ], label( file, lineOf( text, offset + m.index ) ) );
	}
}

// Block comments in markup. The attribute JSON can hold PHP in patterns, so the named attributes are
// read with a pattern rather than JSON.parse.
function scanMarkup( file ) {
	const text = fs.readFileSync( file, 'utf8' );
	for ( const m of text.matchAll( /<!--\s+wp:[a-z0-9/-]+\s+(\{[\s\S]*?\})\s+\/?-->/g ) ) {
		const attrs = m[ 1 ];
		const at = m.index + m[ 0 ].indexOf( attrs );
		scanPresetVars( attrs, file, at );
		for ( const a of attrs.matchAll( /"(fontSize|fontFamily|textColor|backgroundColor|borderColor|overlayColor|gradient)"\s*:\s*"([^"]+)"/g ) ) {
			// style.typography.fontSize and friends hold CSS values ("24px", "clamp(…)"), not slugs.
			if ( /^[\d.]|[(\s#]|^var:/.test( a[ 2 ] ) ) {
				continue;
			}
			add( NAMED_ATTRS[ a[ 1 ] ], a[ 2 ], label( file, lineOf( text, at + a.index ) ) );
		}
	}
}

// `var(--wp--preset--type--slug)` in CSS and PHP.
const CSS_TYPES = Object.keys( PRESET_PATHS ).sort( ( a, b ) => b.length - a.length );
function scanCssVars( file ) {
	const text = fs.readFileSync( file, 'utf8' );
	for ( const m of text.matchAll( /var\(\s*--wp--preset--([a-z0-9-]+)/g ) ) {
		const type = CSS_TYPES.find( ( t ) => m[ 1 ].startsWith( t + '--' ) );
		if ( type ) {
			add( type, m[ 1 ].slice( type.length + 2 ), label( file, lineOf( text, m.index ) ), true );
		}
	}
}

const markupDirs = [ 'templates', 'parts', 'patterns', 'blocks', 'inc' ].map( ( d ) => path.join( root, d ) );
const ollieMarkupDirs = [ 'templates', 'parts', 'patterns' ].map( ( d ) => path.join( ollieDir, d ) );
for ( const file of [ ...markupDirs, ...ollieMarkupDirs ].flatMap( ( d ) => walkFiles( d, [ '.html', '.php' ] ) ) ) {
	scanMarkup( file );
}
for ( const file of [ path.join( root, 'theme.json' ), ...walkFiles( path.join( root, 'styles' ), [ '.json' ] ) ] ) {
	scanPresetVars( fs.readFileSync( file, 'utf8' ), file );
}
// Ollie's `styles` render wherever the child leaves the same path unset; its settings are its own
// presets and don't count as references.
( function walkOllieStyles( node, keys ) {
	if ( typeof node === 'string' ) {
		if ( dig( child.styles, keys ) === undefined ) {
			for ( const m of node.matchAll( /var:preset\|([a-z-]+)\|([A-Za-z0-9_-]+)/g ) ) {
				add( m[ 1 ], m[ 2 ], `ollie:theme.json styles.${ keys.join( '.' ) }` );
			}
		}
		return;
	}
	for ( const [ k, v ] of Object.entries( node && typeof node === 'object' ? node : {} ) ) {
		walkOllieStyles( v, [ ...keys, k ] );
	}
} )( ollie.styles, [] );
for ( const file of [ 'assets', 'blocks', 'inc' ].flatMap( ( d ) => walkFiles( path.join( root, d ), [ '.css', '.php' ] ) ).concat( path.join( root, 'functions.php' ) ) ) {
	scanCssVars( file );
}
for ( const file of [ path.join( ollieDir, 'style.css' ), ...walkFiles( path.join( ollieDir, 'assets', 'styles' ), [ '.css' ] ) ].filter( ( f ) => fs.existsSync( f ) ) ) {
	scanCssVars( file );
}

// Slugs that only Ollie's own patterns and stylesheets use, reviewed and left undefined on purpose.
// A reference to one of these from this theme's files, or from Ollie's theme.json styles, still fails.
const OLLIE_PATTERNS_ONLY = {
	'font-family|primary': 'Mona Sans. Canon allows no fourth family (DESIGN.md, "Do not introduce additional font families"); the pattern text inherits Barlow.',
	'font-family|secondary': 'not defined by Ollie 1.6.5 either',
	'font-family|cardo': 'not defined by Ollie 1.6.5 either (woo-coming-soon)',
	'font-family|inter': 'not defined by Ollie 1.6.5 either (woo-coming-soon)',
	'shadow|small-light': "Ollie's soft shadow (patterns, core-navigation.css submenu); canon reserves soft shadows (DESIGN.md, Elevation), so none renders",
	'shadow|extra-large-light': "Ollie's soft shadow; canon reserves soft shadows (DESIGN.md, Elevation)",
	'spacing|20': "core's default slug, used only by Ollie's WooCommerce patterns",
	'spacing|30': "core's default slug, used only by Ollie's WooCommerce patterns",
	'color|contrast': 'not defined by Ollie 1.6.5 either (woocommerce.css)',
};
const isDefined = ( r ) => ( r.viaCss ? defined[ r.type ].css.has( r.slug ) : defined[ r.type ].slugs.has( r.slug ) );
// Copies of Ollie files that bin/neutralize-ollie-spacing.mjs keeps at main's spacing; their other
// markup stays byte-identical to Ollie's so they render as before, so the same allowances apply.
const OLLIE_COPIES = [ 'templates/page-with-sidebar.html', 'parts/sidebar.html' ];
const allowed = ( r ) => ( /^ollie:(patterns|assets\/styles)\//.test( r.where ) || OLLIE_COPIES.some( ( f ) => r.where.startsWith( `${ f }:` ) ) ) && OLLIE_PATTERNS_ONLY[ `${ r.type }|${ r.slug }` ];
// A preset type theme.json can't define (aspect-ratio, for one) is out of scope.
const undefinedRefs = refs.filter( ( r ) => defined[ r.type ] && ! isDefined( r ) );
const missing = undefinedRefs.filter( ( r ) => ! allowed( r ) );

const origin = ( r ) => {
	if ( r.where.startsWith( 'ollie:' ) ) {
		return 'Ollie';
	}
	if ( r.viaCss ) {
		return 'theme CSS/PHP var()';
	}
	return /^(theme\.json|styles\/)/.test( r.where ) ? 'theme JSON' : 'theme markup';
};
const tally = ( list ) => Object.entries( list.reduce( ( t, r ) => ( { ...t, [ origin( r ) ]: ( t[ origin( r ) ] ?? 0 ) + 1 } ), {} ) ).map( ( [ k, v ] ) => `${ v } ${ k }` ).join( ', ' );
console.log( `${ refs.length } preset references read: ${ tally( refs ) }.` );
const skipped = undefinedRefs.length - missing.length;
if ( skipped ) {
	console.log( `${ skipped } references in Ollie's patterns and stylesheets to reviewed slugs left undefined (OLLIE_PATTERNS_ONLY).` );
}

const byKey = new Map();
for ( const r of missing ) {
	const key = `${ r.type }|${ r.slug }`;
	byKey.set( key, [ ...( byKey.get( key ) ?? [] ), r.where ] );
}
for ( const [ key, wheres ] of [ ...byKey ].sort( ( a, b ) => b[ 1 ].length - a[ 1 ].length ) ) {
	const [ type, slug ] = key.split( '|' );
	console.log( `FAIL ${ type } "${ slug }": ${ wheres.length } reference${ wheres.length === 1 ? '' : 's' }, not defined by theme.json or Ollie's theme.json. First: ${ wheres.slice( 0, 3 ).join( ', ' ) }` );
}
if ( missing.length ) {
	console.log( `\n${ missing.length } references to ${ byKey.size } undefined preset slugs (${ tally( missing ) }).` );
	process.exit( 1 );
}
console.log( 'ok   every referenced preset slug is defined.' );
