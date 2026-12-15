const assert = require("assert");
const DICTIONARY = require("./dictionary.js");
const APP = require("./app.js");

// 1. Dictionary sanity checks
assert(DICTIONARY.entries.length > 500, "Dictionary should contain > 500 entries");
for (const entry of DICTIONARY.entries) {
  assert(/^[a-z]+$/.test(entry.word), `Invalid word characters: ${entry.word}`);
  assert(entry.meanings.length >= 1, `Word missing meanings: ${entry.word}`);
}

// 2. Letter-only sanitization tests (numbers, special chars, spaces, unicode/emojis omitted)
const s1 = APP.sanitizeLetters("t4a!p@e# 123$%^");
assert.strictEqual(s1.clean, "tape");
assert.strictEqual(s1.omittedCount, 11);

const s2 = APP.sanitizeLetters("H3LL0_W*R!D😊");
assert.strictEqual(s2.clean, "hllwrd");
assert(s2.omittedCount >= 6);

const s3 = APP.sanitizeLetters("12345!@#$%^&*()");
assert.strictEqual(s3.clean, "");
assert.strictEqual(s3.omittedCount, 15);

// 3. Word generation from letters (respecting letter counts)
const tapeWords = APP.generateMatchingWords("t4a!p@e#", { mode: "all", minLength: 2 });
const tapeWordSet = new Set(tapeWords.map((w) => w.word));
assert(tapeWordSet.has("tape"), "Should match exact word 'tape'");
assert(tapeWordSet.has("peat"), "Should match anagram 'peat'");
assert(tapeWordSet.has("pate"), "Should match anagram 'pate'");
assert(tapeWordSet.has("tea"), "Should match sub-word 'tea'");
assert(tapeWordSet.has("eat"), "Should match sub-word 'eat'");
assert(tapeWordSet.has("tap"), "Should match sub-word 'tap'");
assert(tapeWordSet.has("at"), "Should match 2-letter sub-word 'at'");
assert(!tapeWordSet.has("tent"), "Should NOT match word needing letters not in pool");
assert(!tapeWordSet.has("taps"), "Should NOT match word needing 's' not in pool");

// Verify exact match and full anagram flags
const exactEntry = tapeWords.find((w) => w.word === "tape");
assert.strictEqual(exactEntry.isExact, true);
assert.strictEqual(exactEntry.isFullAnagram, true);
assert(exactEntry.meanings.length >= 2, "'tape' should have multiple meanings");

// Verify duplicate letter count enforcement (one 't' cannot form a word with two 't's)
const tapWords = APP.generateMatchingWords("tap", { mode: "all", minLength: 2 });
assert(!tapWords.some((w) => w.word === "tart"), "Cannot form 'tart' from 'tap'");

// 4. Mode filters
const anagramsOnly = APP.generateMatchingWords("listen", { mode: "anagram" });
const anagramNames = anagramsOnly.map((w) => w.word);
assert(anagramNames.includes("listen"));
assert(anagramNames.includes("silent"));
assert(anagramNames.includes("enlist"));
assert(anagramNames.includes("tinsel"));
assert(anagramsOnly.every((w) => w.length === 6));

const exactOnly = APP.generateMatchingWords("l!i@s#t1e2n", { mode: "exact" });
assert.strictEqual(exactOnly.length, 1);
assert.strictEqual(exactOnly[0].word, "listen");

// 5. Part of speech filter & sorting
const verbsOnly = APP.generateMatchingWords("tape", { mode: "all", minLength: 2, pos: "verb" });
assert(verbsOnly.every((w) => w.posList.includes("verb")));

const alphaSorted = APP.generateMatchingWords("tape", { mode: "all", minLength: 2, sort: "alpha" });
for (let i = 1; i < alphaSorted.length; i++) {
  assert(alphaSorted[i - 1].word <= alphaSorted[i].word, "Alphabetical sort order violated");
}

// 6. Live API payload parser
const mockApiResponse = [
  {
    word: "light",
    phonetic: "/laɪt/",
    phonetics: [{ text: "/laɪt/", audio: "https://example.com/light.mp3" }],
    meanings: [
      {
        partOfSpeech: "noun",
        definitions: [
          { definition: "Visible electromagnetic radiation.", example: "Turn on the light." },
          { definition: "Understanding or enlightenment." }
        ],
        synonyms: ["illumination", "radiance"]
      },
      {
        partOfSpeech: "verb",
        definitions: [{ definition: "To ignite or illuminate." }]
      }
    ]
  }
];
const parsed = APP.parseDictionaryApiPayload("light", mockApiResponse);
assert.strictEqual(parsed.word, "light");
assert.strictEqual(parsed.meanings.length, 3);
assert.deepStrictEqual(parsed.posList, ["noun", "verb"]);
assert.strictEqual(parsed.audioUrl, "https://example.com/light.mp3");

console.log(`ALL TESTS PASSED! (${DICTIONARY.entries.length} offline dictionary words verified)`);
