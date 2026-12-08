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

        // Pass 1: Catmull-Rom Bicubic Upscaling (or clean downscale) + Edge-Preserving Spatial Denoise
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
          '    float lN = getLuma(sN);',
          '    float lS = getLuma(sS);',
          '    float lW = getLuma(sW);',
          '    float lE = getLuma(sE);',
          '    float grad = length(vec2(lE - lW, lS - lN));',
          '    float flatMask = 1.0 - smoothstep(0.018, 0.075, grad);',
          '    if (flatMask > 0.01) {',
          '      vec3 dN = sN - color;',
          '      vec3 dS = sS - color;',
          '      vec3 dW = sW - color;',
          '      vec3 dE = sE - color;',
          '      float wN = exp(-dot(dN, dN) * 280.0);',
          '      float wS = exp(-dot(dS, dS) * 280.0);',
          '      float wW = exp(-dot(dW, dW) * 280.0);',
          '      float wE = exp(-dot(dE, dE) * 280.0);',
          '      float wSum = 1.0 + wN + wS + wW + wE;',
          '      vec3 bilat = (color + sN * wN + sS * wS + sW * wW + sE * wE) / wSum;',
          '      color = mix(color, bilat, clamp(uDenoise, 0.0, 1.0) * flatMask);',
          '    }',
          '  }',
          '  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);',
          '}',
        ].join('\\n');

        // Pass 2: Multi-Scale Unsharp Mask Convolution + Moderate Contrast/Definition + Honest Live Split Divider
        const FS_PASS2_SRC = [
          '#version 300 es',
          'precision highp float;',
          'uniform sampler2D uTex;',
          'uniform sampler2D uRawTex;',
          'uniform vec2 uSrcSize;',
          'uniform vec2 uDstSize;',
          'uniform float uSharp;',
          'uniform float uMedClarity;',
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
          '  vec3 color = texture(uTex, vUv).rgb;',
          '  float scaleFactor = clamp(uDstSize.y / max(uSrcSize.y, 1.0), 1.0, 2.6);',
          '  if (uSharp > 0.005 || uMedClarity > 0.005) {',
          '    float lC = getLuma(color);',
          '    vec2 r1 = px * clamp(scaleFactor * 0.85, 1.0, 2.1);',
          '    float lN = getLuma(texture(uTex, vUv + vec2(0.0, -r1.y)).rgb);',
          '    float lS = getLuma(texture(uTex, vUv + vec2(0.0, r1.y)).rgb);',
          '    float lW = getLuma(texture(uTex, vUv + vec2(-r1.x, 0.0)).rgb);',
          '    float lE = getLuma(texture(uTex, vUv + vec2(r1.x, 0.0)).rgb);',
          '    float lNW = getLuma(texture(uTex, vUv + vec2(-r1.x, -r1.y)).rgb);',
          '    float lNE = getLuma(texture(uTex, vUv + vec2(r1.x, -r1.y)).rgb);',
          '    float lSW = getLuma(texture(uTex, vUv + vec2(-r1.x, r1.y)).rgb);',
          '    float lSE = getLuma(texture(uTex, vUv + vec2(r1.x, r1.y)).rgb);',
          '    float blurFine = (lC * 4.0 + (lN + lS + lW + lE) * 2.0 + (lNW + lNE + lSW + lSE)) / 16.0;',
          '    float highFine = lC - blurFine;',
          '    float fineGate = smoothstep(0.003, 0.020, abs(highFine));',
          '    float highMed = 0.0;',
          '    if (uMedClarity > 0.005) {',
          '      vec2 r2 = px * clamp(scaleFactor * 2.25, 2.2, 4.4);',
          '      float lM1 = getLuma(texture(uTex, vUv + vec2(-r2.x, -r2.y)).rgb);',
          '      float lM2 = getLuma(texture(uTex, vUv + vec2(r2.x, -r2.y)).rgb);',
          '      float lM3 = getLuma(texture(uTex, vUv + vec2(-r2.x, r2.y)).rgb);',
          '      float lM4 = getLuma(texture(uTex, vUv + vec2(r2.x, r2.y)).rgb);',
          '      float blurMed = (lC + lM1 + lM2 + lM3 + lM4) * 0.2;',
          '      highMed = (lC - blurMed) * smoothstep(0.004, 0.025, abs(lC - blurMed));',
          '    }',
          '    float rawDelta = highFine * (3.15 * uSharp * fineGate) + highMed * (1.10 * uMedClarity);',
          '    float delta = (rawDelta * 0.36) / (0.36 + abs(rawDelta));',
          '    float targetL = clamp(lC + delta, 0.0, 1.0);',
          '    vec3 addCol = clamp(color + vec3(targetL - lC), 0.0, 1.0);',
          '    float ratio = clamp(targetL / max(lC, 0.025), 0.35, 2.10);',
          '    vec3 mulCol = clamp(color * ratio, 0.0, 1.0);',
          '    color = mix(addCol, mulCol, smoothstep(0.02, 0.11, lC));',
          '  }',
          '  if (uContrast > 0.005) {',
          '    vec3 sCurve = color * color * (3.0 - 2.0 * color);',
          '    color = mix(color, sCurve, uContrast * 0.42);',
          '    float finalL = getLuma(color);',
          '    float satBoost = 1.0 + (uContrast * 0.20) * (1.0 - abs(finalL * 2.0 - 1.0));',
          '    color = clamp(vec3(finalL) + (color - vec3(finalL)) * satBoost, 0.0, 1.0);',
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
                      uDenoise: ctx.getUniformLocation(p1, 'uDenoise'),
                      uAntiRing: ctx.getUniformLocation(p1, 'uAntiRing'),
                      uDownscale: ctx.getUniformLocation(p1, 'uDownscale'),
                    };
                    glLoc2 = {
                      uTex: ctx.getUniformLocation(p2, 'uTex'),
                      uRawTex: ctx.getUniformLocation(p2, 'uRawTex'),
                      uSrcSize: ctx.getUniformLocation(p2, 'uSrcSize'),
                      uDstSize: ctx.getUniformLocation(p2, 'uDstSize'),
                      uSharp: ctx.getUniformLocation(p2, 'uSharp'),
                      uMedClarity: ctx.getUniformLocation(p2, 'uMedClarity'),
                      uContrast: ctx.getUniformLocation(p2, 'uContrast'),
                      uSplitPos: ctx.getUniformLocation(p2, 'uSplitPos'),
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
                denoise: 0,
                sharp: 0,
                medClarity: 0,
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
                sharp: sharpNormDown * 0.45,
                medClarity: 0,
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
                sharp: 0,
                medClarity: 0,
                contrast: 0,
                antiRing: 0.48,
                downscale: 0,
                splitPos,
              };
            }

            const sharpScalar = Math.max(0, Math.min(1, (Number(state.sharpeningLevel) || 0) / 100));
            const contrastScalar = Math.max(0, Math.min(1, (Number(state.contrastLevel) || 0) / 100));
            const perfMult = state.performanceMode === 'balanced' ? 0.90 : 1.0;
            const srcH = plan.sourceHeight || 720;

            const baseDenoise = state.denoiseEnabled ? (srcH <= 540 ? 0.65 : srcH < 980 ? 0.48 : 0.34) : 0;
            let baseSharp = sharpScalar * 1.60 * perfMult;
            let baseMedClarity = sharpScalar * (srcH <= 540 ? 1.15 : 0.92) * perfMult;
            const baseContrast = contrastScalar;
            const antiRing = srcH <= 540 ? 0.42 : 0.48;

            if (throttleLevel === 1) {
              baseMedClarity *= 0.45;
            } else if (throttleLevel >= 2) {
              baseMedClarity = 0;
            }

            return {
              active: true,
              outW: plan.outputWidth,
              outH: plan.outputHeight,
              denoise: baseDenoise,
              sharp: baseSharp,
              medClarity: baseMedClarity,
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
                const cBoost = 1 + u.contrast * 0.14 + u.sharp * 0.04;
                const sBoost = 1 + u.contrast * 0.08;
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

              if (!ensureFbo(outW, outH)) {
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

              // Pass 1: Catmull-Rom Bicubic Upscale + Spatial Denoise -> FBO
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
              gl.uniform1f(glLoc1.uDenoise, u.denoise);
              gl.uniform1f(glLoc1.uAntiRing, u.antiRing);
              gl.uniform1f(glLoc1.uDownscale, u.downscale);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

              // Pass 2: Unsharp Mask Convolution + Contrast/Definition + Live Split Divider -> Canvas
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              gl.viewport(0, 0, outW, outH);
              gl.useProgram(glProg2);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, glFboTex);
              gl.uniform1i(glLoc2.uTex, 0);
              gl.activeTexture(gl.TEXTURE1);
              gl.bindTexture(gl.TEXTURE_2D, glTex);
              gl.uniform1i(glLoc2.uRawTex, 1);
              gl.uniform2f(glLoc2.uSrcSize, natW, natH);
              gl.uniform2f(glLoc2.uDstSize, outW, outH);
              gl.uniform1f(glLoc2.uSharp, u.sharp);
              gl.uniform1f(glLoc2.uMedClarity, u.medClarity);
              gl.uniform1f(glLoc2.uContrast, u.contrast);
              gl.uniform1f(glLoc2.uSplitPos, u.splitPos);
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
            reason: 'Processamento em tempo real executado via WebGL2 (Catmull-Rom bicúbico + Unsharp Mask + redução de ruído espacial + contraste adaptativo).',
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
