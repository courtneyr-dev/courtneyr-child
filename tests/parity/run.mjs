#!/usr/bin/env node
// Editor-to-front parity run.
//
//   node tests/parity/run.mjs [--subjects all|smoke|changed|changed+smoke|<id,id>] [--base <git ref>]
//        [--viewports desktop,pixel7] [--schemes light,dark] [--shard 1/4] [--concurrency 2]
//        [--out <dir>] [--work <dir>] [--port 9500] [--coverage-check]
//
// Boots a disposable WordPress 7.2 Playground with the minified child, Ollie, Post Kinds and Post Formats
// at the SHAs in parity.lock.json, seeds one post per subject, captures each subject in the editor iframe
// and on its permalink, and compares computed styles (exact colors, families and weights; ±0.5px lengths)
// and pixels (unmasked pixels only, ±3 device px alignment, connected-region check, 2% bar). A comparison
// failure is never retried. Exit 0 only when every pair passes or matches an allowlist entry.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HERE, REPO, LOCK, pinRepos, exportChild, boot, provenance } from './lib/environment.mjs';
import { VIEWPORTS, SCHEMES, launch, login, newContext, captureFront, captureEditor } from './lib/capture.mjs';
import { compareStyles } from './lib/compare.mjs';
import { comparePixels, readPng, writePng } from './lib/pixels.mjs';
import { loadAllowlist, allowed, contextDiffs } from './lib/allowlist.mjs';
import { seed } from './lib/seed.mjs';

const args = process.argv.slice( 2 );
const opt = ( name, fallback ) => ( args.includes( name ) ? args[ args.indexOf( name ) + 1 ] : fallback );
const list = ( v ) => v.split( ',' ).map( ( x ) => x.trim() ).filter( Boolean );

const OUT = path.resolve( opt( '--out', path.join( HERE, 'results' ) ) );
const WORK = path.resolve( opt( '--work', path.join( HERE, '.work' ) ) );
const PORT = Number( opt( '--port', '9500' ) );
const CONCURRENCY = Number( opt( '--concurrency', '2' ) );
const viewports = list( opt( '--viewports', Object.keys( VIEWPORTS ).join( ',' ) ) );
const schemes = list( opt( '--schemes', SCHEMES.join( ',' ) ) );
const [ shardIndex, shardCount ] = opt( '--shard', '1/1' ).split( '/' ).map( Number );
fs.mkdirSync( OUT, { recursive: true } );
fs.mkdirSync( WORK, { recursive: true } );

const globRe = ( g ) => new RegExp( '^' + g.replace( /[.+^${}()|[\]\\]/g, '\\$&' ).replace( /\*\*/g, '\u0000' ).replace( /\*/g, '[^/]*' ).replace( /\u0000/g, '.*' ) + '$' );
const matchesAny = ( file, globs ) => globs.some( ( g ) => globRe( g ).test( file ) );

// null when git can't diff against the base (a new branch, a missing ref): the caller runs everything.
function changedFiles( base ) {
	let out;
	try {
		out = execFileSync( 'git', [ 'diff', '--name-only', `${ base }...HEAD` ], { cwd: REPO, encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } );
	} catch {
		return null;
	}
	const dirty = execFileSync( 'git', [ 'diff', '--name-only', 'HEAD' ], { cwd: REPO, encoding: 'utf8' } );
	return [ ...new Set( [ ...out.split( '\n' ), ...dirty.split( '\n' ) ].filter( Boolean ) ) ];
}

