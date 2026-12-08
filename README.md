# Miss Mo — Dictation Quest

[Open the games](https://momangyee.github.io/Miss-Mo/)

The editable React source and the separate Firebase configuration are in `source/`. To rebuild, run `npm ci` and `npm run build:pages` inside `source/`; copy the resulting `source/publish/index.html` to the repository root.

# Dictation Quest — Primary 6

Three colourful Dictation 3 practice games, with a ten-word spelling bonus for Part B.

## Play

Enter a player nickname and class code, then choose a quest. Use the same nickname and class code each time to find your previous results. The default class code is `P6-DICT3`.

- **Part A:** spell one missing word from each of the 18 original phrases. Listen to the phrase using the browser's English voice when available.
- **Part B:** drag 14 words into the festival passage. The bonus round practises ten spelling words from the original Part B passage.
- **Part C:** drag 22 words into the four recitation sentences.

Drag a word into a gap, or tap a word and then tap a gap. Tap a placed word to return it. Repeated words such as `Christmas` have separate tiles and can be used interchangeably.

Every completed round shows final accuracy, correct-answer count, elapsed time and a word review. Each round has its own class leaderboard. Best accuracy ranks first, and a faster time breaks a tie. My progress shows past attempts and an accuracy chart.

## Hosting and results

The game page is prepared for **GitHub Pages**. Its HTML file includes the game code, styles, content and icon, so there are no external script or stylesheet downloads. The shared class leaderboard and pupil progress use the new, separate Firebase project **`moman-dictation-quest-26`**. Existing Firebase projects are not used by this game.

Internet access is needed for shared results. If a completed attempt cannot upload, it is retained in that browser and the result screen offers **Retry upload**. Clearing browser data removes device-only results and remembered player details. Use a nickname rather than a pupil's full name: class leaderboards are shared, and someone who knows a class code can view its results.

This is the public practice game. A private teacher hub is a future addition and is **not implemented** here.

## Content sources

The content comes from the supplied `Dict 3_Pupils.docx`, `Dict 3 Part B_Fill in the blanks.docx` and `Dict 3 Part C_Fill in the blanks.docx`. The original Word documents remain unchanged.

The B and C worksheets each repeat their exercise twice; the game includes one copy. The B sentence `people ___ their homes` uses the supplied word-bank choice `clean`. The full pupils' passage also contains `decorate`, which could fit that adapted sentence. Source forms such as `colorful`, `Turkey` and `fourteen-year-old` are retained.

The ten Part B spelling words are **traditional, crowded, fortune, heartwarming, reunion, relatives, dragon, admire, mooncakes** and **lanterns**.

## Build and publish

This source project uses React, Vite, TypeScript and the Firebase web SDK.

```text
npm install
npm run build:pages
```

The self-contained page is written to `publish/index.html`, with this README and a `.nojekyll` file. Upload the contents of `publish` to a GitHub Pages repository. Source code and Firebase backend configuration remain in this project directory.

The packaging script checks that JavaScript has no unresolved imports or dynamic chunks and that the HTML has no separate script, stylesheet or icon dependencies. Firebase API connections for shared results remain necessary when playing online.

## Checking changes

Build checks include TypeScript compilation and the packaging assertions. Test games with a separate QA class code and nickname; QA attempts should not be entered into a pupil's class leaderboard. Backend rule testing and deployment status should be assessed separately from these frontend build checks.
