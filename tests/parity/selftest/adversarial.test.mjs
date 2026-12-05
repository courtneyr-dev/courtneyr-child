// The pre-review adversarial self-check (plan.md, 2026-11-30), one block per item, against the real
// capture, comparator, pixel diff and allowlist code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { chromium } from 'playwright';
import { stampAndProbe, newContext, captureFront } from '../lib/capture.mjs';
import { compareStyles, propertyMatches, PROPS } from '../lib/compare.mjs';
import { comparePixels } from '../lib/pixels.mjs';
import { allowed, loadAllowlist } from '../lib/allowlist.mjs';
import { recordGaps } from '../lib/ratchet.mjs';

let browser;
test.before( async () => {
	browser = await chromium.launch();
} );
test.after( async () => {
	await browser?.close();
} );

const probe = async ( html, { emulate } = {} ) => {
	const page = await browser.newPage();
	if ( emulate ) await page.emulateMedia( emulate );
	await page.setContent( html );
	const out = await page.evaluate( stampAndProbe, { container: '.parity-subject', root: '.card', keys: { text: '.text' }, masks: [], props: PROPS } );
	await page.close();
	return out;
};
const card = ( { outer = 'oklch(30% 0.1 260)', middle = 'rgba(255, 255, 255, 0.5)', image = 'none', css = '' } = {} ) => `<!doctype html><style>${ css }</style>
<div class="parity-subject" style="background:${ outer };background-image:${ image }"><div class="card" style="background-color:${ middle };padding:10px"><p class="text" style="margin:0;color:#241c4a">Text</p></div></div>`;

// 1. Contrast is judged over the background actually painted behind the text.
test( '1. painted background: translucent layers composite over the first opaque fill, in oklch()', async () => {
	const p = await probe( card() );
	assert.equal( p.nodes.text.styles[ 'background-color' ], 'rgba(0, 0, 0, 0)', 'the node itself is transparent' );
	assert.match( p.nodes.text.styles[ 'painted-background' ], /^rgb\(\d+, \d+, \d+\)$/ );
	assert.notEqual( p.nodes.text.styles[ 'painted-background' ], 'rgb(255, 255, 255)' );
} );

test( '1. painted background: an ancestor change the node\'s own background-color hides fails the comparator', async () => {
	const e = await probe( card( { middle: 'rgba(255, 255, 255, 0.4)' } ) );
	const f = await probe( card() );
	assert.deepEqual( compareStyles( e.nodes, f.nodes ).map( ( d ) => `${ d.key }.${ d.property }` ).sort(), [ 'root.background-color', 'root.painted-background', 'text.painted-background' ] );
} );

