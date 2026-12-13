// `CR_SPEC=plugin-neutral-paint.spec.mjs`: the theme, not the plugins, paints the LinkedIn comment
// badge (Social Webmention Importer), plain quotes (Post Formats for Block Themes) and the XFN
// tooltip, directory, blogroll and badge (Link Extension for XFN). Run it with the plugins'
// theme-neutral branches active. Read-only GETs plus hover, focus and one filter click.
//
// Seed two published posts:
// 1. slug plugin-paint-fixture: a paragraph with <a href="https://example.org/a" rel="friend met">A</a>,
//    a plain <!-- wp:quote -->, <!-- wp:xfn/blogroll /--> and <!-- wp:xfn/relationship-directory /-->,
//    plus an approved comment with comment meta _swi_provider = linkedin, _swi_import_mode =
//    social-linkback and url = a LinkedIn post URL, so SWI prints its source label.
// 2. slug plugin-paint-author-colors: XFN blocks with saved colors, told apart by className:
//    cr-pair-dark / cr-pair-light   directory and blogroll, {"style":{"color":{"text":"#fbfaf5","background":"#251f1c"}}}
//                                   and the reverse;
//    cr-bg-night-elevated / cr-bg-border-light   directory, blogroll and badge, {"backgroundColor":"<slug>"} only;
//    cr-link-explicit               directory and blogroll, text #251f1c on #fbfaf5 with
//                                   {"elements":{"link":{"color":{"text":"#625400"}}}}.
// CR_PLUGIN_PAINT_PATH and CR_PLUGIN_PAINT_AUTHOR_PATH name other singles.
//
// Nothing skips. A test fails when its page does not answer 200, when the page does not paint the
// project's color scheme, or when an expected text is missing, empty or hidden. Text contrast is
// read from pixels: each text is shot with and without its ink and every changed pixel is compared
// with the pixel under it, so opacity, gradients, translucency and clipping count as painted. Text
// that changes no pixels fails ("no ink painted"); too few ink pixels to judge fails ("unmeasurable").
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const SINGLE = process.env.CR_PLUGIN_PAINT_PATH || '/plugin-paint-fixture/';
const AUTHOR = process.env.CR_PLUGIN_PAINT_AUTHOR_PATH || '/plugin-paint-author-colors/';
// pngjs, as bundled by the exactly pinned @playwright/test; the page's CSP blocks decoding there.
const { PNG } = createRequire( import.meta.url )( 'playwright-core/lib/utilsBundle' );
const THEME = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '../..' );
const SLUGS = JSON.parse( fs.readFileSync( path.join( THEME, 'theme.json' ), 'utf8' ) ).settings.color.palette.map( ( c ) => c.slug );
const PAIRS = { 'cr-pair-dark': [ 0xfb, 0xfa, 0xf5, 0x25, 0x1f, 0x1c ], 'cr-pair-light': [ 0x25, 0x1f, 0x1c, 0xfb, 0xfa, 0xf5 ] };
const BLOCK_TEXT = {
	'.wp-block-xfn-relationship-directory': [ '.xfn-directory__link', '.xfn-directory__meta' ],
	'.wp-block-xfn-blogroll': [ '.xfn-blogroll__group-title', '.xfn-blogroll__count', '.xfn-blogroll__link' ],
	'.wp-block-xfn-relationship-badge': [ ':is(.xfn-relationship-badge__link, .xfn-relationship-badge__empty)' ],
};

// Text paints at twice the CSS pixel density, so glyph stems cover whole device pixels.
test.use( { deviceScaleFactor: 2 } );

