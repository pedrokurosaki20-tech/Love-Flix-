export function buildVideoEnhancementEngineScript(): string {
  return `
      const VideoEnhancementEngine = (function() {
        const VS_FLIP_SRC = [
          '#version 300 es',
          'in vec2 aPos;',
          'out vec2 vUv;',
          'void main() {',
          '  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);',
          '  gl_Position = vec4(aPos, 0.0, 1.0);',
          '}',
        ].join('\\n');

        const VS_PASS_SRC = [
          '#version 300 es',
          'in vec2 aPos;',
          'out vec2 vUv;',
          'void main() {',
          '  vUv = aPos * 0.5 + 0.5;',
          '  gl_Position = vec4(aPos, 0.0, 1.0);',
          '}',
        ].join('\\n');

        const FS_PASS1_SRC = [
          '#version 300 es',
          'precision highp float;',
          'uniform sampler2D uTex;',
          'uniform vec2 uSrcSize;',
          'uniform vec2 uDstSize;',
          'uniform float uDeblock;',
          'uniform float uSrcSharpen;',
          'uniform float uAntiRing;',
          'uniform float uDownscale;',
          'in vec2 vUv;',
          'out vec4 fragColor;',
          'float getLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
          'vec3 sampleCatmullRom(vec2 uv, vec2 texSize, vec2 invSize) {',
          '  vec2 pos = uv * texSize;',
          '  vec2 tc = floor(pos - 0.5) + 0.5;',
          '  vec2 f = pos - tc;',
          '  vec2 f2 = f * f;',
          '  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));',
          '  vec2 w1 = 1.0 + f2 * (-2.5 + 1.5 * f);',
          '  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));',
          '  vec2 w3 = f2 * (-0.5 + 0.5 * f);',
          '  vec2 w12 = w1 + w2;',
          '  vec2 offset12 = w2 / max(w12, vec2(1e-5));',
          '  vec2 uv0 = (tc - 1.0) * invSize;',
          '  vec2 uv12 = (tc + offset12) * invSize;',
          '  vec2 uv3 = (tc + 2.0) * invSize;',
          '  vec3 r0 = texture(uTex, vec2(uv0.x, uv0.y)).rgb * (w0.x * w0.y)',
          '          + texture(uTex, vec2(uv12.x, uv0.y)).rgb * (w12.x * w0.y)',
          '          + texture(uTex, vec2(uv3.x, uv0.y)).rgb * (w3.x * w0.y);',
          '  vec3 r1 = texture(uTex, vec2(uv0.x, uv12.y)).rgb * (w0.x * w12.y)',
          '          + texture(uTex, vec2(uv12.x, uv12.y)).rgb * (w12.x * w12.y)',
          '          + texture(uTex, vec2(uv3.x, uv12.y)).rgb * (w3.x * w12.y);',
          '  vec3 r2 = texture(uTex, vec2(uv0.x, uv3.y)).rgb * (w0.x * w3.y)',
          '          + texture(uTex, vec2(uv12.x, uv3.y)).rgb * (w12.x * w3.y)',
          '          + texture(uTex, vec2(uv3.x, uv3.y)).rgb * (w3.x * w3.y);',
          '  vec3 bicubic = r0 + r1 + r2;',
          '  if (uAntiRing > 0.01) {',
          '    vec3 n00 = texture(uTex, tc * invSize).rgb;',
          '    vec3 n10 = texture(uTex, (tc + vec2(1.0, 0.0)) * invSize).rgb;',
          '    vec3 n01 = texture(uTex, (tc + vec2(0.0, 1.0)) * invSize).rgb;',
          '    vec3 n11 = texture(uTex, (tc + vec2(1.0, 1.0)) * invSize).rgb;',
          '    vec3 mn = min(min(n00, n10), min(n01, n11));',
          '    vec3 mx = max(max(n00, n10), max(n01, n11));',
          '    bicubic = mix(bicubic, clamp(bicubic, mn, mx), uAntiRing);',
          '  }',
          '  return clamp(bicubic, 0.0, 1.0);',
          '}',
          'void main() {',
          '  vec2 invSrc = 1.0 / max(uSrcSize, vec2(1.0));',
          '  if (uDownscale >= 0.5) {',
          '    vec2 span = clamp((uSrcSize / max(uDstSize, vec2(1.0))) * 0.45, 0.5, 2.8) * invSrc;',
          '    vec3 c = texture(uTex, vUv).rgb * 0.25;',
          '    c += texture(uTex, vUv + vec2(-span.x, 0.0)).rgb * 0.125;',
          '    c += texture(uTex, vUv + vec2(span.x, 0.0)).rgb * 0.125;',
          '    c += texture(uTex, vUv + vec2(0.0, -span.y)).rgb * 0.125;',
          '    c += texture(uTex, vUv + vec2(0.0, span.y)).rgb * 0.125;',
          '    c += texture(uTex, vUv + vec2(-span.x, -span.y)).rgb * 0.0625;',
          '    c += texture(uTex, vUv + vec2(span.x, -span.y)).rgb * 0.0625;',
          '    c += texture(uTex, vUv + vec2(-span.x, span.y)).rgb * 0.0625;',
          '    c += texture(uTex, vUv + vec2(span.x, span.y)).rgb * 0.0625;',
          '    fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
          '    return;',
          '  }',
          '  vec3 color = sampleCatmullRom(vUv, uSrcSize, invSrc);',
          '  if (uDeblock > 0.01 || uSrcSharpen > 0.01) {',
          '    vec3 sN = texture(uTex, vUv + vec2(0.0, -invSrc.y)).rgb;',
          '    vec3 sS = texture(uTex, vUv + vec2(0.0, invSrc.y)).rgb;',
          '    vec3 sW = texture(uTex, vUv + vec2(-invSrc.x, 0.0)).rgb;',
          '    vec3 sE = texture(uTex, vUv + vec2(invSrc.x, 0.0)).rgb;',
          '    float lC = getLuma(color);',
          '    float lN = getLuma(sN);',
          '    float lS = getLuma(sS);',
          '    float lW = getLuma(sW);',
          '    float lE = getLuma(sE);',
          '    if (uDeblock > 0.01) {',
          '      float gLen = length(vec2(lE - lW, lS - lN));',
          '      float flatness = 1.0 - smoothstep(0.008, 0.036, gLen);',
          '      if (flatness > 0.01) {',
          '        vec3 dN = sN - color;',
          '        vec3 dS = sS - color;',
          '        vec3 dW = sW - color;',
          '        vec3 dE = sE - color;',
          '        float wN = exp(-dot(dN, dN) * 1400.0);',
          '        float wS = exp(-dot(dS, dS) * 1400.0);',
          '        float wW = exp(-dot(dW, dW) * 1400.0);',
          '        float wE = exp(-dot(dE, dE) * 1400.0);',
          '        float wSum = 1.0 + wN + wS + wW + wE;',
          '        vec3 bilat = (color + sN * wN + sS * wS + sW * wW + sE * wE) / wSum;',
          '        color = mix(color, bilat, uDeblock * flatness);',
          '        lC = getLuma(color);',
          '      }',
          '    }',
          '    if (uSrcSharpen > 0.01) {',
          '      float lNW = getLuma(texture(uTex, vUv + vec2(-invSrc.x, -invSrc.y)).rgb);',
          '      float lNE = getLuma(texture(uTex, vUv + vec2(invSrc.x, -invSrc.y)).rgb);',
          '      float lSW = getLuma(texture(uTex, vUv + vec2(-invSrc.x, invSrc.y)).rgb);',
          '      float lSE = getLuma(texture(uTex, vUv + vec2(invSrc.x, invSrc.y)).rgb);',
          '      float srcAvg = ((lN + lS + lW + lE) * 2.0 + (lNW + lNE + lSW + lSE)) / 12.0;',
          '      float diff = lC - srcAvg;',
          '      float detailGate = smoothstep(0.002, 0.022, abs(diff));',
          '      float lMin = min(lC, min(min(min(lN, lS), min(lW, lE)), min(min(lNW, lNE), min(lSW, lSE))));',
          '      float lMax = max(lC, max(max(max(lN, lS), max(lW, lE)), max(max(lNW, lNE), max(lSW, lSE))));',
          '      float pad = 0.08 * uSrcSharpen;',
          '      float targetL = clamp(lC + diff * (1.35 * uSrcSharpen * detailGate), max(0.0, lMin - pad), min(1.0, lMax + pad));',
          '      float delta = targetL - lC;',
          '      vec3 addC = clamp(color + vec3(delta), 0.0, 1.0);',
          '      float sc = clamp(targetL / max(lC, 0.02), 0.60, 1.50);',
          '      color = mix(addC, clamp(color * sc, 0.0, 1.0), smoothstep(0.03, 0.12, lC));',
          '    }',
          '  }',
          '  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);',
          '}',
        ].join('\\n');

        const FS_PASS2_SRC = [
          '#version 300 es',
          'precision highp float;',
          'uniform sampler2D uTex;',
          'uniform vec2 uSrcSize;',
          'uniform vec2 uDstSize;',
          'uniform float uEdgeTighten;',
          'uniform float uFineSharp;',
          'uniform float uMedClarity;',
          'uniform float uPolish;',
          'in vec2 vUv;',
          'out vec4 fragColor;',
          'float getLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
          'vec2 tightenStep(vec2 uv, vec2 stepBase, vec2 srcPx, float strength) {',
          '  float lC0 = getLuma(texture(uTex, uv).rgb);',
          '  float lN0 = getLuma(texture(uTex, uv + vec2(0.0, -srcPx.y)).rgb);',
          '  float lS0 = getLuma(texture(uTex, uv + vec2(0.0, srcPx.y)).rgb);',
          '  float lW0 = getLuma(texture(uTex, uv + vec2(-srcPx.x, 0.0)).rgb);',
          '  float lE0 = getLuma(texture(uTex, uv + vec2(srcPx.x, 0.0)).rgb);',
          '  float lNW0 = getLuma(texture(uTex, uv + vec2(-srcPx.x, -srcPx.y)).rgb);',
          '  float lNE0 = getLuma(texture(uTex, uv + vec2(srcPx.x, -srcPx.y)).rgb);',
          '  float lSW0 = getLuma(texture(uTex, uv + vec2(-srcPx.x, srcPx.y)).rgb);',
          '  float lSE0 = getLuma(texture(uTex, uv + vec2(srcPx.x, srcPx.y)).rgb);',
          '  float gx = (lNE0 + 2.0 * lE0 + lSE0) - (lNW0 + 2.0 * lW0 + lSW0);',
          '  float gy = (lSW0 + 2.0 * lS0 + lSE0) - (lNW0 + 2.0 * lN0 + lNE0);',
          '  float gMag = length(vec2(gx, gy));',
          '  float gLen = gMag * 0.25;',
          '  if (gLen <= 0.008) return uv;',
          '  vec2 gradDir = vec2(gx, gy) / max(gMag, 1e-4);',
          '  vec2 probe = gradDir * srcPx;',
          '  float lPlus = getLuma(texture(uTex, uv + probe).rgb);',
          '  float lMinus = getLuma(texture(uTex, uv - probe).rgb);',
          '  if ((lPlus - lC0) * (lC0 - lMinus) <= 0.0) return uv;',
          '  float d2 = (lPlus + lMinus) - 2.0 * lC0;',
          '  float mono = clamp(abs(lPlus - lMinus) / (abs(lPlus - lMinus) + abs(d2) + 0.015), 0.0, 1.0);',
          '  float edgeMask = smoothstep(0.008, 0.065, gLen);',
          '  float shift = clamp(d2 * 14.0, -1.0, 1.0) * mono * edgeMask * strength;',
          '  return clamp(uv - gradDir * stepBase * shift, vec2(0.0), vec2(1.0));',
          '}',
          'void main() {',
          '  vec2 px = 1.0 / max(uDstSize, vec2(1.0));',
          '  float scaleFactor = clamp(uDstSize.y / max(uSrcSize.y, 1.0), 1.0, 2.5);',
          '  vec2 srcPx = px * mix(1.0, scaleFactor, 0.82);',
          '  vec3 baseColor = texture(uTex, vUv).rgb;',
          '  if (uEdgeTighten <= 0.005 && uFineSharp <= 0.005 && uMedClarity <= 0.005 && uPolish <= 0.005) {',
          '    fragColor = vec4(baseColor, 1.0);',
          '    return;',
          '  }',
          '  vec2 sampleUv = vUv;',
          '  if (uEdgeTighten > 0.01) {',
          '    sampleUv = tightenStep(sampleUv, srcPx * 0.72, srcPx, uEdgeTighten);',
          '    sampleUv = tightenStep(sampleUv, srcPx * 0.52, srcPx * 0.65, uEdgeTighten * 0.82);',
          '  }',
          '  vec3 color = texture(uTex, sampleUv).rgb;',
          '  float lC = getLuma(color);',
          '  vec2 rFine = px * mix(1.0, scaleFactor, 0.58);',
          '  float lN = getLuma(texture(uTex, sampleUv + vec2(0.0, -rFine.y)).rgb);',
          '  float lS = getLuma(texture(uTex, sampleUv + vec2(0.0, rFine.y)).rgb);',
          '  float lW = getLuma(texture(uTex, sampleUv + vec2(-rFine.x, 0.0)).rgb);',
          '  float lE = getLuma(texture(uTex, sampleUv + vec2(rFine.x, 0.0)).rgb);',
          '  float lNW = getLuma(texture(uTex, sampleUv + vec2(-rFine.x, -rFine.y)).rgb);',
          '  float lNE = getLuma(texture(uTex, sampleUv + vec2(rFine.x, -rFine.y)).rgb);',
          '  float lSW = getLuma(texture(uTex, sampleUv + vec2(-rFine.x, rFine.y)).rgb);',
          '  float lSE = getLuma(texture(uTex, sampleUv + vec2(rFine.x, rFine.y)).rgb);',
          '  float minL = min(lC, min(min(min(lN, lS), min(lW, lE)), min(min(lNW, lNE), min(lSW, lSE))));',
          '  float maxL = max(lC, max(max(max(lN, lS), max(lW, lE)), max(max(lNW, lNE), max(lSW, lSE))));',
          '  float headroom = clamp(min(lC, 1.0 - lC) * 4.5, 0.25, 1.0);',
          '  float lumaDelta = 0.0;',
          '  if (uFineSharp > 0.01) {',
          '    float fineAvg = ((lN + lS + lW + lE) * 2.0 + (lNW + lNE + lSW + lSE)) / 12.0;',
          '    float rawFine = lC - fineAvg;',
          '    float fineMask = smoothstep(0.002, 0.018, abs(rawFine));',
          '    float fineBoost = rawFine * (1.18 * uFineSharp * fineMask * headroom);',
          '    float finePad = 0.095 * uFineSharp;',
          '    float fineTarget = clamp(lC + fineBoost, max(0.0, minL - finePad), min(1.0, maxL + finePad));',
          '    lumaDelta += (fineTarget - lC);',
          '  }',
          '  if (uMedClarity > 0.01) {',
          '    vec2 m = px * clamp(scaleFactor * 1.55, 2.0, 4.2);',
          '    float lMC1 = getLuma(texture(uTex, sampleUv + vec2(-m.x, 0.0)).rgb);',
          '    float lMC2 = getLuma(texture(uTex, sampleUv + vec2(m.x, 0.0)).rgb);',
          '    float lMC3 = getLuma(texture(uTex, sampleUv + vec2(0.0, -m.y)).rgb);',
          '    float lMC4 = getLuma(texture(uTex, sampleUv + vec2(0.0, m.y)).rgb);',
          '    float lMD1 = getLuma(texture(uTex, sampleUv + vec2(-m.x, -m.y) * 0.72).rgb);',
          '    float lMD2 = getLuma(texture(uTex, sampleUv + vec2(m.x, -m.y) * 0.72).rgb);',
          '    float lMD3 = getLuma(texture(uTex, sampleUv + vec2(-m.x, m.y) * 0.72).rgb);',
          '    float lMD4 = getLuma(texture(uTex, sampleUv + vec2(m.x, m.y) * 0.72).rgb);',
          '    float medAvg = (lMC1 + lMC2 + lMC3 + lMC4 + lMD1 + lMD2 + lMD3 + lMD4) * 0.125;',
          '    float rawMed = lC - medAvg;',
          '    float medMask = smoothstep(0.0025, 0.024, abs(rawMed)) * headroom;',
          '    lumaDelta += clamp(rawMed * uMedClarity * medMask, -0.16, 0.16);',
          '  }',
          '  if (abs(lumaDelta) > 1e-4) {',
          '    vec3 additive = clamp(color + vec3(lumaDelta), 0.0, 1.0);',
          '    float ratio = clamp((lC + lumaDelta) / max(lC, 0.02), 0.52, 1.62);',
          '    vec3 scaled = clamp(color * ratio, 0.0, 1.0);',
          '    color = mix(additive, scaled, smoothstep(0.03, 0.14, lC));',
          '  }',
          '  if (uPolish > 0.005) {',
          '    vec3 sCurve = color * color * (3.0 - 2.0 * color);',
          '    color = mix(color, sCurve, uPolish);',
          '    float finalL = getLuma(color);',
          '    float satScale = 1.0 + (uPolish * 0.85) * (1.0 - abs(finalL * 2.0 - 1.0));',
          '    color = clamp(vec3(finalL) + (color - vec3(finalL)) * satScale, 0.0, 1.0);',
          '  }',
          '  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);',
          '}',
        ].join('\\n');

        const createEngine = (canvas, videoEl) => {
          let gl = null;
          let glVao = null;
          let glBuf = null;
          let glProg1 = null;
          let glProg2 = null;
          let glTex = null;
          let glFbo = null;
          let glFboTex = null;
          let glFboW = 0;
          let glFboH = 0;
          let glLoc1 = null;
          let glLoc2 = null;
          let glInitTried = false;
          let corsBlocked = false;
          let use2dFallback = false;
          let ctx2d = null;
          let contextLostBound = false;
          let webGpuSupported = false;
          let webGpuProbed = false;
          let externalAiHook = null;
          let backendName = 'none';
          let lastDrawnTime = -1;
          let loopActive = false;
          let scheduleHandle = 0;
          let rvfcHandle = 0;
          let hasNewRvfcFrame = false;

          const probeWebGpuSupport = () => {
            if (webGpuProbed) return;
            webGpuProbed = true;
            try {
              if (typeof navigator !== 'undefined' && navigator.gpu && typeof navigator.gpu.requestAdapter === 'function') {
                navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
                  .then((adapter) => {
                    webGpuSupported = Boolean(adapter);
                  })
                  .catch(() => {
                    webGpuSupported = false;
                  });
              }
            } catch {
              webGpuSupported = false;
            }
          };

          const compileShader = (glCtx, type, source) => {
            const sh = glCtx.createShader(type);
            if (!sh) return null;
            glCtx.shaderSource(sh, source);
            glCtx.compileShader(sh);
            if (!glCtx.getShaderParameter(sh, glCtx.COMPILE_STATUS)) {
              try { console.warn('Love Flix shader error:', glCtx.getShaderInfoLog(sh)); } catch {}
              glCtx.deleteShader(sh);
              return null;
            }
            return sh;
          };

          const buildProgram = (glCtx, vsSrc, fsSrc) => {
            const vs = compileShader(glCtx, glCtx.VERTEX_SHADER, vsSrc);
            const fs = compileShader(glCtx, glCtx.FRAGMENT_SHADER, fsSrc);
            if (!vs || !fs) return null;
            const prog = glCtx.createProgram();
            glCtx.attachShader(prog, vs);
            glCtx.attachShader(prog, fs);
            glCtx.bindAttribLocation(prog, 0, 'aPos');
            glCtx.linkProgram(prog);
            glCtx.deleteShader(vs);
            glCtx.deleteShader(fs);
            if (!glCtx.getProgramParameter(prog, glCtx.LINK_STATUS)) {
              try { console.warn('Love Flix program link error:', glCtx.getProgramInfoLog(prog)); } catch {}
              glCtx.deleteProgram(prog);
              return null;
            }
            return prog;
          };

          const releaseGlObjects = () => {
            if (!gl) return;
            try {
              if (glFboTex) gl.deleteTexture(glFboTex);
              if (glTex) gl.deleteTexture(glTex);
              if (glFbo) gl.deleteFramebuffer(glFbo);
              if (glProg1) gl.deleteProgram(glProg1);
              if (glProg2) gl.deleteProgram(glProg2);
              if (glBuf) gl.deleteBuffer(glBuf);
              if (glVao && typeof gl.deleteVertexArray === 'function') gl.deleteVertexArray(glVao);
            } catch {}
            gl = null;
            glVao = null;
            glBuf = null;
            glProg1 = null;
            glProg2 = null;
            glTex = null;
            glFbo = null;
            glFboTex = null;
            glFboW = 0;
            glFboH = 0;
            glLoc1 = null;
            glLoc2 = null;
          };

          const ensureFbo = (w, h) => {
            if (!gl || !glFbo || !glFboTex) return false;
            if (glFboW === w && glFboH === h) return true;
            glFboW = w;
            glFboH = h;
            gl.bindTexture(gl.TEXTURE_2D, glFboTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo);
            const fboOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            if (!fboOk) {
              releaseGlObjects();
              try {
                ctx2d = canvas.getContext('2d', { alpha: false });
                if (ctx2d) {
                  use2dFallback = true;
                  backendName = 'canvas2d';
                }
              } catch {}
              return false;
            }
            return true;
          };

          const ensurePipeline = () => {
            if (corsBlocked || !canvas) return false;
            if (gl && glProg1 && glProg2 && glTex && glFbo) return true;
            if (glInitTried && !gl && !use2dFallback) return false;
            probeWebGpuSupport();
            if (!glInitTried) {
              glInitTried = true;
              try {
                const ctx = canvas.getContext('webgl2', {
                  alpha: false,
                  antialias: false,
                  depth: false,
                  stencil: false,
                  powerPreference: 'high-performance',
                  preserveDrawingBuffer: false,
                });
                if (ctx) {
                  const p1 = buildProgram(ctx, VS_FLIP_SRC, FS_PASS1_SRC);
                  const p2 = buildProgram(ctx, VS_PASS_SRC, FS_PASS2_SRC);
                  if (p1 && p2) {
                    const vao = typeof ctx.createVertexArray === 'function' ? ctx.createVertexArray() : null;
                    if (vao) ctx.bindVertexArray(vao);
                    const buf = ctx.createBuffer();
                    ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
                    ctx.bufferData(
                      ctx.ARRAY_BUFFER,
                      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
                      ctx.STATIC_DRAW
                    );
                    ctx.enableVertexAttribArray(0);
                    ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 0, 0);
                    if (vao) ctx.bindVertexArray(null);

                    const tex = ctx.createTexture();
                    ctx.bindTexture(ctx.TEXTURE_2D, tex);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

                    const fboTex = ctx.createTexture();
                    ctx.bindTexture(ctx.TEXTURE_2D, fboTex);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
                    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

                    const fbo = ctx.createFramebuffer();
                    ctx.bindFramebuffer(ctx.FRAMEBUFFER, fbo);
                    ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, fboTex, 0);
                    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);

                    gl = ctx;
                    glVao = vao;
                    glBuf = buf;
                    glProg1 = p1;
                    glProg2 = p2;
                    glTex = tex;
                    glFbo = fbo;
                    glFboTex = fboTex;
                    glFboW = 0;
                    glFboH = 0;
                    backendName = 'webgl2';
                    glLoc1 = {
                      uTex: ctx.getUniformLocation(p1, 'uTex'),
                      uSrcSize: ctx.getUniformLocation(p1, 'uSrcSize'),
                      uDstSize: ctx.getUniformLocation(p1, 'uDstSize'),
                      uDeblock: ctx.getUniformLocation(p1, 'uDeblock'),
                      uSrcSharpen: ctx.getUniformLocation(p1, 'uSrcSharpen'),
                      uAntiRing: ctx.getUniformLocation(p1, 'uAntiRing'),
                      uDownscale: ctx.getUniformLocation(p1, 'uDownscale'),
                    };
                    glLoc2 = {
                      uTex: ctx.getUniformLocation(p2, 'uTex'),
                      uSrcSize: ctx.getUniformLocation(p2, 'uSrcSize'),
                      uDstSize: ctx.getUniformLocation(p2, 'uDstSize'),
                      uEdgeTighten: ctx.getUniformLocation(p2, 'uEdgeTighten'),
                      uFineSharp: ctx.getUniformLocation(p2, 'uFineSharp'),
                      uMedClarity: ctx.getUniformLocation(p2, 'uMedClarity'),
                      uPolish: ctx.getUniformLocation(p2, 'uPolish'),
                    };
                    if (!contextLostBound) {
                      contextLostBound = true;
                      canvas.addEventListener('webglcontextlost', (e) => {
                        e.preventDefault();
                        releaseGlObjects();
                        glInitTried = false;
                        backendName = 'none';
                      });
                    }
                    return true;
                  }
                }
              } catch {
                releaseGlObjects();
              }
              try {
                ctx2d = canvas.getContext('2d', { alpha: false });
                if (ctx2d) {
                  use2dFallback = true;
                  backendName = 'canvas2d';
                  return true;
                }
              } catch {}
              return false;
            }
            return use2dFallback && Boolean(ctx2d);
          };

          const computeUniforms = (plan, state, throttleLevel) => {
            if (!plan || !plan.active) {
              return {
                active: false,
                outW: plan ? plan.outputWidth : 0,
                outH: plan ? plan.outputHeight : 0,
                deblock: 0,
                srcSharpen: 0,
                edgeTighten: 0,
                fineSharp: 0,
                medClarity: 0,
                polish: 0,
                antiRing: 0.65,
                downscale: 0,
              };
            }

            if (plan.downscale >= 0.5) {
              const sharpNormDown = state.enhancementEnabled ? Math.max(0, Math.min(1, state.sharpeningLevel / 100)) : 0;
              return {
                active: true,
                outW: plan.outputWidth,
                outH: plan.outputHeight,
                deblock: 0,
                srcSharpen: 0,
                edgeTighten: 0,
                fineSharp: sharpNormDown * (plan.outputTierHeight >= 720 ? 0.18 : 0.08),
                medClarity: 0,
                polish: 0,
                antiRing: 0.65,
                downscale: 1,
              };
            }

            const enhanceOn = Boolean(state.enhancementEnabled);
            if (!enhanceOn) {
              // Pure Catmull-Rom upscaling without sharpening/denoise filters
              return {
                active: plan.isUpscaledOutput,
                outW: plan.outputWidth,
                outH: plan.outputHeight,
                deblock: 0,
                srcSharpen: 0,
                edgeTighten: 0,
                fineSharp: 0,
                medClarity: 0,
                polish: 0,
                antiRing: 0.68,
                downscale: 0,
              };
            }

            const sharpScalar = Math.max(0, Math.min(1, (Number(state.sharpeningLevel) || 0) / 100));
            const sharpGain = sharpScalar * 1.45; // 68% default ~= 0.99x nominal baseline
            const perfScale = state.performanceMode === 'balanced' ? 0.78 : 1.0;
            const srcH = plan.sourceHeight || 720;

            let baseDeblock = state.denoiseEnabled ? (srcH <= 540 ? 0.22 : srcH < 980 ? 0.17 : 0.11) : 0;
            let baseSrcSharp = (srcH <= 540 ? 1.02 : srcH < 980 ? 0.85 : 0.62) * sharpGain;
            let baseEdgeTighten = (plan.isUpscaledOutput ? (srcH <= 540 ? 1.28 : 1.08) : 0.65) * sharpGain * perfScale;
            let baseFineSharp = (srcH <= 540 ? 1.05 : srcH < 980 ? 0.88 : 0.72) * sharpGain;
            let baseMedClarity = (srcH <= 540 ? 0.78 : srcH < 980 ? 0.62 : 0.44) * sharpGain * perfScale;
            let basePolish = (srcH <= 540 ? 0.10 : 0.075) * (state.performanceMode === 'balanced' ? 0.7 : 1.0);
            const antiRing = srcH <= 540 ? 0.56 : srcH < 980 ? 0.62 : 0.70;

            // Dynamic throttle adaptation from VideoPerformanceMonitor
            if (throttleLevel === 1) {
              baseMedClarity = 0;
              baseEdgeTighten *= 0.6;
              basePolish *= 0.5;
            } else if (throttleLevel >= 2) {
              baseEdgeTighten = 0;
              baseMedClarity = 0;
              basePolish = 0;
              baseFineSharp *= 0.55;
            }

            return {
              active: true,
              outW: plan.outputWidth,
              outH: plan.outputHeight,
              deblock: baseDeblock,
              srcSharpen: baseSrcSharp,
              edgeTighten: baseEdgeTighten,
              fineSharp: baseFineSharp,
              medClarity: baseMedClarity,
              polish: basePolish,
              antiRing,
              downscale: 0,
            };
          };

          const renderFrame = (plan, state, throttleLevel, onCorsBlocked) => {
            if (corsBlocked || !videoEl || !canvas) return false;
            if ((videoEl.videoWidth || 0) <= 0 || (videoEl.videoHeight || 0) <= 0 || videoEl.readyState < 2) return false;

            const u = computeUniforms(plan, state, throttleLevel);
            if (!u.active) return false;
            if (!ensurePipeline()) return false;

            const natW = videoEl.videoWidth;
            const natH = videoEl.videoHeight;
            const outW = u.outW;
            const outH = u.outH;
            if (canvas.width !== outW || canvas.height !== outH) {
              canvas.width = outW;
              canvas.height = outH;
            }

            const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
            try {
              if (externalAiHook && typeof externalAiHook === 'function') {
                const handled = externalAiHook(videoEl, canvas, plan, u);
                if (handled) {
                  lastDrawnTime = videoEl.currentTime || 0;
                  return { ok: true, drawMs: (performance.now ? performance.now() : Date.now()) - t0 };
                }
              }

              if (use2dFallback && ctx2d) {
                ctx2d.imageSmoothingEnabled = true;
                ctx2d.imageSmoothingQuality = u.downscale ? 'low' : 'high';
                const sharpFactor = state.enhancementEnabled && state.sharpeningLevel > 40 ? 1.07 : 1.02;
                ctx2d.filter = state.enhancementEnabled
                  ? 'contrast(' + sharpFactor.toFixed(2) + ') saturate(1.04)'
                  : 'none';
                ctx2d.drawImage(videoEl, 0, 0, outW, outH);
                lastDrawnTime = videoEl.currentTime || 0;
                return { ok: true, drawMs: (performance.now ? performance.now() : Date.now()) - t0 };
              }

              if (!ensureFbo(outW, outH)) {
                if (use2dFallback && ctx2d) {
                  ctx2d.imageSmoothingEnabled = true;
                  ctx2d.imageSmoothingQuality = u.downscale ? 'low' : 'high';
                  ctx2d.drawImage(videoEl, 0, 0, outW, outH);
                  lastDrawnTime = videoEl.currentTime || 0;
                  return { ok: true, drawMs: (performance.now ? performance.now() : Date.now()) - t0 };
                }
                return false;
              }

              if (glVao) gl.bindVertexArray(glVao);

              // Pass 1: Bilateral Denoise + Source De-blur + Catmull-Rom Bicubic -> FBO
              gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo);
              gl.viewport(0, 0, outW, outH);
              gl.useProgram(glProg1);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, glTex);
              gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoEl);
              gl.uniform1i(glLoc1.uTex, 0);
              gl.uniform2f(glLoc1.uSrcSize, natW, natH);
              gl.uniform2f(glLoc1.uDstSize, outW, outH);
              gl.uniform1f(glLoc1.uDeblock, u.deblock);
              gl.uniform1f(glLoc1.uSrcSharpen, u.srcSharpen);
              gl.uniform1f(glLoc1.uAntiRing, u.antiRing);
              gl.uniform1f(glLoc1.uDownscale, u.downscale);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

              // Pass 2: Edge Tightening + Adaptive Sharpening + Tone Balance -> Canvas
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              gl.viewport(0, 0, outW, outH);
              gl.useProgram(glProg2);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, glFboTex);
              gl.uniform1i(glLoc2.uTex, 0);
              gl.uniform2f(glLoc2.uSrcSize, natW, natH);
              gl.uniform2f(glLoc2.uDstSize, outW, outH);
              gl.uniform1f(glLoc2.uEdgeTighten, u.edgeTighten);
              gl.uniform1f(glLoc2.uFineSharp, u.fineSharp);
              gl.uniform1f(glLoc2.uMedClarity, u.medClarity);
              gl.uniform1f(glLoc2.uPolish, u.polish);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

              if (glVao) gl.bindVertexArray(null);
              lastDrawnTime = videoEl.currentTime || 0;
              return { ok: true, drawMs: (performance.now ? performance.now() : Date.now()) - t0 };
            } catch (err) {
              if (err && (err.name === 'SecurityError' || String(err).includes('tainted'))) {
                corsBlocked = true;
                dispose();
                if (typeof onCorsBlocked === 'function') onCorsBlocked();
              }
              return false;
            }
          };

          const stopLoop = () => {
            loopActive = false;
            if (scheduleHandle) {
              try { cancelAnimationFrame(scheduleHandle); } catch {}
              scheduleHandle = 0;
            }
            if (rvfcHandle && videoEl && typeof videoEl.cancelVideoFrameCallback === 'function') {
              try { videoEl.cancelVideoFrameCallback(rvfcHandle); } catch {}
              rvfcHandle = 0;
            }
          };

          const deactivate = () => {
            stopLoop();
            if (canvas) canvas.classList.remove('active');
            if (videoEl) videoEl.style.filter = '';
          };

          const armRvfc = () => {
            if (!loopActive || !videoEl || typeof videoEl.requestVideoFrameCallback !== 'function') return;
            rvfcHandle = videoEl.requestVideoFrameCallback(() => {
              hasNewRvfcFrame = true;
              if (loopActive) armRvfc();
            });
          };

          const startLoop = (onTick) => {
            if (loopActive || corsBlocked) return;
            loopActive = true;
            hasNewRvfcFrame = true;
            armRvfc();
            const step = () => {
              if (!loopActive || document.hidden || !videoEl || videoEl.paused || videoEl.ended) {
                stopLoop();
                return;
              }
              const ct = videoEl.currentTime || 0;
              const needDraw = hasNewRvfcFrame || Math.abs(ct - lastDrawnTime) > 0.0005 || !canvas.classList.contains('active');
              if (needDraw) {
                hasNewRvfcFrame = false;
                if (typeof onTick === 'function') onTick();
              }
              if (loopActive) {
                scheduleHandle = requestAnimationFrame(step);
              }
            };
            scheduleHandle = requestAnimationFrame(step);
          };

          const dispose = () => {
            stopLoop();
            releaseGlObjects();
            ctx2d = null;
            use2dFallback = false;
            glInitTried = false;
            backendName = 'none';
            if (canvas) {
              canvas.classList.remove('active');
              canvas.width = 1;
              canvas.height = 1;
            }
          };

          const evaluateExternalAiCapability = () => ({
            supported: false,
            reason: 'Super-resolução neural (ESRGAN/ONNX) não executada em tempo real por limite de largura de banda e GPU do dispositivo; ativo upscaling WebGL2 Catmull-Rom + nitidez adaptativa.',
          });

          const registerExternalFrameProcessor = (fn) => {
            externalAiHook = typeof fn === 'function' ? fn : null;
          };

          const getCapabilities = () => ({
            backend: backendName,
            webGpuAvailable: webGpuSupported,
            corsBlocked,
            aiSuperRes: evaluateExternalAiCapability(),
          });

          return {
            renderFrame,
            startLoop,
            stopLoop,
            deactivate,
            dispose,
            registerExternalFrameProcessor,
            getCapabilities,
            isLoopActive: () => loopActive,
            isCorsBlocked: () => corsBlocked,
          };
        };

        return { createEngine };
      })();
  `;
}
