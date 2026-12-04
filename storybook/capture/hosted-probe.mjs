import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { captureFixture, environmentNamed, mirrorAssets, writeInside } from './capture.mjs';
import { harnessSource } from './harness.mjs';
import { sha256 } from './inputs.mjs';

const [action, directory, provenanceFile] = process.argv.slice( 2 );
assert.ok( directory && ( action === 'prepare' || action === 'probe' ), 'Usage: hosted-probe.mjs <prepare|probe> <runner directory> [provenance.json]' );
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
	assert.ok( provenanceFile, 'The hosted probe needs WordPress provenance.' );
	const runtime = JSON.parse( fs.readFileSync( provenanceFile, 'utf8' ) );
	const environment = environmentNamed( 't269' );
	const captured = [];
	for ( const fixture of environment.fixtures ) {
		const result = await captureFixture( session, fixture, forbidden, path.join( directory, 'raw' ) );
		captured.push( result );
		console.log( `PASS ${ fixture.id } ${ fixture.route } ${ sha256( result.doc ) }` );
	}
	const assets = await mirrorAssets( session.target, process.cwd(), captured.map( ( result ) => result.doc ) );
	const report = {
		source: commit,
		recipe: environment.id,
		runtime,
		fixtures: Object.fromEntries( captured.map( ( { fixture, doc, component, census } ) => [ fixture.id, {
			route: fixture.route,
			doc: sha256( doc ),
			component: component === null ? null : sha256( component ),
			template: census.template,
			rendered: census.rendered,
		} ] ) ),
		assets: Object.fromEntries( [ ...assets ].map( ( [ file, bytes ] ) => [ file, { bytes: bytes.length, sha256: sha256( bytes ) } ] ) ),
	};
	const metadata = JSON.stringify( report, null, '\t' ) + '\n';
	const total = Buffer.byteLength( metadata ) + captured.reduce( ( size, { doc } ) => size + Buffer.byteLength( doc ), 0 )
		+ [ ...assets.values() ].reduce( ( size, bytes ) => size + bytes.length, 0 );
	assert.ok( total <= environment.maxBytes, `Hosted review bundle exceeds ${ environment.maxBytes } bytes: ${ total }` );
	const bundle = path.join( directory, 'review' );
	fs.mkdirSync( bundle );
	for ( const { fixture, doc } of captured ) {
		writeInside( bundle, `docs/${ fixture.id }.html`, doc );
	}
	for ( const [ file, bytes ] of assets ) {
		for ( const { label, value } of forbidden ) {
			assert.ok( ! bytes.includes( Buffer.from( value ) ), `Mirrored asset ${ file } contains ${ label }` );
		}
		writeInside( bundle, `site/${ file }`, bytes );
	}
	writeInside( bundle, 'capture-report.json', metadata );
	console.log( `${ captured.length } recipes rendered twice with matching normalized HTML, ${ assets.size } assets, ${ total } bytes` );
}
