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
