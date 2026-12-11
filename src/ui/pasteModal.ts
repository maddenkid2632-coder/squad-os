// "Paste chat": turns text copied from the group chat into chat notes.
// This is the main way messages get into Squad OS (the chat has no API).

import { ButtonComponent, debounce, Modal, Notice, Setting, type App } from 'obsidian';
import { CHAT_DIR, CHAT_NAME } from '../constants';
import { isYmd, toYmd } from '../data/dates';
import { parsePastedChat, type PastedMessage } from '../data/pasteParser';
import { redactSecrets } from '../data/secrets';
import type SquadOSPlugin from '../main';
import type { Bot, NewMessage } from '../types';
import { countLabel, dayLabel } from './format';

const PREVIEW_LIMIT = 50;
const UNKNOWN = 'Unknown';

interface Parsed {
	messages: PastedMessage[];
	ignored: number;
	hidden: number;
	newNames: string[];
}

const EMPTY: Parsed = { messages: [], ignored: 0, hidden: 0, newNames: [] };

export class PasteModal extends Modal {
	private date = toYmd(new Date());
	private fallback: string;
	private redact = true;
	private roster: Bot[] = [];
	private parsed: Parsed = EMPTY;
	private busy = false;
	private input!: HTMLTextAreaElement;
	private summaryEl!: HTMLElement;
	private previewEl!: HTMLElement;
	private addBtn!: ButtonComponent;
	private readonly reparseSoon = debounce(() => this.reparse(), 220, true);

	constructor(app: App, private readonly plugin: SquadOSPlugin, private readonly initialText = '') {
		super(app);
		this.fallback = plugin.loadFallbackSender() ?? (plugin.prefs.prefs.me.trim() || UNKNOWN);
	}

	onOpen(): void {
		this.modalEl.addClass('squad-os-paste');
		this.titleEl.setText('Paste chat');
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('p', {
			cls: 'squad-os-paste-intro',
			text: `Copy messages from the ${CHAT_NAME} chat and paste them here. Names, times and dates are read from the text and saved in ${CHAT_DIR}. Nothing is sent anywhere.`,
		});

		this.input = contentEl.createEl('textarea', {
			cls: 'squad-os-paste-input',
			attr: {
				'aria-label': 'Chat text',
				placeholder: 'leader Bot: morning squad, standup in 5\nBot 1: on it\n[09:12] Memecoin Scanner: new token on the radar',
				rows: '7',
				spellcheck: 'false',
				autocapitalize: 'off',
				autocomplete: 'off',
			},
		});
		this.input.value = this.initialText;
		this.input.addEventListener('input', () => this.reparseSoon());

		const tools = contentEl.createDiv({ cls: 'squad-os-paste-tools' });
		// setIcon would replace the label, so these stay text buttons.
		new ButtonComponent(tools).setButtonText('Paste from clipboard').onClick(() => void this.readClipboard());
		new ButtonComponent(tools).setButtonText('Clear').onClick(() => {
			this.input.value = '';
			this.reparse();
			this.input.focus();
		});

		new Setting(contentEl)
			.setName('Date')
			.setDesc('For messages without a date in the text.')
			.addText((t) => {
				t.inputEl.type = 'date';
				t.setValue(this.date);
				t.onChange((v) => {
					if (!isYmd(v)) return;
					this.date = v;
					this.reparse();
				});
			});
		new Setting(contentEl)
			.setName('Lines without a name are from')
			.setDesc('Chat apps often leave the name off your own messages.')
			.addDropdown((d) => {
				this.fillSenders(d.selectEl);
				d.setValue(this.fallback);
				d.onChange((v) => {
					this.fallback = v;
					this.reparse();
				});
			});
		new Setting(contentEl)
			.setName('Hide keys, seed phrases and tokens')
			.setDesc('Anything that looks like a secret is saved as [hidden]. Turn off only for harmless long codes such as transaction hashes.')
			.addToggle((t) =>
				t.setValue(this.redact).onChange((v) => {
					this.redact = v;
					this.reparse();
				}),
			);

		this.summaryEl = contentEl.createDiv({ cls: 'squad-os-paste-summary', attr: { 'aria-live': 'polite' } });
		this.previewEl = contentEl.createDiv({ cls: 'squad-os-paste-preview', attr: { role: 'list', 'aria-label': 'Preview' } });

		const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
		new ButtonComponent(buttons).setButtonText('Cancel').onClick(() => this.close());
		this.addBtn = new ButtonComponent(buttons)
			.setButtonText('Add messages')
			.setCta()
			.setDisabled(true)
			.onClick(() => void this.save());

		this.reparse();
		void this.loadRoster();
	}

	onClose(): void {
		this.reparseSoon.cancel();
		this.contentEl.empty();
	}

	private fillSenders(select: HTMLSelectElement): void {
		const keep = select.value || this.fallback;
		select.empty();
		const names = [...new Set([...this.roster.map((b) => b.name), this.fallback, UNKNOWN])].filter(Boolean);
		for (const name of names) select.createEl('option', { text: name, value: name });
		select.value = names.includes(keep) ? keep : UNKNOWN;
	}

	private async loadRoster(): Promise<void> {
		try {
			this.roster = await this.plugin.source.getBots();
		} catch (error) {
			console.error('Squad OS: could not read bot profiles', error);
			this.roster = [];
		}
		const select = this.contentEl.querySelector('select');
		if (select) this.fillSenders(select);
		this.reparse();
	}

