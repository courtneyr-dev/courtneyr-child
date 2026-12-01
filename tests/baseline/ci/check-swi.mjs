// Capture-step check that the booted site really renders Social Webmention Importer output, so a
// SWI capture can't pass as a page without it. Reads the comment IDs the seed wrote (boot.mjs
// copies them to <work>/swi-comments.json) and checks each served page by comment ID:
// - w0-social-replies: the LinkedIn and X imports carry swi-provider-<provider> and one visible
//   .swi-source-label, the plain comment neither;
// - w0-social-x-only: the X import carries swi-provider-x and one visible label.
// Visible means checkVisibility (visibility and opacity) passes and the label's own opacity times
// every ancestor's is 1. With --pin <px>, every label must be that size, and stay that size when
// a later single-class `.swi-source-label` rule (what a plugin ships) asks for 40px. Any missing
// page, comment or label is a failure, never a throw.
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
const PAGES = [
	{ path: '/w0-social-replies/', group: 'mixed', want: { linkedin: true, x: true, plain: false } },
	{ path: '/w0-social-x-only/', group: 'xonly', want: { x: true } },
];
const fails = [];
const all = [];
for ( const { group, want } of PAGES ) {
	for ( const key of Object.keys( want ) ) {
		const id = ids?.[ group ]?.[ key ];
		if ( ! Number.isInteger( id ) || id < 1 ) {
			fails.push( `${ idsFile } has no ${ group }.${ key } comment ID` );
		}
		all.push( id );
	}
}
if ( new Set( all ).size !== all.length ) {
	fails.push( `seeded comment IDs are not distinct: ${ JSON.stringify( ids ) }` );
}

const browser = fails.length ? null : await chromium.launch();
try {
	for ( const { path, group, want } of browser ? PAGES : [] ) {
		const page = await browser.newPage();
		const response = await page.goto( base + path );
		if ( ! response || response.status() !== 200 || new URL( page.url() ).pathname !== path ) {
			fails.push( `${ path } answered ${ response?.status() } at ${ page.url() }` );
			continue;
		}
		const found = await page.evaluate( ( wanted ) => Object.fromEntries( Object.entries( wanted ).map( ( [ key, id ] ) => {
			const li = document.querySelectorAll( `li#comment-${ id }` );
			if ( li.length !== 1 ) {
				return [ key, { count: li.length } ];
			}
			const labels = [ ...li[ 0 ].querySelectorAll( 'p.swi-source-label' ) ];
			const shown = ( l ) => {
				if ( ! l.checkVisibility( { visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true } ) ) {
					return false;
				}
				let opacity = 1;
				for ( let n = l; n; n = n.parentElement ) {
					opacity *= parseFloat( getComputedStyle( n ).opacity );
				}
				const r = l.getBoundingClientRect();
				return opacity === 1 && r.width > 0 && r.height > 0;
			};
			return [ key, {
				count: 1,
				providers: [ ...li[ 0 ].classList ].filter( ( c ) => c.startsWith( 'swi-provider-' ) ),
				labels: labels.length,
				visible: labels.filter( shown ).length,
				size: labels[ 0 ] ? getComputedStyle( labels[ 0 ] ).fontSize : null,
			} ];
		} ) ), ids[ group ] );
		for ( const [ key, got ] of Object.entries( found ) ) {
			const name = `${ path } comment ${ ids[ group ][ key ] } (${ key })`;
			const expect = want[ key ] ? { providers: [ `swi-provider-${ key }` ], labels: 1, visible: 1 } : { providers: [], labels: 0, visible: 0 };
			if ( got.count !== 1 ) {
				fails.push( `${ name } found ${ got.count } times` );
				continue;
			}
			for ( const field of Object.keys( expect ) ) {
				if ( JSON.stringify( got[ field ] ) !== JSON.stringify( expect[ field ] ) ) {
					fails.push( `${ name } ${ field } ${ JSON.stringify( got[ field ] ) }, expected ${ JSON.stringify( expect[ field ] ) }` );
				}
			}
			if ( pin && want[ key ] && got.size !== pin ) {
				fails.push( `${ name } label is ${ got.size }, expected ${ pin }` );
			}
		}
		if ( pin ) {
			const labelled = Object.keys( want ).filter( ( k ) => want[ k ] );
			const pinned = await page.evaluate( ( [ wanted, keys ] ) => {
				const style = document.createElement( 'style' );
				style.textContent = '.swi-source-label{font-size:40px}';
				document.body.append( style );
				return keys.map( ( key ) => {
					const label = document.querySelector( `li#comment-${ wanted[ key ] } p.swi-source-label` );
					return label ? getComputedStyle( label ).fontSize : null;
				} );
			}, [ ids[ group ], labelled ] );
			pinned.forEach( ( size, i ) => size !== pin && fails.push( `${ path } with a plugin rule asking 40px, the ${ labelled[ i ] } label is ${ size ?? 'missing' }, expected the theme's ${ pin }` ) );
		}
		await page.close();
	}
} finally {
	await browser?.close();
}
if ( fails.length ) {
	console.error( fails.map( ( f ) => `FAIL ${ f }` ).join( '\n' ) );
	process.exit( 1 );
}
console.log( `SWI render check passed for comments ${ JSON.stringify( ids ) }${ pin ? `, labels pinned at ${ pin }` : '' }` );
