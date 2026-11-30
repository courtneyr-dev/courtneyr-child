// `npm run baseline:selftest`: proves baseline.mjs catches the faults it claims to. A local server
// returns selftest/post.html and its feeds; each fault is served as its own build, captured with
// baseline.mjs's own capture() at 1280x800 and 320x800 in light and dark, then diffed by running
// the CLI. Each fault must exit 1 with the expected kinds, two captures of the same build must exit
// 0, a ledger row must approve exactly what it names, and a row without approved_by must be refused.
// No WordPress needed. Exit 1 on a miss.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { capture } from './baseline.mjs';

const here = path.dirname( fileURLToPath( import.meta.url ) );
const page = fs.readFileSync( path.join( here, 'selftest', 'post.html' ), 'utf8' );
const item = ( body ) => `<item><title>Baseline self-test post</title><link>http://127.0.0.1/post/</link><guid isPermaLink="false">st-1</guid><description><![CDATA[${ body }]]></description></item>`;
const feed = ( body ) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Self-test</title>${ item( body ) }</channel></rss>`;
const FEED_BODY = '<p>A paragraph with <a href="/elsewhere/">a link</a> in it.</p>';

// Each build is the page (and feed body) the server returns while it is current.
const BUILDS = {
	base: { html: page, feed: FEED_BODY },
	padding: { html: page.replace( '<article class="card"><h3>Second', '<article class="card" style="padding:18px"><h3>Second' ), feed: FEED_BODY },
	color: { html: page.replace( '<a href="/elsewhere/">', '<a href="/elsewhere/" style="color:#b3261e">' ), feed: FEED_BODY },
	heading: { html: page.replace( '<h2>Closing section</h2>', '' ), feed: FEED_BODY },
	feed: { html: page, feed: '<p>A paragraph with <a href="/elsewhere/">a changed link</a> in it.</p>' },
};
let current = 'base';
const server = http.createServer( ( req, res ) => {
	const url = new URL( req.url, 'http://x' );
	const b = BUILDS[ current ];
	if ( url.pathname === '/feed/' || url.searchParams.get( 'feed' ) === 'rss2' ) {
		res.writeHead( 200, { 'content-type': 'application/rss+xml' } ).end( feed( b.feed ) );
	} else if ( url.pathname === '/post/' ) {
		res.writeHead( 200, { 'content-type': 'text/html' } ).end( b.html );
	} else {
		res.writeHead( 404 ).end( 'not found' );
	}
} );
await new Promise( ( ok ) => server.listen( 0, '127.0.0.1', ok ) );
const base = `http://127.0.0.1:${ server.address().port }`;

const dir = process.env.CR_BASELINE_SELFTEST_DIR || fs.mkdtempSync( path.join( os.tmpdir(), 'cr-baseline-selftest-' ) );
const routes = [ { name: 'post', path: '/post/', single: true } ];
const opts = { base, dir, routes, views: [ '1280x800', '320x800' ], schemes: [ 'light', 'dark' ], auths: [ 'out' ], privacy: false, log: () => {} };
for ( const build of [ 'base', 'base-again', ...Object.keys( BUILDS ).filter( ( b ) => b !== 'base' ) ] ) {
	current = build === 'base-again' ? 'base' : build;
	await capture( { ...opts, build } );
	// The site feed per build, as capture() stores it when the privacy pass runs.
	fs.mkdirSync( path.join( dir, build, '_site' ), { recursive: true } );
	fs.writeFileSync( path.join( dir, build, '_site', 'feed.xml' ), feed( BUILDS[ current ].feed ) );
}
server.close();

const ledgerFile = ( rows ) => {
	const f = path.join( dir, `ledger-${ Math.random().toString( 36 ).slice( 2 ) }.json` );
	fs.writeFileSync( f, JSON.stringify( rows ) );
	return f;
};
const empty = ledgerFile( [] );
const run = ( a, b, ledger = empty ) => {
	const r = spawnSync( process.execPath, [ path.join( here, 'baseline.mjs' ), 'diff', a, b, '--dir', dir, '--ledger', ledger ], { encoding: 'utf8' } );
	const report = fs.existsSync( path.join( dir, 'diffs', `${ a }--${ b }`, 'report.json' ) ) ? JSON.parse( fs.readFileSync( path.join( dir, 'diffs', `${ a }--${ b }`, 'report.json' ), 'utf8' ) ) : null;
	return { code: r.status, out: ( r.stdout + r.stderr ).trim(), counts: report?.unmatchedCounts || {}, diffs: report?.diffs || [] };
};

