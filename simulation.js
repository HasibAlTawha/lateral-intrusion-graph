(() => {
  const TAU = Math.PI * 2;
  const SCATTER = 90;
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const themeBtn = document.getElementById("themeBtn");
  const speedSlider = document.getElementById("speedSlider");
  const speedVal = document.getElementById("speedVal");
  const pauseBtn = document.getElementById("pauseBtn");
  const resetBtn = document.getElementById("resetBtn");

  function rng(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Batch {
    constructor() { this.b = new Map(); }
    add(color, alpha, x, y, r, ptr) {
      if (alpha <= 0.02 || r <= 0.2) return;
      if (ptr.k > 0) {
        const dx = x - ptr.x, dy = y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < SCATTER * SCATTER) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / SCATTER) ** 2 * 24 * ptr.k;
          x += (dx / d) * f;
          y += (dy / d) * f;
        }
      }
      const key = color + "|" + Math.round(Math.min(1, alpha) * 20) / 20;
      let arr = this.b.get(key);
      if (!arr) this.b.set(key, (arr = []));
      arr.push(x, y, r);
    }
    flush(c) {
      for (const [key, arr] of this.b) {
        const [color, a] = key.split("|");
        c.globalAlpha = Number(a);
        c.fillStyle = color;
        c.beginPath();
        for (let i = 0; i < arr.length; i += 3) {
          c.moveTo(arr[i] + arr[i + 2], arr[i + 1]);
          c.arc(arr[i], arr[i + 1], arr[i + 2], 0, TAU);
        }
        c.fill();
      }
      c.globalAlpha = 1;
      this.b.clear();
    }
  }

  const inLens = (x, y, g, pad = 1.0) => (x - g.px) ** 2 + (y - g.py) ** 2 < (g.R * pad) ** 2;
  const inCardZone = (x, y, g) => g.w >= 640 && x < g.w * 0.34 && y > g.h * 0.56;
  function drawHudText(c, text, x, y, color, alpha = 0.85, align = "left") {
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.textAlign = align;
    c.textBaseline = "top";
    c.fillText(text, x, y);
    c.restore();
  }

  function intrusion() {
  let nodes = [];
  const path = [0, 1, 2, 3, 4];
  const edges = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 7], [7, 6], [6, 5], [5, 4], [1, 7], [3, 5]];
  const batch = new Batch();
  return {
    build(geo) {
      const { px, py, R } = geo;
      const angs = [Math.PI * 1.08, Math.PI * 1.28, Math.PI * 1.5, Math.PI * 1.72, Math.PI * 1.94, Math.PI * 0.2, Math.PI * 0.5, Math.PI * 0.82];
      nodes = angs.map((a, i) => ({
        x: px + Math.cos(a) * R * (i === 4 || i === 0 ? 2.1 : 1.75),
        y: py + Math.sin(a) * R * (i === 6 ? 1.65 : 1.55),
      }));
    },
    draw(ctx, geo, col, t, ptr) {
      const { w, h, g } = geo;
      const cyc = (t * 0.42) % 1;
      const hop = cyc * (path.length - 1);
      for (const [a, b] of edges) {
        const na = nodes[a], nb = nodes[b];
        const idx = path.indexOf(a);
        const isAttack = idx >= 0 && path[idx + 1] === b;
        const steps = Math.max(4, Math.round(Math.hypot(nb.x - na.x, nb.y - na.y) / (g * 0.65)));
        for (let i = 1; i < steps; i++) {
          const u = i / steps;
          const x = na.x + (nb.x - na.x) * u;
          const y = na.y + (nb.y - na.y) * u;
          const active = isAttack && idx + u <= hop + 0.1;
          batch.add(active ? col.accent : col.dot, active ? 0.9 : 0.22, x, y, active ? g * 0.18 : g * 0.1, ptr);
        }
      }
      nodes.forEach((n, i) => {
        const pi = path.indexOf(i);
        const hot = pi >= 0 && pi <= hop + 0.12;
        batch.add(hot ? col.accent : col.dot, hot ? 1 : 0.5, n.x, n.y, hot ? g * 0.38 : g * 0.26, ptr);
      });
      batch.flush(ctx);
      ctx.save();
      ctx.strokeStyle = col.accent;
      ctx.lineWidth = 1;
      path.forEach((ni, pi) => {
        if (pi > hop + 0.12) return;
        const n = nodes[ni];
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(n.x, n.y, g * (0.72 + 0.12 * Math.sin(t * 4 + pi)), 0, TAU);
        ctx.stroke();
      });
      ctx.restore();
      const gutter = w >= 1024 ? 96 : w >= 768 ? 64 : 24;
      if (h > 260) drawHudText(ctx, `HOP ${Math.min(4, Math.floor(hop) + 1)}/4 · LATERAL CASCADE`, gutter, 28, col.accent, 0.85);
    },
  };
}

  const scene = intrusion();
  let geo = { w: 0, h: 0, px: 0, py: 0, R: 80, g: 12 };
  let speed = 1.0, paused = false, simTime = 2.4, lastNow = performance.now();
  const ptr = { x: -1e4, y: -1e4, k: 0, inside: false };

  const getColors = () => {
    const cs = getComputedStyle(document.documentElement);
    return {
      dot: cs.getPropertyValue("--chalk").trim(),
      accent: cs.getPropertyValue("--signal").trim(),
      dim: cs.getPropertyValue("--rule").trim(),
    };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const desktop = w >= 720;
    geo = {
      w, h,
      px: desktop ? w * 0.62 : w * 0.5,
      py: desktop ? h * 0.5 : h * 0.42,
      R: Math.min(w, h) * (desktop ? 0.17 : 0.19),
      g: Math.max(10, Math.min(15, Math.min(w, h) / 46)),
    };
    scene.build(geo);
  };

  const frame = (now) => {
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    if (!paused) simTime += dt * speed;
    ptr.k += ((ptr.inside ? 1 : 0) - ptr.k) * 0.12;
    const col = getColors();
    ctx.clearRect(0, 0, geo.w, geo.h);

    ctx.save();
    ctx.strokeStyle = col.dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, geo.R, 0, TAU);
    ctx.stroke();
    ctx.restore();

    scene.draw(ctx, geo, col, simTime, ptr);
    ctx.save();
    ctx.fillStyle = col.accent;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, 3.2, 0, TAU);
    ctx.fill();
    ctx.restore();

    requestAnimationFrame(frame);
  };

  speedSlider.addEventListener("input", () => {
    speed = Number(speedSlider.value);
    speedVal.textContent = speed.toFixed(1) + "×";
  });
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "Resume" : "Pause";
  });
  resetBtn.addEventListener("click", () => {
    speed = 1.0;
    speedSlider.value = "1.0";
    speedVal.textContent = "1.0×";
    simTime = 2.4;
    scene.build(geo);
  });
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "day" ? "night" : "day";
    document.documentElement.dataset.theme = next;
    themeBtn.textContent = next === "day" ? "Night mode" : "Day mode";
  });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    ptr.x = e.clientX - r.left;
    ptr.y = e.clientY - r.top;
    ptr.inside = true;
  });
  canvas.addEventListener("pointerleave", () => { ptr.inside = false; });

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);
})();
