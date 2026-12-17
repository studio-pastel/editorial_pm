/* ===== state, PDF cache, rendering ===== */
const $ = (id) => document.getElementById(id);
const S = {
  set: Object.assign({}, DEFAULTS, { folder: '', tab: '' }),
  colOverride: {},              // from 「設定」: key -> column index
  sheetId: '', sheetTitle: '', tabs: [], tabName: '',
  rows: null, headerRow: -1, map: null,
  model: { pages: new Map(), sections: [], n: 0, missing: [] },
  designs: [],                  // rows of 「デザイン」
  me: null, members: [], comments: [], figures: [], expenses: null, statusOptions: {}, settingsRows: [],
  folderFiles: [], folderErr: '', // PDFs in the design folder
  sources: new Map(),           // drive file id -> {id,name,kind:'pdf',blob,numPages,pdf,err}
  assign: new Map(),            // kstr -> {src, page, half}
  thumbs: new Map(),            // kstr -> data url
  loading: false
};
const kstr = (k) => String(k);
const NS = () => S.model.n;

/* ---- IndexedDB: downloaded PDFs, keyed by file id + checksum ---- */
const idb = {
  db: null,
  open() {
    return new Promise((res) => {
      setTimeout(() => res(false), 1500);   // never hold up the screen (e.g. right after a logout cleared the store)
      try {
        const rq = indexedDB.open('dandori-pages', 1);
        rq.onupgradeneeded = () => { rq.result.createObjectStore('pdf', { keyPath: 'k' }); };
        rq.onsuccess = () => { idb.db = rq.result; res(true); };
        rq.onerror = () => res(false);
        rq.onblocked = () => res(false);
      } catch (e) { res(false); }
    });
  },
  tx(mode, fn) {
    return new Promise((res) => {
      if (!idb.db) return res(null);
      try {
        const t = idb.db.transaction('pdf', mode);
        const r = fn(t.objectStore('pdf'));
        t.oncomplete = () => res(r && r.result !== undefined ? r.result : true);
        t.onerror = () => res(null); t.onabort = () => res(null);
      } catch (e) { res(null); }
    });
  },
  get(k) { return idb.tx('readonly', (os) => os.get(k)); },
  all() { return idb.tx('readonly', (os) => os.getAll()); },
  put(v) { return idb.tx('readwrite', (os) => os.put(v)); },
  del(k) { return idb.tx('readwrite', (os) => os.delete(k)); }
};
async function cachePrune(keep) {
  const all = (await idb.all() || []).filter((r) => String(r.k).indexOf('load:') !== 0);   // the saved project data is not a PDF
  if (!Array.isArray(all) || all.length <= keep) return;
  all.sort((a, b) => (a.t || 0) - (b.t || 0));
  for (const r of all.slice(0, all.length - keep)) await idb.del(r.k);
}

/* Japanese text in PDFs is usually set with CID fonts whose character maps (CMap) are not inside the file:
   without these tables pdf.js draws nothing for those characters (kanji vanish while Latin text shows). */
const PDF_ASSETS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/';
/* Fonts embedded in the PDF are drawn as outlines by PDF.js itself (disableFontFace) instead of being handed to the browser
   as web fonts: some browsers render the converted Japanese CID fonts of InDesign PDFs blank, so kanji vanish while kana and
   Latin text from other fonts still show. A page that uses a font NOT embedded in the file has no outlines to draw, so it is
   drawn from a second copy of the document that uses the browser's fonts (pdfPage below). */
