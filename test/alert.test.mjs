import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAlerts, matches, liveStatus } from '../alert.mjs';

const T = (s) => Date.parse(s + ':00+09:00'); // "2026-12-01T09:50"
const P = (o) => ({ id: 'A', t: '원어민 영어 놀이', place: '키즈카페 사당점', gu: '동작구', st: '접수예정', url: 'https://umppa.seoul.go.kr/x', lang: true,
  rcptFrom: '2026-12-01 10:00', rcptTo: '2026-12-05 18:00', useFrom: '2026-12-10', useTo: '2026-12-10', aMin: 3, aMax: 6, kinds: ['외국어'], ...o });
const rules = [{ name: '동작 원어민', gu: ['동작구'], lang: true }];
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ky-alert-')), 'state.json');

test('조건 맞추기', () => {
  assert.ok(matches(P(), rules[0]));
  assert.ok(!matches(P({ gu: '관악구' }), rules[0]));
  assert.ok(!matches(P({ lang: undefined }), rules[0]));
  assert.ok(matches(P(), { q: ['사당'] }));
  assert.ok(!matches(P(), { q: ['영어'], exclude: ['놀이'] }));
  assert.ok(matches(P(), { age: 5 }));
  assert.ok(!matches(P(), { age: 8 }));
  assert.ok(matches(P({ aMin: null, aMax: null }), { age: 8 })); // 나이 모르면 포함
  // 키즈카페 놀이 회차 예약은 cafe:true 일 때만(키움 프로그램은 그대로)
  assert.ok(!matches(P({ sub: '서울형키즈카페' }), { q: ['사당'] }));
  assert.ok(matches(P({ sub: '서울형키즈카페' }), { q: ['사당'], cafe: true }));
  assert.ok(matches(P({ sub: '서울형키즈카페', src: 'kium' }), { q: ['사당'] }));
});

test('상태 보정: 시작 시각이 지나면 접수중', () => {
  assert.equal(liveStatus(P(), T('2026-12-01T10:01')), '접수중');
  assert.equal(liveStatus(P(), T('2026-12-01T09:59')), '접수예정');
  assert.equal(liveStatus(P(), T('2026-12-06T00:00')), '접수종료');
});

test('새로 맞는 것은 한 번만(처음엔 켜짐 안내)', async () => {
  const statePath = tmp(); const sent = [];
  const send = async (t) => { sent.push(t); };
  const programs = [P(), P({ id: 'B', gu: '관악구' })];
  await runAlerts('new', send, { now: T('2026-11-30T19:17'), programs, rules, statePath });
  assert.equal(sent.length, 1); assert.match(sent[0], /알림을 켰어요/); assert.match(sent[0], /원어민 영어 놀이/); assert.doesNotMatch(sent[0], /관악/);
  await runAlerts('new', send, { now: T('2026-11-30T23:00'), programs, rules, statePath });
  assert.equal(sent.length, 1);
  await runAlerts('new', send, { now: T('2026-12-01T03:47'), programs: [...programs, P({ id: 'C', t: '원어민 동화' })], rules, statePath });
  assert.equal(sent.length, 2); assert.match(sent[1], /새로 맞는 프로그램 1개/); assert.match(sent[1], /원어민 동화/);
});

test('저녁엔 내일 시작, 30분 안쪽이면 곧 시작 — 각각 한 번', async () => {
  const statePath = tmp(); const sent = [];
  const send = async (t) => { sent.push(t); };
  const programs = [P()];
  await runAlerts('tick', send, { now: T('2026-11-30T19:50'), programs, rules, statePath }); // 20시 전
  assert.equal(sent.length, 0);
  await runAlerts('tick', send, { now: T('2026-11-30T20:20'), programs, rules, statePath });
  assert.equal(sent.length, 1); assert.match(sent[0], /내일 접수 시작 1개/); assert.match(sent[0], /12\/1\(화\) 10:00/);
  await runAlerts('tick', send, { now: T('2026-11-30T20:50'), programs, rules, statePath });
  assert.equal(sent.length, 1);
  await runAlerts('tick', send, { now: T('2026-12-01T09:10'), programs, rules, statePath }); // 50분 전: 아직
  assert.equal(sent.length, 1);
  await runAlerts('tick', send, { now: T('2026-12-01T09:50'), programs, rules, statePath });
  assert.equal(sent.length, 2); assert.match(sent[1], /10분 뒤 접수 시작/);
  await runAlerts('tick', send, { now: T('2026-12-01T09:58'), programs, rules, statePath });
  assert.equal(sent.length, 2);
});