/** In the page: reasons an element's text is not shown, and the color its ancestors paint behind it. */
function shownInPage( el ) {
	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = 1;
	const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
	const rgba = ( css ) => {
		ctx.clearRect( 0, 0, 1, 1 );
		ctx.fillStyle = 'rgba(0, 0, 0, 0)';
		ctx.fillStyle = css;
		ctx.fillRect( 0, 0, 1, 1 );
		const [ r, g, b, a ] = ctx.getImageData( 0, 0, 1, 1 ).data;
		return [ r, g, b, a / 255 ];
	};
	const problems = [];
	const text = ( el.matches( 'input' ) ? el.value || el.placeholder : el.innerText || '' ).trim();
	const rect = el.getBoundingClientRect();
	if ( ! text ) {
		problems.push( 'empty text' );
	}
	if ( ! el.checkVisibility( { opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true } ) ) {
		problems.push( 'not visible (display, visibility, opacity or content-visibility)' );
	}
	if ( rect.width < 1 || rect.height < 1 ) {
		problems.push( `zero size ${ rect.width }x${ rect.height }` );
	}
	let bg = [ 255, 255, 255 ];
	const chain = [];
	for ( let n = el; n; n = n.parentElement ) {
		chain.unshift( n );
	}
	for ( const n of chain ) {
		const cs = getComputedStyle( n );
		if ( cs.clipPath !== 'none' || ( cs.clip && cs.clip !== 'auto' ) ) {
			problems.push( `clipped by ${ n.tagName.toLowerCase() }.${ [ ...n.classList ].join( '.' ) }` );
		}
		const f = rgba( cs.backgroundColor );
		bg = bg.map( ( v, i ) => f[ i ] * f[ 3 ] + v * ( 1 - f[ 3 ] ) );
	}
	return { text: text.slice( 0, 40 ), problems, bg: bg.map( Math.round ), fontSize: parseFloat( getComputedStyle( el ).fontSize ) };
}

/** Compare two screenshots of the same box, with and without the element's ink. */
function inkStats( withInk, withoutInk, stripPx ) {
	const a = PNG.sync.read( withInk );
	const b = PNG.sync.read( withoutInk );
	const lin = ( v ) => ( v / 255 <= 0.03928 ? v / 255 / 12.92 : ( ( v / 255 + 0.055 ) / 1.055 ) ** 2.4 );
	const lum = ( d, i ) => 0.2126 * lin( d[ i ] ) + 0.7152 * lin( d[ i + 1 ] ) + 0.0722 * lin( d[ i + 2 ] );
	const strips = new Map();
	let changed = 0;
	for ( let y = 0; y < a.height; y++ ) {
		for ( let x = 0; x < a.width; x++ ) {
			const i = ( y * a.width + x ) * 4;
			if ( Math.max( Math.abs( a.data[ i ] - b.data[ i ] ), Math.abs( a.data[ i + 1 ] - b.data[ i + 1 ] ), Math.abs( a.data[ i + 2 ] - b.data[ i + 2 ] ) ) < 4 ) {
				continue;
			}
			changed++;
			const [ hi, lo ] = [ lum( a.data, i ), lum( b.data, i ) ].sort( ( p, q ) => q - p );
			const r = ( hi + 0.05 ) / ( lo + 0.05 );
			const s = Math.floor( x / stripPx );
			const cur = strips.get( s ) || { n: 0, max: 0, ink: null, under: null };
			cur.n++;
			if ( r > cur.max ) {
				cur.max = r;
				cur.ink = [ ...a.data.subarray( i, i + 3 ) ];
				cur.under = [ ...b.data.subarray( i, i + 3 ) ];
			}
			strips.set( s, cur );
		}
	}
	// A strip needs enough ink to hold a glyph core; thinner slivers are edges of a neighbor's glyph.
	const judged = [ ...strips.values() ].filter( ( s ) => s.n >= 6 );
	if ( ! judged.length ) {
		return { changed, ratio: null };
	}
	const worst = judged.reduce( ( p, q ) => ( q.max < p.max ? q : p ) );
	return { changed, strips: judged.length, ratio: worst.max, ink: worst.ink, under: worst.under };
}

const INK_OFF = '[data-cr-ink="off"], [data-cr-ink="off"] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; transition: none !important; } [data-cr-ink="off"]::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; transition: none !important; } @media (forced-colors: active) { [data-cr-ink="off"], [data-cr-ink="off"] *, [data-cr-ink="off"]::placeholder { forced-color-adjust: none !important; } }';