const pdfOpen = (bytes, useBrowserFonts) => pdfjsLib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: !useBrowserFonts, cMapUrl: PDF_ASSETS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDF_ASSETS + 'standard_fonts/' }).promise;
async function pageUsesMissingFont(page) {
  const ops = await page.getOperatorList();
  for (let i = 0; i < ops.fnArray.length; i++) {
    if (ops.fnArray[i] !== pdfjsLib.OPS.setFont) continue;
    const id = ops.argsArray[i][0];
    try { const f = page.commonObjs.has(id) ? page.commonObjs.get(id) : null; if (f && f.missingFile) return true; } catch (e) { /* not a loaded font */ }
  }
  return false;
}
/** page n of a source, from the copy whose font handling suits that page */
async function pdfPage(src, n) {
  const pdf = await getPdf(src), page = await pdf.getPage(n);
  src.fontMode = src.fontMode || new Map();
  if (!src.fontMode.has(n)) src.fontMode.set(n, await pageUsesMissingFont(page));
  if (!src.fontMode.get(n)) return page;
  if (!src.pdfFF) src.pdfFF = pdfOpen(new Uint8Array(await (src.blob || (await loadBlob(src))).arrayBuffer()), true);
  return (await src.pdfFF).getPage(n);
}
/* the big libraries are not in the page: they load after the screen and the project data are on their way */
const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
let pdfLibP = null;
function pdfReady() {
  if (!pdfLibP) {
    pdfLibP = (window.pdfjsLib ? Promise.resolve() : loadScript(PDFJS_URL)).then(() => {
      if (!window.pdfjsLib) throw new Error('PDFライブラリを読み込めませんでした');
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    });
    pdfLibP.catch(() => { pdfLibP = null; });
  }
  return pdfLibP;
}

function srcFor(id, name) {
  let s = S.sources.get(id);
  if (!s) { s = { id, name: name || '', kind: 'pdf', blob: null, numPages: 0, pdf: null, err: '' }; S.sources.set(id, s); }
  if (name && !s.name) s.name = name;
  return s;
}
/* ---- downloads: outside the render queue, 2 at a time, smallest first, so one big PDF never holds up the others ---- */
const BIG_PDF = 30 * 1024 * 1024;
const DL = { active: 0, max: 2, wait: [] };
function dlSlot(size) {
  return new Promise((res) => { DL.wait.push({ size, res }); DL.wait.sort((a, b) => a.size - b.size); dlPump(); });
}
function dlPump() { while (DL.active < DL.max && DL.wait.length) { DL.active++; DL.wait.shift().res(); } }
function dlDone() { DL.active--; dlPump(); }
const blobLoads = new Map();
function srcProgress(src, p) {
  src.progress = p;
  const now = Date.now();
  if (p === null || !src.progShown || now - src.progShown > 400) {
    src.progShown = now;
    S.assign.forEach((a, k) => { if (a.src === src.id) refreshTile(k); });
    renderDesignListSoon();
  }
}
/** bytes from this browser's cache (same version) or through the relay */
function loadBlob(src) {
  if (src.blob) return Promise.resolve(src.blob);
  if (blobLoads.has(src.id)) return blobLoads.get(src.id);
  const p = (async () => {
    let meta;
    try { meta = await relayFileMeta(src.id); } catch (e) { src.err = e.message; throw new Error(src.err); }
    if (meta.name && !src.name) src.name = meta.name;
    src.size = meta.size; src.v = meta.v;
    const k = src.id + ':' + meta.v;
    const hit = await idb.get(k);
    if (hit && hit.blob) { src.blob = hit.blob; idb.put(Object.assign({}, hit, { t: Date.now() })); return src.blob; }
    await dlSlot(meta.size);
    try {
      srcProgress(src, 0);
      src.blob = await relayDownload(meta, (x) => srcProgress(src, x));
    } catch (e) { src.err = e.message; throw new Error(src.err); }
    finally { dlDone(); srcProgress(src, null); }
    await idb.put({ k, id: src.id, blob: src.blob, t: Date.now() });
    cachePrune(40);
    return src.blob;
  })();
  blobLoads.set(src.id, p);
  p.catch(() => blobLoads.delete(src.id));
  return p;
}
const pdfLoads = new Map();
/** a PDF failed before is not fetched again on its own: 「再試行」 clears src.err */
function getPdf(src) {
  if (src.pdf) return Promise.resolve(src.pdf);
  if (src.err) return Promise.reject(new Error(src.err));
  if (pdfLoads.has(src.id)) return pdfLoads.get(src.id);
  const p = (async () => {
    try { await pdfReady(); } catch (e) { throw new Error('PDFライブラリを読み込めませんでした'); }
    const blob = await loadBlob(src);
    if (src.pdf) return src.pdf;
    let pdf;
    try { pdf = await pdfOpen(new Uint8Array(await blob.arrayBuffer())); }
    catch (e) { src.err = 'PDFを開けませんでした（' + (e && e.message ? e.message : e) + '）'; throw new Error(src.err); }
    await readKinds(src, pdf);
    src.pdf = pdf; src.numPages = pdf.numPages; src.err = '';
    return pdf;
  })();
  pdfLoads.set(src.id, p);
  p.then(() => { if (src.kinds && src.kinds.indexOf('spread') >= 0) recomputeSoon(); renderDesignListSoon(); }, () => { pdfLoads.delete(src.id); renderDesignListSoon(); S.assign.forEach((a, k) => { if (a.src === src.id) refreshTile(k); }); });
  return p;
}
/** 'spread' for a PDF page about twice as wide as the trim (a 見開き page), else 'single' */
function pageKind(w, h) { return w / h > (S.set.w / S.set.h) * 1.5 ? 'spread' : 'single'; }
async function readKinds(src, pdf) {
  if (src.kinds && src.kinds.length === pdf.numPages) return src.kinds;
  const kinds = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const v = (await pdf.getPage(i)).getViewport({ scale: 1 });
    kinds.push(pageKind(v.width, v.height));
  }
  src.kinds = kinds;
  return kinds;
}
const kindOfSrc = (id, p) => { const s = S.sources.get(id); return s && s.kinds ? s.kinds[p - 1] || null : null; };
function retrySource(src) {
  src.err = ''; src.blob = null; src.pdf = null; src.pdfFF = null; src.fontMode = null; src.kinds = null;
  blobLoads.delete(src.id); pdfLoads.delete(src.id);
  S.assign.forEach((a, k) => { if (a.src === src.id) { dropThumb(k); texDrop(k); makeThumb(k); } });
  renderDesignListSoon(); if (V.ok) invalidate();
}
/** render job that first waits (outside the queue) for its PDF */
function renderWhenReady(srcId, fn, hi) {
  const src = S.sources.get(srcId);
  const ready = src && src.kind === 'pdf' && !src.pdf ? getPdf(src) : Promise.resolve();
  return ready.then(() => queueRender(fn, hi), () => undefined);
}
async function getBitmap(src) { throw new Error('画像には対応していません'); }

