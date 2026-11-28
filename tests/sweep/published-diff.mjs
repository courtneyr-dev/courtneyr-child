// Published-page diff: what a logged-out visitor sees, before and after a change.
//
//   node tests/sweep/published-diff.mjs capture --ref before --out <dir>
//   (check out the other commit in the checkout the site serves)
//   node tests/sweep/published-diff.mjs capture --ref after --out <dir>
//   node tests/sweep/published-diff.mjs compare --out <dir> --a before --b after
//
// capture: the front-end routes `npm run sweep` uses, logged out, at 390 and 1280 px in light and
// dark, full page, plus where the header, navigation, breadcrumbs, forms, main and footer sit.
// The first capture in <dir> writes routes.json; later captures reuse it, so both commits are
// shot on the same paths even when tests/routes.mjs differs between them.
// compare: per screenshot, the share of pixels that differ (any channel by more than 24 of 255),
// the bands of rows that differ and which page regions they cross. Writes diff.json, diff.md and a
// JPEG of each changed pair with the changes in magenta. The PNGs stay; delete them when done.
// The expected matrix is every route in routes.json at both widths in both modes. compare exits 1
// when routes.json is missing or empty, when a manifest is missing, or when an expected screenshot
// is missing, errored or not 200 (404 for the 404 route) in either capture, or a manifest holds one
// the matrix doesn't: two empty captures are no evidence, not a pass.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { BASE_URL, ROUTE_NAMES, assertLocalTarget, resolveRoute } from '../routes.mjs';

assertLocalTarget();
const args = process.argv.slice( 2 );
const cmd = args[ 0 ];
const opt = ( name, fallback ) => {
	const i = args.indexOf( `--${ name }` );
	return i > -1 ? args[ i + 1 ] : fallback;
};
const OUT = opt( 'out' );
if ( ! OUT || ! [ 'capture', 'compare' ].includes( cmd ) ) {
	console.error( 'usage: published-diff.mjs capture --ref <name> --out <dir> | compare --out <dir> --a <ref> --b <ref>' );
	process.exit( 2 );
}
const WIDTHS = [ 390, 1280 ];
const MODES = [ 'light', 'dark' ];
const REGIONS = {
	header: 'header.wp-block-template-part, .site-header',
	overlay: '.wp-block-navigation__responsive-container, .cr-nav-overlay',
	breadcrumbs: '.wp-block-breadcrumbs, nav[aria-label*="readcrumb" i]',
	forms: 'form, .wp-block-search, .comment-respond',
	discovery: '.cr-archive-discovery, .cr-kind-discovery, [class*="discovery"]',
	main: 'main',
	footer: 'footer.wp-block-template-part, .site-footer',
};

async function routeList() {
	const file = path.join( OUT, 'routes.json' );
	if ( fs.existsSync( file ) ) {
		return JSON.parse( fs.readFileSync( file, 'utf8' ) );
	}
	const seen = new Map();
	const extra = { 'stream-note': process.env.CR_STREAM_NOTE_PATH, 'blog-post': process.env.CR_BLOG_POST_PATH, page: process.env.CR_PAGE_PATH || '/sample-page/', 'kind-archive-with-posts': '/kind/note/', search: '/?s=block', 404: '/cr-sweep-no-such-page/' };
	for ( const name of [ ...ROUTE_NAMES, ...Object.keys( extra ) ] ) {
		const p = name in extra ? extra[ name ] : await resolveRoute( name );
		if ( ! p || seen.has( p ) ) {
			continue;
		}
		const status = await fetch( BASE_URL + p, { redirect: 'manual' } ).then( ( r ) => r.status ).catch( () => null );
		if ( status === 404 && name !== '404' ) {
			continue;
		}
		seen.set( p, { name, path: p } );
	}
	const list = [ ...seen.values() ];
	fs.mkdirSync( OUT, { recursive: true } );
	fs.writeFileSync( file, JSON.stringify( list, null, 1 ) );
	return list;
}

