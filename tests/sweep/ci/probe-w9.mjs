// Probe for the w9-dark sweep set: proves the seeded targets rendered, and that no description
// inside a white panel paints its own box. Runs against the branch and the control, after the sweep,
// while the Playground server is still up.
//
//   node tests/sweep/ci/probe-w9.mjs --base <url> --user <login> --pass-file <file> --out <json>
//
// Fails (exit 1) when:
// - Post Format Repair doesn't show exactly its 5 description notes: 2 in the bulk form, 1 in
//   template actions, 1 under Detected mismatches and 1 under Template issues;
// - RSS Chat Routing's settings page doesn't show its Webmention switch preview list (2+ items);
// - RSS Chat Routing's preview doesn't show the seeded pagination;
// - nav-menus.php doesn't open a saved item's settings panel with the URL, label, parent and order;
// - any visible description inside that panel paints an opaque background that differs from the
//   panel's painted background (a dark box inside a white panel), which axe passes on contrast.
// An empty or missing seed fails the first three.
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const args = process.argv.slice( 2 );
const opt = ( n ) => {
	const i = args.indexOf( `--${ n }` );
	if ( i < 0 || ! args[ i + 1 ] ) {
		throw new Error( `--${ n } is required` );
	}
	return args[ i + 1 ];
};
const base = opt( 'base' ).replace( /\/$/, '' );
const user = opt( 'user' );
const pass = fs.readFileSync( opt( 'pass-file' ), 'utf8' ).trim();
const out = opt( 'out' );

const failures = [];
const checks = [];
const record = ( name, ok, detail ) => {
	checks.push( { name, ok, detail } );
	if ( ! ok ) {
		failures.push( `${ name }: ${ detail }` );
	}
};

