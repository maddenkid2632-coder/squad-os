# Squad OS

A phone-first "mini OS" for the **Bot Squad** group chat, inside Obsidian. It
opens as a full tab with a lock screen, home screen, apps, chat, bot profiles,
a task board, a notification panel and settings. Everything comes from plain
notes in your vault, in a folder called `Squad OS`.

- Works on Obsidian for iPhone, iPad and Android, and on desktop.
- No network calls. There is no API for the chat, so Squad OS reads notes; the
  data layer sits behind an adapter so a real live source can be added later.
- Only ever writes inside `Squad OS/`. Anything that looks like a key, seed
  phrase or token is hidden before it is saved.

## Install on your phone (no computer needed)

1. In Obsidian, open **Settings → Community plugins** and turn community
   plugins on (leave Restricted mode).
2. Tap **Browse**, search for **BRAT**, install it, then tap **Enable**.
3. Open **Settings → BRAT** (under "Community plugins") and tap
   **Add beta plugin**.
4. Paste this repository's address,
   `https://github.com/maddenkid2632-coder/squad-os`, pick the latest version and tap
   **Add plugin**. BRAT downloads `main.js`, `manifest.json` and
   `styles.css` from the newest GitHub release. If the repository has no
   release yet, make one first (see [Releasing](#releasing)).
5. Back in **Settings → Community plugins**, make sure **Squad OS** is on.
6. Open it with the robot icon in the ribbon, or from the command palette
   with **Squad OS: Open Squad OS**. It also opens on start-up unless you
   turn that off.

BRAT can check for new releases when Obsidian starts; its commands also let
you check for updates by hand.

### If the repository is private

Simplest: make it public. It holds only code and starter text, no secrets.

To keep it private, give BRAT a read-only token for this one repository:

1. On github.com go to **Settings → Developer settings → Personal access
   tokens → Fine-grained tokens → Generate new token**.
2. Set an expiry, choose **Only select repositories** and pick `squad-os`.
3. Under **Repository permissions** set **Contents** to **Read-only**. Leave
   everything else at "No access".
4. Paste the token into the personal access token field in BRAT's settings.

BRAT keeps the token in its settings file inside your vault's `.obsidian`
folder, so anything that syncs or backs up your vault copies it too. That is
another reason to prefer a public repository.

## First run

The first time Squad OS starts it creates the `Squad OS` folder with starter
notes: a profile for each squad member, two days of sample chat and a few
sample tasks. Sample notes are marked **EXAMPLE DATA**. Squad OS never
overwrites a note that already exists.

When you are ready, tap **Remove examples** on the home screen (or run
**Squad OS: Remove example data**). That moves the sample chat and task notes
to the trash, following Obsidian's "Deleted files" setting. Bot profiles stay,
because the names are real; edit their role, colour, emoji and status to fit.
**Restore example data** brings the samples back without touching your notes.

## Pasting real chat

This is the main way chat gets in.

1. In the chat app, select the messages you want and copy them.
2. In Squad OS tap **Paste chat** (home screen, the Chat app's paste button,
   the Paste chat app, or the command **Squad OS: Paste chat**).
3. Tap **Paste from clipboard**, or long-press the text box and choose Paste.
4. Check the preview: names, times and days are read from the text. Times
   shown as `~09:12` were guessed from the messages around them.
5. Tap **Add N messages**.

The parser is forgiving. It understands `Name: text` lines, `[09:12] Name:
text`, a name line followed by the message and a time, WhatsApp exports,
Telegram, Discord and Slack style copies, "Yesterday" and weekday separators,
multi-line messages, and stray names with typos or @handles. Lines with no
name go to the person you pick under **Lines without a name are from**
(usually you). Pasting the same text twice does not create duplicates.

Leave **Hide keys, seed phrases and tokens** on. Private keys, seed phrases,
API tokens and similar are saved as `[hidden: …]`. Wallet addresses, token
mints and links are kept.

Messages are saved to `Squad OS/Chat/YYYY-MM-DD.md`. Pasting a day that only
had sample chat replaces that sample.

## Screens

- **Lock screen**: animated logo, clock and date, and a summary of what is
  new. Swipe up or tap Unlock.
- **Home**: live clock, widgets for the latest messages, active bots, open
  tasks and today's activity, and a dock with Chat, Tasks, Bots and Apps.
- **Apps**: every app as an icon; long-press one for details.
- **Chat**: coloured bubbles with avatars, day dividers, search, filter by
  bot, jump to a date. Long-press a message to copy it, open it in its note or
  show only that bot. Long lists scroll smoothly because only the visible rows
  exist.
- **Bots**: a card per bot with role, status, message count and a 14-day
  activity line. Tap a card to open the bot's note.
- **Tasks**: a board with To do, Doing and Done. Tap a task's button to move
  it, or tap the task for all options. Moves are written back to the task
  note, with Undo.
- **Notifications**: pull down from the top (or tap the bell) to see new
  messages, task changes and profile changes since you last looked.
- **Settings**: theme, accent colour, sound and volume, reduced motion and
  haptics. Saved in `Squad OS/Settings.md`.

Swipe right on any screen to go back. Squad OS keeps clear of Obsidian's own
edge swipes and bottom bar.

## Your notes

All files live in `Squad OS/`, and you can edit them by hand.

`Squad OS/Bots/<Name>.md`

```yaml
---
name: "Bot 1"
role: "Researcher"
color: "#60a5fa"
emoji: "🔎"
status: online   # online, idle, busy or offline
aliases: []      # other names this bot appears under in pasted chat
---
```

`Squad OS/Chat/<YYYY-MM-DD>.md`: one message per line. Extra lines of the same
message are indented by two spaces.

```markdown
- 09:00 **leader Bot**: Standup: today is X API cleanup.
- 09:03 **X API Engineer**: Retry fix is in:
  exponential backoff with jitter
```

`Squad OS/Tasks/<Task>.md`

```yaml
---
title: "Tune X API request batching"
owner: "X API Optimizer"
status: doing    # todo, doing or done
due: 2026-12-14  # optional
---
```

`Squad OS/Settings.md`: `theme` (aurora, midnight, nebula, ember, frost),
`accent`, `sound`, `volume` (0–100), `reduce_motion`, `haptics`, `me` (your
name in the chat, so your messages show on the right) and `open_on_startup`.

## Sound, motion and touch

Sounds are synthesised on the device with Web Audio; there are no audio
files. The audio engine starts only after your first tap (an iPhone rule), the
volume starts low, and you can mute it. On an iPhone the silent switch may
mute them. Vibration works where the phone allows it (Android); iPhones don't
let web views vibrate, so it is skipped there.

**Reduce motion** (or your phone's own setting) turns off the moving
background and animations.

## Adding a live source later

Screens never read files directly. They go through the `DataSource`
interface in `src/types.ts` (`getBots`, `getMessages(date)`, `getTasks`,
`listChatDates`, `onChange`, plus optional writes). `MarkdownDataSource`
implements it on top of the vault. A source for a real chat API can implement
the same interface once such an API exists; none is assumed here.

## Development

```sh
npm ci
npm run dev     # rebuilds main.js and styles.css on change
npm run build   # type check, production bundle, mobile safety check
npm test        # unit tests (parser, dates, colours, secrets, paths)
npm run lint
```

`npm run build` fails if the bundle uses Node or Electron APIs, regex
lookbehind (older iPhones crash on it), or CSS that is not scoped to Squad OS.

### Releasing

Each release is named after the version in `manifest.json`, without a
leading "v". Bump the version first: `npm version patch` updates
`package.json`, `manifest.json` and `versions.json` together. Then start the
**Release** workflow in one of three ways:

- **From a phone:** on github.com open the repository and go to **Actions →
  Release → Run workflow**. Leave the branch on `main` and tap **Run
  workflow**. The run tags the commit it builds.
- **With git:** `npm version patch` also commits and tags, so
  `git push --follow-tags` pushes the commit and its tag together.
- **On the Releases page:** publish a new release whose new tag equals the
  version, and the run attaches the files to it.

The workflow checks that the three version files agree, builds the plugin,
runs the tests and publishes a GitHub release with `main.js`, `manifest.json`
and `styles.css` attached separately, which is what BRAT needs. Running it
again for the same commit only replaces those files. If the version is
already tagged on an older commit, it stops and asks for a version bump.

## License

MIT
