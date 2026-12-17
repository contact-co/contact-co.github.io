/* Results charts: (a) pooled strictly-occluded windows, (b) recall vs. hand occlusion.
   Hand-rolled SVG, no dependencies. Numbers are the paper's (numbers.json of the 2026-11-11
   paper-figure bank: keys occ_windows_pooled and occ_curve.pooled); they match the abstract. */
(function () {
  "use strict";

  const MODELS = [
    { k: "fp", name: "FoundationPose", c: "#4a73b0" },
    { k: "ftv", name: "FT-Vision", c: "#6d9132" },
    { k: "off", name: "Contact CO. (contact off)", c: "#de9470" },
    { k: "co", name: "Contact CO.", c: "#9e3a26" },
  ];
  const METRIC_LABEL = { add01: "ADD<0.1d", adds01: "ADD-S<0.1d" };

  // 77 windows, 4,475 frames: >=8 consecutive frames with >=50% of the object hand-covered.
  const WINDOWS = {
    add01: { fp: 3.5, ftv: 17.5, off: 17.8, co: 34.3 },
    adds01: { fp: 19.6, ftv: 41.1, off: 38.1, co: 64.5 },
    addCm: { fp: 11.5, ftv: 5.8, off: 5.7, co: 3.8 },
  };

  // ~52k test frames pooled over HOT3D, ARCTIC, OakInk2; binned by hand occlusion.
  const CURVE = {
    bins: ["0–10%", "10–20%", "20–30%", "30–50%", "50–100%"],
    x: [3.5, 14.7, 24.7, 39.6, 61.7], // mean occlusion inside each bin
    n: [19861, 9875, 7745, 9802, 4705],
    add01: {
      fp: [12.5, 9.6, 6.2, 5.0, 1.8], ftv: [71.6, 55.4, 49.5, 40.2, 16.7],
      off: [69.9, 49.0, 45.4, 35.6, 14.8], co: [72.2, 57.7, 58.8, 54.9, 30.6],
    },
    adds01: {
      fp: [25.7, 25.0, 19.2, 20.0, 11.6], ftv: [89.1, 78.4, 72.8, 71.6, 39.4],
      off: [89.9, 74.4, 70.7, 66.6, 36.0], co: [91.5, 82.7, 82.5, 87.7, 62.2],
    },
  };

  // Object-mean mean ADD (cm) per dataset: union.<model>.<ds>.add_mean_cm (all test frames) and
  // occ_windows.<ds>.models.<model>.add_mean_cm (strictly occluded windows) — paper Fig. main (a), (c).
  const PER_DS = {
    datasets: [{ k: "hot3d", name: "HOT3D" }, { k: "arctic", name: "ARCTIC" }, { k: "oakink", name: "OakInk2" }],
    all: {
      hot3d: { fp: 13.08, ftv: 2.51, off: 5.44, co: 4.70 },
      arctic: { fp: 27.53, ftv: 2.18, off: 2.15, co: 2.03 },
      oakink: { fp: 18.83, ftv: 4.92, off: 4.99, co: 3.9465 }, // 3.9465: keep precision so it prints 3.9
    },
    occ: {
      hot3d: { fp: 14.27, ftv: 4.92, off: 5.98, co: 4.08 },
      arctic: { fp: 12.93, ftv: 2.55, off: 4.61, co: 1.95 },
      oakink: { fp: 11.31, ftv: 6.03, off: 5.74, co: 3.94 },
    },
  };
  // Mean hand occlusion (% of the object covered by hands), frame-weighted. All test frames: mean of
  // data/occluded/occlusion/<ds>.csv "occ" (the file behind dataset_stats.occ_median); occluded windows:
  // the tau=0.5 windows of data/occluded/windows.json (n-weighted mean_occ). 2026-11-11 paper-figure bank.
  const MEAN_OCC = {
    all: { hot3d: 12.2, arctic: 9.5, oakink: 26.4 },
    occ: { hot3d: 65.8, arctic: 59.1, oakink: 62.1 },
  };
  const YCUT = 10; // cm; FoundationPose bars above this are drawn broken with the true value printed

  const NS = "http://www.w3.org/2000/svg";
  const fmt = (v) => v.toFixed(1) + "%";
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function txt(tag, attrs, s, parent) { const e = el(tag, attrs, parent); e.textContent = s; return e; }

  function tooltip(host) {
    const t = document.createElement("div");
    t.className = "tip";
    host.appendChild(t);
    return {
      show(head, rows, x, y) {
        t.replaceChildren();
        const h = document.createElement("div"); h.className = "tip-h"; h.textContent = head; t.appendChild(h);
        for (const r of rows) {
          const row = document.createElement("div"); row.className = "tip-r";
          const key = document.createElement("i"); key.style.setProperty("--c", r.c);
          const b = document.createElement("b"); b.textContent = r.v;
          const s = document.createElement("span"); s.textContent = r.name;
          row.append(key, b, s); t.appendChild(row);
        }
        const hw = host.clientWidth, tw = t.offsetWidth || 220;
        const left = x + 14 + tw > hw ? x - 14 - tw : x + 14; // flip left near the right edge
        t.style.left = Math.max(0, left) + "px";
        t.style.top = Math.max(0, y - 10) + "px";
        t.classList.add("on");
      },
      hide() { t.classList.remove("on"); },
    };
  }

  // A bar whose data end is rounded (r=4) and whose baseline end is square.
  function barPath(x0, y, w, h, r) {
    r = Math.min(r, w, h / 2);
    if (w <= 0) return "";
    return `M${x0},${y} H${x0 + w - r} Q${x0 + w},${y} ${x0 + w},${y + r} V${y + h - r} Q${x0 + w},${y + h} ${x0 + w - r},${y + h} H${x0} Z`;
  }

  // -------------------------------------------------------------------- bars
  function drawBars(host, metric) {
    host.replaceChildren();
    const W = 470, L = 168, R = 52, T = 6, rowH = 46, barH = 20;
    const H = T + rowH * MODELS.length + 30;
    const pw = W - L - R;
    const xs = (v) => L + (v / 100) * pw;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `${METRIC_LABEL[metric]} recall in strictly occluded windows, by model` }, host);

    for (const g of [0, 25, 50, 75, 100]) {
      el("line", { class: g === 0 ? "base" : "grid", x1: xs(g), x2: xs(g), y1: T, y2: T + rowH * MODELS.length }, svg);
      txt("text", { class: "tick", x: xs(g), y: T + rowH * MODELS.length + 16, "text-anchor": "middle" }, g + "%", svg);
    }
    const tip = tooltip(host);
    MODELS.forEach((m, i) => {
      const v = WINDOWS[metric][m.k];
      const y = T + i * rowH + (rowH - barH) / 2;
      const g = el("g", { class: "row" }, svg);
      txt("text", { class: "cat", x: L - 12, y: y + barH / 2 + 4, "text-anchor": "end" }, m.name, g);
      el("path", { class: "bar", d: barPath(xs(0), y, xs(v) - xs(0), barH, 4), fill: m.c }, g);
      txt("text", { class: "val", x: xs(v) + 7, y: y + barH / 2 + 4 }, fmt(v), g);
      const hit = el("rect", { class: "bar-hit", x: 0, y: T + i * rowH, width: W, height: rowH, tabindex: 0,
        "aria-label": `${m.name}: ${fmt(v)} ${METRIC_LABEL[metric]}, mean ADD ${WINDOWS.addCm[m.k]} cm` }, g);
      const show = () => {
        svg.querySelectorAll("g.row").forEach((r) => r.classList.toggle("dim", r !== g));
        const sx = host.clientWidth / W;
        tip.show(m.name, [
          { c: m.c, v: fmt(v), name: METRIC_LABEL[metric] + " recall" },
          { c: m.c, v: WINDOWS.addCm[m.k].toFixed(1) + " cm", name: "mean ADD" },
        ], xs(v) * sx, (y - 6) * sx);
      };
      const hide = () => { svg.querySelectorAll("g.row").forEach((r) => r.classList.remove("dim")); tip.hide(); };
      hit.addEventListener("pointerenter", show); hit.addEventListener("pointerleave", hide);
      hit.addEventListener("focus", show); hit.addEventListener("blur", hide);
    });
  }

  // -------------------------------------------------------------------- lines
  function drawLines(host, metric) {
    host.replaceChildren();
    const W = 600, L = 40, R = 118, T = 10, B = 40, H = 300;
    const pw = W - L - R, ph = H - T - B;
    const xs = (v) => L + (v / 70) * pw;
    const ys = (v) => T + ph - (v / 100) * ph;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `${METRIC_LABEL[metric]} recall versus hand occlusion, four models` }, host);

    for (const g of [0, 25, 50, 75, 100]) {
      el("line", { class: g === 0 ? "base" : "grid", x1: L, x2: L + pw, y1: ys(g), y2: ys(g) }, svg);
      txt("text", { class: "tick", x: L - 8, y: ys(g) + 4, "text-anchor": "end" }, g + "%", svg);
    }
    for (const g of [0, 10, 20, 30, 40, 50, 60, 70]) {
      txt("text", { class: "tick", x: xs(g), y: T + ph + 17, "text-anchor": "middle" }, g + "%", svg);
    }
    txt("text", { class: "axis-t", x: L + pw / 2, y: H - 4, "text-anchor": "middle" },
      "fraction of the object covered by hands", svg);

    const xh = el("line", { class: "xhair", x1: 0, x2: 0, y1: T, y2: T + ph, opacity: 0 }, svg);
    const dots = {};
    for (const m of MODELS) {
      const ys_ = CURVE[metric][m.k];
      el("path", { class: "ln", stroke: m.c,
        d: ys_.map((v, i) => (i ? "L" : "M") + xs(CURVE.x[i]) + "," + ys(v)).join(" ") }, svg);
      dots[m.k] = ys_.map((v, i) => el("circle", { class: "dot", cx: xs(CURVE.x[i]), cy: ys(v), r: 4, fill: m.c }, svg));
    }
    // Direct label for the series the story is about; the legend carries the rest.
    const last = CURVE[metric].co[4];
    txt("text", { class: "val", x: xs(CURVE.x[4]) + 10, y: ys(last) - 2 }, "Contact CO.", svg);
    txt("text", { class: "tick", x: xs(CURVE.x[4]) + 10, y: ys(last) + 13 }, fmt(last), svg);

    const tip = tooltip(host);
    const hit = el("rect", { x: L - 10, y: T, width: pw + 20, height: ph, fill: "transparent", tabindex: 0,
      "aria-label": "Recall by occlusion bin; use arrow keys to step through bins" }, svg);
    let cur = -1;
    const at = (i) => {
      cur = i;
      const x = xs(CURVE.x[i]);
      xh.setAttribute("x1", x); xh.setAttribute("x2", x); xh.setAttribute("opacity", 1);
      for (const m of MODELS) dots[m.k].forEach((d, j) => d.setAttribute("r", j === i ? 5.5 : 4));
      const sx = host.clientWidth / W;
      const top = Math.min(...MODELS.map((m) => ys(CURVE[metric][m.k][i])));
      tip.show(`Occlusion ${CURVE.bins[i]} · mean ${CURVE.x[i]}% · ${CURVE.n[i].toLocaleString("en-US")} frames`,
        MODELS.slice().reverse().map((m) => ({ c: m.c, v: fmt(CURVE[metric][m.k][i]), name: m.name })),
        x * sx, top * sx);
    };
    const clear = () => {
      cur = -1; xh.setAttribute("opacity", 0); tip.hide();
      for (const m of MODELS) dots[m.k].forEach((d) => d.setAttribute("r", 4));
    };
    const nearest = (evt) => {
      const r = svg.getBoundingClientRect();
      const vx = ((evt.clientX - r.left) / r.width) * W;
      let best = 0;
      CURVE.x.forEach((x, i) => { if (Math.abs(xs(x) - vx) < Math.abs(xs(CURVE.x[best]) - vx)) best = i; });
      return best;
    };
    hit.addEventListener("pointermove", (e) => at(nearest(e)));
    hit.addEventListener("pointerleave", clear);
    hit.addEventListener("focus", () => at(cur < 0 ? 4 : cur));
    hit.addEventListener("blur", clear);
    hit.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { at(Math.min(4, cur + 1)); e.preventDefault(); }
      if (e.key === "ArrowLeft") { at(Math.max(0, cur - 1)); e.preventDefault(); }
    });
  }

  // -------------------------------------------------------------------- TL;DR: paper Fig. main (b)
  // Redraw of the paper's ADD<0.1d-by-hand-occlusion panel (scripts/fig_main.py of the 2026-11-11
  // figure bank): all four models, white-ringed markers, x up to 75%, and the bracket = paired gap
  // Contact CO. - FT-Vision in the most occluded bin (occ_curve_ci.pooled "ft-full on - vanilla FT:add01"
  // gap[4] = 13.9).
  const GAP_HI = 13.9;
  function drawPaperOcc(host) {
    if (!host) return;
    host.replaceChildren();
    const W = 360, H = 270, pl = 30, pr = 314, pt = 64, pb = 224, XMAX = 75;
    const px = (v) => pl + (v / XMAX) * (pr - pl), py = (v) => pb - (v / 100) * (pb - pt);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": "ADD<0.1d recall by hand occlusion for FoundationPose, FT-Vision, Contact CO. with contact off, and Contact CO.; in the most occluded bin Contact CO. leads FT-Vision by 14 points" }, host);
    // legend: 2 x 2, line + ringed dot, as in the paper
    MODELS.forEach((m, i) => {
      const lx = 6 + (i % 2) * 200, ly = 12 + Math.floor(i / 2) * 17;
      el("line", { class: "pf-ln", x1: lx, x2: lx + 20, y1: ly, y2: ly, stroke: m.c }, svg);
      el("circle", { class: "pf-dot", cx: lx + 10, cy: ly, r: 3.6, fill: m.c }, svg);
      txt("text", { class: "pf-leg" + (m.k === "co" ? " pf-b" : ""), x: lx + 26, y: ly + 3.6 }, m.name, svg);
    });
    txt("text", { class: "pf-title", x: (pl + pr) / 2 + 10, y: pt - 10, "text-anchor": "middle" }, "ADD<0.1d (%) ↑", svg);
    for (const g of [0, 25, 50, 75, 100]) {
      el("line", { class: "pf-grid", x1: pl, x2: pr + 20, y1: py(g), y2: py(g) }, svg);
      txt("text", { class: "pf-tick", x: pl - 5, y: py(g) + 3.5, "text-anchor": "end" }, String(g), svg);
    }
    for (const t of [0, 25, 50, 75]) {
      el("line", { class: "pf-axis", x1: px(t), x2: px(t), y1: pb, y2: pb + 3 }, svg);
      txt("text", { class: "pf-tick pf-dk", x: px(t), y: pb + 14, "text-anchor": "middle" }, String(t), svg);
    }
    txt("text", { class: "pf-tick", x: (pl + pr) / 2 + 10, y: H - 12, "text-anchor": "middle" }, "hand occlusion of the object (%)", svg);
    for (const m of MODELS) {
      const v = CURVE.add01[m.k];
      el("path", { class: "pf-ln", stroke: m.c, d: v.map((y, i) => (i ? "L" : "M") + px(CURVE.x[i]) + "," + py(y)).join(" ") }, svg);
    }
    for (const m of MODELS) CURVE.add01[m.k].forEach((y, i) => el("circle", { class: "pf-dot", cx: px(CURVE.x[i]), cy: py(y), r: 3.6, fill: m.c }, svg));
    const hi = py(CURVE.add01.co[4]), lo = py(CURVE.add01.ftv[4]), bx = px(CURVE.x[4]) + 10;
    el("path", { class: "pf-brk", d: `M${bx - 3.5},${hi} H${bx} V${lo} H${bx - 3.5}` }, svg);
    txt("text", { class: "pf-gap", x: bx + 3, y: (hi + lo) / 2 + 4 }, "+" + GAP_HI.toFixed(0), svg);
  }

  // -------------------------------------------------------------------- per-dataset columns
  // A column whose data end (top) is rounded and whose baseline end is square.
  function colPath(x, y0, w, h, r) {
    if (h <= 0) return "";
    r = Math.min(r, w / 2, h);
    const y = y0 - h;
    return `M${x},${y0} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y0} Z`;
  }

  function drawPerDataset(host, split) {
    host.replaceChildren();
    const data = PER_DS[split];
    const W = 520, L = 34, R = 6, T = 22, B = 44, H = 210 + B;
    const pw = W - L - R, ph = H - T - B, pb = T + ph;
    const ys = (v) => (Math.min(v, YCUT) / YCUT) * ph;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `Mean ADD in centimeters per dataset, ${split === "occ" ? "strictly occluded windows" : "all test frames"}` }, host);
    for (const g of [0, 2, 4, 6, 8, 10]) {
      el("line", { class: g === 0 ? "base" : "grid", x1: L, x2: L + pw, y1: pb - ys(g), y2: pb - ys(g) }, svg);
      txt("text", { class: "tick", x: L - 7, y: pb - ys(g) + 4, "text-anchor": "end" }, String(g), svg);
    }
    txt("text", { class: "tick", x: L - 7, y: T - 10, "text-anchor": "end" }, "cm", svg);

    const tip = tooltip(host);
    const bw = 22, gap = 2, gw = pw / PER_DS.datasets.length;
    PER_DS.datasets.forEach((d, gi) => {
      const g = el("g", { class: "row" }, svg);
      const gx = L + gi * gw + (gw - (4 * bw + 3 * gap)) / 2;
      const cx = L + gi * gw + gw / 2;
      MODELS.forEach((m, si) => {
        const v = data[d.k][m.k], x = gx + si * (bw + gap), h = ys(v);
        el("path", { class: "bar", d: colPath(x, pb, bw, h, 4), fill: m.c }, g);
        if (v > YCUT) { // broken column: two surface-colored cuts + the true value above
          for (const dy of [10, 16]) el("line", { class: "brk", x1: x - 1, x2: x + bw + 1, y1: pb - h + dy + 3, y2: pb - h + dy - 3 }, g);
          txt("text", { class: "tick", x: x + bw / 2, y: pb - h - 6, "text-anchor": "middle" }, v.toFixed(1), g);
        }
      });
      txt("text", { class: "grp", x: cx, y: pb + 18, "text-anchor": "middle" }, d.name, g);
      txt("text", { class: "grp-sub", x: cx, y: pb + 34, "text-anchor": "middle" }, `mean occlusion ${MEAN_OCC[split][d.k].toFixed(1)}%`, g);
      const hit = el("rect", { class: "bar-hit", x: L + gi * gw, y: T, width: gw, height: ph, tabindex: 0,
        "aria-label": `${d.name}, mean occlusion ${MEAN_OCC[split][d.k]}%: ` + MODELS.map((m) => `${m.name} ${data[d.k][m.k].toFixed(1)} cm`).join(", ") }, g);
      const show = () => {
        svg.querySelectorAll("g.row").forEach((r) => r.classList.toggle("dim", r !== g));
        const sx = host.clientWidth / W;
        tip.show(`${d.name} · mean ADD · ${MEAN_OCC[split][d.k].toFixed(1)}% occluded`, MODELS.slice().reverse().map((m) => ({ c: m.c, v: data[d.k][m.k].toFixed(1) + " cm", name: m.name })),
          (gx + 4 * (bw + gap)) * sx, (T + 10) * sx);
      };
      const hide = () => { svg.querySelectorAll("g.row").forEach((r) => r.classList.remove("dim")); tip.hide(); };
      hit.addEventListener("pointerenter", show); hit.addEventListener("pointerleave", hide);
      hit.addEventListener("focus", show); hit.addEventListener("blur", hide);
    });
  }

  // -------------------------------------------------------------------- tables
  function table(host, head, rows) {
    host.replaceChildren();
    const t = document.createElement("table");
    const thead = t.createTHead().insertRow();
    head.forEach((h, i) => { const th = document.createElement("th"); th.textContent = h; if (i) th.className = "num"; thead.appendChild(th); });
    const tb = t.createTBody();
    rows.forEach((r) => { const tr = tb.insertRow(); r.forEach((c, i) => { const td = tr.insertCell(); td.textContent = c; if (i) td.className = "num"; }); });
    host.appendChild(t);
  }

  // Metric direction marks, used instead of "higher/lower is better" captions.
  const UP = " ↑", DOWN = " ↓";

  function render(metric) {
    document.querySelectorAll(".mlab").forEach((s) => { s.textContent = METRIC_LABEL[metric]; });
    drawBars(document.getElementById("chart-bars"), metric);
    drawLines(document.getElementById("chart-lines"), metric);
    table(document.getElementById("table-bars"), ["Model", "ADD<0.1d" + UP, "ADD-S<0.1d" + UP, "Mean ADD (cm)" + DOWN],
      MODELS.map((m) => [m.name, fmt(WINDOWS.add01[m.k]), fmt(WINDOWS.adds01[m.k]), WINDOWS.addCm[m.k].toFixed(1)]));
    table(document.getElementById("table-lines"), [METRIC_LABEL[metric] + UP, ...CURVE.bins],
      MODELS.map((m) => [m.name, ...CURVE[metric][m.k].map(fmt)]));
  }

  function legendInto(id, rect) {
    const legend = document.getElementById(id);
    if (!legend) return;
    if (rect) legend.classList.add("chart-legend--rect");
    for (const m of MODELS) {
      const s = document.createElement("span"); const i = document.createElement("i");
      i.style.setProperty("--c", m.c); s.append(i, document.createTextNode(m.name)); legend.appendChild(s);
    }
  }

  function init() {
    drawPaperOcc(document.getElementById("chart-mini"));
    legendInto("legend-lines", false);
    legendInto("legend-ds", true);
    drawPerDataset(document.getElementById("chart-ds-all"), "all");
    drawPerDataset(document.getElementById("chart-ds-occ"), "occ");
    const dsName = (k) => PER_DS.datasets.find((d) => d.k === k).name;
    table(document.getElementById("table-ds"),
      ["Mean ADD (cm)" + DOWN, ...PER_DS.datasets.map((d) => d.name + " (all)"), ...PER_DS.datasets.map((d) => dsName(d.k) + " (occluded)")],
      MODELS.map((m) => [m.name, ...PER_DS.datasets.map((d) => PER_DS.all[d.k][m.k].toFixed(1)),
        ...PER_DS.datasets.map((d) => PER_DS.occ[d.k][m.k].toFixed(1))])
        .concat([["Mean hand occlusion (%)", ...PER_DS.datasets.map((d) => MEAN_OCC.all[d.k].toFixed(1)),
          ...PER_DS.datasets.map((d) => MEAN_OCC.occ[d.k].toFixed(1))]]));
    const seg = document.getElementById("metric-seg");
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      render(b.dataset.m);
    });
    render("add01");
  }

  window.COCharts = { init };
})();
