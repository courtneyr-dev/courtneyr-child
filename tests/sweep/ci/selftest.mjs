// Self-test for the runner sweep's gate, coverage and version checks. No browser, no WordPress:
// each case feeds a results file to the real CLI and checks its exit code and what it names.
//
//   node tests/sweep/ci/selftest.mjs [--impl <a tests/sweep dir>]
//
// --impl runs the same cases against another copy of the checks (an earlier commit's) to show a
// case failing there. Exit 1 on any miss.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const argv = process.argv.slice( 2 );
const at = argv.indexOf( '--impl' );
const IMPL = at >= 0 ? path.resolve( argv[ at + 1 ] ) : path.resolve( HERE, '..' );
const ROOT = path.resolve( IMPL, '..', '..' );
const FIX = path.join( HERE, 'fixtures' );
const tmp = fs.mkdtempSync( path.join( os.tmpdir(), 'cr-gate-selftest-' ) );
let failed = 0;
const check = ( name, ok, detail ) => {
	console.log( `${ ok ? 'PASS' : 'FAIL' }  ${ name }${ ok ? '' : `\n      ${ detail }` }` );
	failed += ok ? 0 : 1;
};
const file = ( name, data ) => {
	const p = path.join( tmp, name );
	fs.writeFileSync( p, JSON.stringify( data ) );
	return p;
};
const run = ( script, args ) => {
	const r = spawnSync( process.execPath, [ script, ...args ], { encoding: 'utf8' } );
	return { code: r.status, out: `${ r.stdout }${ r.stderr }` };
};
const gate = ( args ) => run( path.join( IMPL, 'ci', 'gate.mjs' ), args );
const row = ( route, failures, extra = {} ) => ( { surface: 'admin-screen', route, path: `/wp-admin/admin.php?page=${ route }`, logged: true, width: 1280, mode: 'forced-colors-dark', status: 200, limits: [], cutoffs: [], failures, review: [], ...extra } );
const results = ( rows ) => ( { meta: {}, results: rows } );
const noWaivers = path.join( FIX, 'no-waivers.json' );

