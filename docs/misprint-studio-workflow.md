# Misprint Studio: design to preview

Scope: implement the [Misprint Studio design](https://app.subframe.com/348a99d30c22/canvas/7765d0ca-ba94-484d-b213-d20cf59da34b/edit?componentId=8751ede6-92c6-4984-b471-3446e783b9eb) on a standalone route. Leave the homepage and the other design pages alone.

1. Check the Subframe design at desktop and mobile widths. If the artwork changes, export the two ink paths separately into `misprint-studio/plates.svg`. Keep their original coordinates and the `620 390` view box; the blue path already includes the default visual offset.
2. Run `python3 -m http.server 4173 --bind 127.0.0.1` from the portfolio root, then open `http://127.0.0.1:4173/misprint-studio/`. Check both layers render, the blue crosshair remains visible over the artwork, and the proof precedes the notes on mobile.
3. Run `npm test -- tests/misprint-studio.spec.js`, then `npm test` for the full suite. Check drag and reset, keyboard nudges, and touch drag on a narrow viewport. Use the direct route for review; Type Break, Field Frequency, and Fieldwork are intentionally not linked until their web pages exist.
4. Capture the running page at desktop and mobile widths for review. Release is separate: obtain approval before committing or pushing. A push to `main` triggers GitHub Pages deployment.