import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { pixelFingerprint } from '../baseline/diff.mjs';
import { decodePng } from '../baseline/png.mjs';

const require = createRequire( import.meta.url );
const brownies = '/2026/08/15/espresso-brownies/';
const soup = '/2026/08/14/tomato-basil-soup/';
const carrot = '/2026/08/05/carrot-cake/';
const disjoint = process.env.CR_RECIPE_MATRIX_DISJOINT_PATH;
const recipe = '.wprm-recipe-template-cr-binder';
const matrixRoot = '.pkiw-recipe-matrix';
const scrollRegion = '.pkiw-recipe-matrix__scroll';
const captures = process.env.CR_RECIPE_MATRIX_CAPTURES;
const references = process.env.CR_RECIPE_MATRIX_BASELINES;

function layoutOption( matrix, name ) {
	return matrix.getByRole( 'radio', { name, exact: true } ).or( matrix.getByRole( 'button', { name, exact: true } ) );
}

async function expectSelected( option, selected ) {
	const state = await option.getAttribute( 'role' ) === 'radio' ? 'aria-checked' : 'aria-pressed';
	await expect( option ).toHaveAttribute( state, String( selected ) );
}

async function openRecipe( page, path, width, mode = 'light', theme = mode === 'forced' ? 'light' : mode ) {
	const errors = [];
	page.on( 'pageerror', ( error ) => errors.push( error.message ) );
	page.on( 'console', ( message ) => {
		if ( message.type() === 'error' ) {
			errors.push( message.text() );
		}
	} );
	await page.setViewportSize( { width, height: 960 } );
	await page.emulateMedia( {
		colorScheme: ( mode === 'dark' && theme !== 'dark' ) || ( mode === 'forced' && theme === 'dark' ) ? 'dark' : 'light',
		forcedColors: mode === 'forced' ? 'active' : 'none',
		reducedMotion: 'reduce',
	} );
	await page.addInitScript( ( choice ) => {
		if ( choice ) {
			localStorage.setItem( 'courtneyr-theme', choice );
		}
	}, theme );
	expect( ( await page.goto( path ) ).status() ).toBe( 200 );
	await expect( page.locator( recipe ) ).toHaveCount( 1 );
	return errors;
}

async function checkPage( page, errors, mode = 'light', scope = null ) {
	await page.addScriptTag( { path: require.resolve( 'axe-core/axe.min.js' ) } );
	const violations = await page.evaluate( async ( { forced, selector } ) => {
		// The shared footer has nine contrast failures in forced colors on Classic pages too.
		const context = selector || ( forced ? { exclude: [ '.site-footer' ] } : document );
		const { violations: issues } = await window.axe.run( context );
		return issues.map( ( issue ) => ( { id: issue.id, targets: issue.nodes.map( ( node ) => node.target ) } ) );
	}, { forced: mode === 'forced', selector: scope } );
	expect( violations ).toEqual( [] );
	expect( await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth ) ).toBe( 0 );
	expect( errors ).toEqual( [] );
}

async function capture( page, target, name ) {
	if ( ! captures && ! references ) {
		return;
	}
	await page.evaluate( () => document.fonts.ready );
	const actual = await target.screenshot( {
		...( captures ? { path: join( captures, name ) } : {} ),
		animations: 'disabled',
		caret: 'hide',
		style: '.site-header, .cr-reading-progress { visibility: hidden !important; }',
	} );
	if ( references ) {
		const reference = await readFile( join( references, name ) );
		expect( pixelFingerprint( decodePng( reference ), decodePng( actual ) ).changed, name ).toBe( 0 );
	}
}

function measurePaint( cells, property ) {
	const canvas = document.createElement( 'canvas' ).getContext( '2d' );
	const pixel = ( ...layers ) => {
		canvas.clearRect( 0, 0, 1, 1 );
		for ( const paint of layers ) {
			canvas.fillStyle = paint;
			canvas.fillRect( 0, 0, 1, 1 );
		}
		return [ ...canvas.getImageData( 0, 0, 1, 1 ).data ].slice( 0, 3 );
	};
	const luminance = ( rgb ) => {
		const [ red, green, blue ] = rgb.map( ( byte ) => {
			const channel = byte / 255;
			return channel <= 0.04045 ? channel / 12.92 : ( ( channel + 0.055 ) / 1.055 ) ** 2.4;
		} );
		return ( red * 0.2126 ) + ( green * 0.7152 ) + ( blue * 0.0722 );
	};
	const contrast = ( a, b ) => ( Math.max( a, b ) + 0.05 ) / ( Math.min( a, b ) + 0.05 );
	return cells.map( ( cell ) => {
		const region = getComputedStyle( cell.closest( '.pkiw-recipe-matrix__scroll' ) );
		const surface = pixel( region.backgroundColor );
		const fill = pixel( region.backgroundColor, getComputedStyle( cell )[ property ] );
		return { vsSurface: contrast( luminance( fill ), luminance( surface ) ), rgb: fill.join( ',' ) };
	} );
}

