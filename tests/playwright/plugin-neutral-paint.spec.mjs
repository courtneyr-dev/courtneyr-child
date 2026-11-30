// `CR_SPEC=plugin-neutral-paint.spec.mjs`: the theme, not the plugins, paints the LinkedIn comment
// badge (Social Webmention Importer), plain quotes (Post Formats for Block Themes) and the XFN
// tooltip, directory and blogroll (Link Extension for XFN). Run it with the plugins' theme-neutral
// branches active. Read-only GETs plus hover, focus and one filter click.
//
// Seed two published posts:
// 1. slug plugin-paint-fixture: a paragraph with <a href="https://example.org/a" rel="friend met">A</a>,
//    a plain <!-- wp:quote -->, <!-- wp:xfn/blogroll /--> and <!-- wp:xfn/relationship-directory /-->,
//    plus an approved comment with comment meta _swi_provider = linkedin.
// 2. slug plugin-paint-author-colors: the directory and blogroll twice each, with saved block colors
//    {"className":"cr-pair-dark","style":{"color":{"text":"#fbfaf5","background":"#251f1c"}}} and
//    {"className":"cr-pair-light","style":{"color":{"text":"#251f1c","background":"#fbfaf5"}}}.
// CR_PLUGIN_PAINT_PATH and CR_PLUGIN_PAINT_AUTHOR_PATH name other singles.
//
// Nothing skips. A test fails when its page does not answer 200, when the page does not paint the
// project's color scheme, or when an expected text is missing, empty or hidden (display, visibility,
// opacity, clip, zero size, overflow). Contrast is measured on what paints: text and background
// alphas, element opacity and gradient stops are composited down to the canvas, and an image
// backdrop fails as unmeasurable.
import { test, expect } from '@playwright/test';

const SINGLE = process.env.CR_PLUGIN_PAINT_PATH || '/plugin-paint-fixture/';
const AUTHOR = process.env.CR_PLUGIN_PAINT_AUTHOR_PATH || '/plugin-paint-author-colors/';
const PAIRS = { 'cr-pair-dark': [ 0xfb, 0xfa, 0xf5, 0x25, 0x1f, 0x1c ], 'cr-pair-light': [ 0x25, 0x1f, 0x1c, 0xfb, 0xfa, 0xf5 ] };

/**
 * In the page: how an element's text paints. Returns { text, ratio, fg, bg, problems }, where
 * ratio is the lowest WCAG ratio over every backdrop the element can sit on.
 */
