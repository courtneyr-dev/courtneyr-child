// Chrome DevTools Protocol half of `npm run sweep`: forces :hover and :visited on an element
// (getComputedStyle hides :visited colors from page scripts) and finds which stylesheet set the
// color or background that failed, so each failure gets an owner.
const KEEP = [ 'color', 'background-color', 'opacity' ];

export async function openCdp( page ) {
	const cdp = await page.context().newCDPSession( page );
	const sheets = new Map();
	cdp.on( 'CSS.styleSheetAdded', ( { header } ) => sheets.set( header.styleSheetId, header ) );
	await cdp.send( 'DOM.enable' );
	await cdp.send( 'CSS.enable' );
	return { cdp, sheets, ownerIds: new Map(), host: new URL( page.url() ).host };
}

// Document node of the page or of the editor canvas. Each DOM.getDocument call invalidates the
// node ids handed out before it, so take one per lookup pass and query it for every attribute.
export async function docNode( session, frameSelector ) {
	const { cdp } = session;
	const { root } = await cdp.send( 'DOM.getDocument', { depth: frameSelector ? -1 : 0, pierce: !! frameSelector } );
	if ( ! frameSelector ) {
		return root.nodeId;
	}
	const { nodeId } = await cdp.send( 'DOM.querySelector', { nodeId: root.nodeId, selector: frameSelector } );
	const find = ( n ) => ( n.nodeId === nodeId ? n : ( n.children || [] ).map( find ).find( Boolean ) );
	return find( root )?.contentDocument?.nodeId || null;
}

// Map of attribute value to nodeId for every element carrying `attr`.
export async function markedNodes( session, docId, attr ) {
	const out = new Map();
	if ( ! docId ) {
		return out;
	}
	const { nodeIds } = await session.cdp.send( 'DOM.querySelectorAll', { nodeId: docId, selector: `[${ attr }]` } );
	for ( const nodeId of nodeIds ) {
		const { attributes } = await session.cdp.send( 'DOM.getAttributes', { nodeId } );
		out.set( attributes[ attributes.indexOf( attr ) + 1 ], nodeId );
	}
	return out;
}

