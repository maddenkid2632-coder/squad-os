import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newBotNote } from '../src/data/botNote';

test('a new profile note holds the name, role, emoji, status and groups', () => {
	const note = newBotNote('Insider Bot', { role: 'Alpha calls', emoji: '🕵️', status: 'online', groups: ['X Insider'] }, '2026-12-11');
	assert.match(note, /^---\nname: "Insider Bot"\nrole: "Alpha calls"\ncolor: "#[0-9a-f]{6}"\nemoji: "🕵️"\nstatus: online\naliases: \[\]\ngroups: \["X Insider"\]\n---\n/);
	assert.match(note, /created in Squad OS on 2026-12-11/);
	assert.match(note, /`groups`/);
});

test('a new profile note without details has empty fields, no groups, and safe quoting', () => {
	const note = newBotNote('  "Q" Bot: #1 ', {}, '2026-12-11');
	assert.match(note, /^name: "\\"Q\\" Bot: #1"$/m);
	assert.match(note, /^role: ""$/m);
	assert.match(note, /^emoji: ""$/m);
	assert.match(note, /^status: offline$/m);
	assert.doesNotMatch(note, /^groups:/m);
	assert.doesNotMatch(note, /`groups`/);
});

test('a status that isn’t a plain word is written as offline', () => {
	assert.match(newBotNote('A', { status: 'on: line' }, '2026-12-11'), /^status: offline$/m);
	assert.match(newBotNote('A', { status: 'Busy' }, '2026-12-11'), /^status: busy$/m);
});
