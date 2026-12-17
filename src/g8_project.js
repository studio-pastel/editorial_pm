/* ===== project: load through the relay, roles, settings, design PDFs ===== */
const fileUrl = (id) => 'https://drive.google.com/file/d/' + id + '/view';

function setTop(t, cls) { const e = $('topMsg'); if (!t) { e.hidden = true; return; } e.hidden = false; e.textContent = t; e.className = 'msg banner' + (cls ? ' ' + cls : ''); }
function setMsg(id, t, cls) { const e = $(id); if (!e) return; e.textContent = t || ''; e.className = 'msg' + (cls ? ' ' + cls : ''); }
function openPanel(id) { const p = $(id); p.hidden = false; const b = document.querySelector('[data-panel="' + id + '"]'); if (b) b.classList.add('on'); }
function startFieldText(k) { return typeof k === 'number' ? String(pageNo(k)) : (KEY_LABEL[k] || String(pageNo(1))); }
function nextKeyAfter(start, count) {
  const order = orderKeys(Math.max(NS(), 2));
  const i = order.findIndex((k) => kstr(k) === kstr(start));
  return i < 0 ? null : (order[i + count] === undefined ? null : order[i + count]);
}
/** the current name of a member (by mail), or the name written in the record */
function nameOf(email, fallback) {
  const em = String(email || '').trim().toLowerCase();
  const p = em && (S.people || []).find((x) => x.email === em);
  return p ? p.name : String(fallback || '').trim();
}
function tableObjects(rows) {
  if (!rows || rows.length < 2) return [];
  const h = rows[0].map((x) => String(x).trim());
  return rows.slice(1).filter((r) => r.some((c) => String(c).trim() !== '')).map((r) => { const o = {}; h.forEach((k, i) => { if (k) o[k] = r[i] == null ? '' : String(r[i]); }); return o; });
}

/** rows of the ポートレート tab, each with _row = its 1-based sheet row (for writing 撮影状況 back) */
function castObjects(rows) {
  if (!rows || rows.length < 2) return [];
  const h = rows[0].map((x) => String(x).trim());
  return rows.map((r, i) => [r, i + 1]).slice(1).filter(([r]) => r.some((c) => String(c).trim() !== ''))
    .map(([r, n]) => { const o = { _row: n }; h.forEach((k, i) => { if (k) o[k] = r[i] == null ? '' : String(r[i]); }); return o; });
}

/* ---- roles ---- */
const role = () => (S.me && S.me.key) || '';
const isStaff = () => role() === 'staff';
const canProgress = () => role() === 'staff' || role() === 'ext';
const canFigures = canProgress;
const canSeeExpenses = () => role() === 'staff' || role() === 'client';
const canSeeSchedule = canSeeExpenses;
const canWriteMinutes = canSeeExpenses;
const hasFeature = (f) => (S.features || []).indexOf(f) >= 0;
function applyRole() {
  const k = role();
  document.body.classList.toggle('editor', k === 'staff');
  ['staff', 'client', 'ext'].forEach((x) => document.body.classList.toggle('role-' + x, k === x));
  document.body.classList.toggle('can-fig', canFigures());
  document.querySelectorAll('.ed').forEach((el) => { el.disabled = k !== 'staff'; });
  $('tabSelect').disabled = k !== 'staff';
  $('colHint').textContent = k === 'staff' ? '（変更後「判型・製本」の「設定をシートに保存」で全員に反映）' : '（自動判別）';
  $('vt-expenses').hidden = !canSeeExpenses();
  $('vt-members').hidden = k !== 'staff';
  $('vt-schedule').hidden = !canSeeSchedule();
  $('btnProjects').hidden = !S.me || !(k === 'staff' || projectCount() > 1);
  const u = $('userChip'); u.hidden = !S.me; u.textContent = S.me ? (S.me.name || S.me.email) + '（' + S.me.role + '）' : '';
}

