// One self-test per case from the 2026-11-30 Sol review of #409 and #410. Each fails on the reviewed
// heads (e4bee4b, 10d70c9) and passes once the false-pass path is closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { chromium } from 'playwright';
import { comparePixels } from '../lib/pixels.mjs';
import { propertyMatches } from '../lib/compare.mjs';
import { allowed, loadAllowlist } from '../lib/allowlist.mjs';
import os from 'node:os';
import { recordGaps, staleEntries, idleEntries } from '../lib/ratchet.mjs';
import { changedSelection } from '../lib/select.mjs';
import { settleFonts } from '../lib/capture.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const REPO = path.resolve( HERE, '..', '..', '..' );

const solid = ( w, h, v = 255 ) => {
	const png = new PNG( { width: w, height: h } );
	for ( let i = 0; i < w * h; i++ ) png.data.set( [ v, v, v, 255 ], i * 4 );
	return png;
};

test( 'C1: a 3 px edge added at the top is not cropped away by the alignment search', () => {
	const a = solid( 100, 100 );
	const b = solid( 100, 100 );
	for ( let y = 0; y < 3; y++ ) for ( let x = 0; x < 100; x++ ) b.data.set( [ 0, 0, 0, 255 ], ( y * 100 + x ) * 4 );
	const r = comparePixels( { png: a, masks: [] }, { png: b, masks: [] } );
	assert.equal( r.pass, false, `passed with shift ${ JSON.stringify( r.shift ) } and ${ r.diffPct }%` );
	assert.ok( r.largestRegion.cssPx2 >= 300, `region ${ r.largestRegion.cssPx2 }` );
} );

test( 'C1 control: a pure 3 px drift of interior content still passes', () => {
	const a = solid( 100, 100 );
	const b = solid( 100, 100 );
	for ( let y = 40; y < 50; y++ ) for ( let x = 20; x < 80; x++ ) a.data.set( [ 0, 0, 0, 255 ], ( y * 100 + x ) * 4 );
	for ( let y = 43; y < 53; y++ ) for ( let x = 20; x < 80; x++ ) b.data.set( [ 0, 0, 0, 255 ], ( y * 100 + x ) * 4 );
	const r = comparePixels( { png: a, masks: [] }, { png: b, masks: [] } );
	assert.equal( r.pass, true, r.reasons.join( '; ' ) );
} );

test( 'C2: quarantine never accepts a missing root, a missing node, an ambiguous node or a crash', () => {
	const entries = [ { id: 'quarantine-feed', scope: 'quarantine', subject: 'feed', views: [ 'pixel7 light' ], kinds: [ 'size-mismatch' ] } ];
	assert.equal( allowed( entries, 'feed', { scope: 'render', key: 'root', kind: 'root-count', side: 'front', count: 0, editor: 'present', front: 'x' }, 'pixel7 light' ), null );
	assert.equal( allowed( entries, 'feed', { scope: 'style', key: 'title', kind: 'unpaired', editor: 1, front: 0 }, 'pixel7 light' ), null );
	assert.equal( allowed( entries, 'feed', { scope: 'style', key: 'title', kind: 'ambiguous', editor: 1, front: 2 }, 'pixel7 light' ), null );
	assert.equal( allowed( entries, 'feed', { scope: 'run', kind: 'error', editor: 'boom', front: '' }, 'pixel7 light' ), null );
	// Only the documented view and failure kind.
	assert.equal( allowed( entries, 'feed', { scope: 'pixel', key: 'root', kind: 'size-mismatch', editor: '1×1', front: '1×9' }, 'desktop light' ), null );
	assert.equal( allowed( entries, 'feed', { scope: 'pixel', key: 'root', kind: 'region', value: 900 }, 'pixel7 light' ), null );
	assert.equal( allowed( entries, 'feed', { scope: 'pixel', key: 'root', kind: 'size-mismatch', editor: '1×1', front: '1×9' }, 'pixel7 light' )?.id, 'quarantine-feed' );
} );

