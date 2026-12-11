// View model shared by all screens: loads data from a DataSource, keeps it
// fresh on change events, and answers the questions the screens ask.

import { CHAT_DIR, FALLBACK_PALETTE } from '../constants';
import type { AppendResult, Bot, ChatMessage, DataChange, DataKind, DataSource, NewMessage, Task, TaskStatus } from '../types';
import { hashColor } from '../ui/color';
import { addDays, toYmd } from './dates';
import { createNameMatcher, normKey } from './names';

/** Days of chat loaded up front; older days load on demand. */
export const RECENT_DAYS = 30;

export interface Baseline {
	/** Epoch ms of the last time Squad OS was open (0 = never). */
	since: number;
	/** Message count per day at that time. */
	seen: Record<string, number>;
}

export interface Notifications {
	since: number;
	messages: ChatMessage[];
	tasks: Task[];
	bots: Bot[];
	count: number;
}

const CHAT_FILE_RE = new RegExp(`^${CHAT_DIR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(\\d{4}-\\d{2}-\\d{2})\\.md$`);

export class SquadStore {
	bots: Bot[] = [];
	tasks: Task[] = [];
	/** Every day that has a chat note, oldest first. */
	dates: string[] = [];
	readonly days = new Map<string, ChatMessage[]>();
	loaded = false;

	private matcher: (raw: string) => string | null = () => null;
	private botByName = new Map<string, Bot>();
	private pseudoBots = new Map<string, Bot>();
	private listeners = new Set<(kinds: Set<DataKind>) => void>();
	private unsubscribe: () => void;
	private sortedMessages: ChatMessage[] | null = null;
	private selfWrites = new Map<string, number>();
	private destroyed = false;

	constructor(readonly source: DataSource) {
		this.unsubscribe = source.onChange((change) => void this.handleChange(change));
	}

	async init(): Promise<void> {
		try {
			await Promise.all([this.loadBots(), this.loadTasks(), this.loadIndex()]);
			await this.loadDays(this.dates.slice(-RECENT_DAYS));
		} finally {
			// Even after an error, screens leave their loading state.
			this.loaded = true;
			this.emit(new Set<DataKind>(['bots', 'chat', 'tasks']));
		}
	}

	destroy(): void {
		this.destroyed = true;
		this.unsubscribe();
		this.listeners.clear();
	}

