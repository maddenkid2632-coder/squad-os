import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHex, contrastRatio, inkOn, ensureContrast, hashColor, withAlpha } from '../src/ui/color';

test('normalizeHex accepts short and long forms, with or without #', () => {
	assert.equal(normalizeHex('#ABC'), '#aabbcc');
	assert.equal(normalizeHex('a78bfa'), '#a78bfa');
	assert.equal(normalizeHex(' #A78BFA '), '#a78bfa');
	assert.equal(normalizeHex('red'), null);
	assert.equal(normalizeHex('#12345'), null);
});

test('contrastRatio follows WCAG', () => {
	assert.equal(Math.round(contrastRatio('#ffffff', '#000000')), 21);
	assert.equal(contrastRatio('#777777', '#ffffff').toFixed(2), '4.48');
});

test('inkOn picks black or white text for a background', () => {
	assert.equal(inkOn('#ffffff'), '#000000');
	assert.equal(inkOn('#fbbf24'), '#000000');
	assert.equal(inkOn('#1e1b4b'), '#ffffff');
});

test('ensureContrast lightens dark colours on dark backgrounds until AA', () => {
	const fixed = ensureContrast('#4c1d95', '#0b1020', 4.5);
	assert.notEqual(fixed, '#4c1d95');
	assert.ok(contrastRatio(fixed, '#0b1020') >= 4.5);
	assert.equal(ensureContrast('#ffffff', '#0b1020', 4.5), '#ffffff');
});

test('ensureContrast darkens light colours on light backgrounds', () => {
	const fixed = ensureContrast('#fbbf24', '#f4f6fb', 4.5);
	assert.ok(contrastRatio(fixed, '#f4f6fb') >= 4.5);
});

test('hashColor is stable and picks from the palette', () => {
	const palette = ['#111111', '#222222', '#333333'];
	assert.equal(hashColor('Alice', palette), hashColor('Alice', palette));
	assert.ok(palette.includes(hashColor('Bob', palette)));
});

test('withAlpha builds an rgba string', () => {
	assert.equal(withAlpha('#ff0000', 0.5), 'rgba(255, 0, 0, 0.5)');
});
