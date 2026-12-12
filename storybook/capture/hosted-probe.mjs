import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { treeHash } from '../../.claude/skills/verify-courtneyr-child/verify.mjs';
import { buildManifest, captureFixture, environmentNamed, mirrorAssets, patternFiles, siteGet, sourcesAndNotesFromCensus, writeInside } from './capture.mjs';
import { harnessSource } from './harness.mjs';
import { engineId, sha256, themeInputs } from './inputs.mjs';

const [action, directory, provenanceFile, themeArchive] = process.argv.slice( 2 );
assert.ok( directory && ( action === 'prepare' || action === 'probe' ), 'Usage: hosted-probe.mjs <prepare|probe> <runner directory> [provenance.json] [exported theme directory]' );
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
	assert.ok( provenanceFile && themeArchive, 'The hosted probe needs WordPress provenance and the exported theme.' );
	const runtime = JSON.parse( fs.readFileSync( provenanceFile, 'utf8' ) );
	const environment = environmentNamed( process.env.STORYBOOK_ENV || 't269' );
	const checkout = process.cwd();
	const before = ( await siteGet( session, '/', 'site' ) ).body;
	const facts = JSON.parse( before );
	const packageState = ( version, head ) => {
		assert.match( head, /^[0-9a-f]{40}$/ );
		return { version, git: { head, dirty: false } };
	};
	assert.equal( facts.wordpress, runtime.wordpress );
	assert.equal( facts.php, runtime.php );
	assert.equal( facts.parent.version, runtime.parent );
	const expected = environment.name === 't269' ? [ 'post-kinds-for-indieweb-in-block-themes' ] : environment.plugins;
	assert.deepEqual( facts.plugins.map( ( plugin ) => plugin.slug ).sort(), expected );
	const lock = JSON.parse( fs.readFileSync( 'tests/baseline/ci/lock.json', 'utf8' ) );
	const plugins = {};
	for ( const { slug, version } of facts.plugins ) {
		const [ name, spec ] = Object.entries( lock.repos ).find( ( [ , repo ] ) => repo.mount.endsWith( '/plugins/' + slug ) );
		assert.equal( version, runtime.plugins[ `${ slug }/${ spec.header }` ] );
		assert.equal( runtime.pins.repos[ name ], spec.sha );
		plugins[ slug ] = packageState( version, spec.sha );
	}
	const siteFacts = {
		name: 'Hosted WordPress Playground',
		seed: 'hosted synthetic Storybook seed',
		wordpress: facts.wordpress,
		php: facts.php,
		parentTheme: { slug: facts.parent.slug, ...packageState( facts.parent.version, runtime.pins.repos.ollie ) },
		plugins,
		content: facts.content,
	};
	const patterns = patternFiles( checkout );
	const captured = [];
	for ( const fixture of environment.fixtures ) {
		const result = await captureFixture( session, fixture, forbidden, path.join( directory, 'raw' ) );
		if ( environment.name === 'conversations' ) {
			assert.match( result.doc, /<body\b[^>]*\bclass="[^"]*\bsingle-post\b/, `${ fixture.route } served ${ result.census.template } instead of a single post` );
			assert.ok( result.doc.includes( `<link rel="canonical" href="http://fixture.invalid${ fixture.route }"` ), `Missing link to ${ fixture.route }` );
		}
		if ( fixture.id === 'page-chat' ) {
			for ( const display of [ 'bubbles', 'irc' ] ) {
				assert.equal( result.doc.split( 'chatlog--' + display ).length, 2, display );
			}
			assert.equal( result.doc.split( 'When do we meet?' ).length, 3 );
		}
		if ( fixture.id.startsWith( 'page-social-' ) ) {
			const mixed = fixture.id === 'page-social-replies';
			assert.equal( result.doc.split( 'swi-provider-linkedin' ).length - 1, mixed ? 1 : 0 );
			assert.equal( result.doc.split( 'swi-provider-x' ).length - 1, 1 );
			assert.equal( result.doc.split( 'swi-source-label' ).length - 1, mixed ? 2 : 1 );
			assert.equal( result.doc.includes( 'Pat Plain' ), mixed );
		}
		if ( fixture.id.startsWith( 'page-toc-' ) ) {
			const contents = result.doc.match( /<nav\b[^>]*\bcr-toc--generated\b[^>]*>[\s\S]*?<\/nav>/ )?.[ 0 ];
			assert.ok( contents, `${ fixture.id } must render the WordPress table of contents.` );
			const links = [ ...contents.matchAll( /href="#([^"]+)"/g ) ].map( ( match ) => match[ 1 ] );
			assert.equal( new Set( links ).size, 6, `${ fixture.id } must link all six sections.` );
			for ( const id of links ) {
				assert.ok( result.doc.includes( `id="${ id }"` ), `${ fixture.id } must render the target ${ id }.` );
			}
		}
		if ( fixture.id === 'pattern-cr-home-field-notes' ) {
			for ( const block of [ 'post-glyph', 'term-chips' ] ) {
				assert.deepEqual( result.census.rendered[ `block:courtneyr/${ block }` ], { calls: 4, empty: 0 }, `Field Notes must render one lead and three supporting entries (${ block }).` );
			}
		}
		captured.push( { ...result, ...sourcesAndNotesFromCensus( fixture, result.census, checkout, patterns ) } );
		console.log( `PASS ${ fixture.id } ${ fixture.route } ${ sha256( result.doc ) }` );
	}
	const assets = await mirrorAssets( session.target, process.cwd(), captured.map( ( result ) => result.doc ) );
	assert.equal( ( await siteGet( session, '/', 'site' ) ).body, before, 'WordPress changed during fixture capture.' );
	const manifest = buildManifest( {
		env: environment.name,
		source: { commit, treeHash: treeHash( themeArchive ), themeVersion: runtime.theme },
		inputs: { theme: themeInputs( checkout, commit ), recipe: environment.id, engine: engineId( checkout, commit ) },
		siteFacts,
		captured,
		assets,
	} );
	const metadata = JSON.stringify( manifest, null, '\t' ) + '\n';
	const total = Buffer.byteLength( metadata ) + captured.reduce( ( size, { doc } ) => size + Buffer.byteLength( doc ), 0 )
		+ [ ...assets.values() ].reduce( ( size, bytes ) => size + bytes.length, 0 );
	assert.ok( total <= environment.maxBytes, `Hosted review bundle exceeds ${ environment.maxBytes } bytes: ${ total }` );
	for ( const { label, value } of forbidden ) {
		assert.ok( ! metadata.includes( value ), `Manifest contains ${ label }` );
		for ( const [ file, bytes ] of assets ) {
			assert.ok( ! bytes.includes( Buffer.from( value ) ), `Mirrored asset ${ file } contains ${ label }` );
		}
	}
	const bundle = path.join( directory, 'review' );
	fs.mkdirSync( bundle );
	for ( const { fixture, doc } of captured ) {
		writeInside( bundle, `docs/${ fixture.id }.html`, doc );
	}
	for ( const [ file, bytes ] of assets ) {
		writeInside( bundle, `site/${ file }`, bytes );
	}
	writeInside( bundle, 'manifest.json', metadata );
	console.log( `${ captured.length } recipes rendered twice with matching normalized HTML, ${ assets.size } assets, ${ total } bytes` );
}
