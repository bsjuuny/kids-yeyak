// 접수 시작 알림(본인 텔레그램용). 조건은 alerts.json, 보낸 기록은 data/alert-state.json.
// 보내기는 scheduler 쪽(run-kids-yeyak*.mjs)이 send 함수를 넘겨서 한다 — 이 파일은 네트워크를 쓰지 않는다.
//
// 세 가지 알림
//   new   : 수집할 때마다(하루 3번) 조건에 새로 맞는 접수예정·접수중 프로그램
//   eve   : 저녁(20시 이후 첫 확인 = 20:50)에 "내일 접수 시작" 모음 — 한 번씩만
//   soon  : 접수 시작 40분 안쪽(매시 50분 확인 → 정각 접수는 10분 전) — 한 번씩만
// 접수 시작 시각 실측(11-30, 851건): 정각 97%, 00시 189·15시 196·13시 129·11시 116, 월~금이 98%
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const PROGRAMS = path.join(root, 'site', 'data', 'programs.json');
const RULES = path.join(root, 'alerts.json');
const STATE = path.join(root, 'data', 'alert-state.json');
const SITE = 'https://bsjuuny2026.mycafe24.com/kids-yeyak/';
const MIN = 60000;

// ---- 시간(KST) ----
const parse = (s) => (s ? Date.parse(s.replace(' ', 'T') + (s.length <= 10 ? 'T00:00' : '') + ':00+09:00') : NaN);
const kstYmd = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const kstHour = (ms) => new Date(ms + 9 * 3600000).getUTCHours();
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
const hm = (s) => (s.length > 10 ? ` ${s.slice(11, 16)}` : '');
const WD = '일월화수목금토';
const wd = (s) => WD[new Date(s.slice(0, 10) + 'T12:00:00+09:00').getUTCDay()];

// 화면(app.js liveStatus)과 같은 보정: 자료 갱신 사이 접수 시작·마감
export function liveStatus(p, now) {
  if (p.st === '접수중' || p.st === '접수예정' || p.st === '안내중') {
    const from = parse(p.rcptFrom), to = parse(p.rcptTo);
    if (to < now) return p.st === '안내중' ? '안내중' : '접수종료';
    if (from > now) return p.st === '안내중' ? '안내중' : '접수예정';
    if (p.st === '접수예정' && from) return '접수중';
  }
  return p.st;
}

// ---- 조건 ----
// 규칙 하나 안의 조건은 모두 만족(AND), 한 조건 안의 값들은 하나라도(OR). 빈 조건은 무시.
//   q: ["숲", "서울식물원"]  제목·장소·요약에 들어 있는 낱말
//   src: ["gwanak"]  출처(yeyak 공공예약, kium 키즈카페 프로그램, gwanak 관악구육아종합지원센터, hub 거점형 키움센터)
//   gu: ["관악구"], kinds: ["숲·자연·생태"], age: 5(만 나이, 나이 모르는 것도 포함), free: true, lang: true
//   exclude: ["단체"]  제목에 있으면 뺌
//   cafe: true  키즈카페 놀이 회차 예약(매주 새로 열림)도 받기 — 기본은 빼서 같은 알림이 매주 오지 않게
export function matches(p, rule) {
  // 서울시 문화행사는 접수 시각이 없어 접수 알림 대상이 아니다
  if (p.src === 'culture') return false;
  if (p.sub === '서울형키즈카페' && p.src !== 'kium' && !rule.cafe) return false;
  const text = `${p.t} ${p.place} ${p.sum ?? ''}`.toLowerCase();
  if (rule.q?.length && !rule.q.some((w) => text.includes(String(w).toLowerCase()))) return false;
  if (rule.exclude?.length && rule.exclude.some((w) => p.t.includes(w))) return false;
  if (rule.src?.length && !rule.src.includes(p.src ?? 'yeyak')) return false;
  if (rule.gu?.length && !rule.gu.includes(p.gu)) return false;
  if (rule.kinds?.length && !rule.kinds.some((k) => (p.kinds ?? []).includes(k))) return false;
  if (rule.age != null && p.aMin != null && !(p.aMin < rule.age + 1 && p.aMax >= rule.age)) return false;
  if (rule.free && !p.free) return false;
  if (rule.lang && !p.lang) return false;
  return true;
}
// 조건이 하나도 없는 규칙은 모든 프로그램에 맞아 버린다 — 알림에서는 쓰지 않는다(cafe 는 범위를 넓힐 뿐이라 조건이 아님)
export const hasCondition = (r) => ['q', 'exclude', 'src', 'gu', 'kinds'].some((k) => r[k]?.length) || r.age != null || !!r.free || !!r.lang;
export const ruleNames = (p, rules) => rules.filter((r) => matches(p, r)).map((r) => r.name || '조건');