/* ---- region geometry: which part of the source page becomes the book page ---- */
function regionFor(nw, nh, half, pt) {
  const W = S.set.w, H = S.set.h;
  if (pt && !half) {
    // PDF page in points: a page larger than the trim by an even margin (bleed, crop marks) is cut to the trim, centred
    const wmm = nw * 25.4 / 72, hmm = nh * 25.4 / 72, bx = (wmm - W) / 2, by = (hmm - H) / 2;
    if (bx > -0.8 && by > -0.8 && bx < 30 && by < 30 && Math.abs(bx - by) < 2) {
      const k = 72 / 25.4, x = Math.max(0, bx) * k, y = Math.max(0, by) * k;
      return { x, y, w: Math.min(nw - 2 * x, W * k), h: Math.min(nh - 2 * y, H * k) };
    }
  }
  if (pt && half) {
    // a 見開き PDF page: two trims side by side (plus an even margin for bleed or crop marks); cut to the trims, then take one half
    const wmm = nw * 25.4 / 72, hmm = nh * 25.4 / 72, bx = (wmm - 2 * W) / 2, by = (hmm - H) / 2;
    if (bx > -0.8 && by > -0.8 && bx < 30 && by < 30 && Math.abs(bx - by) < 2) {
      const k = 72 / 25.4, x = Math.max(0, bx) * k, y = Math.max(0, by) * k, hw = Math.min((nw - 2 * x) / 2, W * k);
      return { x: half === 'L' ? x : x + hw, y, w: hw, h: Math.min(nh - 2 * y, H * k) };
    }
  }
  const b = Math.max(0, S.set.bleed || 0);
  let x0 = 0, x1 = nw, y0 = 0, y1 = nh;
  if (b > 0) {
    const fy = b / (H + 2 * b);
    y0 = nh * fy; y1 = nh * (1 - fy);
    if (!half) { const fx = b / (W + 2 * b); x0 = nw * fx; x1 = nw * (1 - fx); }
    else {
      const fx = b / (2 * W + 2 * b);
      if (half === 'L') { x0 = nw * fx; x1 = nw / 2; } else { x0 = nw / 2; x1 = nw * (1 - fx); }
    }
  } else if (half) { if (half === 'L') x1 = nw / 2; else x0 = nw / 2; }
  // cover-fit to trim aspect
  const ar = W / H, rw = x1 - x0, rh = y1 - y0;
  if (rw / rh > ar) { const nw2 = rh * ar, d = (rw - nw2) / 2; x0 += d; x1 -= d; }
  else { const nh2 = rw / ar, d = (rh - nh2) / 2; y0 += d; y1 -= d; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/* one render at a time; 3D textures (hi) jump ahead of board thumbnails (lo) */
const RQ = { hi: [], lo: [], running: false };
function queueRender(fn, hi) {
  return new Promise((res) => {
    (hi ? RQ.hi : RQ.lo).push(async () => { try { res(await fn()); } catch (e) { res(undefined); } });
    pumpRender();
  });
}
async function pumpRender() {
  if (RQ.running) return;
  RQ.running = true;
  try {
    while (RQ.hi.length || RQ.lo.length) { const job = RQ.hi.length ? RQ.hi.shift() : RQ.lo.shift(); await job(); }
  } finally { RQ.running = false; }
}

/** Draw the assigned design for a key into a new canvas of width px (null if none/fails). */
async function renderAssigned(a, widthPx) {
  const src = S.sources.get(a.src);
  if (!src) return null;
  const outW = Math.max(16, Math.round(widthPx)), outH = Math.round(outW * S.set.h / S.set.w);
  const out = document.createElement('canvas'); out.width = outW; out.height = outH;
  const g = out.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, outW, outH);
  if (src.kind === 'img') {
    const bmp = await getBitmap(src);
    const r = regionFor(bmp.width, bmp.height, a.half);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, outW, outH);
    return out;
  }
  const page = await pdfPage(src, a.page || 1);
  const v1 = page.getViewport({ scale: 1 });
  const r = regionFor(v1.width, v1.height, a.half, true);
  let scale = outW / r.w;
  const maxSide = 4096;
  if (v1.width * scale > maxSide || v1.height * scale > maxSide) scale = Math.min(maxSide / v1.width, maxSide / v1.height);
  const vp = page.getViewport({ scale });
  const tmp = document.createElement('canvas'); tmp.width = Math.ceil(vp.width); tmp.height = Math.ceil(vp.height);
  await page.render({ canvasContext: tmp.getContext('2d'), viewport: vp, background: 'rgb(255,255,255)' }).promise;
  g.imageSmoothingQuality = 'high';
  g.drawImage(tmp, r.x * scale, r.y * scale, r.w * scale, r.h * scale, 0, 0, outW, outH);
  tmp.width = tmp.height = 0;
  return out;
}

