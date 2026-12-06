// The commit the Published-page baseline compares a candidate against, for the workflow's plan job.
// A workflow_dispatch run with --base (a branch name or a full SHA) uses that commit, so a queued
// pull request can be proven on main plus the pull request ahead of it. Every other run, and a
// dispatch with an empty base, uses origin/main as checked out. Prints the full SHA. A base that
// can't be fetched or isn't a commit, or that starts with a dash, exits 1 with nothing on stdout:
// it never falls back to main.
//
//   node tests/baseline/ci/resolve-base.mjs --event "$GITHUB_EVENT_NAME" [--base <branch|sha>]
import { spawnSync } from 'node:child_process';

const args = process.argv.slice( 2 );
const arg = ( n ) => {
	const i = args.indexOf( `--${ n }` );
	return i < 0 ? undefined : args[ i + 1 ];
};
const fail = ( msg ) => {
	process.stderr.write( `resolve-base: ${ msg }\n` );
	process.exit( 1 );
};
const git = ( ...a ) => spawnSync( 'git', a, { encoding: 'utf8' } );
const commitOf = ( rev ) => git( 'rev-parse', '--verify', '--quiet', `${ rev }^{commit}` );

const event = arg( 'event' );
const base = ( arg( 'base' ) ?? '' ).trim();
if ( ! event ) {
	fail( '--event is required' );
}

let r;
if ( event !== 'workflow_dispatch' || base === '' ) {
	r = commitOf( 'origin/main' );
	if ( r.status !== 0 ) {
		fail( 'origin/main is not in this clone' );
	}
} else {
	if ( base.startsWith( '-' ) ) {
		fail( `base "${ base }" starts with a dash` );
	}
	// A full SHA already in the clone needs no fetch. Anything else is fetched from origin, so a
	// branch name means origin's branch, never a local one.
	r = /^[0-9a-f]{40}$/.test( base ) ? commitOf( base ) : { status: 1 };
	if ( r.status !== 0 ) {
		const f = git( 'fetch', '-q', '--no-tags', 'origin', base );
		if ( f.status !== 0 ) {
			fail( `can't fetch base "${ base }" from origin: ${ f.stderr.trim() }` );
		}
		r = commitOf( 'FETCH_HEAD' );
		if ( r.status !== 0 ) {
			fail( `base "${ base }" is not a commit` );
		}
	}
}
const sha = r.stdout.trim();
if ( ! /^[0-9a-f]{40}$/.test( sha ) ) {
	fail( `resolved "${ sha }", not a full SHA` );
}
process.stdout.write( `${ sha }\n` );
