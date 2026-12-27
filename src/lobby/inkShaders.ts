/** 수묵화풍 로비 셰이더 */
export const COMMON = /* glsl */ `
uniform sampler2D uLand, uReg, uLines, uNoise, tColor, tDepth;
uniform vec2 uOrg, uSize, uPx; uniform float uLift, uTime, uMap, uHot, uHotK, uSunR, uGlow, uCell; uniform int uSlices;
uniform vec3 uCam, uLit, uSun, cPaper, cSky, cFar, cInk, cWash, cSea, cSeaInk, cCloud, cCloudLow, cSun, uTints[9];
vec2 uvOf(vec2 p) { return (p - uOrg) / uSize; }
/** 나라 밖 북쪽 땅은 그리다 만 빈 종이로 사라진다 (자료가 끊기는 모서리를 가린다) */
/** 옛 지도로 바뀔 때 지역 선택 지도(등장방형, 위도 38도 기준)와 겹치게 동서를 펴는 배율 */
float spread(float z) { return mix(1.0, 0.788011 / cos((38.05 - z / 111.195) * 0.01745329), smoothstep(0.0, 1.0, uMap)); }
float blank(vec2 p) { return max(max(smoothstep(440.0, 540.0, -0.75 * p.x - p.y), smoothstep(-562.0, -608.0, p.y)), smoothstep(370.0, 425.0, p.x) * smoothstep(-420.0, -500.0, p.y)); }
vec4 landAt(vec2 p) { return texture2D(uLand, uvOf(p)); }
`;
export const LAND_V = /* glsl */ `
varying vec3 vP;
void main() { vec4 q = landAt(position.xz); vP = vec3(position.x, q.x * uLift * (1.0 - uMap) * (1.0 - blank(position.xz)) + 1.5 * uMap, position.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP.x * spread(vP.z), vP.yz, 1.0); }`;
export const LAND_F = /* glsl */ `
varying vec3 vP;
void main() {
  vec2 p = vP.xz; vec4 q = landAt(p), wob = texture2D(uNoise, p * 0.012);
  if (q.w + (wob.z - 0.5) * 1.2 < 0.0) discard;
  if (blank(p) > 0.97 || (p.x < -340.0 && p.y > -150.0)) discard;   // 자료 가장자리에 걸린 건너편 땅 조각은 뺀다
  float e = uCell; vec3 n = normalize(vec3(landAt(p - vec2(e, 0.)).x - landAt(p + vec2(e, 0.)).x, 2.0 * e / uLift, landAt(p - vec2(0., e)).x - landAt(p + vec2(0., e)).x));
  float h = q.x, rel = h - q.y, ridge = h - q.z, dist = distance(uCam, vP);
  // 준법: 비탈을 따라 내려오는 붓결
  vec2 k = abs(n.xz) / (abs(n.x) + abs(n.z) + 1e-4);
  float st = texture2D(uNoise, vec2(p.y * 0.055, h * 0.16)).z * k.x + texture2D(uNoise, vec2(p.x * 0.055 + 0.4, h * 0.16)).z * k.y;
  float st2 = texture2D(uNoise, vec2(p.y * 0.16, h * 0.4)).z * k.x + texture2D(uNoise, vec2(p.x * 0.16 + 0.4, h * 0.4)).z * k.y;
  float steep = smoothstep(0.12, 0.75, 1.0 - n.y), dark = 1.0 - clamp(dot(n, uLit) * 0.5 + 0.5, 0.0, 1.0);
  float tone = smoothstep(0.12, 1.9, h) * 0.55 + smoothstep(0.02, 0.45, ridge) * 0.45;
  float ink = tone * (0.35 + 0.65 * dark) + steep * (0.18 + 0.7 * dark) * smoothstep(0.05, 0.5, h);
  ink *= 0.62 + 0.75 * smoothstep(0.25, 0.8, st) * (0.6 + 0.4 * st2);
  // 산자락은 번져서 사라진다
  ink *= mix(0.3, 1.0, smoothstep(-0.25, 0.25, rel + (wob.x - 0.5) * 0.25));
  // 뾰족한 능선은 짙은 붓 한 번
  ink += smoothstep(0.16, 0.42, ridge + (st - 0.5) * 0.12) * 0.38;
  ink = clamp(ink, 0.0, 0.96);
  vec3 col = cPaper * (0.965 + 0.07 * wob.y);
  col = mix(col, cWash, 0.34 * smoothstep(0.08, 0.7, h) * (0.5 + wob.x));
  col = mix(col, cInk, ink);
  col = mix(col, vec3(0.80, 0.25, 0.14), uGlow * 0.34 * smoothstep(0.1, 0.85, dot(n, uLit)) * smoothstep(0.1, 0.9, h));
  // 바닷가 먹선
  col = mix(col, cInk, 0.55 * (1.0 - smoothstep(0.0, 1.1, q.w)) * (0.5 + 0.5 * wob.z) * (1.0 - 0.5 * uMap));
  vec2 ln = texture2D(uLines, uvOf(p + (wob.xy - 0.5) * 3.0)).rg;
  col = mix(col, cSeaInk, smoothstep(0.15 + 0.5 * (1.0 - smoothstep(150.0, 600.0, dist)), 0.75 + 0.25 * (1.0 - smoothstep(150.0, 600.0, dist)), ln.r) * 0.75);
  col = mix(col, vec3(0.70, 0.18, 0.12), ln.g * (0.30 * smoothstep(180.0, 520.0, dist) * (1.0 - steep) + 0.08 + 0.3 * uMap));
  float r = floor(texture2D(uReg, uvOf(p)).r * 255.0 + 0.5);
  float hot = 0.0; for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1.2 : 1.2, i == 0 || i == 2 ? -1.2 : 1.2); hot += abs(texture2D(uReg, uvOf(p + o + (wob.xy - 0.5) * 6.0)).r * 255.0 - uHot) < 0.5 ? 0.25 * uHotK : 0.0; }
  col = mix(col, col * 0.8 + vec3(0.27, 0.19, 0.09), hot * 0.5);
  // 옛 지도로: 지역 색이 배어든다
  vec3 flatC = r > 0.5 && r < 9.5 ? uTints[int(r) - 1] : cPaper * 0.97;
  col = mix(col, flatC * (1.0 - 0.32 * ink) , uMap * 0.92);
  // 나라 밖은 빈 종이로
  float out1 = (r > 9.5 || r < 0.5) ? smoothstep(0.0, 6.0, q.w) : 0.0;
  col = mix(col, cPaper, max(out1 * 0.62, blank(p)));
  gl_FragColor = vec4(col, 1.0);
}`;
export const SEA_V = /* glsl */ `
varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
export const SEA_F = /* glsl */ `
varying vec3 vP;
void main() {
  vec2 p = vP.xz; p.x /= spread(p.y); vec2 u = uvOf(p); vec2 inb = step(vec2(0.0), u) * step(u, vec2(1.0));
  float d = inb.x * inb.y > 0.5 ? -texture2D(uLand, u).w : 30.0, dist = distance(uCam, vP);
  vec4 a = texture2D(uNoise, p * 0.0035 + uTime * 0.0006), b = texture2D(uNoise, p * 0.02 - uTime * 0.002);
  vec3 col = mix(cSea, cPaper, 0.28 + 0.35 * smoothstep(0.35, 0.8, a.x));
  // 물결: 옛 그림의 가는 물결선
  float lod = clamp(log2(dist / 210.0), 0.0, 3.0), l0 = floor(lod), line = 0.0;
  for (int i = 0; i < 2; i++) {
    float s = exp2(-l0 - float(i)); vec2 q = p * s; vec4 m = texture2D(uNoise, q * 0.006 + float(i) * 0.37 - uTime * 0.0004), m2 = texture2D(uNoise, q * vec2(0.012, 0.03) + 0.2);
    float w = q.y * 0.30 + (m.x - 0.5) * 3.2 + sin(q.x * 0.16 + m.y * 5.0) * 0.30 + uTime * 0.05, fw = fwidth(w), f = abs(fract(w) - 0.5);
    float k = (1.0 - smoothstep(0.045, 0.045 + max(fw * 1.2, 0.04), f)) * smoothstep(0.40, 0.72, m2.x * 0.6 + m.y * 0.4) * (1.0 - smoothstep(0.25, 0.6, fw));
    line += k * (i == 0 ? 1.0 - fract(lod) : fract(lod));
  }
  col = mix(col, cSeaInk, line * smoothstep(3.0, 14.0, d) * 0.5);
  // 바닷가: 흰 물거품과 밀려오는 테
  float shore = exp(-max(d, 0.0) / 5.0), rim = sin(d * 1.25 + uTime * 0.7 + a.y * 5.0);
  col = mix(col, vec3(0.985, 0.975, 0.94), clamp(shore * 0.85 + smoothstep(0.6, 1.0, rim) * exp(-max(d, 0.0) / 9.0) * 0.55, 0.0, 1.0));
  col = mix(col, cSea * 0.4 + cPaper * 0.6, uMap * 0.6); col = mix(col, cPaper, blank(p));
  gl_FragColor = vec4(col, 1.0);
}`;
export const FLAG_V = /* glsl */ `
attribute float kind; varying vec3 vC;
void main() {
  vec4 o = instanceMatrix * vec4(0., 0., 0., 1.); float d = distance(uCam, o.xyz), s = clamp(d * 0.022, 4.0, 13.0) * (1.0 - uMap);
  vec4 v = viewMatrix * o; float x = position.x, y = position.y;
  if (kind > 0.5) v.xy += vec2((x - 0.5) * 0.07, y + 0.5) * vec2(s, s * 1.9);
  else { float w = sin(x * 6.0 - uTime * 4.2 + o.x) * 0.10 * x; v.xy += vec2(x * 0.95, 1.42 + y * 0.72 * (1.0 - 0.25 * x) + w) * s; }
  vC = instanceColor; gl_Position = projectionMatrix * v;
}`;
export const FLAG_F = /* glsl */ `varying vec3 vC; void main() { gl_FragColor = vec4(mix(vC, cPaper, 0.12), 1.0); }`;
export const QUAD_V = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const COMPOSITE = /* glsl */ `
varying vec2 vUv; uniform mat4 uInv;
const float NEAR = 8.0, FAR = 6000.0;
float lin(vec2 u) { float z = texture2D(tDepth, u).x * 2.0 - 1.0; return 2.0 * NEAR * FAR / (FAR + NEAR - z * (FAR - NEAR)); }
void main() {
  vec2 px = uPx; vec4 g = texture2D(uNoise, gl_FragCoord.xy / 256.0), g2 = texture2D(uNoise, gl_FragCoord.xy / 900.0);
  vec2 u = vUv + (g.xy - 0.5) * px * 1.6;
  vec3 col = texture2D(tColor, u).rgb; float z = lin(vUv), raw = texture2D(tDepth, vUv).x;
  vec4 wp = uInv * vec4(vUv * 2.0 - 1.0, raw * 2.0 - 1.0, 1.0); vec3 P = wp.xyz / wp.w, V = normalize(P - uCam); float D = raw > 0.99999 ? 1e5 : distance(P, uCam);
  // 하늘
  vec3 sky = mix(cFar, cSky, smoothstep(0.0, 0.32, V.y + (g2.x - 0.5) * 0.05));
  float sd = dot(V, uSun);
  sky = mix(sky, vec3(0.93, 0.50, 0.30), uGlow * 0.55 * smoothstep(0.86, 1.0, sd));
  sky = mix(sky, cSun, uGlow * smoothstep(uSunR - 0.00012, uSunR + 0.00012, sd + (g.z - 0.5) * 0.0001));
  // 먹 윤곽선: 깊이가 끊기는 앞산의 가장자리
  float wd = (0.8 + 1.3 * g2.y) * max(1.0, 1.0 / (px.y * 900.0)), o = 0.0;
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; float q = lin(vUv + vec2(cos(a), sin(a)) * px * wd); o = max(o, (q - z) / z); }
  float edge = smoothstep(0.018, 0.06, o) * (1.0 - smoothstep(500.0, 1300.0, D)) * (1.0 - uMap) * step(D, 9e4);
  col = mix(col, cInk, edge * (0.55 + 0.4 * g2.z));
  // 먼 산은 옅은 먹으로 물러난다
  float fog = 1.0 - exp(-pow(max(D - 170.0 - uCam.y * 1.5, 0.0) / (620.0 + uCam.y * 1.8), 1.35)); fog *= (1.0 - smoothstep(0.35, 0.8, -V.y)) * (1.0 - uMap);
  col = D > 9e4 ? sky : mix(col, sky, max(clamp(fog, 0.0, 0.9), max(smoothstep(850.0, 1500.0, D), blank(P.xz) * smoothstep(120.0, 420.0, D)) * (1.0 - smoothstep(0.25, 0.6, -V.y))));
  // 구름: 높이마다 한 겹씩, 산에 닿는 데서 부드럽게 가려진다
  vec3 cl = vec3(0.0); float T = 1.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uSlices) break;
    float f = (float(i) + 0.5 + (g.w - 0.5) * 0.9) / float(uSlices); f = uCam.y > 14.0 ? 1.0 - f : f;
    float y = mix(4.0, 21.0, f), t = (y - uCam.y) / V.y; if (t < 0.0 || t > 2600.0) continue;
    vec2 c = uCam.xz + V.xz * t; vec2 uu = uvOf(c); vec4 L = texture2D(uLand, clamp(uu, 0.001, 0.999));
    vec2 rim = smoothstep(0.0, 0.1, uu) * smoothstep(0.0, 0.1, 1.0 - uu);   // 자료 밖으로 산 구름이 늘어지지 않게
    float cover = smoothstep(0.12, 0.75, L.y) * 0.24 * rim.x * rim.y + 0.02;
    vec2 wind = vec2(uTime * 0.00085, uTime * 0.00022);
    float far = smoothstep(350.0, 1300.0, t);
    float n = texture2D(uNoise, c * 0.0026 + wind + f * 0.05).x * 0.66 + mix(texture2D(uNoise, c * 0.0115 + wind * 2.6 - f * 0.09).y, texture2D(uNoise, c * 0.0045 + wind * 2.0).x, far) * 0.34 - far * 0.06;
    float shape = 1.0 - abs(f - 0.42) * 1.15;
    float a = smoothstep(0.66 - cover, 0.86 - cover * 0.8, n * (0.72 + 0.36 * shape));
    a *= smoothstep(0.0, 14.0, D - t) * smoothstep(20.0, 90.0, t) * smoothstep(0.015, 0.11, abs(V.y)) * (1.0 - smoothstep(1100.0, 2400.0, t));
    a *= 1.0 - pow(1.0 - min(1.0, 0.62), 8.0 / float(uSlices)) * 0.4; a *= 0.6 * (1.0 - uMap);
    vec3 cc = mix(cCloudLow, cCloud, clamp(0.35 + f * 0.8 + (n - 0.6), 0.0, 1.0)); cc = mix(cc, cFar, smoothstep(300.0, 1300.0, t) * 0.6);
    cl += T * a * cc; T *= 1.0 - a;
  }
  col = col * T + cl;
  // 한지 결
  float fib = texture2D(uNoise, gl_FragCoord.xy * vec2(0.0011, 0.011)).w * 0.5 + texture2D(uNoise, gl_FragCoord.yx * vec2(0.0013, 0.009) + 0.3).w * 0.5;
  col *= 0.955 + 0.05 * g.w + 0.05 * fib;
  col = mix(col, col * vec3(0.93, 0.89, 0.82), smoothstep(0.45, 1.0, length((vUv - 0.5) * vec2(1.15, 1.25))) * 0.7);
  gl_FragColor = vec4(col, 1.0);
}`;
export const LABEL_V = /* glsl */ `
uniform vec3 uAt; uniform float uAsp, uSide; varying vec2 vUv;
void main() { vUv = uv; vec4 c = projectionMatrix * viewMatrix * vec4(uAt, 1.0);
  // 메뉴 뒤로 들어가지 않게 옆으로 비키고, 화면 위로 넘치지 않게
  c.x = uSide * clamp(uSide * c.x, 0.42 * c.w, 0.9 * c.w); c.y = clamp(c.y, -0.75 * c.w, 0.5 * c.w); c.xy += position.xy * vec2(1.0 / uAsp, 1.0) * 0.21 * c.w + vec2(0.0, 0.25) * c.w; gl_Position = c; }`;
export const LABEL_F = /* glsl */ `
uniform sampler2D tText; uniform float uK; varying vec2 vUv;
void main() {
  float a = texture2D(tText, vUv).a, n = texture2D(uNoise, vUv * vec2(0.5, 1.0)).x, m = texture2D(uNoise, vUv * vec2(1.0, 2.0)).z;
  // 문턱이 내려오며 글자가 번져 나오고, 다 나온 뒤에는 또렷하다
  float th = mix(1.25, 0.72, smoothstep(0.0, 1.0, uK)), v = a + (n - 0.5) * 0.5 * (1.0 - uK);
  float core = smoothstep(th - 0.05 - 0.3 * (1.0 - uK), th + 0.12, v) * (0.82 + 0.25 * m);
  float halo = smoothstep(0.05, 0.9, a) * 0.16 * sin(3.14159 * min(uK, 0.62) / 0.8);
  // 짙은 산 위에서도 읽히게 글씨 둘레에 한지 빛을 깐다
  float glow = smoothstep(0.0, 0.7, a) * 0.6 * smoothstep(0.3, 0.9, uK), ink = clamp(core + halo, 0.0, 0.95) * smoothstep(0.0, 0.25, uK), al = ink + glow * (1.0 - ink);
  gl_FragColor = vec4(mix(cPaper, cInk, ink / max(al, 0.001)), al);
}`;
