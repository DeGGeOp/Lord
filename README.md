# 상량

조선이 여러 세력으로 갈라진 가상의 조선 후기를 배경으로 한 **도시건설 + 전략 게임**입니다.
Three.js로 절차적으로 생성한 지형과 한옥 위에서, 건물이 터 닦기부터 지붕까지 한 단계씩 올라가는 모습을 보는 것이 핵심입니다.
'상량'은 한옥의 마지막 마룻대(종도리)를 올리는 의식입니다.

한반도 한 장의 땅에서 아홉 고을 가운데 하나를 골라 마을을 세우고, 여덟 이웃 세력과 겨룹니다.

- 해 보기: https://deggeop.github.io/Lord/
- 지금 되는 것과 앞으로 할 것: [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md) 맨 위 '현재 게임 상태'
- 코드 구조: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · 건물·자원·병종 더하기: [`docs/DATA_GUIDE.md`](docs/DATA_GUIDE.md) · 바뀐 점: [`CHANGELOG.md`](CHANGELOG.md)

## 로컬에서 실행

Node.js 22.12 이상(또는 20.19 이상)이 필요합니다.

```bash
npm install
```

```bash
npm run dev
```

브라우저에서 터미널에 표시된 주소(기본 `http://localhost:5173/`)를 엽니다.

배포용 빌드와 미리보기:

```bash
npm run build
```

```bash
npm run preview
```

미리보기 주소는 `http://localhost:4173/Lord/`입니다.

주소 뒤에 붙이는 값 (개발용):

| 값 | 뜻 |
|---|---|
| `?open=50&region=gyeonggi&seed=42` | 로비를 건너뛰고 그 지도 크기·고을·시드로 새 게임 |
| `?ink=dusk&tier=high&t=30` | 수묵화 로비를 노을(day는 낮)·단계(high·mid·low)·순간(초)을 정해 보기. `&fps=1`은 빠르기 표시 |
| `?hold=1` | 멈춘 채로 시작 |
| `?perf=1` | 성능 재기: 이것만 붙이면 로비를 건너뛰고 다섯 장면을 1·4·8배속으로 재서 표로 보여 준다 (약 4분). [표 복사]로 그대로 옮긴다. 자동 저장은 하지 않는다 |

게임 안에서는 F3을 눌러 [지금 마을 재기]를 고르면 내 마을을 10초 동안 재고, 50ms 넘게 멈칫한 장이 무엇 때문이었는지도 그 아래에 나온다.

## GitHub Pages 배포

1. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
2. `main` 브랜치에 push하면 `.github/workflows/deploy.yml`이 빌드 후 자동 배포합니다. (Actions 탭에서 수동 실행도 가능)
3. 주소: `https://<사용자명>.github.io/<저장소명>/`

- 배포 경로(`base`)는 워크플로가 저장소 이름으로 자동 설정합니다. 직접 지정하려면 `VITE_BASE=/경로/ npm run build`.
- 비공개(private) 저장소에서 Pages를 쓰려면 GitHub 유료 요금제(Pro/Team 등)가 필요합니다.

## 조작법

게임 안에서 `H`를 누르면 같은 표가 나옵니다. 글쇠를 바꾸려면 `src/data/keys.ts`를 고칩니다.

| 입력 | 동작 |
|------|------|
| `W` `A` `S` `D` / 방향키 / 화면 가장자리 | 화면 옮기기 |
| 휠 | 가까이·멀리 (끝까지 멀어지면 한반도 지도) |
| `Q` `E` / 가운데 단추 끌기 | 돌리기 |
| `PageUp` `PageDown` | 내려다보기·눕혀 보기 |
| 오른쪽 단추 끌기 | 땅을 잡아 옮기기 |
| `Space` · `1` `2` `3` | 멈춤 · 정배속 4배속 8배속 |
| 왼쪽 단추 | 고르기 |
| `Esc` | 하던 일 그만두기 → 창 닫기 → 고른 것 풀기 → 멈춤 메뉴 |
| `H` `T` `M` `N` | 조작법 · 발전표 · 팔도 지도 · 지난 소식 |
| `F3` `F4` | 측정 표시 · 개발 도구 |

**짓기** (화면 아래 막대: 건물 · 길 · 성벽 · 부지 · 비탈)

| 입력 | 동작 |
|------|------|
| 왼쪽 단추 | 놓기, 점 찍기 |
| `R` / `Shift`+`R` / 누른 채 마우스 | 돌리기 / 반대로 / 자유롭게 |
| `Tab` | 다른 모양 (구덩이는 계단 벽 바꾸기) |
| `Enter` 또는 두 번 누르기 | 길·성벽·구역 확정 |
| `Backspace` 또는 오른쪽 단추 | 마지막 점 지우기 |
| `Shift` + 왼쪽 단추 | 건물: 이어서 짓기 · 부지: 직각으로 · 길 철거: 교차점까지 한 번에 |
| `Alt` | 부지 그릴 때 달라붙기 끄기 |
| `C` | 부지 그릴 때 굽은 길 따라가기 |

**부대**: 왼쪽 단추나 끌어서 고르기, `Ctrl`+`A` 모두, 오른쪽 단추로 이동·공격, 오른쪽 단추를 끌면 줄의 폭과 방향.

## 시험

| 명령 | 내용 |
|---|---|
| `npm test` | 린트 · 빌드 · 단위 · 통합 · 건물과 사람 모양 |
| `npm run lint` | 코드 규칙 (경고 0이어야 함) |
| `npm run test:e2e` | 화면 조작 |
| `npm run test:visual` | 모양 검사 전부 |
| `npm run test:budget` | 횟수 예산 (그리기 호출·삼각형·길찾기 칸·부지·셰이더) |
| `npm run test:perf` | 성능 장면 |
| `npm run test:soak` | 오래 돌리기 |

브라우저 시험에는 Playwright가 필요합니다 (`npx playwright install chromium`). 배포 워크플로는 이 시험이 통과해야 올립니다.

## 기술 스택

- Vite + TypeScript + Three.js
- 외부 3D 모델·텍스처 없음 — 모든 지형·건물·나무는 코드로 생성
- UI는 프레임워크 없는 HTML/CSS 오버레이
- 저장은 브라우저 안(IndexedDB)에 하며 파일로 내보내고 가져올 수 있습니다
