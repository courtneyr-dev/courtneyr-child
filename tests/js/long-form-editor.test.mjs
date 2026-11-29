// `CR_WP_SITE=<WordPress root> node tests/js/long-form-editor.test.mjs`: runs the
// editor's Time to Read gate (assets/js/long-form-editor.js) against core's own
// shortcode, wordcount and block parser scripts from that site, without a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..', '..' );
const site = process.env.CR_WP_SITE || '';
const dist = path.join( site, 'wp-includes', 'js', 'dist' );
if ( ! site || ! fs.existsSync( path.join( dist, 'shortcode.js' ) ) ) {
	console.log( 'SKIP set CR_WP_SITE to a WordPress root with wp-includes/js/dist' );
	process.exit( 2 );
}

// The editor config exactly as the theme prints it (inc/long-form.php editor_data()).
// CR_WP_URL (optional) names the site, which a multisite needs to resolve it.
const php = [
	'$u = (string) getenv( "CR_WP_URL" );',
	'if ( "" !== $u ) { $_SERVER["HTTP_HOST"] = parse_url( $u, PHP_URL_HOST ) . ( parse_url( $u, PHP_URL_PORT ) ? ":" . parse_url( $u, PHP_URL_PORT ) : "" ); $_SERVER["REQUEST_URI"] = parse_url( $u, PHP_URL_PATH ) ?: "/"; }',
	'define( "WP_USE_THEMES", false );',
	'require "wp-load.php";',
	'echo wp_json_encode( \\Courtneyr\\Child\\LongForm\\editor_data() );',
].join( ' ' );
const base = JSON.parse( execFileSync( 'php', [ '-r', php ], { cwd: site, encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'ignore' ] } ) );

let failed = 0;
function check( label, fn ) {
	try {
		fn();
		console.log( 'ok   ' + label );
	} catch ( error ) {
		failed++;
		console.log( 'FAIL ' + label + '\n     ' + String( error.message ).split( '\n' )[ 0 ] );
	}
}

// A sandboxed window with core's scripts and stubs for the editor APIs the gate
// only touches when it renders.
function gate( shortcodeTags ) {
	const noop = () => {};
	const sandbox = { console };
	sandbox.window = sandbox;
	sandbox.document = { querySelector: () => null };
	vm.createContext( sandbox );
	for ( const file of [ 'shortcode.js', 'wordcount.js', 'block-serialization-default-parser.js' ] ) {
		vm.runInContext( fs.readFileSync( path.join( dist, file ), 'utf8' ), sandbox, { filename: file } );
	}
	Object.assign( sandbox.wp, {
		element: { createElement: noop, Fragment: noop },
		data: { useSelect: noop, select: () => null, subscribe: noop },
		blockEditor: { useBlockProps: () => ( {} ), InspectorControls: noop },
		components: { PanelBody: noop, ToggleControl: noop, VisuallyHidden: noop },
		i18n: { __: ( s ) => s, _x: ( s ) => s, _n: ( s, p, n ) => ( 1 === n ? s : p ), sprintf: ( s ) => s },
		compose: { createHigherOrderComponent: ( fn ) => fn },
		hooks: { addFilter: noop },
		a11y: { speak: noop },
	} );
	sandbox.courtneyrLongForm = { ...base, shortcodeTags };
	vm.runInContext( fs.readFileSync( path.join( root, 'assets/js/long-form-editor.js' ), 'utf8' ), sandbox, { filename: 'long-form-editor.js' } );
	return sandbox.courtneyrLongFormGate;
}

const words = ( n ) => Array.from( { length: n }, ( _, i ) => 'word' + i ).join( ' ' );
const paragraph = ( text ) => `<!-- wp:paragraph --><p>${ text }</p><!-- /wp:paragraph -->`;

check( 'a registered shortcode name with regular-expression characters counts a plain paragraph without throwing', () => {
	const result = gate( [ 'caption', 'roundthree(', 'a.b+c', 'x[y]' ] ).reading( paragraph( words( 400 ) ) );
	assert.equal( result.prose, 400 );
	assert.equal( result.total, 400 );
} );

check( 'a shortcode whose name holds a parenthesis is stripped, not counted', () => {
	const result = gate( [ 'roundthree(' ] ).reading( paragraph( words( 400 ) + ' [roundthree( id="1"]inside words here[/roundthree(]' ) );
	assert.equal( result.prose, 400 );
} );

check( 'a name with a dot matches only itself, not any character in its place', () => {
	const result = gate( [ 'a.b' ] ).reading( paragraph( words( 10 ) + ' [axb]kept[/axb]' ) );
	assert.equal( result.prose, 11 );
} );

console.log( failed ? `${ failed } failed` : 'all passed' );
process.exit( failed ? 1 : 0 );
