import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const [ base, variant, passFile, cssFile ] = process.argv.slice( 2 );
const file = fs.readFileSync( cssFile );
const hash = crypto.createHash( 'md5' ).update( file ).digest( 'hex' ).slice( 0, 8 );
const want = variant === 'fixed' ? `1.10.7-${ hash }` : '1.10.7';
const browser = await chromium.launch();
const sheet = 'link#pkiw-checkin-dashboard-css';
const matches = ( response ) => new URL( response.url() ).pathname.endsWith( '/assets/css/checkin-dashboard.css' );
try {
	const page = await browser.newPage( { colorScheme: 'dark' } );
	await page.goto( base + '/wp-login.php' );
	await page.locator( '#user_login' ).fill( 'cr-sweep-admin' );
	await page.locator( '#user_pass' ).fill( fs.readFileSync( passFile, 'utf8' ).trim() );
	await Promise.all( [ page.waitForURL( '**/wp-admin/**' ), page.locator( '#wp-submit' ).click() ] );
	const [ css, pageResponse ] = await Promise.all( [
		page.waitForResponse( matches ),
		page.goto( base + '/wp-admin/admin.php?page=post-kinds-indieweb-checkins' ),
	] );
	assert.equal( pageResponse?.status(), 200 );
	assert.ok( await page.getByRole( 'heading', { name: 'Check-in Dashboard' } ).isVisible() );
	assert.ok( css.ok() );
	assert.deepEqual( await css.body(), file );
	assert.equal( await page.locator( sheet ).count(), 1 );
	const href = await page.locator( sheet ).getAttribute( 'href' );
	assert.equal( new URL( href, base ).searchParams.get( 'ver' ), want );
	assert.equal( new URL( css.url() ).searchParams.get( 'ver' ), want );
	await page.goto( base + '/wp-admin/index.php' );
	assert.equal( await page.locator( sheet ).count(), 0 );
	console.log( `${ variant }: exact bytes loaded with ver=${ want }; general dashboard has no Check-ins stylesheet` );
} finally {
	await browser.close();
}
