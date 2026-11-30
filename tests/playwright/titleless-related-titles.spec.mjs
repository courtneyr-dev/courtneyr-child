// `CR_SPEC=titleless-related-titles.spec.mjs`: on aside, status and quote singles
// (body.pfbt-format-titleless) the post's own h1 is visually hidden, but the
// "More from the blog" cards keep their titles and a visible focus ring.
// Read-only GETs. Seed a quote single newer than three titled posts, for example:
//   wp post create --post_status=publish --post_title="Related one" (x3)
//   wp post create --post_status=publish --post_title="F1 quote fixture" --post_name=f1-quote-fixture
//   wp post term set <id> post_format post-format-quote
// CR_TITLELESS_SINGLE_PATH names another titleless single.
import { test, expect } from '@playwright/test';

const SINGLE = process.env.CR_TITLELESS_SINGLE_PATH || '/f1-quote-fixture/';

test( 'titleless single hides only its own title', async ( { page } ) => {
	const response = await page.goto( SINGLE, { waitUntil: 'load' } );
	test.skip( 404 === response?.status(), `no page at ${ SINGLE }` );
	test.skip( ! ( await page.locator( 'body.pfbt-format-titleless' ).count() ), `${ SINGLE } is not a titleless-format single` );

	const cards = page.locator( '.related-posts .related-post' );
	const count = await cards.count();
	test.skip( 0 === count, `${ SINGLE } renders no related posts` );

	// The main title leaves the visual flow but stays the page's h1 in the accessibility tree.
	const mainTitle = page.locator( 'main h1.single-post__title' ).first();
	const mainBox = await mainTitle.boundingBox();
	expect( mainBox.width * mainBox.height, 'main title is visually hidden' ).toBeLessThanOrEqual( 1 );
	const name = ( await mainTitle.textContent() ).trim();
	await expect( page.getByRole( 'heading', { level: 1, name } ) ).toHaveCount( 1 );

	for ( let index = 0; index < count; index++ ) {
		const card = cards.nth( index );
		const title = card.locator( '.related-post__title' );
		const link = title.locator( 'a' );
		const label = `related card ${ index + 1 }`;

		const box = await title.boundingBox();
		expect( box.width, `${ label } title width` ).toBeGreaterThan( 20 );
		expect( box.height, `${ label } title height` ).toBeGreaterThan( 10 );
		expect( await title.evaluate( ( el ) => getComputedStyle( el ).clipPath ), `${ label } title clip-path` ).toBe( 'none' );

		// Keyboard focus, then compare the card's pixels with and without the ring.
		await card.scrollIntoViewIfNeeded();
		const cardBox = await card.boundingBox();
		const clip = { x: cardBox.x - 6, y: cardBox.y - 6, width: cardBox.width + 12, height: cardBox.height + 12 };
		await page.evaluate( () => document.activeElement?.blur() );
		const before = await page.screenshot( { clip, animations: 'disabled' } );
		await link.focus();
		await page.keyboard.press( 'Shift+Tab' );
		await page.keyboard.press( 'Tab' );
		expect( await link.evaluate( ( el ) => el === document.activeElement && el.matches( ':focus-visible' ) ), `${ label } link has keyboard focus` ).toBe( true );
		const after = await page.screenshot( { clip, animations: 'disabled' } );
		expect( before.equals( after ), `${ label } focus ring paints` ).toBe( false );
	}
} );
