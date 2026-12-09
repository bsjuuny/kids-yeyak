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

/* 나이 저장뿐 아니라 매 콜백의 실제 editMessageText 요청을 확인한다.
 * 이전 화면의 edit 기록이 남아 있어도 통과하지 않도록 호출 구간을 잘라 검사한다. */
async function pressAndEdit(s, data) {
  const start = s.calls.length;
  await s.press(data);
  const calls = s.calls.slice(start);
  const edits = calls.filter((c) => c.method === 'editMessageText');
  assert.equal(edits.length, 1, data + ': 화면 갱신 1회');
  assert.equal(edits[0].payload.chat_id, CHAT);
  assert.equal(edits[0].payload.message_id, 50);
  assert.equal(edits[0].payload.parse_mode, 'HTML');
  const answers = calls.filter((c) => c.method === 'answerCallbackQuery');
  assert.equal(answers.length, 1, data + ': 콜백 응답 1회');
  assert.doesNotMatch(answers[0].payload.text ?? '', /처리하지 못했어요/);
  return edits[0].payload;
}

function assertAgePicker(view, age) {
  assert.match(view.text, /나이 고르기/);
  const buttons = view.reply_markup.inline_keyboard.flat();
  const choices = buttons.filter((b) => b.callback_data.startsWith('a:ab12:'));
  assert.equal(choices.length, 10);
  for (let a = 0; a <= 8; a++) {
    assert.equal(choices.find((b) => b.callback_data === 'a:ab12:' + a).text,
      (age === a ? '✅ ' : '') + '만 ' + a + '세');
  }
  assert.equal(choices.find((b) => b.callback_data === 'a:ab12:x').text,
    (age == null ? '✅ ' : '') + '나이 상관없음');
  assert.ok(buttons.some((b) => b.callback_data === 'o:ab12'));
}

test('나이 선택·변경·0세·완료·재진입·해제: 저장과 화면을 매번 갱신', async () => {
  const s = setup([{ id: 'ab12', name: 'r', gu: ['동작구'] }]);
  const programsPath = path.join(path.dirname(s.rulesPath), 'programs.json');
  const base = { gu: '동작구', st: '접수예정', rcptFrom: '2026-12-10 10:00', rcptTo: '2026-12-15 18:00' };
  fs.writeFileSync(programsPath, JSON.stringify({ programs: [
    { ...base, id: 'A', t: '만 5세', aMin: 5, aMax: 5 },
    { ...base, id: 'B', t: '만 0세', aMin: 0, aMax: 0 },
    { ...base, id: 'C', t: '나이 미상' },
    { ...base, id: 'D', t: '만 7세', aMin: 7, aMax: 7 },
    { ...base, id: 'E', t: '만 7세 추가', aMin: 7, aMax: 7 },
  ] }));
  let v = await pressAndEdit(s, 'p:ab12:age');
  assertAgePicker(v, undefined);
  assert.match(v.text, /지금 5건 해당/);
  v = await pressAndEdit(s, 'a:ab12:5');
  assert.equal(s.rules()[0].age, 5);
  assertAgePicker(v, 5);
  assert.match(v.text, /지금 2건 해당/);
  v = await pressAndEdit(s, 'a:ab12:7');
  assert.equal(s.rules()[0].age, 7);
  assertAgePicker(v, 7);
  assert.match(v.text, /지금 3건 해당/);
  v = await pressAndEdit(s, 'a:ab12:0');
  assert.equal(s.rules()[0].age, 0);
  assertAgePicker(v, 0);
  assert.match(v.text, /지금 2건 해당/);
  v = await pressAndEdit(s, 'o:ab12');
  assert.match(v.text, /나이: 만 0세/);
  assert.match(v.text, /2건/);
  assert.equal(v.reply_markup.inline_keyboard.flat().find((b) => b.callback_data === 'p:ab12:age').text, '✅ 나이');
  await pressAndEdit(s, 'm');
  await pressAndEdit(s, 'o:ab12');
  assertAgePicker(await pressAndEdit(s, 'p:ab12:age'), 0);
  v = await pressAndEdit(s, 'a:ab12:x');
  assert.equal(s.rules()[0].age, undefined);
  assert.deepEqual(s.rules()[0].gu, ['동작구']);
  assert.equal(s.rules()[0].off, undefined);
  assertAgePicker(v, undefined);
  assert.match(v.text, /지금 5건 해당/);
  v = await pressAndEdit(s, 'o:ab12');
  assert.doesNotMatch(v.text, /나이: 만/);
  assert.equal(v.reply_markup.inline_keyboard.flat().find((b) => b.callback_data === 'p:ab12:age').text, '나이');
  assertAgePicker(await pressAndEdit(s, 'p:ab12:age'), undefined);
});