async function capture() {
	const ref = opt( 'ref' );
	const dir = path.join( OUT, ref );
	fs.mkdirSync( dir, { recursive: true } );
	const routes = await routeList();
	const browser = await chromium.launch();
	const manifest = { ref, base: BASE_URL, commit: execFileSync( 'git', [ '-C', process.env.CR_SWEEP_THEME_DIR || process.cwd(), 'rev-parse', '--short', 'HEAD' ], { encoding: 'utf8' } ).trim(), at: new Date().toISOString(), shots: {} };
	const jobs = routes.flatMap( ( r ) => WIDTHS.flatMap( ( w ) => MODES.map( ( m ) => [ r, w, m ] ) ) );
	let next = 0;
	const worker = async () => {
		while ( next < jobs.length ) {
			const [ r, width, mode ] = jobs[ next++ ];
			const context = await browser.newContext( { viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: mode, reducedMotion: 'reduce', deviceScaleFactor: 1 } );
			await context.addInitScript( ( v ) => {
				try {
					localStorage.setItem( 'courtneyr-theme', v );
				} catch {}
			}, mode );
			const page = await context.newPage();
			const name = `${ r.name }-${ width }-${ mode }`;
			try {
				const res = await page.goto( BASE_URL + r.path, { waitUntil: 'load', timeout: 90000 } );
				await page.waitForLoadState( 'networkidle', { timeout: 15000 } ).catch( () => {} );
				await page.evaluate( () => document.fonts && document.fonts.ready );
				await page.addStyleTag( { content: '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}' } );
				await page.waitForTimeout( 300 );
				const regions = await page.evaluate( ( sel ) => {
					const out = {};
					for ( const [ k, s ] of Object.entries( sel ) ) {
						out[ k ] = [ ...document.querySelectorAll( s ) ].filter( ( e ) => e.offsetWidth || e.offsetHeight ).slice( 0, 6 ).map( ( e ) => {
							const b = e.getBoundingClientRect();
							return [ Math.round( b.top + scrollY ), Math.round( b.bottom + scrollY ) ];
						} );
					}
					return out;
				}, REGIONS );
				await page.screenshot( { path: path.join( dir, `${ name }.png` ), fullPage: true } );
				manifest.shots[ name ] = { route: r.name, path: r.path, width, mode, status: res?.status(), regions };
			} catch ( error ) {
				manifest.shots[ name ] = { route: r.name, path: r.path, width, mode, error: String( error ).split( '\n' )[ 0 ] };
			}
			await context.close();
		}
	};
	await Promise.all( Array.from( { length: 4 }, worker ) );
	await browser.close();
	fs.writeFileSync( path.join( dir, 'manifest.json' ), JSON.stringify( manifest, null, 1 ) );
	console.log( `captured ${ Object.keys( manifest.shots ).length } screenshots of ${ manifest.commit } in ${ dir }` );
}

