(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const dict = require("./dictionary.js");
    module.exports = factory(dict);
  } else {
    root.LEXIFORGE_APP = factory(root.LEXIFORGE_DICTIONARY);
  }
})(typeof self !== "undefined" ? self : this, function (DICTIONARY) {
  "use strict";

  const API_BASE = "https://api.dictionaryapi.dev/api/v2/entries/en/";
  const STORAGE_KEYS = {
    theme: "lexiforge_theme_v1",
    saved: "lexiforge_saved_v1",
    apiCache: "lexiforge_api_cache_v1"
  };

  /**
   * Remove every non-letter character (digits, spaces, punctuation, symbols, emojis)
   * and return cleaned lowercase letters alongside what was omitted.
   */
  function sanitizeLetters(rawValue) {
    const input = String(rawValue || "");
    let clean = "";
    const omitted = [];

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
        clean += ch.toLowerCase();
      } else {
        omitted.push(ch === " " ? "space" : ch);
      }
    }

    return {
      clean,
      omittedCount: omitted.length,
      omittedPreview: Array.from(new Set(omitted)).slice(0, 6).join(" ")
    };
  }

  /**
   * Check whether `wordCounts` can be formed from `poolCounts` (each letter <= pool).
   */
  function canFormWord(wordCounts, poolCounts) {
    for (let i = 0; i < 26; i++) {
      if (wordCounts[i] > poolCounts[i]) {
        return false;
      }
    }
    return true;
  }

  /**
   * Generate all valid dictionary words that can be formed from `letters`
   * and apply mode, minLength, pos, and sort filters.
   */
  function generateMatchingWords(letters, options, extraEntriesMap) {
    const opts = Object.assign(
      {
        mode: "all",
        minLength: 2,
        pos: "all",
        sort: "relevance"
      },
      options || {}
    );

    const clean = sanitizeLetters(letters).clean;
    if (!clean) return [];

    const poolCounts = DICTIONARY.getLetterCounts(clean);
    const allEntries = extraEntriesMap
      ? DICTIONARY.entries.concat(Object.values(extraEntriesMap))
      : DICTIONARY.entries;

    const seen = new Set();
    const matches = [];

    for (let i = 0; i < allEntries.length; i++) {
      const entry = allEntries[i];
      if (seen.has(entry.word)) continue;
      seen.add(entry.word);

      if (entry.length > clean.length) continue;

      if (opts.mode === "exact") {
        if (entry.word !== clean) continue;
      } else if (opts.mode === "anagram") {
        if (entry.length !== clean.length) continue;
        if (!canFormWord(entry.counts, poolCounts)) continue;
      } else {
        if (entry.length < opts.minLength) continue;
        if (!canFormWord(entry.counts, poolCounts)) continue;
      }

      if (opts.pos !== "all" && !entry.posList.includes(opts.pos)) {
        continue;
      }

      matches.push({
        ...entry,
        isExact: entry.word === clean,
        isFullAnagram: entry.length === clean.length
      });
    }

    matches.sort((a, b) => {
      if (opts.sort === "alpha") {
        return a.word.localeCompare(b.word);
      }
      if (opts.sort === "meanings") {
        if (b.meanings.length !== a.meanings.length) {
          return b.meanings.length - a.meanings.length;
        }
        if (b.length !== a.length) return b.length - a.length;
        return a.word.localeCompare(b.word);
      }

      // Default "relevance": exact match -> full anagram -> longer words -> more meanings -> alphabetical
      if (a.isExact !== b.isExact) return a.isExact ? -1 : 1;
      if (a.isFullAnagram !== b.isFullAnagram) return a.isFullAnagram ? -1 : 1;
      if (b.length !== a.length) return b.length - a.length;
      if (b.meanings.length !== a.meanings.length) {
        return b.meanings.length - a.meanings.length;
      }
      return a.word.localeCompare(b.word);
    });

    return matches;
  }

  /**
   * Parse Free Dictionary API JSON response into LexiForge entry format.
   */
  function parseDictionaryApiPayload(word, payload) {
    if (!Array.isArray(payload) || payload.length === 0) return null;

    const meanings = [];
    const posSet = new Set();
    let phonetic = "";
    let audioUrl = "";

    for (let i = 0; i < payload.length; i++) {
      const item = payload[i];
      if (!phonetic && item.phonetic) phonetic = item.phonetic;

      if (Array.isArray(item.phonetics)) {
        for (let p = 0; p < item.phonetics.length; p++) {
          const ph = item.phonetics[p];
          if (!phonetic && ph.text) phonetic = ph.text;
          if (!audioUrl && ph.audio) audioUrl = ph.audio;
        }
      }

      if (Array.isArray(item.meanings)) {
        for (let m = 0; m < item.meanings.length; m++) {
          const group = item.meanings[m];
          const pos = (group.partOfSpeech || "other").toLowerCase();
          posSet.add(pos);

          const groupSynonyms = Array.isArray(group.synonyms) ? group.synonyms.slice(0, 6) : [];
          const defs = Array.isArray(group.definitions) ? group.definitions : [];

          for (let d = 0; d < defs.length; d++) {
            const def = defs[d];
            if (!def.definition) continue;
            const defSynonyms = Array.isArray(def.synonyms) && def.synonyms.length
              ? def.synonyms.slice(0, 6)
              : groupSynonyms;

            meanings.push({
              pos,
              definition: def.definition,
              example: def.example || "",
              synonyms: defSynonyms
            });
          }
        }
      }
    }

    if (meanings.length === 0) return null;

    const cleanWord = word.toLowerCase();
    return {
      word: cleanWord,
      length: cleanWord.length,
      counts: DICTIONARY.getLetterCounts(cleanWord),
      phonetic,
      audioUrl,
      posList: Array.from(posSet),
      meanings,
      source: "live"
    };
  }

  // Browser UI initialization (skipped in Node.js unit tests)
  if (typeof document !== "undefined") {
    initBrowserApp();
  }

  function initBrowserApp() {
    const els = {
      letterInput: document.getElementById("letterInput"),
      clearBtn: document.getElementById("clearBtn"),
      shuffleBtn: document.getElementById("shuffleBtn"),
      sanitizeStatus: document.getElementById("sanitizeStatus"),
      sanitizeMessage: document.getElementById("sanitizeMessage"),
      letterTiles: document.getElementById("letterTiles"),
      letterCountPill: document.getElementById("letterCountPill"),
      modeBtns: Array.from(document.querySelectorAll(".seg-btn")),
      minLengthSelect: document.getElementById("minLengthSelect"),
      posSelect: document.getElementById("posSelect"),
      sortSelect: document.getElementById("sortSelect"),
      resultsMeta: document.getElementById("resultsMeta"),
      resultsCountText: document.getElementById("resultsCountText"),
      apiStatusText: document.getElementById("apiStatusText"),
      emptyState: document.getElementById("emptyState"),
      resultsList: document.getElementById("resultsList"),
      inspectorPanel: document.getElementById("inspectorPanel"),
      inspectorPlaceholder: document.getElementById("inspectorPlaceholder"),
      inspectorContent: document.getElementById("inspectorContent"),
      sheetBackdrop: document.getElementById("sheetBackdrop"),
      themeToggleBtn: document.getElementById("themeToggleBtn"),
      themeIcon: document.getElementById("themeIcon"),
      savedToggleBtn: document.getElementById("savedToggleBtn"),
      savedCountBadge: document.getElementById("savedCountBadge"),
      sampleBtns: Array.from(document.querySelectorAll(".sample-btn"))
    };

    const state = {
      letters: "",
      mode: "all",
      minLength: 2,
      pos: "all",
      sort: "relevance",
      selectedWord: null,
      showSavedOnly: false,
      savedWords: loadJsonStorage(STORAGE_KEYS.saved, []),
      apiCache: loadJsonStorage(STORAGE_KEYS.apiCache, {}),
      dynamicEntries: Object.create(null),
      inflightFetches: Object.create(null),
      lookupTimer: null,
      warningTimer: null
    };

    // Hydrate dynamic entries from persisted API cache
    Object.keys(state.apiCache).forEach((w) => {
      const cached = state.apiCache[w];
      if (cached && cached.meanings && !DICTIONARY.byWord[w]) {
        state.dynamicEntries[w] = {
          ...cached,
          counts: DICTIONARY.getLetterCounts(w)
        };
      }
    });

    // Theme Setup
    applyTheme(loadSavedTheme());
    updateSavedBadge();

    els.themeToggleBtn.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        localStorage.setItem(STORAGE_KEYS.theme, next);
      } catch (_) {}
    });

    // Saved Toggle
    els.savedToggleBtn.addEventListener("click", () => {
      state.showSavedOnly = !state.showSavedOnly;
      els.savedToggleBtn.setAttribute("aria-pressed", String(state.showSavedOnly));
      renderResults();
    });

    // Sample Chips
    els.sampleBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const sample = btn.getAttribute("data-sample") || "";
        state.showSavedOnly = false;
        els.savedToggleBtn.setAttribute("aria-pressed", "false");
        setCleanedInput(sample, 0, "");
        els.letterInput.focus();
      });
    });

    // Block obvious non-letter keystrokes immediately on hardware keyboards
    els.letterInput.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const navKeys = [
        "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
        "Tab", "Enter", "Home", "End", "Escape"
      ];
      if (navKeys.includes(e.key)) return;

      // Ignore dead/IME composition keys here; input event handles them cleanly
      if (e.key === "Process" || e.key === "Unidentified" || e.key.length !== 1) return;

      const isLetter = (e.key >= "a" && e.key <= "z") || (e.key >= "A" && e.key <= "Z");
      if (!isLetter) {
        e.preventDefault();
        const label = e.key === " " ? "space" : e.key;
        showSanitizeWarning(`Omitted non-letter key "${label}" — only A–Z letters are accepted.`);
      }
    });

    // Sanitize all mobile soft-keyboard, paste, autofill, and drag-drop input
    els.letterInput.addEventListener("input", (e) => {
      const raw = e.target.value;
      const { clean, omittedCount, omittedPreview } = sanitizeLetters(raw);
      if (raw !== clean) {
        e.target.value = clean;
      }
      if (state.showSavedOnly && clean.length > 0) {
        state.showSavedOnly = false;
        els.savedToggleBtn.setAttribute("aria-pressed", "false");
      }
      setCleanedInput(clean, omittedCount, omittedPreview);
    });

    els.clearBtn.addEventListener("click", () => {
      state.selectedWord = null;
      closeMobileSheet();
      setCleanedInput("", 0, "");
      els.letterInput.focus();
    });

    els.shuffleBtn.addEventListener("click", () => {
      if (state.letters.length < 2) return;
      const arr = state.letters.split("");
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      setCleanedInput(arr.join(""), 0, "");
    });

    // Mode tabs
    els.modeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        els.modeBtns.forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        state.mode = btn.getAttribute("data-mode") || "all";
        renderResults();
      });
    });

    els.minLengthSelect.addEventListener("change", () => {
      state.minLength = Number(els.minLengthSelect.value) || 2;
      renderResults();
    });

    els.posSelect.addEventListener("change", () => {
      state.pos = els.posSelect.value;
      renderResults();
    });

    els.sortSelect.addEventListener("change", () => {
      state.sort = els.sortSelect.value;
      renderResults();
    });

    els.sheetBackdrop.addEventListener("click", closeMobileSheet);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeMobileSheet();
    });

    function setCleanedInput(clean, omittedCount, omittedPreview) {
      state.letters = clean;
      els.letterInput.value = clean;
      els.clearBtn.disabled = clean.length === 0;
      els.shuffleBtn.disabled = clean.length < 2;

      renderLetterTiles(clean);

      if (omittedCount > 0) {
        showSanitizeWarning(
          `Omitted ${omittedCount} non-letter character${omittedCount === 1 ? "" : "s"} (${omittedPreview}). Kept "${clean || "nothing"}".`
        );
      } else if (clean.length > 0) {
        setSanitizeStatus(
          "is-active",
          `Accepted ${clean.length} letter${clean.length === 1 ? "" : "s"} (${clean.toUpperCase()}). Generating all matching words & meanings.`
        );
      } else {
        setSanitizeStatus("", "Waiting for letters — non-letter keys will be filtered out automatically.");
      }

      renderResults();
      scheduleExactLiveLookup(clean);
    }

    function showSanitizeWarning(msg) {
      clearTimeout(state.warningTimer);
      setSanitizeStatus("is-warning", msg);
      state.warningTimer = setTimeout(() => {
        if (state.letters.length > 0) {
          setSanitizeStatus(
            "is-active",
            `Accepted ${state.letters.length} letter${state.letters.length === 1 ? "" : "s"} (${state.letters.toUpperCase()}).`
          );
        } else {
          setSanitizeStatus("", "Waiting for letters — non-letter keys will be filtered out automatically.");
        }
      }, 2800);
    }

    function setSanitizeStatus(statusClass, text) {
      els.sanitizeStatus.className = "sanitize-status" + (statusClass ? " " + statusClass : "");
      els.sanitizeMessage.textContent = text;
    }

    function renderLetterTiles(letters) {
      els.letterTiles.innerHTML = "";
      if (!letters) {
        els.letterCountPill.classList.add("hidden");
        return;
      }

      const frag = document.createDocumentFragment();
      for (let i = 0; i < letters.length; i++) {
        const tile = document.createElement("span");
        tile.className = "letter-tile";
        tile.textContent = letters[i];
        frag.appendChild(tile);
      }
      els.letterTiles.appendChild(frag);
      els.letterCountPill.textContent = `${letters.length} letter${letters.length === 1 ? "" : "s"}`;
      els.letterCountPill.classList.remove("hidden");
    }

    function getMergedEntry(word) {
      const local = DICTIONARY.byWord[word];
      const live = state.apiCache[word] || state.dynamicEntries[word];
      if (!local && !live) return null;
      if (!live) return local;
      if (!local) {
        return {
          ...live,
          counts: DICTIONARY.getLetterCounts(word)
        };
      }

      // Merge unique definitions from offline + live dictionary
      const mergedMeanings = [...local.meanings];
      const existingDefs = new Set(local.meanings.map((m) => m.pos + "|" + m.definition.toLowerCase()));
      for (let i = 0; i < live.meanings.length; i++) {
        const m = live.meanings[i];
        const key = m.pos + "|" + m.definition.toLowerCase();
        if (!existingDefs.has(key)) {
          existingDefs.add(key);
          mergedMeanings.push(m);
        }
      }

      return {
        ...local,
        phonetic: live.phonetic || local.phonetic,
        audioUrl: live.audioUrl || "",
        posList: Array.from(new Set(local.posList.concat(live.posList))),
        meanings: mergedMeanings,
        source: "merged"
      };
    }

    function renderResults() {
      let items = [];

      if (state.showSavedOnly) {
        items = state.savedWords
          .map((w) => getMergedEntry(w))
          .filter(Boolean)
          .map((entry) => ({ ...entry, isExact: false, isFullAnagram: false }));
      } else {
        if (!state.letters) {
          els.emptyState.classList.remove("hidden");
          els.resultsMeta.classList.add("hidden");
          els.resultsList.innerHTML = "";
          showInspectorPlaceholder();
          return;
        }

        items = generateMatchingWords(
          state.letters,
          {
            mode: state.mode,
            minLength: state.minLength,
            pos: state.pos,
            sort: state.sort
          },
          state.dynamicEntries
        ).map((item) => {
          const enriched = getMergedEntry(item.word);
          return enriched
            ? { ...enriched, isExact: item.isExact, isFullAnagram: item.isFullAnagram }
            : item;
        });
      }

      els.emptyState.classList.add("hidden");
      els.resultsMeta.classList.remove("hidden");

      const totalMeanings = items.reduce((acc, w) => acc + w.meanings.length, 0);
      if (state.showSavedOnly) {
        els.resultsCountText.textContent = `Showing ${items.length} saved word${items.length === 1 ? "" : "s"} (${totalMeanings} meanings)`;
      } else {
        els.resultsCountText.textContent = `Found ${items.length} word${items.length === 1 ? "" : "s"} with ${totalMeanings} total meanings from "${state.letters}"`;
      }

      els.resultsList.innerHTML = "";

      if (items.length === 0) {
        const noMatch = document.createElement("div");
        noMatch.className = "empty-state";
        noMatch.innerHTML = state.showSavedOnly
          ? `<h3>No saved words yet</h3><p>Click the star icon on any word card to save it for quick review.</p>`
          : `<h3>No matching words for "${escapeHtml(state.letters)}"</h3><p>Try adding another letter, lowering the minimum length, or switching to <strong>All Words</strong> mode.</p>`;
        els.resultsList.appendChild(noMatch);
        showInspectorPlaceholder();
        return;
      }

      const frag = document.createDocumentFragment();
      for (let i = 0; i < items.length; i++) {
        frag.appendChild(createWordCard(items[i]));
      }
      els.resultsList.appendChild(frag);

      // Keep desktop inspector synced cleanly
      if (state.selectedWord) {
        const stillVisible = items.find((item) => item.word === state.selectedWord);
        if (stillVisible) {
          renderInspector(stillVisible, false);
        } else if (window.innerWidth >= 1024 && items[0]) {
          selectWord(items[0].word, false);
        }
      } else if (window.innerWidth >= 1024 && items[0]) {
        selectWord(items[0].word, false);
      }
    }

    function createWordCard(entry) {
      const card = document.createElement("article");
      card.className = "word-card" + (state.selectedWord === entry.word ? " is-selected" : "");
      card.setAttribute("tabindex", "0");
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `${entry.word}, ${entry.meanings.length} meanings`);

      const isSaved = state.savedWords.includes(entry.word);
      const previewMeanings = entry.meanings.slice(0, 3);

      const badgesHtml = [
        entry.isExact ? `<span class="badge badge-exact">Exact match</span>` : "",
        !entry.isExact && entry.isFullAnagram ? `<span class="badge badge-anagram">Full anagram</span>` : "",
        `<span class="badge badge-count">${entry.meanings.length} meaning${entry.meanings.length === 1 ? "" : "s"}</span>`
      ].join("");

      const posHtml = entry.posList
        .map((p) => `<span class="pos-pill">${escapeHtml(p)}</span>`)
        .join("");

      const previewHtml = previewMeanings
        .map(
          (m) =>
            `<li><span class="meaning-pos-inline">${escapeHtml(m.pos)}</span>${escapeHtml(m.definition)}</li>`
        )
        .join("");

      const moreCount = entry.meanings.length - previewMeanings.length;

      card.innerHTML = `
        <div class="card-top">
          <div class="word-title-wrap">
            <h3 class="word-title">${escapeHtml(entry.word)}</h3>
            ${badgesHtml}
          </div>
          <div class="card-actions">
            <button type="button" class="mini-icon-btn speak-btn" title="Pronounce word" aria-label="Pronounce ${escapeHtml(entry.word)}">&#128266;</button>
            <button type="button" class="mini-icon-btn save-btn ${isSaved ? "is-saved" : ""}" title="Save word" aria-label="Bookmark ${escapeHtml(entry.word)}">&#9733;</button>
          </div>
        </div>
        <div class="pos-pills">${posHtml}</div>
        <ol class="meanings-preview">${previewHtml}</ol>
        <div class="card-footer">
          <span>${moreCount > 0 ? `+${moreCount} more meaning${moreCount === 1 ? "" : "s"}` : "Inspect full entry & examples"}</span>
          <span aria-hidden="true">&#8594;</span>
        </div>
      `;

      card.addEventListener("click", (e) => {
        if (e.target.closest(".speak-btn")) {
          e.stopPropagation();
          pronounceWord(entry);
          return;
        }
        if (e.target.closest(".save-btn")) {
          e.stopPropagation();
          toggleSavedWord(entry.word);
          return;
        }
        selectWord(entry.word, true);
      });

      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectWord(entry.word, true);
        }
      });

      return card;
    }

    function selectWord(word, openSheetOnMobile) {
      state.selectedWord = word;
      const entry = getMergedEntry(word);
      if (!entry) return;

      // Update selected visual highlight without rebuilding entire grid
      const cards = els.resultsList.querySelectorAll(".word-card");
      cards.forEach((c) => {
        const title = c.querySelector(".word-title");
        c.classList.toggle("is-selected", title && title.textContent === word);
      });

      renderInspector(entry, openSheetOnMobile);
      enrichWordOnline(word);
    }

    function renderInspector(entry, openSheetOnMobile) {
      els.inspectorPlaceholder.classList.add("hidden");
      els.inspectorContent.classList.remove("hidden");

      // Group meanings by part of speech
      const grouped = new Map();
      for (let i = 0; i < entry.meanings.length; i++) {
        const m = entry.meanings[i];
        if (!grouped.has(m.pos)) grouped.set(m.pos, []);
        grouped.get(m.pos).push(m);
      }

      const isSaved = state.savedWords.includes(entry.word);

      let blocksHtml = "";
      grouped.forEach((senses, pos) => {
        const itemsHtml = senses
          .map((s) => {
            const ex = s.example ? `<div class="sense-example">"${escapeHtml(s.example)}"</div>` : "";
            const syns =
              s.synonyms && s.synonyms.length
                ? `<div class="synonym-list">${s.synonyms
                    .slice(0, 5)
                    .map(
                      (syn) =>
                        `<button type="button" class="synonym-chip" data-syn="${escapeHtml(syn)}">${escapeHtml(syn)}</button>`
                    )
                    .join("")}</div>`
                : "";
            return `<li><div class="sense-def">${escapeHtml(s.definition)}</div>${ex}${syns}</li>`;
          })
          .join("");

        blocksHtml += `
          <section class="pos-block">
            <h4 class="pos-block-title">${escapeHtml(pos)} (${senses.length})</h4>
            <ol class="sense-list">${itemsHtml}</ol>
          </section>
        `;
      });

      const sourceLabel =
        entry.source === "merged"
          ? "Enhanced with live dictionary meanings + offline lexicon"
          : entry.source === "live"
          ? "Fetched from live English dictionary"
          : "Instant offline dictionary (checking online for extra senses...)";

      els.inspectorContent.innerHTML = `
        <div class="inspector-header">
          <div>
            <h3 class="inspector-word">${escapeHtml(entry.word)}</h3>
            <div class="inspector-phonetic">${escapeHtml(entry.phonetic || "")} &middot; ${entry.meanings.length} meaning${entry.meanings.length === 1 ? "" : "s"}</div>
          </div>
          <button type="button" id="closeSheetBtn" class="close-sheet-btn" aria-label="Close meaning panel">&#10005;</button>
        </div>

        <div class="inspector-toolbar">
          <button type="button" id="inspectorSpeakBtn" class="chip-btn">&#128266; Pronounce</button>
          <button type="button" id="inspectorCopyBtn" class="chip-btn">&#128203; Copy meanings</button>
          <button type="button" id="inspectorSaveBtn" class="chip-btn">${isSaved ? "&#9733; Saved" : "&#9734; Save word"}</button>
        </div>

        <div class="inspector-source-note">${escapeHtml(sourceLabel)}</div>
        ${blocksHtml}
      `;

      document.getElementById("closeSheetBtn").addEventListener("click", closeMobileSheet);
      document.getElementById("inspectorSpeakBtn").addEventListener("click", () => pronounceWord(entry));
      document.getElementById("inspectorSaveBtn").addEventListener("click", () => toggleSavedWord(entry.word));
      document.getElementById("inspectorCopyBtn").addEventListener("click", (e) => {
        const text =
          `${entry.word.toUpperCase()} (${entry.meanings.length} meanings)\n` +
          entry.meanings.map((m, idx) => `${idx + 1}. [${m.pos}] ${m.definition}`).join("\n");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => {
            e.target.textContent = "Copied!";
            setTimeout(() => {
              e.target.innerHTML = "&#128203; Copy meanings";
            }, 1500);
          });
        }
      });

      els.inspectorContent.querySelectorAll(".synonym-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          const syn = sanitizeLetters(chip.getAttribute("data-syn") || "").clean;
          if (syn) {
            state.showSavedOnly = false;
            els.savedToggleBtn.setAttribute("aria-pressed", "false");
            setCleanedInput(syn, 0, "");
            closeMobileSheet();
          }
        });
      });

      if (openSheetOnMobile && window.innerWidth < 1024) {
        els.inspectorPanel.classList.add("mobile-open");
        els.sheetBackdrop.classList.remove("hidden");
      }
    }

    function showInspectorPlaceholder() {
      els.inspectorPlaceholder.classList.remove("hidden");
      els.inspectorContent.classList.add("hidden");
      closeMobileSheet();
    }

    function closeMobileSheet() {
      els.inspectorPanel.classList.remove("mobile-open");
      els.sheetBackdrop.classList.add("hidden");
    }

    function scheduleExactLiveLookup(clean) {
      clearTimeout(state.lookupTimer);
      if (!clean || clean.length < 2) {
        els.apiStatusText.textContent = "";
        return;
      }

      // If exact entered letters aren't yet in our offline dictionary, look it up online
      if (!DICTIONARY.byWord[clean] && !state.apiCache[clean]) {
        state.lookupTimer = setTimeout(() => {
          enrichWordOnline(clean, true);
        }, 420);
      }
    }

    async function enrichWordOnline(word, rerenderIfAdded) {
      if (!word || state.apiCache[word] || state.inflightFetches[word]) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        els.apiStatusText.textContent = "Offline mode — using built-in dictionary";
        return;
      }

      state.inflightFetches[word] = true;
      els.apiStatusText.textContent = `Checking live dictionary for "${word}"...`;

      try {
        const res = await fetch(API_BASE + encodeURIComponent(word));
        if (!res.ok) {
          els.apiStatusText.textContent = "";
          return;
        }
        const json = await res.json();
        const parsed = parseDictionaryApiPayload(word, json);
        if (!parsed) {
          els.apiStatusText.textContent = "";
          return;
        }

        // Persist compact cache (keep up to 150 words)
        const keys = Object.keys(state.apiCache);
        if (keys.length >= 150) {
          delete state.apiCache[keys[0]];
        }
        state.apiCache[word] = {
          word: parsed.word,
          length: parsed.length,
          phonetic: parsed.phonetic,
          audioUrl: parsed.audioUrl,
          posList: parsed.posList,
          meanings: parsed.meanings,
          source: "live"
        };
        if (!DICTIONARY.byWord[word]) {
          state.dynamicEntries[word] = parsed;
        }
        saveJsonStorage(STORAGE_KEYS.apiCache, state.apiCache);

        els.apiStatusText.textContent = `Loaded extra live meanings for "${word}"`;
        if (rerenderIfAdded || state.selectedWord === word) {
          renderResults();
          if (state.selectedWord === word) {
            const merged = getMergedEntry(word);
            if (merged) renderInspector(merged, false);
          }
        }
      } catch (_) {
        els.apiStatusText.textContent = "Offline dictionary active";
      } finally {
        delete state.inflightFetches[word];
      }
    }

    function pronounceWord(entry) {
      if (entry.audioUrl) {
        try {
          const audio = new Audio(entry.audioUrl);
          audio.play().catch(() => speakFallback(entry.word));
          return;
        } catch (_) {}
      }
      speakFallback(entry.word);
    }

    function speakFallback(word) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(word);
        utter.lang = "en-US";
        utter.rate = 0.95;
        window.speechSynthesis.speak(utter);
      }
    }

    function toggleSavedWord(word) {
      const idx = state.savedWords.indexOf(word);
      if (idx >= 0) {
        state.savedWords.splice(idx, 1);
      } else {
        state.savedWords.unshift(word);
      }
      saveJsonStorage(STORAGE_KEYS.saved, state.savedWords);
      updateSavedBadge();
      renderResults();
      if (state.selectedWord === word) {
        const entry = getMergedEntry(word);
        if (entry) renderInspector(entry, false);
      }
    }

    function updateSavedBadge() {
      els.savedCountBadge.textContent = String(state.savedWords.length);
    }

    function applyTheme(theme) {
      document.documentElement.setAttribute("data-theme", theme);
      els.themeIcon.innerHTML = theme === "dark" ? "&#9728;" : "&#9790;";
    }

    function loadSavedTheme() {
      try {
        const stored = localStorage.getItem(STORAGE_KEYS.theme);
        if (stored === "dark" || stored === "light") return stored;
      } catch (_) {}
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
        return "dark";
      }
      return "light";
    }
  }

  function loadJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJsonStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  return {
    sanitizeLetters,
    canFormWord,
    generateMatchingWords,
    parseDictionaryApiPayload
  };
});
