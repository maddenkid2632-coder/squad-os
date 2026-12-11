// Chat: the group chat as bubbles, with day dividers, search, a bot filter,
// jump to date and a virtualised list so long histories stay smooth.

import { toYmd } from '../../data/dates';
import type { DataKind } from '../../types';
import { buildChatRows, type ChatRow } from '../chatRows';
import { appBar, Screen, type NavParams, type OsContext } from '../context';
import { avatar, button, emptyState, icon, isElement, richText, skeleton } from '../dom';
import { dayLabel, timeLabel } from '../format';
import { swallowReleaseClick } from '../gestures';
import { botColors, mineColors } from '../themes';
import { VirtualList } from '../virtualList';

export class ChatScreen extends Screen {
	readonly title = 'Chat';
	private list: VirtualList<ChatRow> | null = null;
	private rows: ChatRow[] = [];
	private query = '';
	private filter = new Set<string>();
	private searchOpen = false;
	private filterOpen = false;
	private loadingOlder = false;
	private messageCount = -1;
	private unseen = 0;
	private built = false;
	private subtitle: HTMLElement | null = null;
	private searchBar: HTMLElement | null = null;
	private searchInput: HTMLInputElement | null = null;
	private resultEl: HTMLElement | null = null;
	private filterBar: HTMLElement | null = null;
	private scroller: HTMLElement | null = null;
	private datePill: HTMLElement | null = null;
	private newPill: HTMLButtonElement | null = null;
	private emptyEl: HTMLElement | null = null;
	private searchBtn: HTMLButtonElement | null = null;
	private filterBtn: HTMLButtonElement | null = null;
	private timers = new Set<number>();
	private pillTimer = 0;
	private searchTimer = 0;
	private lastUserScroll = 0;

	constructor(os: OsContext, params: NavParams = {}) {
		super(os, 'chat', params);
		this.filter = new Set(params.botIds ?? []);
		this.filterOpen = this.filter.size > 0;
		this.own(() => {
			for (const t of this.timers) window.clearTimeout(t);
			window.clearTimeout(this.pillTimer);
			window.clearTimeout(this.searchTimer);
			this.list?.destroy();
			this.list = null;
		});
	}

	private later(fn: () => void, ms: number): number {
		const t = window.setTimeout(() => {
			this.timers.delete(t);
			fn();
		}, ms);
		this.timers.add(t);
		return t;
	}

	render(): void {
		if (!this.built) this.build();
		this.renderChips();
		this.refresh('bottom');
		void this.applyJump();
	}

	update(kinds: ReadonlySet<DataKind>): void {
		if (!this.built) return;
		if (kinds.has('chat') || kinds.has('bots') || kinds.has('settings')) {
			this.renderChips();
			this.refresh('follow');
		}
	}

	setParams(params: NavParams): void {
		this.params = params;
		if (params.botIds) {
			this.filter = new Set(params.botIds);
			this.filterOpen = this.filter.size > 0;
		}
		this.renderChips();
		this.refresh('bottom');
		void this.applyJump();
	}

	onShow(): void {
		if (this.dirty) {
			this.dirty = false;
			this.renderChips();
			this.refresh('follow');
		}
	}

