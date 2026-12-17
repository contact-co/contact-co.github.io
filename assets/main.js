/* Contact CO. project page: players, pickers, nav, architecture diagram. */
(function () {
  "use strict";

  // Datasets to leave off the page entirely (e.g. ["arctic"] if a license forbids web display).
  const HIDE_DATASETS = [];

  const M = window.CO_MEDIA || { mocap: [], wild: [], kappa: [], fps: 15 };
  const FPS = M.fps || 15;
  const mocap = M.mocap.filter((w) => !HIDE_DATASETS.includes(w.dataset));
  const kappa = M.kappa.filter((w) => !HIDE_DATASETS.includes(w.dataset));
  const wild = M.wild;

  const MODELS = [
    { k: "fp", name: "FoundationPose", short: "FoundationPose", sub: "pretrained", c: "var(--m-fp)" },
    { k: "ftv", name: "FT-Vision", short: "FT-Vision", sub: "vision-only fine-tune", c: "var(--m-ftv)" },
    { k: "off", name: "Contact CO. (contact off)", short: "CO. off", sub: "contact zeroed", c: "var(--m-off)" },
    { k: "co", name: "Contact CO.", short: "Contact CO.", sub: "ours", c: "var(--m-co)" },
  ];
  const DATASETS = [
    { k: "all", label: "All" }, { k: "hot3d", label: "HOT3D" },
    { k: "arctic", label: "ARCTIC" }, { k: "oakink", label: "OakInk2" },
  ].filter((d) => !HIDE_DATASETS.includes(d.k));

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Asset resolution. The password-protected build installs window.CO_ASSET(path, cache), which
  // fetches the encrypted file and returns a blob URL of the decrypted bytes. Without it (plaintext
  // site) images use their path, and clips are still fetched into blobs so they are seekable on
  // servers that ignore Range requests (python -m http.server).
  const asset = (p) => (window.CO_ASSET ? window.CO_ASSET(p, true) : Promise.resolve(p));
  const clipURL = (p) => (window.CO_ASSET ? window.CO_ASSET(p, false) : fetch(p)
    .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
    .then((b) => URL.createObjectURL(b))
    .catch(() => p));

  function prepVideo(v) { v.muted = true; v.playsInline = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.loop = true; return v; }
  const safePlay = (v) => { const p = v.play(); if (p && p.catch) p.catch(() => {}); };

  // ------------------------------------------------------------------ SyncGroup
  // Plays N same-length clips in lockstep: the first video is the clock; the others are nudged
  // back onto it whenever they drift more than ~2 frames. Reports the current frame index.
  class SyncGroup {
    constructor(videos, onFrame) {
      this.v = videos.map(prepVideo);
      this.onFrame = onFrame || (() => {});
      this.n = 1; this.frame = -1; this.playing = false; this.userPaused = false; this.visible = false;
      this.rate = 1; this._raf = null; this._tick = this._tick.bind(this);
    }
    // Clips are fetched into blob URLs: a blob is always seekable, whereas a plain src is only
    // seekable when the server honors Range requests (python -m http.server does not).
    async load(srcs, n, poster) {
      const tok = (this._tok = (this._tok || 0) + 1);
      this.n = n; this.frame = -1;
      this.pause();
      if (poster) this.v.forEach((v, i) => { if (poster[i]) asset(poster[i]).then((u) => { if (tok === this._tok) v.poster = u; }); });
      const urls = await Promise.all(srcs.map(clipURL));
      if (tok !== this._tok) { urls.forEach((u) => u.startsWith("blob:") && URL.revokeObjectURL(u)); return; }
      (this._urls || []).forEach((u) => u.startsWith("blob:") && URL.revokeObjectURL(u));
      this._urls = urls;
      await Promise.all(this.v.map((v, i) => new Promise((res) => {
        const done = () => { v.removeEventListener("loadeddata", done); res(); };
        v.addEventListener("loadeddata", done);
        setTimeout(res, 6000);
        v.src = urls[i]; v.load();
      })));
      if (tok !== this._tok) return;
      this.v.forEach((v) => { v.currentTime = 0; v.playbackRate = this.rate; });
      this._emit(0);
      if (this.visible && !this.userPaused) this.play(); else this.pause();
    }
    play() {
      this.playing = true; this.v.forEach(safePlay);
      cancelAnimationFrame(this._raf); this._raf = requestAnimationFrame(this._tick);
      this.onState && this.onState(true);
    }
    pause() {
      this.playing = false; this.v.forEach((v) => v.pause()); cancelAnimationFrame(this._raf);
      this.onState && this.onState(false);
    }
    seek(i) {
      i = Math.max(0, Math.min(this.n - 1, i));
      const t = (i + 0.5) / FPS;
      this.v.forEach((v) => { v.currentTime = t; });
      this._emit(i);
    }
    setRate(r) { this.rate = r; this.v.forEach((v) => { v.playbackRate = r; }); }
    setVisible(on) {
      this.visible = on;
      if (on && !this.userPaused && !this.playing && this._urls) this.play();
      if (!on && this.playing) this.pause();
    }
    _emit(i) { if (i !== this.frame) { this.frame = i; this.onFrame(i); } }
    _tick() {
      if (!this.playing) return;
      const m = this.v[0], t = m.currentTime;
      for (let j = 1; j < this.v.length; j++) {
        const s = this.v[j];
        if (!s.seeking && Math.abs(s.currentTime - t) > 2 / FPS) s.currentTime = t;
        if (s.paused && !m.paused) safePlay(s);
      }
      this._emit(Math.min(this.n - 1, Math.floor(t * FPS + 1e-3)));
      this._raf = requestAnimationFrame(this._tick);
    }
  }

  // Shared visibility observer: plays a group while it is on screen, lazy-loads it first.
  const groups = new Map();
  const visIO = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const g = groups.get(e.target);
      if (!g) continue;
      if (e.isIntersecting && g.lazy) { const f = g.lazy; g.lazy = null; f(); }
      g.group.setVisible(e.isIntersecting);
    }
  }, { rootMargin: "200px 0px", threshold: 0.05 });
  function watch(elm, group, lazy) { groups.set(elm, { group, lazy }); visIO.observe(elm); }

  // ------------------------------------------------------------------ comparison player
  // opts.more: model keys whose tiles go in the collapsible ".cmp-more" row instead of the main grid.
  function makeComparison(root, opts) {
    const grid = $(".cmp-grid", root);
    const moreGrid = $(".cmp-more-grid", root);
    const more = (moreGrid && opts.more) || [];
    const grids = moreGrid ? [grid, moreGrid] : [grid];
    const tiles = MODELS.map((m) => {
      const fig = h("figure", "tile" + (m.k === "co" ? " tile--co" : ""));
      const head = h("div", "tile-head");
      const sw = h("i", "sw"); sw.style.setProperty("--c", m.c);
      head.append(sw, h("span", null, m.short), h("small", null, m.sub));
      const media = h("div", "tile-media");
      const v = document.createElement("video"); media.appendChild(v);
      fig.append(head, media);
      let foot = null;
      if (opts.metrics) { foot = h("div", "tile-foot"); fig.appendChild(foot); }
      (more.includes(m.k) ? moreGrid : grid).appendChild(fig);
      return { m, v, foot };
    });

    const play = $(".ctl-play", root), scrub = $(".ctl-scrub", root), frameLab = $(".ctl-frame", root);
    const occFill = $(".occ-fill", root), occVal = $(".occ-val", root);
    let cur = null;

    const group = new SyncGroup(tiles.map((t) => t.v), (i) => {
      scrub.value = i;
      if (cur) frameLab.textContent = `frame ${String(i + 1).padStart(String(cur.n).length, "0")} / ${cur.n}`;
      if (!opts.metrics || !cur) return;
      const vals = tiles.map((t) => cur.add[t.m.k][i]);
      const valid = vals.filter((x) => x != null);
      const best = valid.length ? Math.min(...valid) : null;
      tiles.forEach((t, j) => {
        const a = vals[j], ok = cur.ok[t.m.k][i];
        t.foot.replaceChildren();
        const s = h("span", a != null && a === best ? "best" : null, a == null ? "ADD —" : `ADD ${a.toFixed(1)} cm`);
        const mark = h("span", ok ? "okc" : "nok", ok ? "✓ <0.1d" : "✗");
        t.foot.append(s, mark);
      });
      const o = cur.occ[i];
      occFill.style.width = o + "%"; occVal.textContent = o + "%";
    });
    group.onState = (on) => { play.classList.toggle("paused", !on); play.setAttribute("aria-label", on ? "Pause" : "Play"); };
    // Snap the revealed tiles onto the clock as soon as the "other comparisons" row opens.
    const moreBox = moreGrid && moreGrid.closest("details");
    if (moreBox) moreBox.addEventListener("toggle", () => {
      if (!moreBox.open) return;
      const t = tiles[0].v.currentTime;
      tiles.forEach(({ v }) => { if (Math.abs(v.currentTime - t) > 1 / FPS) v.currentTime = t; if (group.playing) safePlay(v); });
    });

    play.addEventListener("click", () => {
      if (group.playing) { group.userPaused = true; group.pause(); } else { group.userPaused = false; group.play(); }
    });
    scrub.addEventListener("input", () => { group.userPaused = true; group.pause(); group.seek(+scrub.value); });
    $$(".ctl-speed button", root).forEach((b) => b.addEventListener("click", () => {
      $$(".ctl-speed button", root).forEach((x) => x.classList.toggle("on", x === b));
      group.setRate(+b.dataset.rate);
    }));

    function show(item) {
      cur = item;
      scrub.max = item.n - 1; scrub.value = 0;
      const ar = item.aspect || 1; // tiles take the clip's native aspect, so no frame is cropped
      grids.forEach((g) => { g.style.setProperty("--ar", ar); g.classList.toggle("cmp-grid--wide", ar >= 1.2); });
      const base = `assets/media/${opts.kind}/${item.id}/`;
      return group.load(MODELS.map((m) => base + m.k + ".mp4"), item.n, MODELS.map(() => base + "poster.jpg"));
    }
    return { group, show };
  }

  function makeStrip(stripEl, items, capFn, onPick) {
    stripEl.replaceChildren();
    const btns = items.map((it) => {
      const b = h("button"); b.type = "button"; b.setAttribute("role", "option");
      const img = document.createElement("img"); img.loading = "lazy"; img.alt = "";
      asset(`assets/media/${capFn.kind}/${it.id}/thumb.jpg`).then((u) => { img.src = u; });
      const cap = h("span", "t-cap", it.object); cap.appendChild(h("small", null, capFn.sub(it)));
      b.append(img, cap);
      if (capFn.badge) b.appendChild(h("span", "t-badge", capFn.badge(it)));
      b.addEventListener("click", () => select(it));
      stripEl.appendChild(b);
      return b;
    });
    function select(it) {
      btns.forEach((b, i) => { const on = items[i] === it; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
      onPick(it);
    }
    return { select, items };
  }

  // ------------------------------------------------------------------ results gallery
  function initMocap() {
    const root = $("#mocap-player");
    if (!root || !mocap.length) return;
    const player = makeComparison(root, { kind: "mocap", metrics: true });
    const pills = $("#ds-pills"), strip = $("#mocap-strip");
    let current = null, ds = "all";

    function build() {
      const items = mocap.filter((w) => ds === "all" || w.dataset === ds);
      const s = makeStrip(strip, items, { kind: "mocap", sub: (w) => `occl ${w.meanOcc}%`, badge: (w) => w.datasetLabel },
        (it) => { current = it; player.show(it); });
      s.select(items.includes(current) ? current : items[0]);
    }
    DATASETS.forEach((d) => {
      const n = d.k === "all" ? mocap.length : mocap.filter((w) => w.dataset === d.k).length;
      if (!n) return;
      const b = h("button", d.k === ds ? "on" : null, d.label); b.type = "button"; b.setAttribute("role", "tab");
      b.appendChild(h("span", "cnt", String(n)));
      b.addEventListener("click", () => { ds = d.k; $$("button", pills).forEach((x) => x.classList.toggle("on", x === b)); build(); });
      pills.appendChild(b);
    });
    watch(root, player.group, build);
  }

  function initWild() {
    const root = $("#wild-player");
    if (!root || !wild.length) return;
    // Top row: FoundationPose vs. Contact CO.; FT-Vision and CO. off sit in the "other comparisons" row.
    const player = makeComparison(root, { kind: "wild", metrics: false, more: ["ftv", "off"] });
    const strip = $("#wild-strip");
    watch(root, player.group, () => {
      const s = makeStrip(strip, wild, { kind: "wild", sub: (w) => `frames ${w.frames[0]}–${w.frames[1]}` }, (it) => player.show(it));
      s.select(wild[0]);
    });
  }

  // ------------------------------------------------------------------ TL;DR duo
  function initDuo() {
    const root = $("#duo");
    const item = mocap.find((w) => w.id === "oakink-tongs-915") || mocap[0];
    if (!root || !item) return;
    const ar = item.aspect || 1;
    root.style.setProperty("--ar", ar);
    root.style.setProperty("--duo-w", ar >= 1.2 ? "1180px" : "900px");
    const vids = $$("video", root);
    const chips = $$(".duo-add", root);
    const g = new SyncGroup(vids, (i) => {
      chips.forEach((c) => { const a = item.add[c.dataset.k][i]; c.textContent = a == null ? "" : `ADD ${a.toFixed(1)} cm`; });
    });
    watch(root, g, () => g.load(["ftv", "co"].map((k) => `assets/media/mocap/${item.id}/${k}.mp4`), item.n));
  }

  // ------------------------------------------------------------------ TL;DR contribution cards
  // Card 1 holds the paper's occlusion curve (charts.js), card 2 loops the mocap contact meshes,
  // card 3 a real Wuji glove clip.
  const CONTRIB_REAL = "bosch-case-458";
  function initContrib() {
    const root = $("#contrib");
    if (!root) return;
    const clip = (fig, src, poster) => {
      if (!fig) return;
      const g = new SyncGroup([$("video", fig)]);
      watch(fig, g, () => g.load([src], 1, [poster]));
    };
    clip($("#contrib-mocap"), "assets/media/suppl/contact_mesh.mp4", "assets/media/suppl/contact_mesh.jpg");
    const real = wild.find((w) => w.id === CONTRIB_REAL) || wild[0];
    if (real) clip($("#contrib-real"), `assets/media/wild/${real.id}/co.mp4`, `assets/media/wild/${real.id}/poster.jpg`);
  }

  // ------------------------------------------------------------------ hero mosaic
  function initMosaic() {
    const root = $("#mosaic");
    if (!root) return;
    const picks = [];
    const mw = mocap.slice(), ww = wild.slice();
    while (picks.length < 20 && (mw.length || ww.length)) {
      if (mw.length) picks.push(["mocap", mw.shift()]);
      if (mw.length) picks.push(["mocap", mw.shift()]);
      if (ww.length) picks.push(["wild", ww.shift()]);
    }
    let heroOn = true;
    const vids = picks.slice(0, 20).map(([kind, it], i) => {
      const v = prepVideo(document.createElement("video"));
      v.preload = "auto";
      const rate = 0.8 + 0.4 * ((i * 37) % 10) / 10;
      asset(`assets/media/${kind}/${it.id}/poster.jpg`).then((u) => { v.poster = u; });
      asset(`assets/media/${kind}/${it.id}/co.mp4`).then((u) => {
        v.src = u; v.playbackRate = rate; v.defaultPlaybackRate = rate;
        if (heroOn && !reduceMotion) safePlay(v);
      });
      root.appendChild(v);
      return v;
    });
    if (reduceMotion) return;
    new IntersectionObserver(([e]) => {
      heroOn = e.isIntersecting;
      vids.forEach((v) => { if (!v.src) return; if (heroOn) safePlay(v); else v.pause(); });
    }, { threshold: 0.05 }).observe(root);
  }

  // ------------------------------------------------------------------ contact extraction (supplementary-video shot)
  function initExtract() {
    const root = $("#extract");
    if (!root) return;
    const v = $("video", root);
    const g = new SyncGroup([v]);
    watch(root, g, () => g.load(["assets/media/suppl/contact_extraction.mp4"], 1, ["assets/media/suppl/contact_extraction.jpg"]));
  }

  // ------------------------------------------------------------------ kappa viewer
  function initKappa() {
    const root = $("#kappa");
    if (!root || !kappa.length) return;
    const vids = $$("video", root);
    const g = new SyncGroup(vids);
    const pills = $("#kappa-pills");
    const show = (it) => g.load(vids.map((v) => `assets/media/kappa/${it.id}/${v.dataset.s}.mp4`), it.n,
      vids.map((v) => (v.dataset.s === "context" ? `assets/media/kappa/${it.id}/poster.jpg` : null)));
    kappa.forEach((it, i) => {
      const b = h("button", i === 0 ? "on" : null, `${it.object} · ${it.datasetLabel}`); b.type = "button";
      b.addEventListener("click", () => { $$("button", pills).forEach((x) => x.classList.toggle("on", x === b)); show(it); });
      pills.appendChild(b);
    });
    watch(root, g, () => show(kappa[0]));
  }

  // ------------------------------------------------------------------ architecture diagram
  const ARCH = {
    cropA: {
      k: "Branch A · rendered", t: "Render at the hypothesis",
      p: "FoundationPose renders the object mesh at the current pose hypothesis \\(\\mathbf{T}_A\\) and crops a 160×160 window around it. Each crop holds RGB plus an XYZ map of points normalized by the hypothesis, \\(\\bar{\\mathbf{x}}=(\\mathbf{x}-\\mathbf{t}_A)/r\\).",
      c: "Contact CO. appends \\(\\kappa_A\\), which is high where the hypothesized surface passes near a contact point: a direct check of whether \\(\\mathbf{T}_A\\) agrees with the touch.",
    },
    cropB: {
      k: "Branch B · observed", t: "The same window, observed",
      p: "The same window is cropped from the observed RGB and depth (Depth Anything 3 estimates). Under hand occlusion this crop carries little object evidence, and that is where vision-only tracking drifts.",
      c: "\\(\\kappa_B\\) is computed from the observed XYZ map and marks where hand–object contact occurs in the image.",
    },
    enc: {
      k: "Shared encoder", t: "\\(E_A\\): one CNN for both branches",
      p: "A single CNN encodes the rendered and the observed crop with shared weights.",
      c: "Its first convolution grows from 6 to 7 input channels. The new slice (3,136 weights) starts at <b>zero</b>, so at step 0 the network computes exactly what pretrained FoundationPose does, and any change comes from training on contact.",
    },
    fuse: {
      k: "Fusion", t: "\\(E_{AB}\\): compare render vs. observation",
      p: "A second CNN fuses the A and B features. This is the render-and-compare step: the network looks at where the rendering disagrees with what it sees.",
    },
    heads: {
      k: "Heads", t: "Two transformer heads",
      p: "One head predicts the translation update \\(\\Delta\\mathbf{t}\\), the other the rotation update \\(\\Delta\\mathbf{R}\\).",
      c: "In Contact CO. (FT-Full) all 16.8M parameters are fine-tuned. The lighter FT-Ch and FT-Sep variants keep them frozen and add rank-8 LoRA adapters here instead.",
    },
    out: {
      k: "Output", t: "Pose update",
      p: "\\(\\mathbf{t}=\\mathbf{t}_A+r\\,\\Delta\\mathbf{t},\\ \\mathbf{R}=\\Delta\\mathbf{R}\\,\\mathbf{R}_A\\). While tracking, the previous frame's estimate becomes the next frame's hypothesis.",
    },
    contacts: {
      k: "Contact input", t: "Contact points \\(\\mathcal{C}_t\\)", contact: true,
      p: "Up to 64 3D points per frame. In training they are MANO hand vertices within −15 mm … 5 mm of the object surface, taken from motion capture. In the real world they are glove taxels above a force threshold. Without contact, \\(\\kappa\\equiv0\\).",
    },
    loss: {
      k: "Training signal", t: "Contact loss", contact: true,
      p: "After the predicted update, contact points should lie on the object surface: \\(\\mathcal{L}_\\text{contact}=\\tfrac{1}{|\\mathcal{C}|}\\sum_{\\mathbf{c}} d_\\mathcal{M}(\\hat{\\mathbf{T}}^{-1}\\mathbf{c})\\), added to FoundationPose's pose loss with \\(\\lambda=1\\).",
    },
  };

  function initArch() {
    const root = $("#arch");
    if (!root) return;
    const card = $("#arch-card");
    const ex = kappa.find((w) => w.dataset === "hot3d") || kappa[0];
    if (ex) $$("image[data-crop]", root).forEach((im) => asset(`assets/media/kappa/${ex.id}/${im.dataset.crop}.jpg`).then((u) => im.setAttribute("href", u)));
    let mode = "co", sel = "enc";

    function render() {
      const d = ARCH[sel];
      $$(".node", root).forEach((n) => n.classList.toggle("sel", n.dataset.k === sel));
      card.replaceChildren();
      const k = h("div", "ak" + (d.contact ? " c" : "")); k.textContent = d.k;
      const t = h("h4"); t.textContent = d.t;
      const p = h("p"); p.innerHTML = d.p; // static strings defined above
      card.append(k, t, p);
      if (d.c && mode === "co") { const c = h("p", "cnote"); c.innerHTML = d.c; card.appendChild(c); }
      if (window.renderMathInElement) window.renderMathInElement(card, KATEX_OPTS);
    }
    $$(".node", root).forEach((n) => {
      const pick = () => { if (mode === "fp" && ARCH[n.dataset.k].contact) return; sel = n.dataset.k; render(); };
      n.addEventListener("click", pick);
      n.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    });
    $$(".seg--arch button", root).forEach((b) => b.addEventListener("click", () => {
      mode = b.dataset.mode;
      $$(".seg--arch button", root).forEach((x) => x.classList.toggle("on", x === b));
      root.classList.toggle("mode-fp", mode === "fp");
      if (mode === "fp" && ARCH[sel].contact) sel = "enc";
      render();
    }));
    window.addEventListener("katex-ready", render);
    render();
  }

  // ------------------------------------------------------------------ chrome: top bar, dots, reveal
  function initChrome() {
    const bar = $("#topbar"), prog = $("#progress"), dots = $("#dots"), hero = $(".hero");
    const links = $$("a", dots);
    const secs = links.map((a) => document.getElementById(a.getAttribute("href").slice(1)));
    function onScroll() {
      const y = window.scrollY, H = document.documentElement.scrollHeight - innerHeight;
      prog.style.width = (H > 0 ? (100 * y) / H : 0) + "%";
      const past = y > hero.offsetHeight - 80;
      bar.classList.toggle("is-solid", past); dots.classList.toggle("is-on", past);
      let act = -1;
      secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * 0.45) act = i; });
      links.forEach((a, i) => a.classList.toggle("is-active", i === act));
      const s = secs[act];
      const host = s && (s.closest(".act") || s);
      dots.classList.toggle("on-light", !!host && !host.classList.contains("act--dark"));
    }
    addEventListener("scroll", onScroll, { passive: true }); onScroll();

    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-visible"); io.unobserve(e.target); } }),
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    $$(".reveal").forEach((e) => io.observe(e));

    const copy = $("#bib-copy");
    copy && copy.addEventListener("click", () => {
      navigator.clipboard.writeText($("#bibtex").textContent).then(() => {
        copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1500);
      });
    });
  }

  const KATEX_OPTS = {
    delimiters: [{ left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }],
    ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "svg"],
    throwOnError: false,
  };

  function boot() {
    initChrome();
    initMosaic();
    initDuo();
    initContrib();
    initMocap();
    initWild();
    initExtract();
    initKappa();
    initArch();
    if (window.COCharts) window.COCharts.init();
    if (window.renderMathInElement) {
      window.renderMathInElement(document.body, KATEX_OPTS);
      window.dispatchEvent(new Event("katex-ready"));
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
