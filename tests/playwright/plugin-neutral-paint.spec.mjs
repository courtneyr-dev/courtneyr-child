// `CR_SPEC=plugin-neutral-paint.spec.mjs`: the theme, not the plugins, paints the LinkedIn comment
// badge (Social Webmention Importer), plain quotes (Post Formats for Block Themes) and the XFN
// tooltip, directory and blogroll (Link Extension for XFN). Run it with the plugins' theme-neutral
// branches active: without this theme's rules the badge is gone, the tooltip turns light and the
// pills lose their relationship colors. Read-only GETs plus hover, focus and one filter click.
// Seed one published post with slug plugin-paint-fixture, for example:
//   wp post create post.html --post_status=publish --post_title="Plugin paint fixture" --post_name=plugin-paint-fixture
// where post.html holds a paragraph with <a href="https://example.org/a" rel="friend met">A</a>,
// a plain <!-- wp:quote -->, <!-- wp:xfn/blogroll /--> and <!-- wp:xfn/relationship-directory /-->; then
//   wp comment create --comment_post_ID=<id> --comment_author=Jo --comment_content=Hi --comment_approved=1 --porcelain
//   wp comment meta add <comment id> _swi_provider linkedin
// CR_PLUGIN_PAINT_PATH names another single. A missing page or element fails the run; nothing skips.
import { test, expect } from '@playwright/test';

const SINGLE = process.env.CR_PLUGIN_PAINT_PATH || '/plugin-paint-fixture/';

// WCAG 2.x contrast ratio of two computed colors; color(srgb ...) and rgb(...) both resolve.
function ratio( a, b ) {
	const lum = ( c ) => {
		const [ r, g, bl ] = c.map( ( v ) => ( v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 ) );
		return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
	};
	const [ hi, lo ] = [ lum( a ), lum( b ) ].sort( ( x, y ) => y - x );
	return ( hi + 0.05 ) / ( lo + 0.05 );
}

// Computed styles plus channel values (0-1) for the named color properties.
async function paint( locator, pseudo = null ) {
	return locator.evaluate( ( el, p ) => {
		const probe = document.createElement( 'i' );
		document.body.append( probe );
		const rgb = ( value ) => {
			probe.style.color = value;
			const m = getComputedStyle( probe ).color.match( /[\d.]+/g ).map( Number );
			return getComputedStyle( probe ).color.startsWith( 'color(' ) ? m.slice( 0, 3 ) : m.slice( 0, 3 ).map( ( v ) => v / 255 );
		};
		const cs = getComputedStyle( el, p );
		const out = {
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
			textDecorationLine: cs.textDecorationLine,
			display: cs.display,
			color: rgb( cs.color ),
			bg: rgb( cs.backgroundColor ),
			border: rgb( cs.borderTopColor ),
			borderLeft: rgb( cs.borderLeftColor ),
			// The first opaque background behind the element: the surface its text is read against.
			backdrop: rgb( ( () => {
				for ( let n = el; n; n = n.parentElement ) {
					const c = getComputedStyle( n ).backgroundColor;
					if ( ! /^(transparent|rgba\(0, 0, 0, 0\))$/.test( c ) ) {
						return c;
					}
				}
				return getComputedStyle( document.documentElement ).backgroundColor;
			} )() ),
			bgOpaque: ! /rgba|\/ 0?\.\d/.test( cs.backgroundColor ),
		};
		const root = getComputedStyle( document.documentElement );
		out.tokens = Object.fromEntries( [ '--cr-russian-violet', '--cr-printer-ivory', '--cr-photocopier-blk', '--cr-marker' ].map( ( t ) => [ t, rgb( root.getPropertyValue( t ).trim() ) ] ) );
		probe.remove();
		return out;
	}, pseudo );
}

const same = ( a, b ) => a.every( ( v, i ) => Math.abs( v - b[ i ] ) < 0.01 );

// Every match of a required selector: the fixture must render at least one.
async function required( page, selector, what ) {
	const all = await page.locator( selector ).all();
	expect( all.length, `${ SINGLE } renders ${ what } (${ selector })` ).toBeGreaterThan( 0 );
	return all;
}

test.beforeEach( async ( { page }, testInfo ) => {
	const scheme = testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light';
	await page.addInitScript( ( s ) => {
		try {
			localStorage.setItem( 'courtneyr-theme', s );
		} catch ( e ) {}
	}, scheme );
	const response = await page.goto( SINGLE, { waitUntil: 'networkidle' } );
	expect( response?.status(), `${ SINGLE } answers 200` ).toBe( 200 );
} );

test( 'LinkedIn imports keep the violet network badge', async ( { page } ) => {
	const [ item ] = await required( page, '.swi-provider-linkedin .single-post__comment-item', 'an imported LinkedIn comment' );
	const badge = await paint( item, '::after' );
	expect( badge.content, 'badge is generated' ).toBe( '""' );
	expect( badge.backgroundImage, 'LinkedIn glyph' ).toContain( 'M19.7,3H4.3' );
	expect( same( badge.bg, badge.tokens[ '--cr-russian-violet' ] ), 'badge fill is --cr-russian-violet' ).toBe( true );
	expect( same( badge.border, badge.tokens[ '--cr-printer-ivory' ] ), 'badge ring is --cr-printer-ivory' ).toBe( true );
	expect( ratio( badge.bg, badge.border ), 'ivory ring and glyph on violet' ).toBeGreaterThanOrEqual( 4.5 );
} );