test('보내기 실패면 기록을 남기지 않아 다음에 다시 보냄', async () => {
  const statePath = tmp();
  const bad = async () => { throw new Error('네트워크'); };
  await assert.rejects(runAlerts('tick', bad, { now: T('2026-12-01T09:50'), programs: [P()], rules, statePath }));
  const sent = [];
  await runAlerts('tick', async (t) => { sent.push(t); }, { now: T('2026-12-01T09:55'), programs: [P()], rules, statePath });
  assert.equal(sent.length, 1);
});

test('조건이 비면 아무것도 안 보냄', async () => {
  const r = await runAlerts('new', async () => { throw new Error('보내면 안 됨'); }, { programs: [P()], rules: [], statePath: tmp() });
  assert.equal(r.sent, 0);
});

test('문화행사는 접수 알림 대상이 아니다', () => {
  assert.ok(!matches(P({ src: 'culture', st: '안내중', rcptFrom: '', rcptTo: '' }), rules[0]));
});

test('긴 알림은 여러 통으로 나누고, 못 보낸 것은 보냄으로 기록하지 않는다', async () => {
  const many = Array.from({ length: 400 }, (_, i) => P({ id: `A${i}`, t: `원어민 영어 놀이 ${'가'.repeat(60)} ${i}` }));
  const sent = [];
  const statePath = tmp();
  fs.writeFileSync(statePath, JSON.stringify({ matched: {}, eve: {}, soon: {}, seen: {} }));
  await runAlerts('new', async (t) => { sent.push(t); }, { now: T('2026-12-01T09:00'), programs: many, rules, statePath });
  assert.equal(sent.length, 4);
  assert.ok(sent.every((t) => t.length <= 4096));
  assert.match(sent[3], /다음 확인 때/);
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const marked = Object.keys(state.matched).length;
  assert.ok(marked > 0 && marked < 400);
  // 다음 확인 때 남은 것만 다시 보낸다
  const again = [];
  await runAlerts('new', async (t) => { again.push(t); }, { now: T('2026-12-01T12:40'), programs: many, rules, statePath });
  assert.ok(again.length >= 1);
  assert.match(again[0], new RegExp(`새로 맞는 프로그램 ${400 - marked}개`));
});

test('출처 조건(src)', () => {
  assert.ok(matches(P({ src: 'gwanak', gu: '관악구' }), { src: ['gwanak'] }));
  assert.ok(!matches(P(), { src: ['gwanak'] }));
  assert.ok(matches(P({ src: undefined }), { src: ['yeyak'] }));
});

test('나눠 보내다 실패하면 성공한 통의 항목만 기록하고, 다음엔 나머지만 보낸다', async () => {
  const many = Array.from({ length: 200 }, (_, i) => P({ id: `B${i}`, t: `원어민 영어 놀이 ${'나'.repeat(60)} ${i}` }));
  const statePath = tmp();
  fs.writeFileSync(statePath, JSON.stringify({ matched: {}, eve: {}, soon: {}, seen: {} }));
  let calls = 0;
  await assert.rejects(runAlerts('new', async () => { if (++calls === 2) throw new Error('telegram down'); }, { now: T('2026-12-01T09:00'), programs: many, rules, statePath }));
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const marked = Object.keys(state.matched).length;
  assert.ok(marked > 0 && marked < 200); // 첫 통만 기록
  const again = [];
  await runAlerts('new', async (t) => { again.push(t); }, { now: T('2026-12-01T12:40'), programs: many, rules, statePath });
  assert.match(again[0], new RegExp(`새로 맞는 프로그램 ${200 - marked}개`));
});

