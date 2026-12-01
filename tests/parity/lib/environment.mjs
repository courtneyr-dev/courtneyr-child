// Disposable WordPress for the parity run: pinned dependency clones, a minified export of the child,
// a Blueprint that seeds one post per subject, and a Playground server that is ready when its log
// prints "Ready!". Nothing here touches a real site.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..' );
export const REPO = path.resolve( HERE, '..', '..' );
export const LOCK = JSON.parse( fs.readFileSync( path.join( HERE, 'parity.lock.json' ), 'utf8' ) );
export const ADMIN = { user: 'admin', pass: 'parity-admin' };

const git = ( cwd, args, opts = {} ) => execFileSync( 'git', args, { cwd, encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ], ...opts } ).trim();

// Fetch one pinned commit. In CI, PARITY_FETCH_TOKEN (the workflow's read-only token) goes in an HTTP
// header, never in the URL, so no error message can print it; anonymous fetches from runners can get 403.
// A failed fetch is retried twice with a pause: this is setting up dependencies, not a comparison.
function fetchPinned( dir, repo, sha ) {
	const token = process.env.PARITY_FETCH_TOKEN;
	const auth = token ? [ '-c', `http.extraheader=Authorization: Basic ${ Buffer.from( `x-access-token:${ token }` ).toString( 'base64' ) }` ] : [];
	for ( let attempt = 1; ; attempt++ ) {
		try {
			execFileSync( 'git', [ ...auth, 'fetch', '-q', '--depth', '1', `https://github.com/${ repo }`, sha ], { cwd: dir, stdio: [ 'ignore', 'pipe', 'pipe' ] } );
			return;
		} catch ( e ) {
			if ( attempt === 3 ) throw new Error( `git fetch ${ repo } ${ sha } failed 3 times: ${ String( e.stderr || e.message ).split( '\n' )[ 0 ] }` );
			Atomics.wait( new Int32Array( new SharedArrayBuffer( 4 ) ), 0, 0, attempt * 10000 );
		}
	}
}

// Shallow-fetch each pinned repo at its SHA. A clone that already sits at the SHA is reused.
// overrides: { name: sha } replaces a pinned SHA for one run, as a plugin pull request's candidate check
// does; the result records the SHA that ran.
export function pinRepos( workDir, lock = LOCK, overrides = {} ) {
	const out = {};
	for ( const unknown of Object.keys( overrides ).filter( ( n ) => ! lock.repos[ n ] ) ) throw new Error( `--pin ${ unknown }: no such repo in parity.lock.json` );
	for ( const [ name, pinned ] of Object.entries( lock.repos ) ) {
		const spec = overrides[ name ] ? { ...pinned, sha: overrides[ name ], candidate: true } : pinned;
		if ( ! /^[0-9a-f]{40}$/.test( spec.sha ) ) throw new Error( `${ name }: SHA must be 40 hex characters` );
		const dir = path.join( workDir, 'deps', name );
		let at = '';
		try {
			at = git( dir, [ 'rev-parse', 'HEAD' ] );
		} catch {}
		if ( at !== spec.sha ) {
			fs.rmSync( dir, { recursive: true, force: true } );
			fs.mkdirSync( dir, { recursive: true } );
			git( dir, [ 'init', '-q' ] );
			fetchPinned( dir, spec.repo, spec.sha );
			git( dir, [ 'checkout', '-q', 'FETCH_HEAD' ] );
		}
		out[ name ] = { ...spec, dir, version: headerVersion( path.join( dir, spec.header ) ) };
	}
	return out;
}

