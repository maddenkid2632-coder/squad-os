// View model shared by all screens: loads data from a DataSource, keeps it
// fresh on change events, and answers the questions the screens ask.

import { CHAT_DIR, CHAT_NAME, FALLBACK_PALETTE } from '../constants';
import type { AppendResult, Bot, ChatGroup, ChatMessage, DataChange, DataKind, DataSource, NewBot, NewMessage, Task, TaskStatus } from '../types';
import { hashColor } from '../ui/color';
import { addDays, toYmd } from './dates';
import { createNameMatcher, normKey } from './names';
import { dayKey, parseChatPath } from './paths';

/** Days of chat loaded up front for each group; older days load on demand. */
export const RECENT_DAYS = 30;

export interface Baseline {
	/** Epoch ms of the last time Squad OS was open (0 = never). */
	since: number;
	/** Message count per group day at that time, keyed by dayKey(). */
	seen: Record<string, number>;
}

export interface Notifications {
	since: number;
	messages: ChatMessage[];
	tasks: Task[];
	bots: Bot[];
	count: number;
}

/** One group's chat: every day it has, the days loaded so far, and a sorted copy. */
interface GroupChat {
	dates: string[];
	days: Map<string, ChatMessage[]>;
	sorted: ChatMessage[] | null;
}

const MAIN_GROUP: ChatGroup = { id: CHAT_DIR, name: CHAT_NAME, main: true };

const byTime = (a: ChatMessage, b: ChatMessage) => a.ts - b.ts || a.order - b.order;

/** Group names match loosely: "x-insider" is X Insider. */
const groupKey = (name: string) => normKey(name) || name.trim().toLowerCase();

export class SquadStore {
	bots: Bot[] = [];
	tasks: Task[] = [];
	/** Group chats, the main one (Bot Squad) first. */
	groups: ChatGroup[] = [MAIN_GROUP];
	loaded = false;

	private chats = new Map<string, GroupChat>();
	private selected = CHAT_DIR;
	private everything: ChatMessage[] | null = null;
	private matcher: (raw: string) => string | null = () => null;
	private botByName = new Map<string, Bot>();
	private pseudoBots = new Map<string, Bot>();
	private listeners = new Set<(kinds: Set<DataKind>) => void>();
	private unsubscribe: () => void;
	private selfWrites = new Map<string, number>();
	private destroyed = false;

	constructor(readonly source: DataSource) {
		this.unsubscribe = source.onChange((change) => void this.handleChange(change));
	}

