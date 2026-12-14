# 아이랑 서울 공공예약 (kids-yeyak)

서울의 아이·가족 프로그램을 다섯 곳에서 모아 나이·날짜·지역·활동 종류·접수 상태로 거르는 정적 웹페이지.
개인이 만든 **비공식 서비스**이며 서울시·자치구·기관과 관계가 없다. [English](#english)

## 자료 출처 (2026-12-14 확인)

| 출처 | 받는 방법 | 이용 조건 |
|---|---|---|
| [서울시 공공서비스예약 정보](https://www.data.go.kr/data/15134352/openapi.do) | 서울 열린데이터광장 API `tvYeyakCOllect` | 공공데이터포털 표기 "이용허락범위 제한 없음". 이 API 이름과 포털 항목의 대응은 페이지에서 확인하지 못함 |
| [서울시 문화행사 정보](https://data.seoul.go.kr/dataList/OA-15486/S/1/datasetView.do) | API `culturalEventInfo` | 공공누리 제1유형(출처표시) |
| 우리동네키움포털 서울형 키즈카페 프로그램 | 공개 목록 HTML | 재이용 조건 **미확인**. 사실 정보와 원문 링크만 싣는다 |
| 우리동네키움포털 거점형 키움센터 프로그램 | 공개 목록 HTML | 재이용 조건 **미확인**. 사실 정보와 원문 링크만 싣고, 종사자·양육자 전용은 뺀다 |
| 관악구육아종합지원센터 교육행사 | 공개 목록 HTML | 재이용 조건 **미확인**. 사실 정보와 원문 링크만 싣는다 |

## 라이선스

[MIT](LICENSE)는 **이 저장소의 코드에만** 적용한다. 다음은 제외하며 각 제공처의 이용 조건을 따른다.

- 서울시 공공데이터, 우리동네키움포털·관악구육아종합지원센터 등에서 가져온 데이터·사진·설명, 각 기관의 이름·상표
- 저장소에 들어 있는 제공처 자료: `test/fixtures/`(두 사이트 페이지 일부), `design-ref/*.png`(프로그램 정보가 보이는 화면 캡처), 테스트 코드에 인용한 프로그램 제목·대상 문구
- 수집 결과(`data/`, `site/data/`)는 저장소에 넣지 않는다

## 구성

- `collect.mjs` (+ `kium.mjs`, `hub.mjs`, `gwanak.mjs`, `kinds.mjs`): 수집 → 아이·가족 대상만 선별 → `site/data/programs.json`
- `site/`: 빌드 없는 HTML·CSS·JS. 필터 상태는 주소 `#` 뒤에 담긴다
- `alert.mjs`, `alert-rules.mjs`, `alert-bot.mjs`: 접수 시작 알림 문구와 조건 편집(보내는 스크립트는 저장소 밖)
- 정기 실행·업로드 스크립트와 비밀 보관소는 저장소에 없다. 이 저장소만으로는 배포를 재현할 수 없다

## 실행

Node.js(24.14에서 확인, npm 의존성 없음)가 필요하다.

```sh
# 서울 열린데이터광장에서 발급한 키를 환경변수 SEOUL_OPEN_DATA_KEY 로 준 뒤
node collect.mjs                               # 다섯 출처에 실제로 접속한다
node collect.mjs --offline data/raw/<날짜>.json  # 저장해 둔 원본으로 다시 만들기(접속 없음)

cd site && python -m http.server 8000 --bind 127.0.0.1
```

수집 원본(`data/`)과 결과(`site/data/`)는 저장소에 넣지 않는다. 새로 받은 저장소에는 자료가 없어 목록이 비어 있다.

## 테스트

```sh
node --test test/*.test.mjs
```

외부 접속 없이 돈다.

## 동작과 한계

- 접수 상태는 접수 시작·마감 시각(KST)으로 다시 계산한다
- 나이·가족 여부·활동 종류는 글에서 짐작한 것이라 틀릴 수 있다. "보호자 동반" 조건은 대상 나이로 읽지 않는다
- 공공예약의 학교·학급·기관 단체 전용 항목은 제목·대상 글로 알아보고 뺀다(글에 안 적혀 있으면 남는다)
- 서울 공공예약은 날짜·회차별 남은 자리를 주지 않는다
- 화면은 5분마다 조건부 GET으로 새 자료를 확인하고, 실패하면 이전 자료를 유지한다
- 실기기(iPhone·Android)·스크린리더 확인, 사용자 시험, 이용 통계는 없다

---

## English

**kids-yeyak** is a static web page that gathers children's and family programmes in Seoul from five public
sources and filters them by age, date, district, activity type and booking status. It is an **unofficial,
personal project** with no affiliation with Seoul Metropolitan Government, district offices or any listed
organisation. The user interface is in Korean.

### Sources and terms (checked 2026-12-10)

- [Seoul public service reservation data](https://www.data.go.kr/data/15134352/openapi.do): the portal states no restriction on use (the mapping to the API name used here was not confirmed on that page).
- [Seoul cultural events](https://data.seoul.go.kr/dataList/OA-15486/S/1/datasetView.do): KOGL Type 1 (attribution).
- Seoul kids cafe programme list, hub Kium centre programme list and Gwanak childcare support centre list (public HTML pages): reuse terms **unverified**; only factual fields and a link to the original are shown.

### Licence

The [MIT licence](LICENSE) covers **only the source code** in this repository. It does not cover Seoul public
data, or data, photos, descriptions, names and trademarks taken from the Seoul kids cafe portal, the Gwanak
childcare support centre or any other provider; those remain subject to each provider's terms. This includes the
provider material committed here: `test/fixtures/` (page excerpts), `design-ref/*.png` (screenshots showing
programme information) and programme titles quoted in tests. Collected data (`data/`, `site/data/`) is not committed.

### Run and test

Requires Node.js (verified on 24.14, no npm dependencies). Set `SEOUL_OPEN_DATA_KEY`, run `node collect.mjs`
(this contacts all five sources), then serve `site/` with any static server bound to localhost.
`node --test test/*.test.mjs` runs offline. Collected data is not committed, and scheduling and upload
scripts live outside this repository.

### Limitations

Age ranges, family suitability and categories are inferred from free text and can be wrong. Group-only bookings
are detected from wording only. Remaining seats per date are not available. There has been no real-device or
screen-reader testing, no user study, and there are no usage statistics.
