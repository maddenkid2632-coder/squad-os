// A small yes/no dialog for commands run outside the Squad OS view.

import { ButtonComponent, Modal, type App } from 'obsidian';

export interface ConfirmOptions {
	title: string;
	text: string;
	confirm: string;
	/** Shows the confirm button in the warning colour. */
	danger?: boolean;
	onConfirm: () => void;
}

export class ConfirmModal extends Modal {
	constructor(app: App, private readonly opts: ConfirmOptions) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('squad-os-confirm');
		this.titleEl.setText(this.opts.title);
		this.contentEl.createEl('p', { text: this.opts.text });
		const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
		new ButtonComponent(buttons).setButtonText('Cancel').onClick(() => this.close());
		const ok = new ButtonComponent(buttons).setButtonText(this.opts.confirm).onClick(() => {
			this.close();
			this.opts.onConfirm();
		});
		if (this.opts.danger) ok.buttonEl.addClass('mod-warning');
		else ok.setCta();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