async function select( all, globalSources ) {
	const mode = opt( '--subjects', 'all' );
	const parts = new Set( mode.split( '+' ) );
	if ( parts.has( 'all' ) ) return { mode, picked: all };
	const picked = new Map();
	if ( parts.has( 'smoke' ) ) for ( const s of all.filter( ( x ) => x.smoke ) ) picked.set( s.id, s );
	if ( parts.has( 'changed' ) ) {
		const files = changedFiles( opt( '--base', 'origin/main' ) );
		if ( ! files ) {
			console.log( `changed: git could not diff against ${ opt( '--base', 'origin/main' ) }; every subject` );
			return { mode, picked: all };
		}
		const global = files.filter( ( f ) => matchesAny( f, globalSources ) );
		for ( const s of all ) if ( global.length || files.some( ( f ) => matchesAny( f, s.sources ) ) ) picked.set( s.id, s );
		console.log( `changed: ${ files.length } files${ global.length ? `, ${ global.length } global (${ global.slice( 0, 3 ).join( ', ' ) }…): every subject` : '' }` );
	}
	if ( ! [ ...parts ].some( ( p ) => [ 'smoke', 'changed' ].includes( p ) ) ) {
		for ( const id of list( mode ) ) {
			const s = all.find( ( x ) => x.id === id );
			if ( ! s ) throw new Error( `unknown subject ${ id }` );
			picked.set( id, s );
		}
	}
	return { mode, picked: [ ...picked.values() ] };
}

async function pool( items, size, fn ) {
	const results = [];
	let next = 0;
	await Promise.all( Array.from( { length: Math.min( size, items.length ) }, async () => {
		while ( next < items.length ) {
			const i = next++;
			results[ i ] = await fn( items[ i ], i );
		}
	} ) );
	return results;
}

const stats = ( xs ) => {
	const v = xs.filter( ( x ) => typeof x === 'number' ).sort( ( a, b ) => a - b );
	if ( ! v.length ) return null;
	return { n: v.length, min: v[ 0 ], median: v[ Math.floor( v.length / 2 ) ], max: v[ v.length - 1 ], total: v.reduce( ( a, b ) => a + b, 0 ) };
};

