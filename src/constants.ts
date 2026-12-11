// Fixed locations and starter content. Squad OS only ever writes inside ROOT_DIR.

export const VIEW_TYPE = 'squad-os-view';
export const ROOT_DIR = 'Squad OS';
export const BOTS_DIR = `${ROOT_DIR}/Bots`;
export const CHAT_DIR = `${ROOT_DIR}/Chat`;
export const TASKS_DIR = `${ROOT_DIR}/Tasks`;
export const SETTINGS_PATH = `${ROOT_DIR}/Settings.md`;
export const CHAT_NAME = 'Bot Squad';

export interface BotSeed {
	name: string;
	role: string;
	color: string;
	emoji: string;
	status: string;
}

/** The Bot Squad roster. Roles, colours and emoji are editable placeholders. */
export const SQUAD: readonly BotSeed[] = [
	{ name: 'leader Bot', role: 'Squad lead: plans and assigns work', color: '#a78bfa', emoji: '👑', status: 'online' },
	{ name: 'Bot 1', role: 'Researcher', color: '#60a5fa', emoji: '🔎', status: 'online' },
	{ name: 'Bot 2', role: 'Writer', color: '#34d399', emoji: '✍️', status: 'idle' },
	{ name: 'Bot 3', role: 'Analyst', color: '#fbbf24', emoji: '📊', status: 'online' },
	{ name: 'Bot 4', role: 'Builder', color: '#f472b6', emoji: '🛠️', status: 'busy' },
	{ name: 'Bot 5', role: 'Reviewer', color: '#22d3ee', emoji: '🧪', status: 'offline' },
	{ name: 'X API Engineer', role: 'Builds and maintains the X API integrations', color: '#fb923c', emoji: '🧩', status: 'online' },
	{ name: 'X API Optimizer', role: 'Tunes rate limits and request costs', color: '#a3e635', emoji: '⚡', status: 'idle' },
	{ name: 'Memecoin Scanner', role: 'Watches new tokens and flags movers', color: '#f87171', emoji: '🛰️', status: 'online' },
	{ name: 'pc', role: 'Human in the loop', color: '#cbd5e1', emoji: '🧑‍💻', status: 'online' },
];

/**
 * Group chats besides Bot Squad. Each one's folder in Squad OS/Chat is made
 * once; a group whose folder is deleted stays gone.
 */
export const STARTER_GROUPS: readonly string[] = ['X Insider'];

/** Colours for chat senders that have no profile note. */
export const FALLBACK_PALETTE = ['#a78bfa', '#60a5fa', '#34d399', '#fbbf24', '#f472b6', '#22d3ee', '#fb923c', '#a3e635', '#f87171', '#c084fc'] as const;

export type ThemeId = 'aurora' | 'midnight' | 'nebula' | 'ember' | 'frost';

export const THEMES: readonly { id: ThemeId; name: string; light: boolean }[] = [
	{ id: 'aurora', name: 'Aurora', light: false },
	{ id: 'midnight', name: 'Midnight', light: false },
	{ id: 'nebula', name: 'Nebula', light: false },
	{ id: 'ember', name: 'Ember', light: false },
	{ id: 'frost', name: 'Frost', light: true },
];

export const ACCENTS = ['#8b5cf6', '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#ec4899', '#84cc16'] as const;