export function headerVersion( file ) {
	const m = /^[ \t/*#@]*Version:\s*(\S+)/im.exec( fs.readFileSync( file, 'utf8' ).slice( 0, 8192 ) );
	return m ? m[ 1 ] : null;
}

// The child as the deploy ships it: the tracked tree (working-tree edits included, export-ignore
// honored) run through tools/minify-css.mjs with the pinned esbuild.
export function exportChild( workDir, repo = REPO ) {
	const head = git( repo, [ 'rev-parse', 'HEAD' ] );
	const stash = git( repo, [ 'stash', 'create' ] );
	const tree = stash || head;
	const dir = path.join( workDir, 'child-min' );
	fs.rmSync( dir, { recursive: true, force: true } );
	fs.mkdirSync( dir, { recursive: true } );
	const tar = execFileSync( 'git', [ 'archive', tree ], { cwd: repo, maxBuffer: 1 << 30 } );
	execFileSync( 'tar', [ '-x', '-C', dir ], { input: tar } );
	execFileSync( process.execPath, [ path.join( dir, 'tools', 'minify-css.mjs' ), '--dir', path.join( dir, 'assets', 'css' ), '--manifest', path.join( dir, 'css-build.txt' ) ], {
		env: { ...process.env, CR_TOOLS_ROOT: HERE, CR_SOURCE_SHA: head },
		stdio: [ 'ignore', 'pipe', 'pipe' ],
	} );
	return { dir, sha: head, dirty: Boolean( stash ), version: headerVersion( path.join( dir, 'style.css' ) ) };
}

// Site setup: admin password, editor preferences, a striped test image, three categories, and a
// provenance file with versions and every registered block style. Posts are created after boot over
// REST (seed.mjs), from block markup the editor itself serializes.
export function blueprint( lock = LOCK ) {
	const php = `<?php
require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
wp_set_password( '${ ADMIN.pass }', 1 );
update_user_meta( 1, 'wp_persisted_preferences', array(
	'core' => array( 'welcomeGuide' => false, 'fixedToolbar' => false, 'distractionFree' => false, 'showBlockBreadcrumbs' => false ),
	'core/edit-post' => array( 'welcomeGuide' => false, 'welcomeGuideTemplate' => false, 'welcomeGuideStyles' => false ),
	'_modified' => gmdate( 'c' ),
) );
foreach ( array( 'WordPress', 'Accessibility', 'IndieWeb' ) as $n ) { wp_insert_term( $n, 'category' ); }
$dir = WP_CONTENT_DIR . '/uploads/parity';
wp_mkdir_p( $dir );
$image = 'none';
if ( function_exists( 'imagecreatetruecolor' ) ) {
	$im = imagecreatetruecolor( 400, 300 );
	foreach ( array( array( 36, 28, 74 ), array( 243, 229, 184 ), array( 18, 103, 130 ), array( 251, 250, 245 ) ) as $i => $c ) {
		imagefilledrectangle( $im, 0, $i * 75, 399, $i * 75 + 74, imagecolorallocate( $im, $c[0], $c[1], $c[2] ) );
	}
	imagepng( $im, $dir . '/parity.png' );
	$image = 'gd';
}
flush_rewrite_rules();
$plugins = array();
foreach ( get_plugins() as $file => $data ) { $plugins[ $file ] = array( 'version' => $data['Version'], 'active' => is_plugin_active( $file ) ); }
$styles = array();
foreach ( WP_Block_Styles_Registry::get_instance()->get_all_registered() as $block => $list ) {
	foreach ( array_keys( $list ) as $name ) { $styles[] = $block . '/' . $name; }
}
sort( $styles );
$theme = wp_get_theme();
file_put_contents( ABSPATH . 'parity-provenance.json', wp_json_encode( array(
	'wordpress' => get_bloginfo( 'version' ),
	'php' => PHP_VERSION,
	'theme' => array( 'stylesheet' => $theme->get_stylesheet(), 'version' => $theme->get( 'Version' ), 'parent' => $theme->parent() ? $theme->parent()->get_stylesheet() : null, 'parentVersion' => $theme->parent() ? $theme->parent()->get( 'Version' ) : null ),
	'plugins' => $plugins,
	'image' => $image,
	'blockStyles' => $styles,
) ) );
`;
	return {
		$schema: 'https://playground.wordpress.net/blueprint-schema.json',
		meta: { title: 'courtneyr-child editor parity', author: 'tests/parity' },
		preferredVersions: { php: lock.php, wp: lock.wordpress },
		features: { networking: false },
		steps: [
			{ step: 'activateTheme', themeFolderName: 'courtneyr-child' },
			...Object.values( lock.repos ).filter( ( r ) => r.mount.includes( '/plugins/' ) ).map( ( r ) => ( { step: 'activatePlugin', pluginPath: `${ path.basename( r.mount ) }/${ r.header }` } ) ),
			{ step: 'setSiteOptions', options: { permalink_structure: '/%postname%/', blogname: 'courtneyr-child parity', ...( lock.options || {} ) } },
			{ step: 'runPHP', code: php },
		],
	};
}

// Start Playground and resolve when the server log prints "Ready!". --login is left off on purpose:
// with it every cookieless request is a 302, and the front end has to be captured logged out.
export function boot( { workDir, port, child, deps, lock = LOCK, timeoutMs = 20 * 60 * 1000 } ) {
	const bp = path.join( workDir, `blueprint-${ port }.json` );
	fs.writeFileSync( bp, JSON.stringify( blueprint( lock ), null, '\t' ) );
	const bin = path.join( HERE, 'node_modules', '.bin', 'wp-playground-cli' );
	const args = [ 'server', `--port=${ port }`, `--php=${ lock.php }`, `--wp=${ lock.wordpress }`, `--blueprint=${ bp }`,
		`--mount=${ child.dir }:/wordpress/wp-content/themes/courtneyr-child`,
		...Object.values( deps ).map( ( d ) => `--mount=${ d.dir }:${ d.mount }` ) ];
	const logFile = path.join( workDir, `boot-${ port }.log` );
	const log = fs.createWriteStream( logFile );
	const started = Date.now();
	const proc = spawn( bin, args, { cwd: workDir, stdio: [ 'ignore', 'pipe', 'pipe' ], detached: true } );
	const stop = () => new Promise( ( resolve ) => {
		if ( proc.exitCode !== null ) return resolve();
		proc.once( 'exit', resolve );
		try {
			process.kill( -proc.pid, 'SIGTERM' );
		} catch {
			resolve();
		}
		setTimeout( () => {
			try {
				process.kill( -proc.pid, 'SIGKILL' );
			} catch {}
		}, 5000 ).unref();
	} );
	return new Promise( ( resolve, reject ) => {
		let text = '';
		const timer = setTimeout( () => {
			stop();
			reject( new Error( `Playground did not print "Ready!" within ${ timeoutMs / 1000 } s; log: ${ logFile }` ) );
		}, timeoutMs );
		const onData = ( chunk ) => {
			log.write( chunk );
			text += chunk;
			const m = /Ready! WordPress is running on (\S+)/.exec( text );
			if ( m ) {
				clearTimeout( timer );
				proc.stdout.off( 'data', onData );
				proc.stdout.on( 'data', ( c ) => log.write( c ) );
				resolve( { url: m[ 1 ].replace( /\/$/, '' ), bootMs: Date.now() - started, stop, logFile } );
			}
		};
		proc.stdout.on( 'data', onData );
		proc.stderr.on( 'data', ( c ) => log.write( c ) );
		proc.once( 'exit', ( code ) => {
			clearTimeout( timer );
			reject( new Error( `Playground exited with ${ code } before "Ready!"; log: ${ logFile }` ) );
		} );
	} );
}

// Provenance for every result: WordPress, PHP, Ollie, Post Kinds, Post Formats and the child, each with
// the version WordPress reports and the SHA the run mounted.
export async function provenance( request, url, { child, deps, lock = LOCK } ) {
	const res = await request.get( `${ url }/parity-provenance.json` );
	if ( ! res.ok() ) throw new Error( `parity-provenance.json: HTTP ${ res.status() }` );
	const site = await res.json();
	const plugin = ( name ) => site.plugins[ `${ path.basename( lock.repos[ name ].mount ) }/${ lock.repos[ name ].header }` ] || null;
	return {
		wordpress: { version: site.wordpress, requested: lock.wordpress },
		php: { version: site.php, requested: lock.php },
		child: { sha: child.sha, dirty: child.dirty, version: site.theme.version },
		ollie: { sha: deps.ollie.sha, version: site.theme.parentVersion },
		postKinds: { sha: deps[ 'post-kinds' ].sha, version: plugin( 'post-kinds' )?.version, active: plugin( 'post-kinds' )?.active },
		postFormats: { sha: deps[ 'post-formats' ].sha, version: plugin( 'post-formats' )?.version, active: plugin( 'post-formats' )?.active },
		xfn: { sha: deps.xfn.sha, version: plugin( 'xfn' )?.version, active: plugin( 'xfn' )?.active },
		candidates: Object.entries( deps ).filter( ( [ , d ] ) => d.candidate ).map( ( [ n, d ] ) => `${ n }@${ d.sha }` ),
		image: site.image,
		blockStyles: site.blockStyles,
	};
}