async function comparePair( browser, url, state, subject, viewport, scheme, allow ) {
	const device = VIEWPORTS[ viewport ];
	const dpr = device.deviceScaleFactor || 1;
	const tag = `${ subject.id }--${ viewport }-${ scheme }`;
	const r = { subject: subject.id, viewport, scheme, pass: false, failures: [], allowed: [] };
	const t0 = Date.now();
	const frontCtx = await newContext( browser, { url, device, scheme } );
	const editorCtx = await newContext( browser, { url, device, scheme, storageState: state } );
	try {
		// Editor first, so the front's stylesheets can say which of the editor's body classes they name.
		const editor = await captureEditor( editorCtx, url, subject, subject.postId, dpr, { expectWrapper: subject.expectWrapper } );
		const front = await captureFront( frontCtx, url, subject, dpr, editor.probe.context.bodyClasses );
		r.timing = { frontMs: front.ms, editorMs: editor.ms };
		r.attempts = { front: front.attempts, editor: editor.attempts };
		r.fontRewrites = { front: frontCtx.fontRewrites.rewrites, editor: editorCtx.fontRewrites.rewrites };
		r.painted = { editor: editor.painted, front: front.painted };
		r.canvas = editor.canvas;
		const diffs = [
			...compareStyles( editor.probe.nodes, front.probe.nodes ).map( ( d ) => ( { scope: 'style', ...d } ) ),
			...contextDiffs( editor.probe.context, front.probe.context ),
		];
		for ( const key of new Set( [ ...Object.keys( editor.painted ), ...Object.keys( front.painted ) ] ) ) {
			const e = ( editor.painted[ key ] || [] ).join( ', ' );
			const f = ( front.painted[ key ] || [] ).join( ', ' );
			if ( e !== f ) diffs.push( { scope: 'style', key, kind: 'painted-font', property: 'painted-font', editor: e, front: f } );
		}
		// An empty root (0 px wide or tall) has nothing to screenshot: both empty passes the pixel stage,
		// one empty is a size mismatch.
		const box = ( p ) => `${ Math.round( p.box.width * dpr ) }×${ Math.round( p.box.height * dpr ) }`;
		const pixel = editor.empty || front.empty
			? ( editor.empty && front.empty ? { pass: true, failures: [], reasons: [], empty: true } : { pass: false, failures: [ { kind: 'size-mismatch', editor: box( editor.probe ), front: box( front.probe ) } ], reasons: [ 'one side is empty' ] } )
			: comparePixels( { png: readPng( editor.png ), masks: editor.masks }, { png: readPng( front.png ), masks: front.masks }, { dpr } );
		r.pixel = { diffPct: pixel.diffPct, shift: pixel.shift, maskedPct: pixel.maskedPct, largestRegion: pixel.largestRegion, size: pixel.size, empty: pixel.empty, reasons: pixel.reasons };
		for ( const d of pixel.failures ) diffs.push( { scope: 'pixel', key: 'root', ...d } );
		for ( const d of diffs ) {
			const entry = allowed( allow, subject.id, d );
			if ( entry ) r.allowed.push( { entry: entry.id, ...d } );
			else r.failures.push( d );
		}
		r.pass = r.failures.length === 0;
		if ( ! r.pass ) {
			const dir = path.join( OUT, 'artifacts', tag );
			fs.mkdirSync( dir, { recursive: true } );
			if ( editor.png.length ) fs.writeFileSync( path.join( dir, 'editor.png' ), editor.png );
			if ( front.png.length ) fs.writeFileSync( path.join( dir, 'front.png' ), front.png );
			if ( pixel.diffPng ) fs.writeFileSync( path.join( dir, 'diff.png' ), writePng( pixel.diffPng ) );
		}
	} catch ( e ) {
		// A root that renders on one side only is a parity failure; anything else is a run error.
		if ( e.parity ) {
			const d = { ...e.parity, editor: e.parity.side === 'editor' ? String( e.message ).split( '\n' )[ 0 ] : 'present', front: e.parity.side === 'front' ? String( e.message ).split( '\n' )[ 0 ] : 'not reached' };
			const entry = allowed( allow, subject.id, d );
			if ( entry ) r.allowed.push( { entry: entry.id, ...d } );
			else r.failures.push( d );
			r.pass = r.failures.length === 0;
		}
		else {
			const d = { scope: 'run', kind: 'error', editor: String( e.message ).split( '\n' )[ 0 ], front: '' };
			const q = allow.find( ( x ) => x.scope === 'quarantine' && x.subject === subject.id );
			if ( q ) r.allowed.push( { entry: q.id, ...d } );
			else r.failures.push( d );
			r.pass = r.failures.length === 0;
		}
		if ( e.shot ) {
			const dir = path.join( OUT, 'artifacts', tag );
			fs.mkdirSync( dir, { recursive: true } );
			fs.writeFileSync( path.join( dir, 'error-viewport.png' ), e.shot );
		}
	} finally {
		await frontCtx.close();
		await editorCtx.close();
	}
	r.ms = Date.now() - t0;
	return r;
}

