import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageRange, indoorOutdoor, toProgram, clean, weekdays, safeUrl } from '../collect.mjs';

test('HTML 기호를 글자로 푼다(여러 번 감싼 것 포함)', () => {
  assert.equal(clean('중&amp;middot;고등학교'), '중·고등학교');
  assert.equal(clean('a&amp;amp;middot;b'), 'a·b');
  assert.equal(clean('&lt;느낌 있는 박물관&gt; 모집'), '<느낌 있는 박물관> 모집');
  assert.equal(clean('&amp;amp;amp;lt;숲&amp;amp;amp;gt;'), '<숲>');
  assert.equal(clean('엄마&#39;s 숲 &rarr; 놀이터&nbsp;&nbsp;가기'), "엄마's 숲 → 놀이터 가기");
  assert.equal(clean('<p>1. 상세내용</p><br/>&lt;p&gt;둘째&lt;/p&gt;'), '1. 상세내용 둘째');
  assert.equal(clean('10&sim;12시 &#x2605;'), '10~12시 ★');
  assert.equal(clean('R&amp;D &unknown; 그대로'), 'R&D &unknown; 그대로');
});

const r = (t) => { const a = ageRange(t); return [a.min, a.max, a.src]; };

test('숫자로 적힌 나이 범위', () => {
  assert.deepEqual(r('만 4~7세 유아'), [4, 7, 'num']);
  assert.deepEqual(r('5세~7세'), [5, 7, 'num']);
  assert.deepEqual(r('4-6살 어린이'), [4, 6, 'num']);
  assert.deepEqual(r('24~48개월 영아'), [2, 4, 'num']);
  assert.deepEqual(r('36개월 이상'), [3, 18, 'num']);
  assert.deepEqual(r('만 5세 이상'), [5, 18, 'num']);
  assert.deepEqual(r('7세 미만'), [0, 6, 'num']);
  assert.deepEqual(r('초등 1~3학년'), [6, 9, 'num']);
  assert.deepEqual(r('초등학생 4학년 이상'), [9, 18, 'num']);
  assert.deepEqual(r('만 3세 이상 만 6세 이하'), [3, 6, 'num']);
});

test('숫자가 없으면 낱말로 넓게', () => {
  assert.deepEqual(r('유아, 어린이'), [3, 12, 'word']);
  assert.deepEqual(r('영아 및 부모'), [0, 3, 'word']);
  assert.deepEqual(r('청소년'), [12, 18, 'word']);
  assert.deepEqual(r('제한없음'), [null, null, '']);
});

test('나이와 상관없는 숫자는 무시', () => {
  assert.deepEqual(r('2026년 12월 3회차 정원 20명'), [null, null, '']);
  assert.deepEqual(r('10:00~12:00 운영'), [null, null, '']);
});

test('원어민·외국어 수업 표시', () => {
  assert.equal(toProgram(row({ SVCNM: '서울형 키즈카페 여의동점(영등포구 영어키즈카페)', MINCLASSNM: '서울형키즈카페' })).lang, true);
  assert.equal(toProgram(row({ DTLCONT: '3. 상세내용 프랑스인 강사와 한국인 강사가 함께 진행 4. 주의' })).lang, true);
  assert.equal(toProgram(row({ DTLCONT: '3. 상세내용 원어민 선생님과 영어 동화 4. 주의' })).lang, true);
  assert.equal(toProgram(row({ DTLCONT: '3. 상세내용 유아 숲 놀이 - 영어, 중국어, 일본어 해설 가능 4. 주의' })).lang, undefined);
});

test('실내·야외', () => {
  assert.equal(indoorOutdoor('숲체험 월드컵공원'), '야외');
  assert.equal(indoorOutdoor('서울형키즈카페 구립'), '실내');
  assert.equal(indoorOutdoor('독서 프로그램'), '');
});