/* ---- load ---- */
async function loadProject(opts) {
  opts = opts || {};
  if (!S.sheetId) return false;
  if (!signedIn()) { showLogin(); return false; }
  let first = !S.loaded;
  // the last data this browser saw for this project is shown at once, then replaced by the fresh one
  const ck = 'load:' + S.sheetId + ':' + (AUTH.email || '');
  const req = relay('load', { tab: opts.tab || '' });          // the request goes out before anything is drawn
  if (first && !opts.tab) {
    const hit = await idb.get(ck);
    if (hit && hit.v && Date.now() - (hit.t || 0) < LOAD_CACHE_MS) {
      try { S.stale = true; renderStale(); await showLoad(hit.v, true, true); first = false; } catch (e) { S.loaded = false; S.stale = false; renderStale(); }
    }
  }
  if (first) { S.loading = true; renderBoard(); }
  setTop('');
  let r;
  try { r = await req; }
  catch (e) {
    S.loading = false; S.stale = false; renderStale(); renderBoard();
    if (e.code === 'not_member' || e.code === 'auth') idb.del(ck);
    if (e.code === 'not_member') showNotMember(e.message);
    else if (e.code !== 'auth') setTop(e.message, 'err');
    return false;
  }
  const wasStale = S.stale; S.stale = false; renderStale();
  idb.put({ k: ck, v: r, t: Date.now() });
  if (wasStale && S.lastLoadJson === JSON.stringify(r)) { S.loadedAt = Date.now(); return true; }   // nothing changed since last time
  return showLoad(r, first, false, opts);
}
const LOAD_CACHE_MS = 14 * 24 * 3600 * 1000;
/** while the shown data is the saved copy, the header says so */
function renderStale() { document.body.classList.toggle('is-stale', !!S.stale); }
async function showLoad(r, first, fromCache, opts) {
  opts = opts || {};
  S.lastLoadJson = JSON.stringify(r);
  S.loading = false; S.loaded = true;
  const sig = () => JSON.stringify([S.tabName, S.settingsRows, S.designs.map((d) => [d.id, d.from, d.to, d.startText]), (S.folderFiles || []).map((f) => f.id + ':' + f.v), NS(), S.model ? [...S.model.pages.keys()].map(kstr).join(',') : '']);
  const before = sig();
  applyLoad(r);
  const heavy = first || opts.full || before !== sig();
  document.title = S.sheetTitle || 'エディトリアルPM';
  applyRole(); pushSettingsToUI(); renderProjectUI();
  if (heavy) S.thumbs.clear();
  texClearAll(); renderBoard(); buildBook(); renderStats(); syncControls();
  renderViews(); renderBell();
  if (heavy) { if (fromCache) refreshAssignments(); else await refreshAssignments(); } else renderDesignList();
  if (first) openPageFromUrl();
  if (!fromCache) S.loadedAt = Date.now();
  return true;
}
function applyLoad(r) {
  S.me = r.me; S.sheetTitle = r.title; S.sheetName = r.sheetName || r.title; S.features = r.features || []; S.tabs = (r.tabs || []).map((t) => ({ title: t })); S.tabName = r.tab || '';
  S.rows = r.daiwari || []; S.settingsRows = r.settings || [];
  const ps = parseSettingsRows(S.settingsRows);
  S.set = Object.assign({}, DEFAULTS, { folder: '', tab: '', receiptFolder: '' }, ps.set);
  const trim = TRIMS.find((x) => x.w === S.set.w && x.h === S.set.h); S.set.trim = trim ? trim.id : 'custom';
  const paper = PAPERS.find((x) => x.t && Math.abs(x.t - S.set.t) < 1e-6); S.set.paper = paper ? paper.id : 'custom';
  S.colOverride = ps.cols;
  rebuildRows();
  S.designs = parseDesignRows(r.designs || []);
  S.folderErr = r.folder && r.folder.error ? r.folder.error : '';
  S.folderFiles = r.folder && !r.folder.error ? naturalSort(r.folder.files || []) : [];
  S.folderFiles.forEach((f) => {                 // a PDF replaced in the design folder is read again
    const s = S.sources.get(f.id);
    if (!s || !s.v || s.v === f.v) return;
    s.v = ''; retrySource(s);
  });
  S.statusOptions = r.statusOptions || {};
  S.comments = tableObjects(r.comments); S.figures = tableObjects(r.figures);
  S.expenses = r.expenses ? tableObjects(r.expenses) : null;
  S.expenseHead = r.expenses && r.expenses[0] && r.expenses[0].length ? r.expenses[0].map(String) : null;
  S.members = r.members ? tableObjects(r.members) : [];
  S.people = r.people || S.members.map((m) => ({ email: String(m['メール'] || '').toLowerCase(), name: m['名前'] || m['メール'], role: m['役割'] }));
  S.minutes = tableObjects(r.minutes);
  S.tasks = tableObjects(r.tasks);
  S.castHead = r.cast && r.cast[0] ? r.cast[0].map((x) => String(x).trim()) : [];
  S.castTab = r.castTab || '人選リスト';
  S.cast = castObjects(r.cast);
  S.schedule = r.schedule;
  S.notices = r.notices || [];
}
function rebuildRows() {
  setNombre(S.set && S.set.nombre === 'cover', 0);
  const d = detectColumns(S.rows);
  S.headerRow = d.headerRow;
  S.map = Object.assign(d.map, S.colOverride);
  S.model = buildModel(S.rows, S.map, S.headerRow);
  const note = document.getElementById('nombreNote');
  if (note) note.hidden = !NOMBRE.ignored;
}
function showNotMember(msg) {
  showLogin();
  setMsg('loginMsg', msg, 'err');
  $('btnSwitch').hidden = false;
}
const reloadDesigns = () => loadProject();
const autoFiles = () => S.folderFiles.filter((f) => !S.designs.some((d) => d.id === f.id));
let recomputeTimer = 0;
function recomputeSoon() { clearTimeout(recomputeTimer); recomputeTimer = setTimeout(recompute, 60); }
function recompute() {
  const next = computeAssignments(S.designs, NS(), (id) => { const s = S.sources.get(id); return (s && s.numPages) || null; }, autoFiles(), kindOfSrc, S.set.binding);
  applyAssignments(next);
  renderStats(); renderDesignListSoon();
  if (V.ok) invalidate();
}
async function refreshAssignments() {
  S.designs.forEach((d) => srcFor(d.id, d.name));
  autoFiles().forEach((f) => srcFor(f.id, f.name));
  recompute();
  const need = S.designs.filter((x) => !x.to).map((d) => d.id).concat(autoFiles().map((f) => f.id));
  // page counts are needed to place these; they load side by side (small ones first) and each one places itself when ready
  await Promise.all(need.map((id) => {
    const s = S.sources.get(id);
    if (s.pdf) return null;
    return getPdf(s).then(recompute, () => { /* shown in the list */ });
  }));
  renderDesignList();
}
function placedRange(id) {
  const ks = orderKeys(Math.max(NS(), 2)).filter((k) => { const a = S.assign.get(kstr(k)); return a && a.src === id; });
  if (!ks.length) return '';
  return ks.length === 1 ? keyLabel(ks[0]) : keyLabel(ks[0]) + '〜' + keyLabel(ks[ks.length - 1]);
}
async function pinAutoFile(f) {
  const s = S.sources.get(f.id) || {};
  const ks = orderKeys(Math.max(NS(), 2)).filter((k) => { const a = S.assign.get(kstr(k)); return a && a.src === f.id; });
  if (!ks.length || !s.numPages) { setMsg('designMsg', 'このPDFはまだ読み込めていません。', 'err'); return; }
  setMsg('designMsg', '記録中…');
  try {
    await relay('designAppend', { rows: [[fileUrl(f.id), f.name, 1, s.numPages, startFieldText(ks[0])]] });
    await reloadDesigns();
    setMsg('designMsg', '「デザイン」タブに記録しました。貼る位置を変えられます。', 'ok');
  } catch (e) { setMsg('designMsg', e.message, 'err'); }
}

