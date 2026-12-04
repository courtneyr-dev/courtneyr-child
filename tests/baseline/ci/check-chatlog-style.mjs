import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { LAUNCH_ARGS } from '../capture.mjs';

const [ base, label, hash, output ] = process.argv.slice( 2 );
const route = JSON.parse( fs.readFileSync( new URL( './routes.json', import.meta.url ), 'utf8' ) ).find( ( row ) => row.name === 'chatlog' );
const isChatlogStylesheet = ( url ) => new URL( url ).pathname.endsWith( '/chatlog/build/style-index.css' );
const expected = label === 'fixed' ? 1 : 2;
const browser = await chromium.launch( { args: [ ...LAUNCH_ARGS, '--disable-lcd-text' ] } );

try {
	for ( const width of [ 320, 1280 ] ) {
		for ( const scheme of [ 'light', 'dark' ] ) {
			const context = await browser.newContext( { viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce' } );
			await context.addInitScript( ( value ) => localStorage.setItem( 'courtneyr-theme', value ), scheme );
			const page = await context.newPage();
			const styles = [];
			page.on( 'response', ( response ) => {
				if ( isChatlogStylesheet( response.url() ) && response.ok() ) styles.push( response.url() );
			} );
			const response = await page.goto( base + route.path, { waitUntil: 'load' } );
			assert.equal( response?.status(), 200 );
			await page.evaluate( () => document.fonts.ready );

			const urls = ( await page.locator( 'link[rel="stylesheet"][href]' ).evaluateAll( ( links ) => links.map( ( link ) => link.href ) ) ).filter( isChatlogStylesheet );
			assert.equal( urls.length, expected, `${ label } ${ width } ${ scheme }: stylesheet links` );
			assert.equal( styles.length, expected, `${ label } ${ width } ${ scheme }: stylesheet responses` );
			assert.ok( urls.some( ( url ) => new URL( url ).searchParams.get( 'ver' ) === `1.0.0.${ hash }` ) );
			assert.deepEqual( [ ...styles ].sort(), [ ...urls ].sort() );

			for ( const display of route.transcript.displays ) {
				const root = page.locator( display );
				assert.equal( await root.count(), 1 );
				assert.equal( await root.locator( '.chatlog-message' ).count(), route.transcript.messages.length );
				for ( const message of route.transcript.messages ) {
					const text = root.getByText( message, { exact: true } );
					assert.equal( await text.count(), 1 );
					assert.ok( await text.isVisible(), message );
				}
			}
			const text = await page.locator( '.chatlog :is(.chatlog-body, .chatlog-meta, .chatlog-avatar)' ).evaluateAll(
				( nodes ) => nodes.map( ( node ) => {
					const rect = node.getBoundingClientRect();
					const css = getComputedStyle( node );
					return {
						text: node.textContent,
						box: [ rect.x, rect.y + scrollY, rect.width, rect.height ],
						font: css.font,
						color: css.color,
						background: css.backgroundColor,
					};
				} )
			);
			assert.ok( text.length >= 16, 'Both transcripts must supply measurable message text' );
			fs.writeFileSync( path.join( output, `${ label }-${ width }-${ scheme }.json` ), JSON.stringify( text ) );
			await page.screenshot( {
				path: path.join( output, `${ label }-${ width }-${ scheme }.png` ),
				fullPage: true,
				animations: 'disabled',
				caret: 'hide',
			} );
			console.log( `${ label } ${ width } ${ scheme }: ${ urls.length } links, ${ styles.length } responses, both transcripts present` );
			await context.close();
		}
	}
} finally {
	await browser.close();
}
