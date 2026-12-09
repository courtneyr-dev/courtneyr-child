// Self-test in Chromium: two rendered documents go through the same key stamper, comparator and pixel
// diff a parity run uses. Identical documents pass; each planted fault fails for its own reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { paintedFonts, stable, stampAndProbe } from '../lib/capture.mjs';
import { compareStyles, PROPS } from '../lib/compare.mjs';
import { comparePixels, readPng } from '../lib/pixels.mjs';

const CARD = ( { title = 'color:#241c4a;margin:0 0 12px', icon = true, extra = '' } = {} ) => `<!doctype html><html><body style="margin:0;background:#fbfaf5;font:16px/1.5 Georgia,serif">
<div class="parity-subject" style="padding:20px">
	<div class="card" style="width:760px;padding:24px;background:#f3e5b8;border:2px solid #241c4a;position:relative">
		${ extra }
		<h2 class="card__title" style="font-size:28px;${ title }">A card title</h2>
		<p class="card__meta" style="margin:0;color:#126782">Meta line under the title</p>
		<p class="card__body" style="margin:12px 0 0">Body copy long enough to wrap across the card at this width so the screenshot has text in it.</p>
		${ icon ? '<span class="card__icon" style="position:absolute;top:24px;right:24px;width:20px;height:20px;background:#241c4a;border-radius:4px"></span>' : '' }
	</div>
</div></body></html>`;

const KEYS = { title: '.card__title', meta: '.card__meta', body: '.card__body' };

let browser;
test.before( async () => {
	browser = await chromium.launch();
} );
test.after( async () => {
	await browser?.close();
} );

async function capture( html, { keys = KEYS, masks = [] } = {} ) {
	const page = await browser.newPage( { viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 } );
	await page.setContent( html );
	const probe = await page.evaluate( stampAndProbe, { container: '.parity-subject', root: '.card', keys, masks, props: PROPS } );
	const png = probe.rootFound ? await page.locator( '[data-parity-key="root"]' ).screenshot( { animations: 'disabled', scale: 'device' } ) : null;
	await page.close();
	return { probe, png };
}

async function pair( editorHtml, frontHtml, opts = {} ) {
	const e = await capture( editorHtml, opts.editor );
	const f = await capture( frontHtml, opts.front );
	return {
		styles: compareStyles( e.probe.nodes, f.probe.nodes ),
		pixels: e.png && f.png ? comparePixels( { png: readPng( e.png ), masks: e.probe.masks }, { png: readPng( f.png ), masks: f.probe.masks } ) : null,
	};
}

test( 'Wrapped Strip measures painted fonts beneath editor wrappers', async () => {
	const subject = 'plugin-post-kinds-indieweb-wrapped-strip';
	const measure = async ( secondFamily, subjectId ) => {
		const page = await browser.newPage();
		try {
			await page.setContent( `<section data-parity-key="root"><div><div><p data-parity-key="text" style="font-family:serif">First paragraph</p><p style="font-family:${ secondFamily }">Second paragraph</p></div></div></section>` );
			await page.locator( '[data-parity-key="root"]' ).screenshot();
			const cdp = await page.context().newCDPSession( page );
			return await paintedFonts( cdp, false, subjectId );
		} finally {
			await page.close();
		}
	};
	const fonts = await measure( 'monospace', subject );
	assert.equal( fonts.text?.length, 1 );
	assert.equal( fonts.root?.length, 2 );
	assert.ok( fonts.root.includes( fonts.text[ 0 ] ) );

	const matchingFonts = await measure( 'serif', subject );
	assert.deepEqual( matchingFonts.root, matchingFonts.text );
	assert.deepEqual( await measure( 'monospace', 'unrelated' ), { text: fonts.text } );
} );

