# TripAdvisor-Web

Endless Trip 웹 — 여행 서비스 화면과 AIOps Agent 콘솔. Vite + React + TypeScript + React Router + TanStack Query + Tailwind CSS.

## 요구 사항

- Node 26 (`.nvmrc`), npm

## 실행

```bash
npm ci
cp .env.example .env.local   # 필요한 값만 채운다
npm run dev                  # http://localhost:5173
```

## 로컬 WAS 연동

WAS 는 CORS 를 열지 않으므로 개발 서버가 `/api` 를 프록시한다. [TripAdvisor](https://github.com/00sUltimate/TripAdvisor) 저장소에서 `docker compose` 로 WAS 를 띄운 뒤, 그 주소를 `API_PROXY_TARGET` 에 적는다 (기본 `http://localhost:8080`).

```bash
API_PROXY_TARGET=http://localhost:18080 npm run dev
```

## AIOps 콘솔 목 데이터 (개발용)

AIOps Agent API 가 아직 없어도 `/ops` 콘솔을 따라가 볼 수 있다. `VITE_AIOPS_MOCK=true npm run dev` 로 띄우면 `/api/v1/aiops/*` 호출이 네트워크 대신 브라우저 메모리의 목 (`src/features/aiops/mock/mockAiops.ts`) 으로 간다. 목에는 SC2 (SCALE_OUT 2→4, `SUCCEEDED`) 와 SC3 (DB 락다운 L1 → L2 상향 → L3 `MANUAL_ACTION_REQUIRED`) 가 들어 있고, 승인 · 거절 · 롤백 · 조치 완료 · 실행 모드 전환이 목 상태를 실제로 바꾼다 (L3 조치를 완료하면 Agent 가 락다운 해제를 제안하고, `SUPERVISED` 면 승인 대기가 된다). 코멘트에 `#409` 를 넣으면 다른 운영자가 먼저 처리한 것처럼 `409 ERR_DECISION_STATE` 를 돌려준다. 정책 (`/ops/policies`) 은 v5 · v6 · v7 (활성) 이 있고 저장 (새 버전) · 이전 버전 활성화가 목 상태를 바꾼다. 시간당 AI 호출 상한을 `400` 으로 저장하면 `400 ERR_POLICY_INVALID` 를 돌려준다. 새로고침하면 처음 상태로 돌아간다. 로그인 (`/api/v1/auth/*`) 은 목이 아니므로 ADMIN 계정이 있는 WAS 가 필요하다. 목은 개발 서버에서만 켜지며 운영 빌드에는 들어가지 않는다 (`VITE_AIOPS_MOCK` 를 주고 빌드해도 빠진다).

## 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm run build` | 타입 검사 후 프로덕션 빌드 |
| `npm run preview` | 빌드 결과 미리보기 |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc` 타입 검사 |
| `npm test` | Vitest (jsdom) |

## CI

PR 에는 아래 5개 체크가 필수이며, 브랜치 룰셋 `main-merge-gate` 가 강제한다. 체크 이름은 워크플로 job 이름과 같아야 한다.

`Build` · `Test` (`ci-quality.yml`) · `PR Title Lint` · `Commit Lint` · `Linked Issue Check` (`ci-convention.yml`)

## S3 배포 (CD)

`.github/workflows/cd-s3.yml` 이 `main` push (PR 머지) 와 수동 실행 (Actions 탭의 Run workflow, `workflow_dispatch`) 때 `npm run build` 결과 (`dist/`) 를 S3 버킷에 올린다.

- **secret 3개** (Settings › Secrets and variables › Actions › Secrets): `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY` · `AWS_REGION`.
- **변수** (같은 화면의 Variables): `S3_BUCKET` (버킷 이름, 필수) · `VITE_KAKAO_MAP_APP_KEY` (선택 — 비면 지도 자리에 안내 문구가 나온다). 필수 값이 하나라도 비면 첫 단계에서 `::error::` 로 실패한다.
- **캐시**: 해시가 붙는 `assets/` 는 1년 immutable, 그 밖 (`index.html` · `fonts/` 등) 은 `no-cache` 로 올린다. 옛 `assets/` 파일은 지우지 않는다 (캐시된 옛 `index.html` 이 참조할 수 있다). 쌓이는 것은 버킷 수명 주기 규칙으로 정리한다.
- **IAM 최소 권한**: `s3:ListBucket` (리소스 `arn:aws:s3:::<버킷>`) 과 `s3:PutObject` · `s3:DeleteObject` (리소스 `arn:aws:s3:::<버킷>/*`).
- **main 에서만 실행된다.** 다른 브랜치에서 수동 실행하면 잡을 건너뛴다. 실행 시점에 main head 가 아닌 커밋은 올리지 않는다 (재실행이 사이트를 과거로 되돌리지 않게).
- 워크플로는 버킷을 만들지 않는다. 버킷 · CloudFront, SPA 라우팅 (없는 경로를 `index.html` 로), `/api/` 를 WAS 로 보내는 경로 설정은 인프라 (Terraform) 몫이다. 앱은 API 를 같은 출처의 `/api/` 로 부른다.
- CloudFront 무효화는 하지 않는다. `index.html` 이 `no-cache` 라 원본 캐시 헤더를 따르는 캐시 정책이면 필요 없다.
- CD 는 main 의 Build · Test 를 기다리지 않는다 (PR 단계 통과가 머지 조건).
