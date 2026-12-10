const receiver = document.querySelector('.receiver');
const tuner = document.getElementById('tuner');
const dial = document.getElementById('dial');
const frequency = document.getElementById('frequency');
const lock = document.getElementById('lock');
const stationId = document.getElementById('station-id');
const offAir = document.getElementById('off-air');
const presetButtons = [...document.querySelectorAll('[data-frequency]')];
const nextBand = document.getElementById('next-band');
const nextButton = document.getElementById('next');
const lower = Number(tuner.min);
const upper = Number(tuner.max);
const stations = [
  { band: 947, id: 'fieldwork', name: 'Fieldwork', number: '01' },
  { band: 1023, id: 'trace', name: 'Trace', number: '02' },
];
let next = stations[1];
let stroke = null;

const format = band => (band / 10).toFixed(1);
const clamp = band => Math.min(upper, Math.max(lower, Math.round(band)));

function tune(raw) {
  const band = clamp(raw);
  const text = format(band);
  const station = stations.find(item => Math.abs(item.band - band) <= 3);
  const lockText = station ? `Signal lock: ${station.name}` : 'Searching';
  tuner.value = band;
  tuner.setAttribute('aria-valuetext', `${text} MHz, ${station?.name || 'no signal'}`);
  frequency.value = text;
  receiver.dataset.locked = Boolean(station);
  receiver.dataset.channel = station?.number || '';
  receiver.style.setProperty('--angle', `${(band - lower) / (upper - lower) * 270 - 135}deg`);
  if (lock.textContent !== lockText) lock.textContent = lockText;
  stationId.textContent = station ? `FM band / Station ${station.number}` : 'FM band / Between stations';
  for (const item of stations) document.getElementById(item.id).hidden = item !== station;
  offAir.hidden = Boolean(station);
  for (const button of presetButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.frequency) === station?.band));
  next = stations.find(item => item.band > band && item !== station) || stations[0];
  nextBand.textContent = `Next station / ${format(next.band)}`;
  nextButton.textContent = `Tune to ${next.name}`;
}

tuner.addEventListener('input', () => tune(Number(tuner.value)));
for (const button of presetButtons) button.addEventListener('click', () => tune(Number(button.dataset.frequency)));
nextButton.addEventListener('click', () => tune(next.band));

dial.addEventListener('pointerdown', event => {
  if (event.button !== 0 || stroke) return;
  stroke = { id: event.pointerId, x: event.clientX, band: Number(tuner.value), width: dial.clientWidth };
  dial.setPointerCapture(event.pointerId);
});
dial.addEventListener('pointermove', event => {
  if (event.pointerId === stroke?.id) tune(stroke.band + (event.clientX - stroke.x) / stroke.width * (upper - lower));
});
dial.addEventListener('lostpointercapture', event => {
  if (event.pointerId === stroke?.id) stroke = null;
});

function tuneFromHash() {
  const target = stations.find(station => `#${station.id}` === location.hash);
  if (!target) return false;
  tune(target.band);
  document.getElementById(target.id).scrollIntoView({ block: 'nearest' });
  return true;
}
window.addEventListener('hashchange', tuneFromHash);
if (!tuneFromHash()) tune(Number(tuner.value));