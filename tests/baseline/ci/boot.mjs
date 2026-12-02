// CI fixture for the published-page baseline: a disposable WordPress Playground that serves one
// child build. It pins WordPress, PHP, Ollie and the plugins (lock.json), imports the theme unit
// test WXR at a pinned commit, seeds the baseline fixtures, creates the temporary admin, and
// writes the site's versions for the capture fingerprint.
//
//   node tests/baseline/ci/boot.mjs --theme <child build dir> --work <dir> --port <n> --admin-pass-file <file>
//        [--skip-repo <lock.json repo name>]
//
// Resolves when Playground prints "Ready!", writes <work>/server.pid and <work>/provenance.json,
// and leaves the server running for capture. Kill the pid when done.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const TOOL = path.resolve( HERE, '..' );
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
// --skip-repo <name> leaves one lock.json repo out (a planted fault in tests/browser checks).
const skipAt = args.indexOf( '--skip-repo' );
const skipRepo = skipAt > -1 ? args[ skipAt + 1 ] : null;
if ( skipAt > -1 && ! Object.hasOwn( LOCK.repos, skipRepo ?? '' ) ) {
	throw new Error( `--skip-repo ${ skipRepo }: not a repo in lock.json (${ Object.keys( LOCK.repos ).join( ', ' ) })` );
}
fs.mkdirSync( path.join( work, 'out' ), { recursive: true } );
// Only the files the seed needs go into the site (not ci/node_modules).
const tool = path.join( work, 'tool' );
fs.mkdirSync( path.join( tool, 'ci' ), { recursive: true } );
for ( const f of [ 'seed-fixtures.php', 'privacy.json', 'ci/seed.php' ] ) {
	fs.copyFileSync( path.join( TOOL, f ), path.join( tool, f ) );
}

// Pinned repos, shallow-fetched at their SHAs.
const git = ( cwd, a ) => execFileSync( 'git', a, { cwd, stdio: [ 'ignore', 'pipe', 'pipe' ] } );
const mounts = [];
for ( const [ name, spec ] of Object.entries( LOCK.repos ).filter( ( [ n ] ) => n !== skipRepo ) ) {
	const dir = path.join( work, 'deps', name );
	if ( ! fs.existsSync( path.join( dir, spec.header ) ) ) {
		fs.rmSync( dir, { recursive: true, force: true } );
		fs.mkdirSync( dir, { recursive: true } );
		git( dir, [ 'init', '-q' ] );
		git( dir, [ 'fetch', '-q', '--depth', '1', `https://github.com/${ spec.repo }`, spec.sha ] );
		git( dir, [ 'checkout', '-q', 'FETCH_HEAD' ] );
	}
	// Plugins version their assets by file time (?ver=<mtime>); a fresh checkout's times would
	// change every page's HTML between boots, so every file gets one fixed time.
	const fixed = new Date( '2026-01-01T00:00:00Z' );
	const stamp = ( d ) => {
		for ( const name of fs.readdirSync( d ) ) {
			if ( name === '.git' ) {
				continue;
			}
			const f = path.join( d, name );
			if ( fs.statSync( f ).isDirectory() ) {
				stamp( f );
			}
			fs.utimesSync( f, fixed, fixed );
		}
	};
	stamp( dir );
	mounts.push( `--mount=${ dir }:${ spec.mount }` );
}

// The WXR at its pinned commit, checked against its recorded hash.
const wxr = path.join( work, 'wxr.xml' );
if ( ! fs.existsSync( wxr ) ) {
	const res = await fetch( `https://raw.githubusercontent.com/${ LOCK.wxr.repo }/${ LOCK.wxr.sha }/${ LOCK.wxr.path }` );
	fs.writeFileSync( wxr, Buffer.from( await res.arrayBuffer() ) );
}
const hash = crypto.createHash( 'sha256' ).update( fs.readFileSync( wxr ) ).digest( 'hex' );
if ( hash !== LOCK.wxr.sha256 ) {
	throw new Error( `WXR hash ${ hash } isn't the pinned ${ LOCK.wxr.sha256 }` );
}

