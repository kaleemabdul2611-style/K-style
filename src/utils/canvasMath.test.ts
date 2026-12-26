import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiDeepLink,
  clampLayerPosition,
  formatInr,
  moveLayerOrder,
  parseEditableDesign,
  serializeEditableDesign,
  snapToGrid,
} from './canvasMath';
import type { CanvasLayer } from '../types';

const sampleLayer = (id: string): CanvasLayer => ({
  id,
  kind: 'text',
  name: id,
  x: 100,
  y: 100,
  width: 240,
  height: 60,
  rotation: 0,
  opacity: 1,
  visible: true,
  text: 'Hello',
});

test('clampLayerPosition keeps layer within reachable canvas bounds', () => {
  const clamped = clampLayerPosition(-500, 9999, 200, 100, { width: 800, height: 1000 });
  assert.equal(clamped.x, -100);
  assert.equal(clamped.y, 980);
});

test('snapToGrid rounds coordinates to nearest increment', () => {
  assert.equal(snapToGrid(13, 8), 16);
  assert.equal(snapToGrid(11, 8), 8);
  assert.equal(snapToGrid(11, 1), 11);
});

test('moveLayerOrder reorders layers up, down, front, and back', () => {
  const list = [sampleLayer('a'), sampleLayer('b'), sampleLayer('c')];
  assert.deepEqual(
    moveLayerOrder(list, 'a', 'up').map((l) => l.id),
    ['b', 'a', 'c']
  );
  assert.deepEqual(
    moveLayerOrder(list, 'c', 'down').map((l) => l.id),
    ['a', 'c', 'b']
  );
  assert.deepEqual(
    moveLayerOrder(list, 'a', 'front').map((l) => l.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    moveLayerOrder(list, 'c', 'back').map((l) => l.id),
    ['c', 'a', 'b']
  );
});

test('formatInr formats Indian rupee amounts and zero as Free', () => {
  assert.equal(formatInr(0), 'Free');
  assert.equal(formatInr(299), '₹299');
  assert.equal(formatInr(1499), '₹1,499');
});

test('buildUpiDeepLink constructs valid upi://pay URL', () => {
  const url = buildUpiDeepLink({
    pa: 'kmartstyle@okicici',
    pn: 'KMARTSTYLE Studio',
    am: 299,
    tn: 'Diwali Poster Template',
  });
  assert.ok(url.startsWith('upi://pay?'));
  assert.ok(url.includes('pa=kmartstyle%40okicici'));
  assert.ok(url.includes('am=299.00'));
  assert.ok(url.includes('cu=INR'));
});

test('editable design JSON round-trips cleanly and rejects invalid input', () => {
  const raw = serializeEditableDesign({
    title: 'Test Card',
    category: 'Wedding Card',
    width: 720,
    height: 960,
    backgroundColor: '#0A0D14',
    layers: [sampleLayer('t1')],
  });
  const parsed = parseEditableDesign(raw);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.title, 'Test Card');
    assert.equal(parsed.data.category, 'Wedding Card');
    assert.equal(parsed.data.layers.length, 1);
  }
  const bad = parseEditableDesign('{not json');
  assert.equal(bad.ok, false);
});
