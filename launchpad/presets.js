// One row per bar. Short strikes, with space for the answer and turnaround.
function animalsDrop() {
  const lead = { A: 8, S: 9, D: 10, F: 11 };
  const lines = [
    'FFFFDD.DS.S.A.AA', 'FFFFD.D.F.F.....',
    'FFFFDDD.DSS.A.AA', 'FFFFD.D.F.F.....',
    'FFFFDDD..DS.A.A.', 'FFFFD.D.F.F..F.F',
    'FFFF.DDSDSAAS.AS', 'S.F.S.S.F.D..DSA',
  ];
  return lines.flatMap((line, bar) => Array.from(line, (note, slot) => {
    const hits = [];
    if (slot % 4 === 0) hits.push(0, 4);
    if (bar >= 4 && slot % 4 === 2) hits.push(2);
    if (note !== '.') hits.push(lead[note]);
    return hits;
  }));
}

export const presets = {
  animals: {
    name: 'Animals', genre: 'Martin Garrix · Synth cover',
    description: 'Hold the pulse with 1 + Q. Tap F four times, then follow D, S and A.',
    bpm: 128, root: 41, scale: [0, 3, 5, 7], kit: 1.04,
    woodblock: true, performPads: true, subdivisions: 4,
    sections: ['Drop A', 'Answer', 'Drop B', 'Fill'],
    steps: animalsDrop(),
  },
  switchback: {
    name: "Switchback",
    genre: "Big-room EDM",
    description: "An original drop with a short sub kick, hollow stabs, and a two-bar call and response.",
    bpm: 128,
    root: 43,
    scale: [0, 3, 7, 8],
    kit: 0.86,
    steps: [
      [0, 4, 8], [], [2, 10], [], [0, 1], [9], [2, 5], [],
      [0, 4, 11], [], [2, 9], [8], [0, 1], [], [2, 6, 10], [3],
      [0, 4, 8], [], [2, 10], [11], [0, 1], [], [2, 7], [10],
      [0, 6, 9], [], [2, 11], [], [0, 1, 12], [8], [2, 7], [15],
    ],
  },

  afterhours: {
    name: "Afterhours",
    genre: "Techno",
    description: "A low, rolling bassline with a half-step turn, ticking rides, and just two lead hits.",
    bpm: 136,
    root: 46,
    scale: [0, 1, 5, 7],
    kit: 0.93,
    steps: [
      [0, 3], [2, 4], [2], [4],
      [0, 1, 3], [2, 6], [3], [4, 8],
      [0, 4], [2, 5], [2, 3], [5],
      [0, 1], [2, 4, 9], [3, 6], [2, 7],
    ],
  },
  neon: {
    name: "Neon Lift",
    genre: "House",
    description: "Bright offbeat chords, a buoyant bassline, and a rising lead that leaves room for a live answer.",
    bpm: 124,
    root: 53,
    scale: [0, 4, 7, 9],
    kit: 1.14,
    steps: [
      [0], [4, 8], [2, 12], [2, 6],
      [0, 1], [], [2, 4], [10],
      [0, 4], [6], [2, 13], [2, 11],
      [0, 1, 3], [7], [2, 12, 9], [2, 5],
    ],
  },
};
