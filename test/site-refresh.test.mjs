import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
const SearchParams = URLSearchParams;

const MIN = 60000, START = Date.parse('2026-12-03T01:00:00Z');
const row = (id, extra = {}) => ({
  id, t: '테스트 ' + id, gu: '관악구', st: '접수예정', place: '테스트 장소',
  sub: '체험', kinds: ['기타'], free: true, aMin: null, aMax: null,
  rcptFrom: '2026-12-03 10:01', rcptTo: '2026-12-20 18:00',
  useFrom: '2026-12-05', useTo: '2026-12-05', url: 'https://example.com/' + id, ...extra
});
const openRow = (id, extra = {}) => row(id, {st:'접수중', rcptFrom:'2026-12-03 09:00', ...extra});
const payload = (programs, at = '2026-12-03 09:55', sources = {seoul:{at}}) =>
  JSON.stringify({updatedAt:at, sources, programs});
const response = (status, body = '', headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers:{get:name=>headers[name] || null}, text:async()=>body
});
const flush = async()=>{for(let i=0;i<12;i++) await Promise.resolve()};
function harness(initial, hash='', saved={}) {
  let now=START, seq=0, renders=0, pending=0, peak=0, peakTimers=0, defaultReply;
  const requests=[], queue=[initial], nodes=new Map(), intervals=[], timers=new Map(), de={}, we={};
  const location={hash,pathname:'/'}, store={'kidsYeyak.v1':JSON.stringify(saved)};
  function node(sel) {
    if(!nodes.has(sel)){
      let html='';
      const n={value:'',textContent:'',options:[{}],add(o){this.options.push(o)},
        addEventListener:(ev,fn)=>{n[ev]=fn},querySelector:s=>node(sel+' '+s),setAttribute(){}};
      Object.defineProperty(n,'innerHTML',{get:()=>html,set:v=>{html=v;if(sel==='#items')renders++}});
      nodes.set(sel,n);
    }
    return nodes.get(sel);
  }
  const document={hidden:false,querySelector:node,querySelectorAll:()=>[],addEventListener:(e,f)=>{de[e]=f}};
  const window={matchMedia:()=>({matches:false}),addEventListener:(e,f)=>{we[e]=f}};
  class Clock extends Date {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
  class Controller {constructor(){this.signal={}}abort(){this.signal.aborted=true;this.signal.onabort?.()}}
  const env={
    document,window,location,Date:Clock,AbortController:Controller,URLSearchParams:SearchParams,
    navigator:{userAgent:'test'},history:{replaceState:(_a,_b,h)=>{location.hash=h.startsWith('#')?h:''}},
    localStorage:{getItem:k=>store[k],setItem:(k,v)=>{store[k]=v}},
    Option:function(t,v){this.text=t;this.value=v},
    setInterval:fn=>{intervals.push(fn)},
    setTimeout:(fn,ms)=>{timers.set(++seq,{fn,at:now+ms});peakTimers=Math.max(peakTimers,timers.size);return seq},
    clearTimeout:id=>timers.delete(id),
    fetch:async(url,options)=>{
      requests.push({url,options}); pending++;peak=Math.max(peak,pending);
      try{const next=queue.length?queue.shift():defaultReply;if(next===undefined)throw Error('unexpected request');
        if(next instanceof Error)throw next;return typeof next==='function'?await next(options):next;
      }finally{pending--}
    }
  };
  new Function(...Object.keys(env),source)(...Object.values(env));
  return {requests,queue,node,location,store,document,de,we,
    get renders(){return renders},get peak(){return peak},get peakTimers(){return peakTimers},
    get timers(){return timers.size},get intervals(){return intervals.length},setDefault(r){defaultReply=r},
    advance(ms){now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn()}},
    tick(ms=MIN){this.advance(ms);intervals.forEach(fn=>fn())},
    resume(ms=0){this.advance(ms);document.hidden=false;de.visibilitychange();we.focus();we.pageshow()}
  }
}
test('clock transition and official seat note; no extra request',async()=>{
  const h=harness(response(200,payload([row('A')]),{ETag:'"v1"'}),'',{favs:['A']});await flush();
  assert.match(h.node('#items').innerHTML,/접수 시작/);
  assert.match(h.node('#items').innerHTML,/날짜별 남은 자리는 공식 예약에서 확인/);
  assert.match(h.node('#items').innerHTML,/aria-pressed="true" title="찜 해제"/);
  h.tick();await flush();
  assert.match(h.node('#items').innerHTML,/접수중/);
  assert.equal(h.requests.length,1);
});
test('resume applies new and closed rows, coalesces events, preserves district and favorites',async()=>{
  const h=harness(response(200,payload([row('A'),row('B')]),{ETag:'"v1"'}),'#gu=%EA%B4%80%EC%95%85%EA%B5%AC&size=12',{favs:['A']});await flush();
  h.queue.push(response(200,payload([row('A',{st:'예약마감'}),openRow('C')],'2026-12-03 10:02'),{ETag:'"v2"'}));
  h.document.hidden=true;h.tick(2*MIN);await flush();assert.equal(h.requests.length,1);
  h.resume();await flush();
  assert.equal(h.requests.length,2);assert.equal(h.requests[1].options.headers['If-None-Match'],'"v1"');
  assert.match(h.node('#items').innerHTML,/테스트 C/);assert.doesNotMatch(h.node('#items').innerHTML,/테스트 A/);
  assert.match(h.node('#hiddenNote').innerHTML,/예약마감/);
  assert.match(h.location.hash,/gu=%EA%B4%80%EC%95%85%EA%B5%AC/);
  assert.deepEqual(JSON.parse(h.store['kidsYeyak.v1']).favs,['A']);
  assert.match(h.node('#updated').textContent,/10:02/);
  assert.match(h.node('#refreshInfo').textContent,/화면 자료 반영.*마지막 확인/);
});
test('304 and same 200 avoid repaint and preserve collection and applied times',async()=>{
  const body=payload([openRow('A')]);
  const h=harness(response(200,body,{ETag:'"v1"'}));await flush();
  const n=h.renders, collected=h.node('#updated').textContent, applied=h.node('#refreshInfo').textContent.split(' · 마지막 확인')[0];
  h.queue.push(response(304));h.tick(5*MIN);await flush();
  assert.equal(h.renders,n);assert.equal(h.node('#updated').textContent,collected);
  assert.equal(h.node('#refreshInfo').textContent.split(' · 마지막 확인')[0],applied);
  assert.match(h.node('#refreshInfo').textContent,/10:05/);
  h.queue.push(response(200,body,{ETag:'"v2"'}));h.tick(5*MIN);await flush();assert.equal(h.renders,n);
  h.queue.push(response(304));h.tick(5*MIN);await flush();assert.equal(h.requests[3].options.headers['If-None-Match'],'"v2"');
});
test('Last-Modified fallback, no-validator revalidation and normal polling limit',async()=>{
  const body=payload([openRow('A')]);
  const h=harness(response(200,body,{'Last-Modified':'Thu, 03 Dec 2026 01:00:00 GMT'}));await flush();
  for(let i=0;i<4;i++)h.tick();
  assert.equal(h.requests.length,1);
  h.queue.push(response(200,body));h.tick();await flush();
  assert.equal(h.requests[1].options.headers['If-Modified-Since'],'Thu, 03 Dec 2026 01:00:00 GMT');
  h.queue.push(response(200,body));h.tick(5*MIN);await flush();
  assert.deepEqual(h.requests[2].options.headers,{});assert.equal(h.requests[2].options.cache,'no-cache');
});
test('network/HTTP/invalid JSON and row failures keep good data and validators',async()=>{
  const h=harness(response(200,payload([openRow('A')]),{ETag:'"good"'}));await flush();
  const old=h.node('#items').innerHTML, collected=h.node('#updated').textContent;
  h.queue.push(new Error('offline'));h.tick(5*MIN);await flush();
  assert.equal(h.node('#items').innerHTML,old);assert.equal(h.node('#updated').textContent,collected);
  assert.match(h.node('#refreshInfo').textContent,/최신 확인 실패/);
  h.resume(1000);await flush();assert.equal(h.requests.length,2);
  h.queue.push(response(503));h.tick(MIN);await flush();
  h.queue.push(response(200,'<html>error</html>',{ETag:'"bad"'}));h.tick(2*MIN);await flush();
  h.queue.push(response(200,payload([null]),{ETag:'"bad2"'}));h.tick(4*MIN);await flush();
  assert.equal(h.node('#items').innerHTML,old);
  h.queue.push(response(200,payload([openRow('B')],'2026-12-03 10:15'),{ETag:'"new"'}));h.tick(5*MIN);await flush();
  assert.equal(h.requests.at(-1).options.headers['If-None-Match'],'"good"');
  assert.match(h.node('#items').innerHTML,/테스트 B/);assert.doesNotMatch(h.node('#refreshInfo').textContent,/실패/);
});
test('initial failure recovers; hanging request times out; no concurrent requests',async()=>{
  const h=harness(new Error('offline'));await flush();
  assert.match(h.node('#items').innerHTML,/불러오지 못했어요/);
  h.queue.push(({signal})=>new Promise((_r,reject)=>{signal.onabort=()=>reject(Error('aborted'))}));
  h.resume(MIN);h.resume();await flush();assert.equal(h.requests.length,2);
  h.advance(15000);await flush();assert.equal(h.requests[1].options.signal.aborted,true);assert.equal(h.timers,0);
  h.queue.push(response(200,payload([openRow('A')])));h.resume(2*MIN);await flush();
  assert.match(h.node('#items').innerHTML,/테스트 A/);assert.equal(h.peak,1);
});
test('empty snapshot preserves selected filter, favorites and uncommitted search typing',async()=>{
  const h=harness(response(200,payload([row('A')]),{ETag:'"v1"'}),'#gu=%EA%B4%80%EC%95%85%EA%B5%AC',{favs:['A']});await flush();
  h.advance(MIN);h.node('#q').value='테스트 ';h.node('#q').input({target:h.node('#q')});
  h.queue.push(response(200,payload([],'2026-12-03 10:01'),{ETag:'"v2"'}));h.resume();await flush();
  assert.equal(h.node('#q').value,'테스트 ');
  assert.match(h.location.hash,/gu=%EA%B4%80%EC%95%85%EA%B5%AC/);
  assert.deepEqual(JSON.parse(h.store['kidsYeyak.v1']).favs,['A']);
  assert.match(h.node('#items').innerHTML,/조건에 맞는 프로그램이 없어요/);
});
test('stale source notice and official seat note in all three display modes',async()=>{
  for(const [hash,img] of [['',true],['',false],['#view=list',false]]){
    const h=harness(response(200,payload([row('A')],'2026-12-03 09:55',{seoul:{at:'2026-12-03 09:55'},culture:{at:'2026-12-02 08:00',stale:true}})),hash,{img});await flush();
    assert.match(h.node('#items').innerHTML,/남은 자리는 공식 예약에서/);
    assert.match(h.node('#updated').textContent,/서울시 문화행사 자료는 2026-12-02 08:00 수집분/);
    assert.match(h.node('#srcTimes').textContent,/지난번 자료/);
  }
});
test('24h virtual foreground with 2500 rows, then 8h hidden: bounded requests, timers and rendering',async()=>{
  const body=payload(Array.from({length:2500},(_,i)=>openRow('P'+i)));
  const h=harness(response(200,body,{ETag:'"v1"'}));await flush();h.setDefault(response(304));
  for(let i=0;i<1440;i++){h.tick();await flush()}
  assert.equal(h.requests.length,289); // first + 288 periodic requests
  assert.equal(h.renders,2); // initial + KST date change
  assert.equal(h.peak,1);assert.equal(h.peakTimers,1);assert.equal(h.timers,0);assert.equal(h.intervals,1);
  h.document.hidden=true;
  for(let i=0;i<480;i++){h.tick();await flush()}
  assert.equal(h.requests.length,289);assert.equal(h.renders,2);
  h.resume();await flush();assert.equal(h.requests.length,290);assert.equal(h.timers,0);
});

