import { createLaunchpadAudio } from './audio.js?v=performance-2';
import { presets } from './presets.js?v=performance-2';

const instrument = document.getElementById('instrument');
const presetPicker = document.getElementById('preset');
const transport = document.getElementById('transport');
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
const drumPads = [...slideSurface.querySelectorAll('[data-drum]')];
const playCue = document.getElementById('play-cue');
const wave = document.getElementById('pad-wave');
const waveSamples = new Float32Array(2048);
const flatWave = 'M12 58H436';
const idleCue = 'Play a pad to see its waveform.';
const chartBody = document.getElementById('beat-chart-body');
const chartScroll = chartBody.closest('.beat-chart-scroll');
const sections = [
  ['Intro', pad => pad < 4],
  ['Build', pad => pad < 8],
  ['Drop', () => true],
  ['Outro', pad => pad < 4],
];
const keyFor = index => pads[index].getAttribute('aria-keyshortcuts');
const nameFor = index => pads[index].querySelector('span').textContent;
const playLabel = () => preset === presets.switchback || preset === presets.animals ? 'Play drop' : 'Play backing loop';
const hotkeys = new Map(pads.map(pad => [pad.getAttribute('aria-keyshortcuts').toUpperCase(), pad]));
const audio = createLaunchpadAudio();
const flashes = new Map();
let preset = presets[presetPicker.value] ?? presets.animals;
let loopRequested = false;
let soundReady = false;
let soundRevision = 0;
let preferSlide = !preset.performPads;
let stroke = null;
let markedCell;
let markedStep = -1;
let arrangement;
let waveFrame = 0;
let waveUntil = 0;

let cueRelease;

function renderPreset() {
  trackName.textContent = preset.name;
  trackInfo.textContent = `${preset.genre} / ${preset.bpm} BPM. ${preset.description}`;
  const subdivisions = preset.subdivisions ?? 4;
  const steps = preset.sections ? preset.steps : sections.flatMap(([, include]) => Array.from({ length: 32 }, (_, step) =>
    preset.steps[step % preset.steps.length].filter(include)));
  if (!preset.sections) {
    const finalBeat = steps.length - subdivisions;
    steps[finalBeat] = [0];
    steps.fill([], finalBeat + 1);
  }
  arrangement = { ...preset, steps, subdivisions, sectionNames: preset.sections ?? sections.map(([name]) => name) };
  const header = chartBody.closest('table').tHead.rows[0];
  const columns = subdivisions === 3 ? ['On beat', 'trip', 'let'] : ['On beat', 'e', '&', 'a'];
  while (header.cells.length > 2) header.deleteCell(-1);
  for (const column of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = column;
    header.append(th);
  }
  chartBody.replaceChildren();
  for (let beat = 0; beat < steps.length / subdivisions; beat++) {
    const row = chartBody.insertRow();
    const bar = Math.floor(beat / 4);
    row.insertCell().textContent = beat % 4 === 0 ? `${bar + 1} ${arrangement.sectionNames[Math.floor(bar / 2)]}` : '';
    row.insertCell().textContent = beat % 4 + 1;
    for (const group of steps.slice(beat * subdivisions, (beat + 1) * subdivisions)) {
      const label = document.createElement('kbd');
      label.textContent = group.map(keyFor).join('+') || '·';
      row.insertCell().append(label);
    }
  }
  chartScroll.scrollTop = 0;
}

function lightBeat(beat) {
  for (const lamp of lamps) lamp.classList.toggle('is-lit', Number(lamp.dataset.beat) === beat);
}

function markStep(step, keys = arrangement.steps[step] ?? []) {
  if (markedStep !== step) {
    markedStep = step;
    markedCell?.removeAttribute('aria-current');
    markedCell = step < 0 ? null : chartBody.rows[Math.floor(step / arrangement.subdivisions)].cells[2 + step % arrangement.subdivisions];
    if (markedCell) {
      markedCell.setAttribute('aria-current', 'step');
      const cell = markedCell.getBoundingClientRect();
      const viewport = chartScroll.getBoundingClientRect();
      if (cell.top < viewport.top || cell.bottom > viewport.bottom) {
        chartScroll.scrollTop += cell.top - viewport.top - chartScroll.clientHeight / 3;
      }
    }
  }
  for (const button of [...pads, ...drumPads]) {
    button.classList.toggle('is-cued', keys.includes(Number(button.dataset.pad ?? button.dataset.drum)));
  }
  if (step < 0) {
    playCue.textContent = idleCue;
    return;
  }
  const bar = Math.floor(step / (4 * arrangement.subdivisions));
  const label = `${arrangement.sectionNames[Math.floor(bar / 2)]} · Bar ${bar + 1}/8 · Beat ${Math.floor(step / arrangement.subdivisions) % 4 + 1}`;
  playCue.textContent = `${label}: ${keys.length ? keys.map(index => `${keyFor(index)} ${nameFor(index)}`).join(' + ') : 'Rest'}`;
}

