// 서울시 공공서비스예약(tvYeyakCOllect) → 아이 대상 프로그램만 골라 site/data/programs.json 으로 쓴다.
// 무료 공공 API(서울 열린데이터광장). 키: SEOUL_OPEN_DATA_KEY (환경변수 → 금고 순).
// 키·키가 든 URL은 출력하지 않는다.
//
// 사용: node collect.mjs [--offline data/raw/<날짜>.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchKidsCafePrograms, toKiumProgram } from './kium.mjs';
import { kindsOf } from './kinds.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : ''; };
const kstNow = () => new Date(Date.now() + 9 * 3600000);
const TODAY = kstNow().toISOString().slice(0, 10);

async function getKey() {
  if (process.env.SEOUL_OPEN_DATA_KEY) return process.env.SEOUL_OPEN_DATA_KEY;
  try {
    const { loadSecrets } = await import('file:///C:/github/.secrets/load.mjs');
    loadSecrets(['kids-yeyak/.env', 'culture-hub/.env.local'], { optional: true });
  } catch {}
  return process.env.SEOUL_OPEN_DATA_KEY || '';
}

async function fetchAll(key) {
  const rows = [];
  let total = Infinity;
  for (let s = 1; s <= total && s <= 20000; s += 1000) {
    const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/tvYeyakCOllect/${s}/${s + 999}/`;
    let j;
    for (let a = 1; a <= 3; a++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'kids-yeyak' } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        j = await r.json();
        break;
      } catch (e) {
        if (a === 3) throw new Error(`서울 공공서비스예약 ${s}번부터 받기 실패: ${e.message}`);
        await new Promise((res) => setTimeout(res, 2000 * a));
      }
    }
    const body = j.tvYeyakCOllect;
    if (!body) throw new Error(`서울 API 응답 오류: ${j.RESULT?.CODE ?? '?'} ${j.RESULT?.MESSAGE ?? ''}`);
    total = body.list_total_count;
    rows.push(...(body.row ?? []));
    if ((body.row ?? []).length < 1000) break;
  }
  if (Number.isFinite(total) && rows.length < total) throw new Error(`받은 건수 ${rows.length} < 전체 ${total}`);
  return rows;
}

// ---------- 정리 ----------
// HTML 기호(&middot; 등)를 글자로. 서울 API는 &amp;amp;middot; 처럼 여러 번 감싼 것도 있어 바뀌지 않을 때까지 푼다.
const ENT = {
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', zwj: '', zwnj: '', shy: '',
  lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", '#39': "'",
  middot: '·', bull: '•', hellip: '…', sim: '~', tilde: '~', ndash: '–', mdash: '—', minus: '−',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', prime: '′', Prime: '″',
  rarr: '→', larr: '←', uarr: '↑', darr: '↓', harr: '↔', rArr: '⇒', lArr: '⇐', crarr: '↵',
  times: '×', divide: '÷', plusmn: '±', deg: '°', copy: '©', reg: '®', trade: '™',
  clubs: '♣', diams: '♦', hearts: '♥', spades: '♠', star: '☆', check: '✓', cent: '¢', pound: '£', yen: '¥', euro: '€',
  eacute: 'é', Eacute: 'É', egrave: 'è', aacute: 'á', uuml: 'ü', ouml: 'ö', auml: 'ä',
};
function decodeEntities(s) {
  let prev;
  let t = String(s ?? '');
  for (let i = 0; i < 5 && t !== prev; i++) {
    prev = t;
    t = t.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (m, k) => {
      if (k[0] === '#') {
        const n = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        if (k === '#39') return "'";
        return n === 160 ? ' ' : n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENT[k] ?? ENT[k.toLowerCase()] ?? m;
    });
  }
  return t;
}
// 진짜 HTML 태그만 지운다(영문 태그 이름). "<느낌 있는 박물관>" 같은 제목 속 꺾쇠는 남긴다.
const TAG = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/gi;
const clean = (s) => decodeEntities(String(s ?? '').replace(TAG, ' ')).replace(TAG, ' ').replace(/\s+/g, ' ').trim();
// 링크·이미지는 http(s)만. "/cmsdata/..." 같은 상대 경로는 서울시 예약 사이트 기준으로(11-30 Cafe24 주소로 깨지던 것)
function safeUrl(u, base = 'https://yeyak.seoul.go.kr') {
  if (!u) return '';
  try {
    const x = new URL(String(u).trim(), base);
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return '';
    return x.href;
  } catch { return ''; }
}
// 제목에 적힌 운영 요일 → [0..6] (일=0). 못 읽으면 undefined(운영 기간 안 모든 날).
// "(평일)", "(주말)", "(토)", "화~토", "토요일", "토·일" — 날짜 필터가 운영 기간만 보던 것 보완(11-30 Codex 리뷰)
const DOW = '일월화수목금토';
function weekdays(title) {
  const t = String(title);
  const set = new Set();
  if (/평일/.test(t)) [1, 2, 3, 4, 5].forEach((d) => set.add(d));
  if (/주말/.test(t)) [0, 6].forEach((d) => set.add(d));
  // 범위 "화~토", "월-금"
  for (const m of t.matchAll(/(?<![가-힣])([일월화수목금토])(?:요일)?\s*[~∼\-–]\s*([일월화수목금토])(?:요일)?(?![가-힣])/g)) {
    let a = DOW.indexOf(m[1]); const b = DOW.indexOf(m[2]);
    for (let i = 0; i < 7; i++) { set.add(a); if (a === b) break; a = (a + 1) % 7; }
  }
  // 낱자 요일은 괄호·빗금 안에 따로 있을 때만: "(토)", "(토·일)", "/토/" ("1일 체험"의 일은 아님)
  for (const m of t.matchAll(/(?<=[(\[/])\s*([일월화수목금토](?:\s*[·,]\s*[일월화수목금토])*)\s*(?=[)\]/])/g)) {
    for (const c of m[1].split(/\s*[·,]\s*/)) set.add(DOW.indexOf(c));
  }
  // 두 개 이상 나열한 요일 "월/수/금", "화/목/금요일", "월·수" — 앞뒤가 한글·숫자에 붙지 않았을 때(11월/12월 같은 것 제외)
  for (const m of t.matchAll(/(?<![가-힣0-9])([일월화수목금토](?:\s*[·,/]\s*[일월화수목금토])+)(?=요일|[^가-힣0-9]|$)/g)) {
    for (const c of m[1].split(/\s*[·,/]\s*/)) set.add(DOW.indexOf(c));
  }
  for (const m of t.matchAll(/([일월화수목금토])요일/g)) set.add(DOW.indexOf(m[1]));
  return set.size && set.size < 7 ? [...set].sort() : undefined;
}
const dt = (s) => String(s ?? '').slice(0, 16); // "2026-12-28 17:00"

// 상세 설명은 맨 앞의 공통 준수사항을 빼고 "상세내용" 부분만
function summary(html) {
  const t = clean(html);
  const m = t.match(/\d\.\s*상세\s*내용\s*([\s\S]*?)(?:\d\.\s*(?:주의|취소|기타|환불|문의|이용)|$)/);
  const full = (m ? m[1] : '').trim();
  return full.length > 160 ? full.slice(0, 160).trim() + '…' : full;
}

const ADULT_ONLY = /성인|어르신|노인|시니어|만\s*19\s*세\s*이상|대학생|직장인|중장년|50\s*\+|임산부만|청년|의료진|교직원|공무원|^여성|장애인|암\s*경험|임산부/;
// 아이 대상인지: 숫자+세 는 청년(19~39세) 같은 것도 걸려서 빼고, 낱말만 본다
const KID_STRICT = /어린이|유아|아동|초등|미취학|영유아|아기|키즈|가족|부모와|자녀|엄마|아빠|청소년|유치원|어린이집|중학생|고등학생|중·고|중고생|중고등|중학교|고등학교|[0-9]{1,2}\s*개월|(?<![0-9])[1-9]\s*세|1[0-3]\s*세|[1-6]\s*학년/;
// "가족"은 어른끼리 오는 경우도 많아(성인(가족,지인)) 성인 명시와 부딪치면 아이 신호로 치지 않는다
const KID_CORE = new RegExp(KID_STRICT.source.replace('|가족', ''));
// 성인 대상을 분명히 말하는 표현(11-30 Codex 리뷰: 성인 탐조교실·팔찌 체험·힐링체험(성인)이 "가족" 때문에 들어옴)
const ADULT_EXPLICIT = /성인\s*(?:대상|전용|만|초보|탐조|교실|반)|\(\s*성인\s*\)|^성인|19\s*세\s*이상/;
// 부정 표현(유아동반X)은 판별 전에 지운다 — 안 지우면 "유아"를 아이 신호로 읽음
// "유아 및 노인 등 노약자 동반시 보호자 필수" 같은 안내도 대상이 아님
const dropNeg = (s) => String(s)
  .replace(/(?:유아|아동|어린이|영유아|자녀)\s*동반\s*(?:X|x|×|불가|금지|안\s*됨)/g, ' ')
  .replace(/(?:유아|아동|어린이|영유아)[^,()]{0,20}동반\s*시[^,()]*/g, ' ');
// 원어민·외국어 수업
const LANG_NAME = '(?:영|중국|일본|프랑스|스페인|독일|러시아|베트남)어';
const LANG = new RegExp([
  '원어민', '네이티브', '영어\\s*키즈카페',
  `${LANG_NAME}\\s*(?:그림책|동화|수업|교실|놀이|캠프|뮤지컬|체험|노래|동요|클래스|스토리텔링)`,
  '(?:미국|영국|캐나다|호주|뉴질랜드|프랑스|중국|일본|독일|스페인|외국)인\\s*(?:강사|선생|작가|교사)',
].join('|'), 'i');
// "누구나" 묶음에 넣을 수 있는 분류와, 제목만 봐도 아이 행사가 아닌 것
const OPEN_OK = (r) => r.MAXCLASSNM === '문화체험' || (r.MAXCLASSNM === '교육강좌' && r.MINCLASSNM === '자연/과학');
const NOT_FOR_KIDS = /단체|상담|클리닉|병원|아카데미|특강|살롱|강의실|회의실|대관|스터디|창업|노무|법률|세무|재테크|정비사업|공사비|심폐소생|AED|세미나|포럼|사회적약자|치유|명상|요가|당구|게이트볼|라인댄스|교직원/i;
// 장소 이름에 든 아이 낱말(어린이대공원·청소년센터 등)은 판별에서 지운다
const stripPlaces = (s) => String(s).replace(/어린이\s*대공원|어린이\s*병원|어린이\s*회관|청소년\s*(센터|수련관|문화의집|수련원|회관|시설|광장)|가족\s*센터|건강가정|아동\s*복지관|키즈\s*센터/g, ' ');

// ---------- 나이 범위(만 나이, 년) ----------
// 숫자로 적힌 범위를 먼저 쓰고, 없으면 "유아·초등" 같은 낱말을 넓게 범위로 바꾼다.
// 반환: { min, max, src: 'num'|'word'|'' } — 모르면 min=max=null
const NUM = '(\\d{1,2})';
const SEP = '\\s*(?:~|∼|-|–|부터|에서)\\s*';
function ageRange(text) {
  const t = text.replace(/\s+/g, ' ');
  const mins = [], maxs = [];
  const both = (a, b) => { if (a <= b && b <= 19) { mins.push(a); maxs.push(b); } };
  let m;
  // 개월: "24~48개월", "36개월 이상", "18개월 미만"
  for (m of t.matchAll(new RegExp(`${NUM}${SEP}${NUM}\\s*개월`, 'g'))) both(+m[1] / 12, +m[2] / 12);
  for (m of t.matchAll(new RegExp(`${NUM}\\s*개월\\s*(이상|부터)`, 'g'))) mins.push(+m[1] / 12);
  for (m of t.matchAll(new RegExp(`${NUM}\\s*개월\\s*(이하|미만|까지)`, 'g'))) maxs.push(+m[1] / 12);
  // 세: "만 4~7세", "5세~7세", "4~7살"
  for (m of t.matchAll(new RegExp(`(?:만\\s*)?${NUM}\\s*(?:세|살)?${SEP}(?:만\\s*)?${NUM}\\s*(?:세(?!기)|살)`, 'g'))) both(+m[1], +m[2]);
  for (m of t.matchAll(new RegExp(`(?:만\\s*)?${NUM}\\s*(?:세|살)\\s*(이상|부터)`, 'g'))) if (+m[1] <= 18) mins.push(+m[1]);
  for (m of t.matchAll(new RegExp(`(?:만\\s*)?${NUM}\\s*(?:세|살)\\s*(이하|까지)`, 'g'))) if (+m[1] <= 18) maxs.push(+m[1]);
  for (m of t.matchAll(new RegExp(`(?:만\\s*)?${NUM}\\s*(?:세|살)\\s*미만`, 'g'))) if (+m[1] <= 19) maxs.push(+m[1] - 1);
  // 학년: "초등 1~3학년" → 만 6~9세 무렵, "초등 4학년 이상"
  // "초등학교 3~4학년", "초1~3학년", "초등 3·4학년", "초3"
  const E = '초(?:등(?:학교|학생|부)?)?\\s*\\(?\\s*';
  for (m of t.matchAll(new RegExp(`${E}([1-6])\\s*(?:학년)?\\s*(?:~|∼|-|–|·|,|부터)\\s*([1-6])\\s*학년`, 'g'))) both(+m[1] + 5, +m[2] + 6);
  for (m of t.matchAll(new RegExp(`${E}([1-6])\\s*학년\\s*(이상|부터)`, 'g'))) mins.push(+m[1] + 5);
  for (m of t.matchAll(new RegExp(`${E}([1-6])\\s*학년\\s*(이하|까지)`, 'g'))) maxs.push(+m[1] + 6);
  if (!mins.length && !maxs.length) {
    for (m of t.matchAll(new RegExp(`${E}([1-6])\\s*학년(?!\\s*(?:~|∼|-|–|·|,|이상|이하|부터|까지))`, 'g'))) both(+m[1] + 5, +m[1] + 6);
    for (m of t.matchAll(/(?<![가-힣])초([1-6])(?![0-9~∼\-–·,]|\s*학년)/g)) both(+m[1] + 5, +m[1] + 6);
  }
  // 단일 나이 "만5세", "(7세)" — 범위·이상·이하가 아닌 것만, 앞의 것들로 못 정했을 때
  if (!mins.length && !maxs.length) {
    for (m of t.matchAll(/(?<![0-9~∼\-–.])(?:만\s*)?(\d{1,2})\s*(?:세(?!기)|살)(?!\s*(?:이상|이하|미만|부터|까지|~|∼|-|–))/g)) if (+m[1] <= 13) { mins.push(+m[1]); maxs.push(+m[1]); }
  }
  if (mins.length || maxs.length) {
    const min = mins.length ? Math.min(...mins) : 0;
    const max = maxs.length ? Math.max(...maxs) : 18;
    if (min <= max) return { min: +min.toFixed(1), max: +max.toFixed(1), src: 'num' };
  }
  // 낱말
  const W = [
    [/영유아/, 0, 6], [/영아|아기|베이비|돌\s*전후/, 0, 3], [/유아|미취학|유치원|어린이집/, 3, 6],
    [/초등|어린이/, 6, 12], [/청소년/, 12, 18], [/중학생|중학교|중등/, 12, 15], [/고등학생|고등학교|고등부/, 15, 18],
  ];
  const hit = W.filter(([re]) => re.test(t));
  if (hit.length) return { min: Math.min(...hit.map((h) => h[1])), max: Math.max(...hit.map((h) => h[2])), src: 'word' };
  return { min: null, max: null, src: '' };
}

const OUTDOOR = /숲|공원|캠핑|야영|텃밭|농장|농원|생태|등산|산림|휴양림|야외|운동장|축구장|풋살|테니스|야구장|물놀이|갯벌|정원|수목원|둘레길|한강/;
const INDOOR = /키즈카페|박물관|미술관|도서관|과학관|체험관|전시|실내|센터|강당|강의실|회의실|공방|극장|공연장|수영장|체육관|문화원|복지관|교실/;
function indoorOutdoor(text) {
  const o = OUTDOOR.test(text), i = INDOOR.test(text);
  return o && !i ? '야외' : i && !o ? '실내' : o && i ? '실내·야외' : '';
}

function toProgram(r) {
  const tgt = clean(r.USETGTINFO);
  const sum = summary(r.DTLCONT);
  const tgtN = dropNeg(tgt);
  const head = `${r.SVCNM} ${r.MINCLASSNM} ${tgt}`;
  const kidsCafe = r.MINCLASSNM === '서울형키즈카페';
  const title = stripPlaces(clean(r.SVCNM));
  const facility = r.MAXCLASSNM === '공간시설' || r.MAXCLASSNM === '체육시설';
  // 시설 대관(회의실·운동장 등)은 제목이 아이 대상을 분명히 말할 때만
  const why = kidsCafe ? 'cafe'
    : KID_STRICT.test(title) ? 'title'
      : facility ? ''
        : KID_STRICT.test(stripPlaces(tgtN)) ? 'tgt'
          : KID_STRICT.test(stripPlaces(sum)) ? 'sum'
            // 대상 제한 없는 체험: 아이도 갈 수 있으니 "누구나" 로 따로 담는다.
            // 문화체험(행사·관람·숲·공원·농장)과 자연/과학 강좌만 — 그 밖의 강좌는 어른 교실·상담·대관이 대부분(11-30 확인)
            : /제한\s*없음|누구나/.test(tgt) && OPEN_OK(r) && !ADULT_ONLY.test(`${tgtN} ${title}`) && !NOT_FOR_KIDS.test(title) ? 'open' : '';
  if (!why) return null;
  if (ADULT_ONLY.test(tgtN) && !KID_STRICT.test(stripPlaces(tgtN))) return null;
  // 제목·대상·상세가 성인 대상을 분명히 말하고, 제목·대상에 아이 낱말("가족" 빼고)이 없으면 뺀다
  const nm = clean(r.SVCNM);
  if ((ADULT_EXPLICIT.test(nm) || ADULT_EXPLICIT.test(tgtN) || /(?<!(?:및|,|·|과|와|\/)\s*)성인\s*대상|참가\s*대상\s*:?\s*성인(?!\s*(?:및|,|·|과|와|\/|\(|또는)\s*(?:가족|어린이|아동|유아|자녀|청소년|초등|부모))/.test(clean(r.DTLCONT)))
    && !KID_CORE.test(stripPlaces(`${nm} ${tgtN}`))) return null;
  // 상세의 대상 칸이 숫자로 "19/20세 이상"이면 대상 칸의 낱말(청소년 등)보다 우선 — 제목이 아이 대상일 때만 남김
  // (S261103140542023182 한국무용: 대상 칸 "성인, 청소년", 상세 "[대상] 20세 이상")
  if (/대\s*상\s*\]?\s*:?\s*(?:만\s*)?(?:19|20)\s*세\s*이상/.test(clean(r.DTLCONT)) && !KID_CORE.test(stripPlaces(nm))) return null;
  const tAge = ageRange(tgtN);
  if (tAge.src === 'num' && tAge.min >= 19) return null;
  if (r.MAXCLASSNM === '진료복지') return null; // 병원 진료 예약은 프로그램이 아님
  const useTo = String(r.SVCOPNENDDT ?? '').slice(0, 10);
  if (useTo && useTo < TODAY) return null; // 이미 끝난 것
  // 나이는 대상 칸·제목을 먼저 보고, 거기 없을 때만 상세 설명에서 찾는다(설명엔 요금표 등 다른 숫자가 많음)
  let age = kidsCafe ? { min: 0, max: 7, src: 'word' } : ageRange(`${tgtN} ${clean(r.SVCNM)}`);
  if (age.src !== 'num' && !kidsCafe) { const a2 = ageRange(sum); if (a2.src === 'num' || !age.src) age = a2; }
  const text = `${head} ${sum}`;
  return {
    id: r.SVCID,
    t: clean(r.SVCNM),
    cat: r.MAXCLASSNM, sub: r.MINCLASSNM,
    st: r.SVCSTATNM,
    pay: r.PAYATNM, free: r.PAYATNM === '무료',
    place: clean(r.PLACENM), gu: r.AREANM || '기타',
    tgt, aMin: age.min, aMax: age.max, aSrc: age.src,
    family: /가족|부모|자녀와|엄마|아빠|보호자\s*(동반|참여|함께)|양육자/.test(text),
    // 원어민·외국어 수업: 제목·상세 전체에서 찾는다("영어 해설 가능" 같은 관람 안내는 해당 없음)
    lang: LANG.test(`${clean(r.SVCNM)} ${clean(r.DTLCONT)}`) || undefined,
    io: indoorOutdoor(`${r.MINCLASSNM} ${r.PLACENM} ${r.SVCNM}`) || indoorOutdoor(sum),
    url: safeUrl(r.SVCURL), img: safeUrl(r.IMGURL),
    days: weekdays(clean(r.SVCNM)),
    lat: +r.Y || null, lng: +r.X || null,
    useFrom: String(r.SVCOPNBGNDT ?? '').slice(0, 10), useTo,
    rcptFrom: dt(r.RCPTBGNDT), rcptTo: dt(r.RCPTENDDT),
    time: r.V_MIN && r.V_MAX ? `${r.V_MIN}~${r.V_MAX}` : '',
    tel: clean(r.TELNO),
    sum,
    open: why === 'open' || undefined,
  };
}

// ---------- 변화 기록: 서울시가 이 자료를 언제 갱신하는지 알아보려고 ----------
// 지난 수집과 비교해 상태가 바뀐 건수·새로 생긴·없어진 건수를 data/update-log.jsonl 에 한 줄씩 남긴다.
function logChanges(rows) {
  const dir = path.join(root, 'data');
  const lastPath = path.join(dir, 'last-status.json');
  const now = Object.fromEntries(rows.map((r) => [r.SVCID, r.SVCSTATNM]));
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(lastPath, 'utf8')); } catch {}
  const line = { at: kstNow().toISOString().slice(0, 16).replace('T', ' '), total: rows.length };
  if (prev) {
    const ids = Object.keys(now);
    line.changed = ids.filter((id) => id in prev.st && prev.st[id] !== now[id]).length;
    line.added = ids.filter((id) => !(id in prev.st)).length;
    line.removed = Object.keys(prev.st).filter((id) => !(id in now)).length;
    line.since = prev.at;
  }
  fs.appendFileSync(path.join(dir, 'update-log.jsonl'), JSON.stringify(line) + '\n');
  fs.writeFileSync(lastPath, JSON.stringify({ at: line.at, st: now }));
  if (prev) console.log(`  지난 수집(${prev.at}) 대비: 상태 바뀜 ${line.changed}, 새로 ${line.added}, 없어짐 ${line.removed}`);
}

// ---------- 실행 ----------
export { ageRange, indoorOutdoor, toProgram, clean, weekdays, safeUrl };
async function main() {
  const offline = arg('offline');
  let rows;
  if (offline) rows = JSON.parse(fs.readFileSync(path.resolve(root, offline), 'utf8'));
  else {
    const key = await getKey();
    if (!key) { console.error('[kids-yeyak] SEOUL_OPEN_DATA_KEY 가 없음 (환경변수나 금고에 넣어 주세요)'); process.exit(1); }
    rows = await fetchAll(key);
    fs.mkdirSync(path.join(root, 'data', 'raw'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data', 'raw', `${TODAY}.json`), JSON.stringify(rows));
    // 원본은 14일치만
    for (const f of fs.readdirSync(path.join(root, 'data', 'raw'))) {
      const d = f.replace(/^kium-/, '').slice(0, 10);
      if (/^(kium-)?\d{4}-\d{2}-\d{2}\.json$/.test(f) && d < new Date(Date.now() + 9 * 3600000 - 14 * 86400000).toISOString().slice(0, 10)) fs.rmSync(path.join(root, 'data', 'raw', f));
    }
    logChanges(rows);
  }

  const seen = new Set();
  const programs = rows.map(toProgram).filter((p) => p && !seen.has(p.id) && seen.add(p.id));
  if (programs.length < 20) { console.error(`[kids-yeyak] 아이 프로그램이 ${programs.length}개뿐 — 이상해서 파일을 덮어쓰지 않음`); process.exit(1); }

  // 키움포털 서울형 키즈카페 프로그램(공개 목록 페이지). 실패해도 전체는 계속, 지난번 것을 쓴다.
  const outDir = path.join(root, 'site', 'data');
  const cafes = rows.filter((r) => r.MINCLASSNM === '서울형키즈카페');
  // 오프라인 다시 만들기는 그 원본 파일의 날짜·저장 시각을 쓴다(오늘 키움 원본과 섞이거나 옛 자료가 새것처럼 보이지 않게)
  const rawDay = offline ? (path.basename(offline).match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? TODAY) : TODAY;
  const kstStr = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  const kiumRaw = path.join(root, 'data', 'raw', `kium-${rawDay}.json`);
  let kium = [];
  const nowStr = kstNow().toISOString().slice(0, 16).replace('T', ' ');
  // 출처별 기준 시각: 키움이 실패해 지난번 것을 쓰면 화면에 "이전 수집분"이라고 알린다(11-30 Codex 리뷰)
  let prevOut = null;
  try { prevOut = JSON.parse(fs.readFileSync(path.join(outDir, 'programs.json'), 'utf8')); } catch {}
  const sources = { seoul: { at: offline ? kstStr(fs.statSync(path.resolve(root, offline)).mtimeMs) : nowStr }, kium: { at: nowStr } };
  try {
    let kRows;
    if (offline) {
      // 오프라인 다시 만들기: 그날 키움 원본이 없으면 조용히 빼지 말고 지난번 것을 쓴다
      if (!fs.existsSync(kiumRaw)) throw new Error(`오프라인인데 ${path.basename(kiumRaw)} 없음`);
      kRows = JSON.parse(fs.readFileSync(kiumRaw, 'utf8'));
      sources.kium.at = kstStr(fs.statSync(kiumRaw).mtimeMs);
    } else {
      const r = await fetchKidsCafePrograms();
      kRows = r.rows;
      fs.writeFileSync(kiumRaw, JSON.stringify(kRows));
      console.log(`  키움포털 요청 ${r.requests}번 (${kRows.length}/${r.total}건)`);
    }
    kium = kRows.map((r) => toKiumProgram(r, cafes));
    if (!kium.length) throw new Error('0건 — 사이트 구조가 바뀌었을 수 있음');
  } catch (e) {
    console.error(`[kids-yeyak] 키움포털 수집 실패: ${e.message} — 지난번 것을 씀`);
    kium = (prevOut?.programs ?? []).filter((p) => p.src === 'kium');
    sources.kium = { at: prevOut?.sources?.kium?.at ?? prevOut?.updatedAt ?? '', stale: true };
  }
  programs.push(...kium);
  for (const p of programs) p.kinds = kindsOf(p);
  // 같은 출처 안에서 똑같이 여러 번 등록된 것(제목·장소·날짜·시간·접수 시작이 모두 같음)은 하나만. 접수중인 쪽을 남김.
  const rank = (p) => ['접수중', '접수예정', '안내중'].indexOf(p.st) + 1 || 9;
  const keyOf = (p) => [p.t.replace(/\s+/g, ''), p.place, p.useFrom, p.useTo, p.time, p.rcptFrom].join('|');
  const best = new Map();
  for (const p of programs) { const k = keyOf(p); const q = best.get(k); if (!q || rank(p) < rank(q)) best.set(k, p); }
  const dropped = programs.length - best.size;
  programs.splice(0, programs.length, ...programs.filter((p) => best.get(keyOf(p)) === p));
  if (dropped) console.log(`  똑같이 여러 번 등록된 ${dropped}개 합침`);
  console.log(`  키즈카페 프로그램 ${kium.length}개 (영어·원어민 ${kium.filter((p) => p.lang).length})`);

  const out = { updatedAt: sources.seoul.at, sources, total: rows.length, programs };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'programs.json'), JSON.stringify(out));

  const by = (f) => Object.entries(programs.reduce((a, p) => ((a[f(p)] = (a[f(p)] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
  console.log(`[kids-yeyak] 전체 ${rows.length}건 중 아이 대상 ${programs.filter((p) => !p.open).length}개 + 누구나 ${programs.filter((p) => p.open).length}개, ${(fs.statSync(path.join(outDir, 'programs.json')).size / 1024).toFixed(0)}KB`);
  console.log('  상태:', by((p) => p.st).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log('  분류:', by((p) => p.sub).slice(0, 15).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log(`  나이: 숫자 ${programs.filter((p) => p.aSrc === 'num').length}, 낱말 ${programs.filter((p) => p.aSrc === 'word').length}, 모름 ${programs.filter((p) => !p.aSrc).length}`);
  console.log('  실내·야외:', by((p) => p.io || '모름').map(([k, v]) => `${k} ${v}`).join(', '), `/ 가족·보호자 ${programs.filter((p) => p.family).length}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
