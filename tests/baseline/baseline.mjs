// Published-page baseline: capture what visitors and a logged-in admin see on every route, then diff
// two builds and fail on any difference the intended-change ledger doesn't approve.
//
//   node tests/baseline/baseline.mjs capture --build <label> [--routes a,b] [--views 1280x800,...]
//        [--schemes light,dark,system-dark] [--auth out,in] [--theme-dir <checkout the site serves>]
//        [--fresh]
//   node tests/baseline/baseline.mjs diff <buildA> <buildB> [--base <sha>] [--pr <number>]
//        [--ledger <file>] [--out <report.md>] [--strict-lab] [--partial a,b] [--views|--schemes|--auth ...]
//
// Config (environment): CR_BASELINE_MIN_FREE_GIB (disk floor, default 8), CR_BASE_URL (a local site; tests/routes.mjs refuses a remote host),
// CR_BASELINE_DIR (captures, outside git; --dir overrides), CR_BASELINE_WP (a wp-cli executable for
// the site: the fingerprint's plugin list and the temporary admin), CR_BASELINE_ADMIN_PASS_FILE
// (the temporary admin's password), CR_BASELINE_ADMIN_LOGIN (an existing admin on a site without
// wp-cli, such as CI's Playground), CR_BASELINE_PROVENANCE (a JSON of site versions for the
// fingerprint when there is no wp-cli).
//
// capture (capture.mjs): every route in routes.json x 1280x800, 412x839, 320x800 x light, dark
// (the theme's stored preference), system dark x logged out and logged in as a temporary
// administrator. Pages render natively and offline: requests to other origins are aborted and their
// origins recorded. Each capture keeps every rendered element's box and paint properties (geometry,
// background color and image, each border side, outline, shadow, color, font, opacity), every
// text run's painted background (elementsFromPoint down the stacking order to the first opaque
// fill) and contrast ratio, every keyboard focus stop and what draws it, the outline and ARIA
// snapshot, overflow, font faces and each font's status and fetch time from the served build,
// the theme the stored preference produced, microformats, console errors, bytes and lab LCP and
// CLS, plus a full-page PNG. The fingerprint covers theme files, plugins, WordPress, every route's
// HTML and the bytes of every same-origin stylesheet, script and font; a changed fingerprint
// refuses a resume unless --fresh. The privacy check scans each surface at network idle and on
// every DOM mutation for 5 s.
//
// diff (diff.mjs): refuses (exit 2) unless both builds hold the complete inventory with fresh
// captures, required artifacts and a scoped privacy result, in the same environment. The gate
// compares the structured records exactly and in order; a text run whose contrast fell gets its
// own record naming any 4.5:1 or 3:1 threshold it crossed, hovered text included. Pixels are an
// exact diff: every changed region fails, with a crop. Only nonces and Able Player's generated IDs
// are normalized; feed items are compared by GUID. Old and new element, text and hover lines pair by
// DOM path; each record names the fields that changed. A new text run that can't be paired with one
// old run, when the contrast verdict depends on which, fails as "pairing". Lab LCP is advisory
// unless --strict-lab; CLS fails past +0.02. Exit 1 when any non-advisory difference has no
// matching ledger row (privacy, status, theme-check, font-load, coverage, pairing and ledger can't
// be approved, nor stale-cache: an asset whose bytes changed under the same ver URL). A theme asset
// URL in <head> whose ver moves from one build's style.css version to the other's is reported as
// "version" and passes. --partial compares named routes only, refuses an unknown or empty selection, and is
// labeled a diagnostic.
//
// Ledger rows (intended-changes.json; format and approval rules in README.md here): { binding:
// { base, pr }, route, view, kind, target, fields, before, after, reason, approved_by }. A row is
// active only when binding.base is the commit captured as <buildA> (--base) and binding.pr is
// --pr; other rows are reported as stale and ignored. route globs the route name or path; view
// globs "<viewport>/<scheme>/<auth>"; target, before and after glob the record; fields lists every
// field the row approves, and a record passes only when the row names all the fields it changed.
// Pixels pass only on a capture with an approved structured change, unless the row's view has no
// glob. An active row that matches nothing fails.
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
		const pr = opt( 'pr' );
		if ( ( pr && ! /^[1-9]\d*$/.test( pr ) ) || ( opt( 'base' ) && ! /^[0-9a-f]{7,40}$/i.test( opt( 'base' ) ) ) ) {
			throw new InputError( '--pr takes a pull request number and --base a commit SHA (7 to 40 hex).' );
		}
		const binding = { base: opt( 'base' ), pr: pr ? Number( pr ) : null };
		const { unmatched, md } = diff( { dir, a: args[ 1 ], b: args[ 2 ], routes, shape, ledger, binding, strictLab: args.includes( '--strict-lab' ), partial: opt( 'partial' ) ? opt( 'partial' ).split( ',' ) : null } );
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
