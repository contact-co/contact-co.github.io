#!/usr/bin/env node
// Builds the password-protected site from the plaintext source in site/ (which is never committed).
//
//   index.html     password page + loader (contains no content)
//   enc/page.bin   the page itself: HTML body, CSS, JS, data            (AES-256-GCM)
//   enc/<id>.bin   every file under site/assets/media, under opaque ids (AES-256-GCM)
//   enc/meta.json  public KDF parameters (salt, iterations)
//
// master = PBKDF2-SHA256(password, salt, ITER); encKey = HMAC(master, "enc"); macKey = HMAC(master, "mac").
// File ids and IVs are HMACs of (path, content), so a rebuild with the same password rewrites only
// files whose plaintext changed, which keeps the git history small.
//
// Usage: node tools/encrypt.mjs [--password <pw>] [--site <dir>] [--rotate-salt]
//        password falls back to $CO_SITE_PASSWORD, then to ./.site-password (git-ignored).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ITER = 600000;
const MIME = { ".mp4": "video/mp4", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".pdf": "application/pdf" };

function arg(name) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; }
const SITE = path.resolve(ROOT, arg("--site") || "site");
const ENC = path.join(ROOT, "enc");
let password = arg("--password") || process.env.CO_SITE_PASSWORD;
const pwFile = path.join(ROOT, ".site-password");
if (!password && fs.existsSync(pwFile)) password = fs.readFileSync(pwFile, "utf8").trim();
if (!password) { console.error("no password: pass --password, set CO_SITE_PASSWORD, or create .site-password"); process.exit(2); }
if (!fs.existsSync(path.join(SITE, "index.html"))) { console.error(`no plaintext site at ${SITE}`); process.exit(2); }

// ---------------------------------------------------------------- keys
fs.mkdirSync(ENC, { recursive: true });
const metaPath = path.join(ENC, "meta.json");
let meta = fs.existsSync(metaPath) && !process.argv.includes("--rotate-salt") ? JSON.parse(fs.readFileSync(metaPath, "utf8")) : null;
if (!meta || meta.iter !== ITER) meta = { v: 1, salt: crypto.randomBytes(16).toString("base64"), iter: ITER };
const master = crypto.pbkdf2Sync(password, Buffer.from(meta.salt, "base64"), meta.iter, 32, "sha256");
const hmac = (key, ...parts) => { const h = crypto.createHmac("sha256", key); parts.forEach((p) => h.update(p)); return h.digest(); };
const encKey = hmac(master, "enc");
const macKey = hmac(master, "mac");

const written = new Set();
let changed = 0;
function sealTo(name, aad, plain) {
  const iv = hmac(macKey, "iv\0", aad, "\0", crypto.createHash("sha256").update(plain).digest()).subarray(0, 12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  c.setAAD(Buffer.from(aad));
  const out = Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
  const file = path.join(ENC, name + ".bin");
  written.add(name + ".bin");
  if (fs.existsSync(file) && fs.readFileSync(file).equals(out)) return;
  fs.writeFileSync(file, out); changed++;
}

// ---------------------------------------------------------------- media
const map = {};
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (MIME[path.extname(e.name).toLowerCase()]) {
      const rel = path.relative(SITE, p).split(path.sep).join("/");
      const id = hmac(macKey, "id\0", rel).toString("hex").slice(0, 24);
      sealTo(id, id, fs.readFileSync(p));
      map[rel] = [id, MIME[path.extname(e.name).toLowerCase()]];
    }
  }
}
walk(path.join(SITE, "assets", "media"));

// ---------------------------------------------------------------- page bundle
const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
const head = html.slice(0, html.indexOf("<body"));
const body = html.slice(html.indexOf(">", html.indexOf("<body")) + 1, html.lastIndexOf("</body>"));
const title = (head.match(/<title>([\s\S]*?)<\/title>/) || [, "Contact CO."])[1];
const read = (rel) => fs.readFileSync(path.join(SITE, rel), "utf8");
const css = [...head.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="(assets\/[^"]+)"/g)].map((m) => read(m[1])).join("\n");
const js = [...body.matchAll(/<script[^>]+src="(assets\/[^"]+)"[^>]*><\/script>/g)].map((m) => read(m[1]));
const extHead = [...head.matchAll(/<link[^>]+href="(?!assets\/)[^"]*"[^>]*>/g)].map((m) => m[0]);
const extScripts = [...body.matchAll(/<script[^>]+src="(https?:[^"]+)"[^>]*><\/script>/g)].map((m) => m[0]);
const bodyHtml = body
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
  .replace(/\s(src|href|poster)="(assets\/[^"]+)"/g, (_, a, v) => ` data-e${a}="${v}"`);
const bundle = JSON.stringify({ title, css, js, html: bodyHtml, map });
sealTo("page", "page", Buffer.from(bundle));

