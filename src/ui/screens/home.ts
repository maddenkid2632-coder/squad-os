// Home: live clock, widgets and the dock.

import { addDays, relativeTime, toYmd, ymdToDate } from '../../data/dates';
import { groupName } from '../../data/paths';
import type { ChatMessage } from '../../types';
import { appById, DOCK_APPS } from '../apps';
import { Screen, type OsContext } from '../context';
import { avatar, button, icon, skeleton, statusClass } from '../dom';
import { clockParts, countLabel, greeting, longDate } from '../format';
import { bars } from '../sparkline';
import { botColors } from '../themes';

export class HomeScreen extends Screen {
	readonly title = 'Home';
	private scroller: HTMLElement | null = null;
	private clockTime: HTMLElement | null = null;
	private clockPeriod: HTMLElement | null = null;
	private clockEl: HTMLElement | null = null;
	private dateEl: HTMLElement | null = null;
	private greetEl: HTMLElement | null = null;
	private bannerHidden = false;

	constructor(os: OsContext) {
		super(os, 'home');
	}

	scrollEl(): HTMLElement | null {
		return this.scroller;
	}

	render(): void {
		const keep = this.scroller?.scrollTop ?? 0;
		this.el.empty();
		const scroller = this.el.createDiv({ cls: 'sq-home-scroll' });
		this.scroller = scroller;
		this.renderHero(scroller);
		this.renderBanner(scroller);
		const grid = scroller.createDiv({ cls: 'sq-widgets' });
		this.renderLatest(grid);
		this.renderBots(grid);
		this.renderTasks(grid);
		this.renderToday(grid);
		this.renderDock(this.el);
		scroller.scrollTop = keep;
		this.tick(new Date());
	}