test( 'C3: a webfont that fails to load is reported even when both sides fall back alike', async () => {
	const font = fs.readdirSync( path.join( REPO, 'assets', 'fonts' ) ).find( ( f ) => f.endsWith( '.woff2' ) );
	const browser = await chromium.launch();
	try {
		const run = async ( status ) => {
			const page = await browser.newPage();
			await page.route( '**/probe.woff2', ( r ) => ( status === 200 ? r.fulfill( { status, contentType: 'font/woff2', body: fs.readFileSync( path.join( REPO, 'assets', 'fonts', font ) ) } ) : r.fulfill( { status, body: 'missing' } ) ) );
			await page.route( 'http://parity.test/', ( r ) => r.fulfill( { contentType: 'text/html', body: `<!doctype html><style>@font-face{font-family:Probe;src:url(/probe.woff2) format("woff2");font-display:block}</style><div class="parity-subject"><p data-parity-key="root" style="font-family:Probe,serif">Text</p></div>` } ) );
			await page.goto( 'http://parity.test/' );
			const out = await page.evaluate( settleFonts );
			await page.close();
			return out;
		};
		assert.deepEqual( ( await run( 200 ) ).failed, [] );
		const failed = ( await run( 404 ) ).failed;
		assert.ok( failed.length >= 1 && failed.every( ( f ) => /Probe/.test( f ) ), JSON.stringify( failed ) );
	} finally {
		await browser.close();
	}
} );

test( 'C5: the editor seeds the aside scrap from the saved title, the way the visitor render does', () => {
	const require = createRequire( import.meta.url );
	const api = require( path.join( REPO, 'assets', 'js', 'editor-parity.js' ) );
	const scrap = { papers: [ '#efeaf9', '#e6f2f8', '#f3f1eb' ], tilts: [ '-0.6deg', '0.45deg', '-0.35deg' ], paperShift: 4, tiltShift: 6 };
	// Expected values printed by PHP: AsideScrap\scrap_style( Stamps\seed( (string) $id, $title ) ).
	assert.equal( api.scrapStyle( 5, 'Parity probe', scrap ), '--cr-scrap-paper:#efeaf9;--cr-scrap-tilt:-0.35deg' );
	assert.equal( api.scrapStyle( 42, 'Renamed aside', scrap ), '--cr-scrap-paper:#e6f2f8;--cr-scrap-tilt:0.45deg' );
	assert.equal( api.scrapStyle( 1234, 'Café — “quotes”', scrap ), '--cr-scrap-paper:#e6f2f8;--cr-scrap-tilt:0.45deg' );
} );

test( 'C6: the ±0.5 allowance applies to px only; a percentage moves by nothing', () => {
	assert.equal( propertyMatches( 'border-top-left-radius', '20%', '20.5%' ), false );
	assert.equal( propertyMatches( 'border-top-left-radius', '20.4px', '20px' ), true );
	assert.equal( propertyMatches( 'line-height', '1.5', '1.6' ), false );
} );

test( 'D1: a template, part, pattern, theme.json, styles, CSS, JS, fixture or baseline change selects every subject', () => {
	const all = Array.from( { length: 117 }, ( _x, i ) => ( { id: `s${ i }`, smoke: i < 4, sources: [] } ) );
	for ( const f of [ 'templates/single.html', 'parts/header.html', 'patterns/cr-hcard.php', 'theme.json', 'styles/dark.json', 'assets/css/cr-post-kinds.css', 'assets/js/theme-toggle/no-flash.js', 'inc/aside-scrap.php', 'blocks/term-chips/render.php', 'tests/parity/coverage/plugin-examples.json', 'tests/parity/baseline-gaps.json', 'some/new/unclassified.file' ] ) {
		assert.equal( changedSelection( [ f ], all ).length, 117, f );
	}
	// Files that can't change a render keep the run to the smoke set.
	assert.equal( changedSelection( [ 'docs/testing.md', 'tests/php/x-test.php', 'storybook/recipes.md' ], all ).length, 4 );
} );

test( 'D2: a gap entry matches only its recorded view, and a larger region or share fails', () => {
	const entries = recordGaps( [
		{ subject: 'weather', viewport: 'desktop', scheme: 'light', failures: [ { scope: 'style', key: 'root', kind: 'style', property: 'display', editor: 'grid', front: 'block' } ], allowed: [] },
		{ subject: 'accent', viewport: 'desktop', scheme: 'light', failures: [ { scope: 'pixel', key: 'root', kind: 'region', value: 1432 } ], allowed: [] },
	], { sha: 'abc', date: '2026-11-30' } );
	const style = { scope: 'style', key: 'root', kind: 'style', property: 'display', editor: 'grid', front: 'block' };
	assert.ok( allowed( entries, 'weather', style, 'desktop light' ) );
	assert.equal( allowed( entries, 'weather', style, 'pixel7 light' ), null );
	assert.ok( allowed( entries, 'accent', { scope: 'pixel', key: 'root', kind: 'region', value: 1432 }, 'desktop light' ) );
	assert.equal( allowed( entries, 'accent', { scope: 'pixel', key: 'root', kind: 'region', value: 1575.2 }, 'desktop light' ), null );
	assert.equal( allowed( entries, 'accent', { scope: 'pixel', key: 'root', kind: 'region', value: 1432 }, 'pixel7 light' ), null );
} );

