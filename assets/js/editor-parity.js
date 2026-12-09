/**
 * Editor parity for kind-specific single post surfaces.
 */
( function ( root ) {
	var api = {};

	api.kindSlugFromIds = function ( ids, terms ) {
		var i;
		var j;

		if ( ! Array.isArray( ids ) || ! Array.isArray( terms ) ) {
			return '';
		}

		for ( i = 0; i < ids.length; i++ ) {
			for ( j = 0; j < terms.length; j++ ) {
				if ( terms[ j ] && terms[ j ].id === ids[ i ] ) {
					return terms[ j ].slug || '';
				}
			}
		}

		return '';
	};

	api.classesFor = function ( kindSlug, kinds ) {
		if ( ! kinds || ! kinds[ kindSlug ] || ! Array.isArray( kinds[ kindSlug ].classes ) ) {
			return [];
		}
		return kinds[ kindSlug ].classes.slice();
	};

	api.syncClasses = function ( body, wanted ) {
		var added = [];
		var next = [];
		var wantedMap = {};

		if ( ! body ) {
			return;
		}

		if ( ! Array.isArray( wanted ) ) {
			wanted = [];
		}

		( body.dataset.crEditorParity || '' ).split( ' ' ).forEach( function ( className ) {
			if ( className ) {
				added.push( className );
			}
		} );

		wanted.forEach( function ( className ) {
			wantedMap[ className ] = true;
		} );

		added.forEach( function ( className ) {
			if ( ! wantedMap[ className ] ) {
				body.classList.remove( className );
			}
		} );

		wanted.forEach( function ( className ) {
			if ( added.indexOf( className ) !== -1 ) {
				next.push( className );
			} else if ( ! body.classList.contains( className ) ) {
				body.classList.add( className );
				next.push( className );
			}
		} );

		body.dataset.crEditorParity = next.join( ' ' );
	};

	api.partOverride = function ( attributes, kindSlug, kinds, routerSlug ) {
		var next;
		var part = kinds && kinds[ kindSlug ] ? kinds[ kindSlug ].part : '';

		if ( ! attributes || attributes.slug !== routerSlug || ! part ) {
			return attributes;
		}

		next = Object.assign( {}, attributes );
		next.slug = part;
		return next;
	};

	api.guardSetAttributes = function ( setAttributes ) {
		return function ( attrs ) {
			var next = {};
			var key;

			for ( key in attrs ) {
				if ( Object.prototype.hasOwnProperty.call( attrs, key ) && 'slug' !== key && 'theme' !== key ) {
					next[ key ] = attrs[ key ];
				}
			}

			if ( Object.keys( next ).length ) {
				setAttributes( next );
			}
		};
	};

	// crc32 over UTF-8 bytes, as PHP's crc32() hashes a string: Stamps\seed() is crc32 of the parts joined by |.
	var CRC_TABLE = null;
	api.crc32 = function ( text ) {
		var bytes;
		var crc = -1;
		var i;
		var j;
		var c;
		if ( ! CRC_TABLE ) {
			CRC_TABLE = [];
			for ( i = 0; i < 256; i++ ) {
				c = i;
				for ( j = 0; j < 8; j++ ) {
					c = c & 1 ? 0xedb88320 ^ ( c >>> 1 ) : c >>> 1;
				}
				CRC_TABLE[ i ] = c >>> 0;
			}
		}
		bytes = unescape( encodeURIComponent( String( text ) ) );
		for ( i = 0; i < bytes.length; i++ ) {
			crc = ( crc >>> 8 ) ^ CRC_TABLE[ ( crc ^ bytes.charCodeAt( i ) ) & 0xff ];
		}
		return ( crc ^ -1 ) >>> 0;
	};

	// The aside scrap's paper and tilt, as AsideScrap\scrap_style( Stamps\seed( id, title ) ) prints them.
	api.scrapStyle = function ( postId, title, scrap ) {
		var seed = api.crc32( String( postId ) + '|' + ( title || '' ) );
		var pick = function ( shift, list ) {
			return list[ ( ( seed >>> shift ) & 0x7fffffff ) % Math.max( 1, list.length ) ];
		};
		return '--cr-scrap-paper:' + pick( scrap.paperShift, scrap.papers ) + ';--cr-scrap-tilt:' + pick( scrap.tiltShift, scrap.tilts );
	};

	// The levels the front prints from the post-content block down to the element
	// that holds the post's blocks: post-content, then the format's wrappers (the
	// aside scrap) when they apply to the kind, then Post Kinds' h-entry and its
	// content element. The canvas root plays the last level; the rest become real
	// elements around it, so descendant and child selectors match as on the front.
	api.planFor = function ( kindSlug, formatSlug, data, post ) {
		var format = data && data.formats ? data.formats[ formatSlug || 'standard' ] : null;
		var entry = kindSlug && data && data.entries ? data.entries[ kindSlug ] : null;
		var levels = [ { className: ( ( data && data.postContent ) || [] ).join( ' ' ), style: '' } ];

		if ( format && Array.isArray( format.wrappers ) && format.wrappers.length && Array.isArray( format.kinds ) && format.kinds.indexOf( kindSlug || '' ) !== -1 ) {
			format.wrappers.forEach( function ( wrapper, i ) {
				// The first scrap wrapper carries the seeded paper and tilt, from the saved title.
				var style = wrapper.style || '';
				if ( 0 === i && format.scrap && post ) {
					style = api.scrapStyle( post.id, post.title, format.scrap );
				}
				levels.push( { className: wrapper.className || '', style: style } );
			} );
		}
		if ( entry ) {
			levels.push( { className: ( entry.root || [] ).join( ' ' ), style: '' } );
			if ( entry.content ) {
				levels.push( { className: entry.content, style: '' } );
			}
		}

		return {
			bodyClasses: ( ( data && data.postBody ) || [] ).concat( format && Array.isArray( format.classes ) ? format.classes : [] ),
			wrappers: levels.slice( 0, -1 ),
			rootClasses: levels[ levels.length - 1 ].className.split( ' ' ).filter( Boolean ),
		};
	};

	api.isLayoutClass = function ( className ) {
		return /^(is-layout-|wp-block-post-content|has-global-padding$)/.test( className );
	};

	api.signature = function ( plan ) {
		return JSON.stringify( plan.wrappers );
	};

	var WRAP = 'crEditorParityWrap';

	function outerOf( body ) {
		var i;
		for ( i = 0; i < body.children.length; i++ ) {
			if ( body.children[ i ].dataset && body.children[ i ].dataset[ WRAP ] !== undefined ) {
				return body.children[ i ];
			}
		}
		return null;
	}

	function listOf( value ) {
		return ( value || '' ).split( ' ' ).filter( Boolean );
	}

	function setClasses( el, add, remove, key ) {
		var before = listOf( el.dataset[ key ] );
		var next = [];
		before.forEach( function ( c ) {
			if ( add.indexOf( c ) === -1 && el.classList.contains( c ) ) {
				el.classList.remove( c );
			}
		} );
		add.forEach( function ( c ) {
			if ( ! el.classList.contains( c ) ) {
				el.classList.add( c );
				next.push( c );
			} else if ( before.indexOf( c ) !== -1 ) {
				next.push( c );
			}
		} );
		remove.forEach( function ( c ) {
			if ( el.classList.contains( c ) ) {
				el.classList.remove( c );
			}
		} );
		if ( el.dataset[ key ] !== next.join( ' ' ) ) {
			el.dataset[ key ] = next.join( ' ' );
		}
	}

	// Put the canvas back as React rendered it: root a direct child of body, with
	// the classes this script moved or added undone.
	api.unwrap = function ( doc ) {
		var body = doc && doc.body;
		var outer = body ? outerOf( body ) : null;
		var root = doc ? doc.querySelector( '[data-cr-editor-parity-root]' ) : null;
		if ( outer && root && outer.contains( root ) ) {
			Node.prototype.insertBefore.call( body, root, outer );
		}
		if ( outer ) {
			Node.prototype.removeChild.call( body, outer );
		}
		if ( root ) {
			setClasses( root, [], [], 'crEditorParityRoot' );
			listOf( root.dataset.crEditorParityMoved ).forEach( function ( c ) {
				if ( ! root.classList.contains( c ) ) {
					root.classList.add( c );
				}
			} );
			delete root.dataset.crEditorParityMoved;
			delete root.dataset.crEditorParityRoot;
		}
	};

	// React keeps calling insertBefore and removeChild on body with the root as the
	// reference node. While the root sits inside the wrappers, point those calls at
	// the outer wrapper, or unwrap first, so React's view of body stays true.
	function shim( body ) {
		var insertBefore;
		var removeChild;
		var replaceChild;
		if ( body.crEditorParityShim ) {
			return;
		}
		body.crEditorParityShim = true;
		insertBefore = body.insertBefore;
		removeChild = body.removeChild;
		replaceChild = body.replaceChild;
		function inside( node ) {
			var outer = outerOf( body );
			return outer && node && node !== outer && node.parentNode !== body && outer.contains( node ) ? outer : null;
		}
		body.insertBefore = function ( node, ref ) {
			return insertBefore.call( body, node, inside( ref ) || ref );
		};
		body.removeChild = function ( node ) {
			if ( inside( node ) ) {
				api.unwrap( body.ownerDocument );
			}
			return removeChild.call( body, node );
		};
		body.replaceChild = function ( node, old ) {
			if ( inside( old ) ) {
				api.unwrap( body.ownerDocument );
			}
			return replaceChild.call( body, node, old );
		};
	}

	// Make the canvas match plan. Writes nothing when it already does, so a
	// MutationObserver that calls it back settles.
	api.syncCanvas = function ( doc, root, plan ) {
		var body = doc.body;
		var outer = outerOf( body );
		var sig = api.signature( plan );
		var moved;
		var inner;
		if ( ! plan.wrappers.length ) {
			if ( outer ) {
				api.unwrap( doc );
			}
			if ( root.dataset.crEditorParityRoot === undefined ) {
				root.dataset.crEditorParityRoot = '';
			}
			setClasses( root, plan.rootClasses, [], 'crEditorParityRoot' );
			return;
		}
		if ( outer && ( outer.dataset[ WRAP ] !== sig || ! outer.contains( root ) ) ) {
			api.unwrap( doc );
			outer = null;
		}
		moved = listOf( root.dataset.crEditorParityMoved );
		Array.prototype.forEach.call( root.classList, function ( c ) {
			if ( api.isLayoutClass( c ) && moved.indexOf( c ) === -1 ) {
				moved.push( c );
			}
		} );
		if ( ! outer ) {
			plan.wrappers.forEach( function ( level, i ) {
				var el = doc.createElement( 'div' );
				el.className = level.className;
				if ( level.style ) {
					el.setAttribute( 'style', level.style );
				}
				if ( 0 === i ) {
					el.dataset[ WRAP ] = sig;
					outer = el;
				} else {
					inner.appendChild( el );
				}
				inner = el;
			} );
			shim( body );
			Node.prototype.insertBefore.call( body, outer, root );
			inner.appendChild( root );
		}
		moved.forEach( function ( c ) {
			if ( ! outer.classList.contains( c ) ) {
				outer.classList.add( c );
			}
		} );
		if ( root.dataset.crEditorParityMoved !== moved.join( ' ' ) ) {
			root.dataset.crEditorParityMoved = moved.join( ' ' );
		}
		setClasses( root, plan.rootClasses, moved, 'crEditorParityRoot' );
	};

	if ( typeof module !== 'undefined' && module.exports ) {
		module.exports = api;
		return;
	}

	if ( ! root.wp || ! root.courtneyrEditorParity ) {
		return;
	}

	( function () {
		var wp = root.wp;
		var data = root.courtneyrEditorParity;
		var lastBody = null;
		var lastClasses = '';

		function currentKindSlug( select ) {
			var core;
			var editor;
			var editSite;
			var ids = [];
			var context;
			var post;
			var terms;

			try {
				core = select( 'core' );
				editor = select( 'core/editor' );
				if ( editor && editor.getCurrentPostType && editor.getCurrentPostType() === 'post' ) {
					ids = editor.getEditedPostAttribute( 'kind' ) || [];
				} else {
					editSite = select( 'core/edit-site' );
					if ( editSite && editSite.getEditedPostContext ) {
						context = editSite.getEditedPostContext();
						if ( context && context.postType === 'post' && core && core.getEntityRecord ) {
							post = core.getEntityRecord( 'postType', 'post', context.postId );
							ids = post && post.kind ? post.kind : [];
						}
					}
				}

				terms = core && core.getEntityRecords ? core.getEntityRecords( 'taxonomy', 'kind', { per_page: -1 } ) : [];
				return api.kindSlugFromIds( ids, terms || [] );
			} catch ( e ) {
				return '';
			}
		}

		// The post editor showing the post alone: its canvas root stands in for the
		// single template's post-content block. Template previews and the Site
		// Editor keep their own structure and only get the body classes.
		function postOnlyFormat( select ) {
			var editor = select( 'core/editor' );
			if ( ! editor || ! editor.getCurrentPostType || editor.getCurrentPostType() !== 'post' ) {
				return null;
			}
			if ( editor.getRenderingMode && editor.getRenderingMode() !== 'post-only' ) {
				return null;
			}
			return editor.getEditedPostAttribute( 'format' ) || 'standard';
		}

		// The saved title, not the edited one: the visitor render seeds from what is saved, so the canvas
		// re-seeds when a save changes the title.
		function savedPost( select ) {
			var editor = select( 'core/editor' );
			return {
				id: editor.getCurrentPostId(),
				title: editor.getCurrentPostAttribute( 'title' ) || '',
			};
		}

		var observed = null;
		var observer = null;

		function watch( doc, canvasRoot ) {
			if ( ! root.MutationObserver ) {
				return;
			}
			if ( ! observer ) {
				observer = new root.MutationObserver( sync );
			}
			if ( observed !== canvasRoot ) {
				observer.disconnect();
				observer.observe( doc.body, { childList: true, attributes: true, attributeFilter: [ 'class' ] } );
				if ( canvasRoot ) {
					observer.observe( canvasRoot, { attributes: true, attributeFilter: [ 'class' ] } );
				}
				observed = canvasRoot;
			}
		}

		function sync() {
			var iframe;
			var doc;
			var body;
			var slug;
			var format;
			var plan;
			var wanted;
			var classString;
			var canvasRoot;

			try {
				iframe = root.document.querySelector( 'iframe[name="editor-canvas"]' );
				doc = iframe && iframe.contentDocument ? iframe.contentDocument : null;
				body = doc ? doc.body : null;
				slug = currentKindSlug( wp.data.select );
				format = postOnlyFormat( wp.data.select );
				plan = null === format ? null : api.planFor( slug, format, data, savedPost( wp.data.select ) );
				wanted = api.classesFor( slug, data.kinds ).concat( plan ? plan.bodyClasses : [] ).filter( function ( c, i, all ) {
					return all.indexOf( c ) === i;
				} );
				classString = wanted.join( ' ' );

				if ( ! ( body && body === lastBody && classString === lastClasses && wanted.every( function ( c ) {
					return body.classList.contains( c );
				} ) ) ) {
					api.syncClasses( body, wanted );
					lastBody = body;
					lastClasses = classString;
				}

				if ( ! doc || ! body ) {
					return;
				}
				canvasRoot = doc.querySelector( '[data-cr-editor-parity-root]' ) || doc.querySelector( 'body > .is-root-container.wp-block-post-content' );
				if ( plan && canvasRoot ) {
					api.syncCanvas( doc, canvasRoot, plan );
				} else if ( canvasRoot ) {
					api.unwrap( doc );
				}
				watch( doc, canvasRoot );
			} catch ( e ) {}
		}

		function KindPartEdit( props ) {
			var slug = wp.data.useSelect( function ( select ) {
				return currentKindSlug( select );
			}, [] );
			var next = api.partOverride( props.attributes, slug, data.kinds, data.routerSlug );

			if ( next !== props.attributes ) {
				return wp.element.createElement(
					props.BlockEdit,
					Object.assign(
						{},
						props,
						{
							attributes: next,
							setAttributes: api.guardSetAttributes( props.setAttributes )
						}
					)
				);
			}

			return wp.element.createElement( props.BlockEdit, props );
		}

		try {
			wp.data.subscribe( sync );
		} catch ( e ) {}

		try {
			new root.MutationObserver( sync ).observe( root.document.body, { childList: true, subtree: true } );
		} catch ( e ) {}

		try {
			root.document.addEventListener( 'load', sync, true );
		} catch ( e ) {}

		try {
			wp.hooks.addFilter(
				'editor.BlockEdit',
				'courtneyr/editor-parity',
				wp.compose.createHigherOrderComponent( function ( BlockEdit ) {
					return function ( props ) {
						if ( props.name !== 'core/template-part' ) {
							return wp.element.createElement( BlockEdit, props );
						}

						return wp.element.createElement( KindPartEdit, Object.assign( {}, props, { BlockEdit: BlockEdit } ) );
					};
				}, 'withKindPart' )
			);
		} catch ( e ) {}

		sync();
	} )();
} )( typeof window !== 'undefined' ? window : globalThis );
