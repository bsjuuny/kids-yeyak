# 아이랑 서울 공공예약

서울시 공공서비스예약(서울 열린데이터광장 `tvYeyakCOllect`, 무료)에서 아이·가족 프로그램만 골라
필터·한 페이지 개수 선택이 되는 정적 페이지로 보여 준다. Cafe24 `/www/kids-yeyak/`.

- `collect.mjs` — 전체(약 2,300건) 수집 → 아이 대상만 → `site/data/programs.json`. 원본 응답은 `data/raw/<날짜>.json`(배포 안 함).
  키 `SEOUL_OPEN_DATA_KEY` 는 금고 `kids-yeyak/.env` 항목. 다시 돌리기: `node collect.mjs --offline data/raw/<날짜>.json`
- `site/` — `index.html`·`app.js`·`style.css`·`.htaccess`·`data/programs.json` 만 배포(허용 목록은 `scheduler/run-kids-yeyak.mjs`).
- 필터 상태는 주소 `#` 뒤에 담겨 공유·새로고침해도 유지. 한 페이지 개수·보기 방식·지역은 브라우저에 기억.
- 접수 상태는 API 값에 접수 시작·마감 시각을 다시 대 보고 고친다(접수중인데 시작 전 → 접수예정).
- 나이(영아·유아·초등·청소년·가족)는 제목·대상·상세 설명의 낱말로 추정한 것이다.
- 확인은 로컬 정적 서버에서만(`python -m http.server` in `site/`). 운영 사이트에 반복 접속하지 않는다.
