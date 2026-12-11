// User preferences live in the vault note "Squad OS/Settings.md" (frontmatter),
// so they are visible, editable and synced like any other note.

import { App, getFrontMatterInfo, parseYaml } from 'obsidian';
import { ACCENTS, ROOT_DIR, SETTINGS_PATH, THEMES, ThemeId } from '../constants';
import { fmString } from '../data/markdownSource';
import { SETTINGS_TEMPLATE } from '../data/seed';
import { createIfMissing, editFrontmatter, ensureFolder } from '../data/vaultWrites';
import { normalizeHex } from '../ui/color';

export interface SquadPrefs {
	theme: ThemeId;
	accent: string;
	sound: boolean;
	/** 0 to 100. */
	volume: number;
	reduceMotion: boolean;
	haptics: boolean;
	/** Your name in the chat; your messages are shown on the right. */
	me: string;
	openOnStartup: boolean;
}

export const DEFAULT_PREFS: SquadPrefs = {
	theme: 'aurora',
	accent: ACCENTS[0],
	sound: true,
	volume: 25,
	reduceMotion: false,
	haptics: true,
	me: '',
	openOnStartup: true,
};

const KEYS: Record<keyof SquadPrefs, string> = {
	theme: 'theme',
	accent: 'accent',
	sound: 'sound',
	volume: 'volume',
	reduceMotion: 'reduce_motion',
	haptics: 'haptics',
	me: 'me',
	openOnStartup: 'open_on_startup',
};

function toBool(value: unknown, fallback: boolean): boolean {
	if (typeof value === 'boolean') return value;
	const s = fmString(value).toLowerCase();
	if (['true', 'yes', 'on', '1'].includes(s)) return true;
	if (['false', 'no', 'off', '0'].includes(s)) return false;
	return fallback;
}

export function prefsFromFrontmatter(fm: Record<string, unknown> | undefined | null): SquadPrefs {
	const d = DEFAULT_PREFS;
	if (!fm) return { ...d };
	const theme = fmString(fm[KEYS.theme]).toLowerCase();
	const volume = Number(fmString(fm[KEYS.volume]));
	return {
		theme: THEMES.some((t) => t.id === theme) ? (theme as ThemeId) : d.theme,
		accent: normalizeHex(fmString(fm[KEYS.accent])) ?? d.accent,
		sound: toBool(fm[KEYS.sound], d.sound),
		volume: Number.isFinite(volume) && fmString(fm[KEYS.volume]) !== '' ? Math.round(Math.min(100, Math.max(0, volume))) : d.volume,
		reduceMotion: toBool(fm[KEYS.reduceMotion], d.reduceMotion),
		haptics: toBool(fm[KEYS.haptics], d.haptics),
		me: fmString(fm[KEYS.me]),
		openOnStartup: toBool(fm[KEYS.openOnStartup], d.openOnStartup),
	};
}

/** YAML lines for a fresh Settings.md. Strings are JSON-quoted (valid YAML). */
export function prefsToYaml(p: SquadPrefs): string {
	return [
		`${KEYS.theme}: ${p.theme}`,
		`${KEYS.accent}: ${JSON.stringify(p.accent)}`,
		`${KEYS.sound}: ${p.sound}`,
		`${KEYS.volume}: ${p.volume}`,
		`${KEYS.reduceMotion}: ${p.reduceMotion}`,
		`${KEYS.haptics}: ${p.haptics}`,
		`${KEYS.me}: ${JSON.stringify(p.me)}`,
		`${KEYS.openOnStartup}: ${p.openOnStartup}`,
	].join('\n');
}

const samePrefs = (a: SquadPrefs, b: SquadPrefs) => (Object.keys(KEYS) as (keyof SquadPrefs)[]).every((k) => a[k] === b[k]);

export class PrefsStore {
	prefs: SquadPrefs = { ...DEFAULT_PREFS };
	private listeners = new Set<(prefs: SquadPrefs) => void>();
	private pending: Partial<SquadPrefs> = {};
	private writeTimer: number | null = null;
	private lastWriteAt = 0;

	constructor(private readonly app: App) {}

	private readFile(): SquadPrefs {
		const file = this.app.vault.getFileByPath(SETTINGS_PATH);
		const fm = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		return prefsFromFrontmatter(fm);
	}

	/** Reads Settings.md. Falls back to parsing the file when the metadata cache is cold. */
	async load(): Promise<void> {
		const file = this.app.vault.getFileByPath(SETTINGS_PATH);
		if (!file) {
			this.prefs = { ...DEFAULT_PREFS };
			return;
		}
		let fm: Record<string, unknown> | undefined = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!fm) {
			try {
				const info = getFrontMatterInfo(await this.app.vault.cachedRead(file));
				const parsed: unknown = info.exists ? parseYaml(info.frontmatter) : null;
				fm = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
			} catch (error) {
				console.error('Squad OS: could not read Settings.md', error);
			}
		}
		this.prefs = prefsFromFrontmatter(fm);
	}

	/** Picks up edits made directly in Settings.md. */
	reload(): void {
		if (this.writeTimer !== null || Date.now() - this.lastWriteAt < 1500) return;
		const next = this.readFile();
		if (samePrefs(next, this.prefs)) return;
		this.prefs = next;
		this.emit();
	}

	onChange(listener: (prefs: SquadPrefs) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(): void {
		for (const listener of [...this.listeners]) listener(this.prefs);
	}

	update(patch: Partial<SquadPrefs>): void {
		this.prefs = { ...this.prefs, ...patch };
		this.pending = { ...this.pending, ...patch };
		this.emit();
		if (this.writeTimer !== null) window.clearTimeout(this.writeTimer);
		this.writeTimer = window.setTimeout(() => {
			this.writeTimer = null;
			void this.flush();
		}, 400);
	}

	async flush(): Promise<void> {
		if (this.writeTimer !== null) {
			window.clearTimeout(this.writeTimer);
			this.writeTimer = null;
		}
		const patch = this.pending;
		this.pending = {};
		if (!Object.keys(patch).length) return;
		this.lastWriteAt = Date.now();
		try {
			const file = this.app.vault.getFileByPath(SETTINGS_PATH);
			if (!file) {
				await ensureFolder(this.app, ROOT_DIR);
				await createIfMissing(this.app, SETTINGS_PATH, SETTINGS_TEMPLATE(prefsToYaml(this.prefs)));
				return;
			}
			await editFrontmatter(this.app, file, (fm) => {
				for (const key of Object.keys(patch) as (keyof SquadPrefs)[]) fm[KEYS[key]] = patch[key];
			});
		} catch (error) {
			console.error('Squad OS: could not save Settings.md', error);
		} finally {
			this.lastWriteAt = Date.now();
		}
	}
}
