import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTime, toYmd, addDays, parseDateLike, relativeTime, ymdToDate } from '../src/data/dates';

const ref = new Date(2026, 11, 11, 15, 30); // Fri 11 Dec 2026, 15:30 local

test('parseTime handles 24h, 12h, seconds and dotted am/pm', () => {
	assert.equal(parseTime('9:14 AM'), '09:14');
	assert.equal(parseTime('9:14am'), '09:14');
	assert.equal(parseTime('12:05 AM'), '00:05');
	assert.equal(parseTime('12:30 PM'), '12:30');
	assert.equal(parseTime('21:07'), '21:07');
	assert.equal(parseTime('9:14:33 PM'), '21:14');
	assert.equal(parseTime('9:14 a.m.'), '09:14');
	assert.equal(parseTime('9:14 PM'), '21:14');
});

test('parseTime rejects impossible times', () => {
	assert.equal(parseTime('25:00'), null);
	assert.equal(parseTime('9:60'), null);
	assert.equal(parseTime('13:00 PM'), null);
	assert.equal(parseTime('hello'), null);
});

test('toYmd, ymdToDate and addDays use local dates', () => {
	assert.equal(toYmd(ref), '2026-12-11');
	assert.equal(toYmd(ymdToDate('2026-03-01')), '2026-03-01');
	assert.equal(addDays('2026-12-01', -1), '2026-11-30');
	assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('parseDateLike reads numeric dates', () => {
	assert.equal(parseDateLike('12/11/2026', ref), '2026-12-11');
	assert.equal(parseDateLike('12/11/26', ref), '2026-12-11');
	assert.equal(parseDateLike('11.12.2026', ref), '2026-12-11');
	assert.equal(parseDateLike('2026-12-11', ref), '2026-12-11');
	assert.equal(parseDateLike('25/11/2026', ref), '2026-11-25');
	assert.equal(parseDateLike('11/12/2026', ref, { dayFirst: true }), '2026-12-11');
});

test('parseDateLike reads month names, weekdays and relative words', () => {
	assert.equal(parseDateLike('Dec 11, 2026', ref), '2026-12-11');
	assert.equal(parseDateLike('December 11', ref), '2026-12-11');
	assert.equal(parseDateLike('Friday, December 11, 2026', ref), '2026-12-11');
	assert.equal(parseDateLike('11 Dec 2026', ref), '2026-12-11');
	assert.equal(parseDateLike('Today', ref), '2026-12-11');
	assert.equal(parseDateLike('yesterday', ref), '2026-12-10');
	assert.equal(parseDateLike('Monday', ref), '2026-12-07');
	assert.equal(parseDateLike('Thursday', ref), '2026-12-10');
	assert.equal(parseDateLike('Friday', ref), '2026-12-11');
});

test('parseDateLike puts a yearless date that would be in the future into last year', () => {
	assert.equal(parseDateLike('December 30', ref), '2025-12-30');
});

test('parseDateLike rejects non-dates', () => {
	assert.equal(parseDateLike('May', ref), null);
	assert.equal(parseDateLike('Bot 1', ref), null);
	assert.equal(parseDateLike('13/13/2026', ref), null);
});

test('relativeTime gives short labels', () => {
	const now = ref.getTime();
	assert.equal(relativeTime(now - 20_000, now), 'just now');
	assert.equal(relativeTime(now - 5 * 60_000, now), '5m ago');
	assert.equal(relativeTime(now - 2 * 3600_000, now), '2h ago');
	assert.equal(relativeTime(now - 26 * 3600_000, now), 'yesterday');
	assert.equal(relativeTime(now - 5 * 86400_000, now), '5d ago');
});
