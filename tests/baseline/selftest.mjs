// `npm run baseline:selftest`: proves baseline.mjs catches what it claims to. A local server returns
// one fixture page, a private page, a stream page and a feed; each case is served as its own build,
// captured with capture(), then diffed by running the CLI. Every case from the PR #406 reviews
// (Sol, rounds 1 and 2) is here, built the way Sol built it so only the signal under test changes,
// with the exit code it must produce. No WordPress needed. Exit 1 on a miss.
//
//   node tests/baseline/selftest.mjs [--impl <folder holding another baseline.mjs>]
//
// --impl runs the same cases against another copy of the tool (for example the one at 99a7bf2)
// and prints what it returned, so a fix can be shown failing before and passing after. Ledger rows
// carry every field the current format needs; an older copy ignores the ones it doesn't know.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = fs.realpathSync( path.dirname( fileURLToPath( import.meta.url ) ) );
const implArg = process.argv.indexOf( '--impl' );
const impl = implArg > -1 ? fs.realpathSync( process.argv[ implArg + 1 ] ) : here;
const legacy = impl !== here;
// 7d55b7b had one module and read its privacy spec from its own folder; later copies take privacySpec.
const singleModule = ! fs.existsSync( path.join( impl, 'capture.mjs' ) );
const { capture } = await import( path.join( impl, 'baseline.mjs' ) );
const { encodePng } = await import( path.join( here, 'png.mjs' ) );
const font = fs.readFileSync( path.join( here, '..', '..', 'assets', 'fonts', 'barlow-400.woff2' ) );
const MARKER = 'Zephyrine Selftest Marker';
const TITLE = 'Baseline self-test post';
const PRIVATE_TITLE = 'Private check-in';
const privacySpec = { single: '/private/', stream: '/stream/', feed: '/feed/', title: PRIVATE_TITLE, strings: { venue: MARKER } };
if ( singleModule ) {
	// The older tool reads its spec from its own folder, in its own shape.
	fs.writeFileSync( path.join( impl, 'privacy.json' ), JSON.stringify( { slug: 'private', title: PRIVATE_TITLE, surfaces: [ '/private/', '/stream/', '/feed/' ], strings: { venue: MARKER } } ) );
}

// ---------------------------------------------------------------- the fixture site

// Styles and scripts sit in <body>, so a CSS or script change shows only in the signal a case
// tests, not in the <head> diff.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${ TITLE }</title>
<meta property="og:url" content="http://127.0.0.1/notes/release-41/">
<!--ASSETS-->
</head>
<body>
<script>
	( function () {
		var pref = 'light';
		try { pref = localStorage.getItem( 'courtneyr-theme' ) || 'light'; } catch ( e ) {}
		document.documentElement.setAttribute( 'data-theme', pref  );
	}() );
