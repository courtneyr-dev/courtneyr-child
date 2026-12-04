// In-page half of `npm run sweep`. Injected into each document (and the editor canvas iframe)
// as a classic script; defines window.__crSweep. It measures, it never changes the page's
// colors: the only writes are data-cr-sweep-* attributes and one style that turns off
// transitions so a state is measured at its end value.
( function () {
	if ( window.__crSweep ) {
		return;
	}
	const cache = new Map();
	const ctx = document.createElement( 'canvas' ).getContext( '2d' );

	function parse( value ) {
		if ( ! value ) {
			return null;
		}
		if ( cache.has( value ) ) {
			return cache.get( value );
		}
		const v = value.trim().toLowerCase();
		let out = null;
		let m;
		if ( v === 'transparent' ) {
			out = [ 0, 0, 0, 0 ];
		} else if ( ( m = v.match( /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/ ) ) ) {
			const a = m[ 4 ] === undefined ? 1 : m[ 4 ].endsWith( '%' ) ? parseFloat( m[ 4 ] ) / 100 : parseFloat( m[ 4 ] );
			out = [ +m[ 1 ], +m[ 2 ], +m[ 3 ], a ];
		} else if ( ( m = v.match( /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+%?))?\s*\)$/ ) ) ) {
			const a = m[ 4 ] === undefined ? 1 : m[ 4 ].endsWith( '%' ) ? parseFloat( m[ 4 ] ) / 100 : parseFloat( m[ 4 ] );
			out = [ +m[ 1 ] * 255, +m[ 2 ] * 255, +m[ 3 ] * 255, a ];
		} else {
			// oklch(), lab() and friends: let the canvas convert, opaque colors only.
			ctx.clearRect( 0, 0, 1, 1 );
			ctx.fillStyle = '#000';
			ctx.fillStyle = v;
			ctx.fillRect( 0, 0, 1, 1 );
			const d = ctx.getImageData( 0, 0, 1, 1 ).data;
			out = [ d[ 0 ], d[ 1 ], d[ 2 ], d[ 3 ] / 255 ];
		}
		cache.set( value, out );
		return out;
	}
	function composite( top, bottom ) {
		const a = top[ 3 ] + bottom[ 3 ] * ( 1 - top[ 3 ] );
		if ( a === 0 ) {
			return [ 0, 0, 0, 0 ];
		}
		const ch = ( i ) => ( top[ i ] * top[ 3 ] + bottom[ i ] * bottom[ 3 ] * ( 1 - top[ 3 ] ) ) / a;
		return [ ch( 0 ), ch( 1 ), ch( 2 ), a ];
	}
	function lum( c ) {
		const lin = ( x ) => {
			const s = x / 255;
			return s <= 0.04045 ? s / 12.92 : ( ( s + 0.055 ) / 1.055 ) ** 2.4;
		};
		return 0.2126 * lin( c[ 0 ] ) + 0.7152 * lin( c[ 1 ] ) + 0.0722 * lin( c[ 2 ] );
	}
	function ratio( fg, bg ) {
		const f = fg[ 3 ] < 1 ? composite( fg, bg ) : fg;
		const a = lum( f );
		const b = lum( bg );
		return ( Math.max( a, b ) + 0.05 ) / ( Math.min( a, b ) + 0.05 );
	}
	const hex = ( c ) => c ? '#' + c.slice( 0, 3 ).map( ( x ) => Math.round( x ).toString( 16 ).padStart( 2, '0' ) ).join( '' ) + ( c[ 3 ] < 1 ? '/' + c[ 3 ].toFixed( 2 ) : '' ) : null;

	let canvasColor = null;
	function canvas() {
		if ( canvasColor ) {
			return canvasColor;
		}
		const probe = document.createElement( 'div' );
		probe.style.cssText = 'position:absolute;width:1px;height:1px;background:Canvas;';
		document.documentElement.appendChild( probe );
		canvasColor = parse( getComputedStyle( probe ).backgroundColor ) || [ 255, 255, 255, 1 ];
		probe.remove();
		return canvasColor;
	}

	// A background image is either a URL (photo, texture: can't measure), a gradient (ruled paper,
	// grids: each color stop is a candidate background) or the theme's underline, a currentColor
	// gradient a few px tall that never sits behind the text.
	function imageKind( cs ) {
		if ( ! cs.backgroundImage || cs.backgroundImage === 'none' ) {
			return 'none';
		}
		if ( /url\(/.test( cs.backgroundImage ) ) {
			return 'url';
		}
		const sizes = cs.backgroundSize.split( ',' ).map( ( x ) => x.trim().split( /\s+/ ) );
		if ( /^linear-gradient\(/.test( cs.backgroundImage ) && sizes.every( ( [ , h ] ) => h && /px$/.test( h ) && parseFloat( h ) <= 4 ) ) {
			return 'none';
		}
		return 'gradient';
	}
	function stopColors( cs ) {
		return ( cs.backgroundImage.match( /(rgba?\([^)]*\)|color\([^)]*\))/g ) || [] ).map( parse ).filter( Boolean );
	}

	// Background behind `el`'s content, composited up the ancestor chain: { c, stops }. `c` ignores
	// gradients; `stops` is each gradient color stop composited in place (worst case for ruled paper).
	// `skipSelf` measures what sits outside the element (outlines, field borders). Returns null when
	// a URL image, img, video or canvas sits behind the point ("needs review"). `from` names the box
	// whose fill is nearest the text, or the page canvas when nothing fills.
	function behind( el, skipSelf ) {
		const layers = [];
		let node = skipSelf ? el.parentElement : el;
		while ( node && node.nodeType === 1 ) {
			const cs = getComputedStyle( node );
			const op = opacityOf( node );
			// A pseudo-element that covers the box under its content (torn paper, card fills).
			for ( const p of [ '::after', '::before' ] ) {
				const pcs = getComputedStyle( node, p );
				const box = node.getBoundingClientRect();
				if ( pcs.content === 'none' || pcs.content === 'normal' || pcs.position !== 'absolute' || parseInt( pcs.zIndex, 10 ) > 0 ) {
					continue;
				}
				if ( parseFloat( pcs.width ) < box.width * 0.8 || parseFloat( pcs.height ) < box.height * 0.8 ) {
					continue;
				}
				const pc = parse( pcs.backgroundColor );
				if ( pc && pc[ 3 ] > 0 ) {
					layers.push( { c: [ pc[ 0 ], pc[ 1 ], pc[ 2 ], pc[ 3 ] * op ], grad: [], node, pseudo: p } );
				}
			}
			const c = parse( cs.backgroundColor );
			let kind = imageKind( cs );
			if ( kind === 'url' ) {
				// A texture over an opaque fill reads as the fill; anything else is a picture.
				if ( ! ( c && c[ 3 ] >= 1 ) ) {
					return null;
				}
				kind = 'none';
			}
			const layer = { c: c && c[ 3 ] > 0 ? [ c[ 0 ], c[ 1 ], c[ 2 ], c[ 3 ] * op ] : null, grad: kind === 'gradient' ? stopColors( cs ).map( ( g ) => [ g[ 0 ], g[ 1 ], g[ 2 ], g[ 3 ] * op ] ) : [], node };
			if ( layer.c || layer.grad.length ) {
				layers.push( layer );
			}
			if ( layer.c && layer.c[ 3 ] >= 1 ) {
				break;
			}
			node = node.parentElement;
		}
		const r = el.getBoundingClientRect();
		const x = Math.min( Math.max( r.left + Math.min( r.width / 2, 12 ), 0 ), innerWidth - 1 );
		const y = Math.min( Math.max( r.top + r.height / 2, 0 ), innerHeight - 1 );
		for ( const hit of document.elementsFromPoint( x, y ) ) {
			if ( hit === el || el.contains( hit ) || hit.contains( el ) ) {
				continue;
			}
			if ( /^(IMG|VIDEO|CANVAS|PICTURE|IFRAME)$/.test( hit.tagName ) || imageKind( getComputedStyle( hit ) ) === 'url' ) {
				return null;
			}
		}
		// layers[0] is nearest the text. Base: colors only. Stops: one gradient color swapped in.
		const below = ( from ) => {
			let out = canvas();
			for ( let i = layers.length - 1; i >= from; i-- ) {
				if ( layers[ i ].c ) {
					out = composite( layers[ i ].c, out );
				}
			}
			return out;
		};
		const above = ( upto, base ) => {
			let out = base;
			for ( let i = upto - 1; i >= 0; i-- ) {
				if ( layers[ i ].c ) {
					out = composite( layers[ i ].c, out );
				}
			}
			return out;
		};
		const solid = ( c ) => [ c[ 0 ], c[ 1 ], c[ 2 ], 1 ];
		const stops = [];
		layers.forEach( ( l, k ) => l.grad.forEach( ( g ) => stops.push( solid( above( k, composite( g, below( k ) ) ) ) ) ) );
		const nearest = layers.find( ( l ) => l.c );
		// Every layer the measured color composites, nearest first, as evidence: the owner lookup names
		// one declaration, and a translucent top fill hides the backdrop under it.
		const trace = layers.map( ( l ) => `${ selectorFor( l.node ) }${ l.pseudo || '' } ${ l.c ? `rgba(${ l.c.map( ( v, j ) => ( j < 3 ? Math.round( v ) : Math.round( v * 1000 ) / 1000 ) ).join( ',' ) })` : 'gradient' }` );
		return { c: solid( below( 0 ) ), stops, from: nearest ? selectorFor( nearest.node ) + ( nearest.pseudo || '' ) : 'page canvas', trace };
	}
	function opacityOf( el ) {
		let o = 1;
		for ( let n = el; n && n.nodeType === 1; n = n.parentElement ) {
			o *= parseFloat( getComputedStyle( n ).opacity ) || 0;
		}
		return o;
	}
	function isLarge( cs ) {
		const px = parseFloat( cs.fontSize );
		return px >= 24 || ( px >= 18.66 && parseInt( cs.fontWeight, 10 ) >= 700 );
	}
	function visible( el ) {
		const r = el.getBoundingClientRect();
		if ( r.width < 1 || r.height < 1 ) {
			return false;
		}
		const cs = getComputedStyle( el );
		return cs.visibility !== 'hidden' && cs.display !== 'none' && opacityOf( el ) > 0.05 && ! el.closest( '[inert]' );
	}
	// Text a reader sees. A label pushed out of the box with text-indent (the masked wordmark) or
	// shrunk to nothing is not visible text: logo text has no contrast requirement (SC 1.4.3).
	function hasText( el ) {
		if ( ! ( el.innerText || el.value || '' ).trim().length ) {
			return false;
		}
		const cs = getComputedStyle( el );
		const w = el.getBoundingClientRect().width;
		const indent = cs.textIndent.endsWith( '%' ) ? ( parseFloat( cs.textIndent ) / 100 ) * w : parseFloat( cs.textIndent );
		return ! ( Math.abs( indent ) >= w * 0.9 || parseFloat( cs.fontSize ) < 2 );
	}
	function selectorFor( el ) {
		const part = ( n ) => {
			if ( n.id && ! /^\d/.test( n.id ) ) {
				return '#' + CSS.escape( n.id );
			}
			// Generated class names (Emotion's hashed labels, css-<hash>) change between loads.
			const cls = [ ...n.classList ].filter( ( c ) => ! /^(wp-container|wp-elements|is-layout|has-|cr-sweep)/.test( c ) && ! /^[a-f-]+-[a-z0-9]{5,8}$|^css-[a-z0-9]+$/.test( c ) ).slice( 0, 2 );
			return n.tagName.toLowerCase() + cls.map( ( c ) => '.' + CSS.escape( c ) ).join( '' );
		};
		const parts = [];
		for ( let n = el, depth = 0; n && n.nodeType === 1 && depth < 4; n = n.parentElement, depth++ ) {
			parts.unshift( part( n ) );
			if ( n.id && ! /^\d/.test( n.id ) ) {
				break;
			}
		}
		return parts.join( ' > ' );
	}

	// An inactive control (disabled, aria-disabled, in a disabled fieldset) has no contrast
	// requirement for its text or its boundary (SC 1.4.3, 1.4.11): the editor's Publish button
	// before there is anything to publish.
	const inactive = ( el ) => !! ( el.disabled || el.closest( '[aria-disabled="true"], fieldset:disabled' ) );

	const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="menuitem"], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
	const SNAP = [ 'color', 'backgroundColor', 'outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'boxShadow', 'textDecorationLine', 'backgroundSize', 'borderTopColor', 'borderBottomColor', 'borderBottomWidth' ];
	const snapOf = ( n, pseudo ) => {
		const cs = getComputedStyle( n, pseudo || null );
		const o = {};
		SNAP.forEach( ( p ) => ( o[ p ] = cs[ p ] ) );
		return o;
	};

	// The element plus up to three ancestors that wrap it tightly (within 48 px a side): where a
	// search box draws its border or a :focus-within ring.
	function boxChain( el ) {
		const r = el.getBoundingClientRect();
		const chain = [ el ];
		for ( let n = el.parentElement, k = 0; n && k < 3; n = n.parentElement, k++ ) {
			const q = n.getBoundingClientRect();
			if ( r.left - q.left > 48 || q.right - r.right > 48 || r.top - q.top > 48 || q.bottom - r.bottom > 48 ) {
				break;
			}
			chain.push( n );
		}
		return chain;
	}

	// The element and six ancestors: a card that draws the ring with :has(a:focus-visible).
	function ancestors( el ) {
		const out = [];
		for ( let n = el; n && n.nodeType === 1 && out.length < 7; n = n.parentElement ) {
			out.push( n );
		}
		return out;
	}

	function noTransitions() {
		if ( document.getElementById( 'cr-sweep-no-motion' ) ) {
			return;
		}
		const s = document.createElement( 'style' );
		s.id = 'cr-sweep-no-motion';
		s.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important;caret-color:transparent!important}';
		document.head.appendChild( s );
	}

	// Every focusable, visible element gets data-cr-sweep-i in document order, with its resting styles.
	function collect( cap ) {
		noTransitions();
		const out = [];
		let i = 0;
		for ( const el of document.querySelectorAll( FOCUSABLE ) ) {
			if ( i >= cap ) {
				break;
			}
			if ( ! visible( el ) ) {
				continue;
			}
			el.setAttribute( 'data-cr-sweep-i', String( i ) );
			const cs = getComputedStyle( el );
			el.__crSnap = ancestors( el ).map( snapOf );
			el.__crPseudo = [ '::before', '::after' ].map( ( p ) => snapOf( el, p ) );
			const tag = el.tagName.toLowerCase();
			const field = /^(input|select|textarea)$/.test( tag ) && ! /^(checkbox|radio|submit|button|reset|image|range|color|file)$/.test( el.type || '' ) && ! inactive( el );
			const outer = behind( el, true );
			out.push( {
				i,
				tag,
				field,
				link: tag === 'a',
				text: hasText( el ) && ! field && ! inactive( el ) && ! ( tag === 'input' && ! /^(submit|button|reset)$/.test( el.type ) ),
				large: isLarge( cs ),
				selector: selectorFor( el ),
				label: ( el.innerText || el.getAttribute( 'aria-label' ) || el.value || '' ).trim().replace( /\s+/g, ' ' ).slice( 0, 60 ),
				outer: outer && outer.c,
				outerFrom: outer ? outer.from : null,
				stops: outer ? outer.stops : [],
				opacity: opacityOf( el ),
				placeholder: el.getAttribute( 'placeholder' ) ? getComputedStyle( el, '::placeholder' ).color : null,
			} );
			i++;
		}
		return out;
	}

	// Ratio of an element's own text over its own background over what is behind it, given a
	// computed style (from CDP for forced :hover/:visited). `worst` swaps in each gradient stop.
	function stateRatio( info, style ) {
		if ( ! info.outer ) {
			return null;
		}
		const fg = parse( style.color );
		if ( ! fg ) {
			return null;
		}
		const own = parse( style.backgroundColor ) || [ 0, 0, 0, 0 ];
		const f = [ fg[ 0 ], fg[ 1 ], fg[ 2 ], fg[ 3 ] * info.opacity ];
		const bg = composite( own, info.outer );
		let worst = ratio( f, bg );
		if ( own[ 3 ] < 1 ) {
			for ( const s of info.stops ) {
				worst = Math.min( worst, ratio( f, composite( own, s ) ) );
			}
		}
		return { ratio: ratio( f, bg ), worst, fg: hex( f ), bg: hex( bg ), bgFrom: own[ 3 ] > 0 ? 'the element (forced state)' : `${ info.outerFrom } (at rest)` };
	}

	// Where to put the real pointer to hover element `i`: a point on it, after scrolling it into view,
	// that reaches it (nothing on top). { offscreen } when no sample point lands in the viewport (a
	// skip link parked at y -14000 until it is focused); { covered, by } when the points land on
	// another element, named in `by`.
	function hoverPoint( i ) {
		const el = document.querySelector( `[data-cr-sweep-i="${ i }"]` );
		if ( ! el ) {
			return null;
		}
		el.scrollIntoView( { block: 'center', inline: 'nearest' } );
		const r = el.getBoundingClientRect();
		let by = null;
		let inView = 0;
		for ( const [ fx, fy ] of [ [ 0.5, 0.5 ], [ 0.2, 0.5 ], [ 0.8, 0.5 ] ] ) {
			const x = r.left + r.width * fx;
			const y = r.top + r.height * fy;
			if ( x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ) {
				continue;
			}
			inView++;
			const hit = document.elementFromPoint( x, y );
			if ( hit && ( hit === el || el.contains( hit ) ) ) {
				return { x, y };
			}
			by = by || ( hit ? selectorFor( hit ) : null );
		}
		if ( ! inView ) {
			return { offscreen: true, at: [ Math.round( r.left ), Math.round( r.top ) ] };
		}
		return { covered: true, by: by || 'nothing' };
	}

	// Element `i` and every ancestor get data-cr-sweep-h, so the sweep can force :hover on the whole
	// chain, as a real pointer would, when something covers the element.
	function markChain( i ) {
		document.querySelectorAll( '[data-cr-sweep-h]' ).forEach( ( n ) => n.removeAttribute( 'data-cr-sweep-h' ) );
		let k = 0;
		for ( let n = document.querySelector( `[data-cr-sweep-i="${ i }"]` ); n && n.nodeType === 1; n = n.parentElement ) {
			n.setAttribute( 'data-cr-sweep-h', String( k++ ) );
		}
		return k;
	}

	// Text contrast of element `i` as painted now, under the real pointer: its color over its own
	// fill over everything behind it, all read live, so a :hover fill on the link or on an ancestor
	// counts. The nearest element with a fill gets data-cr-sweep-b so the sweep can ask who set it.
	function liveRatio( i ) {
		const el = document.querySelector( `[data-cr-sweep-i="${ i }"]` );
		const b = el && behind( el, false );
		if ( ! b ) {
			return null;
		}
		const fg = parse( getComputedStyle( el ).color );
		const f = [ fg[ 0 ], fg[ 1 ], fg[ 2 ], fg[ 3 ] * opacityOf( el ) ];
		let worst = ratio( f, b.c );
		for ( const st of b.stops ) {
			worst = Math.min( worst, ratio( f, st ) );
		}
		let fill = null;
		for ( let n = el; n && n.nodeType === 1 && ! fill; n = n.parentElement ) {
			const c = parse( getComputedStyle( n ).backgroundColor );
			if ( c && c[ 3 ] > 0 ) {
				fill = n;
			}
		}
		document.querySelectorAll( '[data-cr-sweep-b]' ).forEach( ( n ) => n.removeAttribute( 'data-cr-sweep-b' ) );
		if ( fill ) {
			fill.setAttribute( 'data-cr-sweep-b', String( i ) );
		}
		return { ratio: ratio( f, b.c ), worst, fg: hex( f ), bg: hex( b.c ), bgFrom: b.from, bgLayers: b.trace, bgMark: fill ? String( i ) : null };
	}

	function fieldChecks( info ) {
		const el = document.querySelector( `[data-cr-sweep-i="${ info.i }"]` );
		if ( ! el || ! info.outer ) {
			return [];
		}
		// The hover pass scrolls the page; behind() samples what is under the field, so the field
		// has to be on screen or it reads whatever the clamped point lands on (a screenshot: no fill).
		el.scrollIntoView( { block: 'nearest', inline: 'nearest' } );
		const res = [];
		const cs = getComputedStyle( el );
		const own = composite( parse( cs.backgroundColor ) || [ 0, 0, 0, 0 ], info.outer );
		if ( info.placeholder && ! el.value ) {
			const p = parse( info.placeholder );
			const op = parseFloat( getComputedStyle( el, '::placeholder' ).opacity ) || 1;
			const pc = [ p[ 0 ], p[ 1 ], p[ 2 ], p[ 3 ] * op ];
			res.push( { check: 'placeholder', ratio: ratio( pc, own ), required: info.large ? 3 : 4.5, fg: hex( pc ), bg: hex( own ), sc: '1.4.3' } );
		}
		let best = 1;
		let fg = null;
		let bgc = info.outer;
		for ( const n of boxChain( el ) ) {
			const ncs = getComputedStyle( n );
			const out = behind( n, true );
			if ( ! out ) {
				continue;
			}
			const fill = composite( parse( ncs.backgroundColor ) || [ 0, 0, 0, 0 ], out.c );
			if ( ratio( fill, out.c ) > best ) {
				best = ratio( fill, out.c );
				fg = hex( fill );
				bgc = out.c;
			}
			for ( const side of [ 'Top', 'Right', 'Bottom', 'Left' ] ) {
				if ( parseFloat( ncs[ `border${ side }Width` ] ) >= 1 && ncs[ `border${ side }Style` ] !== 'none' ) {
					const c = composite( parse( ncs[ `border${ side }Color` ] ), out.c );
					if ( ratio( c, out.c ) > best ) {
						best = ratio( c, out.c );
						fg = hex( c );
						bgc = out.c;
					}
				}
			}
		}
		res.push( { check: 'field-boundary', ratio: best, required: 3, fg: fg || hex( own ), bg: hex( bgc ), sc: '1.4.11' } );
		return res;
	}

	// The focused element after a real Tab press: text contrast in its focused state, what changed
	// on it or its tight wrapper to show focus and that indicator's contrast against what is next
	// to it, and whether something covers it (SC 2.4.11) or it sits outside the viewport.
	function focusState( forcedColors ) {
		const el = document.activeElement;
		if ( ! el || el === document.body || el === document.documentElement ) {
			return { none: true };
		}
		if ( el.tagName === 'IFRAME' ) {
			el.__crFid = el.__crFid || ( window.__crFidNext = ( window.__crFidNext || 0 ) + 1 );
			return { iframe: true, selector: selectorFor( el ) };
		}
		const cs = getComputedStyle( el );
		const r = el.getBoundingClientRect();
		// Each focused element gets its own id once, so two controls with the same selector and label
		// stay two stops and a return to the first is a real cycle.
		if ( ! el.__crFid ) {
			window.__crFidNext = ( window.__crFidNext || 0 ) + 1;
			el.__crFid = window.__crFidNext;
		}
		const res = { fid: el.__crFid, i: el.getAttribute( 'data-cr-sweep-i' ), selector: selectorFor( el ), label: ( el.innerText || el.getAttribute( 'aria-label' ) || '' ).trim().replace( /\s+/g, ' ' ).slice( 0, 60 ), large: isLarge( cs ), inactive: inactive( el ) };
		const outer0 = behind( el, true );
		const own0 = outer0 ? composite( parse( cs.backgroundColor ) || [ 0, 0, 0, 0 ], outer0.c ) : null;
		if ( own0 && hasText( el ) && ! res.inactive && ! /^(INPUT|SELECT|TEXTAREA)$/.test( el.tagName ) ) {
			const fg = parse( cs.color );
			const ownFill = parse( cs.backgroundColor ) || [ 0, 0, 0, 0 ];
			res.text = { ratio: ratio( [ fg[ 0 ], fg[ 1 ], fg[ 2 ], fg[ 3 ] * opacityOf( el ) ], own0 ), fg: hex( fg ), bg: hex( own0 ), bgFrom: ownFill[ 3 ] > 0 ? 'the element' : outer0.from };
		}
		const ind = [];
		const painters = new Set();
		const tight = boxChain( el ).length;
		const chain = ancestors( el );
		const snaps = el.__crSnap || [];
		chain.forEach( ( n, k ) => {
			const ncs = getComputedStyle( n );
			const snap = snaps[ k ] || {};
			const outer = behind( n, true );
			const oc = outer && outer.c;
			const own = oc ? composite( parse( ncs.backgroundColor ) || [ 0, 0, 0, 0 ], oc ) : null;
			const changed = ( p ) => snap[ p ] !== undefined && ncs[ p ] !== snap[ p ];
			const where = k ? `ancestor ${ k }` : 'element';
			const before = ind.length;
			const done = () => {
				if ( ind.length > before ) {
					painters.add( n );
				}
			};
			if ( k >= tight ) {
				// Past the tight wrappers only a ring that appears on focus counts.
				if ( ( changed( 'outlineStyle' ) || changed( 'outlineColor' ) || changed( 'outlineWidth' ) ) && ncs.outlineStyle !== 'none' && parseFloat( ncs.outlineWidth ) >= 1 && oc ) {
					const c = parse( ncs.outlineColor );
					ind.push( { kind: 'outline', where, color: hex( c ), ratio: ratio( c, oc ), against: hex( oc ) } );
				}
				done();
				return;
			}
			if ( ncs.outlineStyle !== 'none' && parseFloat( ncs.outlineWidth ) >= 1 && ( k === 0 || changed( 'outlineStyle' ) || changed( 'outlineColor' ) ) ) {
				const c = parse( ncs.outlineColor );
				const against = parseFloat( ncs.outlineOffset ) < 0 ? own : oc;
				ind.push( { kind: 'outline', where, color: hex( c ), ratio: against ? ratio( c, against ) : null, against: hex( against ) } );
			}
			if ( ! forcedColors && ncs.boxShadow !== 'none' && changed( 'boxShadow' ) ) {
				const cols = ( ncs.boxShadow.match( /(rgba?\([^)]+\)|color\([^)]+\))/g ) || [] ).map( parse ).filter( ( c ) => c && c[ 3 ] > 0 );
				if ( cols.length && oc ) {
					const best = cols.map( ( c ) => [ c, ratio( c, oc ) ] ).sort( ( x, y ) => y[ 1 ] - x[ 1 ] )[ 0 ];
					ind.push( { kind: 'box-shadow', where, color: hex( best[ 0 ] ), ratio: best[ 1 ], against: hex( oc ) } );
				}
			}
			if ( changed( 'backgroundColor' ) && own && oc ) {
				ind.push( { kind: 'background', where, color: hex( own ), ratio: ratio( own, oc ), against: hex( oc ) } );
			}
			if ( ( changed( 'borderBottomColor' ) || changed( 'borderBottomWidth' ) ) && parseFloat( ncs.borderBottomWidth ) >= 1 && oc ) {
				const c = parse( ncs.borderBottomColor );
				ind.push( { kind: 'border', where, color: hex( c ), ratio: ratio( c, oc ), against: hex( oc ) } );
			}
			if ( k === 0 && own ) {
				const underline = ( changed( 'textDecorationLine' ) && /underline/.test( ncs.textDecorationLine ) ) || ( changed( 'backgroundSize' ) && /linear-gradient/.test( ncs.backgroundImage ) );
				if ( underline ) {
					const c = parse( ncs.color );
					ind.push( { kind: 'underline', where, color: hex( c ), ratio: ratio( c, own ), against: hex( own ) } );
				}
				if ( changed( 'color' ) ) {
					// A text color change is judged by the new color against the background it sits on.
					const c = parse( ncs.color );
					const was = composite( parse( snap.color ), own );
					ind.push( { kind: 'color-change', where, color: hex( c ), ratio: ratio( c, own ), against: hex( own ), stateChange: ratio( composite( c, own ), was ) } );
				}
			}
			done();
		} );
		// A ring drawn on the link's ::before or ::after (a link stretched over a whole card).
		[ '::before', '::after' ].forEach( ( p, k ) => {
			const pcs = getComputedStyle( el, p );
			const snap = ( el.__crPseudo || [] )[ k ] || {};
			if ( pcs.content === 'none' || pcs.content === 'normal' ) {
				return;
			}
			const host = behind( el.offsetParent || el.parentElement || el, true );
			if ( ! host ) {
				return;
			}
			if ( pcs.outlineStyle !== 'none' && parseFloat( pcs.outlineWidth ) >= 1 && ( pcs.outlineStyle !== snap.outlineStyle || pcs.outlineColor !== snap.outlineColor ) ) {
				const c = parse( pcs.outlineColor );
				ind.push( { kind: 'outline', where: p, color: hex( c ), ratio: ratio( c, host.c ), against: hex( host.c ) } );
				painters.add( el.offsetParent || el.parentElement || el );
			}
			if ( ! forcedColors && pcs.boxShadow !== 'none' && pcs.boxShadow !== snap.boxShadow ) {
				const cols = ( pcs.boxShadow.match( /(rgba?\([^)]+\)|color\([^)]+\))/g ) || [] ).map( parse ).filter( ( c ) => c && c[ 3 ] > 0 );
				if ( cols.length ) {
					const best = cols.map( ( c ) => [ c, ratio( c, host.c ) ] ).sort( ( x, y ) => y[ 1 ] - x[ 1 ] )[ 0 ];
					ind.push( { kind: 'box-shadow', where: p, color: hex( best[ 0 ] ), ratio: best[ 1 ], against: hex( host.c ) } );
					painters.add( el.offsetParent || el.parentElement || el );
				}
			}
		} );
		res.indicators = ind;
		const pts = [ [ 0.5, 0.5 ], [ 0.15, 0.2 ], [ 0.85, 0.2 ], [ 0.15, 0.8 ], [ 0.85, 0.8 ] ];
		let inView = 0;
		let reached = 0;
		let coveredBy = null;
		for ( const [ fx, fy ] of pts ) {
			const x = r.left + r.width * fx;
			const y = r.top + r.height * fy;
			if ( x < 0 || y < 0 || x >= document.documentElement.clientWidth || y >= document.documentElement.clientHeight ) {
				continue;
			}
			inView++;
			const hit = document.elementFromPoint( x, y );
			if ( hit && ( hit === el || el.contains( hit ) || hit.contains( el ) || ( el.labels && [ ...el.labels ].some( ( l ) => l.contains( hit ) ) ) ) ) {
				reached++;
			} else if ( hit && ! coveredBy ) {
				coveredBy = selectorFor( hit );
				// The cover and its ancestors up to the one it shares with the control, for the
				// sweep to ask DevTools who placed or painted them.
				for ( let n = hit; n && ! n.contains( el ); n = n.parentElement ) {
					n.setAttribute( 'data-cr-sweep-cover', `${ n.getAttribute( 'data-cr-sweep-cover' ) || '' } ${ el.__crFid }`.trim() );
				}
				res.coverFid = el.__crFid;
			}
		}
		res.clipped = r.width < 1 || r.height < 1;
		res.offscreen = ! res.clipped && inView === 0;
		res.obscured = ! res.clipped && inView > 0 && reached === 0;
		res.coveredBy = coveredBy;
		res.inAdminBar = !! el.closest( '#wpadminbar' );
		// The element plus every box whose indicator changed (a card ringed through :has()): the area
		// the sweep screenshots focused and blurred.
		let [ x0, y0, x1, y1 ] = [ r.left, r.top, r.right, r.bottom ];
		painters.forEach( ( n ) => {
			const q = n.getBoundingClientRect();
			[ x0, y0, x1, y1 ] = [ Math.min( x0, q.left ), Math.min( y0, q.top ), Math.max( x1, q.right ), Math.max( y1, q.bottom ) ];
		} );
		res.rect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
		res.at = { x: r.left, y: r.top };
		return res;
	}

	function mark( selector, attr ) {
		const el = document.querySelector( selector );
		if ( el ) {
			el.setAttribute( attr || 'data-cr-sweep-mark', '1' );
		}
		return !! el;
	}

	// The focused element and five ancestors get "<mark>:<depth>" added to data-cr-sweep-l, so the
	// sweep can ask which stylesheet laid them out when focus lands outside the viewport or under a bar.
	function markLayout( m ) {
		let k = 0;
		for ( let n = document.activeElement; n && n.nodeType === 1 && k < 6; n = n.parentElement, k++ ) {
			n.setAttribute( 'data-cr-sweep-l', `${ n.getAttribute( 'data-cr-sweep-l' ) || '' } ${ m }:${ k }`.trim() );
		}
	}

	// Who owns the markup around a marked element: core's chrome on every admin screen (toolbar, menu,
	// footer, Screen Options), Yoast's or Post Kinds' containers. The same rule names axe failures.
	function markupOwner( attr, value ) {
		const el = document.querySelector( `[${ attr }="${ value }"]` );
		if ( ! el ) {
			return null;
		}
		if ( el.closest( '#wpadminbar, #adminmenumain, #wpfooter, #screen-meta, #screen-meta-links' ) ) {
			return 'core';
		}
		if ( el.closest( '[class*="yoast"], [id*="yoast"], [class*="wpseo"], [id*="wpseo"]' ) ) {
			return 'plugin:wordpress-seo';
		}
		if ( el.closest( '[class*="post-kinds"], [class*="pkiw"], [id*="pkiw"]' ) ) {
			return 'plugin:post-kinds-for-indieweb';
		}
		const adminPage = new URLSearchParams( location.search ).get( 'page' );
		if (
			( adminPage === 'newsletter_main_index' && el.closest( '#tnp-wrap #tnp-body.tnp-main-index .tnp-step' ) ) ||
			( adminPage === 'newsletter_main_extensions' && el.closest( '#tnp-wrap #tnp-body #tnp-promo .tnp-promo-button' ) )
		) {
			return 'plugin:newsletter';
		}
		// The block editor's own interface: @wordpress/components and the editor packages.
		if ( document.body.classList.contains( 'block-editor-page' ) && el.closest( '[class*="components-"], [class*="block-editor-"], [class*="editor-"], [class*="edit-post-"], [class*="edit-site-"], [class*="interface-"]' ) ) {
			return 'core';
		}
		return null;
	}

	// Controls Tab can reach that the scan never focused: visible, enabled, tabindex 0 or more, outside
	// [inert]; a radio group counts once (Tab reaches one radio in it). Shadow roots and frames aren't
	// walked.
	function unvisited() {
		const groups = new Set();
		const left = [];
		for ( const e of document.querySelectorAll( 'a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable="true"]' ) ) {
			if ( e.tabIndex < 0 || e.matches( ':disabled' ) || e.closest( '[inert]' ) || ( e.type === 'hidden' ) ) {
				continue;
			}
			if ( typeof e.checkVisibility === 'function' ? ! e.checkVisibility( { visibilityProperty: true, checkVisibilityCSS: true } ) : ! e.getClientRects().length ) {
				continue;
			}
			if ( e.type === 'radio' && e.name ) {
				const key = `${ e.form ? 'f' : 'd' }:${ e.name }`;
				if ( groups.has( key ) ) {
					continue;
				}
				groups.add( key );
				const any = [ ...document.querySelectorAll( `input[type="radio"][name="${ CSS.escape( e.name ) }"]` ) ].some( ( r ) => r.__crFid );
				if ( any ) {
					continue;
				}
			}
			// A container that hands focus to a child (a roving-tabindex radio group) is reached when
			// the child is.
			if ( ! e.__crFid && ! [ ...e.querySelectorAll( '*' ) ].some( ( d ) => d.__crFid ) ) {
				left.push( selectorFor( e ) );
			}
		}
		return { count: left.length, sample: left.slice( 0, 4 ) };
	}

	window.__crSweep = { unvisited, markupOwner, collect, stateRatio, hoverPoint, markChain, liveRatio, fieldChecks, focusState, markLayout, behind, selectorFor, mark, parse, hex, ratio };
}() );
