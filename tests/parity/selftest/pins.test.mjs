// Class B (round 2): a ceiling that stores only an area or a share can't tell a known gap from new paint
// in the same region. The first test checks that premise; the rest check the pinned gap that replaces it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { comparePixels } from '../lib/pixels.mjs';
import { pin, checkPins, COLOR_FLOOR, COLOR_CAP } from '../lib/pins.mjs';

const W = 300;
const H = 300;
const blank = () => {
	const p = new PNG( { width: W, height: H } );
	for ( let i = 0; i < W * H; i++ ) p.data.set( [ 250, 250, 250, 255 ], i * 4 );
	return p;
};
const paint = ( p, x0, y0, w, h, rgb ) => {
	for ( let y = y0; y < y0 + h; y++ ) for ( let x = x0; x < x0 + w; x++ ) p.data.set( [ ...rgb, 255 ], ( y * W + x ) * 4 );
	return p;
};
// The known gap: the front has a 3 px gray strip along the bottom that the editor lacks (Plaque's shape).
const editor = () => blank();
const front = ( strip = [ 128, 128, 128 ] ) => paint( blank(), 0, 290, W, 3, strip );
const cmp = ( e, f ) => comparePixels( { png: e, masks: [] }, { png: f, masks: [] } );

test( 'B premise: the known gap and a red strip in the same place measure the same area and share', () => {
	const known = cmp( editor(), front() );
	const red = cmp( editor(), front( [ 255, 0, 0 ] ) );
	assert.equal( known.pass, false );
	assert.equal( red.largestRegion.cssPx2, known.largestRegion.cssPx2 );
	assert.equal( red.diffPct, known.diffPct );
	// So any ceiling on area or share alone either waives both or neither.
} );

const recorded = () => pin( [ cmp( editor(), front() ).evidence, cmp( editor(), front() ).evidence, cmp( editor(), front() ).evidence ] );

test( 'B: a pinned gap accepts the recorded difference again', () => {
	const p = recorded();
	assert.equal( p.ok, true, p.reason );
	const r = checkPins( p.view, p, cmp( editor(), front() ).evidence );
	assert.equal( r.ok, true, r.reasons.join( '; ' ) );
} );

test( 'B: new paint inside the pinned pixels fails, though its area equals the recorded one', () => {
	const p = recorded();
	const r = checkPins( p.view, p, cmp( editor(), front( [ 255, 0, 0 ] ) ).evidence );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /front: 900 pinned px left their recorded color/ );
} );

test( 'B: a 20×20 square away from the gap fails, though the largest region stays the recorded one', () => {
	const p = recorded();
	const plant = cmp( editor(), paint( front(), 100, 100, 20, 20, [ 255, 0, 0 ] ) );
	assert.equal( plant.largestRegion.cssPx2, 900 );
	const r = checkPins( p.view, p, plant.evidence );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /new pixels in one connected change \(pinned pixels included\) cover 400 CSS px²/ );
} );

test( 'B: a change to the editor pixel a pinned front pixel was compared with fails', () => {
	const p = recorded();
	const r = checkPins( p.view, p, cmp( paint( editor(), 0, 290, W, 3, [ 0, 0, 255 ] ), front() ).evidence );
	assert.equal( r.ok, false );
	assert.match( r.reasons.join( '; ' ), /editor: \d+ pinned px left/ );
} );

test( 'B: a moved alignment or a new size fails before any pixel is read', () => {
	const p = recorded();
	const taller = new PNG( { width: W, height: H + 6 } );
	for ( let i = 0; i < W * ( H + 6 ); i++ ) taller.data.set( [ 250, 250, 250, 255 ], i * 4 );
	const r = checkPins( p.view, p, cmp( editor(), taller ).evidence );
	assert.equal( r.ok, false );
	assert.match( r.reasons[ 0 ], /alignment or size moved/ );
} );

test( 'B: the tolerance comes from the attempts: a pixel that varied gets that spread, never under the floor or over the cap', () => {
	// A checker strip has no solid pixel, so only the per-pixel range applies; one pixel moves at a time.
	const checker = ( at, v ) => {
		const p = blank();
		for ( let y = 290; y < 293; y++ ) for ( let x = 0; x < W; x++ ) p.data.set( ( x + y ) % 2 ? [ 60, 60, 60, 255 ] : [ 200, 200, 200, 255 ], ( y * W + x ) * 4 );
		if ( at !== undefined ) p.data.set( [ v, 60, 60, 255 ], ( 291 * W + at ) * 4 );
		return p;
	};
	const i = ( 291 * W + 12 ) * 4;
	const rec = ( v ) => pin( [ cmp( editor(), checker() ).evidence, cmp( editor(), checker( 12, v ) ).evidence, cmp( editor(), checker() ).evidence ] );
	const one = ( p, v ) => checkPins( p.view, p, cmp( editor(), checker( 12, v ) ).evidence ).ok;
	const small = rec( 72 );
	assert.equal( 255 - small.front.data[ i + 3 ], COLOR_FLOOR );
	assert.equal( one( small, 60 + COLOR_FLOOR ), true );
	assert.equal( one( small, 60 + COLOR_FLOOR + 1 ), false );
	const wide = rec( 90 );
	assert.equal( 255 - wide.front.data[ i + 3 ], 30 );
	assert.equal( one( wide, 90 ), true );
	assert.equal( one( wide, 91 ), false );
	const capped = rec( 160 );
	assert.equal( 255 - capped.front.data[ i + 3 ], COLOR_CAP );
	assert.equal( one( capped, 60 + COLOR_CAP ), true );
	assert.equal( one( capped, 60 + COLOR_CAP + 1 ), false );
} );

test( 'B: attempts that disagree on alignment are refused, not pinned', () => {
	const shifted = paint( blank(), 0, 291, W, 3, [ 128, 128, 128 ] );
	const r = pin( [ cmp( editor(), front() ).evidence, cmp( paint( blank(), 0, 0, W, 1, [ 0, 0, 0 ] ), shifted ).evidence, cmp( editor(), front() ).evidence ] );
	assert.equal( r.ok, false );
} );

test( 'B: a gap is checked at its recorded alignment, so a near-tie in the shift search cannot move it', () => {
	// The editor box is 2 px taller; the best shift is 1 or 2 for nearly the same share.
	const tall = () => {
		const p = new PNG( { width: W, height: H + 2 } );
		for ( let i = 0; i < W * ( H + 2 ); i++ ) p.data.set( [ 250, 250, 250, 255 ], i * 4 );
		return paint( p, 0, 0, W, 2, [ 200, 200, 200 ] );
	};
	const a = comparePixels( { png: tall(), masks: [] }, { png: front(), masks: [] } ).evidence;
	const forced = comparePixels( { png: tall(), masks: [] }, { png: front(), masks: [] }, { shift: { dx: a.shift.dx, dy: a.shift.dy === 1 ? 2 : 1 } } ).evidence;
	assert.notDeepEqual( forced.shift, a.shift );
	const p = pin( [ a, comparePixels( { png: tall(), masks: [] }, { png: front(), masks: [] }, { shift: a.shift } ).evidence, comparePixels( { png: tall(), masks: [] }, { png: front(), masks: [] }, { shift: a.shift } ).evidence ] );
	assert.equal( p.ok, true, p.reason );
	assert.equal( checkPins( p.view, p, comparePixels( { png: tall(), masks: [] }, { png: front(), masks: [] }, { shift: p.view.shift } ).evidence ).ok, true );
} );