test( '1. painted background: a gradient ancestor is reported as the gradient over its color', async () => {
	const p = await probe( card( { image: 'linear-gradient(red, blue)' } ) );
	assert.match( p.nodes.text.styles[ 'painted-background' ], /^linear-gradient\(.*\) over rgb\(/ );
} );

test( '1. painted background: light and dark resolve to different backdrops; forced colors resolve to the system color', async () => {
	const css = ':root{--bg:#fbfaf5}:root[data-theme=dark]{--bg:#1a1714}';
	const light = await probe( card( { outer: 'var(--bg)', middle: 'transparent', css } ) );
	const dark = await probe( card( { outer: 'var(--bg)', middle: 'transparent', css } ).replace( '<!doctype html>', '<!doctype html><html data-theme="dark">' ) );
	assert.equal( light.nodes.text.styles[ 'painted-background' ], 'rgb(251, 250, 245)' );
	assert.equal( dark.nodes.text.styles[ 'painted-background' ], 'rgb(26, 23, 20)' );
	const forced = await probe( card( { outer: '#1a1714', middle: 'transparent' } ), { emulate: { forcedColors: 'active' } } );
	assert.notEqual( forced.nodes.text.styles[ 'painted-background' ], 'rgb(26, 23, 20)', 'forced colors replace the authored fill' );
} );

// 2. A missing page or fixture fails; nothing passes by skipping.
test( '2. a front page that is not HTTP 200 fails the capture', async () => {
	const ctx = await newContext( browser, { url: 'http://parity.test', device: { viewport: { width: 800, height: 600 } }, scheme: 'light' } );
	await ctx.route( 'http://parity.test/**', ( r ) => r.fulfill( { status: 404, contentType: 'text/html', body: '<div class="parity-subject"><div class="card">gone</div></div>' } ) );
	await assert.rejects( captureFront( ctx, 'http://parity.test', { link: 'http://parity.test/missing/', root: '.card', keys: {}, masks: [] }, 1 ), /front: HTTP 404/ );
	await ctx.close();
} );

test( '2. a subject root that is missing on one side is a failure, not a skip', async () => {
	const p = await probe( '<!doctype html><div class="parity-subject"></div>' );
	assert.equal( p.rootFound, false );
	const keyed = await probe( card().replace( 'class="text"', 'class="other"' ) );
	assert.deepEqual( compareStyles( keyed.nodes, ( await probe( card() ) ).nodes ).filter( ( d ) => d.kind === 'unpaired' ).map( ( d ) => d.key ), [ 'text' ] );
} );

// 3. Planted faults at the edge, small inside large, and just past each threshold.
const solid = ( w, h ) => {
	const png = new PNG( { width: w, height: h } );
	png.data.fill( 255 );
	return png;
};
const paint = ( png, x0, y0, w, h ) => {
	for ( let y = y0; y < y0 + h; y++ ) for ( let x = x0; x < x0 + w; x++ ) png.data.set( [ 0, 0, 0, 255 ], ( y * png.width + x ) * 4 );
	return png;
};
test( '3. a change on the right and bottom edges is not cropped away', () => {
	assert.equal( comparePixels( { png: solid( 200, 200 ), masks: [] }, { png: paint( solid( 200, 200 ), 197, 0, 3, 200 ), masks: [] } ).pass, false );
	assert.equal( comparePixels( { png: solid( 200, 200 ), masks: [] }, { png: paint( solid( 200, 200 ), 0, 197, 200, 3 ), masks: [] } ).pass, false );
} );
test( '3. a 10×10 change in a 1000×800 element fails on its region at 0.0125% of pixels', () => {
	const r = comparePixels( { png: solid( 1000, 800 ), masks: [] }, { png: paint( solid( 1000, 800 ), 500, 400, 10, 10 ), masks: [] } );
	assert.ok( r.diffPct < 0.02 );
	assert.deepEqual( r.failures.map( ( f ) => f.kind ), [ 'region' ] );
} );
test( '3. just past each threshold: region 100 fails and 99 passes; 0.51 px fails and 0.5 px passes', () => {
	assert.equal( comparePixels( { png: solid( 300, 300 ), masks: [] }, { png: paint( solid( 300, 300 ), 100, 100, 10, 10 ), masks: [] } ).pass, false );
	assert.equal( comparePixels( { png: solid( 300, 300 ), masks: [] }, { png: paint( solid( 300, 300 ), 100, 100, 9, 11 ), masks: [] } ).pass, true );
	assert.equal( propertyMatches( 'padding-top', '10.51px', '10px' ), false );
	assert.equal( propertyMatches( 'padding-top', '10.5px', '10px' ), true );
} );

// 4. Caching: every pair gets a fresh, cold browser context.
test( '4. each capture context starts cold: no cookies, no storage, no cache from an earlier context', async () => {
	const a = await newContext( browser, { url: 'http://parity.test', device: { viewport: { width: 400, height: 300 } }, scheme: 'light' } );
	let hits = 0;
	const serve = ( ctx ) => ctx.route( 'http://parity.test/**', ( r ) => {
		hits++;
		return r.fulfill( { status: 200, contentType: 'text/css', headers: { 'cache-control': 'max-age=31536000' }, body: 'p{color:red}' } );
	} );
	await serve( a );
	const pa = await a.newPage();
	await pa.goto( 'http://parity.test/a.css' );
	await a.close();
	const b = await newContext( browser, { url: 'http://parity.test', device: { viewport: { width: 400, height: 300 } }, scheme: 'light' } );
	await serve( b );
	const pb = await b.newPage();
	await pb.goto( 'http://parity.test/a.css' );
	assert.equal( hits, 2, 'the second context fetched the stylesheet again' );
	assert.deepEqual( ( await b.storageState() ).cookies, [] );
	await b.close();
} );

// 5. An approval can't be reattributed: not to the theme, another subject or another view.
test( '5. the core-wrapper position entry approves core\'s rule and refuses the same values set by the theme', async () => {
	const { entries } = loadAllowlist( new URL( '../allowlist.json', import.meta.url ).pathname, '2026-11-30' );
	const front = await probe( card() );
	const core = await probe( card( { css: '.block-editor-block-list__block{position:relative}' } ).replace( 'class="text"', 'class="text block-editor-block-list__block"' ) );
	const theme = await probe( card( { css: '.text{position:relative}' } ).replace( 'class="text"', 'class="text block-editor-block-list__block"' ) );
	const dCore = compareStyles( core.nodes, front.nodes ).find( ( d ) => d.property === 'position' );
	const dTheme = compareStyles( theme.nodes, front.nodes ).find( ( d ) => d.property === 'position' );
	assert.equal( dCore.cause, 'core-wrapper' );
	assert.equal( dTheme.cause, undefined );
	assert.equal( allowed( entries, 'any', { scope: 'style', ...dCore }, 'desktop light' )?.id, 'core-block-wrapper-position' );
	assert.equal( allowed( entries, 'any', { scope: 'style', ...dTheme }, 'desktop light' ), null );
} );

// A block with inner blocks (Quote, Group) carries core's layout class on its own wrapper, and core's
// content.min.css positions that class too.
test( '5. the core-wrapper position entry approves core\'s layout rule on a container block and still refuses the theme', async () => {
	const { entries } = loadAllowlist( new URL( '../allowlist.json', import.meta.url ).pathname, '2026-11-30' );
	const both = 'class="text block-editor-block-list__block block-editor-block-list__layout"';
	const front = await probe( card() );
	const layout = await probe( card( { css: '.block-editor-block-list__layout{position:relative}' } ).replace( 'class="text"', both ) );
	const coreBoth = await probe( card( { css: '.block-editor-block-list__block{position:relative}.block-editor-block-list__layout{position:relative}' } ).replace( 'class="text"', both ) );
	const theme = await probe( card( { css: '.text{position:relative}' } ).replace( 'class="text"', both ) );
	const themeOver = await probe( card( { css: '.block-editor-block-list__layout{position:relative}.text{position:sticky}' } ).replace( 'class="text"', both ) );
	const diff = ( p ) => compareStyles( p.nodes, front.nodes ).find( ( d ) => d.property === 'position' );
	for ( const p of [ layout, coreBoth ] ) {
		assert.equal( diff( p ).cause, 'core-wrapper' );
		assert.equal( allowed( entries, 'any', { scope: 'style', ...diff( p ) }, 'desktop light' )?.id, 'core-block-wrapper-position' );
	}
	for ( const p of [ theme, themeOver ] ) {
		assert.equal( diff( p ).cause, undefined );
		assert.equal( allowed( entries, 'any', { scope: 'style', ...diff( p ) }, 'desktop light' ), null );
	}
} );

test( '5. a gap entry approves only its own subject, view and recorded values; an area is never recorded', () => {
	const d = { scope: 'style', key: 'root', kind: 'style', property: 'color', editor: 'rgb(0, 0, 0)', front: 'rgb(1, 1, 1)' };
	const area = { scope: 'pixel', key: 'root', kind: 'region', value: 400 };
	const entries = recordGaps( [ { subject: 'a', viewport: 'desktop', scheme: 'light', failures: [ d, area ], allowed: [] } ], { checkout: 'x', date: '2026-11-30' } );
	assert.equal( entries.length, 1 );
	assert.ok( allowed( entries, 'a', d, 'desktop light' ) );
	assert.equal( allowed( entries, 'b', d, 'desktop light' ), null, 'another subject' );
	assert.equal( allowed( entries, 'a', d, 'desktop dark' ), null, 'another view' );
	assert.equal( allowed( entries, 'a', { ...d, front: 'rgb(2, 2, 2)' }, 'desktop light' ), null, 'another value' );
	assert.equal( allowed( entries, 'a', area, 'desktop light' ), null, 'an area' );
} );

test( '3. an edge strip in the backdrop color is the box taking in its surroundings (sub-pixel drift); any other color fails', () => {
	const page = [ 251, 250, 245 ];
	const make = ( top, color ) => {
		const png = new PNG( { width: 300, height: 200 + top } );
		for ( let y = 0; y < png.height; y++ ) for ( let x = 0; x < 300; x++ ) png.data.set( [ ...( y < top ? color : [ 36, 28, 74 ] ), 255 ], ( y * 300 + x ) * 4 );
		return png;
	};
	// Editor box is 2 px taller and its top 2 rows are the page backdrop: passes.
	assert.equal( comparePixels( { png: make( 2, page ), masks: [], backdrop: page }, { png: make( 0, page ), masks: [], backdrop: page } ).pass, true );
	// The same 2 rows in red: a real added edge, fails.
	assert.equal( comparePixels( { png: make( 2, [ 200, 0, 0 ] ), masks: [], backdrop: page }, { png: make( 0, page ), masks: [], backdrop: page } ).pass, false );
	// With no backdrop known, nothing is exempt.
	assert.equal( comparePixels( { png: make( 2, page ), masks: [] }, { png: make( 0, page ), masks: [] } ).pass, false );
} );
