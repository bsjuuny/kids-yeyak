// 알림 조건(alerts.json)을 텔레그램 버튼으로 고치기 위한 순수 로직. 네트워크·텔레그램 호출 없음.
// 화면(문구·버튼)과 조건 편집 함수만 있고, 받은 버튼을 처리하는 쪽은 alert-bot.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { KIND_NAMES } from './kinds.mjs';
import { matches, liveStatus, hasCondition } from './alert.mjs';

export const GU = ['강남구', '강동구', '강북구', '강서구', '관악구', '광진구', '구로구', '금천구', '노원구', '도봉구', '동대문구', '동작구', '마포구',
  '서대문구', '서초구', '성동구', '성북구', '송파구', '양천구', '영등포구', '용산구', '은평구', '종로구', '중구', '중랑구'];
export const SRC = [
  { k: 'yeyak', n: '서울시 공공서비스예약' },
  { k: 'kium', n: '키움 키즈카페 프로그램' },
  { k: 'gwanak', n: '관악구 육아종합지원센터' },
  { k: 'hub', n: '거점형 키움센터' },
];
export const AGES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const KINDS = KIND_NAMES;
const FLAGS = { free: '무료만', lang: '원어민·외국어만', cafe: '키즈카페 놀이 회차 예약도' };
const LISTS = { gu: GU, kinds: KINDS, src: SRC.map((s) => s.k) };
const FIELD_LABEL = { gu: '구', kinds: '활동 종류', src: '출처', age: '나이', q: '낱말(포함)', exclude: '제외 낱말' };

// ---- 파일 ----
export function loadRulesDoc(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { doc = {}; }
  doc.rules = Array.isArray(doc.rules) ? doc.rules : [];
  const used = new Set();
  for (const r of doc.rules) {
    if (!r.id || used.has(r.id)) r.id = newId(used);
    used.add(r.id);
  }
  return doc;
}
function newId(used) {
  let id;
  do { id = crypto.randomBytes(3).toString('hex'); } while (used.has(id));
  return id;
}
// 저장 전 직전 파일을 alerts.json.bak 에 남기고, 임시 파일에 쓴 뒤 바꿔치기(읽는 쪽이 반쯤 쓴 파일을 보지 않게)
export function saveRulesDoc(file, doc) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
  const tmp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n');
  fs.renameSync(tmp, file);
}
export function loadPrograms(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).programs ?? []; } catch { return []; }
}

// ---- 조건 고치기(규칙 객체를 직접 바꾼다) ----
export function newRule(rules) {
  const used = new Set(rules.map((r) => r.id));
  let n = rules.length + 1;
  while (rules.some((r) => r.name === `새 조건 ${n}`)) n++;
  // 조건이 하나도 없는 규칙은 모든 프로그램에 맞아 버리므로, 조건을 고를 때까지 꺼 둔 채로 만든다
  const r = { id: newId(used), name: `새 조건 ${n}`, off: true };
  rules.push(r);
  return r;
}
export function toggleValue(rule, field, index) {
  const v = LISTS[field]?.[index];
  if (v == null) return false;
  const cur = new Set(rule[field] ?? []);
  cur.has(v) ? cur.delete(v) : cur.add(v);
  setList(rule, field, [...cur]);
  return true;
}
export function setList(rule, field, values) {
  const order = LISTS[field];
  const vals = [...new Set(values)];
  if (order) vals.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  if (vals.length) rule[field] = vals; else delete rule[field];
  settle(rule);
}
export function setAge(rule, age) {
  if (age == null) delete rule.age; else rule.age = age;
  settle(rule);
}
export function toggleFlag(rule, flag) {
  if (!(flag in FLAGS)) return false;
  if (rule[flag]) delete rule[flag]; else rule[flag] = true;
  settle(rule);
  return true;
}
// "쉼표·줄바꿈으로 나눈 낱말" → 배열. "-"·"없음"은 비움
export function parseWords(text) {
  const t = String(text ?? '').trim();
  if (!t || t === '-' || t === '없음') return [];
  return [...new Set(t.split(/[,\n、，]+/).map((s) => s.trim()).filter(Boolean))].slice(0, 20);
}
// 조건이 하나도 안 남은 규칙은 켜 둘 수 없다(모든 프로그램에 맞아 알림이 쏟아짐)
function settle(rule) {
  if (!hasCondition(rule)) rule.off = true;
}
export function setEnabled(rule, on) {
  if (!on) { rule.off = true; return true; }
  if (!hasCondition(rule)) return false;
  delete rule.off;
  return true;
}

