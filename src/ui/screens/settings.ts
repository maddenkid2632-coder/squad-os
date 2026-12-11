// In-app settings. Values are saved to Squad OS/Settings.md.

import { ACCENTS, SETTINGS_PATH, THEMES } from '../../constants';
import type { SquadPrefs } from '../../settings/prefs';
import type { DataKind } from '../../types';
import { appBar, Screen, type OsContext } from '../context';
import { button, icon } from '../dom';

const ACCENT_NAMES = ['Violet', 'Indigo', 'Sky', 'Emerald', 'Amber', 'Rose', 'Pink', 'Lime'];

let ids = 0;

export class SettingsScreen extends Screen {
	readonly title = 'Settings';
	private scroller: HTMLElement | null = null;
	private editing = false;

	constructor(os: OsContext) {
		super(os, 'settings');
	}

	scrollEl(): HTMLElement | null {
		return this.scroller;
	}

	update(kinds: ReadonlySet<DataKind>): void {
		if (this.editing) return;
		if (kinds.has('settings') || kinds.has('bots')) this.render();
	}

	private set(patch: Partial<SquadPrefs>): void {
		this.editing = true;
		try {
			this.os.prefs.update(patch);
		} finally {
			this.editing = false;
		}
	}

	render(): void {
		const keep = this.scroller?.scrollTop ?? 0;
		this.el.empty();
		appBar(this.el, this.os, 'Settings', 'Saved in Squad OS/Settings.md');
		const scroller = this.el.createDiv({ cls: 'sq-scroll sq-settings' });
		this.scroller = scroller;
		const p = this.os.prefs.prefs;
		const group = (title: string) => {
			const g = scroller.createEl('section', { cls: 'sq-set-group' });
			g.createEl('h3', { cls: 'sq-set-title', text: title });
			return g.createDiv({ cls: 'sq-set-card sq-glass' });
		};

		const look = group('Appearance');
		this.radioRow(
			look,
			'Theme',
			THEMES.map((t) => ({ value: t.id, label: t.name, swatch: `sq-theme-swatch is-${t.id}` })),
			p.theme,
			(v) => {
				const theme = THEMES.find((t) => t.id === v);
				if (theme) this.set({ theme: theme.id });
			},
		);
		const accentRow = this.radioRow(
			look,
			'Accent colour',
			ACCENTS.map((c, i) => ({ value: c, label: ACCENT_NAMES[i] ?? c, color: c })),
			p.accent,
			(v) => this.set({ accent: v }),
			true,
		);
		const custom = accentRow.createEl('label', { cls: 'sq-color-custom' });
		custom.createSpan({ cls: 'sq-sr-only', text: 'Custom accent colour' });
		const picker = custom.createEl('input', { type: 'color', cls: 'sq-color-input' });
		picker.value = p.accent;
		icon(custom, 'palette');
		picker.addEventListener('change', () => this.set({ accent: picker.value }));

		const sound = group('Sound');
		this.switchRow(sound, 'Sound effects', 'Soft synthesised sounds. On an iPhone the silent switch may mute them.', p.sound, (v) => {
			this.set({ sound: v });
			if (v) this.os.play('tap');
			this.render();
		});
		this.sliderRow(sound, 'Volume', p.volume, !p.sound, (v) => {
			this.set({ volume: v });
			this.os.play('tap');
		});
		this.buttonRow(sound, 'Test sound', 'Plays the start-up chime.', 'volume-2', () => this.os.play('boot'), !p.sound);

		const motion = group('Motion and touch');
		const device = this.os.deviceReducedMotion;
		this.switchRow(
			motion,
			'Reduce motion',
			device ? 'Your device asks for less motion, so animations stay off.' : 'Turns off animations and the moving background.',
			p.reduceMotion || device,
			(v) => this.set({ reduceMotion: v }),
			device,
		);
		const haptics = this.os.hapticsSupported;
		this.switchRow(
			motion,
			'Haptics',
			haptics ? 'A short vibration on taps.' : 'This device doesn’t let apps vibrate (iPhones don’t), so this has no effect here.',
			p.haptics,
			(v) => this.set({ haptics: v }),
			!haptics,
		);

		const chat = group('Chat');
		const names = [...new Set(this.os.store.allSenders().map((b) => b.name))];
		if (p.me && !names.includes(p.me)) names.push(p.me);
		this.selectRow(chat, 'Your name in the chat', 'Your messages show on the right.', [['', 'Not set'], ...names.map((n): [string, string] => [n, n])], p.me, (v) =>
			this.set({ me: v }),
		);

		const startup = group('Start-up');
		this.switchRow(startup, 'Open on start-up', 'Opens Squad OS when Obsidian starts.', p.openOnStartup, (v) => this.set({ openOnStartup: v }));

		const data = group('Data');
		this.buttonRow(data, 'Paste chat', 'Add messages copied from the group chat.', 'clipboard-paste', () => this.os.openPaste());
		this.buttonRow(data, 'Open Settings.md', 'These settings live in this note.', 'file-text', () => this.os.openNote(SETTINGS_PATH));
		this.buttonRow(data, 'Remove example data', 'Moves the example chat and task notes to the trash.', 'trash-2', () => this.os.removeExamples());
		this.buttonRow(data, 'Restore example data', 'Adds any missing starter notes. Never overwrites a note.', 'rotate-ccw', () => this.os.restoreExamples());

		const about = group('About');
		const info = about.createDiv({ cls: 'sq-set-row is-text' });
		info.createDiv({ cls: 'sq-set-label', text: `Squad OS ${this.os.version}` });
		info.createDiv({
			cls: 'sq-set-desc',
			text: 'Everything is stored as notes in the Squad OS folder of this vault. Nothing is sent anywhere.',
		});
		scroller.scrollTop = keep;
	}