test('주소의 quick·sort 에 객체 기본 이름(constructor 등)이 와도 목록을 그린다', async () => {
  for (const hash of ['#quick=constructor', '#quick=toString&sort=constructor', '#sort=__proto__']) {
    const h = harness(response(200, payload([openRow('a')])), hash);
    await flush();
    assert.match(h.node('#items').innerHTML, /테스트 a/, hash);
  }
});

test('saved places filter the list and survive a shared link; never written to the address',async()=>{
  const rows=[openRow('A',{place:'키즈카페 가점'}),openRow('B',{place:'키즈카페 나점'})];
  const saved={places:['관악구|키즈카페 가점'],mine:true};
  const h=harness(response(200,payload(rows)),'',saved);await flush();
  assert.match(h.node('#items').innerHTML,/테스트 A/);assert.doesNotMatch(h.node('#items').innerHTML,/테스트 B/);
  assert.match(h.location.hash,/quick=mine/);
  assert.doesNotMatch(decodeURIComponent(h.location.hash),/가점/);
  const other=harness(response(200,payload(rows)),'#size=24',saved);await flush();
  assert.match(other.node('#items').innerHTML,/테스트 B/);
  const store=JSON.parse(other.store['kidsYeyak.v1']);
  assert.deepEqual(store.places,saved.places);assert.equal(store.mine,true);
});
test('"내 지점만" without saved places is ignored',async()=>{
  const h=harness(response(200,payload([openRow('A')])),'#quick=mine&size=24');await flush();
  assert.match(h.node('#items').innerHTML,/테스트 A/);
  assert.doesNotMatch(h.node('#f-quick').innerHTML,/내 지점만/);
});

