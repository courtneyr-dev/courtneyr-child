// CI fixture for the published-page baseline: a disposable WordPress Playground that serves one
// child build. It pins WordPress, PHP, Ollie and the plugins (lock.json), imports the theme unit
// test WXR at a pinned commit, seeds the baseline fixtures, creates the temporary admin, and
// writes the site's versions for the capture fingerprint.
//
//   node tests/baseline/ci/boot.mjs --theme <child build dir> --work <dir> --port <n> --admin-pass-file <file> [--lock <lock.json>]
//        [--skip-repo <lock.json repo name>] [--seed-file <synthetic PHP seed>]
//        [--mu-plugin <file>]
//
// --lock (or --lock=<file>) names the pins to boot with; without it, the lock.json beside this
// file. A named lock that doesn't exist fails; so does any pin that isn't a full 40-character SHA,
// and any fresh checkout whose HEAD isn't its pin (a deps folder is never reused). The workflow passes each build's own
// lock.json, so a pin bump shows up as a difference between the builds. provenance.json records
// each checkout's actual HEAD, not what the lock asked for.
//
// --mu-plugin mounts one PHP file as a must-use plugin (tests/browser/toc-admin-bar.mjs's admin bar
// links). The published-page baseline never passes it.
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
const args = process.argv.slice( 2 );
// `--name value` or `--name=value`; undefined when absent. A flag with no value fails.
const flag = ( n ) => {
	const eq = args.find( ( a ) => a.startsWith( `--${ n }=` ) );
	if ( eq !== undefined ) {
		const v = eq.slice( n.length + 3 );
		if ( ! v ) {
			throw new Error( `--${ n }= has no value` );
		}
		return v;
	}
	const i = args.indexOf( `--${ n }` );
	if ( i < 0 ) {
		return undefined;
	}
	const v = args[ i + 1 ];
	if ( v === undefined || v.startsWith( '--' ) ) {
		throw new Error( `--${ n } has no value` );
	}
	return v;
};
const opt = ( n ) => {
	const v = flag( n );
	if ( v === undefined ) {
		throw new Error( `--${ n } is required` );
	}
	return v;
};
// A refused boot must not leave an earlier boot's provenance behind for capture to read, so it
// goes before any check can refuse.
const work = path.resolve( opt( 'work' ) );
fs.rmSync( path.join( work, 'out', 'provenance.json' ), { force: true } );
fs.rmSync( path.join( work, 'provenance.json' ), { force: true } );
const lockPath = flag( 'lock' ) === undefined ? path.join( HERE, 'lock.json' ) : path.resolve( flag( 'lock' ) );
if ( ! fs.existsSync( lockPath ) ) {
	throw new Error( `lock file ${ lockPath } doesn't exist` );
}
let LOCK;
try {
	LOCK = JSON.parse( fs.readFileSync( lockPath, 'utf8' ) );
} catch ( e ) {
	throw new Error( `lock file ${ lockPath } isn't valid JSON: ${ e.message }` );
}
const FULL_SHA = /^[0-9a-f]{40}$/;
for ( const [ name, sha ] of [ [ 'wxr', LOCK.wxr?.sha ], ...Object.entries( LOCK.repos || {} ).map( ( [ k, r ] ) => [ k, r?.sha ] ) ] ) {
	if ( ! FULL_SHA.test( String( sha ) ) ) {
		throw new Error( `lock pin ${ name } is ${ JSON.stringify( sha ) }, not a 40-character SHA` );
	}
}
if ( ! LOCK.repos || ! Object.keys( LOCK.repos ).length ) {
	throw new Error( `lock file ${ lockPath } pins no repos` );
}
const theme = path.resolve( opt( 'theme' ) );
const port = Number( opt( 'port' ) );
const pass = fs.readFileSync( opt( 'admin-pass-file' ), 'utf8' ).trim();
// --skip-repo <name> leaves one lock.json repo out (a planted fault in tests/browser checks).
const seedFile = flag( 'seed-file' );
const captureDir = flag( 'capture-dir' );
if ( captureDir && ! seedFile ) {
	throw new Error( '--capture-dir requires a synthetic --seed-file' );
}
const skipAt = args.indexOf( '--skip-repo' );
const skipRepo = skipAt > -1 ? args[ skipAt + 1 ] : null;
if ( skipAt > -1 && ! Object.hasOwn( LOCK.repos, skipRepo ?? '' ) ) {
	throw new Error( `--skip-repo ${ skipRepo }: not a repo in lock.json (${ Object.keys( LOCK.repos ).join( ', ' ) })` );
}
const muAt = args.indexOf( '--mu-plugin' );
const muPlugin = muAt > -1 ? path.resolve( args[ muAt + 1 ] ) : null;
fs.mkdirSync( path.join( work, 'out' ), { recursive: true } );
// Only the files the seed needs go into the site (not ci/node_modules).
const tool = path.join( work, 'tool' );
fs.mkdirSync( path.join( tool, 'ci' ), { recursive: true } );
if ( seedFile ) {
	fs.copyFileSync( path.resolve( seedFile ), path.join( tool, 'custom-seed.php' ) );
} else {
	for ( const f of [ 'seed-fixtures.php', 'privacy.json', 'ci/seed.php' ] ) {
		fs.copyFileSync( path.join( TOOL, f ), path.join( tool, f ) );
	}
}

