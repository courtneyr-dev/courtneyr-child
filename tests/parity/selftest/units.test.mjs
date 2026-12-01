// Self-test without a browser: the comparator, the pixel diff and the allowlist each catch a planted
// fault and pass identical input. `node --test selftest/`
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { compareStyles, PROPS } from '../lib/compare.mjs';
import { comparePixels } from '../lib/pixels.mjs';
import { loadAllowlist, allowed, contextDiffs } from '../lib/allowlist.mjs';

const styles = ( over = {} ) => ( { ...Object.fromEntries( PROPS.map( ( p ) => [ p, 'none' ] ) ), 'font-size': '16px', color: 'rgb(36, 28, 74)', 'font-family': '"Roboto Slab", serif', 'font-weight': '400', 'margin-top': '0px', transform: 'none', ...over } );
const node = ( over ) => ( { count: 1, styles: styles( over ) } );

test( 'comparator: identical nodes pass', () => {
	assert.deepEqual( compareStyles( { root: node(), title: node() }, { root: node(), title: node() } ), [] );
} );

test( 'comparator: one property change is caught, with both values', () => {
	const d = compareStyles( { root: node(), title: node() }, { root: node(), title: node( { color: 'rgb(18, 103, 130)' } ) } );
	assert.deepEqual( d, [ { key: 'title', kind: 'style', property: 'color', editor: 'rgb(36, 28, 74)', front: 'rgb(18, 103, 130)' } ] );
} );

test( 'comparator: lengths get ±0.5px; colors, families and weights get none', () => {
	assert.deepEqual( compareStyles( { root: node( { 'margin-top': '10.4px' } ) }, { root: node( { 'margin-top': '10px' } ) } ), [] );
	assert.equal( compareStyles( { root: node( { 'margin-top': '10.6px' } ) }, { root: node( { 'margin-top': '10px' } ) } ).length, 1 );
	assert.equal( compareStyles( { root: node( { 'font-weight': '500' } ) }, { root: node( { 'font-weight': '400' } ) } ).length, 1 );
	assert.equal( compareStyles( { root: node( { 'font-family': '"Roboto Slab", Georgia, serif' } ) }, { root: node() } ).length, 1 );
	assert.equal( compareStyles( { root: node( { color: 'rgb(36, 28, 75)' } ) }, { root: node() } ).length, 1 );
} );

test( 'comparator: transform translation is a length, scale is exact', () => {
	assert.deepEqual( compareStyles( { root: node( { transform: 'matrix(1, 0, 0, 1, 0.3, 0)' } ) }, { root: node( { transform: 'matrix(1, 0, 0, 1, 0, 0)' } ) } ), [] );
	assert.equal( compareStyles( { root: node( { transform: 'matrix(1.01, 0, 0, 1, 0, 0)' } ) }, { root: node( { transform: 'matrix(1, 0, 0, 1, 0, 0)' } ) } ).length, 1 );
} );

test( 'comparator: wrong-node pairing is a failure, never a fallback', () => {
	// The front's selector matched two nodes, or none: both are reported, nothing is paired by order.
	assert.deepEqual( compareStyles( { title: node() }, { title: { count: 2, styles: {} } } ), [ { key: 'title', kind: 'ambiguous', editor: 1, front: 2 } ] );
	assert.deepEqual( compareStyles( { title: node(), meta: node() }, { title: node() } ), [ { key: 'meta', kind: 'unpaired', editor: 1, front: 0 } ] );
} );

// A light card with text-like stripes and a 20x20 dark icon at (700, 60).
function card( { icon = true, width = 800, height = 600, flips = 0, shiftY = 0 } = {} ) {
	const png = new PNG( { width, height } );
	// flips: that many isolated pixels inverted on a 3 px grid, so no two touch.
	const flipAt = new Set();
	for ( let n = 0, y = 1; n < flips && y < height; y += 3 ) for ( let x = 1; n < flips && x < width; x += 3, n++ ) flipAt.add( y * width + x );
	for ( let y = 0; y < height; y++ ) {
		for ( let x = 0; x < width; x++ ) {
			const i = ( y * width + x ) * 4;
			const sy = y - shiftY;
			const text = sy > 200 && sy % 24 < 3 && x > 40 && x < 760;
			let v = text ? 40 : 245;
			if ( icon && x >= 700 && x < 720 && y >= 60 && y < 80 ) v = 30;
			png.data[ i ] = png.data[ i + 1 ] = png.data[ i + 2 ] = v;
			png.data[ i + 3 ] = 255;
			if ( flipAt.has( y * width + x ) ) png.data[ i ] = png.data[ i + 1 ] = png.data[ i + 2 ] = v > 128 ? 0 : 255;
		}
	}
	return png;
}

test( 'pixels: identical captures pass with 0% difference', () => {
	const r = comparePixels( { png: card(), masks: [] }, { png: card(), masks: [] } );
	assert.equal( r.pass, true, r.reasons.join( '; ' ) );
	assert.equal( r.diffPct, 0 );
} );

test( 'pixels: a 20x20 icon missing from a large card fails on the connected region, though it is under 2%', () => {
	const r = comparePixels( { png: card( { icon: false } ), masks: [] }, { png: card(), masks: [] } );
	assert.ok( r.diffPct < 2, `share ${ r.diffPct }%` );
	assert.equal( r.pass, false );
	assert.deepEqual( r.failures.map( ( f ) => f.kind ), [ 'region' ] );
	assert.equal( r.largestRegion.cssPx2, 400 );
} );

test( 'pixels: masking a small known area hides it, and only unmasked pixels count', () => {
	const r = comparePixels( { png: card( { icon: false } ), masks: [ { x: 696, y: 56, width: 28, height: 28 } ] }, { png: card(), masks: [] } );
	assert.equal( r.pass, true, r.reasons.join( '; ' ) );
	assert.ok( r.maskedPct > 0 && r.maskedPct < 1 );
} );

