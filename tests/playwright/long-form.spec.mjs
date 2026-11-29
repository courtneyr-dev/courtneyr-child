// `CR_SPEC=long-form.spec.mjs npx playwright test --config tests/playwright/playwright.config.mjs`
// The opt-in Long-form article treatment (inc/long-form.php): paragraph indent from core's
// textIndent support and core's Time to Read, gated to mostly-prose posts.
// Needs the fixture posts long-form-fixture, -short, -note, -split (all on the Long-form article
// template) and -plain (default template), with the content tests/playwright/long-form-fixtures.php
// writes (`wp eval-file`), and -row (a Row-layout Group with the section style, default template). The editor tests log in with CR_WP_USER and CR_WP_PASS and save nothing.
import { test, expect } from '@playwright/test';

const PATH = {
	long: '/long-form-fixture/',
	short: '/long-form-fixture-short/',
	note: '/long-form-fixture-note/',
	split: '/long-form-fixture-split/',
	plain: '/long-form-fixture-plain/',
	row: '/long-form-fixture-row/',
};
const INDENT = '24px'; // --wp--preset--spacing--lg, 1.5rem.

async function open( page, path, scheme ) {
	await page.goto( path );
	if ( 'dark' === scheme ) {
		await page.evaluate( () => localStorage.setItem( 'courtneyr-theme', 'dark' ) );
		await page.reload();
		await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', 'dark' );
	}
}

// Leading text of each paragraph in Post Content, with its computed indent.
const indents = ( page ) =>
	page.locator( '.wp-block-post-content' ).first().evaluate( ( root ) =>
		[ ...root.querySelectorAll( 'p.wp-block-paragraph' ) ].map( ( p ) => [ p.textContent.trim().split( '.' )[ 0 ].slice( 0, 24 ), getComputedStyle( p ).textIndent ] )
	);

// How far the first line starts in from the second line, at the paragraph's start edge (left in
// LTR, right in RTL), from the line boxes of its text.
const firstLineInset = ( locator ) =>
	locator.evaluate( ( p ) => {
		const range = document.createRange();
		range.selectNodeContents( p );
		const lines = [];
		for ( const r of range.getClientRects() ) {
			const top = Math.round( r.top );
			const line = lines.find( ( l ) => Math.abs( l.top - top ) < 4 ) || lines[ lines.push( { top, left: Infinity, right: -Infinity } ) - 1 ];
			line.left = Math.min( line.left, r.left );
			line.right = Math.max( line.right, r.right );
		}
		lines.sort( ( x, y ) => x.top - y.top );
		return 'rtl' === getComputedStyle( p ).direction ? lines[ 1 ].right - lines[ 0 ].right : lines[ 0 ].left - lines[ 1 ].left;
	} );

