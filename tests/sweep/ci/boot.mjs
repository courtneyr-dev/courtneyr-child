// CI fixture for the admin sweep: a disposable WordPress Playground that serves one child build with
// the plugin set of the ds-admin fixture (lock.json). Built on the Playground boot of the published-
// page baseline (tests/baseline/ci/boot.mjs, PR #406): same CLI pin, pinned WordPress and PHP, no
// network, no cron, "Ready!" as the readiness signal.
//
//   node tests/sweep/ci/boot.mjs --theme <child build dir> --work <dir> --port <n> --admin-pass-file <file> [--variant no-admin-dark] [--seed <name>]
//
// --variant no-admin-dark unhooks the theme's admin dark mode (its scheme script and admin-dark.css)
// with an mu-plugin, so a control run shows what a screen does without this branch's dark CSS.
//
// Throws, and so fails the job, when a pinned theme or plugin is missing, fails its hash, doesn't
// activate, or Playground doesn't come up. Leaves the server running; kill <work>/server.pid.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const LOCK = JSON.parse( fs.readFileSync( path.join( HERE, 'lock.json' ), 'utf8' ) );
const args = process.argv.slice( 2 );
const opt = ( n ) => {
	const i = args.indexOf( `--${ n }` );
	if ( i < 0 ) {
		throw new Error( `--${ n } is required` );
	}
	return args[ i + 1 ];
};
const theme = path.resolve( opt( 'theme' ) );
const work = path.resolve( opt( 'work' ) );
const port = Number( opt( 'port' ) );
const pass = fs.readFileSync( opt( 'admin-pass-file' ), 'utf8' ).trim();
const variant = args.includes( '--variant' ) ? opt( 'variant' ) : 'branch';
// --seed <name> runs tests/sweep/ci/seeds/<name>.php after activation, for a set whose screens need
// content (screens.json "seed"). Both runs of a set get the same seed.
const seedName = args.includes( '--seed' ) ? opt( 'seed' ) : '';
if ( seedName && ! /^[a-z0-9-]+$/.test( seedName ) ) {
	throw new Error( `bad --seed ${ seedName }` );
}
const seed = seedName ? fs.readFileSync( path.join( HERE, 'seeds', `${ seedName }.php` ), 'utf8' ).replace( /^<\?php\s*/, '' ) : '';
if ( ! [ 'branch', 'no-admin-dark' ].includes( variant ) ) {
	throw new Error( `unknown --variant ${ variant }` );
}
if ( ! fs.existsSync( path.join( theme, 'style.css' ) ) ) {
	throw new Error( `No child theme at ${ theme } (style.css missing)` );
}
fs.mkdirSync( path.join( work, 'out' ), { recursive: true } );

const run = ( cwd, cmd, a ) => execFileSync( cmd, a, { cwd, stdio: [ 'ignore', 'pipe', 'pipe' ] } );
const mounts = [];
const plugins = [];
const check = ( dir, header, what ) => {
	if ( ! fs.existsSync( path.join( dir, header ) ) ) {
		throw new Error( `${ what }: ${ header } missing in ${ dir }` );
	}
};

// Pinned repos, shallow-fetched at their SHAs.
for ( const [ name, spec ] of Object.entries( LOCK.repos ) ) {
	const dir = path.join( work, 'deps', name );
	if ( ! fs.existsSync( path.join( dir, spec.header ) ) ) {
		fs.rmSync( dir, { recursive: true, force: true } );
		fs.mkdirSync( dir, { recursive: true } );
		run( dir, 'git', [ 'init', '-q' ] );
		run( dir, 'git', [ 'fetch', '-q', '--depth', '1', `https://github.com/${ spec.repo }`, spec.sha ] );
		run( dir, 'git', [ 'checkout', '-q', 'FETCH_HEAD' ] );
	}
	check( dir, spec.header, `${ spec.repo }@${ spec.sha }` );
	const mount = spec.mount || `/wordpress/wp-content/plugins/${ name }`;
	mounts.push( `--mount=${ dir }:${ mount }` );
	if ( mount.includes( '/plugins/' ) ) {
		plugins.push( `${ name }/${ spec.header }` );
	}
}

