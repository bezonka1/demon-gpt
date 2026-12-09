// Demon GPT mascot: deterministic pixel renderer, draw(ctx, {state, t, size}) depends only on its arguments.
(function (root) {
  const HALF = [
    "............r",
    "...........rR",
    "..........rRh",
    ".........rRRr",
    "........rRRrk",
    ".......rRRrkk",
    "......rRRrkgW",
    "......rRrkgWW",
    ".....rRRkgWWW",
    ".....rRrkWWWW",
    "....rRRkgWEEE",
    "....rRrkWEEEE",
    "...rRRkWWEEEE",
    "...rRrkgWWEEW",
    "..rRRrkkgWWWg",
    "..rRrkkkkgWWk",
    ".rRRrkkkgWWgk",
    ".rRrkkkkkWgWW",
    "rRRrkkkkkFMMM",
    "rRrrkkkkkFMMM",
    "rRrkkkkkkJJJJ",
    "rRRrkkkkkkJJJ",
    "rrRRrkkkkkkkk",
    ".rrRRrkkkkkkr",
    "..rrRRrrkkrrR",
    "...rrRRRrrRRr",
  ];
  const GRID = HALF.map((row) => row + row.slice(0, -1).split("").reverse().join(""));
  const COLS = GRID[0].length;
  const ROWS = GRID.length;
  const VIEW = 34;
  const COLORS = {
    r: "#7f1d1d", R: "#dc2626", h: "#ef4444", k: "#0a0a0a", g: "#a3a3a3",
    W: "#f5f5f5", E: "#000000", F: "#f5f5f5", M: "#991b1b", J: "#e5e5e5",
  };
  const STATES = {
    idle:      { bob: 0.7, speed: 1.4, jaw: 0,   eye: 0.55, embers: 3 },
    greet:     { bob: 1.5, speed: 3,   jaw: 2,   eye: 1,    embers: 12 },
    listening: { bob: 0.4, speed: 2,   jaw: 0,   eye: 1,    embers: 5 },
    thinking:  { bob: 0.8, speed: 1.8, jaw: 0,   eye: 0.8,  embers: 6, orbit: 6, scan: 1 },
    approval:  { bob: 1.6, speed: 4,   jaw: 1,   eye: 1,    embers: 4, alert: 1 },
    running:   { bob: 0.3, speed: 3,   jaw: 1,   eye: 1,    embers: 16, shake: 1, chatter: 1 },
    speaking:  { bob: 0.6, speed: 2,   jaw: 1,   eye: 0.9,  embers: 5, chatter: 1 },
    done:      { bob: 1.2, speed: 2.5, jaw: 2,   eye: 1,    embers: 10, ring: 1 },
    error:     { bob: 0,   speed: 1,   jaw: 1,   eye: 0.15, embers: 2, glitch: 1 },
  };
  const rnd = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

  function draw(ctx, opts) {
    const { state = "idle", t = 0, size = 128, level = 0 } = opts;
    const s = STATES[state] || STATES.idle;
    const px = size / VIEW;
    const cell = (x, y, c, a) => {
      ctx.globalAlpha = a === undefined ? 1 : a;
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x * px), Math.round(y * px), Math.ceil(px), Math.ceil(px));
      ctx.globalAlpha = 1;
    };
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);

    const ox = Math.floor((VIEW - COLS) / 2) + (s.shake ? Math.round(Math.sin(t * 47)) : 0);
    const oy = 6 + Math.round(Math.sin(t * s.speed) * s.bob);
    const jaw = s.chatter ? Math.round((Math.sin(t * 16) + 1) / 2 * 2) : s.jaw;
    const tick = Math.floor(t * 12);

    for (let i = 0; i < s.embers; i++) {
      const life = (t * (0.25 + rnd(i) * 0.35) + rnd(i + 9)) % 1;
      const x = 2 + rnd(i + 3) * (VIEW - 4) + Math.sin(t * 2 + i) * 1.2;
      cell(Math.floor(x), Math.floor(VIEW - 2 - life * (VIEW - 3)), life < 0.5 ? "#ef4444" : "#7f1d1d", 1 - life);
    }

    for (let y = 0; y < ROWS; y++) {
      const slip = s.glitch && rnd(y + tick) > 0.72 ? Math.round(rnd(y * 3 + tick) * 6 - 3) : 0;
      for (let x = 0; x < COLS; x++) {
        const ch = GRID[y][x];
        if (ch === ".") continue;
        if (ch === "J") continue;
        cell(x + ox + slip, y + oy, COLORS[ch]);
      }
    }
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (GRID[y][x] === "J") cell(x + ox, y + oy + jaw, COLORS.J);
      }
    }

    const glow = Math.min(1, s.eye * (0.8 + 0.2 * Math.sin(t * 5)) + level * 0.8);
    const look = s.scan ? Math.round(Math.sin(t * 2.4)) : 0;
    const mid = (COLS - 1) / 2;
    [-1, 1].forEach((side) => {
      const ex = mid + side * 3 + look + ox;
      for (let dy = 0; dy < 2; dy++) {
        cell(ex - 1, 11 + dy + oy, "#dc2626", glow * 0.45);
        cell(ex + 1, 11 + dy + oy, "#dc2626", glow * 0.45);
        cell(ex, 11 + dy + oy, dy ? "#ef4444" : "#ffffff", glow);
      }
    });

    if (s.orbit) {
      for (let i = 0; i < s.orbit; i++) {
        const a = t * 1.8 + (i / s.orbit) * Math.PI * 2;
        cell(Math.round(VIEW / 2 + Math.cos(a) * 15), Math.round(17 + Math.sin(a) * 6 + oy - 6), i % 2 ? "#ef4444" : "#ffffff");
      }
    }
    if (s.alert && Math.sin(t * 8) > -0.4) {
      const ax = Math.round(VIEW / 2);
      [0, 1, 2].forEach((d) => cell(ax, d, "#ffffff"));
      cell(ax, 4, "#ffffff");
    }
    if (s.ring) {
      const r = (t * 0.9 % 1) * 17;
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        cell(Math.round(VIEW / 2 + Math.cos(a) * r), Math.round(VIEW / 2 + Math.sin(a) * r), "#ef4444", 1 - r / 17);
      }
    }
  }

  const api = { draw, GRID, COLS, ROWS, VIEW, STATES: Object.keys(STATES) };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DemonSprite = api;
})(typeof window !== "undefined" ? window : globalThis);