test( 'Header Search measures the font its search field paints for a value', async () => {
	const subject = 'style-core-search--cr-header-search';
	const measure = async ( family, field, subjectId = subject ) => {
		const page = await browser.newPage();
		try {
			await page.setContent( `<form data-parity-key="root"><input type="search" data-parity-key="input" style="font-family:${ family }" ${ field }="Search…"></form>` );
			await page.locator( '[data-parity-key="root"]' ).screenshot();
			const cdp = await page.context().newCDPSession( page );
			return await paintedFonts( cdp, false, subjectId );
		} finally {
			await page.close();
		}
	};
	const placeholder = await measure( 'monospace', 'placeholder' );
	assert.equal( placeholder.input?.length, 1 );
	assert.deepEqual( ( await measure( 'monospace', 'value' ) ).input, placeholder.input );
	assert.notDeepEqual( ( await measure( 'serif', 'value' ) ).input, placeholder.input );
	assert.equal( ( await measure( 'monospace', 'value', 'unrelated' ) ).input, undefined );
} );

test( 'Post Glyph readiness follows the mounted root and rejects a replaced capture root', async () => {
	const page = await browser.newPage();
	try {
		await page.setContent( `<svg width="0" height="0"><defs><symbol id="glyph"><rect width="10" height="10"/></symbol></defs></svg>
			<div class="parity-subject"><div class="card" data-parity-key="root"><svg><use href="#missing"/></svg></div></div>` );
		const args = { container: '.parity-subject', root: '.card', masks: [], props: [], glyphOnly: true };
		assert.equal( await page.evaluate( stampAndProbe, args ), false );
		await page.locator( '.card' ).evaluate( ( root ) => {
			const next = root.cloneNode( true );
			next.removeAttribute( 'data-parity-key' );
			next.querySelector( 'use' ).setAttribute( 'href', '#glyph' );
			root.replaceWith( next );
		} );
		await page.waitForFunction( stampAndProbe, args );
		assert.equal( await page.evaluate( stampAndProbe, { ...args, requireStamp: true } ), false );
		await page.evaluate( stampAndProbe, { container: args.container, root: args.root, masks: [], props: [] } );
		assert.equal( await page.evaluate( stampAndProbe, { ...args, requireStamp: true } ), true );
	} finally {
		await page.close();
	}
} );

test( 'capture refuses replacement glyphs that resolve only after a blank screenshot', async () => {
	const page = await browser.newPage();
	try {
		await page.setContent( `<svg width="0" height="0"><symbol id="glyph"><rect width="10" height="10"/></symbol></svg>
			<div class="parity-subject"><div class="card"><svg><use href="#glyph"/></svg></div></div>` );
		const args = { container: '.parity-subject', root: '.card', keys: { icon: 'svg > use' }, masks: [], props: [], webfonts: [], requireGlyphSymbol: true };
		const resolve = () => page.locator( '.card use' ).evaluate( ( use ) => use.setAttribute( 'href', '#glyph' ) );
		let wait = 0;
		const frame = {
			evaluate: page.evaluate.bind( page ),
			evaluateHandle: page.evaluateHandle.bind( page ),
			async waitForFunction( ...params ) {
				await resolve();
				const readiness = await page.waitForFunction( ...params );
				if ( ++wait <= 2 ) {
					await page.locator( '.card' ).evaluate( ( root ) => {
						const replacement = root.cloneNode( true );
						replacement.querySelector( 'use' ).setAttribute( 'href', '#missing' );
						root.replaceWith( replacement );
					} );
				}
				return readiness;
			},
		};
		const locate = () => ( {
			async screenshot( options ) {
				const png = await page.locator( '[data-parity-key="root"]' ).screenshot( options );
				await resolve();
				return png;
			},
		} );
		const shot = await stable( frame, locate, args, 1, 'front' );
		assert.equal( shot.attempts, 4, 'the first two blank frames must not count toward stability' );
	} finally {
		await page.close();
	}
} );

// A CSS mask that is still loading paints nothing: run 47559529599 captured the editor's wordmark blank
// twice in a row and called it stable. The mark mounts after load, as the editor renders blocks, so the
// page's load event never waits for it. The capture has to wait for the mask, or fail with its URL.
const MASK = 'http://parity.test/wordmark.svg';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
const MASK_CSS = `.mark{position:relative;display:block;width:200px;height:60px;color:#000}.mark::before{content:"";position:absolute;inset:0;background-color:currentcolor;-webkit-mask:url("${ MASK }") left center/contain no-repeat;mask:url("${ MASK }") left center/contain no-repeat}`;
const MASK_ARGS = { container: '.parity-subject', root: '.card', keys: { link: 'a' }, masks: [], props: [], webfonts: [] };