/* ---- entry page: sign in once, then the projects I belong to ---- */
const entryUrl = () => location.origin + location.pathname;
function projectUrl(id) { return entryUrl() + '?sheet=' + encodeURIComponent(id); }
function rememberProjectCount(n) { try { localStorage.setItem('dandori.projects', String(n)); } catch (e) { /* ignore */ } }
function projectCount() { try { return parseInt(localStorage.getItem('dandori.projects') || '0', 10) || 0; } catch (e) { return 0; } }
function storeProjectSession(p) {
  try { localStorage.setItem('dandori.session.' + p.id, JSON.stringify({ session: p.session, email: AUTH.email, name: p.name || AUTH.name })); } catch (e) { /* ignore */ }
}
function renderProjectList(r) {
  const ul = $('projList'); ul.textContent = '';
  r.projects.forEach((p) => {
    const li = document.createElement('li'), a = document.createElement('a');
    a.href = projectUrl(p.id); a.className = 'projitem';
    const t = document.createElement('b'); t.textContent = p.title;
    const m = document.createElement('span'); m.className = 'muted'; m.textContent = p.role;
    a.append(t, m); li.appendChild(a); ul.appendChild(li);
  });
  $('projAdd').hidden = !r.canAdd;
  if (!r.projects.length) setMsg('landingMsg', r.canAdd ? 'まだ案件がありません。下の「案件を追加」から台割のスプレッドシートを登録してください。' : 'このアカウント（' + r.email + '）は、どの案件のメンバーにも登録されていません。案件の社内担当者に追加を依頼してください。', r.canAdd ? '' : 'err');
  else setMsg('landingMsg', '');
}
async function showDirectory() {
  document.body.classList.add('locked');
  $('login').hidden = true; $('landing').hidden = false;
  document.title = 'エディトリアルPM';
  $('dirUser').textContent = AUTH.email;
  setMsg('landingMsg', '読み込み中…');
  let r;
  try { r = await relay('projects', {}); }
  catch (e) { if (e.code !== 'auth') setMsg('landingMsg', e.message, 'err'); return; }
  r.projects.forEach(storeProjectSession);
  rememberProjectCount(r.projects.length + (r.canAdd ? 1 : 0));
  const listAsked = new URLSearchParams(location.search).get('list');
  if (r.projects.length === 1 && !listAsked) { location.replace(projectUrl(r.projects[0].id)); return; }
  renderProjectList(r);
}
async function addProjectFromInput() {
  const url = $('openUrl').value.trim();
  if (!extractSheetId(url)) { setMsg('landingMsg', 'スプレッドシートのURLを貼ってください。', 'err'); return; }
  const b = $('btnOpen'); b.disabled = true; setMsg('landingMsg', '追加しています…');
  try {
    const r = await relay('projectAdd', { url });
    r.projects.forEach(storeProjectSession);
    rememberProjectCount(r.projects.length + 1);
    $('openUrl').value = '';
    renderProjectList(r);
    setMsg('landingMsg', '案件を追加しました。', 'ok');
  } catch (e) { setMsg('landingMsg', e.message, 'err'); }
  finally { b.disabled = false; }
}
function openSheetFromInput(inputId, msgId) {
  const id = extractSheetId($(inputId).value);
  if (!id) { setMsg(msgId, 'スプレッドシートのURLを貼ってください。', 'err'); return; }
  location.href = projectUrl(id);
}

