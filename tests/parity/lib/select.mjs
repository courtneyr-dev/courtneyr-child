// Which subjects a change has to run. A template, part, pattern, theme.json, style variation, CSS, JS,
// PHP file, block, fixture or baseline can change how any subject renders, so any file that isn't on
// the short list of paths that can't affect a render selects every subject. Only a change made of such
// files keeps the run to the smoke set.
//
//   node tests/parity/lib/select.mjs --base <ref>   prints { "all": bool, "count": n, "files": [...] }
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NON_RENDER = [
	/^docs\//, /\.md$/i, /^_archive\//, /^_handoffs\//, /^storybook\//, /^\.claude\//,
	/^\.github\/(?!workflows\/editor-parity\.yml$)/,
	/^tests\/(?!parity\/)/, /^tests\/parity\/selftest\//, /^tests\/parity\/merge\.mjs$/, /^tests\/parity\/\.gitignore$/,
	/^tests\/parity\/coverage\/(generate\.mjs|exclusions\.json)$/,
	/^(composer\.json|composer\.lock|phpcs\.xml\.dist|stylelint\.config\.mjs|LICENSE|\.gitignore|\.gitattributes)$/,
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
	const files = changedFiles( repo, base );
	const picked = changedSelection( files, subjects );
	console.log( JSON.stringify( { all: picked.length === subjects.length, count: picked.length, files: files ?? 'git could not diff' } ) );
}
