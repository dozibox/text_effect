# APNG 생성기 — 작업 인수인계 (HANDOFF)

> 이 문서는 Cursor AI와의 코드 리뷰·수정 대화를 바탕으로 작성되었습니다.  
> 다른 사람(또는 다른 AI 세션)이 **맥락 없이 이어받아 작업**할 수 있도록 정리했습니다.

---

## 1. 프로젝트 개요

| 항목 | 내용 |
|------|------|
| **목적** | 텍스트 애니메이션(타자/글리치/엔딩 크레딧)을 APNG·GIF로 내보내는 웹 툴 |
| **레퍼런스** | https://sotsotssi.github.io/Typewriter-apng/ |
| **기술 스택** | 순수 HTML / CSS / JavaScript (빌드 도구 없음) |
| **실행** | `index.html` 직접 열기 또는 로컬 서버 권장 |

```bash
cd apng-maker
python -m http.server 3000
# http://localhost:3000
```

> `file://`로 열면 Google Fonts·gif.js worker가 실패할 수 있습니다.

---

## 2. 파일 구조

```
apng-maker/
├── index.html       # UI (3탭: 타자 / 글리치 / 크레딧)
├── style.css        # 다크 테마
├── apng.js          # 순수 JS APNG 인코더
├── typewriter.js    # 타자 효과 프레임 생성
├── glitch.js        # 글리치 효과
├── credits.js       # 엔딩 크레딧 스크롤
├── main.js          # UI 연결, 미리보기, 내보내기, 설정 저장
├── README.md        # 사용자용 설명
└── HANDOFF.md       # ← 이 문서 (개발자 인수인계)
```

### 스크립트 로드 순서 (`index.html`)

```html
<script src="apng.js"></script>
<script src="typewriter.js"></script>  <!-- 필수! 빠지면 타자 탭 동작 안 함 -->
<script src="glitch.js"></script>
<script src="credits.js"></script>
<script src="main.js"></script>
```

---

## 3. 아키텍처 요약

```
[UI 입력] → schedulePreview (350ms debounce)
         → buildXxxFrames()  (탭별 프레임 canvas 배열 생성)
         → tick() 루프로 mainCanvas에 미리보기
         → exportAPNG / exportGIF
```

### 프레임 데이터 형식

```js
{ canvas: HTMLCanvasElement, delay: number /* ms */ }
```

### credits.js 반환 형식 (2025-06-15 수정 후)

```js
// 단일
{ mode: 'single', frames: [...] }

// 문단별 분할
{
  mode: 'multi',
  previewFrames: [...],          // 미리보기용 (전체 이어 붙임)
  segments: [
    { name: 'credit_01.apng', frames: [...] },
    { name: 'credit_02.apng', frames: [...] },
  ]
}
```

`main.js`의 `normalizeBuildResult()`가 위 형식을 `{ frames, exportSegments }`로 통일합니다.

---

## 4. 초기 리뷰에서 발견된 문제 (수정 전)

| 심각도 | 문제 |
|--------|------|
| 🔴 치명 | `index.html`에 `typewriter.js` 미포함 → 타자 탭 완전 불능 |
| 🟠 높음 | 장평(scaleX), 세로 쓰기, trim UI만 있고 미구현 |
| 🟠 높음 | 순차 페이드가 투명도가 아닌 글자 삭제 방식 |
| 🟡 중간 | APNG dispose op가 BACKGROUND → 일부 뷰어 깜빡임 |
| 🟡 중간 | 글리치 대기 프레임 off-by-one (`<=` vs `<`) |
| 🟡 중간 | 크레딧 문단 분할 시 단일 파일만 다운로드 |
| 🟡 중간 | 크레딧 분할 시 총 재생 시간 초과 가능 |
| 🔵 UX | 예상 파일 크기, 다시 재생, 설정 저장/불러오기 없음 |

---

## 5. 이번 세션에서 적용한 수정 (2025-06-15)

### ✅ 완료

| 파일 | 수정 내용 |
|------|-----------|
| `index.html` | `typewriter.js` 스크립트 추가 |
| `index.html` | 다시 재생 버튼, 설정 내보내기/불러오기 UI |
| `typewriter.js` | 장평(`scaleX`) 적용 |
| `typewriter.js` | 세로 쓰기(`writeDir: ttb`) — 줄별 세로 열 배치 |
| `typewriter.js` | 텍스트 여백 자르기(`trim`) — 알파 바운딩 박스 크롭 |
| `typewriter.js` | 순차 페이드 — 글자별 alpha 페이드아웃 |
| `apng.js` | dispose op → `NONE(0)` |
| `glitch.js` | 대기 프레임 off-by-one 수정 |
| `glitch.js` | 중복 `allGlitch` 분기 정리 |
| `credits.js` | 문단별 프레임 수 `duration×fps` 내로 배분 |
| `credits.js` | 분할 모드 → segment별 다중 APNG 다운로드 |
| `main.js` | 예상 APNG 용량 표시 |
| `main.js` | 다시 재생, 설정 JSON export/import |
| `main.js` | 다중 segment APNG 내보내기 |
| `apng.js` | 256색 median-cut 팔레트 + PLTE/tRNS indexed APNG |
| `index.html` | 탭별「APNG 압축」체크박스 (기본 켜짐) |
| `main.js` | 압축 옵션 연동, 용량 추정 비율 조정 |