/* ---- thumbnails (data: URLs for the board — blob: images may be refused by the viewer's CSP) ---- */
const thumbBusy = new Set();
function dropThumb(k) { S.thumbs.delete(k); }
function makeThumb(k) {
  const a = S.assign.get(k);
  if (!a || thumbBusy.has(k)) return;
  if (k === 'S') { refreshTile(k); return; }
  thumbBusy.add(k);
  renderWhenReady(a.src, async () => {
    try {
      const cur = S.assign.get(k);
      if (!cur) return;
      const cv = await renderAssigned(cur, 260);
      if (!cv) return;
      const url = cv.toDataURL('image/jpeg', 0.82);
      if (S.assign.get(k) !== cur) return;
      S.thumbs.set(k, url);
      refreshTile(k);
    } catch (e) {
      S.thumbErr = (S.thumbErr || 0) + 1;
      if (S.onRenderError) S.onRenderError(k, e);
    } finally { thumbBusy.delete(k); }
  }).then(() => { thumbBusy.delete(k); });
}


/* ---- assignments come from the 「デザイン」 tab ---- */
function applyAssignments(next) {
  const changed = new Set();
  S.assign.forEach((v, k) => { const n = next.get(k); if (!n || n.src !== v.src || n.page !== v.page || n.half !== v.half) changed.add(k); });
  next.forEach((v, k) => { if (!S.assign.has(k)) changed.add(k); });
  S.assign = next;
  changed.forEach((k) => { dropThumb(k); texDrop(k); makeThumb(k); refreshTile(k); });
  return changed.size;
}