for ( const width of [ 1440, 720, 375, 320 ] ) {
	for ( const mode of [ 'light', 'dark', 'forced' ] ) {
		test( `Espresso Brownies at ${ width }px in ${ mode }`, async ( { page } ) => {
			const errors = await openRecipe( page, brownies, width, mode );
			const matrix = page.locator( recipe ).locator( matrixRoot );
			const table = matrix.getByRole( 'table', { name: 'Ingredients and recipe stages' } );
			await expect( table ).toBeVisible( { timeout: 2000 } );
			await expect( table.locator( 'thead th[scope="col"]' ) ).toHaveText( [
				'Ingredients', 'Step 3', 'Step 4', 'Step 5', 'Step 6', 'Step 7',
			] );
			await expect( table.locator( 'tbody th[scope="row"]' ) ).toHaveCount( 9 );
			await expect( table.locator( 'td[colspan="6"]' ) ).toHaveCount( 2 );
			expect( await table.locator( 'td[data-stage]' ).evaluateAll( ( cells ) => cells.map( ( cell ) => cell.rowSpan ) ) ).toEqual( [ 1, 4, 5, 9, 9 ] );
			const guides = await table.locator( 'tbody th[scope="row"]' ).evaluateAll( ( rows ) => rows.map( ( row ) => {
				// A later stage may span this row from a cell higher in the table.
				const stages = row.closest( 'table' ).querySelectorAll( `td[data-stage][headers~="${ row.id }"]` );
				const [ first ] = Array.from( stages ).sort( ( a, b ) => Number( a.dataset.stage ) - Number( b.dataset.stage ) );
				if ( ! first ) return false;
				const guide = row.nextElementSibling;
				const ingredient = row.getBoundingClientRect();
				const target = first.getBoundingClientRect().left;
				if ( ingredient.right === target ) return true;
				return guide?.hasAttribute( 'data-ingredient-guide' ) &&
					guide.getBoundingClientRect().left === ingredient.right &&
					guide.getBoundingClientRect().right === target &&
					getComputedStyle( guide ).borderTop === getComputedStyle( row ).borderTop &&
					getComputedStyle( guide ).borderTopWidth === '1px';
			} ) );
			expect( guides ).toEqual( Array( 9 ).fill( true ) );
			const rules = await table.locator( '[data-ingredient-guide]' ).evaluateAll( measurePaint, 'borderTopColor' );
			expect( rules.length ).toBeGreaterThan( 0 );
			for ( const rule of rules ) {
				expect( rule.vsSurface, `ingredient guide ${ rule.rgb } against the table surface` ).toBeGreaterThanOrEqual( 3 );
			}
			const headerLinks = await table.locator( 'td[data-stage]' ).evaluateAll( ( cells ) => cells.map( ( cell ) => {
				const table = cell.closest( 'table' );
				const step = table.tHead.rows[ 0 ].cells[ Number( cell.dataset.stage ) ];
				const ingredients = Array.from( table.tBodies[ 0 ].rows )
					.slice( cell.parentElement.sectionRowIndex, cell.parentElement.sectionRowIndex + cell.rowSpan )
					.map( ( row ) => row.querySelector( 'th[scope="row"]' )?.id );
				return {
					actual: cell.headers.split( /\s+/ ),
					expected: [ step.id, ...ingredients ],
				};
			} ) );
			for ( const { actual, expected } of headerLinks ) {
				expect( expected ).not.toContain( '' );
				expect( expected ).not.toContain( undefined );
				expect( actual ).toEqual( expected );
			}
			await expect( page.locator( '#courtneyr-recipe-matrix-css' ) ).toHaveCount( 1 );
			const toolbar = matrix.getByRole( 'radiogroup', { name: 'Recipe layout' } );
			await expect( toolbar.getByRole( 'radio', { name: 'Matrix', exact: true } ) ).toBeChecked();
			await expect( toolbar.getByRole( 'radio', { name: 'Classic list', exact: true } ) ).not.toBeChecked();
			await expect( toolbar.locator( '[aria-pressed]' ) ).toHaveCount( 0 );
			await matrix.locator( '.pkiw-recipe-matrix__heading' ).scrollIntoViewIfNeeded();
			await checkPage( page, errors, mode );

			if ( mode === 'light' || width === 1440 || width === 375 || ( width === 720 && mode === 'dark' ) ) {
				await capture( page, page.locator( '.cr-binder-recipe__matrix' ), `espresso-brownies-${ width }-${ mode }.png` );
			}
			if ( width <= 375 ) {
				const region = matrix.locator( scrollRegion );
				const hint = matrix.locator( '.cr-binder-recipe__matrix-hint' );
				await expect.poll( () => region.evaluate( ( el ) => el.scrollWidth - el.clientWidth ) ).toBeGreaterThan( 0 );
				await expect( hint ).toBeVisible();
				await expect( hint ).toHaveAttribute( 'id', /-scroll-hint$/ );
				await expect( region ).toHaveAttribute( 'aria-describedby', await hint.getAttribute( 'id' ) );
				await region.focus();
				await page.keyboard.press( 'ArrowRight' );
				await expect.poll( () => region.evaluate( ( el ) => Math.abs( el.scrollLeft ) ) ).toBeGreaterThan( 0 );

				await page.setViewportSize( { width: 1440, height: 960 } );
				await expect.poll( () => region.evaluate( ( el ) => el.scrollWidth - el.clientWidth ) ).toBe( 0 );
				await expect( hint ).toBeHidden();
				await expect( matrix.locator( scrollRegion + '[aria-describedby]' ) ).toHaveCount( 0 );
			}
		} );
	}
}