// Pinned repos, shallow-fetched at their SHAs.
const git = ( cwd, a ) => execFileSync( 'git', a, { cwd, stdio: [ 'ignore', 'pipe', 'pipe' ] } );
const mounts = [];
const heads = {};
for ( const [ name, spec ] of Object.entries( LOCK.repos ).filter( ( [ n ] ) => n !== skipRepo ) ) {
	const dir = path.join( work, 'deps', name );
	// Every boot fetches the pin into an empty folder. A folder left from an earlier boot is never
	// reused: its index flags (skip-worktree, assume-unchanged), replace refs or a .git link could
	// hide an edit from the checks below. CI starts each job in a new $RUNNER_TEMP anyway.
	fs.rmSync( dir, { recursive: true, force: true } );
	fs.mkdirSync( dir, { recursive: true } );
	git( dir, [ 'init', '-q' ] );
	git( dir, [ 'fetch', '-q', '--depth', '1', `https://github.com/${ spec.repo }`, spec.sha ] );
	git( dir, [ 'checkout', '-q', 'FETCH_HEAD' ] );
	// Boot only the pin, from a checkout that is its own clean repository: a fetch can land on
	// another commit, or leave files git reports as changes.
	const kind = 'fetched';
	const real = ( p ) => {
		try {
			return fs.realpathSync( p );
		} catch ( e ) {
			return '';
		}
	};
	const ask = ( a ) => {
		try {
			return git( dir, a ).toString().trim();
		} catch ( e ) {
			return null;
		}
	};
	const top = ask( [ 'rev-parse', '--show-toplevel' ] );
	const gitDir = ask( [ 'rev-parse', '--absolute-git-dir' ] );
	if ( ! top || real( top ) !== real( dir ) || ! gitDir || real( gitDir ) !== real( path.join( dir, '.git' ) ) ) {
		throw new Error( `${ name }: ${ kind } checkout at ${ dir } isn't its own repository (git resolves ${ top || 'nothing' }, git dir ${ gitDir || 'none' })` );
	}
	const head = ask( [ 'rev-parse', 'HEAD' ] );
	if ( ! head ) {
		throw new Error( `${ name }: ${ kind } checkout at ${ dir } has no readable HEAD` );
	}
	const status = ask( [ 'status', '--porcelain', '--ignored', '-uall' ] );
	if ( status === null || status !== '' ) {
		throw new Error( `${ name }: ${ kind } checkout at ${ dir } has changes (git status): ${ ( status ?? 'unreadable' ).split( '\n' ).slice( 0, 3 ).join( '; ' ) }` );
	}
	if ( head !== spec.sha ) {
		throw new Error( `${ name }: ${ kind } checkout is at ${ head }, not the pinned ${ spec.sha }` );
	}
	heads[ name ] = head;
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

// Three tries, 2 s then 4 s apart, for a bad status or a network error. An error page must never be
// saved as the file: its hash would read as a wrong pin.
const download = async ( url ) => {
	const tries = 3;
	for ( let n = 1; ; n++ ) {
		let problem;
		try {
			const res = await fetch( url );
			if ( res.ok ) {
				return Buffer.from( await res.arrayBuffer() );
			}
			problem = `HTTP ${ res.status }`;
		} catch ( e ) {
			problem = `network error (${ e.cause?.code || e.cause?.message || e.message })`;
		}
		if ( n === tries ) {
			throw new Error( `${ url }: ${ problem } after ${ tries } tries` );
		}
		console.error( `${ url }: ${ problem }, try ${ n } of ${ tries }` );
		await new Promise( ( ok ) => setTimeout( ok, n * 2000 ) );
	}
};

// The WXR at its pinned commit, checked against its recorded hash.
const wxr = path.join( work, 'wxr.xml' );
if ( ! seedFile ) {
	if ( ! fs.existsSync( wxr ) ) {
		fs.writeFileSync( wxr, await download( `https://raw.githubusercontent.com/${ LOCK.wxr.repo }/${ LOCK.wxr.sha }/${ LOCK.wxr.path }` ) );
	}
	const hash = crypto.createHash( 'sha256' ).update( fs.readFileSync( wxr ) ).digest( 'hex' );
	if ( hash !== LOCK.wxr.sha256 ) {
		throw new Error( `WXR hash ${ hash } isn't the pinned ${ LOCK.wxr.sha256 }` );
	}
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
${ seedFile ? "require '/wordpress/baseline-tool/custom-seed.php';" : `
require '/wordpress/baseline-tool/ci/seed.php';
$swi_ids = get_option( 'cr_baseline_swi_comments' );
if ( ! is_array( $swi_ids ) || array( 'mixed', 'xonly' ) !== array_keys( $swi_ids ) || array( 'linkedin', 'x', 'plain' ) !== array_keys( (array) $swi_ids['mixed'] ) || array( 'x' ) !== array_keys( (array) $swi_ids['xonly'] ) ) { throw new RuntimeException( 'seed left no SWI comment IDs' ); }
file_put_contents( '/wordpress/baseline-out/swi-comments.json', wp_json_encode( $swi_ids ) );
` }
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
	'pins' => json_decode( ${ JSON.stringify( JSON.stringify( { repos: heads, wxr: LOCK.wxr.sha } ) ) }, true ),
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
		...( seedFile ? [] : [ { step: 'importWxr', file: { resource: 'vfs', path: '/wordpress/baseline-wxr.xml' } } ] ),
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
	...( seedFile ? [] : [ `--mount=${ wxr }:/wordpress/baseline-wxr.xml` ] ),
	...( captureDir ? [ `--mount=${ path.resolve( captureDir ) }:/mnt/storybook-capture` ] : [] ),
	...( muPlugin ? [ `--mount=${ muPlugin }:/wordpress/wp-content/mu-plugins/${ path.basename( muPlugin ) }` ] : [] ),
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
	if ( proc.exitCode !== null || proc.signalCode !== null || Date.now() > deadline ) {
		console.error( text.slice( -4000 ) );
		throw new Error( `Playground didn't print "Ready!" (exit ${ proc.exitCode }, signal ${ proc.signalCode })` );
	}
	await new Promise( ( ok ) => setTimeout( ok, 1000 ) );
}
fs.copyFileSync( path.join( work, 'out', 'provenance.json' ), path.join( work, 'provenance.json' ) );
if ( ! seedFile ) {
	fs.copyFileSync( path.join( work, 'out', 'swi-comments.json' ), path.join( work, 'swi-comments.json' ) );
}
// Playground answers the first request with a one-time redirect; take it here, not in capture.
for ( let i = 0; i < 2; i++ ) {
	await fetch( `http://127.0.0.1:${ port }/` ).then( ( r ) => r.arrayBuffer() ).catch( () => {} );
}
console.log( `Playground ready on http://127.0.0.1:${ port } in ${ Math.round( ( Date.now() - started ) / 1000 ) } s` );