// ---- 메시지 ----
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function line(p, st) {
  const when = st === '접수예정'
    ? `접수 ${md(p.rcptFrom)}(${wd(p.rcptFrom)})${hm(p.rcptFrom)} 시작`
    : `접수중 ~${md(p.rcptTo)}${hm(p.rcptTo)}`;
  const use = p.useFrom ? ` · 이용 ${p.useFrom === p.useTo ? md(p.useFrom) : `${md(p.useFrom)}~${md(p.useTo)}`}` : '';
  const cap = p.capacity ? ` · 신청 ${p.applied}/${p.capacity}` : '';
  const url = /^https?:\/\//.test(p.url) ? p.url : SITE;
  return `• <a href="${esc(url)}">${esc(p.t)}</a>\n  ${esc(p.gu)} ${esc(p.place)}\n  ${when}${use}${cap}`;
}
// 텔레그램 한 통 4096자 — 3500자씩 나눠 최대 4통. 그래도 남으면 개수만 적고, 남은 것은 "보냄"으로 기록하지 않아 다음 확인 때 다시 보낸다.
// (12-01 Codex 리뷰: 예전엔 잘린 항목까지 보낸 것으로 기록돼 다시 알리지 않았음)
export function pack(head, items, maxMsgs = 4) {
  const texts = [], ends = [];
  let i = 0;
  while (i < items.length && texts.length < maxMsgs) {
    let out = texts.length ? `${head} (이어서)` : head;
    const start = i;
    while (i < items.length && out.length + items[i].length + 2 <= 3500) out += `\n\n${items[i++]}`;
    if (i === start) out += `\n\n${items[i++].slice(0, 3000)}`; // 한 항목이 너무 길면 잘라서라도 보냄
    texts.push(out);
    ends.push(i);
  }
  if (!texts.length) { texts.push(head); ends.push(0); }
  if (i < items.length) texts[texts.length - 1] += `\n\n…외 ${items.length - i}개는 다음 확인 때 → ${SITE}`;
  return { texts, ends, n: i }; // ends[k] = k번째 통까지 담긴 항목 수
}

// ---- 실행 ----
function load(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }

/**
 * @param {'new'|'tick'} mode  new = 수집 직후(새로 맞는 것), tick = 20·50분 확인(곧 시작·내일 시작)
 * @param {(text:string)=>Promise<void>} send
 * @returns {Promise<{sent:number, notes:string[]}>}
 */