test( 'the scroll hint follows viewport changes without ResizeObserver', async ( { page } ) => {
	await page.addInitScript( () => {
		window.ResizeObserver = undefined;
	} );
	await openRecipe( page, brownies, 375 );
	const matrix = page.locator( recipe ).locator( matrixRoot );
	const hint = matrix.locator( '.cr-binder-recipe__matrix-hint' );
	const region = matrix.locator( scrollRegion );
	await expect( hint ).toBeVisible();
	await expect( region ).toHaveAttribute( 'aria-describedby', await hint.getAttribute( 'id' ) );

	await page.setViewportSize( { width: 1440, height: 960 } );
	await expect( hint ).toBeHidden();
	await expect( matrix.locator( scrollRegion + '[aria-describedby]' ) ).toHaveCount( 0 );
} );

for ( const theme of [ 'system', null ] ) {
	test( `the OS dark scheme darkens the matrix with ${ theme || 'no data-theme attribute' }`, async ( { page } ) => {
		const errors = await openRecipe( page, brownies, 375, 'dark', theme );
		if ( theme ) {
			await expect( page.locator( 'html' ) ).toHaveAttribute( 'data-theme', theme );
		} else {
			await page.locator( 'html' ).evaluate( ( html ) => html.removeAttribute( 'data-theme' ) );
		}
		const region = page.locator( recipe ).locator( scrollRegion );
		await expect( region ).toHaveCSS( 'background-color', 'rgb(26, 23, 20)' );
		await expect( page.locator( recipe ).locator( '.pkiw-recipe-matrix__verb' ).first() ).toHaveCSS( 'color', 'rgb(251, 250, 245)' );
		await region.scrollIntoViewIfNeeded();
		await checkPage( page, errors, 'dark' );
	} );
}