/* ---- 案件 panel ---- */
const COLDEFS = [['page', 'ページ列'], ['title', '内容列'], ['kind', '種別列'], ['section', '区分列'], ['note', '備考列'], ['status', '状態列'], ['count', 'ページ数列']];
function renderProjectUI() {
  $('brandTitle').textContent = S.sheetTitle || 'エディトリアルPM';
  $('projTitle').textContent = S.sheetTitle ? 'エディトリアルPM' : '';
  const a = $('sheetLink'); a.href = 'https://docs.google.com/spreadsheets/d/' + S.sheetId + '/edit'; a.textContent = S.sheetName || S.sheetId;
  $('shareUrl').textContent = projectUrl(S.sheetId);
  const sel = $('tabSelect'); sel.textContent = '';
  const special = ['デザイン', '設定', 'メンバー', 'コメント', '図版', '経費', '議事録', 'タスク', '通知', 'ポートレート', '人選リスト'];
  S.tabs.filter((t) => special.indexOf(t.title) < 0).forEach((t) => { const o = document.createElement('option'); o.value = t.title; o.textContent = t.title; sel.appendChild(o); });
  sel.value = S.tabName; sel.disabled = !isStaff();
  renderColMap();
}
function renderColMap() {
  const box = $('colMap'); box.textContent = '';
  if (!S.rows || !S.rows.length) return;
  const width = Math.min(26, Math.max(1, ...S.rows.slice(0, 20).map((r) => r.length)));
  const head = S.rows[S.headerRow >= 0 ? S.headerRow : 0] || [];
  COLDEFS.forEach(([key, label]) => {
    const f = document.createElement('label'); f.className = 'field';
    const sp = document.createElement('span'); sp.textContent = label;
    const sel = document.createElement('select'); sel.id = 'col_' + key; sel.disabled = !isStaff();
    const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
    add('auto', '自動'); add('-1', '使わない');
    for (let i = 0; i < width; i++) { const h = String(head[i] == null ? '' : head[i]).trim(); add(String(i), colName(i) + (h ? '：' + h.slice(0, 14) : '')); }
    sel.value = key in S.colOverride ? String(S.colOverride[key]) : 'auto';
    if (!(key in S.colOverride)) sel.options[0].textContent = '自動（' + (S.map[key] >= 0 ? colName(S.map[key]) : 'なし') + '）';
    sel.addEventListener('change', () => {
      if (sel.value === 'auto') delete S.colOverride[key]; else S.colOverride[key] = parseInt(sel.value, 10);
      rebuildRows(); renderColMap(); renderBoard(); buildBook(); refreshAssignments(); renderViews();
      setMsg('projMsg', '変更しました。「判型・製本」の「設定をシートに保存」で全員に反映されます。');
    });
    f.append(sp, sel); box.appendChild(f);
  });
}

