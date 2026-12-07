import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBot } from '../alert-bot.mjs';
import { runAlerts } from '../alert.mjs';
import { parseWords, GU, loadRulesDoc } from '../alert-rules.mjs';

const T = (s) => Date.parse(s + ':00+09:00');
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ky-bot-'));
const CHAT = '111';

function setup(initial) {
  const d = dir();
  const rulesPath = path.join(d, 'alerts.json');
  const programsPath = path.join(d, 'programs.json');
  fs.writeFileSync(rulesPath, JSON.stringify({ _설명: "x", rules: initial }));
  fs.writeFileSync(programsPath, JSON.stringify({ programs: [
    { id: 'A', t: '원어민 영어', place: '사당', gu: '동작구', st: '접수예정', lang: true, rcptFrom: '2026-12-10 10:00', rcptTo: '2026-12-15 18:00', kinds: ['외국어'] },
    { id: 'B', t: '숲 체험', place: '서울식물원', gu: '강서구', st: '접수예정', rcptFrom: '2026-12-10 10:00', rcptTo: '2026-12-15 18:00', kinds: ['숲·자연·생태'] },
  ] }));
  const calls = [];
  let mid = 100;
  const api = async (method, payload) => { calls.push({ method, payload }); return method === 'sendMessage' ? { message_id: ++mid } : true; };
  const bot = createBot({ api, chatId: CHAT, rulesPath, programsPath, now: () => T('2026-12-07T12:00') });
  const rules = () => JSON.parse(fs.readFileSync(rulesPath, 'utf8')).rules;
  const press = (data, messageId = 50) => bot.handleUpdate({ update_id: 1, callback_query: { id: 'q', data, message: { chat: { id: Number(CHAT) }, message_id: messageId } } });
  return { bot, calls, rules, press, rulesPath };
}
const lastEdit = (calls) => [...calls].reverse().find((c) => c.method === 'editMessageText')?.payload;

test('/rules 는 목록을 보내고 규칙에 id 를 붙여 저장한다', async () => {
  const s = setup([{ name: '동작 원어민', gu: ['동작구'], lang: true }]);
  await s.bot.handleUpdate({ message: { chat: { id: 111 }, text: '/rules', message_id: 1 } });
  const sent = s.calls.find((c) => c.method === 'sendMessage').payload;
  assert.match(sent.text, /접수 알림 조건/);
  assert.match(sent.reply_markup.inline_keyboard[0][0].text, /동작 원어민 · 지금 1건/);
  assert.ok(s.rules()[0].id);
  assert.ok(fs.existsSync(s.rulesPath + '.bak'));
});