// WordPress.org plugins at pinned versions, checked against their recorded hashes.
for ( const [ slug, spec ] of Object.entries( LOCK.zips ) ) {
	const zip = path.join( work, 'deps', `${ slug }.${ spec.version }.zip` );
	if ( ! fs.existsSync( zip ) ) {
		const res = await fetch( `https://downloads.wordpress.org/plugin/${ slug }.${ spec.version }.zip` );
		if ( ! res.ok ) {
			throw new Error( `${ slug } ${ spec.version }: HTTP ${ res.status }` );
		}
		fs.writeFileSync( zip, Buffer.from( await res.arrayBuffer() ) );
	}
	const hash = crypto.createHash( 'sha256' ).update( fs.readFileSync( zip ) ).digest( 'hex' );
	if ( hash !== spec.sha256 ) {
		throw new Error( `${ slug } ${ spec.version }: sha256 ${ hash } isn't the pinned ${ spec.sha256 }` );
	}
	const into = path.join( work, 'deps', 'zip', slug );
	fs.rmSync( into, { recursive: true, force: true } );
	fs.mkdirSync( into, { recursive: true } );
	run( into, 'unzip', [ '-q', zip ] );
	const dir = path.join( into, slug );
	check( dir, spec.header, `${ slug } ${ spec.version }` );
	mounts.push( `--mount=${ dir }:/wordpress/wp-content/plugins/${ slug }` );
	plugins.push( `${ slug }/${ spec.header }` );
}

const php = `<?php
register_shutdown_function( function () {
	$e = error_get_last();
	if ( $e && in_array( $e['type'], array( E_ERROR, E_PARSE, E_COMPILE_ERROR, E_CORE_ERROR ), true ) ) {
		echo( 'FATAL: ' . $e['message'] . ' in ' . $e['file'] . ':' . $e['line'] . "\\n" );
	}
} );
define( 'WP_DISABLE_FATAL_ERROR_HANDLER', true );
require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
update_option( 'timezone_string', 'UTC' );
$want = ${ JSON.stringify( plugins ) };
foreach ( $want as $file ) {
	if ( ! is_file( WP_PLUGIN_DIR . '/' . $file ) ) {
		throw new RuntimeException( "fixture plugin missing: $file" );
	}
}
// WS Form sends every one of its screens to its welcome page until its setup flag is set; the
// ds-admin fixture had been through it. The welcome page sets the flag the same way.
if ( ! class_exists( 'WS_Form_Common' ) ) { throw new RuntimeException( 'WS Form is not loaded' ); }
WS_Form_Common::option_set( 'setup', true );
if ( ! WS_Form_Common::option_get( 'setup', false, false, false ) ) { throw new RuntimeException( "WS Form's setup flag didn't stick" ); }
// The sweep's admin: the modern color scheme, as on the ds-admin fixture.
$id = wp_insert_user( array( 'user_login' => 'cr-sweep-admin', 'user_email' => 'cr-sweep-admin@example.invalid', 'display_name' => 'Sweep Admin', 'role' => 'administrator', 'user_pass' => ${ JSON.stringify( pass ) } ) );
if ( is_wp_error( $id ) ) { throw new RuntimeException( $id->get_error_message() ); }
update_user_meta( $id, 'admin_color', 'modern' );
wp_mkdir_p( WPMU_PLUGIN_DIR );
// Offline, as the ds-admin fixture's ds-offline.php: no mail, and no outbound HTTP, so the theme and
// plugin directories don't load live wordpress.org results (theme-install's infinite list ran the
// Tab scan into its cap) and no screen waits on a remote API.
file_put_contents( WPMU_PLUGIN_DIR . '/cr-sweep-offline.php', <<<'MU'
<?php
add_filter( 'pre_wp_mail', '__return_true' );
add_filter( 'pre_http_request', static fn( $r ) => false !== $r ? $r : new WP_Error( 'offline', 'Network disabled in the sweep fixture.' ), PHP_INT_MAX );
MU
);
if ( ${ JSON.stringify( variant ) } === 'no-admin-dark' ) {
	file_put_contents( WPMU_PLUGIN_DIR . '/cr-sweep-no-admin-dark.php', <<<'MU'
<?php
// Control run: the theme's admin dark mode unhooked (inc/enqueue.php), so no scheme attribute,
// no body.cr-admin-dark and no admin-dark.css.
add_action( 'after_setup_theme', static function () {
	remove_action( 'admin_head', 'Courtneyr\\Child\\Enqueue\\print_admin_scheme_script', 2 );
	remove_action( 'admin_enqueue_scripts', 'Courtneyr\\Child\\Enqueue\\enqueue_admin_dark_mode', 100 );
	remove_filter( 'admin_body_class', 'Courtneyr\\Child\\Enqueue\\admin_dark_body_class' );
}, 20 );
MU
	);
}
${ seed }
wp_cache_flush();
$active = array();
foreach ( get_plugins() as $file => $data ) { if ( is_plugin_active( $file ) ) { $active[ $file ] = $data['Version']; } }
$missing = array_diff( $want, array_keys( $active ) );
if ( $missing ) { throw new RuntimeException( 'not active after boot: ' . implode( ', ', $missing ) ); }
ksort( $active );
file_put_contents( '/wordpress/sweep-out/provenance.json', wp_json_encode( array(
	'wordpress' => get_bloginfo( 'version' ),
	'php' => PHP_VERSION,
	'theme' => wp_get_theme()->get( 'Version' ),
	'plugins' => $active,
	'variant' => ${ JSON.stringify( variant ) },
) ) );
`;
const blueprint = {
	$schema: 'https://playground.wordpress.net/blueprint-schema.json',
	preferredVersions: { php: LOCK.php, wp: LOCK.wordpress },
	features: { networking: false },
	steps: [
		{ step: 'defineWpConfigConsts', consts: { AUTOMATIC_UPDATER_DISABLED: true, WP_AUTO_UPDATE_CORE: false, DISABLE_WP_CRON: true } },
		{ step: 'activateTheme', themeFolderName: 'courtneyr-child' },
		{ step: 'setSiteOptions', options: { permalink_structure: '/%postname%/', blogname: 'courtneyr-child admin sweep' } },
		// One step, so one PHP request, per plugin: a plugin that exits after activating (a
		// welcome redirect) can't end the setup. WordPress.org plugins first, because the owner's
		// declare Requires Plugins on them (Outpost: IndieAuth, Micropub).
		...[ ...plugins.filter( ( f ) => f.split( '/' )[ 0 ] in LOCK.zips ), ...plugins.filter( ( f ) => ! ( f.split( '/' )[ 0 ] in LOCK.zips ) ) ]
			.map( ( f ) => ( { step: 'activatePlugin', pluginPath: f } ) ),
		{ step: 'runPHP', code: php },
	],
};
const bp = path.join( work, 'blueprint.json' );
fs.writeFileSync( bp, JSON.stringify( blueprint, null, '\t' ) );

