// Run on the same seeded Watch document as the saved screenshot, on each captured view.
// Layout comes from the archived fixture theme. Validate paint without scrolling before
// and after the screenshot. Check link hit targets after the other measurements.
// Hit testing cannot see a covering layer with pointer-events: none.
const PATH = '/w0-watch/';
const WANT = [
	{ href: 'https://www.netflix.com/title/80117401', label: 'Netflix' },
	{ href: 'https://www.imdb.com/title/tt2543164', label: 'IMDb' },
	{ href: 'https://www.themoviedb.org/movie/329865', label: 'TMDb' },
];
const ROW = {
	legacy: { row: 'nav.pk-sources--watch', link: 'a.pk-sources__link', absent: '.cr-watch-sources' },
	part: { row: '.cr-watch-sources', link: '.cr-watch-sources__link > a', absent: 'nav.pk-sources--watch' },
};

export async function checkWatch( page, status, layout, { hitTest = false } = {} ) {
	const row = ROW[ layout ];
	if ( ! row || status !== 200 || new URL( page.url() ).pathname !== PATH ) {
		throw new Error( `Watch fixture (${ layout }) answered ${ status } at ${ page.url() }` );
	}
	const fails = [];
	const found = await page.evaluate( ( { row, layout, hitTest } ) => {
		const out = { cards: document.querySelectorAll( 'article.pk-card.k-watch' ).length };
		out.rows = document.querySelectorAll( row.row ).length;
		out.absent = document.querySelectorAll( row.absent ).length;
		const el = document.querySelector( row.row );
		out.links = [];
		out.design = [];
		if ( layout === 'part' && el ) {
			const content = el.closest( 'main.single-post' )?.querySelector( '.single-post__content' );
			if ( ! content || content.contains( el ) || ! ( content.compareDocumentPosition( el ) & Node.DOCUMENT_POSITION_FOLLOWING ) ) {
				out.design.push( 'source row must follow the post content inside the single-post main' );
			}
			if ( el.closest( 'nav, [role~="navigation"]' ) || el.querySelector( 'nav, [role~="navigation"]' ) ) {
				out.design.push( 'source row introduces a navigation landmark' );
			}
			if ( el.querySelector( '.cr-watch-sources__label' )?.textContent.trim() !== 'Watch / find it' ) {
				out.design.push( 'source row is missing the Watch / find it label' );
			}
		}
		for ( const a of el ? el.querySelectorAll( row.link ) : [] ) {
			// The theme sets scroll-behavior: smooth; an instant scroll puts the link in the viewport before it's measured.
			if ( hitTest ) {
				a.scrollIntoView( { block: 'center', behavior: 'instant' } );
			}
			const why = [];
			if ( layout === 'part' ) {
				const target = a.getAttribute( 'target' ) ?? document.querySelector( 'base[target]' )?.target ?? '';
				if ( target && target.toLowerCase() !== '_self' ) {
					out.design.push( `${ a.textContent.trim() } opens outside the current tab` );
				}
				if ( ! a.closest( '.wp-block-button.is-style-cr-button-outline' ) ) {
					out.design.push( `${ a.textContent.trim() } is missing the outline button style` );
				}
			}
			if ( ! a.checkVisibility( { visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true } ) ) {
				why.push( 'checkVisibility' );
			}
			let opacity = 1;
			for ( let n = a; n && n !== document.documentElement; n = n.parentElement ) {
				const cs = getComputedStyle( n );
				opacity *= Number( cs.opacity );
				if ( cs.clipPath && cs.clipPath !== 'none' ) {
					why.push( `clip-path on ${ n.tagName }` );
				}
				if ( cs.clip && cs.clip !== 'auto' ) {
					why.push( `clip on ${ n.tagName }` );
				}
			}
			if ( opacity !== 1 ) {
				why.push( `opacity ${ opacity }` );
			}
			const cs = getComputedStyle( a );
			for ( const c of [ cs.color, cs.webkitTextFillColor ] ) {
				if ( /^rgba\(.*,\s*0\)$/.test( c ) || c === 'transparent' ) {
					why.push( `transparent text ${ c }` );
				}
			}
			const r = a.getBoundingClientRect();
			if ( r.width * r.height <= 0 ) {
				why.push( 'zero area' );
			} else if ( hitTest ) {
				const hit = document.elementFromPoint( r.left + r.width / 2, r.top + r.height / 2 );
				if ( ! hit || ! ( hit === a || a.contains( hit ) ) ) {
					why.push( `covered by ${ hit ? hit.tagName + '.' + hit.className : 'nothing' }` );
				}
			}
			out.links.push( { href: a.getAttribute( 'href' ), label: a.textContent.replace( /\(opens in a new tab\)|↗/g, '' ).trim(), why } );
		}
		return out;
	}, { row, layout, hitTest } );
	fails.push( ...found.design );
	if ( found.cards !== 1 ) {
		fails.push( `${ layout }: ${ found.cards } watch cards, want 1` );
	}
	if ( found.rows !== 1 ) {
		fails.push( `${ layout }: ${ found.rows } ${ row.row }, want 1` );
	}
	if ( found.absent !== 0 ) {
		fails.push( `${ layout }: ${ found.absent } ${ row.absent }, want 0` );
	}
	if ( JSON.stringify( found.links.map( ( l ) => [ l.href, l.label ] ) ) !== JSON.stringify( WANT.map( ( w ) => [ w.href, w.label ] ) ) ) {
		fails.push( `${ layout }: links ${ JSON.stringify( found.links.map( ( l ) => [ l.href, l.label ] ) ) }, want ${ JSON.stringify( WANT.map( ( w ) => [ w.href, w.label ] ) ) }` );
	}
	for ( const l of found.links ) {
		if ( l.why.length ) {
			fails.push( `${ layout }: ${ l.label } isn't shown: ${ l.why.join( ', ' ) }` );
		}
	}
	if ( fails.length ) {
		throw new Error( `Watch fixture failed:\n- ${ fails.join( '\n- ' ) }` );
	}
}
