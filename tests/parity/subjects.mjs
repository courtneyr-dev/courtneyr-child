// Parity subjects: what to put in a post, which post format and kind it gets, which node is the root,
// which nodes to key and compare, and which coverage rows it covers.
//
// A subject's content is either `markup` (block markup, used as is) or `block` + `attributes` (+
// `inner`, `wrap`), which the run builds with wp.blocks.createBlock() and serializes in the editor, so
// static blocks get valid saved markup by construction. Every subject sits in a constrained Group with
// class parity-subject.
//
// `root` selects the subject's root inside that Group. When matches are nested (a server-rendered block
// inside its editor wrapper), the innermost one is the root. `keys` name more nodes to compare, each a
// selector that must match exactly one node inside the root on both sides. `sources` record the files a
// subject is built from; the pull-request job doesn't narrow by them (lib/select.mjs runs every subject
// for any render-affecting change).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_DATE } from './lib/seed.mjs';

const HERE = path.dirname( fileURLToPath( import.meta.url ) );
const REPO = path.resolve( HERE, '..', '..' );
const { environments } = await import( path.join( REPO, 'storybook', 'recipes.mjs' ) );


const slugify = ( id ) => `parity-${ id.replace( /[^a-z0-9]+/gi, '-' ).toLowerCase() }`.slice( 0, 180 );
const blockClass = ( name ) => ( name.startsWith( 'core/' ) ? `wp-block-${ name.slice( 5 ) }` : `wp-block-${ name.replace( '/', '-' ) }` );

const P = ( text ) => [ 'core/paragraph', { content: text } ];
const LINK_P = P( 'Parity paragraph with <a href="#parity">a link</a> in it.' );
const H = ( text, level = 2 ) => [ 'core/heading', { content: text, level } ];

// Core blocks the theme styles: how to build one, where its root is, and which nodes to key.
const CORE = {
	'core/group': { inner: [ H( 'Parity heading' ), LINK_P ], attributes: { layout: { type: 'constrained' } }, keys: { heading: ':scope > h2', paragraph: ':scope > p', link: ':scope > p > a' } },
	'core/button': { attributes: { text: 'Parity button' }, wrap: [ 'core/buttons', {} ], keys: { link: '.wp-block-button__link' } },
	'core/paragraph': { attributes: { content: 'Parity paragraph with <a href="#parity">a link</a>.' }, root: 'p', keys: { link: 'a' } },
	'core/heading': { attributes: { content: 'Parity heading', level: 2 }, root: 'h2' },
	'core/separator': { attributes: {}, root: 'hr' },
	'core/quote': { inner: [ P( 'Quoted words that run long enough to wrap onto a second line at the narrow viewport.' ) ], attributes: { citation: 'A. Person' }, keys: { text: ':scope > p', cite: 'cite' } },
	'core/site-title': { attributes: { level: 0 }, keys: { link: 'a' } },
	'core/search': { attributes: { label: 'Search', buttonText: 'Search', showLabel: false }, keys: { input: 'input', button: 'button' } },
	'core/image': { attributes: { url: '/wp-content/uploads/parity/parity.png', alt: 'Striped test card', width: '400px' }, keys: { img: 'img' } },
	'core/gallery': { attributes: { linkTo: 'none' }, inner: [ [ 'core/image', { url: '/wp-content/uploads/parity/parity.png', alt: 'Striped test card one' } ], [ 'core/image', { url: '/wp-content/uploads/parity/parity.png', alt: 'Striped test card two' } ] ] },
	'core/list': { attributes: {}, inner: [ [ 'core/list-item', { content: 'First item' } ], [ 'core/list-item', { content: 'Second item with <a href="#parity">a link</a>' } ] ], keys: { first: 'li:first-child', link: 'a' } },
	'core/code': { attributes: { content: 'const parity = true;' }, keys: { code: 'code' } },
	'core/preformatted': { attributes: { content: 'Preformatted text\n  with an indented line' } },
	'core/cover': { attributes: { url: '/wp-content/uploads/parity/parity.png', dimRatio: 50, minHeight: 240 }, inner: [ P( 'Words on a cover.' ) ], keys: { text: 'p' } },
	'core/post-excerpt': { attributes: {}, excerpt: 'A short handwritten excerpt that runs long enough to wrap at the narrow viewport and test truncation styles.' },
	'core/post-terms': { attributes: { term: 'category' }, keys: { first: 'a:first-of-type' } },
	'core/pullquote': { attributes: { value: 'Words pulled from the post.', citation: 'A. Person' }, keys: { cite: 'cite' } },
	'core/post-template': { attributes: {}, inner: [ [ 'core/post-title', { isLink: true } ] ], wrap: [ 'core/query', { query: { perPage: 2, pages: 0, offset: 0, postType: 'post', order: 'asc', orderBy: 'date', inherit: false } } ] },
};

