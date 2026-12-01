# 요청 5: 리뷰 보완 — CSS 두 가지 + 고친 코드 다시 보기

앞선 리뷰(`design-ref/codex-review.md`)를 받아 Claude 가 코드를 고쳤다. 두 가지를 부탁한다.

## A. `site/style.css` 만 수정 (리뷰 14·17번)
1. **휴대폰 compact 카드(`.card.compact`)에서 "이용" 날짜가 숨는다.** 지금 `dl div:nth-child(2)` 를 숨기는데 두 번째가 항상 "이용"이다. 부모에게 가장 중요한 건 이용 날짜다. compact 카드에서는 **접수·이용은 항상 보이고**, 신청(정원, 키움만 있음)·비용은 덜 중요하니 줄이거나 숨겨도 된다. dl 구조: 접수, 이용, (신청 — 있을 때만), 비용 순. nth-child 대신 안전한 방법이 필요하면 마크업 제안을 notes 에 적어 줘(Claude 가 마크업을 바꿈).
2. **compact 카드 태그 줄(`.ages`)이 22px 한 줄·overflow hidden 이라 뒤 태그(키즈카페 프로그램·원어민·외국어)가 잘린다.** 두 줄까지 보이게 하거나 접히지 않게 감싸기. 카드 높이가 크게 늘지 않게.
3. 휴대폰 필터 창 아래 "결과 보기" 버튼(`#applyMobile`)이 이제 "123개 결과 보기" / "결과 없음 · 닫기" 로 바뀐다. 글자가 길어져도 한 줄로 보이는지만 확인.

기존 톤·변수 사용, hover 는 `(hover: hover) and (pointer: fine)` 안에서만, 클래스 이름 유지, 외부 리소스 금지.

## B. 고친 코드 다시 보기 (읽기만, 수정 금지)
`collect.mjs`, `kium.mjs`, `kinds.mjs`, `site/app.js`, `site/index.html`, `C:\github\scheduler\run-kids-yeyak.mjs`, `test/*.mjs`.
앞선 리뷰 1~20번이 제대로 고쳐졌는지, 고치면서 새로 생긴 버그(회귀)가 없는지 본다. 특히:
- `app.js` `liveStatus`/`refreshStatus`(1분 타이머), `whenOk` 의 요일(`p.days`) 처리, `new` 정렬, `fromHash`(size·dist·from), 값 검사.
- `collect.mjs` `weekdays()` 오탐(요일이 아닌 글자를 요일로 읽는 것), `ageRange()` 새 패턴(초3·단일 나이)의 오탐, 성인 제외(`ADULT_EXPLICIT`, 상세의 "성인 대상")가 아이 프로그램을 잘못 빼는지 — `site/data/programs.json`(새 결과)과 `data/raw/2026-11-30.json` 으로 실제 예를 찾아 줘.
- `kium.mjs` 95% 검사, `collect.mjs` `sources`/stale.
- 일부러 남긴 것: 단체교육 프로그램(학급단체 등)은 지금 넣고 있음. 키즈카페 놀이 회차는 요일 정보 없음.

## 결과
마지막 답에: A 에서 바꾼 것 2~4줄, B 는 [높음/중간/낮음] `파일:줄` 문제·예·고칠 방법(최대 15개, 확실한 것만). `design-ref/codex-design-notes.md` 에 A 내용 1~2줄.

## 지킬 것
수정은 `site/style.css`, `design-ref/codex-design-notes.md` 만. 네트워크·운영 사이트 접속 금지, 비밀값 파일(.env 류) 열지 않기.
