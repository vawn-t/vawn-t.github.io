export const presets = {
  festival: {
    name: "Festival Drop",
    genre: "EDM",
    description: "A big-room drop with punchy downbeats, a clipped lead, and a rising sweep.",
    bpm: 130,
    root: 45,
    scale: [0, 3, 7, 10],
    steps: [
      [0, 4], [], [2, 9], [11],
      [0, 1], [4], [2, 10], [8],
      [0, 6], [3], [2, 8], [7],
      [0, 1, 12], [2], [2, 4], [15],
    ],
  },
  afterhours: {
    name: "Afterhours",
    genre: "Techno",
    description: "A low, rolling bassline with a half-step turn, ticking rides, and just two lead hits.",
    bpm: 136,
    root: 46,
    scale: [0, 1, 5, 7],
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
    steps: [
      [0], [4, 8], [2, 12], [2, 6],
      [0, 1], [], [2, 4], [10],
      [0, 4], [6], [2, 13], [2, 11],
      [0, 1, 3], [7], [2, 12, 9], [2, 5],
    ],
  },
};