for ( const [ mode, theme ] of [ [ 'light', 'light' ], [ 'dark', 'dark' ], [ 'dark', 'system' ], [ 'dark', null ], [ 'forced', 'light' ] ] ) {
	test( `matrix contrast and stage edges in ${ mode } with ${ theme || 'no data-theme attribute' }`, async ( { page } ) => {
		await openRecipe( page, brownies, 1440, mode, theme );
		const html = page.locator( 'html' );
		if ( theme === null ) {
			await html.evaluate( ( el ) => el.removeAttribute( 'data-theme' ) );
		} else {
			await expect( html ).toHaveAttribute( 'data-theme', theme );
		}
		const frame = page.locator( `${ recipe } ${ scrollRegion }` );
		await frame.focus();
		await expect( frame ).toHaveCSS( 'outline-style', 'solid' );
		if ( mode !== 'forced' ) {
			const surface = mode === 'dark' ? 'rgb(26, 23, 20)' : 'rgb(251, 250, 245)';
			const ink = mode === 'dark' ? 'rgb(251, 250, 245)' : 'rgb(36, 28, 74)';
			await expect( frame ).toHaveCSS( 'background-color', surface );
			await expect( frame ).toHaveCSS( 'color', ink );
			// The switch sits on the binder sheet, so it keeps the sheet's colors in every theme.
			const sheetInk = 'rgb(36, 28, 74)';
			const sheetPaper = 'rgb(251, 250, 245)';
			const selected = page.getByRole( 'radio', { name: 'Matrix', exact: true } );
			const other = page.getByRole( 'radio', { name: 'Classic list', exact: true } );
			await expect( selected ).toHaveCSS( 'background-color', sheetInk );
			await expect( selected ).toHaveCSS( 'color', sheetPaper );
			await expect( other ).toHaveCSS( 'background-color', sheetPaper );
			await expect( other ).toHaveCSS( 'color', sheetInk );
		}
		const edges = await frame.locator( '.pkiw-recipe-matrix__step' ).evaluateAll( ( cells ) => {
			const canvas = document.createElement( 'canvas' ).getContext( '2d' );
			const pixel = ( ...layers ) => {
				canvas.clearRect( 0, 0, 1, 1 );
				for ( const paint of layers ) {
					canvas.fillStyle = paint;
					canvas.fillRect( 0, 0, 1, 1 );
				}
				return [ ...canvas.getImageData( 0, 0, 1, 1 ).data ].slice( 0, 3 );
			};
			const luminance = ( rgb ) => {
				const [ red, green, blue ] = rgb.map( ( byte ) => {
					const channel = byte / 255;
					return channel <= 0.04045 ? channel / 12.92 : ( ( channel + 0.055 ) / 1.055 ) ** 2.4;
				} );
				return ( red * 0.2126 ) + ( green * 0.7152 ) + ( blue * 0.0722 );
			};
			const contrast = ( a, b ) => ( Math.max( a, b ) + 0.05 ) / ( Math.min( a, b ) + 0.05 );

			return cells.map( ( cell ) => {
				const paint = getComputedStyle( cell );
				const region = cell.closest( '.pkiw-recipe-matrix__scroll' );
				const framePaint = getComputedStyle( region );
				const bounds = region.getBoundingClientRect();
				const box = cell.getBoundingClientRect();
				const middleX = Math.round( box.left + box.width / 2 - bounds.left );
				const middleY = Math.round( box.top + box.height / 2 - bounds.top );
				const surface = luminance( pixel( framePaint.backgroundColor ) );
				const fill = luminance( pixel( framePaint.backgroundColor, paint.backgroundColor ) );
				const paper = matchMedia( '(forced-colors: active)' ).matches
					? surface
					: luminance( pixel( framePaint.getPropertyValue( '--page-paper' ).trim() ) );

				const ink = luminance( pixel( framePaint.backgroundColor, paint.backgroundColor, paint.color ) );
				const detail = cell.querySelector( '.pkiw-recipe-matrix__detail' );
				const muted = detail ? luminance( pixel( framePaint.backgroundColor, paint.backgroundColor, getComputedStyle( detail ).color ) ) : ink;
				const focusSurface = luminance( pixel( framePaint.backgroundColor, framePaint.outlineColor ) );
				const focusFill = luminance( pixel( framePaint.backgroundColor, paint.backgroundColor, framePaint.outlineColor ) );
				const sides = [
					[ 'Top', middleX, Math.round( box.top - bounds.top ), 0, 1 ],
					[ 'Right', Math.round( box.right - bounds.left ), middleY, 1, 0 ],
					[ 'Bottom', middleX, Math.round( box.bottom - bounds.top ), 0, 1 ],
					[ 'Left', Math.round( box.left - bounds.left ), middleY, 1, 0 ],
				].map( ( [ side, x, y, dx, dy ] ) => {
					const rgb = pixel( framePaint.backgroundColor, paint.backgroundColor, paint[ `border${ side }Color` ] );
					const edge = luminance( rgb );
					return {
						width: paint[ `border${ side }Width` ],
						style: paint[ `border${ side }Style` ],
						surface: contrast( edge, surface ),
						paper: contrast( edge, paper ),
						fill: contrast( edge, fill ),
						points: [ -2, -1, 0, 1, 2 ].map( ( offset ) => [ x + offset * dx, y + offset * dy ] ),
						rgb,
					};
				} );
				return {
					sides,
					ink: contrast( ink, fill ),
					muted: contrast( muted, fill ),
					frameInk: contrast( luminance( pixel( framePaint.backgroundColor, framePaint.color ) ), surface ),
					focus: contrast( focusFill, fill ),
					focusSurface: contrast( focusSurface, surface ),
				};
			} );
		} );
		expect( edges ).toHaveLength( 5 );
		const scan = decodePng( await frame.screenshot( { style: '.site-header, .cr-reading-progress { visibility: hidden !important; }' } ) );
		for ( const stage of edges ) {
			expect( stage.frameInk ).toBeGreaterThanOrEqual( 4.5 );
			expect( stage.ink ).toBeGreaterThanOrEqual( 4.5 );
			expect( stage.muted ).toBeGreaterThanOrEqual( 4.5 );
			expect( stage.focusSurface ).toBeGreaterThanOrEqual( 3 );
			expect( stage.focus ).toBeGreaterThanOrEqual( 3 );
		}
		for ( const side of edges.flatMap( ( stage ) => stage.sides ) ) {
			expect( side.width ).toBe( '1px' );
			expect( side.style ).toBe( 'solid' );
			expect( side.surface ).toBeGreaterThanOrEqual( 3 );
			expect( side.paper ).toBeGreaterThanOrEqual( 3 );
			expect( side.fill ).toBeGreaterThanOrEqual( 3 );
			const visible = side.points.some( ( [ x, y ] ) => {
				if ( x < 0 || y < 0 || x >= scan.width || y >= scan.height ) {
					return false;
				}
				const offset = ( y * scan.width + x ) * 4;
				return side.rgb.every( ( value, index ) => Math.abs( value - scan.data[ offset + index ] ) <= 1 );
			} );
			expect( visible, `the stage edge paints near ${ side.points[ 2 ].join( ', ' ) }` ).toBe( true );
		}
		const weakest = ( background ) => Math.min( ...edges.flatMap( ( stage ) => stage.sides ).map( ( side ) => side[ background ] ) ).toFixed( 2 );
		console.log( `${ mode } / ${ theme }: weakest stage edge ${ weakest( 'surface' ) }:1 against the table surface, ${ weakest( 'paper' ) }:1 against binder paper, ${ weakest( 'fill' ) }:1 against a tint` );
	} );
}