function measureInPage( el ) {
	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = 1;
	const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
	// Any CSS color (rgb, color(), oklch, color-mix ...) as sRGB 0-255 plus alpha 0-1.
	const rgba = ( css ) => {
		ctx.clearRect( 0, 0, 1, 1 );
		ctx.fillStyle = 'rgba(0, 0, 0, 0)';
		ctx.fillStyle = css;
		ctx.fillRect( 0, 0, 1, 1 );
		const [ r, g, b, a ] = ctx.getImageData( 0, 0, 1, 1 ).data;
		return [ r, g, b, a / 255 ];
	};
	const over = ( top, base, alpha ) => [ 0, 1, 2 ].map( ( i ) => top[ i ] * alpha + base[ i ] * ( 1 - alpha ) ).concat( 1 );
	const lum = ( c ) => {
		const [ r, g, b ] = c.slice( 0, 3 ).map( ( v ) => v / 255 ).map( ( v ) => ( v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const ratio = ( a, b ) => {
		const [ hi, lo ] = [ lum( a ), lum( b ) ].sort( ( x, y ) => y - x );
		return ( hi + 0.05 ) / ( lo + 0.05 );
	};
	const problems = [];
	const chain = [];
	for ( let n = el; n; n = n.parentElement ) {
		chain.unshift( n );
	}
	const text = ( el.innerText || '' ).trim();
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
	let opacity = 1;
	let backdrops = [ [ 255, 255, 255, 1 ] ];
	for ( const n of chain ) {
		const cs = getComputedStyle( n );
		opacity *= Number( cs.opacity );
		if ( cs.clipPath !== 'none' || ( cs.clip && cs.clip !== 'auto' ) ) {
			problems.push( `clipped by ${ n.tagName.toLowerCase() }.${ [ ...n.classList ].join( '.' ) }` );
		}
		if ( n !== el && n !== document.documentElement && n !== document.body && cs.overflow !== 'visible' ) {
			const r = n.getBoundingClientRect();
			const w = Math.min( rect.right, r.right ) - Math.max( rect.left, r.left );
			const h = Math.min( rect.bottom, r.bottom ) - Math.max( rect.top, r.top );
			if ( w <= 0 || h <= 0 || w * h < 0.5 * rect.width * rect.height ) {
				problems.push( `cut off by overflow on ${ n.tagName.toLowerCase() }.${ [ ...n.classList ].join( '.' ) }` );
			}
		}
		const fill = rgba( cs.backgroundColor );
		backdrops = backdrops.map( ( b ) => over( fill, b, fill[ 3 ] * opacity ) );
		if ( cs.backgroundImage !== 'none' ) {
			if ( cs.backgroundImage.includes( 'url(' ) ) {
				problems.push( `image backdrop on ${ n.tagName.toLowerCase() }, contrast unmeasurable` );
			}
			const stops = cs.backgroundImage.match( /(rgba?|hsla?|color|oklch|oklab|lab|lch)\([^()]*\)|#[0-9a-f]{3,8}\b/gi ) || [];
			const next = [ ...backdrops ];
			for ( const stop of stops ) {
				const s = rgba( stop );
				backdrops.forEach( ( b ) => next.push( over( s, b, s[ 3 ] * opacity ) ) );
			}
			backdrops = next.slice( 0, 256 );
		}
	}
	const ink = rgba( getComputedStyle( el ).color );
	let worst = { ratio: Infinity };
	for ( const b of backdrops ) {
		const painted = over( ink, b, ink[ 3 ] * opacity );
		const r = ratio( painted, b );
		if ( r < worst.ratio ) {
			worst = { ratio: r, fg: painted.slice( 0, 3 ).map( Math.round ), bg: b.slice( 0, 3 ).map( Math.round ) };
		}
	}
	return { text: text.slice( 0, 40 ), problems, ...worst };
}

// Raw computed values for the token, badge and geometry checks.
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
const measure = ( locator ) => locator.evaluate( measureInPage );
const same = ( a, b ) => a.slice( 0, 3 ).every( ( v, i ) => Math.abs( v - b[ i ] ) <= 1 );
const wcag = ( a, b ) => {
	const lum = ( c ) => {
		const [ r, g, bl ] = c.slice( 0, 3 ).map( ( v ) => v / 255 ).map( ( v ) => ( v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
	};
	const [ hi, lo ] = [ lum( a ), lum( b ) ].sort( ( x, y ) => y - x );
	return ( hi + 0.05 ) / ( lo + 0.05 );
};

/** Every match of a selector must exist, show non-empty text and read at 4.5:1 on what paints behind it. */
async function readable( scope, selector, what ) {
	const all = await scope.locator( selector ).all();
	expect( all.length, `renders ${ what } (${ selector })` ).toBeGreaterThan( 0 );
	for ( const item of all ) {
		const m = await measure( item );
		expect( m.problems, `${ what } "${ m.text }" is shown` ).toEqual( [] );
		expect( m.ratio, `${ what } "${ m.text }" ${ JSON.stringify( m.fg ) } on ${ JSON.stringify( m.bg ) }` ).toBeGreaterThanOrEqual( 4.5 );
	}
	return all;
}

async function open( page, testInfo, path ) {
	const scheme = testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light';
	await page.addInitScript( ( s ) => {
		try {
			localStorage.setItem( 'courtneyr-theme', s );
		} catch ( e ) {}
	}, scheme );
	const response = await page.goto( path, { waitUntil: 'networkidle' } );
	expect( response?.status(), `${ path } answers 200` ).toBe( 200 );
	// The page must paint the scheme this project measures: the attribute and the surface behind main.
	expect( await page.locator( 'html' ).getAttribute( 'data-theme' ), 'html[data-theme]' ).toBe( scheme );
	const surface = await measure( page.locator( 'main' ).first() );
	const painted = wcag( surface.bg, [ 0, 0, 0 ] ) > wcag( surface.bg, [ 255, 255, 255 ] ) ? 'light' : 'dark';
	expect( painted, `main paints ${ JSON.stringify( surface.bg ) }` ).toBe( scheme );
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

	test( 'plain quotes keep the theme rule', async ( { page } ) => {
		const quotes = page.locator( '.wp-block-post-content .wp-block-quote:not([class*="is-style-"])' );
		expect( await quotes.count(), 'renders a plain quote' ).toBeGreaterThan( 0 );
		const q = await raw( quotes.first() );
		expect( q.borderLeftStyle, 'quote rule style' ).toBe( 'solid' );
		expect( parseFloat( q.borderLeftWidth ), 'quote rule width' ).toBeGreaterThanOrEqual( 4 );
		expect( same( q.borderLeft, q.tokens[ '--cr-marker' ] ), 'quote rule is --cr-marker' ).toBe( true );
		await readable( page, '.wp-block-post-content .wp-block-quote:not([class*="is-style-"]) p', 'quote text' );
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
		for ( const pill of await readable( tip, '.xfn-pill', 'tooltip pill' ) ) {
			expect( ( await raw( pill ) ).fontSize, 'tooltip pill size' ).toMatch( /^(11|12)px$/ );
		}
	} );

	test( 'XFN directory keeps its type, labels, pills, hover and active filter', async ( { page } ) => {
		const directory = page.locator( '.wp-block-xfn-relationship-directory' );
		expect( await directory.count(), 'renders the relationship directory' ).toBe( 1 );
		expect( ( await raw( directory ) ).fontFamily, 'directory system type' ).toMatch( /^-apple-system/ );
		await readable( directory, '.xfn-directory__link', 'directory link' );
		const [ label ] = await readable( directory, '.xfn-directory__meta', 'directory source label' );
		expect( ( await raw( label ) ).fontSize, 'source label stays smaller than its link' ).toBe( '13px' );
		const pills = await readable( directory, '.xfn-directory__item .xfn-pill:not(.xfn-tooltip .xfn-pill)', 'directory pill' );
		for ( const pill of pills ) {
			expect( ( await raw( pill ) ).fontSize, 'pill size' ).toMatch( /^(11|12)px$/ );
		}
		const friend = directory.locator( '.xfn-directory__item .xfn-pill-friend:not(.xfn-tooltip .xfn-pill)' ).first();
		const green = await raw( friend );
		expect( green.bg[ 1 ] > green.bg[ 0 ] && green.color[ 1 ] > green.color[ 2 ], 'friend pills stay green' ).toBe( true );

		const input = directory.locator( '.xfn-directory__search-input' );
		const placeholder = await raw( input, '::placeholder' );
		expect( [ placeholder.fontStyle, placeholder.opacity ], 'placeholder upright at full opacity' ).toEqual( [ 'normal', '1' ] );
		expect( wcag( placeholder.color, ( await raw( input ) ).bg ), 'placeholder on the field' ).toBeGreaterThanOrEqual( 4.5 );

		for ( const button of await readable( directory, '.xfn-directory__filter-btn', 'directory filter' ) ) {
			await button.hover();
			// The fill eases in over 0.15s; read it once the transition has finished.
			await button.evaluate( ( el ) => Promise.all( el.getAnimations().map( ( a ) => a.finished ) ) );
			const h = await measure( button );
			expect( h.problems, 'hovered filter is shown' ).toEqual( [] );
			expect( h.ratio, `hovered filter "${ h.text }" on its fill` ).toBeGreaterThanOrEqual( 4.5 );
		}
		await page.mouse.move( 0, 0 );

		const filter = directory.locator( '.xfn-directory__filter-btn:not(:first-child)' ).first();
		await filter.click();
		await expect( filter, 'filter turns active' ).toHaveClass( /xfn-pill--active/ );
		const active = await raw( filter );
		expect( active.fontWeight, 'active filter label is bold' ).toBe( '700' );
		expect( active.boxShadow, 'active filter keeps an inset rule and the hard shadow' ).toMatch( /inset.*4px 4px 0px/ );
		expect( ( await measure( filter ) ).ratio, 'active filter text' ).toBeGreaterThanOrEqual( 4.5 );
	} );

	test( 'XFN blogroll keeps its title size and readable text', async ( { page } ) => {
		const blogroll = page.locator( '.wp-block-xfn-blogroll' );
		expect( await blogroll.count(), 'renders the blogroll' ).toBe( 1 );
		const [ title ] = await readable( blogroll, '.xfn-blogroll__group-title', 'blogroll group title' );
		expect( ( await raw( title ) ).fontSize, 'blogroll group title size' ).toBe( '15px' );
		await readable( blogroll, '.xfn-blogroll__count', 'blogroll count' );
		await readable( blogroll, '.xfn-blogroll__link', 'blogroll link' );
	} );

	test( 'forced colors keep XFN text readable', async ( { page } ) => {
		await page.emulateMedia( { forcedColors: 'active' } );
		await readable( page, '.wp-block-xfn-relationship-directory :is(.xfn-directory__link, .xfn-directory__meta)', 'forced-colors directory text' );
		await readable( page, '.wp-block-xfn-blogroll :is(.xfn-blogroll__group-title, .xfn-blogroll__count, .xfn-blogroll__link)', 'forced-colors blogroll text' );
	} );
} );

test.describe( 'saved block colors', () => {
	test.beforeEach( async ( { page }, testInfo ) => open( page, testInfo, AUTHOR ) );

	for ( const [ pair, [ tr, tg, tb, br, bg, bb ] ] of Object.entries( PAIRS ) ) {
		test( `${ pair }: directory and blogroll text keep 4.5:1 on the saved colors`, async ( { page } ) => {
			for ( const [ block, texts ] of [
				[ '.wp-block-xfn-relationship-directory', [ '.xfn-directory__link', '.xfn-directory__meta' ] ],
				[ '.wp-block-xfn-blogroll', [ '.xfn-blogroll__group-title', '.xfn-blogroll__count', '.xfn-blogroll__link' ] ],
			] ) {
				const scope = page.locator( `${ block }.${ pair }` );
				expect( await scope.count(), `renders ${ block }.${ pair }` ).toBe( 1 );
				// The saved colors must reach the page, or this test would measure theme colors.
				const painted = await raw( scope );
				expect( same( painted.bg, [ br, bg, bb ] ) && same( painted.color, [ tr, tg, tb ] ), `${ block }.${ pair } paints its saved colors` ).toBe( true );
				for ( const text of texts ) {
					await readable( scope, text, `${ block }.${ pair } ${ text }` );
				}
			}
		} );
	}
} );
