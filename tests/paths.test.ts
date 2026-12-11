import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertWritable, isInsideRoot, safeFileName, chatPath, kindOfPath } from '../src/data/paths';

test('isInsideRoot accepts the Squad OS folder and its contents only', () => {
	assert.equal(isInsideRoot('Squad OS'), true);
	assert.equal(isInsideRoot('Squad OS/Chat/2026-12-11.md'), true);
	assert.equal(isInsideRoot('/Squad OS//Tasks\\a.md'), true);
	assert.equal(isInsideRoot('Squad OS backup/x.md'), false);
	assert.equal(isInsideRoot('Notes/Squad OS/x.md'), false);
	assert.equal(isInsideRoot('Squad OS/../Private.md'), false);
});

test('assertWritable returns a clean path or throws', () => {
	assert.equal(assertWritable('Squad OS//Bots/Bot 1.md'), 'Squad OS/Bots/Bot 1.md');
	assert.throws(() => assertWritable('Daily/2026-12-11.md'), /only writes inside/);
	assert.throws(() => assertWritable('Squad OS/../x.md'), /only writes inside/);
});

test('safeFileName removes characters that break file names', () => {
	assert.equal(safeFileName('Fix: retry on 429 / 503?'), 'Fix retry on 429 503');
	assert.equal(safeFileName('  [#tag] a|b  '), 'tag a b');
	assert.equal(safeFileName('???'), 'Untitled');
	assert.equal(safeFileName('x'.repeat(200)).length, 80);
});

test('chatPath and kindOfPath map files to data kinds', () => {
	assert.equal(chatPath('2026-12-11'), 'Squad OS/Chat/2026-12-11.md');
	assert.equal(kindOfPath('Squad OS/Chat/2026-12-11.md'), 'chat');
	assert.equal(kindOfPath('Squad OS/Bots/pc.md'), 'bots');
	assert.equal(kindOfPath('Squad OS/Tasks/x.md'), 'tasks');
	assert.equal(kindOfPath('Squad OS/Settings.md'), 'settings');
	assert.equal(kindOfPath('Squad OS'), 'all');
	assert.equal(kindOfPath('Squad OS/Chat'), 'all');
	assert.equal(kindOfPath('Other/file.md'), null);
});
