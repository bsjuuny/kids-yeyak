import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindsOf } from '../kinds.mjs';

const k = (t, extra = {}) => kindsOf({ t, sub: '교육체험', place: '', sum: '', ...extra });

test('활동 종류', () => {
  assert.deepEqual(k('[서울숲] 재미있는 곤충이야기'), ['숲·자연·생태']);
  assert.deepEqual(k('(가족)크리스마스케이크만들기'), ['요리·베이킹']);
  assert.deepEqual(k('메리 매직 크리스마스(마술공연)').includes('음악·무용·공연'), true);
  assert.deepEqual(k('영어체육', { sub: '서울형키즈카페', src: 'kium', lang: true }), ['키즈카페·놀이터', '몸놀이·운동', '외국어']);
  assert.deepEqual(k('소방안전교육'), ['안전·생활·진로']);
  assert.deepEqual(k('알 수 없는 행사'), ['기타']);
});

test('이름에 걸리는 오분류 막기', () => {
  // 키즈카페 놀이 회차는 지점 이름(숲속·트레킹·트리)과 상관없이 키즈카페만
  assert.deepEqual(k('서울형 키즈카페 도봉구 창1동점(숲속유람선 뚜뚜)', { sub: '서울형키즈카페' }), ['키즈카페·놀이터']);
  assert.deepEqual(k('서울형 키즈카페 양천구 신트리공원점', { sub: '서울형키즈카페' }), ['키즈카페·놀이터']);
  assert.ok(!k('"몸·마음 힐링" 맞춤형 정원 프로그램').includes('음악·무용·공연'));
  assert.ok(!k('문화실험공간 호수 [월간 호수랩] 아동요리').includes('과학·코딩·메이커'));
  assert.ok(!k('궁금한 곤충').includes('역사·문화·박물관'));
});

test('낱말 일부에 걸리던 활동 종류(11-30 Codex 리뷰)', () => {
  const k = (t, extra = {}) => kindsOf({ t, sub: '교육체험', ...extra });
  assert.ok(!k('숲해설 겨울나무').includes('역사·문화·박물관'));
  assert.deepEqual(k('크리스마스 케이크 만들기'), ['요리·베이킹']);
  assert.ok(!k('아동요리 교실').includes('음악·무용·공연'));
  assert.ok(!k('요리조리 바느질').includes('요리·베이킹'));
  const s = kindsOf({ t: '겨울 놀이', sub: '교육체험', sum: '준비물: 운동화' });
  assert.ok(!s.includes('몸놀이·운동') && !s.includes('책·그림책'));
  assert.ok(k('크리스마스 리스 만들기').includes('미술·만들기'));
});
