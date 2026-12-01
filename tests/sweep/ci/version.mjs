// The stylesheet's release version as the page renders it. style.css's Version and
// COURTNEYR_CHILD_VERSION must agree and be newer than main's, and every branch row that loads
// admin-dark.css must request it with ?ver=<that version>, so a release changes its URL.
//
//   node tests/sweep/ci/version.mjs --main <main's style.css Version> [--root <theme dir>] <branch results.json...>
//
// Exit 1 on a mismatch, an older or equal version, or no row that loads the sheet.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice( 2 );
const r = args.indexOf( '--root' );
const ROOT = r >= 0 ? path.resolve( args.splice( r, 2 )[ 1 ] ) : path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..', '..', '..' );
const i = args.indexOf( '--main' );
const main = i >= 0 ? args.splice( i, 2 )[ 1 ] : null;
const problems = [];
const header = ( fs.readFileSync( path.join( ROOT, 'style.css' ), 'utf8' ).match( /^Version:\s*(\S+)/m ) || [] )[ 1 ];
const constant = ( fs.readFileSync( path.join( ROOT, 'functions.php' ), 'utf8' ).match( /COURTNEYR_CHILD_VERSION',\s*'([^']+)'/ ) || [] )[ 1 ];
const parts = ( v ) => String( v ).split( '.' ).map( Number );
const newer = ( a, b ) => {
	const [ x, y ] = [ parts( a ), parts( b ) ];
	for ( let k = 0; k < Math.max( x.length, y.length ); k++ ) {
		if ( ( x[ k ] || 0 ) !== ( y[ k ] || 0 ) ) {
			return ( x[ k ] || 0 ) > ( y[ k ] || 0 );
		}
	}
	return false;
};
if ( ! header || header !== constant ) {
	problems.push( `style.css Version ${ header } and COURTNEYR_CHILD_VERSION ${ constant } differ` );
}
if ( ! main ) {
	problems.push( "main's version wasn't given (--main)" );
} else if ( ! newer( header, main ) ) {
	problems.push( `${ header } isn't newer than main's ${ main }` );
}
const rows = [];
for ( const file of args ) {
	try {
		rows.push( ...JSON.parse( fs.readFileSync( file, 'utf8' ) ).results );
	} catch ( e ) {
		problems.push( `${ file }: ${ e.message }` );
	}
}
const loads = rows.filter( ( r ) => r.adminDarkScreen && r.mode === 'dark' );
if ( ! loads.length ) {
	problems.push( 'no dark row on an allowlisted screen, so no rendered stylesheet URL to check' );
}
const seen = new Set();
for ( const r of loads ) {
	const href = r.identity?.darkHref;
	const ver = href ? new URL( href, 'http://x' ).searchParams.get( 'ver' ) : null;
	seen.add( ver );
	if ( ver !== header ) {
		problems.push( `${ r.route }: admin-dark.css ${ href ? `requested with ver=${ ver }` : 'not found on the page' }, expected ver=${ header }` );
	}
}
console.log( `version: style.css ${ header }, constant ${ constant }, main ${ main }; ${ loads.length } dark rows load admin-dark.css with ver=${ [ ...seen ].join( ', ' ) }` );
problems.slice( 0, 20 ).forEach( ( p ) => console.log( `  FAIL ${ p }` ) );
process.exit( problems.length ? 1 : 0 );
