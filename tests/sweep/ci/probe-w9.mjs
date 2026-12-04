// Probe for the w9-dark sweep set: proves the seeded targets rendered, and that no description
// inside a white panel paints its own box. Runs against the branch and the control, after the sweep,
// while the Playground server is still up.
//
//   node tests/sweep/ci/probe-w9.mjs --base <url> --user <login> --pass-file <file> --out <json> --variant branch|no-admin-dark
//
// Fails (exit 1) when:
// - Post Format Repair doesn't show exactly its 5 description notes: 2 in the bulk form, 1 in
//   template actions, 1 under Detected mismatches and 1 under Template issues;
// - RSS Chat Routing's settings page doesn't show its Webmention switch preview list (2+ items);
// - RSS Chat Routing's preview doesn't show the seeded pagination;
// - the expanded menu item lacks four visible descriptions or visible keyboard focus on its fields;
// - any visible description inside that panel paints an opaque background that differs from the
//   panel's painted background (a dark box inside a white panel), which axe passes on contrast.
// An empty or missing seed fails the first three.
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { focusPaints } from '../sweep.mjs';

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
const variant = opt( 'variant' );
if ( ! [ 'branch', 'no-admin-dark' ].includes( variant ) ) {
	throw new Error( '--variant must be branch or no-admin-dark' );
}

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
	const visible = async ( locator, requireText = true ) => {
		const exposed = [];
		for ( const target of await locator.elementHandles() ) {
			const hasBox = await target.evaluate( ( el, text ) => {
				const { width, height } = el.getBoundingClientRect();
				return width > 1 && height > 1 && el.checkVisibility( {
					opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true,
				} ) && ( ! text || el.textContent.trim() !== '' );
			}, requireText );
			if ( ! hasBox ) {
				continue;
			}
			await target.scrollIntoViewIfNeeded();
			const hit = await target.evaluate( ( el ) => {
				for ( const rect of el.getClientRects() ) {
					const left = Math.max( 0, rect.left );
					const right = Math.min( innerWidth, rect.right );
					const top = Math.max( 0, rect.top );
					const bottom = Math.min( innerHeight, rect.bottom );
					if ( left >= right || top >= bottom ) {
						continue;
					}
					for ( const x of [ 0.15, 0.5, 0.85 ] ) {
						for ( const y of [ 0.15, 0.5, 0.85 ] ) {
							if ( el.contains( document.elementFromPoint( left + ( right - left ) * x, top + ( bottom - top ) * y ) ) ) {
								return true;
							}
						}
					}
				}
				return false;
			} );
			if ( hit ) {
				exposed.push( target );
			}
		}
		return exposed;
	};
	const visibleCount = async ( locator, requireText ) => ( await visible( locator, requireText ) ).length;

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
	const dark = await page.evaluate( () => (
		document.documentElement.dataset.crAdminScheme === 'dark' &&
		document.body.classList.contains( 'cr-admin-dark' ) &&
		[ ...document.styleSheets ].some( ( sheet ) => /\/admin-dark\.css(?:\?|$)/.test( sheet.href ?? '' ) )
	) );
	record( 'nav-menus admin scheme', dark === ( variant === 'branch' ), `dark stylesheet and scheme ${ dark ? 'present' : 'absent' }` );
	const toggle = page.locator( '#menu-to-edit .menu-item .item-edit' ).first();
	const hasItem = ( await toggle.count() ) === 1;
	record( 'nav-menus saved item', hasItem, hasItem ? 'found' : 'no saved menu item on the screen' );
	if ( hasItem ) {
		await toggle.press( 'Enter' );
		const settings = page.locator( '#menu-to-edit .menu-item-settings' ).first();
		await settings.waitFor( { state: 'visible', timeout: 15000 } );
		// Core's jQuery slideDown exposes the panel before its first field clears the clip.
		await page.waitForFunction(
			( panel ) => window.jQuery && ! window.jQuery( panel ).is( ':animated' ),
			await settings.elementHandle(),
			{ timeout: 15000 }
		);
		if ( dark ) {
			await settings.locator( 'input.edit-menu-item-url' ).evaluate( ( el ) => {
				const style = getComputedStyle( el );
				for ( const property of [ 'border-color', 'background-color', 'color' ] ) {
					el.style.setProperty( property, style.getPropertyValue( property ), 'important' );
				}
				for ( const property of [ 'box-shadow', 'outline', 'transition' ] ) {
					el.style.setProperty( property, 'none', 'important' );
				}
				el.style.setProperty( 'caret-color', 'transparent', 'important' );
			} );
		}
		const fields = [ 'url', 'title', 'parent', 'order' ];
		await toggle.focus();
		for ( let step = 0; fields.length && step < 24; step++ ) {
			await page.keyboard.press( 'Tab' );
			const field = fields[ 0 ];
			const focused = settings.locator( `.edit-menu-item-${ field }:focus-visible` );
			if ( ! await focused.count() ) {
				continue;
			}
			const exposed = await visibleCount( focused, false );
			const rect = await focused.evaluate( ( el ) => el.getBoundingClientRect().toJSON() );
			const outline = dark ? await focused.evaluate( ( el ) => {
				const style = getComputedStyle( el );
				const canvas = document.createElement( 'canvas' );
				canvas.width = canvas.height = 1;
				const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
				ctx.fillStyle = '#fff';
				ctx.fillRect( 0, 0, 1, 1 );
				ctx.fillStyle = style.outlineColor;
				ctx.fillRect( 0, 0, 1, 1 );
				const pixel = ctx.getImageData( 0, 0, 1, 1 ).data;
				const linear = ( value ) => value <= 0.04045 ? value / 12.92 : ( ( value + 0.055 ) / 1.055 ) ** 2.4;
				const inset = parseFloat( style.outlineOffset ) < 0;
				const luminance = 0.2126 * linear( pixel[ 0 ] / 255 ) + 0.7152 * linear( pixel[ 1 ] / 255 ) + 0.0722 * linear( pixel[ 2 ] / 255 );
				const contrast = 1.05 / ( luminance + 0.05 );
				const width = parseFloat( style.outlineWidth );
				return {
					ok: width >= 2 && style.outlineStyle === 'solid' && ! inset && contrast >= 3,
					detail: `${ width }px ${ style.outlineStyle } outline, ${ contrast.toFixed( 2 ) }:1 on white, offset ${ style.outlineOffset }`,
				};
			} ) : null;
			const paints = exposed === 1 && await focusPaints( page, rect, rect );
			record( `nav-menus ${ field } keyboard focus`, paints === true && ( outline?.ok ?? true ),
				`${ exposed ? 'focused and checked for a paint change' : 'focused field is obscured' }${ outline ? `; ${ outline.detail }` : '' }` );
			fields.shift();
		}
		record( 'nav-menus Tab order reaches all four fields', fields.length === 0, fields.join( ', ' ) || 'URL, label, parent and order reached' );
		const descriptions = settings.locator( 'p.description' );
		const visibleDescriptions = await visible( descriptions );
		record( 'nav-menus visible descriptions in the item panel', visibleDescriptions.length === 4, `${ visibleDescriptions.length } visible, expected 4` );

		const { rows, panelFill } = await settings.evaluate( ( panel, descriptions ) => {
			const canvas = document.createElement( 'canvas' );
			canvas.width = canvas.height = 1;
			const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
			const pixel = ( color ) => {
				ctx.clearRect( 0, 0, 1, 1 );
				ctx.fillStyle = color;
				ctx.fillRect( 0, 0, 1, 1 );
				const [ r, g, b, alpha ] = ctx.getImageData( 0, 0, 1, 1 ).data;
				return { rgb: [ r, g, b ], alpha };
			};
			// The panel's painted fill: the nearest ancestor-or-self with an opaque background.
			const painted = ( el ) => {
				for ( let n = el; n; n = n.parentElement ) {
					const c = pixel( getComputedStyle( n ).backgroundColor );
					if ( c.alpha === 255 ) {
						return c.rgb;
					}
				}
				return null;
			};
			const panelFill = painted( panel );
			const rows = descriptions.map( ( d ) => {
				const style = getComputedStyle( d );
				const own = pixel( style.backgroundColor );
				const ink = pixel( style.color );
				const luminance = ink.rgb.reduce( ( sum, value, i ) => {
					// Composite partially transparent ink over the white panel.
					const channel = 1 - ( 1 - value / 255 ) * ink.alpha / 255;
					const linear = channel <= 0.04045 ? channel / 12.92 : ( ( channel + 0.055 ) / 1.055 ) ** 2.4;
					return sum + linear * [ 0.2126, 0.7152, 0.0722 ][ i ];
				}, 0 );
				return {
					cls: d.className,
					own: own.rgb.join( ',' ),
					differs: own.alpha > 0 && own.rgb.join( ',' ) !== panelFill?.join( ',' ),
					contrast: 1.05 / ( luminance + 0.05 ),
				};
			} );
			return { rows, panelFill: panelFill?.join( ',' ) };
		}, visibleDescriptions );
		record( 'nav-menus item panel fill', panelFill === '255,255,255', `rgb(${ panelFill }), expected white` );
		for ( const r of rows ) {
			record( `nav-menus description fill (${ r.cls })`, ! r.differs, r.differs ? `paints rgb(${ r.own }) inside a panel painted rgb(${ panelFill })` : 'no contrasting fill' );
			record( `nav-menus description ink (${ r.cls })`, r.contrast >= 4.5, `${ r.contrast.toFixed( 2 ) }:1 on white, expected 4.5:1 or higher` );
		}
		const tested = visibleDescriptions[ 0 ];
		if ( tested ) {
			await tested.scrollIntoViewIfNeeded();
			await tested.evaluate( ( el ) => {
				const { left, top, width, height } = el.getBoundingClientRect();
				const cover = document.createElement( 'div' );
				cover.id = 'w9-visibility-control';
				cover.style.cssText = `position: fixed; z-index: 2147483647; background: #000; left: ${ left }px; top: ${ top }px; width: ${ width }px; height: ${ height }px;`;
				document.body.append( cover );
			} );
			const covered = await visibleCount( descriptions );
			record( 'nav-menus full-occlusion control', covered === 3, `${ covered } visible with one description covered, expected 3` );
			await page.locator( '#w9-visibility-control' ).evaluate( ( el ) => el.remove() );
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