test('public-booking kids cafe written as an address counts as the same branch',async()=>{
  const at={lat:37.5,lng:126.9};
  const rows=[openRow('A',{src:'kium',place:'키즈카페 가점',...at}),openRow('B',{place:'서울특별시 관악구 어딘가로 1',...at}),
    openRow('C',{place:'서울특별시 관악구 먼길 2',lat:37.51,lng:126.9})];
  for(const key of ['관악구|키즈카페 가점','관악구|서울특별시 관악구 어딘가로 1']){
    const h=harness(response(200,payload(rows)),'',{places:[key],mine:true});await flush();
    const items=h.node('#items').innerHTML;
    assert.match(items,/테스트 B/);assert.doesNotMatch(items,/테스트 C/);
    assert.match(items,/테스트 A/);
  }
});

test('"이번 주중" 은 오늘부터 금요일까지, 주말에는 다음 주 월~금', async () => {
  const rows = [['fri', '2026-12-04'], ['sat', '2026-12-05'], ['mon', '2026-12-07']]
    .map(([id, day]) => openRow(id, { useFrom: day, useTo: day }));
  const h = harness(response(200, payload(rows)), '#when=weekday&size=24'); // 12/3(목)
  await flush();
  assert.match(h.node('#items').innerHTML, /테스트 fri/);
  assert.doesNotMatch(h.node('#items').innerHTML, /테스트 (sat|mon)/);
  assert.match(h.node('#f-when').innerHTML, /이번 주중 12\/3~12\/4/);
  h.queue.push(response(304));
  h.resume(2 * 86400000); // 12/5(토)
  await flush();
  assert.match(h.node('#f-when').innerHTML, /다음 주중 12\/7~12\/11/);
  assert.match(h.node('#items').innerHTML, /테스트 mon/);
  assert.doesNotMatch(h.node('#items').innerHTML, /테스트 (fri|sat)/);
});
