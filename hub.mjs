// 우리동네키움포털(umppa.seoul.go.kr) 거점형 키움센터 프로그램(문화예술창작·특화, 접수예정·접수중) 수집.
// 공개 API를 찾지 못해 공개 목록 페이지(로그인 없음)를 읽는다. 목록에 센터 이름이 없어 거점별로 나눠 받는다(7곳×2분류=14번, 사이 1초 쉼).
// 돌봄기관 종사자 대상과 양육자(성인) 전용은 뺀다. 사진·설명은 싣지 않고 사실 정보와 원문 링크만.
export const BASE = 'https://umppa.seoul.go.kr/icare/user/chilProgrm/orgideaExprnCtzn/';
const CLASSES = ['1000', '2000']; // 문화예술창작활동, 특화프로그램
const STATUS = ['1001', '1002']; // 접수예정, 접수중
const WHO = new Set(['가족대상', '아동개인', '부모개인', '종사자']); // 처음 보는 표시는 조용히 버리지 말고 실패로
const STATES = new Set(['접수전', '접수중', '접수마감', '종료']); // 목록의 상태 표시
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 주소·좌표: 포털의 거점별 "오시는길" 화면(2026-12-14 확인)
export const HUBS = [
  { code: '100', name: '1호(노원·도봉)', gu: '노원구', lat: 37.67222, lng: 127.05127 },
  { code: '200', name: '2호(동작·영등포)', gu: '동작구', lat: 37.51216, lng: 126.92663 },
  { code: '400', name: '4호(구로·금천)', gu: '구로구', lat: 37.493455, lng: 126.842852 },
  { code: '500', name: '5호(성북·동대문)', gu: '성북구', lat: 37.59222, lng: 127.03713 },
  { code: '600', name: '6호(강서)', gu: '강서구', lat: 37.54534, lng: 126.83855 },
  { code: '700', name: '7호(양천)', gu: '양천구', lat: 37.54219, lng: 126.8837 },
  { code: '800', name: '8호(마포·종로·서대문)', gu: '마포구', lat: 37.55278, lng: 126.93688 },
];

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
// 태그를 먼저 지우고 기호를 푼다(제목 속 &lt;디저트공작소&gt; 는 글자로 남김)
const strip = (s) => decode(String(s ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// total 이 null 이면 목록 화면이 아니거나 구조가 바뀐 것(0건과 구분)
export function parseList(html) {
  const m = html.match(/전체\s*(?:<[^>]+>\s*)*([0-9,]+)\s*(?:<[^>]+>\s*)*건/);
  const total = m ? +m[1].replace(/,/g, '') : null;
  const table = (html.match(/<table[\s\S]*?<\/table>/g) ?? []).find((t) => /fnDetail\(/.test(t)) ?? '';
  const rows = [];
  for (const tr of table.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    const sn = tr.match(/fnDetail\('(\d+)'\)/)?.[1];
    if (!sn) continue;
    const cells = [...tr.matchAll(/<td[^>]*data-cell-header="([^"]*)"[^>]*>([\s\S]*?)<\/td>/g)].map((c) => [c[1].replace(/\s|:/g, ''), strip(c[2])]);
    const cell = (k) => cells.find(([h]) => h.startsWith(k))?.[1] ?? '';
    const day = strip(tr.match(/class="pg_l_day">([\s\S]*?)<\/p>/)?.[1]); // "프로그램일 2026-12-19 12:30 ~ 13:30"
    const rc = [...cell('신청기간').matchAll(/(\d{4}-\d{2}-\d{2})\s*\((\d{1,2}:\d{2})\)/g)].map((x) => `${x[1]} ${x[2].padStart(5, '0')}`);
    const cap = cell('정원').match(/(\d+)\s*\/\s*(\d+)/);
    const time = day.match(/(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})/);
    rows.push({
      sn,
      title: strip(tr.match(/fnDetail\('\d+'\);">([\s\S]*?)<\/a>/)?.[1]),
      who: strip(tr.match(/class="pg_lable01">([\s\S]*?)<\/span>/)?.[1]),
      grade: strip(tr.match(/class="pg_lable02">([\s\S]*?)<\/span>/)?.[1]),
      date: day.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '',
      time: time ? `${time[1]}~${time[2]}` : '',
      rcptFrom: rc[0] ?? '', rcptTo: rc[1] ?? '',
      applied: cap ? +cap[1] : null, capacity: cap ? +cap[2] : null,
      st: strip(tr.match(/class="pg_state[^"]*">([\s\S]*?)<\/span>/)?.[1]),
    });
  }
  // 화면이 스스로 알려 주는 분류(메뉴 링크)와 거점(탭) — 고정해 둔 코드와 다르면 새로 생기거나 바뀐 것
  const codes = (re) => [...new Set([...html.matchAll(re)].map((x) => x[1]))].sort().join();
  return { total, rows, classes: codes(/BD_selectOrgideaExprnCtznList\.do\?q_progrmCl=(\d+)/g), hubs: codes(/tabChange\(\d+\s*,\s*(\d+)\)/g) };
}

async function getPage(cl, hub, page) {
  const u = new URL(BASE + 'BD_selectOrgideaExprnCtznList.do');
  u.searchParams.set('q_progrmCl', cl);
  u.searchParams.set('q_placeCode', hub);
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

// 반환: 종사자용까지 포함한 원본 행(거르는 것은 toHubProgram). 한 곳이라도 이상하면 실패 → 지난번 자료를 씀
export async function fetchHubPrograms({ pause = 1000, get = getPage } = {}) {
  const seen = new Map();
  let requests = 0;
  for (const cl of CLASSES) {
    for (const hub of HUBS) {
      const mine = new Set();
      let total = 0;
      for (let page = 1; page <= 10; page++) {
        if (requests) await sleep(pause);
        const res = parseList(await get(cl, hub.code, page));
        requests++;
        total = res.total;
        // 문화예술창작 화면은 거점 7곳과 두 분류가 모두 있어야 한다. 특화 화면은 운영하는 거점만 탭에 나오고(2026-12-14: 1·5호)
        // 그 밖의 거점은 메뉴도 다르게 나오므로, 모르는 거점이 생겼는지만 본다
        const known = HUBS.map((h) => h.code);
        const unknown = res.hubs.split(',').some((c) => c && !known.includes(c));
        if (total != null && (unknown || (cl === CLASSES[0] && (res.classes !== CLASSES.join() || res.hubs !== known.join())))) {
          throw new Error(`분류·거점 목록이 바뀜(분류 ${res.classes || '?'}, 거점 ${res.hubs || '?'}) — hub.mjs 를 맞춰야 함`);
        }
        if (total == null) throw new Error(`${hub.name} 목록을 읽지 못함 — 사이트 구조가 바뀌었을 수 있음`);
        // 칸 이름이 바뀌면 빈 값으로 조용히 넘어가므로 모든 칸이 읽혔는지 본다
        if (res.rows.some((r) => !r.title || !r.who || !r.grade || !r.date || !r.time || !r.rcptFrom || !r.rcptTo || r.capacity == null || !STATES.has(r.st) || !WHO.has(r.who))) {
          throw new Error(`${hub.name} 목록의 칸(제목·대상·학년·날짜·시간·신청기간·정원·상태)이나 처음 보는 대상·상태 표시을 읽지 못함`);
        }
        for (const r of res.rows) {
          // 한 프로그램은 한 센터 것: 센터 조건이 무시되면 장소가 조용히 틀리므로 실패로
          if (seen.has(r.sn) && !mine.has(r.sn)) throw new Error(`${hub.name}: 다른 센터에서 받은 프로그램이 또 옴 — 센터 조건이 듣지 않음`);
          mine.add(r.sn);
          seen.set(r.sn, { ...r, hub: hub.code, cl });
        }
        if (res.rows.length < 100 || page * 100 >= total) break;
      }
      if (mine.size < total) throw new Error(`${hub.name} 일부만 받음 ${mine.size}/${total}건`);
    }
  }
  // 14곳이 전부 0건이면 분류·상태 코드가 바뀐 것일 수 있다 → 지난번 것(안 끝난 것만)을 쓰고 화면에 표시
  if (!seen.size) throw new Error('모든 거점이 0건 — 요청 조건이 바뀌었을 수 있음');
  return { rows: [...seen.values()], requests };
}

// 학년 표시 → 만 나이(짐작). 생일에 따라 두 나이가 섞이므로 collect.mjs 의 학년 환산(n학년 = 만 n+5~n+6세)과 같게. 가족·양육자 대상의 "전학년"은 동생도 올 수 있어 나이를 비워 둔다
const GRADE_AGE = { 초등저학년: [6, 8], 초등중학년: [8, 10], 초등고학년: [10, 12] };
const FAMILY_WHO = new Set(['가족대상', '아동개인', '부모개인']); // 종사자와 모르는 값은 뺀다
export function toHubProgram(r) {
  const hub = HUBS.find((h) => h.code === r.hub);
  if (!hub || !FAMILY_WHO.has(r.who)) return null;
  // "부모개인"은 어른만 가는 강좌·간담회가 대부분이라, 포털이 제목 머리에 [가족] 을 붙인 것만 남긴다
  if (r.who === '부모개인' && (r.grade === '성인' || !/^\[가족\]/.test(r.title))) return null;
  const age = GRADE_AGE[r.grade] ?? (r.who === '아동개인' && r.grade === '전학년' ? [6, 12] : null);
  const st = r.st === '접수전' ? '접수예정' : r.st === '접수마감' ? '예약마감' : r.st === '종료' ? '접수종료' : r.st || '안내중';
  // 상시 프로그램은 프로그램일 칸에 마지막 날만 온다. 접수 기간이 그날까지 이어질 때만(방문 접수 상설 운영) 접수 시작일부터로 본다
  const from = /상시/.test(r.title) && r.rcptTo.slice(0, 10) === r.date && r.rcptFrom && r.rcptFrom.slice(0, 10) < r.date ? r.rcptFrom.slice(0, 10) : r.date;
  return {
    id: `H${r.sn}`,
    t: r.title,
    cat: '키움센터', sub: '거점형 키움센터',
    st,
    pay: '안내 확인', free: false, payUnknown: true, // 목록에 비용이 없다 — 무료·유료 어느 쪽에도 넣지 않음
    place: `거점형 키움센터 ${hub.name}`, gu: hub.gu,
    tgt: [r.who, r.grade].filter(Boolean).join(' · '),
    aMin: age?.[0] ?? null, aMax: age?.[1] ?? null, aSrc: age ? 'word' : '',
    family: r.who === '가족대상' || /가족|부모|보호자|양육자/.test(r.title),
    lang: /영어|원어민|english|중국어|일본어|외국어/i.test(r.title) || undefined,
    io: '실내',
    url: `${BASE}BD_selectOrgideaExprnCtzn.do?q_progrmSn=${r.sn}`,
    img: '',
    lat: hub.lat, lng: hub.lng,
    useFrom: from, useTo: r.date,
    rcptFrom: r.rcptFrom, rcptTo: r.rcptTo,
    time: r.time, tel: '',
    applied: r.applied, capacity: r.capacity,
    sum: '', src: 'hub',
  };
}
