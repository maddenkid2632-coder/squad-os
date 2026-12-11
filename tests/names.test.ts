import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normKey, createNameMatcher, cleanSenderName } from '../src/data/names';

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

test('normKey lowercases and drops spaces, symbols and @', () => {
	assert.equal(normKey('leader Bot'), 'leaderbot');
	assert.equal(normKey('@X_API_Engineer'), 'xapiengineer');
	assert.equal(normKey('👑 Bot 1'), 'bot1');
});

test('matcher resolves case and spacing variants to the roster name', () => {
	const match = createNameMatcher(roster);
	assert.equal(match('Leader bot'), 'leader Bot');
	assert.equal(match('bot1'), 'Bot 1');
	assert.equal(match('BOT 1'), 'Bot 1');
	assert.equal(match('👑 leader Bot'), 'leader Bot');
	assert.equal(match('PC'), 'pc');
});

test('matcher resolves aliases', () => {
	const match = createNameMatcher(roster);
	assert.equal(match('@memescan'), 'Memecoin Scanner');
	assert.equal(match('memescan'), 'Memecoin Scanner');
});

test('matcher tolerates one-letter typos in long names only', () => {
	const match = createNameMatcher(roster);
	assert.equal(match('Memecoin Scaner'), 'Memecoin Scanner');
	assert.equal(match('Bot 6'), null);
	assert.equal(match('Bot 12'), null);
});

test('matcher accepts a unique prefix but rejects ambiguous ones', () => {
	const match = createNameMatcher(roster);
	assert.equal(match('X API Eng'), 'X API Engineer');
	assert.equal(match('X API'), null);
	assert.equal(match('Bot'), null);
});

test('matcher returns null for strangers', () => {
	const match = createNameMatcher(roster);
	assert.equal(match('Someone Else'), null);
	assert.equal(match(''), null);
});

test('cleanSenderName strips markup, handles, tildes and trailing colons', () => {
	assert.equal(cleanSenderName('**Bot 1:**'), 'Bot 1');
	assert.equal(cleanSenderName('~ Alice'), 'Alice');
	assert.equal(cleanSenderName('leader Bot @leaderbot'), 'leader Bot');
	assert.equal(cleanSenderName('  Bot 2 (you) '), 'Bot 2');
});
