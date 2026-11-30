/* wp-admin dark mode surface guard (see the contract at the top of
 * assets/css/admin-dark.css).
 *
 * admin-dark.css darkens wp-admin's content only under
 * :root[data-cr-admin-canvas="ready"], and this script sets that attribute. Until
 * it runs, the content is core's light admin: readable whatever plugins print.
 *
 * In the same task as setting the attribute (no paint in between) it marks every
 * element that paints something the sheet didn't: a fill in any color syntax, a
 * translucent fill composited over what is behind it, a gradient or an image.
 * data-cr-surface="light" when near-black ink reads best on that paint, "fill"
 * when ivory does; the sheet's ink rules skip marked subtrees. Text a plugin
 * colored for a light page that now sits on a fill it can't be read on gets
 * data-cr-ink="repair" (ivory) or "dark" (near-black). A light card a plugin fades
 * over the dark canvas gets data-cr-opaque.
 *
 * After that, the mutation observer re-evaluates each added or restyled subtree
 * in its callback, before the next paint, and drops marks that no longer apply.
 * Hover and focus fills are marked while they show. In light mode, and in forced
 * colors, it removes the attribute and every mark. */
( function () {
	var root = document.documentElement;
	// Core's menu and toolbar: the sheet paints them, and no plugin card sits inside.
	var CHROME = '#adminmenumain, #wpadminbar';
	var IVORY = [ 251, 250, 245, 1 ];
	var INK = [ 30, 30, 30, 1 ];
	var SKIP = { INPUT: 1, SELECT: 1, TEXTAREA: 1, IMG: 1, OPTION: 1, SCRIPT: 1, STYLE: 1, LINK: 1, svg: 1, SVG: 1 };
	var FIELD = { INPUT: 1, SELECT: 1, TEXTAREA: 1 };
	// The fills admin-dark.css paints itself, read from its custom properties.
	var OURS = [ '--cr-admin-canvas', '--cr-admin-surface', '--cr-admin-surface-raised', '--cr-admin-chrome', '--cr-admin-chrome-hover', '--cr-admin-marker', '--wp-admin-theme-color', '--wp-admin-theme-color-darker-10', '--wp-admin-theme-color-darker-20' ];
	var BUTTONISH = /(^|[\s_-])(button|btn)([\s_-]|$)/;
	var MARKS = [ 'data-cr-surface', 'data-cr-surface-state', 'data-cr-ink', 'data-cr-opaque' ];
	var COLOR = /(rgba?\([^)]*\)|hsla?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8}\b|transparent)/gi;
	var ours = null;
	var cache = {};
	var ctx = null;

	// Any CSS color, as sRGB bytes and alpha, by painting it on a 1x1 canvas.
	function parse( value ) {
		if ( ! value || value === 'transparent' || value === 'rgba(0, 0, 0, 0)' ) {
			return [ 0, 0, 0, 0 ];
		}
		if ( cache[ value ] ) {
			return cache[ value ];
		}
		if ( ! ctx ) {
			var c = document.createElement( 'canvas' );
			c.width = c.height = 1;
			ctx = c.getContext( '2d', { willReadFrequently: true } );
		}
		ctx.clearRect( 0, 0, 1, 1 );
		ctx.fillStyle = 'rgba(0, 0, 0, 0)';
		ctx.fillStyle = value;
		ctx.fillRect( 0, 0, 1, 1 );
		var d = ctx.getImageData( 0, 0, 1, 1 ).data;
		cache[ value ] = [ d[ 0 ], d[ 1 ], d[ 2 ], d[ 3 ] / 255 ];
		return cache[ value ];
	}
	function over( top, bottom ) {
		var a = top[ 3 ];
		return [ top[ 0 ] * a + bottom[ 0 ] * ( 1 - a ), top[ 1 ] * a + bottom[ 1 ] * ( 1 - a ), top[ 2 ] * a + bottom[ 2 ] * ( 1 - a ), 1 ];
	}
	function luminance( c ) {
		var v = [ c[ 0 ], c[ 1 ], c[ 2 ] ].map( function ( x ) {
			x /= 255;
			return x <= 0.03928 ? x / 12.92 : Math.pow( ( x + 0.055 ) / 1.055, 2.4 );
		} );
		return 0.2126 * v[ 0 ] + 0.7152 * v[ 1 ] + 0.0722 * v[ 2 ];
	}
	function ratio( a, b ) {
		var x = luminance( a );
		var y = luminance( b );
		return ( Math.max( x, y ) + 0.05 ) / ( Math.min( x, y ) + 0.05 );
	}
	function isOurs( c ) {
		if ( ! ours ) {
			var cs = getComputedStyle( root );
			ours = OURS.map( function ( name ) {
				return parse( cs.getPropertyValue( name ).trim() );
			} ).filter( function ( x ) {
				return x[ 3 ] > 0;
			} );
		}
		return c[ 3 ] >= 0.99 && ours.some( function ( o ) {
			return Math.abs( o[ 0 ] - c[ 0 ] ) + Math.abs( o[ 1 ] - c[ 1 ] ) + Math.abs( o[ 2 ] - c[ 2 ] ) < 4;
		} );
	}
	function buttonish( el ) {
		var cls = el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className;
		return el.tagName === 'A' || el.tagName === 'BUTTON' || el.getAttribute( 'role' ) === 'button' || BUTTONISH.test( String( cls ) );
	}

	// What an element paints, as the colors text inside it would sit on: its own fill
	// composited over the fill behind it, or each gradient stop, or white for an image.
	// null when it paints nothing of its own or only this sheet's fill.
	function paints( el, behind ) {
		var cs = getComputedStyle( el );
		var own = parse( cs.backgroundColor );
		var image = cs.backgroundImage;
		var base = own[ 3 ] > 0 ? over( own, behind ) : behind;
		var out = [];
		if ( image && image !== 'none' ) {
			if ( /url\(/.test( image ) ) {
				out.push( [ 255, 255, 255, 1 ] );
			}
			( image.match( COLOR ) || [] ).forEach( function ( stop ) {
				out.push( over( parse( stop ), base ) );
			} );
		}
		if ( ! out.length ) {
			if ( own[ 3 ] === 0 || isOurs( own ) ) {
				return null;
			}
			out.push( base );
		}
		return out;
	}
	function worst( fills, ink ) {
		return fills.reduce( function ( m, f ) {
			return Math.min( m, ratio( ink, f ) );
		}, 99 );
	}
	// The opaque fill an element's content sits on, walking up to the page.
	function fillOf( el, memo ) {
		if ( ! el || el.nodeType !== 1 ) {
			var page = parse( getComputedStyle( root ).backgroundColor );
			return page[ 3 ] > 0 ? over( page, [ 255, 255, 255, 1 ] ) : [ 255, 255, 255, 1 ];
		}
		if ( memo && memo.has( el ) ) {
			return memo.get( el );
		}
		var behind = fillOf( el.parentElement, memo );
		var cs = getComputedStyle( el );
		var own = parse( cs.backgroundColor );
		var f = own[ 3 ] > 0 ? over( own, behind ) : behind;
		var stops = cs.backgroundImage && cs.backgroundImage !== 'none' ? ( cs.backgroundImage.match( COLOR ) || [] ) : [];
		if ( /url\(/.test( cs.backgroundImage || '' ) ) {
			f = [ 255, 255, 255, 1 ];
		} else if ( stops.length ) {
			f = over( parse( stops[ 0 ] ), f );
		}
		if ( memo ) {
			memo.set( el, f );
		}
		return f;
	}
	function ownText( el ) {
		for ( var c = el.firstChild; c; c = c.nextSibling ) {
			if ( c.nodeType === 3 && c.nodeValue.trim() ) {
				return true;
			}
		}
		return false;
	}
	function inMarked( el ) {
		return !! ( el.parentElement && el.parentElement.closest( '[data-cr-surface]' ) );
	}
	function decide( el, memo ) {
		var behind = fillOf( el.parentElement, memo );
		var fills = paints( el, behind );
		if ( ! fills ) {
			return null;
		}
		if ( worst( fills, IVORY ) >= 4.5 && ! buttonish( el ) ) {
			return null;
		}
		return worst( fills, INK ) >= worst( fills, IVORY ) ? 'light' : 'fill';
	}

	// Mark one element. A mark that no longer applies is removed and the element looked
	// at again with the sheet's rules back on it.
	function mark( el, memo ) {
		if ( el.hasAttribute( 'data-cr-surface-state' ) ) {
			return;
		}
		var had = el.getAttribute( 'data-cr-surface' );
		var want = decide( el, memo );
		if ( ! want && had ) {
			el.removeAttribute( 'data-cr-surface' );
			el.removeAttribute( 'data-cr-opaque' );
			if ( memo ) {
				memo.delete( el );
			}
			want = decide( el, memo );
		}
		if ( want && want !== had ) {
			el.setAttribute( 'data-cr-surface', want );
		}
		if ( want === 'light' && parseFloat( getComputedStyle( el ).opacity ) < 1 && isOurs( fillOf( el.parentElement, memo ) ) ) {
			el.setAttribute( 'data-cr-opaque', '1' );
		} else {
			el.removeAttribute( 'data-cr-opaque' );
		}
		if ( memo ) {
			memo.delete( el );
		}
	}
	function repair( el, memo ) {
		if ( el.closest( '[data-cr-surface]' ) ) {
			el.removeAttribute( 'data-cr-ink' );
			return;
		}
		if ( ! FIELD[ el.tagName ] && ! ownText( el ) ) {
			return;
		}
		el.removeAttribute( 'data-cr-ink' );
		var cs = getComputedStyle( el );
		var fg = parse( cs.color );
		var bg = FIELD[ el.tagName ] && parse( cs.backgroundColor )[ 3 ] > 0 ? over( parse( cs.backgroundColor ), fillOf( el.parentElement, memo ) ) : fillOf( el, memo );
		var size = parseFloat( cs.fontSize );
		var need = size >= 24 || ( size >= 18.66 && parseInt( cs.fontWeight, 10 ) >= 700 ) ? 3 : 4.5;
		if ( ratio( over( fg, bg ), bg ) >= need ) {
			return;
		}
		if ( ratio( IVORY, bg ) >= need ) {
			el.setAttribute( 'data-cr-ink', 'repair' );
		} else if ( ratio( INK, bg ) >= need ) {
			el.setAttribute( 'data-cr-ink', 'dark' );
		}
	}
	function elements( top ) {
		var list = [];
		if ( top.nodeType !== 1 || top.closest( CHROME ) ) {
			return list;
		}
		list.push( top );
		var walker = document.createTreeWalker( top, NodeFilter.SHOW_ELEMENT, {
			acceptNode: function ( n ) {
				return n.matches( CHROME ) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
			},
		} );
		while ( walker.nextNode() ) {
			list.push( walker.currentNode );
		}
		return list;
	}
	// Mark a subtree, then repair its text, in document order so parents come first.
	function scan( top ) {
		var memo = new Map();
		var list = elements( top );
		list.forEach( function ( el ) {
			if ( ! SKIP[ el.tagName ] ) {
				mark( el, memo );
			}
		} );
		list.forEach( function ( el ) {
			if ( el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE' ) {
				repair( el, memo );
			}
		} );
	}
	function clear() {
		root.removeAttribute( 'data-cr-admin-canvas' );
		document.querySelectorAll( '[data-cr-surface], [data-cr-ink], [data-cr-opaque], [data-cr-surface-state]' ).forEach( function ( el ) {
			MARKS.forEach( function ( m ) {
				el.removeAttribute( m );
			} );
		} );
	}
	// In forced colors the browser paints the user's palette over every author color, so the dark
	// content layer adds nothing and its light-surface ink could only get in the way: the content
	// stays as core prints it there.
	var forced = window.matchMedia ? window.matchMedia( '(forced-colors: active)' ) : null;
	function dark() {
		return root.getAttribute( 'data-cr-admin-scheme' ) === 'dark' && ! ( forced && forced.matches );
	}
	function start() {
		ours = null;
		if ( ! dark() ) {
			clear();
			return;
		}
		root.setAttribute( 'data-cr-admin-canvas', 'ready' );
		scan( document.body );
	}

	// Hover and focus: a fill that shows only in that state marks its element until it ends.
	function enter( e ) {
		if ( ! dark() || ! e.target.closest || e.target.closest( CHROME ) ) {
			return;
		}
		// From the target up to the first marked element, which is looked at too: a switch marked
		// light at rest inside a plugin's light card can turn blue on hover or focus.
		for ( var el = e.target, depth = 0; el && el !== document.body && depth < 4; depth++, el = el.parentElement ) {
			var had = el.getAttribute( 'data-cr-surface' );
			var want = SKIP[ el.tagName ] ? null : decide( el, null );
			if ( want && want !== had ) {
				if ( ! el.hasAttribute( 'data-cr-surface-state' ) ) {
					el.setAttribute( 'data-cr-surface-state', had || 'none' );
				}
				el.setAttribute( 'data-cr-surface', want );
				return;
			}
			if ( had ) {
				return;
			}
		}
	}
	function leave( e ) {
		var el = e.target.closest && e.target.closest( '[data-cr-surface-state]' );
		if ( el && ! el.matches( ':hover, :focus-within' ) ) {
			var rest = el.getAttribute( 'data-cr-surface-state' );
			el.removeAttribute( 'data-cr-surface-state' );
			if ( rest === 'none' ) {
				el.removeAttribute( 'data-cr-surface' );
			} else {
				el.setAttribute( 'data-cr-surface', rest );
			}
			scan( el );
		}
	}

	start();
	try {
		new MutationObserver( function ( records ) {
			if ( ! dark() ) {
				return;
			}
			var tops = [];
			var full = false;
			records.forEach( function ( r ) {
				if ( r.type === 'attributes' && MARKS.indexOf( r.attributeName ) >= 0 ) {
					return;
				}
				if ( r.target === document.head || ( r.target.closest && r.target.closest( 'head' ) ) ) {
					full = true;
					return;
				}
				if ( r.type === 'childList' ) {
					r.addedNodes.forEach( function ( n ) {
						if ( n.nodeType === 1 ) {
							tops.push( n );
						} else if ( n.parentElement ) {
							tops.push( n.parentElement );
						}
					} );
				} else {
					tops.push( r.target );
				}
			} );
			if ( full ) {
				ours = null;
				scan( document.body );
				return;
			}
			tops.filter( function ( t, i ) {
				return document.body.contains( t ) && ! tops.some( function ( o, j ) {
					return j !== i && o !== t && o.contains( t );
				} );
			} ).forEach( scan );
		} ).observe( document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: [ 'class', 'style', 'hidden', 'open' ] } );
		new MutationObserver( start ).observe( root, { attributes: true, attributeFilter: [ 'data-cr-admin-scheme' ] } );
		if ( forced ) {
			forced.addEventListener( 'change', start );
		}
		[ 'transitionend', 'animationend' ].forEach( function ( type ) {
			document.addEventListener( type, function ( e ) {
				if ( dark() && e.target.nodeType === 1 ) {
					scan( e.target );
				}
			}, true );
		} );
		document.addEventListener( 'mouseover', enter, true );
		document.addEventListener( 'focusin', enter, true );
		document.addEventListener( 'mouseout', leave, true );
		document.addEventListener( 'focusout', leave, true );
		window.addEventListener( 'load', function () {
			if ( dark() ) {
				ours = null;
				scan( document.body );
			}
		} );
	} catch ( e ) {}
} )();
