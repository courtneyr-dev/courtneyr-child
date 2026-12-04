import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { captureFixture, environmentNamed } from './capture.mjs';
import { harnessSource } from './harness.mjs';
import { sha256 } from './inputs.mjs';

const [action, directory] = process.argv.slice( 2 );
assert.ok( directory && ( action === 'prepare' || action === 'probe' ), 'Usage: hosted-probe.mjs <prepare|probe> <runner directory>' );
const baseUrl = 'http://127.0.0.1:9400';
const commit = execFileSync( 'git', [ 'rev-parse', 'HEAD' ], { encoding: 'utf8' } ).trim();
assert.match( commit, /^[0-9a-f]{40}$/ );
const harnessFile = 'cr-hosted-capture.php';
const keyFile = path.join( directory, 'key' );
const mountedDir = path.join( directory, 'mount' );
const phpKeyHash = '/mnt/storybook-capture/hash';

if ( action === 'prepare' ) {
	fs.mkdirSync( mountedDir, { recursive: true } );
	const key = crypto.randomBytes( 32 ).toString( 'hex' );
	fs.writeFileSync( keyFile, key, { mode: 0o600, flag: 'wx' } );
	fs.writeFileSync( path.join( mountedDir, 'hash' ), sha256( key ), { mode: 0o600, flag: 'wx' } );
	fs.writeFileSync( path.join( mountedDir, harnessFile ), harnessSource( baseUrl, phpKeyHash ), { flag: 'wx' } );
	fs.writeFileSync( path.join( mountedDir, 'cr-hosted-identity.php' ), `<?php
defined( 'ABSPATH' ) || exit;
add_action( 'send_headers', static function (): void {
	if ( 'courtneyr-child' === get_stylesheet() && '/wordpress/wp-content/themes/courtneyr-child' === get_stylesheet_directory() ) {
		header( 'X-Cr-Hosted-Fixture: ${ commit }' );
	}
} );
`, { flag: 'wx' } );
} else {
	const key = fs.readFileSync( keyFile, 'utf8' );
	const session = {
		target: { baseUrl },
		harness: { file: harnessFile, key },
		verifyResponse: ( response ) => ( {
			ok: response.headers.get( 'x-cr-hosted-fixture' ) === commit,
			detail: 'the runner did not serve its pinned child-theme mount',
		} ),
	};
	const forbidden = [
		{ label: 'capture key', value: key },
		{ label: 'capture key hash', value: sha256( key ) },
		{ label: 'PHP key hash path', value: phpKeyHash },
		{ label: 'workspace path', value: process.cwd() },
	];
	const environment = environmentNamed( 't269' );
	for ( const fixture of environment.fixtures ) {
		const result = await captureFixture( session, fixture, forbidden, path.join( directory, 'raw' ) );
		console.log( `PASS ${ fixture.id } ${ fixture.route } ${ sha256( result.doc ) }` );
	}
	console.log( `${ environment.fixtures.length } recipes rendered twice with matching normalized HTML` );
}
