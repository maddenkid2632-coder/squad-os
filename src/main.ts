// Squad OS: a phone-first mini OS for the Bot Squad group chats, built from
// notes in the vault. Mobile safe: no Node, Electron or fs APIs; every file
// goes through app.vault and the metadata cache.

import { Notice, Plugin, type TFile, type WorkspaceLeaf } from 'obsidian';
import { Haptics } from './audio/haptics';
import { SoundEngine } from './audio/sound';
import { CHAT_DIR, ROOT_DIR, SETTINGS_PATH, STARTER_GROUPS, VIEW_TYPE } from './constants';
import { MarkdownDataSource } from './data/markdownSource';
import { isGroupFolder, parseDayKey } from './data/paths';
import { findExampleFiles, removeExampleFiles, seedExampleData } from './data/seed';
import { SquadStore, type Baseline } from './data/store';
import { PrefsStore, prefsToYaml } from './settings/prefs';
import { SquadSettingTab } from './settings/settingTab';
import { ConfirmModal } from './ui/confirmModal';
import { countLabel } from './ui/format';
import { PasteModal } from './ui/pasteModal';
import { SquadOSView } from './ui/view';
import type { ChatGroup } from './types';

// Small bits of state kept in Obsidian's vault-specific local storage, so
// nothing is written outside the Squad OS folder.
const BASELINE_KEY = 'squad-os-baseline';
const FALLBACK_KEY = 'squad-os-fallback-sender';
const GROUP_KEY = 'squad-os-chat-group';
const STARTER_GROUPS_KEY = 'squad-os-starter-groups';

export default class SquadOSPlugin extends Plugin {
	source!: MarkdownDataSource;
	prefs!: PrefsStore;
	readonly sound = new SoundEngine();
	readonly haptics = new Haptics();
	/** Resolves once the data source is listening and settings are loaded. */
	ready: Promise<void> = Promise.resolve();
	/** The start-up chime plays once per session, on the first unlock. */
	bootChimed = false;
	/** When chat was last pasted (no message ping for your own paste). */
	lastPasteAt = 0;
	private store: SquadStore | null = null;
	private storeInit: Promise<void> | null = null;
	private activating: Promise<void> | null = null;

	onload(): void {
		this.source = new MarkdownDataSource(this.app);
		this.prefs = new PrefsStore(this.app);
		this.ready = new Promise<void>((resolve) => {
			this.app.workspace.onLayoutReady(() => void this.start().finally(resolve));
		});

		this.registerView(VIEW_TYPE, (leaf) => new SquadOSView(leaf, this));
		this.addRibbonIcon('bot', 'Open Squad OS', () => void this.activateView());
		this.addCommand({
			id: 'open',
			name: 'Open Squad OS',
			callback: () => void this.activateView(),
		});
		this.addCommand({ id: 'paste-chat', name: 'Paste chat', callback: () => this.openPaste() });
		this.addCommand({ id: 'remove-example-data', name: 'Remove example data', callback: () => this.confirmRemoveExamples() });
		this.addCommand({ id: 'restore-example-data', name: 'Restore example data', callback: () => void this.restoreExamplesWithNotice() });
		this.addSettingTab(new SquadSettingTab(this.app, this));
	}

	onUserEnable(): void {
		void this.ready.then(() => this.activateView());
	}

	onunload(): void {
		this.store?.destroy();
		this.store = null;
		this.storeInit = null;
		this.source.stop();
		void this.prefs.flush();
		this.sound.close();
	}

	private async start(): Promise<void> {
		try {
			this.source.start((ref) => this.registerEvent(ref));
			const firstRun = !this.app.vault.getFolderByPath(ROOT_DIR);
			await this.prefs.load();
			this.applyAudioPrefs();
			this.register(this.prefs.onChange(() => this.applyAudioPrefs()));
			this.registerEvent(
				this.app.metadataCache.on('changed', (file) => {
					if (file.path === SETTINGS_PATH) this.prefs.reload();
				}),
			);
			if (firstRun) {
				const created = await seedExampleData(this.app, prefsToYaml(this.prefs.prefs));
				if (created) new Notice(`Squad OS added ${countLabel(created, 'starter note')} to the “${ROOT_DIR}” folder, marked EXAMPLE DATA.`);
			}
			await this.addStarterGroups();
			if (this.prefs.prefs.openOnStartup) void this.activateView();
		} catch (error) {
			console.error('Squad OS: start-up failed', error);
			new Notice('Squad OS could not finish starting. Try reloading Obsidian.');
		}
	}

	/**
	 * Makes the folder of each starter group once. Done groups are remembered,
	 * so a group whose folder the owner deletes is not brought back.
	 */
	private async addStarterGroups(): Promise<void> {
		const raw: unknown = this.app.loadLocalStorage(STARTER_GROUPS_KEY);
		const done = new Set(Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []);
		const todo = STARTER_GROUPS.filter((name) => !done.has(name));
		if (!todo.length) return;
		try {
			for (const name of todo) {
				await this.source.createGroup(name);
				done.add(name);
			}
		} catch (error) {
			console.error('Squad OS: could not add a group folder', error);
		}
		this.app.saveLocalStorage(STARTER_GROUPS_KEY, [...done]);
	}