function contrast( fg, bg ) {
	const lum = ( c ) => {
		const [ r, g, b ] = c.slice( 0, 3 ).map( ( v ) => ( v / 255 <= 0.03928 ? v / 255 / 12.92 : ( ( v / 255 + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	return ( Math.max( lum( fg ), lum( bg ) ) + 0.05 ) / ( Math.min( lum( fg ), lum( bg ) ) + 0.05 );
}

// Text color of the reading time and the first opaque fill behind it.
const timeColors = ( page ) =>
	page.locator( '.wp-block-post-time-to-read' ).evaluate( ( el ) => {
		const rgb = ( c ) => ( c.match( /[\d.]+/g ) || [] ).map( Number );
		let bg = [ 255, 255, 255 ];
		for ( let e = el; e; e = e.parentElement ) {
			const c = rgb( getComputedStyle( e ).backgroundColor );
			if ( c.length && ( c.length < 4 || c[ 3 ] > 0 ) ) {
				bg = c;
				break;
			}
		}
		return { fg: rgb( getComputedStyle( el ).color ), bg };
	} );

test( 'indent: a paragraph after a paragraph indents by the lg token; the leading one and one after a heading or list do not', async ( { page }, info ) => {
	await open( page, PATH.long, info.project.use.colorScheme );
	expect( await indents( page ) ).toEqual( [
		[ 'Leading paragraph', '0px' ],
		[ 'Second paragraph', INDENT ],
		[ 'Third paragraph', INDENT ],
		[ 'After heading', '0px' ],
		[ 'Following paragraph', INDENT ],
		[ 'After list', '0px' ],
		[ 'Unbrokenwordwithoutanysp', INDENT ],
		[ 'Quote one', '0px' ],
		[ 'Quote two', INDENT ],
		[ 'Closing paragraph', '0px' ],
	] );
	const second = page.locator( '.wp-block-post-content p', { hasText: 'Second paragraph' } );
	expect( Math.round( await firstLineInset( second ) ) ).toBe( 24 );
	expect( Math.round( await firstLineInset( page.locator( '.wp-block-post-content p', { hasText: 'Leading paragraph' } ) ) ) ).toBe( 0 );
	expect( await second.evaluate( ( p ) => getComputedStyle( p ).overflowWrap ) ).toBe( 'anywhere' );
} );

test( 'indent: in right-to-left text the indent is at the start (right) edge', async ( { page }, info ) => {
	await open( page, PATH.long, info.project.use.colorScheme );
	await page.evaluate( () => document.documentElement.setAttribute( 'dir', 'rtl' ) );
	const second = page.locator( '.wp-block-post-content p', { hasText: 'Second paragraph' } );
	expect( await second.evaluate( ( p ) => getComputedStyle( p ).direction ) ).toBe( 'rtl' );
	expect( Math.round( await firstLineInset( second ) ) ).toBe( 24 );
	expect( Math.round( await firstLineInset( page.locator( '.wp-block-post-content p', { hasText: 'Leading paragraph' } ) ) ) ).toBe( 0 );
} );

for ( const width of [ 640, 320 ] ) {
	test( `reflow: long unbroken text at ${ width } px (${ 1280 / width * 100 }% zoom of 1280) scrolls no page sideways`, async ( { page }, info ) => {
		test.skip( info.project.use.viewport.width !== 1280, 'one run per width' );
		await page.setViewportSize( { width, height: 800 } );
		// The page's scroll width alone misses text clipped inside a container, so each opted-in
		// paragraph's box must also sit inside its container's, with nothing scrolled inside it.
		for ( const path of [ PATH.long, PATH.row, PATH.plain ] ) {
			await open( page, path, info.project.use.colorScheme );
			const sizes = await page.evaluate( () => {
				const p = [ ...document.querySelectorAll( '.wp-block-post-content p' ) ].find( ( e ) => e.textContent.startsWith( 'Unbroken' ) );
				const box = p.getBoundingClientRect();
				const parent = p.parentElement.getBoundingClientRect();
				return {
					page: [ document.documentElement.scrollWidth, document.documentElement.clientWidth ],
					scroll: [ p.scrollWidth, p.clientWidth ],
					edges: { left: box.left, right: box.right, parentLeft: parent.left, parentRight: parent.right },
					container: p.parentElement.className,
				};
			} );
			expect( sizes.page[ 0 ], `${ path } page scrollWidth vs clientWidth` ).toBeLessThanOrEqual( sizes.page[ 1 ] );
			if ( path === PATH.plain ) {
				// Not opted in: unchanged. Its unbroken word still runs past the paragraph and the page clips it.
				continue;
			}
			if ( path === PATH.row ) {
				expect( sizes.container, 'the Row fixture paragraph sits in the opted-in flex Group' ).toMatch( /is-style-long-form.*is-layout-flex|is-layout-flex.*is-style-long-form/ );
			}
			expect( sizes.scroll[ 0 ], `${ path } paragraph scrollWidth vs clientWidth: the word wraps instead of being clipped` ).toBeLessThanOrEqual( sizes.scroll[ 1 ] );
			expect( sizes.edges.right, `${ path } paragraph right edge vs its container (${ sizes.container })` ).toBeLessThanOrEqual( sizes.edges.parentRight + 0.5 );
			expect( sizes.edges.left, `${ path } paragraph left edge vs its container` ).toBeGreaterThanOrEqual( sizes.edges.parentLeft - 0.5 );
			expect( sizes.edges.right, `${ path } paragraph right edge vs the viewport` ).toBeLessThanOrEqual( width );
		}
	} );
}

test( 'Time to Read: shown on a long Article with a screen-reader label, readable in this scheme', async ( { page }, info ) => {
	await open( page, PATH.long, info.project.use.colorScheme );
	const time = page.locator( '.single-post__lede-meta .wp-block-post-time-to-read' );
	await expect( time ).toHaveCount( 1 );
	await expect( time ).toHaveText( /^Estimated reading time:\s*\d+–\d+ minutes$/ );
	const label = time.locator( '.screen-reader-text' );
	expect( await label.evaluate( ( e ) => e.getBoundingClientRect().width <= 1 && getComputedStyle( e ).position === 'absolute' ) ).toBe( true );
	const { fg, bg } = await timeColors( page );
	expect( contrast( fg, bg ), `${ fg } on ${ bg }` ).toBeGreaterThanOrEqual( 4.5 );
} );

test( 'Time to Read: dark from the OS and forced colors keep it readable and the indent in place', async ( { page }, info ) => {
	test.skip( info.project.name !== '1280-light', 'emulated schemes run once' );
	await page.emulateMedia( { colorScheme: 'dark' } );
	await page.goto( PATH.long );
	await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', 'system' );
	let { fg, bg } = await timeColors( page );
	expect( contrast( fg, bg ), `OS dark ${ fg } on ${ bg }` ).toBeGreaterThanOrEqual( 4.5 );
	await page.emulateMedia( { colorScheme: 'light', forcedColors: 'active' } );
	await page.reload();
	( { fg, bg } = await timeColors( page ) );
	expect( contrast( fg, bg ), `forced colors ${ fg } on ${ bg }` ).toBeGreaterThanOrEqual( 4.5 );
	expect( ( await indents( page ) )[ 1 ] ).toEqual( [ 'Second paragraph', INDENT ] );
} );

test( 'Time to Read: hidden on a short Article and on a Note, indent still applied', async ( { page }, info ) => {
	for ( const path of [ PATH.short, PATH.note ] ) {
		await open( page, path, info.project.use.colorScheme );
		await expect( page.locator( '.wp-block-post-time-to-read' ), path ).toHaveCount( 0 );
		expect( ( await indents( page ) )[ 1 ][ 1 ], path ).toBe( INDENT );
	}
} );

test( 'Time to Read: a split post shows the whole post on page 2', async ( { page }, info ) => {
	await open( page, PATH.split, info.project.use.colorScheme );
	const first = await page.locator( '.wp-block-post-time-to-read' ).innerText();
	await open( page, PATH.split + '2/', info.project.use.colorScheme );
	await expect( page.locator( '.wp-block-post-content p' ).first() ).toContainText( 'Page two lead' );
	await expect( page.locator( '.wp-block-post-time-to-read' ) ).toHaveText( first );
	expect( ( await indents( page ) ).slice( 0, 2 ) ).toEqual( [ [ 'Page two lead', '0px' ], [ 'Page two next', INDENT ] ] );
} );

test( 'a post that has not opted in has no indent and no reading time', async ( { page }, info ) => {
	await open( page, PATH.plain, info.project.use.colorScheme );
	await expect( page.locator( '.wp-block-post-time-to-read' ) ).toHaveCount( 0 );
	await expect( page.locator( '[class*="is-style-long-form"]' ) ).toHaveCount( 0 );
	expect( ( await indents( page ) ).filter( ( [ , indent ] ) => indent !== '0px' ) ).toEqual( [] );
} );

test( 'cards: home and the Article archive carry no indent or reading time', async ( { page }, info ) => {
	for ( const path of [ '/', '/kind/article/' ] ) {
		await open( page, path, info.project.use.colorScheme );
		await expect( page.locator( '.wp-block-post-time-to-read' ), path ).toHaveCount( 0 );
		await expect( page.locator( '[class*="is-style-long-form"]' ), path ).toHaveCount( 0 );
		const indented = await page.evaluate( () => [ ...document.querySelectorAll( 'p' ) ].filter( ( p ) => getComputedStyle( p ).textIndent !== '0px' && ! p.closest( '.wp-block-site-title' ) ).length );
		expect( indented, path ).toBe( 0 );
	}
} );

// Editor: the canvas matches the front end in the default post-only view and with the template shown.
// Serial: parallel logins of one user race on its session tokens and log a context out.
test.describe( 'editor', () => {
	test.describe.configure( { mode: 'serial' } );

	async function login( page ) {
		test.skip( ! process.env.CR_WP_USER || ! process.env.CR_WP_PASS, 'CR_WP_USER and CR_WP_PASS log in to the editor' );
		await page.goto( '/wp-login.php' );
		await page.fill( '#user_login', process.env.CR_WP_USER );
		await page.fill( '#user_pass', process.env.CR_WP_PASS );
		await Promise.all( [ page.waitForNavigation( { timeout: 90000 } ), page.click( '#wp-submit' ) ] );
	}

	async function editorFor( page, slug ) {
		const id = await page.evaluate( async ( s ) => ( await ( await fetch( `/wp-json/wp/v2/posts?slug=${ s }&_fields=id` ) ).json() )[ 0 ].id, slug );
		await page.goto( `/wp-admin/post.php?post=${ id }&action=edit` );
		const canvas = page.frameLocator( 'iframe[name="editor-canvas"]' );
		await canvas.locator( '.wp-block-paragraph' ).first().waitFor( { timeout: 90000 } );
		return canvas;
	}

	const canvasIndents = ( canvas ) =>
		canvas.locator( 'body' ).evaluate( ( body ) => [ ...body.querySelectorAll( '.wp-block-post-content p.wp-block-paragraph' ) ].map( ( p ) => getComputedStyle( p ).textIndent ) );

	const showTemplate = ( page, on ) => page.evaluate( ( mode ) => window.wp.data.dispatch( 'core/editor' ).setRenderingMode( mode ), on ? 'template-locked' : 'post-only' );

	test( 'editor: post canvas indents as the front end does, with and without the template shown', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		await open( page, PATH.long );
		const front = ( await indents( page ) ).map( ( [ , indent ] ) => indent );
		// Label and estimate, as a screen reader reads them.
		const frontTime = ( await page.locator( '.wp-block-post-time-to-read' ).textContent() ).replace( /\s+/g, ' ' ).trim();
		await login( page );
		const canvas = await editorFor( page, 'long-form-fixture' );
		await expect.poll( () => canvasIndents( canvas ) ).toEqual( front );
		expect( await canvas.locator( '.wp-block-post-content p', { hasText: 'Unbroken' } ).first().evaluate( ( p ) => getComputedStyle( p ).overflowWrap ) ).toBe( 'anywhere' );
		await showTemplate( page, true );
		await expect.poll( () => canvasIndents( canvas ) ).toEqual( front );
		await expect( canvas.locator( '.wp-block-post-time-to-read' ) ).toHaveText( frontTime );
		await showTemplate( page, false );
	} );

	test( 'editor: the reading time is hidden in the canvas where the front end hides it', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		await login( page );
		for ( const slug of [ 'long-form-fixture-short', 'long-form-fixture-note' ] ) {
			const canvas = await editorFor( page, slug );
			await showTemplate( page, true );
			await expect( canvas.locator( '.wp-block-post-time-to-read.cr-time-to-read-hidden' ), slug ).toHaveCount( 1 );
			await expect( canvas.locator( '.wp-block-post-time-to-read' ), slug ).toHaveText( '' );
			await showTemplate( page, false );
		}
	} );

	test( 'editor: a Time to Read block the author inserts is core\'s, untouched, where the template\'s is hidden', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		page.on( 'dialog', ( dialog ) => dialog.accept() ); // Leave without saving the inserted blocks.
		await login( page );
		const canvas = await editorFor( page, 'long-form-fixture-short' );
		await showTemplate( page, true );
		await expect( canvas.locator( '.wp-block-post-time-to-read.cr-time-to-read-hidden' ) ).toHaveCount( 1 );
		await page.evaluate( () => {
			const { createBlock } = window.wp.blocks;
			const editor = window.wp.data.select( 'core/block-editor' );
			const root = editor.getBlocksByName( 'core/post-content' )[ 0 ];
			window.wp.data.dispatch( 'core/block-editor' ).insertBlocks(
				[ createBlock( 'core/post-time-to-read' ), createBlock( 'core/post-time-to-read', { displayMode: 'words' } ) ],
				0,
				root
			);
		} );
		const inserted = canvas.locator( '.wp-block-post-content .wp-block-post-time-to-read' );
		await expect( inserted ).toHaveCount( 2 );
		await expect( inserted.nth( 0 ) ).toHaveText( /^\d+–\d+ minutes$/ );
		await expect( inserted.nth( 1 ) ).toHaveText( /^\d+ words$/ );
		await expect( canvas.locator( '.wp-block-post-content .cr-time-to-read-hidden' ) ).toHaveCount( 0 );
		await showTemplate( page, false );
	} );

	test( 'editor: the gate reads Classic blocks and keeps code out of the estimate, as the server does', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		await login( page );
		await editorFor( page, 'long-form-fixture' );
		const result = await page.evaluate( () => {
			const gate = window.courtneyrLongFormGate;
			const words = ( n, w = 'reading' ) => Array( n ).fill( w ).join( ' ' );
			const para = ( t ) => `<!-- wp:paragraph -->\n<p>${ t }</p>\n<!-- /wp:paragraph -->\n\n`;
			const code = `<!-- wp:code -->\n<pre class="wp-block-code"><code>${ words( 300, 'token' ) }</code></pre>\n<!-- /wp:code -->\n\n`;
			const freeform = `<!-- wp:freeform -->\n<p>${ words( 400 ) }</p>\n<!-- /wp:freeform -->`;
			const plain = gate.reading( para( words( 378 ) ) );
			const withCode = gate.reading( para( words( 378 ) ) + code );
			return {
				freeform: gate.showsTimeToRead( freeform, 'post', 'standard', [], 189 ),
				plain: gate.displayString( plain.prose, { displayAsRange: true, averageReadingSpeed: 189 } ),
				withCode: gate.displayString( withCode.prose, { displayAsRange: true, averageReadingSpeed: 189 } ),
				shows: gate.showsTimeToRead( para( words( 378 ) ) + code, 'post', 'standard', [], 189 ),
				unmarked: gate.isMarked( { className: 'single-post__reading-time' } ),
				marked: gate.isMarked( { className: 'single-post__reading-time cr-long-form-time' } ),
			};
		} );
		expect( result ).toEqual( { freeform: true, plain: '2–3 minutes', withCode: '2–3 minutes', shows: true, unmarked: false, marked: true } );
	} );

	test( 'editor: shortcodes, Shortcode blocks and nested figures count as the server counts them', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		await login( page );
		await editorFor( page, 'long-form-fixture' );
		const result = await page.evaluate( () => {
			const gate = window.courtneyrLongFormGate;
			const words = ( n, w = 'reading' ) => Array( n ).fill( w ).join( ' ' );
			const para = ( t ) => `<!-- wp:paragraph -->\n<p>${ t }</p>\n<!-- /wp:paragraph -->\n\n`;
			const shortcode = ( t ) => `<!-- wp:shortcode -->\n${ t }\n<!-- /wp:shortcode -->\n\n`;
			const freeform = ( t ) => `<!-- wp:freeform -->\n${ t }\n<!-- /wp:freeform -->`;
			const denominator = para( words( 380 ) ) + shortcode( `[caption]${ words( 400, 'source' ) }[/caption]` );
			return {
				// A registered shortcode, and what it encloses, adds nothing to either count.
				denominator: gate.reading( denominator ),
				denominatorShows: gate.showsTimeToRead( denominator, 'post', 'standard', [], 189 ),
				// A Shortcode block and the same shortcode in a Classic block count alike.
				block: gate.reading( para( words( 400 ) ) + shortcode( '[caption]a caption[/caption]' ) ),
				classic: gate.reading( para( words( 400 ) ) + freeform( '<p>[caption]a caption[/caption]</p>' ) ),
				// A figure nested in a figure takes its caption with it.
				figure: gate.reading( freeform( `<figure><figure><img src="x.png" alt=""></figure><figcaption>${ words( 400, 'caption' ) }</figcaption></figure><p>${ words( 300 ) }</p>` ) ).prose,
				table: gate.reading( `<table><tr><td><table><tr><td>x</td></tr></table>${ words( 400, 'cell' ) }</td></tr></table><p>${ words( 300 ) }</p>` ).prose,
				svg: gate.reading( `<svg viewBox="0 0 1 1"/><p>${ words( 400 ) }</p>` ).prose,
			};
		} );
		expect( result ).toEqual( {
			denominator: { prose: 380, total: 380 },
			denominatorShows: true,
			block: { prose: 400, total: 400 },
			classic: { prose: 400, total: 400 },
			figure: 300,
			table: 300,
			svg: 400,
		} );
	} );

	test( 'editor: the reading time carries the front end label and announces a range toggle', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		page.on( 'dialog', ( dialog ) => dialog.accept() ); // Leave without saving the inserted block.
		await login( page );
		const canvas = await editorFor( page, 'long-form-fixture' );
		// The welcome guide is a modal over the inspector.
		await page.evaluate( () => window.wp.data.dispatch( 'core/preferences' ).set( 'core/edit-post', 'welcomeGuide', false ) );
		await page.keyboard.press( 'Escape' );
		await page.locator( '.components-modal__screen-overlay' ).waitFor( { state: 'detached' } );
		// The template's block is locked in the post editor, so place a marked block in the post, as a Query Loop row would carry one.
		await page.evaluate( () => {
			const block = window.wp.blocks.createBlock( 'core/post-time-to-read', { className: 'cr-long-form-time' } );
			window.wp.data.dispatch( 'core/block-editor' ).insertBlocks( [ block ], 0 );
			window.wp.data.dispatch( 'core/block-editor' ).selectBlock( block.clientId );
			window.wp.data.dispatch( 'core/edit-post' ).openGeneralSidebar( 'edit-post/block' );
		} );
		const time = canvas.locator( '.wp-block-post-content .wp-block-post-time-to-read' ).first();
		await expect( time ).toHaveText( /^Estimated reading time: \d+–\d+ minutes$/ );
		await expect( time.locator( '.components-visually-hidden' ) ).toHaveText( 'Estimated reading time: ' );
		await page.locator( '.block-editor-block-inspector' ).getByLabel( 'Display as range' ).click();
		await expect( time ).toHaveText( /^Estimated reading time: \d+ minutes?$/ );
		const announced = ( await time.textContent() ).replace( /\s+/g, ' ' ).trim();
		await expect( page.locator( '#a11y-speak-polite' ) ).toHaveText( announced );
	} );

	test( 'editor: a post on the default template gets no indent in the canvas', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		await login( page );
		const canvas = await editorFor( page, 'long-form-fixture-plain' );
		await expect.poll( async () => ( await canvasIndents( canvas ) ).filter( ( i ) => i !== '0px' ).length ).toBe( 0 );
		expect( await canvas.locator( 'body' ).evaluate( ( b ) => b.classList.contains( 'cr-long-form' ) ) ).toBe( false );
	} );

	test( 'Site Editor: the Long-form article template shows the indent rule on its Post Content', async ( { page }, info ) => {
		test.skip( info.project.name !== '1280-light', 'editor runs once' );
		await login( page );
		await page.goto( '/wp-admin/site-editor.php?p=%2Fwp_template%2Fcourtneyr-child%2F%2Flong-form-article&canvas=edit' );
		const canvas = page.frameLocator( 'iframe[name="editor-canvas"]' );
		const content = canvas.locator( '.wp-block-post-content' ).first();
		await content.waitFor( { timeout: 90000 } );
		await expect( content ).toHaveClass( /is-style-long-form/ );
		const rule = await canvas.locator( 'body' ).evaluate( () =>
			[ ...document.styleSheets ].flatMap( ( s ) => {
				try {
					return [ ...s.cssRules ].map( ( r ) => r.cssText );
				} catch ( e ) {
					return [];
				}
			} ).find( ( t ) => /is-style-long-form.*\.wp-block-paragraph \+ \.wp-block-paragraph/.test( t ) && /text-indent/.test( t ) )
		);
		expect( rule, 'variation CSS in the Site Editor canvas' ).toBeTruthy();
		await expect( canvas.locator( '.wp-block-post-time-to-read' ) ).toHaveCount( 1 );
	} );
} );
