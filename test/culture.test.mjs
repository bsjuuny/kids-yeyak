import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCulture, sameEvent } from '../collect.mjs';

// 서울시 문화행사(culturalEventInfo) 행 — 12-01 실자료에서 뽑은 모양
const R = (o) => ({
  CODENAME: '교육/체험', GUNAME: '종로구', TITLE: '겨울 체험', PLACE: '어느 박물관', USE_TRGT: '누구나', USE_FEE: '', IS_FREE: '무료',
  THEMECODE: '기타', STRTDATE: '2099-01-09 00:00:00.0', END_DATE: '2099-01-23 00:00:00.0', ORG_LINK: 'https://example.org/a',
  HMPG_ADDR: 'https://culture.seoul.go.kr/culture/culture/cultureEvent/view.do?cultcode=160281', MAIN_IMG: '', LAT: '37.6', LOT: '126.9',
  PROGRAM: '', ETC_DESC: '', PRO_TIME: '', INQUIRY: '', ...o,
});

test('어린이·가족 테마, 제목·대상의 아이 낱말은 넣는다', () => {
  const a = toCulture(R({ THEMECODE: '어린이/청소년 문화행사', TITLE: '겨울의 소리' }));
  assert.equal(a.src, 'culture');
  assert.equal(a.id, 'C160281');
  assert.equal(a.st, '안내중');
  assert.equal(a.rcptFrom, '');
  assert.equal(a.useFrom, '2099-01-09');
  assert.ok(toCulture(R({ TITLE: '아이와 함께 듣는 겨울의 클래식 동화', CODENAME: '클래식' })));
  assert.ok(toCulture(R({ USE_TRGT: '초등학교 1~6학년(초등학교 입학 예정자 제외)' })));
  // 나이 하한이 어리면(36·48개월, 3·4세) 아이도 보라고 만든 공연
  assert.ok(toCulture(R({ CODENAME: '무용', TITLE: '송년발레 [호두까기 인형]', USE_TRGT: '48개월 이상 관람가능' })));
});

test('"누구나" 교육·체험은 뺀다(관악 서울시민대학 오탐), 축제만 넣는다', () => {
  assert.equal(toCulture(R({ GUNAME: '관악구', TITLE: '[서울시평생교육진흥원] 서울시민대학 [웰니스 학습라운지 다감] 개관', USE_TRGT: '서울 시민 누구나' })), null);
  const f = toCulture(R({ CODENAME: '축제-관광/체육', TITLE: '서울광장 스케이트장', USE_TRGT: '누구나' }));
  assert.ok(f && f.open);
});

test('나이 하한만 적힌 일반 공연, 어른까지 나열한 대상은 뺀다', () => {
  assert.equal(toCulture(R({ CODENAME: '국악', TITLE: '2026 이민하 피리 독주회', USE_TRGT: '초등학생이상 입장가능' })), null);
  assert.equal(toCulture(R({ CODENAME: '클래식', TITLE: '정기연주회', USE_TRGT: '8세 이상 관람가 (2019년생 이상)' })), null);
  assert.equal(toCulture(R({ CODENAME: '연극', TITLE: '[쿼드] 서안화차', USE_TRGT: '누구나 (만 13세(중학생)이상)' })), null);
  assert.equal(toCulture(R({ CODENAME: '콘서트', TITLE: '재즈 트리오 내한공연', USE_TRGT: '성인, 청소년' })), null);
});

test('아이 입장 불가·단체 전용·성인 대상 설명은 뺀다', () => {
  assert.equal(toCulture(R({ TITLE: '오래된 그림공부', USE_TRGT: '미취학 아동 입장 불가' })), null);
  assert.equal(toCulture(R({ TITLE: '고교탐구교실', USE_TRGT: '고등학생(단체)' })), null);
  assert.equal(toCulture(R({ TITLE: '어린이 생활사 교육', USE_TRGT: '초등학교 3~4학년 학급단체' })), null);
  assert.equal(toCulture(R({ TITLE: '가족 공예', USE_TRGT: '누구나', PROGRAM: '참가 대상: 성인 대상 공예 교실' })), null);
});

test('날짜가 이상하거나 이미 끝난 행사는 뺀다', () => {
  const kid = { THEMECODE: '어린이/청소년 문화행사' };
  assert.equal(toCulture(R({ ...kid, STRTDATE: '2099-02-01 00:00:00.0', END_DATE: '2099-01-01 00:00:00.0' })), null);
  assert.equal(toCulture(R({ ...kid, END_DATE: '2099-13-40' })), null);
  assert.equal(toCulture(R({ ...kid, END_DATE: '' })), null);
  assert.equal(toCulture(R({ ...kid, STRTDATE: '2020-01-01 00:00:00.0', END_DATE: '2020-01-02 00:00:00.0' })), null);
});

test('출처가 다른 같은 행사만 같다고 본다', () => {
  const y = { src: undefined, t: '(주말) 개도치 판화 공방', gu: '종로구', useFrom: '2026-11-07', useTo: '2026-12-06' };
  const c = { src: 'culture', t: '[서울시립 미술아카이브] 개도치 판화 공방', gu: '종로구', useFrom: '2026-11-07', useTo: '2026-12-06' };
  assert.ok(sameEvent(y, c));
  assert.ok(sameEvent({ ...y, t: '과학교양 진로북토크: 과학 공학과 애니메이션을 연결하다' }, { ...c, t: '[서울시립과학관] 과학교양 진로 북토크: 과학 공학과 애니메이션을 연결하다' }));
  assert.ok(!sameEvent(y, { ...c, gu: '중구' }));
  assert.ok(!sameEvent(y, { ...c, useFrom: '2027-01-01', useTo: '2027-01-02' }));
  // 같은 출처(키움 시간대별 회차 등)는 합치지 않는다
  assert.ok(!sameEvent({ ...c, src: 'kium' }, { ...c, src: 'kium' }));
});

test('설명의 "온 가족이 함께"는 넣고, 장소·계절 축제 말고 "누구나" 페스티벌은 뺀다', () => {
  assert.ok(toCulture(R({ CODENAME: '콘서트', TITLE: '연말 콘서트 [제니스 크리스마스]', USE_TRGT: '누구나', PROGRAM: '온 가족이 함께 즐기는 크리스마스 공연' })));
  assert.equal(toCulture(R({ CODENAME: '축제-전통/역사', TITLE: '2026 서울 한국춤 페스티벌', USE_TRGT: '누구나' })), null);
  assert.ok(toCulture(R({ CODENAME: '축제-시민화합', TITLE: '2026 제야의 종 타종행사', USE_TRGT: '누구나' })));
});
