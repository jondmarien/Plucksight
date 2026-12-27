# Notes for the next tasks, 2026-12-26

For an agent that picks up one of the tasks in "Open tasks" of [HANDOFF.md](../../../HANDOFF.md). Several agents started on 2026-12-26 and were stopped after minutes, to save usage. Their drafts are on branches, **unfinished and reviewed by nobody**. What is written here was looked up or measured on that day, unless it says otherwise.

## Rules for all of them
- One branch and one draft pull request for each task. Merging on your own computer to test branches together is fine. **Jon does every merge on GitHub.**
- Work in rounds: research, find what is wrong today, build, let somebody else review, fix. Repeat until nothing important is open.
- Do not read or edit `.env` or `.env.example`: a deny rule covers both. If the example needs a line, give it to Jon.
- Never call `api.openai.com`.
- A change in `music/` is scored on GuitarSet before and after. On `main`: notes 0.862, chord root 0.833, same string 0.619, standard without capo 0.733.

## Accuracy with a full band
**Stopped by Jon on 2026-12-26. Do not tune the notes of whole bands any further.** Three changes were tried, none held up, and the app hears songs as it did before. What stays is the measure, with tests.

### Result on the held-out half
Notes as written in the tab, separated guitar, F1 within 100 ms, 30 seconds of each song. The rule was fixed before anybody scored these songs: a gain of at least 0.01 over both sets that is surely above 0, and no loss in either set.

| Change | `rwc`, 30 songs | `aam`, 12 songs | Both | |
| --- | --- | --- | --- | --- |
| Before | 0.424 | 0.572 | 0.466 | |
| 1. Hear left, right and middle of a wide guitar, keep what two of them hear | +0.0136 | 0 | +0.0097 | failed by 0.0003 |
| 2. Listen to all but the singer, the bass and the drums when the guitar is under 1 % of the energy | +0.0083 | -0.0078 | +0.0037 | failed |
| 3. Drop overtones only high up the neck | +0.0007 | +0.0011 | +0.0009 | failed |
| All three | +0.0215 | -0.0079 | +0.0131 | failed: `aam` got worse |

- **On the tuning half all three together had gained 0.040.** That is why there is a held-out half.
- **Nothing removes the notes that nobody played.** Rules and small classifiers on loudness, length, overtones and the other stems gained up to 0.009 on real recordings, and mostly by keeping more notes. Tuned on `aam`, they took `rwc` from 0.38 down to between 0.21 and 0.28.
- **The biggest loss is the separation.** On `aam`, tuning half, the same note model gets 0.79 from the true guitar and 0.45 from the separated one.
- Change 1 helped 21 real recordings and hurt 7. `aam` cannot show it, because its guitars are mono. If anybody comes back to it, test it on songs that were not used yet, and do not move the rule. The code is in the history: `a0d3c98`, `d4a1505` and `7723dac`, taken out again in one commit.
- Not finished when Jon stopped: the review of the code for the measure, and the time and memory for long songs.

### What the measure is
- `rwc.py`: real recordings made for research, labels by ear, CC BY-NC 4.0. Our beat and chord models were trained on these songs, so only the notes say much.
- `aam.py`: songs made by a program with samples of real instruments, exact labels, and the guitar on its own, CC BY 4.0. None of our models knows it, says the draft.
- `full_band.py`: 30 seconds of 60 and 24 songs, in a half for tuning and a half that is held out. It compares the mix, the separated guitar and the true guitar. `remote_zip.py` fetches single songs, so it takes about 1 GB and not the whole sets.
- Separating 30 seconds took 7 to 8 s on 4 processor cores.

### First results, 2026-12-26
The app as it is on `main`, without Plucky, on 30 seconds of real recordings from `rwc`, all 30 songs of the tuning half.

| | Score |
| --- | --- |
| Chord root, as written in the tab | 0.86 |
| Beats F1 | 0.99 |
| Notes heard in the separated guitar, F1, within 50 ms | 0.31 |
| The same within 100 ms | **0.39** |
| Notes as written in the tab, within 100 ms | 0.38 |
| Best and worst song, within 100 ms | 0.69 and 0.05 |

