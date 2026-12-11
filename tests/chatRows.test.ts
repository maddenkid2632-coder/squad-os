import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildChatRows, foldText, matchesQuery } from '../src/ui/chatRows';
import type { ChatMessage } from '../src/types';

let order = 0;
function msg(date: string, time: string, sender: string, text: string): ChatMessage {
	const [h = 0, m = 0] = time.split(':').map(Number);
	const d = new Date(`${date}T00:00:00`);
	d.setHours(h, m);
	return { id: `${date}#${order}`, date, time, ts: d.getTime(), sender, text, path: `Squad OS/Chat/${date}.md`, line: order, order: order++ };
}

const base = {
	idOf: (s: string) => s.toLowerCase(),
	isMine: (s: string) => s === 'pc',
	isExampleDay: (d: string) => d === '2026-12-09',
	hasOlder: false,
};

const messages = [
	msg('2026-12-09', '09:00', 'Bot 1', 'Morning'),
	msg('2026-12-09', '09:02', 'Bot 1', 'Second line from Bot 1'),
	msg('2026-12-09', '09:30', 'Bot 1', 'Much later'),
	msg('2026-12-09', '09:31', 'pc', 'Hi café crew'),
	msg('2026-12-10', '08:00', 'Bot 2', 'New day'),
];

test('adds a divider per day and groups close messages from one sender', () => {
	const rows = buildChatRows(messages, base);
	assert.deepEqual(
		rows.map((r) => (r.kind === 'msg' ? `${r.message.sender}:${r.first ? 'F' : ''}${r.last ? 'L' : ''}${r.mine ? 'M' : ''}` : r.kind === 'day' ? `day ${r.date}${r.example ? ' (example)' : ''}` : r.kind)),
		['top', 'day 2026-12-09 (example)', 'Bot 1:F', 'Bot 1:L', 'Bot 1:FL', 'pc:FLM', 'day 2026-12-10', 'Bot 2:FL'],
	);
});

test('the top row says whether older days exist', () => {
	const rows = buildChatRows(messages, { ...base, hasOlder: true });
	assert.deepEqual(rows[0], { kind: 'top', key: 'top', more: true });
});

test('filters by sender and by search text, dropping empty days', () => {
	const bySender = buildChatRows(messages, { ...base, senders: new Set(['bot 2']) });
	assert.deepEqual(bySender.map((r) => r.kind), ['top', 'day', 'msg']);
	const bySearch = buildChatRows(messages, { ...base, query: 'CAFE' });
	assert.deepEqual(bySearch.filter((r) => r.kind === 'msg').map((r) => (r.kind === 'msg' ? r.message.text : '')), ['Hi café crew']);
	assert.equal(bySearch.filter((r) => r.kind === 'day').length, 1);
});

test('search ignores case and accents', () => {
	assert.equal(foldText('Café ÉCLAIR'), 'cafe eclair');
	assert.equal(matchesQuery('Hi café crew', 'CAFE'), true);
	assert.equal(matchesQuery('Hi café crew', '  '), true);
	assert.equal(matchesQuery('Hi café crew', 'tea'), false);
});

test('row keys are unique and stable', () => {
	const a = buildChatRows(messages, base).map((r) => r.key);
	const b = buildChatRows(messages, base).map((r) => r.key);
	assert.deepEqual(a, b);
	assert.equal(new Set(a).size, a.length);
});
