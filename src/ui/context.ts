// What every screen can ask of the Squad OS view, and the screen base class.

import type { App } from 'obsidian';
import type { SoundName } from '../audio/sound';
import type { SquadStore } from '../data/store';
import type { PrefsStore } from '../settings/prefs';
import type { DataKind, TaskStatus } from '../types';
import { button } from './dom';
import type { SheetOptions, ToastOptions } from './overlays';
import type { ThemePalette } from './themes';

export type ScreenId = 'home' | 'apps' | 'chat' | 'bots' | 'tasks' | 'settings';

export interface NavParams {
	/** Chat: show this group (its id). */
	group?: string;
	/** Chat: show only these bots (ids). */
	botIds?: string[];
	/** Chat: jump to this day ("YYYY-MM-DD"). */
	date?: string;
	/** Chat: jump to this message. */
	messageId?: string;
	/** Tasks: show this column. */
	column?: TaskStatus;
}

export interface NewCounts {
	messages: number;
	tasks: number;
	bots: number;
	total: number;
}

export type Feedback = 'tap' | 'select' | 'open' | 'close' | 'success' | 'error' | 'long';

export interface OsContext {
	readonly app: App;
	readonly store: SquadStore;
	readonly prefs: PrefsStore;
	readonly version: string;
	readonly reducedMotion: boolean;
	readonly deviceReducedMotion: boolean;
	readonly palette: ThemePalette;
	readonly hapticsSupported: boolean;
	readonly locale: string | undefined;
	play(name: SoundName): void;
	feedback(kind: Feedback): void;
	navigate(id: ScreenId, params?: NavParams, origin?: HTMLElement): void;
	back(): void;
	toast(text: string, opts?: ToastOptions): void;
	sheet(opts: SheetOptions): void;
	openNote(path: string, line?: number): void;
	openPaste(): void;
	/** Chooses the group the Chat app shows (and Paste chat starts with). */
	selectGroup(id: string): void;
	openNotifications(): void;
	lock(): void;
	/** Epoch ms that "new" is measured from (0 = first visit). */
	newSince(): number;
	newCounts(): NewCounts;
	removeExamples(): void;
	restoreExamples(): void;
}

export abstract class Screen {
	readonly el: HTMLElement;
	/** Data changed while the screen was hidden. */
	dirty = false;
	private cleanups: (() => void)[] = [];

	constructor(
		protected readonly os: OsContext,
		readonly id: ScreenId,
		public params: NavParams = {},
	) {
		this.el = createDiv({ cls: `sq-screen sq-screen-${id}` });
	}

	abstract readonly title: string;

	/** Builds the screen's content. */
	abstract render(): void;

	/** Data changed. The default rebuilds everything. */
	update(kinds: ReadonlySet<DataKind>): void {
		if (kinds.size) this.render();
	}

	setParams(params: NavParams): void {
		this.params = params;
		this.render();
	}

	onShow(): void {}

	onHide(): void {}

	/** Called once a minute with the current time. */
	tick(_now: Date): void {}

	/** Scroll container, if any: a pull-down only opens alerts from its top. */
	scrollEl(): HTMLElement | null {
		return null;
	}

	protected own(cleanup: () => void): void {
		this.cleanups.push(cleanup);
	}

	destroy(): void {
		for (const fn of this.cleanups.splice(0)) {
			try {
				fn();
			} catch (error) {
				console.error('Squad OS: cleanup failed', error);
			}
		}
		this.el.remove();
	}
}

export interface AppBar {
	el: HTMLElement;
	subtitle: HTMLElement;
	actions: HTMLElement;
}

/** Header with a back button, a title and room for actions. */
export function appBar(parent: HTMLElement, os: OsContext, title: string, subtitle = ''): AppBar {
	const el = parent.createDiv({ cls: 'sq-appbar' });
	button(el, { label: 'Back', icon: 'chevron-left', cls: 'sq-appbar-back sq-icon-btn', quiet: true, onClick: () => os.back() });
	const titles = el.createDiv({ cls: 'sq-appbar-titles' });
	titles.createEl('h2', { cls: 'sq-appbar-title', text: title, attr: { tabindex: '-1' } });
	const sub = titles.createDiv({ cls: 'sq-appbar-subtitle', text: subtitle });
	const actions = el.createDiv({ cls: 'sq-appbar-actions' });
	return { el, subtitle: sub, actions };
}
