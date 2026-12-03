import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePressScale,
  computeRippleGeometry,
  parseCssColor,
  resolveRippleColor,
} from './tapFeedback';

test('parseCssColor parses rgb, rgba, and CSS Color 4 space-separated syntax', () => {
  assert.deepEqual(parseCssColor('rgb(5, 150, 105)'), { r: 5, g: 150, b: 105, a: 1 });
  assert.deepEqual(parseCssColor('rgba(0, 0, 0, 0)'), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(parseCssColor('rgb(15 23 42 / 0.5)'), { r: 15, g: 23, b: 42, a: 0.5 });
});

test('resolveRippleColor picks high-contrast white ripple on saturated/dark buttons and tinted ripple on light buttons', () => {
  assert.equal(
    resolveRippleColor(
      { backgroundColor: 'rgb(5, 150, 105)', backgroundImage: 'none', color: 'rgb(255, 255, 255)' },
      false
    ),
    'rgba(255, 255, 255, 0.30)'
  );

  assert.equal(
    resolveRippleColor(
      {
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'linear-gradient(to right, rgb(5, 150, 105), rgb(13, 148, 136))',
        color: 'rgb(255, 255, 255)',
      },
      false
    ),
    'rgba(255, 255, 255, 0.30)'
  );

  assert.equal(
    resolveRippleColor(
      { backgroundColor: 'rgb(255, 255, 255)', backgroundImage: 'none', color: 'rgb(15, 23, 42)' },
      false
    ),
    'rgba(15, 23, 42, 0.14)'
  );

  assert.equal(
    resolveRippleColor(
      { backgroundColor: 'rgb(15, 23, 42)', backgroundImage: 'none', color: 'rgb(226, 232, 240)' },
      true
    ),
    'rgba(255, 255, 255, 0.18)'
  );
});

test('computeRippleGeometry covers farthest corner from pointer coordinates and centers on keyboard activation', () => {
  const rect = { left: 100, top: 200, width: 120, height: 44 };

  const edgeTap = computeRippleGeometry(rect, 110, 210, false);
  assert.equal(edgeTap.x, 10);
  assert.equal(edgeTap.y, 10);
  assert.ok(edgeTap.diameter >= Math.hypot(110, 34) * 2);

  const centeredTap = computeRippleGeometry(rect, 0, 0, true);
  assert.equal(centeredTap.x, 60);
  assert.equal(centeredTap.y, 22);
  assert.ok(centeredTap.diameter >= Math.hypot(60, 22) * 2);
});

test('computePressScale scales subtly proportional to button size', () => {
  assert.equal(computePressScale(40, 40), 0.94);
  assert.equal(computePressScale(140, 44), 0.965);
  assert.equal(computePressScale(320, 68), 0.98);
});
