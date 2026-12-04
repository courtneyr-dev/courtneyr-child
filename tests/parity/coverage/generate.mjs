#!/usr/bin/env node
// Coverage manifest: every block, block style and pattern the parity standard covers, read from the
// sources that register them, matched against the fixtures in subjects.mjs and the reasons in
// exclusions.json.
//
//   node coverage/generate.mjs [--deps <dir>] [--runtime <parity-provenance.json>] [--out manifest.json] [--storybook-out tokens-and-variations.json] [--write] [--check]
//
// --deps reads plugin blocks from the pinned clones. --runtime adds the block styles WordPress registered
// at boot (styles registered in loops over constant tables can't be read statically). --write refreshes
// coverage/styles.json and coverage/plugin-examples.json, the committed lists subjects.mjs builds from.
// --storybook-out uses the recorded style list when no live runtime inventory is supplied.
// --check exits 1 when a required row has no fixture, when an exclusion names no row, when a fixture
// covers no row, when a register_block_style call could not be read and no --runtime list was given, or
// when the committed lists are stale.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const REPO = path.resolve( HERE, '..', '..', '..' );

const rel = ( f ) => path.relative( REPO, f );
const lineOf = ( text, index ) => text.slice( 0, index ).split( '\n' ).length;
const phpFiles = () => [ path.join( REPO, 'functions.php' ), ...fs.readdirSync( path.join( REPO, 'inc' ) ).filter( ( f ) => f.endsWith( '.php' ) ).map( ( f ) => path.join( REPO, 'inc', f ) ) ];

// Namespace constants across the theme's PHP: const NAME = 'value'; and define( 'NAME', 'value' ).
function constants( files ) {
	const out = new Map();
	for ( const f of files ) {
		const text = fs.readFileSync( f, 'utf8' );
		for ( const m of text.matchAll( /\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*'([^']*)'\s*;/g ) ) out.set( m[ 1 ], m[ 2 ] );
		for ( const m of text.matchAll( /\bdefine\(\s*'([A-Z][A-Z0-9_]*)'\s*,\s*'([^']*)'\s*\)/g ) ) out.set( m[ 1 ], m[ 2 ] );
	}
	return out;
}

function resolve( token, consts ) {
	const t = token.trim();
	const lit = /^'([^']*)'$/.exec( t ) || /^"([^"$]*)"$/.exec( t );
	if ( lit ) return [ lit[ 1 ] ];
	const arr = /^array\(([\s\S]*)\)$/.exec( t );
	if ( arr ) {
		const parts = arr[ 1 ].split( ',' ).map( ( p ) => p.trim() ).filter( Boolean ).map( ( p ) => resolve( p, consts ) );
		return parts.every( Boolean ) ? parts.flat() : null;
	}
	const c = /^\\?(?:[A-Za-z_][\w\\]*\\)?([A-Z][A-Z0-9_]*)$/.exec( t );
	if ( c && consts.has( c[ 1 ] ) ) return [ consts.get( c[ 1 ] ) ];
	return null;
}

// Split the first argument of a call from the rest, respecting nesting and quotes.
function splitArgs( text, start ) {
	let depth = 0;
	let quote = null;
	const args = [];
	let cur = '';
	for ( let i = start; i < text.length; i++ ) {
		const ch = text[ i ];
		if ( quote ) {
			cur += ch;
			if ( ch === quote && text[ i - 1 ] !== '\\' ) quote = null;
			continue;
		}
		if ( ch === "'" || ch === '"' ) {
			quote = ch;
			cur += ch;
			continue;
		}
		if ( ch === '(' || ch === '[' ) depth++;
		if ( ch === ')' || ch === ']' ) {
			if ( depth === 0 ) {
				args.push( cur );
				return args;
			}
			depth--;
		}
		if ( ch === ',' && depth === 0 ) {
			args.push( cur );
			cur = '';
			continue;
		}
		cur += ch;
	}
	return args;
}

