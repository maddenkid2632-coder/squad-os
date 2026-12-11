// The apps on the home dock and in the launcher.

import { CHAT_DIR, BOTS_DIR, SETTINGS_PATH, TASKS_DIR } from '../constants';
import { toYmd } from '../data/dates';
import type { OsContext } from './context';

export interface AppDef {
	id: string;
	name: string;
	icon: string;
	/** Tile colour. */
	color: string;
	description: string;
	/** Where the app reads or writes, shown in its details. */
	source: string;
	open(os: OsContext, origin?: HTMLElement): void;
}

export const APPS: readonly AppDef[] = [
	{
		id: 'chat',
		name: 'Chat',
		icon: 'messages-square',
		color: '#7c3aed',
		description: 'Your group chats, day by day, with search and filters.',
		source: `${CHAT_DIR}/`,
		open: (os, origin) => os.navigate('chat', {}, origin),
	},
	{
		id: 'tasks',
		name: 'Tasks',
		icon: 'square-kanban',
		color: '#059669',
		description: 'A board of the squad’s tasks. Tap a card to move it.',
		source: `${TASKS_DIR}/`,
		open: (os, origin) => os.navigate('tasks', {}, origin),
	},
	{
		id: 'bots',
		name: 'Bots',
		icon: 'bot',
		color: '#0284c7',
		description: 'A profile card for each bot with status and recent activity.',
		source: `${BOTS_DIR}/`,
		open: (os, origin) => os.navigate('bots', {}, origin),
	},
	{
		id: 'alerts',
		name: 'Alerts',
		icon: 'bell',
		color: '#d97706',
		description: 'What changed since you last opened Squad OS.',
		source: 'Chat, Tasks and Bots notes',
		open: (os) => os.openNotifications(),
	},
	{
		id: 'paste',
		name: 'Paste chat',
		icon: 'clipboard-paste',
		color: '#db2777',
		description: 'Add messages copied from a group chat to that group’s notes.',
		source: `Writes to ${CHAT_DIR}/`,
		open: (os) => os.openPaste(),
	},
	{
		id: 'today',
		name: 'Today',
		icon: 'calendar-days',
		color: '#4f46e5',
		description: 'Jump straight to today’s messages.',
		source: `${CHAT_DIR}/`,
		open: (os, origin) => {
			// Opens the group with the newest message today.
			const date = toYmd(new Date());
			os.navigate('chat', { date, group: os.store.newestGroup(date) }, origin);
		},
	},
	{
		id: 'settings',
		name: 'Settings',
		icon: 'settings',
		color: '#475569',
		description: 'Theme, accent colour, sound, motion and haptics.',
		source: SETTINGS_PATH,
		open: (os, origin) => os.navigate('settings', {}, origin),
	},
	{
		id: 'lock',
		name: 'Lock',
		icon: 'lock',
		color: '#334155',
		description: 'Show the lock screen.',
		source: 'Nothing is stored',
		open: (os) => os.lock(),
	},
];

export const DOCK_APPS = ['chat', 'tasks', 'bots'] as const;

export function appById(id: string): AppDef | undefined {
	return APPS.find((a) => a.id === id);
}
