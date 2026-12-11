// Shared data types. Pure: no Obsidian imports.

export interface Bot {
	/** Normalised key of the name, used to link messages to profiles. */
	id: string;
	name: string;
	role: string;
	/** Hex colour "#rrggbb". */
	color: string;
	emoji: string;
	status: string;
	aliases: string[];
	/** Vault path of the profile note, or null for chat-only senders. */
	path: string | null;
	mtime: number;
	example: boolean;
}

export interface ChatMessage {
	id: string;
	/** Local date "YYYY-MM-DD". */
	date: string;
	/** Local time "HH:MM" (24h). */
	time: string;
	ts: number;
	sender: string;
	text: string;
	path: string;
	/** 0-based line of the message in its file. */
	line: number;
	/** Position of the message in its file. */
	order: number;
}

export type TaskStatus = 'todo' | 'doing' | 'done';

export interface Task {
	id: string;
	title: string;
	owner: string;
	status: TaskStatus;
	/** "YYYY-MM-DD" or null. */
	due: string | null;
	path: string;
	mtime: number;
	example: boolean;
}

/** A message ready to be written to a chat file. */
export interface NewMessage {
	date: string;
	time: string;
	sender: string;
	text: string;
}

export type DataKind = 'bots' | 'chat' | 'tasks' | 'settings';

export interface DataChange {
	kinds: Set<DataKind>;
	paths: Set<string>;
}

export interface AppendResult {
	added: number;
	duplicates: number;
	dates: string[];
	/** Days whose example note was moved to the trash to make room. */
	replaced: string[];
}

/**
 * Where Squad OS gets its data. MarkdownDataSource reads vault notes today;
 * a live chat source can implement the same interface later.
 */
export interface DataSource {
	getBots(): Promise<Bot[]>;
	getMessages(date: string): Promise<ChatMessage[]>;
	getTasks(): Promise<Task[]>;
	/** Subscribe to changes. Returns an unsubscribe function. */
	onChange(listener: (change: DataChange) => void): () => void;
	/** Dates ("YYYY-MM-DD") that have chat messages, oldest first. */
	listChatDates(): Promise<string[]>;
	/** Optional write support. */
	setTaskStatus?(task: Task, status: TaskStatus): Promise<void>;
	appendMessages?(messages: NewMessage[]): Promise<AppendResult>;
	createTask?(title: string, owner: string, due: string | null): Promise<string>;
	setBotStatus?(bot: Bot, status: string): Promise<void>;
	/** Creates a profile note for a chat sender. Returns its path. */
	createBot?(name: string): Promise<string>;
	/** Optional extras the Markdown source can answer. */
	isExample?(path: string): boolean;
	dayInfo?(date: string): { mtime: number; ctime: number };
}
