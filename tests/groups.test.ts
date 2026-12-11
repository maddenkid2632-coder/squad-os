import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatPath, dayKey, groupFolder, groupName, isGroupFolder, parseChatPath, parseDayKey } from '../src/data/paths';

const MAIN = 'Squad OS/Chat';
const XI = 'Squad OS/Chat/X Insider';

test('chatPath puts a group’s day notes in its own folder', () => {
	assert.equal(chatPath('2026-12-11'), 'Squad OS/Chat/2026-12-11.md');
	assert.equal(chatPath('2026-12-11', XI), 'Squad OS/Chat/X Insider/2026-12-11.md');
});

test('groupFolder makes a safe folder name inside Squad OS/Chat', () => {
	assert.equal(groupFolder('X Insider'), XI);
	assert.equal(groupFolder('  Alpha / Beta: chat? '), 'Squad OS/Chat/Alpha Beta chat');
});

test('isGroupFolder accepts the Chat folder and its direct subfolders only', () => {
	assert.equal(isGroupFolder(MAIN), true);
	assert.equal(isGroupFolder(XI), true);
	assert.equal(isGroupFolder('Squad OS/Chat/X Insider/'), true);
	assert.equal(isGroupFolder('Squad OS/Chat/X Insider/Old'), false);
	assert.equal(isGroupFolder('Squad OS/Chat/..'), false);
	assert.equal(isGroupFolder('Squad OS/Bots'), false);
	assert.equal(isGroupFolder('Notes/Chat/X Insider'), false);
});

test('parseChatPath finds the group folder and day of a chat note', () => {
	assert.deepEqual(parseChatPath('Squad OS/Chat/2026-12-11.md'), { folder: MAIN, date: '2026-12-11' });
	assert.deepEqual(parseChatPath('Squad OS/Chat/X Insider/2026-12-11.md'), { folder: XI, date: '2026-12-11' });
	assert.equal(parseChatPath('Squad OS/Chat/X Insider/Old/2026-12-11.md'), null);
	assert.equal(parseChatPath('Squad OS/Chat/notes.md'), null);
	assert.equal(parseChatPath('Squad OS/Chat/2026-13-40.md'), null);
	assert.equal(parseChatPath('Squad OS/Chat/X Insider'), null);
	assert.equal(parseChatPath('Squad OS/Tasks/2026-12-11.md'), null);
});

test('dayKey names a group’s day for the "seen" record; plain dates still mean Bot Squad', () => {
	assert.equal(dayKey(MAIN, '2026-12-11'), '2026-12-11');
	assert.equal(dayKey(XI, '2026-12-11'), 'X Insider/2026-12-11');
	assert.deepEqual(parseDayKey('2026-12-11'), { folder: MAIN, date: '2026-12-11' });
	assert.deepEqual(parseDayKey('X Insider/2026-12-11'), { folder: XI, date: '2026-12-11' });
	assert.equal(parseDayKey('a/b/2026-12-11'), null);
	assert.equal(parseDayKey('X Insider/today'), null);
	assert.equal(parseDayKey('/2026-12-11'), null);
	assert.equal(parseDayKey(''), null);
});

test('groupName is Bot Squad for the Chat folder and the folder name for other groups', () => {
	assert.equal(groupName(MAIN), 'Bot Squad');
	assert.equal(groupName(XI), 'X Insider');
});