</script>
<style>
	@font-face { font-family: 'SelftestFont'; src: url(/font.woff2) format('woff2'); font-display: swap    ; }
	:root { --bg: #fff; --fg: #1a1a1a; --link: #0b57d0; --card: #f2f2f2; }
	[data-theme="dark"] { --bg: #111; --fg: #eee; --link: #8ab4f8; --card: #222; }
	body { margin: 0; padding-top: 100px; font: 16px/1.5 'SelftestFont', serif; background: var(--bg); color: var(--fg); }
	header, footer, main { padding: 16px; }
	a { color: var(--link); }
	a:focus-visible { outline: 2px solid #222; outline-offset: 2px; }
	.stage { position: absolute; left: 0; top: 0; width: 300px; height: 80px; }
	#icon { position: absolute; left: 10px; top: 10px; width: 48px; height: 48px; border: 1px solid #333333; background: #4a90d9; }
	#block { position: absolute; left: 190px; top: 10px; width: 20px; height: 20px; background: #2e7d32; }
	.lede { color: #757575; font-size: 14px; }
	.cards { display: grid; gap: 12px; }
	.card { background: var(--card); padding: 16px; border-radius: 4px; }
	.rail { width: 240px; overflow-x: auto  ; }
	.rail > div { width: 550px; height: 20px; background: linear-gradient(90deg, #999, #ddd); }
	.dots { border-top: 1px dotted #000; width: 300px; margin: 16px 0; }
	.pair { display: flex; flex-direction: column; }
	.tile { width: 160px; height: 90px; background: #ffffff; }
	.ring { width: 120px; height: 40px; border: 2px solid #e8e8e8; }
	.band { background: #ffffff; padding: 8px; }
	.band p { color: #757575; font-size: 16px; }
	.late:focus-visible { outline: 3px solid #000; }
	.grad { background: linear-gradient(#ffffff, #ffffff); padding: 8px; }
	.grad p { color: #595959; }
	.fadebox { opacity: 1; }
	.ok { color: oklch(0.5 0 0); }
	.darkonly { color: #333; }
	[data-theme="dark"] .darkonly { color: #8ab4f8; }
	.fc { color: #000; }
	@media (forced-colors: active) { .fc { forced-color-adjust: none; color: #000; background: #fff; } }
	.badge::before { content: ""; display: inline-block; width: 6px; height: 6px; background: #1b5e20; }
	.thr { color: #767676; }
	@font-face { font-family: 'Probe'; src: url(/font2.woff2) format('woff2'); font-display:block; }
	@font-face { font-family: 'Alias'; src: local('Liberation Mono'); }
	.probe { font: 20px/1.2 'Probe', monospace; }
	.alias { font: 16px 'Alias', monospace; }
	#hv { background: #eee; color: #111; border: 0; padding: 4px 8px; }
	#hv:hover { background: #030; color: #fff; }
</style>
<link rel="stylesheet" href="/style">
<div class="stage"><div id="icon"></div><div id="block"></div></div>
<header><nav aria-label="Primary"><a href="/">Home</a> <a href="/stream/">Stream</a></nav></header>
<main class="h-entry">
	<h1 class="p-name">${ TITLE }</h1>
	<data class="u-url" value="/canonical/"></data><data class="u-syndication" value="/other/"></data>
	<p class="lede">The latest notes are <a href="/notes/release-41/" aria-label="Notes for release-41">here</a>.</p>
	<p class="e-content">A paragraph with <a href="/elsewhere/">a link</a> and a <a class="cta" href="/cta/">call to action</a>.</p>
	<div class="dots"></div>
	<div class="rail"><div></div></div>
	<div class="tile"></div>
	<div class="ring"></div>
	<section class="band"><p>Band text on a section background.</p></section>
	<nav aria-label="More"><a href="/m1/">m1</a> <a href="/m2/">m2</a> <a href="/m3/">m3</a> <a href="/m4/">m4</a> <a href="/m5/">m5</a> <a href="/m6/">m6</a> <a class="late" href="/m7/">m7</a></nav>
	<div class="grad"><p>Gradient text</p></div>
	<div class="fadebox"><p>Faded text</p></div>
	<p class="ok">Oklch text</p>
	<p class="darkonly">Dark only text</p>
	<p class="fc">Forced colors text</p>
	<p><svg class="icon" width="24" height="24" aria-hidden="true"><path d="M0 0h24v24H0z" fill="#2e7d32"/></svg> <span class="badge">Badge</span> <img src="/img/a.png" width="20" height="20" alt="Swatch"></p>
	<p class="thr">Threshold text</p>
	<p><svg class="tri" width="24" height="24" aria-hidden="true"><path d="M0 0V24H24Z" fill="#111"/></svg> <button id="hv" type="button">Hover for actions</button></p>
	<p class="probe">WEBFONT PROBE</p>
	<p class="alias">Alias text</p>
	<div class="pair"><h2 style="order:1">Related cards</h2><h2 style="order:2">More reading</h2></div>
	<div class="cards">
		<article class="card"><h3>First card</h3><p>Card text.</p></article>
		<article class="card"><h3>Second card</h3><p>Card text.</p></article>
	</div>
	<h2>Closing section</h2>
	<p>Last words.</p>
</main>
<footer><p>Footer</p></footer>
<script src="/a.js"></script>
<script src="/b.js"></script>
</body>
</html>`;
const PRIVATE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${ PRIVATE_TITLE }</title></head><body><main><h1>${ PRIVATE_TITLE }</h1><p>Somewhere private.</p></main></body></html>`;
const STREAM = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Stream</title></head><body><main><ul><li><a href="/private/">${ PRIVATE_TITLE }</a></li><li><a href="/post/">${ TITLE }</a></li></ul></main></body></html>`;
const ITEMS = [
	{ guid: 'st-1', title: TITLE, link: '/post/', description: '<p>A paragraph with a link.</p>' },
	{ guid: 'st-2', title: PRIVATE_TITLE, link: '/private/', description: '<p>Somewhere private.</p>' },
];
const feedXml = ( items ) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Self-test</title>${ items.map( ( i ) => `<item><title>${ i.title }</title><link>http://127.0.0.1${ i.link }</link><guid isPermaLink="false">${ i.guid }</guid><description><![CDATA[${ i.description }]]></description></item>` ).join( '' ) }</channel></rss>`;
const rep = ( ...pairs ) => ( s ) => {
	for ( let i = 0; i < pairs.length; i += 2 ) {
		if ( ! s.includes( pairs[ i ] ) ) {
			throw new Error( `fixture edit didn't apply: ${ pairs[ i ] }` );
		}
		s = s.split( pairs[ i ] ).join( pairs[ i + 1 ] );
	}
	return s;
};

// Four "November 27, 2026" runs with one tag and class, alternating 4.54:1 and 7.00:1 on a white
// block in every scheme, each in a fixed 24px box so a font-size change moves nothing else. A
// system font: the web font swapping in would reflow the text and move lab CLS between builds.
const DATES = ( { size = 14, wrap = false, dark = false } = {} ) => {
	const c = dark ? [ '#333333', '#222222' ] : [ '#767676', '#595959' ];
	const t = [ 0, 1, 2, 3 ].map( ( i ) => `<time class="dt-published" style="color:${ c[ i % 2 ] }">November 27, 2026</time>` ).join( '' );
	return `<style>.dates { background: #ffffff; } .dates time { display: block; height: 24px; overflow: hidden; font-family: serif; font-size: ${ size }px; }</style><p class="dates">${ wrap ? `<span style="display:contents">${ t }</span>` : t }</p>\n`;
};
// Repeated hover targets: n "Edit" links with one tag, class and label, each in a fixed 24px line
// box. The third link's hover background is its own rule, so a case can repaint only that one.
const EDITS = ( { size = 14, n = 4, third = '#e8e8e8' } = {} ) => `<style>.edits { background: #ffffff; } .edits a { display: inline-block; padding: 2px 6px; line-height: 20px; font-family: serif; font-size: ${ size }px; color: #1a1a1a; background: #ffffff; } .edits a:hover { background: #e8e8e8; } .edits a:nth-child(3):hover { background: ${ third }; }</style><p class="edits">${ Array.from( { length: n }, ( _, i ) => `<a class="edit" href="/e/${ i + 1 }/">Edit</a>` ).join( ' ' ) }</p>\n`;
// Four identical hover links whose two sizes swap between builds (#405 run 46581773002, the
// format-gallery thumbnails): links 1 and 2 are 136x136 in one build and links 3 and 4 in the other.
// The size selectors have the same length either way, so inline CSS bytes don't change. The links
// hold no text, so the web font swapping in shifts nothing inside them (lab CLS stays the same).
const SHUF = ( { big = '1), .shuf a:nth-child(2', n = 4 } = {} ) => `<style>.shuf a { display: inline-block; vertical-align: top; width: 85.33px; height: 85.33px; background: #ffffff; color: #1a1a1a; } .shuf a:hover { background: #e8e8e8; } .shuf a:nth-child(${ big }) { width: 136px; height: 136px; }</style><p class="shuf">${ Array.from( { length: n }, ( _, i ) => `<a href="/g/${ i + 1 }/" aria-label="Photo"></a>` ).join( '' ) }</p>\n`;
// Versioned assets in <head>: two theme stylesheets and one plugin stylesheet, each with a ver
// query, the way WordPress enqueues them. Cases change a ver value or a file's bytes.
const ASSETS = { x: '1.0.0', z: '1.0.0', plugin: '2.0.0', xCss: '.cr-x { color: #000000; }' };
const withAssets = ( v ) => {
	const a = { ...ASSETS, ...v.assets };
	return ( v.page ? v.page( PAGE ) : PAGE ).replace( '<!--ASSETS-->', `<link rel="stylesheet" id="cr-x-css" href="/wp-content/themes/courtneyr-child/assets/x.css?ver=${ a.x }" media="all">\n<link rel="stylesheet" id="cr-z-css" href="/wp-content/themes/courtneyr-child/assets/z.css?ver=${ a.z }" media="all">\n<link rel="stylesheet" id="demo-css" href="/wp-content/plugins/demo/demo.css?ver=${ a.plugin }" media="all">` );
};
const LABEL_LINK = ( q ) => `<link rel="stylesheet" id="cr-swi-label-css" href="/wp-content/themes/courtneyr-child/assets/css/cr-swi-label.css${ q }ver=1.0.1" media="all">`;
// Two early links with the same tag, class and label, then a third whose focus ring a case changes.
const DUP = ( ring ) => `<style>.third:focus-visible { outline: 3px solid ${ ring }; }</style><p><a class="more" href="/one/">Read more</a> <a class="more" href="/two/">Read more</a> <a class="third" href="/three/">Third link</a></p>\n`;
// Two rows of 11 footer links, 26px apart, under a spacer. Shrinking the spacer by one row height
// puts the new second row exactly where the old first row was, as on #417's 320px chatlog page.
const FOOT = ( spacer, skip = -1 ) => `<div class="spacer" style="height:${ spacer }px"></div><ul class="foot" style="display:flex;flex-wrap:wrap;width:286px;margin:0;padding:0;list-style:none">${ Array.from( { length: 22 }, ( _, i ) => ( i === skip ? '' : `<li style="width:26px;height:26px"><a class="soc" href="/s/${ i }/" aria-label="Link ${ i }" style="display:block;width:26px;height:26px;background:#333"></a></li>` ) ).join( '' ) }</ul>\n`;
const VARIANTS = {
	base: {},
	'foot-base': { page: rep( '<body>\n', `<body>\n${ FOOT( 52 ) }` ) },
	// #417 round 2: Sol's probe, the whole page moved down 70px with nothing else changed.
	'move-70': { page: rep( '<body>\n', '<body>\n<style>body { position: relative; top: 70px; }</style>\n' ) },
	// A stylesheet line in <head>: its URL with "?ver=", the same with "&ver=", and twice.
	'link-base': { page: rep( '<!--ASSETS-->', '<!--ASSETS-->\n<link rel="stylesheet" id="probe-css" href="/probe.css?ver=7.0" media="all">' ) },
	'link-amp': { page: rep( '<!--ASSETS-->', '<!--ASSETS-->\n<link rel="stylesheet" id="probe-css" href="/probe.css&ver=7.1" media="all">' ) },
	'link-dup': { page: rep( '<!--ASSETS-->', '<!--ASSETS-->\n<link rel="stylesheet" id="probe-css" href="/probe.css?ver=7.1" media="all">\n<link rel="stylesheet" id="probe-css" href="/probe.css?ver=7.1" media="all">' ) },
	'foot-shift': { page: rep( '<body>\n', `<body>\n${ FOOT( 26 ) }` ) },
	'foot-gone': { page: rep( '<body>\n', `<body>\n${ FOOT( 26, 5 ) }` ) },
	padding: { page: rep( '<article class="card"><h3>Second', '<article class="card" style="padding:18px"><h3>Second' ) },
	color: { page: rep( '<a href="/elsewhere/">', '<a href="/elsewhere/" style="color:#b3261e">' ) },
	heading: { page: rep( '<h2>Closing section</h2>', '' ) },
	feed: { items: ( it ) => [ { ...it[ 0 ], description: '<p>A paragraph with a changed link.</p>' }, it[ 1 ] ] },
	'mask-change': { page: rep( 'background: #4a90d9; }', 'background: #f5a623; }' ) },
	'two-regions': { page: rep( 'background: #4a90d9; }', 'background: #f5a623; }', 'background: #2e7d32; }', 'background: #c62828; }' ) },
	// Equal-length declarations, so only font-display differs.
	'font-optional': { page: rep( 'font-display: swap    ;', 'font-display: optional;' ), fontDelay: 1000 },
	'font-404': { font404: true },
	'scroll-hidden': { page: rep( '.rail { width: 240px; overflow-x: auto  ; }', '.rail { width: 240px; overflow-x: hidden; }' ) },
	// Same length as the base line, so inline script bytes don't change.
	'theme-ignored': { page: rep( "setAttribute( 'data-theme', pref  );", "setAttribute( 'data-theme','light');" ) },
	'focus-white': { page: rep( 'a:focus-visible { outline: 2px solid #222;', 'a:focus-visible { outline: 2px solid #fff;' ) },
	// 1px dots: 150 changed pixels in separate 1-2 pixel components.
	'dots-removed': { page: rep( '.dots { border-top: 1px dotted #000;', '.dots { border-top: 1px dotted #fff;' ) },
	contrast: { page: rep( '.lede { color: #757575;', '.lede { color: #858585;' ) },
	// Only an href, an aria-label and og:url change: nothing that paints.
	numbers: { page: ( s ) => s.split( 'release-41' ).join( 'release-99' ) },
	// DOM order swaps while flex order keeps the visual order.
	order: { page: rep( '<h2 style="order:1">Related cards</h2><h2 style="order:2">More reading</h2>', '<h2 style="order:2">More reading</h2><h2 style="order:1">Related cards</h2>', '<script src="/a.js"></script>\n<script src="/b.js"></script>', '<script src="/b.js"></script>\n<script src="/a.js"></script>' ) },
	// Only the site feed: two items swap descriptions.
	'rss-swap': { siteItems: ( it ) => [ { ...it[ 0 ], description: it[ 1 ].description }, { ...it[ 1 ], description: it[ 0 ].description } ] },
	'mf-move': { page: rep( '<data class="u-url" value="/canonical/"></data><data class="u-syndication" value="/other/"></data>', '<data class="u-syndication" value="/canonical/"></data><data class="u-url" value="/other/"></data>' ) },
	// The same 497 JS bytes split across three files instead of one.
	'js-files': { page: rep( '<script src="/b.js"></script>', '<script src="/b1.js"></script><script src="/b2.js"></script><script src="/b3.js"></script>' ) },
	// A renamed class plus a property that doesn't paint at rest (no outline until focus).
	// Pre-review self-check (plan.md).
	gradient: { page: rep( 'background: linear-gradient(#ffffff, #ffffff);', 'background: linear-gradient(#ffffff, #888888);' ) },
	fade: { page: rep( '.fadebox { opacity: 1; }', '.fadebox { opacity: 0.6; }' ) },
	oklch: { page: rep( '.ok { color: oklch(0.5 0 0); }', '.ok { color: oklch(0.65 0 0); }' ) },
	'dark-only': { page: rep( '[data-theme="dark"] .darkonly { color: #8ab4f8; }', '[data-theme="dark"] .darkonly { color: #3a4a7a; }' ) },
	forced: { page: rep( 'forced-color-adjust: none; color: #000; background: #fff;', 'forced-color-adjust: none; color: #ccc; background: #fff;' ) },
	'svg-fill': { page: rep( 'fill="#2e7d32"', 'fill="#c62828"' ) },
	pseudo: { page: rep( 'width: 6px; height: 6px; background: #1b5e20;', 'width: 6px; height: 6px; background: #c62828;' ) },
	'img-swap': { page: rep( 'src="/img/a.png"', 'src="/img/b.png"' ) },
	threshold: { page: rep( '.thr { color: #767676; }', '.thr { color: #777777; }' ) },
	broken: { status500: true },
	'tile-moved': { page: rep( '.tile { width: 160px; height: 90px; background: #ffffff; }', '.tile { width: 160px; height: 90px; background: #e7e7e7; margin-left: 20px; }' ) },
	// Round 2.
	tile: { page: rep( '.tile { width: 160px; height: 90px; background: #ffffff; }', '.tile { width: 160px; height: 90px; background: #e7e7e7; }' ) },
	ring: { page: rep( '.ring { width: 120px; height: 40px; border: 2px solid #e8e8e8; }', '.ring { width: 120px; height: 40px; border: 2px solid #ffffff; }' ) },
	band: { page: rep( '.band { background: #ffffff;', '.band { background: #e7e7e7;' ) },
	edge: { page: rep( 'border: 1px solid #333333; background: #4a90d9;', 'border: 1px solid #181818; background: #4a90d9;' ) },
	'font-slow': { fontDelay: 1000 },
	'third-party': { page: rep( '</footer>', '</footer>\n<script src="https://third.example.invalid/embed.js"></script>' ) },
	'focus-late': { page: rep( '.late:focus-visible { outline: 3px solid #000; }', '.late:focus-visible { outline: 3px solid #fff; }' ) },
	'asset-change': { css: 'h1 { color: #c00; }' },
	'privacy-late': { private: rep( '</body>', `<script>setTimeout( function () { var p = document.createElement( 'p' ); p.textContent = String.fromCharCode( ${ [ ...MARKER ].map( ( c ) => c.charCodeAt( 0 ) ).join( ', ' ) } ); document.querySelector( 'main' ).append( p ); }, 1800 );</script></body>` ) },
	identity: { page: rep( '<a class="cta" href="/cta/">', '<a class="cta2" href="/cta/" style="outline-color:#c00">' ) },
	// Privacy cases change only the private page the privacy check reads.
	'privacy-entity': { private: rep( '<p>Somewhere private.</p>', `<p data-venue="${ [ ...MARKER ].map( ( c ) => `&#${ c.codePointAt( 0 ) };` ).join( '' ) }">Somewhere private.</p>` ) },
	'privacy-js': { private: rep( '</body>', `<script>addEventListener( 'load', function () { var d = document.createElement( 'div' ); d.hidden = true; d.textContent = String.fromCharCode( ${ [ ...MARKER ].map( ( c ) => c.charCodeAt( 0 ) ).join( ', ' ) } ); document.body.append( d ); } );</script></body>` ) },
	// Round 3.
	'img-bytes': { imgA: true },
	'svg-path': { page: rep( '<path d="M0 0V24H24Z"', '<path d="M0 0H24V24Z"' ) },
	'hover-bg': { page: rep( '#hv:hover { background: #030;', '#hv:hover { background: #fff;' ) },
	// The tool at 7d6a257 rewrote both to font-display:block, byte for byte.
	'font-policy': { page: rep( 'font-display:block;', 'font-display:optional;' ) },
	'font-src': { page: rep( "src: local('Liberation Mono');", "src: local('Liberation Sans');" ) },
	'dup-base': { page: rep( '<body>\n', `<body>\n${ DUP( '#000' ) }` ) },
	'dup-ring': { page: rep( '<body>\n', `<body>\n${ DUP( '#fff' ) }` ) },
	'many-stops': { page: rep( '<footer>', `<p>${ Array.from( { length: 410 }, ( _, i ) => `<a href="/l/${ i }/">l${ i }</a>` ).join( ' ' ) }</p>\n<footer>` ) },
	gone: { status404: true },
	// Pairing and ledger (PR #405's review of the gate).
	'dates-base': { page: rep( '<body>\n', `<body>\n${ DATES() }` ) },
	'dates-big': { page: rep( '<body>\n', `<body>\n${ DATES( { size: 15 } ) }` ) },
	'dates-wrapped': { page: rep( '<body>\n', `<body>\n${ DATES( { size: 15, wrap: true } ) }` ) },
	'dates-repaint': { page: rep( '<body>\n', `<body>\n${ DATES( { size: 15, dark: true } ) }` ) },
	// Repeated hover keys (#405 run 46559723061: "Edit" and comment-date links).
	'edits-base': { page: rep( '<body>\n', `<body>\n${ EDITS() }` ) },
	'edits-big': { page: rep( '<body>\n', `<body>\n${ EDITS( { size: 15 } ) }` ) },
	'edits-third': { page: rep( '<body>\n', `<body>\n${ EDITS( { size: 15, third: '#333333' } ) }` ) },
	'edits-fewer': { page: rep( '<body>\n', `<body>\n${ EDITS( { size: 15, n: 3 } ) }` ) },
	// Theme version bumps and the cache-busting guard (#407: 318 URLs moved ver=0.7.190 to 0.7.191).
	'shuf-a': { page: rep( '<body>\n', `<body>\n${ SHUF() }` ) },
	'shuf-b': { page: rep( '<body>\n', `<body>\n${ SHUF( { big: '3), .shuf a:nth-child(4' } ) }` ) },
	'shuf-gone': { page: rep( '<body>\n', `<body>\n${ SHUF( { big: '3), .shuf a:nth-child(4', n: 3 } ) }` ) },
	'ver-base': {},
	'ver-bump': { assets: { x: '1.0.1', z: '1.0.1' } },
	'ver-stale': { assets: { xCss: '.cr-x { color: #111111; }' } },
	'ver-wrong': { assets: { x: '1.0.1', z: '9.9.9' } },
	'ver-plugin': { assets: { x: '1.0.1', z: '1.0.1', plugin: '2.0.1' } },
	// #418 round 3: a theme bump that adds the label sheet's link, the same link with "#ver=" in
	// place of "?ver=", and the link twice.
	'ver-label': { assets: { x: '1.0.1', z: '1.0.1' }, page: ( p ) => p.replace( '<!--ASSETS-->', `<!--ASSETS-->\n${ LABEL_LINK( '?' ) }` ) },
	'ver-label-hash': { assets: { x: '1.0.1', z: '1.0.1' }, page: ( p ) => p.replace( '<!--ASSETS-->', `<!--ASSETS-->\n${ LABEL_LINK( '#' ) }` ) },
	'ver-label-dup': { assets: { x: '1.0.1', z: '1.0.1' }, page: ( p ) => p.replace( '<!--ASSETS-->', `<!--ASSETS-->\n${ LABEL_LINK( '?' ) }\n${ LABEL_LINK( '?' ) }` ) },
	'privacy-wrong': { privateStatus: 503, private: rep( `<h1>${ PRIVATE_TITLE }</h1>`, `<h1>Service unavailable</h1><aside>Recently: ${ PRIVATE_TITLE }</aside>` ) },
};
let current = VARIANTS.base;
// Two 20x20 swatches of different colors, same size.
const swatch = ( r, g, b ) => encodePng( { width: 20, height: 20, data: Buffer.from( Array.from( { length: 400 }, () => [ r, g, b, 255 ] ).flat() ) } );
const IMG = { '/img/a.png': swatch( 46, 125, 50 ), '/img/b.png': swatch( 198, 40, 40 ) };
const JS = { '/a.js': `/* a */${ ' '.repeat( 490 ) }`, '/b.js': `/* b */${ ' '.repeat( 490 ) }`, '/b1.js': `/*1*/${ ' '.repeat( 160 ) }`, '/b2.js': `/*2*/${ ' '.repeat( 160 ) }`, '/b3.js': `/*3*/${ ' '.repeat( 162 ) }` };
const server = http.createServer( async ( req, res ) => {
	const url = new URL( req.url, 'http://x' );
	const v = current;
	if ( url.pathname === '/font2.woff2' ) {
		await new Promise( ( ok ) => setTimeout( ok, 300 ) );
		return res.writeHead( 200, { 'content-type': 'font/woff2' } ).end( font );
	}
	if ( url.pathname === '/img/a.png' && v.imgA ) {
		return res.writeHead( 200, { 'content-type': 'image/png' } ).end( swatch( 255, 255, 255 ) );
	}
	if ( url.pathname === '/post/' && v.status404 ) {
		return res.writeHead( 404, { 'content-type': 'text/html' } ).end( withAssets( v ) );
	}
	if ( url.pathname === '/font.woff2' ) {
		await new Promise( ( ok ) => setTimeout( ok, v.fontDelay || 0 ) );
		return v.font404 ? res.writeHead( 404 ).end() : res.writeHead( 200, { 'content-type': 'font/woff2' } ).end( font );
	}
	if ( IMG[ url.pathname ] ) {
		return res.writeHead( 200, { 'content-type': 'image/png' } ).end( IMG[ url.pathname ] );
	}
	if ( url.pathname === '/post/' && v.status500 ) {
		return res.writeHead( 500, { 'content-type': 'text/html' } ).end( '<!doctype html><title>Error</title><p>Error</p>' );
	}
	if ( url.pathname.startsWith( '/wp-content/' ) && url.pathname.endsWith( '.css' ) ) {
		return res.writeHead( 200, { 'content-type': 'text/css' } ).end( url.pathname.endsWith( '/x.css' ) ? { ...ASSETS, ...v.assets }.xCss : '.cr-other { color: #000000; }' );
	}
	if ( url.pathname === '/style' ) {
		return res.writeHead( 200, { 'content-type': 'text/css' } ).end( v.css || 'h1 { color: #333; }' );
	}
	if ( JS[ url.pathname ] ) {
		return res.writeHead( 200, { 'content-type': 'text/javascript' } ).end( JS[ url.pathname ] );
	}
	const items = v.items ? v.items( ITEMS ) : ITEMS;
	if ( url.pathname === '/feed/' ) {
		return res.writeHead( 200, { 'content-type': 'application/rss+xml' } ).end( feedXml( v.siteItems ? v.siteItems( items ) : items ) );
	}
	if ( url.searchParams.get( 'feed' ) === 'rss2' ) {
		return res.writeHead( 200, { 'content-type': 'application/rss+xml' } ).end( feedXml( items.filter( ( i ) => i.link === url.pathname ) ) );
	}
	const pages = { '/post/': [ 200, withAssets( v ) ], '/private/': [ v.privateStatus || 200, v.private ? v.private( PRIVATE ) : PRIVATE ], '/stream/': [ 200, STREAM ] };
	if ( pages[ url.pathname ] ) {
		return res.writeHead( pages[ url.pathname ][ 0 ], { 'content-type': 'text/html' } ).end( pages[ url.pathname ][ 1 ] );
	}
	res.writeHead( 404 ).end( 'not found' );
} );
await new Promise( ( ok ) => server.listen( 0, '127.0.0.1', ok ) );
const base = `http://127.0.0.1:${ server.address().port }`;

// ---------------------------------------------------------------- running cases

const dir = process.env.CR_BASELINE_SELFTEST_DIR || fs.realpathSync( fs.mkdtempSync( path.join( os.tmpdir(), 'cr-baseline-selftest-' ) ) );
const routesFile = path.join( dir, 'routes.json' );
const routes = [ { name: 'post', path: '/post/', single: true } ];
fs.writeFileSync( routesFile, JSON.stringify( routes ) );
const shape = { base, dir, routes, views: [ '1280x800' ], schemes: [ 'light', 'dark' ], auths: [ 'out' ], log: () => {} };
const SHAPE_FLAGS = [ '--views', '1280x800', '--schemes', 'light,dark', '--auth', 'out' ];
// The comparison every run claims to be: rows bound to it are active, any other row is stale.
const BINDING = { base: 'abc1234def5678abc1234def5678abc1234def56', pr: 1 };
const BIND_FLAGS = [ '--base', BINDING.base, '--pr', String( BINDING.pr ) ];
const bound = ( row, binding = BINDING ) => ( { binding, ...row } );

const buildErrors = {};
async function build( name, variant = name, extra = {} ) {
	current = VARIANTS[ variant ];
	delete buildErrors[ name ];
	try {
		await capture( singleModule ? { ...shape, build: name, privacy: extra.privacySpec !== null, ...extra } : { ...shape, build: name, privacySpec, ...extra } );
		return 0;
	} catch ( e ) {
		buildErrors[ name ] = e.message;
		if ( e.constructor.name === 'InputError' || /Another capture|different site state/.test( e.message ) ) {
			return 2;
		}
		console.log( `      capture ${ name } crashed: ${ e.stack.split( '\n' ).slice( 0, 3 ).join( ' / ' ) }` );
		return 3;
	}
}
const ledgerFile = ( rows ) => {
	const f = path.join( dir, `ledger-${ Math.random().toString( 36 ).slice( 2 ) }.json` );
	fs.writeFileSync( f, JSON.stringify( rows ) );
	return f;
};
const empty = ledgerFile( [] );
function run( a, b, ...flags ) {
	const ledger = flags.includes( '--ledger' ) ? [] : [ '--ledger', empty ];
	const r = spawnSync( process.execPath, [ path.join( impl, 'baseline.mjs' ), 'diff', a, b, '--dir', dir, '--routes-file', routesFile, ...SHAPE_FLAGS, ...BIND_FLAGS, ...ledger, ...flags ], { encoding: 'utf8' } );
	const file = path.join( dir, 'diffs', `${ a }--${ b }`, 'report.json' );
	const report = r.status !== 2 && fs.existsSync( file ) ? JSON.parse( fs.readFileSync( file, 'utf8' ) ) : null;
	if ( fs.existsSync( file ) && ! process.env.CR_SELFTEST_KEEP ) {
		fs.rmSync( file );
	}
	return { code: r.status, out: ( r.stdout + r.stderr ).trim().split( '\n' ).pop(), report };
}
const failing = ( r, kind, pred = () => true ) => !! r.report?.diffs.some( ( d ) => d.kind === kind && d.approved === null && ! d.advisory && pred( d ) );
// The exit a run would have without lab CLS records. Lab CLS between two captures of the local
// fixture moved past 0.02 in runs 46600786686 and 46604547051 with no layout change, so cases that
// test pairing or versions, not lab metrics, judge the exit without it.
const labFree = ( r ) => ( r.code === 1 && r.report && ! r.report.diffs.some( ( d ) => d.approved === null && ! d.advisory && d.kind !== 'cls' ) ? 0 : r.code );
const summary = ( r ) => `exit ${ r.code }${ r.report ? `; failing ${ JSON.stringify( r.report.unmatchedCounts ) }` : `; ${ r.out.slice( 0, 160 ) }` }`;

const results = [];
// strict: the record check counts against an older copy too, for cases where both copies exit the
// same way but only one fails for the right reason.
function check( name, want, got, ok, detail, strict = false ) {
	const pass = legacy && ! strict ? got === want : ok && got === want;
	results.push( { name, want, got, pass } );
	console.log( `${ pass ? 'PASS' : 'FAIL' }  ${ name }  (want exit ${ want }, got ${ got })${ detail ? `\n      ${ detail }` : '' }` );
}

// The commit the plan job compares a candidate against (ci/resolve-base.mjs). A fixture origin
// holds main, plus a queued branch and a loose commit pushed after the runner's clone, so both need
// a fetch, as on a runner. No browser.
{
	const g = ( cwd, ...a ) => {
		const r = spawnSync( 'git', [ '-c', 'commit.gpgsign=false', '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', ...a ], { cwd, encoding: 'utf8' } );
		if ( r.status !== 0 ) {
			throw new Error( `git ${ a.join( ' ' ) }: ${ r.stderr }` );
		}
		return r.stdout.trim();
	};
	const root = fs.realpathSync( fs.mkdtempSync( path.join( os.tmpdir(), 'cr-baseline-refs-' ) ) );
	const origin = path.join( root, 'origin.git' );
	const author = path.join( root, 'author' );
	const runner = path.join( root, 'runner' );
	g( root, 'init', '-q', '--bare', origin );
	g( origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true' );
	g( root, 'init', '-q', author );
	g( author, 'remote', 'add', 'origin', origin );
	const commit = ( msg ) => {
		g( author, 'commit', '-q', '--allow-empty', '-m', msg );
		return g( author, 'rev-parse', 'HEAD' );
	};
	const mainSha = commit( 'main' );
	g( author, 'push', '-q', 'origin', 'HEAD:refs/heads/main' );
	g( origin, 'symbolic-ref', 'HEAD', 'refs/heads/main' );
	g( root, 'clone', '-q', origin, runner );
	const queuedSha = commit( 'queued' );
	g( author, 'push', '-q', 'origin', 'HEAD:refs/heads/queued' );
	g( author, 'reset', '-q', '--hard', mainSha );
	const looseSha = commit( 'loose' );
	g( author, 'push', '-q', 'origin', 'HEAD:refs/heads/loose' );
	const resolve = ( event, base ) => {
		const r = spawnSync( process.execPath, [ path.join( impl, 'ci', 'resolve-base.mjs' ), '--event', event, '--base', base ], { cwd: runner, encoding: 'utf8' } );
		return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
	};
	const said = ( r ) => ( r.code === 0 ? r.out : `exit ${ r.code }${ r.out ? `, printed ${ r.out }` : '' }` );
	const why = ( r ) => r.err.split( '\n' )[ 0 ];
	let r = resolve( 'workflow_dispatch', '' );
	check( 'explicit base: a manual run without a base compares against origin/main', mainSha, said( r ), true, why( r ) );
	r = resolve( 'workflow_dispatch', looseSha );
	check( 'explicit base: a full SHA the runner hasn\'t fetched is used as given', looseSha, said( r ), true, why( r ) );
	r = resolve( 'workflow_dispatch', 'queued' );
	check( 'explicit base: a branch name resolves to its tip SHA', queuedSha, said( r ), true, why( r ) );
	r = resolve( 'workflow_dispatch', 'no-such-ref' );
	check( 'explicit base: an unknown ref fails closed, never falls back to main', 1, r.code, ! r.out && /no-such-ref/.test( r.err ), why( r ), true );
	r = resolve( 'workflow_dispatch', '--upload-pack=touch /tmp/x' );
	check( 'explicit base: a base starting with a dash is refused', 1, r.code, ! r.out && /dash/.test( r.err ), why( r ), true );
	r = resolve( 'pull_request', 'queued' );
	check( 'explicit base: a pull_request run ignores the base input', mainSha, said( r ), true, why( r ) );
	r = resolve( 'push', 'queued' );
	check( 'explicit base: a push run ignores the base input', mainSha, said( r ), true, why( r ) );
	fs.rmSync( root, { recursive: true, force: true } );
}

// Baseline, a repeat whose icon edge rendered black (efec147 used <base>-repeat as noise evidence;
// this version ignores it), and an identical rebuild.
await build( 'base' );
await build( 'base-repeat', 'base', { inject: { js: () => {
	document.getElementById( 'icon' ).style.borderColor = '#000';
} } } );
await build( 'base-again', 'base' );
{
	const r = run( 'base', 'base-again' );
	check( 'identical builds pass', 0, r.code, ! r.report?.diffs.some( ( d ) => ! d.advisory ), summary( r ) );
}

// The four faults the first self-test covered.
for ( const [ name, kinds ] of [ [ 'padding', [ 'element', 'style' ] ], [ 'color', [ 'element', 'text' ] ], [ 'heading', [ 'outline', 'names' ] ], [ 'feed', [ 'feed' ] ] ] ) {
	await build( name );
	const r = run( 'base', name );
	check( `control: ${ name } change fails`, 1, r.code, kinds.every( ( k ) => failing( r, k ) ), summary( r ) );
}

// Sol 1: a repeat whose icon edge differed can't hide a change to the icon's interior.
await build( 'mask-change' );
{
	const r = run( 'base', 'mask-change' );
	check( 'Sol 1: noise in the repeat hides an interior change', 1, r.code, failing( r, 'element', ( d ) => d.target.startsWith( 'div#icon' ) ), summary( r ) );
}

// Sol 2: approving the icon's change leaves the separate block's change failing.
await build( 'two-regions' );
{
	const row = legacy
		? bound( { route: 'post', view: '*', kind: 'pixels', target: '0,0,100,100', fields: [ 'pixels' ], before: '*', after: '*', reason: 'icon recolor', approved_by: 'selftest' } )
		: bound( { route: 'post', view: '*', kind: 'element', target: 'div#icon|*', fields: [ 'background' ], before: '*', after: '*', reason: 'icon recolor', approved_by: 'selftest' } );
	const r = run( 'base', 'two-regions', '--noise', 'none', '--ledger', ledgerFile( [ row ] ) );
	check( 'Sol 2: a row for one change approves another', 1, r.code, legacy || ( failing( r, 'element', ( d ) => d.target.startsWith( 'div#block' ) ) && ! failing( r, 'element', ( d ) => d.target.startsWith( 'div#icon' ) ) ), summary( r ) );
	const both = legacy ? { ...row, target: '180,0,50,50', reason: 'block recolor' } : { ...row, target: 'div#block|*', reason: 'block recolor' };
	// Pixels fail too, so the approval names each changed region exactly.
	const probe = run( 'base', 'two-regions', '--noise', 'none', '--ledger', ledgerFile( [ row, both ] ) );
	const px = legacy ? [] : ( probe.report?.diffs || [] ).filter( ( d ) => d.kind === 'pixels' ).map( ( d ) => bound( { route: 'post', view: `${ d.view }/${ d.scheme }/${ d.auth }`, kind: 'pixels', target: d.target, fields: [ 'pixels' ], before: '*', after: '*', reason: 'icon and block recolor', approved_by: 'selftest' } ) );
	const r2 = run( 'base', 'two-regions', '--noise', 'none', '--ledger', ledgerFile( [ row, both, ...px ] ) );
	check( 'control: a row per change approves both', 0, r2.code, true, summary( r2 ) );
}

for ( const [ name, label, kind, want = 1 ] of [
	// Sol 3: native rendering.
	[ 'font-optional', 'Sol 3: font-display swap to optional on a font delayed 1000 ms', 'fonts' ],
	[ 'font-404', 'control: a font that fails to load', 'font-load' ],
	[ 'scroll-hidden', 'Sol 3: a scrollable rail made overflow hidden', 'scroll' ],
	[ 'theme-ignored', 'Sol 3: a stored dark preference ignored', 'theme-check' ],
	[ 'focus-white', 'Sol 3: the focus outline drawn white on white', 'focus' ],
	// Sol 4: small changes.
	[ 'dots-removed', 'Sol 4: a 300px dashed separator turned invisible', 'element' ],
	[ 'contrast', 'Sol 4: paragraph #757575 to #858585 (4.61:1 to 3.69:1)', 'contrast' ],
	// Sol 7 and 9: content kept exact, in order and with its owner.
	[ 'numbers', 'Sol 7: release-41 to release-99 in an aria-label, a link URL and og:url', 'names' ],
	[ 'order', 'Sol 7: heading DOM order and script order swapped, same pixels', 'outline' ],
	[ 'rss-swap', 'Sol 7: two site feed items swap descriptions', 'feed' ],
	[ 'mf-move', 'Sol 9: u-url moves to another value', 'microformats' ],
	[ 'js-files', 'Sol 9: the same JS bytes split across three files', 'bytes' ],
	// Round 2.
	[ 'tile', 'Sol r2: an empty tile white to #e7e7e7 (every channel moves 24)', 'element' ],
	[ 'ring', 'Sol r2: a 2px #e8e8e8 border turns white on white', 'element' ],
	[ 'band', 'Sol r2: a section background to #e7e7e7 behind #757575 text (4.61:1 to 3.73:1)', 'contrast' ],
	[ 'edge', 'Sol r2: icon edge #333333 to #181818 while the repeat showed #000', 'element' ],
	[ 'font-slow', 'Sol r2: the same font delivered 1000 ms late', 'font-load' ],
	[ 'focus-late', 'Sol r2: the ring on the ninth focus stop turns white on white', 'focus' ],
	[ 'third-party', 'control: a new third-party origin', 'requests' ],
] ) {
	await build( name );
	const r = run( 'base', name );
	check( label, want, r.code, failing( r, kind ), summary( r ) );
}

// Pre-review adversarial self-check (plan.md), against the structured gate. Not applicable to
// copies older than it (they have no element or contrast records), so --impl runs skip them.
if ( ! legacy ) {
	for ( const [ name, label, kind, pred = () => true ] of [
		[ 'gradient', 'self-check 1: text over a gradient whose second stop darkens', 'contrast' ],
		[ 'fade', 'self-check 1: a translucent ancestor (opacity 1 to 0.6) fades text', 'contrast' ],
		[ 'oklch', 'self-check 1: oklch() text color lightens', 'contrast' ],
		[ 'dark-only', 'self-check 1: a dark-only color drop fails in dark and only dark', 'contrast', ( d ) => d.scheme === 'dark' ],
		[ 'forced', 'self-check 1: a forced-colors-only text color change', 'forced-colors' ],
		[ 'broken', 'self-check 2: the page fails to load (HTTP 500)', 'status' ],
		[ 'svg-fill', 'self-check 3: a 24px icon fill inside a paragraph', 'element' ],
		[ 'pseudo', 'self-check 3: a 6px ::before badge recolored', 'element' ],
		[ 'img-swap', 'self-check 3: an image swapped for another of the same size', 'element' ],
		[ 'threshold', 'self-check 3: contrast 4.54 to 4.48, just past 4.5:1', 'contrast', ( d ) => d.crossed?.includes( '4.5:1' ) ],
	] ) {
		await build( name );
		const r = run( 'base', name );
		const onlyDark = name !== 'dark-only' || ! failing( r, 'contrast', ( d ) => d.scheme === 'light' );
		check( label, 1, r.code, failing( r, kind, pred ) && onlyDark, summary( r ) );
	}
	{
		const r = run( 'base', 'never-captured' );
		check( 'self-check 2: a candidate that was never captured', 2, r.code, /never-captured/.test( r.out ), summary( r ) );
	}
	// Self-check 5: a row recorded for one view doesn't approve another, and a row for an exact
	// element line doesn't approve the element once it also moved.
	await build( 'tile' );
	await build( 'tile-moved' );
	{
		const lightOnly = bound( { route: 'post', view: '1280x800/light/out', kind: 'element', target: 'div.tile|*', fields: [ 'background' ], before: '*', after: '*', reason: 'tile tint in light', approved_by: 'selftest' } );
		const r = run( 'base', 'tile', '--ledger', ledgerFile( [ lightOnly ] ) );
		check( 'self-check 5: a row for the light view leaves the dark view failing', 1, r.code, failing( r, 'element', ( d ) => d.scheme === 'dark' ) && ! failing( r, 'element', ( d ) => d.scheme === 'light' ), summary( r ) );
		const rt = run( 'base', 'tile' );
		const exact = ( rt.report?.diffs || [] ).filter( ( d ) => d.kind === 'element' && d.target.startsWith( 'div.tile' ) ).map( ( d ) => bound( { route: 'post', view: `${ d.view }/${ d.scheme }/${ d.auth }`, kind: 'element', target: d.target.replace( /[*?[\]]/g, '?' ), fields: d.fields, before: d.before.replace( /[*?[\]]/g, '?' ), after: d.after.replace( /[*?[\]]/g, '?' ), reason: 'exact tile tint', approved_by: 'selftest' } ) );
		const r2 = run( 'base', 'tile-moved', '--ledger', ledgerFile( exact ) );
		check( 'self-check 5: exact rows for a tint leave the moved tile failing', 1, r2.code, exact.length > 0 && failing( r2, 'element', ( d ) => d.target.startsWith( 'div.tile' ) ), summary( r2 ) );
	}
}

// Round 3 (the last Sol review): changes the structured fields didn't record, and should-fixes.
{
	for ( const name of [ 'img-bytes', 'svg-path', 'hover-bg', 'font-policy', 'font-src', 'dup-base', 'dup-ring' ] ) {
		await build( name );
	}
	await build( 'many-a', 'many-stops' );
	await build( 'many-b', 'many-stops' );
	await build( 'gone-a', 'gone' );
	await build( 'gone-b', 'gone' );
	for ( const [ a, b, label, kind, pred = () => true ] of [
		[ 'base', 'img-bytes', 'Sol r3 blocker 1: the same image URL serves a white PNG instead of a green one', 'pixels' ],
		[ 'base', 'svg-path', 'Sol r3 blocker 1: an SVG path draws the opposite triangle in the same 24px box', 'pixels' ],
		[ 'base', 'hover-bg', 'Sol r3 blocker 2: a button\'s hover background turns white under white text', 'contrast', ( d ) => d.target.startsWith( 'hover' ) && d.crossed?.includes( '4.5:1' ) ],
		[ 'base', 'font-policy', 'Sol r3 blocker 3a: a face changes font-display block to optional', 'fonts', ( d ) => /display optional/.test( d.after ) ],
		[ 'base', 'font-src', 'Sol r3 blocker 3b: a face\'s src changes local(Liberation Mono) to local(Liberation Sans)', 'fonts', ( d ) => /Liberation Sans/.test( d.after ) ],
		[ 'dup-base', 'dup-ring', 'Sol r3 blocker 4: two "Read more" links share tag, class and label; the third link\'s ring turns white', 'focus', ( d ) => /third/.test( d.target ) ],
		[ 'many-a', 'many-b', 'Sol r3: a page with 410 focus stops reaches the 400-stop limit', 'coverage' ],
		[ 'gone-a', 'gone-b', 'Sol r3 should-fix: both builds serve HTTP 404 for a route that expects 200', 'status' ],
	] ) {
		const r = run( a, b );
		check( label, 1, r.code, failing( r, kind, pred ), summary( r ) );
	}
	{
		fs.cpSync( path.join( dir, 'base-again' ), path.join( dir, 'lane-old' ), { recursive: true } );
		const f = path.join( dir, 'lane-old', 'post', fs.readdirSync( path.join( dir, 'lane-old', 'post' ) ).find( ( x ) => /^1280x800-light-out\.json$/.test( x ) ) );
		const raw = fs.readFileSync( f );
		const gz = raw[ 0 ] === 0x1f && raw[ 1 ] === 0x8b;
		const j = JSON.parse( ( gz ? zlib.gunzipSync( raw ) : raw ).toString( 'utf8' ) );
		j.format -= 1;
		fs.writeFileSync( f, gz ? zlib.gzipSync( JSON.stringify( j ) ) : JSON.stringify( j ) );
		const r = run( 'base', 'lane-old' );
		check( 'Sol r3 should-fix: one lane record in an older format under a current manifest', 2, r.code, /format/.test( r.out ), summary( r ) );
	}
	{
		const r = run( 'base', 'base-again', '--partial', 'typo-route' );
		check( 'Sol r3 should-fix: --partial with a route the routes file doesn\'t have', 2, r.code, /partial/.test( r.out ), summary( r ) );
	}
	{
		await build( 'imgres', 'base' );
		const code = await build( 'imgres', 'img-bytes' );
		if ( code === 0 ) {
			const r = run( 'base', 'imgres' );
			check( 'Sol r3: a build resumed after only an image body changed', 2, r.code, false, summary( r ) );
		} else {
			check( 'Sol r3: a build resumed after only an image body changed', 2, code, /assets/.test( buildErrors.imgres || '' ), buildErrors.imgres?.slice( 0, 160 ) );
		}
	}
}

// Sol 8: approving an element's new identity still compares its properties.
await build( 'identity' );
{
	const row = bound( { route: 'post', view: '*', kind: 'style', target: 'a[*]|element', fields: [ 'identity' ], before: '*', after: '*', reason: 'class rename', approved_by: 'selftest' } );
	const r = run( 'base', 'identity', '--ledger', ledgerFile( [ row ] ) );
	check( 'Sol 8: an approved identity change skips its properties', 1, r.code, failing( r, 'style', ( d ) => /\|outline-color$/.test( d.target ) ), summary( r ) );
}

// Sol 5: complete and fresh inputs.
{
	await build( 'stale', 'base' );
	const second = await build( 'stale', 'numbers' );
	if ( second === 0 ) {
		const r = run( 'base', 'stale' );
		check( 'Sol 5: a build resumed after the page changed', 2, r.code, false, summary( r ) );
	} else {
		check( 'Sol 5: a build resumed after the page changed', 2, second, /different site state/.test( buildErrors.stale ), buildErrors.stale?.slice( 0, 160 ) );
	}
	const made = ( await build( 'short-a', 'base', { schemes: [ 'light' ] } ) ) + ( await build( 'short-b', 'base', { schemes: [ 'light' ] } ) );
	const r = run( 'short-a', 'short-b' );
	check( 'Sol 5: two builds missing the same captures', 2, r.code, made === 0 && /missing|inventory/.test( r.out ), summary( r ) );
	const madeNp = await build( 'no-privacy', 'base', { privacySpec: null } );
	const r2 = run( 'base', 'no-privacy' );
	check( 'Sol 5: a candidate without a privacy result', 2, r2.code, madeNp === 0 && /privacy/.test( r2.out ), summary( r2 ) );
	// Round 2: an extensionless stylesheet changes while the HTML stays the same.
	await build( 'asset', 'base' );
	const third = await build( 'asset', 'asset-change' );
	if ( third === 0 ) {
		const r3 = run( 'base', 'asset' );
		check( 'Sol r2: a build resumed after only a stylesheet changed', 2, r3.code, false, summary( r3 ) );
	} else {
		check( 'Sol r2: a build resumed after only a stylesheet changed', 2, third, /assets/.test( buildErrors.asset ), buildErrors.asset?.slice( 0, 160 ) );
	}
}

// Sol 6: privacy checks what renders and where the post is.
for ( const [ name, label ] of [ [ 'privacy-entity', 'Sol 6: the marker in an attribute, written as HTML entities' ], [ 'privacy-js', 'Sol 6: the marker inserted by JavaScript after load' ], [ 'privacy-wrong', 'Sol 6: a 503 private page that mentions the title outside the post' ], [ 'privacy-late', 'Sol r2: the marker rendered 1800 ms after load' ] ] ) {
	await build( name );
	const r = run( 'base', name );
	check( label, 1, r.code, failing( r, 'privacy' ), summary( r ) );
}

// Sol 10: a missing LCP sample fails in strict mode.
{
	fs.cpSync( path.join( dir, 'base-again' ), path.join( dir, 'lab-missing' ), { recursive: true } );
	for ( const f of fs.readdirSync( path.join( dir, 'lab-missing', 'post' ) ).filter( ( x ) => /^[0-9].*\.json(\.gz)?$/.test( x ) ) ) {
		const p = path.join( dir, 'lab-missing', 'post', f );
		const raw = fs.readFileSync( p );
		const gz = raw[ 0 ] === 0x1f && raw[ 1 ] === 0x8b;
		const j = JSON.parse( ( gz ? zlib.gunzipSync( raw ) : raw ).toString( 'utf8' ) );
		j.lab.lcp = null;
		fs.writeFileSync( p, gz ? zlib.gzipSync( JSON.stringify( j ) ) : JSON.stringify( j ) );
	}
	const r = run( 'base', 'lab-missing', '--strict-lab' );
	check( 'Sol 10: a missing LCP sample with --strict-lab', 1, r.code, failing( r, 'lcp' ), summary( r ) );
}

// Sol 11: two processes capture one site at once; one must be refused.
{
	const child = ( name ) => new Promise( ( ok ) => {
		const code = `const { capture } = await import( ${ JSON.stringify( path.join( impl, 'baseline.mjs' ) ) } ); try { await capture( ${ JSON.stringify( { base, dir: path.join( dir, `lock-${ name }` ), build: name, routes, views: [ '1280x800' ], schemes: [ 'light' ], auths: [ 'out' ], privacy: false } ) } ); process.exit( 0 ); } catch ( e ) { process.exit( /Another capture/.test( e.message ) ? 2 : 3 ); }`;
		const p = spawn( process.execPath, [ '--input-type=module', '-e', code ], { stdio: 'ignore' } );
		p.on( 'exit', ok );
	} );
	const codes = await Promise.all( [ child( 'x' ), child( 'y' ) ] );
	check( 'Sol 11: two processes capture one site at once', 2, Math.max( ...codes ), Math.min( ...codes ) === 0, `exit codes ${ codes.join( ', ' ) }` );
}

// Sol r2: an empty lock file (another process mid-create) counts as live.
{
	const lock = path.join( os.tmpdir(), `cr-baseline-${ crypto.createHash( 'sha1' ).update( new URL( base ).origin ).digest( 'hex' ).slice( 0, 12 ) }.lock` );
	fs.writeFileSync( lock, '' );
	const code = await build( 'lock-empty', 'base' );
	if ( fs.existsSync( lock ) && fs.readFileSync( lock, 'utf8' ) === '' ) {
		fs.rmSync( lock );
	}
	check( 'Sol r2: a capture while another holds an empty, fresh lock', 2, code, /Another capture/.test( buildErrors[ 'lock-empty' ] || '' ), buildErrors[ 'lock-empty' ]?.slice( 0, 120 ) );
}

// PR #405's review of the gate: text runs pair by DOM path, and ledger rows bind to one comparison,
// approve named fields only, and fail when unused. Each case fails against the tool at 99a7bf2.
{
	for ( const name of [ 'dates-base', 'dates-big', 'dates-wrapped', 'dates-repaint' ] ) {
		await build( name );
	}
	const TYPE = [ 'font-size', 'line-height', 'x', 'y', 'width', 'height' ];
	const row = ( kind, fields, extra = {} ) => bound( { route: 'post', view: '*', kind, target: '*', fields, before: '*', after: '*', reason: `type: ${ kind }`, approved_by: 'selftest', ...extra } );
	const typeRows = ( more = [] ) => [ row( 'element', [ ...TYPE, ...more ] ), row( 'text', [ 'font-size', ...more ] ), row( 'forced-colors', [ 'font-size', ...more ] ), row( 'pixels', [ 'pixels' ] ) ];
	{
		const r = run( 'dates-base', 'dates-big', '--ledger', ledgerFile( typeRows() ) );
		check( '#405 pairing: four same-text runs (4.54:1, 7.00:1, 4.54:1, 7.00:1) keep their contrast through a font-size change', 0, labFree( r ), ! r.report?.diffs.some( ( d ) => d.kind === 'contrast' ), summary( r ) );
	}
	{
		const r = run( 'dates-base', 'dates-wrapped', '--ledger', ledgerFile( [ ...typeRows( [ 'presence' ] ), row( 'contrast', [ 'contrast' ] ) ] ) );
		check( '#405 pairing: a wrapper moves the four runs off their paths; the contrast verdict depends on the pairing', 1, r.code, failing( r, 'pairing' ), summary( r ) );
	}
	{
		const r = run( 'dates-base', 'dates-repaint', '--ledger', ledgerFile( typeRows() ) );
		check( '#405 ledger: a repaint (text #767676 to #333333) under rows that approve type fields only', 1, r.code, failing( r, 'text', ( d ) => d.fields?.includes( 'color' ) ), summary( r ) );
	}
	{
		const glob = row( 'pixels', [ 'pixels' ] );
		const r = run( 'base', 'img-bytes', '--ledger', ledgerFile( [ glob ] ) );
		check( '#405 ledger: a pixels row with a view glob, on views with no approved structured change', 1, r.code, failing( r, 'pixels' ), summary( r ) );
		const named = [ 'light', 'dark' ].map( ( s ) => row( 'pixels', [ 'pixels' ], { view: `1280x800/${ s }/out` } ) );
		const r2 = run( 'base', 'img-bytes', '--ledger', ledgerFile( named ) );
		check( 'control: pixels rows that name each view', 0, labFree( r2 ), true, summary( r2 ) );
	}
	{
		const rows = ( binding ) => [ bound( { route: 'post', view: '*', kind: 'element', target: 'div.tile|*', fields: [ 'background' ], before: '*', after: '*', reason: 'tile tint', approved_by: 'selftest' }, binding ), bound( { route: 'post', view: '*', kind: 'pixels', target: '*', fields: [ 'pixels' ], before: '*', after: '*', reason: 'tile tint pixels', approved_by: 'selftest' }, binding ) ];
		const r = run( 'base', 'tile', '--ledger', ledgerFile( rows( { base: '1111111', pr: BINDING.pr } ) ) );
		check( '#405 ledger: rows bound to an earlier base are stale', 1, r.code, failing( r, 'element' ) && r.report?.ledger?.stale.length === 2, summary( r ) );
		const r2 = run( 'base', 'tile', '--ledger', ledgerFile( rows( BINDING ) ) );
		check( 'control: the same rows bound to this base and pull request', 0, labFree( r2 ), true, summary( r2 ) );
	}
	{
		const r = run( 'base', 'base-again', '--ledger', ledgerFile( [ row( 'element', [ 'background' ], { target: 'div.nothing|*' } ) ] ) );
		check( '#405 ledger: a row that matches nothing', 1, r.code, failing( r, 'ledger' ), summary( r ) );
	}
}

// #418 round 2: a row that names its exact views approves only those. A row with view "*/*/out"
// approved the same byte pair at 640x900 and under an unapproved scheme. Unit cases on matchRow.
{
	const diffModule = path.join( impl, 'diff.mjs' );
	const { matchRow } = fs.existsSync( diffModule ) ? await import( diffModule ) : {};
	if ( typeof matchRow !== 'function' && ! legacy ) {
		check( '#418 ledger: diff.mjs exports matchRow', 'matchRow', 'missing', false, diffModule );
	}
	if ( typeof matchRow === 'function' ) {
		const VIEWS = [ '1280x800', '412x839', '320x800' ].flatMap( ( v ) => [ 'light', 'dark', 'system-dark' ].map( ( s ) => `${ v }/${ s }/out` ) );
		const row = { route: 'social-replies', view: '*/*/out', views: VIEWS, kind: 'bytes', target: 'css', fields: [ 'bytes' ], before: '539058', after: '539436' };
		const rec = ( view, scheme, auth ) => ( { route: 'social-replies', path: '/w0-social-replies/', view, scheme, auth, kind: 'bytes', target: 'css', before: '539058', after: '539436' } );
		const named = VIEWS.every( ( v ) => matchRow( row, rec( ...v.split( '/' ) ) ) );
		check( 'control: a row with exact views approves each of its 9 views', 'match', named ? 'match' : 'no match', named, VIEWS.join( ' ' ) );
		const extraView = matchRow( row, rec( '640x900', 'light', 'out' ) );
		check( '#418 ledger: a row with exact views at an extra view (640x900/light/out)', 'no match', extraView ? 'match' : 'no match', ! extraView, 'views lists 9 views' );
		const extraScheme = matchRow( row, rec( '1280x800', 'sepia', 'out' ) );
		check( '#418 ledger: a row with exact views under an extra scheme (1280x800/sepia/out)', 'no match', extraScheme ? 'match' : 'no match', ! extraScheme, 'views lists 9 views' );
		const extraAuth = matchRow( row, rec( '1280x800', 'light', 'in' ) );
		check( '#418 ledger: a row with exact views logged in (1280x800/light/in)', 'no match', extraAuth ? 'match' : 'no match', ! extraAuth, 'views lists 9 views' );
	}
}

// #405 run 46559723061: hover lines with one repeated key pair by DOM path. Against 6351d2e every
// repeated line was "presence"; each case fails there.
{
	for ( const name of [ 'edits-base', 'edits-big', 'edits-third', 'edits-fewer' ] ) {
		await build( name );
	}
	const TYPE = [ 'font-size', 'line-height', 'x', 'y', 'width', 'height' ];
	const row = ( kind, fields ) => bound( { route: 'post', view: '*', kind, target: '*', fields, before: '*', after: '*', reason: `size: ${ kind }`, approved_by: 'selftest' } );
	const sizeRows = [ row( 'element', TYPE ), row( 'text', [ 'font-size' ] ), row( 'forced-colors', [ 'font-size' ] ), row( 'style', TYPE ), row( 'hover', [ 'width', 'height' ] ), row( 'pixels', [ 'pixels' ] ) ];
	// body > style, p.edits > the third link: the target and the changed node are the same element.
	const THIRD = 'body>1>2 > body>1>2';
	const hoverFails = ( r ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'hover' && d.approved === null && ! d.advisory );
	{
		const r = run( 'edits-base', 'edits-big', '--ledger', ledgerFile( sizeRows ) );
		check( 'hover identity: four "Edit" links with one key, a size-only change, a hover size row', 0, labFree( r ), ! hoverFails( r ).length, summary( r ) );
	}
	{
		const r = run( 'edits-base', 'edits-third', '--ledger', ledgerFile( sizeRows ) );
		const f = hoverFails( r );
		check( 'hover identity: the same four links, the third one\'s hover background turns #333333', 1, r.code, f.length > 0 && f.every( ( d ) => d.node === THIRD && d.fields.includes( 'background' ) ), `${ summary( r ) }; failing hover paths ${ [ ...new Set( f.map( ( d ) => d.node ) ) ].join( ', ' ) }`, true );
	}
	{
		const r = run( 'edits-base', 'edits-fewer', '--ledger', ledgerFile( sizeRows ) );
		const f = hoverFails( r );
		// One record per capture (light, dark), each the removed fourth link's old line.
		check( 'hover identity: one of the four links removed', 1, r.code, f.length === 2 && f.every( ( d ) => d.fields.join() === 'presence' && d.before !== '' && d.node === 'body>1>3 > body>1>3' ), `${ summary( r ) }; failing hover ${ f.map( ( d ) => `${ d.node } ${ d.fields }` ).join( '; ' ) }`, true );
	}
}

// #405 run 46581773002: identical hover lines whose sizes swap between paths. Each path changes size
// only; the line diff must not cancel identical text across paths first.
{
	for ( const name of [ 'shuf-a', 'shuf-b', 'shuf-gone' ] ) {
		await build( name );
	}
	const TYPE = [ 'font-size', 'line-height', 'x', 'y', 'width', 'height' ];
	const row = ( kind, fields ) => bound( { route: 'post', view: '*', kind, target: '*', fields, before: '*', after: '*', reason: `size swap: ${ kind }`, approved_by: 'selftest' } );
	const rows = [ row( 'element', TYPE ), row( 'style', TYPE ), row( 'hover', [ 'width', 'height' ] ), row( 'pixels', [ 'pixels' ] ) ];
	const hoverFails = ( r ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'hover' && d.approved === null && ! d.advisory );
	{
		const r = run( 'shuf-a', 'shuf-b', '--ledger', ledgerFile( rows ) );
		check( 'hover sizes: four identical links swap 136x136 and 85.33x85.33 between paths, under a size row', 0, labFree( r ), ! hoverFails( r ).length, summary( r ) );
	}
	{
		const r = run( 'shuf-a', 'shuf-gone', '--ledger', ledgerFile( rows ) );
		const f = hoverFails( r );
		check( 'hover sizes: the same swap with the fourth link removed', 1, r.code, f.length > 0 && f.every( ( d ) => d.fields.join() === 'presence' && d.node === 'body>1>3 > body>1>3' ), `${ summary( r ) }; failing hover ${ [ ...new Set( f.map( ( d ) => `${ d.node } ${ d.fields }` ) ) ].join( '; ' ) }`, true );
	}
}

// #407: a theme version bump moves every theme asset's ver. It's recorded as "version" and
// passes; bytes changed under an unchanged ver fail as "stale-cache"; any other ver change fails.
{
	// A theme folder per version: the diff reads the theme version from its style.css.
	const themeDir = ( version ) => {
		const d = path.join( dir, `theme-${ version }` );
		fs.mkdirSync( d, { recursive: true } );
		fs.writeFileSync( path.join( d, 'style.css' ), `/*\nTheme Name: Selftest\nVersion: ${ version }\n*/\n` );
		return d;
	};
	for ( const [ name, version ] of [ [ 'ver-base', '1.0.0' ], [ 'ver-bump', '1.0.1' ], [ 'ver-stale', '1.0.0' ], [ 'ver-wrong', '1.0.1' ], [ 'ver-plugin', '1.0.1' ] ] ) {
		await build( name, name, { themeDir: themeDir( version ) } );
	}
	const fails = ( r, kind ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === kind && d.approved === null && ! d.advisory );
	const versions = ( r ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'version' );
	{
		const r = run( 'ver-base', 'ver-bump' );
		check( '#407 version: the theme bumps 1.0.0 to 1.0.1 and its asset URLs change only in ver', 0, labFree( r ), versions( r ).length > 0, `${ summary( r ) }; ${ versions( r ).length } version records` );
	}
	{
		const r = run( 'ver-base', 'ver-stale' );
		check( '#407 version: a theme stylesheet\'s bytes change under an unchanged ver', 1, r.code, failing( r, 'stale-cache', ( d ) => /\/x\.css\?ver=1\.0\.0$/.test( d.target ) ), summary( r ) );
	}
	{
		const r = run( 'ver-base', 'ver-wrong' );
		const h = fails( r, 'head' );
		check( '#407 version: one theme asset\'s ver moves to 9.9.9, not the theme version 1.0.1', 1, r.code, h.length > 0 && h.every( ( d ) => /z\.css/.test( d.target ) ) && versions( r ).some( ( d ) => /x\.css/.test( d.target ) ), `${ summary( r ) }; failing head ${ h.map( ( d ) => d.target.match( /[xz]\.css\?ver=[\d.]+|demo\.css\?ver=[\d.]+/ )?.[ 0 ] ).join( ', ' ) }`, true );
	}
	{
		const r = run( 'ver-base', 'ver-plugin' );
		const h = fails( r, 'head' );
		check( '#407 version: a plugin asset\'s ver changes 2.0.0 to 2.0.1 during a theme bump', 1, r.code, h.length > 0 && h.every( ( d ) => /plugins\/demo/.test( d.target ) ) && versions( r ).length > 0, `${ summary( r ) }; failing head ${ h.length }`, true );
		const row = bound( { route: 'post', view: '*', kind: 'head', target: '*/wp-content/plugins/demo/*', fields: [ 'head' ], before: '*', after: '*', reason: 'demo plugin update', approved_by: 'selftest' } );
		const r2 = run( 'ver-base', 'ver-plugin', '--ledger', ledgerFile( [ row ] ) );
		check( '#407 version: the same plugin ver change under a ledger row for it', 0, labFree( r2 ), true, summary( r2 ) );
	}
}

// boot.mjs refuses a bad, missing or wrong-SHA lock, and any checkout it can't trust, before it
// boots anything (#417 rounds 1 and 2). Runs the implementation under test's own boot.mjs, offline:
// git may only use file:// remotes and never prompts, and the WXR comes from a local file.
{
	const bootJs = path.join( impl, 'ci', 'boot.mjs' );
	const bdir = fs.mkdtempSync( path.join( dir, 'boot-' ) );
	const pass = path.join( bdir, 'pass' );
	fs.writeFileSync( pass, 'selftest' );
	const real = JSON.parse( fs.readFileSync( path.join( here, 'ci', 'lock.json' ), 'utf8' ) );
	const pf = real.repos[ 'post-formats' ];
	const lockFile = ( name, body ) => {
		const f = path.join( bdir, name );
		fs.writeFileSync( f, typeof body === 'string' ? body : JSON.stringify( body ) );
		return f;
	};
	const realGit = spawnSync( 'sh', [ '-c', 'command -v git' ], { encoding: 'utf8' } ).stdout.trim();
	const offline = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file' };
	const boot = ( work, extra, env = offline ) => spawnSync( process.execPath, [ bootJs, '--theme', bdir, '--work', work, '--port', '9499', '--admin-pass-file', pass, ...extra ], { encoding: 'utf8', timeout: 120000, env } );
	const error = ( r ) => ( ( r.stderr || '' ).split( '\n' ).find( ( l ) => /Error:/.test( l ) ) || ( r.stderr || '' ).trim().split( '\n' ).pop() || '' ).slice( 0, 220 );
	const refuses = ( label, r, re ) => check( `boot --lock: ${ label }`, 1, r.status, re.test( r.stderr || '' ), error( r ), true );
	const g = ( repo, ...a ) => spawnSync( realGit, [ '-C', repo, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', ...a ], { encoding: 'utf8' } );
	// A local stand-in for the pinned repository: git rewrites boot.mjs's https://github.com/ fetch
	// to it (url.insteadOf), so the fetch runs offline through boot.mjs's own git commands.
	const remote = path.join( bdir, 'remote' );
	const upstream = path.join( remote, pf.repo );
	fs.mkdirSync( upstream, { recursive: true } );
	fs.writeFileSync( path.join( upstream, pf.header ), '<?php // pinned\n' );
	g( upstream, 'init', '-q' );
	g( upstream, 'add', '-A' );
	g( upstream, 'commit', '-q', '-m', 'pinned' );
	const pinned = g( upstream, 'rev-parse', 'HEAD' ).stdout.trim();
	const fetchEnv = { ...offline, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${ remote }/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/' };
	const only = ( sha, extra = {} ) => ( { ...real, ...extra, repos: { 'post-formats': { ...pf, sha } } } );
	// Pinned to the stand-in's commit with a dummy WXR pinned wrong: a boot that trusts its checkout
	// stops at the WXR hash, so nothing boots.
	const atPin = ( name ) => {
		const work = path.join( bdir, name );
		fs.mkdirSync( work, { recursive: true } );
		fs.writeFileSync( path.join( work, 'wxr.xml' ), '<rss></rss>\n' );
		return { work, lock: lockFile( `${ name }.json`, only( pinned, { wxr: { ...real.wxr, sha256: '0'.repeat( 64 ) } } ) ) };
	};
	const passesPins = ( r ) => /WXR hash/.test( r.stderr || '' ) && ! /not the pinned|40-character|doesn't exist|has changes|own repository|no readable HEAD/.test( r.stderr || '' );
	// A deps folder left from an earlier boot: a clone of the stand-in, at the pinned commit.
	const leftover = ( work ) => {
		const repo = path.join( work, 'deps', 'post-formats' );
		fs.mkdirSync( path.dirname( repo ), { recursive: true } );
		spawnSync( realGit, [ 'clone', '-q', upstream, repo ], { encoding: 'utf8' } );
		return repo;
	};
	// After boot, the deps folder must be the stand-in's commit and nothing else: its header
	// unedited, no index flags but "H", no replace refs, and a .git directory of its own.
	const fresh = ( work ) => {
		const repo = path.join( work, 'deps', 'post-formats' );
		const header = fs.readFileSync( path.join( repo, pf.header ), 'utf8' );
		const flags = g( repo, 'ls-files', '-v' ).stdout.trim().split( '\n' ).map( ( l ) => l[ 0 ] );
		const replaced = fs.existsSync( path.join( repo, '.git', 'refs', 'replace' ) ) && fs.readdirSync( path.join( repo, '.git', 'refs', 'replace' ) ).length;
		const dotGit = fs.lstatSync( path.join( repo, '.git' ) );
		return { ok: header === '<?php // pinned\n' && flags.every( ( f ) => f === 'H' ) && ! replaced && dotGit.isDirectory() && ! dotGit.isSymbolicLink(), detail: `header ${ JSON.stringify( header.trim() ) }, flags ${ [ ...new Set( flags ) ].join( '' ) }, replace refs ${ replaced || 0 }, .git ${ dotGit.isSymbolicLink() ? 'symlink' : 'directory' }` };
	};

	refuses( 'a missing lock named as --lock <file>', boot( path.join( bdir, 'w1' ), [ '--lock', path.join( bdir, 'nope.json' ) ] ), /doesn't exist/ );
	refuses( 'a missing lock named as --lock=<file>', boot( path.join( bdir, 'w2' ), [ `--lock=${ path.join( bdir, 'nope.json' ) }` ] ), /doesn't exist/ );
	refuses( '--lock with no value', boot( path.join( bdir, 'w3' ), [ '--lock' ] ), /has no value/ );
	refuses( '--lock= with an empty value', boot( path.join( bdir, 'w3b' ), [ '--lock=' ] ), /has no value/ );
	refuses( 'a lock that isn\'t JSON', boot( path.join( bdir, 'w4' ), [ '--lock', lockFile( 'bad.json', '{ "repos": ' ) ] ), /isn't valid JSON/ );
	refuses( 'a 7-character pin', boot( path.join( bdir, 'w5' ), [ `--lock=${ lockFile( 'short.json', only( pf.sha.slice( 0, 7 ) ) ) }` ] ), /not a 40-character SHA/ );
	refuses( 'a lock that pins no repos', boot( path.join( bdir, 'w5b' ), [ '--lock', lockFile( 'norepos.json', { ...real, repos: {} } ) ] ), /pins no repos/ );
	{
		// Provenance from an earlier boot goes before any refusal, so capture can't read it.
		const work = path.join( bdir, 'w14' );
		fs.mkdirSync( path.join( work, 'out' ), { recursive: true } );
		fs.writeFileSync( path.join( work, 'provenance.json' ), '{"stale":true}' );
		fs.writeFileSync( path.join( work, 'out', 'provenance.json' ), '{"stale":true}' );
		const r = boot( work, [ '--lock', lockFile( 'bad2.json', '{ "repos": ' ) ] );
		const left = [ 'provenance.json', 'out/provenance.json' ].filter( ( f ) => fs.existsSync( path.join( work, f ) ) );
		check( 'boot --lock: a refused boot leaves no provenance from an earlier boot', 'refused, none left', `${ r.status === 1 && /isn't valid JSON/.test( r.stderr || '' ) ? 'refused' : 'not refused' }, ${ left.length ? left.join( ' ' ) : 'none' } left`, r.status === 1 && ! left.length, error( r ) );
	}
	{
		// A fetch that lands on another commit: a fake git makes "fetch" create a commit of its own.
		const fake = path.join( bdir, 'fakegit' );
		fs.mkdirSync( fake, { recursive: true } );
		fs.writeFileSync( path.join( fake, 'git' ), `#!/bin/sh\nif [ "$1" = fetch ]; then "${ realGit }" -c user.name=t -c user.email=t@example.invalid commit -q --allow-empty -m fake && "${ realGit }" rev-parse HEAD > .git/FETCH_HEAD; exit $?; fi\nexec "${ realGit }" "$@"\n` );
		fs.chmodSync( path.join( fake, 'git' ), 0o755 );
		refuses( 'a fetched checkout at another commit than its pin', boot( path.join( bdir, 'w13' ), [ '--lock', lockFile( 'fetched.json', only( 'e'.repeat( 40 ) ) ) ], { ...offline, PATH: `${ fake }:${ process.env.PATH }` } ), /fetched checkout is at [0-9a-f]{40}, not the pinned/ );
	}
	{
		// A checkout that leaves a file git reports: a fake git adds one after "checkout".
		const fake = path.join( bdir, 'fakegit2' );
		fs.mkdirSync( fake, { recursive: true } );
		fs.writeFileSync( path.join( fake, 'git' ), `#!/bin/sh\n"${ realGit }" "$@" || exit $?\nif [ "$1" = checkout ]; then echo '<?php' > extra.php; fi\n` );
		fs.chmodSync( path.join( fake, 'git' ), 0o755 );
		const { work, lock } = atPin( 'w9' );
		refuses( 'a fetched checkout with a file git reports', boot( work, [ '--lock', lock ], { ...fetchEnv, PATH: `${ fake }:${ process.env.PATH }` } ), /has changes/ );
	}
	{
		// Control: a fresh fetch at its pin passes every checkout check and stops at the WXR hash.
		const { work, lock } = atPin( 'w7' );
		const r = boot( work, [ '--lock', lock ], fetchEnv );
		const f = fresh( work );
		check( 'boot --lock control: a fresh fetch at its pin passes the checkout checks', 'passes', passesPins( r ) && f.ok ? 'passes' : 'refused', passesPins( r ) && f.ok, `${ error( r ) }; ${ f.detail }` );
	}
	// No deps folder is reused: each leftover below would hide an edit from git status, and boot
	// must replace it with a fresh fetch (round 2: skip-worktree, assume-unchanged, replace refs and a
	// symlinked .git all passed the reuse checks).
	for ( const [ n, [ label, plant ] ] of [
		[ 'an edited header flagged skip-worktree', ( repo ) => {
			g( repo, 'update-index', '--skip-worktree', pf.header );
			fs.writeFileSync( path.join( repo, pf.header ), '<?php // edited\n' );
		} ],
		[ 'an edited header flagged assume-unchanged', ( repo ) => {
			g( repo, 'update-index', '--assume-unchanged', pf.header );
			fs.writeFileSync( path.join( repo, pf.header ), '<?php // edited\n' );
		} ],
		[ 'a replace ref standing an edited commit in for the pin', ( repo ) => {
			const pin = g( repo, 'rev-parse', 'HEAD' ).stdout.trim();
			fs.writeFileSync( path.join( repo, pf.header ), '<?php // edited\n' );
			g( repo, 'commit', '-q', '-am', 'edited' );
			const edited = g( repo, 'rev-parse', 'HEAD' ).stdout.trim();
			g( repo, 'reset', '-q', '--hard', pin );
			g( repo, 'replace', pin, edited );
			// HEAD still names the pin; the index and files now hold the edited tree.
			g( repo, 'reset', '-q', '--hard' );
		} ],
		[ 'a .git symlinked to another repository at the pin', ( repo ) => {
			const other = leftover( path.join( bdir, 'other-symlinked' ) );
			fs.rmSync( path.join( repo, '.git' ), { recursive: true, force: true } );
			fs.symlinkSync( path.join( other, '.git' ), path.join( repo, '.git' ) );
		} ],
	].entries() ) {
		const { work, lock } = atPin( `w-left-${ n }` );
		plant( leftover( work ) );
		const r = boot( work, [ '--lock', lock ], fetchEnv );
		const f = fresh( work );
		check( `boot --lock: a leftover deps folder with ${ label } is replaced by a fresh fetch`, 'replaced', passesPins( r ) && f.ok ? 'replaced' : 'kept or refused', passesPins( r ) && f.ok, `${ error( r ) }; ${ f.detail }` );
	}
}

// #418 round 3: a head row names a URL, so "?" in it is literal, and a row with "count": 1
// approves one added link per capture. The "#ver=" variant and a duplicated link must fail.
{
	const themeDir = path.join( dir, 'theme-label-1.0.1' );
	fs.mkdirSync( themeDir, { recursive: true } );
	fs.writeFileSync( path.join( themeDir, 'style.css' ), '/*\nTheme Name: Selftest\nVersion: 1.0.1\n*/\n' );
	for ( const name of [ 'ver-label', 'ver-label-hash', 'ver-label-dup' ] ) {
		await build( name, name, { themeDir } );
	}
	const headFails = ( r ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'head' && d.approved === null && ! d.advisory );
	const target = '*/wp-content/themes/courtneyr-child/assets/css/cr-swi-label.css?ver=1.0.1*';
	const row = bound( { route: 'post', view: '*', kind: 'head', target, fields: [ 'head' ], before: '', after: target, count: 1, reason: 'label sheet link', approved_by: 'selftest' } );
	// The added stylesheet also changes the page's CSS byte and file counts; those aren't under test.
	const bytesRow = bound( { route: 'post', view: '*', kind: 'bytes', target: '*', fields: [ 'bytes' ], before: '*', after: '*', reason: 'label sheet bytes', approved_by: 'selftest' } );
	const ledger = ledgerFile( [ row, bytesRow ] );
	{
		const r = run( 'ver-base', 'ver-label', '--ledger', ledger );
		check( 'control: one added cr-swi-label.css?ver=1.0.1 link under a count 1 head row', 0, labFree( r ), ! headFails( r ).length, summary( r ) );
	}
	{
		const r = run( 'ver-base', 'ver-label-hash', '--ledger', ledger );
		const h = headFails( r );
		check( '#418 ledger: the same link with #ver=1.0.1 under a row naming ?ver=1.0.1', 1, r.code, h.some( ( d ) => d.target.includes( 'cr-swi-label.css#ver=' ) ), `${ summary( r ) }; failing head ${ h.length }`, true );
	}
	{
		const r = run( 'ver-base', 'ver-label-dup', '--ledger', ledger );
		const h = headFails( r );
		check( '#418 ledger: the link added twice under a count 1 head row', 1, r.code, h.length === 1 && h[ 0 ].target.includes( 'cr-swi-label.css?ver=' ), `${ summary( r ) }; failing head ${ h.length }`, true );
	}
}

// Element pairing: identical element lines at shifted positions must not cancel across DOM paths.
// #417 run 46698832379: two rows of 22 footer links moved up one row height; main's first row
// matched the candidate's second row as text, so both rows failed as presence (408 records).
{
	for ( const name of [ 'foot-base', 'foot-shift', 'foot-gone' ] ) {
		await build( name );
	}
	const soc = ( d ) => /^a\.soc\|/.test( d.target );
	const presence = ( r ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'element' && d.approved === null && ! d.advisory && soc( d ) && d.fields?.includes( 'presence' ) );
	{
		const r = run( 'foot-base', 'foot-shift' );
		const moved = ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'element' && soc( d ) && d.fields?.join() === 'y' );
		check( 'element pairing: 22 footer links move up one row height; each pairs with itself by path', 1, r.code, presence( r ).length === 0 && moved.length > 0, `${ summary( r ) }; ${ presence( r ).length } link presence records, ${ moved.length } y-only link records`, true );
	}
	{
		const r = run( 'foot-base', 'foot-gone' );
		check( 'element pairing control: the same move with one footer link removed still fails as presence', 1, r.code, presence( r ).length > 0, `${ summary( r ) }; ${ presence( r ).length } link presence records`, true );
	}
}

// #417 round 3: an approval manifest approves the exact reviewed records, one candidate record per
// manifest record, and pixels only inside each capture's stored boxes. Round 2's rows named a
// selector and its fields, and approved any value of them, at any node, in any view.
{
	await build( 'move-70' );
	// The reviewed run: base against move-70 with no ledger. Its records become the manifest, minus
	// lab metrics (they vary between captures of this fixture; labFree judges without them).
	const reviewed = run( 'base', 'move-70' );
	const recs = ( reviewed.report?.diffs || [] ).filter( ( d ) => d.approved === null && ! d.advisory && ! [ 'pixels', 'cls', 'lcp', 'status', 'ledger', 'privacy', 'theme-check', 'font-load', 'coverage', 'pairing', 'stale-cache' ].includes( d.kind ) );
	// Each capture's pixel change: its fingerprint and count, from the reviewed run's records.
	const boxes = {};
	for ( const d of ( reviewed.report?.diffs || [] ).filter( ( x ) => x.kind === 'pixels' && x.fingerprint ) ) {
		const v = `${ d.view }/${ d.scheme }/${ d.auth }`;
		const changed = reviewed.report.pixelStats.find( ( p ) => `${ p.view }/${ p.scheme }/${ p.auth }` === v )?.changed;
		( boxes[ v ] ||= { fingerprint: d.fingerprint, changed, boxes: [] } ).boxes.push( d.region );
	}
	const asRecord = ( d ) => ( { route: d.route, view: `${ d.view }/${ d.scheme }/${ d.auth }`, kind: d.kind, ...( d.node !== undefined ? { node: d.node } : {} ), ...( [ 'head', 'feed' ].includes( d.kind ) ? { at: d.at } : {} ), ...( d.kind === 'feed' ? { path: d.path } : {} ), fields: d.fields || [ d.kind ], target: d.target, before: d.before, after: d.after } );
	const APPROVER = 'selftest (approved 2026-12-01)';
	let n = 0;
	const manifestLedger = ( records, pixels = boxes, { binding = BINDING, approver = APPROVER } = {} ) => {
		const name = `m${ ++n }`;
		fs.mkdirSync( path.join( dir, 'approvals', name ), { recursive: true } );
		fs.writeFileSync( path.join( dir, 'approvals', name, 'post.json' ), JSON.stringify( { route: 'post', binding, approved_by: approver, records, pixels } ) );
		return ledgerFile( [ { manifest: `approvals/${ name }`, binding: BINDING, reason: 'reviewed move-70', approved_by: APPROVER } ] );
	};
	const exact = recs.map( asRecord );
	const moved = exact.findIndex( ( x ) => x.kind === 'element' && x.fields.includes( 'y' ) && x.after );
	{
		const phantom = { ...boxes, '640x900/light/out': { fingerprint: '0'.repeat( 64 ), changed: 1, boxes: [] } };
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( exact, phantom ) );
		check( '#417 manifest: an approved pixel capture outside the compared inventory fails', 1, r.code, failing( r, 'ledger', ( d ) => d.target === 'approved pixel capture was not compared' ), summary( r ), true );
	}
	const { recordKey } = singleModule ? {} : await import( path.join( impl, 'diff.mjs' ) );
	if ( recordKey ) {
		const line = { route: 'post', view: '*', scheme: '*', auth: 'out', kind: 'feed', target: 'content:encoded: revised', before: '', after: 'content:encoded: revised', path: '/?p=1', at: 3 };
		const head = { ...line, kind: 'head' };
		check( '#417 manifest: feed lines bind to their item and position', true, recordKey( line ) !== recordKey( { ...line, path: '/?p=2' } ) && recordKey( line ) !== recordKey( { ...line, at: 4 } ), true );
		check( '#417 manifest: head lines bind to their position', true, recordKey( head ) !== recordKey( { ...head, at: 4 } ), true );
	}
	{
		const first = JSON.parse( fs.readFileSync( manifestLedger( exact ) ) );
		const second = JSON.parse( fs.readFileSync( manifestLedger( [] ) ) );
		const r = run( 'base', 'move-70', '--ledger', ledgerFile( [ ...first, ...second ] ) );
		check( '#417 manifest: two rows cannot approve the same pixel capture', 2, r.code, /Duplicate active pixel approval/.test( r.out ), summary( r ), true );
	}
	if ( ! legacy ) {
		const file = path.join( dir, 'move-70', 'post', '1280x800-light-out.json' );
		const original = fs.readFileSync( file );
		const capture = JSON.parse( zlib.gunzipSync( original ) );
		try {
			fs.writeFileSync( file, zlib.gzipSync( JSON.stringify( { ...capture, route: 'other', path: '/other/' } ) ) );
			const r = run( 'base', 'move-70' );
			check( '#417 coverage: a file substituted from another route is refused', 2, r.code, /mismatched capture identity/.test( r.out ), summary( r ), true );
		} finally {
			fs.writeFileSync( file, original );
		}
	}
	const man = ( r ) => r.report?.ledger?.manifests?.[ 0 ];
	const leftover = ( r ) => failing( r, 'ledger', ( d ) => /^manifest post\.json record \d+ missing$/.test( d.target ) );
	{
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( exact ) );
		check( `control: the exact reviewed records (${ exact.length }) and pixel fingerprints approve the reviewed run`, 0, labFree( r ), exact.length > 0 && moved >= 0 && man( r )?.missing === 0 && man( r )?.used === exact.length, `${ summary( r ) }; manifest ${ JSON.stringify( man( r ) ) }` );
	}
	{
		// The same records with one value changed: neither the edited record nor the real one passes.
		const edited = exact.map( ( x, i ) => ( i === moved ? { ...x, after: x.after.replace( /\|(-?[\d.]+),(-?[\d.]+),/, ( m, a, b ) => `|${ a },${ Number( b ) + 1 },` ) } : x ) );
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( edited ) );
		check( '#417 manifest: a record whose after-value differs by 1px fails, and its manifest record is left over', 1, r.code, leftover( r ) && failing( r, 'element', ( d ) => d.after === exact[ moved ].after ), summary( r ), true );
	}
	{
		const other = exact.map( ( x, i ) => ( i === moved ? { ...x, node: `${ x.node }>0` } : x ) );
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( other ) );
		check( '#417 manifest: the same record at another DOM node fails', 1, r.code, leftover( r ) && failing( r, 'element', ( d ) => d.node === exact[ moved ].node && d.after === exact[ moved ].after ), summary( r ), true );
	}
	{
		const other = exact.map( ( x, i ) => ( i === moved ? { ...x, view: x.view.replace( /^[^/]+/, '640x900' ) } : x ) );
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( other ) );
		check( '#417 manifest: the same record in another view (640x900) fails', 1, r.code, leftover( r ) && failing( r, 'element', ( d ) => d.after === exact[ moved ].after ), summary( r ), true );
	}
	{
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( exact.filter( ( x, i ) => i !== moved ) ) );
		check( '#417 manifest: a candidate record missing from the manifest fails', 1, r.code, failing( r, 'element', ( d ) => d.after === exact[ moved ].after ), summary( r ), true );
	}
	{
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( [ ...exact, exact[ moved ] ] ) );
		check( '#417 manifest: one manifest record approves one candidate record (a second copy is left over)', 1, r.code, leftover( r ) && man( r )?.missing === 1, `${ summary( r ) }; manifest ${ JSON.stringify( man( r ) ) }`, true );
	}
	{
		const r = run( 'base', 'base-again', '--ledger', manifestLedger( exact ) );
		check( '#417 manifest: reviewed records missing from the candidate fail', 1, r.code, leftover( r ) && man( r )?.missing === exact.length && failing( r, 'ledger', ( d ) => /approved pixel change missing/.test( d.target ) ), `${ summary( r ) }; manifest ${ JSON.stringify( man( r ) ) }`, true );
	}
	{
		// Light keeps its fingerprint; dark's is another capture's (light's), so dark's pixels fail.
		const light = Object.entries( boxes ).find( ( [ k ] ) => k.includes( '/light/' ) )?.[ 1 ];
		const swapped = Object.fromEntries( Object.entries( boxes ).map( ( [ k, v ] ) => [ k, k.includes( '/dark/' ) ? { ...v, fingerprint: light.fingerprint } : v ] ) );
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( exact, swapped ) );
		check( '#417 manifest: a capture whose changed pixels don\'t hash to its stored fingerprint fails, beside approved records', 1, r.code, failing( r, 'pixels', ( d ) => d.scheme === 'dark' && /^pixel fingerprint/.test( d.target ) ) && ! failing( r, 'pixels', ( d ) => d.scheme === 'light' ), summary( r ), true );
	}
	{
		const r = run( 'base', 'move-70', '--ledger', manifestLedger( exact, boxes, { binding: { ...BINDING, pr: BINDING.pr + 1 } } ) );
		check( '#417 manifest: a manifest bound to another pull request than its row is refused', 2, r.code, /binding must equal/.test( r.out ), summary( r ) );
	}
	{
		// Gemini r2: two rows that match one record. The first approves it; the second matched
		// nothing it approved, so it is unused and fails.
		const all = { route: 'post', view: '*', kind: '*', target: '*', before: '*', after: '*', fields: [ 'x', 'y', 'width', 'height', 'presence', 'pixels', 'bytes', 'cls', 'lcp' ], approved_by: 'selftest' };
		const r = run( 'base', 'move-70', '--ledger', ledgerFile( [ bound( { ...all, reason: 'first' } ), bound( { ...all, reason: 'second' } ) ] ) );
		check( 'ledger: a second row matching records the first row already approved is unused and fails', 1, r.code, ( r.report?.ledger?.unused || [] ).includes( 1 ) && ! ( r.report?.ledger?.unused || [] ).includes( 0 ), `${ summary( r ) }; unused rows ${ JSON.stringify( r.report?.ledger?.unused ) }`, true );
	}
}
{
	// Claude r2: feed rows hold prose, where "?" is a character. Unit cases on matchRow.
	const { matchRow } = await import( path.join( impl, 'diff.mjs' ) );
	const row = { route: 'post', view: '*', kind: 'feed', target: '*proposal?*', fields: [ 'feed' ], before: '*', after: '*' };
	const rec = ( t ) => ( { route: 'post', path: '/post/', view: '*', scheme: '*', auth: 'out', kind: 'feed', target: t, before: t, after: '' } );
	check( 'control: a feed row naming "proposal?" approves "proposal?"', 'match', matchRow( row, rec( 'Who wrote the first proposal?' ) ) ? 'match' : 'no match', true );
	check( 'feed rows: "?" is literal, so a row naming "proposal?" does not approve "proposal!"', 'no match', matchRow( row, rec( 'Who wrote the first proposal!' ) ) ? 'match' : 'no match', true, '', true );
}

// #417 round 2: rows must approve only what they name.
{
	for ( const name of [ 'link-base', 'link-amp', 'link-dup' ] ) {
		await build( name );
	}
	const probe = ( r ) => ( r.report?.diffs || [] ).filter( ( d ) => d.kind === 'head' && /probe-css/.test( d.target ) && d.after );
	{
		const row = bound( { route: 'post', view: '*', kind: 'head', target: '*probe-css*', fields: [ 'head' ], before: '', after: '*/probe.css?ver=7.1*', reason: 'literal ? probe', approved_by: 'selftest' } );
		const r = run( 'link-base', 'link-amp', '--ledger', ledgerFile( [ row ] ) );
		check( 'head rows: "?" in a row is a literal character, so "?ver=" does not approve "&ver="', 1, r.code, probe( r ).length === 1 && probe( r )[ 0 ].approved === null, `${ summary( r ) }; added probe lines ${ probe( r ).map( ( d ) => d.approved ).join( ',' ) }`, true );
	}
	{
		const row = bound( { route: 'post', view: '*', kind: 'head', target: '*probe-css*', fields: [ 'head' ], before: '', after: '*/probe.css?ver=7.1*', count: 1, reason: 'one added line', approved_by: 'selftest' } );
		const r = run( 'base', 'link-dup', '--ledger', ledgerFile( [ row ] ) );
		check( 'head rows: a row with "count": 1 approves one added line; a duplicated line fails', 1, r.code, probe( r ).length === 2 && probe( r ).filter( ( d ) => d.approved === null ).length === 1, `${ summary( r ) }; added probe lines approved ${ probe( r ).map( ( d ) => d.approved ).join( ',' ) }`, true );
	}
	{
		// A row bound to this pull request but an older main: stale bases fail instead of being ignored.
		const row = bound( { route: 'post', view: '*', kind: 'element', target: '*', fields: [ 'y' ], before: '*', after: '*', reason: 'stale base', approved_by: 'selftest' }, { base: '0'.repeat( 40 ), pr: BINDING.pr } );
		const r = run( 'base', 'base-again', '--ledger', ledgerFile( [ row ] ) );
		check( 'ledger: a row for this pull request bound to another main commit fails', 1, r.code, failing( r, 'ledger', ( d ) => /stale base/.test( d.after ) ), summary( r ), true );
		const other = { ...row, binding: { base: '0'.repeat( 40 ), pr: BINDING.pr + 1 } };
		const r2 = run( 'base', 'base-again', '--ledger', ledgerFile( [ other ] ) );
		check( 'ledger control: another pull request\'s row with an old base stays informational', 0, labFree( r2 ), true, summary( r2 ) );
	}
	{
		// A route can require elements the page must render, in both builds.
		const saved = fs.readFileSync( routesFile, 'utf8' );
		fs.writeFileSync( routesFile, JSON.stringify( [ { ...routes[ 0 ], require: [ 'div#no-such-element' ] } ] ) );
		const r = run( 'base', 'base-again' );
		fs.writeFileSync( routesFile, JSON.stringify( [ { ...routes[ 0 ], require: [ 'h1' ] } ] ) );
		const r2 = run( 'base', 'base-again' );
		fs.writeFileSync( routesFile, saved );
		check( 'routes: a required element missing from both builds fails', 1, r.code, failing( r, 'status', ( d ) => /div#no-such-element/.test( d.target ) ), summary( r ), true );
		check( 'routes control: a required element both builds render passes', 0, labFree( r2 ), true, summary( r2 ) );
	}
}

// Sol's #422 review: region boxes and changed-pixel counts don't bind a pixel approval. Four changed
// pixels moved elsewhere, or a 16x16 patch recolored inside a changed region, keep both. A pixels row
// with a fingerprint (every changed pixel's position and both colors) approves only its own change.
// Unit cases on synthetic images.
{
	const { pixelFingerprint, matchRow } = await import( path.join( impl, 'diff.mjs' ) );
	if ( typeof pixelFingerprint !== 'function' ) {
		check( 'pixel fingerprint: diff.mjs exports pixelFingerprint', 'pixelFingerprint', 'missing', false, '' );
	} else {
		const img = ( w, h ) => ( { width: w, height: h, data: Buffer.alloc( w * h * 4, 255 ) } );
		const paint = ( im, x0, y0, w, h, rgba ) => {
			const out = { ...im, data: Buffer.from( im.data ) };
			for ( let y = y0; y < y0 + h; y++ ) {
				for ( let x = x0; x < x0 + w; x++ ) {
					out.data.set( rgba, ( y * out.width + x ) * 4 );
				}
			}
			return out;
		};
		const base = img( 1280, 4000 );
		const RED = [ 200, 0, 0, 255 ];
		// The reviewed change: four pixels near the bottom, and a 100x100 block in the footer.
		const four = ( im, x, y ) => paint( paint( im, x, y, 2, 1, RED ), x, y + 1, 2, 1, RED );
		const reviewed = paint( four( base, 10, 3802 ), 400, 3600, 100, 100, RED );
		const fp = pixelFingerprint( base, reviewed );
		const row = { route: 'post', view: '1280x800/light/out', kind: 'pixels', target: '*', fields: [ 'pixels' ], before: '*', after: '*', fingerprint: fp.fingerprint };
		const rec = ( f ) => ( { route: 'post', path: '/post/', view: '1280x800', scheme: 'light', auth: 'out', kind: 'pixels', target: '0,0,1,1', before: '', after: '1 px', fields: [ 'pixels' ], fingerprint: f.fingerprint } );
		check( 'control: a fingerprint row approves its own capture\'s pixel records', 'match', matchRow( row, rec( fp ) ) ? 'match' : 'no match', fp.changed === 10004 );
		const moved = pixelFingerprint( base, paint( four( base, 500, 55 ), 400, 3600, 100, 100, RED ) );
		check( 'pixel fingerprint: the four pixels moved from (10,3802) to (500,55), same count', 'no match', matchRow( row, rec( moved ) ) ? 'match' : 'no match', moved.changed === fp.changed, `${ moved.changed } px changed in both`, true );
		const patch = pixelFingerprint( base, paint( reviewed, 420, 3620, 16, 16, [ 0, 0, 200, 255 ] ) );
		check( 'pixel fingerprint: a 16x16 patch recolored inside the changed block, same count', 'no match', matchRow( row, rec( patch ) ) ? 'match' : 'no match', patch.changed === fp.changed, `${ patch.changed } px changed in both`, true );
		const magenta = pixelFingerprint( base, paint( reviewed, 0, 0, 1280, 800, [ 255, 0, 255, 255 ] ) );
		check( 'pixel fingerprint: a magenta 1280x800 block at 0,0 beside the reviewed change', 'no match', matchRow( row, rec( magenta ) ) ? 'match' : 'no match', true, `${ magenta.changed } px changed`, true );
		check( 'pixel fingerprint: the same images hash the same', fp.fingerprint, pixelFingerprint( base, reviewed ).fingerprint, true );
	}
}

// The ledger still refuses an unsigned row.
{
	const r = run( 'base', 'color', '--ledger', ledgerFile( [ bound( { route: '*', view: '*', kind: '*', target: '*', fields: [ 'pixels' ], before: '*', after: '*', reason: 'no approver', approved_by: '' } ) ] ) );
	check( 'control: a ledger row without approved_by is refused', 2, r.code, /approved_by/.test( r.out ), summary( r ) );
}

server.close();
if ( ! process.env.CR_BASELINE_SELFTEST_DIR ) {
	fs.rmSync( dir, { recursive: true, force: true } );
}
const failed = results.filter( ( r ) => ! r.pass ).length;
console.log( failed ? `\n${ failed } of ${ results.length } checks failed.` : `\nAll ${ results.length } checks passed.` );
process.exitCode = failed ? 1 : 0;