const php = `<?php
// Print the real error: a fatal otherwise shows only WordPress's generic error page.
register_shutdown_function( function () {
	$e = error_get_last();
	if ( $e && in_array( $e['type'], array( E_ERROR, E_PARSE, E_COMPILE_ERROR, E_CORE_ERROR ), true ) ) {
		echo( 'FATAL: ' . $e['message'] . ' in ' . $e['file'] . ':' . $e['line'] . "\n" );
	}
} );
set_exception_handler( function ( $e ) {
	echo( 'EXCEPTION: ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine() . "\n" );
	exit( 1 );
} );
define( 'WP_DISABLE_FATAL_ERROR_HANDLER', true );
require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
update_option( 'timezone_string', 'UTC' );
$id = wp_insert_user( array( 'user_login' => 'cr-baseline-admin', 'user_email' => 'cr-baseline-admin@example.invalid', 'display_name' => 'Baseline Admin', 'role' => 'administrator', 'user_pass' => ${ JSON.stringify( pass ) } ) );
if ( is_wp_error( $id ) ) { throw new RuntimeException( $id->get_error_message() ); }
// Install content (Hello world!, its comment) carries the boot time and shows in recent-post
// lists, so it gets a fixed date; the WXR and the seed date their own posts.
global $wpdb;
$fixed = '2025-01-01 00:00:00';
$wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->posts} SET post_date = %s, post_date_gmt = %s WHERE post_date > '2026-11-28'", $fixed, $fixed ) );
$wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->comments} SET comment_date = %s, comment_date_gmt = %s WHERE comment_date > '2026-11-28'", $fixed, $fixed ) );
// One local avatar for every user and commenter: Gravatar is a third-party origin the capture
// blocks, and the blocked image painted the admin bar's avatar differently between shards.
$avatar = wp_upload_dir()['basedir'] . '/cr-baseline-avatar.svg';
file_put_contents( $avatar, '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#7a6f9b"/></svg>' );
wp_mkdir_p( WPMU_PLUGIN_DIR );
file_put_contents( WPMU_PLUGIN_DIR . '/cr-baseline-avatar.php', <<<'MU'
<?php
// Baseline fixture: one local avatar, so no capture waits on a blocked Gravatar request.
add_filter( 'pre_get_avatar_data', function ( $args ) {
	$args['url'] = wp_upload_dir()['baseurl'] . '/cr-baseline-avatar.svg';
	$args['found_avatar'] = true;
	return $args;
} );
MU
);
require '/wordpress/baseline-tool/ci/seed.php';
$swi_ids = get_option( 'cr_baseline_swi_comments' );
if ( ! is_array( $swi_ids ) || array( 'mixed', 'xonly' ) !== array_keys( $swi_ids ) || array( 'linkedin', 'x', 'plain' ) !== array_keys( (array) $swi_ids['mixed'] ) || array( 'x' ) !== array_keys( (array) $swi_ids['xonly'] ) ) { throw new RuntimeException( 'seed left no SWI comment IDs' ); }
file_put_contents( '/wordpress/baseline-out/swi-comments.json', wp_json_encode( $swi_ids ) );
$wpdb->query( "UPDATE {$wpdb->posts} SET post_modified = post_date, post_modified_gmt = post_date_gmt" );
wp_cache_flush();
$plugins = array();
foreach ( get_plugins() as $file => $data ) { if ( is_plugin_active( $file ) ) { $plugins[ $file ] = $data['Version']; } }
ksort( $plugins );
$theme = wp_get_theme();
file_put_contents( '/wordpress/baseline-out/provenance.json', wp_json_encode( array(
	'wordpress' => get_bloginfo( 'version' ),
	'php' => PHP_VERSION,
	'theme' => $theme->get( 'Version' ),
	'parent' => $theme->parent() ? $theme->parent()->get( 'Version' ) : null,
	'plugins' => $plugins,
	'lock' => ${ JSON.stringify( JSON.stringify( LOCK ) ) },
) ) );
`;
const blueprint = {
	$schema: 'https://playground.wordpress.net/blueprint-schema.json',
	preferredVersions: { php: LOCK.php, wp: LOCK.wordpress },
	features: { networking: false },
	steps: [
		// WP-cron's core auto-update replaced 7.2-RC3 with a newer nightly about 40 s after boot,
		// mid-capture (core asset URLs changed from ?ver=7.2-RC3 to ?ver=7.2-RC3-65804). No
		// updater and no cron keep the site at the pinned build for the whole run.
		{ step: 'defineWpConfigConsts', consts: { AUTOMATIC_UPDATER_DISABLED: true, WP_AUTO_UPDATE_CORE: false, DISABLE_WP_CRON: true } },
		{ step: 'activateTheme', themeFolderName: 'courtneyr-child' },
		...Object.entries( LOCK.repos ).filter( ( [ n, r ] ) => n !== skipRepo && r.mount.includes( '/plugins/' ) ).map( ( [ , r ] ) => r ).map( ( r ) => ( { step: 'activatePlugin', pluginPath: `${ path.basename( r.mount ) }/${ r.header }` } ) ),
		{ step: 'setSiteOptions', options: { permalink_structure: '/%postname%/', blogname: 'courtneyr-child baseline' } },
		{ step: 'importWxr', file: { resource: 'vfs', path: '/wordpress/baseline-wxr.xml' } },
		{ step: 'runPHP', code: php },
	],
};
const bp = path.join( work, 'blueprint.json' );
fs.writeFileSync( bp, JSON.stringify( blueprint, null, '\t' ) );

const bin = path.join( HERE, 'node_modules', '.bin', 'wp-playground-cli' );
const cli = [ 'server', `--port=${ port }`, `--php=${ LOCK.php }`, `--wp=${ LOCK.wordpress }`, `--blueprint=${ bp }`,
	`--mount=${ theme }:/wordpress/wp-content/themes/courtneyr-child`,
	`--mount=${ tool }:/wordpress/baseline-tool`,
	`--mount=${ path.join( work, 'out' ) }:/wordpress/baseline-out`,
	`--mount=${ wxr }:/wordpress/baseline-wxr.xml`,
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
	if ( proc.exitCode !== null || Date.now() > deadline ) {
		console.error( text.slice( -4000 ) );
		throw new Error( `Playground didn't print "Ready!" (exit ${ proc.exitCode })` );
	}
	await new Promise( ( ok ) => setTimeout( ok, 1000 ) );
}
fs.copyFileSync( path.join( work, 'out', 'provenance.json' ), path.join( work, 'provenance.json' ) );
fs.copyFileSync( path.join( work, 'out', 'swi-comments.json' ), path.join( work, 'swi-comments.json' ) );
// Playground answers the first request with a one-time redirect; take it here, not in capture.
for ( let i = 0; i < 2; i++ ) {
	await fetch( `http://127.0.0.1:${ port }/` ).then( ( r ) => r.arrayBuffer() ).catch( () => {} );
}
console.log( `Playground ready on http://127.0.0.1:${ port } in ${ Math.round( ( Date.now() - started ) / 1000 ) } s` );
