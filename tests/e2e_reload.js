const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path');
const { makeWorld } = require('../relay/gasmock.js');
const NM = path.join(__dirname, 'node_modules');
const LIBS = { 'three.js/r128/three.min.js': NM + '/three/build/three.min.js', 'pdf.js/3.11.174/pdf.min.js': NM + '/pdfjs-dist/build/pdf.min.js', 'pdf.js/3.11.174/pdf.worker.min.js': NM + '/pdfjs-dist/build/pdf.worker.min.js', 'marked@12.0.2/marked.min.js': NM + '/marked/marked.min.js', 'dompurify@3.1.7/dist/purify.min.js': NM + '/dompurify/dist/purify.min.js' };
const HTML = fs.readFileSync(path.join(__dirname, 'test_index.html'), 'utf8');
const CLIENT = '89787741926-q2oegplkho4ulh38cpj9p8grkg718til.apps.googleusercontent.com';
const tok = (email, name) => ({ aud: CLIENT, email, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600), name });
const W = makeWorld({ owner: 'owner@example.com', tokens: { T_OWNER: tok('owner@example.com', '制作 太郎'), T_CLIENT: tok('client@example.ac.jp', '大学 担当'), T_EXT: tok('designer@example.com', 'デザイナーA'), T_STRANGER: tok('who@example.com', '誰か') } });
const SID = 'TESTSHEET000000000000000000000000000000000A', FOLDER = 'TESTFOLDER00000000000000000000000';
const daiwari = require('./fixtures/daiwari.js')();
daiwari[0].splice(7, 0, '再校'); daiwari.slice(1).forEach((r) => r.splice(7, 0, ''));      // a second proof round
const ss = W.addSheet(SID, 'サンプル冊子2028_台割', [
  { title: '台割／表', cells: daiwari, validation: { 6: ['未／待ち', '未／着手OK', '調整中', '確定'] } },
  { title: '設定', cells: [['項目', '値'], ['デザインフォルダ', 'https://drive.google.com/drive/folders/' + FOLDER], ['台割タブ', '台割／表']] }
], 'PARENT');
W.folders.ROOT = { name: 'root' }; W.folders.PARENT = { name: '案件' }; W.folders[FOLDER] = { name: '_design', parent: 'PARENT' };
W.files.PDFMARKS0000000000000A = { name: 'Layout-01.pdf', mime: 'application/pdf', bytes: fs.readFileSync(path.join(__dirname, 'fixtures', 'marks.pdf')), parents: [FOLDER] };
W.files.PDFSIX00000000000000B = { name: 'Layout-02.pdf', mime: 'application/pdf', bytes: fs.readFileSync(path.join(__dirname, 'fixtures', 'test6.pdf')), parents: [FOLDER] };
const GIS = `window.google = { accounts: { id: {
  initialize(cfg) { window.__gis = cfg; },
  renderButton(el) { const b = document.createElement('button'); b.id = 'mockGsi'; b.textContent = 'Googleでログイン'; b.onclick = () => window.__gis.callback({ credential: window.__TOKEN || 'T_OWNER' }); el.appendChild(b); },
  disableAutoSelect() {} } } };`;
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errs = [];
  const mkctx = async (token) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await ctx.addInitScript((t) => { window.__TOKEN = t; }, token);
    await ctx.route('**/*', async (route) => {
      const req = route.request(), u = req.url();
      if (u.startsWith('https://studio-pastel.github.io/')) return route.fulfill({ contentType: 'text/html', body: HTML });
      for (const k in LIBS) if (u.includes(k)) return route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(LIBS[k]) });
      if (u.startsWith('https://accounts.google.com/gsi/client')) return route.fulfill({ contentType: 'application/javascript', body: GIS });
      if (u.startsWith('https://relay.test/exec')) {
        const out = W.G.doPost({ postData: { contents: req.postData() } }).content;
        return route.fulfill({ status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: out });
      }
      return route.abort();
    });
    return ctx;
  };
  const open = async (ctx, q) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|404/.test(m.text())) errs.push(m.text()); }); await p.goto('https://studio-pastel.github.io/editorial_pm/?sheet=' + SID + (q || '')); await p.waitForTimeout(800); return p; };
  const login = async (p) => { await p.click('#mockGsi'); await p.waitForTimeout(2500); };
  const vis = (p, sel) => p.isVisible(sel);

  const cOwner = await mkctx('T_OWNER');
  const p = await open(cOwner);
  await login(p); await p.waitForTimeout(5000);
  const tile = (pg, k) => pg.evaluate((k) => { const t = document.querySelector('.tile[data-k="' + k + '"]'); return t ? t.textContent : ''; }, k);
  const placed = () => p.evaluate(() => [...S.assign].filter(([, v]) => v.src.startsWith('PDF')).map(([k, v]) => k + '=' + v.src + ':' + v.page).join(','));
  const sh = ss.sheets[0];
  // content edited in the sheet
  sh.cells[7][4] = '変更後の内容 5';
  const before = await placed();
  await p.click('#btnReload'); await p.waitForTimeout(5000);
  ok(/変更後の内容 5/.test(await tile(p, 5)), '再読み込み shows the edited 台割');
  ok(before === await placed() && await p.evaluate(() => !document.getElementById('btnReload').disabled), 'design placement redone, button usable again');
  // a row added at the end: the page count changes and the PDFs are placed again
  sh.cells.splice(131, 0, ['129', '右', '', '追加', '追加したページ', '', '', '', '', '']);
  await p.click('#btnReload'); await p.waitForTimeout(5000);
  ok(await p.evaluate(() => NS()) === 129 && /追加したページ/.test(await tile(p, 129)), 'a page added in the sheet appears after 再読み込み');
  // a PDF replaced in the design folder (same file, new content) is fetched again
  const n0 = await p.evaluate(() => S.sources.get('PDFMARKS0000000000000A').numPages);
  W.files.PDFMARKS0000000000000A.bytes = fs.readFileSync(path.join(__dirname, 'fixtures', 'test6.pdf')); W.files.PDFMARKS0000000000000A.updated = Date.now() + 60000;
  await p.click('#btnReload'); await p.waitForTimeout(8000);
  const n1 = await p.evaluate(() => S.sources.get('PDFMARKS0000000000000A').numPages);
  ok(n0 === 4 && n1 === 6 && /PDFMARKS0000000000000A:6/.test(await placed()), 'a replaced PDF is read again and placed (' + n0 + '→' + n1 + ' pages)');
  // a new tab shows the saved copy first, then the fresh sheet
  sh.cells[7][4] = '二度目の変更 5';
  const p2 = await open(cOwner); await p2.waitForTimeout(5000);
  ok(/二度目の変更 5/.test(await tile(p2, 5)), 'opening again shows the latest sheet');
  console.log(errs.length ? 'ERRORS: ' + errs.join(' | ') : 'ERRORS: none');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
