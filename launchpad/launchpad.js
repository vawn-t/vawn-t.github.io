import { createLaunchpadAudio } from './audio.js';
import { presets } from './presets.js';

const instrument = document.getElementById('instrument');
const presetPicker = document.getElementById('preset');
const transport = document.getElementById('transport');
const guestClip = document.getElementById('guest-clip');
const guestTrackSelected = () => presetPicker.value === 'animals';
const guestClipPlayer = document.getElementById('guest-clip-player');
const soundStatus = document.getElementById('sound-status');
const readout = document.getElementById('readout');
const trackName = document.getElementById('track-name');
const trackInfo = document.getElementById('track-info');
const layoutPicker = document.getElementById('layout-picker');
const slideLayout = document.getElementById('slide-layout');
const gridLayout = document.getElementById('grid-layout');
const slideSurface = document.getElementById('slide-surface');
const padGrid = document.getElementById('pad-grid');
const noteStrip = document.getElementById('note-strip');
const noteBank = document.getElementById('note-bank');
const noteButtons = [...noteStrip.querySelectorAll('[data-note]')];
const bankOffsets = { bass: 4, lead: 8, chord: 12 };
const phone = window.matchMedia('(max-width: 820px) and (pointer: coarse)');
const pads = [...instrument.querySelectorAll('[data-pad]')];
const lamps = [...instrument.querySelectorAll('[data-beat]')];
const hotkeys = new Map(pads.map(pad => [pad.getAttribute('aria-keyshortcuts').toUpperCase(), pad]));
const audio = createLaunchpadAudio();
const flashes = new Map();
let preset = presets[presetPicker.value] ?? presets.festival;
let loopRequested = false;
let soundReady = false;
let soundRevision = 0;
let preferSlide = true;
let stroke = null;
let ignoreStripClick = false;

function renderPreset() {
  const guest = guestTrackSelected();
  guestClip.hidden = !guest;
  trackName.textContent = guest ? 'Animals' : preset.name;
  if (guest) {
    transport.setAttribute('aria-controls', 'guest-clip-player');
    transport.setAttribute('aria-expanded', 'false');
  } else {
    transport.removeAttribute('aria-controls');
    transport.removeAttribute('aria-expanded');
  }
  trackInfo.textContent = guest ? 'Martin Garrix / First drop / 1:53-2:30' : `${preset.genre} / ${preset.bpm} BPM. ${preset.description}`;
}

function lightBeat(beat) {
  for (const lamp of lamps) lamp.classList.toggle('is-lit', Number(lamp.dataset.beat) === beat);
}

function stop(message) {
  guestClipPlayer.replaceChildren();
  guestClipPlayer.hidden = true;
  if (guestTrackSelected()) transport.setAttribute('aria-expanded', 'false');
  soundRevision += 1;
  stroke = null;
  loopRequested = false;
  soundReady = false;
  audio.stop();
  lightBeat(-1);
  for (const [pad, timer] of flashes) {
    clearTimeout(timer);
    pad.classList.remove('is-hit');
  }
  flashes.clear();
  transport.textContent = guestTrackSelected() ? 'Play drop' : 'Play backing loop';
  soundStatus.textContent = message;
}

function openGuestClip() {
  const frame = document.createElement('iframe');
  frame.src = 'https://www.youtube.com/embed/DuFUtL8zUAk?start=113&end=150&autoplay=1';
  frame.title = 'Animals by Martin Garrix, first drop';
  frame.allow = 'autoplay; encrypted-media; picture-in-picture';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  guestClipPlayer.replaceChildren(frame);
  guestClipPlayer.hidden = false;
  transport.setAttribute('aria-expanded', 'true');
  transport.textContent = 'Stop';
  soundStatus.textContent = 'Drop player open. Use the YouTube link if the clip cannot play here.';
}

function unavailable() {
  stop('Sound could not start. Tap a pad to try again.');
}

async function hit(pad, index = Number(pad.dataset.pad)) {
  const revision = soundRevision;
  const name = pad.getAttribute('aria-label') || pad.textContent;
  try {
    await audio.unlock();
    if (revision !== soundRevision) return;
    audio.hit(index, preset);
    if (!soundReady && !loopRequested) soundStatus.textContent = 'Sound on. Play any pad.';
    soundReady = true;
    readout.textContent = `Last hit: ${name}`;
    pad.classList.add('is-hit');
    clearTimeout(flashes.get(pad));
    flashes.set(pad, setTimeout(() => {
      pad.classList.remove('is-hit');
      flashes.delete(pad);
    }, 125));
  } catch {
    if (revision === soundRevision) unavailable();
  }
}