	private async readClipboard(): Promise<void> {
		let text = '';
		try {
			text = await navigator.clipboard.readText();
		} catch {
			new Notice('Couldn’t read the clipboard here. Long-press the text box and choose Paste.');
			return;
		}
		if (!text.trim()) {
			new Notice('The clipboard is empty.');
			return;
		}
		const current = this.input.value.replace(/\s+$/, '');
		this.input.value = current ? `${current}\n${text}` : text;
		this.reparse();
	}

	private reparse(): void {
		this.reparseSoon.cancel();
		const text = this.input?.value ?? '';
		if (!text.trim()) {
			this.parsed = EMPTY;
			this.render();
			return;
		}
		const result = parsePastedChat(text, {
			roster: this.roster,
			now: new Date(),
			defaultDate: this.date,
			fallbackSender: this.fallback,
		});
		let hidden = 0;
		const messages = result.messages.map((m) => {
			if (!this.redact) return m;
			const r = redactSecrets(m.text);
			hidden += r.found.length;
			return r.found.length ? { ...m, text: r.text } : m;
		});
		const newNames = [...new Set(messages.filter((m) => !m.known && m.sender !== UNKNOWN).map((m) => m.sender))];
		this.parsed = { messages, ignored: result.ignoredLines, hidden, newNames };
		this.render();
	}

	private render(): void {
		const { messages, ignored, hidden, newNames } = this.parsed;
		const hasText = !!this.input?.value.trim();
		this.summaryEl.empty();
		this.previewEl.empty();
		this.previewEl.hidden = messages.length === 0;
		this.addBtn?.setDisabled(this.busy || messages.length === 0);
		this.addBtn?.setButtonText(messages.length ? `Add ${countLabel(messages.length, 'message')}` : 'Add messages');

		if (!hasText) {
			this.summaryEl.setText('Paste some messages to see a preview.');
			return;
		}
		if (!messages.length) {
			this.summaryEl.setText('No messages found yet. Each message can look like “Name: text”, or be copied straight from a chat app.');
			return;
		}
		const senders = new Set(messages.map((m) => m.sender)).size;
		const days = new Set(messages.map((m) => m.date)).size;
		const parts = [countLabel(messages.length, 'message'), countLabel(senders, 'sender')];
		if (days > 1) parts.push(countLabel(days, 'day'));
		if (ignored) parts.push(`${countLabel(ignored, 'line')} skipped`);
		this.summaryEl.createDiv({ text: parts.join(' · ') });
		if (hidden) this.summaryEl.createDiv({ cls: 'squad-os-paste-note is-secret', text: `${countLabel(hidden, 'possible secret')} will be saved as [hidden].` });
		if (newNames.length) {
			const shown = newNames.slice(0, 4).join(', ') + (newNames.length > 4 ? '…' : '');
			this.summaryEl.createDiv({ cls: 'squad-os-paste-note', text: `New names (no profile yet): ${shown}` });
		}

		const today = toYmd(new Date());
		let lastDate = '';
		for (const m of messages.slice(0, PREVIEW_LIMIT)) {
			if (m.date !== lastDate) {
				lastDate = m.date;
				this.previewEl.createDiv({ cls: 'squad-os-paste-day', text: dayLabel(m.date, today), attr: { role: 'listitem' } });
			}
			const row = this.previewEl.createDiv({ cls: 'squad-os-paste-row', attr: { role: 'listitem' } });
			row.createSpan({
				cls: m.timeGuessed ? 'squad-os-paste-time is-guessed' : 'squad-os-paste-time',
				text: m.timeGuessed ? `~${m.time}` : m.time,
				attr: m.timeGuessed ? { title: 'Time guessed' } : {},
			});
			const body = row.createDiv({ cls: 'squad-os-paste-body' });
			const who = body.createDiv({ cls: 'squad-os-paste-sender', text: m.sender });
			if (!m.known && m.sender !== UNKNOWN) who.createSpan({ cls: 'squad-os-paste-chip', text: 'new' });
			body.createDiv({ cls: 'squad-os-paste-text', text: m.text });
		}
		if (messages.length > PREVIEW_LIMIT) {
			this.previewEl.createDiv({ cls: 'squad-os-paste-more', text: `…and ${messages.length - PREVIEW_LIMIT} more`, attr: { role: 'listitem' } });
		}
	}

	private async save(): Promise<void> {
		const messages: NewMessage[] = this.parsed.messages.map((m) => ({ date: m.date, time: m.time, sender: m.sender, text: m.text }));
		if (this.busy || !messages.length) return;
		this.busy = true;
		this.addBtn.setDisabled(true).setButtonText('Saving…');
		this.plugin.lastPasteAt = Date.now();
		try {
			const result = await this.plugin.source.appendMessages(messages);
			this.plugin.lastPasteAt = Date.now();
			this.plugin.saveFallbackSender(this.fallback);
			let text = result.added ? `Added ${countLabel(result.added, 'message')}` : 'No new messages';
			if (result.duplicates) text += `, skipped ${result.duplicates} already saved`;
			text += '.';
			if (result.replaced.length) text += ` The example chat for ${result.replaced.join(', ')} was moved to the trash.`;
			new Notice(text);
			this.plugin.sound.play(result.added ? 'done' : 'tap');
			if (result.added) this.plugin.haptics.success();
			this.close();
		} catch (error) {
			console.error('Squad OS: could not save pasted chat', error);
			new Notice(`Couldn’t save the messages: ${error instanceof Error ? error.message : String(error)}`);
			this.plugin.sound.play('error');
			this.plugin.haptics.error();
			this.busy = false;
			this.render();
		}
	}
}
