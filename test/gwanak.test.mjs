import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseList, parseDetail, strip } from '../gwanak.mjs';
import { toGwanak, gwanakStatus } from '../collect.mjs';

// 12-01 관악구육아종합지원센터 교육행사 신청 목록·상세(공개 페이지)에서 표 부분만 잘라 둔 견본
const LIST = fs.readFileSync(new URL('./fixtures/gwanak-list.html', import.meta.url), 'utf8');
const DETAIL = fs.readFileSync(new URL('./fixtures/gwanak-detail.html', import.meta.url), 'utf8');
const T = (s) => Date.parse(s.replace(' ', 'T') + ':00+09:00');

test('목록: 12건, 제목·행사기간·상태·사진', () => {
  const { total, rows } = parseList(LIST);
  assert.equal(total, 1780);
  assert.equal(rows.length, 12);
  const a = rows.find((r) => r.ri === 'RI003602');
  assert.equal(a.title, '[부모-자녀프로그램] 12월 트니트니 신체활동 A팀');
  assert.equal(a.from, '2026-12-03');
  assert.equal(a.to, '2026-12-24');
  assert.equal(a.st, '행사중');
  assert.match(a.img, /^https:\/\/www\.gwanak\.go\.kr\/cmm\/fms\/getImage\.do/);
});

test('상세: 접수 시작·마감 시각, 정원·신청 인원, 참가비, 대상 글', () => {
  const d = parseDetail(DETAIL);
  assert.equal(d.rcptFrom, '2026-11-19 13:00');
  assert.equal(d.rcptTo, '2026-11-23 15:00');
  assert.equal(d.capacity, 10);
  assert.equal(d.applied, 15);
  assert.equal(d.fee, '무료');
  assert.equal(d.method, '온라인 선착순');
  assert.match(d.text, /13~19개월/); // 글자 사이 <span> 이 붙어 있어야 나이를 읽는다
});

test('글자 사이 태그는 붙이고 문단은 띄운다', () => {
  assert.equal(strip('<p>13~19</span><span>개월</p><p>둘째</p>'), '13~19개월 둘째');
});

test('페이지 자료로 바꾸기: 상태는 접수 시각으로, 나이는 상세에서', () => {
  const r = { ri: 'RI1', title: '[부모-자녀프로그램] 1월 트니트니 신체활동 A팀', from: '2099-01-07', to: '2099-01-28', st: '접수대기', img: '',
    detail: { ...parseDetail(DETAIL), rcptFrom: '2098-12-17 13:00', rcptTo: '2098-12-20 15:00' } };
  const p = toGwanak(r, T('2098-12-17 12:00'));
  assert.equal(p.src, 'gwanak');
  assert.equal(p.gu, '관악구');
  assert.equal(p.st, '접수예정');
  assert.equal(p.aSrc, 'num');
  assert.ok(p.aMin >= 1 && p.aMin < 1.2);
  assert.ok(p.free);
  assert.equal(gwanakStatus(r, T('2098-12-18 09:00')), '접수중');
  assert.equal(gwanakStatus({ ...r, st: '접수마감' }, T('2098-12-18 09:00')), '예약마감');
  assert.equal(gwanakStatus(r, T('2098-12-21 09:00')), '접수종료');
});

test('원장·교사 연수, 장난감 배달, 대관은 뺀다', () => {
  const base = { ri: 'RI2', from: '2099-01-07', to: '2099-01-07', st: '접수중', img: '', detail: {} };
  for (const title of ['2026년도 관악구 어린이집 원장님 리더십 교육', '[장난감도서관 신사동점]똑똑똑! 12월 2차 장난감 배달왔어요!', '[장난감도서관신사동점]1단계(0~4개월)', '[백일상/돌상 대관] 12/30 (수)', '현장학습 차량신청']) {
    assert.equal(toGwanak({ ...base, title }), null, title);
  }
  assert.ok(toGwanak({ ...base, title: '[장난감도서관 신사동점] 1회차 크리스마스 트리 케이크 만들기' }));
});

test('목록이 마감·종료·행사중이면 캐시된 접수 시각보다 목록을 믿는다', () => {
  const r = { ri: 'RI3', title: '[부모-자녀프로그램] 1월 놀이', from: '2099-01-07', to: '2099-01-28', img: '',
    detail: { rcptFrom: '2098-12-17 13:00', rcptTo: '2098-12-20 15:00' } };
  assert.equal(gwanakStatus({ ...r, st: '접수마감' }, T('2098-12-17 12:00')), '예약마감');
  assert.equal(gwanakStatus({ ...r, st: '접수종료' }, T('2098-12-18 12:00')), '접수종료');
  assert.equal(gwanakStatus({ ...r, st: '행사중' }, T('2098-12-18 12:00')), '접수종료');
  assert.equal(gwanakStatus({ ...r, st: '접수대기' }, T('2098-12-17 12:00')), '접수예정');
});
