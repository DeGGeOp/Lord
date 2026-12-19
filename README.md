# 분열된 조선 (分裂朝鮮)

조선이 여러 세력으로 갈라진 가상의 조선 후기를 배경으로 한 **도시건설 + 전략 게임**입니다.
Three.js로 절차적으로 생성한 지형과 한옥 위에서, 건물이 터 닦기부터 지붕까지 한 단계씩 올라가는 모습을 보는 것이 핵심입니다.

> 현재 진행: **1단계(기반)** — 지형, 카메라, HUD 틀. 설계와 진행 상황은 [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)를 보세요.

## 로컬에서 실행

Node.js 20 이상이 필요합니다.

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

주소 뒤에 `?seed=숫자`를 붙이면 다른 지형이 생성됩니다 (예: `?seed=42`).

## GitHub Pages 배포

1. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
2. `main` 브랜치에 push하면 `.github/workflows/deploy.yml`이 빌드 후 자동 배포합니다. (Actions 탭에서 수동 실행도 가능)
3. 주소: `https://<사용자명>.github.io/<저장소명>/`

- 배포 경로(`base`)는 워크플로가 저장소 이름으로 자동 설정합니다. 직접 지정하려면 `VITE_BASE=/경로/ npm run build`.
- 비공개(private) 저장소에서 Pages를 쓰려면 GitHub 유료 요금제(Pro/Team 등)가 필요합니다.

## 조작법

| 입력 | 동작 |
|------|------|
| `W` `A` `S` `D` / 방향키 / 화면 가장자리 | 카메라 이동 |
| 마우스 휠 | 확대·축소 |
| `Q` `E` | 회전 |
| 가운데 버튼 끌기 | 회전·기울기 |
| `PageUp` `PageDown` | 기울기 |
| 오른쪽 버튼 끌기 | 지도 끌어 옮기기 |
| `Space` | 일시정지 / 재개 |
| `1` `2` `3` | 게임 속도 1×·2×·3× |
| `H` | 조작법 보이기/숨기기 |
| `F3` | 디버그 정보 보이기/숨기기 |

## 기술 스택

- Vite + TypeScript + Three.js
- 외부 3D 모델·텍스처 없음 — 모든 지형·건물·나무는 코드로 생성
- UI는 프레임워크 없는 HTML/CSS 오버레이

## 폴더 구조

```
src/
├─ core/      게임 루프, 이벤트 버스, 시드 난수·노이즈
├─ data/      자원·건물·팩션 정의 (데이터 주도)
├─ world/     지형 높이맵, 자연물 배치
├─ entities/  게임 객체 상태 (순수 데이터)
├─ render/    Three.js 렌더링 (지형, 하늘, 나무, 카메라)
└─ ui/        HUD, 도움말, 디버그 패널, 한지 스타일
```
