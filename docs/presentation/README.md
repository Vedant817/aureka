# AUreka prototype presentation

The editable PowerPoint, matching 22-page PDF and offline HTML viewer live in `../final/`. Start the 13-slide pitch in Slide Show mode. Slide 2 embeds the captioned v8 prototype film. Slide 7 opens four recorded journeys. Each returns to the same menu. Slide 13 links to the evidence and reference pages. The remaining nine slides are hidden during normal linear playback.

The diagrams, icons, bars and labels are editable PowerPoint objects. Two concept illustrations show the caller and a possible receiving agent. The six proof images are crops of the recorded prototype journeys (kept in `assets/`; the source takes were removed in the 19 Dec 2026 repository restructure). The film poster shows the secure keypad. The HTML and PDF editions show a still on slide 2. The prototype uses simulated banking data. The speech benchmark uses synthetic speech. A separate Hindi loopback on the Sarvam branch does not establish human caller quality.

## Rebuild on Windows

Requirements: Node, the repository's `playwright-core` dependency, desktop Microsoft PowerPoint and Python. The image files already exist locally, so rebuilding does not invoke any image, model or speech provider.

```powershell
node docs/presentation/build-deck.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File docs/presentation/build-native.ps1 -OutputName AUreka-v2-delivery
uv run --no-project --with pillow python docs/presentation/inspect-deck.py --stem AUreka-v2-delivery
node docs/presentation/build-viewer.mjs
node docs/presentation/check-viewer.mjs
```

The build script exports a draft PPTX, a PDF and full-size slide renders. Inspect every rendered slide before copying the verified files from `build/` into `../final/`. On this machine, `python docs/presentation/publish-deck.py` runs the installed presentation-skill package and geometry validators, checks that the original video is unchanged, publishes the three files and writes the validation receipt. Its validator paths require the presentation skill to be installed. `build/` and `renders/` are private working artifacts and stay out of Git. The committed receipt records delivered file hashes and check scope.
