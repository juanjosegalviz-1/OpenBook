# meSpeak / eSpeak vendor bundle

This folder contains the offline speech engine used by `audio-export.js`.
No CDN, network request, Worker, AudioContext or build step is involved at runtime.

## Origin

- Project: **meSpeak 2.0.7** by Norbert Landsteiner, based on eSpeak and speak.js.
- Official page / download: <https://www.masswerk.at/mespeak/> (zip: <https://www.masswerk.at/mespeak/mespeak.zip>)
- Retrieved: 2026-12-13.
- Authoritative npm package with the same eSpeak engine and voice data (older
  meSpeak 1.9.6 wrapper): `mespeak@2.0.2`
  (`https://registry.npmjs.org/mespeak/-/mespeak-2.0.2.tgz`, author Norbert Landsteiner, GPL).

SHA-256 of the unmodified official files used here:

| File | SHA-256 |
| --- | --- |
| mespeak-core.js | 0945233A22CCBBCAB2FD70607CB03605002EEF16C00CCE1C1C9617D46BBE0189 |
| src/mespeak-core.full.js | 844A53DBDBD3517B87EC8679D5C7B21556589FFD2172257C21A8B02916AB84BB |
| License.txt | BEB04D05DB4479E65F34D79FD10BD5C36CF9DA142A2626E67746B6C646F582DA |

The shipped `mespeak-core.js` is the official minified core with one
documented change; see `src/openbook-loadVoiceData.patch`. The unmodified
full source is included at `src/mespeak-core.full.js` for GPL compliance.

## License

meSpeak incorporates eSpeak. **Both are licensed under the GNU General Public
License, version 3.** The license text distributed with meSpeak is in
`LICENSE.txt`; `COPYING` is the canonical full GPLv3 text from
<https://www.gnu.org/licenses/gpl-3.0.txt> (including the "How to Apply"
appendix).

Distributing this bundle together with the rest of OpenBook makes the combined
distribution subject to the GPLv3. Keep `LICENSE.txt`, `src/mespeak-core.full.js`,
`src/openbook-loadVoiceData.patch` and this notice together with the shipped
scripts, and make the corresponding source available as GPLv3 requires.

## Files

- `mespeak-core.js` -- patched official core. Exposes `window.meSpeakCore`,
  including the added `loadVoiceData(voiceObject)` method. The eSpeak configuration
  data is embedded in this file, so no `mespeak_config.json` request is needed.
- `voices/*.js` -- voice modules converted from the official voice JSON files.
  Each registers itself in `window.__openbookMespeakVoices`; nothing is fetched.
- `LICENSE.txt` -- full GPLv3 text and the eSpeak licensing note.
- `COPYING` -- canonical GPLv3 text (GNU, includes the "How to Apply" appendix).
- `src/mespeak-core.full.js` -- official unmodified full source.
- `src/openbook-loadVoiceData.patch` -- exact modification applied to the core.

## Voice coverage

| Key | meSpeak voice_id | Language |
| --- | --- | --- |
| `es` | `es` | Spanish (Spain) |
| `es-la` | `es-la` | Spanish (Latin America) |
| `en` | `en/en` | English (British) |
| `en-us` | `en/en-us` | English (United States) |
| `fr` | `fr` | French |
| `de` | `de` | German |
| `it` | `it` | Italian |
| `pt` | `pt` | Portuguese (Brazil) |
| `pt-pt` | `pt-pt` | Portuguese (Portugal) |

## Runtime notes

- The engine is ~1.5 MB (minified) and is loaded lazily on the first export.
- Only the voice module for the requested language is loaded (8 KB to 115 KB).
- eSpeak's output is PCM WAV, 22050 Hz, mono, 16-bit.
- The engine restarts itself every 80 synthesis calls to work around an
  Emscripten filesystem bug; this is upstream behavior.
- `audio-export.js` enforces its own limits (fragments, characters, output bytes)
  and never uses XHR/fetch, so it works from `file://`.
