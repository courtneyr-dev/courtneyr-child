import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium, expect } from '@playwright/test';
import { composite, parseColor, ratio } from '../contrast.mjs';

const { values } = parseArgs( {
	options: {
		base: { type: 'string' },
		user: { type: 'string' },
		'pass-file': { type: 'string' },
		out: { type: 'string' },
		variant: { type: 'string' },
	},
} );
const { base, user, out, variant } = values;
assert.ok( base && user && out && values['pass-file'], 'missing Dashboard probe options' );
assert.ok( [ 'branch', 'no-admin-dark' ].includes( variant ), 'unknown Dashboard probe variant' );
const pass = fs.readFileSync( values['pass-file'], 'utf8' ).trim();
const dark = variant === 'branch';
const report = { variant };
const browser = await chromium.launch();
try {
	const context = await browser.newContext( { colorScheme: 'dark', viewport: { width: 1280, height: 900 } } );
	await context.addInitScript( () => localStorage.setItem( 'courtneyr-theme', 'dark' ) );
	const page = await context.newPage();
	await page.goto( new URL( '/wp-login.php', base ).href );
	await page.locator( '#user_login' ).fill( user );
	await page.locator( '#user_pass' ).fill( pass );
	await Promise.all( [ page.waitForURL( /\/wp-admin\// ), page.locator( '#wp-submit' ).click() ] );
	const response = await page.goto( new URL( '/wp-admin/index.php', base ).href );
	assert.equal( response?.status(), 200 );
	assert.equal( new URL( page.url() ).pathname, '/wp-admin/index.php' );
	await expect( page.locator( '#wpadminbar' ) ).toBeVisible();
	const card = page.locator( '#edac_dashboard_scan_summary' );
	const label = card.locator( '.edac-widget-footer-link-list' ).getByRole( 'link', { name: /^Documentation \(opens in a new window\)$/ } );
	await expect( label ).toBeVisible();
	await label.scrollIntoViewIfNeeded();

	Object.assign( report, await label.evaluate( el => {
		const card = el.closest( '#edac_dashboard_scan_summary' );
		const { left, top, width, height } = el.getBoundingClientRect();
		const fills = [];
		for ( let node = el; node && node !== card; node = node.parentElement ) {
			const style = getComputedStyle( node );
			fills.push( { color: style.backgroundColor, image: style.backgroundImage, opacity: style.opacity } );
		}
		return {
			scheme: document.documentElement.dataset.crAdminScheme ?? null,
			darkClass: document.body.classList.contains( 'cr-admin-dark' ),
			exposed: el.contains( document.elementFromPoint( left + width / 2, top + height / 2 ) ),
			cardFill: getComputedStyle( card ).backgroundColor,
			canvasFill: getComputedStyle( document.querySelector( '#wpbody-content' ) ).backgroundColor,
			ink: getComputedStyle( el ).color,
			fills,
		};
	} ) );
	assert.equal( report.scheme, dark ? 'dark' : null );
	assert.equal( report.darkClass, dark );
	assert.ok( report.exposed, 'Dashboard widget text is covered' );
	const cardFill = parseColor( report.cardFill );
	assert.deepEqual( cardFill, [ 255, 255, 255, 1 ], 'Dashboard widget should have a white panel' );
	if ( dark ) {
		const canvas = parseColor( report.canvasFill );
		assert.ok( canvas && ratio( cardFill, canvas ) >= 4.5, 'Dashboard canvas did not render dark' );
	}
	const fill = report.fills.reduceRight( ( bg, { color, image, opacity } ) => {
		const layer = parseColor( color );
		assert.ok( layer && image === 'none' && opacity === '1', 'unmeasured paint on widget text' );
		return composite( layer, bg );
	}, cardFill );
	const ink = parseColor( report.ink );
	assert.ok( ink, 'unrecognized widget text color' );
	report.contrast = ratio( ink, fill );
	assert.ok( report.contrast >= 4.5, `Dashboard widget text contrast is ${ report.contrast.toFixed( 2 ) }:1` );
	console.log( `PASS Dashboard Accessibility Checker panel: ${ report.contrast.toFixed( 2 ) }:1; scheme ${ report.scheme ?? 'theme disabled' }` );
} catch ( error ) {
	report.error = error.message;
	console.error( `FAIL Dashboard Accessibility Checker panel: ${ error.message }` );
	process.exitCode = 1;
} finally {
	await browser.close();
	fs.writeFileSync( out, JSON.stringify( report, null, '\t' ) );
}
