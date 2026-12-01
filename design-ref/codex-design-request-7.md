# 요청 7: "접수 알림" 버튼과 작은 메뉴 (`site/style.css` 만)

접수예정 카드에 접수 시작 알림 버튼이 생겼다(마크업은 `site/app.js` 의 `remindBtn`·`openRemind`).

카드(사진 카드·compact 카드 모두) 아래쪽:
```html
<div class="actions">
  <span class="remind-wrap"><button type="button" class="remind" data-remind="ID" aria-expanded="false">🔔 접수 알림</button>
    <!-- 누르면 버튼 바로 뒤에 들어감 -->
    <div class="remind-menu" role="menu">
      <p class="remind-when">12/1 11:00 접수 시작 · 하루 전과 10분 전에 알려 줘요</p>
      <button type="button" role="menuitem" data-ics="ID">아이폰 캘린더에 추가</button>
      <a role="menuitem" href="https://calendar.google.com/..." target="_blank">구글 캘린더에 추가 ↗</a>
    </div>
  </span>
  <a class="go" href="...">예약 화면으로 ↗</a>
</div>
```
접수예정이 아닌 카드는 `.actions` 안에 `a.go` 만 있다(지금 모양 그대로 오른쪽 정렬 유지).
목록 보기(`.row`)에는 별 버튼 앞에 `<span class="remind-wrap"><button class="remind small">🔔<span class="sr">접수 알림</span></button></span>` (아이콘만).

## 해 줄 일
- `.actions`: 알림 버튼(왼쪽)과 "예약 화면으로"(오른쪽)를 한 줄에. 390px 에서도 한 줄.
- `.remind`: "예약 화면으로"보다 한 단계 약한 보조 버튼(접수예정 배지 파랑 계열과 어울리게). 터치 영역 44px 이상. `aria-expanded="true"` 일 때 눌린 모양.
- `.remind.small`: 목록 보기용 아이콘 버튼(별 버튼과 같은 크기·정렬).
- `.remind-menu`: 버튼 아래 뜨는 작은 메뉴(카드 위에 겹쳐도 되고, 카드 안에서 펼쳐져도 됨 — 휴대폰에서 화면 밖으로 안 나가게). 항목 두 개는 터치 44px, 구분선. `.remind-when` 은 작은 안내 글자.
- 카드에 `overflow:hidden` 이 있어 메뉴가 잘리면 카드 안에서 펼치는 방식으로.
- 기존 변수·톤, hover 는 `(hover: hover) and (pointer: fine)` 안에서만, 클래스 이름 유지, 외부 리소스·네트워크 금지.
`design-ref/codex-design-notes.md` 에 1~2줄. 마지막 답에 바꾼 것 2~3줄.