	tick(now: Date): void {
		if (!this.clockTime || !this.clockPeriod || !this.dateEl || !this.greetEl || !this.clockEl) return;
		const { time, period } = clockParts(now, this.os.locale);
		this.clockTime.setText(time);
		this.clockPeriod.setText(period);
		this.clockEl.setAttr('datetime', `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
		this.dateEl.setText(longDate(now, this.os.locale));
		const me = this.os.prefs.prefs.me.trim();
		this.greetEl.setText(me ? `${greeting(now.getHours())}, ${me}` : greeting(now.getHours()));
	}

	private renderHero(parent: HTMLElement): void {
		const hero = parent.createDiv({ cls: 'sq-hero' });
		const top = hero.createDiv({ cls: 'sq-hero-top' });
		this.greetEl = top.createEl('h2', { cls: 'sq-greeting', attr: { tabindex: '-1' } });
		const actions = top.createDiv({ cls: 'sq-hero-actions' });
		button(actions, { label: 'Paste chat', icon: 'clipboard-paste', cls: 'sq-icon-btn sq-glass-btn', onClick: () => this.os.openPaste() });
		button(actions, {
			label: 'Settings',
			icon: 'settings',
			cls: 'sq-icon-btn sq-glass-btn',
			quiet: true,
			onClick: (ev) => this.os.navigate('settings', {}, ev.currentTarget as HTMLElement),
		});
		this.clockEl = hero.createEl('time', { cls: 'sq-clock' });
		this.clockTime = this.clockEl.createSpan({ cls: 'sq-clock-time' });
		this.clockPeriod = this.clockEl.createSpan({ cls: 'sq-clock-period' });
		this.dateEl = hero.createDiv({ cls: 'sq-date' });
	}

	private hasExamples(): boolean {
		const { store } = this.os;
		return store.tasks.some((t) => t.example) || store.hasExampleChat();
	}

	private renderBanner(parent: HTMLElement): void {
		if (this.bannerHidden || !this.os.store.loaded || !this.hasExamples()) return;
		const b = parent.createDiv({ cls: 'sq-banner sq-glass', attr: { role: 'note' } });
		const head = b.createDiv({ cls: 'sq-banner-head' });
		icon(head, 'sparkles', 'sq-banner-icon');
		head.createDiv({ cls: 'sq-banner-title', text: 'You’re looking at example data' });
		button(head, {
			label: 'Hide this message',
			icon: 'x',
			cls: 'sq-icon-btn sq-banner-close',
			onClick: () => {
				this.bannerHidden = true;
				b.remove();
			},
		});
		b.createDiv({
			cls: 'sq-banner-text',
			text: 'Sample chat and tasks are labelled EXAMPLE DATA. Paste real chat to start; a pasted day replaces that day’s example.',
		});
		const row = b.createDiv({ cls: 'sq-banner-actions' });
		button(row, { label: 'Paste chat', text: 'Paste chat', icon: 'clipboard-paste', cls: 'sq-pill is-accent', onClick: () => this.os.openPaste() });
		button(row, { label: 'Remove example data', text: 'Remove examples', icon: 'trash-2', cls: 'sq-pill', onClick: () => this.os.removeExamples() });
	}

	private widget(parent: HTMLElement, cls: string, title: string, iconName: string, openLabel: string, open: (origin: HTMLElement) => void) {
		const w = parent.createEl('section', { cls: `sq-widget sq-glass ${cls}` });
		button(w, { label: openLabel, cls: 'sq-widget-hit', quiet: true, onClick: () => open(w) });
		const head = w.createDiv({ cls: 'sq-widget-head' });
		icon(head, iconName, 'sq-widget-icon');
		head.createEl('h3', { cls: 'sq-widget-title', text: title });
		const extra = head.createDiv({ cls: 'sq-widget-extra' });
		const body = w.createDiv({ cls: 'sq-widget-body' });
		return { w, head, extra, body };
	}

	private skeletonRows(body: HTMLElement, n: number): void {
		for (let i = 0; i < n; i++) {
			const row = body.createDiv({ cls: 'sq-skel-row' });
			skeleton(row, 'sq-skel-avatar');
			const lines = row.createDiv({ cls: 'sq-skel-lines' });
			skeleton(lines, 'sq-skel-line is-short');
			skeleton(lines, 'sq-skel-line');
		}
	}

	private renderLatest(grid: HTMLElement): void {
		const { store } = this.os;
		// Opens the group the newest message is in.
		const { extra, body } = this.widget(grid, 'is-wide sq-w-latest', 'Latest messages', 'messages-square', 'Open chat', (o) =>
			this.os.navigate('chat', { group: store.newestGroup() }, o),
		);
		button(extra, { label: 'Paste chat', icon: 'clipboard-paste', cls: 'sq-icon-btn is-small', onClick: () => this.os.openPaste() });
		if (!store.loaded) {
			this.skeletonRows(body, 3);
			return;
		}
		const latest = store.latest(3).reverse();
		if (!latest.length) {
			body.createDiv({ cls: 'sq-widget-empty', text: 'No messages yet. Paste a chunk of a group chat to get started.' });
			return;
		}
		if (latest.some((m) => store.isExampleMessage(m))) extra.prepend(createSpan({ cls: 'sq-chip is-example', text: 'Example' }));
		const now = Date.now();
		const showGroup = store.groups.length > 1;
		for (const m of latest) this.messageRow(body, m, now, showGroup);
	}

	private messageRow(parent: HTMLElement, m: ChatMessage, now: number, showGroup: boolean): void {
		const bot = this.os.store.botFor(m.sender);
		const colors = botColors(bot.color, this.os.palette);
		const row = parent.createDiv({ cls: 'sq-mini-msg' });
		avatar(row, bot, 'sm');
		const main = row.createDiv({ cls: 'sq-mini-main' });
		const top = main.createDiv({ cls: 'sq-mini-top' });
		top.createSpan({ cls: 'sq-mini-name', text: bot.name }).setCssProps({ '--sq-c-name': colors.name });
		if (showGroup) top.createSpan({ cls: 'sq-mini-group', text: `in ${this.os.store.group(m.group)?.name ?? groupName(m.group)}` });
		top.createSpan({ cls: 'sq-mini-time', text: relativeTime(m.ts, now) });
		main.createDiv({ cls: 'sq-mini-text', text: m.text.split('\n')[0] ?? '' });
	}

	private renderBots(grid: HTMLElement): void {
		const { store } = this.os;
		const { body } = this.widget(grid, 'sq-w-bots', 'Active bots', 'bot', 'Open bots', (o) => this.os.navigate('bots', {}, o));
		if (!store.loaded) {
			skeleton(body, 'sq-skel-big');
			skeleton(body, 'sq-skel-line');
			return;
		}
		const active = store.bots.filter((b) => ['is-online', 'is-busy'].includes(statusClass(b.status)));
		const big = body.createDiv({ cls: 'sq-big-stat' });
		big.createSpan({ cls: 'sq-big-num', text: String(active.length) });
		big.createSpan({ cls: 'sq-big-label', text: 'online' });
		const stack = body.createDiv({ cls: 'sq-avatar-stack', attr: { 'aria-hidden': 'true' } });
		for (const b of active.slice(0, 5)) avatar(stack, b, 'xs').addClass(statusClass(b.status));
		const busy = store.bots.filter((b) => statusClass(b.status) === 'is-busy').length;
		const idle = store.bots.filter((b) => statusClass(b.status) === 'is-idle').length;
		body.createDiv({ cls: 'sq-widget-sub', text: `${busy} busy · ${idle} idle · ${store.bots.length} total` });
	}

	private renderTasks(grid: HTMLElement): void {
		const { store } = this.os;
		const { body } = this.widget(grid, 'sq-w-tasks', 'Open tasks', 'square-kanban', 'Open tasks', (o) =>
			this.os.navigate('tasks', {}, o),
		);
		if (!store.loaded) {
			skeleton(body, 'sq-skel-big');
			skeleton(body, 'sq-skel-line');
			return;
		}
		const today = toYmd(new Date());
		const open = store.openTasks();
		const overdue = open.filter((t) => t.due !== null && t.due < today);
		const big = body.createDiv({ cls: 'sq-big-stat' });
		big.createSpan({ cls: 'sq-big-num', text: String(open.length) });
		big.createSpan({ cls: 'sq-big-label', text: 'open' });
		// A half-width card has no room for chips in its header.
		if (overdue.length || open.some((t) => t.example)) {
			const chips = body.createDiv({ cls: 'sq-widget-chips' });
			if (overdue.length) chips.createSpan({ cls: 'sq-chip is-danger', text: `${overdue.length} overdue` });
			if (open.some((t) => t.example)) chips.createSpan({ cls: 'sq-chip is-example', text: 'Example' });
		}
		const list = body.createEl('ul', { cls: 'sq-mini-tasks' });
		for (const t of open.slice(0, 2)) {
			const li = list.createEl('li', { cls: `sq-mini-task is-${t.status}` });
			li.createSpan({ cls: 'sq-dot', attr: { 'aria-hidden': 'true' } });
			li.createSpan({ text: t.title });
		}
	}

	private renderToday(grid: HTMLElement): void {
		const { store } = this.os;
		// Opens today in the group with the newest message today.
		const { body } = this.widget(grid, 'is-wide sq-w-today', 'Today', 'activity', 'Open today’s chat', (o) => {
			const date = toYmd(new Date());
			this.os.navigate('chat', { date, group: store.newestGroup(date) }, o);
		});
		if (!store.loaded) {
			skeleton(body, 'sq-skel-line');
			skeleton(body, 'sq-skel-bars');
			return;
		}
		const today = toYmd(new Date());
		const todays = store.messagesOn(today);
		const senders = new Set(todays.map((m) => store.botFor(m.sender).id));
		const done = store.tasks.filter((t) => t.status === 'done').length;
		const stats = body.createDiv({ cls: 'sq-stats' });
		const stat = (value: string, label: string) => {
			const s = stats.createDiv({ cls: 'sq-stat' });
			s.createDiv({ cls: 'sq-stat-num', text: value });
			s.createDiv({ cls: 'sq-stat-label', text: label });
		};
		stat(String(todays.length), todays.length === 1 ? 'message' : 'messages');
		stat(String(senders.size), senders.size === 1 ? 'bot spoke' : 'bots spoke');
		stat(String(done), done === 1 ? 'task done' : 'tasks done');

		const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
		const counts = days.map((d) => store.messagesOn(d).length);
		const labels = days.map((d) => ymdToDate(d).toLocaleDateString(this.os.locale, { weekday: 'narrow' }));
		bars(body, counts, labels, `Messages per day this week: ${counts.join(', ')}`);
		if (!todays.length) {
			const last = store.latest(1)[0];
			body.createDiv({ cls: 'sq-widget-sub', text: last ? `No messages yet today. Last one ${relativeTime(last.ts)}.` : 'No messages yet.' });
		} else {
			const top = [...senders].map((id) => ({ id, n: todays.filter((m) => store.botFor(m.sender).id === id).length })).sort((a, b) => b.n - a.n)[0];
			const name = top ? todays.find((m) => store.botFor(m.sender).id === top.id)?.sender : undefined;
			if (top && name) body.createDiv({ cls: 'sq-widget-sub', text: `Most active: ${store.botFor(name).name} (${countLabel(top.n, 'message')})` });
		}
	}

	private renderDock(parent: HTMLElement): void {
		const dock = parent.createEl('nav', { cls: 'sq-dock sq-glass', attr: { 'aria-label': 'Dock' } });
		const counts = this.os.newCounts();
		const badges: Record<string, number> = { chat: counts.messages, tasks: counts.tasks, bots: counts.bots };
		for (const id of DOCK_APPS) {
			const app = appById(id);
			if (app) this.dockButton(dock, app.name, app.icon, app.color, badges[id] ?? 0, (o) => app.open(this.os, o));
		}
		this.dockButton(dock, 'Apps', 'layout-grid', '#1e293b', 0, (o) => this.os.navigate('apps', {}, o));
	}

	private dockButton(dock: HTMLElement, name: string, iconName: string, color: string, badge: number, open: (o: HTMLElement) => void): void {
		const b = button(dock, { label: badge ? `${name}, ${badge} new` : name, cls: 'sq-dock-app', quiet: true });
		const tile = b.createSpan({ cls: 'sq-app-tile', attr: { 'aria-hidden': 'true' } });
		tile.setCssProps({ '--sq-c': color });
		icon(tile, iconName);
		if (badge) tile.createSpan({ cls: 'sq-badge', text: badge > 99 ? '99+' : String(badge) });
		b.createSpan({ cls: 'sq-app-label', text: name, attr: { 'aria-hidden': 'true' } });
		b.addEventListener('click', () => open(tile));
	}
}
