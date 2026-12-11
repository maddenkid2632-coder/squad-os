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
	/** Names of the group chats the profile lists. None means Bot Squad. */
	groups: string[];
	/** Vault path of the profile note, or null for chat-only senders. */
	path: string | null;
	mtime: number;
	example: boolean;
}

/** A group chat. Its id is the folder that holds its day notes. */
export interface ChatGroup {
	id: string;
	name: string;
	/** Bot Squad, whose day notes sit directly in Squad OS/Chat. */
	main: boolean;
}

export interface ChatMessage {
	id: string;
	/** Id of the group the message belongs to. */
	group: string;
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

/** What a new profile note starts with, besides the name. */
export interface NewBot {
	role?: string;
	emoji?: string;
	/** online, idle, busy or offline. Default: offline. */
	status?: string;
	/** Group names. Left out when empty, which means Bot Squad. */
	groups?: string[];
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
	/** Every group chat, the main one (Bot Squad) first. */
	listGroups(): Promise<ChatGroup[]>;
	getMessages(group: string, date: string): Promise<ChatMessage[]>;
	getTasks(): Promise<Task[]>;
	/** Subscribe to changes. Returns an unsubscribe function. */
	onChange(listener: (change: DataChange) => void): () => void;
	/** Dates ("YYYY-MM-DD") on which a group has chat messages, oldest first. */
	listChatDates(group: string): Promise<string[]>;
	/** Optional write support. */
	setTaskStatus?(task: Task, status: TaskStatus): Promise<void>;
	appendMessages?(group: string, messages: NewMessage[]): Promise<AppendResult>;
	/** Makes a place for a new group chat. Returns the group. */
	createGroup?(name: string): Promise<ChatGroup>;
	createTask?(title: string, owner: string, due: string | null): Promise<string>;
	setBotStatus?(bot: Bot, status: string): Promise<void>;
	/** Creates a profile note. Returns its path. */
	createBot?(name: string, details?: NewBot): Promise<string>;
	/** Writes the names of the groups a profile belongs to. */
	setBotGroups?(bot: Bot, groups: string[]): Promise<void>;
	/** Optional extras the Markdown source can answer. */
	isExample?(path: string): boolean;
	dayInfo?(group: string, date: string): { mtime: number; ctime: number };
}