/** Painted contrast of one element's text, from pixels. */
async function painted( page, locator ) {
	const shown = await locator.evaluate( shownInPage );
	if ( shown.problems.length ) {
		return { ...shown, ratio: null };
	}
	await locator.scrollIntoViewIfNeeded();
	const box = await locator.boundingBox();
	const view = page.viewportSize();
	if ( ! box || box.y < 0 || box.x < 0 || box.y + box.height > view.height || box.x + box.width > view.width ) {
		return { ...shown, problems: [ 'unmeasurable: text box does not fit the viewport' ], ratio: null };
	}
	await page.evaluate( ( css ) => {
		if ( ! document.getElementById( 'cr-ink-off' ) ) {
			const s = document.createElement( 'style' );
			s.id = 'cr-ink-off';
			s.textContent = css;
			document.head.append( s );
		}
	}, INK_OFF );
	const shot = () => page.screenshot( { clip: box, animations: 'disabled', caret: 'hide', scale: 'device' } );
	const withInk = await shot();
	// Ink off. Under forced colors the toggle needs forced-color-adjust, which would also return
	// the element's borders and fill to their authored colors, so pin what paints now, inline.
	await locator.evaluate( ( el ) => {
		const cs = getComputedStyle( el );
		el.dataset.crInkStyle = el.getAttribute( 'style' ) ?? '';
		for ( const prop of matchMedia( '(forced-colors: active)' ).matches ? [ 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'box-shadow' ] : [] ) {
			el.style.setProperty( prop, cs.getPropertyValue( prop ), 'important' );
		}
		el.setAttribute( 'data-cr-ink', 'off' );
	} );
	const withoutInk = await shot();
	await locator.evaluate( ( el ) => {
		el.removeAttribute( 'data-cr-ink' );
		el.setAttribute( 'style', el.dataset.crInkStyle );
		if ( ! el.dataset.crInkStyle ) {
			el.removeAttribute( 'style' );
		}
		delete el.dataset.crInkStyle;
		// Colors ease back in on some links; later reads need the settled value.
		return Promise.all( el.getAnimations().map( ( a ) => a.finished ) );
	} );
	const ink = inkStats( withInk, withoutInk, Math.max( 8, Math.round( shown.fontSize * 2 * 1.5 ) ) );
	if ( ! ink.changed ) {
		return { ...shown, problems: [ 'no ink painted (text clipped, indented, covered, transparent or the color of its background)' ], ratio: null };
	}
	if ( null === ink.ratio ) {
		return { ...shown, problems: [ `unmeasurable: ${ ink.changed } ink pixels, too few to judge` ], ratio: null };
	}
	return { ...shown, ...ink };
}

/** Every match of a selector must exist, show non-empty text and paint at 4.5:1. */
async function readable( page, scope, selector, what ) {
	const all = await scope.locator( selector ).all();
	expect( all.length, `renders ${ what } (${ selector })` ).toBeGreaterThan( 0 );
	for ( const item of all ) {
		const m = await painted( page, item );
		expect( m.problems, `${ what } "${ m.text }" is shown and measurable` ).toEqual( [] );
		expect( m.ratio, `${ what } "${ m.text }": ink ${ JSON.stringify( m.ink ) } on ${ JSON.stringify( m.under ) }` ).toBeGreaterThanOrEqual( 4.5 );
	}
	return all;
}

/** Raw computed values for token, badge and geometry checks. */
function rawInPage( el, pseudo ) {
	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = 1;
	const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
	const rgb = ( css ) => {
		ctx.clearRect( 0, 0, 1, 1 );
		ctx.fillStyle = 'rgba(0, 0, 0, 0)';
		ctx.fillStyle = css;
		ctx.fillRect( 0, 0, 1, 1 );
		return [ ...ctx.getImageData( 0, 0, 1, 1 ).data ];
	};
	const cs = getComputedStyle( el, pseudo );
	const root = getComputedStyle( document.documentElement );
	return {
		content: cs.content,
		backgroundImage: cs.backgroundImage,
		borderTopWidth: cs.borderTopWidth,
		borderLeftWidth: cs.borderLeftWidth,
		borderLeftStyle: cs.borderLeftStyle,
		boxShadow: cs.boxShadow,
		fontFamily: cs.fontFamily,
		fontSize: cs.fontSize,
		fontWeight: cs.fontWeight,
		fontStyle: cs.fontStyle,
		opacity: cs.opacity,
		color: rgb( cs.color ),
		bg: rgb( cs.backgroundColor ),
		border: rgb( cs.borderTopColor ),
		borderLeft: rgb( cs.borderLeftColor ),
		tokens: Object.fromEntries( [ '--cr-russian-violet', '--cr-printer-ivory', '--cr-photocopier-blk', '--cr-marker' ].map( ( t ) => [ t, rgb( root.getPropertyValue( t ).trim() ) ] ) ),
	};
}