// Plugin blocks: the kind of post each one belongs in (Post Kinds cards read their post's kind).
const PLUGIN_KIND = ( name ) => {
	const m = /^post-kinds-indieweb\/([a-z]+)-(card|detail|dashboard|feed|item)$/.exec( name );
	return m ? { venue: 'checkin', checkins: 'checkin', collection: 'collection', comic: 'comics' }[ m[ 1 ] ] || m[ 1 ] : 'article';
};
// The format Post Formats for Block Themes assigns each kind on save (PFBT_Post_Kinds_Integration::
// init_mappings()). A subject asks for that format explicitly, and the seed refuses any other result.
const KIND_FORMAT = { note: 'aside', reply: 'aside', like: 'aside', repost: 'aside', favorite: 'aside', rsvp: 'aside', bookmark: 'link', photo: 'image', watch: 'video', video: 'video', listen: 'audio', checkin: 'status', eat: 'status', drink: 'status', mood: 'status', play: 'status', read: 'status', jam: 'status', wish: 'status', acquisition: 'status' };
const formatFor = ( kind ) => KIND_FORMAT[ kind ] || 'standard';

const subjects = [];
const add = ( s ) => subjects.push( { format: 'standard', postKind: 'article', keys: {}, masks: [], sources: [], covers: [], ...s, slug: slugify( s.id ) } );

// 1. Recipe entries that render in post content (storybook/recipes.mjs).
for ( const fx of environments.t269.fixtures ) {
	if ( fx.in === 'template' || fx.empty || ! ( fx.block || fx.pattern ) || fx.caps ) continue;
	if ( fx.block ) {
		const attrs = fx.attrs ? ` ${ JSON.stringify( fx.attrs ) }` : '';
		add( { id: fx.id, markup: `<!-- wp:${ fx.block }${ attrs } /-->`, root: `.${ blockClass( fx.block ) }`, sources: [ `blocks/${ fx.block.split( '/' )[ 1 ] }/**`, ...( fx.sources || [] ) ], covers: [ `block:${ fx.block }` ] } );
	} else {
		add( { id: fx.id, markup: `<!-- wp:pattern {"slug":"${ fx.pattern }"} /-->`, root: ':scope', sources: [ `patterns/${ fx.pattern.split( '/' )[ 1 ] }.php` ], covers: [ `pattern:${ fx.pattern }` ] } );
	}
}

// term-chips renders its chips inside the post-terms markup; key the first chip by its own class.
for ( const s of subjects.filter( ( x ) => x.id.startsWith( 'block-term-chips' ) ) ) {
	s.root = '.wp-block-post-terms.cr-term-chips';
	s.keys = { chip: '.cr-term-chip:first-of-type' };
}

const postGlyph = subjects.find( ( s ) => s.id === 'block-post-glyph--blog' );
if ( postGlyph ) {
	postGlyph.root = '.media-glyph[data-cr-card-glyph]';
	postGlyph.keys = { icon: 'svg > use' };
}