export function blockStyleRows( files = phpFiles() ) {
	const consts = constants( files );
	const rows = [];
	const unreadable = [];
	for ( const f of files ) {
		const text = fs.readFileSync( f, 'utf8' );
		for ( const m of text.matchAll( /\bregister_block_style\(/g ) ) {
			if ( /function_exists\(\s*'register_block_style'\s*$/.test( text.slice( Math.max( 0, m.index - 40 ), m.index + 20 ) ) ) continue;
			const before = text.slice( Math.max( 0, m.index - 30 ), m.index );
			if ( /'\s*$/.test( before ) ) continue;
			const [ blockArg, propsArg = '' ] = splitArgs( text, m.index + m[ 0 ].length );
			const blocks = resolve( blockArg, consts );
			const nameM = /'name'\s*=>\s*([^,\n]+?)\s*,?\s*$/m.exec( propsArg );
			const names = nameM ? resolve( nameM[ 1 ], consts ) : null;
			const where = `${ rel( f ) }:${ lineOf( text, m.index ) }`;
			if ( ! blocks || ! names ) {
				unreadable.push( where );
				continue;
			}
			for ( const b of blocks ) for ( const n of names ) rows.push( { id: `style:${ b }/${ n }`, type: 'block-style', block: b, style: n, source: where } );
		}
	}
	return { rows, unreadable };
}

function childBlockRows() {
	const rows = [];
	for ( const dir of fs.readdirSync( path.join( REPO, 'blocks' ) ) ) {
		const file = path.join( REPO, 'blocks', dir, 'block.json' );
		if ( ! fs.existsSync( file ) ) continue;
		const json = JSON.parse( fs.readFileSync( file, 'utf8' ) );
		rows.push( { id: `block:${ json.name }`, type: 'child-block', block: json.name, source: rel( file ) } );
		for ( const s of json.styles || [] ) rows.push( { id: `style:${ json.name }/${ s.name }`, type: 'block-style', block: json.name, style: s.name, source: rel( file ) } );
	}
	// PHP registrations of blocks with no block.json in blocks/.
	for ( const f of phpFiles() ) {
		const text = fs.readFileSync( f, 'utf8' );
		for ( const m of text.matchAll( /register_block_type\(\s*'([a-z0-9-]+\/[a-z0-9-]+)'/g ) ) {
			rows.push( { id: `block:${ m[ 1 ] }`, type: 'child-block', block: m[ 1 ], source: `${ rel( f ) }:${ lineOf( text, m.index ) }` } );
		}
	}
	return rows;
}

function themeStylePartials( dir = path.join( REPO, 'styles' ) ) {
	return fs.readdirSync( dir, { withFileTypes: true } ).flatMap( ( entry ) => {
		const file = path.join( dir, entry.name );
		if ( entry.isDirectory() ) return themeStylePartials( file );
		return entry.name.endsWith( '.json' ) ? [ file ] : [];
	} ).sort();
}

// theme.json styles.blocks.*.variations and section styles under styles/ that name blockTypes.
function themeJsonRows() {
	const rows = [];
	const theme = JSON.parse( fs.readFileSync( path.join( REPO, 'theme.json' ), 'utf8' ) );
	for ( const [ block, def ] of Object.entries( theme.styles?.blocks || {} ) ) {
		for ( const v of Object.keys( def.variations || {} ) ) rows.push( { id: `style:${ block }/${ v }`, type: 'block-style', block, style: v, source: 'theme.json' } );
	}
	for ( const f of themeStylePartials() ) {
		const json = JSON.parse( fs.readFileSync( f, 'utf8' ) );
		const slug = json.slug || path.basename( f, '.json' );
		for ( const b of json.blockTypes || [] ) rows.push( { id: `style:${ b }/${ slug }`, type: 'block-style', block: b, style: slug, source: rel( f ) } );
	}
	return rows;
}

async function recipeRows() {
	const { environments } = await import( path.join( REPO, 'storybook', 'recipes.mjs' ) );
	const rows = [];
	for ( const env of Object.values( environments ) ) {
		for ( const fx of env.fixtures ) {
			if ( fx.pattern ) rows.push( { id: `pattern:${ fx.pattern }`, type: 'pattern', pattern: fx.pattern, source: 'storybook/recipes.mjs' } );
		}
	}
	return rows;
}

function pluginRows( depsDir, examples ) {
	const rows = [];
	if ( ! depsDir ) return rows;
	for ( const name of [ 'post-kinds', 'post-formats', 'xfn' ] ) {
		const root = path.join( depsDir, name );
		if ( ! fs.existsSync( root ) ) throw new Error( `${ root } is missing; run the parity prepare step or pass --deps` );
		const found = [];
		const walk = ( dir ) => {
			for ( const e of fs.readdirSync( dir, { withFileTypes: true } ) ) {
				if ( [ 'node_modules', 'vendor', 'tests', '.git', 'src' ].includes( e.name ) ) continue;
				const p = path.join( dir, e.name );
				if ( e.isDirectory() ) walk( p );
				else if ( e.name === 'block.json' ) found.push( p );
			}
		};
		walk( root );
		for ( const f of found ) {
			const json = JSON.parse( fs.readFileSync( f, 'utf8' ) );
			if ( rows.some( ( r ) => r.id === `block:${ json.name }` ) ) continue;
			rows.push( { id: `block:${ json.name }`, type: 'plugin-block', block: json.name, plugin: name, source: `${ name }/${ path.relative( root, f ) }` } );
			const ex = json.example || {};
			const inner = ( list ) => ( list || [] ).map( ( b ) => [ b.name, b.attributes || {}, inner( b.innerBlocks ) ] );
			examples[ json.name ] = { attributes: ex.attributes || {}, ...( ex.innerBlocks ? { inner: inner( ex.innerBlocks ) } : {} ) };
			for ( const s of json.styles || [] ) rows.push( { id: `style:${ json.name }/${ s.name }`, type: 'block-style', block: json.name, style: s.name, source: `${ name }/${ path.relative( root, f ) }` } );
		}
	}
	return rows;
}

// Every style WordPress registered at boot: the child's (cr- names), Ollie's and the plugins'. A
// visitor can pick any of them in the editor, so each is a row.
function registeredStyleRows( styles, source ) {
	return styles.map( ( id ) => {
		const [ ns, name, ...style ] = id.split( '/' );
		const owner = /(^|-)cr-/.test( style.join( '/' ) ) ? 'child' : 'registry';
		return { id: `style:${ id }`, type: 'block-style', block: `${ ns }/${ name }`, style: style.join( '/' ), owner, source };
	} );
}

export const EXCLUSION_KINDS = [ 'template-tier', 'dependency-absent', 'unregistered', 'harness-unstable', 'no-fixture-media' ];

const STYLES_FILE = path.join( HERE, 'styles.json' );
const EXAMPLES_FILE = path.join( HERE, 'plugin-examples.json' );
const readJson = ( f, fallback ) => ( fs.existsSync( f ) ? JSON.parse( fs.readFileSync( f, 'utf8' ) ) : fallback );

export async function generate( { depsDir, runtimeFile, recordedStyles = false, write = false } = {} ) {
	const exclusions = JSON.parse( fs.readFileSync( path.join( HERE, 'exclusions.json' ), 'utf8' ) ).exclusions;
	const styles = blockStyleRows();
	const examples = {};
	const committedStyles = readJson( STYLES_FILE, { styles: [] } ).styles;
	const usesRecordedStyles = recordedStyles && ! runtimeFile;
	const registry = runtimeFile
		? registeredStyleRows( JSON.parse( fs.readFileSync( runtimeFile, 'utf8' ) ).blockStyles ?? [], 'WP_Block_Styles_Registry at boot' )
		: usesRecordedStyles ? registeredStyleRows( committedStyles, rel( STYLES_FILE ) ) : [];
	const all = [ ...childBlockRows(), ...styles.rows, ...themeJsonRows(), ...( await recipeRows() ), ...pluginRows( depsDir, examples ), ...registry ];
	// The lists subjects.mjs builds from; compare them with what is committed before importing subjects.
	const styleList = [ ...new Set( all.filter( ( r ) => r.type === 'block-style' ).map( ( r ) => r.id.slice( 6 ) ) ) ].sort();
	const stale = [];
	if ( ( runtimeFile || ! styles.unreadable.length ) && JSON.stringify( committedStyles ) !== JSON.stringify( styleList ) ) stale.push( 'coverage/styles.json' );
	const sortedExamples = Object.fromEntries( Object.entries( examples ).sort( ( a, b ) => a[ 0 ].localeCompare( b[ 0 ] ) ) );
	if ( depsDir && JSON.stringify( readJson( EXAMPLES_FILE, { blocks: {} } ).blocks ) !== JSON.stringify( sortedExamples ) ) stale.push( 'coverage/plugin-examples.json' );
	if ( write ) {
		if ( runtimeFile || ! styles.unreadable.length ) fs.writeFileSync( STYLES_FILE, JSON.stringify( { $comment: 'Generated by coverage/generate.mjs --write: block styles the coverage manifest found.', styles: styleList }, null, '\t' ) + '\n' );
		if ( depsDir ) fs.writeFileSync( EXAMPLES_FILE, JSON.stringify( { $comment: 'Generated by coverage/generate.mjs --write from the pinned plugins\' block.json example fields.', blocks: sortedExamples }, null, '\t' ) + '\n' );
		stale.length = 0;
	}
	const { subjects } = await import( path.join( HERE, '..', 'subjects.mjs' ) + '?' + Date.now() );
	const byId = new Map();
	for ( const r of all ) {
		if ( byId.has( r.id ) ) byId.get( r.id ).sources.push( r.source );
		else byId.set( r.id, { ...r, sources: [ r.source ] } );
	}
	const fixtures = new Map();
	for ( const s of subjects ) for ( const id of s.covers || [] ) fixtures.set( id, [ ...( fixtures.get( id ) || [] ), s.id ] );
	const rows = [ ...byId.values() ].sort( ( a, b ) => a.id.localeCompare( b.id ) ).map( ( r ) => {
		const { source, ...rest } = r;
		const excluded = exclusions.find( ( e ) => e.id === r.id || ( e.id.endsWith( '*' ) && r.id.startsWith( e.id.slice( 0, -1 ) ) ) );
		const fx = fixtures.get( r.id ) || [];
		return { ...rest, status: excluded ? 'excluded' : fx.length ? 'covered' : 'missing', fixtures: fx, ...( excluded ? { exclusion: excluded.id, exclusionKind: excluded.kind, reason: excluded.reason } : {} ) };
	} );
	const badExclusions = exclusions.filter( ( e ) => ! EXCLUSION_KINDS.includes( e.kind ) ).map( ( e ) => e.id );
	const unusedExclusions = exclusions.filter( ( e ) => ! rows.some( ( r ) => r.exclusion === e.id ) ).map( ( e ) => e.id );
	const unknownCovers = [ ...fixtures.keys() ].filter( ( id ) => ! byId.has( id ) );
	const counts = {
		rows: rows.length,
		required: rows.filter( ( r ) => r.status !== 'excluded' ).length,
		covered: rows.filter( ( r ) => r.status === 'covered' ).length,
		excluded: rows.filter( ( r ) => r.status === 'excluded' ).length,
		missing: rows.filter( ( r ) => r.status === 'missing' ).length,
		excludedByKind: Object.fromEntries( EXCLUSION_KINDS.map( ( k ) => [ k, rows.filter( ( r ) => r.status === 'excluded' && exclusions.find( ( e ) => e.id === r.exclusion )?.kind === k ).length ] ) ),
	};
	return { generatedFrom: { plugins: Boolean( depsDir ), runtime: Boolean( runtimeFile ), ...( usesRecordedStyles ? { recordedStyles: rel( STYLES_FILE ) } : {} ) }, counts, unreadable: runtimeFile ? [] : styles.unreadable, stale, badExclusions, unusedExclusions, unknownCovers, rows };
}

// Preserve WordPress references and partials instead of resolving them as flat
// values. Stories can distinguish the base settings from scheme and section overrides.
export function storybookTokensAndVariations( manifest ) {
	const theme = JSON.parse( fs.readFileSync( path.join( REPO, 'theme.json' ), 'utf8' ) );
	return {
		version: 1,
		generatedFrom: manifest.generatedFrom,
		unreadableRegistrations: manifest.unreadable,
		tokens: {
			settings: theme.settings,
			styles: theme.styles,
			partials: Object.fromEntries( themeStylePartials().map( ( file ) => [ rel( file ), JSON.parse( fs.readFileSync( file, 'utf8' ) ) ] ) ),
		},
		variations: manifest.rows.filter( ( row ) => row.type === 'block-style' ),
	};
}

if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) {
	const args = process.argv.slice( 2 );
	const opt = ( n ) => ( args.includes( n ) ? args[ args.indexOf( n ) + 1 ] : undefined );
	const options = {
		depsDir: opt( '--deps' ) && path.resolve( opt( '--deps' ) ),
		runtimeFile: opt( '--runtime' ) && path.resolve( opt( '--runtime' ) ),
	};
	const manifest = await generate( { ...options, write: args.includes( '--write' ) } );
	if ( opt( '--out' ) ) fs.writeFileSync( opt( '--out' ), JSON.stringify( manifest, null, '\t' ) + '\n' );
	const storybookOut = opt( '--storybook-out' );
	if ( args.includes( '--storybook-out' ) && ( ! storybookOut || storybookOut.startsWith( '--' ) ) ) {
		throw new Error( '--storybook-out needs a JSON output path' );
	}
	if ( storybookOut ) {
		const inventory = options.runtimeFile ? manifest : await generate( { ...options, recordedStyles: true } );
		fs.writeFileSync( storybookOut, JSON.stringify( storybookTokensAndVariations( inventory ), null, '\t' ) + '\n' );
	}
	const c = manifest.counts;
	console.log( `coverage: ${ c.rows } rows, ${ c.required } required, ${ c.covered } covered, ${ c.excluded } excluded (${ Object.entries( c.excludedByKind ).filter( ( [ , n ] ) => n ).map( ( [ k, n ] ) => `${ n } ${ k }` ).join( ', ' ) }), ${ c.missing } missing${ manifest.generatedFrom.plugins ? '' : ' (plugin blocks not read: no --deps)' }` );
	for ( const r of manifest.rows.filter( ( x ) => x.status === 'missing' ) ) console.log( `  MISSING ${ r.id }  (${ r.sources.join( ', ' ) })` );
	for ( const w of manifest.unreadable ) console.log( `  UNREADABLE register_block_style at ${ w }` );
	for ( const id of manifest.unusedExclusions ) console.log( `  UNUSED exclusion ${ id }` );
	for ( const id of manifest.unknownCovers ) console.log( `  UNKNOWN fixture covers ${ id }` );
	for ( const f of manifest.stale ) console.log( `  STALE ${ f }: rerun with --write and commit it` );
	for ( const id of manifest.badExclusions ) console.log( `  EXCLUSION ${ id } needs a kind: ${ EXCLUSION_KINDS.join( ', ' ) }` );
	if ( args.includes( '--check' ) && ( c.missing || manifest.badExclusions.length || manifest.unreadable.length || manifest.stale.length || manifest.unusedExclusions.length || manifest.unknownCovers.length ) ) process.exit( 1 );
}
