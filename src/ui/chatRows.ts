// Turns loaded messages into the rows the chat list shows: day dividers and
// message bubbles grouped by sender. Pure module, unit tested.

import type { ChatMessage } from '../types';

export type ChatRow =
	| { kind: 'top'; key: 'top'; more: boolean }
	| { kind: 'day'; key: string; date: string; example: boolean }
	| MessageRow;

export interface MessageRow {
	kind: 'msg';
	key: string;
	message: ChatMessage;
	/** Starts a run of messages from one sender: show the name and avatar. */
	first: boolean;
	/** Ends that run. */
	last: boolean;
	mine: boolean;
}

export interface ChatRowOptions {
	idOf: (sender: string) => string;
	isMine: (sender: string) => boolean;
	isExampleDay: (date: string) => boolean;
	hasOlder: boolean;
	/** Bot ids to show; empty or missing shows everyone. */
	senders?: ReadonlySet<string> | null;
	query?: string;
	/** Messages closer than this join one group. Default 5 minutes. */
	groupGapMs?: number;
}

/** Lower case without accents, for search. */
export function foldText(s: string): string {
	return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function matchesQuery(text: string, query: string): boolean {
	const q = foldText(query.trim());
	return !q || foldText(text).includes(q);
}

export function buildChatRows(messages: readonly ChatMessage[], opts: ChatRowOptions): ChatRow[] {
	const gap = opts.groupGapMs ?? 5 * 60_000;
	const q = foldText((opts.query ?? '').trim());
	const senders = opts.senders && opts.senders.size ? opts.senders : null;
	const rows: ChatRow[] = [{ kind: 'top', key: 'top', more: opts.hasOlder }];
	let day: string | null = null;
	let prev: MessageRow | null = null;
	let prevId = '';
	for (const m of messages) {
		const id = opts.idOf(m.sender);
		if (senders && !senders.has(id)) continue;
		if (q && !foldText(m.text).includes(q) && !foldText(m.sender).includes(q)) continue;
		if (m.date !== day) {
			day = m.date;
			rows.push({ kind: 'day', key: `day:${m.date}`, date: m.date, example: opts.isExampleDay(m.date) });
			prev = null;
		}
		const joins = prev !== null && prevId === id && m.ts - prev.message.ts <= gap;
		if (prev && joins) prev.last = false;
		const row: MessageRow = { kind: 'msg', key: m.id, message: m, first: !joins, last: true, mine: opts.isMine(m.sender) };
		rows.push(row);
		prev = row;
		prevId = id;
	}
	return rows;
}