test( 'the dark forced-color palette keeps both layouts legible', async ( { page } ) => {
	const errors = await openRecipe( page, brownies, 375, 'forced', 'dark' );
	const binderMatrix = '.cr-binder-recipe__matrix';
	const component = page.locator( binderMatrix );
	await expect( component.locator( scrollRegion ) ).toHaveCSS( 'background-color', 'rgb(0, 0, 0)' );
	await component.locator( '.pkiw-recipe-matrix__heading' ).scrollIntoViewIfNeeded();
	await checkPage( page, errors, 'forced', binderMatrix );
	await layoutOption( component, 'Classic list' ).click();
	await expect( component.getByRole( 'heading', { name: 'Ingredients', exact: true } ) ).toBeVisible();
	await checkPage( page, errors, 'forced', binderMatrix );
} );

test( 'the selected view switch opts out of forced-color adjustment so Chrome paints no backplate over its label', async ( { page } ) => {
	await openRecipe( page, brownies, 1440, 'forced' );
	const component = page.locator( '.cr-binder-recipe__matrix' );
	const selected = layoutOption( component, 'Matrix' );
	await expect( selected ).toHaveCSS( 'forced-color-adjust', 'none' );
	await expect( layoutOption( component, 'Classic list' ) ).toHaveCSS( 'forced-color-adjust', 'none' );
	const colors = await selected.evaluate( ( el ) => {
		const paint = getComputedStyle( el );
		return [ paint.color, paint.backgroundColor ];
	} );
	expect( colors[ 0 ] ).not.toBe( colors[ 1 ] );
} );

