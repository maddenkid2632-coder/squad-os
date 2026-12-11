import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countLabel, dayLabel, greeting, initials, listLabel, timeLabel } from '../src/ui/format';

test('initials use the first letters, keeping a trailing number', () => {
	assert.equal(initials('leader Bot'), 'LB');
	assert.equal(initials('Bot 1'), 'B1');
	assert.equal(initials('X API Engineer'), 'XE');
	assert.equal(initials('pc'), 'PC');
	assert.equal(initials('Memecoin Scanner'), 'MS');
	assert.equal(initials('  '), '?');
	assert.equal(initials('🤖 Bot'), 'BO');
});

test('greeting follows the time of day', () => {
	assert.equal(greeting(6), 'Good morning');
	assert.equal(greeting(13), 'Good afternoon');
	assert.equal(greeting(19), 'Good evening');
	assert.equal(greeting(2), 'Good night');
});

test('dayLabel names recent days and dates older ones', () => {
	const today = '2026-12-11';
	assert.equal(dayLabel('2026-12-11', today, 'en-US'), 'Today');
	assert.equal(dayLabel('2026-12-10', today, 'en-US'), 'Yesterday');
	assert.equal(dayLabel('2026-12-07', today, 'en-US'), 'Monday');
	assert.equal(dayLabel('2026-11-30', today, 'en-US'), 'Mon, Nov 30');
	assert.equal(dayLabel('2025-12-24', today, 'en-US'), 'Wed, Dec 24, 2025');
	assert.equal(dayLabel('2026-12-12', today, 'en-US'), 'Tomorrow');
});

test('timeLabel shows a chat time in the locale style', () => {
	assert.equal(timeLabel('14:05', 'en-US'), '2:05 PM');
	assert.equal(timeLabel('21:00', 'en-GB'), '21:00');
	assert.equal(timeLabel('bad', 'en-US'), 'bad');
});

test('countLabel pluralises', () => {
	assert.equal(countLabel(1, 'message'), '1 message');
	assert.equal(countLabel(3, 'message'), '3 messages');
	assert.equal(countLabel(0, 'reply', 'replies'), '0 replies');
});

test('listLabel joins names the way a sentence would', () => {
	assert.equal(listLabel([]), '');
	assert.equal(listLabel(['Bot Squad']), 'Bot Squad');
	assert.equal(listLabel(['Bot Squad', 'X Insider']), 'Bot Squad and X Insider');
	assert.equal(listLabel(['A', 'B', 'C']), 'A, B and C');
});
