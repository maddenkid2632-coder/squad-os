import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePastedChat, PasteOptions } from '../src/data/pasteParser';

const roster = [
	{ name: 'leader Bot' },
	{ name: 'Bot 1' },
	{ name: 'Bot 2' },
	{ name: 'Bot 3' },
	{ name: 'Bot 4' },
	{ name: 'Bot 5' },
	{ name: 'X API Engineer' },
	{ name: 'X API Optimizer' },
	{ name: 'Memecoin Scanner', aliases: ['@memescan'] },
	{ name: 'pc' },
];
const base: PasteOptions = {
	roster,
	now: new Date(2026, 11, 11, 15, 30),
	defaultDate: '2026-12-11',
	fallbackSender: 'Unknown',
};
const lines = (...l: string[]) => l.join('\n');
const parse = (text: string, extra: Partial<PasteOptions> = {}) =>
	parsePastedChat(text, { ...base, ...extra }).messages.map((m) => `${m.date} ${m.time} ${m.sender}: ${m.text}`);

test('reads the canonical Squad OS format', () => {
	assert.deepEqual(parse(lines('- 09:14 **leader Bot**: Morning squad', '- 09:15 **Bot 1**: Ready')), [
		'2026-12-11 09:14 leader Bot: Morning squad',
		'2026-12-11 09:15 Bot 1: Ready',
	]);
});

test('reads "Name: text" lines and stamps them with the current time', () => {
	const result = parsePastedChat(lines('leader Bot: Morning squad', 'Bot 1: Ready'), base);
	assert.deepEqual(
		result.messages.map((m) => `${m.time} ${m.sender}: ${m.text} ${m.timeGuessed}`),
		['15:30 leader Bot: Morning squad true', '15:30 Bot 1: Ready true'],
	);
});

test('reads WhatsApp exports (iOS and Android)', () => {
	assert.deepEqual(parse(lines('[12/11/26, 9:14:33 AM] Bot 1: Hello', '[12/11/26, 9:15:02 AM] leader Bot: Hi there')), [
		'2026-12-11 09:14 Bot 1: Hello',
		'2026-12-11 09:15 leader Bot: Hi there',
	]);
	assert.deepEqual(parse('12/11/26, 9:14 AM - Bot 1: Hello'), ['2026-12-11 09:14 Bot 1: Hello']);
});

test('reads Telegram copies with a header line per message', () => {
	assert.deepEqual(parse(lines('Bot 1, [11.12.2026 9:14]', 'Hello there', '', 'leader Bot, [11.12.2026 9:15]', 'Hi')), [
		'2026-12-11 09:14 Bot 1: Hello there',
		'2026-12-11 09:15 leader Bot: Hi',
	]);
});

test('reads Discord and Slack style headers', () => {
	assert.deepEqual(parse(lines('Bot 1 — Today at 9:14 AM', 'Hello', 'leader Bot — Today at 9:15 AM', 'Hi')), [
		'2026-12-11 09:14 Bot 1: Hello',
		'2026-12-11 09:15 leader Bot: Hi',
	]);
	assert.deepEqual(parse(lines('Bot 1  9:14 AM', 'Hello')), ['2026-12-11 09:14 Bot 1: Hello']);
});

test('reads name, text, then time (phone chat copy)', () => {
	assert.deepEqual(parse(lines('leader Bot', 'Morning squad', '9:14 AM', 'Bot 1', 'Ready', '9:15 AM')), [
		'2026-12-11 09:14 leader Bot: Morning squad',
		'2026-12-11 09:15 Bot 1: Ready',
	]);
});

test('reads time-first lines', () => {
	assert.deepEqual(parse(lines('9:14 AM Bot 1: hello', '09:15 - leader Bot: hey', '[09:16] Bot 2: yo')), [
		'2026-12-11 09:14 Bot 1: hello',
		'2026-12-11 09:15 leader Bot: hey',
		'2026-12-11 09:16 Bot 2: yo',
	]);
	assert.deepEqual(parse('Bot 1 (9:14 AM): hello'), ['2026-12-11 09:14 Bot 1: hello']);
});

test('keeps multi-line messages together', () => {
	assert.deepEqual(parse(lines('Bot 1: first line', 'second line', 'leader Bot: next')), [
		'2026-12-11 15:30 Bot 1: first line\nsecond line',
		'2026-12-11 15:30 leader Bot: next',
	]);
});

test('accepts unknown senders who appear more than once', () => {
	const result = parsePastedChat(lines('Alice: hi', 'Alice: there'), base);
	assert.deepEqual(result.messages.map((m) => [m.sender, m.text, m.known]), [
		['Alice', 'hi', false],
		['Alice', 'there', false],
	]);
});

test('treats a one-off "Word: text" line as part of the message', () => {
	assert.deepEqual(parse(lines('Bot 1: Update', 'Note: check logs')), ['2026-12-11 15:30 Bot 1: Update\nNote: check logs']);
});