async function maskedPage( answerMask, { url = MASK, css = MASK_CSS } = {} ) {
	const page = await browser.newPage( { viewport: { width: 400, height: 200 }, deviceScaleFactor: 1 } );
	await page.route( 'http://parity.test/**', ( route ) => ( route.request().url() === url ? answerMask( route ) : route.fulfill( {
		contentType: 'text/html',
		body: `<!doctype html><html><head><style>${ css }</style></head><body style="margin:0;background:#fff"><div class="parity-subject"><div class="card" style="width:240px;padding:10px;background:#fff"></div></div></body></html>`,
	} ) ) );
	await page.goto( 'http://parity.test/' );
	await page.locator( '.card' ).evaluate( ( card ) => card.appendChild( document.createElement( 'a' ) ).classList.add( 'mark' ) );
	return page;
}

const captureMasked = ( page, args = MASK_ARGS ) => stable( page, () => page.locator( '[data-parity-key="root"]' ), args, 1, 'editor' );

const darkPixels = ( png ) => {
	const { data } = readPng( png );
	let n = 0;
	for ( let i = 0; i < data.length; i += 4 ) if ( data[ i ] < 128 ) n++;
	return n;
};

test( 'capture waits for a mask image that loads 5 s late, so the masked mark is painted', async () => {
	let served = 0;
	const page = await maskedPage( async ( route ) => {
		await new Promise( ( r ) => setTimeout( r, 5000 ) );
		served = Date.now();
		await route.fulfill( { contentType: 'image/svg+xml', body: SVG } ).catch( () => {} );
	} );
	try {
		const shot = await captureMasked( page );
		assert.ok( served, 'the capture returned before the mask was served' );
		assert.ok( darkPixels( shot.png ) > 1000, `the mask painted ${ darkPixels( shot.png ) } dark pixels (need over 1000)` );
		assert.deepEqual( shot.cssImages, [ MASK ], 'the shot records the URL it waited on' );
	} finally {
		await page.close();
	}
} );

// The element's own mask request is the one that paints. A second request for the same URL that answers
// at once proves nothing while the first is still stalled, so only the first request waits 5 s here.
test( 'capture waits for the mask request the element made, not a later fetch of the same URL', async () => {
	const requests = [];
	let served = 0;
	let seen;
	const first = new Promise( ( r ) => {
		seen = r;
	} );
	const page = await maskedPage( async ( route ) => {
		const headers = await route.request().allHeaders().catch( () => ( {} ) );
		requests.push( headers[ 'sec-fetch-mode' ] || 'unknown' );
		if ( requests.length === 1 ) {
			seen();
			await new Promise( ( r ) => setTimeout( r, 5000 ) );
			served = Date.now();
		}
		await route.fulfill( { contentType: 'image/svg+xml', body: SVG } ).catch( () => {} );
	} );
	try {
		await first;
		const shot = await captureMasked( page );
		assert.ok( served, `the capture returned before the element's mask request was served (requests by mode: ${ requests.join( ', ' ) })` );
		assert.ok( darkPixels( shot.png ) > 1000, `the mask painted ${ darkPixels( shot.png ) } dark pixels (need over 1000)` );
	} finally {
		await page.close();
	}
} );

// cr-weather.css paints the Stream card's torn edge with border-image. Unloaded, the border falls back to
// its border-style in white here, so only the loaded image puts dark pixels in the frame.
const BORDER = 'http://parity.test/torn-edge.svg';
const BORDER_CSS = `.mark{display:block;width:200px;height:60px;border:10px solid #fff;border-image:url("${ BORDER }") 10 / 10px stretch}`;

test( 'capture waits for a border-image that loads 5 s late', async () => {
	let served = 0;
	const page = await maskedPage( async ( route ) => {
		await new Promise( ( r ) => setTimeout( r, 5000 ) );
		served = Date.now();
		await route.fulfill( { contentType: 'image/svg+xml', body: SVG } ).catch( () => {} );
	}, { url: BORDER, css: BORDER_CSS } );
	try {
		const shot = await captureMasked( page );
		assert.ok( served, 'the capture returned before the border image was served' );
		assert.ok( darkPixels( shot.png ) > 1000, `the border image painted ${ darkPixels( shot.png ) } dark pixels (need over 1000)` );
	} finally {
		await page.close();
	}
} );

