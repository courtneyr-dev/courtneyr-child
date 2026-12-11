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
const recipe = '.wprm-recipe-template-cr-binder';
const matrixRoot = '.pkiw-recipe-matrix';
const scrollRegion = '.pkiw-recipe-matrix__scroll';
const captures = process.env.CR_RECIPE_MATRIX_CAPTURES;
const references = process.env.CR_RECIPE_MATRIX_BASELINES;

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
		colorScheme: mode === 'dark' && theme !== 'dark' ? 'dark' : 'light',
		forcedColors: mode === 'forced' ? 'active' : 'none',
		reducedMotion: 'reduce',
	} );
	await page.addInitScript( ( choice ) => {
		localStorage.setItem( 'courtneyr-theme', choice );
	}, theme );
	expect( ( await page.goto( path ) ).status() ).toBe( 200 );
	await expect( page.locator( recipe ) ).toHaveCount( 1 );
	return errors;
}

async function checkPage( page, errors ) {
	await page.addScriptTag( { path: require.resolve( 'axe-core/axe.min.js' ) } );
	const violations = await page.evaluate( async () => {
		const { violations: issues } = await window.axe.run();
		return issues.map( ( issue ) => ( { id: issue.id, targets: issue.nodes.map( ( node ) => node.target ) } ) );
	} );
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
	} );
	if ( references ) {
		const reference = await readFile( join( references, name ) );
		expect( pixelFingerprint( decodePng( reference ), decodePng( actual ) ).changed, name ).toBe( 0 );
	}
}

for ( const width of [ 1440, 720, 375, 320 ] ) {
	for ( const mode of [ 'light', 'dark', 'forced' ] ) {
		test( `Espresso Brownies at ${ width }px in ${ mode }`, async ( { page } ) => {
			const errors = await openRecipe( page, brownies, width, mode );
			const matrix = page.locator( recipe ).locator( matrixRoot );
			const table = matrix.getByRole( 'table', { name: 'Ingredients and recipe stages' } );
			await expect( table ).toBeVisible( { timeout: 2000 } );
			await expect( table.locator( 'thead th[scope="col"]' ) ).toHaveCount( 6 );
			await expect( table.locator( 'tbody th[scope="row"]' ) ).toHaveCount( 9 );
			await expect( table.locator( 'td[colspan="6"]' ) ).toHaveCount( 2 );
			expect( await table.locator( 'td[data-stage]' ).evaluateAll( ( cells ) => cells.map( ( cell ) => cell.rowSpan ) ) ).toEqual( [ 1, 4, 5, 9, 9 ] );
			await expect( page.locator( '#courtneyr-recipe-matrix-css' ) ).toHaveCount( 1 );
			await expect( matrix.getByRole( 'button', { name: 'Matrix', exact: true } ) ).toHaveAttribute( 'aria-pressed', 'true' );
			await checkPage( page, errors );

			if ( mode === 'light' || width === 1440 || width === 375 ) {
				await capture( page, page.locator( '.cr-binder-recipe__matrix' ), `espresso-brownies-${ width }-${ mode }.png` );
			}
			if ( width <= 375 ) {
				const region = matrix.locator( scrollRegion );
				await expect( page.getByText( /scroll horizontally/i ) ).toBeVisible();
				await region.focus();
				await page.keyboard.press( 'End' );
				await page.keyboard.press( 'ArrowRight' );
				await expect.poll( () => region.evaluate( ( el ) => Math.abs( el.scrollLeft ) ) ).toBeGreaterThan( 0 );
			}
		} );
	}
}

test( 'the keyboard switches views and preserves the WPRM section links', async ( { page } ) => {
	const errors = await openRecipe( page, brownies, 375 );
	const card = page.locator( recipe );
	const matrix = card.locator( matrixRoot );
	const table = matrix.getByRole( 'table' );
	const gridButton = matrix.getByRole( 'button', { name: 'Matrix', exact: true } );
	const listButton = matrix.getByRole( 'button', { name: 'Classic list' } );
	const ingredients = card.locator( '.wprm-recipe-ingredients-container' );
	const instructions = card.locator( '.wprm-recipe-instructions-container' );
	const equipment = card.locator( '.wprm-recipe-equipment-container' );

	await expect( gridButton ).toBeVisible( { timeout: 2000 } );
	await gridButton.focus();
	await page.keyboard.press( 'Tab' );
	await expect( listButton ).toBeFocused();
	await expect( listButton ).toHaveCSS( 'outline-style', 'solid' );
	await page.keyboard.press( 'Space' );
	await expect( listButton ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( gridButton ).toHaveAttribute( 'aria-pressed', 'false' );
	await expect( table ).toBeHidden();
	await expect( ingredients ).toBeVisible();
	await expect( instructions ).toBeVisible();
	await expect( equipment ).toBeVisible();
	await checkPage( page, errors );
	await page.keyboard.press( 'Shift+Tab' );
	await expect( gridButton ).toBeFocused();
	await page.keyboard.press( 'Enter' );
	await expect( gridButton ).toHaveAttribute( 'aria-pressed', 'true' );
	await expect( listButton ).toHaveAttribute( 'aria-pressed', 'false' );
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

test( 'Carrot Cake uses its two named groups and keeps recipe metadata', async ( { page } ) => {
	await openRecipe( page, carrot, 1440 );
	const matrix = page.locator( recipe ).locator( matrixRoot );
	await expect( matrix ).toHaveAttribute( 'data-matrix-mode', 'matched_groups', { timeout: 2000 } );
	await expect( matrix.locator( '.pkiw-recipe-matrix__group-cell' ) ).toHaveText( [ 'Cake', 'Frosting' ] );
	await expect( page.locator( 'main .h-recipe' ).first() ).toBeVisible();
	const schemas = await page.locator( 'script[type="application/ld+json"]' ).allTextContents();
	expect( schemas.some( ( schema ) => schema.includes( '"Recipe"' ) && schema.includes( '"recipeInstructions"' ) ) ).toBe( true );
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
	await expect( matrix.getByRole( 'button', { name: 'Matrix', exact: true } ) ).toBeHidden();
	await capture( page, page.locator( recipe ), 'espresso-brownies-1440-print.png' );
} );
