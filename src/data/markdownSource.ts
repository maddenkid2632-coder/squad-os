// DataSource backed by Markdown notes in "Squad OS/". Live-updates on vault
// and metadata events, debounced so bursts of edits cause one refresh.

import { App, EventRef, TAbstractFile, TFile, TFolder } from 'obsidian';
import { BOTS_DIR, CHAT_DIR, CHAT_NAME, FALLBACK_PALETTE, SQUAD, TASKS_DIR } from '../constants';
import type { AppendResult, Bot, ChatGroup, ChatMessage, DataChange, DataKind, DataSource, NewBot, NewMessage, Task, TaskStatus } from '../types';
import { normalizeHex, hashColor } from '../ui/color';
import { newBotNote } from './botNote';
import { appendMessages, newChatFile, parseChatFile } from './chatFormat';
import { isYmd, parseDateLike, toYmd } from './dates';
import { normKey } from './names';
import { assertWritable, chatPath, groupFolder, groupName, isGroupFolder, kindOfPath, safeFileName } from './paths';
import { createIfMissing, editFile, editFrontmatter, ensureFolder, trashFile } from './vaultWrites';

type Frontmatter = Record<string, unknown>;

export function fmString(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return '';
}

function fmList(value: unknown): string[] {
	if (Array.isArray(value)) return value.map(fmString).filter(Boolean);
	const s = fmString(value);
	return s ? [s] : [];
}

export function normalizeStatus(value: unknown): TaskStatus {
	const s = fmString(value).toLowerCase().replace(/[\s_-]+/g, '');
	if (['doing', 'inprogress', 'wip', 'active', 'started', 'progress'].includes(s)) return 'doing';
	if (['done', 'complete', 'completed', 'closed', 'finished', 'x'].includes(s)) return 'done';
	return 'todo';
}

function normalizeDue(value: unknown): string | null {
	const s = fmString(value);
	if (!s) return null;
	if (isYmd(s)) return s;
	if (/^\d{4}-\d{2}-\d{2}T/.test(s) && isYmd(s.slice(0, 10))) return s.slice(0, 10);
	return parseDateLike(s, new Date());
}

const squadOrder = new Map(SQUAD.map((b, i) => [normKey(b.name), i]));

export class MarkdownDataSource implements DataSource {
	private listeners = new Set<(change: DataChange) => void>();
	private pendingKinds = new Set<DataKind>();
	private pendingPaths = new Set<string>();
	private timer: number | null = null;
	private firstPendingAt = 0;
	private chatCache = new Map<string, { mtime: number; size: number; messages: ChatMessage[] }>();
	private writeQueue: Promise<unknown> = Promise.resolve();

	constructor(private readonly app: App) {}

	/** Starts listening to vault events. Pass the plugin's registerEvent. */
	start(registerEvent: (ref: EventRef) => void): void {
		const { vault, metadataCache } = this.app;
		registerEvent(vault.on('create', (f) => this.touch(f)));
		registerEvent(vault.on('modify', (f) => this.touch(f)));
		registerEvent(vault.on('delete', (f) => this.touch(f)));
		registerEvent(vault.on('rename', (f, oldPath) => {
			this.touchPath(oldPath);
			this.touch(f);
		}));
		registerEvent(metadataCache.on('changed', (f) => this.touch(f)));
	}

	stop(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.listeners.clear();
	}

