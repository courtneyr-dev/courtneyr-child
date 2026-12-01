// Which subjects a change has to run. A template, part, pattern, theme.json, style variation, CSS, JS,
// PHP file, block, fixture or baseline can change how any subject renders, so any file that isn't on
// the short list of paths that can't affect a render selects every subject. Only a change made of such
// files keeps the run to the smoke set.
//
//   node tests/parity/lib/select.mjs --base <ref>   prints { "all": bool, "count": n, "files": [...] }
//   node tests/parity/lib/select.mjs --expect <all|changed+smoke> --base <ref> --shards <n>
//        prints the pairs merge.mjs has to see: { subjects, viewports, schemes, shards }
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NON_RENDER = [
	// storybook/recipes.mjs defines the child's block and pattern fixtures, so it isn't on this list.
	/^docs\//, /\.md$/i, /^_archive\//, /^_handoffs\//, /^storybook\/(?!recipes\.mjs$)/, /^\.claude\//,
	/^\.github\/(?!workflows\/editor-parity\.yml$)/,
	// Coverage files and the merger stay off this list: coverage decides the subject registry, and the
	// merger decides staleness, which only a full matrix exercises.
	/^tests\/(?!parity\/)/, /^tests\/parity\/selftest\//, /^tests\/parity\/\.gitignore$/,
	// .gitattributes is off this list: the exported theme is a git archive, which honors export-ignore.
	/^(composer\.json|composer\.lock|phpcs\.xml\.dist|stylelint\.config\.mjs|LICENSE|\.gitignore)$/,
	/^tools\/(?!minify-css\.mjs$)/,
	/^[^/]+\.png$/,
];

export const affectsRender = ( file ) => ! NON_RENDER.some( ( re ) => re.test( file ) );

export function changedSelection( files, subjects ) {
	if ( files === null || files.some( affectsRender ) ) return subjects.slice();
	return subjects.filter( ( s ) => s.smoke );
}

// Files changed between base and HEAD, plus uncommitted edits. null when git can't diff (a missing ref):
// the caller then runs everything.
export function changedFiles( repo, base ) {
	try {
		const out = execFileSync( 'git', [ 'diff', '--name-only', `${ base }...HEAD` ], { cwd: repo, encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } );
		const dirty = execFileSync( 'git', [ 'diff', '--name-only', 'HEAD' ], { cwd: repo, encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] } );
		return [ ...new Set( [ ...out.split( '\n' ), ...dirty.split( '\n' ) ].filter( Boolean ) ) ];
	} catch {
		return null;
	}
}

if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) {
	const here = path.dirname( fileURLToPath( import.meta.url ) );
	const repo = path.resolve( here, '..', '..', '..' );
	const args = process.argv.slice( 2 );
	const base = args.includes( '--base' ) ? args[ args.indexOf( '--base' ) + 1 ] : 'origin/main';
	const { subjects } = await import( path.join( here, '..', 'subjects.mjs' ) );
	if ( args.includes( '--expect' ) ) {
		const mode = args[ args.indexOf( '--expect' ) + 1 ];
		const shards = Number( args[ args.indexOf( '--shards' ) + 1 ] );
		const { VIEWPORTS, SCHEMES } = await import( path.join( here, 'capture.mjs' ) );
		let picked = subjects;
		if ( mode !== 'all' ) {
			const chosen = new Map( changedSelection( changedFiles( repo, base ), subjects ).map( ( s ) => [ s.id, s ] ) );
			for ( const s of subjects.filter( ( x ) => x.smoke ) ) chosen.set( s.id, s );
			picked = [ ...chosen.values() ];
		}
		console.log( JSON.stringify( { subjects: picked.map( ( s ) => s.id ).sort(), viewports: Object.keys( VIEWPORTS ), schemes: SCHEMES, shards } ) );
	} else {
		const files = changedFiles( repo, base );
		const picked = changedSelection( files, subjects );
		console.log( JSON.stringify( { all: picked.length === subjects.length, count: picked.length, files: files ?? 'git could not diff' } ) );
	}
}
