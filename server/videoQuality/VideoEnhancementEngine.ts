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

        // Pass 1: Catmull-Rom Bicubic Upscaling (or clean 9-tap downscale) + Edge-Preserving Bilateral Deblock & Denoise
        const FS_PASS1_SRC = [
          '#version 300 es',
          'precision highp float;',
          'uniform sampler2D uTex;',
          'uniform vec2 uSrcSize;',
          'uniform vec2 uDstSize;',
          'uniform float uDenoise;',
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
          '  vec3 color = abs(uDstSize.y - uSrcSize.y) < 1.5',
          '    ? texture(uTex, vUv).rgb',
          '    : sampleCatmullRom(vUv, uSrcSize, invSrc);',
          '  if (uDenoise > 0.01) {',
          '    vec3 sN = texture(uTex, vUv + vec2(0.0, -invSrc.y)).rgb;',
          '    vec3 sS = texture(uTex, vUv + vec2(0.0, invSrc.y)).rgb;',
          '    vec3 sW = texture(uTex, vUv + vec2(-invSrc.x, 0.0)).rgb;',
          '    vec3 sE = texture(uTex, vUv + vec2(invSrc.x, 0.0)).rgb;',
          '    vec3 sNW = texture(uTex, vUv + vec2(-invSrc.x, -invSrc.y)).rgb;',
          '    vec3 sNE = texture(uTex, vUv + vec2(invSrc.x, -invSrc.y)).rgb;',
          '    vec3 sSW = texture(uTex, vUv + vec2(-invSrc.x, invSrc.y)).rgb;',
          '    vec3 sSE = texture(uTex, vUv + vec2(invSrc.x, invSrc.y)).rgb;',
          '    float lN = getLuma(sN); float lS = getLuma(sS);',
          '    float lW = getLuma(sW); float lE = getLuma(sE);',
          '    float grad = length(vec2(lE - lW, lS - lN));',
          '    float flatMask = 1.0 - smoothstep(0.025, 0.11, grad);',
          '    if (flatMask > 0.01) {',
          '      vec3 dN = sN - color; vec3 dS = sS - color;',
          '      vec3 dW = sW - color; vec3 dE = sE - color;',
          '      vec3 dNW = sNW - color; vec3 dNE = sNE - color;',
          '      vec3 dSW = sSW - color; vec3 dSE = sSE - color;',
          '      float wN = exp(-dot(dN, dN) * 180.0);',
          '      float wS = exp(-dot(dS, dS) * 180.0);',
          '      float wW = exp(-dot(dW, dW) * 180.0);',
          '      float wE = exp(-dot(dE, dE) * 180.0);',
          '      float wNW = exp(-dot(dNW, dNW) * 210.0) * 0.70;',
          '      float wNE = exp(-dot(dNE, dNE) * 210.0) * 0.70;',
          '      float wSW = exp(-dot(dSW, dSW) * 210.0) * 0.70;',
          '      float wSE = exp(-dot(dSE, dSE) * 210.0) * 0.70;',
          '      float wSum = 1.0 + wN + wS + wW + wE + wNW + wNE + wSW + wSE;',
          '      vec3 bilat = (color + sN * wN + sS * wS + sW * wW + sE * wE + sNW * wNW + sNE * wNE + sSW * wSW + sSE * wSE) / wSum;',
          '      color = mix(color, bilat, clamp(uDenoise, 0.0, 1.0) * flatMask);',
          '    }',
          '  }',
          '  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);',
          '}',
        ].join('\\n');

        // Pass 2: Directional Edge Reconstruction (Gradient Shock-Warp) + Multi-Scale Local Clarity Restoration
        const FS_PASS2_SRC = [
          '#version 300 es',
          'precision highp float;',
          'uniform sampler2D uTex;',
          'uniform vec2 uSrcSize;',
          'uniform vec2 uDstSize;',
          'uniform float uWarp;',
          'uniform float uClarity;',
          'in vec2 vUv;',
          'out vec4 fragColor;',
          'float getLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
          'void main() {',
          '  vec2 px = 1.0 / max(uDstSize, vec2(1.0));',
          '  vec3 mc = texture(uTex, vUv).rgb;',
          '  if (uWarp <= 0.005 && uClarity <= 0.005) {',
          '    fragColor = vec4(clamp(mc, 0.0, 1.0), 1.0);',
          '    return;',
          '  }',
          '  float scaleFactor = clamp(uDstSize.y / max(uSrcSize.y, 1.0), 1.0, 2.6);',
          '  vec3 workColor = mc;',
          '  if (uWarp > 0.005) {',
          '    vec2 d = px * clamp(scaleFactor * 0.95, 1.0, 2.2);',
          '    vec3 tl = texture(uTex, vUv + vec2(-d.x, -d.y)).rgb;',
          '    vec3 tc = texture(uTex, vUv + vec2(0.0, -d.y)).rgb;',
          '    vec3 tr = texture(uTex, vUv + vec2(d.x, -d.y)).rgb;',
          '    vec3 ml = texture(uTex, vUv + vec2(-d.x, 0.0)).rgb;',
          '    vec3 mr = texture(uTex, vUv + vec2(d.x, 0.0)).rgb;',
          '    vec3 bl = texture(uTex, vUv + vec2(-d.x, d.y)).rgb;',
          '    vec3 bc = texture(uTex, vUv + vec2(0.0, d.y)).rgb;',
          '    vec3 br = texture(uTex, vUv + vec2(d.x, d.y)).rgb;',
          '    float lTL = getLuma(tl); float lTC = getLuma(tc); float lTR = getLuma(tr);',
          '    float lML = getLuma(ml); float lMC = getLuma(mc); float lMR = getLuma(mr);',
          '    float lBL = getLuma(bl); float lBC = getLuma(bc); float lBR = getLuma(br);',
          '    float gx = (lTR + 2.0 * lMR + lBR) - (lTL + 2.0 * lML + lBL);',
          '    float gy = (lBL + 2.0 * lBC + lBR) - (lTL + 2.0 * lTC + lTR);',
          '    float gMag = length(vec2(gx, gy));',
          '    float edgeConf = smoothstep(0.025, 0.22, gMag);',
          '    if (edgeConf > 0.01) {',
          '      vec2 n = vec2(gx, gy) / max(gMag, 1e-4);',
          '      float lPlus = getLuma(texture(uTex, vUv + n * d).rgb);',
          '      float lMinus = getLuma(texture(uTex, vUv - n * d).rgb);',
          '      float d2 = lPlus + lMinus - 2.0 * lMC;',
          '      float dirSign = clamp(-d2 * 14.0, -1.0, 1.0);',
          '      vec2 warpDist = px * clamp(scaleFactor * 1.15, 0.9, 2.6) * clamp(uWarp, 0.0, 1.25);',
          '      vec2 warpUv = clamp(vUv + n * (dirSign * edgeConf) * warpDist, px * 0.5, 1.0 - px * 0.5);',
          '      vec3 warped = texture(uTex, warpUv).rgb;',
          '      vec3 mnN = min(min(min(tl, tc), min(tr, ml)), min(min(mc, mr), min(min(bl, bc), br)));',
          '      vec3 mxN = max(max(max(tl, tc), max(tr, ml)), max(max(mc, mr), max(max(bl, bc), br)));',
          '      warped = clamp(warped, mnN, mxN);',
          '      workColor = mix(mc, warped, edgeConf * clamp(uWarp * 0.85, 0.0, 0.92));',
          '    }',
          '  }',
          '  if (uClarity > 0.005) {',
          '    vec2 rW = px * clamp(scaleFactor * 3.0, 3.0, 6.5);',
          '    float lC = getLuma(workColor);',
          '    float lW1 = getLuma(texture(uTex, vUv + vec2(0.0, -rW.y)).rgb);',
          '    float lW2 = getLuma(texture(uTex, vUv + vec2(0.0, rW.y)).rgb);',
          '    float lW3 = getLuma(texture(uTex, vUv + vec2(-rW.x, 0.0)).rgb);',
          '    float lW4 = getLuma(texture(uTex, vUv + vec2(rW.x, 0.0)).rgb);',
          '    float lW5 = getLuma(texture(uTex, vUv + vec2(-rW.x, -rW.y)).rgb);',
          '    float lW6 = getLuma(texture(uTex, vUv + vec2(rW.x, -rW.y)).rgb);',
          '    float lW7 = getLuma(texture(uTex, vUv + vec2(-rW.x, rW.y)).rgb);',
          '    float lW8 = getLuma(texture(uTex, vUv + vec2(rW.x, rW.y)).rgb);',
          '    float blurWide = (lC * 2.0 + lW1 + lW2 + lW3 + lW4 + (lW5 + lW6 + lW7 + lW8) * 0.75) / 9.0;',
          '    float highWide = lC - blurWide;',
          '    float noiseGate = smoothstep(0.004, 0.014, abs(highWide));',
          '    float rawDelta = highWide * (1.85 * uClarity * noiseGate);',
          '    float delta = (rawDelta * 0.42) / (0.42 + abs(rawDelta));',
          '    float targetL = clamp(lC + delta, 0.0, 1.0);',
          '    vec3 addCol = clamp(workColor + vec3(targetL - lC), 0.0, 1.0);',
          '    float ratio = clamp(targetL / max(lC, 0.025), 0.45, 1.85);',
          '    vec3 mulCol = clamp(workColor * ratio, 0.0, 1.0);',
          '    workColor = mix(addCol, mulCol, smoothstep(0.02, 0.10, lC));',
          '  }',
          '  fragColor = vec4(clamp(workColor, 0.0, 1.0), 1.0);',
          '}',
        ].join('\\n');

        // Pass 3: FidelityFX CAS (Contrast Adaptive Sharpening) + Filmic Black-Floor & Selective Vibrance + A/B Split Divider
        const FS_PASS3_SRC = [
          '#version 300 es',
          'precision highp float;',
          'uniform sampler2D uTex;',
          'uniform sampler2D uRawTex;',
          'uniform vec2 uDstSize;',
          'uniform float uCasSharp;',
          'uniform float uContrast;',
          'uniform float uSplitPos;',
          'in vec2 vUv;',
          'out vec4 fragColor;',
          'float getLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
          'void main() {',
          '  vec2 px = 1.0 / max(uDstSize, vec2(1.0));',
          '  if (uSplitPos >= 0.0 && vUv.x < uSplitPos) {',
          '    if (abs(vUv.x - uSplitPos) < px.x * 2.0) {',
          '      fragColor = vec4(0.95, 0.15, 0.22, 1.0);',
          '      return;',
          '    }',
          '    vec2 rawUv = vec2(vUv.x, 1.0 - vUv.y);',
          '    fragColor = vec4(clamp(texture(uRawTex, rawUv).rgb, 0.0, 1.0), 1.0);',
          '    return;',
          '  }',
          '  if (uSplitPos >= 0.0 && abs(vUv.x - uSplitPos) < px.x * 2.0) {',
          '    fragColor = vec4(0.95, 0.15, 0.22, 1.0);',
          '    return;',
          '  }',
          '  vec3 e = texture(uTex, vUv).rgb;',
          '  vec3 color = e;',
          '  if (uCasSharp > 0.005) {',
          '    vec3 b = texture(uTex, vUv + vec2(0.0, -px.y)).rgb;',
          '    vec3 h = texture(uTex, vUv + vec2(0.0, px.y)).rgb;',
          '    vec3 d = texture(uTex, vUv + vec2(-px.x, 0.0)).rgb;',
          '    vec3 f = texture(uTex, vUv + vec2(px.x, 0.0)).rgb;',
          '    vec3 mnRGB = min(min(min(d, e), min(f, b)), h);',
          '    vec3 mxRGB = max(max(max(d, e), max(f, b)), h);',
          '    vec3 ampRGB = clamp(min(mnRGB, 1.0 - mxRGB) / max(mxRGB, vec3(1e-4)), 0.0, 1.0);',
          '    ampRGB = sqrt(ampRGB);',
          '    float peak = -1.0 / mix(16.0, 5.0, clamp(uCasSharp, 0.0, 1.0));',
          '    vec3 wRGB = ampRGB * peak;',
          '    vec3 rcpWeight = 1.0 / max(1.0 + 4.0 * wRGB, vec3(0.08));',
          '    color = clamp((b * wRGB + d * wRGB + f * wRGB + h * wRGB + e) * rcpWeight, 0.0, 1.0);',
          '  }',
          '  if (uContrast > 0.005) {',
          '    vec3 sCurve = color * color * (3.0 - 2.0 * color);',
          '    color = mix(color, sCurve, uContrast * 0.48);',
          '    float lumToe = getLuma(color);',
          '    float toeMask = 1.0 - smoothstep(0.02, 0.22, lumToe);',
          '    color = max(color - vec3(0.022 * uContrast * toeMask), vec3(0.0));',
          '    float maxC = max(color.r, max(color.g, color.b));',
          '    float minC = min(color.r, min(color.g, color.b));',
          '    float sat = maxC - minC;',
          '    float finalL = getLuma(color);',
          '    float vibrance = 1.0 + uContrast * 0.34 * (1.0 - sat) * (1.0 - abs(finalL * 2.0 - 1.0) * 0.5);',
          '    color = clamp(vec3(finalL) + (color - vec3(finalL)) * vibrance, 0.0, 1.0);',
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
          let glProg3 = null;
          let glTex = null;
          let glFbo1 = null;
          let glFbo1Tex = null;
          let glFbo2 = null;
          let glFbo2Tex = null;
          let glFboW = 0;
          let glFboH = 0;
          let glLoc1 = null;
          let glLoc2 = null;
          let glLoc3 = null;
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
          let framesProcessed = 0;
          let lastDrawMs = 0;
          let lastDrawTimestamp = 0;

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

          const createLinearTexture = (ctx) => {
            const t = ctx.createTexture();
            ctx.bindTexture(ctx.TEXTURE_2D, t);
            ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
            ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
            ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
            ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
            return t;
          };

          const releaseGlObjects = () => {
            if (!gl) return;
            try {
              if (glFbo2Tex) gl.deleteTexture(glFbo2Tex);
              if (glFbo1Tex) gl.deleteTexture(glFbo1Tex);
              if (glTex) gl.deleteTexture(glTex);
              if (glFbo2) gl.deleteFramebuffer(glFbo2);
              if (glFbo1) gl.deleteFramebuffer(glFbo1);
              if (glProg3) gl.deleteProgram(glProg3);
              if (glProg2) gl.deleteProgram(glProg2);
              if (glProg1) gl.deleteProgram(glProg1);
              if (glBuf) gl.deleteBuffer(glBuf);
              if (glVao && typeof gl.deleteVertexArray === 'function') gl.deleteVertexArray(glVao);
            } catch {}
            gl = null;
            glVao = null;
            glBuf = null;
            glProg1 = null;
            glProg2 = null;
            glProg3 = null;
            glTex = null;
            glFbo1 = null;
            glFbo1Tex = null;
            glFbo2 = null;
            glFbo2Tex = null;
            glFboW = 0;
            glFboH = 0;
            glLoc1 = null;
            glLoc2 = null;
            glLoc3 = null;
          };

          const ensureFbos = (w, h) => {
            if (!gl || !glFbo1 || !glFbo1Tex || !glFbo2 || !glFbo2Tex) return false;
            if (glFboW === w && glFboH === h) return true;
            glFboW = w;
            glFboH = h;
            gl.bindTexture(gl.TEXTURE_2D, glFbo1Tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo1);
            const fbo1Ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

            gl.bindTexture(gl.TEXTURE_2D, glFbo2Tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo2);
            const fbo2Ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            if (!fbo1Ok || !fbo2Ok) {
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
            if (gl && glProg1 && glProg2 && glProg3 && glTex && glFbo1 && glFbo2) return true;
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
                  const p3 = buildProgram(ctx, VS_PASS_SRC, FS_PASS3_SRC);
                  if (p1 && p2 && p3) {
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

                    const tex = createLinearTexture(ctx);
                    const fbo1Tex = createLinearTexture(ctx);
                    const fbo1 = ctx.createFramebuffer();
                    ctx.bindFramebuffer(ctx.FRAMEBUFFER, fbo1);
                    ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, fbo1Tex, 0);

                    const fbo2Tex = createLinearTexture(ctx);
                    const fbo2 = ctx.createFramebuffer();
                    ctx.bindFramebuffer(ctx.FRAMEBUFFER, fbo2);
                    ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, fbo2Tex, 0);

                    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);

                    gl = ctx;
                    glVao = vao;
                    glBuf = buf;
                    glProg1 = p1;
                    glProg2 = p2;
                    glProg3 = p3;
                    glTex = tex;
                    glFbo1 = fbo1;
                    glFbo1Tex = fbo1Tex;
                    glFbo2 = fbo2;
                    glFbo2Tex = fbo2Tex;
                    glFboW = 0;
                    glFboH = 0;
                    backendName = 'webgl2';
                    glLoc1 = {
                      uTex: ctx.getUniformLocation(p1, 'uTex'),
                      uSrcSize: ctx.getUniformLocation(p1, 'uSrcSize'),
                      uDstSize: ctx.getUniformLocation(p1, 'uDstSize'),
                      uDenoise: ctx.getUniformLocation(p1, 'uDenoise'),
                      uAntiRing: ctx.getUniformLocation(p1, 'uAntiRing'),
                      uDownscale: ctx.getUniformLocation(p1, 'uDownscale'),
                    };
                    glLoc2 = {
                      uTex: ctx.getUniformLocation(p2, 'uTex'),
                      uSrcSize: ctx.getUniformLocation(p2, 'uSrcSize'),
                      uDstSize: ctx.getUniformLocation(p2, 'uDstSize'),
                      uWarp: ctx.getUniformLocation(p2, 'uWarp'),
                      uClarity: ctx.getUniformLocation(p2, 'uClarity'),
                    };
                    glLoc3 = {
                      uTex: ctx.getUniformLocation(p3, 'uTex'),
                      uRawTex: ctx.getUniformLocation(p3, 'uRawTex'),
                      uDstSize: ctx.getUniformLocation(p3, 'uDstSize'),
                      uCasSharp: ctx.getUniformLocation(p3, 'uCasSharp'),
                      uContrast: ctx.getUniformLocation(p3, 'uContrast'),
                      uSplitPos: ctx.getUniformLocation(p3, 'uSplitPos'),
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
                  if (p1) ctx.deleteProgram(p1);
                  if (p2) ctx.deleteProgram(p2);
                  if (p3) ctx.deleteProgram(p3);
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
                denoise: 0,
                warp: 0,
                clarity: 0,
                casSharp: 0,
                contrast: 0,
                antiRing: 0.45,
                downscale: 0,
                splitPos: -1,
              };
            }

            const splitPos = state.compareMode === 'split' ? 0.5 : -1.0;

            if (plan.downscale >= 0.5) {
              const sharpNormDown = state.enhancementEnabled ? Math.max(0, Math.min(1, (Number(state.sharpeningLevel) || 0) / 100)) : 0;
              const contrastNormDown = state.enhancementEnabled ? Math.max(0, Math.min(1, (Number(state.contrastLevel) || 0) / 100)) : 0;
              return {
                active: true,
                outW: plan.outputWidth,
                outH: plan.outputHeight,
                denoise: 0,
                warp: 0,
                clarity: 0,
                casSharp: sharpNormDown * 0.45,
                contrast: contrastNormDown * 0.65,
                antiRing: 0.45,
                downscale: 1,
                splitPos,
              };
            }

            const enhanceOn = Boolean(state.enhancementEnabled);
            if (!enhanceOn) {
              return {
                active: plan.isUpscaledOutput || splitPos >= 0,
                outW: plan.outputWidth,
                outH: plan.outputHeight,
                denoise: 0,
                warp: 0,
                clarity: 0,
                casSharp: 0,
                contrast: 0,
                antiRing: 0.48,
                downscale: 0,
                splitPos,
              };
            }

            const sharpScalar = Math.max(0, Math.min(1, (Number(state.sharpeningLevel) || 0) / 100));
            const contrastScalar = Math.max(0, Math.min(1, (Number(state.contrastLevel) || 0) / 100));
            const perfMult = (state.resolution === '1080p' || state.performanceMode === 'quality') ? 1.0 : 0.92;
            const srcH = plan.sourceHeight || 720;

            const baseDenoise = state.denoiseEnabled ? (srcH <= 540 ? 0.72 : srcH < 980 ? 0.52 : 0.32) : 0;
            let baseWarp = sharpScalar * perfMult * (srcH <= 540 ? 1.0 : srcH < 980 ? 0.85 : 0.60);
            let baseClarity = sharpScalar * perfMult * (srcH <= 540 ? 0.92 : srcH < 980 ? 0.80 : 0.65);
            let baseCasSharp = sharpScalar * perfMult;
            const baseContrast = contrastScalar;
            const antiRing = srcH <= 540 ? 0.38 : 0.46;

            if (throttleLevel === 1) {
              baseClarity *= 0.60;
              baseWarp *= 0.85;
            } else if (throttleLevel >= 2) {
              baseClarity = 0;
              baseWarp = 0;
              baseCasSharp *= 0.75;
            }

            return {
              active: true,
              outW: plan.outputWidth,
              outH: plan.outputHeight,
              denoise: baseDenoise,
              warp: baseWarp,
              clarity: baseClarity,
              casSharp: baseCasSharp,
              contrast: baseContrast,
              antiRing,
              downscale: 0,
              splitPos,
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
                  framesProcessed += 1;
                  lastDrawMs = (performance.now ? performance.now() : Date.now()) - t0;
                  lastDrawTimestamp = Date.now();
                  return { ok: true, drawMs: lastDrawMs };
                }
              }

              if (use2dFallback && ctx2d) {
                ctx2d.imageSmoothingEnabled = true;
                ctx2d.imageSmoothingQuality = u.downscale ? 'low' : 'high';
                const cBoost = 1 + u.contrast * 0.16 + u.casSharp * 0.05;
                const sBoost = 1 + u.contrast * 0.10;
                ctx2d.filter = state.enhancementEnabled
                  ? 'contrast(' + cBoost.toFixed(2) + ') saturate(' + sBoost.toFixed(2) + ')'
                  : 'none';
                ctx2d.drawImage(videoEl, 0, 0, outW, outH);
                if (u.splitPos >= 0) {
                  const splitPx = Math.round(outW * u.splitPos);
                  ctx2d.save();
                  ctx2d.beginPath();
                  ctx2d.rect(0, 0, splitPx, outH);
                  ctx2d.clip();
                  ctx2d.filter = 'none';
                  ctx2d.drawImage(videoEl, 0, 0, outW, outH);
                  ctx2d.restore();
                  ctx2d.fillStyle = '#E50914';
                  ctx2d.fillRect(splitPx - 1, 0, 3, outH);
                }
                lastDrawnTime = videoEl.currentTime || 0;
                framesProcessed += 1;
                lastDrawMs = (performance.now ? performance.now() : Date.now()) - t0;
                lastDrawTimestamp = Date.now();
                return { ok: true, drawMs: lastDrawMs };
              }

              if (!ensureFbos(outW, outH)) {
                if (use2dFallback && ctx2d) {
                  ctx2d.imageSmoothingEnabled = true;
                  ctx2d.imageSmoothingQuality = u.downscale ? 'low' : 'high';
                  ctx2d.drawImage(videoEl, 0, 0, outW, outH);
                  lastDrawnTime = videoEl.currentTime || 0;
                  framesProcessed += 1;
                  lastDrawMs = (performance.now ? performance.now() : Date.now()) - t0;
                  lastDrawTimestamp = Date.now();
                  return { ok: true, drawMs: lastDrawMs };
                }
                return false;
              }

              if (glVao) gl.bindVertexArray(glVao);

              // Pass 1: Catmull-Rom Bicubic Upscale + Bilateral Deblocking/Denoise -> FBO1
              gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo1);
              gl.viewport(0, 0, outW, outH);
              gl.useProgram(glProg1);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, glTex);
              gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoEl);
              gl.uniform1i(glLoc1.uTex, 0);
              gl.uniform2f(glLoc1.uSrcSize, natW, natH);
              gl.uniform2f(glLoc1.uDstSize, outW, outH);
              gl.uniform1f(glLoc1.uDenoise, u.denoise);
              gl.uniform1f(glLoc1.uAntiRing, u.antiRing);
              gl.uniform1f(glLoc1.uDownscale, u.downscale);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

              // Pass 2: Directional Edge Reconstruction (Shock-Warp) + Multi-Scale Local Clarity -> FBO2
              gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo2);
              gl.viewport(0, 0, outW, outH);
              gl.useProgram(glProg2);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, glFbo1Tex);
              gl.uniform1i(glLoc2.uTex, 0);
              gl.uniform2f(glLoc2.uSrcSize, natW, natH);
              gl.uniform2f(glLoc2.uDstSize, outW, outH);
              gl.uniform1f(glLoc2.uWarp, u.warp);
              gl.uniform1f(glLoc2.uClarity, u.clarity);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

              // Pass 3: FidelityFX CAS + Filmic Black-Floor & Selective Vibrance + Live A/B Split -> Canvas
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              gl.viewport(0, 0, outW, outH);
              gl.useProgram(glProg3);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, glFbo2Tex);
              gl.uniform1i(glLoc3.uTex, 0);
              gl.activeTexture(gl.TEXTURE1);
              gl.bindTexture(gl.TEXTURE_2D, glTex);
              gl.uniform1i(glLoc3.uRawTex, 1);
              gl.uniform2f(glLoc3.uDstSize, outW, outH);
              gl.uniform1f(glLoc3.uCasSharp, u.casSharp);
              gl.uniform1f(glLoc3.uContrast, u.contrast);
              gl.uniform1f(glLoc3.uSplitPos, u.splitPos);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

              if (glVao) gl.bindVertexArray(null);
              lastDrawnTime = videoEl.currentTime || 0;
              framesProcessed += 1;
              lastDrawMs = (performance.now ? performance.now() : Date.now()) - t0;
              lastDrawTimestamp = Date.now();
              return { ok: true, drawMs: lastDrawMs };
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
            reason: 'Super-resolução WebGL2 em 3 passos (Catmull-Rom + Deblocking + Reconstrução Direcional de Bordas + Claridade Multi-Escala + FidelityFX CAS).',
          });

          const registerExternalFrameProcessor = (fn) => {
            externalAiHook = typeof fn === 'function' ? fn : null;
          };

          const getCapabilities = () => ({
            backend: backendName,
            webGpuAvailable: webGpuSupported,
            corsBlocked,
            framesProcessed,
            lastDrawMs: Number(lastDrawMs.toFixed(2)),
            lastDrawTimestamp,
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