for ( const mode of [ 'light', 'dark' ] ) {
	test( `each stage box carries its own visible tonal fill in ${ mode }`, async ( { page } ) => {
		await openRecipe( page, brownies, 1440, mode );
		const frame = page.locator( `${ recipe } ${ scrollRegion }` );
		await expect( frame.locator( '.pkiw-recipe-matrix__step' ).first() ).toBeVisible();
		const fills = await frame.locator( '.pkiw-recipe-matrix__step' ).evaluateAll( measurePaint, 'backgroundColor' );
		console.log( `${ mode }: stage fills against the table surface ${ fills.map( ( fill ) => fill.vsSurface.toFixed( 2 ) ).join( ', ' ) }` );
		for ( const fill of fills ) {
			expect( fill.vsSurface, `fill ${ fill.rgb } needs a visible tone against the surface` ).toBeGreaterThanOrEqual( 1.15 );
		}
		expect( new Set( fills.map( ( fill ) => fill.rgb ) ).size, 'the stage columns use different fills' ).toBeGreaterThan( 2 );
	} );
}

test( 'the keyboard switches views and preserves the WPRM section links', async ( { page } ) => {
	const errors = await openRecipe( page, brownies, 375 );
	const card = page.locator( recipe );
	const matrix = card.locator( matrixRoot );
	const table = matrix.getByRole( 'table' );
	const gridOption = layoutOption( matrix, 'Matrix' );
	const listOption = layoutOption( matrix, 'Classic list' );
	const ingredients = card.locator( '.wprm-recipe-ingredients-container' );
	const instructions = card.locator( '.wprm-recipe-instructions-container' );
	const equipment = card.locator( '.wprm-recipe-equipment-container' );

	await expect( gridOption ).toBeVisible( { timeout: 2000 } );
	await card.getByRole( 'link', { name: 'Ingredients', exact: true } ).focus();
	await page.keyboard.press( 'Enter' );
	await expect( matrix.locator( scrollRegion ) ).toBeFocused();
	await expect( equipment ).toBeVisible();
	const radio = await gridOption.getAttribute( 'role' ) === 'radio';
	await gridOption.focus();
	await page.keyboard.press( radio ? 'ArrowRight' : 'Tab' );
	await expect( listOption ).toBeFocused();
	await expect( listOption ).toHaveCSS( 'outline-style', 'solid' );
	await page.keyboard.press( 'Space' );
	await expectSelected( listOption, true );
	await expectSelected( gridOption, false );
	await expect( table ).toBeHidden();
	await expect( ingredients ).toBeVisible();
	await expect( instructions ).toBeVisible();
	await expect( equipment ).toBeVisible();
	await checkPage( page, errors );
	await page.keyboard.press( radio ? 'ArrowLeft' : 'Shift+Tab' );
	await expect( gridOption ).toBeFocused();
	if ( ! radio ) {
		await page.keyboard.press( 'Enter' );
	}
	await expectSelected( gridOption, true );
	await expectSelected( listOption, false );
	await expect( table ).toBeVisible();
	await expect( ingredients ).toBeHidden();

	for ( const name of [ 'Ingredients', 'Instructions' ] ) {
		await card.getByRole( 'link', { name, exact: true } ).focus();
		await page.keyboard.press( 'Enter' );
		await expect( matrix.locator( scrollRegion ) ).toBeFocused();
	}
	await card.getByRole( 'link', { name: 'Equipment', exact: true } ).click();
	await expect( equipment ).toBeVisible();
} );

for ( const width of [ 1440, 375 ] ) {
	test( `unlinked Tomato Basil Soup keeps the classic binder at ${ width }px`, async ( { page } ) => {
		const errors = await openRecipe( page, soup, width );
		const card = page.locator( recipe );
		const columns = card.locator( '.cr-binder-recipe__columns' );
		await expect( card.locator( matrixRoot ) ).toHaveCount( 0 );
		await expect( page.locator( '#courtneyr-recipe-matrix-css, #pkiw-recipe-matrix-css' ) ).toHaveCount( 0 );
		await expect( columns.locator( '> .cr-binder-recipe__column' ) ).toHaveCount( 2 );
		for ( const heading of [ 'Ingredients', 'Equipment', 'Instructions' ] ) {
			await expect( columns.getByRole( 'heading', { name: heading, exact: true } ) ).toBeVisible();
		}
		const positions = await columns.locator( '> div' ).evaluateAll( ( nodes ) => nodes.map( ( el ) => el.getBoundingClientRect().left ) );
		expect( positions[ 1 ] > positions[ 0 ] ).toBe( width === 1440 );
		await checkPage( page, errors );
		await capture( page, columns, `tomato-basil-soup-${ width }-light.png` );
	} );
}

