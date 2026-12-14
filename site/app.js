(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  // 링크·이미지는 http(s)만(수집기에서도 거르지만 한 번 더)
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STATUS_ORDER = ['접수중', '접수예정', '안내중', '예약일시중지', '예약마감', '접수종료'];
  const DEFAULT_ST = ['접수중', '접수예정', '안내중'];
  const SIZES = [12, 24, 48, 96, 0];
  // 활동 종류 순서(수집기 kinds.mjs 와 같게)
  const KIND_ORDER = ['키즈카페·놀이터', '숲·자연·생태', '과학·코딩·메이커', '미술·만들기', '요리·베이킹', '음악·무용·공연', '몸놀이·운동', '역사·문화·박물관', '책·그림책', '외국어', '안전·생활·진로', '기타'];
  // 카드 윗줄: 활동 종류 둘까지
  const kindLabel = (p) => (p.kinds && p.kinds.length ? p.kinds.slice(0, 2).join(' · ') : p.sub);
  const DISTS = [2, 5, 10];
  const DAY = 86400000;

  let data = [];
  let favs = new Set();
  // 내 지점: 이 기기에만 저장(주소에 넣지 않아 공유 링크를 열어도 지워지지 않음)
  let myPlaces = new Set();
  let onlyMine = false; // "내 지점만"을 켠 채로 둘지 — 사용자가 직접 켜고 끌 때만 바뀐다
  // 지점 = 구 + 장소. 관악 센터는 방 이름이 장소에 붙어 와서 하나로 묶는다
  const ownKey = (p) => `${p.gu}|${p.src === 'gwanak' ? '관악구육아종합지원센터' : p.place}`;
  // 서울 공공예약의 키즈카페는 장소 칸에 주소가 오고 지점명은 제목에 있다. 키움 지점과 이름(띄어쓰기·괄호 설명 무시)이
  // 같거나 같은 자리(50m 안)면 그 지점으로, 없으면 제목을 지점명으로 쓴다.
  // _keys[0] 이 대표 키, 주소 키도 남겨 두어 예전에 저장한 것이 풀리지 않게 한다
  const branchName = (s) => s.normalize('NFKC').split('(')[0].replace(/\s/g, '');
  function setPlaceKeys(rows) {
    const branches = rows.filter((p) => p.src === 'kium');
    for (const p of rows) {
      const own = ownKey(p);
      p._keys = [own];
      if (p.src || !/^서울(특별)?시 /.test(p.place)) continue;
      const titled = /^서울형\s?키즈카페/.test(p.t);
      const b = branches.find((x) => x.gu === p.gu && titled && branchName(x.place) === branchName(p.t))
        || branches.find((x) => x.gu === p.gu && p.lat && p.lng && x.lat && x.lng && km(x, p) < 0.05);
      if (b) p._keys = [ownKey(b), own];
      else if (titled) p._keys = [`${p.gu}|${p.t.trim()}`, own];
    }
    // 주소 키는 같은 지점의 모든 줄(키움 포함)이 함께 가진다 — 주소로 저장해 둔 것도 지점 전체에 통하게
    const alias = new Map();
    for (const p of rows) if (p._keys.length > 1) alias.set(p._keys[0], (alias.get(p._keys[0]) || new Set()).add(p._keys[1]));
    for (const p of rows) if (alias.has(p._keys[0])) p._keys = [p._keys[0], ...alias.get(p._keys[0])];
  }
  const saved = (p) => p._keys.some((k) => myPlaces.has(k));
  const placeLabel = (k) => k.slice(k.indexOf('|') + 1);
  let geo = null; // 내 위치(주소·저장소에 남기지 않음)
  const st = {
    q: '', quick: new Set(), st: new Set(DEFAULT_ST), io: new Set(), free: '', with: new Set(), kind: new Set(), gu: new Set(),
    age: '', ageUnknown: true, open: true, when: '', dist: 0, from: '', sort: 'deadline', size: 24, page: 1, view: 'card',
    // 사진: 휴대폰은 기본으로 끔(포스터가 세로로 길어 목록이 너무 길어짐), 사용자가 바꾸면 기억
    img: !window.matchMedia('(max-width: 860px)').matches,
  };

  // ---------- 날짜(KST) ----------
  // KST 날짜 포매터는 매 행마다 생성하지 않고 재사용한다.
  const kstFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
  const kstDate = (d = new Date()) => kstFormatter.format(d);
  const addDays = (ymd, n) => kstDate(new Date(Date.parse(ymd + 'T12:00:00+09:00') + n * DAY));
  const dow = (ymd) => new Date(ymd + 'T12:00:00+09:00').getUTCDay();
  const parse = (s) => (s ? new Date(s.replace(' ', 'T') + (s.length <= 10 ? 'T00:00' : '') + ':00+09:00') : null);
  const md = (s) => (s ? `${+s.slice(5, 7)}/${+s.slice(8, 10)}` : '');
  const hm = (s) => (s && s.length > 10 && s.slice(11, 16) !== '00:00' ? ` ${s.slice(11, 16)}` : '');
  const dayDiff = (d) => Math.round((Date.parse(kstDate(d) + 'T00:00:00+09:00') - Date.parse(kstDate() + 'T00:00:00+09:00')) / DAY);
  function weekend(offsetWeeks) {
    const t = kstDate();
    const d = dow(t);
    const sat = d === 0 ? addDays(t, -1) : addDays(t, 6 - d);
    const a = addDays(sat, offsetWeeks * 7), b = addDays(a, 1);
    return [offsetWeeks === 0 && d === 0 ? t : a, b];
  }
  // 주중 = 월~금(공휴일은 따지지 않음). 오늘부터 금요일까지, 주말에는 다음 주 월~금
  function weekdayRange() {
    const t = kstDate();
    const d = dow(t);
    if (d >= 1 && d <= 5) return [t, addDays(t, 5 - d)];
    const mon = addDays(t, d === 0 ? 1 : 2);
    return [mon, addDays(mon, 4)];
  }
  const isWeekendToday = () => [0, 6].includes(dow(kstDate()));
  let rangeDay = null, ranges = {};
  function whenRange(w) {
    if (!w) return null;
    if (w === 'today' || w === 'weekday' || w === 'weekend' || w === 'nextweekend') {
      // 한국 날짜 기준으로 하루에 최대 3개 범위만 저장한다.
      const day = Math.floor((Date.now() + 9 * 3600000) / DAY);
      if (rangeDay !== day) { rangeDay = day; ranges = {}; }
      return ranges[w] ||= w === 'today' ? [kstDate(), kstDate()] : w === 'weekday' ? weekdayRange() : weekend(w === 'weekend' ? 0 : 1);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return [w, w];
    return null;
  }
  const whenLabel = (w) => {
    const r = whenRange(w);
    if (!r) return '';
    const span = r[0] === r[1] ? md(r[0]) : `${md(r[0])}~${md(r[1])}`;
    const name = { today: '오늘', weekday: isWeekendToday() ? '다음 주중' : '이번 주중', weekend: '이번 주말', nextweekend: '다음 주말' }[w];
    return name ? `${name} ${span}` : span;
  };

  // ---------- 상태 ----------
  // 자료는 하루 세 번 갱신이라, 그 사이 접수 시작·마감은 접수 시각으로 바로잡는다.
  // 접수예정 → 시작 시각이 지나면 접수중(11-30 Codex 리뷰: 접수예정만 그대로 남던 것), 마감 시각이 지나면 접수종료.
  function liveStatus(p, now = Date.now()) {
    if (p.st === '접수중' || p.st === '접수예정' || p.st === '안내중') {
      // 스냅샷 반영 시 파싱한 숫자를 재사용한다(1분마다 전체 날짜 재파싱 방지).
      if (p._to < now) return p.st === '안내중' ? '안내중' : '접수종료';
      if (p._from > now) return p.st === '안내중' ? '안내중' : '접수예정';
      if (p.st === '접수예정' && p._from) return '접수중';
    }
    return p.st;
  }
  // 상태를 지금 시각으로 다시 계산. 바뀐 게 있으면 true
  function refreshStatus() {
    const now = Date.now();
    let changed = false;
    for (const p of data) { const s = liveStatus(p, now); if (s !== p._st) { p._st = s; changed = true; } }
    return changed;
  }
  function badge(p) {
    const s = p._st;
    if (s === '접수예정') return { cls: 'soon', text: `${md(p.rcptFrom)}${hm(p.rcptFrom)} 접수 시작` };
    if (s === '접수중') {
      const to = parse(p.rcptTo);
      if (to) {
        const d = dayDiff(to);
        if (d <= 0) return { cls: 'hot', text: `오늘${hm(p.rcptTo)} 마감` };
        if (d <= 3) return { cls: 'hot', text: `마감 D-${d}` };
        if (d <= 365) return { cls: 'open', text: `접수중 · D-${d}` };
      }
      return { cls: 'open', text: '접수중' };
    }
    if (s === '안내중') return { cls: 'open', text: p.src === 'culture' ? '행사 안내' : '안내중' };
    return { cls: 'closed', text: s };
  }
  const fmtAge = (x) => (x < 3 && x % 1 ? `${Math.round(x * 12)}개월` : `${Math.round(x)}세`);
  function ageLabel(p) {
    if (p.aMin == null) return '';
    const pre = p.aSrc === 'word' ? '약 ' : '만 ';
    if (p.aMax >= 18 && p.aMin > 0) return `${pre}${fmtAge(p.aMin)} 이상`;
    if (p.aMin <= 0 && p.aMax < 18) return `${pre}${fmtAge(p.aMax)} 이하`;
    if (p.aMin <= 0 && p.aMax >= 18) return '';
    return `${pre}${fmtAge(p.aMin)}~${fmtAge(p.aMax)}`.replace(/세~(\d+)세/, '~$1세');
  }

  // ---------- 거리 ----------
  function km(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const guCenter = Object.create(null);
  function origin() {
    if (st.from === '@me') return geo;
    return guCenter[st.from] || null;
  }

  // ---------- 거르기 ----------
  const QUICK = {
    mine: { label: '📍 내 지점만', test: (p) => saved(p) },
    soon: { label: '마감 임박 (3일 안)', test: (p) => p._st === '접수중' && p._to - Date.now() <= 3 * DAY },
    opening: { label: '곧 접수 시작 (7일 안)', test: (p) => p._st === '접수예정' && p._from - Date.now() <= 7 * DAY },
    new: { label: '최근 접수 시작 (7일)', test: (p) => p._from <= Date.now() && Date.now() - p._from <= 7 * DAY },
    lang: { label: '원어민·외국어 수업', test: (p) => !!p.lang },
    culture: { label: '공연·행사', test: (p) => p.src === 'culture' },
    gwanak: { label: '관악 육아종합지원센터', test: (p) => p.src === 'gwanak' },
    hub: { label: '거점형 키움센터', test: (p) => p.src === 'hub' },
    fav: { label: '★ 찜한 것', test: (p) => favs.has(p.id) },
  };
  const GROUP_TEST = {
    quick: (v, p) => QUICK[v].test(p),
    st: (v, p) => p._st === v,
    io: (v, p) => (p.io || '').includes(v),
    free: (v, p) => !p.payUnknown && (v === 'free') === p.free,
    with: (v, p) => v === 'family' && p.family,
    kind: (v, p) => (p.kinds || []).includes(v),
    gu: (v, p) => p.gu === v,
  };
  function inGroup(g, p) {
    const sel = g === 'free' ? (st.free ? [st.free] : []) : [...st[g]];
    if (!sel.length) return true;
    // 빠른 조건·함께는 모두 만족(AND), 나머지는 하나라도(OR)
    return g === 'quick' || g === 'with' ? sel.every((v) => GROUP_TEST[g](v, p)) : sel.some((v) => GROUP_TEST[g](v, p));
  }
  function ageOk(p) {
    if (st.age === '') return true;
    if (p.aMin == null) return st.ageUnknown;
    const a = Number(st.age);
    return p.aMin < a + 1 && p.aMax >= a;
  }
  function whenOk(p) {
    const r = whenRange(st.when);
    if (!r) return true;
    const a = p.useFrom && p.useFrom > r[0] ? p.useFrom : r[0];
    const b = p.useTo && p.useTo < r[1] ? p.useTo : r[1];
    if (a > b) return false;
    // 제목에 운영 요일이 적혀 있으면(평일·주말·(토)·화~토) 고른 날 중 그 요일이 있어야 한다
    if (!p.days) return true;
    for (let d = a, i = 0; d <= b && i < 8; d = addDays(d, 1), i++) if (p.days.includes(dow(d))) return true;
    return false;
  }
  function distOk(p) {
    if (!st.dist) return true;
    const o = origin();
    if (!o) return true;
    return p._km != null && p._km <= st.dist;
  }
  function match(p, skip) {
    if (skip !== 'open' && !st.open && p.open) return false;
    for (const g of Object.keys(GROUP_TEST)) if (g !== skip && !inGroup(g, p)) return false;
    if (skip !== 'age' && !ageOk(p)) return false;
    if (skip !== 'when' && !whenOk(p)) return false;
    if (skip !== 'dist' && !distOk(p)) return false;
    if (st.q) {
      const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.every((w) => p._text.includes(w))) return false;
    }
    return true;
  }
  const BIG = 8.64e15;
  const rank = (p) => { const i = ['접수중', '접수예정', '안내중'].indexOf(p._st); return i < 0 ? 9 : i; };
  const byName = (a, b) => a.t.localeCompare(b.t, 'ko');
  const sorters = {
    deadline: (a, b) => rank(a) - rank(b) || (a._st === '접수예정' ? a._from - b._from : a._to - b._to) || byName(a, b),
    // 이미 접수가 열린 것 중 최근에 열린 순, 아직 안 열린 것은 그 뒤에 곧 열리는 순(11-30 Codex 리뷰: 먼 미래 접수가 맨 위였음)
    new: (a, b) => {
      const now = Date.now(), fa = a._from > now, fb = b._from > now;
      return (fa - fb) || (fa ? a._from - b._from : b._from - a._from) || byName(a, b);
    },
    use: (a, b) => (a._use - b._use) || byName(a, b),
    name: byName,
    near: (a, b) => ((a._km ?? BIG) - (b._km ?? BIG)) || byName(a, b),
  };

  // ---------- 저장 ----------
  // 나이는 0~18 정수 문자열만(잘못된 주소·저장값으로 결과가 0개가 되지 않게)
  const okAge = (v) => typeof v === 'string' && /^\d{1,2}$/.test(v) && +v <= 18;
  const LS = 'kidsYeyak.v1';
  function saveLocal() {
    try { localStorage.setItem(LS, JSON.stringify({ size: st.size, view: st.view, img: st.img, gu: [...st.gu], age: st.age, from: st.from === '@me' ? '' : st.from, favs: [...favs], places: [...myPlaces], mine: onlyMine })); } catch {}
  }
  function loadLocal() {
    try {
      const v = JSON.parse(localStorage.getItem(LS) || '{}');
      if (SIZES.includes(v.size)) st.size = v.size;
      if (v.view === 'list' || v.view === 'card') st.view = v.view;
      if (typeof v.img === 'boolean') st.img = v.img;
      if (Array.isArray(v.gu)) st.gu = new Set(v.gu);
      if (okAge(v.age)) st.age = v.age;
      if (typeof v.from === 'string') st.from = v.from;
      if (Array.isArray(v.favs)) favs = new Set(v.favs);
      if (Array.isArray(v.places)) myPlaces = new Set(v.places.filter((k) => typeof k === 'string'));
      onlyMine = v.mine === true && myPlaces.size > 0;
      if (onlyMine) st.quick.add('mine');
    } catch {}
  }
  const SETS = ['quick', 'io', 'with', 'kind', 'gu'];
  function toHash() {
    const p = new URLSearchParams();
    if (st.q) p.set('q', st.q);
    for (const k of SETS) if (st[k].size) p.set(k, [...st[k]].join(','));
    const stv = [...st.st].join(',');
    if (stv !== DEFAULT_ST.join(',')) p.set('st', stv || '-');
    if (st.free) p.set('free', st.free);
    if (st.age !== '') p.set('age', st.age);
    if (!st.ageUnknown) p.set('au', '0');
    if (!st.open) p.set('open', '0');
    if (st.when) p.set('when', st.when);
    // 내 위치 기준 거리는 주소에 남기지 않는다(받는 사람에겐 다른 위치가 됨)
    if (st.dist && st.from && st.from !== '@me') { p.set('dist', String(st.dist)); p.set('from', st.from); }
    if (st.sort !== 'deadline') p.set('sort', st.sort);
    p.set('size', String(st.size));
    if (st.page > 1) p.set('page', String(st.page));
    if (st.view !== 'card') p.set('view', st.view);
    const h = p.toString();
    if (location.hash.slice(1) !== h) history.replaceState(null, '', h ? `#${h}` : location.pathname);
  }
  function fromHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (![...p.keys()].length) return;
    st.q = p.get('q') || '';
    for (const k of SETS) st[k] = new Set(p.get(k) ? p.get(k).split(',') : []);
    st.quick = new Set([...st.quick].filter((v) => Object.hasOwn(QUICK, v)));
    st.st = p.has('st') ? new Set(p.get('st') === '-' ? [] : p.get('st').split(',')) : new Set(DEFAULT_ST);
    st.free = ['free', 'paid'].includes(p.get('free')) ? p.get('free') : '';
    st.age = okAge(p.get('age')) ? p.get('age') : '';
    st.ageUnknown = p.get('au') !== '0';
    st.open = p.get('open') !== '0';
    st.when = whenRange(p.get('when')) ? p.get('when') : '';
    // 거리는 기준 구와 함께 있을 때만(구 이름 확인은 자료를 읽은 뒤)
    const from = p.get('from') || '';
    st.dist = from && from !== '@me' && DISTS.includes(Number(p.get('dist'))) ? Number(p.get('dist')) : 0;
    if (st.dist) st.from = from;
    st.sort = Object.hasOwn(sorters, p.get('sort')) ? p.get('sort') : 'deadline';
    // size 가 없으면 Number(null)=0 이 "전체"가 되던 것 — 있을 때만 읽는다
    if (p.has('size')) { const size = Number(p.get('size')); if (SIZES.includes(size)) st.size = size; }
    st.page = Math.max(1, Number(p.get('page')) || 1);
    st.view = p.get('view') === 'list' ? 'list' : 'card';
  }

  // ---------- 필터 화면 ----------
  function countFor(g, v) {
    let n = 0;
    for (const p of data) if (match(p, g) && GROUP_TEST[g](v, p)) n++;
    return n;
  }
  function isOn(g, v) { return g === 'free' ? st.free === v : st[g].has(v); }
  function chip(g, v, label, n) {
    const on = isOn(g, v);
    return `<button type="button" class="chip${on ? ' on' : ''}${!n && !on ? ' zero' : ''}" data-g="${g}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}<span class="n">${n}</span></button>`;
  }
  // 칩을 다시 그리면 초점이 사라진다 — 누른 칩이 어느 것인지 기억했다가 새 칩에 돌려준다
  function focusKey() {
    const d = document.activeElement?.dataset;
    if (d?.v !== undefined && d.g && document.activeElement.classList.contains('chip')) return `.chip[data-g="${CSS.escape(d.g)}"][data-v="${CSS.escape(d.v)}"]`;
    if (d?.when) return `.chip[data-when="${CSS.escape(d.when)}"]`;
    if (d?.dist) return `.chip[data-dist="${CSS.escape(d.dist)}"]`;
    return document.activeElement?.id === 'from' ? '#from' : '';
  }
  function renderFacets() {
    const focused = focusKey();
    drawFacets();
    if (focused) $(focused)?.focus({ preventScroll: true });
  }
  function drawFacets() {
    $('#f-quick').innerHTML = Object.entries(QUICK).filter(([k]) => k !== 'mine' || myPlaces.size).map(([k, q]) => chip('quick', k, q.label, countFor('quick', k))).join('');

    const sts = STATUS_ORDER.filter((s) => data.some((p) => p._st === s) || st.st.has(s));
    $('#f-st').innerHTML = sts.map((s) => chip('st', s, s, countFor('st', s))).join('');

    $('#f-io').innerHTML = ['실내', '야외'].map((v) => chip('io', v, v, countFor('io', v))).join('');
    $('#f-free').innerHTML = chip('free', 'free', '무료', countFor('free', 'free')) + chip('free', 'paid', '유료', countFor('free', 'paid'))
      + chip('with', 'family', '보호자·가족 함께', countFor('with', 'family'));

    // 활동 종류: 순서는 고정(KIND_ORDER), 자료에 있는 것만
    const kinds = KIND_ORDER.filter((k) => data.some((p) => (p.kinds || []).includes(k)) || st.kind.has(k));
    $('#f-kind').innerHTML = kinds.map((k) => chip('kind', k, k, countFor('kind', k))).join('');

    const gus = [...new Set([...data.map((p) => p.gu), ...st.gu])].sort((a, b) => (a === '기타') - (b === '기타') || a.localeCompare(b, 'ko'));
    $('#f-gu').innerHTML = gus.map((g) => chip('gu', g, g, countFor('gu', g))).join('');
    $('#guAll').textContent = '지역 선택 지우기';
    $('#guAll').hidden = !st.gu.size;

    // 나이
    const ageSel = $('#age');
    if (ageSel.options.length === 1) {
      for (let a = 0; a <= 18; a++) ageSel.add(new Option(a === 0 ? '0세 (돌 전)' : a === 13 ? '13세 (중1 무렵)' : a === 16 ? '16세 (고1 무렵)' : `${a}세`, String(a)));
    }
    ageSel.value = st.age;
    $('#open').checked = st.open;
    $('#openN').textContent = `${data.filter((p) => p.open && match(p, 'open')).length}`;
    $('#ageUnknown').checked = st.ageUnknown;
    $('#ageUnknown').disabled = st.age === '';
    $('#ageUnknownN').textContent = `${data.filter((p) => p.aMin == null && match(p, 'age')).length}`;

    // 이용 날짜
    const whens = ['today', 'weekday', 'weekend', 'nextweekend'];
    $('#f-when').innerHTML = whens.map((w) => {
      const on = st.when === w;
      const saved = st.when; st.when = w; const n = data.filter((p) => match(p)).length; st.when = saved;
      return `<button type="button" class="chip${on ? ' on' : ''}" data-when="${w}" aria-pressed="${on}">${esc(whenLabel(w))}<span class="n">${n}</span></button>`;
    }).join('');
    $('#whenDate').value = /^\d{4}-/.test(st.when) ? st.when : '';
    $('#whenDate').min = kstDate();

    // 거리
    const guOpts = Object.keys(guCenter).sort((a, b) => a.localeCompare(b, 'ko'));
    const o = origin();
    $('#f-dist').innerHTML = `
      <div class="dist-from">
        <select id="from" aria-label="기준 위치">
          <option value="">기준 위치 고르기</option>
          <option value="@me"${st.from === '@me' ? ' selected' : ''}>📍 내 위치</option>
          ${guOpts.map((g) => `<option value="${esc(g)}"${st.from === g ? ' selected' : ''}>${esc(g)} 가운데</option>`).join('')}
        </select>
      </div>
      <div class="chips">${DISTS.map((d) => {
        const on = st.dist === d;
        let n = 0;
        if (o) for (const p of data) if (match(p, 'dist') && p._km != null && p._km <= d) n++;
        return `<button type="button" class="chip${on ? ' on' : ''}${o ? '' : ' zero'}" data-dist="${d}" aria-pressed="${on}" ${o ? '' : 'disabled'}>${d}km 안${o ? `<span class="n">${n}</span>` : ''}</button>`;
      }).join('')}</div>
      <p class="hint" id="geoMsg">${st.from === '@me' && !geo ? '위치를 확인하는 중…' : o ? '' : '기준 위치를 고르면 거리로 거르고 가까운 순으로 볼 수 있어요.'}</p>`;
    $('#sort').querySelector('option[value="near"]').disabled = !o;
  }

  // 검색·필터를 걸었을 때, 접수 상태 때문에 숨은 것이 있으면 알려 준다(예: 서울식물원 리스 만들기는 예약마감이라 안 보였음)
  function renderHidden(shownN) {
    const box = $('#hiddenNote');
    const filtered = st.q || st.quick.size || st.kind.size || st.gu.size || st.io.size || st.with.size || st.free || st.age !== '' || st.when || st.dist;
    const hidden = data.filter((p) => match(p, 'st') && !st.st.has(p._st));
    if (!filtered || !hidden.length) { box.innerHTML = ''; return; }
    const by = {};
    for (const p of hidden) by[p._st] = (by[p._st] || 0) + 1;
    const what = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} ${n}`).join(' · ');
    box.innerHTML = `<span>접수 상태 때문에 숨은 것 ${hidden.length}개 (${what})</span> <button type="button" class="link" id="showHidden">함께 보기</button>`;
  }
  function renderActive() {
    const tags = [];
    const add = (g, v, label) => tags.push(`<button type="button" class="tag" data-g="${g}" data-v="${esc(v)}">${esc(label)} <span aria-hidden="true">×</span><span class="sr">필터 해제</span></button>`);
    if (st.q) add('q', '', `“${st.q}”`);
    for (const v of st.quick) add('quick', v, QUICK[v].label);
    if (st.age !== '') add('age', '', `만 ${st.age}세${st.ageUnknown ? '' : ' (나이 적힌 것만)'}`);
    if (st.when) add('when', '', whenLabel(st.when));
    if (st.dist && origin()) add('dist', '', `${st.from === '@me' ? '내 위치' : st.from}에서 ${st.dist}km`);
    for (const v of st.io) add('io', v, v);
    if (st.free) add('free', st.free, st.free === 'free' ? '무료' : '유료');
    if (st.with.size) add('with', 'family', '보호자·가족 함께');
    for (const s of st.kind) add('kind', s, s);
    for (const g of st.gu) add('gu', g, g);
    $('#activeFilters').innerHTML = tags.join('');
    const n = tags.length + ([...st.st].join(',') !== DEFAULT_ST.join(',') ? 1 : 0);
    $('#activeCount').textContent = n ? `(${n})` : '';
  }

  // ---------- 내 지점 ----------
  let placeKeys = new Map(); // 화면에 보이는 이름 → 지점 키(자료에 있는 것만)
  // 내용이 같으면 다시 쓰지 않는다 — 주기적 갱신 때 열린 자동완성·칩 초점이 사라지지 않게
  const lastHtml = {};
  const setHtml = (sel, html) => { if (lastHtml[sel] !== html) $(sel).innerHTML = lastHtml[sel] = html; };
  function renderPlaces() {
    const all = [...new Set(data.map((p) => p._keys[0]))];
    placeKeys = new Map(all.map((k) => [`${placeLabel(k)} (${k.slice(0, k.indexOf('|'))})`, k]));
    setHtml('#placeList', [...placeKeys.keys()].sort((a, b) => a.localeCompare(b, 'ko')).map((n) => `<option value="${esc(n)}"></option>`).join(''));
    setHtml('#myPlaces', [...myPlaces].map((k) => `<button type="button" class="chip on" data-pin="${esc(k)}" aria-label="${esc(placeLabel(k))} 저장 해제">${esc(placeLabel(k))} ×</button>`).join(''));
  }
  function setPlaces(keys, on) {
    for (const k of keys) on ? myPlaces.add(k) : myPlaces.delete(k);
    if (!myPlaces.size) { st.quick.delete('mine'); onlyMine = false; }
    render();
  }
  // 누른 뒤 화면을 다시 그리면 초점이 사라지므로 같은 자리(없으면 가까운 곳)로 돌려준다
  function onPin(btn) {
    const { pin, pid } = btn.dataset;
    const p = pid && data.find((x) => x.id === pid);
    if (p) setPlaces(saved(p) ? p._keys : [p._keys[0]], !saved(p));
    else setPlaces([pin], false);
    const next = p ? $(`.pin[data-pid="${CSS.escape(pid)}"]`) : $('#myPlaces button');
    (next || $(p ? '#items a, #emptyReset' : '#placeAdd'))?.focus({ preventScroll: true });
  }
  function pinBtn(p) {
    const on = saved(p);
    return `<button type="button" class="link small pin" data-pin="${esc(p._keys[0])}" data-pid="${esc(p.id)}" aria-pressed="${on}">${on ? '📍 내 지점' : '+ 지점 저장'}</button>`;
  }
  // 목록에서 고르면 바로 저장(휴대폰은 change 가 늦게 올 수 있어 input 으로도 받는다)
  function addTyped(input) {
    const k = placeKeys.get(input.value);
    if (!k) return;
    input.value = '';
    setPlaces([k], true);
  }

  // ---------- 결과 ----------
  // 신청/정원(키움포털 키즈카페 프로그램만 있음)
  function capRow(p) {
    if (!p.capacity) return '';
    const full = p.applied >= p.capacity;
    return `<div><dt>신청</dt><dd class="${full ? 'full' : ''}">${p.applied}/${p.capacity}명${full ? ' · 정원 참(대기 가능 여부는 예약 화면에서)' : ''}</dd></div>`;
  }
  // ---------- 접수 시작 알림(캘린더) ----------
  // 서버 없이: 휴대폰 캘린더 일정 파일(.ics, 하루 전·10분 전 알림) 또는 구글 캘린더 등록 화면
  const remindable = (p) => p._st === '접수예정' && p._from > Date.now() + 60000;
  function remindBtn(p, small) {
    if (!remindable(p)) return '';
    return `<span class="remind-wrap"><button type="button" class="remind${small ? ' small' : ''}" data-remind="${esc(p.id)}" aria-expanded="false">🔔${small ? '<span class="sr">' : ' '}접수 알림${small ? '</span>' : ''}</button></span>`;
  }
  const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  // 일정 파일 글자: 역슬래시·쌍반점·쉼표는 앞에 역슬래시, 줄바꿈은 \n 두 글자로
  const icsText = (s) => String(s ?? '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
  // 한 줄 75바이트 넘으면 접기(RFC 5545)
  function fold(line) {
    const enc = new TextEncoder();
    const out = [];
    let cur = '';
    for (const ch of line) {
      if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
      cur += ch;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  function icsFor(p) {
    const start = p._from;
    const url = safeUrl(p.url) || location.href.split('#')[0];
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//kids-yeyak//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${p.id}-rcpt@kids-yeyak`, `DTSTAMP:${utc(Date.now())}`,
      `DTSTART:${utc(start)}`, `DTEND:${utc(start + 20 * 60000)}`,
      `SUMMARY:${icsText(`[접수 시작] ${p.t}`)}`,
      `LOCATION:${icsText(`${p.gu} ${p.place}`)}`,
      `URL:${url}`,
      `DESCRIPTION:${icsText(`${md(p.rcptFrom)}${hm(p.rcptFrom)} 접수 시작 (선착순일 수 있어요)\n이용 ${p.useFrom}${p.useTo && p.useTo !== p.useFrom ? ` ~ ${p.useTo}` : ''}\n예약: ${url}\n아이랑 서울 공공예약에서 추가`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-P1D', `DESCRIPTION:${icsText(`내일 접수 시작: ${p.t}`)}`, 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT10M', `DESCRIPTION:${icsText(`10분 뒤 접수 시작: ${p.t}`)}`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ];
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  function googleUrl(p) {
    const q = new URLSearchParams({
      action: 'TEMPLATE', text: `[접수 시작] ${p.t}`,
      dates: `${utc(p._from)}/${utc(p._from + 20 * 60000)}`,
      details: `${md(p.rcptFrom)}${hm(p.rcptFrom)} 접수 시작\n예약: ${safeUrl(p.url)}`,
      location: `${p.gu} ${p.place}`,
    });
    return `https://calendar.google.com/calendar/render?${q}`;
  }
  const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function saveIcs(p) {
    const blob = new Blob([icsFor(p)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // 아이폰은 일정 파일을 열면 바로 "캘린더에 추가" 화면이 뜬다. 그 밖은 파일로 받아 캘린더로 연다.
    if (!isApple) a.download = `접수알림-${p.id}.ics`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function closeRemind() {
    document.querySelectorAll('.remind-menu').forEach((m) => m.remove());
    document.querySelectorAll('.remind[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  function openRemind(btn) {
    const p = data.find((x) => x.id === btn.dataset.remind);
    const wasOpen = btn.getAttribute('aria-expanded') === 'true';
    closeRemind();
    if (!p || wasOpen) return;
    btn.setAttribute('aria-expanded', 'true');
    btn.insertAdjacentHTML('afterend', `<div class="remind-menu" role="menu">
      <p class="remind-when">${esc(md(p.rcptFrom))}${esc(hm(p.rcptFrom))} 접수 시작 · 하루 전과 10분 전에 알려 줘요</p>
      <button type="button" role="menuitem" data-ics="${esc(p.id)}">${isApple ? '아이폰 캘린더에 추가' : '휴대폰 캘린더에 추가 (.ics)'}</button>
      <a role="menuitem" href="${esc(googleUrl(p))}" target="_blank" rel="noopener noreferrer">구글 캘린더에 추가 ↗</a>
    </div>`);
  }

  // 서울 공공예약은 목록 상태만 준다 — 날짜·회차별 남은 자리는 API에 없어서 "접수중"이어도 원하는 날은 마감일 수 있다(12-02, 서울식물원 사례)
  const seatNote = (p) => !p.src && (p._st === '접수중' || p._st === '접수예정') ? '날짜별 남은 자리는 공식 예약에서 확인' : '';
  function seatRow(p) {
    const n = seatNote(p);
    return n ? `<p class="seatnote">ⓘ ${n}</p>` : ''; // 휴대폰 간단 카드는 dl 셋째 줄부터 숨기니 dl 밖에 둔다
  }
  function card(p) {
    const b = badge(p);
    const period = p.useFrom === p.useTo ? md(p.useFrom) : `${md(p.useFrom)} ~ ${md(p.useTo)}`;
    // 문화행사는 접수 시각을 주지 않는다 — 예매·신청은 각 기관 안내에서
    const rcpt = p.rcptFrom ? `${md(p.rcptFrom)}${hm(p.rcptFrom)} ~ ${md(p.rcptTo)}${hm(p.rcptTo)}` : p.src === 'culture' ? '각 기관·예매처 안내' : '';
    const goText = p.src === 'culture' ? '행사·예매 안내 ↗' : '예약 화면으로 ↗';
    const age = ageLabel(p);
    const tags = [
      age && `<span class="age${p.aSrc === 'word' ? ' guess' : ''}" title="${p.aSrc === 'word' ? '설명의 낱말로 짐작한 나이' : '설명에 적힌 나이'}">${esc(age)}</span>`,
      p.open && '<span class="tagx open">대상 제한 없음</span>',
      p.io && `<span class="tagx">${esc(p.io)}</span>`,
      p.family && '<span class="tagx">보호자 함께</span>',
      p.src === 'kium' && '<span class="tagx">키즈카페 프로그램</span>',
      p.src === 'culture' && '<span class="tagx">서울시 문화행사</span>',
      p.src === 'gwanak' && '<span class="tagx">관악구육아종합지원센터</span>',
      p.src === 'hub' && '<span class="tagx">거점형 키움센터</span>',
      p.lang && '<span class="tagx">원어민·외국어</span>',
      p._km != null && origin() ? `<span class="tagx">${p._km < 1 ? `${Math.round(p._km * 1000)}m` : `${p._km.toFixed(1)}km`}</span>` : '',
    ].filter(Boolean).join('');
    const fav = favs.has(p.id);
    const star = `<button type="button" class="fav${fav ? ' on' : ''}" data-fav="${esc(p.id)}" aria-pressed="${fav}" title="${fav ? '찜 해제' : '찜하기'}">${fav ? '★' : '☆'}<span class="sr">찜</span></button>`;
    if (st.view === 'list') {
      return `<article class="row">
        <span class="badge ${b.cls}">${esc(b.text)}</span>
        <div class="row-main">
          <a class="title" href="${esc(safeUrl(p.url) || '#')}" target="_blank" rel="noopener noreferrer">${esc(p.t)}</a>
          <div class="meta">${esc(p.gu)} · ${esc(p.place)} ${pinBtn(p)} · ${esc(kindLabel(p))} · ${p.free ? '무료' : esc(p.pay)} ${tags}</div>
        </div>
        <div class="row-dates"><span>${p.src === 'culture' ? '예매' : '접수'} ${esc(rcpt)}</span><span>이용 ${esc(period)}</span>${seatNote(p) ? '<span class="seatnote">남은 자리는 공식 예약에서</span>' : ''}</div>
        ${remindBtn(p, true)}${star}
      </article>`;
    }
    if (!st.img) {
      return `<article class="card compact">
      <div class="card-top"><span class="badge ${b.cls}">${esc(b.text)}</span>${star}</div>
      <div class="body">
        <div class="kicker">${esc(kindLabel(p))} · ${esc(p.gu)}</div>
        <h3><a href="${esc(safeUrl(p.url) || '#')}" target="_blank" rel="noopener noreferrer">${esc(p.t)}</a></h3>
        <p class="place">${esc(p.place)} ${pinBtn(p)}</p>
        <div class="ages">${tags}</div>
        <dl>
          <div><dt>${p.src === 'culture' ? '예매' : '접수'}</dt><dd>${esc(rcpt) || '-'}</dd></div>
          <div><dt>이용</dt><dd>${esc(period)}${p.time ? ` · ${esc(p.time)}` : ''}</dd></div>
          ${capRow(p)}
          <div><dt>비용</dt><dd class="${p.free ? 'free' : ''}">${p.free ? '무료' : esc(p.pay)}</dd></div>
        </dl>${seatRow(p)}
        <div class="actions">${remindBtn(p)}
        <a class="go" href="${esc(safeUrl(p.url) || '#')}" target="_blank" rel="noopener noreferrer">${goText}</a></div>
      </div>
    </article>`;
    }
    const img = safeUrl(p.img) ? `<img src="${esc(safeUrl(p.img))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('noimg');this.remove()">` : '';
    const more = p.sum ? `<details><summary>내용 보기</summary><p>${esc(p.sum)}</p></details>` : '';
    return `<article class="card">
      <div class="thumb${safeUrl(p.img) ? '' : ' noimg'}">${img}<span class="badge ${b.cls}">${esc(b.text)}</span>${star}</div>
      <div class="body">
        <div class="kicker">${esc(kindLabel(p))} · ${esc(p.gu)}</div>
        <h3><a href="${esc(safeUrl(p.url) || '#')}" target="_blank" rel="noopener noreferrer">${esc(p.t)}</a></h3>
        <p class="place">${esc(p.place)} ${pinBtn(p)}</p>
        <div class="ages">${tags}</div>
        <dl>
          <div><dt>${p.src === 'culture' ? '예매' : '접수'}</dt><dd>${esc(rcpt) || '-'}</dd></div>
          <div><dt>이용</dt><dd>${esc(period)}${p.time ? ` · ${esc(p.time)}` : ''}</dd></div>
          ${capRow(p)}
          <div><dt>대상</dt><dd>${esc(p.tgt || '-')}</dd></div>
          <div><dt>비용</dt><dd class="${p.free ? 'free' : ''}">${p.free ? '무료' : esc(p.pay)}</dd></div>
        </dl>${seatRow(p)}
        ${more}
        <div class="actions">${remindBtn(p)}
        <a class="go" href="${esc(safeUrl(p.url) || '#')}" target="_blank" rel="noopener noreferrer">${goText}</a></div>
      </div>
    </article>`;
  }

  function renderPager(pages) {
    if (pages <= 1) { $('#pager').innerHTML = ''; return; }
    const cur = st.page;
    const list = [...new Set([1, pages, cur - 2, cur - 1, cur, cur + 1, cur + 2].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
    let html = `<button type="button" data-page="${cur - 1}" ${cur === 1 ? 'disabled' : ''}>이전</button>`;
    let prev = 0;
    for (const n of list) {
      if (n - prev > 1) html += '<span class="gap">…</span>';
      html += `<button type="button" data-page="${n}" ${n === cur ? 'aria-current="page" class="cur"' : ''}>${n}</button>`;
      prev = n;
    }
    html += `<button type="button" data-page="${cur + 1}" ${cur === pages ? 'disabled' : ''}>다음</button>`;
    $('#pager').innerHTML = html;
  }

  function render() {
    refreshStatus();
    const o = origin();
    for (const p of data) p._km = o && p.lat && p.lng ? km(o, p) : null;
    if (st.sort === 'near' && !o) st.sort = 'deadline';
    const list = data.filter((p) => match(p)).sort(sorters[st.sort]);
    const size = st.size || list.length || 1;
    const pages = Math.max(1, Math.ceil(list.length / size));
    if (st.page > pages) st.page = pages;
    const start = (st.page - 1) * size;
    const shown = list.slice(start, start + size);
    $('#applyMobile').textContent = list.length ? `${list.length.toLocaleString()}개 결과 보기` : '결과 없음 · 닫기';
    $('#count').innerHTML = list.length ? `<strong>${list.length.toLocaleString()}개</strong>${pages > 1 ? ` 중 ${start + 1}~${start + shown.length}` : ''}` : '';
    $('#items').className = st.view === 'list' ? 'items list' : 'items grid';
    $('#items').innerHTML = shown.length
      ? shown.map(card).join('')
      : `<div class="empty"><p>조건에 맞는 프로그램이 없어요.</p><button type="button" class="primary" id="emptyReset">필터 모두 지우기</button></div>`;
    renderPager(pages);
    renderFacets();
    renderPlaces();
    renderActive();
    renderHidden(list.length);
    if (!qTimer) $('#q').value = st.q;
    $('#sort').value = st.sort;
    $('#size').value = String(st.size);
    $('#showImg').checked = st.img;
    $('#showImg').disabled = st.view === 'list';
    document.querySelectorAll('.view button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
    toHash();
    saveLocal();
  }
  const update = () => { st.page = 1; render(); };

  function clearTag(g, v) {
    if (g === 'quick' && v === 'mine') onlyMine = false;
    if (g === 'q') st.q = '';
    else if (g === 'age') st.age = '';
    else if (g === 'when') st.when = '';
    else if (g === 'dist') st.dist = 0;
    else if (g === 'free') st.free = '';
    else st[g].delete(v);
    update();
  }
  function toggle(g, v) {
    if (g === 'free') st.free = st.free === v ? '' : v;
    else st[g].has(v) ? st[g].delete(v) : st[g].add(v);
    if (g === 'quick' && v === 'mine') onlyMine = st.quick.has('mine');
    update();
  }
  function resetAll() {
    onlyMine = false; // 저장한 지점 목록은 남긴다
    Object.assign(st, { q: '', quick: new Set(), st: new Set(DEFAULT_ST), io: new Set(), free: '', with: new Set(), kind: new Set(), gu: new Set(), age: '', ageUnknown: true, open: true, when: '', dist: 0 });
    update();
  }
  function useMyLocation() {
    if (!navigator.geolocation) { st.from = ''; render(); $('#geoMsg').textContent = '이 브라우저는 위치를 지원하지 않아요. 구를 골라 주세요.'; return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => { geo = { lat: pos.coords.latitude, lng: pos.coords.longitude }; if (!st.dist) st.dist = 5; update(); },
      () => { st.from = ''; render(); $('#geoMsg').textContent = '위치를 쓸 수 없어요. 구를 골라 주세요.'; },
      { timeout: 10000, maximumAge: 600000 },
    );
  }

  // ---------- 이벤트 ----------
  document.addEventListener('click', (e) => {
    const tag = e.target.closest('.tag');
    if (tag) return clearTag(tag.dataset.g, tag.dataset.v);
    const c = e.target.closest('.chip[data-g]');
    if (c) return toggle(c.dataset.g, c.dataset.v);
    const w = e.target.closest('.chip[data-when]');
    if (w) { st.when = st.when === w.dataset.when ? '' : w.dataset.when; return update(); }
    const d = e.target.closest('.chip[data-dist]');
    if (d && !d.disabled) { const v = Number(d.dataset.dist); st.dist = st.dist === v ? 0 : v; return update(); }
    const pin = e.target.closest('[data-pin]');
    if (pin) return onPin(pin);
    const rb = e.target.closest('.remind');
    if (rb) return openRemind(rb);
    const ic = e.target.closest('[data-ics]');
    if (ic) { const p = data.find((x) => x.id === ic.dataset.ics); if (p) saveIcs(p); return closeRemind(); }
    if (!e.target.closest('.remind-menu')) closeRemind();
    const f = e.target.closest('.fav');
    if (f) {
      const id = f.dataset.fav;
      favs.has(id) ? favs.delete(id) : favs.add(id);
      if (st.quick.has('fav')) return render();
      f.classList.toggle('on', favs.has(id)); f.textContent = favs.has(id) ? '★' : '☆'; f.setAttribute('aria-pressed', String(favs.has(id)));
      saveLocal(); renderFacets();
      return;
    }
    const pg = e.target.closest('#pager button[data-page]');
    if (pg && !pg.disabled) { st.page = Number(pg.dataset.page); render(); $('.toolbar').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const v = e.target.closest('.view button');
    if (v) { st.view = v.dataset.view; render(); return; }
    if (e.target.closest('#showHidden')) { for (const p of data) st.st.add(p._st); return update(); }
    if (e.target.closest('#reset, #emptyReset')) return resetAll();
    if (e.target.closest('#guAll')) { st.gu.clear(); return update(); }
    if (e.target.closest('#openFilters')) return openFilters();
    if (e.target.closest('#closeFilters, #applyMobile')) closeFilters();
  });
  // 휴대폰 필터 창은 대화상자처럼: 열려 있는 동안 뒤쪽은 누르거나 초점이 갈 수 없고, Tab 은 창 안에서 돈다
  function setModal(on) {
    document.body.classList.toggle('show-filters', on);
    const box = $('#filters');
    if (on) { box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); } else { box.removeAttribute('role'); box.removeAttribute('aria-modal'); }
    for (const sel of ['.top', '.results']) $(sel).inert = on;
  }
  function openFilters() {
    setModal(true);
    $('#closeFilters').focus();
  }
  function trapTab(e) {
    if (e.key !== 'Tab' || !document.body.classList.contains('show-filters')) return;
    const items = [...$('#filters').querySelectorAll('button, select, input')].filter((el) => !el.disabled && el.getClientRects().length);
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    if (at < 0 || (e.shiftKey ? at === 0 : at === items.length - 1)) { e.preventDefault(); items[e.shiftKey ? items.length - 1 : 0].focus(); }
  }
  // 휴대폰 필터 창을 닫으면 결과 위로, 초점은 "필터" 버튼으로 돌려준다
  function closeFilters() {
    if (!document.body.classList.contains('show-filters')) return;
    setModal(false);
    $('.toolbar').scrollIntoView({ block: 'start' });
    $('#openFilters').focus({ preventScroll: true });
  }
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'placeAdd') return addTyped(t);
    if (t.id === 'age') { st.age = t.value; return update(); }
    if (t.id === 'open') { st.open = t.checked; return update(); }
    if (t.id === 'ageUnknown') { st.ageUnknown = t.checked; return update(); }
    if (t.id === 'whenDate') { st.when = t.value || ''; return update(); }
    if (t.id === 'from') {
      st.from = t.value;
      if (!st.from) { st.dist = 0; return update(); }
      if (st.from === '@me') { render(); return useMyLocation(); }
      if (!st.dist) st.dist = 5;
      return update();
    }
    if (t.id === 'showImg') { st.img = t.checked; return render(); }
    if (t.id === 'sort') { st.sort = t.value; return update(); }
    if (t.id === 'size') {
      const first = (st.page - 1) * (st.size || Infinity);
      st.size = Number(t.value);
      st.page = st.size && Number.isFinite(first) ? Math.floor(first / st.size) + 1 : 1;
      render();
    }
  });
  $('#placeAdd').addEventListener('input', (e) => addTyped(e.target));
  let qTimer;
  $('#q').addEventListener('input', (e) => {
    st.q = e.target.value.trim();
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { qTimer = null; update(); }, 200);
  });
  // 주소·저장소에서 온 값 중 자료에 없는 것은 버린다(잘못된 값 하나로 결과 0개가 되지 않게)
  function sanitize() {
    if (!data.length) return;
    const gus = new Set(data.map((p) => p.gu));
    st.gu = new Set([...st.gu].filter((g) => gus.has(g)));
    if (!myPlaces.size) st.quick.delete('mine');
    st.kind = new Set([...st.kind].filter((k) => KIND_ORDER.includes(k)));
    st.io = new Set([...st.io].filter((v) => v === '실내' || v === '야외'));
    st.with = new Set([...st.with].filter((v) => v === 'family'));
    st.st = new Set([...st.st].filter((v) => STATUS_ORDER.includes(v)));
    if (st.from && st.from !== '@me' && !guCenter[st.from]) { st.from = ''; st.dist = 0; }
  }
  window.addEventListener('hashchange', () => { fromHash(); sanitize(); render(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeRemind(); closeFilters(); } trapTab(e); });
  // 창을 넓히면(가로 보기) 필터가 옆에 늘 보이므로 대화상자 상태를 푼다
  window.matchMedia('(max-width: 860px)').addEventListener?.('change', (e) => { if (!e.matches) closeFilters(); });


  // ---------- 목록 최신성 확인 ----------
  const POLL_MS = 5 * 60000, RETURN_MS = 60000, TIMEOUT_MS = 15000;
  let shownDay = kstDate(), snapshot = null, validators = {}, inFlight = false;
  let lastAttemptAt = null, lastCheckedAt = null, appliedAt = null, failures = 0, retryAt = 0;
  const stamp = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
  function showRefreshInfo() {
    const parts = [];
    if (appliedAt != null) parts.push('화면 자료 반영 ' + stamp(appliedAt));
    if (lastCheckedAt != null) parts.push('마지막 확인 ' + stamp(lastCheckedAt));
    if (failures) parts.push(snapshot !== null ? '최신 확인 실패 · 이전 자료 표시 중' : '목록 확인 실패 · 자동 재시도');
    $('#refreshInfo').textContent = parts.length ? ' · ' + parts.join(' · ') : ' · 자료 확인 중';
  }
  function prepareSnapshot(j) {
    if (!j || typeof j.updatedAt !== 'string' || !j.updatedAt || !Array.isArray(j.programs) ||
        (j.sources != null && (typeof j.sources !== 'object' || Array.isArray(j.sources)))) {
      throw new Error('invalid programs snapshot');
    }
    const next = j.programs.map((p) => {
      if (!p || ['id', 't', 'gu', 'st'].some((k) => typeof p[k] !== 'string' || !p[k]) ||
          ['rcptFrom', 'rcptTo', 'useFrom', 'useTo'].some((k) => p[k] != null && typeof p[k] !== 'string') ||
          (p.kinds != null && (!Array.isArray(p.kinds) || p.kinds.some((k) => typeof k !== 'string'))) ||
          (p.days != null && !Array.isArray(p.days)) || (p.io != null && typeof p.io !== 'string')) {
        throw new Error('invalid program row');
      }
      const to = parse(p.rcptTo), from = parse(p.rcptFrom), use = parse(p.useFrom);
      return {
        ...p, _st: '', _to: to && Number.isFinite(+to) ? +to : BIG,
        _from: from && Number.isFinite(+from) ? +from : 0,
        _use: use && Number.isFinite(+use) ? +use : BIG,
        _text: `${p.t} ${p.place} ${p.sub} ${(p.kinds || []).join(' ')} ${p.cat} ${p.gu} ${p.tgt} ${p.sum}`.toLowerCase(),
      };
    });
    const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    setPlaceKeys(next);
    const byGu = Object.create(null), centers = Object.create(null);
    for (const p of next) if (p.lat && p.lng && p.gu !== '기타') (byGu[p.gu] ||= []).push(p);
    for (const [g, ps] of Object.entries(byGu)) centers[g] = { lat: med(ps.map((p) => p.lat)), lng: med(ps.map((p) => p.lng)) };
    const src = j.sources || {};
    const NAMES = { seoul: '서울시 공공예약', kium: '키즈카페 프로그램', culture: '서울시 문화행사', gwanak: '관악구육아종합지원센터', hub: '거점형 키움센터' };
    const stale = Object.keys(NAMES).filter((k) => src[k] && src[k].stale);
    let collected = '서울시 공공예약 수집 ' + j.updatedAt;
    if (stale.length) collected += ` (${stale.map((k) => `${NAMES[k]} 자료는 ${src[k].at || '이전'} 수집분`).join(', ')})`;
    const counts = { seoul: 0, kium: 0, culture: 0, gwanak: 0, hub: 0 };
    for (const p of next) counts[Object.prototype.hasOwnProperty.call(counts, p.src) ? p.src : 'seoul']++;
    const sourceTimes = Object.keys(NAMES).filter((k) => src[k] || counts[k])
      .map((k) => `${NAMES[k]} ${counts[k]}개 · ${src[k] && src[k].at ? `${src[k].at} 수집` : '수집 시각 모름'}${src[k] && src[k].stale ? '(지난번 자료)' : ''}`).join(' / ');
    return { next, centers, collected, sourceTimes };
  }
  function applySnapshot(prepared) {
    const oldData = data, oldCenters = { ...guCenter };
    const oldUpdated = $('#updated').textContent, oldSrc = $('#srcTimes').textContent;
    const oldState = { ...st };
    try {
      data = prepared.next;
      const selectedCenter = st.from && guCenter[st.from];
      for (const g of Object.keys(guCenter)) delete guCenter[g];
      Object.assign(guCenter, prepared.centers);
      if (selectedCenter && !guCenter[st.from]) guCenter[st.from] = selectedCenter;
      // 최초만 잘못된 주소 필터를 정리한다. 이후 자료가 0건이어도 선택을 유지한다.
      if (snapshot === null) sanitize();
      $('#updated').textContent = prepared.collected;
      $('#srcTimes').textContent = prepared.sourceTimes;
      render();
      shownDay = kstDate();
    } catch (err) {
      data = oldData;
      for (const g of Object.keys(guCenter)) delete guCenter[g];
      Object.assign(guCenter, oldCenters);
      Object.assign(st, oldState);
      $('#updated').textContent = oldUpdated;
      $('#srcTimes').textContent = oldSrc;
      if (snapshot !== null) render();
      throw err;
    }
  }
  function refreshClock() {
    if (snapshot === null || document.hidden) return;
    const day = kstDate();
    if (refreshStatus() || day !== shownDay) { shownDay = day; render(); }
  }
  async function refreshPrograms(minAge = POLL_MS) {
    const now = Date.now();
    if (document.hidden || inFlight ||
        (failures ? now < retryAt : lastAttemptAt != null && now - lastAttemptAt < minAge)) return;
    inFlight = true;
    lastAttemptAt = now;
    const headers = {};
    if (validators.etag) headers['If-None-Match'] = validators.etag;
    else if (validators.modified) headers['If-Modified-Since'] = validators.modified;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch('data/programs.json', {
        cache: Object.keys(headers).length ? 'no-store' : 'no-cache', headers, signal: controller.signal,
      });
      if (response.status === 304) {
        if (snapshot === null) throw new Error('304 without snapshot');
        validators = { etag: response.headers.get('ETag') || validators.etag, modified: response.headers.get('Last-Modified') || validators.modified };
      } else {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const body = await response.text();
        if (body !== snapshot) {
          applySnapshot(prepareSnapshot(JSON.parse(body)));
          // 원본 문자열은 마지막 한 건만 저장한다. 같은 200 응답은 파싱/렌더하지 않는다.
          snapshot = body;
          appliedAt = Date.now();
        }
        validators = { etag: response.headers.get('ETag'), modified: response.headers.get('Last-Modified') };
      }
      lastCheckedAt = Date.now();
      failures = 0;
      retryAt = 0;
    } catch {
      failures++;
      retryAt = Date.now() + Math.min(POLL_MS, RETURN_MS * 2 ** Math.min(failures - 1, 3));
      if (snapshot === null) $('#items').innerHTML = '<div class="empty"><p>목록을 불러오지 못했어요. 연결되면 자동으로 다시 확인해요.</p></div>';
    } finally {
      clearTimeout(timeout);
      inFlight = false;
      showRefreshInfo();
    }
  }
  function onReturn() {
    if (document.hidden) return;
    refreshClock();
    void refreshPrograms(RETURN_MS);
  }
  // 단일 타이머: 로컬 시각 확인 1분, 네트워크 확인 5분. 숨은 탭에서는 건너뛴다.
  setInterval(() => {
    if (document.hidden) return;
    refreshClock();
    void refreshPrograms(POLL_MS);
  }, 60000);
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('focus', onReturn);
  window.addEventListener('pageshow', onReturn);
  window.addEventListener('online', onReturn);

  // ---------- 시작 ----------
  loadLocal();
  fromHash();
  if (st.from === '@me') st.from = '';
  showRefreshInfo();
  void refreshPrograms(0);
})();