test('새로 맞음은 목록에 처음 나온 것만: 이미 있던 것이 조건을 새로 맞춰도 보내지 않는다', async () => {
  const statePath = tmp(); const sent = [];
  const send = async (t) => { sent.push(t); };
  const old = P({ id: 'OLD', st: '예약마감' }); // 처음엔 마감이라 조건 밖
  await runAlerts('new', send, { now: T('2026-11-30T19:00'), programs: [old], rules, statePath }); // 켜짐 안내(처음)
  sent.length = 0;
  await runAlerts('new', send, { now: T('2026-12-01T03:00'), programs: [old, P({ id: 'NEW' })], rules, statePath });
  assert.equal(sent.length, 1); assert.match(sent[0], /새로 맞는 프로그램 1개/);
  sent.length = 0;
  // 마감이었던 OLD 가 다시 접수예정으로 — 이미 목록에 있었으니 알리지 않는다
  await runAlerts('new', send, { now: T('2026-12-01T12:00'), programs: [P({ id: 'OLD' }), P({ id: 'NEW' })], rules, statePath });
  assert.equal(sent.length, 0);
});

test('조건을 새로 켜도 이미 있던 프로그램은 한꺼번에 오지 않는다', async () => {
  const statePath = tmp(); const sent = [];
  const send = async (t) => { sent.push(t); };
  const programs = [P({ id: 'A' }), P({ id: 'B', gu: '관악구', lang: undefined })];
  await runAlerts('new', send, { now: T('2026-11-30T19:00'), programs, rules, statePath });
  sent.length = 0;
  const more = [...rules, { name: '관악 전부', gu: ['관악구'] }]; // 새 조건: B 가 맞지만 이미 있던 것
  await runAlerts('new', send, { now: T('2026-12-01T03:00'), programs, rules: more, statePath });
  assert.equal(sent.length, 0);
  await runAlerts('new', send, { now: T('2026-12-01T12:00'), programs: [...programs, P({ id: 'C', gu: '관악구', lang: undefined })], rules: more, statePath });
  assert.equal(sent.length, 1); assert.match(sent[0], /새로 맞는 프로그램 1개/);
});

test('seen 이 없던 옛 기록은 지금 목록을 본 것으로 채우고 시작(한꺼번에 재발송 방지)', async () => {
  const statePath = tmp(); const sent = [];
  fs.writeFileSync(statePath, JSON.stringify({ matched: {}, eve: {}, soon: {} }));
  await runAlerts('tick', async (t) => { sent.push(t); }, { now: T('2026-12-01T03:00'), programs: [P({ id: 'A' })], rules, statePath });
  await runAlerts('new', async (t) => { sent.push(t); }, { now: T('2026-12-01T12:00'), programs: [P({ id: 'A' }), P({ id: 'N' })], rules, statePath });
  assert.equal(sent.length, 1); assert.match(sent[0], /새로 맞는 프로그램 1개/);
});

test('못 보낸 새 프로그램은 seen 으로 기록하지 않아 다음에 다시 시도', async () => {
  const statePath = tmp();
  fs.writeFileSync(statePath, JSON.stringify({ matched: {}, eve: {}, soon: {}, seen: {} }));
  await assert.rejects(runAlerts('new', async () => { throw new Error('down'); }, { now: T('2026-12-01T09:00'), programs: [P({ id: 'X' })], rules, statePath }));
  const again = [];
  await runAlerts('new', async (t) => { again.push(t); }, { now: T('2026-12-01T12:00'), programs: [P({ id: 'X' })], rules, statePath });
  assert.equal(again.length, 1);
});