	private applyAudioPrefs(): void {
		const p = this.prefs.prefs;
		this.sound.configure(p.sound, p.volume);
		this.haptics.enabled = p.haptics;
	}

	/** Opens Squad OS in a tab, or shows the one that is already open. */
	activateView(): Promise<void> {
		if (this.activating) return this.activating;
		const run = async () => {
			const { workspace } = this.app;
			let leaf: WorkspaceLeaf | undefined = workspace.getLeavesOfType(VIEW_TYPE)[0];
			if (!leaf) {
				leaf = workspace.getLeaf('tab');
				await leaf.setViewState({ type: VIEW_TYPE, active: true });
			}
			await workspace.revealLeaf(leaf);
		};
		this.activating = run()
			.catch((error) => console.error('Squad OS: could not open the view', error))
			.finally(() => {
				this.activating = null;
			});
		return this.activating;
	}

	// ---- shared data ------------------------------------------------------------

	/** One store for every open Squad OS tab, created on first use. */
	getStore(): SquadStore {
		if (!this.store) {
			const store = new SquadStore(this.source);
			store.selectGroup(this.loadChatGroup() ?? CHAT_DIR);
			this.store = store;
			this.storeInit = store.init().catch((error) => {
				console.error('Squad OS: could not load data', error);
				new Notice('Squad OS could not read some of its notes.');
			});
		}
		return this.store;
	}

	storeReady(): Promise<void> {
		this.getStore();
		return this.storeInit ?? Promise.resolve();
	}

	loadBaseline(): Baseline | null {
		const raw: unknown = this.app.loadLocalStorage(BASELINE_KEY);
		if (!raw || typeof raw !== 'object') return null;
		const { since, seen } = raw as { since?: unknown; seen?: unknown };
		if (typeof since !== 'number' || !Number.isFinite(since) || since <= 0) return null;
		const clean: Record<string, number> = {};
		if (seen && typeof seen === 'object') {
			for (const [key, count] of Object.entries(seen as Record<string, unknown>)) {
				if (parseDayKey(key) && typeof count === 'number' && count >= 0) clean[key] = count;
			}
		}
		return { since, seen: clean };
	}

	saveBaseline(baseline: Baseline): void {
		this.app.saveLocalStorage(BASELINE_KEY, baseline);
	}

	loadFallbackSender(): string | null {
		const raw: unknown = this.app.loadLocalStorage(FALLBACK_KEY);
		return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 80) : null;
	}

	saveFallbackSender(name: string): void {
		this.app.saveLocalStorage(FALLBACK_KEY, name);
	}

	private loadChatGroup(): string | null {
		const raw: unknown = this.app.loadLocalStorage(GROUP_KEY);
		return typeof raw === 'string' && isGroupFolder(raw) ? raw : null;
	}

	/** The group the Chat app shows, which Paste chat also starts with. */
	currentGroup(): string {
		return this.store?.currentGroup ?? this.loadChatGroup() ?? CHAT_DIR;
	}

	selectGroup(id: string): void {
		this.app.saveLocalStorage(GROUP_KEY, id);
		this.store?.selectGroup(id);
	}

	/** Groups the open views know about (empty until Squad OS has loaded). */
	knownGroups(): ChatGroup[] {
		return this.store?.loaded ? this.store.groups : [];
	}

	/** People with no profile who have spoken in a group, in the loaded days. */
	pastSenders(group: string): string[] {
		if (!this.store?.loaded) return [];
		return this.store.groupSenders(group).filter((b) => !b.path).map((b) => b.name);
	}

	// ---- actions ----------------------------------------------------------------

	openPaste(initialText = ''): void {
		this.sound.unlock();
		this.sound.play('open');
		new PasteModal(this.app, this, initialText).open();
	}

	exampleFiles(): TFile[] {
		return findExampleFiles(this.app);
	}

	removeExamples(): Promise<number> {
		return removeExampleFiles(this.app, this.exampleFiles());
	}

	restoreExamples(): Promise<number> {
		return seedExampleData(this.app, prefsToYaml(this.prefs.prefs));
	}

	confirmRemoveExamples(): void {
		const files = this.exampleFiles();
		if (!files.length) {
			new Notice('There are no example notes to remove.');
			return;
		}
		new ConfirmModal(this.app, {
			title: 'Remove example data?',
			text: `This moves ${countLabel(files.length, 'example note')} (chat and tasks marked EXAMPLE DATA) to the trash. Bot profiles and your own notes stay.`,
			confirm: 'Move to trash',
			danger: true,
			onConfirm: () => {
				void this.removeExamples().then(
					(n) => new Notice(`Moved ${countLabel(n, 'note')} to the trash.`),
					(error) => {
						console.error('Squad OS: could not remove example data', error);
						new Notice('Couldn’t remove the example notes.');
					},
				);
			},
		}).open();
	}

	async restoreExamplesWithNotice(): Promise<void> {
		try {
			const created = await this.restoreExamples();
			new Notice(created ? `Added ${countLabel(created, 'starter note')}.` : 'Nothing to add: every starter note is there.');
		} catch (error) {
			console.error('Squad OS: could not restore example data', error);
			new Notice('Couldn’t add the starter notes.');
		}
	}
}