// 1. Search Kinds, run 46550612577: #search-submit hovers at 2.16:1 on the dark canvas and the trace
// names core (its 4%-alpha hover fill). The control, with the theme's dark mode unhooked, has no
// failure there, so the failure is the theme's.
const dark = path.join( FIX, 'search-kinds-dark.json' );
const control = path.join( FIX, 'search-kinds-control.json' );
let r = gate( [ '--set', 'post-kinds-dark', '--baseline', noWaivers, '--control', control, dark ] );
check( 'a failure missing from the control run is theme-owned, whatever the trace names (Search Kinds, 2.16:1)', r.code === 1 && /FAIL theme-owned \(absent from the control run; trace: core\).*#search-submit/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const both = JSON.parse( fs.readFileSync( dark, 'utf8' ) );
const sameInControl = file( 'control-same.json', { ...both, results: both.results.map( ( x ) => ( { ...x } ) ) } );
r = gate( [ '--set', 'post-kinds-dark', '--baseline', noWaivers, '--control', sameInControl, dark ] );
check( 'the same failure in the control at the same ratio isn\'t the theme\'s', r.code === 0 && / 0 theme-owned/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const worse = file( 'control-better.json', { ...both, results: both.results.map( ( x ) => ( { ...x, failures: x.failures.map( ( f ) => ( { ...f, ratio: 3.2 } ) ) } ) ) } );
r = gate( [ '--set', 'post-kinds-dark', '--baseline', noWaivers, '--control', worse, dark ] );
check( 'a failure the control has at a better ratio (3.20 vs 2.16) is the theme\'s', r.code === 1 && /worse than the control's 3\.20:1/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = gate( [ '--set', 'post-kinds-dark', '--baseline', noWaivers, dark ] );
check( 'no control run fails the gate', r.code === 1 && /no control/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const cut = file( 'control-cut.json', results( JSON.parse( fs.readFileSync( control, 'utf8' ) ).results.map( ( x ) => ( { ...x, cutoffs: [ 'Tab cap (5000) hit before focus cycled' ] } ) ) ) );
r = gate( [ '--set', 'post-kinds-dark', '--baseline', noWaivers, '--control', cut, dark ] );
check( 'a control cut short fails the gate for that screen', r.code === 1 && /control incomplete/.test( r.out ), r.out.trim().slice( 0, 400 ) );

// 1b. A page that carries none of the theme's admin dark mode runs the same code in both runs: a
// failure only one run caught there is timing (run 46555667965 caught a different menu item on
// wpseo_page_support each time). With admin-dark.css on the page the control rule applies.
const menu = ( sheets, extra = {} ) => results( [ { ...row( 'wpseo_page_support', [ { check: 'focus-visible', sc: '2.4.7', selector: '#collapse-button', note: 'nothing changes on focus (screenshots match)', owner: 'plugin:wordpress-seo', state: 'focus' } ] ), mode: 'dark', adminDarkScreen: false, adminScheme: null, themeSheets: sheets, ...extra } ] );
const quiet = file( 'quiet-control.json', results( [ { ...row( 'wpseo_page_support', [] ), mode: 'dark', adminDarkScreen: false, adminScheme: null, themeSheets: [] } ] ) );
r = gate( [ '--set', 'dark-full', '--baseline', noWaivers, '--control', quiet, file( 'theme-free.json', menu( [] ) ) ] );
check( 'on a page with none of the theme\'s admin CSS, a failure only one run caught isn\'t the theme\'s', r.code === 0 && / 0 theme-owned/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = gate( [ '--set', 'dark-full', '--baseline', noWaivers, '--control', quiet, file( 'theme-on.json', menu( [ '/wp-content/themes/courtneyr-child/assets/css/admin-dark.css' ], { adminDarkScreen: true, adminScheme: 'dark' } ) ) ] );
check( 'the same failure on a page that loads admin-dark.css, absent from the control, is the theme\'s', r.code === 1 && /FAIL theme-owned \(absent from the control run/.test( r.out ), r.out.trim().slice( 0, 400 ) );

// 2. A waiver covers its screens, its cause and its ratio, nothing wider. The 7eef8b8 baseline waived
// core's unowned font-library text at 1.25:1; on Themes at 1.01:1 with other colors it admitted it.
const fontRow = ( route, ratio, fg ) => row( route, [ { check: 'axe:color-contrast', sc: '1.4.3', selector: '._9745ffa515d864cf__text', ratio, fg, bg: '#000000', owner: 'core', ownerUnresolved: true } ] );
const waivers = file( 'waivers.json', { groups: { 'rerun-84 unowned core': { set: 'rerun-84', class: 'unowned', owner: 'core', reason: 'self-test', rows: [ { mode: 'forced-colors-dark', check: 'axe:color-contrast', selector: '._9745ffa515d864cf__text', screens: [ 'font-library' ], cause: '#1e1e1e on #000000', ratio: 1.25 } ] } } } );
const themes = file( 'themes.json', results( [ fontRow( 'themes', 1.01, '#0b0b0b' ) ] ) );
r = gate( [ '--set', 'rerun-84', '--baseline', waivers, '--control', themes, themes ] );
check( 'a waiver for font-library doesn\'t cover the same element on Themes at 1.01:1 with other colors', r.code === 1 && /FAIL unowned, no waiver .*themes/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const lower = file( 'font-lower.json', results( [ fontRow( 'font-library', 1.1, '#1e1e1e' ) ] ) );
r = gate( [ '--set', 'rerun-84', '--baseline', waivers, '--control', lower, lower ] );
check( 'a waiver doesn\'t cover its own screen at a worse ratio (1.10 vs 1.25)', r.code === 1 && /worse than the waived 1\.25:1/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const recolored = file( 'font-recolored.json', results( [ fontRow( 'font-library', 1.25, '#202020' ) ] ) );
r = gate( [ '--set', 'rerun-84', '--baseline', waivers, '--control', recolored, recolored ] );
check( 'a waiver doesn\'t cover its own screen with another cause (other colors)', r.code === 1 && /isn't the waived/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const exact = file( 'font-exact.json', results( [ fontRow( 'font-library', 1.25, '#1e1e1e' ) ] ) );
r = gate( [ '--set', 'rerun-84', '--baseline', waivers, '--control', exact, exact ] );
check( 'a waiver covers its own screen, cause and ratio', r.code === 0, r.out.trim().slice( 0, 400 ) );
const datedWaivers = JSON.parse( fs.readFileSync( waivers, 'utf8' ) );
for ( const [ expires, code, expected ] of [
	[ new Date().toISOString().slice( 0, 10 ), 0, /0 unowned without a waiver/ ],
	[ '2000-01-15', 1, /waiver expired on 2000-01-15 UTC/ ],
	[ '2027-02-30', 1, /invalid waiver expiry/ ],
] ) {
	datedWaivers.groups['rerun-84 unowned core'].rows[0].expires = expires;
	const dated = file( 'dated-waivers.json', datedWaivers );
	r = gate( [ '--set', 'rerun-84', '--baseline', dated, '--control', exact, exact ] );
	check( `a dated waiver checked through ${ expires } gives exit ${ code }`, r.code === code && expected.test( r.out ), r.out.trim().slice( 0, 400 ) );
}

const proven = ( r, identity = {} ) => ( {
	...r,
	identity: { url: r.path, wpwrap: true, loggedIn: true, adminpage: `toplevel_page_${ r.route }`, ...identity },
} );
const quietFont = file( 'font-quiet.json', results( [ proven( row( 'font-library', [] ) ) ] ) );
const strictWaivers = ( baseline, both ) => gate( [ '--set', 'rerun-84', '--baseline', baseline, '--fail-unused', '--control', both, both ] );
r = strictWaivers( waivers, quietFont );
check( 'strict waiver check rejects a row on a fully compared screen with no matching finding', r.code === 1 && /unused waiver .*matched no finding/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = gate( [ '--set', 'rerun-84', '--baseline', waivers, '--gone', '--control', quietFont, quietFont ] );
check( 'diagnostic mode reports a gone waiver without failing', r.code === 0 && /1 waivers with a screen nothing matched/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const login = file( 'font-login.json', results( [ proven( row( 'font-library', [] ), { url: '/wp-login.php' } ) ] ) );
r = strictWaivers( waivers, login );
check( 'strict waiver check refuses an unverified screen without declaring its waiver unused', r.code === 1 && /screens not compared: font-library/.test( r.out ) && ! /unused waiver/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const sharedWaiver = JSON.parse( fs.readFileSync( waivers, 'utf8' ) );
sharedWaiver.groups['rerun-84 unowned core'].rows[0].screens.push( 'themes' );
const shared = file( 'waivers-shared.json', sharedWaiver );
r = strictWaivers( shared, quietFont );
check( 'strict waiver check refuses a partial sweep of a shared waiver', r.code === 1 && /screens not compared: themes/.test( r.out ) && ! /unused waiver/.test( r.out ), r.out.trim().slice( 0, 400 ) );
const sharedResults = file( 'font-shared.json', results( [ proven( fontRow( 'font-library', 1.25, '#1e1e1e' ) ), proven( row( 'themes', [] ) ) ] ) );
r = strictWaivers( shared, sharedResults );
check( 'strict waiver check keeps a row that matches one of two compared screens', r.code === 0, r.out.trim().slice( 0, 400 ) );

// 3. Page identity. A followed login redirect answers 200: the final URL, the admin shell, the
// logged-in toolbar and the screen id must match the screen asked for.
const PK = [ 'post-kinds-for-indieweb-in-block-themes', 'post-kinds-indieweb-apis', 'post-kinds-indieweb-import', 'post-kinds-indieweb-webhooks', 'post-kinds-indieweb-quick-post', 'post-kinds-indieweb-syndication', 'post-kinds-indieweb-checkins', 'edit-tags-taxonomy=kind', 'edit-tags-taxonomy=pkiw_venue' ];
const screenOf = ( s ) => ( s.startsWith( 'edit-tags-' ) ? { path: `/wp-admin/edit-tags.php?taxonomy=${ s.split( '=' )[ 1 ] }`, adminpage: 'edit-tags-php' } : { path: `/wp-admin/admin.php?page=${ s }`, adminpage: `toplevel_page_${ s }` } );
const good = ( s ) => ( { url: screenOf( s ).path, wpwrap: true, loggedIn: true, adminpage: screenOf( s ).adminpage } );
// The set's nine screens, all as asked for except the import screen, whose identity is given.
const page = ( identity ) => file( `ident-${ Math.random().toString( 36 ).slice( 2 ) }.json`, results( PK.map( ( s ) => ( { ...row( s, [] ), path: screenOf( s ).path, mode: 'dark', identity: s === 'post-kinds-indieweb-import' ? identity : good( s ) } ) ) ) );
const ident = ( url, extra = {} ) => ( { ...good( 'post-kinds-indieweb-import' ), url, ...extra } );
const coverage = ( f ) => run( path.join( IMPL, 'ci', 'coverage.mjs' ), [ '--set', 'post-kinds-dark', f ] );
r = coverage( page( ident( '/wp-login.php?redirect_to=%2Fwp-admin%2Fadmin.php%3Fpage%3Dpost-kinds-indieweb-import&reauth=1', { wpwrap: false, loggedIn: false, adminpage: null } ) ) );
check( 'a login page that answered 200 isn\'t the screen: coverage fails it', r.code === 1 && /wrong page: landed on \/wp-login\.php/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = coverage( page( ident( '/wp-admin/admin.php?page=post-kinds-indieweb-import', { adminpage: 'toplevel_page_post-kinds-indieweb-apis' } ) ) );
check( 'the right URL with another screen id fails coverage', r.code === 1 && /admin screen id/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = coverage( page( ident( '/wp-admin/admin.php?page=post-kinds-indieweb-import', { loggedIn: false } ) ) );
check( 'the right screen without the logged-in toolbar fails coverage', r.code === 1 && /not logged in/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = coverage( page( undefined ) );
check( 'a row with no identity recorded fails coverage', r.code === 1 && /no page identity/.test( r.out ), r.out.trim().slice( 0, 400 ) );
r = coverage( page( ident( '/wp-admin/admin.php?page=post-kinds-indieweb-import' ) ) );
check( 'the screen asked for, logged in, with its screen id, passes coverage', r.code === 0, r.out.trim().slice( 0, 400 ) );

// 4. The release version as rendered: both version fields newer than main's, and the sheet's ?ver=.
const darkRow = ( ver ) => file( `ver-${ ver }.json`, results( [ { ...row( 'post-kinds-indieweb-import', [] ), mode: 'dark', adminDarkScreen: true, identity: { darkHref: `http://127.0.0.1:9400/wp-content/themes/courtneyr-child/assets/css/admin-dark.css?ver=${ ver }` } } ] ) );
const head = ( fs.readFileSync( path.join( ROOT, 'style.css' ), 'utf8' ).match( /^Version:\s*(\S+)/m ) || [] )[ 1 ];
r = run( path.join( HERE, 'version.mjs' ), [ '--main', '0.7.190', '--root', ROOT, darkRow( head ) ] );
check( `this build's version (${ head }) is newer than main's 0.7.190 and is the rendered ?ver=`, r.code === 0, r.out.trim().slice( 0, 400 ) );
r = run( path.join( HERE, 'version.mjs' ), [ '--main', '0.7.190', '--root', ROOT, darkRow( '0.7.190' ) ] );
check( 'a rendered ?ver= that isn\'t this build\'s version fails', r.code === 1 && /requested with ver=0\.7\.190/.test( r.out ), r.out.trim().slice( 0, 400 ) );

fs.rmSync( tmp, { recursive: true, force: true } );
console.log( `gate self-test (${ path.relative( process.cwd(), IMPL ) || '.' }): ${ failed ? `${ failed } failed` : 'all passed' }` );
process.exit( failed ? 1 : 0 );