const browser = await chromium.launch();
try {
	const context = await browser.newContext( { colorScheme: 'dark', viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' } );
	// Dark mode as the sweep sets it. The control build unhooks the theme's admin dark mode, so there
	// this only checks rendering.
	await context.addInitScript( () => {
		try {
			localStorage.setItem( 'courtneyr-theme', 'dark' );
		} catch {}
	} );
	const page = await context.newPage();
	await page.goto( `${ base }/wp-login.php`, { waitUntil: 'load' } );
	await page.fill( '#user_login', user );
	await page.fill( '#user_pass', pass );
	await Promise.all( [ page.waitForNavigation( { timeout: 60000 } ), page.click( '#wp-submit' ) ] );
	if ( ! /wp-admin/.test( page.url() ) ) {
		throw new Error( 'login failed' );
	}

	const open = async ( path ) => {
		const res = await page.goto( `${ base }/wp-admin/${ path }`, { waitUntil: 'load', timeout: 90000 } );
		return res ? res.status() : 0;
	};
	const visibleCount = ( locator, requireText = true ) => locator.evaluateAll( ( els, text ) => els.filter( ( el ) => {
		const { width, height } = el.getBoundingClientRect();
		return width > 1 && height > 1 && el.checkVisibility( {
			opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true,
		} ) && ( ! text || el.textContent.trim() !== '' );
	} ).length, requireText );

	// Post Format Repair notes.
	record( 'pfbt-repair-tool loads', ( await open( 'tools.php?page=pfbt-repair-tool' ) ) === 200, 'HTTP status' );
	for ( const [ sel, want ] of [
		[ '#pfbt-bulk-repair-form > p.description', 2 ],
		[ '.pfbt-template-actions > p.description', 1 ],
		[ '.pfbt-mismatches > p.description', 1 ],
		[ '.pfbt-template-issues > p.description', 1 ],
	] ) {
		const n = await visibleCount( page.locator( sel ) );
		record( `pfbt ${ sel }`, n === want, `${ n } visible, expected ${ want }` );
	}

	// RSS Chat Routing settings list.
	record( 'rss-chat-routing loads', ( await open( 'options-general.php?page=rss-chat-routing' ) ) === 200, 'HTTP status' );
	const items = await visibleCount( page.locator( '.wrap form > ul.ul-disc > li' ) );
	record( 'rss .wrap form > ul.ul-disc > li', items >= 2, `${ items } visible, expected 2 or more` );

	record( 'rss-chat-routing-preview loads', ( await open( 'edit.php?page=rss-chat-routing-preview' ) ) === 200, 'HTTP status' );
	for ( const [ sel, want ] of [ [ '.pagination-links .current', 1 ], [ '.pagination-links .dots', 1 ], [ '.pagination-links a', 4 ] ] ) {
		const count = await visibleCount( page.locator( sel ) );
		record( `rss preview ${ sel }`, count === want, `${ count } visible, expected ${ want }` );
	}

	// nav-menus.php: open the saved item and compare each description's fill with its panel's.
	record( 'nav-menus loads', ( await open( 'nav-menus.php' ) ) === 200, 'HTTP status' );
	const toggle = page.locator( '#menu-to-edit .menu-item .item-edit' ).first();
	const hasItem = ( await toggle.count() ) === 1;
	record( 'nav-menus saved item', hasItem, hasItem ? 'found' : 'no saved menu item on the screen' );
	if ( hasItem ) {
		await toggle.click();
		const settings = page.locator( '#menu-to-edit .menu-item-settings' ).first();
		await settings.waitFor( { state: 'visible', timeout: 15000 } );
		for ( const field of [ 'url', 'title', 'parent', 'order' ] ) {
			const count = await visibleCount( settings.locator( `.edit-menu-item-${ field }` ), false );
			record( `nav-menus ${ field } field`, count === 1, `${ count } visible, expected 1` );
		}
		const { rows, panelFill } = await settings.evaluate( ( panel ) => {
			const canvas = document.createElement( 'canvas' );
			canvas.width = canvas.height = 1;
			const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
			const pixel = ( el ) => {
				ctx.clearRect( 0, 0, 1, 1 );
				ctx.fillStyle = getComputedStyle( el ).backgroundColor;
				ctx.fillRect( 0, 0, 1, 1 );
				const [ r, g, b, alpha ] = ctx.getImageData( 0, 0, 1, 1 ).data;
				return { rgb: [ r, g, b ].join( ',' ), alpha };
			};
			// The panel's painted fill: the nearest ancestor-or-self with an opaque background.
			const painted = ( el ) => {
				for ( let n = el; n; n = n.parentElement ) {
					const c = pixel( n );
					if ( c.alpha === 255 ) {
						return c.rgb;
					}
				}
				return null;
			};
			const panelFill = painted( panel );
			const rows = [ ...panel.querySelectorAll( 'p.description' ) ]
				.filter( ( d ) => d.checkVisibility( { opacityProperty: true, visibilityProperty: true } ) )
				.map( ( d ) => {
					const own = pixel( d );
					return {
						cls: d.className,
						own: own.rgb,
						differs: own.alpha > 0 && own.rgb !== panelFill,
					};
				} );
			return { rows, panelFill };
		} );
		record( 'nav-menus item panel fill', panelFill === '255,255,255', `rgb(${ panelFill }), expected white` );
		record( 'nav-menus visible descriptions in the item panel', rows.length > 0, `${ rows.length } visible` );
		for ( const r of rows ) {
			record( `nav-menus description fill (${ r.cls })`, ! r.differs, r.differs ? `paints rgb(${ r.own }) inside a panel painted rgb(${ panelFill })` : 'no contrasting fill' );
		}
	}
	await context.close();
} catch ( e ) {
	failures.push( `probe error: ${ e.message }` );
} finally {
	await browser.close();
}

fs.writeFileSync( out, JSON.stringify( { failures, checks }, null, '\t' ) );
for ( const c of checks ) {
	console.log( `${ c.ok ? 'PASS' : 'FAIL' } ${ c.name }: ${ c.detail }` );
}
if ( failures.length ) {
	console.log( `probe-w9: ${ failures.length } failure(s)` );
	process.exit( 1 );
}
console.log( 'probe-w9: all checks pass' );