/* ---- 判型・製本 panel ---- */
function initSettingsUI() {
  const tp = $('trimPreset'); TRIMS.forEach((t) => { const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; tp.appendChild(o); });
  const pp = $('paperPreset'); PAPERS.forEach((t) => { const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; pp.appendChild(o); });
  tp.addEventListener('change', () => { const t = TRIMS.find((x) => x.id === tp.value); if (t && t.w) { $('trimW').value = t.w; $('trimH').value = t.h; } readSettingsFromUI(); onSettingsChanged(); });
  pp.addEventListener('change', () => { const p = PAPERS.find((x) => x.id === pp.value); if (p && p.t) $('paperT').value = p.t; readSettingsFromUI(); onSettingsChanged(); });
  $('nombre').addEventListener('change', () => {
    const was = startFieldText(1);
    readSettingsFromUI(); rebuildRows(); recompute();
    if ($('upStart').value.trim() === was) $('upStart').value = startFieldText(1);
    onSettingsChanged();
  });
  ['trimW', 'trimH', 'binding', 'bindType', 'paperT', 'coverT', 'bleed', 'bookTitle', 'coverColor', 'coverPaper', 'bodyPaper'].forEach((id) => $(id).addEventListener('input', () => { readSettingsFromUI(); onSettingsChanged(); }));
  $('folderUrl').addEventListener('change', () => { S.set.folder = $('folderUrl').value.trim(); });
  pushSettingsToUI();
}
function pushSettingsToUI() {
  const s = S.set;
  $('trimPreset').value = s.trim; $('trimW').value = s.w; $('trimH').value = s.h;
  $('binding').value = s.binding; $('bindType').value = s.bindType; $('nombre').value = s.nombre === 'cover' ? 'cover' : 'body';
  if (/^(1|3)$/.test($('upStart').value.trim())) $('upStart').value = startFieldText(1);
  $('paperPreset').value = s.paper; $('paperT').value = s.t; $('coverT').value = s.c; $('bleed').value = s.bleed;
  $('coverPaper').value = s.coverPaper || ''; $('bodyPaper').value = s.bodyPaper || '';
  $('bookTitle').value = s.title || ''; $('coverColor').value = s.color || '#27474f'; $('folderUrl').value = s.folder || '';
  $('projName').value = s.name || ''; $('schedUrl').value = s.schedule || '';
  document.querySelectorAll('.ed').forEach((el) => { el.disabled = !isStaff(); });
}
function readSettingsFromUI() {
  const s = S.set, num = (id, d, lo, hi) => { const v = parseFloat($(id).value); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  s.w = num('trimW', s.w, 40, 600); s.h = num('trimH', s.h, 40, 800);
  const hit = TRIMS.find((x) => x.w === s.w && x.h === s.h); s.trim = hit ? hit.id : 'custom'; $('trimPreset').value = s.trim;
  s.binding = $('binding').value; s.bindType = $('bindType').value; s.nombre = $('nombre').value === 'cover' ? 'cover' : 'body';
  s.t = num('paperT', s.t, 0.02, 0.5);
  const ph = PAPERS.find((x) => x.t && Math.abs(x.t - s.t) < 1e-6); s.paper = ph ? ph.id : 'custom'; $('paperPreset').value = s.paper;
  s.c = num('coverT', s.c, 0.1, 8); s.bleed = num('bleed', s.bleed, 0, 10);
  s.coverPaper = $('coverPaper').value.trim(); s.bodyPaper = $('bodyPaper').value.trim();
  s.title = $('bookTitle').value; s.color = $('coverColor').value; s.folder = $('folderUrl').value.trim();
  s.name = $('projName').value.trim(); s.schedule = $('schedUrl').value.trim();
}
let settingsTimer = 0;
function onSettingsChanged() {
  setMsg('bookMsg', '未保存の変更があります。', '');
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => { S.thumbs.clear(); texClearAll(); renderBoard(); buildBook(); renderStats(); }, 220);
}
async function saveSettings(msgId) {
  msgId = typeof msgId === 'string' ? msgId : 'bookMsg';
  if (!isStaff()) return false;
  const sched = $('schedUrl').value.trim();
  if (sched && !extractSheetId(sched)) { setMsg(msgId, 'スケジュールのURLが正しくありません（https://docs.google.com/spreadsheets/d/… の形）。', 'err'); return false; }
  readSettingsFromUI(); S.set.tab = S.tabName;
  const rows = settingsToRows(S.set, S.colOverride);
  setMsg(msgId, '保存中…');
  try {
    await relay('settingsSave', { rows });
    setMsg(msgId, 'シートの「設定」タブに保存しました。', 'ok');
    if (msgId === 'projMsg') await loadProject();
    return true;
  } catch (e) { setMsg(msgId, e.message, 'err'); return false; }
}

