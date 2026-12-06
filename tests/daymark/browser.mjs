// Browser checks for the Daymark Marks fixture, run by tests/daymark/run.sh on
// GitHub runners only (CR_DM_BROWSER=1). One run per presentation choice; the
// run.sh loop stores the choice first. For each width (375, 1280) and stored
// color preference (light, dark):
// - single Reply and mixed Mark: the receipt line is visible, has no axe
//   WCAG 2.2 AA violation, its links reach 4.5:1 against the painted
//   background, Tab reaches each link with a visible focus indicator, and the
//   page has no horizontal scroll;
// - Stream page: Tab reaches the Reply, Enter opens it, Back returns to the
//   Stream, with no page error on the way;
// - the Daymark app (as its owner): no theme stylesheet or script and none of
//   the theme's color preference applied.
// Whole-page axe results are saved; under the theme presentation, any rule and
// element that fails and did not fail under the Daymark presentation is a FAIL.
//
// Env: CR_DM_PRESENTATION (daymark|theme), CR_DM_FIXTURE_JSON, CR_DM_OUT_DIR,
// CR_DM_ADMIN_COOKIES (JSON {name: value}).
import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const require = createRequire( import.meta.url );
const axeSource = readFileSync( require.resolve( 'axe-core/axe.min.js' ), 'utf8' );
const presentation = process.env.CR_DM_PRESENTATION;
const fixtures = JSON.parse( readFileSync( process.env.CR_DM_FIXTURE_JSON, 'utf8' ) );
const out = process.env.CR_DM_OUT_DIR;
const adminCookies = JSON.parse( process.env.CR_DM_ADMIN_COOKIES || '{}' );
const shots = `${ out }/browser`;
mkdirSync( shots, { recursive: true } );

let passed = 0;
let failed = 0;
function check( ok, label, detail = '' ) {
	if ( ok ) {
		passed++;
		console.log( `ok - ${ label }` );
	} else {
		failed++;
		console.log( `FAIL - ${ label }${ detail === '' ? '' : ': ' + ( typeof detail === 'string' ? detail : JSON.stringify( detail ) ) }` );
	}
}

const AXE_TAGS = [ 'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa' ];
const receiptSelector = presentation === 'theme' ? '.cr-mark-copies' : '.daymark-syndication-links';
const receiptText = presentation === 'theme' ? 'Also posted on' : 'Also on';

async function axe( page, include ) {
	await page.addScriptTag( { content: axeSource } );
	return page.evaluate(
		async ( { include, tags } ) => {
			const result = await window.axe.run( include ? { include: [ include ] } : document, { runOnly: { type: 'tag', values: tags } } );
			return result.violations.map( ( v ) => ( { id: v.id, targets: v.nodes.map( ( n ) => n.target.join( ' ' ) ) } ) );
		},
		{ include, tags: AXE_TAGS }
	);
}

// Contrast of each link in the receipt line against the first opaque background behind it.
async function linkContrast( page ) {
	return page.evaluate( ( selector ) => {
		const parse = ( c ) => {
			const m = c.match( /rgba?\(([^)]+)\)/ );
			if ( ! m ) {
				return null;
			}
			const p = m[ 1 ].split( /[ ,/]+/ ).filter( Boolean ).map( Number );
			return { r: p[ 0 ], g: p[ 1 ], b: p[ 2 ], a: p.length > 3 ? p[ 3 ] : 1 };
		};
		const lum = ( { r, g, b } ) => {
			const f = ( v ) => {
				v /= 255;
				return v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4;
			};
			return 0.2126 * f( r ) + 0.7152 * f( g ) + 0.0722 * f( b );
		};
		const background = ( el ) => {
			for ( let node = el; node; node = node.parentElement ) {
				const style = getComputedStyle( node );
				if ( style.backgroundImage !== 'none' ) {
					return null;
				}
				const c = parse( style.backgroundColor );
				if ( c && c.a === 1 ) {
					return c;
				}
			}
			return parse( getComputedStyle( document.documentElement ).backgroundColor ) || { r: 255, g: 255, b: 255, a: 1 };
		};
		return [ ...document.querySelectorAll( `${ selector } a` ) ].map( ( a ) => {
			const fg = parse( getComputedStyle( a ).color );
			const bg = background( a );
			if ( ! fg || ! bg ) {
				return { href: a.href, ratio: null };
			}
			const [ hi, lo ] = [ lum( fg ), lum( bg ) ].sort( ( x, y ) => y - x );
			return { href: a.href, ratio: Math.round( ( ( hi + 0.05 ) / ( lo + 0.05 ) ) * 100 ) / 100 };
		} );
	}, receiptSelector );
}

