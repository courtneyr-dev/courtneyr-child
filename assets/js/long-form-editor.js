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
	var InspectorControls = wp.blockEditor.InspectorControls;
	var PanelBody = wp.components.PanelBody;
	var ToggleControl = wp.components.ToggleControl;
	var VisuallyHidden = wp.components.VisuallyHidden;
	var parse = wp.blockSerializationDefaultParser.parse;
	var count = wp.wordcount.count;
	var __ = wp.i18n.__;
	var _x = wp.i18n._x;
	var _n = wp.i18n._n;
	var sprintf = wp.i18n.sprintf;

	// Only the Time to Read block the Long-form article template owns; every other one is core's.
	function isMarked( attributes ) {
		return ( ( attributes && attributes.className ) || '' ).split( ' ' ).indexOf( config.marker ) !== -1;
	}

	// Drop each nonProseTags element with its whole balanced subtree, as inc/long-form.php
	// strip_non_prose() does: a figure inside a figure goes with its caption, and an element
	// left open runs to the end.
	function stripNonProse( html ) {
		var tags = ( config.nonProseTags || [] ).map( function ( tag ) {
			return tag.toLowerCase();
		} );
		var token = /<(\/?)([a-zA-Z0-9-]+)[^>]*(>|$)/g;
		var out = '';
		var at = 0;
		var open = null;
		var depth = 0;
		var match;
		var name;
		var close;
		var selfClosing;
		while ( ( match = token.exec( html ) ) ) {
			name = match[ 2 ].toLowerCase();
			close = match[ 1 ] === '/';
			selfClosing = ! close && match[ 3 ] === '>' && match[ 0 ].charAt( match[ 0 ].length - 2 ) === '/';
			if ( open === null ) {
				if ( close || tags.indexOf( name ) === -1 ) {
					continue;
				}
				out += html.slice( at, match.index ) + ' ';
				at = token.lastIndex;
				if ( ! selfClosing ) {
					open = name;
					depth = 1;
				}
			} else if ( name === open && ! selfClosing ) {
				depth += close ? -1 : 1;
				if ( depth === 0 ) {
					open = null;
					at = token.lastIndex;
				}
			}
		}
		return open === null ? out + html.slice( at ) : out;
	}

	// The server strips registered shortcodes, and what they enclose, with strip_shortcodes()
	// before counting, and runs no handler. The editor has no handlers either: it strips by
	// bracket syntax, with core's shortcode parser, the tags the server had registered when
	// the editor loaded (config.shortcodeTags). A tag the server registers only after that,
	// on the front end alone, is stripped there and counted here as the text it is.
	// The match groups are those of PHP's get_shortcode_regex(); like strip_shortcode_tag(),
	// keep only the escape brackets, so `[[tag]]` reads as `[tag]`. (wp.shortcode.replace()
	// can't remove a tag: the legacy shortcode script, loaded in the editor too, keeps the
	// match when the callback returns ''.)
	function stripShortcodes( html ) {
		( config.shortcodeTags || [] ).forEach( function ( tag ) {
			// wp.shortcode.regexp() puts the tag into the pattern as written, and a
			// registered name may hold regular-expression characters, such as `(`.
			var escaped = String( tag ).replace( /[.*+?^${}()|[\]\\\/]/g, '\\$&' );
			html = html.replace( wp.shortcode.regexp( escaped ), function ( match, left ) {
				var right = arguments[ 7 ];
				return left === '[' && right === ']' ? match.slice( 1, -1 ) : left + right;
			} );
		} );
		return html;
	}

	// Prose and all text, as inc/long-form.php reading_texts() builds them. getPattern( ref )
	// returns a published synced pattern's content, or null.
	function readingTexts( blocks, getPattern, seen ) {
		var out = { prose: '', all: '' };
		seen = seen || [];
		( blocks || [] ).forEach( function ( block ) {
			var name = block.blockName;
			var html = block.innerHTML || '';
			var inner = block.innerBlocks || [];
			var innerSeen = seen;
			var ref;
			var pattern;
			var nested;
			if ( name === 'core/block' ) {
				ref = parseInt( ( block.attrs && block.attrs.ref ) || 0, 10 );
				pattern = ref > 0 && seen.indexOf( ref ) === -1 && getPattern ? getPattern( ref ) : null;
				inner = typeof pattern === 'string' ? parse( pattern ) : [];
				innerSeen = seen.concat( [ ref ] );
			} else if ( ! name || name === 'core/freeform' ) {
				out.all += ' ' + html;
				out.prose += ' ' + stripNonProse( html );
			} else {
				out.all += ' ' + html;
				out.prose += config.proseBlocks.indexOf( name ) !== -1 ? ' ' + html : '';
			}
			if ( inner.length ) {
				nested = readingTexts( inner, getPattern, innerSeen );
				out.prose += ' ' + nested.prose;
				out.all += ' ' + nested.all;
			}
		} );
		return out;
	}

	function proseText( blocks, getPattern ) {
		return stripShortcodes( readingTexts( blocks, getPattern ).prose );
	}

	function wordType() {
		var type = _x( 'words', 'Word count type. Do not translate!' );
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

	// Prose words and all words, as inc/long-form.php reading() counts them: shortcodes
	// stripped from both.
	function reading( content, getPattern ) {
		var type = wordType();
		var texts = readingTexts( parse( content || '' ), getPattern );
		return { prose: count( stripShortcodes( texts.prose ), type ), total: count( stripShortcodes( texts.all ), type ) };
	}

	function passes( words, rate ) {
		rate = rate > 0 ? rate : config.defaultRate;
		return words.prose >= config.minMinutes * rate && words.total > 0 && words.prose >= config.minProseShare * words.total;
	}

	function showsTimeToRead( content, postType, format, kindIds, rate, getPattern ) {
		return isProseType( postType, format, kindIds ) && passes( reading( content, getPattern ), rate );
	}

	// Core's Time to Read wording, from the prose count, as the server prints it.
	function displayString( words, attributes ) {
		var rate = attributes.averageReadingSpeed > 0 ? attributes.averageReadingSpeed : config.defaultRate;
		var min;
		var max;
		if ( attributes.displayMode === 'words' ) {
			return wordType() === 'words'
				? sprintf( _n( '%s word', '%s words', words ), words.toLocaleString() )
				: sprintf( _n( '%s character', '%s characters', words ), words.toLocaleString() );
		}
		if ( attributes.displayAsRange !== false ) {
			max = Math.max( 1, Math.round( ( words / rate ) * 1.2 ) );
			min = Math.max( 1, Math.round( ( words / rate ) * 0.8 ) );
			return sprintf( _x( '%1$s–%2$s minutes', 'Range of minutes to read' ), min, min === max ? max + 1 : max );
		}
		min = Math.max( 1, Math.round( words / rate ) );
		return sprintf( _n( '%s minute', '%s minutes', min ), min );
	}

	function patternGetter( select ) {
		var core = select( 'core' );
		return function ( ref ) {
			var record = core.getEntityRecord( 'postType', 'wp_block', ref );
			var content;
			if ( ! record || record.status !== 'publish' || record.password ) {
				return null;
			}
			content = core.getEditedEntityRecord( 'postType', 'wp_block', ref ).content;
			content = typeof content === 'function' ? content( core.getEditedEntityRecord( 'postType', 'wp_block', ref ) ) : content;
			content = content && typeof content === 'object' ? content.raw : content;
			return typeof content === 'string' ? content : null;
		};
	}

	// null while the post loads, -1 when hidden, else the prose word count. A number, so
	// useSelect compares results by value.
	function useGate( context, rate ) {
		return useSelect(
			function ( select ) {
				var postId = context && context.postId;
				var postType = context && context.postType;
				var editor = select( 'core/editor' );
				var record;
				var content;
				var getPattern;
				var words;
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
				getPattern = patternGetter( select );
				words = reading( typeof content === 'string' ? content : '', getPattern );
				return isProseType( postType, record.format, config.kindRestBase ? record[ config.kindRestBase ] : [] ) && passes( words, rate ) ? words.prose : -1;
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

	// Shown: the prose estimate the front end prints, with its screen-reader label and core's
	// range setting. Toggling the range announces the new estimate.
	function Shown( props ) {
		var attributes = props.attributes || {};
		var blockProps = useBlockProps();
		var label = __( 'Estimated reading time:', 'courtneyr-child' );
		return el(
			wp.element.Fragment,
			null,
			attributes.displayMode === 'words'
				? null
				: el(
						InspectorControls,
						null,
						el(
							PanelBody,
							{ title: __( 'Settings' ) },
							el( ToggleControl, {
								label: __( 'Display as range' ),
								checked: attributes.displayAsRange !== false,
								onChange: function () {
									var next = Object.assign( {}, attributes, { displayAsRange: attributes.displayAsRange === false } );
									props.setAttributes( { displayAsRange: next.displayAsRange } );
									wp.a11y.speak( label + ' ' + displayString( props.prose, next ), 'polite' );
								},
							} )
						)
				  ),
			el( 'div', blockProps, el( VisuallyHidden, { as: 'span' }, label + ' ' ), displayString( props.prose, attributes ) )
		);
	}

	function Gated( props ) {
		var gate = useGate( props.context, ( props.attributes && props.attributes.averageReadingSpeed ) || config.defaultRate );
		if ( gate === null ) {
			return el( props.BlockEdit, props.blockProps );
		}
		return gate >= 0 ? el( Shown, Object.assign( {}, props, { prose: gate } ) ) : el( Hidden, props );
	}

	var withGate = wp.compose.createHigherOrderComponent( function ( BlockEdit ) {
		return function ( props ) {
			if ( props.name !== 'core/post-time-to-read' || ! isMarked( props.attributes ) ) {
				return el( BlockEdit, props );
			}
			return el( Gated, {
				BlockEdit: BlockEdit,
				blockProps: props,
				context: props.context,
				attributes: props.attributes,
				setAttributes: props.setAttributes,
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

	window.courtneyrLongFormGate = { isMarked: isMarked, proseText: proseText, reading: reading, showsTimeToRead: showsTimeToRead, displayString: displayString };
} )( window.wp, window.courtneyrLongForm );
