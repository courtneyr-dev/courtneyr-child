// Measures a focus ring against what is painted behind it, for findings the sweep reports as
// "nothing changes on focus" or a low focus-indicator ratio. For each target: Tab (real key
// presses, so :focus-visible holds) until the element has focus, then read its outline, and at the
// middle of each side, half the outline's width beyond its offset, the pixel focused, the pixel
// blurred (the painted background) and the element on top there. Runs with the pointer parked
// off the page, as the sweep parks it, and over the content.
//
//   CR_BASE_URL=... CR_SWEEP_USER=... CR_SWEEP_PASS=... node tests/sweep/ci/focusprobe.mjs <targets.json> <out.json>
//
// targets.json: [ { "screen": "<path>", "selector": "<css>", "mode": "dark" } ]. Exit 1 when a
// target never takes focus, so a probe that measured nothing can't read as a pass.
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const [ targetsFile, outFile ] = process.argv.slice( 2 );
const targets = JSON.parse( fs.readFileSync( targetsFile, 'utf8' ) );
const BASE = process.env.CR_BASE_URL;
const lum = ( [ r, g, b ] ) => {
	const c = ( v ) => {
		v /= 255;
		return v <= 0.04045 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4;
	};
	return ( 0.2126 * c( r ) ) + ( 0.7152 * c( g ) ) + ( 0.0722 * c( b ) );
};
const ratio = ( a, b ) => {
	const [ x, y ] = [ lum( a ), lum( b ) ].sort( ( p, q ) => q - p );
	return Math.round( ( ( x + 0.05 ) / ( y + 0.05 ) ) * 100 ) / 100;
};
const hex = ( c ) => '#' + c.slice( 0, 3 ).map( ( v ) => v.toString( 16 ).padStart( 2, '0' ) ).join( '' );
const parseColor = ( s ) => ( s.match( /[\d.]+/g ) || [] ).slice( 0, 3 ).map( Number );

const browser = await chromium.launch();
const login = await browser.newContext();
const lp = await login.newPage();
await lp.goto( `${ BASE }/wp-login.php` );
await lp.fill( '#user_login', process.env.CR_SWEEP_USER );
await lp.fill( '#user_pass', process.env.CR_SWEEP_PASS );
await Promise.all( [ lp.waitForNavigation(), lp.click( '#wp-submit' ) ] );
const state = await login.storageState();
await login.close();
const decoder = await ( await browser.newContext() ).newPage();
// Decodes the focused and blurred screenshots in a page canvas: the pixels at pts in each, and
// how many pixels differ inside clip.
const compare = ( on, off, pts, clip ) => decoder.evaluate( async ( [ a, b, p, k ] ) => {
	const read = async ( b64 ) => {
		const img = new Image();
		img.src = `data:image/png;base64,${ b64 }`;
		await img.decode();
		const c = document.createElement( 'canvas' );
		c.width = img.width;
		c.height = img.height;
		const g = c.getContext( '2d' );
		g.drawImage( img, 0, 0 );
		return { w: c.width, h: c.height, d: g.getImageData( 0, 0, c.width, c.height ).data };
	};
	const [ A, B ] = [ await read( a ), await read( b ) ];
	const at = ( I ) => p.map( ( [ x, y ] ) => ( x < 0 || y < 0 || x >= I.w || y >= I.h ? null : Array.from( I.d.slice( ( ( y * I.w ) + x ) * 4, ( ( y * I.w ) + x ) * 4 + 3 ) ) ) );
	let changed = 0;
	for ( let y = Math.max( 0, k.y0 ); y < Math.min( A.h, k.y1 ); y++ ) {
		for ( let x = Math.max( 0, k.x0 ); x < Math.min( A.w, k.x1 ); x++ ) {
			const i = ( ( y * A.w ) + x ) * 4;
			if ( A.d[ i ] !== B.d[ i ] || A.d[ i + 1 ] !== B.d[ i + 1 ] || A.d[ i + 2 ] !== B.d[ i + 2 ] ) {
				changed++;
			}
		}
	}
	return { on: at( A ), off: at( B ), changed };
}, [ on.toString( 'base64' ), off.toString( 'base64' ), pts, clip ] );

