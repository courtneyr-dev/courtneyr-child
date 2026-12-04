import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { generate, storybookTokensAndVariations } from '../../tests/parity/coverage/generate.mjs';

test( 'Storybook exports recorded styles and preserves static token and source data', async () => {
	const coverage = await generate();
	const staticExport = storybookTokensAndVariations( coverage );
	const recordedExport = storybookTokensAndVariations( await generate( { recordedStyles: true } ) );
	const source = 'tests/parity/coverage/styles.json';
	const { styles } = JSON.parse( readFileSync( new URL( '../../' + source, import.meta.url ), 'utf8' ) );

	assert.deepEqual( recordedExport.tokens, staticExport.tokens );
	assert.equal( recordedExport.generatedFrom.runtime, false );
	assert.equal( recordedExport.generatedFrom.recordedStyles, source );
	assert.deepEqual( recordedExport.unreadableRegistrations, staticExport.unreadableRegistrations );
	assert.ok( recordedExport.variations.some( ( row ) => row.sources.includes( source ) ) );

	const variations = new Map( recordedExport.variations.map( ( row ) => [ row.id, row ] ) );
	for ( const style of styles ) {
		assert.ok( variations.get( 'style:' + style )?.sources.includes( source ), style );
	}
	for ( const row of recordedExport.variations.filter( ( item ) => item.sources.length === 1 && item.sources[ 0 ] === source ) ) {
		assert.equal( row.owner, undefined, row.id );
	}
	for ( const row of staticExport.variations ) {
		assert.ok( row.sources.every( ( file ) => variations.get( row.id )?.sources.includes( file ) ), row.id );
	}
} );
