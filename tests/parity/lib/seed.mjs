// Seed one published post per subject over REST, from block markup the block editor itself builds and
// serializes. Each post's format and kind are set explicitly and read back; a subject whose stored
// values differ from what it asked for is refused.
//
// Every post gets a fixed publish date: a block that prints its post's date (a watched date, a weather
// log's day) then renders the same on every day the matrix runs, so a recorded gap still matches. The
// dates are one minute apart in subject-id order, all on SEED_DATE's day, so a block that lists posts
// (a post template) sorts them the same way every run; one shared timestamp left the order to chance.
// The first post is a minute past SEED_DATE: Post Kinds moves a sleep post to noon itself, so noon stays
// unique. A post stored on another day is refused; a plugin's own time of day on SEED_DATE's day is kept.
export const SEED_DATE = '2026-11-15T12:00:00';
// One post at a time, in subject-id order: a fresh site then hands every subject the same post ID on
// every run. Several blocks seed their tilt, paper or ink from the post ID (Stamps\seed( id, title )),
// so IDs handed out in a race moved the quote note and the aside scrap between attempts.
export const SEED_CONCURRENCY = 1;
export const seedDates = ( ids ) => Object.fromEntries( ids.slice().sort().map( ( id, i ) => [ id, new Date( Date.parse( `${ SEED_DATE }Z` ) + ( i + 1 ) * 60000 ).toISOString().slice( 0, 19 ) ] ) );

export async function seed( browser, url, storageState, subjects ) {
	const ctx = await browser.newContext( { storageState } );
	ctx.setDefaultTimeout( 120000 );
	const page = await ctx.newPage();
	try {
		await page.goto( `${ url }/wp-admin/post-new.php` );
		await page.waitForFunction( () => window.wp?.blocks?.getBlockTypes?.().length > 50 && window.wp?.apiFetch );
		const payload = subjects.slice().sort( ( a, b ) => a.id.localeCompare( b.id ) ).map( ( s ) => ( { id: s.id, slug: s.slug, markup: s.markup, block: s.block, attributes: s.attributes, inner: s.inner, wrap: s.wrap, format: s.format, postKind: s.postKind, excerpt: s.excerpt } ) );
		const dates = seedDates( subjects.map( ( s ) => s.id ) );
		return await page.evaluate( async ( { list, dates, venueDate, concurrency } ) => {
			const kinds = await wp.apiFetch( { path: '/wp/v2/kind?per_page=100&hide_empty=false&_fields=id,slug' } );
			const cats = await wp.apiFetch( { path: '/wp/v2/categories?per_page=100&_fields=id,slug' } );
			const catIds = cats.filter( ( c ) => [ 'wordpress', 'accessibility', 'indieweb' ].includes( c.slug ) ).map( ( c ) => c.id );
			const build = ( [ name, attrs, inner ] ) => wp.blocks.createBlock( name, attrs || {}, ( inner || [] ).map( build ) );
			const out = {};
			// SEED_CONCURRENCY at a time, in list order.
			const one = async ( s ) => {
				const date = dates[ s.id ];
				try {
					let blocks;
					if ( s.markup ) {
						blocks = wp.blocks.parse( s.markup );
					} else {
						if ( ! wp.blocks.getBlockType( s.block ) ) throw new Error( `block ${ s.block } is not registered` );
						let attributes = s.attributes;
						if ( s.block === 'post-kinds-indieweb/venue-detail' && ! attributes?.venueId ) {
							const venue = await wp.apiFetch( { path: '/wp/v2/pkiw_venue', method: 'POST', data: { name: 'Parity venue', slug: 'parity-venue' } } );
							if ( ! Number.isInteger( venue.id ) || venue.id < 1 ) throw new Error( 'venue seed returned no term ID' );
							const checkin = kinds.find( ( k ) => k.slug === 'checkin' );
							if ( ! checkin ) throw new Error( 'checkin kind missing from venue seed' );
							const visit = await wp.apiFetch( {
								path: '/wp/v2/posts',
								method: 'POST',
								data: {
									title: 'Parity venue check-in',
									slug: 'parity-venue-check-in',
									status: 'publish',
									date: venueDate,
									kind: [ checkin.id ],
									pkiw_venue: [ venue.id ],
								},
							} );
							if ( visit.status !== 'publish' || ! visit.kind?.includes( checkin.id ) || ! visit.pkiw_venue?.includes( venue.id ) ) {
								throw new Error( 'venue check-in seed lost its status, kind, or term' );
							}
							attributes = { ...attributes, venueId: venue.id, showCheckins: true };
						}
						let b = build( [ s.block, attributes, s.inner ] );
						if ( s.wrap ) b = wp.blocks.createBlock( s.wrap[ 0 ], s.wrap[ 1 ] || {}, [ b ] );
						blocks = [ b ];
					}
					const group = wp.blocks.createBlock( 'core/group', { className: 'parity-subject', layout: { type: 'constrained' } }, blocks );
					const content = wp.blocks.serialize( [ group ] );
					const kind = kinds.find( ( k ) => k.slug === s.postKind );
					if ( s.postKind && ! kind ) throw new Error( `kind term ${ s.postKind } does not exist` );
					const post = await wp.apiFetch( { path: '/wp/v2/posts', method: 'POST', data: { title: s.id, slug: s.slug, status: 'publish', date, content, format: s.format, categories: catIds, ...( s.excerpt ? { excerpt: s.excerpt } : {} ), ...( kind ? { kind: [ kind.id ] } : {} ) } } );
					const back = await wp.apiFetch( { path: `/wp/v2/posts/${ post.id }?context=edit&_fields=id,format,kind,link,date` } );
					const storedKind = kinds.find( ( k ) => k.id === ( back.kind || [] )[ 0 ] )?.slug || '';
					const entry = { id: back.id, link: back.link, format: back.format, kind: storedKind };
					if ( back.format !== s.format || storedKind !== ( s.postKind || '' ) ) entry.error = `seeded format/kind ${ back.format }/${ storedKind }, asked for ${ s.format }/${ s.postKind }`;
					if ( String( back.date ).slice( 0, 10 ) !== date.slice( 0, 10 ) ) entry.error = `seeded date ${ back.date }, asked for ${ date }`;
					entry.date = back.date;
					out[ s.id ] = entry;
				} catch ( e ) {
					out[ s.id ] = { error: `seed: ${ e.message }` };
				}
			};
			let next = 0;
			await Promise.all( Array.from( { length: concurrency }, async () => {
				while ( next < list.length ) await one( list[ next++ ] );
			} ) );
			return out;
		}, { list: payload, dates, venueDate: SEED_DATE, concurrency: SEED_CONCURRENCY } );
	} finally {
		await ctx.close();
	}
}