async function compare() {
	const a = opt( 'a' );
	const b = opt( 'b' );
	const manifest = ( ref ) => {
		const file = path.join( OUT, ref || '', 'manifest.json' );
		if ( ! ref || ! fs.existsSync( file ) ) {
			console.error( `published-diff: no capture manifest at ${ file }; run capture --ref ${ ref || '<name>' } first` );
			process.exit( 1 );
		}
		return JSON.parse( fs.readFileSync( file, 'utf8' ) );
	};
	const ma = manifest( a );
	const mb = manifest( b );
	const routesFile = path.join( OUT, 'routes.json' );
	const routes = fs.existsSync( routesFile ) ? JSON.parse( fs.readFileSync( routesFile, 'utf8' ) ) : [];
	if ( ! Array.isArray( routes ) || ! routes.length ) {
		console.error( `published-diff: no routes in ${ routesFile }, so there is no screenshot matrix to compare against; capture both refs into ${ OUT } first` );
		process.exit( 1 );
	}
	const expected = new Set( routes.flatMap( ( r ) => WIDTHS.flatMap( ( w ) => MODES.map( ( m ) => `${ r.name }-${ w }-${ m }` ) ) ) );
	const diffDir = path.join( OUT, `diff-${ a }-${ b }` );
	fs.mkdirSync( diffDir, { recursive: true } );
	const browser = await chromium.launch();
	const page = await browser.newPage();
	await page.setContent( '<canvas id="c"></canvas>' );
	const rows = [];
	const problems = [];
	// A shot counts when it loaded with the status its route expects: 404 for the 404 route, else 200.
	const shotProblem = ( ref, m, name ) => {
		const shot = m.shots[ name ];
		if ( ! shot ) {
			return `${ ref }: not captured`;
		}
		if ( shot.error ) {
			return `${ ref }: ${ shot.error }`;
		}
		if ( shot.status !== ( shot.route === '404' ? 404 : 200 ) ) {
			return `${ ref }: HTTP ${ shot.status }`;
		}
		return fs.existsSync( path.join( OUT, ref, `${ name }.png` ) ) ? null : `${ ref }: PNG missing`;
	};
	for ( const name of [ ...new Set( [ ...expected, ...Object.keys( ma.shots ), ...Object.keys( mb.shots ) ] ) ].sort() ) {
		const fa = path.join( OUT, a, `${ name }.png` );
		const fb = path.join( OUT, b, `${ name }.png` );
		const why = expected.has( name ) ? [ shotProblem( a, ma, name ), shotProblem( b, mb, name ) ].filter( Boolean ) : [ 'not in the routes.json matrix' ];
		if ( why.length ) {
			problems.push( `${ name }: ${ why.join( '; ' ) }` );
		}
		if ( ! fs.existsSync( fa ) || ! fs.existsSync( fb ) ) {
			rows.push( { name, missing: true, problem: why.join( '; ' ) } );
			continue;
		}
		const res = await page.evaluate( async ( [ da, db ] ) => {
			const load = ( src ) => new Promise( ( ok ) => {
				const img = new Image();
				img.onload = () => ok( img );
				img.src = src;
			} );
			const [ ia, ib ] = await Promise.all( [ load( da ), load( db ) ] );
			const w = Math.max( ia.width, ib.width );
			const h = Math.max( ia.height, ib.height );
			const grab = ( img ) => {
				const c = new OffscreenCanvas( w, h );
				const x = c.getContext( '2d' );
				x.fillStyle = '#000';
				x.fillRect( 0, 0, w, h );
				x.drawImage( img, 0, 0 );
				return x.getImageData( 0, 0, w, h ).data;
			};
			const pa = grab( ia );
			const pb = grab( ib );
			let diff = 0;
			const rowHits = new Uint32Array( h );
			const rowMin = new Int32Array( h ).fill( w );
			const rowMax = new Int32Array( h ).fill( -1 );
			const out = new OffscreenCanvas( w, h );
			const ox = out.getContext( '2d' );
			ox.drawImage( ib, 0, 0 );
			const od = ox.getImageData( 0, 0, w, h );
			for ( let y = 0; y < h; y++ ) {
				for ( let x = 0; x < w; x++ ) {
					const i = ( y * w + x ) * 4;
					if ( Math.abs( pa[ i ] - pb[ i ] ) > 24 || Math.abs( pa[ i + 1 ] - pb[ i + 1 ] ) > 24 || Math.abs( pa[ i + 2 ] - pb[ i + 2 ] ) > 24 ) {
						diff++;
						rowHits[ y ]++;
						rowMin[ y ] = Math.min( rowMin[ y ], x );
						rowMax[ y ] = Math.max( rowMax[ y ], x );
						od.data[ i ] = 255;
						od.data[ i + 1 ] = 0;
						od.data[ i + 2 ] = 255;
					}
				}
			}
			const bands = [];
			let cur = null;
			for ( let y = 0; y < h; y++ ) {
				if ( rowHits[ y ] ) {
					if ( cur && y - cur.y1 <= 24 ) {
						cur.y1 = y;
						cur.px += rowHits[ y ];
						cur.x0 = Math.min( cur.x0, rowMin[ y ] );
						cur.x1 = Math.max( cur.x1, rowMax[ y ] );
					} else {
						cur = { y0: y, y1: y, x0: rowMin[ y ], x1: rowMax[ y ], px: rowHits[ y ] };
						bands.push( cur );
					}
				}
			}
			let jpeg = null;
			if ( diff ) {
				ox.putImageData( od, 0, 0 );
				const scale = Math.min( 1, 6000 / h );
				const small = new OffscreenCanvas( Math.round( w * scale ), Math.round( h * scale ) );
				small.getContext( '2d' ).drawImage( out, 0, 0, small.width, small.height );
				const blob = await small.convertToBlob( { type: 'image/jpeg', quality: 0.6 } );
				jpeg = await new Promise( ( ok ) => {
					const r = new FileReader();
					r.onload = () => ok( r.result );
					r.readAsDataURL( blob );
				} );
			}
			return { w, h, ha: ia.height, hb: ib.height, diff, share: diff / ( w * h ), bands: bands.slice( 0, 40 ), jpeg };
		}, [ `data:image/png;base64,${ fs.readFileSync( fa ).toString( 'base64' ) }`, `data:image/png;base64,${ fs.readFileSync( fb ).toString( 'base64' ) }` ] );
		if ( res.jpeg ) {
			fs.writeFileSync( path.join( diffDir, `${ name }.jpg` ), Buffer.from( res.jpeg.split( ',' )[ 1 ], 'base64' ) );
		}
		delete res.jpeg;
		const regionsB = mb.shots[ name ]?.regions || {};
		const regionsA = ma.shots[ name ]?.regions || {};
		res.bands.forEach( ( band ) => {
			band.regions = Object.entries( regionsB ).filter( ( [ , boxes ] ) => boxes.some( ( [ t, bt ] ) => band.y0 <= bt && band.y1 >= t ) ).map( ( [ k ] ) => k );
			band.regionsBefore = Object.entries( regionsA ).filter( ( [ , boxes ] ) => boxes.some( ( [ t, bt ] ) => band.y0 <= bt && band.y1 >= t ) ).map( ( [ k ] ) => k );
		} );
		rows.push( { name, ...( mb.shots[ name ] || ma.shots[ name ] ), regionsBefore: regionsA, ...res, ...( why.length ? { problem: why.join( '; ' ) } : {} ) } );
	}
	await browser.close();
	fs.writeFileSync( path.join( OUT, `diff-${ a }-${ b }.json` ), JSON.stringify( { a: ma.commit, b: mb.commit, problems, rows }, null, 1 ) );
	const md = [ `# Published-page diff: ${ a } (${ ma.commit }) → ${ b } (${ mb.commit })`, '', `${ rows.length } screenshots, ${ rows.filter( ( r ) => r.diff ).length } with a difference. A pixel differs when any channel moves by more than 24 of 255.`, '', '| Screenshot | Changed pixels | Share | Height before → after | First changed band (y, regions) |', '| --- | --- | --- | --- | --- |' ];
	for ( const r of rows.sort( ( x, y ) => ( y.diff || 0 ) - ( x.diff || 0 ) ) ) {
		const band = r.bands?.[ 0 ];
		md.push( `| ${ r.name } | ${ r.diff ?? `missing (${ r.problem })` } | ${ r.share !== undefined ? ( r.share * 100 ).toFixed( 2 ) + '%' : '' } | ${ r.ha ?? '' } → ${ r.hb ?? '' } | ${ band ? `${ band.y0 }–${ band.y1 } ${ band.regions.join( '+' ) }` : '' } |` );
	}
	if ( problems.length ) {
		md.splice( 3, 0, `**${ problems.length } screenshots are missing, errored or returned the wrong status; the comparison is incomplete.**`, '', ...problems.map( ( x ) => `- ${ x }` ), '' );
	}
	fs.writeFileSync( path.join( OUT, `diff-${ a }-${ b }.md` ), md.join( '\n' ) + '\n' );
	console.log( `compared ${ rows.length }: ${ rows.filter( ( r ) => r.diff ).length } differ → ${ path.join( OUT, `diff-${ a }-${ b }.md` ) }` );
	if ( problems.length ) {
		console.error( `published-diff: ${ problems.length } screenshots missing, errored or with the wrong status:\n  ${ problems.slice( 0, 20 ).join( '\n  ' ) }` );
		process.exit( 1 );
	}
}

if ( cmd === 'capture' ) {
	await capture();
} else {
	await compare();
}
