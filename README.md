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
