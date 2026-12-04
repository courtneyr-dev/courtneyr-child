// Capture-step render-presence check for the watch single: each build must serve the watch card and
// the "Watch / find it" row it is meant to serve, so a capture can't pass as a page without them.
// - main: the row journal_page() splices into the post content (nav.pk-sources--watch).
// - candidate: the row parts/kind-watch.html renders from Post Kinds bindings (.cr-watch-sources),
//   and no spliced row.
// Each build: exactly one article.pk-card.k-watch, and the row's links in order, with the hrefs and
// labels seed-fixtures.php stores for w0-watch. A link is shown when it passes checkVisibility
// (visibility, opacity, content-visibility), its opacity times every ancestor's is 1, no ancestor up
// to <body> has a clip-path or a 1px clip, its text color and text fill aren't transparent, its client
// rect has non-zero area, and elementFromPoint at its center is the link or inside it (a covering
// sibling or a painting ::before/::after on another element fails).
// Known limit: an overlay with pointer-events: none is invisible to elementFromPoint, so it isn't
// detected. Any missing page, card, row or link is a failure, never a throw.
//
//   node tests/baseline/ci/check-watch.mjs --base http://127.0.0.1:9400 --build main|candidate
import { chromium } from '@playwright/test';

const args = process.argv.slice( 2 );
const arg = ( n ) => {
	const i = args.indexOf( `--${ n }` );
	return i < 0 ? undefined : args[ i + 1 ];
};
const base = arg( 'base' );
const build = arg( 'build' );
if ( ! base || ! [ 'main', 'candidate' ].includes( build ) ) {
	throw new Error( '--base and --build main|candidate are required' );
}
const PATH = '/w0-watch/';
const WANT = [
	{ href: 'https://www.netflix.com/title/80117401', label: 'Netflix' },
	{ href: 'https://www.imdb.com/title/tt2543164', label: 'IMDb' },
	{ href: 'https://www.themoviedb.org/movie/329865', label: 'TMDb' },
];
const ROW = {
	main: { row: 'nav.pk-sources--watch', link: 'a.pk-sources__link', absent: '.cr-watch-sources' },
	candidate: { row: '.cr-watch-sources', link: '.cr-watch-sources__link > a', absent: 'nav.pk-sources--watch' },
}[ build ];

const fails = [];
const browser = await chromium.launch();
try {
	const page = await browser.newPage( { viewport: { width: 1280, height: 800 } } );
	const response = await page.goto( base + PATH );
	if ( ! response || response.status() !== 200 || new URL( page.url() ).pathname !== PATH ) {
		fails.push( `${ PATH } answered ${ response?.status() } at ${ page.url() }` );
	} else {
		const found = await page.evaluate( ( { row, build } ) => {
			const out = { cards: document.querySelectorAll( 'article.pk-card.k-watch' ).length };
			out.rows = document.querySelectorAll( row.row ).length;
			out.absent = document.querySelectorAll( row.absent ).length;
			const el = document.querySelector( row.row );
			out.links = [];
			out.design = [];
			if ( build === 'candidate' && el ) {
				const content = el.closest( 'main.single-post' )?.querySelector( '.single-post__content' );
				if ( ! content || content.contains( el ) || ! ( content.compareDocumentPosition( el ) & Node.DOCUMENT_POSITION_FOLLOWING ) ) {
					out.design.push( 'source row must follow the post content inside the single-post main' );
				}
				if ( el.closest( 'nav, [role~="navigation"]' ) || el.querySelector( 'nav, [role~="navigation"]' ) ) {
					out.design.push( 'source row introduces a navigation landmark' );
				}
				if ( el.querySelector( '.cr-watch-sources__label' )?.textContent.trim() !== 'Watch / find it' ) {
					out.design.push( 'source row is missing the Watch / find it label' );
				}
			}
			for ( const a of el ? el.querySelectorAll( row.link ) : [] ) {
				// The theme sets scroll-behavior: smooth; an instant scroll puts the link in the viewport before it's measured.
				a.scrollIntoView( { block: 'center', behavior: 'instant' } );
				const why = [];
				if ( build === 'candidate' ) {
					const target = a.getAttribute( 'target' ) ?? document.querySelector( 'base[target]' )?.target ?? '';
					if ( target && target.toLowerCase() !== '_self' ) {
						out.design.push( `${ a.textContent.trim() } opens outside the current tab` );
					}
					if ( ! a.closest( '.wp-block-button.is-style-cr-button-outline' ) ) {
						out.design.push( `${ a.textContent.trim() } is missing the outline button style` );
					}
				}
				if ( ! a.checkVisibility( { visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true } ) ) {
					why.push( 'checkVisibility' );
				}
				let opacity = 1;
				for ( let n = a; n && n !== document.documentElement; n = n.parentElement ) {
					const cs = getComputedStyle( n );
					opacity *= Number( cs.opacity );
					if ( cs.clipPath && cs.clipPath !== 'none' ) {
						why.push( `clip-path on ${ n.tagName }` );
					}
					if ( cs.clip && cs.clip !== 'auto' ) {
						why.push( `clip on ${ n.tagName }` );
					}
				}
				if ( opacity !== 1 ) {
					why.push( `opacity ${ opacity }` );
				}
				const cs = getComputedStyle( a );
				for ( const c of [ cs.color, cs.webkitTextFillColor ] ) {
					if ( /^rgba\(.*,\s*0\)$/.test( c ) || c === 'transparent' ) {
						why.push( `transparent text ${ c }` );
					}
				}
				const r = a.getBoundingClientRect();
				if ( r.width * r.height <= 0 ) {
					why.push( 'zero area' );
				} else {
					const hit = document.elementFromPoint( r.left + r.width / 2, r.top + r.height / 2 );
					if ( ! hit || ! ( hit === a || a.contains( hit ) ) ) {
						why.push( `covered by ${ hit ? hit.tagName + '.' + hit.className : 'nothing' }` );
					}
				}
				out.links.push( { href: a.getAttribute( 'href' ), label: a.textContent.replace( /\(opens in a new tab\)|↗/g, '' ).trim(), why } );
			}
			return out;
		}, { row: ROW, build } );
		fails.push( ...found.design );
		if ( found.cards !== 1 ) {
			fails.push( `${ build }: ${ found.cards } watch cards, want 1` );
		}
		if ( found.rows !== 1 ) {
			fails.push( `${ build }: ${ found.rows } ${ ROW.row }, want 1` );
		}
		if ( found.absent !== 0 ) {
			fails.push( `${ build }: ${ found.absent } ${ ROW.absent }, want 0` );
		}
		if ( JSON.stringify( found.links.map( ( l ) => [ l.href, l.label ] ) ) !== JSON.stringify( WANT.map( ( w ) => [ w.href, w.label ] ) ) ) {
			fails.push( `${ build }: links ${ JSON.stringify( found.links.map( ( l ) => [ l.href, l.label ] ) ) }, want ${ JSON.stringify( WANT.map( ( w ) => [ w.href, w.label ] ) ) }` );
		}
		for ( const l of found.links ) {
			if ( l.why.length ) {
				fails.push( `${ build }: ${ l.label } isn't shown: ${ l.why.join( ', ' ) }` );
			}
		}
	}
} finally {
	await browser.close();
}
if ( fails.length ) {
	console.error( `check-watch failed:\n- ${ fails.join( '\n- ' ) }` );
	process.exit( 1 );
}
console.log( `check-watch: ${ build } serves the watch card and its 3 source links` );