	async init(): Promise<void> {
		try {
			await Promise.all([this.loadBots(), this.loadTasks(), this.loadIndex()]);
			for (const group of this.groups) await this.loadDays(group.id, this.datesOf(group.id).slice(-RECENT_DAYS));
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

	/** Reads the group list and each group's days. Returns the groups that are new. */
	private async loadIndex(): Promise<string[]> {
		const listed = await this.source.listGroups();
		const groups = listed.length ? listed : [MAIN_GROUP];
		const dates = await Promise.all(groups.map((g) => this.source.listChatDates(g.id)));
		const next = new Map<string, GroupChat>();
		const added: string[] = [];
		groups.forEach((group, i) => {
			const known = this.chats.get(group.id);
			const chat: GroupChat = known ?? { dates: [], days: new Map(), sorted: null };
			if (!known) added.push(group.id);
			chat.dates = dates[i] ?? [];
			const keep = new Set(chat.dates);
			for (const date of [...chat.days.keys()]) if (!keep.has(date)) chat.days.delete(date);
			chat.sorted = null;
			next.set(group.id, chat);
		});
		this.groups = groups;
		this.chats = next;
		this.everything = null;
		return added;
	}

	/** Loads the given days of one group, skipping days already loaded. */
	async loadDays(group: string, dates: string[]): Promise<void> {
		const chat = this.chats.get(group);
		if (!chat) return;
		const todo = dates.filter((d) => !chat.days.has(d));
		for (let i = 0; i < todo.length; i += 8) {
			const batch = todo.slice(i, i + 8);
			const results = await Promise.all(batch.map((d) => this.source.getMessages(group, d)));
			batch.forEach((d, j) => chat.days.set(d, results[j] ?? []));
		}
		if (todo.length) {
			chat.sorted = null;
			this.everything = null;
		}
	}

	/** Every day that has a chat note in a group, oldest first. */
	datesOf(group: string): string[] {
		return this.chats.get(group)?.dates ?? [];
	}

	private oldestLoaded(group: string): string | null {
		let oldest: string | null = null;
		for (const d of this.chats.get(group)?.days.keys() ?? []) if (oldest === null || d < oldest) oldest = d;
		return oldest;
	}

	hasOlder(group: string): boolean {
		const first = this.datesOf(group)[0];
		const oldest = this.oldestLoaded(group);
		return !!first && (oldest === null || first < oldest);
	}

	/** Loads up to `count` more days of a group before its oldest loaded day. */
	async loadOlder(group: string, count = RECENT_DAYS): Promise<number> {
		const oldest = this.oldestLoaded(group);
		const older = this.datesOf(group)
			.filter((d) => oldest === null || d < oldest)
			.slice(-count);
		await this.loadDays(group, older);
		if (older.length) this.emit(new Set<DataKind>(['chat']));
		return older.length;
	}

	/** Loads every day of a group from `date` to now (for jump-to-date). */
	async loadFrom(group: string, date: string): Promise<void> {
		await this.loadDays(group, this.datesOf(group).filter((d) => d >= date));
	}

	/** Loads every day of one group, or of every group. */
	async loadAll(group?: string): Promise<void> {
		for (const id of this.groupIds(group)) await this.loadDays(id, this.datesOf(id));
	}

	allLoaded(group?: string): boolean {
		return this.groupIds(group).every((id) => {
			const chat = this.chats.get(id);
			return !chat || chat.dates.every((d) => chat.days.has(d));
		});
	}

	private groupIds(group?: string): string[] {
		return group === undefined ? this.groups.map((g) => g.id) : [group];
	}

	private async handleChange(change: DataChange): Promise<void> {
		if (this.destroyed) return;
		const { kinds } = change;
		try {
			if (kinds.has('bots')) await this.loadBots();
			if (kinds.has('tasks')) await this.loadTasks();
			if (kinds.has('chat')) {
				const before = new Map([...this.chats].map(([id, chat]) => [id, new Set(chat.dates)]));
				const added = await this.loadIndex();
				const changed = new Map<string, Set<string>>();
				for (const path of change.paths) {
					const day = parseChatPath(path);
					if (!day) continue;
					const dates = changed.get(day.folder) ?? new Set<string>();
					dates.add(day.date);
					changed.set(day.folder, dates);
				}
				for (const [group, dates] of changed) {
					const chat = this.chats.get(group);
					const known = before.get(group);
					// Groups that just appeared load their recent days below.
					if (!chat || !known) continue;
					const reload = [...dates].filter((d) => chat.dates.includes(d) && (chat.days.has(d) || !known.has(d)));
					for (const d of reload) chat.days.delete(d);
					await this.loadDays(group, reload);
				}
				for (const group of added) await this.loadDays(group, this.datesOf(group).slice(-RECENT_DAYS));
				this.everything = null;
			}
		} catch (error) {
			console.error('Squad OS: refresh failed', error);
		}
		this.emit(kinds);
	}

	// ---- groups --------------------------------------------------------------

	group(id: string): ChatGroup | undefined {
		return this.groups.find((g) => g.id === id);
	}

	/** The group the Chat app shows: the chosen one while it exists, else Bot Squad. */
	get currentGroup(): string {
		if (this.group(this.selected)) return this.selected;
		return (this.groups.find((g) => g.main) ?? this.groups[0] ?? MAIN_GROUP).id;
	}

	selectGroup(id: string): void {
		if (id === this.selected) return;
		this.selected = id;
		this.emit(new Set<DataKind>(['chat']));
	}

	/**
	 * Whether a profile belongs to a group: one its note lists under `groups`,
	 * or Bot Squad when it lists none. Senders without a profile belong nowhere.
	 */
	isMember(bot: Bot, groupId: string): boolean {
		const group = this.group(groupId);
		if (!bot.path || !group) return false;
		if (!bot.groups.length) return group.main;
		const key = groupKey(group.name);
		return bot.groups.some((name) => groupKey(name) === key);
	}

	/**
	 * Who is in a group: profiles that belong to it or spoke there, then
	 * anyone without a profile who spoke there.
	 */
	groupSenders(group: string): Bot[] {
		const spoke = new Map<string, Bot>();
		for (const m of this.messages(group)) {
			const bot = this.botFor(m.sender);
			if (!spoke.has(bot.id)) spoke.set(bot.id, bot);
		}
		const profiles = this.bots.filter((b) => spoke.has(b.id) || this.isMember(b, group));
		return [...profiles, ...[...spoke.values()].filter((b) => !b.path)];
	}

	/**
	 * The groups a bot is listed in: where it spoke, the most recent first,
	 * then the other groups it belongs to.
	 */
	groupsOf(botId: string): string[] {
		const last = new Map<string, number>();
		for (const m of this.messages()) if (this.botFor(m.sender).id === botId) last.set(m.group, m.ts);
		const spoke = [...last.entries()].sort((a, b) => b[1] - a[1]).map(([group]) => group);
		const bot = this.bots.find((b) => b.id === botId);
		const member = bot ? this.groups.filter((g) => !last.has(g.id) && this.isMember(bot, g.id)).map((g) => g.id) : [];
		return [...spoke, ...member];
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
				groups: [],
				path: null,
				mtime: 0,
				example: false,
			};
			this.pseudoBots.set(key, pseudo);
		}
		return pseudo;
	}

