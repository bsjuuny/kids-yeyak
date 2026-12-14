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
import { fetchHubPrograms, toHubProgram } from './hub.mjs';
import { fetchGwanak, BASE as GWANAK_BASE } from './gwanak.mjs';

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
// "미취학 아동은 보호자 동반", "8세 미만 보호자 포함" 은 보호자가 필요한 조건이지 대상 나이가 아니다.
// 나이를 읽기 전에 그 부분만 지운다("6세 이상 보호자 동반", "36개월 미만 동반가족" 은 대상이라 남긴다).
const GUARDIAN_NEEDED = /(?:(?:미취학(?:\s*아동)?|영유아|유아|아동|어린이|미성년자|저학년)\s*(?:은|는|의\s*경우|인\s*경우)|(?:(?:만\s*)?\d{1,2}\s*(?:세|살|개월)|초(?:등(?:학교|학생)?)?\s*(?:[1-6]\s*학년)?|중학생|미취학(?:\s*아동)?|영유아|유아)\s*(?:이하|미만|까지)(?:\s*(?:과|및)\s*고령)?\s*(?:은|는|의\s*경우|인\s*경우)?)\s*(?:반드시\s*)?보호자(?!\s*(?:\d\s*인\s*)?(?:동반\s*)?가족)/g;
function ageRange(text) {
  const raw = text.replace(/\s+/g, ' ');
  const t = raw.replace(GUARDIAN_NEEDED, ' 보호자');
  const guarded = t !== raw;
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
  // 보호자 조건을 지운 "가족, 성인, 청소년" 같은 목록은 남은 낱말(청소년)만으로 좁히지 않는다(더 어린 아이도 온다는 조건이었음)
  const hit = W.filter(([re]) => re.test(t));
  if (hit.length && !(guarded && /가족/.test(t))) return { min: Math.min(...hit.map((h) => h[1])), max: Math.max(...hit.map((h) => h[2])), src: 'word' };
  return { min: null, max: null, src: '' };
}

const OUTDOOR = /숲|공원|캠핑|야영|텃밭|농장|농원|생태|등산|산림|휴양림|야외|운동장|축구장|풋살|테니스|야구장|물놀이|갯벌|정원|수목원|둘레길|한강/;
const INDOOR = /키즈카페|박물관|미술관|도서관|과학관|체험관|전시|실내|센터|강당|강의실|회의실|공방|극장|공연장|수영장|체육관|문화원|복지관|교실/;
function indoorOutdoor(text) {
  const o = OUTDOOR.test(text), i = INDOOR.test(text);
  return o && !i ? '야외' : i && !o ? '실내' : o && i ? '실내·야외' : '';
}