test( 'a recipe with disjoint associations keeps the classic binder columns', async ( { page } ) => {
	test.skip( ! disjoint, 'Set CR_RECIPE_MATRIX_DISJOINT_PATH to a local recipe post whose matrix model returns disjoint_sequence' );
	const errors = await openRecipe( page, disjoint, 1440 );
	const card = page.locator( recipe );
	const columns = card.locator( '.cr-binder-recipe__columns > .cr-binder-recipe__column' );
	await expect( card.locator( matrixRoot ) ).toHaveCount( 0 );
	await expect( page.locator( '#courtneyr-recipe-matrix-css, #pkiw-recipe-matrix-css' ) ).toHaveCount( 0 );
	await expect( columns ).toHaveCount( 2 );
	await expect( columns.nth( 0 ).getByRole( 'heading', { name: 'Ingredients', exact: true } ) ).toBeVisible();
	await expect( columns.nth( 1 ).getByRole( 'heading', { name: 'Instructions', exact: true } ) ).toBeVisible();
	expect( ( await columns.nth( 0 ).boundingBox() ).x ).toBeLessThan( ( await columns.nth( 1 ).boundingBox() ).x );
	await checkPage( page, errors );
} );

test.describe( 'with JavaScript disabled', () => {
	test.use( { javaScriptEnabled: false } );

	test( 'Espresso Brownies exposes the original list and its section targets', async ( { page } ) => {
		await openRecipe( page, brownies, 1440 );
		const card = page.locator( recipe );
		await expect( card.getByRole( 'table' ) ).toHaveCount( 0 );
		await expect( card.getByRole( 'radiogroup' ) ).toHaveCount( 0 );
		await expect( page.locator( 'main .single-post__header a.wprm-recipe-print' ) ).toBeVisible();
		for ( const heading of [ 'Ingredients', 'Equipment', 'Instructions' ] ) {
			await expect( card.getByRole( 'heading', { name: heading, exact: true } ) ).toBeVisible();
			const link = card.getByRole( 'link', { name: heading, exact: true } );
			await expect( page.locator( await link.getAttribute( 'href' ) ) ).toBeVisible();
		}
		await capture( page, card, 'espresso-brownies-1440-no-js.png' );
	} );
} );

test( 'Carrot Cake uses its two named groups and keeps recipe metadata', async ( { page } ) => {
	await openRecipe( page, carrot, 1440 );
	const matrix = page.locator( recipe ).locator( matrixRoot );
	await expect( matrix ).toHaveAttribute( 'data-matrix-mode', 'matched_groups', { timeout: 2000 } );
	await expect( matrix.locator( '.pkiw-recipe-matrix__group-cell' ) ).toHaveText( [ 'Cake', 'Frosting' ] );
	await expect( page.locator( 'main .h-recipe' ).first() ).toBeVisible();
	const schemas = await page.locator( 'script[type="application/ld+json"]' ).allTextContents();
	expect( schemas.some( ( schema ) => schema.includes( '"Recipe"' ) && schema.includes( '"recipeInstructions"' ) ) ).toBe( true );
	await capture( page, page.locator( '.cr-binder-recipe__matrix' ), 'carrot-cake-1440-light.png' );
} );

test( 'browser print shows recipe content and WPRM print still uses its own route', async ( { page, request } ) => {
	await openRecipe( page, brownies, 1440 );
	const printLink = page.locator( 'main .single-post__header a.wprm-recipe-print' );
	const response = await request.get( await printLink.getAttribute( 'href' ) );
	expect( response.status() ).toBe( 200 );
	expect( await response.text() ).toContain( 'wprm-recipe-ingredients' );
	await page.emulateMedia( { media: 'print' } );
	const matrix = page.locator( recipe ).locator( matrixRoot );
	await expect( matrix.getByRole( 'table' ) ).toBeVisible( { timeout: 2000 } );
	await expect( layoutOption( matrix, 'Matrix' ) ).toBeHidden();
	await capture( page, page.locator( recipe ), 'espresso-brownies-1440-print.png' );
} );
