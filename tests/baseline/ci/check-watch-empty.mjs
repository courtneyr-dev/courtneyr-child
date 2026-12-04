import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const [ base, variant ] = process.argv.slice( 2 );
const fixed = variant === 'fixed';
const browser = await chromium.launch();
try {
	for ( const width of [ 390, 1280 ] ) {
		const page = await browser.newPage( { viewport: { width, height: 900 } } );
		const row = page.locator( '.cr-watch-sources' );
		const buttons = row.locator( '.cr-watch-sources__link > a' );

		assert.equal( ( await page.goto( base + '/w0-watch-locked/' ) )?.status(), 200 );
		assert.ok( await page.locator( '.post-password-form' ).isVisible() );
		assert.equal( await row.count(), 1 );
		const hrefs = await buttons.evaluateAll( ( links ) => links.map( ( link ) => link.getAttribute( 'href' ) ) );
		assert.ok( hrefs.includes( '' ), 'Core must emit at least one explicitly empty href' );
		assert.ok( hrefs.every( ( href ) => href === '' || href === null ), 'Locked post must expose no source URLs' );
		assert.equal( await row.isVisible(), ! fixed );
		assert.equal( await row.locator( 'a[href=""]:visible' ).count(), fixed ? 0 : hrefs.filter( ( href ) => href === '' ).length );

		assert.equal( ( await page.goto( base + '/w0-watch/' ) )?.status(), 200 );
		assert.equal( await buttons.count(), 3 );
		await buttons.nth( 1 ).evaluate( ( link ) => link.setAttribute( 'href', '' ) );
		assert.ok( await row.isVisible() );
		assert.equal( await buttons.nth( 1 ).isVisible(), ! fixed );
		assert.ok( await buttons.nth( 0 ).isVisible() );
		assert.ok( await buttons.nth( 2 ).isVisible() );
		console.log( `${ variant } at ${ width }px: locked and partial row assertions pass` );
		await page.close();
	}
} finally {
	await browser.close();
}