// ---- 화면 ----
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const btn = (text, data) => ({ text, callback_data: data });
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

export function countMatches(rule, programs, now) {
  if (!hasCondition(rule)) return 0;
  return programs.filter((p) => matches(p, rule) && ['접수예정', '접수중'].includes(liveStatus(p, now))).length;
}

export function describeRule(rule) {
  const lines = [];
  if (rule.gu?.length) lines.push(`구: ${rule.gu.join(', ')}`);
  if (rule.kinds?.length) lines.push(`활동 종류: ${rule.kinds.join(', ')}`);
  if (rule.src?.length) lines.push(`출처: ${rule.src.map((k) => SRC.find((s) => s.k === k)?.n ?? k).join(', ')}`);
  if (rule.age != null) lines.push(`나이: 만 ${rule.age}세 (나이 모르는 것도 포함)`);
  if (rule.q?.length) lines.push(`낱말: ${rule.q.join(', ')} (제목·장소·요약에 하나라도)`);
  if (rule.exclude?.length) lines.push(`제외: ${rule.exclude.join(', ')} (제목에 있으면 뺌)`);
  for (const [k, label] of Object.entries(FLAGS)) if (rule[k]) lines.push(label);
  return lines;
}

export function mainView(rules, programs, now) {
  const head = '🔔 <b>접수 알림 조건</b>\n각 조건 안의 항목은 <b>모두</b> 맞아야 하고, 조건이 여러 개면 <b>하나라도</b> 맞으면 알림 대상이에요.\n신규 알림은 첫 실행을 제외하면 목록에 처음 등장한 프로그램 중 켜진 조건에 맞는 것만 보내요. 이미 본 프로그램은 조건이나 접수 상태가 바뀌어도 신규 알림으로 다시 보내지 않아요.';
  const rows = rules.map((r, i) => [btn(`${r.off ? '🔕' : '🔔'} ${i + 1}. ${r.name || '조건'} · 지금 ${countMatches(r, programs, now)}건`, `o:${r.id}`)]);
  rows.push([btn('➕ 새 조건', 'new')]);
  const body = rules.length ? '' : '\n\n아직 조건이 없어요. 새 조건을 만들어 주세요.';
  return { text: head + body + '\n\n조건을 누르면 고칠 수 있어요. 숫자는 지금 접수예정·접수중 중 맞는 개수이며, 신규 알림 수는 아니에요.', reply_markup: { inline_keyboard: rows } };
}

