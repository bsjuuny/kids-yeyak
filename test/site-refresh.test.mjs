import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
const SearchParams = URLSearchParams;

const MIN = 60000;
const start = Date.parse('2026-12-03T01:00:00Z');
const row = (id, fields = {}) => ({
  id, t: '테스트 ' + id, gu: '관악구', st: '접수예정', place: '테스트 장소',
  sub: '체험', kinds: ['기타'], free: true, aMin: null, aMax: null,
  rcptFrom: '2026-12-03 10:01', rcptTo: '2026-12-04 18:00',
  useFrom: '2026-12-05', useTo: '2026-12-05', url: 'https://example.com/' + id,
  ...fields
});
const payload = (programs, at = '2026-12-03 09:55', sources = { seoul: { at } }) =>
  JSON.stringify({ updatedAt: at, sources, programs });
const response = (status, body = '', headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name] || null }, text: async () => body
});
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function harness(initial, hash = '', saved = {}) {
  let now = start;
  const requests = [], queue = [initial], nodes = new Map(), intervals = [], timers = new Map();
  const docEvents = {}, winEvents = {};
  let seq = 0, renders = 0;
  const location = { hash, pathname: '/' };
  const store = { 'kidsYeyak.v1': JSON.stringify(saved) };
  function node(sel) {
    if (!nodes.has(sel)) {
      let html = '';
      const n = { value: '', textContent: '', options: [{}], add(o) { this.options.push(o); },
        addEventListener: (event, fn) => { n[event] = fn; },
        querySelector: (s) => node(sel + ' ' + s), setAttribute() {} };
      Object.defineProperty(n, 'innerHTML', { get: () => html, set(v) { html = v; if (sel === '#items') renders++; } });
      nodes.set(sel, n);
    }
    return nodes.get(sel);
  }
  const document = { hidden: false, querySelector: node, querySelectorAll: () => [],
    addEventListener: (event, fn) => { docEvents[event] = fn; } };
  const window = { matchMedia: () => ({ matches: false }), addEventListener: (event, fn) => { winEvents[event] = fn; } };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  class Controller { constructor() { this.signal = {}; } abort() { this.signal.aborted = true; this.signal.onabort?.(); } }
  const env = {
    document, window, navigator: { userAgent: 'test' }, location, Date: Clock, AbortController: Controller,
    history: { replaceState: (_a, _b, h) => { location.hash = h.startsWith('#') ? h : ''; } },
    localStorage: { getItem: (k) => store[k], setItem: (k,v) => { store[k] = v; } },
    Option: function(text, value) { this.text = text; this.value = value; },
    setInterval: (fn) => { intervals.push(fn); },
    setTimeout: (fn, ms) => { timers.set(++seq, {fn, at: now + ms}); return seq; },
    clearTimeout: (id) => { timers.delete(id); },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (!queue.length) throw Error('unexpected request');
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return typeof next === 'function' ? next(options) : next;
    },
    URLSearchParams: SearchParams,
  };
  new Function(...Object.keys(env), source)(...Object.values(env));
  return { requests, queue, node, location, store, document, docEvents, winEvents,
    get renders() { return renders; },
    advance(ms) { now += ms; for (const [id,t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); } },
    tick(ms = MIN) { this.advance(ms); intervals.forEach(fn => fn()); },
    resume(ms = 0) { this.advance(ms); document.hidden = false; docEvents.visibilitychange(); winEvents.focus(); winEvents.pageshow(); }
  };
}
test('local clock transition without network; official seat note and favorites remain', async () => {
  const h = harness(response(200,payload([row('A')]),{ETag:'"v1"'}), '', {favs:['A']});
  await flush();
  assert.match(h.node('#items').innerHTML, /접수 시작/);
  assert.match(h.node('#items').innerHTML, /날짜별 남은 자리는 공식 예약에서 확인/);
  assert.match(h.node('#items').innerHTML, /aria-pressed="true" title="찜 해제"/);
  h.tick(); await flush();
  assert.match(h.node('#items').innerHTML, /badge hot">마감 D-1/);
  assert.equal(h.requests.length,1);
});
test('resume coalesces events, applies cancellation and new event while retaining filters and favorites', async () => {
  const h = harness(response(200,payload([row('A'),row('B')]),{ETag:'"v1"'}), '#gu=%EA%B4%80%EC%95%85%EA%B5%AC&size=12', {favs:['A']});
  await flush();
  h.queue.push(response(200,payload([row('A',{st:'예약마감'}),row('C',{st:'접수중'})], '2026-12-03 10:02'),{ETag:'"v2"'}));
  h.document.hidden=true; h.tick(2*MIN); await flush();
  assert.equal(h.requests.length,1);
  h.resume(); await flush();
  assert.equal(h.requests.length,2);
  assert.equal(h.requests[1].options.headers['If-None-Match'],'"v1"');
  assert.equal(h.requests[1].url,'data/programs.json');
  assert.match(h.node('#items').innerHTML,/테스트 C/);
  assert.doesNotMatch(h.node('#items').innerHTML,/테스트 A/);
  assert.match(h.node('#hiddenNote').innerHTML,/예약마감/);
  assert.match(h.location.hash,/gu=%EA%B4%80%EC%95%85%EA%B5%AC/);
  assert.deepEqual(JSON.parse(h.store['kidsYeyak.v1']).favs,['A']);
  assert.match(h.node('#updated').textContent,/10:02/);
  assert.match(h.node('#refreshInfo').textContent,/화면 자료 반영.*마지막 확인/);
});
test('304 and identical 200 preserve rendered DOM and collection/applied times', async () => {
  const body=payload([row('A',{st:'접수중',rcptFrom:'2026-12-03 09:00'})]);
  const h=harness(response(200,body,{ETag:'"v1"'})); await flush();
  const renders=h.renders, collected=h.node('#updated').textContent, applied=h.node('#refreshInfo').textContent.split(' · 마지막 확인')[0];
  h.queue.push(response(304)); h.tick(5*MIN); await flush();
  assert.equal(h.renders,renders);
  assert.equal(h.node('#updated').textContent,collected);
  assert.equal(h.node('#refreshInfo').textContent.split(' · 마지막 확인')[0],applied);
  assert.match(h.node('#refreshInfo').textContent,/10:05/);
  h.queue.push(response(200,body,{ETag:'"v2"'})); h.tick(5*MIN); await flush();
  assert.equal(h.renders,renders);
  assert.equal(h.node('#refreshInfo').textContent.split(' · 마지막 확인')[0],applied);
  h.queue.push(response(304)); h.tick(5*MIN); await flush();
  assert.equal(h.requests[3].options.headers['If-None-Match'],'"v2"');
});
test('Last-Modified fallback, missing validators and five-minute visible polling', async () => {
  const body=payload([row('A',{st:'접수중',rcptFrom:'2026-12-03 09:00'})]);
  const h=harness(response(200,body,{'Last-Modified':'Thu, 03 Dec 2026 01:00:00 GMT'})); await flush();
  for(let i=0;i<4;i++) h.tick();
  assert.equal(h.requests.length,1);
  h.queue.push(response(200,body)); h.tick(); await flush();
  assert.equal(h.requests[1].options.headers['If-Modified-Since'],'Thu, 03 Dec 2026 01:00:00 GMT');
  h.queue.push(response(200,body)); h.tick(5*MIN); await flush();
  assert.deepEqual(h.requests[2].options.headers,{});
  assert.equal(h.requests[2].options.cache,'no-cache');
});
test('network/HTTP/invalid JSON and invalid row retain good data and validators; backoff and recovery', async () => {
  const body=payload([row('A',{st:'접수중',rcptFrom:'2026-12-03 09:00'})]);
  const h=harness(response(200,body,{ETag:'"good"'})); await flush();
  const old=h.node('#items').innerHTML, collected=h.node('#updated').textContent;
  h.queue.push(new Error('offline')); h.tick(5*MIN); await flush();
  assert.equal(h.node('#items').innerHTML,old);
  assert.equal(h.node('#updated').textContent,collected);
  assert.match(h.node('#refreshInfo').textContent,/최신 확인 실패/);
  h.resume(1000); await flush(); assert.equal(h.requests.length,2);
  h.queue.push(response(503)); h.tick(MIN); await flush();
  h.queue.push(response(200,'<html>error</html>',{ETag:'"bad"'})); h.tick(2*MIN); await flush();
  h.queue.push(response(200,payload([null]),{ETag:'"bad2"'})); h.tick(4*MIN); await flush();
  assert.equal(h.node('#items').innerHTML,old);
  h.queue.push(response(200,payload([row('B',{st:'접수중'})],'2026-12-03 10:15'),{ETag:'"new"'})); h.tick(5*MIN); await flush();
  assert.equal(h.requests.at(-1).options.headers['If-None-Match'],'"good"');
  assert.match(h.node('#items').innerHTML,/테스트 B/);
  assert.doesNotMatch(h.node('#refreshInfo').textContent,/실패/);
});
test('initial error auto-recovers and duplicate in-flight resume events are ignored', async () => {
  const h=harness(new Error('offline')); await flush();
  assert.match(h.node('#items').innerHTML,/불러오지 못했어요/);
  let resolve;
  h.queue.push(() => new Promise(r => {resolve=r;}));
  h.resume(MIN); h.resume(); await flush();
  assert.equal(h.requests.length,2);
  resolve(response(200,payload([row('A')]))); await flush();
  assert.match(h.node('#items').innerHTML,/테스트 A/);
});
test('empty new snapshot retains selected district, favorite and search input during refresh', async () => {
  const h=harness(response(200,payload([row('A')]),{ETag:'"v1"'}),'#gu=%EA%B4%80%EC%95%85%EA%B5%AC',{favs:['A']}); await flush();
  h.advance(MIN);
  h.node('#q').value='테스트 ';
  h.node('#q').input({target:h.node('#q')});
  h.queue.push(response(200,payload([],'2026-12-03 10:01'),{ETag:'"v2"'}));
  h.resume(); await flush();
  assert.equal(h.node('#q').value,'테스트 ');
  assert.match(h.location.hash,/gu=%EA%B4%80%EC%95%85%EA%B5%AC/);
  assert.deepEqual(JSON.parse(h.store['kidsYeyak.v1']).favs,['A']);
  assert.match(h.node('#items').innerHTML,/조건에 맞는 프로그램이 없어요/);
});
test('source stale notice and seat note retained in compact and list layouts', async () => {
  for (const view of ['card','list']) {
    const h=harness(response(200,payload([row('A')],'2026-12-03 09:55',{seoul:{at:'2026-12-03 09:55'},culture:{at:'2026-12-02 08:00',stale:true}})),view==='list'?'#view=list':'',{img:false});
    await flush();
    assert.match(h.node('#items').innerHTML,/남은 자리는 공식 예약에서/);
    assert.match(h.node('#updated').textContent,/서울시 문화행사 자료는 2026-12-02 08:00 수집분/);
    assert.match(h.node('#srcTimes').textContent,/지난번 자료/);
  }
});
test('timeout releases request and preserves snapshot; rapid focus does not retry', async () => {
  const body=payload([row('A',{st:'접수중',rcptFrom:'2026-12-03 09:00'})]);
  const h=harness(response(200,body,{ETag:'"v1"'})); await flush();
  const old=h.node('#items').innerHTML;
  h.queue.push(({signal})=>new Promise((_r,reject)=>{signal.onabort=()=>reject(Error('aborted'));}));
  h.tick(5*MIN); await flush();
  h.advance(15000); await flush();
  assert.equal(h.requests.at(-1).options.signal.aborted,true);
  assert.equal(h.node('#items').innerHTML,old);
  h.resume(); await flush(); assert.equal(h.requests.length,2);
  h.queue.push(response(304)); h.resume(MIN); await flush();
  assert.equal(h.requests.length,3);
  assert.doesNotMatch(h.node('#refreshInfo').textContent,/실패/);
});
