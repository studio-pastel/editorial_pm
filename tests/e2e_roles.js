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

  /* ---------- owner ---------- */
  const cOwner = await mkctx('T_OWNER');
  let p = await open(cOwner);
  ok(await vis(p, '#login') && !(await vis(p, '#view-board')), 'first visit shows only the Google sign-in');
  await login(p);
  ok(!(await vis(p, '#login')) && await vis(p, '#view-board'), 'signed in as owner');
  ok(await p.evaluate(() => NS() === 128 && S.me.key === 'staff'), 'loaded 128 pages through the relay');
  ok(await vis(p, '#vt-expenses') && await vis(p, '#vt-members'), '社内 sees 経費 and メンバー tabs');
  ok(await p.textContent('#userChip') === '制作 太郎（社内）', 'user chip: ' + await p.textContent('#userChip'));
  await p.waitForTimeout(5000);
  ok(await p.evaluate(() => [...S.assign].filter(([, v]) => v.src.startsWith('PDF')).length === 10), 'folder PDFs downloaded via relay and placed (10 pages)');
  // members
  await p.click('#vt-members'); await p.uncheck('#mInvite');
  for (const [e, n, r] of [['client@example.ac.jp', '大学 担当', 'クライアント'], ['designer@example.com', 'デザイナーA', 'チームメンバー']]) {
    await p.uncheck('#mInvite'); await p.fill('#mEmail', e); await p.fill('#mName', n); await p.selectOption('#mRole', r); await p.click('#btnMemAdd'); await p.waitForTimeout(400);
  }
  ok(ss.getSheetByName('メンバー').cells.length === 4, 'two members added to メンバー tab (header + owner + 2)');
  {
    // renaming yourself shows at once (header, pickers) without reloading
    const row = p.locator('#memTable tbody tr', { hasText: '（あなた）' });
    const nm = row.locator('input[aria-label="名前"]'), was = await nm.inputValue();
    await nm.fill('制作 太郎（改）'); await row.locator('button:has-text("保存")').click(); await p.waitForTimeout(1500);
    const chip = await p.textContent('#userChip'), ppl = await p.evaluate(() => S.people.map((x) => x.name));
    ok(/制作 太郎（改）/.test(chip) && ppl.includes('制作 太郎（改）'), 'renamed member shows at once: ' + chip);
    const row2 = p.locator('#memTable tbody tr', { hasText: '（あなた）' });
    await row2.locator('input[aria-label="名前"]').fill(was); await row2.locator('button:has-text("保存")').click(); await p.waitForTimeout(1500);
  }
  // page detail: progress + comment + figure
  await p.click('#vt-board'); await p.click('.tile[data-k="2"]'); await p.waitForTimeout(500);
  ok(await vis(p, '#detail') && /P2/.test(await p.textContent('#dTitle')), 'clicking a page opens its detail: ' + await p.textContent('#dTitle'));
  {
    const exp = await p.evaluate(() => { const k = spreadKeys(curSpread + 1, NS(), S.set.binding); return [k.left, k.right].filter((x) => x !== null).map(keyLabel); });
    await p.click('#btnNext'); await p.waitForTimeout(300);
    const t = await p.textContent('#dTitle');
    ok(exp.some((l) => t.indexOf(l + '　') === 0 || t === l), 'turning the book moves the detail panel to the new spread: ' + t + ' / ' + exp.join(','));
    await p.click('.tile[data-k="2"]'); await p.waitForTimeout(400);
    ok(/^P2/.test(await p.textContent('#dTitle')), 'clicking a tile still opens that page');
  }
  const sel = p.locator('#dBody .stage select').first();
  await sel.selectOption('確定'); await p.waitForTimeout(800);
  const rowP2 = ss.getSheetByName('台割／表').cells.findIndex((r) => r[0] === '002');
  ok(ss.getSheetByName('台割／表').cells[rowP2][6] === '確定', '初校 of P2 saved to the sheet');
  ok(/初校 確定/.test(await p.textContent('.tile[data-k="2"] .tchip')), 'tile shows the stage chip');
  await p.fill('#dBody .cform textarea', '写真のトリミングを確認してください'); await p.click('#dBody .cform button'); await p.waitForTimeout(800);
  ok(ss.getSheetByName('コメント').cells[1][5] === '写真のトリミングを確認してください', 'comment saved');
  await p.click('#dBody button:has-text("図版を追加")'); await p.waitForTimeout(200);
  await p.locator('#dBody .form input[aria-label="図版番号"]').fill('2-1');
  await p.locator('#dBody .form textarea[aria-label="内容"]').fill('キャンパス全景（夕景）');
  await p.locator('#dBody .form select[aria-label="手配状況"]').selectOption('依頼中');
  await p.click('#dBody .form button:has-text("追加")'); await p.waitForTimeout(800);
  ok(ss.getSheetByName('図版').cells[1][1] === 'P2' && ss.getSheetByName('図版').cells[1][4] === 'キャンパス全景（夕景）', 'figure saved for P2');
  {
    // the figure list sorts by a clicked column (提供元・撮影者 here); blanks stay last, ties keep page order
    const r = await p.evaluate(async () => {
      const keep = S.figures;
      S.figures = [{ ID: 'a', 'ページ': 'P8', '提供元・撮影者': '矢野さん' }, { ID: 'b', 'ページ': 'P2', '提供元・撮影者': '衣笠さん' }, { ID: 'c', 'ページ': 'P4', '提供元・撮影者': '' }, { ID: 'd', 'ページ': 'P3', '提供元・撮影者': '矢野さん' }];
      setView('figures');
      const pages = () => [...document.querySelectorAll('#figTable tbody tr td:first-child')].map((td) => td.textContent);
      const th = () => [...document.querySelectorAll('#figTable th button')].find((b) => /提供元/.test(b.textContent));
      const first = pages();
      th().click(); const asc = pages(); const sortAttr = th().closest('th').getAttribute('aria-sort');
      th().click(); const desc = pages();
      const src = document.getElementById('figSource'); const opts = [...src.options].map((o) => o.textContent);
      src.value = 'n:矢野さん'; src.dispatchEvent(new Event('change')); const yano = pages();
      src.value = '-'; src.dispatchEvent(new Event('change')); const none = pages();
      src.value = ''; src.dispatchEvent(new Event('change'));
      const keepSet = S.settingsRows;
      S.settingsRows = (keepSet || []).concat([['ポートレートタブのリンク', 'ポートレート撮影予約ページ https://example.com/shoot/\nメモだけの行']]); renderFigures();
      const figHasLinks = !!document.querySelector('#view-figures .figlinks'); setView('cast');
      const links = [...document.querySelectorAll('#castLinks a')].map((a) => [a.textContent, a.getAttribute('href'), a.target]);
      S.settingsRows = (keepSet || []).concat([['図版タブのリンク', '旧 https://example.com/old/']]); renderCast();
      const legacy = [...document.querySelectorAll('#castLinks a')].map((a) => a.getAttribute('href'));
      S.settingsRows = keepSet;
      S.figures = keep; figSort = { key: 'ページ', dir: 1 }; renderFigures(); setView('board');
      return { first, asc, desc, sortAttr, opts, yano, none, links, legacy, figHasLinks };
    });
    ok(r.first.join() === 'P2,P3,P4,P8' && r.asc.join() === 'P2,P3,P8,P4' && r.desc.join() === 'P3,P8,P2,P4' && r.sortAttr === 'ascending', 'figure list sorts by 提供元・撮影者: ' + JSON.stringify(r));
    ok(r.opts.join() === 'すべて,衣笠さん,矢野さん,（未設定）' && r.yano.slice().sort().join() === 'P3,P8' && r.none.join() === 'P4', 'figure list filters by 提供元・撮影者: ' + JSON.stringify({ opts: r.opts, yano: r.yano, none: r.none }));
    ok(r.links.length === 1 && /ポートレート撮影予約ページ/.test(r.links[0][0]) && r.links[0][1] === 'https://example.com/shoot/' && r.links[0][2] === '_blank' && !r.figHasLinks, 'link at the top of the ポートレート tab (not 図版) from 設定: ' + JSON.stringify(r.links));
    ok(r.legacy.join() === 'https://example.com/old/', 'the old 設定 name 「図版タブのリンク」 still works');
  }
  await p.screenshot({ path: path.join(__dirname, 'out', 'pm_detail.png') });
  // expenses
  await p.click('#dClose'); await p.click('#vt-expenses'); await p.click('#btnExpAdd');
  await p.locator('#expFormBox input[aria-label="内容"]').fill('キャンパス撮影'); await p.locator('#expFormBox input[aria-label="支払先"]').fill('写真家A');
  const kinds = await p.locator('#expFormBox [aria-label="区分"] .segb').allTextContents();
  ok(kinds.join() === '交通費,印刷費,物品購入,食費,宿泊費,その他', '区分 choices: ' + kinds.join());
  ok(await p.locator('#expFormBox select[aria-label="承認"]').count() === 0 && await p.locator('#expFormBox .yen-mark').textContent() === '¥', 'no 承認; amount box has ¥');
  const whoOpts = await p.locator('#expFormBox select[aria-label="支払者"] option').allTextContents();
  ok(whoOpts.length >= 2 && whoOpts[0] === '（未選択）' && await p.inputValue('#expFormBox select[aria-label="支払者"]') !== '', '支払者 picks a member (defaults to me): ' + whoOpts.join('/'));
  await p.click('#expFormBox .segb:has-text("宿泊費")');
  await p.locator('#expFormBox input[aria-label="内容"]').scrollIntoViewIfNeeded(); await p.locator('#expFormBox').screenshot({ path: path.join(__dirname, 'out', 'pm_expform.png') });
  await p.locator('#expFormBox input[aria-label="金額（税込）"]').fill('５５０００円');
  ok(await p.inputValue('#expFormBox input[aria-label="金額（税込）"]') === '55,000', 'full-width amount becomes half-width with commas: ' + await p.inputValue('#expFormBox input[aria-label="金額（税込）"]'));
  await p.click('#expFormBox button:has-text("追加")'); await p.waitForTimeout(800);
  const er = ss.getSheetByName('経費').cells[1];
  ok(er[5] === 55000 && er[2] === '宿泊費' && er[6] === '制作 太郎' && er[8] === '未精算' && /^\d{4}\/\d{2}\/\d{2}$/.test(await p.locator('#expTable tbody td').first().textContent()) && /制作 太郎/.test(await p.textContent('#expSummary .owename')) && /¥55,000/.test(await p.textContent('#expSummary .oweamt')), 'expense saved and totalled: ' + JSON.stringify(er.slice(1, 9)));
  // no amount is fine; the list says so. The summary sits under the list
  await p.click('#btnExpAdd'); await p.locator('#expFormBox input[aria-label="内容"]').fill('レンタル見積り中');
  await p.locator('#expFormBox textarea[aria-label="備考"]').fill('金額は後日');
  await p.click('#expFormBox .quick button:has-text("昨日")');
  ok(await p.locator('#expFormBox .calbtn').count() === 1, 'date field has a calendar button');
  await p.click('#expFormBox button:has-text("追加")'); await p.waitForTimeout(800);
  ok(ss.getSheetByName('経費').cells.length === 3 && /金額未入力/.test(await p.textContent('#expTable')), 'expense without an amount is saved and marked 金額未入力');
  ok(/金額は後日/.test(await p.textContent('#expTable')), '備考 shown under 内容');
  ok(await p.locator('#expSummary .owelist li').count() === 2 && /金額未入力/.test(await p.textContent('#expSummary .owelist')) && await p.locator('#expSummary .kpi, #expSummary .bars').count() === 0, 'per-payer 未精算 card lists each item; no KPIs or bars');
  await p.locator('#expTable button.pillbtn').first().click(); await p.waitForTimeout(700);
  ok(ss.getSheetByName('経費').cells.slice(1).some((r) => r[8] === '精算済'), 'one click in the list marks 精算済');
  await p.locator('#view-expenses').screenshot({ path: path.join(__dirname, 'out', 'pm_expview.png') });
  ok(await p.evaluate(() => { const a = document.getElementById('expTable').getBoundingClientRect().top, b = document.getElementById('expSummary').getBoundingClientRect().top; return b > a; }), 'summary is below the list');
  await p.screenshot({ path: path.join(__dirname, 'out', 'pm_expenses.png') });
  // progress view
  await p.click('#vt-progress'); await p.waitForTimeout(400);
  ok(await p.locator('#progTable thead th').allTextContents().then((h) => h.includes('初校') && h.includes('再校')), 'progress view shows 初校 and 再校 columns');
  await p.screenshot({ path: path.join(__dirname, 'out', 'pm_progress.png') });
  // upload through relay (chunks)
  await p.click('#vt-board'); await p.click('[data-panel="panelDesign"]');
  await p.fill('#upStart', '表1');
  await p.setInputFiles('#designFile', path.join(__dirname, 'fixtures', 'test6.pdf')); await p.waitForTimeout(6000);
  ok(ss.getSheetByName('デザイン') && ss.getSheetByName('デザイン').cells[1] && ss.getSheetByName('デザイン').cells[1][4] === '表1', 'upload via relay recorded in デザイン: ' + await p.textContent('#designMsg'));
  ok(await p.evaluate(() => S.assign.get('F') && !S.assign.get('F').src.startsWith('PDF')), 'uploaded PDF placed on 表1');
  // a PDF with 見開き pages (one with 3mm bleed, one exact): each spread page is split onto the two pages of a spread
  await p.fill('#upStart', '1');
  await p.setInputFiles('#designFile', path.join(__dirname, 'fixtures', 'spread.pdf')); await p.waitForTimeout(6000);
  const spr = await p.evaluate(() => ['1', '2', '3', '4', '5'].map((k) => { const a = S.assign.get(k); return a ? k + ':' + a.page + (a.half || '') : k + ':-'; }).join(' '));
  ok(spr === '1:1 2:2L 3:2R 4:3L 5:3R', 'spread pages split L/R onto 2-3 and 4-5: ' + spr);
  ok(/見開き/.test(await p.textContent('#designMsg')) && /見開き/.test(await p.textContent('#designList')), 'message and list mention 見開き');
  const px = await p.evaluate(async () => {
    const col = async (k) => { const cv = await queueRender(() => renderAssigned(S.assign.get(k), 120), true); const g = cv.getContext('2d'); const pick = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3); return [pick(4, 8), pick(60, 85), pick(cv.width - 4, cv.height - 8)]; };
    return { l: await col('2'), r: await col('3'), g: await col('4'), y: await col('5') };
  });
  const is = (c, rgb) => c.every((v, i) => Math.abs(v - rgb[i]) < 40);
  ok(px.l.every((c) => is(c, [255, 0, 0])) && px.r.every((c) => is(c, [0, 0, 255])), 'bleed spread: left page all red, right page all blue (cut at the trim, no spill): ' + JSON.stringify([px.l, px.r]));
  ok(px.g.every((c) => is(c, [0, 153, 0])) && px.y.every((c) => is(c, [255, 230, 0])), 'exact spread: left green, right yellow: ' + JSON.stringify([px.g, px.y]));
  await p.click('.tile[data-k="3"]'); await p.waitForTimeout(400);
  ok(/見開きの右側/.test(await p.textContent('#dBody')), 'page detail says 見開きの右側');
  // ページ番号「表1を1ページ目（見返しなし）」 on a 台割 that has 表1・表2 rows and numbers the body from 001:
  // the sheet's own numbers win, nothing moves, and the panel says why
  await p.fill('#upStart', '1');
  await p.click('[data-panel="panelBook"]'); await p.waitForTimeout(200);
  const snap = () => p.evaluate(() => ({ t1: document.querySelector('.tile[data-k="1"]').textContent, tF: document.querySelector('.tile[data-k="F"]').textContent, lab: keyLabel(1), a: [...S.assign].map(([k, v]) => k + v.src + v.page + (v.half || '')).join() }));
  const nb0 = await snap();
  await p.selectOption('#nombre', 'cover'); await p.waitForTimeout(800);
  const nb = await snap();
  ok(JSON.stringify(nb) === JSON.stringify(nb0) && nb.lab === 'P1' && await p.isVisible('#nombreNote'), 'ページ番号「表1を1ページ目」 leaves a 表1・表2・001 台割 as written');
  await p.selectOption('#nombre', 'body'); await p.waitForTimeout(800);
  // 用紙: typed in 判型・製本, shown above the board and written to 設定
  await p.fill('#coverPaper', '架空コート 180kg'); await p.fill('#bodyPaper', '架空上質 70kg'); await p.waitForTimeout(400);
  ok(/表紙：架空コート 180kg\n本文：架空上質 70kg/.test(await p.textContent('#boardInfo')), 'paper names shown: ' + await p.textContent('#boardInfo'));
  await p.click('#btnSaveSet'); await p.waitForTimeout(1500);
  ok(ss.sheets.find((x) => x.name === '設定').cells.some((r) => r[0] === '表紙の用紙' && r[1] === '架空コート 180kg'), '用紙 saved to 設定');
  ok(await p.evaluate(() => keyLabel(1) === 'P1' && document.getElementById('upStart').value === '1'), 'back to 表2の次を1ページ目');

  /* ---------- client ---------- */
  const cClient = await mkctx('T_CLIENT');
  p = await open(cClient); await login(p);
  ok(await p.evaluate(() => S.me && S.me.key === 'client'), 'client signed in');
  ok(await vis(p, '#vt-expenses') && !(await vis(p, '#vt-members')), 'client sees 経費 but not メンバー');
  await p.click('.tile[data-k="2"]'); await p.waitForTimeout(400);
  ok(await p.locator('#dBody .stage select').first().isDisabled(), 'client cannot change progress');
  await p.fill('#dBody .cform textarea', '承知しました。差し替え写真を送ります'); await p.click('#dBody .cform button'); await p.waitForTimeout(800);
  ok(W.mails.length === 0, 'client comment: no mail at once');
  W.G.flushAll_(Date.now() + 2 * 86400e3);
  ok(W.mails.length === 1 && W.mails[0].to === 'owner@example.com' && /page=P2/.test(W.mails[0].body), 'at the next 18:00 社内 gets a mail with a link to P2');
  await p.click('#dClose'); await p.click('#vt-expenses'); await p.waitForTimeout(300);
  ok(!(await vis(p, '#btnExpAdd')) && /¥55,000/.test(await p.textContent('#expTable')), 'client reads expenses, cannot add');

  /* ---------- external ---------- */
  const cExt = await mkctx('T_EXT');
  p = await open(cExt, '&page=P2'); await login(p); await p.waitForTimeout(500);
  ok(!(await vis(p, '#vt-expenses')) && !(await vis(p, '#vt-members')), 'external sees neither 経費 nor メンバー');
  ok(await vis(p, '#detail') && /P2/.test(await p.textContent('#dTitle')), '?page=P2 opens the page detail');
  ok(!(await p.locator('#dBody .stage select').first().isDisabled()), 'external can change progress');
  await p.locator('#dBody .stage select').nth(1).selectOption('調整中'); await p.waitForTimeout(800);
  ok(ss.getSheetByName('台割／表').cells[rowP2][7] === '調整中', 'external updated 再校');
  ok(W.mails.length === 1, 'status change by チームメンバー: nothing mailed at once');
  await p.fill('#dBody .cform textarea', '再校の修正を入れました'); await p.click('#dBody .cform button'); await p.waitForTimeout(800);
  W.G.flushAll_(Date.now() + 2 * 86400e3);
  ok(W.mails.length === 2 && W.mails[1].to === 'owner@example.com' && /初校|再校/.test(W.mails[1].body) && /再校の修正/.test(W.mails[1].body), '社内 gets comment + progress in one mail; the クライアント who commented earlier gets nothing');
  await p.click('#vt-comments'); await p.waitForTimeout(300);
  ok((await p.locator('#commentList > li').count()) === 3, 'comments view lists the 3 open comments');

  /* ---------- stranger ---------- */
  const cStr = await mkctx('T_STRANGER');
  p = await open(cStr); await login(p);
  ok(/メンバーに登録されていません/.test(await p.textContent('#loginMsg')) && await vis(p, '#btnSwitch'), 'stranger told they are not a member');

  console.log('ERRORS:', errs.length ? errs.slice(0, 8).join('\n') : 'none');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
