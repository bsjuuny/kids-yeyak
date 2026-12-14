import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseList, toHubProgram, fetchHubPrograms, HUBS } from '../hub.mjs';

// 화면 구조만 옮긴 지어낸 예시
const row = (sn, { who = '가족대상', grade = '전학년', title = '가족 놀이', st = '접수전', day = '2026-12-19 12:30' } = {}) => `<tr><td class="pg_num">1</td><td>
  <span class="pg_lable01">${who}</span><span class="pg_lable02">${grade}</span>
  <p class="pg_l_t"><a href="#" onclick="fnDetail('${sn}');">${title}</a></p>
  <p class="pg_l_day">프로그램일  ${day}&nbsp;~&nbsp;13:30</p></td>
  <td data-cell-header="신청기간 ">2026-12-07 (10:00) ~ 2026-12-18 (15:00)</td>
  <td data-cell-header="정원 ">57/60</td><td><span class="pg_state pg_end">${st}</span></td></tr>`;
const menu = [1000, 2000].map((c) => `<a href="BD_selectOrgideaExprnCtznList.do?q_progrmCl=${c}&amp;q_placeCode=100">신청</a>`).join('')
  + HUBS.map((h) => `<a onclick="tabChange(1000,${h.code});">거점</a>`).join('');
const page = (rows, total = rows.length) => `${menu}<p>전체 <em>${total}</em>건</p><table><tbody>${rows.join('')}</tbody></table>`;

test('거점형 목록 읽기', () => {
  const { total, rows } = parseList(page([row('1', { title: '영화와 &lt;디저트공작소&gt;' })]));
  assert.equal(total, 1);
  assert.deepEqual(rows[0], {
    sn: '1', title: '영화와 <디저트공작소>', who: '가족대상', grade: '전학년', date: '2026-12-19', time: '12:30~13:30',
    rcptFrom: '2026-12-07 10:00', rcptTo: '2026-12-18 15:00', applied: 57, capacity: 60, st: '접수전',
  });
  assert.equal(parseList('<html>점검 중</html>').total, null);
});

test('종사자·부모 전용·모르는 대상은 빼고 나머지는 페이지 자료 모양으로', () => {
  const base = (o) => ({ ...parseList(page([row('7', o)])).rows[0], hub: '500' });
  assert.equal(toHubProgram(base({ who: '종사자' })), null);
  assert.equal(toHubProgram(base({ who: '새 구분' })), null);
  assert.equal(toHubProgram(base({ who: '부모개인', grade: '성인', title: '[가족] 강좌' })), null);
  assert.equal(toHubProgram(base({ who: '부모개인', title: '[부모교육] 우리 가족 대화법' })), null);
  assert.ok(toHubProgram(base({ who: '부모개인', title: '[가족] 보드게임' })));
  const p = toHubProgram(base({ who: '아동개인', grade: '초등고학년' }));
  assert.deepEqual([p.id, p.src, p.gu, p.st, p.aMin, p.aMax, p.useFrom, p.useTo], ['H7', 'hub', '성북구', '접수예정', 10, 12, '2026-12-19', '2026-12-19']);
  assert.equal(toHubProgram(base({ who: '아동개인', grade: '초등저학년' })).aMin, 6);
  assert.match(p.url, /q_progrmSn=7$/);
  assert.equal(p.img, '');
  assert.equal(p.payUnknown, true);
  assert.equal(toHubProgram(base({})).aMin, null); // 가족 대상은 나이를 짐작하지 않음
});

test('상시 프로그램은 접수가 마지막 날까지 이어질 때만 접수 시작일부터', () => {
  const r = { ...parseList(page([row('8', { title: '[상시 프로그램] 놀이터', day: '2026-12-31 10:00' })])).rows[0], hub: '700' };
  const p = toHubProgram({ ...r, rcptTo: '2026-12-31 17:00' });
  assert.deepEqual([p.useFrom, p.useTo], ['2026-12-07', '2026-12-31']);
  assert.equal(toHubProgram(r).useFrom, '2026-12-31'); // 접수가 먼저 끝나면 기간을 지어내지 않음
});

test('거점마다 두 분류를 받고, 일부 거점 0건은 정상·전부 0건이나 이상한 화면·일부만 받으면 실패', async () => {
  const one = async (cl, hub) => page(cl === '1000' && hub === '100' ? [row('1')] : []);
  const ok = await fetchHubPrograms({ pause: 0, get: one });
  assert.equal(ok.requests, HUBS.length * 2);
  assert.equal(ok.rows.length, 1);
  assert.equal(ok.rows[0].hub, '100');
  // 특화(2000) 화면은 운영 거점 탭만 나오고 메뉴가 없는 곳도 있다
  const special = await fetchHubPrograms({ pause: 0, get: async (cl, hub) => (cl === '2000' ? '<a onclick="tabChange(2000,100);">거점</a><p>전체 <em>0</em>건</p>' : one(cl, hub)) });
  assert.equal(special.rows.length, 1);
  await assert.rejects(fetchHubPrograms({ pause: 0, get: async (cl, hub) => (cl === '2000' ? '<a onclick="tabChange(2000,900);">새 거점</a><p>전체 <em>0</em>건</p>' : one(cl, hub)) }), /바뀜/);
  const bad = (html, re) => assert.rejects(fetchHubPrograms({ pause: 0, get: async () => html }), re);
  await bad('<html>점검 중</html>', /읽지 못함/);
  await bad(page([]), /전부|모든 거점이 0건/);
  await bad(page([row('1')]).replace('pg_lable02', 'label2'), /읽지 못함/);
  await bad(page([row('1')]).replace('&nbsp;~&nbsp;13:30', '부터'), /읽지 못함/);
  await bad(page([row('1')], 9), /일부만/);
  await bad(page([], 1), /일부만/);
  await bad(page([row('1', { title: '' })]), /읽지 못함/);
  await bad(page([row('1')]).replace('신청기간', '접수기간'), /읽지 못함/);
  await bad(page([row('1', { st: '새 상태' })]), /읽지 못함/);
  await bad(page([row('1', { who: '가족 대상' })]), /읽지 못함/);
  await bad(page([row('1')]).replaceAll('tabChange(1000,800)', 'tabChange(1000,900)'), /바뀜/);
  await bad(page([row('1')]).replaceAll('q_progrmCl=2000', 'q_progrmCl=3000'), /바뀜/);
  await bad(page([row('1')]), /센터 조건/);
  await bad(page(Array.from({ length: 100 }, (_, i) => row(String(i + 1))), 150), /일부만/);
});