	private build(): void {
		this.built = true;
		const bar = appBar(this.el, this.os, 'Bot Squad');
		this.subtitle = bar.subtitle;
		this.searchBtn = button(bar.actions, { label: 'Search messages', icon: 'search', cls: 'sq-icon-btn', pressed: false, onClick: () => this.toggleSearch() });
		this.filterBtn = button(bar.actions, { label: 'Filter by bot', icon: 'filter', cls: 'sq-icon-btn', pressed: this.filterOpen, onClick: () => this.toggleFilter() });
		button(bar.actions, { label: 'Jump to date', icon: 'calendar', cls: 'sq-icon-btn', onClick: () => this.openJump() });
		button(bar.actions, { label: 'Paste chat', icon: 'clipboard-paste', cls: 'sq-icon-btn', onClick: () => this.os.openPaste() });

		const search = this.el.createDiv({ cls: 'sq-chat-search sq-glass' });
		search.hidden = true;
		this.searchBar = search;
		icon(search, 'search', 'sq-chat-search-icon');
		const input = search.createEl('input', {
			cls: 'sq-input sq-chat-search-input',
			type: 'search',
			attr: { placeholder: 'Search messages', 'aria-label': 'Search messages', enterkeyhint: 'search', autocomplete: 'off' },
		});
		this.searchInput = input;
		input.addEventListener('input', () => {
			window.clearTimeout(this.searchTimer);
			this.searchTimer = window.setTimeout(() => void this.setQuery(input.value), 160);
		});
		input.addEventListener('keydown', (ev) => {
			if (ev.key === 'Escape') {
				ev.stopPropagation();
				this.toggleSearch(false);
			}
		});
		this.resultEl = search.createDiv({ cls: 'sq-chat-search-count', attr: { 'aria-live': 'polite' } });
		button(search, { label: 'Close search', icon: 'x', cls: 'sq-icon-btn is-small', onClick: () => this.toggleSearch(false) });

		const chips = this.el.createDiv({ cls: 'sq-chips', attr: { role: 'group', 'aria-label': 'Filter by bot', 'data-sq-hscroll': '' } });
		chips.hidden = !this.filterOpen;
		this.filterBar = chips;

		const wrap = this.el.createDiv({ cls: 'sq-chat-wrap' });
		const scroller = wrap.createDiv({ cls: 'sq-chat-scroll', attr: { role: 'log', 'aria-label': 'Messages', tabindex: '0' } });
		this.scroller = scroller;
		this.datePill = wrap.createDiv({ cls: 'sq-date-pill', attr: { 'aria-hidden': 'true' } });
		this.newPill = button(wrap, {
			label: 'Jump to the newest messages',
			text: 'New messages',
			icon: 'arrow-down',
			cls: 'sq-new-pill',
			onClick: () => {
				this.list?.scrollToBottom();
				this.setUnseen(0);
			},
		});
		this.newPill.hidden = true;
		this.emptyEl = wrap.createDiv({ cls: 'sq-chat-empty' });
		this.emptyEl.hidden = true;

		this.list = new VirtualList<ChatRow>({
			scroller,
			key: (r) => r.key,
			estimate: (r, width) => this.estimate(r, width),
			render: (r) => this.renderRow(r),
			onTopItem: (r) => this.showDate(r),
			onNearTop: () => this.loadOlder(),
			onScroll: () => {
				this.flashDatePill();
				if (this.unseen && this.list?.isNearBottom()) this.setUnseen(0);
			},
		});
		this.wireLongPress(scroller);
		// The floating date only shows while a person scrolls, not when the
		// list jumps on its own (opening the chat, new messages, search).
		const touched = () => (this.lastUserScroll = Date.now());
		for (const type of ['touchmove', 'wheel', 'pointerdown', 'keydown']) scroller.addEventListener(type, touched, { passive: true });
	}

	scrollEl(): HTMLElement | null {
		return this.scroller;
	}

	// ---- rows ---------------------------------------------------------------

	private estimate(row: ChatRow, width: number): number {
		if (row.kind === 'top') return 64;
		if (row.kind === 'day') return 48;
		const bubbleWidth = Math.min((width - 64) * 0.86, 560) - 24;
		const perLine = Math.max(12, Math.floor(bubbleWidth / 7.6));
		let lines = 0;
		for (const part of row.message.text.split('\n')) lines += Math.max(1, Math.ceil(part.length / perLine));
		const named = row.first && !row.mine;
		return 4 + (row.first ? 8 : 0) + 16 + (named ? 18 : 0) + lines * 21 + 16;
	}