	/** The profile with this name or alias, ignoring case, spaces and symbols. */
	profileNamed(name: string): Bot | undefined {
		const key = normKey(name);
		if (!key) return undefined;
		return this.bots.find((b) => normKey(b.name) === key || b.aliases.some((a) => normKey(a) === key));
	}

	isMe(sender: string, me: string): boolean {
		return !!me.trim() && this.botFor(sender).id === this.botFor(me).id;
	}

	/** Profiles plus anyone who spoke in any loaded chat without a profile. */
	allSenders(): Bot[] {
		const seen = new Map<string, Bot>(this.bots.map((b) => [b.id, b]));
		for (const m of this.messages()) {
			const bot = this.botFor(m.sender);
			if (!seen.has(bot.id)) seen.set(bot.id, bot);
		}
		return [...seen.values()];
	}

	// ---- messages and stats ------------------------------------------------

	/** Loaded messages of one group, or of every group together, oldest first. */
	messages(group?: string): ChatMessage[] {
		if (group !== undefined) {
			const chat = this.chats.get(group);
			if (!chat) return [];
			if (!chat.sorted) {
				const out: ChatMessage[] = [];
				for (const date of [...chat.days.keys()].sort()) out.push(...[...(chat.days.get(date) ?? [])].sort(byTime));
				chat.sorted = out;
			}
			return chat.sorted;
		}
		if (!this.everything) {
			const rank = new Map(this.groups.map((g, i) => [g.id, i]));
			const all = this.groups.flatMap((g) => this.messages(g.id));
			this.everything = all.sort((a, b) => a.ts - b.ts || (rank.get(a.group) ?? 0) - (rank.get(b.group) ?? 0) || a.order - b.order);
		}
		return this.everything;
	}

	messagesOn(date: string, group?: string): ChatMessage[] {
		return this.messages(group).filter((m) => m.date === date);
	}

	latest(count: number, group?: string): ChatMessage[] {
		const all = this.messages(group);
		return all.slice(Math.max(0, all.length - count));
	}

	/** The group of the newest loaded message, overall or on one day. */
	newestGroup(date?: string): string | undefined {
		const messages = date === undefined ? this.messages() : this.messagesOn(date);
		return messages[messages.length - 1]?.group;
	}

	isExampleDay(group: string, date: string): boolean {
		const first = this.chats.get(group)?.days.get(date)?.[0];
		return !!first && !!this.source.isExample?.(first.path);
	}

	isExampleMessage(m: ChatMessage): boolean {
		return !!this.source.isExample?.(m.path);
	}