const row = (o) => ({
  SVCID: 'S1', SVCNM: '숲 놀이', MAXCLASSNM: '교육강좌', MINCLASSNM: '자연/과학', SVCSTATNM: '접수중', PAYATNM: '무료',
  PLACENM: '월드컵공원', USETGTINFO: ' 제한없음', SVCURL: 'u', X: '127', Y: '37', SVCOPNBGNDT: '2099-01-01 00:00:00.0',
  SVCOPNENDDT: '2099-01-31 00:00:00.0', RCPTBGNDT: '2098-12-01 10:00:00.0', RCPTENDDT: '2098-12-30 17:00:00.0', AREANM: '마포구',
  IMGURL: '', DTLCONT: '1. 공공시설 예약서비스 이용시 필수 준수사항 어쩌고 3. 상세내용 만 4~6세 유아와 보호자 동반 4. 주의사항 요금 30,000원', ...o,
});

test('아이 프로그램 판별과 나이는 상세내용에서', () => {
  const p = toProgram(row());
  assert.ok(p);
  assert.equal(p.aMin, 4); assert.equal(p.aMax, 6);
  assert.equal(p.family, true);
  assert.equal(p.io, '야외');
});

test('성인 대상·진료·지난 것은 뺀다', () => {
  assert.equal(toProgram(row({ USETGTINFO: '성인', DTLCONT: '' , SVCNM: '요가 교실' })), null);
  assert.equal(toProgram(row({ MAXCLASSNM: '진료복지', SVCNM: '어린이 진료' })), null);
  assert.equal(toProgram(row({ SVCOPNENDDT: '2000-01-01 00:00:00.0' })), null);
  assert.equal(toProgram(row({ MAXCLASSNM: '체육시설', SVCNM: '테니스장 대관', DTLCONT: '', PLACENM: '응봉공원' })), null);
  assert.equal(toProgram(row({ USETGTINFO: '청년(만 19세~39세)', SVCNM: '스터디룸', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ MAXCLASSNM: '체육시설', SVCNM: '농구장7(청소년광장)-이촌한강공원', DTLCONT: '' })), null);
});

test('시설 대관은 제목이 아이 대상일 때만', () => {
  const p = toProgram(row({ MAXCLASSNM: '체육시설', SVCNM: '망원 어린이야구장', DTLCONT: '' }));
  assert.ok(p && !p.open);
});

test('대상 제한 없는 체험은 누구나로 따로', () => {
  const p = toProgram(row({ SVCNM: '자연놀이', DTLCONT: '' }));
  assert.equal(p.open, true);
  assert.equal(toProgram(row({ SVCNM: '중장년 숲길 걷기', DTLCONT: '' })), null);
  // 강좌는 자연/과학만, 대관·상담은 빼기 (11-30: 주민센터 강의실이 들어왔던 일)
  assert.equal(toProgram(row({ MAXCLASSNM: '교육강좌', MINCLASSNM: '기타', SVCNM: '가양3동주민센터 2층 강의실', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ MAXCLASSNM: '교육강좌', MINCLASSNM: '스포츠', SVCNM: '요가교실 A반', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ MAXCLASSNM: '문화체험', MINCLASSNM: '교육체험', SVCNM: '서초구 반려식물 클리닉 센터', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ MAXCLASSNM: '교육강좌', MINCLASSNM: '자연/과학', SVCNM: '천문교육센터 1일체험', DTLCONT: '' })).open, true);
  assert.equal(toProgram(row({ MAXCLASSNM: '문화체험', MINCLASSNM: '문화행사', SVCNM: '12월 전시온실 야간개장 사전예약', DTLCONT: '' })).open, true);
});

