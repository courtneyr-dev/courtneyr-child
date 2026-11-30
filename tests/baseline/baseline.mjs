// Published-page baseline: capture what visitors and a logged-in admin see on every route, then diff
// two builds and fail on any difference the intended-change ledger doesn't approve.
//
//   node tests/baseline/baseline.mjs capture --build <label> [--routes a,b] [--views 1280x800,...]
//        [--schemes light,dark,system-dark] [--auth out,in] [--theme-dir <checkout the site serves>]
//        [--fresh]
//   node tests/baseline/baseline.mjs diff <buildA> <buildB> [--ledger <file>] [--out <report.md>]
//        [--noise <repeat build>|none] [--strict-lab] [--partial a,b] [--views|--schemes|--auth ...]
//
// Config (environment): CR_BASE_URL (a local site; tests/routes.mjs refuses a remote host),
// CR_BASELINE_DIR (captures, outside git; --dir overrides), CR_BASELINE_WP (a wp-cli executable for
// the site: the fingerprint's plugin list and the temporary admin), CR_BASELINE_ADMIN_PASS_FILE
// (the temporary admin's password).
//
// capture (capture.mjs): every route in routes.json x 1280x800, 412x839, 320x800 x light, dark
// (the theme's stored preference), system dark (stored "system" plus prefers-color-scheme) x logged
// out and logged in as a per-run temporary administrator. Pages render natively. Each capture keeps a
// full-page PNG (once the last two of at least 4 screenshots match; pixels that keep changing are
// saved as this capture's alternates), the landmark and heading outline, the ARIA snapshot,
// computed styles for a fixed selector list, every visible text element's style, horizontal
// overflow (document and nested), font faces with font-display and the fonts that painted key text
// (a fallback fails), the theme the stored preference produced (never forced; a mismatch fails), a
// keyboard focus pass over the first 8 Tab stops with the visible indicator's pixel count, structured
// microformats, console errors, CSS/JS/font bytes and file counts, and lab LCP and CLS. Per route:
// the raw head and each single's feed item. Per build: the site feed and the privacy check from
// privacy.json. A fingerprint of theme files, plugins, WordPress, every route's HTML, the browser
// environment and the inventory guards resume: a changed fingerprint refuses unless --fresh.
//
// diff (diff.mjs): refuses (exit 2) unless both builds hold the complete inventory with fresh
// captures, required artifacts and a scoped privacy result, in the same environment. Pixels: a
// pixel differs when a channel moves by more than 24 of 255; it is suppressed only when the
// candidate shows a value the baseline itself showed at that pixel (its alternates, or <A>-repeat
// when that exists and has A's fingerprint), at most 2500 per capture. Each remaining changed
// region is its own difference with before and after crop hashes. Text kinds are compared in
// order; only nonces and Able Player's generated IDs are normalized; feed items are compared by
// GUID, field by field. Lab LCP per route and view is advisory unless --strict-lab; CLS fails past
// +0.02. Writes report.md and report.json under <dir>/diffs/<A>--<B>/. Exit 1 when any difference
// has no matching ledger row (privacy, status, theme-check and font-fallback can't be approved).
// --partial compares named routes only and is labeled a diagnostic.
//
// Ledger rows (intended-changes.json): { route, view, kind, target, before, after, reason,
// approved_by }. route globs the route name or path; view globs "<viewport>/<scheme>/<auth>"; target
// is "x,y,w,h" for pixels (the box must contain the region; before and after glob its crop
// hashes), "<selector>[i] <element>|<property>" for style, the counter for bytes and a glob on the
// line for text kinds. Each row approves only the differences it names.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUTHS, InputError, SCHEMES, VIEWS, baselineDir, here, readJson } from './common.mjs';

export { capture } from './capture.mjs';
export { diff, loadLedger, matchRow } from './diff.mjs';

async function main() {
	const args = process.argv.slice( 2 );
	const opt = ( name, fallback = null ) => {
		const i = args.indexOf( `--${ name }` );
		return i > -1 ? args[ i + 1 ] : fallback;
	};
	const list = ( name, all ) => {
		const out = opt( name ) ? opt( name ).split( ',' ) : all;
		const bad = out.filter( ( x ) => ! all.includes( x ) );
		if ( bad.length ) {
			throw new InputError( `--${ name }: unknown ${ bad.join( ', ' ) }` );
		}
		return out;
	};
	const dir = baselineDir( opt( 'dir' ) );
	const routes = readJson( path.resolve( opt( 'routes-file', path.join( here, 'routes.json' ) ) ) );
	if ( args[ 0 ] === 'capture' ) {
		const { BASE_URL, assertLocalTarget } = await import( '../routes.mjs' );
		assertLocalTarget();
		const build = opt( 'build' );
		if ( ! build || ! /^[\w.-]+$/.test( build ) ) {
			throw new InputError( '--build <label> (letters, digits, dot, dash, underscore)' );
		}
		const { capture } = await import( './capture.mjs' );
		await capture( {
			base: BASE_URL,
			dir,
			build,
			routes,
			only: opt( 'routes' ) ? list( 'routes', routes.map( ( r ) => r.name ) ) : null,
			views: list( 'views', Object.keys( VIEWS ) ),
			schemes: list( 'schemes', SCHEMES ),
			auths: list( 'auth', AUTHS ),
			themeDir: opt( 'theme-dir' ),
			privacySpec: readJson( path.resolve( opt( 'privacy-file', path.join( here, 'privacy.json' ) ) ) ),
			fresh: args.includes( '--fresh' ),
		} );
	} else if ( args[ 0 ] === 'diff' && args[ 1 ] && args[ 2 ] ) {
		const { diff, loadLedger } = await import( './diff.mjs' );
		const ledger = loadLedger( opt( 'ledger', path.join( here, 'intended-changes.json' ) ) );
		const shape = { views: list( 'views', Object.keys( VIEWS ) ), schemes: list( 'schemes', SCHEMES ), auths: list( 'auth', AUTHS ) };
		const { unmatched, md } = diff( { dir, a: args[ 1 ], b: args[ 2 ], routes, shape, ledger, noise: opt( 'noise' ), strictLab: args.includes( '--strict-lab' ), partial: opt( 'partial' ) ? opt( 'partial' ).split( ',' ) : null } );
		if ( opt( 'out' ) ) {
			fs.writeFileSync( opt( 'out' ), md );
		}
		process.exitCode = unmatched.length ? 1 : process.exitCode || 0;
	} else {
		throw new InputError( 'usage: baseline.mjs capture --build <label> [...] | diff <buildA> <buildB> [...]' );
	}
}

// Real paths on both sides: on macOS /tmp is a symlink to /private/tmp, and a plain comparison
// made the CLI exit 0 without running when invoked through the link.
if ( process.argv[ 1 ] && fs.realpathSync( process.argv[ 1 ] ) === fs.realpathSync( fileURLToPath( import.meta.url ) ) ) {
	main().catch( ( e ) => {
		console.error( e instanceof InputError ? e.message : e.stack || e.message );
		process.exitCode = 2;
	} );
}