function clock(step) {
  lightBeat(Math.floor(step / arrangement.subdivisions) % lamps.length);
  markStep(step % arrangement.steps.length);
  if (preset.performPads) {
    // Release between repeated strokes, even when the next note uses the same key.
    clearTimeout(cueRelease);
    cueRelease = setTimeout(() => {
      for (const pad of [...pads, ...drumPads]) pad.classList.remove('is-cued');
    }, 0.65 * 60000 / (preset.bpm * arrangement.subdivisions));
    waveUntil = performance.now() + 1200;
    if (!waveFrame) waveFrame = requestAnimationFrame(drawWave);
  }
}

function drawWave(now) {
  if (now > waveUntil) {
    wave.setAttribute('d', flatWave);
    waveFrame = 0;
    return;
  }
  audio.readPadWave(waveSamples);
  const points = [];
  let peak = 0;
  for (let i = 0; i <= 106; i++) {
    const sample = waveSamples[Math.round(i * (waveSamples.length - 1) / 106)];
    peak = Math.max(peak, Math.abs(sample));
    const y = 58 - Math.max(-1, Math.min(1, sample * 2.4)) * 48;
    points.push(`${12 + i * 4} ${y.toFixed(1)}`);
  }
  wave.setAttribute('d', peak > 0.002 ? `M${points.join('L')}` : flatWave);
  waveFrame = requestAnimationFrame(drawWave);
}

function stop(message) {
  soundRevision += 1;
  stroke = null;
  loopRequested = false;
  soundReady = false;
  clearTimeout(cueRelease);
  audio.stop();
  lightBeat(-1);
  markStep(-1);
  cancelAnimationFrame(waveFrame);
  waveFrame = 0;
  wave.setAttribute('d', flatWave);
  for (const [pad, timer] of flashes) {
    clearTimeout(timer);
    pad.classList.remove('is-hit');
  }
  flashes.clear();
  transport.textContent = playLabel();
  soundStatus.textContent = message;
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
    waveUntil = performance.now() + 1200;
    if (!waveFrame) waveFrame = requestAnimationFrame(drawWave);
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
  if (loopRequested) {
    stop('Stopped. Play any pad to keep jamming.');
    return;
  }
  const revision = soundRevision;
  loopRequested = true;
  transport.textContent = 'Stop';
  try {
    await audio.unlock();
    if (revision !== soundRevision) return;
    audio.start(arrangement, clock);
    soundReady = true;
    soundStatus.textContent = `Playing ${preset.name}. Play the pads over the beat.`;
  } catch {
    if (revision === soundRevision) unavailable();
  }
});

presetPicker.addEventListener('change', () => {
  preset = presets[presetPicker.value] ?? presets.animals;
  stop(`${preset.name} selected. Press ${playLabel()} or play a pad.`);
  renderPreset();
  if (preset.performPads) preferSlide = false;
  renderLayout();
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

for (const drum of drumPads) {
  drum.addEventListener('click', () => hit(drum, Number(drum.dataset.drum)));
}

function playNote(slot) {
  hit(noteButtons[slot], bankOffsets[noteBank.value] + slot);
}

noteStrip.addEventListener('click', event => {
  // Touch and pen play on release; keep click for keyboard and mouse.
  if (event.pointerType === 'touch' || event.pointerType === 'pen') return;
  const note = event.target.closest('[data-note]');
  if (note) playNote(Number(note.dataset.note));
});

noteStrip.addEventListener('pointerdown', event => {
  if (stroke) return;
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
    if (stroke.audible) playNote(stroke.slot);
    stroke.slid = true;
  }
  stroke.slot = slot;
  if (stroke.audible) playNote(slot);
});

noteStrip.addEventListener('pointerup', event => {
  if (stroke?.id !== event.pointerId) return;
  // A first touch can unlock audio only once the browser recognizes a gesture.
  if (!stroke.slid || !stroke.audible) playNote(stroke.slot);
  stroke = null;
});

noteStrip.addEventListener('pointercancel', event => {
  if (stroke?.id === event.pointerId) stroke = null;
});

instrument.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
  if (event.target !== instrument && event.target !== transport && !event.target.matches('[data-pad], [data-note], [data-drum]')) return;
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
const openGuide = document.getElementById('open-guide');
const closeGuide = document.getElementById('close-guide');
function toggleGuide(open) {
  document.getElementById('work').classList.toggle('help-open', open);
  openGuide.setAttribute('aria-expanded', String(open));
  if (open) closeGuide.focus();
  else openGuide.focus();
}
openGuide.addEventListener('click', () => toggleGuide(true));
closeGuide.addEventListener('click', () => toggleGuide(false));
closeGuide.addEventListener('keydown', event => {
  if (event.key === 'Escape') toggleGuide(false);
});
