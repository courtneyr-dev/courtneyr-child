// Capture-step check that the booted site really renders Social Webmention Importer output, so a
// social-replies capture can't pass as a page without it. Reads the comment IDs the seed wrote
// (boot.mjs copies them to <work>/swi-comments.json) and checks the served page by comment ID:
// the LinkedIn and X imports carry swi-provider-<provider> and one visible .swi-source-label, the
// plain comment neither. With --pin <px>, the theme must also hold the label at that size when a
// later single-class `.swi-source-label` rule (what a plugin ships) asks for 40px.
//
//   node tests/baseline/ci/check-swi.mjs --base http://127.0.0.1:9400 --ids <work>/swi-comments.json [--pin 14px]
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const args = process.argv.slice( 2 );
const arg = ( n ) => {
	const i = args.indexOf( `--${ n }` );
	return i < 0 ? undefined : args[ i + 1 ];
};
const base = arg( 'base' );
const idsFile = arg( 'ids' );
const pin = arg( 'pin' );
if ( ! base || ! idsFile ) {
	throw new Error( '--base and --ids are required' );
}
const ids = JSON.parse( fs.readFileSync( idsFile, 'utf8' ) );
for ( const key of [ 'linkedin', 'x', 'plain' ] ) {
	if ( ! Number.isInteger( ids[ key ] ) || ids[ key ] < 1 ) {
		throw new Error( `${ idsFile } has no ${ key } comment ID` );
	}
}
const PATH = '/w0-social-replies/';
const fails = [];
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	const response = await page.goto( base + PATH );
	if ( ! response || response.status() !== 200 || new URL( page.url() ).pathname !== PATH ) {
		fails.push( `${ PATH } answered ${ response?.status() } at ${ page.url() }` );
	} else {
		const found = await page.evaluate( ( wanted ) => Object.fromEntries( Object.entries( wanted ).map( ( [ key, id ] ) => {
			const li = document.querySelectorAll( `li#comment-${ id }` );
			if ( li.length !== 1 ) {
				return [ key, { count: li.length } ];
			}
			const labels = [ ...li[ 0 ].querySelectorAll( 'p.swi-source-label' ) ];
			return [ key, {
				count: 1,
				providers: [ ...li[ 0 ].classList ].filter( ( c ) => c.startsWith( 'swi-provider-' ) ),
				labels: labels.length,
				visible: labels.filter( ( l ) => {
					const r = l.getBoundingClientRect();
					return r.width > 0 && r.height > 0 && getComputedStyle( l ).visibility === 'visible';
				} ).length,
				size: labels[ 0 ] ? getComputedStyle( labels[ 0 ] ).fontSize : null,
			} ];
		} ) ), ids );
		for ( const [ key, got ] of Object.entries( found ) ) {
			const want = key === 'plain' ? { providers: [], labels: 0, visible: 0 } : { providers: [ `swi-provider-${ key }` ], labels: 1, visible: 1 };
			if ( got.count !== 1 ) {
				fails.push( `comment ${ ids[ key ] } (${ key }) found ${ got.count } times` );
				continue;
			}
			for ( const field of Object.keys( want ) ) {
				if ( JSON.stringify( got[ field ] ) !== JSON.stringify( want[ field ] ) ) {
					fails.push( `comment ${ ids[ key ] } (${ key }) ${ field } ${ JSON.stringify( got[ field ] ) }, expected ${ JSON.stringify( want[ field ] ) }` );
				}
			}
			if ( pin && key !== 'plain' && got.size !== pin ) {
				fails.push( `comment ${ ids[ key ] } (${ key }) label is ${ got.size }, expected ${ pin }` );
			}
		}
		if ( pin ) {
			const pinned = await page.evaluate( ( wanted ) => {
				const style = document.createElement( 'style' );
				style.textContent = '.swi-source-label{font-size:40px}';
				document.body.append( style );
				return [ 'linkedin', 'x' ].map( ( key ) => getComputedStyle( document.querySelector( `li#comment-${ wanted[ key ] } p.swi-source-label` ) ).fontSize );
			}, ids );
			pinned.forEach( ( size, i ) => size !== pin && fails.push( `with a plugin rule asking 40px, the ${ [ 'linkedin', 'x' ][ i ] } label is ${ size }, expected the theme's ${ pin }` ) );
		}
	}
} finally {
	await browser.close();
}
if ( fails.length ) {
	console.error( fails.map( ( f ) => `FAIL ${ f }` ).join( '\n' ) );
	process.exit( 1 );
}
console.log( `SWI render check passed for comments ${ JSON.stringify( ids ) }${ pin ? `, label pinned at ${ pin }` : '' }` );