	onChange(listener: (change: DataChange) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private touch(file: TAbstractFile): void {
		this.touchPath(file.path);
	}

	private touchPath(path: string): void {
		const kind = kindOfPath(path);
		if (!kind) return;
		if (kind === 'all') {
			(['bots', 'chat', 'tasks', 'settings'] as DataKind[]).forEach((k) => this.pendingKinds.add(k));
			this.chatCache.clear();
		} else {
			this.pendingKinds.add(kind);
		}
		this.chatCache.delete(path);
		this.pendingPaths.add(path);
		this.schedule();
	}

	private schedule(): void {
		const now = Date.now();
		if (this.timer === null) this.firstPendingAt = now;
		else window.clearTimeout(this.timer);
		// Debounce 250 ms, but never hold changes back longer than 1 s.
		const wait = Math.max(0, Math.min(250, 1000 - (now - this.firstPendingAt)));
		this.timer = window.setTimeout(() => this.flush(), wait);
	}

	private flush(): void {
		this.timer = null;
		if (!this.pendingKinds.size) return;
		const change: DataChange = { kinds: new Set(this.pendingKinds), paths: new Set(this.pendingPaths) };
		this.pendingKinds.clear();
		this.pendingPaths.clear();
		for (const listener of [...this.listeners]) {
			try {
				listener(change);
			} catch (error) {
				console.error('Squad OS: change listener failed', error);
			}
		}
	}

	private markdownChildren(folderPath: string): TFile[] {
		const folder = this.app.vault.getFolderByPath(folderPath);
		if (!(folder instanceof TFolder)) return [];
		return folder.children.filter((f): f is TFile => f instanceof TFile && f.extension === 'md');
	}

	private frontmatter(file: TFile): Frontmatter {
		return this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
	}

	isExample(path: string): boolean {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return false;
		const fm = this.frontmatter(file);
		return fm.example === true || fm.example === 'true';
	}

	async getBots(): Promise<Bot[]> {
		const bots = this.markdownChildren(BOTS_DIR).map((file) => {
			const fm = this.frontmatter(file);
			const name = fmString(fm.name) || file.basename;
			const bot: Bot = {
				id: normKey(name),
				name,
				role: fmString(fm.role),
				color: normalizeHex(fmString(fm.color)) ?? hashColor(name, FALLBACK_PALETTE),
				emoji: fmString(fm.emoji),
				status: (fmString(fm.status) || 'offline').toLowerCase(),
				aliases: fmList(fm.aliases),
				groups: fmList(fm.groups),
				path: file.path,
				mtime: file.stat.mtime,
				example: fm.example === true,
			};
			return bot;
		});
		return bots.sort((a, b) => {
			const ia = squadOrder.get(a.id) ?? 999;
			const ib = squadOrder.get(b.id) ?? 999;
			return ia - ib || a.name.localeCompare(b.name);
		});
	}

	private mainGroup(): ChatGroup {
		return { id: CHAT_DIR, name: CHAT_NAME, main: true };
	}

	/** Bot Squad, then one group per folder inside Squad OS/Chat. */
	async listGroups(): Promise<ChatGroup[]> {
		const folder = this.app.vault.getFolderByPath(CHAT_DIR);
		const others = folder instanceof TFolder ? folder.children.filter((f): f is TFolder => f instanceof TFolder) : [];
		const groups = others
			.filter((f) => isGroupFolder(f.path))
			.map((f): ChatGroup => ({ id: f.path, name: f.name, main: false }))
			.sort((a, b) => a.name.localeCompare(b.name));
		return [this.mainGroup(), ...groups];
	}

	async listChatDates(group: string): Promise<string[]> {
		if (!isGroupFolder(group)) return [];
		return this.markdownChildren(group)
			.map((f) => f.basename)
			.filter(isYmd)
			.sort();
	}

	async getMessages(group: string, date: string): Promise<ChatMessage[]> {
		if (!isGroupFolder(group)) return [];
		const file = this.app.vault.getFileByPath(chatPath(date, group));
		if (!file) return [];
		const cached = this.chatCache.get(file.path);
		if (cached && cached.mtime === file.stat.mtime && cached.size === file.stat.size) return cached.messages;
		const content = await this.app.vault.cachedRead(file);
		const messages = parseChatFile(content, date, file.path, group);
		this.chatCache.set(file.path, { mtime: file.stat.mtime, size: file.stat.size, messages });
		return messages;
	}

	/** Modification and creation time of a group's day file, or 0. */
	dayInfo(group: string, date: string): { mtime: number; ctime: number } {
		const file = isGroupFolder(group) ? this.app.vault.getFileByPath(chatPath(date, group)) : null;
		return { mtime: file?.stat.mtime ?? 0, ctime: file?.stat.ctime ?? 0 };
	}

	async getTasks(): Promise<Task[]> {
		return this.markdownChildren(TASKS_DIR)
			.map((file) => {
				const fm = this.frontmatter(file);
				const task: Task = {
					id: file.path,
					title: fmString(fm.title) || file.basename,
					owner: fmString(fm.owner),
					status: normalizeStatus(fm.status),
					due: normalizeDue(fm.due),
					path: file.path,
					mtime: file.stat.mtime,
					example: fm.example === true,
				};
				return task;
			})
			.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title));
	}

	/** Runs writes one at a time so quick repeated pastes can't collide. */
	private queue<T>(job: () => Promise<T>): Promise<T> {
		const run = this.writeQueue.then(job, job);
		this.writeQueue = run.catch(() => undefined);
		return run;
	}

	setTaskStatus(task: Task, status: TaskStatus): Promise<void> {
		return this.queue(async () => {
			const file = this.app.vault.getFileByPath(assertWritable(task.path));
			if (!file) throw new Error(`Task note not found: ${task.path}`);
			await editFrontmatter(this.app, file, (fm) => {
				fm.status = status;
			});
		});
	}

	createTask(title: string, owner: string, due: string | null): Promise<string> {
		return this.queue(async () => {
			await ensureFolder(this.app, TASKS_DIR);
			const base = safeFileName(title);
			let path = `${TASKS_DIR}/${base}.md`;
			for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = `${TASKS_DIR}/${base} ${n}.md`;
			const lines = ['---', `title: ${JSON.stringify(title.trim() || base)}`, `owner: ${JSON.stringify(owner)}`, 'status: todo'];
			if (due) lines.push(`due: ${due}`);
			lines.push('---', '', `Created in Squad OS on ${toYmd(new Date())}.`, '');
			await createIfMissing(this.app, path, lines.join('\n'));
			return path;
		});
	}

	setBotStatus(bot: Bot, status: string): Promise<void> {
		return this.queue(async () => {
			if (!bot.path) throw new Error(`${bot.name} has no profile note`);
			const file = this.app.vault.getFileByPath(assertWritable(bot.path));
			if (!file) throw new Error(`Profile note not found: ${bot.path}`);
			await editFrontmatter(this.app, file, (fm) => {
				fm.status = status;
			});
		});
	}

	createBot(name: string, details: NewBot = {}): Promise<string> {
		return this.queue(async () => {
			await ensureFolder(this.app, BOTS_DIR);
			const base = safeFileName(name);
			let path = `${BOTS_DIR}/${base}.md`;
			for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = `${BOTS_DIR}/${base} ${n}.md`;
			await createIfMissing(this.app, path, newBotNote(name.trim() || base, details, toYmd(new Date())));
			return path;
		});
	}

	setBotGroups(bot: Bot, groups: string[]): Promise<void> {
		return this.queue(async () => {
			if (!bot.path) throw new Error(`${bot.name} has no profile note`);
			const file = this.app.vault.getFileByPath(assertWritable(bot.path));
			if (!file) throw new Error(`Profile note not found: ${bot.path}`);
			await editFrontmatter(this.app, file, (fm) => {
				if (groups.length) fm.groups = [...groups];
				else delete fm.groups;
			});
		});
	}

	/** Makes the folder for a group chat (it is kept if it already exists). */
	createGroup(name: string): Promise<ChatGroup> {
		return this.queue(async () => {
			const folder = assertWritable(groupFolder(name));
			await ensureFolder(this.app, CHAT_DIR);
			await ensureFolder(this.app, folder);
			return { id: folder, name: groupName(folder), main: false };
		});
	}

	appendMessages(group: string, messages: NewMessage[]): Promise<AppendResult> {
		return this.queue(async () => {
			if (!isGroupFolder(group)) throw new Error(`Not a Squad OS chat folder: ${group}`);
			const folder = assertWritable(group);
			const title = groupName(folder);
			const byDate = new Map<string, NewMessage[]>();
			for (const m of messages) {
				const list = byDate.get(m.date) ?? [];
				list.push(m);
				byDate.set(m.date, list);
			}
			let added = 0;
			let duplicates = 0;
			const dates: string[] = [];
			const replaced: string[] = [];
			if (byDate.size) {
				await ensureFolder(this.app, CHAT_DIR);
				if (folder !== CHAT_DIR) await ensureFolder(this.app, folder);
			}
			for (const [date, list] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
				if (!isYmd(date)) continue;
				const path = assertWritable(chatPath(date, folder));
				let existing = this.app.vault.getFileByPath(path);
				// Real messages never mix with example ones: the example day
				// note goes to the trash (recoverable) and a fresh file is made.
				if (existing && this.frontmatter(existing).example === true) {
					await trashFile(this.app, existing);
					replaced.push(date);
					existing = null;
				}
				if (!existing) {
					const result = appendMessages(null, date, list, title);
					if (result.added) await createIfMissing(this.app, path, result.content || newChatFile(date, title));
					added += result.added;
					duplicates += result.duplicates;
				} else {
					await editFile(this.app, existing, (data) => {
						const result = appendMessages(data, date, list, title);
						added += result.added;
						duplicates += result.duplicates;
						return result.content;
					});
				}
				dates.push(date);
			}
			return { added, duplicates, dates, replaced };
		});
	}
}
