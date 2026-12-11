// Path helpers and the write guard: Squad OS never writes outside ROOT_DIR.
// Pure module: no Obsidian imports, unit tested.

import { BOTS_DIR, CHAT_DIR, CHAT_NAME, ROOT_DIR, SETTINGS_PATH, TASKS_DIR } from '../constants';
import type { DataKind } from '../types';
import { isYmd } from './dates';

export function cleanPath(path: string): string {
	return path
		.replace(/\\/g, '/')
		.replace(/\/+/g, '/')
		.replace(/^\/+|\/+$/g, '')
		.replace(/\u00A0/g, ' ')
		.normalize('NFC');
}

export function isInsideRoot(path: string): boolean {
	const p = cleanPath(path);
	if (p.split('/').some((part) => part === '..' || part === '.')) return false;
	return p === ROOT_DIR || p.startsWith(ROOT_DIR + '/');
}

/** Returns the cleaned path, or throws if it is outside the Squad OS folder. */
export function assertWritable(path: string): string {
	if (!isInsideRoot(path)) throw new Error(`Squad OS only writes inside "${ROOT_DIR}/" (refused "${path}")`);
	return cleanPath(path);
}

/** Control characters (below a space) have no place in a file name. */
function withoutControlChars(text: string): string {
	return Array.from(text, (ch) => (ch < ' ' ? ' ' : ch)).join('');
}

export function safeFileName(name: string): string {
	const cleaned = withoutControlChars(name)
		.replace(/[\\/:*?"<>|#^[\]]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^\.+/, '');
	return (cleaned || 'Untitled').slice(0, 80).trim();
}

/** A day note of a group: Bot Squad's sit in Squad OS/Chat, other groups' in a folder inside it. */
export function chatPath(date: string, folder: string = CHAT_DIR): string {
	return `${folder}/${date}.md`;
}

/** The folder that holds a group's day notes. */
export function groupFolder(name: string): string {
	return `${CHAT_DIR}/${safeFileName(name)}`;
}

/** The Chat folder itself (Bot Squad) or a folder directly inside it (another group). */
export function isGroupFolder(folder: string): boolean {
	const p = cleanPath(folder);
	if (p === CHAT_DIR) return true;
	if (!p.startsWith(CHAT_DIR + '/')) return false;
	const name = p.slice(CHAT_DIR.length + 1);
	return name !== '' && !name.includes('/') && name !== '.' && name !== '..';
}

/** The group folder and day of a chat day note, or null for any other file. */
export function parseChatPath(path: string): { folder: string; date: string } | null {
	const p = cleanPath(path);
	const slash = p.lastIndexOf('/');
	if (slash <= 0 || !p.endsWith('.md')) return null;
	const folder = p.slice(0, slash);
	const date = p.slice(slash + 1, -3);
	return isYmd(date) && isGroupFolder(folder) ? { folder, date } : null;
}

/**
 * Names a group's day in the "seen" record: the day note's path inside
 * Squad OS/Chat without ".md". Bot Squad's days stay plain dates, so records
 * saved before groups existed still mean Bot Squad.
 */
export function dayKey(folder: string, date: string): string {
	const p = cleanPath(folder);
	return p === CHAT_DIR ? date : `${p.slice(CHAT_DIR.length + 1)}/${date}`;
}

export function parseDayKey(key: string): { folder: string; date: string } | null {
	const parts = key.split('/');
	if (parts.length === 1) return isYmd(key) ? { folder: CHAT_DIR, date: key } : null;
	const [name = '', date = ''] = parts;
	if (parts.length !== 2 || !name || !isYmd(date)) return null;
	const folder = `${CHAT_DIR}/${name}`;
	return isGroupFolder(folder) ? { folder, date } : null;
}

/** Which kind of data a changed path affects, "all" for folders, null if not ours. */
export function kindOfPath(path: string): DataKind | 'all' | null {
	const p = cleanPath(path);
	if (p === SETTINGS_PATH) return 'settings';
	if (p.startsWith(BOTS_DIR + '/')) return 'bots';
	if (p.startsWith(CHAT_DIR + '/')) return 'chat';
	if (p.startsWith(TASKS_DIR + '/')) return 'tasks';
	if (p === ROOT_DIR || p === BOTS_DIR || p === CHAT_DIR || p === TASKS_DIR) return 'all';
	return null;
}

/** A group's display name: Bot Squad for the Chat folder, else the folder's name. */
export function groupName(folder: string): string {
	const p = cleanPath(folder);
	return p === CHAT_DIR ? CHAT_NAME : p.slice(p.lastIndexOf('/') + 1);
}