test('다른 채팅방의 메시지·버튼은 무시하고 파일을 바꾸지 않는다', async () => {
  const s = setup([{ name: 'r', gu: ['동작구'] }]);
  const before = fs.readFileSync(s.rulesPath, 'utf8');
  await s.bot.handleUpdate({ message: { chat: { id: 999 }, text: '/rules', message_id: 1 } });
  await s.bot.handleUpdate({ callback_query: { id: 'q', data: 'new', message: { chat: { id: 999 }, message_id: 5 } } });
  assert.equal(s.calls.filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText').length, 0);
  assert.equal(fs.readFileSync(s.rulesPath, 'utf8'), before);
});

test('새 조건은 꺼진 채로 만들고, 조건 없이는 켜지지 않는다', async () => {
  const s = setup([]);
  await s.press('new');
  const r = s.rules()[0];
  assert.equal(r.off, true);
  await s.press(`on:${r.id}`);
  assert.equal(s.rules()[0].off, true); // 조건이 없어 켜기 거절
  assert.match(s.calls.filter((c) => c.method === 'answerCallbackQuery').at(-1).payload.text, /하나 이상/);
  await s.press(`v:${r.id}:gu:${GU.indexOf('관악구')}`);
  await s.press(`on:${r.id}`);
  const after = s.rules()[0];
  assert.deepEqual(after.gu, ['관악구']);
  assert.equal(after.off, undefined);
});

test('구를 고르면 목록 순서대로 저장되고, 모두 지우면 꺼진다', async () => {
  const s = setup([{ id: 'ab12', name: 'r', gu: ['동작구'] }]);
  await s.press(`v:ab12:gu:${GU.indexOf('관악구')}`);
  assert.deepEqual(s.rules()[0].gu, ['관악구', '동작구']);
  assert.match(JSON.stringify(lastEdit(s.calls).reply_markup), /✅ 관악구/);
  await s.press('c:ab12:gu');
  assert.equal(s.rules()[0].gu, undefined);
  assert.equal(s.rules()[0].off, true);
});

test('나이·무료·원어민 토글', async () => {
  const s = setup([{ id: 'ab12', name: 'r', gu: ['동작구'] }]);
  await s.press('a:ab12:5');
  assert.equal(s.rules()[0].age, 5);
  await s.press('a:ab12:x');
  assert.equal(s.rules()[0].age, undefined);
  await s.press('t:ab12:free');
  assert.equal(s.rules()[0].free, true);
  await s.press('t:ab12:free');
  assert.equal(s.rules()[0].free, undefined);
  await s.press('t:ab12:bogus');
  assert.equal(s.rules()[0].bogus, undefined);
});

test('낱말·이름은 안내 메시지에 답장해서 받는다', async () => {
  const s = setup([{ id: 'ab12', name: 'r', gu: ['동작구'] }]);
  await s.press('w:ab12:q', 50);
  const promptId = 101; // setup 의 sendMessage 첫 응답
  await s.bot.handleUpdate({ message: { chat: { id: 111 }, text: '서울식물원, 숲', message_id: 7, reply_to_message: { message_id: promptId } } });
  assert.deepEqual(s.rules()[0].q, ['서울식물원', '숲']);
  assert.equal(lastEdit(s.calls).message_id, 50); // 원래 화면이 갱신됨
  await s.press('w:ab12:name', 50);
  await s.bot.handleUpdate({ message: { chat: { id: 111 }, text: '새 이름', message_id: 8, reply_to_message: { message_id: 102 } } });
  assert.equal(s.rules()[0].name, '새 이름');
  // 답장이 아닌 일반 메시지는 낱말로 받지 않는다
  await s.bot.handleUpdate({ message: { chat: { id: 111 }, text: '엉뚱', message_id: 9 } });
  assert.deepEqual(s.rules()[0].q, ['서울식물원', '숲']);
});

test('삭제는 한 번 더 확인하고, 없는 조건 버튼은 목록으로 돌아간다', async () => {
  const s = setup([{ id: 'ab12', name: 'r', gu: ['동작구'] }, { id: 'cd34', name: 's', gu: ['강서구'] }]);
  await s.press('x:ab12');
  assert.equal(s.rules().length, 2);
  await s.press('xx:ab12');
  assert.deepEqual(s.rules().map((r) => r.id), ['cd34']);
  await s.press('o:ab12');
  assert.match(lastEdit(s.calls).text, /접수 알림 조건/);
});

test('낱말 파싱', () => {
  assert.deepEqual(parseWords('a, b,,c\nd'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(parseWords('-'), []);
  assert.deepEqual(parseWords('없음'), []);
});

test('알림 쪽: 꺼진 조건·조건 없는 조건은 알림을 보내지 않는다', async () => {
  const programs = [{ id: 'A', t: '아무거나', place: 'x', gu: '동작구', st: '접수예정', rcptFrom: '2026-12-10 10:00', rcptTo: '2026-12-15 18:00' }];
  const sent = [];
  const send = async (t) => { sent.push(t); };
  const statePath = path.join(dir(), 'state.json');
  const r = await runAlerts('new', send, {
    now: T('2026-12-07T12:00'), programs, statePath,
    rules: [{ name: '꺼짐', gu: ['동작구'], off: true }, { name: '빈 조건' }, { name: '카페만', cafe: true }],
  });
  assert.equal(r.sent, 0);
  assert.equal(sent.length, 0);
});

test('loadRulesDoc: 깨진 파일은 빈 목록', () => {
  const f = path.join(dir(), 'a.json');
  fs.writeFileSync(f, '{깨짐');
  assert.deepEqual(loadRulesDoc(f).rules, []);
});
