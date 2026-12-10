import test from 'node:test';
import assert from 'node:assert/strict';
import { ageRange, groupOnly, toProgram } from '../collect.mjs';

const age = (s) => { const { min, max } = ageRange(s); return [min, max]; };

test('보호자 동반 조건은 대상 나이로 읽지 않는다', () => {
  for (const s of [
    '제한없음(미취학 아동은 보호자 동반 필수 입니다.)',
    '제한없음(8세미만 보호자 포함 최소 2명 예약)',
    '제한없음(8세 미만 보호자 포함 최소 2명 예약)',
    '제한없음(초등6학년까지 보호자 동반 필수)',
    '제한없음(초등학생 이하 보호자 동반 필수)',
    '제한없음(만 12세 이하 보호자 동반 필수)',
    '전 연령 (중학생 이하 보호자 동반 권장)',
    '가족(13세미만과 고령인경우 보호자1인당1인동반), 성인, 어르신, 청소년',
  ]) assert.deepEqual(age(s), [null, null], s);
});

test('대상을 말하는 나이는 보호자 문구가 있어도 남는다', () => {
  assert.deepEqual(age('가족(6세이상 어린이와 보호자)'), [6, 18]);
  assert.deepEqual(age('제한없음(7세 이상 누구나(아동은 보호자 동반 필수))'), [7, 18]);
  assert.deepEqual(age('유아(영아(36개월 미만) 동반 가족)'), [0, 3]);
  assert.deepEqual(age('36개월 미만 보호자 동반 가족'), age('36개월 미만'));
  assert.deepEqual(age('성인(초등생부터 가능, 저학년은 보호자 동반 필수)'), age('초등생'));
});

test('단체 전용 예약을 알아본다', () => {
  assert.equal(groupOnly('[단체예약] 어린이체험실 관람', '어린이(보호자인원포함)'), true);
  assert.equal(groupOnly('초등 학급단체 프로그램', '초등학생'), true);
  assert.equal(groupOnly('한강생태 유아놀이', '제한없음(유치원 또는 어린이집 기관)'), true);
  assert.equal(groupOnly('유아 목공체험', '유아(기관)'), true);
  assert.equal(groupOnly('[식물원투어/개인,가족,단체] 해설 투어', '제한없음'), false);
  assert.equal(groupOnly('어린이박물관 관람', '어린이(유아ㆍ어린이 포함 가족 및 단체)'), false);
  assert.equal(groupOnly('어린이 과학교실 (단체 신청 불가)', '어린이'), false);
  assert.equal(groupOnly('어린이 줄넘기 단체전 교실', '어린이'), false);
});

test('공공예약의 단체 전용 항목은 목록에서 뺀다', () => {
  const row = {
    SVCID: 'S1', SVCNM: '초등 학급단체 프로그램', MAXCLASSNM: '교육강좌', MINCLASSNM: '교육체험', USETGTINFO: '초등학생',
    SVCSTATNM: '접수중', PAYATNM: '무료', SVCOPNENDDT: '2999-12-31',
  };
  assert.equal(toProgram(row), null);
  assert.notEqual(toProgram({ ...row, SVCNM: '초등 어린이 프로그램' }), null);
});
