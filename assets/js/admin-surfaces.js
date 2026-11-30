/* wp-admin dark mode surface guard (see the contract at the top of
 * assets/css/admin-dark.css).
 *
 * admin-dark.css paints the admin canvas dark with ivory ink. A plugin box that
 * paints its own fill would inherit that ink: ivory on a white card. This marks
 * every element that paints a fill the sheet didn't with data-cr-surface:
 * "light" when near-black ink reads best on it, "fill" when ivory does. The
 * sheet's rules skip marked subtrees, so they keep the plugin's own ink or the
 * one chosen for their fill. Fills that show only on hover or focus are marked
 * while they show. Text or a field a plugin colored for a light page that now
 * sits on a fill it can't be read on gets data-cr-ink="repair" (ivory) or
 * "dark" (near-black). A light card a plugin fades with opacity over the dark
 * canvas gets data-cr-opaque. It runs only in dark mode, again after any DOM
 * change (React screens render late), and removes its marks in light mode. */
( function () {
	var root = document.documentElement;
	// Everything but core's menu and toolbar: plugins append modals and React portals to <body>.
	var CHROME = '#adminmenumain, #wpadminbar';
	var IVORY = { r: 251, g: 250, b: 245, a: 1 };
	var INK = { r: 30, g: 30, b: 30, a: 1 };
	var SKIP = { INPUT: 1, SELECT: 1, TEXTAREA: 1, IMG: 1, OPTION: 1, svg: 1, SVG: 1 };
	var FIELD = { INPUT: 1, SELECT: 1, TEXTAREA: 1 };
	// The fills admin-dark.css paints itself; read from its custom properties.
	var OURS = [ '--cr-admin-canvas', '--cr-admin-surface', '--cr-admin-surface-raised', '--cr-admin-chrome', '--cr-admin-chrome-hover', '--cr-admin-marker' ];
	var BUTTONISH = /(^|[\s_-])(button|btn)([\s_-]|$)/;
	var MARKS = [ 'data-cr-surface', 'data-cr-surface-state', 'data-cr-ink', 'data-cr-opaque' ];
	var ours = null;
	var queued = false;

	function rgba( value ) {
		var m = /rgba?\(([^)]+)\)/.exec( value || '' );
		if ( ! m ) {
			return null;
		}
		var p = m[ 1 ].split( /[\s,/]+/ ).filter( Boolean ).map( parseFloat );
		return { r: p[ 0 ], g: p[ 1 ], b: p[ 2 ], a: p.length > 3 ? p[ 3 ] : 1 };
	}
	function luminance( c ) {
		var v = [ c.r, c.g, c.b ].map( function ( x ) {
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
	function hex( value ) {
		var m = /^#([0-9a-f]{6})$/i.exec( ( value || '' ).trim() );
		return m ? { r: parseInt( m[ 1 ].slice( 0, 2 ), 16 ), g: parseInt( m[ 1 ].slice( 2, 4 ), 16 ), b: parseInt( m[ 1 ].slice( 4 ), 16 ), a: 1 } : null;
	}
	function isOurs( bg ) {
		if ( ! ours ) {
			var cs = getComputedStyle( root );
			ours = OURS.map( function ( name ) {
				return hex( cs.getPropertyValue( name ) );
			} ).filter( Boolean );
		}
		return ours.some( function ( c ) {
			return Math.abs( c.r - bg.r ) + Math.abs( c.g - bg.g ) + Math.abs( c.b - bg.b ) < 4;
		} );
	}
	function fillOf( el ) {
		for ( var n = el; n && n.nodeType === 1; n = n.parentElement ) {
			var bg = rgba( getComputedStyle( n ).backgroundColor );
			if ( bg && bg.a >= 0.5 ) {
				return bg;
			}
		}
		return null;
	}
	function ownText( el ) {
		for ( var c = el.firstChild; c; c = c.nextSibling ) {
			if ( c.nodeType === 3 && c.nodeValue.trim() ) {
				return true;
			}
		}
		return false;
	}
	function buttonish( el ) {
		return el.getAttribute( 'role' ) === 'button' || BUTTONISH.test( String( el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className ) );
	}
	// The mark an element's own fill calls for, or null: any fill too light for ivory, and
	// any fill a link, button or badge paints for itself, unless this sheet painted it.
	function surfaceFor( el ) {
		var bg = rgba( getComputedStyle( el ).backgroundColor );
		if ( ! bg || bg.a < 0.5 || isOurs( bg ) ) {
			return null;
		}
		if ( ratio( IVORY, bg ) >= 4.5 && ! ( el.tagName === 'A' || el.tagName === 'BUTTON' || buttonish( el ) ) ) {
			return null;
		}
		return ratio( INK, bg ) >= ratio( IVORY, bg ) ? 'light' : 'fill';
	}
	function inMarked( el ) {
		return !! ( el.parentElement && el.parentElement.closest( '[data-cr-surface]' ) );
	}
	function clear() {
		document.querySelectorAll( '[data-cr-surface], [data-cr-ink], [data-cr-opaque]' ).forEach( function ( el ) {
			MARKS.forEach( function ( m ) {
				el.removeAttribute( m );
			} );
		} );
	}

	function scan() {
		queued = false;
		if ( root.getAttribute( 'data-cr-admin-scheme' ) !== 'dark' ) {
			clear();
			return;
		}
		ours = null;
		var all = Array.prototype.filter.call( document.body.querySelectorAll( '*' ), function ( el ) {
			return ! el.closest( CHROME );
		} );
		// Pass 1: elements that paint a fill this sheet didn't.
		all.forEach( function ( el ) {
			if ( SKIP[ el.tagName ] || el.hasAttribute( 'data-cr-surface' ) || inMarked( el ) ) {
				return;
			}
			var mark = surfaceFor( el );
			if ( ! mark ) {
				return;
			}
			el.setAttribute( 'data-cr-surface', mark );
			// Faded over the dark canvas, a light card would composite to grey.
			if ( mark === 'light' && parseFloat( getComputedStyle( el ).opacity ) < 1 && el.parentElement ) {
				var behind = fillOf( el.parentElement );
				if ( behind && isOurs( behind ) ) {
					el.setAttribute( 'data-cr-opaque', '1' );
				}
			}
		} );
		// Pass 2: text and fields a plugin colored for a light page, on a fill they can't be read on.
		all.forEach( function ( el ) {
			if ( el.closest( '[data-cr-surface]' ) ) {
				el.removeAttribute( 'data-cr-ink' );
				return;
			}
			if ( ! FIELD[ el.tagName ] && ! ownText( el ) ) {
				return;
			}
			var cs = getComputedStyle( el );
			var fg = rgba( cs.color );
			var bg = fillOf( el );
			if ( ! fg || ! bg ) {
				return;
			}
			var size = parseFloat( cs.fontSize );
			var need = size >= 24 || ( size >= 18.66 && parseInt( cs.fontWeight, 10 ) >= 700 ) ? 3 : 4.5;
			if ( ratio( fg, bg ) >= need ) {
				return;
			}
			if ( ratio( IVORY, bg ) >= need ) {
				el.setAttribute( 'data-cr-ink', 'repair' );
			} else if ( ratio( INK, bg ) >= need ) {
				el.setAttribute( 'data-cr-ink', 'dark' );
			}
		} );
	}
	// Hover and focus: a fill that shows only in that state marks its element until it ends.
	function enter( e ) {
		if ( root.getAttribute( 'data-cr-admin-scheme' ) !== 'dark' || ! e.target.closest ) {
			return;
		}
		var el = e.target;
		if ( el.closest( CHROME ) ) {
			return;
		}
		// A control marked at rest may change fill on hover (a switch turning blue): re-mark it
		// for the state and restore the resting mark when the state ends.
		for ( var depth = 0; el && el !== document.body && depth < 4; depth++, el = el.parentElement ) {
			if ( inMarked( el ) ) {
				return;
			}
			var mark = SKIP[ el.tagName ] ? null : surfaceFor( el );
			var had = el.getAttribute( 'data-cr-surface' );
			if ( mark && mark !== had ) {
				if ( ! el.hasAttribute( 'data-cr-surface-state' ) ) {
					el.setAttribute( 'data-cr-surface-state', had || 'none' );
				}
				el.setAttribute( 'data-cr-surface', mark );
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
			if ( rest === 'none' ) {
				el.removeAttribute( 'data-cr-surface' );
			} else {
				el.setAttribute( 'data-cr-surface', rest );
			}
			el.removeAttribute( 'data-cr-surface-state' );
		}
	}

	function queue() {
		if ( ! queued ) {
			queued = true;
			window.requestAnimationFrame( scan );
		}
	}

	scan();
	try {
		new MutationObserver( function ( records ) {
			for ( var i = 0; i < records.length; i++ ) {
				if ( MARKS.indexOf( records[ i ].attributeName ) < 0 ) {
					queue();
					return;
				}
			}
		} ).observe( document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [ 'class', 'style', 'hidden' ] } );
		new MutationObserver( queue ).observe( root, { attributes: true, attributeFilter: [ 'data-cr-admin-scheme' ] } );
		window.addEventListener( 'load', queue );
		document.addEventListener( 'mouseover', enter, true );
		document.addEventListener( 'focusin', enter, true );
		document.addEventListener( 'mouseout', leave, true );
		document.addEventListener( 'focusout', leave, true );
	} catch ( e ) {}
} )();
