# Ariadne

An Obsidian plugin that brings [Tangent](https://www.tangentnotes.com)-style browsing to Obsidian.

## Sideways panes

Select a link in a note and the linked note opens in a **new pane to the right**. Any panes further right are closed, so the row of panes is always the trail of links you followed, like a thread.

- The main area scrolls sideways, and every pane has a fixed width.
- Panes that scroll off either edge collapse into narrow **spines** that show the note title. Select a spine to bring its pane back.
- If the link points to the note that is already open in the next pane, that pane is focused instead of reopened.
- Modifier-clicks (new tab, split, new window) work as they normally do in Obsidian.

## Overview

Select the footprints ribbon icon, or run **Ariadne: Open overview**, to see a timeline of your reading. The timeline is grouped by day, and each thread is drawn as a tree. A branch appears wherever you followed more than one link from the same note.

- Select a note to reopen its whole thread, from the note where the thread started to the note you selected, as sideways panes.
- Mod-click opens just that note in a new tab. Hover with the page-preview modifier to preview a note.

History is kept **only in this vault's plugin data** (`.obsidian/plugins/ariadne/data.json`) and is never sent anywhere. You can turn it off, choose how long to keep it, or clear it in **Settings → Ariadne**.

## Connections

Run **Ariadne: Show connections of current note**, or right-click a note and select **Show connections**, to see the notes around it drawn sideways, like the overview. The note is highlighted, and the notes it links to branch out to its right, then the notes those link to, and so on.

- **Depth** sets how many links away the branches reach. Change it with the **−** and **+** buttons at the top of the view. The default is in settings.
- **Ancestors** also shows the notes that link to the note, branching out to its left. When it's off, the note is the origin of the tree.
- Select a note to open the links between it and the highlighted note as sideways panes, in the order the links run. Mod-click opens just that note in a new tab. Right-click a note to show its connections instead.

Each note appears once, at its shortest distance from the highlighted note. Only notes are shown, not attachments.

### Paths between two notes

To see how two notes are connected, run **Ariadne: Find paths between notes** (it starts from the current note and asks for the other one), right-click a note and select **Find paths to another note**, or select two notes in the file explorer, right-click and select **Find paths between these notes**. In the connections view, right-click a note to find every path from the highlighted note to it.

Each path is a row of notes, from the first note to the second. Arrows show which way each link runs: → means the note links to the next one, ← means the next one links back.

- **Follow link direction**: when it's off (the default), backlinks count as steps too. Turn it on to see only the paths you could follow by clicking links.
- **Extra steps**: also show paths up to this many links longer than the shortest one.
- Select a note in a path to open the path up to that note as sideways panes, or select the footprints button at the start of a row to open the whole path. Select either note at the top to change it, or the arrows between them to swap them.

At most 100 paths are shown, shortest first.

#### Excluding notes

Index notes that link to everything, like a folder note listing every person, make every path go through them. To keep paths from passing through such notes:

- **Skip folder notes** leaves out every note named like the folder it's in, such as `Kisiler/Kisiler`.
- **Excluded notes** is a list, one per line: a note's name or path (`Kisiler`, `People/Kisiler`), a folder ending in `/` (`Index/`) for every note inside it, or a tag (`#index`) for every note with it or a tag under it.
- Right-click a note in a path and select **Exclude from paths** to add it to the list.

Both are in settings, under **Paths**, and in the Paths view behind the settings button next to **Skip excluded**. Turn off **Skip excluded** to see every path again. You can still find paths from or to an excluded note.

## Folders

Folders can open as panes too. A folder pane lists the folder's notes and subfolders. Selecting an entry opens it in a pane to the right, and the entry that's open there is highlighted. Folders are part of your threads, so they appear in the overview with a folder icon.

There are three ways to open a folder as a pane:

- Select a folder name in the file explorer. The folder still expands or collapses as usual. You can turn this off in settings.
- Right-click a folder and select **Open as pane**.
- Run **Ariadne: Open folder as pane**.

## Commands

| Command | |
| --- | --- |
| Open overview | Show the history timeline |
| Open folder as pane | Pick a folder to open as a pane |
| Show connections of current note | Show the notes linked to the current note, sideways |
| Find paths between notes | Show the paths of links between the current note and another |
| Toggle sideways panes | Turn the sideways layout on or off |
| Close panes to the right | Close every pane after the current one |
| Focus previous pane / Focus next pane | Move between panes |

## Settings

- **Sideways panes**: turn the sideways layout on or off.
- **Pane width**: the width of each pane in pixels.
- **Stack panes** and **Spine width**: whether off-screen panes collapse into spines, and how wide the spines are.
- **Open folders from the file explorer**: whether selecting a folder in the file explorer opens it as a pane.
- **Depth** and **Show ancestors**: defaults for the connections view.
- **Skip folder notes** and **Excluded notes**: notes that paths don't pass through.
- **Record history**, **Keep history for**, **Clear history**: control the overview's history.

Sideways panes are turned off on phones, because phones show one pane at a time.

## Installation

### With BRAT (beta)

1. Install **BRAT** from **Settings → Community plugins → Browse** and turn it on.
2. Run **BRAT: Add a beta plugin for testing** and enter `iltermon/ariadne`.
3. Turn on **Ariadne** in **Settings → Community plugins**.

BRAT checks for new releases and updates the plugin for you.

### Manually

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/iltermon/ariadne/releases/latest). Put them in `<Vault>/.obsidian/plugins/ariadne/`, then turn on the plugin.

### Upgrading from Foot Prints

Ariadne was called Foot Prints before version 2.0.0, and its plugin id changed from `foot-prints` to `ariadne`. The first time Ariadne loads in a vault, it copies your Foot Prints settings and history over on its own. After that, turn off and uninstall **Foot Prints** so the two don't run side by side.

## Releasing

1. Bump the version with `npm version patch` (or `minor` or `major`). This updates `manifest.json` and `versions.json`.
2. Merge the change into `master`.
3. The **Release** workflow sees the new version, builds the plugin, and publishes a GitHub release tagged with that version. The three files are attached to it.

You can also start the workflow by pushing a matching tag (for example `1.0.1`, with no leading `v`). Or run it manually from the **Actions** tab. A version with a suffix, like `1.1.0-beta.1`, is published as a pre-release.

## Development

```bash
npm install
npm run dev     # watch build
npm run build   # type-check + production build
npm run lint
```

To test the plugin, copy `main.js`, `manifest.json` and `styles.css` to `<Vault>/.obsidian/plugins/ariadne/`. Then reload Obsidian and turn on the plugin in **Settings → Community plugins**.

## License

[MIT](LICENSE)