export function ruleView(rule, programs, now, note = '') {
  const lines = describeRule(rule);
  const n = countMatches(rule, programs, now);
  const state = rule.off ? '🔕 꺼짐' : '🔔 켜짐';
  let text = `<b>${esc(rule.name || '조건')}</b>  ${state}\n`;
  text += lines.length ? lines.map((l) => `• ${esc(l)}`).join('\n') : '• (아직 고른 조건이 없어요)';
  text += `\n\n지금 접수예정·접수중 중 <b>${n}건</b>이 맞아요. (신규 알림 수는 아니에요.)`;
  if (rule.off && lines.length) text += '\n꺼져 있어서 알림은 가지 않아요. 아래에서 켜 주세요.';
  if (rule.off && !lines.length) text += '\n조건을 하나 이상 고르면 켤 수 있어요.';
  if (note) text += `\n\n${esc(note)}`;
  const id = rule.id;
  const mark = (on) => (on ? '✅ ' : '');
  const kb = [
    [btn(`${mark(rule.gu?.length)}구`, `p:${id}:gu`), btn(`${mark(rule.kinds?.length)}활동 종류`, `p:${id}:kinds`), btn(`${mark(rule.src?.length)}출처`, `p:${id}:src`)],
    [btn(`${mark(rule.age != null)}나이`, `p:${id}:age`), btn(`${mark(rule.q?.length)}낱말`, `w:${id}:q`), btn(`${mark(rule.exclude?.length)}제외 낱말`, `w:${id}:exclude`)],
    [btn(`${mark(rule.free)}무료만`, `t:${id}:free`), btn(`${mark(rule.lang)}원어민·외국어`, `t:${id}:lang`)],
    [btn(`${mark(rule.cafe)}키즈카페 놀이 회차 예약도`, `t:${id}:cafe`)],
    [btn(rule.off ? '🔔 켜기' : '🔕 끄기', `on:${id}`), btn('✏️ 이름', `w:${id}:name`), btn('🗑 삭제', `x:${id}`)],
    [btn('« 목록', 'm')],
  ];
  return { text, reply_markup: { inline_keyboard: kb } };
}

export function pickView(rule, field, programs, now) {
  const id = rule.id;
  // age 는 숫자 하나, 구·활동 종류·출처는 배열이다.
  const cur = new Set(field === 'age' ? [] : (rule[field] ?? []));
  let rows;
  if (field === 'gu') rows = chunk(GU.map((g, i) => btn(`${cur.has(g) ? '✅ ' : ''}${g}`, `v:${id}:gu:${i}`)), 3);
  else if (field === 'kinds') rows = chunk(KINDS.map((k, i) => btn(`${cur.has(k) ? '✅ ' : ''}${k}`, `v:${id}:kinds:${i}`)), 2);
  else if (field === 'src') rows = SRC.map((s, i) => [btn(`${cur.has(s.k) ? '✅ ' : ''}${s.n}`, `v:${id}:src:${i}`)]);
  else rows = chunk(AGES.map((a) => btn(`${rule.age === a ? '✅ ' : ''}만 ${a}세`, `a:${id}:${a}`)), 3);
  if (field === 'age') rows.push([btn(`${rule.age == null ? '✅ ' : ''}나이 상관없음`, `a:${id}:x`)]);
  else rows.push([btn('모두 지우기', `c:${id}:${field}`)]);
  rows.push([btn('« 완료', `o:${id}`)]);
  const hint = field === 'age' ? '아이 만 나이를 고르세요. 나이가 적혀 있지 않은 프로그램도 조건에 포함돼요.'
    : '해당하는 것을 눌러 켜고 끄세요. 여러 개를 고르면 <b>하나라도</b> 맞으면 돼요.';
  const n = countMatches(rule, programs, now);
  return { text: `<b>${esc(rule.name || '조건')}</b> · ${FIELD_LABEL[field]} 고르기\n${hint}\n\n지금 ${n}건 해당 (신규 알림 수 아님)`, reply_markup: { inline_keyboard: rows } };
}

export function askDeleteView(rule) {
  return {
    text: `<b>${esc(rule.name || '조건')}</b> 조건을 지울까요?`,
    reply_markup: { inline_keyboard: [[btn('🗑 지우기', `xx:${rule.id}`), btn('취소', `o:${rule.id}`)]] },
  };
}

export const wordPrompt = {
  q: '알림 받을 <b>낱말</b>을 보내 주세요. 제목·장소·요약에 하나라도 있으면 맞아요.\n쉼표로 여러 개: 서울식물원, 숲\n지우려면 - 를 보내세요.',
  exclude: '<b>제외할 낱말</b>을 보내 주세요. 제목에 있으면 알리지 않아요.\n쉼표로 여러 개: 단체, 교사\n지우려면 - 를 보내세요.',
  name: '이 조건의 <b>이름</b>을 보내 주세요. (30자까지)',
};