test( 'capture fails the pair, naming the URL, when a mask image is blocked', async () => {
	const page = await maskedPage( ( route ) => route.abort( 'failed' ) );
	try {
		await assert.rejects( captureMasked( page ), ( error ) => {
			assert.deepEqual( error.parity, { scope: 'render', key: 'root', kind: 'image-unloaded', side: 'editor', count: 1 } );
			assert.match( error.message, /^editor: CSS image .*wordmark\.svg: failed to load/ );
			return true;
		} );
	} finally {
		await page.close();
	}
} );

test( 'capture fails the pair after its timeout when a mask image never answers', async () => {
	const page = await maskedPage( () => {} );
	try {
		await assert.rejects( captureMasked( page, { ...MASK_ARGS, imageTimeout: 1000 } ), ( error ) => {
			assert.equal( error.parity?.kind, 'image-unloaded' );
			assert.match( error.message, /wordmark\.svg: still loading after 1 s/ );
			return true;
		} );
	} finally {
		await page.close();
	}
} );

test( 'identical captures pass both stages', async () => {
	const r = await pair( CARD(), CARD() );
	assert.deepEqual( r.styles, [] );
	assert.equal( r.pixels.pass, true, r.pixels.reasons.join( '; ' ) );
	assert.equal( r.pixels.diffPct, 0 );
} );

test( 'one property change fails the comparator on that key and property', async () => {
	const r = await pair( CARD( { title: 'color:#241c4a;margin:0 0 16px' } ), CARD() );
	assert.deepEqual( r.styles.map( ( d ) => `${ d.key }.${ d.property }:${ d.editor }/${ d.front }` ), [ 'title.margin-bottom:16px/12px' ] );
} );

test( 'a color change is caught, along with the border colors that follow currentColor', async () => {
	const r = await pair( CARD( { title: 'color:#126782;margin:0 0 12px' } ), CARD() );
	assert.ok( r.styles.every( ( d ) => d.key === 'title' ) );
	assert.deepEqual( r.styles.find( ( d ) => d.property === 'color' ), { key: 'title', kind: 'style', property: 'color', editor: 'rgb(18, 103, 130)', front: 'rgb(36, 28, 74)' } );
} );

test( 'a 20x20 icon missing from a large card fails the pixel stage on its connected region', async () => {
	const r = await pair( CARD( { icon: false } ), CARD() );
	assert.deepEqual( r.styles, [], 'no keyed node changed' );
	assert.ok( r.pixels.diffPct < 2, `share ${ r.pixels.diffPct }% stays under the bar` );
	assert.equal( r.pixels.pass, false );
	assert.ok( r.pixels.failures.some( ( f ) => f.kind === 'region' ), r.pixels.reasons.join( '; ' ) );
} );

test( 'masking the whole card to hide a difference is refused', async () => {
	const r = await pair( CARD( { icon: false } ), CARD(), { editor: { masks: [ ':scope > *' ] }, front: { masks: [ ':scope > *' ] } } );
	assert.equal( r.pixels.pass, false );
	assert.ok( r.pixels.failures.some( ( f ) => f.kind === 'mask-cap' ), r.pixels.reasons.join( '; ' ) );
} );

test( 'wrong-node pairing: a node inserted ahead of the keyed one is not compared in its place', async () => {
	// The front gains a paragraph before the meta line. Order-based matching would pair the editor's meta
	// with the front's new paragraph. Keys pair meta with meta, so styles match, and the pixel stage
	// reports the inserted content.
	const extra = '<p class="card__kicker" style="margin:0 0 8px;color:#a0001e;font-weight:700">Kicker</p>';
	const r = await pair( CARD(), CARD( { extra } ) );
	assert.deepEqual( r.styles, [] );
	assert.equal( r.pixels.pass, false );
	// A selector that matches two nodes is refused instead of taking the first.
	const amb = await pair( CARD(), CARD( { extra: '<p class="card__meta">Second meta</p>' } ) );
	assert.deepEqual( amb.styles.map( ( d ) => `${ d.key }:${ d.kind }` ), [ 'meta:ambiguous' ] );
} );