	private renderRow(row: ChatRow): HTMLElement {
		const { store, locale } = this.os;
		if (row.kind === 'top') {
			const el = createDiv({ cls: 'sq-chat-top' });
			if (row.more) {
				el.createDiv({ cls: 'sq-spinner', attr: { 'aria-hidden': 'true' } });
				el.createSpan({ text: 'Loading earlier days…' });
			} else {
				icon(el, 'sparkles');
				const first = store.dates[0];
				el.createSpan({ text: first ? `Start of the chat · ${dayLabel(first, toYmd(new Date()), locale)}` : 'Start of the chat' });
			}
			return el;
		}
		if (row.kind === 'day') {
			const label = dayLabel(row.date, toYmd(new Date()), locale);
			const el = createDiv({ cls: 'sq-day', attr: { role: 'separator', 'aria-label': label } });
			const pill = el.createSpan({ cls: 'sq-day-pill', text: label });
			if (row.example) pill.createSpan({ cls: 'sq-chip is-example', text: 'Example data' });
			return el;
		}
		const m = row.message;
		const bot = store.botFor(m.sender);
		const cls = ['sq-msg', row.first ? 'is-first' : '', row.last ? 'is-last' : '', row.mine ? 'is-mine' : ''].filter(Boolean).join(' ');
		const el = createDiv({ cls, attr: { 'data-id': m.id } });
		if (row.mine) {
			const c = mineColors(this.os.prefs.prefs.accent, this.os.palette);
			el.setCssProps({ '--sq-bubble': c.bubble, '--sq-bubble-ink': c.ink });
		} else {
			const c = botColors(bot.color, this.os.palette);
			el.setCssProps({ '--sq-bubble': c.bubble, '--sq-c-name': c.name, '--sq-c': bot.color });
		}
		const side = el.createDiv({ cls: 'sq-msg-side' });
		if (row.first && !row.mine) avatar(side, bot, 'sm');
		const bubble = el.createDiv({ cls: 'sq-bubble', attr: { tabindex: '0' } });
		if (row.first && !row.mine) bubble.createDiv({ cls: 'sq-bubble-name', text: bot.name });
		else bubble.createSpan({ cls: 'sq-sr-only', text: `${row.mine ? 'You' : bot.name}: ` });
		richText(bubble.createDiv({ cls: 'sq-bubble-text' }), m.text, this.query);
		bubble.createDiv({ cls: 'sq-bubble-time', text: timeLabel(m.time, locale) });
		bubble.addEventListener('keydown', (ev) => {
			if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ContextMenu') {
				ev.preventDefault();
				this.openMessage(m.id);
			}
		});
		return el;
	}

	private refresh(mode: 'bottom' | 'keep' | 'follow'): void {
		const { store } = this.os;
		const list = this.list;
		if (!list || !this.emptyEl) return;
		if (!store.loaded) {
			this.emptyEl.hidden = false;
			this.emptyEl.empty();
			for (let i = 0; i < 6; i++) skeleton(this.emptyEl, i % 2 ? 'sq-skel-bubble is-right' : 'sq-skel-bubble');
			return;
		}
		const messages = store.messages();
		const me = this.os.prefs.prefs.me;
		this.rows = buildChatRows(messages, {
			idOf: (s) => store.botFor(s).id,
			isMine: (s) => store.isMe(s, me),
			isExampleDay: (d) => store.isExampleDay(d),
			hasOlder: store.hasOlder(),
			senders: this.filter,
			query: this.query,
		});
		const shown = this.rows.filter((r) => r.kind === 'msg').length;
		this.emptyEl.empty();
		this.emptyEl.hidden = shown > 0;
		if (!messages.length) {
			emptyState(this.emptyEl, 'messages-square', 'No messages yet', 'Copy messages from the group chat and paste them here. They are saved as notes in Squad OS/Chat.');
			button(this.emptyEl, { label: 'Paste chat', text: 'Paste chat', icon: 'clipboard-paste', cls: 'sq-pill is-accent', onClick: () => this.os.openPaste() });
		} else if (!shown) {
			emptyState(this.emptyEl, 'search', 'Nothing matches', this.query ? `No messages contain “${this.query.trim()}”.` : 'No messages from the selected bots.');
		}
		list.setItems(shown ? this.rows : [], mode);

		if (mode === 'follow' && this.messageCount >= 0 && messages.length > this.messageCount && !list.isNearBottom()) {
			this.setUnseen(this.unseen + messages.length - this.messageCount);
		}
		this.messageCount = messages.length;
		this.updateSubtitle(shown);
	}

	private updateSubtitle(shown: number): void {
		const { store } = this.os;
		const parts = [`${store.bots.length} members`];
		if (this.filter.size) {
			const names = store.allSenders().filter((b) => this.filter.has(b.id)).map((b) => b.name);
			parts.push(names.length > 2 ? `${names.length} bots selected` : names.join(', '));
		}
		this.subtitle?.setText(parts.join(' · '));
		if (this.resultEl) this.resultEl.setText(this.query.trim() ? (shown === 1 ? '1 result' : `${shown} results`) : '');
	}

	private setUnseen(n: number): void {
		this.unseen = n;
		if (!this.newPill) return;
		this.newPill.hidden = n === 0;
		const text = this.newPill.querySelector('.sq-btn-text');
		text?.setText(n === 1 ? '1 new message' : `${n} new messages`);
	}

	private showDate(row: ChatRow | undefined): void {
		if (!this.datePill || !row) return;
		const date = row.kind === 'msg' ? row.message.date : row.kind === 'day' ? row.date : null;
		this.datePill.setText(date ? dayLabel(date, toYmd(new Date()), this.os.locale) : '');
	}

	private flashDatePill(): void {
		const pill = this.datePill;
		if (!pill || !pill.getText() || Date.now() - this.lastUserScroll > 1500) return;
		pill.addClass('is-visible');
		window.clearTimeout(this.pillTimer);
		this.pillTimer = window.setTimeout(() => pill.removeClass('is-visible'), 1100);
	}

	private loadOlder(): void {
		const { store } = this.os;
		if (this.loadingOlder || !store.hasOlder()) return;
		this.loadingOlder = true;
		void store.loadOlder().finally(() => {
			this.loadingOlder = false;
		});
	}

	// ---- search, filter, jump ------------------------------------------------

	private toggleSearch(open = !this.searchOpen): void {
		this.searchOpen = open;
		if (this.searchBar) this.searchBar.hidden = !open;
		this.searchBtn?.setAttr('aria-pressed', String(open));
		if (open) {
			this.searchInput?.focus();
		} else {
			if (this.searchInput) this.searchInput.value = '';
			if (this.query) void this.setQuery('');
			this.searchBtn?.focus();
		}
	}

	private async setQuery(q: string): Promise<void> {
		if (q.trim() && !this.os.store.allLoaded) {
			this.resultEl?.setText('Searching all days…');
			await this.os.store.loadAll();
		}
		this.query = q;
		this.refresh('bottom');
	}

	private toggleFilter(open = !this.filterOpen): void {
		this.filterOpen = open;
		if (!open && this.filter.size) {
			this.filter.clear();
			this.refresh('bottom');
		}
		this.filterBtn?.setAttr('aria-pressed', String(open));
		this.renderChips();
	}

	private renderChips(): void {
		const bar = this.filterBar;
		if (!bar) return;
		bar.hidden = !this.filterOpen;
		if (!this.filterOpen) return;
		bar.empty();
		const all = button(bar, { label: 'Everyone', text: 'Everyone', cls: 'sq-chip-btn', pressed: this.filter.size === 0 });
		all.addEventListener('click', () => {
			this.filter.clear();
			this.renderChips();
			this.refresh('bottom');
		});
		for (const bot of this.os.store.allSenders()) {
			const on = this.filter.has(bot.id);
			const chip = button(bar, { label: bot.name, cls: 'sq-chip-btn', pressed: on });
			avatar(chip, bot, 'xs');
			chip.createSpan({ cls: 'sq-btn-text', text: bot.name, attr: { 'aria-hidden': 'true' } });
			chip.addEventListener('click', () => void this.toggleBot(bot.id));
		}
	}

	private async toggleBot(id: string): Promise<void> {
		if (this.filter.has(id)) this.filter.delete(id);
		else this.filter.add(id);
		this.renderChips();
		if (!this.os.store.allLoaded) await this.os.store.loadAll();
		this.refresh('bottom');
	}

	private openJump(): void {
		const { store, locale } = this.os;
		const today = toYmd(new Date());
		const first = store.dates[0];
		const last = store.dates[store.dates.length - 1];
		this.os.sheet({
			title: 'Jump to date',
			subtitle: first ? `Messages from ${dayLabel(first, today, locale)} to ${dayLabel(last ?? today, today, locale)}` : 'No messages yet',
			body: (el, close) => {
				const row = el.createDiv({ cls: 'sq-jump-row' });
				const input = row.createEl('input', { cls: 'sq-input', type: 'date', attr: { 'aria-label': 'Date' } });
				if (first) input.min = first;
				input.max = today;
				input.value = last ?? today;
				button(row, {
					label: 'Go to date',
					text: 'Go',
					cls: 'sq-pill is-accent',
					onClick: () => {
						close();
						if (input.value) void this.jumpTo(input.value);
					},
				});
				const quick = el.createDiv({ cls: 'sq-quick-dates' });
				const recent = store.dates.slice(-6).reverse();
				for (const d of recent) {
					button(quick, {
						label: dayLabel(d, today, locale),
						text: dayLabel(d, today, locale),
						cls: 'sq-pill',
						onClick: () => {
							close();
							void this.jumpTo(d);
						},
					});
				}
				if (first && !recent.includes(first)) {
					button(quick, {
						label: 'First day',
						text: 'First day',
						icon: 'history',
						cls: 'sq-pill',
						onClick: () => {
							close();
							void this.jumpTo(first);
						},
					});
				}
			},
		});
	}

	private async jumpTo(date: string): Promise<void> {
		await this.os.store.loadFrom(date);
		this.refresh('keep');
		const target = this.rows.find((r) => r.kind === 'day' && r.date >= date);
		if (target && this.list?.scrollToKey(target.key, 'start')) {
			this.flash(target.key);
			if (target.kind === 'day' && target.date !== date) this.os.toast('No messages that day, showing the next one', { icon: 'calendar' });
		} else {
			this.list?.scrollToBottom();
			this.os.toast('No messages on or after that day', { icon: 'calendar' });
		}
	}

	private async applyJump(): Promise<void> {
		const { messageId, date } = this.params;
		if (!messageId && !date) return;
		this.params = { ...this.params, messageId: undefined, date: undefined };
		if (messageId) {
			await this.os.store.loadFrom(date ?? '0000-00-00');
			this.refresh('keep');
			if (this.list?.scrollToKey(messageId, 'center')) {
				this.flash(messageId);
				return;
			}
		}
		if (date) await this.jumpTo(date);
	}

	private flash(key: string): void {
		this.later(() => {
			const el = this.list?.elementFor(key);
			if (!el) return;
			el.addClass('is-flash');
			this.later(() => el.removeClass('is-flash'), 1600);
		}, 60);
	}

	// ---- message actions ------------------------------------------------------

	private wireLongPress(scroller: HTMLElement): void {
		let timer = 0;
		let x = 0;
		let y = 0;
		let fired = false;
		// Only the finger (or mouse) that started the press counts.
		let pointer = -1;
		const clear = () => {
			window.clearTimeout(timer);
			timer = 0;
		};
		const bubbleOf = (t: EventTarget | null) => (isElement(t) ? t.closest('.sq-bubble') : null);
		scroller.addEventListener('pointerdown', (ev) => {
			const bubble = bubbleOf(ev.target);
			if (!bubble || (isElement(ev.target) && ev.target.closest('a'))) return;
			pointer = ev.pointerId;
			fired = false;
			x = ev.clientX;
			y = ev.clientY;
			clear();
			timer = window.setTimeout(() => {
				timer = 0;
				fired = true;
				swallowReleaseClick(pointer);
				const id = bubble.closest<HTMLElement>('.sq-msg')?.dataset.id;
				if (id) this.openMessage(id);
			}, 480);
		});
		scroller.addEventListener('pointermove', (ev) => {
			if (ev.pointerId === pointer && timer && Math.hypot(ev.clientX - x, ev.clientY - y) > 10) clear();
		});
		for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
			scroller.addEventListener(type, (ev) => {
				if (ev.pointerId === pointer) clear();
			});
		}
		scroller.addEventListener('scroll', clear, { passive: true });
		scroller.addEventListener(
			'click',
			(ev) => {
				if (!fired) return;
				fired = false;
				ev.preventDefault();
				ev.stopPropagation();
			},
			true,
		);
		scroller.addEventListener('contextmenu', (ev) => {
			const bubble = bubbleOf(ev.target);
			if (!bubble) return;
			ev.preventDefault();
			if (!fired) {
				const id = bubble.closest<HTMLElement>('.sq-msg')?.dataset.id;
				if (id) this.openMessage(id);
			}
		});
		this.own(clear);
	}

	private openMessage(id: string): void {
		const { store, locale } = this.os;
		const m = store.messages().find((x) => x.id === id);
		if (!m) return;
		const bot = store.botFor(m.sender);
		const only = this.filter.size === 1 && this.filter.has(bot.id);
		this.os.feedback('long');
		this.os.sheet({
			title: bot.name,
			subtitle: `${dayLabel(m.date, toYmd(new Date()), locale)} at ${timeLabel(m.time, locale)}`,
			body: (el) => {
				el.createDiv({ cls: 'sq-sheet-quote', text: m.text });
			},
			actions: [
				{ label: 'Copy text', icon: 'copy', onClick: () => void this.copy(m.text) },
				{ label: 'Open in note', icon: 'file-text', onClick: () => this.os.openNote(m.path, m.line) },
				{
					label: only ? 'Show everyone' : `Show only ${bot.name}`,
					icon: 'filter',
					onClick: () => {
						this.filter = only ? new Set() : new Set([bot.id]);
						this.filterOpen = !only;
						this.filterBtn?.setAttr('aria-pressed', String(this.filterOpen));
						this.renderChips();
						void this.os.store.loadAll().then(() => this.refresh('bottom'));
					},
				},
			],
		});
	}

	private async copy(text: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(text);
			this.os.toast('Copied', { icon: 'copy' });
		} catch {
			this.os.toast('Could not copy on this device', { error: true });
		}
	}
}
