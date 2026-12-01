# 디자인 요청 3: 휴대폰에서 선택된 칩 색이 깨짐 (버그)

사용자 휴대폰(아이폰 Safari) 캡처: 지역 필터에서 방금 누른 "동작구" 칩이 연한 초록 바탕에 흰 글자로 보여 글자가 거의 안 보인다. 다른 선택된 칩(관악구·금천구)은 정상(진한 초록 바탕·흰 글자).

## 원인 (확인함)
`site/style.css`
- 150행 `.chip:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-pale); }` — 선택자 우선순위 0,3,0
- 151행 `.chip.on { ... background: var(--accent); color: #fff; }` — 0,2,0
→ 선택된 칩에 hover 가 걸리면 hover 의 연한 바탕이 이기고 글자는 .on 의 흰색 그대로라 안 보인다.
터치 기기는 마지막으로 누른 요소에 :hover 가 남아서(sticky hover) 방금 누른 칩만 이렇게 된다.

## 해 줄 일 (`site/style.css` 만)
1. 선택된 칩은 hover 여부와 상관없이 항상 읽히게(진한 바탕·흰 글자 유지, hover 시엔 살짝만 변화).
2. hover 효과는 마우스가 있는 기기에서만: `@media (hover: hover) and (pointer: fine)` 안으로.
3. 같은 문제가 있는 다른 곳도 같이 점검: 보기 전환 버튼(`.view button[aria-pressed="true"]`), 페이지 버튼(`.pager button.cur`), 찜 버튼(`.fav.on`), 사진 토글(`.img-toggle`), 활성 필터 태그(`.tag`) 등 "선택됨 + hover" 조합.
4. 키보드 초점(`:focus-visible`) 표시는 유지.

## 지킬 것
- `site/style.css` 만 수정. 클래스 이름 유지. 외부 리소스 금지. 운영 사이트 접속 금지.
- `design-ref/codex-design-notes.md` 에 바꾼 점 3줄 안팎 추가.
