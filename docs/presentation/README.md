# AUreka idea presentation

The PowerPoint in `../final/AUreka-submission-deck.pptx` is the primary deliverable. Its text, diagrams, icons and navigation are native PowerPoint objects. The only raster artwork is the two clearly labelled concept illustrations. The matching PDF includes all 21 slides.

Start Slide Show mode for the 13-slide pitch. Slide 2 embeds the narrated concept animation (`AUreka-explainer.mp4`, 2 min 19 s, captions matching the narration). Slide 7 opens four optional journey slides, each with a return link. The closing slide opens the source page, which also links to historical evidence, audit design and all 18 proposed improvement areas. The eight supporting slides stay hidden during ordinary linear playback. PowerPoint's editing view still exposes them normally.

The standalone HTML file is an optional viewer of the rendered deck with matching navigation, an overview and presenter notes. It does not replace the editable PPTX. The embedded animation in slide 2 plays in PowerPoint; the HTML viewer shows its poster frame. The earlier 24-second walkthrough MP4 remains unchanged.

## Design and evidence

AU-inspired purple and orange, a warm paper background and Arial typography define the presentation. The main slides tell the idea story. The appendix holds detail and carefully dated evidence. Proposed journeys and the 2.0-second latency target are not implementation or measured business results.

`assets/illustration-provenance.json` records the built-in image-generation prompts and identifies the pictures as conceptual scenes rather than real AU customers or staff. All factual source links are in the native speaker notes and source slide. The revised idea document remains the source for scope, all 18 needs and six corrections.

The presentation skill's Spaces import and bundled Artifact Tool runtime were unavailable in this session. The editable local fallback uses native desktop PowerPoint automation. It does not depend on private provider scratch scripts or require an application server.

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
