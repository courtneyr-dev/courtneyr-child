#!/usr/bin/env node
// Writes assets/css/cr-xfn-pairs.css: a text color for every palette background an author can save
// on an XFN directory, blogroll or badge without a text color, in light and dark.
//
// The backgrounds come from the running site, not from styles/dark.json: the dark toggle repaints
// some .has-<slug>-background-color classes in theme CSS (main-accent, base, secondary, tertiary
// and primary-accent become --cr-prussian-blue; main becomes ivory), so only the painted value is
// true. For each slug and scheme it picks the first of violet or ivory that reaches 4.5:1, or the
// better of black and white when neither does. tests/playwright/plugin-neutral-paint.spec.mjs
// measures every pair, so a new slug or a changed color fails until this runs again.
//
//   CR_BASE_URL=http://127.0.0.1:8894 node tools/xfn-background-pairs.mjs           write the sheet
//   CR_BASE_URL=http://127.0.0.1:8894 node tools/xfn-background-pairs.mjs --check   exit 1 if stale
//   CR_PAIRS_PATH names the single the probes render on (default /plugin-paint-fixture/, the spec's).
//   Not the home page: body.home repaints five background classes for its bands.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { BASE_URL, assertLocalTarget } from '../tests/routes.mjs';

assertLocalTarget();
const root = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..' );
const out = path.join( root, 'assets/css/cr-xfn-pairs.css' );
const slugs = JSON.parse( fs.readFileSync( path.join( root, 'theme.json' ), 'utf8' ) ).settings.color.palette.map( ( c ) => c.slug );
const page = BASE_URL + ( process.env.CR_PAIRS_PATH || '/plugin-paint-fixture/' );

// Text candidates, in order of preference. Hex mirrors tokens.css; the sheet writes the token.
const INKS = [ [ '--cr-russian-violet', [ 0x24, 0x1c, 0x4a ] ], [ '--cr-printer-ivory', [ 0xfb, 0xfa, 0xf5 ] ] ];
const FALLBACK = [ [ '--cr-black', [ 0, 0, 0 ] ], [ '--cr-white', [ 255, 255, 255 ] ] ];
const lum = ( c ) => {
	const [ r, g, b ] = c.map( ( v ) => v / 255 ).map( ( v ) => ( v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 ) );
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = ( a, b ) => {
	const [ hi, lo ] = [ lum( a ), lum( b ) ].sort( ( x, y ) => y - x );
	return ( hi + 0.05 ) / ( lo + 0.05 );
};
const pick = ( bg ) => {
	const ok = INKS.find( ( [ , c ] ) => ratio( c, bg ) >= 4.5 );
	return ok || FALLBACK.reduce( ( p, q ) => ( ratio( q[ 1 ], bg ) > ratio( p[ 1 ], bg ) ? q : p ) );
};

const browser = await chromium.launch();
const painted = {};
for ( const scheme of [ 'light', 'dark' ] ) {
	const context = await browser.newContext( { colorScheme: scheme } );
	await context.addInitScript( ( s ) => localStorage.setItem( 'courtneyr-theme', s ), scheme );
	const tab = await context.newPage();
	const response = await tab.goto( page, { waitUntil: 'networkidle' } );
	if ( 200 !== response?.status() ) {
		throw new Error( `${ page } answered ${ response?.status() }` );
	}
	painted[ scheme ] = await tab.evaluate( ( list ) => {
		const host = document.querySelector( 'main' ) || document.body;
		const canvas = document.createElement( 'canvas' ).getContext( '2d', { willReadFrequently: true } );
		return Object.fromEntries( list.map( ( slug ) => {
			const probe = document.createElement( 'div' );
			probe.className = `wp-block-xfn-blogroll has-background has-${ slug }-background-color`;
			host.append( probe );
			const cs = getComputedStyle( probe );
			const flat = 'none' === cs.backgroundImage;
			canvas.clearRect( 0, 0, 1, 1 );
			canvas.fillStyle = 'rgba(0, 0, 0, 0)';
			canvas.fillStyle = cs.backgroundColor;
			canvas.fillRect( 0, 0, 1, 1 );
			const [ r, g, b, a ] = canvas.getImageData( 0, 0, 1, 1 ).data;
			probe.remove();
			return [ slug, { rgb: [ r, g, b ], opaque: 255 === a && flat } ];
		} ) );
	}, slugs );
	await context.close();
}
await browser.close();

const BLOCKS = ':is(.wp-block-xfn-relationship-directory, .wp-block-xfn-blogroll, .wp-block-xfn-relationship-badge)';
const hex = ( c ) => '#' + c.map( ( v ) => v.toString( 16 ).padStart( 2, '0' ) ).join( '' );
const light = [];
const dark = [];
const table = [];
for ( const slug of slugs ) {
	const row = [ slug ];
	for ( const scheme of [ 'light', 'dark' ] ) {
		const { rgb, opaque } = painted[ scheme ][ slug ];
		if ( ! opaque ) {
			throw new Error( `has-${ slug }-background-color is not an opaque flat color in ${ scheme }` );
		}
		const [ token, ink ] = pick( rgb );
		row.push( { bg: hex( rgb ), token, ratio: ratio( ink, rgb ) } );
	}
	const selector = `${ BLOCKS }.has-${ slug }-background-color:not(.has-text-color)`;
	light.push( `:root ${ selector } {\n\tcolor: var(${ row[ 1 ].token });\n}` );
	if ( row[ 2 ].token !== row[ 1 ].token ) {
		dark.push( [ selector, row[ 2 ].token ] );
	}
	table.push( row );
}

const lines = table.map( ( [ s, l, d ] ) => ` *   ${ s.padEnd( 20 ) } light ${ l.bg } ${ l.token.padEnd( 19 ) } ${ l.ratio.toFixed( 2 ) }:1   dark ${ d.bg } ${ d.token.padEnd( 19 ) } ${ d.ratio.toFixed( 2 ) }:1` );
const css = `/**
 * Generated by tools/xfn-background-pairs.mjs. Do not edit; run it again after a palette change.
 *
 * Text for XFN directory, blogroll and badge blocks that save a palette background and no text
 * color. Links and secondary text inherit it (cr-xfn.css, cr-xfn-links.css). Painted backgrounds
 * and ratios at generation:
 *
${ lines.join( '\n' ) }
 */

${ light.join( '\n\n' ) }
${ dark.length ? `
@media (prefers-color-scheme: dark) {
${ dark.map( ( [ sel, token ] ) => `\n\t:root:not([data-theme="light"]) ${ sel } {\n\t\tcolor: var(${ token });\n\t}` ).join( '\n' ) }
}

${ dark.map( ( [ sel, token ] ) => `:root[data-theme="dark"] ${ sel } {\n\tcolor: var(${ token });\n}` ).join( '\n\n' ) }
` : '' }`;

if ( process.argv.includes( '--check' ) ) {
	const current = fs.existsSync( out ) ? fs.readFileSync( out, 'utf8' ) : '';
	if ( current !== css ) {
		console.error( `${ path.relative( root, out ) } is stale; run node tools/xfn-background-pairs.mjs` );
		process.exit( 1 );
	}
	console.log( `${ path.relative( root, out ) } matches the painted palette (${ slugs.length } slugs)` );
} else {
	fs.writeFileSync( out, css );
	console.log( `wrote ${ path.relative( root, out ) }: ${ slugs.length } slugs, ${ dark.length } with a dark-only pair` );
	console.log( lines.map( ( l ) => l.slice( 3 ) ).join( '\n' ) );
}
