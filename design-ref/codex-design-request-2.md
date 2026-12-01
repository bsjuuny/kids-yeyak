# 디자인 요청 2: 휴대폰에서 목록이 너무 길다

앞선 작업(`design-ref/codex-design-notes.md`) 이어서. 사용자 의견: "핸드폰에서 확인하면 리스트가 너무 길어지겠는데. 이미지 제외하면 파악이 안되려나?"

## 이미 바뀐 것 (동작 코드는 다른 담당이 고침, 건드리지 말 것)
- 툴바에 `<label class="img-toggle"><input type="checkbox" id="showImg"> 사진</label>` 추가. 휴대폰(860px 이하)은 기본으로 사진 끔.
  목록 보기일 때는 체크박스가 disabled.
- 사진을 끄면 카드가 이 마크업이 된다 (대상 줄·내용 보기 없음):
  ```html
  <article class="card compact">
    <div class="card-top"><span class="badge open|hot|soon|closed">마감 D-1</span><button class="fav">☆</button></div>
    <div class="body">
      <div class="kicker">분류 · 구</div>
      <h3><a>제목</a></h3>
      <p class="place">장소</p>
      <div class="ages"><span class="age">만 6세 이상</span><span class="tagx">야외</span>…</div>
      <dl><div><dt>접수</dt><dd>…</dd></div><div><dt>이용</dt><dd>…</dd></div><div><dt>비용</dt><dd class="free">무료</dd></div></dl>
      <a class="go">예약 화면으로 ↗</a>
    </div>
  </article>
  ```
- 현재 모습: `design-ref/mobile-compact-before.png`(사진 켠 상태로 찍혔음 — 직접 볼 때는 localStorage 를 비우고 390px 로 열면 사진 꺼진 상태).
  로컬 확인: `site/` 에서 `python -m http.server 8766` → http://localhost:8766/ . 운영 사이트 접속 금지.

## 해 줄 일 (`site/style.css` 만)
1. 휴대폰(390×844)에서 사진 없는 카드(`.card.compact`)가 한 화면에 3개 안팎 보이도록 짧고 촘촘하게. 그래도 접수 시각·나이·무료·장소는 바로 읽혀야 한다.
   - 예: 배지와 찜을 한 줄(`.card-top`), dl 을 2열 또는 한 줄 요약처럼, "예약 화면으로" 버튼은 작게/오른쪽 등. 판단은 맡김.
2. 목록 보기(`.row`)도 휴대폰에서 한 줄 정보가 더 촘촘하게(현재 행 하나가 길다).
3. 툴바의 `.img-toggle` 를 다른 조작부와 어울리게(현재 체크박스와 글자가 따로 놀고 줄을 하나 더 차지함). 휴대폰 툴바 높이도 줄여 주면 좋다(지금 툴바가 첫 화면의 1/3 가까이 차지).
4. 데스크톱에서 `.card.compact` 도 어색하지 않게(사진 끈 데스크톱 사용자).

## 지킬 것
- 앞 요청과 같다: `site/style.css` 만 수정, 클래스 이름 유지, 외부 리소스 금지, 마크업 제안은 `design-ref/codex-design-notes.md` 에 이어 적기.
- 끝나면 390×844(사진 끔·카드, 목록), 1280×900 에서 확인하고 notes 에 요약.