test( 'plain quotes keep the theme rule', async ( { page } ) => {
	const [ quote ] = await required( page, '.wp-block-post-content .wp-block-quote:not([class*="is-style-"])', 'a plain quote' );
	const q = await paint( quote );
	expect( q.borderLeftStyle, 'quote rule style' ).toBe( 'solid' );
	expect( parseFloat( q.borderLeftWidth ), 'quote rule width' ).toBeGreaterThanOrEqual( 4 );
	expect( same( q.borderLeft, q.tokens[ '--cr-marker' ] ), 'quote rule is --cr-marker' ).toBe( true );
} );

test( 'XFN tooltip keeps the dark card and tinted pills', async ( { page } ) => {
	const [ anchor ] = await required( page, '.wp-block-post-content p a.xfn-tooltip-anchor', 'an XFN link in a paragraph' );

	await anchor.focus();
	const tip = anchor.locator( '.xfn-tooltip' );
	await expect( tip, 'tooltip opens on focus' ).toBeVisible();
	const card = await paint( tip );
	expect( same( card.bg, card.tokens[ '--cr-photocopier-blk' ] ), 'tooltip surface is --cr-photocopier-blk' ).toBe( true );
	expect( card.borderTopWidth, 'tooltip has no outline box' ).toBe( '0px' );

	const pills = [ ...( await tip.locator( '.xfn-pill' ).all() ), ...( await required( page, '.wp-block-xfn-relationship-directory .xfn-pill', 'directory pills' ) ) ];
	expect( await tip.locator( '.xfn-pill' ).count(), 'tooltip lists its relationships' ).toBeGreaterThan( 0 );
	for ( const pill of pills ) {
		const p = await paint( pill );
		const name = ( await pill.getAttribute( 'class' ) ).trim();
		expect( p.fontSize, `${ name } size` ).toMatch( /^(11|12)px$/ );
		expect( ratio( p.color, p.bg ), `${ name } text on its tint` ).toBeGreaterThanOrEqual( 4.5 );
		expect( p.bgOpaque, `${ name } sits on an opaque tint` ).toBe( true );
	}
	const [ friend ] = await required( page, '.wp-block-xfn-relationship-directory .xfn-pill-friend', 'a friend pill' );
	const green = await paint( friend );
	expect( green.bg[ 1 ] > green.bg[ 0 ] && green.color[ 1 ] > green.color[ 2 ], 'friend pills stay green' ).toBe( true );
} );

test( 'XFN directory keeps its type, labels, hover and active filter', async ( { page } ) => {
	const [ directory ] = await required( page, '.wp-block-xfn-relationship-directory', 'the relationship directory' );
	{
		for ( const label of await required( page, '.wp-block-xfn-relationship-directory .xfn-directory__meta', 'directory source labels' ) ) {
			const m = await paint( label );
			expect( ratio( m.color, m.backdrop ), `source label "${ ( await label.textContent() ).trim() }" on its surface` ).toBeGreaterThanOrEqual( 4.5 );
		}
		expect( ( await paint( directory ) ).fontFamily, 'directory system type' ).toMatch( /^-apple-system/ );
		const placeholder = await paint( directory.locator( '.xfn-directory__search-input' ), '::placeholder' );
		expect( [ placeholder.fontStyle, placeholder.opacity ], 'placeholder upright at full opacity' ).toEqual( [ 'normal', '1' ] );
		const inputBg = ( await paint( directory.locator( '.xfn-directory__search-input' ) ) ).bg;
		expect( ratio( placeholder.color, inputBg ), 'placeholder on the field' ).toBeGreaterThanOrEqual( 4.5 );

		for ( const button of await required( page, '.wp-block-xfn-relationship-directory .xfn-directory__filter-btn', 'directory filters' ) ) {
			await button.hover();
			const name = ( await button.getAttribute( 'class' ) ).trim();
			// The fill eases in over 0.15s; read it once the transition has finished.
			await button.evaluate( ( el ) => Promise.all( el.getAnimations().map( ( a ) => a.finished ) ) );
			const h = await paint( button );
			expect( h.bgOpaque, `${ name } hover keeps a fill` ).toBe( true );
			expect( ratio( h.color, h.bg ), `${ name } hover text on its fill` ).toBeGreaterThanOrEqual( 4.5 );
		}
		await page.mouse.move( 0, 0 );

		const filter = directory.locator( '.xfn-directory__filter-btn:not(:first-child)' ).first();
		await filter.click();
		await expect( filter, 'filter turns active' ).toHaveClass( /xfn-pill--active/ );
		const active = await paint( filter );
		expect( active.fontWeight, 'active filter label is bold' ).toBe( '700' );
		expect( active.boxShadow, 'active filter keeps an inset rule and the hard shadow' ).toMatch( /inset.*4px 4px 0px/ );
	}

} );

test( 'XFN blogroll keeps its title size and readable text', async ( { page } ) => {
	const [ title ] = await required( page, '.wp-block-xfn-blogroll .xfn-blogroll__group-title', 'a blogroll group title' );
	expect( ( await paint( title ) ).fontSize, 'blogroll group title size' ).toBe( '15px' );
	for ( const text of await required( page, '.wp-block-xfn-blogroll :is(.xfn-blogroll__group-title, .xfn-blogroll__count, .xfn-blogroll__link)', 'blogroll text' ) ) {
		const t = await paint( text );
		expect( ratio( t.color, t.backdrop ), `blogroll "${ ( await text.textContent() ).trim().slice( 0, 30 ) }" on its surface` ).toBeGreaterThanOrEqual( 4.5 );
	}
} );