	private rowText(row: HTMLElement, label: string, desc: string): { labelId: string; descId: string } {
		const text = row.createDiv({ cls: 'sq-set-text' });
		const labelId = `sq-set-${++ids}`;
		const descId = `sq-set-${++ids}`;
		text.createDiv({ cls: 'sq-set-label', text: label, attr: { id: labelId } });
		if (desc) text.createDiv({ cls: 'sq-set-desc', text: desc, attr: { id: descId } });
		return { labelId, descId: desc ? descId : '' };
	}

	private switchRow(parent: HTMLElement, label: string, desc: string, value: boolean, onChange: (v: boolean) => void, disabled = false): void {
		const row = parent.createDiv({ cls: 'sq-set-row' });
		const { labelId, descId } = this.rowText(row, label, desc);
		const sw = row.createEl('button', {
			cls: 'sq-switch',
			attr: { type: 'button', role: 'switch', 'aria-checked': String(value), 'aria-labelledby': labelId },
		});
		if (descId) sw.setAttr('aria-describedby', descId);
		sw.createSpan({ cls: 'sq-switch-knob', attr: { 'aria-hidden': 'true' } });
		sw.disabled = disabled;
		sw.addEventListener('click', () => {
			const next = sw.getAttr('aria-checked') !== 'true';
			sw.setAttr('aria-checked', String(next));
			onChange(next);
		});
	}

	private sliderRow(parent: HTMLElement, label: string, value: number, disabled: boolean, onChange: (v: number) => void): void {
		const row = parent.createDiv({ cls: 'sq-set-row is-slider' });
		const { labelId } = this.rowText(row, label, '');
		const out = row.createSpan({ cls: 'sq-set-value', text: `${value}%`, attr: { 'aria-hidden': 'true' } });
		const input = row.createEl('input', {
			cls: 'sq-range',
			type: 'range',
			attr: { min: '0', max: '100', step: '5', 'aria-labelledby': labelId, 'data-sq-no-swipe': '' },
		});
		input.value = String(value);
		input.disabled = disabled;
		input.setCssProps({ '--sq-fill': `${value}%` });
		input.addEventListener('input', () => {
			const v = Number(input.value);
			out.setText(`${v}%`);
			input.setCssProps({ '--sq-fill': `${v}%` });
			onChange(v);
		});
	}

	private selectRow(parent: HTMLElement, label: string, desc: string, options: [string, string][], value: string, onChange: (v: string) => void): void {
		const row = parent.createDiv({ cls: 'sq-set-row' });
		const { labelId, descId } = this.rowText(row, label, desc);
		const select = row.createEl('select', { cls: 'sq-input sq-select dropdown', attr: { 'aria-labelledby': labelId } });
		if (descId) select.setAttr('aria-describedby', descId);
		for (const [v, text] of options) select.createEl('option', { value: v, text });
		select.value = value;
		select.addEventListener('change', () => onChange(select.value));
	}

	private buttonRow(parent: HTMLElement, label: string, desc: string, iconName: string, onClick: () => void, disabled = false): void {
		const b = button(parent, { label, cls: 'sq-set-row is-button', disabled, onClick });
		const text = b.createSpan({ cls: 'sq-set-text' });
		text.createSpan({ cls: 'sq-set-label', text: label });
		if (desc) text.createSpan({ cls: 'sq-set-desc', text: desc });
		icon(b, iconName, 'sq-set-icon');
	}

	private radioRow(
		parent: HTMLElement,
		label: string,
		options: { value: string; label: string; swatch?: string; color?: string }[],
		value: string,
		onChange: (v: string) => void,
		compact = false,
	): HTMLElement {
		const row = parent.createDiv({ cls: 'sq-set-row is-stacked' });
		const { labelId } = this.rowText(row, label, '');
		const group = row.createDiv({ cls: compact ? 'sq-radios is-compact' : 'sq-radios', attr: { role: 'radiogroup', 'aria-labelledby': labelId } });
		const buttons: HTMLButtonElement[] = [];
		const select = (b: HTMLButtonElement, v: string) => {
			for (const other of buttons) {
				other.setAttr('aria-checked', String(other === b));
				other.tabIndex = other === b ? 0 : -1;
			}
			onChange(v);
		};
		options.forEach((o) => {
			const checked = o.value.toLowerCase() === value.toLowerCase();
			const b = group.createEl('button', {
				cls: compact ? 'sq-radio is-swatch' : 'sq-radio',
				attr: { type: 'button', role: 'radio', 'aria-checked': String(checked), 'aria-label': o.label, tabindex: checked ? '0' : '-1' },
			});
			const sw = b.createSpan({ cls: o.swatch ?? 'sq-accent-swatch', attr: { 'aria-hidden': 'true' } });
			if (o.color) sw.setCssProps({ '--sq-c': o.color });
			if (!compact) b.createSpan({ cls: 'sq-radio-label', text: o.label, attr: { 'aria-hidden': 'true' } });
			b.addEventListener('click', () => select(b, o.value));
			b.addEventListener('keydown', (ev) => {
				const i = buttons.indexOf(b);
				const step = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
				if (!step) return;
				ev.preventDefault();
				const next = buttons[(i + step + buttons.length) % buttons.length];
				const opt = options[(i + step + options.length) % options.length];
				if (next && opt) {
					next.focus();
					select(next, opt.value);
				}
			});
			buttons.push(b);
		});
		if (!buttons.some((b) => b.tabIndex === 0) && buttons[0]) buttons[0].tabIndex = 0;
		return group;
	}
}