test('이미 저장된 숫자 나이(0 포함)로 처음 진입 가능', async () => {
  for (const age of [0, 5, 8]) {
    const s = setup([{ id: 'ab12', name: 'r', age }]);
    assertAgePicker(await pressAndEdit(s, 'p:ab12:age'), age);
    assert.equal(s.rules()[0].age, age);
  }
});

test('나이가 유일한 조건이면 해제 시 자동으로 꺼지고 켜기 거절', async () => {
  const s = setup([{ id: 'ab12', name: 'r', age: 5 }]);
  assertAgePicker(await pressAndEdit(s, 'p:ab12:age'), 5);
  assertAgePicker(await pressAndEdit(s, 'a:ab12:x'), undefined);
  assert.equal(s.rules()[0].age, undefined);
  assert.equal(s.rules()[0].off, true);
  assert.match((await pressAndEdit(s, 'o:ab12')).text, /꺼짐/);
  const start = s.calls.length;
  await s.press('on:ab12');
  assert.equal(s.rules()[0].off, true);
  assert.equal(s.calls.slice(start).filter((c) => c.method === 'editMessageText').length, 0);
  assert.match(s.calls.at(-1).payload.text, /하나 이상/);
});

test('나이 편집 후 구·활동 종류·출처 다중 선택 화면 유지', async () => {
  const s = setup([{ id: 'ab12', name: 'r', age: 5 }]);
  for (const field of ['gu', 'kinds', 'src']) {
    await pressAndEdit(s, 'p:ab12:' + field);
    let v = await pressAndEdit(s, 'v:ab12:' + field + ':0');
    assert.equal(s.rules()[0][field].length, 1);
    assert.match(v.reply_markup.inline_keyboard.flat().find((b) => b.callback_data === 'v:ab12:' + field + ':0').text, /^✅ /);
    v = await pressAndEdit(s, 'v:ab12:' + field + ':1');
    assert.equal(s.rules()[0][field].length, 2);
    assert.equal(v.reply_markup.inline_keyboard.flat().filter((b) => b.text.startsWith('✅ ')).length, 2);
    await pressAndEdit(s, 'c:ab12:' + field);
    assert.equal(s.rules()[0][field], undefined);
    assert.equal(s.rules()[0].age, 5);
    assert.equal(s.rules()[0].off, undefined);
  }
});

test('seen 정책 안내: 목록·상세·켜기 화면에서 기존 프로그램 재발송 약속 없음', async () => {
  const s = setup([{ id: 'ab12', name: 'r', age: 5, off: true }]);
  const list = await pressAndEdit(s, 'm');
  assert.match(list.text, /목록에 처음 등장한 프로그램/);
  assert.match(list.text, /이미 본 프로그램/);
  assert.match(list.text, /신규 알림 수는 아니에요/);
  const view = await pressAndEdit(s, 'on:ab12');
  assert.equal(s.rules()[0].off, undefined);
  assert.match(view.text, /목록에 처음 등장하는 프로그램/);
  assert.match(view.text, /이미 본 프로그램은 다시 보내지 않아요/);
  assert.match(view.text, /접수 시작 전 알림은 별도로/);
  assert.match(view.text, /신규 알림 수는 아니에요/);
  assert.doesNotMatch(view.text, /지금 맞는 프로그램이 새로 알림/);
});