export async function forcedStyle( session, nodeId, states ) {
	const { cdp } = session;
	await cdp.send( 'CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states } );
	const { computedStyle } = await cdp.send( 'CSS.getComputedStyleForNode', { nodeId } );
	await cdp.send( 'CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] } );
	const out = {};
	for ( const { name, value } of computedStyle ) {
		if ( KEEP.includes( name ) ) {
			out[ name === 'background-color' ? 'backgroundColor' : name ] = value;
		}
	}
	return out;
}

async function sheetOwner( session, styleSheetId ) {
	const header = session.sheets.get( styleSheetId );
	if ( ! header ) {
		return { owner: 'unknown', source: styleSheetId };
	}
	if ( header.origin === 'user-agent' ) {
		return { owner: 'user-agent', source: 'browser default' };
	}
	let source = header.sourceURL || '';
	if ( header.isInline || ! source || source.startsWith( 'http' ) === false ) {
		let id = session.ownerIds.get( header.ownerNode );
		if ( id === undefined && header.ownerNode ) {
			try {
				const { node } = await session.cdp.send( 'DOM.describeNode', { backendNodeId: header.ownerNode } );
				const attrs = node.attributes || [];
				id = attrs[ attrs.indexOf( 'id' ) + 1 ] || '';
			} catch {
				id = '';
			}
			session.ownerIds.set( header.ownerNode, id );
		}
		if ( header.isInline ) {
			source = `<style id="${ id || '' }">`;
			return { owner: ownerOfInline( id ), source };
		}
	}
	return { owner: ownerOfUrl( source, session.host ), source: source.replace( /^https?:\/\/[^/]+/, '' ).replace( /\?.*$/, '' ) };
}

// A sheet from another host (yoast.com's styles on a Yoast screen) is that host's: external content.
export function ownerOfUrl( url, host ) {
	const from = ( url.match( /^https?:\/\/([^/]+)/ ) || [] )[ 1 ];
	if ( from && host && from !== host ) {
		return `external:${ from }`;
	}
	let m = url.match( /\/wp-content\/themes\/([^/]+)\// );
	if ( m ) {
		return m[ 1 ] === 'courtneyr-child' ? 'theme' : `theme:${ m[ 1 ] }`;
	}
	m = url.match( /\/wp-content\/plugins\/([^/]+)\// );
	if ( m ) {
		return `plugin:${ m[ 1 ] }`;
	}
	if ( /\/wp-(includes|admin)\//.test( url ) ) {
		return 'core';
	}
	return 'unknown';
}

// Inline <style> blocks carry the handle WordPress printed them for.
export function ownerOfInline( id ) {
	if ( ! id ) {
		return 'unknown';
	}
	if ( /^global-styles-inline-css$/.test( id ) ) {
		return 'theme';
	}
	if ( /^(courtneyr|cr-|ollie)/.test( id ) ) {
		return id.startsWith( 'ollie' ) ? 'theme:ollie' : 'theme';
	}
	if ( /^(wp-|core-|admin-bar|dashicons|common|forms|buttons|edit|media|global-styles|classic-theme|block-)/.test( id ) ) {
		return 'core';
	}
	if ( /yoast|wpseo/.test( id ) ) {
		return 'plugin:wordpress-seo';
	}
	if ( /post-kinds|pkiw/.test( id ) ) {
		return 'plugin:post-kinds-for-indieweb';
	}
	return `inline:${ id }`;
}

function winner( style, props ) {
	if ( ! style ) {
		return null;
	}
	let best = null;
	for ( const p of style.cssProperties || [] ) {
		if ( props.includes( p.name ) && p.parsedOk !== false && ! p.disabled && p.value ) {
			if ( ! best || p.important || ! best.important ) {
				best = { value: p.value, important: !! p.important };
			}
		}
	}
	return best;
}

// The declaration that wins for `prop` on a node, following inheritance for color.
export async function declOwner( session, nodeId, prop, states = [] ) {
	const { cdp } = session;
	const props = {
		'background-color': [ 'background-color', 'background' ],
		'outline-color': [ 'outline-color', 'outline' ],
		'outline-style': [ 'outline-style', 'outline' ],
		'border-bottom-color': [ 'border-bottom-color', 'border-color', 'border-bottom', 'border' ],
	}[ prop ] || [ prop ];
	if ( states.length ) {
		await cdp.send( 'CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states } );
	}
	let res;
	try {
		res = await cdp.send( 'CSS.getMatchedStylesForNode', { nodeId } );
	} finally {
		if ( states.length ) {
			await cdp.send( 'CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] } );
		}
	}
	const levels = [ { inlineStyle: res.inlineStyle, matchedCSSRules: res.matchedCSSRules } ];
	if ( prop === 'color' ) {
		levels.push( ...( res.inherited || [] ) );
	}
	for ( let depth = 0; depth < levels.length; depth++ ) {
		const level = levels[ depth ];
		let best = null;
		for ( const match of level.matchedCSSRules || [] ) {
			const w = winner( match.rule.style, props );
			if ( w && ( ! best || w.important || ! best.important ) ) {
				best = { ...w, rule: match.rule };
			}
		}
		const inline = winner( level.inlineStyle, props );
		if ( inline && ( ! best || ! best.important || inline.important ) ) {
			return { owner: 'inline-style', source: 'style attribute', value: inline.value, inherited: depth > 0 };
		}
		if ( best ) {
			const where = best.rule.origin === 'user-agent' ? { owner: 'user-agent', source: 'browser default' } : await sheetOwner( session, best.rule.styleSheetId );
			const selector = best.rule.selectorList?.text || '';
			const line = best.rule.style?.range ? best.rule.style.range.startLine + 1 : null;
			return { ...where, selector: selector.slice( 0, 160 ), line, value: best.value, inherited: depth > 0 };
		}
	}
	return { owner: 'user-agent', source: 'initial value', value: null, inherited: true };
}

// First node in the document matching `selector`, or null.
export async function nodeBy( session, docId, selector ) {
	if ( ! docId ) {
		return null;
	}
	const { nodeId } = await session.cdp.send( 'DOM.querySelector', { nodeId: docId, selector } ).catch( () => ( { nodeId: 0 } ) );
	return nodeId || null;
}

// Every stylesheet on the page that comes from this theme or its parent (Ollie): a URL under their
// folders or an inline block printed for one of their handles. theme.json's inline global styles
// are listed as `global-styles`; they are this theme's only while it is the active one.
export async function themeSheets( session ) {
	const out = new Set();
	for ( const [ id, header ] of session.sheets ) {
		if ( header.origin === 'user-agent' ) {
			continue;
		}
		const where = await sheetOwner( session, id ).catch( () => null );
		if ( ! where ) {
			continue;
		}
		if ( where.source === '<style id="global-styles-inline-css">' ) {
			out.add( 'global-styles' );
		} else if ( where.owner === 'theme' || where.owner === 'theme:ollie' ) {
			out.add( where.source );
		}
	}
	return [ ...out ];
}

export const isThemeOwner = ( owner ) => owner === 'theme' || String( owner || '' ).startsWith( 'theme:' );

// Properties that place or size a box. A focus that lands outside the viewport or under a bar is
// the layout's doing, so its owner is whoever set one of these on the element or an ancestor.
const LAYOUT = [ 'display', 'position', 'float', 'flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'flex-wrap', 'flex-direction', 'order', 'min-width', 'width', 'max-width', 'margin-left', 'margin-right', 'margin-inline-start', 'margin-inline-end', 'left', 'right', 'top', 'inset', 'transform', 'overflow', 'overflow-x', 'white-space', 'justify-content', 'grid-template-columns', 'z-index' ];

// Properties that make a box cover what is under it. The browser's hit test, which decides what
// covers a control, follows placement, size, display, visibility and pointer events, not paint: a
// box only recolored covers the same control in light mode too.
const COVER = [ ...LAYOUT, 'height', 'min-height', 'bottom', 'visibility', 'pointer-events' ];

// Who placed a box that covers a focused control: every non-default rule on the node that sets one of
// those properties, the theme's first when it set any (a cover the theme placed is the theme's,
// whoever printed the markup), else the first owner found.
export async function coverRule( session, nodeId ) {
	const res = await session.cdp.send( 'CSS.getMatchedStylesForNode', { nodeId } );
	const found = [];
	if ( ( res.inlineStyle?.cssProperties || [] ).some( ( p ) => COVER.includes( p.name ) && p.value && ! p.disabled ) ) {
		found.push( { owner: 'inline-style', source: 'style attribute', selector: '', value: '' } );
	}
	for ( const match of [ ...( res.matchedCSSRules || [] ) ].reverse() ) {
		if ( match.rule.origin === 'user-agent' ) {
			continue;
		}
		const hit = ( match.rule.style?.cssProperties || [] ).find( ( p ) => COVER.includes( p.name ) && p.value && ! p.disabled && p.parsedOk !== false );
		if ( hit ) {
			const where = await sheetOwner( session, match.rule.styleSheetId );
			found.push( { ...where, selector: ( match.rule.selectorList?.text || '' ).slice( 0, 160 ), line: match.rule.style?.range ? match.rule.style.range.startLine + 1 : null, value: `${ hit.name }: ${ hit.value }` } );
		}
	}
	return found.find( ( x ) => isThemeOwner( x.owner ) && ! /global-styles/.test( x.source ) ) || found[ 0 ] || null;
}

// The theme's rule, if any, among those that set a layout property on this node (not inherited).
export async function themeLayoutRule( session, nodeId ) {
	const res = await session.cdp.send( 'CSS.getMatchedStylesForNode', { nodeId } );
	for ( const match of [ ...( res.matchedCSSRules || [] ) ].reverse() ) {
		if ( match.rule.origin === 'user-agent' ) {
			continue;
		}
		const hit = ( match.rule.style?.cssProperties || [] ).find( ( p ) => LAYOUT.includes( p.name ) && p.value && ! p.disabled && p.parsedOk !== false );
		if ( ! hit ) {
			continue;
		}
		const where = await sheetOwner( session, match.rule.styleSheetId );
		// theme.json's global styles set layout defaults on every page (`:where(body) { margin }`,
		// flex gaps); they don't place the toolbar or the page's own boxes, so they don't count.
		const selector = match.rule.selectorList?.text || '';
		if ( isThemeOwner( where.owner ) && ! /global-styles/.test( where.source ) && ! /^(:where\()?(html|body)\b/.test( selector ) ) {
			return { ...where, selector: ( match.rule.selectorList?.text || '' ).slice( 0, 160 ), line: match.rule.style?.range ? match.rule.style.range.startLine + 1 : null, value: `${ hit.name }: ${ hit.value }` };
		}
	}
	return null;
}