// 학교·학급·기관 단체만 신청하는 예약(가족은 신청할 수 없음). 대상 칸이나 제목이 단체를 말하고 개인·가족은 말하지 않을 때.
const GROUP_BOOKING = /단체|학급|\(\s*기관\s*\)|(?:어린이집|유치원|유아)\s*기관|기관\s*(?:전용|단위|대상|신청)/;
// "단체 신청 불가"는 개인만 받는다는 뜻이고, 단체전·단체사진 등은 예약 단위가 아니다
const GROUP_NOT_BOOKING = /단체\s*(?:신청|예약|관람|접수|참여)?\s*(?:은|는)?\s*(?:불가|제외|금지|안\s*됨|X)|단체\s*(?:전(?!용)|사진|줄넘기|게임|놀이)/g;
function groupOnly(title, tgt) {
  const t = `${title} ${tgt}`.replace(GROUP_NOT_BOOKING, ' ');
  return GROUP_BOOKING.test(t) && !/개인|가족/.test(t);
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
  if (groupOnly(clean(r.SVCNM), tgt)) return null;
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

// ---------- 서울시 문화행사 정보(culturalEventInfo, OA-15486) ----------
// 공연·전시·체험 안내. 접수 시각·남은 자리는 없고 예매는 각 기관·티켓 사이트로 간다 → "공연·행사"(src: 'culture')로 따로 보여 준다.
// 등록 최신순이라 오래전에 등록된 긴 전시(예: 2024 등록, 2029 종료)도 있어 끝까지 다 받는다(약 20번 요청).
async function fetchCulture(key) {
  const rows = [];
  let total = Infinity;
  for (let s = 1; s <= total && s <= 40000; s += 1000) {
    const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/culturalEventInfo/${s}/${s + 999}/`;
    let j;
    for (let a = 1; a <= 3; a++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'kids-yeyak' } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        j = await r.json();
        break;
      } catch (e) {
        if (a === 3) throw new Error(`서울 문화행사 ${s}번부터 받기 실패: ${e.message}`);
        await new Promise((res) => setTimeout(res, 2000 * a));
      }
    }
    const body = j.culturalEventInfo;
    if (!body) throw new Error(`서울 문화행사 응답 오류: ${j.RESULT?.CODE ?? '?'} ${j.RESULT?.MESSAGE ?? ''}`);
    total = body.list_total_count;
    rows.push(...(body.row ?? []));
    if ((body.row ?? []).length < 1000) break;
  }
  if (Number.isFinite(total) && rows.length < total - 5) throw new Error(`문화행사 받은 건수 ${rows.length} < 전체 ${total}`);
  // 이미 끝난 행사는 원본에도 남기지 않는다(전체 2만 건 중 남는 건 200건 남짓)
  return rows.filter((r) => String(r.END_DATE ?? '').slice(0, 10) >= TODAY);
}

// 문화행사의 대상 칸은 "N세 이상 관람가"처럼 '들어갈 수 있는 나이'인 경우가 많다(독주회·재즈 공연 등).
// 아이를 위한 행사인지는 테마·제목·대상의 아이 낱말로만 보고, 나이 하한 문구는 지운 뒤 판단한다(12-01 오탐 검토).
const CULTURE_FESTIVAL = (r) => /^축제-(?:관광\/체육|자연\/경관|시민화합)$/.test(r.CODENAME ?? ''); // 12-01: 한국춤 페스티벌(전통/역사) 오탐
const AGE_FLOOR = /(?:만\s*)?\d{1,2}\s*(?:세|개월)\s*(?:\([^)]*\)\s*)?(?:이상|부터)[^,]*|(?:초등학생|초등학교(?:\s*\d\s*학년)?|초등|취학\s*아동|중학생|고등학생|청소년)\s*(?:\([^)]*\)\s*)?(?:이상|부터)[^,]*|\(\s*\d{4}\s*년생[^)]*\)/g;
const KID_DENIED = /(?:미취학|아동|어린이|유아|영유아)[^,]{0,8}(?:입장|관람|참여)?\s*(?:불가|제한|금지)/;
// 설명이 가족·아이 대상을 분명히 말할 때(12-01: "온 가족이 함께 즐기는" 크리스마스 콘서트가 빠졌었음)
const CULTURE_KID_DESC = /온\s*가족|가족\s*(?:모두|함께|단위)|아이와\s*함께|아이들과|어린이와\s*(?:가족|함께)|자녀와\s*함께/;
// 공연 제목에만 자주 쓰는 아이 낱말(공공예약 판별엔 너무 넓어서 문화행사에만)
const CULTURE_KID_TITLE = /아이(?:와|랑|들|\s*함께)|(?<!운)동화|그림책|인형극/;
const GROUP_ONLY = /단체|학급|동아리|특수학급/;
const isoDay = (s) => { const d = String(s ?? '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d ? d : ''; };
// 날짜가 형식에 맞고 시작 ≤ 끝인지(형식이 바뀌거나 이상한 행을 걸러 개수를 기록한다)
const cultureDatesOk = (r) => { const a = isoDay(r.STRTDATE), b = isoDay(r.END_DATE); return !!a && !!b && a <= b; };
function toCulture(r) {
  if (!cultureDatesOk(r)) return null;
  const title = clean(r.TITLE);
  const tgt = clean(r.USE_TRGT);
  const tgtN = dropNeg(tgt);
  const desc = clean(`${r.PROGRAM ?? ''} ${r.ETC_DESC ?? ''}`);
  const theme = r.THEMECODE ?? '';
  if (/어르신/.test(theme)) return null;
  const kidTheme = /어린이|가족/.test(theme);
  const titleS = stripPlaces(title);
  const tgtKid = stripPlaces(tgtN.replace(AGE_FLOOR, ' '));
  // 나이 하한이 5세 이하(36·48개월, 3·4세 이상)면 아이도 보라고 만든 공연으로 본다
  const floor = ageRange(tgtN);
  const youngFloor = floor.src === 'num' && floor.min <= 5 && /이상|부터/.test(tgtN);
  // "성인, 청소년"·"어린이 청소년 성인" 처럼 어른까지 나열한 대상은 연령 제한이 없다는 뜻 — 테마·제목에 아이 낱말이 있을 때만
  const listsAdults = /성인|일반/.test(tgtN);
  const why = kidTheme ? 'theme'
    : KID_STRICT.test(titleS) || CULTURE_KID_TITLE.test(titleS) ? 'title'
      : CULTURE_KID_DESC.test(desc) ? 'desc'
      : youngFloor ? 'tgt'
        : KID_STRICT.test(tgtKid) && !listsAdults ? 'tgt'
          // 대상 제한 없는 것은 축제만(교육·전시·공연의 "누구나"는 대부분 어른 강좌·갤러리·공연: 서울시민대학 등)
          : /누구나|제한\s*없|전\s*연령|모든\s*연령/.test(tgt) && CULTURE_FESTIVAL(r) && !ADULT_ONLY.test(`${tgtN} ${title}`) && !NOT_FOR_KIDS.test(title) ? 'open' : '';
  if (!why) return null;
  if (!kidTheme && KID_DENIED.test(`${tgt} ${desc}`)) return null; // "미취학 아동 입장 불가" = 어른 대상
  if (GROUP_ONLY.test(tgt) && !/가족|개인/.test(tgt)) return null; // 학교·학급 단체 전용은 가족이 신청 못 함
  if (ADULT_ONLY.test(tgtN) && !KID_STRICT.test(stripPlaces(tgtN)) && !kidTheme) return null;
  if ((ADULT_EXPLICIT.test(title) || ADULT_EXPLICIT.test(tgtN) || ADULT_EXPLICIT.test(desc)) && !KID_CORE.test(stripPlaces(`${title} ${tgtN}`))) return null;
  const useTo = isoDay(r.END_DATE);
  if (useTo < TODAY) return null;
  const age = ageRange(`${tgtN} ${title}`);
  if (age.src === 'num' && age.min >= 19) return null;
  const sum = clean(r.PROGRAM || r.ETC_DESC);
  const code = String(r.HMPG_ADDR ?? '').match(/cultcode=(\d+)/)?.[1];
  const fee = clean(r.USE_FEE);
  const lat = +r.LAT || null, lng = +r.LOT || null;
  return {
    id: code ? `C${code}` : `C${[title, r.STRTDATE, r.PLACE].join('|').replace(/\s/g, '').slice(0, 60)}`,
    t: title,
    cat: '공연·행사', sub: r.CODENAME || '기타',
    st: '안내중',
    pay: fee || (r.IS_FREE === '무료' ? '무료' : '유료(안내 확인)'), free: r.IS_FREE === '무료',
    place: clean(r.PLACE), gu: r.GUNAME || '기타',
    tgt, aMin: age.min, aMax: age.max, aSrc: age.src,
    family: /가족|부모|동반|보호자|양육자|아이와|엄마|아빠/.test(`${title} ${tgt}`),
    lang: LANG.test(title) || undefined,
    io: indoorOutdoor(`${r.CODENAME} ${r.PLACE} ${title}`),
    // 예매·신청은 기관 링크, 없으면 서울문화포털 안내 화면
    url: safeUrl(r.ORG_LINK) || safeUrl(r.HMPG_ADDR), img: safeUrl(r.MAIN_IMG),
    days: weekdays(title),
    // 좌표가 서울 범위를 벗어나면(위경도 뒤바뀜 등) 버린다
    lat: lat > 37 && lat < 38 ? lat : null, lng: lng > 126 && lng < 128 ? lng : null,
    useFrom: isoDay(r.STRTDATE), useTo,
    rcptFrom: '', rcptTo: '',
    time: clean(r.PRO_TIME).slice(0, 60), tel: clean(r.INQUIRY),
    sum: sum.length > 160 ? sum.slice(0, 160).trim() + '…' : sum,
    open: why === 'open' || undefined,
    src: 'culture',
  };
}

// ---------- 관악구육아종합지원센터 교육행사(gwanak.mjs) ----------
// 어린이집 원장·교사 대상 연수, 현장학습 차량, 장난감 배달·월령 단계별 대여는 가족이 신청할 프로그램이 아니라 뺀다.
const GWANAK_NOT_FAMILY = /원장|교직원|보육\s*교사|교사\s*(?:연수|교육)|어린이집\s*(?:대상|안전|평가|컨설팅)|현장학습|차량|장난감\s*배달|\d\s*단계\s*\(|대강당|대여|대관/;
const kstMs = (s) => Date.parse(String(s).replace(' ', 'T') + ':00+09:00');
function gwanakStatus(r, now = Date.now()) {
  const d = r.detail ?? {};
  const from = d.rcptFrom ? kstMs(d.rcptFrom) : NaN, to = d.rcptTo ? kstMs(d.rcptTo) : NaN;
  // 목록이 마감·종료·행사중이라고 하면 캐시된 접수 시각보다 그것을 믿는다(12-01 Codex 리뷰)
  if (/마감|완료/.test(r.st)) return to > now ? '예약마감' : '접수종료';
  if (/종료|행사중/.test(r.st)) return '접수종료';
  if (from > now) return '접수예정';
  // 마감 여부는 매번 새로 읽는 목록 상태로만(상세는 12시간까지 묵힌 것이라)
  if (to > now) return /마감|완료/.test(r.st) ? '예약마감' : '접수중';
  if (to <= now) return '접수종료';
  return /접수중/.test(r.st) ? '접수중' : /마감|완료/.test(r.st) ? '예약마감' : /행사/.test(r.st) ? '접수종료' : '안내중';
}
function toGwanak(r, now = Date.now()) {
  const title = clean(r.title);
  if (!title || GWANAK_NOT_FAMILY.test(title)) return null;
  const d = r.detail ?? {};
  const useTo = isoDay(r.to) || isoDay(r.from);
  if (!useTo || useTo < TODAY) return null;
  const text = clean(d.text);
  // 나이는 제목에서 먼저, 없으면 상세 설명("대상: A팀 13~19개월")
  let age = ageRange(title);
  if (age.src !== 'num') { const a2 = ageRange(text); if (a2.src === 'num' || !age.src) age = a2; }
  const fee = clean(d.fee);
  return {
    id: `G${r.ri}`,
    t: title,
    cat: '육아종합지원센터', sub: title.match(/^\[([^\]]+)\]/)?.[1] || '교육행사',
    st: gwanakStatus(r, now),
    pay: fee || '안내 확인', free: /^무료/.test(fee),
    place: clean(d.place) || '관악구육아종합지원센터', gu: '관악구',
    tgt: (text.match(/대\s*상\s*:?\s*([^*]{2,60})/)?.[1] ?? '').trim(),
    aMin: age.min, aMax: age.max, aSrc: age.src,
    family: true, // 육아종합지원센터 프로그램은 보호자와 함께(부모-자녀·가족 참여)
    lang: LANG.test(title) || undefined,
    io: indoorOutdoor(`${d.place ?? ''} ${title}`) || '실내',
    url: `${GWANAK_BASE}reservationChildcareView.do?riIdx=${r.ri}`,
    // 사진·설명 글은 공공누리 표시가 없는 저작물이라 싣지 않는다(관악구 저작권정책, 12-01) — 사실 정보와 원래 페이지 링크만
    img: '',
    days: weekdays(title),
    // 관악가족행복센터(남부순환로 1491) — 공공예약 같은 주소 좌표
    lat: 37.48245, lng: 126.91644,
    useFrom: isoDay(r.from) || useTo, useTo,
    rcptFrom: d.rcptFrom ?? '', rcptTo: d.rcptTo ?? '',
    time: '', tel: clean(d.tel),
    capacity: d.capacity ?? undefined, applied: d.applied ?? undefined,
    method: clean(d.method) || undefined,
    sum: '',
    src: 'gwanak',
  };
}

// 출처가 다른 두 항목이 같은 행사인지: 앞의 [기관]·(요일) 꼬리표와 기호·띄어쓰기를 지운 제목이 같거나 한쪽이 다른 쪽을 품고,
// 같은 구이며 기간이 겹칠 때(12-01: 개도치 판화 공방, 과학교양 진로북토크 — 공공예약과 문화행사에 둘 다 있었음)
const normTitle = (s) => String(s).replace(/^(?:\s*[\[(【<][^\])】>]*[\])】>])+/, '').replace(/[^가-힣A-Za-z0-9]/g, '').toLowerCase();
function sameEvent(a, b) {
  if ((a.src ?? 'yeyak') === (b.src ?? 'yeyak') || a.gu !== b.gu) return false;
  const x = normTitle(a.t), y = normTitle(b.t);
  if (x.length < 6 || y.length < 6 || !(x === y || x.includes(y) || y.includes(x))) return false;
  return !(a.useTo && b.useFrom && a.useTo < b.useFrom) && !(b.useTo && a.useFrom && b.useTo < a.useFrom);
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
export { ageRange, groupOnly, indoorOutdoor, toProgram, toCulture, toGwanak, gwanakStatus, sameEvent, clean, weekdays, safeUrl };
async function main() {
  const offline = arg('offline');
  let rows, key = '';
  if (offline) rows = JSON.parse(fs.readFileSync(path.resolve(root, offline), 'utf8'));
  else {
    key = await getKey();
    if (!key) { console.error('[kids-yeyak] SEOUL_OPEN_DATA_KEY 가 없음 (환경변수나 금고에 넣어 주세요)'); process.exit(1); }
    rows = await fetchAll(key);
    fs.mkdirSync(path.join(root, 'data', 'raw'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data', 'raw', `${TODAY}.json`), JSON.stringify(rows));
    // 원본은 14일치만
    for (const f of fs.readdirSync(path.join(root, 'data', 'raw'))) {
      const d = f.replace(/^(kium|culture|gwanak|hub)-/, '').slice(0, 10);
      if (/^((kium|culture|gwanak|hub)-)?\d{4}-\d{2}-\d{2}\.json$/.test(f) && d < new Date(Date.now() + 9 * 3600000 - 14 * 86400000).toISOString().slice(0, 10)) fs.rmSync(path.join(root, 'data', 'raw', f));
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

  // 서울시 문화행사(공연·행사). 실패해도 전체는 계속, 지난번 것을 쓴다.
  const cultureRaw = path.join(root, 'data', 'raw', `culture-${rawDay}.json`);
  let culture = [];
  sources.culture = { at: nowStr };
  try {
    let cRows;
    if (offline) {
      if (!fs.existsSync(cultureRaw)) throw new Error(`오프라인인데 ${path.basename(cultureRaw)} 없음`);
      cRows = JSON.parse(fs.readFileSync(cultureRaw, 'utf8'));
      sources.culture.at = kstStr(fs.statSync(cultureRaw).mtimeMs);
    } else if (fs.existsSync(cultureRaw)) {
      // 문화행사는 전체를 훑느라 약 20번 요청 → 하루 한 번만 받고, 같은 날 다음 수집은 오늘 받은 원본을 쓴다
      cRows = JSON.parse(fs.readFileSync(cultureRaw, 'utf8'));
      sources.culture.at = kstStr(fs.statSync(cultureRaw).mtimeMs);
    } else {
      cRows = await fetchCulture(key);
      fs.writeFileSync(cultureRaw, JSON.stringify(cRows));
    }
    const bad = cRows.filter((r) => !cultureDatesOk(r)).length;
    const cs = new Set();
    culture = cRows.map(toCulture).filter((p) => p && !cs.has(p.id) && cs.add(p.id));
    if (!culture.length) throw new Error('아이·가족 행사 0건 — 응답이 이상할 수 있음');
    if (bad) sources.culture.bad = bad;
    console.log(`  문화행사: 안 끝난 ${cRows.length}건 중 아이·가족 ${culture.length}개${bad ? ` (날짜 이상 ${bad}건 뺌)` : ''}`);
  } catch (e) {
    console.error(`[kids-yeyak] 서울 문화행사 수집 실패: ${e.message} — 지난번 것을 씀`);
    culture = (prevOut?.programs ?? []).filter((p) => p.src === 'culture' && p.useTo >= TODAY);
    sources.culture = { at: prevOut?.sources?.culture?.at ?? '', stale: true };
  }
  // 관악구육아종합지원센터 교육행사. 실패해도 전체는 계속, 지난번 것을 쓴다.
  const gwanakRaw = path.join(root, 'data', 'raw', `gwanak-${rawDay}.json`);
  let gwanak = [];
  sources.gwanak = { at: nowStr };
  try {
    let gRows;
    if (offline) {
      if (!fs.existsSync(gwanakRaw)) throw new Error(`오프라인인데 ${path.basename(gwanakRaw)} 없음`);
      gRows = JSON.parse(fs.readFileSync(gwanakRaw, 'utf8'));
      sources.gwanak.at = kstStr(fs.statSync(gwanakRaw).mtimeMs);
    } else {
      const r = await fetchGwanak({ today: TODAY, cachePath: path.join(root, 'data', 'gwanak-detail.json') });
      gRows = r.rows;
      fs.writeFileSync(gwanakRaw, JSON.stringify(gRows));
      console.log(`  관악구육아종합지원센터 요청 ${r.requests}번 (진행·예정 ${gRows.length}건)`);
    }
    const gs = new Set();
    gwanak = gRows.map((r) => toGwanak(r)).filter((p) => p && !gs.has(p.id) && gs.add(p.id));
    console.log(`  관악구육아종합지원센터 프로그램 ${gwanak.length}개`);
  } catch (e) {
    console.error(`[kids-yeyak] 관악구육아종합지원센터 수집 실패: ${e.message} — 지난번 것을 씀`);
    gwanak = (prevOut?.programs ?? []).filter((p) => p.src === 'gwanak' && p.useTo >= TODAY);
    sources.gwanak = { at: prevOut?.sources?.gwanak?.at ?? '', stale: true };
  }
  programs.push(...gwanak);
  // 거점형 키움센터 프로그램(키움포털 공개 목록). 실패해도 전체는 계속, 지난번 것을 쓴다.
  const hubRaw = path.join(root, 'data', 'raw', `hub-${rawDay}.json`);
  let hub = [];
  sources.hub = { at: nowStr };
  try {
    let hRows;
    if (offline) {
      if (!fs.existsSync(hubRaw)) throw new Error(`오프라인인데 ${path.basename(hubRaw)} 없음`);
      hRows = JSON.parse(fs.readFileSync(hubRaw, 'utf8'));
      sources.hub.at = kstStr(fs.statSync(hubRaw).mtimeMs);
    } else {
      const r = await fetchHubPrograms();
      hRows = r.rows;
      fs.writeFileSync(hubRaw, JSON.stringify(hRows));
      console.log(`  거점형 키움센터 요청 ${r.requests}번 (접수예정·접수중 ${hRows.length}건)`);
    }
    hub = hRows.map(toHubProgram).filter(Boolean);
    console.log(`  거점형 키움센터 아이·가족 프로그램 ${hub.length}개`);
  } catch (e) {
    console.error(`[kids-yeyak] 거점형 키움센터 수집 실패: ${e.message} — 지난번 것을 씀`);
    hub = (prevOut?.programs ?? []).filter((p) => p.src === 'hub' && p.useTo >= TODAY);
    sources.hub = { at: prevOut?.sources?.hub?.at ?? '', stale: true };
  }
  programs.push(...hub);

  // 출처가 다른 같은 행사(공공예약에도 있는 문화행사)는 예약 쪽만 남긴다 — 접수 시각·예약 링크가 있는 쪽이 쓸모 있다.
  // 같은 출처 안의 같은 제목(키움의 시간대별 회차 등)은 건드리지 않는다.
  const before = culture.length;
  culture = culture.filter((c) => !programs.some((p) => sameEvent(p, c)));
  if (before > culture.length) console.log(`  문화행사 중 예약 쪽과 같은 행사 ${before - culture.length}개 뺌`);
  programs.push(...culture);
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