test( 'D2: a gap entry that a full matrix no longer needs is reported stale', () => {
	const entries = recordGaps( [ { subject: 'a', viewport: 'desktop', scheme: 'light', failures: [ { scope: 'style', key: 'root', kind: 'style', property: 'color', editor: 'x', front: 'y' } ], allowed: [] } ], { sha: 'abc', date: '2026-11-30' } );
	assert.deepEqual( staleEntries( entries, [ { subject: 'a', viewport: 'desktop', scheme: 'light', failures: [], allowed: [] } ] ).map( ( e ) => e.id ), entries.map( ( e ) => e.id ) );
} );

test( 'D2: a gap entry in the old view-list format is refused, so it cannot match every view', () => {
	const file = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-' ) ), 'g.json' );
	fs.writeFileSync( file, JSON.stringify( { entries: [ { id: 'gap-x-style-root-display', scope: 'style', subject: 'x', key: 'root', property: 'display', editor: 'grid', front: 'block', views: [ 'desktop light' ], owner: 'o', reason: 'r', date: '2026-11-30', expires: '2027-03-31' } ] } ) );
	assert.ok( loadAllowlist( file, '2026-11-30' ).problems.some( ( p ) => p.includes( 'per view' ) ) );
} );

test( 'D2: a recorded missing key (unpaired) matches itself in its view, and nothing else', () => {
	const unpaired = { scope: 'style', key: 'button', kind: 'unpaired', editor: 0, front: 1 };
	const entries = recordGaps( [ { subject: 'search', viewport: 'desktop', scheme: 'light', failures: [ unpaired ], allowed: [] } ], { sha: 'abc', date: '2026-11-30' } );
	assert.ok( allowed( entries, 'search', unpaired, 'desktop light' ) );
	assert.equal( allowed( entries, 'search', { ...unpaired, front: 2 }, 'desktop light' ), null );
	assert.equal( allowed( entries, 'search', { ...unpaired, kind: 'ambiguous' }, 'desktop light' ), null );
	assert.equal( allowed( entries, 'search', unpaired, 'pixel7 light' ), null );
} );

test( 'D2: a share or region under its bar in one run is idle, not stale; an exact difference that is gone is stale', () => {
	const entries = recordGaps( [ { subject: 'a', viewport: 'desktop', scheme: 'light', failures: [ { scope: 'pixel', key: 'root', kind: 'region', value: 140 }, { scope: 'style', key: 'root', kind: 'style', property: 'color', editor: 'x', front: 'y' } ], allowed: [] } ], { sha: 'abc', date: '2026-11-30' } );
	const clean = [ { subject: 'a', viewport: 'desktop', scheme: 'light', failures: [], allowed: [] } ];
	assert.deepEqual( staleEntries( entries, clean ).map( ( e ) => e.property ), [ 'color' ] );
	assert.deepEqual( idleEntries( entries, clean ).map( ( e ) => e.kind ), [ 'region' ] );
} );

test( 'C2: quarantine covers a capture that never repeated only when the entry names it; a missing root stays refused', () => {
	const unstable = { scope: 'render', key: 'root', kind: 'unstable', side: 'editor', count: 5, editor: 'x', front: 'not reached' };
	const named = [ { id: 'q', scope: 'quarantine', subject: 's', views: [ 'desktop dark' ], kinds: [ 'unstable' ] } ];
	const unnamed = [ { id: 'q', scope: 'quarantine', subject: 's', views: [ 'desktop dark' ], kinds: [ 'size-mismatch' ] } ];
	assert.equal( allowed( named, 's', unstable, 'desktop dark' )?.id, 'q' );
	assert.equal( allowed( unnamed, 's', unstable, 'desktop dark' ), null );
	assert.equal( allowed( named, 's', { ...unstable, kind: 'root-count', count: 0 }, 'desktop dark' ), null );
} );
