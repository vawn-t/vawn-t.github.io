# Field Frequency: online radio

The dial represents a curated set of broadcast frequencies. It does not scan radio hardware. Radio Browser supplies station names and HTTPS stream URLs at runtime; the station UUIDs and FM frequencies live in `field-frequency/receiver.js` because the directory has no structured frequency field.

- 91.0 MHz: [VOV Giao thong in Hanoi](https://vov.vn/xa-hoi/ty-le-phu-song-khu-dan-cu-cua-dai-tnvn-dat-gan-99-114426.vov).
- 102.7 MHz: [VOV3](https://vov3.vov.vn/).

The page prefers native HLS playback and falls back to the vendored `hls.js` 1.7.5 light ES module (`dist/hls.light.min.mjs` and its `LICENSE` from the npm distribution). There is no server-side stream proxy.

Run `npm test -- tests/work-editions.spec.js` for directory-failure, tuning, and touch coverage. To verify live playback, serve the repo with `python3 -m http.server 4173 --bind 127.0.0.1`, open `/field-frequency/`, play both presets, and confirm that Stop and retuning stop the previous audio. The automated tests stub the directory; only the live check exercises the broadcasters' current endpoints.
