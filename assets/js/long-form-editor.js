/**
 * Long-form article: the editor applies the server's Time to Read rule
 * (inc/long-form.php), so the canvas shows a reading time only where the
 * published post will.
 */
( function ( wp, config ) {
	if ( ! wp || ! config ) {
		return;
	}

	var el = wp.element.createElement;
	var useSelect = wp.data.useSelect;
	var useBlockProps = wp.blockEditor.useBlockProps;
	var parse = wp.blockSerializationDefaultParser.parse;
	var count = wp.wordcount.count;
	var __ = wp.i18n.__;

	function stripNonProse( html ) {
		( config.nonProseTags || [] ).forEach( function ( tag ) {
			var pattern = new RegExp( '<' + tag + '\\b[\\s\\S]*?(</' + tag + '>|$)', 'gi' );
			html = html.replace( pattern, ' ' );
		} );
		return html;
	}

	function proseText( blocks ) {
		var text = '';
		( blocks || [] ).forEach( function ( block ) {
			if ( ! block.blockName ) {
				text += ' ' + stripNonProse( block.innerHTML || '' );
			} else if ( config.proseBlocks.indexOf( block.blockName ) !== -1 ) {
				text += ' ' + ( block.innerHTML || '' );
			}
			if ( block.innerBlocks && block.innerBlocks.length ) {
				text += ' ' + proseText( block.innerBlocks );
			}
		} );
		return text;
	}

	function wordType() {
		var type = wp.i18n._x( 'words', 'Word count type. Do not translate!' );
		return type === 'characters_excluding_spaces' || type === 'characters_including_spaces' ? type : 'words';
	}

	function isProseType( postType, format, kindIds ) {
		var allowed = config.proseKindIds || [];
		if ( postType !== 'post' ) {
			return false;
		}
		if ( format && format !== 'standard' ) {
			return false;
		}
		return ( kindIds || [] ).every( function ( id ) {
			return allowed.indexOf( id ) !== -1;
		} );
	}

	function showsTimeToRead( content, postType, format, kindIds, rate ) {
		var type = wordType();
		var prose;
		var total;
		if ( ! isProseType( postType, format, kindIds ) ) {
			return false;
		}
		rate = rate > 0 ? rate : config.defaultRate;
		prose = count( proseText( parse( content || '' ) ), type );
		if ( prose < config.minMinutes * rate ) {
			return false;
		}
		total = count( content || '', type );
		return total > 0 && prose >= config.minProseShare * total;
	}

	function useGate( context, rate ) {
		return useSelect(
			function ( select ) {
				var postId = context && context.postId;
				var postType = context && context.postType;
				var editor = select( 'core/editor' );
				var record;
				var content;
				if ( ! postId || ! postType ) {
					return null;
				}
				record = select( 'core' ).getEditedEntityRecord( 'postType', postType, postId );
				if ( ! record ) {
					return null;
				}
				if ( editor && editor.getCurrentPostId && editor.getCurrentPostId() === postId ) {
					content = editor.getEditedPostContent();
				} else {
					content = typeof record.content === 'function' ? record.content( record ) : record.content;
					if ( content && typeof content === 'object' ) {
						content = content.raw;
					}
				}
				return showsTimeToRead(
					typeof content === 'string' ? content : '',
					postType,
					record.format,
					config.kindRestBase ? record[ config.kindRestBase ] : [],
					rate
				);
			},
			[ context && context.postId, context && context.postType, rate ]
		);
	}

	function Hidden( props ) {
		// Unselected, it takes no space, as on the published post; selected, it explains why.
		var blockProps = useBlockProps( { className: 'cr-time-to-read-hidden', style: props.isSelected ? undefined : { display: 'contents' } } );
		return el(
			'div',
			blockProps,
			props.isSelected
				? el(
						'p',
						{ className: 'cr-time-to-read-hidden__note' },
						__( 'Time to Read is hidden on this post: it shows only on a standard Article with at least two minutes of prose that makes up half its words or more.', 'courtneyr-child' )
				  )
				: null
		);
	}

	function Gated( props ) {
		var gate = useGate( props.context, ( props.attributes && props.attributes.averageReadingSpeed ) || config.defaultRate );
		return gate === false ? el( Hidden, props ) : el( props.BlockEdit, props.blockProps );
	}

	var withGate = wp.compose.createHigherOrderComponent( function ( BlockEdit ) {
		return function ( props ) {
			if ( props.name !== 'core/post-time-to-read' ) {
				return el( BlockEdit, props );
			}
			return el( Gated, {
				BlockEdit: BlockEdit,
				blockProps: props,
				context: props.context,
				attributes: props.attributes,
				isSelected: props.isSelected,
			} );
		};
	}, 'withCourtneyrLongFormGate' );

	wp.hooks.addFilter( 'editor.BlockEdit', 'courtneyr-child/long-form-time-to-read', withGate );

	// The post editor's default view leaves the template out, so mark the canvas
	// body while the post uses the Long-form article template; inc/long-form.php
	// prints the indent rule under that class.
	function syncBodyClass() {
		var editor = wp.data.select( 'core/editor' );
		var iframe = document.querySelector( 'iframe[name="editor-canvas"]' );
		var body = iframe && iframe.contentDocument ? iframe.contentDocument.body : null;
		var on;
		if ( ! body || ! editor || ! editor.getCurrentPostType ) {
			return;
		}
		on = editor.getCurrentPostType() === 'post' && editor.getEditedPostAttribute( 'template' ) === config.template;
		if ( body.classList.contains( config.bodyClass ) !== on ) {
			body.classList.toggle( config.bodyClass, on );
		}
	}
	wp.data.subscribe( syncBodyClass );

	window.courtneyrLongFormGate = { proseText: proseText, showsTimeToRead: showsTimeToRead };
} )( window.wp, window.courtneyrLongForm );