transport.addEventListener('click', async () => {
  if (loopRequested || !guestClipPlayer.hidden) {
    stop('Stopped. Play any pad to keep jamming.');
    return;
  }
  if (guestTrackSelected()) return openGuestClip();
  const revision = soundRevision;
  loopRequested = true;
  transport.textContent = 'Stop';
  try {
    await audio.unlock();
    if (revision !== soundRevision) return;
    audio.start(preset, step => lightBeat(Math.floor(step / 4)));
    soundReady = true;
    soundStatus.textContent = `Playing ${preset.name}. Play the pads over the beat.`;
  } catch {
    if (revision === soundRevision) unavailable();
  }
});

presetPicker.addEventListener('change', () => {
  preset = presets[presetPicker.value] ?? presets.festival;
  stop(guestTrackSelected() ? 'Animals selected. Press Play drop or play a pad.' : `${preset.name} selected. Press Play backing loop or play a pad.`);
  renderPreset();
});

for (const pad of pads) pad.addEventListener('click', () => hit(pad));

function renderLayout() {
  const showSlide = phone.matches && preferSlide;
  stroke = null;
  layoutPicker.hidden = !phone.matches;
  slideSurface.hidden = !showSlide;
  padGrid.hidden = showSlide;
  slideLayout.setAttribute('aria-pressed', String(showSlide));
  gridLayout.setAttribute('aria-pressed', String(!showSlide));
}

slideLayout.addEventListener('click', () => { preferSlide = true; renderLayout(); });
gridLayout.addEventListener('click', () => { preferSlide = false; renderLayout(); });
phone.addEventListener('change', renderLayout);

noteBank.addEventListener('change', () => {
  stroke = null;
  const offset = bankOffsets[noteBank.value];
  noteButtons.forEach((button, slot) => {
    const name = pads[offset + slot].querySelector('span').textContent;
    button.querySelector('b').textContent = name;
    button.setAttribute('aria-label', name);
  });
});

for (const drum of slideSurface.querySelectorAll('[data-drum]')) {
  drum.addEventListener('click', () => hit(drum, Number(drum.dataset.drum)));
}

function playNote(slot) {
  hit(noteButtons[slot], bankOffsets[noteBank.value] + slot);
}

noteStrip.addEventListener('click', event => {
  if (ignoreStripClick && event.detail > 0) {
    ignoreStripClick = false;
    return;
  }
  const note = event.target.closest('[data-note]');
  if (note) playNote(Number(note.dataset.note));
});

noteStrip.addEventListener('pointerdown', event => {
  if (stroke) return;
  ignoreStripClick = false;
  const note = event.target.closest('[data-note]');
  if (!note || (event.pointerType !== 'touch' && event.pointerType !== 'pen')) return;
  stroke = { id: event.pointerId, slot: Number(note.dataset.note), slid: false, audible: soundReady };
});

noteStrip.addEventListener('pointermove', event => {
  if (stroke?.id !== event.pointerId) return;
  const note = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-note]');
  if (!note) return;
  const slot = Number(note.dataset.note);
  if (slot === stroke.slot) return;
  if (!stroke.slid) {
    noteStrip.setPointerCapture(event.pointerId);
    ignoreStripClick = true;
    if (stroke.audible) playNote(stroke.slot);
    stroke.slid = true;
  }
  stroke.slot = slot;
  if (stroke.audible) playNote(slot);
});

noteStrip.addEventListener('pointerup', event => {
  if (stroke?.id !== event.pointerId) return;
  // A first touch can unlock audio only once the browser recognizes a gesture.
  if (stroke.slid && !stroke.audible) playNote(stroke.slot);
  stroke = null;
});

noteStrip.addEventListener('pointercancel', event => {
  if (stroke?.id === event.pointerId) stroke = null;
});

instrument.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
  if (event.target !== instrument && !event.target.matches('[data-pad], [data-note], [data-drum]')) return;
  if (event.key === 'Escape') {
    stop('Stopped. Play any pad to keep jamming.');
    return;
  }
  const pad = hotkeys.get(event.key.toUpperCase());
  if (!pad || padGrid.hidden) return;
  event.preventDefault();
  if (!event.repeat) hit(pad);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop('Paused while away. Play a pad or restart the loop.');
});
window.addEventListener('pagehide', () => stop('Paused while away. Play a pad or restart the loop.'));

renderPreset();
renderLayout();