// 2. Child blocks that recipes don't place in content.
add( { id: 'block-key-takeaways', block: 'courtneyr/key-takeaways', attributes: {}, inner: [ [ 'core/list', {}, [ [ 'core/list-item', { content: 'First takeaway' } ], [ 'core/list-item', { content: 'Second takeaway' } ] ] ] ], root: '.wp-block-courtneyr-key-takeaways', sources: [ 'blocks/key-takeaways/**' ], covers: [ 'block:courtneyr/key-takeaways' ] } );

// 3. Format and kind subjects: the same block under the aside scrap and under kind wrappers, so the
// editor's mirror of the format class and wrapper is checked against the front.
add( { id: 'format-aside-note--term-chips', markup: '<!-- wp:courtneyr/term-chips /-->', format: 'aside', postKind: 'note', root: '.wp-block-post-terms.cr-term-chips', keys: { chip: '.cr-term-chip:first-of-type' }, sources: [ 'blocks/term-chips/**', 'assets/css/cr-post-kinds.css' ], smoke: true, expectWrapper: true } );
add( { id: 'format-aside-note--paragraph', block: 'core/paragraph', attributes: { content: 'An aside with <a href="#parity">a link</a> in the margin note.' }, format: 'aside', postKind: 'note', root: 'p', keys: { link: 'a' }, sources: [ 'assets/css/cr-post-kinds.css' ], expectWrapper: true } );
add( { id: 'format-status-note--paragraph', block: 'core/paragraph', attributes: { content: 'A status with <a href="#parity">a link</a>.' }, format: 'status', postKind: 'note', root: 'p', keys: { link: 'a' }, sources: [ 'assets/css/cr-post-kinds.css' ] } );
add( { id: 'format-quote-quote--quote', block: 'core/quote', attributes: { citation: 'A. Person' }, inner: [ P( 'A quote post holding a quote block.' ) ], format: 'quote', postKind: 'quote', root: '.wp-block-quote', keys: { text: ':scope > p', cite: 'cite' }, sources: [ 'assets/css/cr-post-kinds.css' ] } );

// 4. Block styles on core blocks, one subject per style, built from CORE. The style list is the
// coverage manifest's (static parse plus the registry at boot), so a new style gets a subject here
// as soon as it is registered, when its block has a CORE entry.
export function styleSubject( block, style ) {
	const t = CORE[ block ];
	if ( ! t ) return null;
	const cls = `is-style-${ style }`;
	const headerSearch = block === 'core/search' && style === 'cr-header-search';
	return {
		id: `style-${ block.replace( '/', '-' ) }--${ style }`,
		block,
		attributes: headerSearch
			? { label: 'Search the site', showLabel: false, placeholder: 'Search…', buttonText: 'Search', buttonPosition: 'no-button', className: `site-header__search ${ cls }` }
			: { ...t.attributes, className: cls },
		inner: t.inner,
		wrap: t.wrap,
		root: `${ t.root || `.${ blockClass( block ) }` }.${ cls }`,
		keys: headerSearch ? { input: 'input' } : t.keys || {},
		...( t.excerpt ? { excerpt: t.excerpt } : {} ),
		covers: [ `style:${ block }/${ style }` ],
	};
}

