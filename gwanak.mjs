// 관악구육아종합지원센터 "교육행사 신청" 수집(12-01 추가).
// 부모-자녀 프로그램·가족 공연·장난감도서관 체험 등이 여기서만 열린다(서울 공공예약·키움포털엔 없음).
// 공개 API가 없어 로그인 없이 보이는 공개 목록·상세 페이지를 읽는다.
//   목록: 한 쪽 12건, 등록 최신순. 행사가 모두 지난 쪽이 나오면 멈춘다(보통 2~4쪽).
//   상세: 접수 시작·마감 시각(분 단위), 정원·신청 인원, 참가비, 장소. 한 번 받은 상세는 data/gwanak-detail.json 에 두고
//         접수예정·접수중인 것만 12시간 지나면 다시 받는다(신청 인원 갱신). 요청 사이 0.8초 쉼.
// 사이트 구조가 바뀌면 0건이 되고, collect.mjs 는 지난번 것을 그대로 쓴다.
import fs from 'node:fs';

export const BASE = 'https://www.gwanak.go.kr/site/educare/reservationChildcare/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", middot: '·', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', bull: '•', tilde: '~' };
function decode(s) {
  for (let i = 0; i < 5; i++) {
    const n = s
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
      .replace(/&([a-z]+);/gi, (m, k) => NAMED[k.toLowerCase()] ?? m);
    if (n === s) break;
    s = n;
  }
  return s;
}
// 문단·줄바꿈 태그는 띄우고, 글자 사이에 끼는 <span> 같은 태그는 붙인다("13~19</span><span>개월" → "13~19개월")
export const strip = (s) => decode(String(s ?? '')
  .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/td|\/th)[^>]*>/gi, ' ').replace(/<[^>]+>/g, ''))
  .replace(/\s+/g, ' ').trim();

export function parseList(html) {
  const total = +(html.match(/총\s*([0-9,]+)\s*건/)?.[1] ?? html.match(/총\s*<[^>]*>\s*([0-9,]+)/)?.[1] ?? '0').replace(/,/g, '');
  const rows = [];
  for (const blk of html.split(/<li>\s*<a href="#">/).slice(1)) {
    const ri = blk.match(/doReservationChildcareView\('(RI\d+)'\)/)?.[1];
    if (!ri) continue;
    const title = strip(blk.match(/<p class="title">([\s\S]*?)<\/p>/)?.[1]);
    const period = strip(blk.match(/<p class="period">([\s\S]*?)<\/p>/)?.[1]).replace(/^행사기간\s*/, '');
    const [from, to] = period.split('~').map((x) => x.trim().slice(0, 10));
    const st = strip(blk.match(/<span class="status[^"]*">([\s\S]*?)<\/span>/)?.[1]);
    const img = blk.match(/<img src="([^"]+)"/)?.[1] ?? '';
    rows.push({ ri, title, from: from || '', to: to || from || '', st, img: img ? new URL(decode(img), 'https://www.gwanak.go.kr').href : '' });
  }
  return { total, rows };
}

export function parseDetail(html) {
  const f = {};
  for (const [, th, td] of html.matchAll(/<th scope="row">([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>/g)) f[strip(th)] = strip(td);
  const rc = (f['예약기간'] ?? '').match(/(\d{4}-\d{2}-\d{2})\/(\d{2}:\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})\/(\d{2}:\d{2})/);
  const cap = (f['모집인원(예비)'] ?? '').match(/(\d+)/)?.[1];
  const applied = (f['접수인원'] ?? '').match(/(\d+)/)?.[1];
  const body = html.match(/<h4 class="con-title2">행사상세정보<\/h4>([\s\S]*?)<div class="btns|<h4 class="con-title2">행사상세정보<\/h4>([\s\S]*)$/);
  const text = strip((body?.[1] ?? body?.[2] ?? '').slice(0, 20000)).slice(0, 1500);
  return {
    place: f['행사장소'] ?? '', fee: f['참가비'] ?? '', method: f['예약방법'] ?? '', tel: f['전화문의'] ?? '',
    rcptFrom: rc ? `${rc[1]} ${rc[2]}` : '', rcptTo: rc ? `${rc[3]} ${rc[4]}` : '',
    capacity: cap ? +cap : null, applied: applied ? +applied : null,
    status: strip(html.match(/<span class="status">([\s\S]*?)<\/span>/)?.[1]),
    text,
  };
}

async function get(url) {
  for (let a = 1; a <= 2; a++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Mozilla/5.0 (kids-yeyak)' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      if (a === 2) throw e;
      await sleep(3000);
    }
  }
}

/**
 * @param {{ today: string, cachePath: string, now?: number }} o
 * @returns {Promise<{ rows: object[], requests: number, total: number }>}
 */
export async function fetchGwanak({ today, cachePath, now = Date.now() }) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(cachePath, 'utf8')); } catch {}
  let requests = 0, total = 0, dead = 0;
  const list = [];
  for (let page = 1; page <= 10; page++) {
    if (requests) await sleep(800);
    const { total: t, rows } = parseList(await get(`${BASE}reservationChildcareList.do?pageIndex=${page}`));
    requests++;
    if (page === 1) total = t;
    if (!rows.length) break;
    const live = rows.filter((r) => (r.to || r.from) >= today);
    list.push(...live);
    // 등록 최신순이지만 예전에 등록한 긴 행사가 뒤쪽에 있을 수 있어, 행사가 모두 지난 쪽이 두 번 이어질 때 멈춘다(12-01 Codex 리뷰)
    dead = live.length ? 0 : dead + 1;
    if (dead >= 2) break;
  }
  // 지금 진행·예정 행사가 하나도 없다는 건 거의 없는 일 — 구조가 바뀐 것으로 보고 실패 처리(collect.mjs 가 지난번 것을 씀)
  if (!list.length) throw new Error(`진행·예정 행사 0건(전체 ${total}건) — 사이트 구조가 바뀌었을 수 있음`);
  const rows = [];
  for (const r of list) {
    const c = cache[r.ri];
    const open = /접수중|접수예정|접수대기/.test(r.st) || (c && c.rcptTo && Date.parse(c.rcptTo.replace(' ', 'T') + ':00+09:00') > now);
    // 접수중인 것은 신청 인원이 빨리 바뀌니 수집 때마다(하루 3번), 접수예정은 12시간마다, 나머지는 처음 한 번만
    const stale = !c || (/접수중/.test(r.st) && now - (c.at ?? 0) > 3600000) || (open && now - (c.at ?? 0) > 12 * 3600000);
    if (stale) {
      await sleep(800);
      cache[r.ri] = { ...parseDetail(await get(`${BASE}reservationChildcareView.do?riIdx=${r.ri}`)), at: now };
      requests++;
    }
    rows.push({ ...r, detail: cache[r.ri] });
  }
  // 목록에서 사라진(지난) 것은 캐시에서도 지운다
  const keep = new Set(list.map((r) => r.ri));
  for (const k of Object.keys(cache)) if (!keep.has(k)) delete cache[k];
  fs.writeFileSync(cachePath, JSON.stringify(cache));
  return { rows, requests, total };
}