	/** True when any loaded day of any group is example data. */
	hasExampleChat(): boolean {
		for (const [group, chat] of this.chats) {
			for (const date of chat.days.keys()) if (this.isExampleDay(group, date)) return true;
		}
		return false;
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

	/** A bot's messages per day in every group, for the last `days` days (oldest first). */
	activity(botId: string, days = 14, now = new Date()): number[] {
		const today = toYmd(now);
		const from = addDays(today, -(days - 1));
		const counts = new Map<string, number>();
		for (const m of this.messages()) {
			if (m.date < from || m.date > today || this.botFor(m.sender).id !== botId) continue;
			counts.set(m.date, (counts.get(m.date) ?? 0) + 1);
		}
		return Array.from({ length: days }, (_, i) => counts.get(addDays(from, i)) ?? 0);
	}

	openTasks(): Task[] {
		return this.tasks.filter((t) => t.status !== 'done');
	}

	// ---- notifications ------------------------------------------------------

	snapshot(now = Date.now()): Baseline {
		const seen: Record<string, number> = {};
		const cutoff = addDays(toYmd(new Date(now)), -60);
		for (const [group, chat] of this.chats) {
			for (const [date, list] of chat.days) if (date >= cutoff) seen[dayKey(group, date)] = list.length;
		}
		return { since: now, seen };
	}

	notifications(base: Baseline): Notifications {
		const empty: Notifications = { since: base.since, messages: [], tasks: [], bots: [], count: 0 };
		if (!base.since) return empty;
		const messages: ChatMessage[] = [];
		for (const [group, chat] of this.chats) {
			for (const [date, list] of chat.days) {
				const prev = base.seen[dayKey(group, date)];
				if (prev === undefined) {
					const info = this.source.dayInfo?.(group, date);
					if (info && info.ctime > base.since) messages.push(...list);
				} else if (list.length > prev) {
					messages.push(...list.slice(prev));
				}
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

	get canCreateBots(): boolean {
		return typeof this.source.createBot === 'function';
	}

	async createBot(name: string, details: NewBot = {}): Promise<string> {
		if (!this.source.createBot) throw new Error('This data source is read-only');
		const path = await this.source.createBot(name, details);
		this.selfWrites.set(path, Date.now());
		return path;
	}

	/**
	 * Makes a profile note for a chat sender. It lists the groups they spoke
	 * in, so they stay out of the others' member lists.
	 */
	createProfile(bot: Bot): Promise<string> {
		const spoke = new Set(this.groupsOf(bot.id));
		const groups = this.groups.length > 1 ? this.groups.filter((g) => spoke.has(g.id)).map((g) => g.name) : [];
		return this.createBot(bot.name, { groups });
	}

	get canEditGroups(): boolean {
		return typeof this.source.setBotGroups === 'function';
	}

	/**
	 * Makes a profile a member of these groups (ids). Names in its note of
	 * groups that aren't there now are kept, in case the folder comes back.
	 */
	async setBotGroups(bot: Bot, groupIds: string[]): Promise<void> {
		if (!this.source.setBotGroups) throw new Error('This data source is read-only');
		const chosen = this.groups.filter((g) => groupIds.includes(g.id)).map((g) => g.name);
		const known = new Set(this.groups.map((g) => groupKey(g.name)));
		const next = [...chosen, ...bot.groups.filter((name) => !known.has(groupKey(name)))];
		if (bot.path) this.selfWrites.set(bot.path, Date.now());
		const previous = bot.groups;
		bot.groups = next;
		this.emit(new Set<DataKind>(['bots']));
		try {
			await this.source.setBotGroups(bot, next);
		} catch (error) {
			bot.groups = previous;
			this.emit(new Set<DataKind>(['bots']));
			throw error;
		}
	}

	async addTask(title: string, owner: string, due: string | null): Promise<string> {
		if (!this.source.createTask) throw new Error('This data source is read-only');
		const path = await this.source.createTask(title, owner, due);
		this.selfWrites.set(path, Date.now());
		return path;
	}

	async appendMessages(group: string, messages: NewMessage[]): Promise<AppendResult> {
		if (!this.source.appendMessages) throw new Error('This data source is read-only');
		return this.source.appendMessages(group, messages);
	}
}
