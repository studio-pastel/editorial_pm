const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path');
const { makeWorld, jstDate } = require('../relay/gasmock.js');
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
  const SCHED = 'TESTSCHEDULE00000000000000000000000000000000';
  const D = (y, m, d) => jstDate(y, m, d, 0, 0, false, 'MM/dd');
  const rows = [['キックオフ', D(2026, 9, 29), D(2026, 9, 29)], ['印刷会社見積り（2社程度）', D(2026, 9, 30), D(2026, 10, 9)], ['イントロダクション及び台割CB（貴学）', D(2026, 10, 13), D(2026, 10, 30)],
    ['取材・撮影リスト作成', D(2026, 10, 19), D(2026, 10, 23)], ['アンケート、取材内容の確定', D(2026, 11, 1), D(2026, 12, 11)], ['デザインフォーマット／デザイン制作', D(2026, 11, 1), D(2026, 12, 18)],
    ['初校提出', D(2026, 12, 18), D(2026, 12, 18)], ['初校CB（貴学）', D(2027, 1, 4), D(2027, 1, 20)], ['2校ご提出／五月雨のお戻しを予想', D(2027, 1, 11), D(2027, 1, 29)],
    ['最終校ご確認（貴学）', D(2027, 2, 22), D(2027, 2, 26)], ['校了→入稿', D(2027, 3, 1), D(2027, 3, 1)], ['印刷工程進行', D(2027, 3, 15), D(2027, 3, 30)], ['納品', D(2027, 4, 1), D(2027, 4, 1)]];
  W.addSheet(SCHED, 'サンプル冊子_スケジュール案', [{ title: '制作スケジュール', cells: [[], ['サンプル冊子 2028 制作スケジュール'], ['2026/10/13時点'], [], ['内容', '開始日', '終了日', '日数', '2026年10月'], ['', '', '', '', D(2026, 10, 1)], ['', '', '', '', '木']].concat(rows.map((r) => r.concat([1]))) }], 'OTHER');
  W.folders.OTHER = { name: 'other' };
  ss.sheets.push(new (ss.sheets[0].constructor)(ss, 'メンバー', [['メール', '名前', '役割', 'メモ'], ['owner@example.com', '制作 太郎', '社内', ''], ['client@example.ac.jp', '大学 担当', 'クライアント', ''], ['designer@example.com', 'デザイナーA', '外部スタッフ', '']]));

  /* ---------- owner ---------- */
  const cOwner = await mkctx('T_OWNER');
  let p = await open(cOwner); await login(p);
  ok(await p.evaluate(() => S.me && S.me.key === 'staff'), 'owner signed in');
  ok(await vis(p, '#vt-schedule') && await vis(p, '#vt-tasks') && await vis(p, '#vt-minutes'), '社内 sees スケジュール・タスク・議事録 tabs');
  await p.click('[data-panel="panelProject"]');
  await p.fill('#projName', 'サンプル冊子2028');
  await p.fill('#schedUrl', 'https://docs.google.com/spreadsheets/d/' + SCHED + '/edit?usp=sharing');
  await p.click('#btnSaveProj'); await p.waitForTimeout(2500);
  ok(await p.title() === 'サンプル冊子2028' && await p.textContent('#brandTitle') === 'サンプル冊子2028', 'page title and header show 案件名: ' + await p.title());
  ok(ss.getSheetByName('設定').cells.some((c) => c[0] === '案件名' && c[1] === 'サンプル冊子2028') && ss.getSheetByName('設定').cells.some((c) => c[0] === 'スケジュールシート'), '案件名 and スケジュールシート saved in 設定');
  // schedule
  await p.click('#vt-schedule'); await p.waitForTimeout(500);
  ok(await p.textContent('#schTitle') === 'サンプル冊子 2028 制作スケジュール' && await p.textContent('#schAsOf') === '2026/10/13時点', 'schedule title and 時点');
  ok(await p.locator('#gantt .g-row:not(.g-headrow)').count() === rows.length, 'one Gantt row per item');
  ok(await p.locator('#gantt .g-ms').count() === 4 && await p.locator('#gantt .g-bar').count() === rows.length - 4, '1-day items as markers, the rest as bars');
  const wide = await p.evaluate(() => { const g = $('gantt'); return [g.scrollWidth, g.clientWidth]; });
  ok(wide[0] <= wide[1] + 1, 'Gantt fits the width at 1440px: ' + wide);
  await p.screenshot({ path: path.join(__dirname, 'out', 'w_schedule.png') });
  await p.click('#gantt .g-row:not(.g-headrow) >> nth=6 >> .g-label'); await p.waitForTimeout(200);
  ok(await vis(p, '#schEdit .schform') && /初校提出/.test(await p.textContent('#schEdit')), 'clicking an item opens the date editor');
  await p.fill('#schEdit input[aria-label="開始日"]', '2026-12-21'); await p.fill('#schEdit input[aria-label="終了日"]', '2026-12-21');
  await p.click('#schEdit button:has-text("保存")'); await p.waitForTimeout(800);
  const c = W.sheets[SCHED].getSheetByName('制作スケジュール').cells[13];
  ok(c[0] === '初校提出' && c[1] instanceof Date && c[1].disp === '12/21' && !(await vis(p, '#schEdit .schform')), 'date saved to the schedule sheet (shown as ' + (c[1] && c[1].disp) + ')');
  // tasks
  await p.click('#vt-tasks');
  // quick add: one line, Enter
  const parsed = await p.evaluate(() => { const T = new Date(2026, 10, 2); return ['表紙案の作成 @デザイナーA 11/20', '見積り 明日', '入稿 来週金曜', '確認 金曜', '年明け確認 1/10', 'P12/P13の確認', '12月1日 校了', '２０２７年２月３日　納品　＠大学'].map((t) => parseQuickTask(t, T)); });
  ok(JSON.stringify(parsed.map((x) => [x.title, x.who, x.due])) === JSON.stringify([['表紙案の作成', 'デザイナーA', '2026-11-20'], ['見積り', '', '2026-11-03'], ['入稿', '', '2026-11-13'], ['確認', '', '2026-11-06'], ['年明け確認', '', '2027-01-10'], ['P12/P13の確認', '', ''], ['校了', '', '2026-12-01'], ['納品', '大学', '2027-02-03']]), 'quick-add text parsing: ' + JSON.stringify(parsed.map((x) => [x.title, x.who, x.due])));
  await p.fill('#qaText', '撮影リストを大学に共有 @大学 2026/10/23'); await p.press('#qaText', 'Enter');
  await p.waitForFunction(() => S.tasks.length === 1, null, { timeout: 15000 }); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'qaText' && document.getElementById('qaText').value === ''), 'after Enter the box is empty and keeps the focus for the next task');
  await p.fill('#qaText', '印刷会社に見積り依頼 @印刷会社A'); await p.fill('#qaDue', '2099-01-10'); await p.click('#qaAdd');
  await p.waitForFunction(() => S.tasks.length === 2, null, { timeout: 15000 }); await p.waitForTimeout(300);
  const tk = ss.getSheetByName('タスク').cells;
  ok(tk.length === 3 && tk[1][3] === 'client@example.ac.jp' && tk[2][2] === '印刷会社A' && tk[2][3] === '', 'two tasks saved (member and free-text assignee)');
  ok(tk[1][1] === '撮影リストを大学に共有' && ss.getSheetByName('タスク').getRange(2, 5).getDisplayValue() === '2026/10/23' && ss.getSheetByName('タスク').getRange(3, 5).getDisplayValue() === '2099/01/10', 'title without the @ and the date; due dates saved');
  ok(await p.locator('#taskTable .trow').count() === 2 && /期限切れ/.test(await p.textContent('#taskTable')), 'list shows both, the past due one flagged');
  ok(await p.locator('#taskPeople').count() === 0, 'no per-assignee table');
  // Markdown in the task list; a memo past 5 lines is folded with a fade and opens in place
  await p.evaluate(() => { const x = S.tasks[0]; x['タスク'] = '**撮影**リストを共有'; x['メモ'] = '- **一行目**\n- 二\n- 三\n- 四\n- 五\n- 六\n- 七\n- 八'; S.tasks[1]['メモ'] = '短い`メモ`'; renderTasks(); });
  await p.waitForSelector('#taskTable .tmemo strong'); await p.waitForTimeout(300);
  const md = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('#taskTable .trow')], a = rows.find((r) => /撮影/.test(r.textContent)), b = rows.find((r) => /短い/.test(r.textContent));
    const w = a.querySelector('.tmemo-wrap'), m = a.querySelector('.tmemo');
    return { title: !!a.querySelector('.ttitle strong'), li: m.querySelectorAll('li').length, long: w.classList.contains('is-long'), folded: m.clientHeight < m.scrollHeight, tog: !a.querySelector('.tmore').hidden, shortTog: b.querySelector('.tmore').hidden, code: !!b.querySelector('.tmemo code') };
  });
  ok(md.title && md.li === 8 && md.long && md.folded && md.tog && md.shortTog && md.code, 'task Markdown + fold past 5 lines: ' + JSON.stringify(md));
  await p.click('#taskTable .tmore:not([hidden])');
  ok(await p.evaluate(() => { const m = [...document.querySelectorAll('#taskTable .tmemo-wrap')].find((w) => w.classList.contains('is-long')); return m.classList.contains('is-open') && m.querySelector('.tmemo').clientHeight >= m.querySelector('.tmemo').scrollHeight - 1 && m.querySelector('.tmore').textContent === 'たたむ'; }), 'opening shows the whole memo');
  await p.evaluate(() => renderTasks()); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!document.querySelector('#taskTable .tmemo-wrap.is-open')), 'opened memo stays open across a redraw');
  await p.evaluate(() => { S.tasks[0]['タスク'] = '撮影リストを大学に共有'; S.tasks[0]['メモ'] = ''; S.tasks[1]['メモ'] = ''; renderTasks(); });
  // the edit form keeps what was typed when the list is redrawn (another row's change, refresh)
  await p.locator('#taskTable .trow', { hasText: '印刷会社' }).locator('button:has-text("編集")').click(); await p.waitForSelector('#taskTable .trow-edit textarea'); await p.waitForTimeout(200);
  await p.fill('#taskTable .trow-edit textarea[aria-label="メモ"]', '入力途中のメモ');
  await p.evaluate(() => { renderTasks(); renderTasks(); });
  ok(await p.inputValue('#taskTable .trow-edit textarea[aria-label="メモ"]') === '入力途中のメモ', 'typed text survives a redraw');
  ok(await p.locator('#taskTable .trow', { hasText: '印刷会社' }).count() === 0 && await p.locator('#taskTable li').nth(1).evaluate((e) => e.classList.contains('trow-edit')), 'the row itself becomes the form, in its place');
  await p.click('#taskTable .trow-edit button:has-text("やめる")');
  // assignee changed straight from the row
  const who = p.locator('#taskTable .trow', { hasText: '印刷会社' }).locator('select.whosel');
  const opts = await who.locator('option').allTextContents();
  ok(opts.includes('印刷会社A') && opts.includes('（なし）'), 'row assignee offers members, the free name and none');
  const mem = opts.find((o) => o !== '（なし）' && o !== '印刷会社A');
  await who.selectOption({ label: mem }); await p.waitForTimeout(900);
  const trow = ss.getSheetByName('タスク').cells[2];
  ok(trow.indexOf(mem) >= 0 && trow.some((c) => /@/.test(String(c))), 'assignee and its mail saved from the row');
  await p.locator('#taskTable .trow', { hasText: '印刷会社' }).locator('select.stsel').selectOption('完了'); await p.waitForTimeout(900);
  ok(ss.getSheetByName('タスク').cells[2][5] === '完了', 'status changed inline');
  ok(await p.evaluate(() => { const li = [...document.querySelectorAll('#taskTable > li')]; const d = li.findIndex((x) => x.classList.contains('tdivider')); const done = li.findIndex((x) => x.classList.contains('is-done')); return d >= 0 && done === d + 1 && /印刷会社/.test(li[done].textContent) && getComputedStyle(li[done]).opacity < 0.7 && /完了 1件/.test(li[d].textContent); }), 'finished task listed below the dividing line, greyed');
  await p.locator('#view-tasks').screenshot({ path: path.join(__dirname, 'out', 'w_task_done.png') });
  await p.selectOption('#tState', 'open'); await p.waitForTimeout(200);
  ok(await p.locator('#taskTable .trow').count() === 1 && !(await p.locator('#taskTable .tdivider').count()), '「未完了のみ」 hides finished tasks');
  await p.selectOption('#tState', 'all'); await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(__dirname, 'out', 'w_tasks.png') });
  // saving shows a spinner and 「保存中…」, then the button comes back as it was
  {
    const r = await p.evaluate(async () => {
      const b = el('button', { class: 'btn primary' }, '保存'); document.body.appendChild(b);
      let go; const pr = busy(b, () => new Promise((res) => { go = res; }));
      const during = { text: b.textContent, spin: !!b.querySelector('.spin'), dis: b.disabled, cls: b.classList.contains('is-busy') };
      go(1); await pr;
      const after = { text: b.textContent, spin: !!b.querySelector('.spin'), dis: b.disabled }; b.remove();
      return { during, after };
    });
    ok(r.during.text === '保存中…' && r.during.spin && r.during.dis && r.during.cls && r.after.text === '保存' && !r.after.spin && !r.after.dis, 'busy button: ' + JSON.stringify(r));
  }
  // minutes
  await p.click('#vt-minutes'); await p.click('#btnMinAdd'); await p.waitForTimeout(300);
  await p.fill('#minDoc input[aria-label="日付"]', '2026-10-09');
  await p.fill('#minDoc input[aria-label="タイトル"]', '対面お打ち合わせ');
  await p.fill('#minDoc input[aria-label="出席者"]', '大学 担当、制作');
  await p.fill('#minDoc input[aria-label="タグ"]', '打合せ, 台割');
  await p.fill('#minDoc textarea', '## 決定事項\n- 表紙は**案B**で進める\n- [ ] 撮影リスト共有\n\n| 項目 | 担当 |\n|---|---|\n| 撮影 | カメラマンA |\n\n<img src=x onerror="window.__xss=1">');
  await p.waitForTimeout(800);
  ok(await p.locator('#minDoc .md-preview h2').count() === 1 && await p.locator('#minDoc .md-preview table').count() === 1 && await p.locator('#minDoc .md-preview input[type=checkbox]').count() === 1, 'live preview renders headings, tables, checkboxes');
  await p.screenshot({ path: path.join(__dirname, 'out', 'w_minutes_edit.png') });
  await p.click('#minDoc button:has-text("保存")'); await p.waitForTimeout(900);
  ok(await p.evaluate(() => !window.__xss), 'script in Markdown is not executed');
  const mfile = Object.values(W.files).find((f) => /\.md$/.test(f.name));
  ok(mfile && mfile.name === '2026-10-09_対面お打ち合わせ.md' && ss.getSheetByName('議事録').cells[1][2] === '対面お打ち合わせ', 'saved: row in 議事録 + .md file in Drive');
  ok(await vis(p, '#minDoc .md-body strong') && /案B/.test(await p.textContent('#minDoc .md-body')), 'saved minutes displayed rendered');
  {
    const url = await p.evaluate(() => minuteUrl(S.minutes.find((x) => x.ID === minSel)));
    ok(/[?]sheet=[^&]+&view=minutes&minute=[0-9a-f]+$/.test(url) && await vis(p, '#minDoc button:has-text("リンクをコピー")'), 'minute link: ' + url.replace(/^.*[?]/, '?'));
    await p.click('#vt-board'); await p.goto(url); await p.waitForTimeout(1500);
    ok(await vis(p, '#view-minutes') && /対面お打ち合わせ/.test(await p.textContent('#minDoc h2').catch(() => '')), 'opening the link shows that minute');
  }
  await p.click('#btnMinAdd'); await p.waitForTimeout(300);
  await p.fill('#minDoc input[aria-label="タイトル"]', '社内メモ'); await p.fill('#minDoc input[aria-label="タグ"]', '社内');
  await p.fill('#minDoc textarea', 'ノンブルの位置を確認');
  await p.click('#minDoc button:has-text("保存")'); await p.waitForTimeout(900);
  ok(await p.locator('#minList li').count() === 2, 'two minutes listed');
  await p.evaluate(() => { minBodies.clear(); });
  await p.fill('#mSearch', 'ノンブル'); await p.waitForTimeout(1200);
  ok(await p.locator('#minList li').count() === 1 && /社内メモ/.test(await p.textContent('#minList')), 'search finds text inside the body');
  await p.fill('#mSearch', ''); await p.waitForTimeout(400);
  await p.click('#mTags button:has-text("#台割")'); await p.waitForTimeout(200);
  ok(await p.locator('#minList li').count() === 1 && /対面/.test(await p.textContent('#minList')), 'tag filter');
  await p.click('#minList .mitem'); await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(__dirname, 'out', 'w_minutes.png') });

  /* ---------- client ---------- */
  const cClient = await mkctx('T_CLIENT');
  p = await open(cClient); await login(p);
  ok(await p.title() === 'サンプル冊子2028', 'client sees the 案件名 title');
  await p.click('#vt-schedule'); await p.waitForTimeout(300);
  ok(await p.locator('#gantt .g-row:not(.g-headrow)').count() === rows.length && await p.locator('#gantt button.g-label').count() === 0 && !(await vis(p, '#schLink')), 'client sees the schedule read-only');
  await p.click('#vt-minutes'); await p.waitForTimeout(300);
  ok(await vis(p, '#btnMinAdd'), 'client can write minutes');
  await p.click('#minList .mitem >> nth=0'); await p.waitForTimeout(600);
  ok(await p.locator('#minDoc button:has-text("編集")').count() === 1 && await p.locator('#minDoc button:has-text("削除")').count() === 0, 'client can edit minutes by others but not delete them');
  await p.click('#vt-tasks'); await p.waitForTimeout(200);
  await p.selectOption('#tAssignee', 'me'); await p.waitForTimeout(200);
  ok(await p.locator('#taskTable .trow').count() === 1 && /撮影リスト/.test(await p.textContent('#taskTable')), '「自分」filter shows the task assigned to the client');

  /* ---------- ポートレート ---------- */
  const castCells = [['区分', '学科', 'コース', '氏名', 'カナ', '所属・勤務先', '掲載ページ', '備考', '撮影状況'],
    ['在学生（学科代表）', 'AE', '架空コース', '架空 一郎', 'カクウ イチロウ', '', 'P12', '', '未撮影'], ['卒業生（学科代表）', 'VD', '', '架空 花子', 'カクウ ハナコ', '架空デザイン株式会社', 'P4–5', '', ''], ['教員', 'AE', '', '架空 先生', '', '', 'P12、P14', '', '撮影済']];
  ss.sheets.push(new (ss.sheets[0].constructor)(ss, 'ポートレート', castCells));
  p = await open(cClient); await p.waitForTimeout(1500);
  ok(await p.textContent('#vt-cast') === 'ポートレート', 'tab is called ポートレート');
  await p.click('#vt-cast'); await p.waitForTimeout(300);
  ok(await p.locator('#castTable tbody tr').count() === 3 && /カクウ イチロウ/.test(await p.textContent('#castTable')) && !(await p.locator('#castTable th', { hasText: 'カナ' }).count()), 'ポートレート tab lists everyone (カナ shown under the name)');
  ok(await p.locator('#castTable .pill').count() === 3 && await p.locator('#castTable .pillbtn').count() === 0 && /撮影済 1／3名/.test(await p.textContent('#castHint')) && !/未入力/.test(await p.textContent('#castTable')), 'client sees 撮影状況 read-only (blank shown as 未撮影), with the 撮影済 count');
  await p.selectOption('#castShot', '未撮影'); await p.waitForTimeout(150);
  ok(await p.locator('#castTable tbody tr').count() === 2 && /架空 一郎/.test(await p.textContent('#castTable tbody')) && /架空 花子/.test(await p.textContent('#castTable tbody')), '撮影 filter: 未撮影 (blank included)');
  await p.selectOption('#castShot', '');
  await p.selectOption('#castKind', '教員'); await p.waitForTimeout(150);
  ok(await p.locator('#castTable tbody tr').count() === 1 && await p.locator('#castTable tbody .pagelink').count() === 2, '区分 filter; 「P12、P14」 becomes two page links');
  await p.selectOption('#castKind', ''); await p.fill('#castQ', '架空デザイン'); await p.waitForTimeout(150);
  ok(await p.locator('#castTable tbody tr').count() === 1 && /1件を表示/.test(await p.textContent('#castHint')), 'search matches 所属');
  await p.click('#castTable .pagelink'); await p.waitForTimeout(800);
  ok(await vis(p, '#view-board') && /架空 花子/.test(await p.textContent('#dBody')), 'page link (P4–5) opens the page; its detail lists the person');
  await p.evaluate(() => selectPage(12)); await p.waitForTimeout(400);
  ok(/ポートレート（2）/.test(await p.textContent('#dBody')) && /未撮影/.test(await p.textContent('#dBody .castlist')), 'detail panel of P12 shows ポートレート（2） with 撮影状況');
  ok(!(await p.evaluate(() => [...document.querySelectorAll('#tabSelect option')].some((o) => o.value === 'ポートレート'))), 'ポートレート is not offered as a 台割 tab');
  p = await open(cOwner); await p.waitForTimeout(1500);
  await p.click('#vt-cast'); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(__dirname, 'out', 'w_cast.png'), fullPage: false });
  await p.locator('#castTable tr', { hasText: '架空 一郎' }).locator('.pillbtn').click(); await p.waitForTimeout(1500);
  ok(castCells[1][8] === '撮影済' && /撮影済 2／3名/.test(await p.textContent('#castHint')), 'staff flips 未撮影 → 撮影済 (written to the sheet)');
  await p.locator('#castTable tr', { hasText: '架空 花子' }).locator('.pillbtn').click(); await p.waitForTimeout(1500);
  ok(castCells[2][8] === '撮影済' && /撮影済 3／3名/.test(await p.textContent('#castHint')), 'blank (未撮影) → 撮影済');
  await p.evaluate(() => { setView('board'); selectPage(12); }); await p.waitForTimeout(500);
  await p.locator('#dBody .castlist li', { hasText: '架空 先生' }).locator('.pillbtn').click(); await p.waitForTimeout(1500);
  ok(castCells[3][8] === '未撮影' && /未撮影/.test(await p.textContent('#dBody .castlist li:has-text("架空 先生")')), 'flip from the page detail too');
  await p.locator('#dBody .castlist').screenshot({ path: path.join(__dirname, 'out', 'w_cast_detail.png') });

  const cExt = await mkctx('T_EXT');
  p = await open(cExt); await login(p);
  ok(!(await vis(p, '#vt-schedule')) && await vis(p, '#vt-tasks') && await vis(p, '#vt-minutes'), 'external: no スケジュール tab; タスク and 議事録 visible');
  ok(await p.textContent('#userChip') === 'デザイナーA（チームメンバー）', 'role shown as チームメンバー (stored as 外部スタッフ): ' + await p.textContent('#userChip'));
  await p.click('#vt-minutes'); await p.waitForTimeout(300);
  ok(!(await vis(p, '#btnMinAdd')), 'external cannot write minutes');
  await p.click('#minList .mitem >> nth=0'); await p.waitForTimeout(600);
  ok(/決定事項|ノンブル/.test(await p.textContent('#minDoc .md-body')) && await p.locator('#minDoc button:has-text("編集")').count() === 0, 'external reads minutes');
  await p.click('#vt-tasks'); await p.click('#btnTaskAdd');
  await p.fill('#taskFormBox input[aria-label="タスク"]', 'P12 レイアウト修正'); await p.fill('#taskFormBox input[aria-label="担当"]', 'デザイナーA');
  await p.fill('#taskFormBox textarea[aria-label="メモ"]', '写真の差し替えも含む');
  await p.click('#taskFormBox button:has-text("追加")'); await p.waitForSelector('#taskFormBox .form', { state: 'detached', timeout: 20000 }); await p.waitForTimeout(300);
  ok(ss.getSheetByName('タスク').cells[3][1] === 'P12 レイアウト修正' && ss.getSheetByName('タスク').cells[3][3] === 'designer@example.com', 'external creates a task');
  await p.selectOption('#tState', 'all'); await p.waitForTimeout(200);
  await p.locator('#taskTable .trow', { hasText: '撮影リスト' }).locator('button:has-text("編集")').click(); await p.waitForTimeout(200);
  ok(await p.locator('#taskTable .trow-edit button:has-text("削除")').count() === 0 && await p.locator('#taskTable .trow-edit').count() === 1, 'external cannot delete a task created by 社内');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('#taskTable .trow-edit button:has-text("やめる")');
  const ow = await p.evaluate(() => document.documentElement.scrollWidth); ok(ow <= 390, 'no horizontal page scroll at 390px: ' + ow);
  const clip = await p.evaluate(() => [...document.querySelectorAll('#taskTable .trow, #qaForm')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > 390).length);
  ok(clip === 0, 'task rows and the quick-add box fit a phone (nothing cut off)');
  await p.screenshot({ path: path.join(__dirname, 'out', 'w_tasks_mobile.png'), fullPage: false });

  console.log('ERRORS:', errs.length ? errs.slice(0, 8).join('\n') : 'none');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