// Press Tab until the focused element matches a selector or links to a URL.
async function tabTo( page, target, limit = 250 ) {
	for ( let i = 0; i < limit; i++ ) {
		await page.keyboard.press( 'Tab' );
		const hit = await page.evaluate( ( { selector, href } ) => {
			const el = document.activeElement;
			if ( ! el || el === document.body ) {
				return false;
			}
			return selector ? el.matches( selector ) : el.href === href;
		}, target );
		if ( hit ) {
			return i + 1;
		}
	}
	return 0;
}

const focusVisible = ( page ) =>
	page.evaluate( () => {
		const el = document.activeElement;
		const s = getComputedStyle( el );
		const outline = s.outlineStyle !== 'none' && parseFloat( s.outlineWidth ) > 0;
		const shadow = s.boxShadow && s.boxShadow !== 'none';
		return el.matches( ':focus-visible' ) && ( outline || shadow );
	} );

const baselineFile = `${ out }/browser-axe-daymark.json`;
const baseline = presentation === 'theme' && existsSync( baselineFile ) ? JSON.parse( readFileSync( baselineFile, 'utf8' ) ) : null;
const axeResults = {};

const browser = await chromium.launch();
try {
	for ( const width of [ 375, 1280 ] ) {
		for ( const scheme of [ 'light', 'dark' ] ) {
			const label = `${ presentation }, ${ width }px, ${ scheme }`;
			const context = await browser.newContext( { viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: 'no-preference' } );
			await context.addInitScript( ( value ) => {
				try {
					localStorage.setItem( 'courtneyr-theme', value );
				} catch ( e ) {}
			}, scheme );
			const page = await context.newPage();
			const errors = [];
			page.on( 'pageerror', ( e ) => errors.push( String( e ) ) );

			for ( const key of [ 'reply', 'mixed' ] ) {
				const mark = fixtures.marks[ key ];
				const response = await page.goto( mark.url, { waitUntil: 'load' } );
				check( response && response.status() === 200, `${ label }: single ${ key } loads` );
				check( ( await page.getAttribute( 'html', 'data-theme' ) ) === scheme, `${ label }: single ${ key } applies the stored ${ scheme } preference` );
				await page.screenshot( { path: `${ shots }/single-${ key }-${ presentation }-${ width }-${ scheme }.png`, fullPage: true } );
				const receipt = page.locator( receiptSelector ).first();
				const box = ( await receipt.count() ) > 0 ? await receipt.boundingBox() : null;
				check( !! box && box.width > 0 && box.height > 0, `${ label }: single ${ key } shows the ${ receiptSelector } line` );
				check( ( await receipt.count() ) > 0 && ( await receipt.innerText() ).includes( receiptText ), `${ label }: single ${ key } line reads "${ receiptText }"` );
				// With no receipt line on the page (the failure just reported), skip the checks that need one.
				const local = ( await receipt.count() ) > 0 ? await axe( page, receiptSelector ) : [ { id: 'no receipt line', targets: [] } ];
				check( local.length === 0, `${ label }: single ${ key } receipt line has no axe WCAG 2.2 AA violation`, local );
				const ratios = await linkContrast( page );
				check( ratios.length === mark.copy_count && ratios.every( ( r ) => r.ratio !== null && r.ratio >= 4.5 ), `${ label }: single ${ key } receipt links reach 4.5:1`, ratios );
				const overflow = await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth );
				check( overflow <= 1, `${ label }: single ${ key } has no horizontal scroll`, `${ overflow }px` );
				const whole = await axe( page, null );
				axeResults[ `${ key }-${ width }-${ scheme }` ] = whole;
				if ( baseline ) {
					const before = new Set( ( baseline[ `${ key }-${ width }-${ scheme }` ] || [] ).flatMap( ( v ) => v.targets.map( ( t ) => `${ v.id } ${ t }` ) ) );
					const added = whole.flatMap( ( v ) => v.targets.map( ( t ) => `${ v.id } ${ t }` ) ).filter( ( t ) => ! before.has( t ) );
					check( added.length === 0, `${ label }: single ${ key } adds no axe violation to the Daymark presentation's page`, added );
				}
				await page.goto( mark.url, { waitUntil: 'load' } );
				const steps = await tabTo( page, { selector: `${ receiptSelector } a` } );
				check( steps > 0, `${ label }: single ${ key } Tab reaches the first receipt link`, `${ steps } presses` );
				check( steps > 0 && ( await focusVisible( page ) ), `${ label }: single ${ key } receipt link shows its focus` );
			}

			// Stream to single and back by keyboard.
			const reply = fixtures.marks.reply.url;
			await page.goto( fixtures.pages.stream, { waitUntil: 'load' } );
			await page.screenshot( { path: `${ shots }/stream-${ presentation }-${ width }-${ scheme }.png`, fullPage: true } );
			const steps = await tabTo( page, { href: reply } );
			check( steps > 0, `${ label }: Tab reaches the Reply on the Stream page`, `${ steps } presses` );
			check( steps > 0 && ( await focusVisible( page ) ), `${ label }: the focused Stream link shows its focus` );
			if ( steps > 0 ) {
				await Promise.all( [ page.waitForURL( reply ), page.keyboard.press( 'Enter' ) ] );
				check( page.url() === reply, `${ label }: Enter opens the Reply from the Stream` );
				await page.goBack( { waitUntil: 'load' } );
				check( page.url() === fixtures.pages.stream, `${ label }: Back returns to the Stream` );
			}
			check( errors.length === 0, `${ label }: no page error on the singles and Stream`, errors );
			await context.close();

			// The Daymark app, as its owner.
			const app = await browser.newContext( { viewport: { width, height: 900 }, colorScheme: scheme } );
			const { hostname } = new URL( fixtures.app );
			await app.addCookies( Object.entries( adminCookies ).map( ( [ name, value ] ) => ( { name, value, domain: hostname, path: '/' } ) ) );
			await app.addInitScript( ( value ) => {
				try {
					localStorage.setItem( 'courtneyr-theme', value );
				} catch ( e ) {}
			}, scheme );
			const appPage = await app.newPage();
			const assets = [];
			appPage.on( 'request', ( r ) => assets.push( r.url() ) );
			const res = await appPage.goto( fixtures.app, { waitUntil: 'load' } );
			check( res && res.status() === 200, `${ label }: the Daymark app opens for its owner` );
			await appPage.screenshot( { path: `${ shots }/app-${ presentation }-${ width }-${ scheme }.png` } );
			const themed = assets.filter( ( u ) => u.includes( '/wp-content/themes/' ) );
			check( themed.length === 0, `${ label }: the Daymark app requests no theme asset`, themed );
			check( ( await appPage.getAttribute( 'html', 'data-theme' ) ) === null, `${ label }: the theme's color preference stays out of the Daymark app` );
			await app.close();
		}
	}
} finally {
	await browser.close();
}

if ( presentation === 'daymark' ) {
	writeFileSync( baselineFile, JSON.stringify( axeResults, null, 2 ) );
} else {
	writeFileSync( `${ out }/browser-axe-${ presentation }.json`, JSON.stringify( axeResults, null, 2 ) );
}
console.log( `browser ${ presentation }: ${ passed } passed, ${ failed } failed` );
process.exit( failed > 0 ? 1 : 0 );