/* ---- デザインPDF list ---- */
const mb = (n) => (n / 1024 / 1024).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1) + 'MB';
function srcStatus(li, src) {
  const add = (cls, text) => { const e = document.createElement('span'); e.className = cls; e.textContent = text; li.appendChild(e); return e; };
  if (typeof src.progress === 'number') add('meta', '読み込み中 ' + Math.round(src.progress * 100) + '%' + (src.size ? '（' + mb(src.size) + '）' : ''));
  if (src.size > BIG_PDF) add('warn', '⚠ ' + mb(src.size) + 'と大きいため、表示に時間がかかります。確認用には「最小ファイルサイズ」などで軽くしたPDFをおすすめします');
  if (src.err) {
    add('err', src.err);
    const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = '再試行';
    b.addEventListener('click', () => retrySource(src)); li.appendChild(b);
  }
}
let listTimer = 0;
function renderDesignListSoon() { clearTimeout(listTimer); listTimer = setTimeout(renderDesignList, 300); }
function renderDesignList() {
  const ul = $('designList');
  if (ul.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { renderDesignListSoon(); return; }
  ul.textContent = '';
  const ed = isStaff();
  const note = (cls, text) => { const li = document.createElement('li'); const s = document.createElement('span'); s.className = cls; s.textContent = text; li.appendChild(s); ul.appendChild(li); };
  if (S.folderErr) note('err', S.folderErr);
  else if (!extractDriveId(S.set.folder)) note('nm muted', 'デザインフォルダが未設定です（初回のアップロード時に自動で作成されます）。');
  if (!S.designs.length && !autoFiles().length && !S.folderErr && extractDriveId(S.set.folder)) note('nm muted', 'デザインフォルダにPDFがありません');
  S.designs.forEach((d) => {
    const src = S.sources.get(d.id) || {};
    const li = document.createElement('li');
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d.name || src.name || d.id; nm.title = nm.textContent;
    li.appendChild(nm);
    if (ed) {
      const mk = (val, title, w) => { const i = document.createElement('input'); i.type = 'text'; i.value = val; i.title = title; i.setAttribute('aria-label', title); i.style.width = w; return i; };
      const f = mk(String(d.from), 'PDFのページ（開始）', '3.5em'), t = mk(d.to ? String(d.to) : '', 'PDFのページ（終了・空欄＝最後まで）', '3.5em'), s = mk(d.startText || startFieldText(d.start), '台割のどのページから貼るか', '4.5em');
      const lab = (txt) => { const e = document.createElement('span'); e.className = 'meta'; e.textContent = txt; return e; };
      li.append(lab('PDFの'), f, lab('〜'), t, lab('ページを、台割の'), s, lab('から'));
      const save = () => {
        if (f.value === String(d.from) && t.value === (d.to ? String(d.to) : '') && s.value === (d.startText || startFieldText(d.start))) return;
        editDesignRow(d, f.value, t.value, s.value);
      };
      [f, t, s].forEach((i) => { i.addEventListener('change', save); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } }); });
      const del = document.createElement('button'); del.className = 'btn sm'; del.textContent = '外す';
      del.title = '「デザイン」タブからこの行を消します。PDFがデザインフォルダにあれば、名前順の自動配置に戻ります';
      let armed = 0;
      del.addEventListener('click', () => {
        if (!armed) { del.textContent = 'もう一度押すと外します'; armed = setTimeout(() => { armed = 0; del.textContent = '外す'; }, 3000); return; }
        clearTimeout(armed); deleteDesignRow(d);
      });
      li.append(del);
      if (hasFeature('designTrash')) li.append(trashButton(d.id, d.name));
    } else {
      const m = document.createElement('span'); m.className = 'meta';
      m.textContent = 'PDF p' + d.from + '〜' + (d.to || (src.numPages || '末尾')) + ' → ' + keyLabel(d.start) + 'から';
      li.appendChild(m);
    }
    if (src.kinds && src.kinds.indexOf('spread') >= 0) { const sp = document.createElement('span'); sp.className = 'meta spreadtag'; sp.textContent = '見開き'; sp.title = '見開きのページは左右に分けて貼っています'; li.appendChild(sp); }
    srcStatus(li, src);
    ul.appendChild(li);
  });
  autoFiles().forEach((f) => {
    const src = S.sources.get(f.id) || {};
    const li = document.createElement('li');
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = f.name; nm.title = f.name;
    const m = document.createElement('span'); m.className = 'meta';
    const r = placedRange(f.id);
    m.textContent = 'フォルダから自動' + (src.numPages ? '・' + src.numPages + 'P' : '') + (r ? ' → ' + r : (src.pdf ? ' → 空きページなし' : ' → 読み込み中'));
    li.append(nm, m);
    if (ed) {
      const pin = document.createElement('button'); pin.className = 'btn sm'; pin.textContent = '位置を指定';
      pin.title = '今の位置で「デザイン」タブに記録し、貼る位置を変えられるようにします';
      pin.addEventListener('click', () => pinAutoFile(f));
      li.appendChild(pin);
      if (hasFeature('designTrash')) li.appendChild(trashButton(f.id, f.name));
    }
    if (src.kinds && src.kinds.indexOf('spread') >= 0) { const sp = document.createElement('span'); sp.className = 'meta spreadtag'; sp.textContent = '見開き'; sp.title = '見開きのページは左右に分けて貼っています'; li.appendChild(sp); }
    srcStatus(li, src);
    ul.appendChild(li);
  });
}
async function editDesignRow(d, fromTxt, toTxt, startTxt) {
  const from = parseInt(z2h(fromTxt), 10), to = toTxt.trim() ? parseInt(z2h(toTxt), 10) : '';
  const start = parseKeyText(startTxt);
  if (!(from > 0) || (to !== '' && !(to >= from)) || start === null) { setMsg('designMsg', 'PDFのページ範囲か貼る位置が正しくありません（1／表1／表2／表3／表4／背）。', 'err'); return; }
  setMsg('designMsg', '保存中…');
  try {
    await relay('designUpdate', { row: d.row, id: d.id, from, to, start: startFieldText(start) });
    await reloadDesigns();
    setMsg('designMsg', (d.name || 'PDF') + 'を' + keyLabel(start) + 'から貼るように保存しました。', 'ok'); goToKey(start);
  } catch (e) { setMsg('designMsg', e.message, 'err'); }
}
/** 社内: the PDF goes to the Drive trash (restorable for 30 days) and disappears from the board */
async function trashDesign(id, name) {
  setMsg('designMsg', '削除しています…');
  try {
    const r = await relay('designTrash', { id });
    const s = S.sources.get(id);
    if (s && s.pdf && s.pdf.destroy) try { s.pdf.destroy(); } catch (e) { /* ignore */ }
    S.sources.delete(id); blobLoads.delete(id); pdfLoads.delete(id);
    await reloadDesigns();
    setMsg('designMsg', (r.name || name || 'PDF') + 'を削除しました（ドライブのゴミ箱に移しました。30日以内ならゴミ箱から元に戻せます）。', 'ok');
  } catch (e) { setMsg('designMsg', e.message, 'err'); }
}
function trashButton(id, name) {
  const b = document.createElement('button'); b.className = 'btn sm danger'; b.textContent = '削除';
  b.title = 'PDFをドライブのゴミ箱に移し、台割から外します（30日以内ならゴミ箱から元に戻せます）';
  let armed = 0;
  b.addEventListener('click', () => {
    if (!armed) { b.textContent = 'もう一度押すと削除'; armed = setTimeout(() => { armed = 0; b.textContent = '削除'; }, 3000); return; }
    clearTimeout(armed); b.disabled = true; trashDesign(id, name);
  });
  return b;
}
async function deleteDesignRow(d) {
  setMsg('designMsg', '外しています…');
  try {
    await relay('designDelete', { row: d.row, id: d.id });
    await reloadDesigns();
    setMsg('designMsg', '指定を外しました。PDFがデザインフォルダにある場合は、名前順の自動配置に戻ります（台割から消すには「削除」を押してください）。', 'ok');
  } catch (e) { setMsg('designMsg', e.message, 'err'); }
}

