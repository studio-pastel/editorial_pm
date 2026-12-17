const c = require('../src/g3_core.js'); const assert = require('assert');
const rows = [['頁','左右','セクション','種別','内容','備考','初校'],['表1','単','','表紙','','x','調整中'],['001','右','','扉','','',''],['002','左','SEC0','イントロ','メイン','','']];
const d = c.detectColumns(rows);
assert.deepStrictEqual(d.map, {page:0,title:4,kind:3,section:2,note:5,status:6,count:-1});
const m = c.buildModel(rows, d.map, d.headerRow);
assert.strictEqual(m.pages.get('F').kind, '表紙'); assert.strictEqual(m.n, 2);
assert.strictEqual(c.colIndex('A'),0); assert.strictEqual(c.colIndex('AA'),26); assert.strictEqual(c.colName(26),'AA');
assert.strictEqual(c.extractDriveId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp_q-rs/view?usp=sharing'),'1AbCdEfGhIjKlMnOp_q-rs');
assert.strictEqual(c.extractDriveId('https://drive.google.com/drive/folders/1ZZZZZZZZZZZZZZZZZZZZZ'),'1ZZZZZZZZZZZZZZZZZZZZZ');
assert.strictEqual(c.extractDriveId('https://drive.google.com/open?id=1YYYYYYYYYYYY'),'1YYYYYYYYYYYY');
assert.strictEqual(c.extractDriveId('ファイル'),'');
const set = {w:182,h:257,binding:'R',bindType:'saddle',t:0.1,c:0.3,bleed:3,title:'本',color:'#112233',folder:'https://drive.google.com/drive/folders/1ZZ',tab:'台割'};
const r = c.settingsToRows(set, {page:0,title:4,kind:-1});
assert.strictEqual(r.find(x=>x[0]==='種別列')[1], 'なし');
const back = c.parseSettingsRows(r);
assert.deepStrictEqual(back.set, {w:182,h:257,binding:'R',bindType:'saddle',nombre:'body',t:0.1,c:0.3,bleed:3,title:'本',color:'#112233',folder:'https://drive.google.com/drive/folders/1ZZ',tab:'台割'});
assert.deepStrictEqual(back.cols, {page:0,title:4,kind:-1});
{ const pr = c.parseSettingsRows(c.settingsToRows(Object.assign({}, set, { coverPaper: 'ヴァンヌーボVG 195kg', bodyPaper: 'b7トラネクスト 73kg' }), {}));
  assert.strictEqual(pr.set.coverPaper, 'ヴァンヌーボVG 195kg'); assert.strictEqual(pr.set.bodyPaper, 'b7トラネクスト 73kg');
  assert.ok(c.settingsToRows(set, {}).some((x) => x[0] === '表紙の用紙') && c.settingsToRows(set, {}).some((x) => x[0] === '本文の用紙')); }
const des = c.parseDesignRows([c.DESIGN_HEADER||['ファイル'],['https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAAAA/view','a.pdf','1','4','1',''],['BBBBBBBBBBBBBBBBBBBBBBBB','b.pdf','2','','表1',''],['https://drive.google.com/file/d/CCCCCCCCCCCCCCCCCCCCCC/view','c.pdf','','','背','']]);
assert.strictEqual(des.length, 3); assert.strictEqual(des[1].start, 'F'); assert.strictEqual(des[1].to, null); assert.strictEqual(des[0].row, 2);
const as = c.computeAssignments(des, 8, (id)=> id.startsWith('B') ? 3 : null);
assert.deepStrictEqual([...as].map(([k,v])=>k+':'+v.src[0]+v.page).join(' '), '1:A1 2:A2 3:A3 4:A4 F:B2 IF:B3 S:C1');
// later row overrides
const des2 = c.parseDesignRows([['AAAAAAAAAAAAAAAAAAAAAA','a','1','4','1'],['DDDDDDDDDDDDDDDDDDDDDD','d','1','1','3']]);
assert.strictEqual(c.computeAssignments(des2, 8, ()=>null).get('3').src[0], 'D');
// 見開き pages take both pages of a spread: left half → left page (any binding)
const sp = (p) => (p === 2 || p === 3) ? 'spread' : 'single';
let pr = c.placeRun(1, 1, 3, sp, 16, 'L');
assert.strictEqual(pr.out.map((x) => x.key + (x.half || '') + '@' + x.page).join(' '), '1@1 2L@2 3R@2 4L@3 5R@3'); assert.strictEqual(pr.next, 6);
pr = c.placeRun(1, 1, 3, sp, 16, 'R');
assert.strictEqual(pr.out.map((x) => x.key + (x.half || '') + '@' + x.page).join(' '), '1@1 3L@2 2R@2 5L@3 4R@3'); assert.strictEqual(pr.next, 6);
pr = c.placeRun(13, 1, 1, () => 'spread', 16, 'L');   // started on a right page: the spread that holds it
assert.strictEqual(pr.out.map((x) => x.key + x.half).join(' '), '12L 13R'); assert.strictEqual(pr.next, 14);
pr = c.placeRun(16, 1, 1, () => 'spread', 16, 'L');   // last body page + 表3
assert.strictEqual(pr.out.map((x) => x.key + x.half).join(' '), '16L IBR');
const des3 = c.parseDesignRows([['EEEEEEEEEEEEEEEEEEEEEE','e','1','3','1']]);
const as3 = c.computeAssignments(des3, 8, () => 3, [], (id, p) => sp(p), 'L');
assert.deepStrictEqual([...as3].map(([k, v]) => k + ':' + v.page + (v.half || '')).join(' '), '1:1 2:2L 3:2R 4:3L 5:3R');
const as4 = c.computeAssignments([], 8, () => 3, [{ id: 'FFFFFFFFFFFFFFFFFFFFFF', name: 'f' }], (id, p) => sp(p), 'L');
assert.deepStrictEqual([...as4].map(([k, v]) => k + ':' + v.page + (v.half || '')).join(' '), '1:1 2:2L 3:2R 4:3L 5:3R');
// ページ番号「表1を1ページ目（見返しなし）」: printed 1=表1, 2=表2, body from 3; numbered 表3・表4 at the end
{
  const rowsC = [['頁', '内容'], ['1', '表紙'], ['2', '表2'], ['3', '扉'], ['4', 'もくじ'], ['5-10', '本文'], ['11', '表3'], ['12', '表4']];
  c.setNombre(true, 0);
  const mc = c.buildModel(rowsC, c.detectColumns(rowsC).map, 0);
  assert.strictEqual(mc.n, 8, 'body pages 3..10 -> 8');
  assert.deepStrictEqual([...mc.pages.keys()].map(String).join(' '), 'F IF 1 2 3 4 5 6 7 8 IB B');
  assert.strictEqual(mc.pages.get(1).title, '扉');
  assert.strictEqual(c.keyLabel(1), 'P3'); assert.strictEqual(c.keyLabel('IF'), '表2');
  assert.strictEqual(c.parseKeyText('P3'), 1); assert.strictEqual(c.parseKeyText('1'), 'F'); assert.strictEqual(c.parseKeyText('2'), 'IF');
  assert.strictEqual(c.parseKeyText('11'), 'IB'); assert.strictEqual(c.parseKeyText('12'), 'B');
  assert.deepStrictEqual(c.parsePageSpec('3-5'), [1, 2, 3]);
  // covers named in words, numbers only on the body (3..)
  const rowsD = [['頁', '内容'], ['表1', '表紙'], ['表2', '見返し'], ['3', '扉'], ['4-6', '本文'], ['表3', ''], ['表4', '']];
  const md = c.buildModel(rowsD, c.detectColumns(rowsD).map, 0);
  assert.strictEqual(md.n, 4); assert.strictEqual(md.pages.get(1).title, '扉'); assert.deepStrictEqual(md.missing, []);
  // covers named in words and the body numbered from 001 (表1, 表2, 001 = 扉): read as written, nothing shifts
  const rowsE = [['頁', '種別', '内容'], ['表1', '表紙', ''], ['表2', '見返し', '白'], ['001', '扉', '扉'], ['002', '', 'A'], ['003', '', 'B'], ['004', '', 'C'], ['表3', '', '奥付'], ['表4', '', '裏']];
  c.setNombre(true, 0);
  const me = c.buildModel(rowsE, c.detectColumns(rowsE).map, 0);
  assert.strictEqual(me.pages.get('F').kind, '表紙'); assert.strictEqual(me.pages.get('IF').title, '白'); assert.strictEqual(me.pages.get(1).title, '扉');
  assert.strictEqual(me.pages.get(4).title, 'C'); assert.strictEqual(me.pages.get('IB').title, '奥付'); assert.ok(c.NOMBRE.ignored);
  assert.strictEqual(c.keyLabel(1), 'P1');
  c.setNombre(false, 0);
  assert.strictEqual(c.keyLabel(1), 'P1'); assert.strictEqual(c.parseKeyText('1'), 1);
  const sr = c.settingsToRows(Object.assign({}, c.DEFAULTS || {}, { nombre: 'cover' }), {});
  assert.ok(sr.some((r) => r[0] === 'ページ番号' && /表1を1/.test(r[1])));
  assert.strictEqual(c.parseSettingsRows(sr).set.nombre, 'cover');
}
console.log('g3 ok');
{ // a PDF longer than the book: spreads past the last page never paint over pages already filled
  c.setNombre(false, 0);
  const kind = (id, p) => (p === 1 || p === 8) ? 'single' : 'spread';
  const a = c.computeAssignments([{ id: 'X', from: 1, to: 8, start: 'F' }], 8, () => 8, [], kind, 'L');
  assert.strictEqual(a.get('8').page, 6); assert.strictEqual(a.get('IB').page, 6); assert.strictEqual(a.get('IF').page, 2);
}
console.log('g3 tail ok');
