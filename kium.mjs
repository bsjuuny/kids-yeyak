// 우리동네키움포털(umppa.seoul.go.kr) 서울형 키즈카페 프로그램(접수예정·접수중 전부) 수집.
// 처음(11-30)엔 영어·원어민만 받았는데, 관악구처럼 영어 프로그램이 없는 구가 0개로 보여 전부 받도록 바꿈.
// 공개 API가 아니라 공개 목록 페이지(로그인 없음)를 읽는다. 한 쪽 100건, 473건이면 5번 요청, 사이 1초 쉼.
// 사이트 구조가 바뀌면 parseList 가 0건을 내고, collect.mjs 는 지난번 받은 것을 그대로 쓴다.
const BASE = 'https://umppa.seoul.go.kr/icare/user/kidsCafeProgrm/';
// 원어민·외국어 프로그램 표시용
const LANG = /영어|원어민|english|네이티브|중국어|일본어|외국어/i;
const STATUS = ['1001', '1002']; // 접수예정, 접수중
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 키움 제목엔 &amp;#034; 처럼 두 번 감싼 기호가 와서(11-30 "스페셜데이 &#034;크리스마스 북 콘서트&#034;") 바뀌지 않을 때까지 푼다.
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
// 태그는 원문 상태에서만 지우고(제목 속 &lt;꽃바구니&gt; 는 글자로 남김) 그다음 기호를 푼다.
const strip = (s) => decode(String(s ?? '')
  .replace(/<br[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' '))
  .replace(/\s+/g, ' ').trim();

export function parseList(html) {
  const total = +(html.match(/전체\s*([0-9,]+)\s*건/)?.[1] ?? '0').replace(/,/g, '');
  const tables = html.match(/<table[\s\S]*?<\/table>/g) ?? [];
  const table = tables.find((t) => /fnDetail\(/.test(t)) ?? '';
  const rows = [];
  for (const tr of table.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    const sn = tr.match(/fnDetail\('(\d+)'\)/)?.[1];
    if (!sn) continue;
    const title = strip(tr.match(/fnDetail\('\d+'\);">([\s\S]*?)<\/a>/)?.[1]);
    const type = strip(tr.match(/class="pg_lable01">([\s\S]*?)<\/span>/)?.[1]);
    const ageText = strip(tr.match(/class="pg_lable02">([\s\S]*?)<\/span>/)?.[1]);
    const center = strip(tr.match(/class="cate">([\s\S]*?)<\/span>/)?.[1]);
    const img = tr.match(/<img src="([^"]+)"/)?.[1] ?? '';
    const cells = [...tr.matchAll(/<td[^>]*data-cell-header="([^"]*)"[^>]*>([\s\S]*?)<\/td>/g)].map((m) => [m[1].replace(/\s|:/g, ''), strip(m[2])]);
    const cell = (k) => cells.find(([h]) => h.startsWith(k))?.[1] ?? '';
    const day = cell('프로그램일'); // "2026-12-03 (목) 3회차 (16:00 ~ 18:00)"
    const rcpt = cell('신청기간'); // "2026-11-24 (09:00) ~ 2026-12-03 (15:50)"
    const cap = cell('정원'); // "11/13"
    const st = strip(tr.match(/class="pg_state[^"]*">([\s\S]*?)<\/span>/)?.[1]);
    const date = day.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
    const time = day.match(/(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})/);
    const rc = [...rcpt.matchAll(/(\d{4}-\d{2}-\d{2})\s*\((\d{1,2}:\d{2})\)/g)].map((m) => `${m[1]} ${m[2].padStart(5, '0')}`);
    const capM = cap.match(/(\d+)\s*\/\s*(\d+)/);
    const ages = ageText.match(/(\d+)\s*세\s*~\s*(\d+)\s*세/) ?? ageText.match(/(\d+)\s*세/);
    rows.push({
      sn, title, type, ageText, center, img: img ? new URL(img, 'https://umppa.seoul.go.kr').href : '',
      date, time: time ? `${time[1]}~${time[2]}` : '', rcptFrom: rc[0] ?? '', rcptTo: rc[1] ?? '',
      applied: capM ? +capM[1] : null, capacity: capM ? +capM[2] : null, st,
      aMin: ages ? +ages[1] : null, aMax: ages ? +(ages[2] ?? ages[1]) : null,
    });
  }
  return { total, rows };
}

async function getPage(page) {
  const u = new URL(BASE + 'BD_selectKidsCafeProgrmList.do');
  for (const s of STATUS) u.searchParams.append('q_progrmSttus', s);
  u.searchParams.set('q_rowPerPage', '100');
  u.searchParams.set('q_currPage', String(page));
  for (let a = 1; a <= 2; a++) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Mozilla/5.0 (kids-yeyak)' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      if (a === 2) throw e;
      await sleep(3000);
    }
  }
}

export async function fetchKidsCafePrograms() {
  const seen = new Map();
  let requests = 0, expect = 0;
  for (let page = 1; page <= 20; page++) {
    if (requests) await sleep(1000);
    const html = await getPage(page);
    requests++;
    const { total, rows } = parseList(html);
    if (page === 1) expect = total;
    for (const r of rows) seen.set(r.sn, r);
    if (rows.length < 100 || page * 100 >= total) break;
  }
  // 중간 쪽이 점검 화면 등으로 0건이면 일부만 받은 채 끝난다 → 전체 건수와 크게 다르면 실패로(11-30 Codex 리뷰)
  // 받는 몇 초 사이 접수가 끝나 몇 건 빠지는 것만 허용(5건) — 한 쪽(100건)이 통째로 빠지면 실패
  if (!expect || seen.size < expect - 5) throw new Error(`일부만 받음 ${seen.size}/${expect}건`);
  return { rows: [...seen.values()], requests, total: expect };
}

// 키움포털 행 → 페이지 자료 모양. cafes: 공공예약 API 의 서울형 키즈카페 행(이름으로 구·좌표 찾기)
const norm = (s) => String(s).replace(/서울형\s*키즈카페|\(.*?\)|\s/g, '');
export function toKiumProgram(r, cafes) {
  const cafe = cafes.find((c) => norm(c.SVCNM) === norm(r.center)) ?? cafes.find((c) => norm(c.SVCNM).includes(norm(r.center)) || norm(r.center).includes(norm(c.SVCNM)));
  const gu = cafe?.AREANM || r.center.match(/(\S+구)\s/)?.[1] || '기타';
  const st = r.st === '접수마감' ? '예약마감' : r.st === '종료' ? '접수종료' : r.st || '안내중';
  return {
    id: `K${r.sn}`,
    t: decode(r.title),
    // 분류는 공공예약의 서울형 키즈카페와 같게(사용자 요청 11-30), 카드엔 "프로그램" 표시로 구분
    cat: '문화체험', sub: '서울형키즈카페',
    st,
    pay: '키즈카페 안내 확인', free: false,
    place: decode(r.center), gu,
    tgt: [r.type, r.ageText].filter(Boolean).join(' · '),
    aMin: r.aMin, aMax: r.aMax, aSrc: r.aMin != null ? 'num' : '',
    family: /부모|양육자|보호자|가족|엄마|아빠/.test(r.title), lang: LANG.test(r.title) || undefined, io: '실내',
    url: `${BASE}BD_selectKidsCafeProgrm.do?q_progrmSn=${r.sn}`,
    // 사진은 공공누리 표시 없는 저작물이라 싣지 않는다(12-01) — 원래 페이지 링크로
    img: '',
    lat: cafe ? +cafe.Y || null : null, lng: cafe ? +cafe.X || null : null,
    useFrom: r.date, useTo: r.date,
    rcptFrom: r.rcptFrom, rcptTo: r.rcptTo,
    time: r.time, tel: '',
    applied: r.applied, capacity: r.capacity,
    sum: '', src: 'kium',
  };
}