/* ---- upload (社内) ---- */
function dropOnTile(files, key) {
  if (!isStaff()) { toast('PDFの登録は社内メンバーだけが行えます', 'err'); return; }
  uploadFiles(files, key);
}
let uploading = false;
async function uploadFiles(files, startKey) {
  if (uploading) { setMsg('designMsg', '前のアップロードが終わるまでお待ちください。', 'err'); return; }
  setView('board'); openPanel('panelDesign');
  if (!isStaff()) { setMsg('designMsg', 'PDFの登録は社内メンバーだけが行えます。', 'err'); return; }
  if (!NS()) { setMsg('designMsg', '先に台割を読み込んでください。', 'err'); return; }
  const pdfs = files.filter((f) => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)));
  const skipped = files.length - pdfs.length;
  const big = pdfs.filter((f) => f.size > BIG_PDF);
  if (!pdfs.length) { setMsg('designMsg', 'PDFを選んでください。', 'err'); return; }
  let cursor = startKey !== undefined && startKey !== null ? startKey : parseKeyText($('upStart').value);
  if (cursor === null) cursor = 1;
  const first = cursor, rows = [], notes = [];
  let spreads = 0;
  uploading = true; $('upProg').hidden = false; $('upBar').style.width = '0%';
  try {
    for (let i = 0; i < pdfs.length; i++) {
      const f = pdfs[i];
      if (cursor === null) { notes.push(f.name + 'は台割の末尾を超えるため登録しませんでした'); continue; }
      setMsg('designMsg', 'アップロード中（' + (i + 1) + '／' + pdfs.length + '）：' + f.name);
      const pdf = await pdfOpen(new Uint8Array(await f.arrayBuffer()));
      const n = pdf.numPages, probe = {}, kinds = await readKinds(probe, pdf);
      const up = await relayUpload(f, 'design', (p) => { $('upBar').style.width = Math.round(((i + p) / pdfs.length) * 100) + '%'; });
      const s = srcFor(up.id, f.name); s.blob = f; s.pdf = pdf; s.numPages = n; s.kinds = kinds; s.err = '';
      rows.push([fileUrl(up.id), f.name, 1, n, startFieldText(cursor)]);
      if (kinds.indexOf('spread') >= 0) spreads++;
      cursor = cursor === 'S' ? null : placeRun(cursor, 1, n, (p) => kinds[p - 1], NS(), S.set.binding).next;
    }
    if (rows.length) await relay('designAppend', { rows });
    $('upBar').style.width = '100%';
    await reloadDesigns();
    if (cursor !== null && startKey === undefined) $('upStart').value = startFieldText(cursor);
    const tail = (skipped ? ' PDF以外の' + skipped + 'ファイルは除外しました。' : '') + (notes.length ? ' ' + notes.join(' ／ ') : '') +
      (big.length ? ' ⚠ ' + big.map((f) => f.name + '（' + mb(f.size) + '）').join('、') + 'は大きいため、ほかの人の画面では表示に時間がかかります。確認用には軽くしたPDFをおすすめします。' : '');
    setMsg('designMsg', rows.length + '件を登録し、' + keyLabel(first) + 'から貼りました。' + (spreads ? '（見開きのページは左右に分けて貼りました）' : '') + (cursor !== null ? ' 次の貼り始め：' + startFieldText(cursor) : '') + tail, notes.length ? 'err' : 'ok');
    if (rows.length) goToKey(first);
  } catch (e) {
    setMsg('designMsg', e.message + (rows.length ? '（' + rows.length + '件はドライブに保存済み・シート未記録）' : ''), 'err');
  } finally {
    uploading = false; setTimeout(() => { $('upProg').hidden = true; }, 800);
  }
}