// ---- 11-30 Codex 리뷰 보완 ----
test('성인 명시는 "가족"이 있어도 빼고, 유아동반X 는 아이 신호가 아님', () => {
  const C = { MAXCLASSNM: '문화체험', MINCLASSNM: '공원탐방' };
  assert.equal(toProgram(row({ ...C, SVCNM: '성인 초보 탐조교실', USETGTINFO: '가족', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ ...C, SVCNM: '염주 팔찌', USETGTINFO: '성인(가족,지인)', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ ...C, SVCNM: '힐링체험(성인)', USETGTINFO: '성인(19세이상(유아동반X))', DTLCONT: '' })), null);
  assert.equal(toProgram(row({ ...C, SVCNM: '숲길', USETGTINFO: '가족, 성인', DTLCONT: '3. 상세내용 ○ 참여대상 : 성인대상 4. 주의' })), null);
  // "성인 및 가족"·"어린이 및 성인 대상"은 그대로
  assert.ok(toProgram(row({ ...C, SVCNM: '목화체험', USETGTINFO: '제한없음', DTLCONT: '3. 상세내용 - 참가대상 : 성인 및 가족 4. 주의' })));
  assert.ok(toProgram(row({ ...C, SVCNM: '숲 놀이', USETGTINFO: '가족', DTLCONT: '3. 상세내용 어린이 및 성인 대상 4. 주의' })));
  // 노약자 동반 안내는 나이가 아님
  const p = toProgram(row({ MAXCLASSNM: '문화체험', MINCLASSNM: '전시/관람', SVCNM: '전시 해설', USETGTINFO: '제한없음(유아 및 노인 등 노약자 동반시 보호자 필수 참석)', DTLCONT: '' }));
  assert.ok(p && p.open); assert.equal(p.aMin, null);
});

test('중·고등학생 프로그램도 넣는다', () => {
  const p = toProgram(row({ MAXCLASSNM: '문화체험', MINCLASSNM: '교육체험', SVCNM: '[중학생 이상] 키링 만들기', USETGTINFO: '중학생(중학생 이상)', DTLCONT: '' }));
  assert.ok(p); assert.equal(p.aMin, 12);
});

test('나이: 세기·초등 학년 여러 모양·단일 나이', () => {
  assert.equal(ageRange('16~17세기 한양').src, '');
  assert.deepEqual(ageRange('초등학교 3~4학년'), { min: 8, max: 10, src: 'num' });
  assert.deepEqual(ageRange('초1~3학년'), { min: 6, max: 9, src: 'num' });
  assert.deepEqual(ageRange('초등 3·4학년'), { min: 8, max: 10, src: 'num' });
  assert.deepEqual(ageRange('초등 3, 4학년'), { min: 8, max: 10, src: 'num' });
  assert.deepEqual(ageRange('초3 대상'), { min: 8, max: 9, src: 'num' });
  assert.deepEqual(ageRange('유아(만5세 15명 이상)'), { min: 5, max: 5, src: 'num' });
  assert.deepEqual(ageRange('만 4~7세'), { min: 4, max: 7, src: 'num' });
});

test('제목의 운영 요일', () => {
  assert.deepEqual(weekdays('(고덕) (평일) 탐조'), [1, 2, 3, 4, 5]);
  assert.deepEqual(weekdays('우리 가족 박물관 여행 (주말)'), [0, 6]);
  assert.deepEqual(weekdays('(토)낙산에서 승경도놀이'), [6]);
  assert.deepEqual(weekdays('치유의 숲길(화~토)'), [2, 3, 4, 5, 6]);
  assert.deepEqual(weekdays('(금,토,일) 곤충교실'), [0, 5, 6]);
  assert.deepEqual(weekdays('[서울식물원/화,목,토/12월]'), [2, 4, 6]);
  assert.deepEqual(weekdays('토요일 특별해설'), [6]);
  assert.deepEqual(weekdays('어린이반(초1~3학년, 월/수/금)'), [1, 3, 5]);
  assert.deepEqual(weekdays('수업 화/목/금요일'), [2, 4, 5]);
  assert.equal(weekdays('11월/12월 교실'), undefined);
  assert.equal(weekdays('1일 체험 11월~12월'), undefined);
  assert.equal(weekdays('숲 놀이'), undefined);
});

test('링크·이미지 주소', () => {
  assert.equal(safeUrl('/cmsdata/a.jpg'), 'https://yeyak.seoul.go.kr/cmsdata/a.jpg');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('https://yeyak.seoul.go.kr/x?a=1'), 'https://yeyak.seoul.go.kr/x?a=1');
  assert.equal(safeUrl(''), '');
});
