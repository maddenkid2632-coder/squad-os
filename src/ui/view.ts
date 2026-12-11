// The Squad OS view: one full tab that hosts the lock screen, a stack of
// screens with spring transitions, sheets, toasts and the notification panel.

import { ItemView, MarkdownView, type WorkspaceLeaf } from 'obsidian';
import { ROOT_DIR, VIEW_TYPE } from '../constants';
import { relativeTime, toYmd } from '../data/dates';
import type { Baseline, Notifications } from '../data/store';
import type SquadOSPlugin from '../main';
import type { DataKind } from '../types';
import { AuroraBackground } from './background';
import { ensureContrast, inkOn, withAlpha } from './color';
import type { Feedback, NavParams, NewCounts, OsContext, Screen, ScreenId } from './context';
import { button, icon, isElement, isHTMLElement } from './dom';
import { clockParts, countLabel } from './format';
import { attachDrag, type DragState } from './gestures';
import { LockScreen, type LockHost } from './lock';
import { NotificationPanel } from './notifications';
import { SheetHost, Toasts, type OverlayHost } from './overlays';
import { animateSpring, SPRINGS } from './spring';
import { themePalette } from './themes';
import { BotsScreen } from './screens/bots';
import { ChatScreen } from './screens/chat';
import { HomeScreen } from './screens/home';
import { LauncherScreen } from './screens/launcher';
import { SettingsScreen } from './screens/settings';
import { TasksScreen } from './screens/tasks';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Enter = 'slide' | 'zoom';

const ALL_KINDS: ReadonlySet<DataKind> = new Set<DataKind>(['bots', 'chat', 'tasks', 'settings']);
const SETTINGS_KIND: ReadonlySet<DataKind> = new Set<DataKind>(['settings']);
/** Coming back after this long shows the lock screen and a fresh "new since". */
const RELOCK_AFTER_MS = 5 * 60_000;
/** No message ping right after you paste chat yourself. */
const PASTE_QUIET_MS = 4000;

interface Transition {
	/** Jumps to the end state and runs the completion. */
	finish: () => void;
	/** Stops without running the completion (view closing). */
	cancel: () => void;
}

export class SquadOSView extends ItemView {
	navigation = false;

	private root!: HTMLElement;
	private stage!: HTMLElement;
	private screensEl!: HTMLElement;
	private statusTime!: HTMLElement;
	private bellBtn!: HTMLButtonElement;
	private bellIcon!: HTMLElement;
	private bellBadge!: HTMLElement;
	private bellHasNew = false;
	private bg: AuroraBackground | null = null;
	private lockScreen: LockScreen | null = null;
	private panel: NotificationPanel | null = null;
	private sheets: SheetHost | null = null;
	private toasts: Toasts | null = null;

	private ctx: Mutable<OsContext> | null = null;
	private stack: Screen[] = [];
	private readonly enterKind = new WeakMap<Screen, Enter>();
	private transition: Transition | null = null;
	private cleanups: (() => void)[] = [];
	private clockTimer: number | null = null;
	private mql: MediaQueryList | null = null;

	private baseline: Baseline = { since: 0, seen: {} };
	private counts: NewCounts | null = null;
	private lastMessage: { id: string; ts: number } | null = null;
	private hiddenAt = 0;
	private today = toYmd(new Date());
	private reduced = false;
	private closed = false;

	/** What the lock screen and sheets need before the data has loaded. */
	private readonly env: Mutable<LockHost & OverlayHost> = {
		reducedMotion: false,
		locale: undefined,
		unlockGesture: () => this.unlockGesture(),
		onUnlock: () => this.afterUnlock(),
		summary: () => this.lockSummary(),
		feedback: (kind) => this.feedback(kind),
	};

