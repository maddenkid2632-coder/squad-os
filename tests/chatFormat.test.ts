import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChatFile, formatMessage, appendMessages, messageKey } from '../src/data/chatFormat';
import { messageTs } from '../src/data/dates';

const DATE = '2026-12-11';
const PATH = 'Squad OS/Chat/2026-12-11.md';

const sample = [
	'---',
	'date: 2026-12-11',
	'---',
	'# Bot Squad — 2026-12-11',
	'',
	'- 09:14 **leader Bot**: Morning squad',
	'- 09:15 **Bot 1**: Ready.',
	'  Second line',
	'- 09:16 **X API Engineer:** colon inside bold',
	'* 9:17 **pc**: star bullet and one-digit hour',
	'A stray paragraph that is not a message',
	'- 9:18 PM **Bot 2**: twelve hour time',
	'- 10:00 **Bot 3**: has a blank line',
	'',
	'  after blank',
	'',
	'```',
	'- 11:00 **Bot 4**: inside a code fence',
	'```',
	'- not a message line',
].join('\n');

test('parseChatFile reads canonical message lines', () => {
	const msgs = parseChatFile(sample, DATE, PATH);
	assert.deepEqual(
		msgs.map((m) => [m.time, m.sender, m.text]),
		[
			['09:14', 'leader Bot', 'Morning squad'],
			['09:15', 'Bot 1', 'Ready.\nSecond line'],
			['09:16', 'X API Engineer', 'colon inside bold'],
			['09:17', 'pc', 'star bullet and one-digit hour'],
			['21:18', 'Bot 2', 'twelve hour time'],
			['10:00', 'Bot 3', 'has a blank line\n\nafter blank'],
		],
	);
});

test('parseChatFile records date, path, line, order and timestamp', () => {
	const [first, second] = parseChatFile(sample, DATE, PATH);
	assert.ok(first && second);
	assert.equal(first.date, DATE);
	assert.equal(first.path, PATH);
	assert.equal(first.line, 5);
	assert.equal(first.order, 0);
	assert.equal(second.order, 1);
	assert.equal(first.ts, messageTs(DATE, '09:14'));
	assert.notEqual(first.id, second.id);
});

test('formatMessage writes one line, indenting extra lines', () => {
	assert.equal(formatMessage({ time: '09:14', sender: 'Bot 1', text: 'hello' }), '- 09:14 **Bot 1**: hello');
	assert.equal(formatMessage({ time: '09:14', sender: 'Bot 1', text: 'a\nb' }), '- 09:14 **Bot 1**: a\n  b');
	assert.equal(formatMessage({ time: '09:14', sender: '**Bot\n1**', text: ' hi ' }), '- 09:14 **Bot 1**: hi');
});

test('formatted messages parse back to the same content', () => {
	const original = { time: '07:05', sender: 'Memecoin Scanner', text: '$PEPE +45%\n\nwatch 0xabc' };
	const [parsed] = parseChatFile(formatMessage(original), DATE, PATH);
	assert.ok(parsed);
	assert.deepEqual([parsed.time, parsed.sender, parsed.text], [original.time, original.sender, original.text]);
});

test('messageKey ignores case and spacing differences in text', () => {
	const a = messageKey({ date: DATE, time: '09:14', sender: 'Bot 1', text: 'Hello  there' });
	const b = messageKey({ date: DATE, time: '09:14', sender: 'bot1', text: 'hello there' });
	assert.equal(a, b);
});

test('appendMessages creates a new chat file with a header', () => {
	const result = appendMessages(null, DATE, [{ time: '09:14', sender: 'Bot 1', text: 'hi' }]);
	assert.equal(result.added, 1);
	assert.match(result.content, /^---\ndate: 2026-12-11\n---\n/);
	assert.ok(result.content.includes('- 09:14 **Bot 1**: hi\n'));
	assert.ok(result.content.endsWith('\n'));
});

test('appendMessages skips messages already in the file and repeats in the batch', () => {
	const existing = '- 09:14 **Bot 1**: hi\n';
	const result = appendMessages(existing, DATE, [
		{ time: '09:14', sender: 'bot 1', text: 'HI' },
		{ time: '09:15', sender: 'leader Bot', text: 'yo' },
		{ time: '09:15', sender: 'leader Bot', text: 'yo' },
	]);
	assert.equal(result.added, 1);
	assert.equal(result.duplicates, 2);
	assert.equal(result.content, '- 09:14 **Bot 1**: hi\n- 09:15 **leader Bot**: yo\n');
});

test('a new chat file for another group is titled with that group', () => {
	const result = appendMessages(null, DATE, [{ time: '09:00', sender: 'Insider 1', text: 'gm' }], 'X Insider');
	assert.match(result.content, /^# X Insider — 2026-12-11$/m);
	assert.match(appendMessages(null, DATE, [{ time: '09:00', sender: 'Bot 1', text: 'gm' }]).content, /^# Bot Squad — 2026-12-11$/m);
});

test('parseChatFile tags each message with its group', () => {
	const xi = parseChatFile(sample, DATE, 'Squad OS/Chat/X Insider/2026-12-11.md', 'Squad OS/Chat/X Insider');
	assert.ok(xi.length > 0);
	assert.ok(xi.every((m) => m.group === 'Squad OS/Chat/X Insider'));
	assert.equal(parseChatFile(sample, DATE, PATH)[0]?.group, 'Squad OS/Chat');
});

test('appendMessages leaves a blank line after a trailing paragraph', () => {
	const result = appendMessages('Some notes', DATE, [{ time: '09:14', sender: 'Bot 1', text: 'hi' }]);
	assert.equal(result.content, 'Some notes\n\n- 09:14 **Bot 1**: hi\n');
});
