import Hls from './vendor/hls.light.min.mjs';

const receiver = document.querySelector('.receiver');
const byId = id => document.getElementById(id);
const tuner = byId('tuner');
const dial = byId('dial');
const lock = byId('lock');
const stationName = byId('station-name');
const presets = byId('station-presets');
const next = byId('next');
const retry = byId('retry');
const listen = byId('listen');
const audio = byId('stream');
const status = byId('playback-status');
const lower = Number(tuner.min);
const upper = Number(tuner.max);

// The directory does not include a structured FM frequency field.
const channels = [
  { band: 910, uuid: '7ce50274-160a-43b6-a023-782897576f9e' },
  { band: 1027, uuid: '3ca5b12f-75a1-45cd-87f6-181201bad084' },
];
const mirrors = ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info'];
const query = '/json/stations/search?countrycode=VN&hidebroken=true&limit=100';
const format = band => (band / 10).toFixed(1);
let directory = { state: 'loading', stations: [] };
let selected = null;
let session = null;
let stroke = null;

async function getStations() {
  for (const host of mirrors) {
    try {
      const response = await fetch(`https://${host}${query}`, {
        credentials: 'omit', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) continue;
      const rows = await response.json();
      if (!Array.isArray(rows)) continue;
      const stations = channels.flatMap(({ band, uuid }) => {
        const item = rows.find(row => row?.stationuuid === uuid);
        if (typeof item?.name !== 'string' || !item.name.trim()) return [];
        const url = URL.canParse(item.url_resolved) && new URL(item.url_resolved);
        if (!url || url.protocol !== 'https:' || url.username || url.password) return [];
        return [{ band, name: item.name.trim(), url: url.href, hls: item.hls === 1 || /\.m3u8$/i.test(url.pathname) }];
      });
      return { state: 'ready', stations };
    } catch {
      // Try a different directory mirror before offering a manual retry.
    }
  }
  return { state: 'error', stations: [] };
}

function stop(message = '') {
  const previous = session;
  session = null;
  if (previous) {
    clearTimeout(previous.timer);
    previous.hls?.destroy();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  listen.textContent = 'Listen live';
  status.textContent = message;
}

function tune(raw) {
  const band = Math.min(upper, Math.max(lower, Math.round(raw)));
  const station = directory.stations.find(item => Math.abs(item.band - band) <= 2) ?? null;
  if (station !== selected) stop();
  selected = station;
  const frequency = format(band);
  const title = station?.name ?? (
    directory.state === 'loading' ? 'Loading stations' :
    directory.state === 'error' ? 'Directory unavailable' :
    directory.stations.length ? 'Between stations.' : 'No listed streams available'
  );
  tuner.value = band;
  tuner.setAttribute('aria-valuetext', `${frequency} MHz, ${station?.name ?? 'no listed station'}`);
  byId('frequency').value = frequency;
  receiver.dataset.locked = Boolean(station);
  receiver.dataset.channel = station ? String(directory.stations.indexOf(station) + 1).padStart(2, '0') : '';
  receiver.style.setProperty('--angle', `${(band - lower) / (upper - lower) * 270 - 135}deg`);
  const label = station ? 'Station found' : title;
  if (lock.textContent !== label) lock.textContent = label;
  stationName.textContent = title;
  listen.hidden = !station;
  retry.hidden = directory.state === 'loading' || directory.stations.length > 0;
  next.hidden = directory.stations.length === 0;
  for (const button of presets.children) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.band) === station?.band));
  }
}

async function loadDirectory() {
  directory = { state: 'loading', stations: [] };
  tune(Number(tuner.value));
  directory = await getStations();
  presets.replaceChildren(...directory.stations.map(station => {
    const button = document.createElement('button');
    const name = document.createElement('span');
    button.type = 'button';
    button.dataset.band = station.band;
    name.textContent = station.name;
    button.append(`${format(station.band)} `, name);
    button.addEventListener('click', () => tune(station.band));
    return button;
  }));
  tune(Number(tuner.value));
}

listen.addEventListener('click', () => {
  if (session) return stop('Playback stopped.');
  if (!selected) return;
  const { url, hls } = selected;
  const playback = {};
  session = playback;
  const fail = () => {
    if (session === playback) stop('Could not play this stream. Try again or choose another station.');
  };
  const play = () => {
    if (session === playback) audio.play().catch(fail);
  };
  listen.textContent = 'Stop';
  status.textContent = 'Connecting to the live stream…';
  playback.timer = setTimeout(fail, 20000);
  if (!hls || audio.canPlayType('application/vnd.apple.mpegurl')) {
    audio.src = url;
    play();
  } else if (Hls.isSupported()) {
    const player = new Hls();
    playback.hls = player;
    player.on(Hls.Events.MEDIA_ATTACHED, () => {
      if (session === playback) player.loadSource(url);
    });
    player.on(Hls.Events.MANIFEST_PARSED, play);
    player.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) fail(); });
    player.attachMedia(audio);
  } else {
    stop('This browser does not support this station’s stream format.');
  }
});

audio.addEventListener('playing', () => {
  if (!session || audio.paused) return;
  clearTimeout(session.timer);
  status.textContent = 'Playing live.';
});
audio.addEventListener('error', () => {
  if (session && audio.error) stop('Could not play this stream. Try again or choose another station.');
});
audio.addEventListener('ended', () => {
  if (session) stop('The stream ended. Press Listen live to reconnect.');
});

tuner.addEventListener('input', () => tune(Number(tuner.value)));
retry.addEventListener('click', loadDirectory);
next.addEventListener('click', () => {
  const station = directory.stations.find(item => item.band > Number(tuner.value) && item !== selected) ?? directory.stations[0];
  if (station) tune(station.band);
});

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

loadDirectory();
