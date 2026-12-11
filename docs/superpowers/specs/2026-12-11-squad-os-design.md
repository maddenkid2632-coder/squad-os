# Squad OS design (2026-12-11)

## Intent

The owner runs a Grok bot group chat, "Bot Squad" (leader Bot, Bot 1 to 5,
X API Engineer, X API Optimizer, Memecoin Scanner, pc), and keeps their vault
only on a phone. Squad OS turns that vault into a small phone-style OS for the
squad: lock screen, home, apps, chat, bot profiles, tasks, notifications and
settings. It reaches the phone only as a GitHub release installed with BRAT.
The owner also has a second Grok group, "X Insider", which Squad OS shows
next to Bot Squad.

## Constraints (from the owner)

- Obsidian mobile is the main target: no Node, Electron or `fs` APIs; all file
  access through `app.vault` and `metadataCache`.
- No API exists for the chat. Data comes from notes behind an adapter, and no
  endpoint is assumed or invented.
- Write only inside `Squad OS/`; never store keys, seed phrases or tokens;
  never commit secrets; never overwrite an existing note when seeding.
- Releases: each milestone bumps the patch version and pushes a matching tag;
  the Release workflow publishes `main.js`, `manifest.json` and `styles.css`
  as separate assets.
- Phone first (390 px), 44 px touch targets, safe areas, no hover-only UI,
  reduced motion honoured, AA contrast, synthesised sound after the first tap.

## Approaches considered

1. **One full-tab ItemView with its own screen stack (chosen).** A single view
   hosts every screen, with JS spring transitions and CSS transforms. Feels
   like an OS, keeps gestures in one place, and Obsidian's own navigation
   stays untouched.
2. Several Obsidian views or modals, one per app. Native-feeling but breaks
   the OS illusion, fights mobile tab switching and makes shared state
   (badges, lock, sounds) awkward.
3. A UI framework (React/Svelte). Faster to write, but adds bundle size and
   another runtime on phones; plain DOM with Obsidian's `createEl` helpers is
   enough at this size.

## Decisions

- Data: `DataSource` interface (`src/types.ts`) with `MarkdownDataSource`
  reading `Squad OS/Bots`, `Chat/<date>.md`, `Tasks` and `Settings.md`; vault
  events are debounced and fanned out through a store that screens subscribe
  to. Writes go through a guard that refuses any path outside `Squad OS/`.
- Paste is the main input: a forgiving parser for many chat-copy shapes, a
  preview, de-duplication, and secret redaction on by default.
- State that is not a note (the "seen" baseline for notifications, the
  fallback sender) lives in Obsidian's per-vault local storage, so nothing is
  written outside `Squad OS/`.
- The view finishes booting after `onOpen` returns, because Obsidian waits for
  open views before the layout is ready and the plugin starts only after that.
- Long-press swallows the release click of the same pointer, and backdrops
  close only on taps that start on them, so menus that open under a finger
  stay open.
- Styling is scoped under `.squad-os` (checked at build time), themes are CSS
  variables, and wide layouts use container queries as an enhancement.
- The Release workflow also starts from its **Run workflow** button. The
  cloud session that builds the plugin could push `main` but was refused
  (HTTP 403) when pushing tags, and the owner has only a phone, so a tap on
  github.com publishes the release. That run tags the commit it builds. It
  attaches files to a release that already exists, and refuses a version
  that is already tagged on another commit.

- Group chats (added in 0.1.3 for X Insider): a group is a folder. Bot
  Squad keeps `Squad OS/Chat` itself, so existing notes and "seen" records
  stay valid, and each direct subfolder is another group named after the
  folder. Considered and dropped: one folder with a group field in each day
  note (two groups' messages on one day would need two notes with the same
  name), and a list of groups in `Settings.md` (a second place to keep in step
  with the folders). The X Insider folder is created once, and a deleted one
  is not recreated. Bot profiles are shared across groups.
- The Chat app's group switch, the chosen group (kept in local storage) and
  Paste chat's Group picker all use the same choice. Paste chat treats
  everyone who has spoken in the chosen group as a known sender, and offers
  unfamiliar one-off `Name:` lines as buttons instead of guessing, so lines
  such as `Note: …` stay inside messages.
- Group membership (added in 0.1.4 so the X Insider bot isn't listed in Bot
  Squad): a bot profile may list group names under `groups`; none means Bot
  Squad, so profiles made before 0.1.4 keep their place. A group lists its
  members plus anyone who spoke in it. Names, not folder paths, so the line
  reads naturally in the note, at the cost of editing it after renaming a
  group's folder. Names of groups that aren't there now are kept when the app
  changes a bot's groups. Considered and dropped: a member list in each group's
  folder (adding a bot would touch two notes) and membership from chat alone
  (the 0.1.3 behaviour: a new bot with no messages yet showed only in Bot
  Squad). The Bots app gained **Add bot** (name, role, emoji, groups; starts
  on the group the Chat app showed last) and **Change groups**, and a profile
  made for a chat sender lists the groups they spoke in.

## Verified

Type check, 105 unit tests and lint in CI; manual run in Obsidian 1.15.1
desktop with mobile emulation at 390x844 (all screens, paste, task moves,
long-press, swipe back, pull-down, swipe-up unlock, light theme). For 0.1.3:
the X Insider folder made once and not recreated after deletion, the group
switch (also with five groups and on a wide screen), pasting into X Insider
with the name buttons, group labels on Home and in notifications, and a bot's
"View messages" opening the group it last spoke in. For 0.1.4: Add bot (a
taken name, no group picked, Return moving to the next field), the new bot in
X Insider's member list and not Bot Squad's, Change groups both ways, a
profile made from chat keeping the sender's groups, and the form with only
Bot Squad (no Groups row, no `groups` line). Hovering a Bots sparkline no
longer makes Obsidian's tooltip code throw: the chart is named by an SVG
`<title>` instead of `aria-label`.

## Left open

- Real-device check on iPhone (Safari engine) once a release exists.
- A live data source, if the chat ever offers an API.
