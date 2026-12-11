// The plugin's page in Obsidian's settings. The same options are in the
// Squad OS Settings app; both save to Squad OS/Settings.md.

import { PluginSettingTab, Setting, type App } from 'obsidian';
import { SETTINGS_PATH, THEMES } from '../constants';
import type SquadOSPlugin from '../main';
import { normalizeHex } from '../ui/color';
import type { SquadPrefs } from './prefs';

export class SquadSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: SquadOSPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const prefs = this.plugin.prefs;
		const p = prefs.prefs;
		const set = (patch: Partial<SquadPrefs>) => prefs.update(patch);

		new Setting(containerEl)
			.setName('Open on start-up')
			.setDesc('Opens Squad OS in a tab when Obsidian starts.')
			.addToggle((t) => t.setValue(p.openOnStartup).onChange((v) => set({ openOnStartup: v })));

		new Setting(containerEl).setName('Appearance').setHeading();
		new Setting(containerEl).setName('Theme').addDropdown((d) => {
			for (const t of THEMES) d.addOption(t.id, t.name);
			d.setValue(p.theme).onChange((v) => {
				const theme = THEMES.find((t) => t.id === v);
				if (theme) set({ theme: theme.id });
			});
		});
		new Setting(containerEl)
			.setName('Accent colour')
			.setDesc('Buttons, highlights and your own messages.')
			.addColorPicker((c) =>
				c.setValue(p.accent).onChange((v) => {
					const hex = normalizeHex(v);
					if (hex) set({ accent: hex });
				}),
			);

		new Setting(containerEl).setName('Sound and touch').setHeading();
		new Setting(containerEl)
			.setName('Sound effects')
			.setDesc('Soft sounds made on the device, no audio files. On an iPhone the silent switch may mute them.')
			.addToggle((t) => t.setValue(p.sound).onChange((v) => set({ sound: v })));
		const volume = new Setting(containerEl).setName('Volume').setDesc(`${p.volume}%`);
		volume
			.addSlider((s) =>
				s
					.setLimits(0, 100, 5)
					.setValue(p.volume)
					.onChange((v) => {
						volume.setDesc(`${v}%`);
						set({ volume: v });
					}),
			)
			.addExtraButton((b) =>
				b
					.setIcon('volume-2')
					.setTooltip('Play a test sound')
					.onClick(() => {
						this.plugin.sound.unlock();
						this.plugin.sound.play('boot');
					}),
			);
		new Setting(containerEl)
			.setName('Reduce motion')
			.setDesc('Turns off animations and the moving background. Squad OS also follows the device setting.')
			.addToggle((t) => t.setValue(p.reduceMotion).onChange((v) => set({ reduceMotion: v })));
		const supported = this.plugin.haptics.supported;
		new Setting(containerEl)
			.setName('Haptics')
			.setDesc(supported ? 'Short vibrations on taps.' : 'This device does not let apps vibrate from a web view (iPhone), so this has no effect here.')
			.addToggle((t) =>
				t
					.setValue(p.haptics)
					.setDisabled(!supported)
					.onChange((v) => set({ haptics: v })),
			);

		new Setting(containerEl).setName('Chat').setHeading();
		new Setting(containerEl)
			.setName('Your name in the chat')
			.setDesc('Messages from this name show on the right, like your own messages in a phone chat.')
			.addText((t) =>
				t
					.setPlaceholder('pc')
					.setValue(p.me)
					.onChange((v) => set({ me: v.trim() })),
			);
		new Setting(containerEl)
			.setName('Paste chat')
			.setDesc('Add messages copied from the group chat.')
			.addButton((b) =>
				b
					.setButtonText('Paste chat')
					.setCta()
					.onClick(() => this.plugin.openPaste()),
			);

		new Setting(containerEl).setName('Data').setHeading();
		new Setting(containerEl)
			.setName('Remove example data')
			.setDesc('Moves the example chat and task notes to the trash. Bot profiles and your own notes stay.')
			.addButton((b) => {
				b.setButtonText('Remove').onClick(() => this.plugin.confirmRemoveExamples());
				b.buttonEl.addClass('mod-warning');
			});
		new Setting(containerEl)
			.setName('Restore example data')
			.setDesc('Adds any missing starter notes. Never overwrites a note.')
			.addButton((b) => b.setButtonText('Restore').onClick(() => void this.plugin.restoreExamplesWithNotice()));
		containerEl.createEl('p', {
			cls: 'setting-item-description',
			text: `These settings are saved in ${SETTINGS_PATH}, so you can also edit them there. Squad OS only writes inside the Squad OS folder and never stores keys or tokens.`,
		});
	}
}
