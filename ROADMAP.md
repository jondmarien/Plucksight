# Roadmap

What comes next for Plucksight, in this order. There are no dates, and the order can change.

What works today is in the [README](README.md). Notes for whoever builds one of these are in the [handoff](HANDOFF.md#open-tasks).

<p align="center">
  <img alt="A night road that is the neck of a guitar, from a cabin up to the moon. Next: a guitar version, better capos, and choosing the key by name. After that: triplets, hammer-ons, slides and bends, Intel and AMD graphics cards, testing and polish. Later, maybe: song details from the file, a desktop app, an Android app." src="docs/assets/roadmap.webp" width="720" />
</p>

## Next
1. **A guitar version of songs with hardly any guitar.** Today such a song gets its chords, with a picking and a strumming part made from them, but not its riff or melody. The plan is to take those from the piano, the synth or the voice and move them to the guitar. It will be marked as arranged for guitar, so nobody mistakes it for what was played. First comes a small trial, because our note model learned from guitars only.
2. **Better capos.** The app suggests the setup that is easiest to play. That adds a capo to some songs that have none, and misses many that have one. First comes a test with songs whose capo is known, then better suggestions.
3. **Choose the key by its name,** instead of counting semitones, and correct a key that the app got wrong. The recording stays in its own key, so the tab will not match it while you play along. That goes for YouTube playback too.

## After that
- **Triplets.** Rhythm is written in sixteenths today. A first half exists as a draft.
- **Hammer-ons, slides and bends.** First set by hand in the editor, then found by the app where it is right often enough. Needs the triplets.
- **Graphics cards from Intel and AMD.** Drafted, and never tried on a real card. AMD on Windows is not planned for now.
- **A round of testing and polish** through the whole app.

## Later, maybe
- **Title, artist, album and cover** read from the file you upload.
- **A desktop app:** one download that installs the rest by itself.
- **An Android app** on the same server.

## Tried, and stopped
- **More exact single notes with a full band.** Three changes looked good on the songs we worked with and did not hold up on 42 others, so none of them went in. With a band, trust the chords more than the single notes. [What we measured](docs/superpowers/plans/2026-12-26-next-tasks.md#accuracy-with-a-full-band).

## Not planned
These follow from the [rules of the project](AGENTS.md#rules-of-the-project):
- Prices, subscriptions or ads
- A public library of tabs, a feed, or public links to a tab
- A server of ours that you can sign up for