// Playwright serializes these functions into the page; they close over nothing.
const raw = ( locator, pseudo = null ) => locator.evaluate( rawInPage, pseudo );
const same = ( a, b ) => a.slice( 0, 3 ).every( ( v, i ) => Math.abs( v - b[ i ] ) <= 1 );
const wcag = ( a, b ) => {
	const lum = ( c ) => {
		const [ r, g, bl ] = c.slice( 0, 3 ).map( ( v ) => v / 255 ).map( ( v ) => ( v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
	};
	const [ hi, lo ] = [ lum( a ), lum( b ) ].sort( ( x, y ) => y - x );
	return ( hi + 0.05 ) / ( lo + 0.05 );
};

async function open( page, testInfo, url ) {
	const scheme = testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light';
	await page.addInitScript( ( s ) => {
		try {
			localStorage.setItem( 'courtneyr-theme', s );
		} catch ( e ) {}
	}, scheme );
	const response = await page.goto( url, { waitUntil: 'networkidle' } );
	expect( response?.status(), `${ url } answers 200` ).toBe( 200 );
	// The page must paint the scheme this project measures: the attribute and the surface behind main.
	expect( await page.locator( 'html' ).getAttribute( 'data-theme' ), 'html[data-theme]' ).toBe( scheme );
	const surface = ( await page.locator( 'main' ).first().evaluate( shownInPage ) ).bg;
	const paints = wcag( surface, [ 0, 0, 0 ] ) > wcag( surface, [ 255, 255, 255 ] ) ? 'light' : 'dark';
	expect( paints, `main paints ${ JSON.stringify( surface ) }` ).toBe( scheme );
	return scheme;
}

test.describe( 'default fixture', () => {
	test.beforeEach( async ( { page }, testInfo ) => open( page, testInfo, SINGLE ) );

	test( 'LinkedIn imports keep the violet network badge', async ( { page } ) => {
		const items = page.locator( '.swi-provider-linkedin .single-post__comment-item' );
		expect( await items.count(), 'renders an imported LinkedIn comment' ).toBeGreaterThan( 0 );
		const badge = await raw( items.first(), '::after' );
		expect( badge.content, 'badge is generated' ).toBe( '""' );
		expect( badge.backgroundImage, 'LinkedIn glyph' ).toContain( 'M19.7,3H4.3' );
		expect( same( badge.bg, badge.tokens[ '--cr-russian-violet' ] ), 'badge fill is --cr-russian-violet' ).toBe( true );
		expect( same( badge.border, badge.tokens[ '--cr-printer-ivory' ] ), 'badge ring is --cr-printer-ivory' ).toBe( true );
		expect( wcag( badge.bg, badge.border ), 'ivory ring and glyph on violet' ).toBeGreaterThanOrEqual( 4.5 );
	} );

	test( 'SWI source labels keep the theme sm size against a plugin size rule', async ( { page } ) => {
		const labels = page.locator( '.comment .swi-source-label' );
		expect( await labels.count(), 'renders a source label' ).toBeGreaterThan( 0 );
		expect( await labels.first().evaluate( ( el ) => getComputedStyle( el ).fontSize ), 'label size' ).toBe( '14px' );
		const pinned = await labels.first().evaluate( ( el ) => {
			const style = document.createElement( 'style' );
			style.textContent = '.swi-source-label{font-size:40px}';
			document.body.append( style );
			const size = getComputedStyle( el ).fontSize;
			style.remove();
			return size;
		} );
		expect( pinned, 'label size with a later single-class plugin rule at 40px' ).toBe( '14px' );
	} );

	test( 'plain quotes keep the theme rule', async ( { page } ) => {
		const quotes = page.locator( '.wp-block-post-content .wp-block-quote:not([class*="is-style-"])' );
		expect( await quotes.count(), 'renders a plain quote' ).toBeGreaterThan( 0 );
		const q = await raw( quotes.first() );
		expect( q.borderLeftStyle, 'quote rule style' ).toBe( 'solid' );
		expect( parseFloat( q.borderLeftWidth ), 'quote rule width' ).toBeGreaterThanOrEqual( 4 );
		expect( same( q.borderLeft, q.tokens[ '--cr-marker' ] ), 'quote rule is --cr-marker' ).toBe( true );
		await readable( page, page, '.wp-block-post-content .wp-block-quote:not([class*="is-style-"]) p', 'quote text' );
	} );

	test( 'XFN tooltip keeps the dark card and tinted pills', async ( { page } ) => {
		const anchors = page.locator( '.wp-block-post-content p a.xfn-tooltip-anchor' );
		expect( await anchors.count(), 'renders an XFN link in a paragraph' ).toBeGreaterThan( 0 );
		const anchor = anchors.first();
		await anchor.focus();
		const tip = anchor.locator( '.xfn-tooltip' );
		await expect( tip, 'tooltip opens on focus' ).toBeVisible();
		const card = await raw( tip );
		expect( same( card.bg, card.tokens[ '--cr-photocopier-blk' ] ), 'tooltip surface is --cr-photocopier-blk' ).toBe( true );
		expect( card.borderTopWidth, 'tooltip has no outline box' ).toBe( '0px' );
		for ( const pill of await readable( page, tip, '.xfn-pill', 'tooltip pill' ) ) {
			expect( ( await raw( pill ) ).fontSize, 'tooltip pill size' ).toMatch( /^(11|12)px$/ );
		}
	} );

	test( 'XFN directory keeps its type, labels, pills, search, hover and active filter', async ( { page } ) => {
		const directory = page.locator( '.wp-block-xfn-relationship-directory' );
		expect( await directory.count(), 'renders the relationship directory' ).toBe( 1 );
		expect( ( await raw( directory ) ).fontFamily, 'directory system type' ).toMatch( /^-apple-system/ );
		await readable( page, directory, '.xfn-directory__link', 'directory link' );
		const [ label ] = await readable( page, directory, '.xfn-directory__meta', 'directory source label' );
		expect( ( await raw( label ) ).fontSize, 'source label stays smaller than its link' ).toBe( '13px' );
		const pills = await readable( page, directory, '.xfn-directory__item .xfn-pill:not(.xfn-tooltip .xfn-pill)', 'directory pill' );
		for ( const pill of pills ) {
			expect( ( await raw( pill ) ).fontSize, 'pill size' ).toMatch( /^(11|12)px$/ );
		}
		const green = await raw( directory.locator( '.xfn-directory__item .xfn-pill-friend:not(.xfn-tooltip .xfn-pill)' ).first() );
		expect( green.bg[ 1 ] > green.bg[ 0 ] && green.color[ 1 ] > green.color[ 2 ], 'friend pills stay green' ).toBe( true );

		// The search field must show, and its placeholder must paint at 4.5:1 inside it.
		const [ input ] = await readable( page, directory, '.xfn-directory__search-input', 'search placeholder' );
		const placeholder = await raw( input, '::placeholder' );
		expect( [ placeholder.fontStyle, placeholder.opacity ], 'placeholder upright at full opacity' ).toEqual( [ 'normal', '1' ] );

		for ( const button of await readable( page, directory, '.xfn-directory__filter-btn', 'directory filter' ) ) {
			await button.scrollIntoViewIfNeeded();
			await button.hover();
			// The fill eases in over 0.15s; read it once the transition has finished.
			await button.evaluate( ( el ) => Promise.all( el.getAnimations().map( ( a ) => a.finished ) ) );
			const h = await painted( page, button );
			expect( h.problems, `hovered filter "${ h.text }" is shown` ).toEqual( [] );
			expect( h.ratio, `hovered filter "${ h.text }": ink ${ JSON.stringify( h.ink ) } on ${ JSON.stringify( h.under ) }` ).toBeGreaterThanOrEqual( 4.5 );
		}
		await page.mouse.move( 0, 0 );

		const filter = directory.locator( '.xfn-directory__filter-btn:not(:first-child)' ).first();
		await filter.click();
		await page.mouse.move( 0, 0 );
		await expect( filter, 'filter turns active' ).toHaveClass( /xfn-pill--active/ );
		await filter.evaluate( ( el ) => Promise.all( el.getAnimations().map( ( a ) => a.finished ) ) );
		const active = await raw( filter );
		expect( active.fontWeight, 'active filter label is bold' ).toBe( '700' );
		expect( active.boxShadow, 'active filter keeps an inset rule and the hard shadow' ).toMatch( /inset.*4px 4px 0px/ );
		expect( ( await painted( page, filter ) ).ratio, 'active filter text' ).toBeGreaterThanOrEqual( 4.5 );
	} );

	test( 'XFN blogroll keeps its title size and readable text', async ( { page } ) => {
		const blogroll = page.locator( '.wp-block-xfn-blogroll' );
		expect( await blogroll.count(), 'renders the blogroll' ).toBe( 1 );
		const [ title ] = await readable( page, blogroll, '.xfn-blogroll__group-title', 'blogroll group title' );
		expect( ( await raw( title ) ).fontSize, 'blogroll group title size' ).toBe( '15px' );
		await readable( page, blogroll, '.xfn-blogroll__count', 'blogroll count' );
		await readable( page, blogroll, '.xfn-blogroll__link', 'blogroll link' );
	} );

	test( 'forced colors keep XFN text readable', async ( { page } ) => {
		await page.emulateMedia( { forcedColors: 'active' } );
		await readable( page, page, '.wp-block-xfn-relationship-directory :is(.xfn-directory__link, .xfn-directory__meta)', 'forced-colors directory text' );
		await readable( page, page, '.wp-block-xfn-blogroll :is(.xfn-blogroll__group-title, .xfn-blogroll__count, .xfn-blogroll__link)', 'forced-colors blogroll text' );
	} );
} );

test.describe( 'saved block colors', () => {
	test.beforeEach( async ( { page }, testInfo ) => open( page, testInfo, AUTHOR ) );

	for ( const [ pair, [ tr, tg, tb, br, bg, bb ] ] of Object.entries( PAIRS ) ) {
		test( `${ pair }: text and inherited links keep 4.5:1 on saved text and background`, async ( { page } ) => {
			for ( const block of [ '.wp-block-xfn-relationship-directory', '.wp-block-xfn-blogroll' ] ) {
				const scope = page.locator( `${ block }.${ pair }` );
				expect( await scope.count(), `renders ${ block }.${ pair }` ).toBe( 1 );
				// The saved colors must reach the page, or this test would measure theme colors.
				const saved = await raw( scope );
				expect( same( saved.bg, [ br, bg, bb ] ) && same( saved.color, [ tr, tg, tb ] ), `${ block }.${ pair } paints its saved colors` ).toBe( true );
				for ( const text of BLOCK_TEXT[ block ] ) {
					await readable( page, scope, text, `${ block }.${ pair } ${ text }` );
				}
				// No saved link color: links take the block's text color.
				for ( const link of await scope.locator( 'a:not(.xfn-pill)' ).all() ) {
					expect( same( ( await raw( link ) ).color, [ tr, tg, tb ] ), `${ block }.${ pair } link inherits the saved text color` ).toBe( true );
				}
			}
		} );
	}

	test( 'a saved link color is kept', async ( { page } ) => {
		for ( const block of [ '.wp-block-xfn-relationship-directory', '.wp-block-xfn-blogroll' ] ) {
			const scope = page.locator( `${ block }.cr-link-explicit` );
			expect( await scope.count(), `renders ${ block }.cr-link-explicit` ).toBe( 1 );
			const links = await readable( page, scope, ':is(.xfn-directory__link, .xfn-blogroll__link)', `${ block } saved-link-color link` );
			for ( const link of links ) {
				const color = ( await raw( link ) ).color;
				expect( same( color, [ 0x62, 0x54, 0x00 ] ), `${ block } link keeps its saved #625400, got ${ JSON.stringify( color ) }` ).toBe( true );
			}
			for ( const text of BLOCK_TEXT[ block ] ) {
				await readable( page, scope, text, `${ block }.cr-link-explicit ${ text }` );
			}
		}
	} );

	for ( const slug of [ 'night-elevated', 'border-light' ] ) {
		test( `background-only ${ slug }: directory, blogroll and badge text keep 4.5:1`, async ( { page } ) => {
			for ( const [ block, texts ] of Object.entries( BLOCK_TEXT ) ) {
				const scope = page.locator( `${ block }.cr-bg-${ slug }` );
				expect( await scope.count(), `renders ${ block }.cr-bg-${ slug }` ).toBe( 1 );
				expect( await scope.evaluate( ( el ) => el.matches( '.has-background:not(.has-text-color)' ) ), `${ block }.cr-bg-${ slug } saves only a background` ).toBe( true );
				for ( const text of texts ) {
					await readable( page, scope, text, `${ block }.cr-bg-${ slug } ${ text }` );
				}
			}
		} );
	}

	// Every palette background, on a copy of each WordPress-rendered background-only block.
	test( 'background-only: every palette slug pairs a readable text color', async ( { page } ) => {
		const failures = [];
		for ( const [ block, texts ] of Object.entries( BLOCK_TEXT ) ) {
			const source = page.locator( `${ block }.cr-bg-night-elevated` );
			expect( await source.count(), `renders ${ block }.cr-bg-night-elevated` ).toBe( 1 );
			for ( const slug of SLUGS ) {
				await source.evaluate( ( el, s ) => {
					document.getElementById( 'cr-slug-probe' )?.remove();
					const copy = el.cloneNode( true );
					copy.id = 'cr-slug-probe';
					copy.classList.remove( 'has-night-elevated-background-color', 'cr-bg-night-elevated' );
					copy.classList.add( `has-${ s }-background-color` );
					el.after( copy );
				}, slug );
				const probe = page.locator( '#cr-slug-probe' );
				for ( const text of texts ) {
					const m = await painted( page, probe.locator( text ).first() );
					if ( m.problems.length || m.ratio < 4.5 ) {
						failures.push( `${ block } has-${ slug }-background-color ${ text }: ${ m.problems.join( ', ' ) || m.ratio.toFixed( 2 ) + ':1' }` );
					}
				}
			}
		}
		expect( failures, 'palette background pairs under 4.5:1' ).toEqual( [] );
	} );
} );

test( 'XFN directory keyboard search and filters', async ( { page }, testInfo ) => {
	await open( page, testInfo, SINGLE );
	await page.setViewportSize( { width: testInfo.project.name.startsWith( '390' ) ? 320 : 1280, height: 800 } );
	const directory = page.locator( '.wp-block-xfn-relationship-directory' );
	const input = directory.locator( 'input[type=search]' );
	const all = directory.locator( '.xfn-directory__filter-btn' ).first();
	const friend = directory.locator( 'button.xfn-pill-friend' );
	const links = directory.locator( '.xfn-directory__link:visible' );
	await expect( links ).toHaveCount( 2 );
	const width = page.viewportSize().width;
	const photo = state => directory.screenshot( { path: 'tests/output/directory/' + width + '-' + testInfo.project.use.colorScheme + '-' + state + '.png', caret: 'hide', animations: 'disabled' } );
	await expect( input ).not.toBeFocused();
	await photo( 'empty' );
	for ( let i = 0; i < 80 && ! await input.evaluate( el => el === document.activeElement ); i++ ) {
		await page.keyboard.press( 'Tab' );
	}
	await expect( input ).toBeFocused();
	await expect( all ).toHaveAttribute( 'aria-pressed', 'true' );
	expect( await directory.evaluate( el => el.scrollWidth - el.clientWidth ) ).toBeLessThanOrEqual( 1 );
	await photo( 'focus' );
	await page.keyboard.type( 'Sam' );
	await expect( links ).toHaveCount( 1 );
	await expect( links ).toHaveAttribute( 'href', 'https://example.org/sam' );
	await expect( input ).toHaveValue( 'sam' );
	await photo( 'typed' );
	const text = await painted( page, input );
	console.log( 'Typed search', width, testInfo.project.use.colorScheme, JSON.stringify( text ) );
	expect( text.problems ).toEqual( [] );
	expect( text.ratio ).toBeGreaterThanOrEqual( 4.5 );
	await page.keyboard.press( 'Control+a' );
	await page.keyboard.press( 'Backspace' );
	await expect( links ).toHaveCount( 2 );
	await page.keyboard.press( 'Tab' );
	await expect( all ).toBeFocused();
	await page.keyboard.press( 'Tab' );
	await expect( friend ).toBeFocused();
	await page.keyboard.press( 'Enter' );
	await expect( friend ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( links ).toHaveCount( 1 );
	await expect( links ).toHaveAttribute( 'href', 'https://example.org/alex' );
	await page.keyboard.press( 'Shift+Tab' );
	await expect( all ).toBeFocused();
	await page.keyboard.press( 'Space' );
	await expect( links ).toHaveCount( 2 );
	await expect( all ).toHaveAttribute( 'aria-pressed', 'true' );
} );
