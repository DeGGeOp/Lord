import { defineConfig } from 'vite';

// GitHub Pages는 https://<user>.github.io/<repo>/ 아래에서 서비스된다.
// VITE_BASE 환경변수로 덮어쓸 수 있다 (배포 워크플로는 저장소 이름으로 자동 설정).
export default defineConfig(({ command, isPreview }) => ({
  base: process.env.VITE_BASE ?? (command === 'build' || isPreview ? '/Lord/' : '/'),
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1000,
  },
}));