const STYLE_FILE = path.join( HERE, 'coverage', 'styles.json' );
// coverage/styles.json is the style list the last run read from WordPress; generate.mjs --runtime writes it.
// Missing lists would silently shrink the run; refuse instead.
const need = ( f ) => {
	if ( ! fs.existsSync( f ) ) throw new Error( `${ path.relative( REPO, f ) } is missing; run node tests/parity/coverage/generate.mjs --deps <deps> --runtime <provenance.json> --write` );
	return JSON.parse( fs.readFileSync( f, 'utf8' ) );
};
const knownStyles = need( STYLE_FILE ).styles;
const EXAMPLES = path.join( HERE, 'coverage', 'plugin-examples.json' );
const pluginBlocks = need( EXAMPLES ).blocks;
for ( const id of knownStyles ) {
	const [ ns, name, ...rest ] = id.split( '/' );
	const block = `${ ns }/${ name }`;
	const style = rest.join( '/' );
	const s = styleSubject( block, style );
	if ( s ) {
		add( { ...s, sources: [ 'inc/**', 'assets/css/**' ], ...( s.id === 'style-core-quote--pfbt-quote' ? { isolateArticleCornerStar: true } : {} ) } );
	} else if ( pluginBlocks[ block ] ) {
		// A style on a plugin card: the card's example, with the style's class, in a post of its kind.
		const cls = `is-style-${ style }`;
		add( {
			id: `style-${ block.replace( '/', '-' ) }--${ style }`,
			block,
			attributes: { ...pluginBlocks[ block ].attributes, className: cls },
			inner: pluginBlocks[ block ].inner,
			postKind: PLUGIN_KIND( block ),
			format: formatFor( PLUGIN_KIND( block ) ),
			root: `.${ blockClass( block ) }.${ cls }`,
			sources: [ 'inc/**', 'assets/css/**' ],
			covers: [ `style:${ id }` ],
		} );
	}
}

// 5. Plugin blocks, built from each block.json's example attributes, in a post of the block's kind.
for ( const [ name, ex ] of Object.entries( pluginBlocks ) ) {
	add( {
		id: `plugin-${ name.replace( '/', '-' ) }`,
		block: name,
		attributes: ex.attributes || {},
		inner: ex.inner,
		postKind: PLUGIN_KIND( name ),
		format: formatFor( PLUGIN_KIND( name ) ),
		root: `.${ blockClass( name ) }`,
		sources: [ `inc/**`, 'assets/css/cr-post-kinds.css', 'assets/css/cr-*.css' ],
		covers: [ `block:${ name }` ],
		...( name === 'xfn/relationship-directory' ? {
			isolateArticleCornerStar: true,
			markup: [
				'<!-- wp:xfn/relationship-directory /-->',
				'<!-- wp:html --><p><a href="https://people.example.test/parity-friend" rel="friend">Parity friend</a></p><!-- /wp:html -->',
			].join( '\n' ),
			keys: { search: '.xfn-directory__search-input', friend: '.xfn-directory__link[rel="friend"]', filter: '.xfn-directory__filter-btn.xfn-pill-friend' },
		} : {} ),
		...( name === 'post-kinds-indieweb/wrapped' ? {
			attributes: { kind: 'read', year: Number( SEED_DATE.slice( 0, 4 ) ), metrics: [ 'finished' ], topCount: 0 },
			postKind: '',
			root: '.pkiw-wrapped',
			keys: { metric: '.pkiw-wrapped__value' },
			isolateArticleCornerStar: true,
		} : {} ),
		...( name === 'post-kinds-indieweb/wrapped-strip' ? {
			attributes: { kind: 'read', year: Number( SEED_DATE.slice( 0, 4 ) ) },
			inner: [ P( 'Read the year in books.' ) ],
			keys: { text: 'p' },
		} : {} ),
	} );
}

// The smoke set for the pull-request job: one block, one pattern, one style, one format wrapper.
const SMOKE = new Set( [ 'block-term-chips--category', 'pattern-cr-callout-note', 'style-core-button--cr-cta', 'format-aside-note--term-chips' ] );
for ( const s of subjects ) if ( SMOKE.has( s.id ) ) s.smoke = true;

// A row excluded in coverage/exclusions.json gets no subject: the reason there says why it can't run.
const EXCLUDED = JSON.parse( fs.readFileSync( path.join( HERE, 'coverage', 'exclusions.json' ), 'utf8' ) ).exclusions.map( ( e ) => e.id );
const isExcluded = ( id ) => EXCLUDED.some( ( x ) => x === id || ( x.endsWith( '*' ) && id.startsWith( x.slice( 0, -1 ) ) ) );
const runnable = subjects.filter( ( s ) => ! s.covers.length || ! s.covers.every( isExcluded ) );
subjects.length = 0;
subjects.push( ...runnable );

export { subjects };
