# Midnight Graphite — New Tab

A minimalist, dark new-tab extension for Chromium browsers (Chrome, Brave, Edge) built for focus and productivity. No build step, no framework, no account — plain HTML/CSS/JS.

## Features

- **Spotlight search** — type to search Google, or start with `/` to send the query to ChatGPT, or `/g ` to send it to Google AI Mode
- **Pomodoro** — task list with optional per-task duration; the clock card turns into a timer while a task runs
- **To-Do** — active / on progress / completed sections
- **Notes** — autosaved scratchpad
- **Projects & Bookmarks** — quick links to GitHub repos and favourite sites, plus a History sidebar
- **Lofi radio** — generated live with the Web Audio API (no audio files, no streaming)
- **Clock** with selectable GMT offset
- **Crypto ticker** — BTC / ETH / SOL prices from the public CoinGecko API (cached for 5 minutes)

## Install (developer mode)

1. Clone or download this repository
2. Open `chrome://extensions` (or `brave://extensions`)
3. Enable **Developer mode**
4. Click **Load unpacked** and select the project folder
5. Open a new tab

> The sidebar logo expects `images/Logo.png`. Add your own image there, or edit `newtab.html`.

## Privacy & your data

Everything you type (to-dos, notes, Pomodoro tasks, bookmarks, projects, lofi settings) is stored **locally in your own browser profile** using `chrome.storage.local`, with a `localStorage` mirror as backup. It is **not** part of this repository and is **never sent to any server** by this extension.

Network requests the extension makes:

| Request | Why |
| --- | --- |
| `api.coingecko.com` | crypto price ticker (coin IDs only, no personal data) |
| `google.com/complete/search` | search suggestions while you type |
| `google.com/s2/favicons` | site icons for bookmarks / history |

Permissions used: `webNavigation` (the `/` AI shortcut), `storage`, `history` (history sidebar and suggestions), `identity`.

Your data stays in your browser. If you uninstall the extension or clear its site data, it is deleted.

## Project structure

| File | Purpose |
| --- | --- |
| `manifest.json` | Extension manifest (MV3) |
| `redirect.html` / `redirect.js` | New-tab override that forwards to `newtab.html` |
| `newtab.html` / `newtab.css` / `newtab.js` | Main UI, search, bookmarks, projects, to-do, notes |
| `pomodoro.js` | Pomodoro logic and timer clock |
| `lofi.js` | Web Audio lofi generator and player |
| `background.js` | Service worker: `/` search routing, crypto proxy + cache |

## License

Copyright (C) 2026 Bagas

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU Affero General Public License** as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but **WITHOUT ANY WARRANTY**; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the [LICENSE](LICENSE) file for details.