function report( result ) {
	const lines = [ `# Editor parity: ${ result.summary.pass ? 'pass' : 'FAIL' }`, '' ];
	const p = result.provenance;
	lines.push( `WordPress ${ p.wordpress.version }, PHP ${ p.php.version }, child ${ p.child.sha.slice( 0, 12 ) }${ p.child.dirty ? ' (dirty)' : '' } v${ p.child.version }, Ollie ${ p.ollie.sha.slice( 0, 12 ) } v${ p.ollie.version }, Post Kinds ${ p.postKinds.sha.slice( 0, 12 ) } v${ p.postKinds.version }, Post Formats ${ p.postFormats.sha.slice( 0, 12 ) } v${ p.postFormats.version }.`, '' );
	const s = result.summary;
	lines.push( `Subjects ${ s.subjects } (${ result.selection }), pairs ${ s.pairs }, passed ${ s.passed }, failed ${ s.failed }. Boot ${ ( result.timing.bootMs / 1000 ).toFixed( 1 ) } s, total ${ ( result.timing.totalMs / 1000 ).toFixed( 1 ) } s, shard ${ result.shard }.`, '' );
	const quarantined = result.results.filter( ( r ) => r.allowed?.some( ( a ) => a.entry.startsWith( 'quarantine-' ) ) );
	if ( quarantined.length ) lines.push( `Quarantined pairs (differences recorded, not gating): ${ quarantined.length }: ${ [ ...new Set( quarantined.map( ( r ) => r.subject ) ) ].join( ', ' ) }.`, '' );
	if ( result.coverage ) lines.push( `Coverage: ${ result.coverage.rows } rows, ${ result.coverage.required } required, ${ result.coverage.covered } covered, ${ result.coverage.excluded } excluded, ${ result.coverage.missing } missing.`, '' );
	if ( result.problems.length ) lines.push( '## Run problems', '', ...result.problems.map( ( x ) => `- ${ x }` ), '' );
	const failed = result.results.filter( ( r ) => ! r.pass );
	if ( failed.length ) {
		lines.push( '## Failures', '', '| Subject | View | What | Editor | Front |', '|---|---|---|---|---|' );
		for ( const r of failed ) {
			for ( const f of r.failures.slice( 0, 12 ) ) lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | ${ f.scope } ${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind || '' } | ${ String( f.editor ?? '' ).replace( /\|/g, '\\|' ) } | ${ String( f.front ?? '' ).replace( /\|/g, '\\|' ) } |` );
			if ( r.failures.length > 12 ) lines.push( `| ${ r.subject } | ${ r.viewport } ${ r.scheme } | … ${ r.failures.length - 12 } more | | |` );
		}
		lines.push( '' );
	}
	return lines.join( '\n' );
}

async function main() {
	const t0 = Date.now();
	const problems = [];
	// allowlist.json: hand-written exceptions. baseline-gaps.json: differences main already had when the
	// harness landed, recorded by merge.mjs --record-gaps; any change to either observed value fails.
	const allow = { entries: [], problems: [] };
	for ( const file of [ 'allowlist.json', 'baseline-gaps.json' ] ) {
		if ( ! fs.existsSync( path.join( HERE, file ) ) ) continue;
		const a = loadAllowlist( path.join( HERE, file ) );
		allow.entries.push( ...a.entries );
		problems.push( ...a.problems.map( ( p ) => `${ file }: ${ p }` ) );
	}
	const { subjects, GLOBAL_SOURCES } = await import( './subjects.mjs' );
	const { mode, picked } = await select( subjects, GLOBAL_SOURCES );
	const mine = picked.slice().sort( ( a, b ) => a.id.localeCompare( b.id ) ).filter( ( _s, i ) => i % shardCount === shardIndex - 1 );
	console.log( `subjects: ${ mine.length } of ${ picked.length } selected (${ mode }), shard ${ shardIndex }/${ shardCount }; ${ viewports.join( '+' ) } × ${ schemes.join( '+' ) }` );

	const deps = pinRepos( WORK );
	const child = exportChild( WORK );
	const srv = await boot( { workDir: WORK, port: PORT, child, deps } );
	console.log( `boot: ${ ( srv.bootMs / 1000 ).toFixed( 1 ) } s at ${ srv.url }` );
	const browser = await launch();
	let result;
	try {
		const probeCtx = await browser.newContext();
		const prov = await provenance( probeCtx.request, srv.url, { child, deps } );
		await probeCtx.close();
		fs.writeFileSync( path.join( WORK, 'provenance.json' ), JSON.stringify( prov ) );
		if ( prov.wordpress.version !== LOCK.wordpress ) problems.push( `WordPress ${ prov.wordpress.version } booted; parity.lock.json asks for ${ LOCK.wordpress }` );
		if ( ! prov.postKinds.active || ! prov.postFormats.active ) problems.push( 'Post Kinds or Post Formats is not active' );
		if ( prov.image !== 'gd' ) problems.push( 'no GD in Playground PHP: the image fixtures have no image' );

		let coverage = null;
		if ( args.includes( '--coverage-check' ) ) {
			const { generate } = await import( './coverage/generate.mjs' );
			const manifest = await generate( { depsDir: path.join( WORK, 'deps' ), runtimeFile: path.join( WORK, 'provenance.json' ) } );
			fs.writeFileSync( path.join( OUT, 'coverage-manifest.json' ), JSON.stringify( manifest, null, '\t' ) );
			coverage = manifest.counts;
			for ( const r of manifest.rows.filter( ( x ) => x.status === 'missing' ) ) problems.push( `coverage: required row ${ r.id } has no fixture (${ r.sources.join( ', ' ) })` );
			for ( const f of manifest.stale ) problems.push( `coverage: ${ f } is stale; run node tests/parity/coverage/generate.mjs --deps <deps> --runtime <provenance.json> --write` );
			for ( const id of manifest.unusedExclusions ) problems.push( `coverage: exclusion ${ id } names no row` );
			for ( const id of manifest.unknownCovers ) problems.push( `coverage: a subject covers ${ id }, which is not a row` );
		}

		const state = await login( browser, srv.url );
		const tSeed = Date.now();
		// Every run seeds every subject's post, so blocks that list other posts (dashboards, feeds) see the
		// same site in every shard and in the pull-request job; only this run's subjects are captured.
		const seeded = await seed( browser, srv.url, state, subjects );
		const seedMs = Date.now() - tSeed;
		const jobs = [];
		const results = [];
		for ( const s of mine ) {
			const info = seeded[ s.id ] || { error: 'seed: no result' };
			if ( info.error ) {
				for ( const viewport of viewports ) for ( const scheme of schemes ) results.push( { subject: s.id, viewport, scheme, pass: false, failures: [ { scope: 'run', kind: 'seed', editor: info.error, front: '' } ], allowed: [] } );
				continue;
			}
			const subject = { ...s, postId: info.id, link: info.link };
			for ( const viewport of viewports ) for ( const scheme of schemes ) jobs.push( { subject, viewport, scheme } );
		}
		const tPairs = Date.now();
		results.push( ...await pool( jobs, CONCURRENCY, async ( j, i ) => {
			const r = await comparePair( browser, srv.url, state, j.subject, j.viewport, j.scheme, allow.entries );
			console.log( `${ String( i + 1 ).padStart( 3 ) }/${ jobs.length } ${ r.pass ? 'pass' : 'FAIL' } ${ r.subject } ${ r.viewport } ${ r.scheme } ${ ( r.ms / 1000 ).toFixed( 1 ) }s${ r.pass ? '' : `  ${ r.failures.slice( 0, 3 ).map( ( f ) => `${ f.scope }:${ f.key ? `${ f.key }.` : '' }${ f.property || f.class || f.kind }` ).join( ' ' ) }` }` );
			return r;
		} ) );
		const pairsMs = Date.now() - tPairs;
		const passed = results.filter( ( r ) => r.pass ).length;
		result = {
			schema: 'courtneyr-child/editor-parity@1',
			when: new Date().toISOString(),
			selection: mode,
			shard: `${ shardIndex }/${ shardCount }`,
			provenance: { ...prov, blockStyles: undefined },
			coverage,
			problems,
			summary: { pass: ! problems.length && passed === results.length, subjects: mine.length, pairs: results.length, passed, failed: results.length - passed },
			timing: {
				bootMs: srv.bootMs, seedMs, pairsMs, totalMs: Date.now() - t0, concurrency: CONCURRENCY,
				pairMs: stats( results.map( ( r ) => r.ms ) ), editorMs: stats( results.map( ( r ) => r.timing?.editorMs ) ), frontMs: stats( results.map( ( r ) => r.timing?.frontMs ) ),
			},
			results,
		};
	} finally {
		await browser.close();
		await srv.stop();
	}
	const name = shardCount > 1 ? `results-shard-${ shardIndex }-of-${ shardCount }` : 'results';
	fs.writeFileSync( path.join( OUT, `${ name }.json` ), JSON.stringify( result, null, '\t' ) );
	fs.writeFileSync( path.join( OUT, `${ name }.md` ), report( result ) );
	console.log( '\n' + report( result ).split( '\n' ).slice( 0, 8 ).join( '\n' ) );
	console.log( `\nresults: ${ path.join( OUT, `${ name }.json` ) }` );
	process.exitCode = result.summary.pass ? 0 : 1;
}

main().catch( ( e ) => {
	console.error( e );
	process.exitCode = 2;
} );
