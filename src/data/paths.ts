// Path helpers and the write guard: Squad OS never writes outside ROOT_DIR.
// Pure module: no Obsidian imports, unit tested.

import { BOTS_DIR, CHAT_DIR, ROOT_DIR, SETTINGS_PATH, TASKS_DIR } from '../constants';
import type { DataKind } from '../types';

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

export function chatPath(date: string): string {
	return `${CHAT_DIR}/${date}.md`;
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