test('lists the unfamiliar names that were kept inside a message', () => {
	const result = parsePastedChat(lines('Bot 1: Update', 'Note: check logs', 'Insider 2: basic tier went up', 'Alice: hi', 'Alice: there'), base);
	assert.deepEqual(result.maybeNames, ['Note', 'Insider 2']);
	assert.deepEqual(parsePastedChat(lines('Bot 1: Update', 'Insider 2: hi'), { ...base, roster: [...roster, { name: 'Insider 2' }] }).maybeNames, []);
});

test('drops chat app noise lines', () => {
	const result = parsePastedChat(lines('Bot 1: hi', 'Seen', 'Delivered', 'leader Bot: yo', 'Edited', 'Typing…'), base);
	assert.deepEqual(result.messages.map((m) => m.text), ['hi', 'yo']);
	assert.equal(result.ignoredLines, 4);
});

test('uses date separators for the messages under them', () => {
	assert.deepEqual(parse(lines('Yesterday', 'Bot 1: old', 'Today', 'Bot 1: new')), [
		'2026-12-10 15:30 Bot 1: old',
		'2026-12-11 15:30 Bot 1: new',
	]);
});

test('gives text with no sender to the fallback sender', () => {
	assert.deepEqual(parse('just some text'), ['2026-12-11 15:30 Unknown: just some text']);
	assert.deepEqual(parse('just some text', { fallbackSender: 'pc' }), ['2026-12-11 15:30 pc: just some text']);
	assert.deepEqual(parse(lines('Alice', 'hello')), ['2026-12-11 15:30 Unknown: Alice\nhello']);
});

test('matches sender names loosely', () => {
	assert.deepEqual(parse(lines('bot1: hi', 'LEADER BOT: hey', '@memescan: pump', '👑 leader Bot: crown')), [
		'2026-12-11 15:30 Bot 1: hi',
		'2026-12-11 15:30 leader Bot: hey',
		'2026-12-11 15:30 Memecoin Scanner: pump',
		'2026-12-11 15:30 leader Bot: crown',
	]);
});

test('ignores invisible characters and odd spaces from phone copies', () => {
	assert.deepEqual(parse('Bot 1:​ hi'), ['2026-12-11 15:30 Bot 1: hi']);
	assert.deepEqual(parse('[9:14 AM] Bot 1: yo'), ['2026-12-11 09:14 Bot 1: yo']);
});

test('handles a sender line ending in a colon, and @handle lines', () => {
	assert.deepEqual(parse(lines('Bot 1:', 'hello')), ['2026-12-11 15:30 Bot 1: hello']);
	assert.deepEqual(parse(lines('leader Bot', '@leaderbot', 'Morning')), ['2026-12-11 15:30 leader Bot: Morning']);
});

test('fills missing times from neighbours', () => {
	assert.deepEqual(parse(lines('[9:14] Bot 1: a', 'leader Bot: b')), ['2026-12-11 09:14 Bot 1: a', '2026-12-11 09:14 leader Bot: b']);
	assert.deepEqual(parse(lines('Bot 1: a', '[10:00] leader Bot: b')), ['2026-12-11 10:00 Bot 1: a', '2026-12-11 10:00 leader Bot: b']);
});

test('reads bold names without a bullet and seconds with pm', () => {
	assert.deepEqual(parse('**Bot 1**: hello'), ['2026-12-11 15:30 Bot 1: hello']);
	assert.deepEqual(parse('[9:14:05 PM] Bot 1: late'), ['2026-12-11 21:14 Bot 1: late']);
});

test('uses dates from timestamps, including day-first dates', () => {
	assert.deepEqual(parse(lines('[12/10/26, 11:59 PM] Bot 1: late', '[12/11/26, 12:01 AM] Bot 1: early')), [
		'2026-12-10 23:59 Bot 1: late',
		'2026-12-11 00:01 Bot 1: early',
	]);
	assert.deepEqual(parse(lines('[25/11/2026, 10:00] Bot 1: a', '[01/12/2026, 10:00] Bot 1: b')), [
		'2026-11-25 10:00 Bot 1: a',
		'2026-12-01 10:00 Bot 1: b',
	]);
});

test('applies "Yesterday at" time lines to the message above', () => {
	assert.deepEqual(parse(lines('leader Bot', 'hey', 'Yesterday at 9:14 PM')), ['2026-12-10 21:14 leader Bot: hey']);
});

test('collapses runs of blank lines and keeps links', () => {
	assert.deepEqual(parse(lines('Bot 1: a', '', '', '', 'b', 'https://x.com/bar')), ['2026-12-11 15:30 Bot 1: a\n\nb\nhttps://x.com/bar']);
});

test('returns nothing for empty input', () => {
	assert.deepEqual(parse('  \n\n '), []);
});
