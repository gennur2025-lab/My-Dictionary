# LexiForge — Letter to Words & Multiple Meanings App

A responsive web app that works smoothly on both **phones** and **desktops**.

## Features
- **Strict Letter-Only Input**: Automatically omits numbers (`0-9`), spaces, punctuation, emojis, and special characters (`!@#$%...`) both while typing and when pasting, keeping only `A–Z` letters.
- **All Possible Words & Multiple Meanings**: Uses a 26-letter frequency matcher against a built-in offline multi-meaning dictionary (`dictionary.js`) and enriches entries online via `dictionaryapi.dev` with caching.
- **Phone & Desktop Responsive UI**:
  - Sticky header, visual letter tiles, shuffle/clear controls, and sample presets.
  - Filter by **All Words**, **Full Anagrams**, **Exact Sequence**, minimum length, part of speech (`noun`, `verb`, `adjective`, `adverb`), and sort order.
  - Desktop sticky side inspector and mobile bottom-sheet drawer, light/dark themes, audio pronunciation, and saved word bookmarks.

## How to Run
1. **Desktop**: Double-click `index.html` or serve the folder with any static server:
   ```bash
   npx serve .
   ```
2. **Phone (same Wi-Fi)**: Run `npx serve .` on your computer and open the displayed local network URL (e.g., `http://192.168.x.x:3000`) on your phone's browser, or host the folder on GitHub Pages / Netlify / Vercel.

## Run Tests
```bash
node test.js
```
