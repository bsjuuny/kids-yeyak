# kids-yeyak 코드 리뷰 요청 3 (2026-12-01)

너는 리뷰어다. **파일을 고치지 말고** 버그·위험만 찾아 마크다운으로 출력해 줘. 각 지적은 파일:줄, 실패하는 구체 상황, 심각도(높음/중간/낮음).

바뀐 것(design-ref/codex-plan.log 의 계획을 구현):
- collect.mjs: 서울 문화행사(fetchCulture/toCulture, 판별 규칙 강화·날짜 검사·하루 1번 원본 재사용), 출처 간 중복(sameEvent/normTitle),
  관악구육아종합지원센터(toGwanak/gwanakStatus, 새 파일 gwanak.mjs: 공개 목록·상세 HTML 파서, 상세 캐시 data/gwanak-detail.json).
- alert.mjs: pack 이 여러 통으로 나누고 못 보낸 항목은 matched/soon/eve 로 기록하지 않음, culture 제외, rule.src 조건.
- site/app.js·index.html: 문화행사 "행사 안내" 배지·버튼 문구·출처 태그, 빠른 조건 칩(공연·행사, 관악 육아종합지원센터), 출처별 개수·수집 시각·stale 표시(#srcTimes).
- kinds.mjs: 문화행사 CODENAME(클래식·국악 등) → 음악·무용·공연, 전시/미술 → 역사·문화·박물관.
- 테스트: test/culture.test.mjs, test/gwanak.test.mjs, test/alert.test.mjs 추가분. `node --test test/*.test.mjs` 42개 통과.
- 전체 diff: design-ref/review-diff.patch (새 파일 gwanak.mjs·테스트는 diff 밖, 직접 읽기).

특히 볼 것:
1. gwanak.mjs 의 멈춤 조건(행사가 모두 지난 쪽에서 멈춤)이 접수예정인데 목록 뒤쪽에 있는 항목을 놓칠 수 있는지, 캐시 갱신 조건이 신청 인원·마감을 너무 늦게 반영하는지.
2. gwanakStatus 와 site/app.js liveStatus 가 서로 다른 결론을 낼 수 있는지(예약마감·접수종료).
3. alert.mjs 분할 발송에서 같은 항목이 두 번 가거나 영영 안 가는 경우.
4. 문화행사 판별에서 아직 남은 명백한 오탐·누락(데이터: data/raw/culture-2026-12-01.json, 결과: site/data/programs.json 의 src:'culture').
5. 화면: 출처 4개일 때 #srcTimes·stale 문구, 문화행사 카드가 예약 가능한 것처럼 보이는 곳이 남았는지.