export async function runAlerts(mode, send, { now = Date.now(), programs, rules, statePath = STATE } = {}) {
  programs ??= load(PROGRAMS, { programs: [] }).programs;
  rules ??= load(RULES, { rules: [] }).rules ?? [];
  // off:true(텔레그램 설정 화면에서 끈 조건)와 조건이 빈 규칙은 건너뛴다
  rules = rules.filter((r) => !r.off && hasCondition(r));
  const notes = [];
  if (!rules.length) notes.push('켜진 조건이 없음(alerts.json rules)');
  const first = !fs.existsSync(statePath);
  const state = load(statePath, { matched: {}, eve: {}, soon: {} });
  for (const k of ['matched', 'eve', 'soon']) state[k] ??= {};
  // seen: 목록에 한 번이라도 나온 프로그램. "새로 맞음" 알림은 여기 없는(=목록에 처음 나온) 것만 보낸다 —
  // 같은 프로그램이 상태만 바뀌었거나 조건을 새로 켠 경우에 이미 있던 것이 한꺼번에 오지 않게(12-07 사용자 요청).
  // 기록 파일에 seen 이 없던 옛 상태면 지금 목록 전체를 본 것으로 먼저 채운다(처음 한 번만).
  const migrate = !state.seen && !first;
  state.seen ??= {};
  const stamp = new Date(now + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  if (migrate) for (const p of programs) state.seen[p.id] ??= stamp;

  const live = programs.map((p) => ({ p, st: liveStatus(p, now), rules: ruleNames(p, rules) })).filter((x) => x.rules.length);
  let sent = 0, failed = null;
  // 한 통씩 보내고, 실패하면 그 앞 통까지 담긴 항목 수만 돌려준다(성공한 것만 "보냄"으로 기록, 12-01 Codex 리뷰)
  const out = async ({ texts, ends }) => {
    let n = 0;
    for (let k = 0; k < texts.length; k++) {
      try { await send(texts[k]); } catch (e) { failed ??= e; break; }
      sent++;
      n = ends[k];
    }
    return n;
  };

  if (mode === 'new') {
    const fresh = live.filter((x) => (x.st === '접수예정' || x.st === '접수중') && !state.matched[x.p.id] && (first || !state.seen[x.p.id]));
    let unsent = new Set();
    if (fresh.length) {
      // 접수 시작이 가까운 것부터
      fresh.sort((a, b) => parse(a.p.rcptFrom) - parse(b.p.rcptFrom));
      const head = first
        ? `🔔 <b>아이랑 서울 공공예약 알림을 켰어요</b>\n지금 조건에 맞는 접수예정·접수중 ${fresh.length}개`
        : `🆕 <b>조건에 새로 맞는 프로그램 ${fresh.length}개</b>`;
      const byRule = new Map();
      for (const x of fresh) { const k = x.rules.join(', '); (byRule.get(k) ?? byRule.set(k, []).get(k)).push(x); }
      const items = [], order = [];
      for (const [k, xs] of byRule) xs.forEach((x, i) => { items.push((i === 0 ? `<b>[${esc(k)}]</b>\n` : '') + line(x.p, x.st)); order.push(x.p.id); });
      const n = await out(pack(head, items));
      unsent = new Set(order.slice(n));
      for (const x of live) if ((x.st === '접수예정' || x.st === '접수중') && !unsent.has(x.p.id)) state.matched[x.p.id] ??= stamp;
    } else {
      for (const x of live) if (x.st === '접수예정' || x.st === '접수중') state.matched[x.p.id] ??= stamp;
    }
    // 못 보낸 것은 seen 으로 기록하지 않아 다음 확인 때 다시 시도한다
    for (const p of programs) if (!unsent.has(p.id)) state.seen[p.id] ??= stamp;
    notes.push(`새로 맞음 ${fresh.length}개`);
  }

  if (mode === 'tick') {
    // 곧 시작: 지금~40분 뒤(앞선 확인이 몇 분 늦었을 수 있어 5분 전까지 봄)
    const soon = live.filter((x) => {
      const f = parse(x.p.rcptFrom);
      return f > now - 5 * MIN && f <= now + 40 * MIN && !state.soon[x.p.id] && x.p.st !== '예약마감';
    }).sort((a, b) => parse(a.p.rcptFrom) - parse(b.p.rcptFrom));
    if (soon.length) {
      const mins = Math.max(0, Math.round((parse(soon[0].p.rcptFrom) - now) / MIN));
      const n = await out(pack(`⏰ <b>${mins ? `${mins}분 뒤` : '지금'} 접수 시작</b> ${soon.length}개`, soon.map((x) => line(x.p, '접수예정'))));
      for (const x of soon.slice(0, n)) state.soon[x.p.id] = stamp;
    }
    // 내일 시작: 저녁 8시 이후 첫 확인에 한 번
    const tomorrow = kstYmd(now + 86400000);
    if (kstHour(now) >= 20) {
      const eve = live.filter((x) => x.p.rcptFrom?.slice(0, 10) === tomorrow && !state.eve[x.p.id] && x.st === '접수예정')
        .sort((a, b) => parse(a.p.rcptFrom) - parse(b.p.rcptFrom));
      if (eve.length) {
        const n = await out(pack(`📅 <b>내일 접수 시작 ${eve.length}개</b> (시작 10분쯤 전에 한 번 더 알려 드려요)`, eve.map((x) => line(x.p, '접수예정'))));
        for (const x of eve.slice(0, n)) state.eve[x.p.id] = stamp;
      }
    }
    notes.push(`곧 시작 ${soon.length}개`);
  }

  // 자료에서 사라진 것은 기록에서도 지운다(파일이 계속 커지지 않게)
  const ids = new Set(programs.map((p) => p.id));
  for (const k of ['matched', 'eve', 'soon']) for (const id of Object.keys(state[k])) if (!ids.has(id)) delete state[k][id];
  // seen 은 목록에서 잠깐 빠졌다 돌아오는 경우(수집 일시 누락)를 위해 45일 동안 남긴다
  const cutoff = new Date(now - 45 * 86400000 + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  for (const [id, at] of Object.entries(state.seen)) if (!ids.has(id) && at < cutoff) delete state.seen[id];
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state));
  if (failed) throw failed; // 기록은 저장한 뒤 실패를 알린다
  return { sent, notes };
}
