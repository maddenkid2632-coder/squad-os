// Every write Squad OS makes goes through here, and every path is checked
// to be inside the Squad OS folder first. Nothing is ever overwritten:
// files are only created when missing, or edited atomically in place.

import { App, TFile } from 'obsidian';
import { assertWritable } from './paths';

export async function ensureFolder(app: App, path: string): Promise<void> {
	const clean = assertWritable(path);
	if (app.vault.getFolderByPath(clean)) return;
	try {
		await app.vault.createFolder(clean);
	} catch (error) {
		if (!app.vault.getFolderByPath(clean)) throw error;
	}
}

/** Creates a file only if nothing exists at the path. Returns null if it existed. */
export async function createIfMissing(app: App, path: string, content: string): Promise<TFile | null> {
	const clean = assertWritable(path);
	if (app.vault.getAbstractFileByPath(clean)) return null;
	try {
		return await app.vault.create(clean, content);
	} catch (error) {
		if (app.vault.getAbstractFileByPath(clean)) return null;
		throw error;
	}
}

export async function editFile(app: App, file: TFile, fn: (data: string) => string): Promise<string> {
	assertWritable(file.path);
	return app.vault.process(file, fn);
}

export async function editFrontmatter(app: App, file: TFile, fn: (fm: Record<string, unknown>) => void): Promise<void> {
	assertWritable(file.path);
	await app.fileManager.processFrontMatter(file, fn);
}

/** Moves a file to the trash the user picked in Obsidian's settings. */
export async function trashFile(app: App, file: TFile): Promise<void> {
	assertWritable(file.path);
	await app.fileManager.trashFile(file);
}
