import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseList, toKiumProgram } from '../kium.mjs';

const html = fs.readFileSync(new URL('./fixtures/kium-list.html', import.meta.url), 'utf8');

test('키움포털 목록 읽기', () => {
  const { total, rows } = parseList(html);
  assert.equal(total, 384);
  assert.equal(rows.length, 5);
  const r = rows[0];
  assert.equal(r.sn, '11544');
  assert.equal(r.title, '움직임이 영어가 되는 시간! 영어체육');
  assert.equal(r.center, '서울형 키즈카페 강북구 송천동점');
  assert.deepEqual([r.aMin, r.aMax], [4, 5]);
  assert.equal(r.date, '2026-12-03');
  assert.equal(r.time, '16:00~18:00');
  assert.equal(r.rcptFrom, '2026-11-24 09:00');
  assert.equal(r.rcptTo, '2026-12-03 15:50');
  assert.deepEqual([r.applied, r.capacity], [11, 13]);
  assert.equal(r.st, '접수중');
  assert.ok(rows.every((x) => x.sn && x.title && x.date && x.rcptTo));
});

test('구조가 바뀌면 0건(예외 없이)', () => {
  assert.deepEqual(parseList('<html>점검 중</html>').rows, []);
});

test('페이지 자료 모양으로 바꾸고 구·좌표는 공공예약 키즈카페에서', () => {
  const [r] = parseList(html).rows;
  const cafes = [{ SVCNM: '서울형 키즈카페 강북구 송천동점', AREANM: '강북구', X: '127.02', Y: '37.61' }];
  const p = toKiumProgram(r, cafes);
  assert.equal(p.id, 'K11544');
  assert.equal(p.gu, '강북구');
  assert.equal(p.lat, 37.61);
  assert.equal(p.lang, true); // 제목에 영어
  assert.equal(toKiumProgram({ ...r, title: '12월 도자기CLASS' }, cafes).lang, undefined);
  assert.equal(p.src, 'kium');
  assert.equal(p.sub, '서울형키즈카페');
  assert.match(p.url, /BD_selectKidsCafeProgrm\.do\?q_progrmSn=11544$/);
  assert.equal(toKiumProgram({ ...r, st: '접수마감' }, cafes).st, '예약마감');
  // 공공예약에 없는 지점이면 이름에서 구
  assert.equal(toKiumProgram(r, []).gu, '강북구');
});

test('두 번 감싼 HTML 기호 풀기(&amp;#034; 등)', () => {
  const tr = `<table><tr><td><a href="#" onclick="fnDetail('1');">스페셜데이 &amp;#034;크리스마스 북 콘서트&amp;#034; &amp;lt;꽃바구니&amp;gt; &amp;middot; A</a></td></tr></table>`;
  assert.equal(parseList(tr).rows[0].title, '스페셜데이 "크리스마스 북 콘서트" <꽃바구니> · A');
});