const out = [];
let missed = 0;
for ( const t of targets ) {
	for ( const park of [ 'off', 'content' ] ) {
		const ctx = await browser.newContext( { viewport: { width: 1280, height: 900 }, colorScheme: t.mode === 'light' ? 'light' : 'dark', reducedMotion: 'reduce', storageState: state } );
		await ctx.addInitScript( ( m ) => localStorage.setItem( 'courtneyr-theme', m ), t.mode === 'light' ? 'light' : 'dark' );
		const page = await ctx.newPage();
		await page.goto( BASE + t.screen, { waitUntil: 'load' } );
		await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
		await page.waitForTimeout( 400 );
		await page.mouse.move( park === 'off' ? -1 : 1279, park === 'off' ? -1 : 450 );
		await page.waitForTimeout( 400 );
		let hit = false;
		for ( let i = 0; i < 600 && ! hit; i++ ) {
			await page.keyboard.press( 'Tab' );
			hit = await page.evaluate( ( s ) => document.activeElement?.matches( s ) || false, t.selector );
		}
		const row = { ...t, park, focused: hit };
		if ( ! hit ) {
			missed++;
			out.push( row );
			await ctx.close();
			continue;
		}
		const info = await page.evaluate( () => {
			const e = document.activeElement;
			const cs = getComputedStyle( e );
			const r = e.getBoundingClientRect();
			const path = ( n ) => n ? `${ n.tagName.toLowerCase() }${ n.id ? '#' + n.id : '' }${ n.classList.length ? '.' + [ ...n.classList ].slice( 0, 3 ).join( '.' ) : '' }` : null;
			return {
				rect: { x: r.x, y: r.y, w: r.width, h: r.height },
				focusVisible: e.matches( ':focus-visible' ),
				hovered: e.matches( ':hover' ) || !! e.closest( ':hover' ),
				hoveredAncestor: path( [ ...document.querySelectorAll( ':hover' ) ].pop() ),
				outline: [ cs.outlineStyle, cs.outlineColor, cs.outlineWidth, cs.outlineOffset ],
				boxShadow: cs.boxShadow,
				background: cs.backgroundColor,
				color: cs.color,
				scheme: document.documentElement.dataset.crAdminScheme || null,
				scrollY: window.scrollY,
				menuPosition: document.getElementById( 'adminmenuwrap' ) ? getComputedStyle( document.getElementById( 'adminmenuwrap' ) ).position : null,
				menuTop: document.getElementById( 'adminmenuwrap' )?.getBoundingClientRect().top ?? null,
				darkBody: document.body.classList.contains( 'cr-admin-dark' ),
			};
		} );
		const w = parseFloat( info.outline[ 2 ] ) || 0;
		const off = parseFloat( info.outline[ 3 ] ) || 0;
		const d = off + ( w / 2 );
		const { x, y, w: bw, h: bh } = info.rect;
		const sides = { top: [ x + ( bw / 2 ), y - d ], right: [ x + bw + d, y + ( bh / 2 ) ], bottom: [ x + ( bw / 2 ), y + bh + d ], left: [ x - d, y + ( bh / 2 ) ] };
		const pts = Object.values( sides ).map( ( [ px, py ] ) => [ Math.floor( px ), Math.floor( py ) ] );
		const tops = await page.evaluate( ( p ) => p.map( ( [ px, py ] ) => {
			const n = document.elementFromPoint( px, py );
			return n ? `${ n.tagName.toLowerCase() }${ n.id ? '#' + n.id : '' }${ n.classList.length ? '.' + [ ...n.classList ].slice( 0, 2 ).join( '.' ) : '' }` : null;
		} ), pts );
		// Where the element is when the screenshot is taken: core's sticky-menu script repositions
		// #adminmenuwrap on scroll, after the focus scrolled the page.
		row.rectAtShot = await page.evaluate( () => {
			const r = document.activeElement.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height, scrollY: window.scrollY };
		} );
		const shotOn = await page.screenshot( { animations: 'disabled', caret: 'hide' } );
		await page.evaluate( () => {
			window.__probe = document.activeElement;
			document.activeElement.blur();
		} );
		await page.waitForTimeout( 150 );
		const shotOff = await page.screenshot( { animations: 'disabled', caret: 'hide' } );
		const cmp = await compare( shotOn, shotOff, pts, { x0: Math.floor( x - 12 ), y0: Math.floor( y - 12 ), x1: Math.ceil( x + bw + 12 ), y1: Math.ceil( y + bh + 12 ) } );
		const on = { at: cmp.on };
		const offPx = { at: cmp.off };
		const changed = cmp.changed;
		const declared = parseColor( info.outline[ 1 ] );
		row.info = info;
		row.changedPixels = changed;
		row.ring = Object.keys( sides ).map( ( side, i ) => ( {
			side,
			at: pts[ i ],
			onTop: tops[ i ],
			focusedPixel: on.at[ i ] && hex( on.at[ i ] ),
			paintedBehind: offPx.at[ i ] && hex( offPx.at[ i ] ),
			ringVsBehind: on.at[ i ] && offPx.at[ i ] ? ratio( on.at[ i ], offPx.at[ i ] ) : null,
			declaredVsBehind: declared.length === 3 && offPx.at[ i ] ? ratio( declared, offPx.at[ i ] ) : null,
		} ) );
		out.push( row );
		await ctx.close();
	}
}
fs.writeFileSync( outFile, JSON.stringify( out, null, '\t' ) );
for ( const r of out ) {
	console.log( `${ r.screen } ${ r.selector } pointer@${ r.park }: ${ r.focused ? `rect ${ JSON.stringify( r.info.rect ) } then ${ JSON.stringify( r.rectAtShot ) }, menu ${ r.info.menuPosition } top ${ r.info.menuTop }, changed ${ r.changedPixels } px, outline ${ r.info.outline.join( ' ' ) }, bg ${ r.info.background }, hovered ${ r.info.hovered }; ring ${ r.ring.map( ( s ) => `${ s.side } ${ s.focusedPixel } on ${ s.paintedBehind } (${ s.ringVsBehind }:1, declared ${ s.declaredVsBehind }:1, top ${ s.onTop })` ).join( '; ' ) }` : 'NEVER FOCUSED' }` );
}
await browser.close();
process.exit( missed ? 1 : 0 );
