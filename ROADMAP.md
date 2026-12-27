# Roadmap

What comes next for Plucksight, in this order. There are no dates, and the order can change.

What works today is in the [README](README.md). Notes for whoever builds one of these are in the [handoff](HANDOFF.md#open-tasks).

<p align="center">
  <img alt="A night road that is the neck of a guitar, from a cabin up to the moon. You are here: version 0.1.4. Done, in 0.1.4: working out a song again, and song details read from your file. Done, in 0.1.3: a guitar version of songs without a guitar, and choosing the key. Next: better capos, then triplets, then hammer-ons, slides and bends. After that: Intel and AMD graphics cards, telling parts apart that share their chords, testing and polish. Later, maybe: a desktop app, an Android app." src="docs/assets/roadmap.webp" width="720" />
</p>

## Done
What is finished stays here, the newest first.

### In 0.1.4
- **Title, artist, album and cover** read from the file you upload.
- **Work out a song again** with a newer version, without adding it a second time.
- **It notices a song that you already have,** also when the file has another name.

### In 0.1.3
- **A guitar version of songs with hardly any guitar.** The tab has what the other instruments or the singer play, moved to the guitar, with the bass of the chords. It is called "Arranged for guitar", so nobody mistakes it for what was played. This is a first version: we measured it on songs made by a program and not yet on real ones. Flutes, clarinets and voices are its weak spots.
- **Choose the key by its name,** and correct a key that the app got wrong. The recording and YouTube stay in their own key, so the tab will not match them while you play along.

## Next
1. **Better capos.** The app suggests the setup that is easiest to play. That adds a capo to some songs that have none, and misses many that have one. First comes a test with songs whose capo is known, then better suggestions.
2. **Triplets.** Rhythm is written in sixteenths today. A first half exists as a draft.
3. **Hammer-ons, slides and bends.** First set by hand in the editor, then found by the app where it is right often enough. Needs the triplets.

## After that
- **Graphics cards from Intel and AMD.** Drafted, and never tried on a real card. AMD on Windows is not planned for now.
- **Tell parts apart that share their chords.** The app finds the parts of a song by their chords, so a song on one loop is one long part, also when it clearly has a verse and a chorus. An AI can name them, and so can [SongFormer](README.md#verses-and-choruses-without-an-ai), which is large and off by default. This is about doing it for everybody: by what is sung, and by which instruments play.
- **A round of testing and polish** through the whole app.

## Later, maybe
- **A desktop app:** one download that installs the rest by itself.
- **An Android app** on the same server.

## Tried, and stopped
- **More exact single notes with a full band.** Three changes looked good on the songs we worked with and did not hold up on 42 others, so none of them went in. With a band, trust the chords more than the single notes. [What we measured](docs/superpowers/plans/2026-12-26-next-tasks.md#accuracy-with-a-full-band).

## Not planned
These follow from the [rules of the project](AGENTS.md#rules-of-the-project):
- Prices, subscriptions or ads
- A public library of tabs, a feed, or public links to a tab
- A server of ours that you can sign up for
