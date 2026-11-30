/* wp-admin dark mode surface guard (see the contract at the top of
 * assets/css/admin-dark.css).
 *
 * admin-dark.css paints the admin canvas dark with ivory ink. A plugin box
 * that paints its own light background inherits that ink: ivory on white.
 * This marks every such box data-cr-surface="light", and admin-dark.css gives
 * its subtree core's light ink back. Text a plugin colored for a light page
 * that now sits on the dark canvas gets data-cr-ink="repair" instead. A fill a
 * plugin paints only on hover or focus is marked while it shows. A link, button
 * or badge that paints its own fill (any fill but this sheet's dark tokens) is
 * marked too, so it keeps the ink its plugin chose for that fill. It runs only in dark mode, again after any DOM change (React screens render
 * late), and undoes its marks when the scheme turns light. */
( function () {
	var root = document.documentElement;
	// Everything but core's menu and toolbar: plugins append modals and React portals to <body>.
	var CHROME = '#adminmenumain, #wpadminbar';
	var IVORY = { r: 251, g: 250, b: 245, a: 1 };
	var SKIP = { INPUT: 1, SELECT: 1, TEXTAREA: 1, IMG: 1, OPTION: 1, svg: 1, SVG: 1 };
	// The fills admin-dark.css paints itself; read from its custom properties.
	var OURS = [ '--cr-admin-canvas', '--cr-admin-surface', '--cr-admin-surface-raised', '--cr-admin-chrome', '--cr-admin-chrome-hover', '--cr-admin-marker' ];
	var ours = null;
	var BUTTONISH = /(^|[\s_-])(button|btn)([\s_-]|$)/;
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
	// The fill behind an element: the nearest ancestor-or-self with an opaque background.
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
	// A control that styles itself as a button sets its own ink for its own fill.
	function buttonish( el ) {
		return el.getAttribute( 'role' ) === 'button' || BUTTONISH.test( String( el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className ) );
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
	// A box that needs light-mode ink: a fill too light for ivory, or a control's own fill.
	function lightSurface( el ) {
		var bg = rgba( getComputedStyle( el ).backgroundColor );
		if ( ! bg || bg.a < 0.5 || isOurs( bg ) ) {
			return false;
		}
		return ratio( IVORY, bg ) < 4.5 || el.tagName === 'A' || el.tagName === 'BUTTON' || buttonish( el );
	}
	function inLight( el ) {
		var up = el.parentElement && el.parentElement.closest( '[data-cr-surface="light"]' );
		return !! up;
	}
	function clear() {
		document.querySelectorAll( '[data-cr-surface], [data-cr-ink]' ).forEach( function ( el ) {
			el.removeAttribute( 'data-cr-surface' );
			el.removeAttribute( 'data-cr-surface-state' );
			el.removeAttribute( 'data-cr-ink' );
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
		// Pass 1: boxes painted too light for ivory ink become light surfaces.
		all.forEach( function ( el ) {
			if ( SKIP[ el.tagName ] || el.hasAttribute( 'data-cr-surface' ) || inLight( el ) ) {
				return;
			}
			if ( lightSurface( el ) ) {
				el.setAttribute( 'data-cr-surface', 'light' );
			}
		} );
		// Pass 2: text a plugin colored dark, left on the dark canvas.
		all.forEach( function ( el ) {
			if ( el.closest( '[data-cr-surface="light"]' ) ) {
				el.removeAttribute( 'data-cr-ink' );
				return;
			}
			if ( ! ownText( el ) ) {
				return;
			}
			var cs = getComputedStyle( el );
			var fg = rgba( cs.color );
			var bg = fillOf( el );
			if ( ! fg || ! bg ) {
				return;
			}
			var size = parseFloat( cs.fontSize );
			var large = size >= 24 || ( size >= 18.66 && parseInt( cs.fontWeight, 10 ) >= 700 );
			if ( ratio( fg, bg ) < ( large ? 3 : 4.5 ) && ratio( IVORY, bg ) >= 4.5 ) {
				el.setAttribute( 'data-cr-ink', 'repair' );
			}
		} );
	}
	// Hover and focus: a fill that shows only in that state marks its element until it ends.
	function enter( e ) {
		if ( root.getAttribute( 'data-cr-admin-scheme' ) !== 'dark' || ! e.target.closest ) {
			return;
		}
		var el = e.target;
		if ( el.closest( CHROME ) || el.closest( '[data-cr-surface="light"]' ) ) {
			return;
		}
		for ( var depth = 0; el && el !== document.body && depth < 4; depth++, el = el.parentElement ) {
			if ( ! SKIP[ el.tagName ] && lightSurface( el ) ) {
				el.setAttribute( 'data-cr-surface', 'light' );
				el.setAttribute( 'data-cr-surface-state', '1' );
				return;
			}
		}
	}
	function leave( e ) {
		var el = e.target.closest && e.target.closest( '[data-cr-surface-state]' );
		if ( el && ! el.matches( ':hover, :focus-within' ) ) {
			el.removeAttribute( 'data-cr-surface' );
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
				var name = records[ i ].attributeName;
				if ( name !== 'data-cr-surface' && name !== 'data-cr-surface-state' && name !== 'data-cr-ink' ) {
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