test( 'pixels: masking most of the element is refused (mask-area cap)', () => {
	const r = comparePixels( { png: card( { icon: false } ), masks: [ { x: 0, y: 0, width: 800, height: 400 } ] }, { png: card(), masks: [] } );
	assert.equal( r.pass, false );
	assert.ok( r.failures.some( ( f ) => f.kind === 'mask-cap' ), r.reasons.join( '; ' ) );
} );

test( 'pixels: a 3 device px vertical drift passes through the alignment search; 6 px does not', () => {
	const ok = comparePixels( { png: card( { shiftY: 3 } ), masks: [] }, { png: card(), masks: [] } );
	assert.equal( ok.pass, true, ok.reasons.join( '; ' ) );
	assert.deepEqual( ok.shift, { dx: 0, dy: 3 } );
	const bad = comparePixels( { png: card( { shiftY: 6 } ), masks: [] }, { png: card(), masks: [] } );
	assert.equal( bad.pass, false );
} );

test( 'pixels: scattered noise passes at 1.9% and fails at 2.1%', () => {
	const low = comparePixels( { png: card( { flips: 0.019 * 800 * 600 } ), masks: [] }, { png: card(), masks: [] }, { maxShift: 0 } );
	const high = comparePixels( { png: card( { flips: 0.021 * 800 * 600 } ), masks: [] }, { png: card(), masks: [] }, { maxShift: 0 } );
	assert.ok( low.diffPct > 1.8 && low.diffPct < 2, `low ${ low.diffPct }` );
	assert.equal( low.pass, true, low.reasons.join( '; ' ) );
	assert.ok( high.diffPct > 2, `high ${ high.diffPct }` );
	assert.deepEqual( high.failures.map( ( f ) => f.kind ), [ 'diff' ] );
} );

test( 'pixels: sizes more than 3 px apart fail as size-mismatch and are still compared, the missing rows counting as changed', () => {
	const r = comparePixels( { png: card( { height: 590 } ), masks: [] }, { png: card(), masks: [] } );
	assert.deepEqual( r.failures[ 0 ], { kind: 'size-mismatch', editor: '800×590', front: '800×600' } );
	assert.ok( r.failures.some( ( f ) => f.kind === 'region' ), r.reasons.join( '; ' ) );
	assert.ok( r.evidence.front.count >= 800 * 7, `front changed ${ r.evidence.front.count }` );
} );

test( 'allowlist: the seeded is-dark-theme entry is valid, and an expired or incomplete entry is reported', () => {
	const real = loadAllowlist( new URL( '../allowlist.json', import.meta.url ).pathname, '2026-11-30' );
	assert.deepEqual( real.problems, [] );
	assert.ok( real.entries.some( ( e ) => e.class === 'is-dark-theme' ) );
	const file = path.join( fs.mkdtempSync( path.join( os.tmpdir(), 'parity-' ) ), 'a.json' );
	fs.writeFileSync( file, JSON.stringify( { entries: [ { id: 'old', scope: 'style', subject: '*', key: 'root', property: 'color', editor: 'a', front: 'b', owner: 'x', reason: 'y', date: '2026-01-01', expires: '2026-06-01' }, { id: 'thin', scope: 'style', subject: '*' } ] } ) );
	const { problems } = loadAllowlist( file, '2026-11-30' );
	assert.ok( problems.some( ( p ) => p.startsWith( 'old: expired' ) ) );
	assert.ok( problems.some( ( p ) => p === 'thin: missing owner' ) );
} );

test( 'allowlist: an entry matches only when both observed values match', () => {
	const entries = [ { id: 'e', scope: 'style', subject: '*', key: 'title', property: 'color', editor: 'rgb(1, 1, 1)', front: 'rgb(2, 2, 2)' } ];
	assert.ok( allowed( entries, 's', { scope: 'style', key: 'title', kind: 'style', property: 'color', editor: 'rgb(1, 1, 1)', front: 'rgb(2, 2, 2)' }, 'desktop light' ) );
	assert.equal( allowed( entries, 's', { scope: 'style', key: 'title', kind: 'style', property: 'color', editor: 'rgb(1, 1, 1)', front: 'rgb(3, 3, 3)' }, 'desktop light' ), null );
} );

test( 'context: only body classes a front stylesheet names count', () => {
	const d = contextDiffs(
		{ bodyClasses: [ 'editor-styles-wrapper', 'single-post', 'is-dark-theme' ], referenced: [], dataTheme: 'dark' },
		{ bodyClasses: [ 'single', 'single-post' ], referenced: [ 'single', 'single-post', 'is-dark-theme' ], dataTheme: 'dark' },
	);
	assert.deepEqual( d.map( ( x ) => `${ x.class }:${ x.editor }/${ x.front }` ), [ 'is-dark-theme:present/absent', 'single:absent/present' ] );
} );

test( 'allowlist: a quarantine entry covers only its subject, views and failure kinds', () => {
	const entries = [ { id: 'quarantine-x', scope: 'quarantine', subject: 'x', views: [ 'desktop light' ], kinds: [ 'size-mismatch' ], bounds: { 'size-mismatch': { maxDeltaWidth: 1, maxDeltaHeight: 1 } } } ];
	assert.equal( allowed( entries, 'x', { scope: 'pixel', kind: 'size-mismatch', editor: '1×1', front: '2×2' }, 'desktop light' )?.id, 'quarantine-x' );
	assert.equal( allowed( entries, 'y', { scope: 'pixel', kind: 'size-mismatch', editor: '1×1', front: '2×2' }, 'desktop light' ), null );
} );
