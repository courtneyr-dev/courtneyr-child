import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const article = 'https://live-courtneyrdev.pantheonsite.io/2026/12/03/wordpress-update-access-site-owner-recourse/';
const css = readFileSync( new URL( './toc-pantheon-proof.css', import.meta.url ), 'utf8' ).trim();
const replay = process.env.GITHUB_REF_NAME === 'test/toc-pantheon-replay';
const browser = await chromium.launch();

async function inspect( width, substitute, dark ) {
	const context = await browser.newContext( { viewport: { width, height: 900 }, colorScheme: dark ? 'dark' : 'light' } );
	try {
		const page = await context.newPage();
		if ( substitute ) {
			await page.route( article, async ( route ) => {
				const response = await route.fetch();
				const html = await response.text();
				const style = /(<style\b[^>]*\bid=["']courtneyr-toc(?:-inline)?-css["'][^>]*>)[\s\S]*?(<\/style>)/i;
				assert.match( html, style, 'the live HTML has an inline TOC stylesheet' );
				await route.fulfill( { response, body: html.replace( style, ( _, opening, closing ) => opening + css + closing ) } );
			} );
		}
		const response = await page.goto( article, { waitUntil: 'domcontentloaded' } );
		assert.equal( response.status(), 200 );
		assert.equal( page.url(), article );
		await page.evaluate( () => document.fonts.ready );
		return await page.locator( '.single-post__content .cr-toc--blog' ).evaluate( ( toc, approvedCSS ) => {
			const rect = toc.getBoundingClientRect();
			const style = getComputedStyle( toc );
			const links = [ ...toc.querySelectorAll( 'a[href^="#"]' ) ];
			const targets = links.map( ( link ) => document.getElementById( decodeURIComponent( link.hash.slice( 1 ) ) ) );
			return {
				viewport: document.documentElement.clientWidth,
				left: rect.left,
				right: rect.right,
				position: style.position,
				links: links.length,
				distinctTargets: new Set( targets.filter( Boolean ) ).size,
				evidence: document.querySelectorAll( '.single-post__content .cr-evidence-label' ).length,
				approvedCSS: [ ...document.querySelectorAll( 'style[id*="courtneyr-toc"]' ) ].some( ( node ) => node.textContent.includes( approvedCSS ) ),
				minLinkLeft: Math.min( ...links.map( ( link ) => link.getBoundingClientRect().left ) ),
				maxLinkRight: Math.max( ...links.map( ( link ) => link.getBoundingClientRect().right ) ),
			};
		}, css );
	} finally {
		await context.close();
	}
}

try {
	if ( replay ) {
		const before = await inspect( 1536, false, false );
		console.log( 'Live before', before );
		assert.ok( before.left < 0 || before.minLinkLeft < 0, 'the current live rail reproduces the clipping at 1536px' );
	}
	for ( const dark of [ false, true ] ) {
		for ( const width of [ 1280, 1536, 1660, 1760 ] ) {
			const result = await inspect( width, replay, dark );
			console.log( width, dark ? 'dark' : 'light', result );
			assert.ok( result.evidence >= 1 && result.links >= 6, 'the article renders the evidence layout and its contents' );
			assert.equal( result.links, result.distinctTargets, 'each link resolves to a distinct target' );
			assert.ok( result.approvedCSS, 'the article applies the exact approved TOC stylesheet' );
			assert.ok( result.left >= 0 && result.right <= result.viewport, 'the contents fit in the viewport' );
			assert.ok( result.minLinkLeft >= 0 && result.maxLinkRight <= result.viewport, 'the links fit in the viewport' );
			assert.equal( result.position, width >= 1660 ? 'sticky' : 'relative' );
		}
	}
} finally {
	await browser.close();
}