// ---------------------------------------------------------------- loader page
const loader = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Contact CO.</title>
${extHead.join("\n")}
<style>
  html, body { margin: 0; height: 100%; background: #14110e; color: #f1ebe3; font-family: Inter, system-ui, sans-serif; }
  #gate { min-height: 100%; display: grid; place-items: center; padding: 24px; box-sizing: border-box; }
  #gate form { width: 100%; max-width: 380px; padding: 34px 30px 28px; border-radius: 18px; background: #231e19; border: 1px solid #352e27; box-shadow: 0 20px 60px rgba(0,0,0,.35); }
  #gate h1 { margin: 0; font-size: 1.7rem; letter-spacing: -0.02em; font-weight: 800; }
  #gate h1 span { color: #e0795c; }
  #gate p { margin: 8px 0 22px; color: #a99f93; font-size: .95rem; line-height: 1.5; }
  #gate input[type=password] { width: 100%; box-sizing: border-box; padding: 12px 14px; border-radius: 10px; border: 1px solid #4a4037; background: #1b1713; color: inherit; font: inherit; font-size: 1rem; outline: none; }
  #gate input[type=password]:focus { border-color: #e0795c; }
  #gate label { display: flex; align-items: center; gap: 8px; margin: 12px 0 18px; font-size: .86rem; color: #a99f93; }
  #gate button { width: 100%; padding: 11px; border: 0; border-radius: 999px; font: inherit; font-weight: 600; color: #fff; background: linear-gradient(135deg, #b3482f, #8f2f1d); cursor: pointer; }
  #gate button[disabled] { opacity: .6; cursor: progress; }
  #gate .err { min-height: 1.3em; margin: 12px 0 0; color: #f0a08a; font-size: .86rem; }
  #gate.hidden { display: none; }
</style>
</head>
<body>
<div id="gate" class="hidden">
  <form autocomplete="on">
    <h1><span>Contact</span> CO.</h1>
    <p>This project page is private until publication. Enter the password to continue.</p>
    <input type="text" name="username" value="contact-co" autocomplete="username" hidden>
    <input type="password" id="pw" autocomplete="current-password" placeholder="Password" required autofocus>
    <label><input type="checkbox" id="remember"> Remember on this device</label>
    <button type="submit">Enter</button>
    <p class="err" id="err" role="alert"></p>
  </form>
</div>
${extScripts.join("\n")}
<script>
(() => {
  "use strict";
  const META = ${JSON.stringify(meta)};
  const SKEY = "co-site-key:" + META.salt;
  const te = new TextEncoder();
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const b64 = (u) => btoa(String.fromCharCode(...u));
  const gate = document.getElementById("gate"), err = document.getElementById("err");

  async function deriveKey(pw) {
    const base = await crypto.subtle.importKey("raw", te.encode(pw), "PBKDF2", false, ["deriveBits"]);
    const master = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(META.salt), iterations: META.iter }, base, 256);
    const h = await crypto.subtle.importKey("raw", master, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", h, te.encode("enc")));
  }
  async function open(key, name) {
    const r = await fetch("enc/" + name + ".bin");
    if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { net: true });
    const buf = new Uint8Array(await r.arrayBuffer());
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12), additionalData: te.encode(name) }, key, buf.subarray(12));
  }
  const katexReady = () => new Promise((res) => {
    const t0 = Date.now();
    (function poll() { if (window.renderMathInElement || Date.now() - t0 > 5000) res(); else setTimeout(poll, 50); })();
  });

  async function unlock(raw, store) {
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const page = JSON.parse(new TextDecoder().decode(await open(key, "page")));
    if (store) store.setItem(SKEY, b64(raw));
    const cache = new Map();
    window.CO_ASSET = (p, useCache) => {
      const m = page.map[p];
      if (!m) return Promise.resolve(p);
      if (useCache && cache.has(p)) return cache.get(p);
      const pr = open(key, m[0]).then((pt) => URL.createObjectURL(new Blob([pt], { type: m[1] })));
      if (useCache) cache.set(p, pr);
      return pr;
    };
    await katexReady();
    document.title = page.title;
    const st = document.createElement("style"); st.textContent = page.css; document.head.appendChild(st);
    document.body.innerHTML = page.html;
    for (const a of ["src", "href", "poster"]) {
      document.querySelectorAll("[data-e" + a + "]").forEach((el) => {
        window.CO_ASSET(el.getAttribute("data-e" + a), true).then((u) => el.setAttribute(a, u));
      });
    }
    for (const code of page.js) { const s = document.createElement("script"); s.textContent = code; document.body.appendChild(s); }
    if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) setTimeout(() => t.scrollIntoView(), 50); }
  }

  function showGate(msg) { gate.classList.remove("hidden"); err.textContent = msg || ""; document.getElementById("pw").focus(); }
  gate.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = gate.querySelector("button"); btn.disabled = true; err.textContent = "";
    try {
      const raw = await deriveKey(document.getElementById("pw").value);
      await unlock(raw, document.getElementById("remember").checked ? localStorage : sessionStorage);
    } catch (x) {
      btn.disabled = false;
      showGate(x && x.net ? "Couldn't load the page (" + x.message + ")." : "Incorrect password.");
    }
  });

  const saved = sessionStorage.getItem(SKEY) || localStorage.getItem(SKEY);
  if (saved) unlock(unb64(saved), null).catch(() => { sessionStorage.removeItem(SKEY); localStorage.removeItem(SKEY); showGate(); });
  else showGate();
})();
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(ROOT, "index.html"), loader);
fs.writeFileSync(metaPath, JSON.stringify(meta) + "\n");

// ---------------------------------------------------------------- prune stale ciphertexts
let removed = 0;
for (const f of fs.readdirSync(ENC)) {
  if (f.endsWith(".bin") && !written.has(f)) { fs.unlinkSync(path.join(ENC, f)); removed++; }
}
const total = [...written].reduce((s, f) => s + fs.statSync(path.join(ENC, f)).size, 0);
console.log(`encrypted ${written.size} files (${(total / 1e6).toFixed(1)} MB); ${changed} written, ${removed} pruned`);