	constructor(leaf: WorkspaceLeaf, private readonly plugin: SquadOSPlugin) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Squad OS';
	}

	getIcon(): string {
		return 'bot';
	}

	// ---- lifecycle -------------------------------------------------------------

	async onOpen(): Promise<void> {
		this.closed = false;
		this.build();
		this.applyPrefs();
		this.lockScreen?.show(true);
		this.scheduleClock();
		// On start-up Obsidian waits for this view to open before the layout is
		// ready, and the plugin is ready only after that. Waiting here would
		// stall both until Obsidian gives up, so finish booting in the background.
		void this.boot().catch((error) => console.error('Squad OS: the view could not start', error));
	}

	private async boot(): Promise<void> {
		await this.plugin.ready;
		if (this.closed) return;

		const store = this.plugin.getStore();
		const saved = this.plugin.loadBaseline();
		this.baseline = saved ?? { since: 0, seen: {} };
		const palette = themePalette(this.plugin.prefs.prefs.theme, this.plugin.prefs.prefs.accent);
		const ctx: Mutable<OsContext> = {
			app: this.app,
			store,
			prefs: this.plugin.prefs,
			version: this.plugin.manifest.version,
			reducedMotion: this.reduced,
			deviceReducedMotion: this.mql?.matches ?? false,
			palette,
			hapticsSupported: this.plugin.haptics.supported,
			locale: undefined,
			play: (name) => this.plugin.sound.play(name),
			feedback: (kind) => this.feedback(kind),
			navigate: (id, params, origin) => this.navigate(id, params, origin),
			back: () => this.back(),
			toast: (text, opts) => this.toasts?.show(text, opts),
			sheet: (opts) => this.sheets?.open(opts),
			openNote: (path, line) => this.openNote(path, line),
			openPaste: () => this.plugin.openPaste(),
			selectGroup: (id) => this.plugin.selectGroup(id),
			openNotifications: () => this.openNotifications(),
			lock: () => this.lockNow(true),
			newSince: () => this.baseline.since,
			newCounts: () => this.newCounts(),
			removeExamples: () => this.confirmRemoveExamples(),
			restoreExamples: () => void this.restoreExamples(),
		};
		this.ctx = ctx;
		this.applyPrefs();
		this.panel = new NotificationPanel(this.stage, ctx, () => this.markAllSeen());

		this.cleanups.push(
			this.plugin.prefs.onChange(() => {
				this.applyPrefs();
				this.updateScreens(SETTINGS_KIND);
			}),
		);
		this.cleanups.push(store.subscribe((kinds) => this.onData(kinds)));

		this.push(this.createScreen('home', {}));
		await this.plugin.storeReady();
		if (this.closed) return;
		// First visit: start counting "new" from now.
		if (!saved) {
			this.baseline = store.snapshot();
			this.plugin.saveBaseline(this.baseline);
		}
		this.counts = null;
		this.noteLatestMessage(false);
		this.refreshBadges();
		this.lockScreen?.refreshSummary();
	}

	async onClose(): Promise<void> {
		this.closed = true;
		this.saveBaseline();
		if (this.clockTimer !== null) window.clearTimeout(this.clockTimer);
		this.clockTimer = null;
		this.transition?.cancel();
		this.transition = null;
		for (const fn of this.cleanups.splice(0)) {
			try {
				fn();
			} catch (error) {
				console.error('Squad OS: cleanup failed', error);
			}
		}
		for (const s of this.stack.splice(0)) s.destroy();
		this.lockScreen?.destroy();
		this.panel?.destroy();
		this.sheets?.destroy();
		this.toasts?.destroy();
		this.bg?.destroy();
		this.lockScreen = null;
		this.panel = null;
		this.sheets = null;
		this.toasts = null;
		this.bg = null;
		this.ctx = null;
		this.contentEl.empty();
	}

	// ---- building ----------------------------------------------------------------

	private build(): void {
		const content = this.contentEl;
		content.empty();
		content.addClass('sq-host');
		const root = content.createDiv({ cls: 'squad-os' });
		this.root = root;

		const canvas = root.createEl('canvas', { cls: 'sq-bg', attr: { 'aria-hidden': 'true' } });
		this.bg = new AuroraBackground(canvas, root);

		// Obsidian mobile ignores its own sidebar swipes inside this element, so
		// Squad OS gestures win here. Thin strips at the edges keep them working.
		const stage = root.createDiv({ cls: 'sq-stage', attr: { 'data-ignore-swipe': 'true' } });
		this.stage = stage;

		const status = stage.createDiv({ cls: 'sq-statusbar' });
		this.statusTime = status.createEl('time', { cls: 'sq-status-time' });
		status.createDiv({ cls: 'sq-status-grab', attr: { 'aria-hidden': 'true' } });
		this.bellBtn = button(status, { label: 'Notifications', cls: 'sq-icon-btn sq-bell', quiet: true, onClick: () => this.openNotifications() });
		this.bellIcon = icon(this.bellBtn, 'bell', 'sq-bell-icon');
		this.bellBadge = this.bellBtn.createSpan({ cls: 'sq-badge', attr: { 'aria-hidden': 'true' } });
		this.bellBadge.hidden = true;
		this.attachPullDown(status, () => true);

		this.screensEl = stage.createDiv({ cls: 'sq-screens' });
		this.attachSwipeBack();
		this.attachPullDown(this.screensEl, () => {
			const top = this.top();
			return top?.id === 'home' && (top.scrollEl()?.scrollTop ?? 0) <= 0;
		});

		this.lockScreen = new LockScreen(stage, this.env);
		this.sheets = new SheetHost(stage.createDiv({ cls: 'sq-sheet-layer' }), this.env);
		this.toasts = new Toasts(stage.createDiv({ cls: 'sq-toasts' }));

		root.createDiv({ cls: 'sq-edge is-left', attr: { 'aria-hidden': 'true' } });
		root.createDiv({ cls: 'sq-edge is-right', attr: { 'aria-hidden': 'true' } });

		this.attachRootEvents(root);
		this.trackEdges(root);

		const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
		this.mql = mql;
		const onMotion = () => {
			this.applyPrefs();
			this.updateScreens(SETTINGS_KIND);
		};
		mql.addEventListener('change', onMotion);
		this.cleanups.push(() => mql.removeEventListener('change', onMotion));

		this.registerDomEvent(this.containerEl.doc, 'visibilitychange', () => this.onVisibility());
	}

	private attachRootEvents(root: HTMLElement): void {
		const unlockAudio = () => this.plugin.sound.unlock();
		root.addEventListener('touchend', unlockAudio, { passive: true });
		root.addEventListener('pointerup', unlockAudio);
		// iOS only shows :active styles when a touch listener exists.
		root.addEventListener('touchstart', () => undefined, { passive: true });
		root.addEventListener('click', (ev) => {
			const target = isElement(ev.target) ? ev.target.closest('button') : null;
			if (!target || target.disabled || target.dataset.sqQuiet) return;
			const role = target.getAttribute('role');
			const toggles = target.hasAttribute('aria-pressed') || role === 'switch' || role === 'radio' || role === 'tab';
			this.feedback(toggles ? 'select' : 'tap');
		});
		root.addEventListener('keydown', (ev) => {
			unlockAudio();
			if (this.sheets?.isOpen) {
				if (ev.key === 'Escape') {
					ev.preventDefault();
					this.sheets.close();
				} else {
					this.sheets.trapFocus(ev);
				}
				return;
			}
			if (this.panel?.isOpen) {
				if (ev.key === 'Escape') {
					ev.preventDefault();
					this.panel.close();
				}
				return;
			}
			if (ev.key === 'Escape' && !ev.defaultPrevented && !this.lockScreen?.isLocked && this.stack.length > 1) {
				ev.preventDefault();
				this.back();
			}
		});
	}

	/** Adds safe-area padding only on sides where the view touches the screen edge. */
	private trackEdges(root: HTMLElement): void {
		const update = () => {
			const r = root.getBoundingClientRect();
			const win = root.win;
			root.toggleClass('is-edge-top', r.top <= 1);
			root.toggleClass('is-edge-bottom', r.bottom >= win.innerHeight - 1);
			root.toggleClass('is-edge-left', r.left <= 1);
			root.toggleClass('is-edge-right', r.right >= win.innerWidth - 1);
		};
		if (typeof ResizeObserver !== 'undefined') {
			const ro = new ResizeObserver(update);
			ro.observe(root);
			this.cleanups.push(() => ro.disconnect());
		}
		this.registerDomEvent(root.win, 'resize', update);
		update();
	}

	// ---- preferences -------------------------------------------------------------

	private applyPrefs(): void {
		const p = this.plugin.prefs.prefs;
		const device = this.mql?.matches ?? false;
		const reduced = p.reduceMotion || device;
		const palette = themePalette(p.theme, p.accent);
		const root = this.root;
		root.dataset.theme = p.theme;
		root.toggleClass('is-light', palette.light);
		root.toggleClass('is-reduced-motion', reduced);
		root.setCssProps({
			'--sq-accent': p.accent,
			'--sq-accent-ink': inkOn(p.accent),
			'--sq-accent-text': ensureContrast(p.accent, palette.surface, 4.5),
			'--sq-accent-soft': withAlpha(p.accent, palette.light ? 0.16 : 0.22),
			'--sq-accent-glow': withAlpha(p.accent, 0.45),
		});
		this.bg?.setPalette(palette.aurora, palette.base);
		this.bg?.setReduced(reduced);
		this.reduced = reduced;
		this.env.reducedMotion = reduced;
		if (this.ctx) {
			this.ctx.reducedMotion = reduced;
			this.ctx.deviceReducedMotion = device;
			this.ctx.palette = palette;
		}
	}

	// ---- feedback ------------------------------------------------------------------

	private feedback(kind: Feedback): void {
		const { sound, haptics } = this.plugin;
		switch (kind) {
			case 'tap':
				sound.play('tap');
				haptics.tap();
				break;
			case 'select':
				sound.play('tap');
				haptics.select();
				break;
			case 'open':
				sound.play('open');
				haptics.tap();
				break;
			case 'close':
				sound.play('close');
				break;
			case 'success':
				sound.play('done');
				haptics.success();
				break;
			case 'error':
				sound.play('error');
				haptics.error();
				break;
			case 'long':
				sound.play('tap');
				haptics.longPress();
				break;
		}
	}

	// ---- data ------------------------------------------------------------------------

	private onData(kinds: Set<DataKind>): void {
		this.counts = null;
		this.updateScreens(kinds);
		if (kinds.has('chat')) this.noteLatestMessage(true);
		this.refreshBadges();
		if (this.panel?.isOpen) this.panel.render(this.notifications());
		if (this.lockScreen?.isLocked) this.lockScreen.refreshSummary();
	}

	/** Updates the visible screen now and the rest when they are shown again. */
	private updateScreens(kinds: ReadonlySet<DataKind>): void {
		const top = this.top();
		for (const s of this.stack) {
			if (s === top && !this.transition) this.safely(() => s.update(kinds));
			else s.dirty = true;
		}
	}

	/** Plays the message ping when a newer message arrives (not your own paste). */
	private noteLatestMessage(ping: boolean): void {
		const store = this.ctx?.store;
		if (!store?.loaded) return;
		const last = store.latest(1)[0];
		const next = { id: last?.id ?? '', ts: last?.ts ?? 0 };
		const prev = this.lastMessage;
		this.lastMessage = next;
		if (!ping || !prev || !next.id || next.id === prev.id || next.ts < prev.ts) return;
		const doc = this.containerEl.doc;
		if (doc.hidden || this.lockScreen?.isLocked || Date.now() - this.plugin.lastPasteAt < PASTE_QUIET_MS) return;
		this.plugin.sound.play('message');
	}

	private notifications(): Notifications {
		const store = this.ctx?.store;
		if (!store?.loaded) return { since: this.baseline.since, messages: [], tasks: [], bots: [], count: 0 };
		return store.notifications(this.baseline);
	}

	private newCounts(): NewCounts {
		if (!this.counts) {
			const n = this.notifications();
			this.counts = { messages: n.messages.length, tasks: n.tasks.length, bots: n.bots.length, total: n.count };
		}
		return this.counts;
	}

	private refreshBadges(): void {
		const { total } = this.newCounts();
		this.bellBadge.hidden = total === 0;
		this.bellBadge.setText(total > 99 ? '99+' : String(total));
		this.bellBtn.setAttr('aria-label', total ? `Notifications, ${total} new` : 'Notifications');
		const hasNew = total > 0;
		if (hasNew !== this.bellHasNew) {
			this.bellHasNew = hasNew;
			this.bellIcon.remove();
			this.bellIcon = icon(this.bellBtn, hasNew ? 'bell-dot' : 'bell', 'sq-bell-icon');
			this.bellBtn.prepend(this.bellIcon);
		}
	}

	private lockSummary(): string {
		const n = this.notifications();
		if (!n.count) return '';
		const parts: string[] = [];
		if (n.messages.length) parts.push(countLabel(n.messages.length, 'new message'));
		if (n.tasks.length) parts.push(countLabel(n.tasks.length, 'task update'));
		if (n.bots.length) parts.push(countLabel(n.bots.length, 'profile update'));
		return `${parts.join(' · ')} since ${relativeTime(n.since)}`;
	}

	private saveBaseline(): void {
		const store = this.ctx?.store;
		if (store?.loaded) this.plugin.saveBaseline(store.snapshot());
	}

	private markAllSeen(): void {
		const store = this.ctx?.store;
		if (!store?.loaded) return;
		this.baseline = store.snapshot();
		this.plugin.saveBaseline(this.baseline);
		this.counts = null;
		this.feedback('success');
		this.panel?.render(this.notifications());
		this.refreshBadges();
		const top = this.top();
		for (const s of this.stack) {
			if (s.id !== 'home' && s.id !== 'apps') continue;
			if (s === top) this.safely(() => s.render());
			else s.dirty = true;
		}
	}

	private openNotifications(): void {
		if (!this.panel || this.isBlocked()) return;
		this.panel.render(this.notifications());
		this.panel.open();
	}

	// ---- lock ------------------------------------------------------------------------

	private unlockGesture(): void {
		const { sound, haptics } = this.plugin;
		sound.unlock();
		if (this.plugin.bootChimed) {
			sound.play('unlock');
		} else {
			this.plugin.bootChimed = true;
			sound.play('boot');
		}
		haptics.tap();
	}

	private afterUnlock(): void {
		const top = this.top();
		if (top) this.focusTitle(top);
	}

	private lockNow(withSound: boolean): void {
		const lock = this.lockScreen;
		if (!lock || lock.isLocked) return;
		this.sheets?.close();
		this.panel?.close();
		if (withSound) this.feedback('close');
		lock.show(false);
	}

	private onVisibility(): void {
		if (this.containerEl.doc.hidden) {
			this.hiddenAt = Date.now();
			this.saveBaseline();
			this.plugin.sound.suspend();
			return;
		}
		const away = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
		this.hiddenAt = 0;
		this.scheduleClock();
		if (away > RELOCK_AFTER_MS && this.ctx) {
			this.baseline = this.plugin.loadBaseline() ?? this.baseline;
			this.counts = null;
			this.refreshBadges();
			this.lockNow(false);
		}
	}

	// ---- clock -----------------------------------------------------------------------

	private scheduleClock(): void {
		if (this.clockTimer !== null) window.clearTimeout(this.clockTimer);
		this.tick();
		const now = new Date();
		const wait = 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50;
		this.clockTimer = window.setTimeout(() => {
			this.clockTimer = null;
			if (!this.closed) this.scheduleClock();
		}, wait);
	}

	private tick(): void {
		const now = new Date();
		const { time, period } = clockParts(now, this.env.locale);
		this.statusTime.setText(period ? `${time} ${period}` : time);
		this.statusTime.setAttr('datetime', now.toISOString());
		this.lockScreen?.tick(now);
		const today = toYmd(now);
		if (today !== this.today) {
			this.today = today;
			this.counts = null;
			this.updateScreens(ALL_KINDS);
		}
		this.top()?.tick(now);
	}

	// ---- navigation ------------------------------------------------------------------

	private top(): Screen | undefined {
		return this.stack[this.stack.length - 1];
	}

	private isBlocked(): boolean {
		return !!(this.lockScreen?.isLocked || this.panel?.isOpen || this.sheets?.isOpen);
	}

	private createScreen(id: ScreenId, params: NavParams): Screen {
		const ctx = this.ctx;
		if (!ctx) throw new Error('Squad OS is not ready');
		switch (id) {
			case 'home':
				return new HomeScreen(ctx);
			case 'apps':
				return new LauncherScreen(ctx);
			case 'chat':
				return new ChatScreen(ctx, params);
			case 'bots':
				return new BotsScreen(ctx);
			case 'tasks':
				return new TasksScreen(ctx, params);
			case 'settings':
				return new SettingsScreen(ctx);
		}
	}

	navigate(id: ScreenId, params: NavParams = {}, origin?: HTMLElement): void {
		if (!this.ctx) return;
		this.transition?.finish();
		if (this.sheets?.isOpen) this.sheets.close();
		if (this.panel?.isOpen) this.panel.close();
		const hasParams = Object.keys(params).length > 0;
		const top = this.top();
		if (top?.id === id) {
			if (hasParams) this.safely(() => top.setParams(params));
			return;
		}
		const index = this.stack.findIndex((s) => s.id === id);
		if (index >= 0) {
			this.popTo(index, hasParams ? params : undefined);
			return;
		}
		this.feedback('open');
		this.push(this.createScreen(id, params), origin);
	}

	back(): void {
		if (this.stack.length < 2 || this.isBlocked()) return;
		this.transition?.finish();
		this.popTo(this.stack.length - 2);
	}

	private push(screen: Screen, origin?: HTMLElement): void {
		const from = this.top();
		this.stack.push(screen);
		this.screensEl.appendChild(screen.el);
		const enter: Enter = origin?.isConnected && from ? 'zoom' : 'slide';
		this.enterKind.set(screen, enter);
		if (enter === 'zoom' && origin) {
			const o = origin.getBoundingClientRect();
			const c = this.screensEl.getBoundingClientRect();
			screen.el.setCssProps({
				'--sq-ox': `${Math.round(o.left + o.width / 2 - c.left)}px`,
				'--sq-oy': `${Math.round(o.top + o.height / 2 - c.top)}px`,
			});
		}
		this.safely(() => screen.render());
		this.root.dataset.screen = screen.id;
		if (!from) {
			screen.onShow();
			return;
		}
		this.animate(from, screen, enter, 0, 1, 0, () => {
			from.el.hidden = true;
			from.onHide();
			screen.onShow();
			this.focusTitle(screen);
		});
	}

	/** Pops back to stack[index]. */
	private popTo(index: number, params?: NavParams, velocity = 0, fromP = 1, enter?: Enter): void {
		const top = this.top();
		const target = this.stack[index];
		if (!top || !target || top === target) return;
		for (const s of this.stack.splice(index + 1, this.stack.length - index - 2)) s.destroy();
		this.prepareShow(target);
		if (params) this.safely(() => target.setParams(params));
		this.feedback('close');
		this.root.dataset.screen = target.id;
		this.animate(target, top, enter ?? this.enterKind.get(top) ?? 'slide', fromP, 0, velocity, () => {
			if (this.top() === top) this.stack.pop();
			top.destroy();
			target.onShow();
			this.focusTitle(target);
		});
	}

	/** Brings a screen that sat under another one up to date before it shows. */
	private prepareShow(s: Screen): void {
		if (s.dirty) {
			s.dirty = false;
			this.safely(() => s.update(ALL_KINDS));
		}
		s.el.hidden = false;
	}

	/**
	 * Animates `top` in (to = 1) or out (to = 0) over `under`. One spring
	 * value drives both screens through the --sq-p CSS variable.
	 */
	private animate(under: Screen, top: Screen, enter: Enter, from: number, to: number, velocity: number, done: () => void): void {
		this.transition?.finish();
		const underCls = enter === 'zoom' ? 'is-under-zoom' : 'is-under';
		const topCls = enter === 'zoom' ? 'is-zoom' : 'is-slide';
		under.el.hidden = false;
		top.el.hidden = false;
		under.el.addClass(underCls);
		top.el.addClass(topCls);
		this.root.addClass('is-transitioning');
		const set = (p: number) => {
			const v = p.toFixed(4);
			under.el.setCssProps({ '--sq-p': v });
			top.el.setCssProps({ '--sq-p': v });
		};
		set(from);
		let cancelSpring: (() => void) | null = null;
		let over = false;
		const cleanup = () => {
			over = true;
			cancelSpring?.();
			under.el.removeClass(underCls);
			top.el.removeClass(topCls);
			under.el.setCssProps({ '--sq-p': '' });
			top.el.setCssProps({ '--sq-p': '' });
			this.root.removeClass('is-transitioning');
			if (this.transition === transition) this.transition = null;
		};
		const transition: Transition = {
			finish: () => {
				if (over) return;
				cleanup();
				this.safely(done);
			},
			cancel: () => {
				if (!over) cleanup();
			},
		};
		this.transition = transition;
		cancelSpring = animateSpring(from, to, set, { ...SPRINGS.snappy, velocity, instant: this.reduced, onDone: transition.finish });
		if (over) cancelSpring = null;
	}

	private canSwipeBack(s: DragState): boolean {
		if (s.dx <= 0 || this.stack.length < 2 || this.transition || this.isBlocked()) return false;
		const t = s.target;
		if (isElement(t)) {
			if (t.closest('[data-sq-no-swipe], input[type="range"], textarea')) return false;
			const scroller = t.closest('[data-sq-hscroll]');
			if (isHTMLElement(scroller) && scroller.scrollLeft > 2) return false;
		}
		return true;
	}

	/** Swipe right to go back, following the finger. */
	private attachSwipeBack(): void {
		let under: Screen | null = null;
		let top: Screen | null = null;
		let progress = 1;
		const width = () => Math.max(1, this.screensEl.clientWidth);
		const set = (p: number) => {
			progress = p;
			const v = p.toFixed(4);
			under?.el.setCssProps({ '--sq-p': v });
			top?.el.setCssProps({ '--sq-p': v });
		};
		const release = (complete: boolean, vx: number) => {
			const u = under;
			const t = top;
			under = null;
			top = null;
			this.root.removeClass('is-dragging');
			if (!u || !t) return;
			const velocity = (-vx * 1000) / width();
			if (complete) {
				this.popTo(this.stack.indexOf(u), undefined, velocity, progress, 'slide');
			} else {
				this.animate(u, t, 'slide', progress, 1, velocity, () => {
					u.el.hidden = true;
				});
			}
		};
		this.cleanups.push(
			attachDrag(this.screensEl, {
				axis: 'x',
				threshold: 12,
				accept: (s) => this.canSwipeBack(s),
				onStart: () => {
					top = this.top() ?? null;
					under = this.stack[this.stack.length - 2] ?? null;
					if (!top || !under) return;
					this.prepareShow(under);
					under.el.addClass('is-under');
					top.el.addClass('is-slide');
					this.root.addClass('is-transitioning', 'is-dragging');
					set(1);
				},
				onMove: (s) => set(Math.max(0, Math.min(1, 1 - s.dx / width()))),
				onEnd: (s) => release(s.dx > width() * 0.33 || s.vx > 0.45, s.vx),
				onCancel: (s) => release(false, s.vx),
			}),
		);
	}

	/** Pull down to open the notification panel. */
	private attachPullDown(el: HTMLElement, allowed: () => boolean): void {
		const distance = () => Math.max(1, this.stage.clientHeight * 0.85);
		this.cleanups.push(
			attachDrag(el, {
				axis: 'y',
				accept: (s) => s.dy > 0 && !!this.panel && !this.transition && !this.isBlocked() && allowed(),
				onStart: () => {
					this.panel?.render(this.notifications());
					this.panel?.beginDrag();
				},
				onMove: (s) => this.panel?.drag(s.dy / distance()),
				onEnd: (s) => this.panel?.endDrag(s.dy > 80 || s.vy > 0.35, (s.vy * 1000) / distance()),
				onCancel: () => this.panel?.endDrag(false, 0),
			}),
		);
	}

	private focusTitle(s: Screen): void {
		if (this.lockScreen?.isLocked) return;
		const title = s.el.querySelector<HTMLElement>('.sq-appbar-title, .sq-greeting');
		title?.focus({ preventScroll: true });
	}

	// ---- actions -------------------------------------------------------------------

	private openNote(path: string, line?: number): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) {
			this.feedback('error');
			this.toasts?.show('That note no longer exists', { error: true });
			return;
		}
		// Reuse a tab already showing a Squad OS note, so taps don't pile up tabs on a phone.
		const reuse = this.app.workspace.getLeavesOfType('markdown').find((l) => {
			const open = l.view instanceof MarkdownView ? l.view.file : null;
			return open?.path.startsWith(`${ROOT_DIR}/`) ?? false;
		});
		const leaf = reuse ?? this.app.workspace.getLeaf('tab');
		void leaf.openFile(file, line === undefined ? { active: true } : { active: true, eState: { line } });
	}

	private confirmRemoveExamples(): void {
		const files = this.plugin.exampleFiles();
		if (!files.length) {
			this.toasts?.show('No example notes left', { icon: 'info' });
			return;
		}
		this.sheets?.open({
			title: 'Remove example data?',
			subtitle: `Moves ${countLabel(files.length, 'example note')} to the trash. Bot profiles and your own notes stay.`,
			actions: [{ label: 'Move to trash', icon: 'trash-2', danger: true, onClick: () => void this.removeExamples() }],
		});
	}

	private async removeExamples(): Promise<void> {
		try {
			const removed = await this.plugin.removeExamples();
			this.feedback('success');
			this.toasts?.show(`Moved ${countLabel(removed, 'note')} to the trash`, { icon: 'trash-2' });
		} catch (error) {
			console.error('Squad OS: could not remove example data', error);
			this.feedback('error');
			this.toasts?.show('Couldn’t remove the example notes', { error: true });
		}
	}

	private async restoreExamples(): Promise<void> {
		try {
			const created = await this.plugin.restoreExamples();
			this.feedback('success');
			this.toasts?.show(created ? `Added ${countLabel(created, 'starter note')}` : 'Nothing to add: every starter note is there', { icon: 'rotate-ccw' });
		} catch (error) {
			console.error('Squad OS: could not restore example data', error);
			this.feedback('error');
			this.toasts?.show('Couldn’t add the starter notes', { error: true });
		}
	}

	private safely(fn: () => void): void {
		try {
			fn();
		} catch (error) {
			console.error('Squad OS: screen error', error);
			this.toasts?.show('Something went wrong on this screen', { error: true });
		}
	}
}