- **For a real band the app is good for chords and playing along, and weak for single notes.** The 0.79 in the older notes comes from a made-up band that is much easier.
- **Chords and beats are flattered:** both models were trained on these songs.
- **Use 100 ms.** An older note here said that the labels are 20 to 160 ms late and that one song is an octave off. Both were wrong: measured from the sound, 28 of 30 songs are within 20 ms. Most songs have two to six guitars, and we write one part.
- Of 6823 notes we heard, 50 % are the guitar's, 13 % are played by another instrument, and 37 % are in no label at all. About a sixth of those are probably gaps in the labels. Many real notes are missed too.

**Tried and dropped: [dettato](https://github.com/kobimusic/dettato),** a small model for all instruments (Apache-2.0). On 5 songs, within 50 ms:

| | `aam`, 3 songs | `rwc`, 2 songs |
| --- | --- | --- |
| Now: separated guitar and guitar-gaps | 0.46 | 0.25 |
| dettato on the separated guitar | 0.42 | 0.26 |
| dettato on the whole song, its guitar tracks | 0.30 | 0.17 |
| Only notes that both hear | 0.51 | 0.28 |

It finds nearly everything and invents a lot, knows no strings, and needs about 2 s for each second of music on 4 cores. As a filter it helped a little. Jon stopped it there. [MuScriptor](https://huggingface.co/MuScriptor/muscriptor-large) (weights CC BY-NC 4.0) was not tried. Large chat models such as MiniMax or Tencent's Hy take no sound at all.

## A guitar version of songs without a guitar
**A first version is built. Jon has to hear it on real songs before anybody builds more.** Jon hoped the app would turn any song into guitar tabs, also one with almost no guitar in it. In one of Jon's songs "Original" had 57 notes in 4 minutes, in 16 of 86 bars.

How it works (`music/for_guitar.py`, chosen in `AnalysisPipeline._notes`):
1. If the guitar has notes in less than a quarter of the song, the note model hears the recording without singer, bass and drums. If there is little in that too, it hears the singer.
2. The part moves by whole octaves to where most of it fits between E3 and E5. Each chord gets its bass note, unless something low sounds there.
3. The first version of the tab is then called "Arranged for guitar" instead of "Original". The name is all that marks it, also after a change of the tuning, and "About this song" explains it.

**Measured** on 30 seconds of 24 songs of `aam` that have no guitar, with exact labels. Notes in the finished tab against what all instruments play, within 100 ms, in any octave:

| | F1 | Melody notes found |
| --- | --- | --- |
| 12 songs that were looked at while building, chords and beats from the labels | 0.75 | 0.77 |
| The same, as the app was before, when the guitar track is empty (it hears the whole mix) | 0.72 | 0.74 |
| The same, as the app was before, when the guitar track has a trace of something | **0.08** | 0.03 |
| 12 other songs through the whole app, with its own beats and chords | 0.73 | 0.60 |
| The same tabs with their pitches shuffled | 0.28 | |

- **So the gain is for songs with a trace of guitar,** such as Jon's. A song with none was already written down from the whole mix, only without saying so.
- The rule fires for 11 of the 12 other songs. In the last one the separation took a pan flute for a guitar.
- It never fires for 84 clips of bands with a guitar and 60 of GuitarSet. Those clips were chosen where the guitar plays, so a whole song with only a short solo may be arranged.
- **Weak:** flutes and clarinets, of which it often finds under a fifth. Voices: on 29 real recordings the note model gets an F1 of 0.46 in any octave, and `pyin` of librosa 0.39.
- **Not tried:** a real song, Plucky's check of such a song, a GPU, and whether it is good to play. These songs are made by a program.
- Demucs keeps one more sound for this. That was measured before as 2240 MB instead of 1905 MB for 15 minutes.

## A test for capos
**After the guitar version.** The app does not detect a capo. `starting_setup` in `music/suggest.py` takes the setup that is easiest to play.

- **We cannot measure capos yet.** Nobody used one in GuitarSet, and the app still starts 16 of 60 takes with a capo or another tuning. An app that never suggests one would score 100 % there and fail every song that needs one.
- **Checked against chord pages on 2026-12-26:** four of Jon's songs. The app chose standard tuning without a capo for all four. The pages for three of them list no capo. For the fourth one lesson lists none, and another site suggests fret 2. The songs left to doubt are in keys such as F# and Ab.
- **No ready model or dataset was found.** A [study of 2024](https://dl.acm.org/doi/fullHtml/10.1145/3660570.3660574) tells tunings apart by sound. It could not be opened, so whether it has capo labels and public data is not known.

**Songs with a known capo, from Jon.** Key, capo and shapes fit each other in all eight. Whether the record was played like that was looked up for three only: Jolene, Hallelujah and Free Fallin'. "Chords alone" is what `suggest` and `starting_setup` make of the main chords, all equally long and without any notes. That is a first look, not a result.

| Song | Known capo | Main shapes | Chords alone: starts with | Known capo among the 3 suggestions |
| --- | --- | --- | --- | --- |
| Landslide | 3 | C, G/B, Am7 | none | yes, first |
| Let Her Go | 7 | F, C, G, Am | none | no |
| Here Comes the Sun | 7 | D, G, A7 | none | no |
| Jolene | 4 | Am, C, G | **4** | yes, first |
| Wonderwall | 2 | Em7, G, Dsus4, A7sus4 | none | yes, second |
| Fast Car | 2 | C, G, Em, D | none | yes, second |
| Hallelujah | 5 | G, Em, C, D | none | yes, third |
| Free Fallin' | 1 or 3 | E, Asus2, Bsus4, or D, Dsus4, A | none | yes |

- **So the app also misses capos, and not only adds them:** 1 of 8 right. Always starting without a capo would not help here.
- **Chords cannot find a capo at fret 7** when the song has easy open chords without one. Only the notes can: how low they go, and which strings ring open.
- Free Fallin' was recorded with several guitars, and both capos sound the same. Count either as right.
- Songs without a capo to go with them: the four of Jon's above.

**The whole app on four of them,** added by Jon on 2026-12-26 with the note model of today:

| Song | Known capo | The app starts with | Lowest note, as a fret of the low E string | Notes below the known capo |
| --- | --- | --- | --- | --- |
| Landslide | 3 | **3** | 3 | none |
| Wonderwall | 2 | none, and 2 is not among its suggestions | 2 | none |
| Let Her Go | 7 | none, and 7 is not among its suggestions | 0 | 4 % |
| Here Comes the Sun | 7 | none, and 7 is not among its suggestions | 0 | 4 % |

"Lowest note" leaves out the lowest 1 % of the notes. What the app starts with is worked out from the saved suggestions, because Jon set some capos by hand.

- **The lowest note is a good clue, not a proof.** It gives the right capo for Landslide and Wonderwall. It is wrong for the two at fret 7, probably because of notes from other instruments. In songs without a known capo it would point to fret 2 for `backwoods` and fret 8 for another one, only because nobody played lower.
- Jon: with the capo set by hand the tab is close, but not all right.
- **Chords lose their colour.** The chord sheet for Wonderwall has Em7, G, Dsus4, A7sus4. The app writes Em, G, D, A from bar 17 on, and mostly Em and G before that. These four chords share their two highest notes, which may be why. Let Her Go has Fmaj7 on the sheet and F in the app. The GuitarSet score counts only the root and major or minor, so it does not see this.
- Still to add: Jolene, Fast Car, Hallelujah, Free Fallin'.

Steps:
1. Build a test: 20 to 30 songs with a known setup, about half with a capo. Tune on some, test on the rest. **Jon can help with songs that are surely played with a capo.** Chord pages are good for a check, but often wrong. Keep tabs and lyrics out of the repository.
2. Try a safer start: standard tuning without a capo, and offer the capo as easier. That costs one click in songs that need one.
3. Look for evidence in the notes, such as the lowest one. In `ghost` 49 notes are a low Eb, below the lowest string of standard tuning. A half step down and drop D with capo 1 both reach it, so this alone does not always decide.

**`backwoods`:** Jon said twice on 2026-12-26 that it is correct. The copy in the app is a half step down, set after the first analysis, so we take that as the right setup. An older note said the opposite, perhaps because the guitar was not retuned then. If a half step down is right, `starting_setup` chose wrong here: it scored 73.7 against 67.4 for standard, and only a lead of more than 8 counts. One song is no reason to change that number. Put it into the test.

Jon finds `ghost` a bit off. That copy was made with the old note model, so add the song again before looking for a bug.

## Change the key
**Built, as Jon decided on 2026-12-26:**
1. **Pick a key by its name:** "Play it in" in the dialog "Tuning, capo and key". It sets the transposition to the shortest way there. The dialog says that the recording and YouTube stay in their own key.
2. **Correct a key that was found wrong:** "Key" in "About this song". It is the edit `setKey`, changes the name only, and can be undone.

**Not now:** moving the recording too. The player changes the tempo with `preservesPitch` of the browser, and that cannot change the pitch. It needs a library, whose licence has to be checked, or a second version of each track made by the worker. YouTube playback cannot do it at all.

## Triplets
**Branch `feat/triplets`.** It has the worker's half and a measure for rhythm. **It must not go to `main` like this:** the score writer still snaps to 15 ticks, and an eighth of a triplet has 320, so the app would show ties of 1/256 notes.

How it works: each beat asks how much likelier its notes are on thirds than on sixteenths, and the best path through the whole song weighs that against the price of a triplet and of changing. A beat without its first third counts as swing and stays straight.

| `--takes 60 --rhythm` | Before | Draft |
| --- | --- | --- |
| Notes written, F1 | 0.862 | 0.864 |
| Same string, worst tenth | 0.275 | 0.269 |
| **As in the app:** triplet beats found, players 00-02 | 0.408 | 0.540 |
| **As in the app:** triplet beats found, players 03-05 | 0.677 | 0.677 |
| **As in the app:** false triplet beats in straight songs, 00-02 and 03-05 | 0 and 0 | 0.6 % and 1.0 % |
| With the labelled beats: triplet beats found, players 03-05 | 0.677 | 0.824 |

The limits were chosen on players 00 to 02, so 03 to 05 are the honest half. **There, the app gains nothing yet, and false triplets appear.** With the right beats it does gain, so wrong beats are what holds it back. Several of the false ones come from a wrong tempo; `01_Rock1-130-A_solo` has 5 with the right one: look at it first.

Left to do, in this order:
1. **`packages/score`.** A quarter beat is in thirds when something in it starts or ends on a multiple of 160 that is not one of 120. Only such beats: cut at the quarter lines, and write everything in them, rests too, with `{tu 3}`. All other beats go through today's code. Prove that the alphaTex of the demo song stays the same byte for byte. alphaTab groups tuplets by itself, so test where groups start, not only the ticks. Put thirds into `test/random-song.ts`.
2. **The coach.** `notation.ts` writes 320 ticks as `1.33` and reads 319, which it refuses. Snap to the nearest multiple of 160 within 2 ticks, and tell the prompt how to write a triplet.
3. **The measure.** "Labels alone" covers 360 takes and the other columns 60, so they do not compare. False triplets are not counted in swing songs yet. A made-up case with known triplets, from the demo's synthesizer, is missing.
4. `docs/research/2026-12-26-triplets.md`, which `quantize.py` points to and which does not exist. Screenshots before and after.

Traps: do not decide by `tick % 240`, because half sixteenths (120) are allowed and stored. Do not change the demo song or its recordings. The schema needs no change.

## Hammer-ons, slides and bends
**Not started.** Needs the finished triplets, because both change how notes are put on the grid.
1. **By hand first:** set and remove a technique in the note editor (`note-editor.tsx`, `packages/score/src/edits.ts`, the edit schema, undo in `inverse.ts`). The schema and the alphaTex writer know techniques already, but the worker always writes `null` and nobody can set one. Offer only what is possible there: a hammer-on needs a lower note before it on the same string.
2. **Then found by the worker.** Jon's bar: about 80 % precision on recordings that were not used for choosing limits. What does not reach it stays by hand, and the report says so. GuitarSet has the pitch of every string over time (`pitch_contour`), which shows bends and slides. It has no labels for hammer-ons.

## Graphics cards from Intel and AMD
**Branch `feat/intel-amd-gpus`.** It has the extras `xpu` and `rocm` in `pyproject.toml` with their lock, and tests. **The code for the tests is missing, so `test_device.py` fails on purpose.** The lock resolves everywhere, and what `cpu` and `cuda` install is the same as before, down to the hashes.

What we know:
- **Intel:** torch 2.16.0 and torchaudio 2.11.1 as `xpu`, for Windows and Linux. The real build was installed once without a card: it says so and does not crash. PyTorch names Arc A and B cards, Core Ultra with Arc graphics and Data Center Max. Old UHD and Iris Xe graphics are not on the list and must not get this build.
- **AMD on Linux:** torch 2.16.0 for ROCm 10.2, from PyTorch's own index. Never installed by us. That index has no torchaudio that fits, so the lock takes the CPU one; nobody has tried the two together. An RX 6700 XT or 6600 is in no build.
- **AMD on Windows: leave it on the processor.** AMD's own build is for torch 2.15, and ours is pinned to 2.16.
- PyPI has tiny packages called `rocm` and `rocm-sdk-core` that are something else. Keep them pinned to PyTorch's index.

Left to do:
1. `models/device.py`: `xpu` and `rocm`. ROCm is called `cuda` inside PyTorch, and `torch.version.hip` tells them apart. Try one small calculation in a child process at the start, because a bad driver can end the whole program. If it fails: the processor, and one readable line.
2. `scripts/setup.ts`: find the card, NVIDIA first. On Windows ask PowerShell (`Get-CimInstance Win32_VideoController`), because `wmic` is gone. A Ryzen processor also shows a small AMD graphics unit: that is no reason for ROCm.
3. Compose files for `/dev/dri` and `/dev/kfd`. Use the number of the `render` group, not its name.
4. **A short test script for people with such a card:** each model on the card and on the processor, with seconds and whether the notes agree. No names or paths in its output.
5. `lv_chordia` calls `.cuda()` itself, so it stays on the processor with Intel.

Say "untested on a real card" everywhere until somebody has run it.

### Where to get a card for a test
Looked up on 2026-12-26, nothing tried. Student offers need somebody who still studies.

| Card | First choice | Good to know |
| --- | --- | --- |
| NVIDIA | [Kaggle](https://www.kaggle.com/docs/notebooks) | Free, about 30 hours a week, only for non-commercial use. [Modal](https://modal.com/pricing) gives US$30 a month and wants a payment method |
| Intel | [Intel AI PC Cloud](https://www.intel.com/content/www/us/en/developer/articles/guide/ai-pc-cloud-quick-user-guide.html) | Free, but only with an address of a company or university, and up to 48 hours to wait. Paid: [phoenixNAP](https://phoenixnap.com/bare-metal-cloud/pricing), about US$2.50 an hour |
| AMD | [Radeon Cloud](https://amd-aim.github.io/radeon-cloud-docs/guides/login/) | We could not confirm how much is free. [AMD's developer credit](https://www.amd.com/en/developer/resources/cloud-access/amd-developer-cloud.html) is US$100 for 30 days, and many were refused lately. Ask for it only once the test script is ready |

A rented container shows that the models run. It does not show that our Docker files hand the card over: that needs a whole machine.

## Test the whole app and polish it
**Not started, and best done last,** when the big branches are in. Three testers were stopped before they had confirmed a single problem, so there is no list. Go through:
- **Desktop:** every way to add a song, player, trainer, editing with undo, tuning, export, print, a second account, no network, reload in the middle.
- **Phone and accessibility:** 360 and 390 px, landscape, zoom of 200 %, keyboard only, contrast, screen reader names, light and dark.
- **Server:** each route with somebody else's account, broken and silent files, a restart during a job, backup and restore, 500 songs.
- The worker once with the real models on the demo's recordings.

## The demo
[Pull request 48](https://github.com/jondmarien/Plucksight/pull/48) is on `main` and has the link preview, a new home page and a tour. Do not build those again. Look only for what is missing: `robots.txt`, `sitemap.xml`, a canonical link, what a phone shows before the scripts have loaded (2.6 s of nothing on a slow one, measured before that pull request), keyboard and contrast. Then check the preview with a real post.
