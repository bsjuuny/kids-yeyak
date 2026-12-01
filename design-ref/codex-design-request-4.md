# 디자인 요청 4: "숨은 것 N개 · 함께 보기" 줄

`site/index.html` 에 결과 위(활성 필터 태그 `#activeFilters` 바로 아래) `<p id="hiddenNote" class="hidden-note">` 를 추가했다.
검색이나 필터를 걸었을 때 접수 상태(예약마감·접수종료 등) 때문에 숨은 것이 있으면 `app.js` 가 이렇게 채운다:

```html
<p id="hiddenNote" class="hidden-note"><span>접수 상태 때문에 숨은 것 12개 (예약마감 8 · 접수종료 4)</span> <button type="button" class="link" id="showHidden">함께 보기</button></p>
```
없으면 비어 있다.

## 해 줄 일 (`site/style.css` 만)
- 비어 있으면 자리를 차지하지 않게(`:empty`).
- 결과 목록 위에 부드럽게 눈에 띄는 안내 한 줄(정보 배지 정도, 경고처럼 보이지 않게). 휴대폰 390px 에서 두 줄로 접혀도 자연스럽게. "함께 보기" 는 누를 수 있는 것으로 보이게, 터치 영역 넉넉히.
- 기존 톤·변수 사용, hover 는 앞서처럼 `(hover: hover) and (pointer: fine)` 안에서만.

## 지킬 것
`site/style.css` 만 수정, 클래스 이름 유지, 외부 리소스 금지, 운영 사이트 접속 금지. `design-ref/codex-design-notes.md` 에 1~2줄.