---

## 5b. 2026-06-15 세션 — APNG 256색 압축

레퍼런스는 UPNG.js(`cnum=256`)를 사용. 본 프로젝트는 **의존성 없이** `apng.js`에 직접 구현:

- 전 프레임 공통 팔레트 (median-cut, 최대 256색)
- 인덱스 0 = 완전 투명 (`tRNS` alpha 0)
- `encodeAPNG(..., { colors: 256 })` 옵션
- UI: `tw-apngCompress`, `gl-apngCompress`, `cr-apngCompress` (기본 checked)

---

## 6. 아직 미구현 (레퍼런스 대비)

우선순위 높은 순으로 정리했습니다. **다음 작업 후보**입니다.

### 기능

- [x] **APNG 256색 압축** — median-cut 팔레트 + PLTE/tRNS indexed PNG (2026-06-15)
- [x] **직접 폰트 입력** — 로컬 설치 폰트명 (3탭 공통, 2026-06-15)
- [ ] **오디오 효과음** — 타이핑 mp3/wav 업로드 + WAV 생성
- [ ] **무음 오디오** — 크레딧 길이에 맞는 WAV (크레딧 탭)
- [x] **글리치 탭** — 테두리/그림자/정렬 옵션 (2026-06-15)

### 기술/품질

- [ ] **프레임 메모리 최적화** — 긴 텍스트+고FPS 시 canvas 다수 보관 → OOM 위험
- [ ] **APNG deflate 실제 압축** — 현재 store(무압축)라 용량 큼
- [ ] **GIF 분할 내보내기** — 현재 APNG만 multi-segment 지원
- [ ] **`ctx.letterSpacing`** — 구형 Safari 폴백 (수동 자간 계산)
- [ ] **세로 쓰기 고급** — 열 우→좌 배치, 장평과 조합 등

---

## 7. APNG 인코더 (`apng.js`) 참고

- 순수 JS, 외부 의존성 없음
- zlib **store**(무압축) + PNG filter None
- 청크 순서: `IHDR → acTL → fcTL → IDAT → (fcTL → fdAT)* → IEND`
- delay: `delay_num` ms, `delay_den = 1000`
- dispose: `NONE(0)`, blend: `SOURCE(0)`

256색 압축 추가 시 `quantize` + palette `IDAT` 또는 프레임별 색상 축소 로직 필요.

---

## 8. 로컬 테스트 체크리스트

- [ ] 타자 탭: 미리보기 프레임 > 0, 글자 순차 등장
- [ ] 타자: 세로 쓰기 전환 시 세로 배치
- [ ] 타자: trim 체크 시 캔버스 크기 축소
- [ ] 타자: 순차 페이드 시 글자가 서서히 투명해짐
- [ ] 글리치: SYSTEM ERROR 기본 텍스트 애니메이션
- [ ] 크레딧: 단일 모드 스크롤
- [ ] 크레딧: 문단 분할 → APNG 여러 파일 다운로드
- [ ] APNG 다운로드 후 Chrome/Discord 등에서 재생 확인
- [ ] 설정 내보내기 → JSON → 불러오기 후 값 복원
- [ ] GIF 다운로드 (로컬 서버에서)

---

## 9. AI 세션에 이어받기 — 프롬프트 예시

다른 AI에게 아래처럼 전달하면 됩니다:

```
프로젝트: apng-maker (텍스트 APNG 생성기)
경로: [프로젝트 폴더]/apng-maker/
HANDOFF.md를 먼저 읽고, 섹션 6의 미구현 항목 중
「APNG 256색 압축」부터 구현해줘.
레퍼런스: https://sotsotssi.github.io/Typewriter-apng/
```

---

## 10. 변경 이력

| 날짜 | 내용 |
|------|------|
| 2025-06-15 | 초기 zip 리뷰, 치명 버그(typewriter.js 누락) 등 발견 |
| 2025-06-15 | 권장 수정 일괄 적용 + HANDOFF.md 작성 |
| 2026-06-15 | APNG 256색 팔레트 압축 구현 (apng.js, UI 체크박스 3탭) |
| 2026-06-15 | 직접 폰트 입력 (3탭), 글리치 탭 정렬·테두리·그림자 |

---

## 11. 연락/메모

- 원본 zip: `apng-maker.zip` (사용자 Downloads)
- 워크스페이스 내 경로: `apng-maker-review/apng-maker/` (리뷰용 추출본)
- 수정 후 zip 재패키징은 사용자가 직접 하거나, AI에게 `apng-maker` 폴더 zip 요청

---

*이 문서는 코드와 함께 공유하세요. README.md는 사용자용, HANDOFF.md는 개발 이어하기용입니다.*