	subscribe(listener: (kinds: Set<DataKind>) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(kinds: Set<DataKind>): void {
		if (this.destroyed) return;
		for (const listener of [...this.listeners]) {
			try {
				listener(kinds);
			} catch (error) {
				console.error('Squad OS: screen update failed', error);
			}
		}
	}

	// ---- loading -------------------------------------------------------

	private async loadBots(): Promise<void> {
		this.bots = await this.source.getBots();
		this.botByName = new Map(this.bots.map((b) => [b.name, b]));
		this.matcher = createNameMatcher(this.bots);
		this.pseudoBots.clear();
	}

	private async loadTasks(): Promise<void> {
		this.tasks = await this.source.getTasks();
	}

	private async loadIndex(): Promise<void> {
		this.dates = await this.source.listChatDates();
		const keep = new Set(this.dates);
		for (const date of [...this.days.keys()]) if (!keep.has(date)) this.days.delete(date);
		this.sortedMessages = null;
	}

	async loadDays(dates: string[]): Promise<void> {
		const todo = dates.filter((d) => !this.days.has(d));
		for (let i = 0; i < todo.length; i += 8) {
			const batch = todo.slice(i, i + 8);
			const results = await Promise.all(batch.map((d) => this.source.getMessages(d)));
			batch.forEach((d, j) => this.days.set(d, results[j] ?? []));
		}
		if (todo.length) this.sortedMessages = null;
	}

	get oldestLoaded(): string | null {
		let oldest: string | null = null;
		for (const d of this.days.keys()) if (oldest === null || d < oldest) oldest = d;
		return oldest;
	}

	hasOlder(): boolean {
		const oldest = this.oldestLoaded;
		return !!this.dates[0] && (oldest === null || this.dates[0] < oldest);
	}

	/** Loads up to `count` more days before the oldest loaded day. */
	async loadOlder(count = RECENT_DAYS): Promise<number> {
		const oldest = this.oldestLoaded;
		const older = this.dates.filter((d) => oldest === null || d < oldest).slice(-count);
		await this.loadDays(older);
		if (older.length) this.emit(new Set<DataKind>(['chat']));
		return older.length;
	}

	/** Loads every day from `date` to now (for jump-to-date). */
	async loadFrom(date: string): Promise<void> {
		await this.loadDays(this.dates.filter((d) => d >= date));
	}

	async loadAll(): Promise<void> {
		await this.loadDays(this.dates);
	}

	get allLoaded(): boolean {
		return this.dates.every((d) => this.days.has(d));
	}

	private async handleChange(change: DataChange): Promise<void> {
		if (this.destroyed) return;
		const { kinds } = change;
		try {
			if (kinds.has('bots')) await this.loadBots();
			if (kinds.has('tasks')) await this.loadTasks();
			if (kinds.has('chat')) {
				const before = new Set(this.dates);
				await this.loadIndex();
				const changed = new Set<string>();
				for (const path of change.paths) {
					const m = CHAT_FILE_RE.exec(path);
					if (m?.[1]) changed.add(m[1]);
				}
				const reload = [...changed].filter((d) => this.dates.includes(d) && (this.days.has(d) || !before.has(d)));
				for (const d of reload) this.days.delete(d);
				await this.loadDays(reload);
				this.sortedMessages = null;
			}
		} catch (error) {
			console.error('Squad OS: refresh failed', error);
		}
		this.emit(kinds);
	}

	// ---- people ----------------------------------------------------------

	/** The profile for a chat sender, or a stand-in for senders with no note. */
	botFor(sender: string): Bot {
		const name = this.matcher(sender);
		const known = name ? this.botByName.get(name) : undefined;
		if (known) return known;
		const key = normKey(sender) || sender;
		let pseudo = this.pseudoBots.get(key);
		if (!pseudo) {
			pseudo = {
				id: key,
				name: sender,
				role: '',
				color: hashColor(sender, FALLBACK_PALETTE),
				emoji: '',
				status: 'unknown',
				aliases: [],
				path: null,
				mtime: 0,
				example: false,
			};
			this.pseudoBots.set(key, pseudo);
		}
		return pseudo;
	}

	isMe(sender: string, me: string): boolean {
		return !!me.trim() && this.botFor(sender).id === this.botFor(me).id;
	}

	/** Profiles plus anyone who spoke in loaded chat without a profile. */
	allSenders(): Bot[] {
		const seen = new Map<string, Bot>(this.bots.map((b) => [b.id, b]));
		for (const m of this.messages()) {
			const bot = this.botFor(m.sender);
			if (!seen.has(bot.id)) seen.set(bot.id, bot);
		}
		return [...seen.values()];
	}

	// ---- messages and stats ------------------------------------------------

	/** Loaded messages, oldest first. */
	messages(): ChatMessage[] {
		if (this.sortedMessages) return this.sortedMessages;
		const out: ChatMessage[] = [];
		for (const date of [...this.days.keys()].sort()) {
			const day = [...(this.days.get(date) ?? [])].sort((a, b) => a.ts - b.ts || a.order - b.order);
			out.push(...day);
		}
		this.sortedMessages = out;
		return out;
	}

	messagesOn(date: string): ChatMessage[] {
		return this.messages().filter((m) => m.date === date);
	}

	latest(count: number): ChatMessage[] {
		const all = this.messages();
		return all.slice(Math.max(0, all.length - count));
	}

	isExampleDay(date: string): boolean {
		const first = this.days.get(date)?.[0];
		return !!first && !!this.source.isExample?.(first.path);
	}

	countsByBot(): Map<string, number> {
		const counts = new Map<string, number>();
		for (const m of this.messages()) {
			const id = this.botFor(m.sender).id;
			counts.set(id, (counts.get(id) ?? 0) + 1);
		}
		return counts;
	}

	lastActive(): Map<string, number> {
		const last = new Map<string, number>();
		for (const m of this.messages()) last.set(this.botFor(m.sender).id, m.ts);
		return last;
	}

	/** Messages per day for the last `days` days (oldest first). */
	activity(botId: string, days = 14, now = new Date()): number[] {
		const today = toYmd(now);
		const out: number[] = [];
		for (let i = days - 1; i >= 0; i--) {
			const date = addDays(today, -i);
			const list = this.days.get(date) ?? [];
			out.push(list.filter((m) => this.botFor(m.sender).id === botId).length);
		}
		return out;
	}

	openTasks(): Task[] {
		return this.tasks.filter((t) => t.status !== 'done');
	}

	// ---- notifications ------------------------------------------------------

	snapshot(now = Date.now()): Baseline {
		const seen: Record<string, number> = {};
		const cutoff = addDays(toYmd(new Date(now)), -60);
		for (const [date, list] of this.days) if (date >= cutoff) seen[date] = list.length;
		return { since: now, seen };
	}

	notifications(base: Baseline): Notifications {
		const empty: Notifications = { since: base.since, messages: [], tasks: [], bots: [], count: 0 };
		if (!base.since) return empty;
		const messages: ChatMessage[] = [];
		for (const [date, list] of this.days) {
			const prev = base.seen[date];
			if (prev === undefined) {
				const info = this.source.dayInfo?.(date);
				if (info && info.ctime > base.since) messages.push(...list);
			} else if (list.length > prev) {
				messages.push(...list.slice(prev));
			}
		}
		messages.sort((a, b) => b.ts - a.ts || b.order - a.order);
		const notSelf = (path: string, mtime: number) => {
			const at = this.selfWrites.get(path);
			return !(at && mtime - at < 5000 && mtime >= at - 1000);
		};
		const tasks = this.tasks.filter((t) => t.mtime > base.since && notSelf(t.path, t.mtime)).sort((a, b) => b.mtime - a.mtime);
		const bots = this.bots.filter((b) => b.mtime > base.since && !!b.path && notSelf(b.path, b.mtime));
		return { since: base.since, messages, tasks, bots, count: messages.length + tasks.length + bots.length };
	}

	// ---- writes ----------------------------------------------------------------

	get canWriteTasks(): boolean {
		return typeof this.source.setTaskStatus === 'function';
	}

	async moveTask(task: Task, status: TaskStatus): Promise<void> {
		if (!this.source.setTaskStatus) throw new Error('This data source is read-only');
		this.selfWrites.set(task.path, Date.now());
		const previous = task.status;
		task.status = status;
		this.emit(new Set<DataKind>(['tasks']));
		try {
			await this.source.setTaskStatus(task, status);
		} catch (error) {
			task.status = previous;
			this.emit(new Set<DataKind>(['tasks']));
			throw error;
		}
	}

	get canWriteBots(): boolean {
		return typeof this.source.setBotStatus === 'function';
	}

	async setBotStatus(bot: Bot, status: string): Promise<void> {
		if (!this.source.setBotStatus) throw new Error('This data source is read-only');
		if (bot.path) this.selfWrites.set(bot.path, Date.now());
		const previous = bot.status;
		bot.status = status;
		this.emit(new Set<DataKind>(['bots']));
		try {
			await this.source.setBotStatus(bot, status);
		} catch (error) {
			bot.status = previous;
			this.emit(new Set<DataKind>(['bots']));
			throw error;
		}
	}

	async createBot(name: string): Promise<string> {
		if (!this.source.createBot) throw new Error('This data source is read-only');
		const path = await this.source.createBot(name);
		this.selfWrites.set(path, Date.now());
		return path;
	}

	async addTask(title: string, owner: string, due: string | null): Promise<string> {
		if (!this.source.createTask) throw new Error('This data source is read-only');
		const path = await this.source.createTask(title, owner, due);
		this.selfWrites.set(path, Date.now());
		return path;
	}

	async appendMessages(messages: NewMessage[]): Promise<AppendResult> {
		if (!this.source.appendMessages) throw new Error('This data source is read-only');
		return this.source.appendMessages(messages);
	}
}