let failed = 0;
const check = ( name, ok, detail ) => {
	failed += ok ? 0 : 1;
	console.log( `${ ok ? 'PASS' : 'FAIL' }  ${ name }${ detail ? `\n      ${ detail }` : '' }` );
};
const has = ( r, kind, pred = () => true ) => r.diffs.some( ( d ) => d.kind === kind && d.approved === null && pred( d ) );
const summary = ( r ) => `exit ${ r.code }; unmatched ${ JSON.stringify( r.counts ) }`;

const same = run( 'base', 'base-again' );
check( 'identical builds exit 0', same.code === 0 && ! same.diffs.length, summary( same ) );

const pad = run( 'base', 'padding' );
check( '(a) 2px padding on one card exits 1 with pixel and cards padding diffs', pad.code === 1 && has( pad, 'pixels' ) && has( pad, 'style', ( d ) => /^cards\[1\].*\|padding-top$/.test( d.target ) && d.before === '16px' && d.after === '18px' ), summary( pad ) );

const color = run( 'base', 'color' );
check( '(b) color change on one link exits 1 with pixel and link color diffs', color.code === 1 && has( color, 'pixels' ) && has( color, 'style', ( d ) => /^a\[\d+\].*\|color$/.test( d.target ) && d.after === 'rgb(179, 38, 30)' ), summary( color ) );

const heading = run( 'base', 'heading' );
check( '(c) removed heading exits 1 with outline and names diffs', heading.code === 1 && has( heading, 'outline', ( d ) => d.before.includes( 'h2 Closing section' ) ) && has( heading, 'names', ( d ) => d.before.includes( 'Closing section' ) ), summary( heading ) );

const fd = run( 'base', 'feed' );
check( '(d) feed HTML change exits 1 with feed diffs', fd.code === 1 && has( fd, 'feed', ( d ) => d.after.includes( 'a changed link' ) ) && ! has( fd, 'pixels' ), summary( fd ) );

// The ledger approves exactly what a row names. A link's color also moves border-top-color and
// outline-color (both currentColor), so the row names any property of that link whose new value is
// the new color. Approving it leaves the pixels open; approving both closes the run.
const colorStyle = ledgerFile( [ { route: 'post', view: '*/*/out', kind: 'style', target: 'a[*]*|*', before: '*', after: 'rgb(179, 38, 30)', reason: 'self-test', approved_by: 'selftest' } ] );
const partial = run( 'base', 'color', colorStyle );
check( 'a style row approves the color diff and leaves the pixels failing', partial.code === 1 && ! has( partial, 'style' ) && has( partial, 'pixels' ), summary( partial ) );
const both = ledgerFile( [
	{ route: 'post', view: '*/*/out', kind: 'style', target: 'a[*]*|*', before: '*', after: 'rgb(179, 38, 30)', reason: 'self-test', approved_by: 'selftest' },
	{ route: '/post/', view: '*', kind: 'pixels', target: '0,0,1280,2000', before: '*', after: '*', reason: 'self-test', approved_by: 'selftest' },
] );
const closed = run( 'base', 'color', both );
check( 'style and pixel rows together approve the color change: exit 0', closed.code === 0, summary( closed ) );

const unsigned = run( 'base', 'color', ledgerFile( [ { route: '*', view: '*', kind: '*', target: '*', before: '*', after: '*', reason: 'no approver', approved_by: '' } ] ) );
check( 'a ledger row without approved_by is refused: exit 2', unsigned.code === 2 && /approved_by/.test( unsigned.out ), `exit ${ unsigned.code }: ${ unsigned.out.split( '\n' ).pop() }` );

if ( ! process.env.CR_BASELINE_SELFTEST_DIR ) {
	fs.rmSync( dir, { recursive: true, force: true } );
}
console.log( failed ? `\n${ failed } check(s) failed.` : '\nAll checks passed.' );
process.exitCode = failed ? 1 : 0;
