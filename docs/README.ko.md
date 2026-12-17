<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**독립 X(트위터) 팔로잉 관리 및 일일 조회수 분석 확장 프로그램**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX는 개인정보를 최우선으로 하는 크로스 브라우저 확장 프로그램(Manifest V3, Chrome·Edge·Brave·Arc·Opera 및 Firefox 128+ 데스크톱/Android 지원)입니다. X(구 트위터) 팔로잉 관계 정리와 일일 게시물·답글 조회수 집계를 **100% 브라우저 로컬**에서 처리하며, 외부 서버나 데이터 수집이 전혀 없습니다.

> **면책 조항:** OrbitX는 독립 개발 도구이며 X Corp.와 어떠한 공식 제휴나 관련도 없습니다.

## 주요 기능

- **언팔로우 감지**: 로컬 맞팔 기준을 저장해 언팔로우한 계정을 자동으로 찾아내며, 제한/팔로잉 0 계정을 구분 표시합니다.
- **미맞팔 팔로우 시간순 정렬**: 오래된 팔로우순, 최근 팔로우순, 팔로워 많은순 정렬을 지원합니다.
- **비블루(미인증) 계정 필터링**: 팔로잉 중인 비블루 계정을 맞팔/미맞팔 배지와 함께 모아보고 일괄 정리할 수 있습니다.
- **저위험 비활성 계정 추적**: 추가 API 요청 없이 로컬 스냅샷을 누적해 0게시물 또는 장기 비활성 계정을 식별합니다.
- **일일 조회수 집계**: UTC 00:00(한국시간 09:00) 이후 또는 최근 24시간 내 작성된 게시물과 답글의 조회수를 분리 집계하고 높은 순으로 정렬합니다.
- **선택형 AI 답글 초안(v1.1.0)**: 답글 버튼 옆에 `✦ AI | ▾` 분할 버튼을 제공합니다(`Alt+G` 단축키 및 `↻` 재생성 지원). 초안만 입력하며 **자동 게시하지 않습니다**. **Google Gemini API**와 로컬 **Antigravity CLI(`agy`) 웜 세션 브리지** 간 원클릭 전환 및 모델·사고 수준 설정을 지원합니다.
- **안전한 일괄 언팔로우 & CSV 내보내기**: 3~7초 랜덤 간격 및 연속 실패 시 자동 일시 정지 기능과 모든 탭의 CSV 내보내기를 제공합니다.
- **7개 언어 지원**: 브라우저 언어를 자동 인식하며 패널에서 즉시 전환할 수 있습니다.

## 설치 및 패키징

### Chrome / Edge / Brave / Arc / Opera

1. 이 저장소를 클론하거나 다운로드합니다.
2. Chrome(또는 Edge / Brave / Arc)에서 `chrome://extensions/`를 엽니다.
3. 우측 상단의 **개발자 모드**를 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다**를 클릭하고 `orbitx` 폴더를 선택합니다.
5. `https://x.com`을 새로고침하고 우측 OrbitX 플로팅 버튼을 클릭합니다.

### Firefox 128+ (데스크톱 & Android)

1. Node.js 빌드 스크립트로 Firefox 패키지를 생성합니다 (`manifest.firefox.json` 사용):
   ```bash
   node scripts/build.mjs
   ```
   상위 폴더에 `orbitx-chrome-v1.1.0.zip`과 `orbitx-firefox-v1.1.0.zip`이 함께 생성됩니다.
2. **임시 로드 테스트**: Firefox에서 `about:debugging#/runtime/this-firefox` → **임시 부가 기능 로드…** → `orbitx-firefox-v1.1.0.zip` 선택.
3. **정식 설치 / Android**: [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/)(무료)에 업로드하면 데스크톱 및 Android Firefox에서 원클릭 설치가 가능합니다.

## 개인정보 보호

모든 팔로잉 및 조회수 데이터는 `chrome.storage.local`에만 저장됩니다. 선택형 AI 답글 기능을 직접 켜고 권한을 허용한 경우에만 선택한 Google Gemini API 또는 로컬 `127.0.0.1` 브리지로 텍스트를 전송합니다. 자세한 내용은 [PRIVACY_POLICY.md](../PRIVACY_POLICY.md)를 확인하세요.