const bin = path.join( HERE, 'node_modules', '.bin', 'wp-playground-cli' );
const cli = [ 'server', `--port=${ port }`, `--php=${ LOCK.php }`, `--wp=${ LOCK.wordpress }`, `--blueprint=${ bp }`,
	`--mount=${ theme }:/wordpress/wp-content/themes/courtneyr-child`,
	`--mount=${ path.join( work, 'out' ) }:/wordpress/sweep-out`,
	...mounts ];
const log = fs.openSync( path.join( work, 'boot.log' ), 'w' );
const started = Date.now();
const proc = spawn( bin, cli, { cwd: work, stdio: [ 'ignore', log, log ], detached: true } );
fs.writeFileSync( path.join( work, 'server.pid' ), String( proc.pid ) );
proc.unref();
const deadline = Date.now() + 20 * 60 * 1000;
for ( ;; ) {
	const text = fs.readFileSync( path.join( work, 'boot.log' ), 'utf8' );
	if ( /Ready! WordPress is running on/.test( text ) ) {
		break;
	}
	if ( /FATAL:|RuntimeException/.test( text ) ||proc.exitCode !== null || Date.now() > deadline ) {
		console.error( text.slice( -4000 ) );
		throw new Error( `Playground didn't print "Ready!" (exit ${ proc.exitCode })` );
	}
	await new Promise( ( ok ) => setTimeout( ok, 1000 ) );
}
if ( ! fs.existsSync( path.join( work, 'out', 'provenance.json' ) ) ) {
	console.error( fs.readFileSync( path.join( work, 'boot.log' ), 'utf8' ).slice( -4000 ) );
	throw new Error( 'The fixture setup step never finished (no provenance.json)' );
}
fs.copyFileSync( path.join( work, 'out', 'provenance.json' ), path.join( work, 'provenance.json' ) );
for ( let i = 0; i < 2; i++ ) {
	await fetch( `http://127.0.0.1:${ port }/` ).then( ( r ) => r.arrayBuffer() ).catch( () => {} );
}
console.log( `Playground ready on http://127.0.0.1:${ port } in ${ Math.round( ( Date.now() - started ) / 1000 ) } s with ${ plugins.length } plugins` );
