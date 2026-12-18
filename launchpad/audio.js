const LOOKAHEAD = 0.10;
const TICK_MS = 20;
const START_LEAD = 0.025;
const MAX_VOICES = 64;
const MIN_GAIN = 0.0001;

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const degree = (preset, n) => {
  const { root, scale } = preset;
  return root + scale[n % scale.length] + 12 * Math.floor(n / scale.length);
};

export function createLaunchpadAudio() {
  let context;
  let unlocking;
  let output;
  let padAnalyser;
  let noise;
  let loop;
  const voices = new Set();

  // Invoke resume synchronously, before the trusted event handler yields.
  function unlock() {
    if (unlocking) return unlocking;
    try {
      if (!context || context.state === "closed") {
        const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Audio) throw new Error("This browser does not support Web Audio.");
        const nextContext = new Audio();
        stop();
        noise = undefined;
        padAnalyser = undefined;
        context = nextContext;
      }
      if (context.state === "running") return Promise.resolve();

      const resuming = context.resume();
      let timeout;
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Audio is still blocked or interrupted.")), 2500);
      });
      unlocking = Promise.race([resuming, deadline])
        .then(() => {
          if (context.state !== "running") throw new Error(`Audio is ${context.state}.`);
        })
        .catch((error) => { throw unlockError(error); })
        .finally(() => {
          clearTimeout(timeout);
          unlocking = undefined;
        });
      return unlocking;
    } catch (error) {
      return Promise.reject(unlockError(error));
    }
  }

  function unlockError(error) {
    return new Error(`Could not enable Launchpad audio: ${error.message || error} Tap a pad or press a key to try again.`, { cause: error });
  }

  function requireRunning() {
    if (context?.state !== "running") {
      throw new Error("Launchpad audio is not running. Call unlock() from a tap or key press first.");
    }
  }

  function voiceBus() {
    if (!output) {
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 16;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;
      const ceiling = context.createWaveShaper();
      ceiling.curve = new Float32Array([-1, 0, 1]);
      const master = context.createGain();
      master.gain.value = 0.72;
      compressor.connect(ceiling).connect(master).connect(context.destination);
      output = { compressor, ceiling, master };
    }
    return output.compressor;
  }

  function play(index, preset, time, owner) {
    const kit = preset.kit ?? 1;
    if (voices.size >= MAX_VOICES) voices.values().next().value.end(true);
    const bus = context.createGain();
    bus.connect(voiceBus());
    if (!owner || preset.performPads) {
      if (!padAnalyser) {
        padAnalyser = context.createAnalyser();
        padAnalyser.fftSize = 2048;
      }
      bus.connect(padAnalyser);
    }
    const nodes = [bus];
    const sources = [];
    let pending = 0;
    const voice = { owner, end };
    voices.add(voice);

    function end(cut) {
      if (!voices.delete(voice)) return;
      bus.disconnect();
      for (const source of sources) {
        source.onended = null;
        if (cut) source.stop();
      }
      for (const node of nodes.slice(1)) node.disconnect();
    }

    function envelope(destination, level, attack, duration) {
      const gain = context.createGain();
      nodes.push(gain);
      gain.gain.setValueAtTime(MIN_GAIN, time);
      gain.gain.linearRampToValueAtTime(level, time + attack);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, time + duration);
      gain.connect(destination);
      return gain;
    }

    function filter(type, frequency, q, destination = bus, target, duration) {
      const node = context.createBiquadFilter();
      nodes.push(node);
      node.type = type;
      node.Q.value = q;
      node.frequency.setValueAtTime(frequency, time);
      if (target) node.frequency.exponentialRampToValueAtTime(target, time + duration);
      node.connect(destination);
      return node;
    }

    function source(node, dest, duration, offset = 0) {
      nodes.push(node);
      node.connect(dest);
      node.start(time, offset);
      sources.push(node);
      pending++;
      node.onended = () => { if (--pending === 0) end(false); };
      node.stop(time + duration + 0.006);
    }

    function osc(type, frequency, dest, duration, target, glide = duration) {
      const node = context.createOscillator();
      node.type = type;
      node.frequency.setValueAtTime(frequency, time);
      if (target) node.frequency.exponentialRampToValueAtTime(target, time + glide);
      source(node, dest, duration);
    }

    function hiss(dest, duration) {
      if (!noise) {
        noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      const node = context.createBufferSource();
      node.buffer = noise;
      source(node, dest, duration, Math.random() * 0.8);
    }

    try {
      if (index === 0) {
        osc("sine", 165 * kit, envelope(bus, 0.60, 0.003, 0.32), 0.32, 42 * kit, 0.13);
      } else if (index === 1) {
        const gain = envelope(bus, 0.33, 0.002, 0.19);
        gain.gain.setValueAtTime(0.035, time + 0.012);
        gain.gain.linearRampToValueAtTime(0.26, time + 0.016);
        gain.gain.setValueAtTime(0.028, time + 0.026);
        gain.gain.linearRampToValueAtTime(0.21, time + 0.030);
        hiss(filter("bandpass", 1450 * kit, 0.7, gain), 0.19);
      } else if (index === 2) {
        hiss(filter("highpass", 7200 * kit, 0.65, envelope(bus, 0.17, 0.001, 0.075)), 0.075);
      } else if (index === 3) {
        hiss(filter("highpass", 5000 * kit, 0.75, envelope(bus, 0.16, 0.003, 0.52)), 0.52);
        const shimmer = envelope(bus, 0.022, 0.002, 0.36);
        for (const f of [3187, 4739, 6413]) osc("sine", f * kit, shimmer, 0.36);
      } else if (index <= 7) {
        const n = index - 4;
        const f = hz(degree(preset, n) - 12);
        const gain = envelope(bus, 0.24, 0.008, 0.36);
        const tone = filter("lowpass", 650 + n * 260, 0.75, gain, 155 + n * 38, 0.27);
        osc(n % 2 ? "square" : "sawtooth", f, tone, 0.36);
        osc("sine", f, envelope(bus, 0.11, 0.01, 0.34), 0.34);
      } else if (index <= 11 && preset.woodblock) {
        const f = hz(degree(preset, index - 8) + 36);
        osc('sine', f * 1.07, envelope(bus, 0.26, 0.001, 0.13), 0.16, f, 0.013);
        osc('sine', f * 2.73, envelope(bus, 0.12, 0.001, 0.048), 0.055);
        hiss(filter('bandpass', 2500, 1.6, envelope(bus, 0.13, 0.001, 0.018)), 0.02);
      } else if (index <= 11) {
        const n = index - 8;
        const f = hz(degree(preset, n) + 12);
        const gain = envelope(bus, 0.16, 0.009, 0.42);
        const tone = filter("lowpass", 3200 + n * 450, 1.15, gain, 1100, 0.30);
        osc(n % 2 ? "square" : "triangle", f, tone, 0.42);
        osc("sine", f * 2.003, envelope(bus, 0.035, 0.004, 0.18), 0.18);
      } else if (index <= 14) {
        const n = index - 12;
        const gain = envelope(bus, 0.085, 0.045, 0.78);
        const tone = filter("lowpass", 2450, 0.65, gain, 700, 0.62);
        for (const d of [n, n + 2, n + 4]) osc("triangle", hz(degree(preset, d)), tone, 0.78);
      } else {
        const gain = envelope(bus, 0.26, 0.25, 0.95);
        hiss(filter("bandpass", 350 * kit, 1.8, gain, 7600 * kit, 0.8), 0.95);
        osc("sine", 240 * kit, envelope(bus, 0.07, 0.12, 0.64), 0.64, 2300 * kit, 0.54);
      }
    } catch (error) {
      end(true);
      throw error;
    }
  }

  function hit(index, preset) {
    requireRunning();
    if (!Number.isInteger(index) || index < 0 || index > 15) throw new RangeError("Pad index must be 0-15.");
    play(index, preset, context.currentTime);
  }

  function start(preset, onStep) {
    requireRunning();
    const duration = 60 / preset.bpm / (preset.subdivisions ?? 4);
    if (!Number.isFinite(duration) || duration <= 0) throw new RangeError("Preset BPM must be finite and positive.");
    if (onStep != null && typeof onStep !== "function") throw new TypeError("onStep must be a function.");
    // Snapshot the pattern so an edit does not change events already queued in Web Audio.
    const pattern = preset.steps.map((pads) => [...pads]);
    const sound = { root: preset.root, scale: [...preset.scale], kit: preset.kit, woodblock: preset.woodblock, performPads: preset.performPads };
    cancelLoop();
    const run = { timer: undefined, next: 0, lamps: [], anchor: context.currentTime + START_LEAD };
    loop = run;

    function tick() {
      if (loop !== run || context.state !== "running") return;
      const now = context.currentTime;
      const clockStep = (now - run.anchor) / duration;
      // Skip missed starts, but keep the original beat grid after a late tick.
      run.next = Math.max(run.next, Math.ceil(clockStep));
      for (let budget = 32; budget > 0; budget--) {
        const time = run.anchor + run.next * duration;
        if (time > now + LOOKAHEAD) break;
        const step = run.next++;
        for (const index of pattern[step % pattern.length]) play(index, sound, time, run);
        if (onStep) run.lamps.push({ step, time });
      }

      let lamp;
      while (run.lamps.length && run.lamps[0].time <= now) lamp = run.lamps.shift();
      if (lamp && now < lamp.time + duration) onStep(lamp.step);
    }

    try {
      tick();
    } catch (error) {
      cancelLoop();
      throw error;
    }
    run.timer = setInterval(tick, TICK_MS);
  }

  function cancelLoop() {
    if (!loop) return;
    const old = loop;
    loop = undefined;
    clearInterval(old.timer);
    old.lamps.length = 0;
    for (const voice of voices) if (voice.owner === old) voice.end(true);
  }

  function stop() {
    // Cut the destination first, including the compressor's buffered samples.
    if (output) {
      output.master.disconnect();
      output.ceiling.disconnect();
      output.compressor.disconnect();
      output = undefined;
    }
    cancelLoop();
    for (const voice of voices) voice.end(true);
  }

  function readPadWave(buffer) {
    padAnalyser?.getFloatTimeDomainData(buffer);
  }

  return { unlock, hit, start, stop, readPadWave };
}
