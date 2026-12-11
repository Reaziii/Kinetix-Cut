import type {
  Clip,
  ColorAdjustments,
  EffectConfig,
  FilterPresetId,
  MaskType,
  MediaAsset,
  ProjectData,
  Track,
} from '../types/editor';
import { EFFECT_CATALOG_MAP } from '../data/effectsCatalog';
import {
  clamp,
  computeSourceTime,
  evaluateKeyframeProperty,
  hexToRgbNormalized,
} from '../lib/utils';

// Sticker catalog rendered crisply in vector Canvas2D
export interface StickerDef {
  id: string;
  label: string;
  category: 'hud' | 'shapes' | 'badges' | 'cinema';
}

export const STICKER_LIBRARY: StickerDef[] = [
  { id: 'rec-hud', label: 'REC Viewfinder', category: 'hud' },
  { id: 'cinema-bars', label: 'Cinema 2.39:1 Bars', category: 'cinema' },
  { id: 'arrow-accent', label: 'Pointer Arrow', category: 'shapes' },
  { id: 'focus-frame', label: 'Auto-Focus Brackets', category: 'hud' },
  { id: 'new-tag', label: 'Studio Stamp', category: 'badges' },
  { id: 'burst-ring', label: 'Motion Burst', category: 'shapes' },
  { id: 'subscribe-bar', label: 'Lower-Third Card', category: 'badges' },
  { id: 'timecode-burn', label: 'Timecode Burn-In', category: 'cinema' },
];

const VERTEX_SHADER = `
attribute vec2 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform float u_time;

// Crop
uniform vec4 u_crop; // left, top, right, bottom
uniform float u_flipH;
uniform float u_flipV;

// Color grading
uniform float u_exposure;
uniform float u_contrast;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_saturation;
uniform float u_vibrance;
uniform float u_temperature;
uniform float u_tint;
uniform float u_sharpen;
uniform float u_vignette;
uniform float u_grain;

// Filter preset & intensity
uniform int u_filterPreset;
uniform float u_filterIntensity;
uniform vec3 u_lutTint;
uniform float u_lutContrast;

// Chroma Key
uniform float u_chromaEnabled;
uniform vec3 u_chromaColor;
uniform float u_chromaStrength;
uniform float u_chromaSpill;
uniform float u_chromaFeather;
uniform float u_aiMatte;

// Mask
uniform int u_maskType; // 0 none, 1 linear, 2 mirror, 3 circle, 4 rect, 5 star
uniform vec4 u_maskRect; // x, y, w, h
uniform float u_maskRot;
uniform float u_maskFeather;
uniform float u_maskInvert;

// Effects (17 parameterized GPU shader modes powering 56 CapCut/TikTok presets)
uniform int u_effectType;
uniform float u_effectIntensity;
uniform float u_effectSpeed;
uniform float u_fxParamA;
uniform float u_fxParamB;
uniform vec3 u_fxColor;

float rand(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 applyFilterPreset(vec3 col, int preset) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (preset == 1) {
    // Teal & Orange
    vec3 shadows = vec3(0.02, 0.14, 0.19);
    vec3 highs = vec3(1.12, 0.94, 0.78);
    return mix(col * 0.9 + shadows * (1.0 - luma), col * highs, luma);
  } else if (preset == 2) {
    // Kodak 2383
    vec3 c = pow(max(col, 0.0), vec3(1.06));
    c.r *= 1.07; c.g *= 1.01; c.b *= 0.93;
    return clamp(c + vec3(0.015, 0.008, -0.01), 0.0, 1.0);
  } else if (preset == 3) {
    // Noir B&W
    float g = clamp((luma - 0.5) * 1.38 + 0.5, 0.0, 1.0);
    return vec3(g);
  } else if (preset == 4) {
    // Warm Dusk
    return clamp(col * vec3(1.14, 1.0, 0.86) + vec3(0.03, 0.01, -0.01), 0.0, 1.0);
  } else if (preset == 5) {
    // Alpine Crisp
    return clamp(col * vec3(0.95, 1.03, 1.12), 0.0, 1.0);
  } else if (preset == 6) {
    // Cyber Neon
    return clamp(vec3(col.r * 1.12 + 0.04 * (1.0 - luma), col.g * 0.95, col.b * 1.2 + 0.06), 0.0, 1.0);
  } else if (preset == 7) {
    // Bleach Bypass
    vec3 desat = mix(col, vec3(luma), 0.55);
    return clamp((desat - 0.5) * 1.35 + 0.5, 0.0, 1.0);
  } else if (preset == 8) {
    // Vintage 70s
    return clamp(col * vec3(1.06, 1.02, 0.85) + vec3(0.04, 0.03, 0.01), 0.0, 1.0);
  } else if (preset == 9) {
    // Custom .cube LUT approximation
    vec3 c = (col - 0.5) * u_lutContrast + 0.5;
    return clamp(c * u_lutTint, 0.0, 1.0);
  }
  return col;
}

float computeMask(vec2 uv) {
  if (u_maskType == 0) return 1.0;
  vec2 center = u_maskRect.xy;
  vec2 p = uv - center;
  float rad = radians(-u_maskRot);
  float cs = cos(rad), sn = sin(rad);
  p = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
  float feather = max(0.002, u_maskFeather * 0.25);
  float alpha = 1.0;

  if (u_maskType == 1) {
    // Linear split
    alpha = smoothstep(-feather, feather, p.y);
  } else if (u_maskType == 2) {
    // Mirror band
    float d = abs(p.y) - u_maskRect.w * 0.5;
    alpha = 1.0 - smoothstep(-feather, feather, d);
  } else if (u_maskType == 3) {
    // Circle / Ellipse
    vec2 r = max(vec2(0.02), u_maskRect.zw * 0.5);
    float d = length(p / r) - 1.0;
    alpha = 1.0 - smoothstep(-feather, feather, d);
  } else if (u_maskType == 4) {
    // Rectangle
    vec2 b = max(vec2(0.02), u_maskRect.zw * 0.5);
    vec2 q = abs(p) - b;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    alpha = 1.0 - smoothstep(-feather, feather, d);
  } else if (u_maskType == 5) {
    // 5-point Star
    float r = length(p) / max(0.05, min(u_maskRect.z, u_maskRect.w) * 0.5);
    float a = atan(p.y, p.x);
    float starR = 0.68 + 0.32 * cos(5.0 * a);
    alpha = 1.0 - smoothstep(starR - feather, starR + feather, r);
  }
  return u_maskInvert > 0.5 ? 1.0 - alpha : alpha;
}

void main() {
  vec2 uv = v_uv;
  if (u_flipH > 0.5) uv.x = 1.0 - uv.x;
  if (u_flipV > 0.5) uv.y = 1.0 - uv.y;

  // Effect UV distortions (Pre-sample stage)
  float fxAmt = u_effectIntensity;
  float t = u_time * (0.5 + u_effectSpeed * 2.5);
  float shockRingGlow = 0.0;
  float beatZoomPulse = 0.0;

  if (fxAmt > 0.01) {
    if (u_effectType == 1) {
      // Glitch / Pixel Tear / Glitch Flash UV slice displacement
      float sliceDensity = mix(20.0, 9.0, u_fxParamA);
      float slice = floor(uv.y * sliceDensity);
      float blockX = u_fxParamA > 0.8 ? floor(uv.x * 8.0) : 0.0;
      float trig = step(0.74 - fxAmt * 0.38, rand(vec2(slice + blockX * 3.0, floor(t * 14.0))));
      uv.x += (rand(vec2(slice, floor(t * 10.0))) - 0.5) * (0.14 + u_fxParamA * 0.08) * fxAmt * trig;
      if (u_fxParamA > 0.8) {
        uv.y += (rand(vec2(blockX, floor(t * 11.0))) - 0.5) * 0.05 * fxAmt * trig;
      }
    } else if (u_effectType == 3) {
      // VHS / DV / CRT / CCTV horizontal tape wobble
      uv.x += sin(uv.y * 45.0 + t * 8.0) * 0.004 * fxAmt * (0.3 + u_fxParamB * 0.9);
    } else if (u_effectType == 4) {
      // Camera Shake, Mini Zoom, Diamond Zoom, Pendulum Swing, Rebound Swing
      if (u_fxParamA < 0.5) {
        // Handheld Shake
        vec2 shake = vec2(sin(t * 19.0) * cos(t * 7.3), cos(t * 21.0) * sin(t * 5.7)) * 0.028 * fxAmt;
        uv += shake;
      } else if (u_fxParamA < 1.5) {
        // Mini Zoom & Diamond Zoom
        float beat = u_fxParamB > 0.25
          ? pow(abs(sin(t * 3.8)), 3.0)
          : (sin(t * 2.2) * 0.5 + 0.5);
        beatZoomPulse = beat;
        float zoom = 1.0 + beat * (u_fxParamB > 0.25 ? 0.28 : 0.14) * fxAmt;
        uv = (uv - 0.5) / zoom + 0.5;
      } else {
        // Pendulum Swing & Rebound Swing
        float angle = sin(t * 2.6) * 0.14 * fxAmt;
        float bounce = u_fxParamB > 0.5 ? (1.0 + abs(cos(t * 2.6)) * 0.18 * fxAmt) : (1.0 + 0.12 * fxAmt);
        vec2 centered = (uv - 0.5) / bounce;
        float cs = cos(angle);
        float sn = sin(angle);
        uv = vec2(centered.x * cs - centered.y * sn, centered.x * sn + centered.y * cs) + 0.5;
      }
    } else if (u_effectType == 6) {
      // Prism, Symmetry Mirror H, 4-Screen Quad, 9-Screen Wall
      if (u_fxParamA >= 0.5 && u_fxParamA < 1.5) {
        uv.x = abs(uv.x - 0.5) + 0.5;
      } else if (u_fxParamA >= 1.5 && u_fxParamA < 2.5) {
        uv = fract(uv * 2.0);
      } else if (u_fxParamA >= 2.5) {
        uv = fract(uv * 3.0);
      }
    } else if (u_effectType == 9) {
      // Fisheye Barrel, Bubble Bulge, Expanding Shockwave
      vec2 p = uv - 0.5;
      float r = length(p);
      if (u_fxParamA < 0.5) {
        // Fisheye wide barrel
        float k = 1.0 + fxAmt * 1.45 * r * r;
        uv = p * k + 0.5;
      } else if (u_fxParamA < 1.5) {
        // Bubble bulge center pop
        float radius = 0.48;
        if (r < radius && r > 0.0001) {
          float pct = r / radius;
          float bulge = pow(pct, 1.0 - 0.58 * fxAmt);
          uv = (p / r) * bulge * radius + 0.5;
        }
      } else {
        // Expanding bass shockwave ring
        float waveR = fract(t * 0.75) * 0.85;
        float diff = r - waveR;
        float ring = exp(-pow(diff * 15.0, 2.0));
        vec2 dir = r > 0.0001 ? p / r : vec2(0.0);
        uv -= dir * ring * sin(diff * 40.0) * 0.055 * fxAmt;
        shockRingGlow = ring * (1.0 - waveR) * fxAmt;
      }
    } else if (u_effectType == 10) {
      // Liquid Water Ripple & Vortex Swirl
      if (u_fxParamA < 0.5) {
        uv.x += sin(uv.y * 26.0 + t * 4.5) * 0.018 * fxAmt;
        uv.y += cos(uv.x * 22.0 + t * 3.8) * 0.014 * fxAmt;
      } else {
        vec2 p = uv - 0.5;
        float r = length(p);
        float angle = (1.0 - smoothstep(0.0, 0.55, r)) * 3.4 * fxAmt * (0.75 + 0.25 * sin(t * 1.5));
        float cs = cos(angle);
        float sn = sin(angle);
        uv = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) + 0.5;
      }
    } else if (u_effectType == 11) {
      // 8-Bit Pixelate Mosaic
      float blocks = max(8.0, mix(140.0, 18.0, fxAmt));
      vec2 grid = vec2(blocks, max(6.0, blocks * (u_res.y / max(1.0, u_res.x))));
      uv = (floor(uv * grid) + 0.5) / grid;
    } else if (u_effectType == 16 && u_fxParamA >= 1.5) {
      // Super 8mm / Silent Film subtle gate weave jitter
      float jitterY = (rand(vec2(floor(t * 18.0), 3.1)) - 0.5) * 0.008 * fxAmt;
      float jitterX = (rand(vec2(floor(t * 18.0), 7.7)) - 0.5) * 0.004 * fxAmt;
      uv += vec2(jitterX, jitterY);
    }
  }

  // Crop bounds check
  if (uv.x < u_crop.x || uv.x > 1.0 - u_crop.z || uv.y < u_crop.y || uv.y > 1.0 - u_crop.w) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 suv = clamp(uv, 0.0, 1.0);
  vec4 texCol = texture2D(u_tex, suv);
  vec3 col = texCol.rgb;
  float alpha = texCol.a;

  // Effect color sampling & post-process stage
  if (fxAmt > 0.01) {
    if (u_effectType == 1) {
      // Glitch RGB split + optional Glitch Flash beat invert
      float shift = (0.014 + u_fxParamA * 0.014) * fxAmt;
      col.r = texture2D(u_tex, clamp(suv + vec2(shift, 0.0), 0.0, 1.0)).r;
      col.b = texture2D(u_tex, clamp(suv - vec2(shift, 0.0), 0.0, 1.0)).b;
      if (u_fxParamB > 0.5) {
        float flash = step(0.84, fract(t * 1.8));
        col = mix(col, vec3(1.0) - col, flash * fxAmt * 0.85);
      } else if (u_fxParamA > 0.8) {
        col = mix(col, col * (0.85 + u_fxColor * 0.35), fxAmt * 0.35);
      }
    } else if (u_effectType == 2) {
      // Gaussian Blur, Halo Blur, Astral Glow, Dreamy Soft Glow, Tilt-Shift Mini
      float blurMask = u_fxParamB > 0.5
        ? smoothstep(0.14, 0.42, abs(suv.y - 0.5))
        : 1.0;
      vec2 px = (1.0 / u_res) * (1.0 + fxAmt * 11.0 * blurMask);
      vec3 sum = col * 0.25;
      sum += texture2D(u_tex, clamp(suv + vec2(px.x, 0.0), 0.0, 1.0)).rgb * 0.125;
      sum += texture2D(u_tex, clamp(suv - vec2(px.x, 0.0), 0.0, 1.0)).rgb * 0.125;
      sum += texture2D(u_tex, clamp(suv + vec2(0.0, px.y), 0.0, 1.0)).rgb * 0.125;
      sum += texture2D(u_tex, clamp(suv - vec2(0.0, px.y), 0.0, 1.0)).rgb * 0.125;
      sum += texture2D(u_tex, clamp(suv + px, 0.0, 1.0)).rgb * 0.0625;
      sum += texture2D(u_tex, clamp(suv - px, 0.0, 1.0)).rgb * 0.0625;
      sum += texture2D(u_tex, clamp(suv + vec2(px.x, -px.y), 0.0, 1.0)).rgb * 0.0625;
      sum += texture2D(u_tex, clamp(suv + vec2(-px.x, px.y), 0.0, 1.0)).rgb * 0.0625;
      if (u_fxParamA > 0.05) {
        // Ethereal halo bloom / dreamy glow over crisp core
        vec3 bloom = max(sum - vec3(0.22), vec3(0.0)) * u_fxColor;
        col = mix(col, sum, fxAmt * 0.42) + bloom * fxAmt * u_fxParamA * 0.85;
      } else {
        col = mix(col, sum, blurMask);
      }
    } else if (u_effectType == 3) {
      // Retro VHS, Cyber CRT, Camcorder DV, CCTV Night
      float scan = sin(suv.y * u_res.y * 1.35) * 0.08 * fxAmt * u_fxParamA;
      col.r = texture2D(u_tex, clamp(suv + vec2(0.005 * fxAmt * u_fxParamB, 0.0), 0.0, 1.0)).r;
      if (u_fxParamB > 0.9) {
        // CCTV Night monochrome phosphor
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(l) * u_fxColor, fxAmt * 0.92);
      } else {
        col = mix(col, col * u_fxColor, fxAmt * 0.55);
      }
      col -= scan;
      col += (rand(suv + fract(t)) - 0.5) * 0.09 * fxAmt * (0.4 + u_fxParamB * 0.8);
    } else if (u_effectType == 4 && u_fxParamA >= 0.5 && u_fxParamA < 1.5 && u_fxParamB > 0.25) {
      // Diamond Zoom beat chroma edge pulse
      float cShift = beatZoomPulse * 0.012 * fxAmt;
      col.r = texture2D(u_tex, clamp(suv + vec2(cShift, 0.0), 0.0, 1.0)).r;
      col.b = texture2D(u_tex, clamp(suv - vec2(cShift, 0.0), 0.0, 1.0)).b;
      col += u_fxColor * beatZoomPulse * 0.12 * fxAmt;
    } else if (u_effectType == 5) {
      // Linear RGB Split & Radial Chromatic Lens
      if (u_fxParamA < 0.5) {
        float shift = (0.016 + 0.006 * sin(t * 8.0)) * fxAmt;
        col.r = texture2D(u_tex, clamp(suv + vec2(shift, 0.0), 0.0, 1.0)).r;
        col.b = texture2D(u_tex, clamp(suv - vec2(shift, 0.0), 0.0, 1.0)).b;
      } else {
        vec2 dir = suv - 0.5;
        float dist = length(dir);
        vec2 off = dir * dist * 0.065 * fxAmt;
        col.r = texture2D(u_tex, clamp(suv + off, 0.0, 1.0)).r;
        col.b = texture2D(u_tex, clamp(suv - off, 0.0, 1.0)).b;
      }
    } else if (u_effectType == 6 && u_fxParamA < 0.5) {
      // Prism Kaleidoscope blend
      vec2 puv = abs(fract(suv * (1.2 + fxAmt * 1.4)) * 2.0 - 1.0);
      vec3 prismCol = texture2D(u_tex, puv).rgb;
      col = mix(col, prismCol, fxAmt * 0.58);
    } else if (u_effectType == 7) {
      // Film Burn, Rose Light Leak, Golden Sunbeam, Laser Beam
      if (u_fxParamA < 0.25) {
        float leak = smoothstep(0.15, 1.0, suv.x + sin(t * 2.2) * 0.25) * fxAmt;
        col += u_fxColor * leak * 0.65;
      } else if (u_fxParamA < 0.75) {
        float waveA = smoothstep(0.25, 1.0, 1.0 - length(suv - vec2(0.15 + sin(t) * 0.15, 0.25)));
        float waveB = smoothstep(0.25, 1.0, 1.0 - length(suv - vec2(0.85, 0.75 + cos(t * 1.3) * 0.15)));
        col += (u_fxColor * waveA + vec3(0.55, 0.25, 1.0) * waveB) * fxAmt * 0.58;
      } else if (u_fxParamA < 1.5) {
        float beam = smoothstep(0.0, 1.0, (1.0 - suv.y * 0.85) + (suv.x - 0.5) * 0.65);
        float rays = 0.82 + 0.18 * sin(suv.x * 16.0 - suv.y * 12.0 + t * 1.6);
        col += u_fxColor * beam * rays * fxAmt * 0.48;
      } else {
        float sweep = fract(t * 0.65) * 2.4 - 0.7;
        float diag = abs((suv.x + suv.y * 0.65) - sweep);
        float beam1 = exp(-diag * 26.0);
        float diag2 = abs((1.0 - suv.x + suv.y * 0.5) - fract(t * 0.5 + 0.5) * 2.2);
        float beam2 = exp(-diag2 * 24.0);
        col += (u_fxColor * beam1 + vec3(0.85, 0.2, 1.0) * beam2) * fxAmt * 0.9;
      }
    } else if (u_effectType == 8) {
      // Motion Blur (horizontal) & Radial Zoom Blur Burst
      vec3 acc = vec3(0.0);
      vec2 stepVec = u_fxParamA < 0.5
        ? vec2(0.012 * fxAmt, 0.0)
        : (suv - 0.5) * 0.045 * fxAmt;
      for (int i = -3; i <= 3; i++) {
        float fi = float(i) / 3.0;
        acc += texture2D(u_tex, clamp(suv - stepVec * fi, 0.0, 1.0)).rgb;
      }
      col = acc / 7.0;
    } else if (u_effectType == 9 && u_fxParamA >= 1.5) {
      // Shockwave highlight ring accent
      col += u_fxColor * shockRingGlow * 0.42;
    } else if (u_effectType == 12) {
      // Electric Edge (Sobel), Ink Sketch, 3D Emboss
      vec2 px = (1.0 / u_res) * (1.0 + fxAmt * 1.4);
      float tl = dot(texture2D(u_tex, clamp(suv + vec2(-px.x, -px.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float tc = dot(texture2D(u_tex, clamp(suv + vec2(0.0, -px.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float tr = dot(texture2D(u_tex, clamp(suv + vec2(px.x, -px.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float ml = dot(texture2D(u_tex, clamp(suv + vec2(-px.x, 0.0), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float mr = dot(texture2D(u_tex, clamp(suv + vec2(px.x, 0.0), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float bl = dot(texture2D(u_tex, clamp(suv + vec2(-px.x, px.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float bc = dot(texture2D(u_tex, clamp(suv + vec2(0.0, px.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      float br = dot(texture2D(u_tex, clamp(suv + vec2(px.x, px.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      if (u_fxParamA < 0.5) {
        float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
        float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
        float edge = clamp(length(vec2(gx, gy)) * 2.2, 0.0, 1.0);
        vec3 neon = col * 0.18 + u_fxColor * edge * 1.35;
        col = mix(col, neon, fxAmt);
      } else if (u_fxParamA < 1.5) {
        float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
        float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
        float edge = clamp(length(vec2(gx, gy)) * 2.6, 0.0, 1.0);
        float lumaInk = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 paper = mix(vec3(0.95, 0.94, 0.91), vec3(0.09, 0.1, 0.12), smoothstep(0.16, 0.62, edge));
        paper *= (0.78 + 0.22 * smoothstep(0.15, 0.85, lumaInk));
        col = mix(col, paper, fxAmt);
      } else {
        float diff = (br - tl) * 2.2 + 0.5;
        col = mix(col, vec3(clamp(diff, 0.0, 1.0)), fxAmt);
      }
    } else if (u_effectType == 13) {
      // Thermal Infrared, Polaroid Fade, Cyber/Sunset Duotone, X-Ray Negative
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      if (u_fxParamA < 0.5) {
        vec3 therm = l < 0.25
          ? mix(vec3(0.04, 0.02, 0.28), vec3(0.45, 0.05, 0.65), l * 4.0)
          : l < 0.55
          ? mix(vec3(0.45, 0.05, 0.65), vec3(0.95, 0.18, 0.12), (l - 0.25) / 0.3)
          : l < 0.82
          ? mix(vec3(0.95, 0.18, 0.12), vec3(1.0, 0.88, 0.12), (l - 0.55) / 0.27)
          : mix(vec3(1.0, 0.88, 0.12), vec3(1.0, 1.0, 1.0), (l - 0.82) / 0.18);
        col = mix(col, therm, fxAmt);
      } else if (u_fxParamA < 1.5) {
        if (u_fxParamB < 0.6) {
          // Polaroid Fade lifted matte film
          vec3 faded = col * 0.86 + vec3(0.08, 0.065, 0.05);
          faded *= u_fxColor;
          col = mix(col, faded, fxAmt);
        } else {
          // Cyber / Sunset Duotone
          vec3 darkTone = u_fxParamB > 0.92 ? vec3(0.14, 0.03, 0.28) : vec3(0.10, 0.09, 0.28);
          vec3 duo = mix(darkTone, u_fxColor, smoothstep(0.06, 0.92, l));
          col = mix(col, duo, fxAmt * 0.92);
        }
      } else {
        // X-Ray Negative
        col = mix(col, vec3(1.0) - col, fxAmt);
      }
    } else if (u_effectType == 14) {
      // Pop Posterize & Halftone Comic Dots
      if (u_fxParamA < 0.5) {
        float levels = max(2.0, mix(10.0, 3.0, fxAmt));
        vec3 post = floor(col * levels + 0.5) / levels;
        float lp = dot(post, vec3(0.2126, 0.7152, 0.0722));
        post = mix(vec3(lp), post, 1.35);
        col = mix(col, post, fxAmt);
      } else {
        float cell = mix(5.0, 11.0, fxAmt);
        vec2 coord = suv * u_res;
        vec2 cellUv = fract(coord / cell) - 0.5;
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        float dotMask = smoothstep(0.48, 0.42, length(cellUv) / max(0.12, sqrt(1.0 - l * 0.85)));
        vec3 comic = mix(col * 0.18, col * 1.2 + 0.08, 1.0 - dotMask * 0.85);
        col = mix(col, comic, fxAmt);
      }
    } else if (u_effectType == 15) {
      // Club RGB Strobe, Rainbow Sweep, Beat Flash
      if (u_fxParamA < 0.5) {
        vec3 disco = hsv2rgb(vec3(fract(t * 0.75), 0.85, 1.0));
        col = mix(col, col * 0.62 + disco * 0.42, fxAmt * 0.75);
      } else if (u_fxParamA < 1.5) {
        float hue = fract(suv.x * 0.9 + suv.y * 0.45 - t * 0.4);
        vec3 rainbow = hsv2rgb(vec3(hue, 0.85, 1.0));
        col = mix(col, col + rainbow * 0.42, fxAmt * 0.75);
      } else {
        float pulse = pow(max(0.0, sin(t * 7.5)), 6.0);
        col += vec3(pulse * 0.85 * fxAmt);
      }
    } else if (u_effectType == 16) {
      // Bad TV Static, Digital Matrix Rain, Super 8mm / Silent Film 1920s
      if (u_fxParamA < 0.5) {
        float syncBar = smoothstep(0.06, 0.0, abs(suv.y - fract(t * 0.45)));
        float snow = rand(suv * 180.0 + fract(t * 17.0));
        col = mix(col, vec3(snow), fxAmt * 0.38);
        col += vec3(syncBar * 0.35 * fxAmt);
      } else if (u_fxParamA < 1.5) {
        float cols = floor(suv.x * 58.0);
        float speed = 0.6 + rand(vec2(cols, 1.7)) * 1.4;
        float drop = fract(suv.y * 1.35 + t * speed + rand(vec2(cols, 4.3)));
        float head = smoothstep(0.88, 1.0, drop);
        float trail = smoothstep(0.25, 0.92, drop) * 0.55;
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 baseGreen = vec3(l * 0.25, l * 0.95, l * 0.38);
        vec3 stream = u_fxColor * (trail + head * 1.35);
        col = mix(col, baseGreen + stream * 0.72, fxAmt * 0.85);
      } else {
        // Super 8mm & Silent Film 1920s
        float flicker = 0.9 + 0.18 * rand(vec2(floor(t * 16.0), 9.2));
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 filmBase = u_fxParamB > 0.85
          ? vec3(l) * u_fxColor
          : mix(col * u_fxColor, vec3(l) * u_fxColor, 0.55);
        float scratchX = fract(rand(vec2(floor(t * 9.0), 2.1)));
        float scratch = smoothstep(0.0025, 0.0, abs(suv.x - scratchX)) * 0.55;
        float grain8 = (rand(suv * 220.0 + fract(t * 24.0)) - 0.5) * 0.16;
        float gateVig = smoothstep(0.88, 0.32, distance(suv, vec2(0.5)));
        vec3 aged = (filmBase * flicker + grain8 + vec3(scratch)) * mix(1.0, gateVig, 0.55);
        col = mix(col, aged, fxAmt);
      }
    } else if (u_effectType == 17) {
      // Anamorphic Flare, Twinkle Stars, Soft Rose Aura, Dark Tunnel Vignette
      if (u_fxParamA < 0.5) {
        vec3 streak = vec3(0.0);
        for (int i = -3; i <= 3; i++) {
          float off = float(i) * 0.032 * fxAmt;
          vec3 sCol = texture2D(u_tex, clamp(suv + vec2(off, 0.0), 0.0, 1.0)).rgb;
          float hi = smoothstep(0.65, 1.0, dot(sCol, vec3(0.299, 0.587, 0.114)));
          streak += u_fxColor * hi;
        }
        float centerLine = exp(-abs(suv.y - 0.5) * 24.0) * exp(-abs(suv.x - 0.5) * 3.0) * 0.45;
        col += (streak / 7.0) * fxAmt * 1.15 + u_fxColor * centerLine * fxAmt;
      } else if (u_fxParamA < 1.5) {
        vec2 grid = floor(suv * 24.0);
        vec2 f = fract(suv * 24.0) - 0.5;
        float rnd = rand(grid);
        float twinkle = pow(max(0.0, sin(t * 4.5 + rnd * 28.0)), 8.0);
        float star = exp(-abs(f.x) * 28.0) * exp(-abs(f.y) * 5.0) + exp(-abs(f.y) * 28.0) * exp(-abs(f.x) * 5.0);
        float mask = step(0.84, rnd) * twinkle * star;
        col += u_fxColor * mask * fxAmt * 1.45;
      } else if (u_fxParamA < 2.5) {
        float dist = distance(suv, vec2(0.5));
        float aura = smoothstep(0.28, 0.78, dist);
        col = mix(col, col + u_fxColor * 0.48, aura * fxAmt);
      } else {
        float dist = distance(suv, vec2(0.5));
        float tunnel = smoothstep(0.74, 0.18, dist * (0.95 + fxAmt * 0.65));
        col *= mix(1.0, tunnel, fxAmt);
      }
    }
  }

  // Sharpen
  if (u_sharpen > 0.01) {
    vec2 px = 1.0 / u_res;
    vec3 blur = (
      texture2D(u_tex, clamp(uv + vec2(px.x, 0.0), 0.0, 1.0)).rgb +
      texture2D(u_tex, clamp(uv - vec2(px.x, 0.0), 0.0, 1.0)).rgb +
      texture2D(u_tex, clamp(uv + vec2(0.0, px.y), 0.0, 1.0)).rgb +
      texture2D(u_tex, clamp(uv - vec2(0.0, px.y), 0.0, 1.0)).rgb
    ) * 0.25;
    col += (col - blur) * u_sharpen * 1.8;
  }

  // Exposure
  col *= pow(2.0, u_exposure * 1.6);

  // Contrast
  col = (col - 0.5) * (1.0 + u_contrast * 0.85) + 0.5;

  // Highlights & Shadows
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += u_highlights * 0.35 * smoothstep(0.5, 1.0, lum);
  col += u_shadows * 0.35 * (1.0 - smoothstep(0.0, 0.55, lum));

  // Temperature & Tint
  col.r += u_temperature * 0.16;
  col.b -= u_temperature * 0.16;
  col.g += u_tint * 0.14;

  // Saturation & Vibrance
  float luma2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma2), col, 1.0 + u_saturation);
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float satAmt = (1.0 - (maxC - minC)) * u_vibrance;
  col = mix(vec3(luma2), col, 1.0 + satAmt);

  // Filter Preset / LUT
  if (u_filterPreset > 0 && u_filterIntensity > 0.01) {
    vec3 filtered = applyFilterPreset(clamp(col, 0.0, 1.0), u_filterPreset);
    col = mix(col, filtered, u_filterIntensity);
  }

  // Vignette
  if (u_vignette > 0.01) {
    float dist = distance(v_uv, vec2(0.5));
    float vig = smoothstep(0.85, 0.25, dist * (1.0 + u_vignette * 0.9));
    col *= mix(1.0, vig, u_vignette);
  }

  // Film Grain
  if (u_grain > 0.01) {
    float g = (rand(v_uv * u_res + fract(u_time * 30.0)) - 0.5) * u_grain * 0.28;
    col += g;
  }

  // Chroma Key (Green Screen)
  if (u_chromaEnabled > 0.5) {
    float dist = distance(texCol.rgb, u_chromaColor);
    float thresh = max(0.05, u_chromaStrength * 0.65);
    float feather = max(0.02, u_chromaFeather * 0.35);
    float keyAlpha = smoothstep(thresh - feather * 0.5, thresh + feather, dist);
    alpha *= keyAlpha;

    // Green spill suppression
    if (u_chromaSpill > 0.01) {
      float rbAvg = (col.r + col.b) * 0.5;
      if (col.g > rbAvg) {
        col.g = mix(col.g, rbAvg, u_chromaSpill * 0.85);
      }
    }
  }

  // Client-Side AI Subject Matte heuristic (portrait/center subject focus)
  if (u_aiMatte > 0.5) {
    vec2 c = (v_uv - vec2(0.5, 0.48)) / vec2(0.32, 0.42);
    float subjectMask = 1.0 - smoothstep(0.78, 1.05, length(c));
    alpha *= subjectMask;
  }

  // Mask
  alpha *= computeMask(v_uv);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
}
`;

const FILTER_PRESET_INDEX: Record<FilterPresetId, number> = {
  none: 0,
  'teal-orange': 1,
  'kodak-2383': 2,
  'noir-bw': 3,
  'warm-dusk': 4,
  'alpine-crisp': 5,
  'cyber-neon': 6,
  'bleach-bypass': 7,
  'vintage-70s': 8,
  'custom-lut': 9,
};

const MASK_TYPE_INDEX: Record<MaskType, number> = {
  none: 0,
  linear: 1,
  mirror: 2,
  circle: 3,
  rectangle: 4,
  star: 5,
};


const BLEND_MODE_MAP: Record<string, GlobalCompositeOperation> = {
  normal: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
};

class WebGLFilterPass {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms = new Map<string, WebGLUniformLocation | null>();

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1280;
    this.canvas.height = 720;
    this.initGL();
  }

  private initGL() {
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: true,
    });
    if (!gl) return;
    this.gl = gl;

    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }
    this.program = prog;
    gl.useProgram(prog);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]),
      gl.STATIC_DRAW
    );
    const aUv = gl.getAttribLocation(prog, 'a_uv');
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.texture = tex;

    const uniformNames = [
      'u_tex', 'u_res', 'u_time', 'u_crop', 'u_flipH', 'u_flipV',
      'u_exposure', 'u_contrast', 'u_highlights', 'u_shadows', 'u_saturation',
      'u_vibrance', 'u_temperature', 'u_tint', 'u_sharpen', 'u_vignette', 'u_grain',
      'u_filterPreset', 'u_filterIntensity', 'u_lutTint', 'u_lutContrast',
      'u_chromaEnabled', 'u_chromaColor', 'u_chromaStrength', 'u_chromaSpill', 'u_chromaFeather', 'u_aiMatte',
      'u_maskType', 'u_maskRect', 'u_maskRot', 'u_maskFeather', 'u_maskInvert',
      'u_effectType', 'u_effectIntensity', 'u_effectSpeed', 'u_fxParamA', 'u_fxParamB', 'u_fxColor',
    ];
    for (const name of uniformNames) {
      this.uniforms.set(name, gl.getUniformLocation(prog, name));
    }
  }

  private compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  processSource(
    source: TexImageSource,
    width: number,
    height: number,
    clip: Clip,
    localTime: number,
    globalTime: number,
    extraColor?: ColorAdjustments | null,
    extraEffect?: EffectConfig | null
  ): HTMLCanvasElement | TexImageSource {
    const gl = this.gl;
    if (!gl || !this.program || !this.texture) return source;

    const targetW = clamp(Math.round(width), 64, 1920);
    const targetH = clamp(Math.round(height), 64, 1080);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      gl.viewport(0, 0, targetW, targetH);
    }

    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {
      return source;
    }

    const u = (name: string) => this.uniforms.get(name) ?? null;
    const c = clip.color;
    const adj = extraColor;

    const sum = (a: number, b?: number) => clamp((a + (b ?? 0)) / 100, -1, 1);
    const sumPos = (a: number, b?: number) => clamp((a + (b ?? 0)) / 100, 0, 1);

    const filterIntensityKf = evaluateKeyframeProperty(
      clip.keyframes,
      'filterIntensity',
      localTime,
      c.filterIntensity
    );

    const activeFilterPreset =
      c.filterPreset !== 'none' ? c.filterPreset : adj?.filterPreset ?? 'none';

    // Compute simple LUT tint/contrast profile if .cube data present
    let lutTint: [number, number, number] = [1, 1, 1];
    let lutContrast = 1;
    if (c.lutData && c.lutData.length >= 9) {
      let rSum = 0, gSum = 0, bSum = 0;
      const samples = Math.floor(c.lutData.length / 3);
      for (let i = 0; i < samples; i++) {
        rSum += c.lutData[i * 3];
        gSum += c.lutData[i * 3 + 1];
        bSum += c.lutData[i * 3 + 2];
      }
      lutTint = [
        clamp((rSum / samples) * 2, 0.7, 1.3),
        clamp((gSum / samples) * 2, 0.7, 1.3),
        clamp((bSum / samples) * 2, 0.7, 1.3),
      ];
      lutContrast = 1.12;
    }

    const activeFx =
      clip.effect.effectId !== 'none'
        ? clip.effect
        : extraEffect && extraEffect.effectId !== 'none'
        ? extraEffect
        : clip.effect;

    gl.uniform1i(u('u_tex'), 0);
    gl.uniform2f(u('u_res'), targetW, targetH);
    gl.uniform1f(u('u_time'), globalTime);

    gl.uniform4f(u('u_crop'), clip.crop.left, clip.crop.top, clip.crop.right, clip.crop.bottom);
    gl.uniform1f(u('u_flipH'), clip.transform.flipH ? 1 : 0);
    gl.uniform1f(u('u_flipV'), clip.transform.flipV ? 1 : 0);

    gl.uniform1f(u('u_exposure'), sum(c.exposure, adj?.exposure));
    gl.uniform1f(u('u_contrast'), sum(c.contrast, adj?.contrast));
    gl.uniform1f(u('u_highlights'), sum(c.highlights, adj?.highlights));
    gl.uniform1f(u('u_shadows'), sum(c.shadows, adj?.shadows));
    gl.uniform1f(u('u_saturation'), sum(c.saturation, adj?.saturation));
    gl.uniform1f(u('u_vibrance'), sum(c.vibrance, adj?.vibrance));
    gl.uniform1f(u('u_temperature'), sum(c.temperature, adj?.temperature));
    gl.uniform1f(u('u_tint'), sum(c.tint, adj?.tint));
    gl.uniform1f(u('u_sharpen'), sumPos(c.sharpen, adj?.sharpen));
    gl.uniform1f(u('u_vignette'), sumPos(c.vignette, adj?.vignette));
    gl.uniform1f(u('u_grain'), sumPos(c.grain, adj?.grain));

    gl.uniform1i(u('u_filterPreset'), FILTER_PRESET_INDEX[activeFilterPreset] ?? 0);
    gl.uniform1f(u('u_filterIntensity'), clamp(filterIntensityKf / 100, 0, 1));
    gl.uniform3f(u('u_lutTint'), lutTint[0], lutTint[1], lutTint[2]);
    gl.uniform1f(u('u_lutContrast'), lutContrast);

    const chromaRgb = hexToRgbNormalized(clip.chromaKey.color);
    gl.uniform1f(u('u_chromaEnabled'), clip.chromaKey.enabled ? 1 : 0);
    gl.uniform3f(u('u_chromaColor'), chromaRgb[0], chromaRgb[1], chromaRgb[2]);
    gl.uniform1f(u('u_chromaStrength'), clip.chromaKey.strength / 100);
    gl.uniform1f(u('u_chromaSpill'), clip.chromaKey.spillSuppression / 100);
    gl.uniform1f(u('u_chromaFeather'), clip.chromaKey.feather / 100);
    gl.uniform1f(u('u_aiMatte'), clip.chromaKey.aiMatteEnabled ? 1 : 0);

    gl.uniform1i(u('u_maskType'), MASK_TYPE_INDEX[clip.mask.type] ?? 0);
    gl.uniform4f(u('u_maskRect'), clip.mask.x, clip.mask.y, clip.mask.width, clip.mask.height);
    gl.uniform1f(u('u_maskRot'), clip.mask.rotation);
    gl.uniform1f(u('u_maskFeather'), clip.mask.feather / 100);
    gl.uniform1f(u('u_maskInvert'), clip.mask.invert ? 1 : 0);

    const fxDef = EFFECT_CATALOG_MAP.get(activeFx.effectId);
    gl.uniform1i(u('u_effectType'), fxDef?.shaderMode ?? 0);
    gl.uniform1f(u('u_effectIntensity'), activeFx.intensity / 100);
    gl.uniform1f(u('u_effectSpeed'), activeFx.speed / 100);
    gl.uniform1f(u('u_fxParamA'), fxDef?.paramA ?? 0);
    gl.uniform1f(u('u_fxParamB'), fxDef?.paramB ?? 0);
    const fxCol = fxDef?.color ?? [1, 1, 1];
    gl.uniform3f(u('u_fxColor'), fxCol[0], fxCol[1], fxCol[2]);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    return this.canvas;
  }

  dispose() {
    if (this.gl) {
      if (this.texture) this.gl.deleteTexture(this.texture);
      if (this.program) this.gl.deleteProgram(this.program);
    }
  }
}

export class VideoCompositor {
  private webgl = new WebGLFilterPass();
  private imageCache = new Map<string, HTMLImageElement>();
  private videoCache = new Map<string, HTMLVideoElement>();
  private loadingUrls = new Set<string>();

  private getMediaElement(asset: MediaAsset): HTMLImageElement | HTMLVideoElement | null {
    if (!asset.url) return null;

    if (asset.type === 'image') {
      const existing = this.imageCache.get(asset.id);
      if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;
      if (!this.loadingUrls.has(asset.id)) {
        this.loadingUrls.add(asset.id);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = asset.url;
        img.onload = () => {
          this.imageCache.set(asset.id, img);
          this.loadingUrls.delete(asset.id);
        };
        img.onerror = () => {
          this.loadingUrls.delete(asset.id);
        };
      }
      return null;
    }

    if (asset.type === 'video') {
      const existing = this.videoCache.get(asset.id);
      if (existing) return existing;
      const vid = document.createElement('video');
      vid.src = asset.url;
      vid.crossOrigin = 'anonymous';
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      vid.load();
      this.videoCache.set(asset.id, vid);
      return vid;
    }

    return null;
  }

  /**
   * Ensures video elements are seeked accurately for offline frame-by-frame export
   */
  async syncVideosForTime(project: ProjectData, time: number): Promise<void> {
    const assetMap = new Map(project.mediaAssets.map((a) => [a.id, a]));
    const tasks: Promise<void>[] = [];

    for (const clip of project.clips) {
      if (clip.type !== 'video' || !clip.assetId) continue;
      if (time < clip.startTime || time > clip.startTime + clip.duration) continue;
      const asset = assetMap.get(clip.assetId);
      if (!asset) continue;
      const el = this.getMediaElement(asset);
      if (!(el instanceof HTMLVideoElement)) continue;

      const desired = computeSourceTime(clip, time - clip.startTime);
      if (Math.abs(el.currentTime - desired) > 0.03) {
        tasks.push(
          new Promise<void>((resolve) => {
            const done = () => {
              el.removeEventListener('seeked', done);
              resolve();
            };
            el.addEventListener('seeked', done, { once: true });
            el.currentTime = clamp(desired, 0, Math.max(0, (el.duration || asset.duration) - 0.02));
            setTimeout(done, 180);
          })
        );
      }
    }
    if (tasks.length > 0) await Promise.all(tasks);
  }

  /**
   * Renders a single composite frame of the entire multi-track timeline onto targetCanvas
   */
  renderFrame(
    targetCanvas: HTMLCanvasElement,
    project: ProjectData,
    time: number,
    options?: {
      isPlaying?: boolean;
      selectedClipId?: string | null;
      showBoundingBox?: boolean;
      safeAreaGuides?: boolean;
    }
  ): void {
    const ctx = targetCanvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const W = targetCanvas.width;
    const H = targetCanvas.height;

    ctx.save();
    ctx.fillStyle = project.backgroundColor || '#000000';
    ctx.fillRect(0, 0, W, H);

    const trackMap = new Map<string, Track>(project.tracks.map((t) => [t.id, t]));
    const assetMap = new Map<string, MediaAsset>(project.mediaAssets.map((a) => [a.id, a]));

    // Active global adjustment & effect layers at current time
    let activeAdjustment: ColorAdjustments | null = null;
    let activeEffect: EffectConfig | null = null;

    for (const clip of project.clips) {
      const tr = trackMap.get(clip.trackId);
      if (!tr || tr.hidden) continue;
      if (time < clip.startTime || time > clip.startTime + clip.duration) continue;
      if (clip.type === 'adjustment') activeAdjustment = clip.color;
      if (clip.type === 'effect') activeEffect = clip.effect;
    }

    // Track rendering order: bottom-most track first, top-most track last
    const orderedTracks = [...project.tracks].reverse();
    const activeVideoAssetIds = new Set<string>();

    for (const track of orderedTracks) {
      if (track.hidden || track.type === 'audio' || track.type === 'effect' || track.type === 'adjustment') {
        continue;
      }

      const trackClips = project.clips
        .filter((c) => c.trackId === track.id && time >= c.startTime && time <= c.startTime + c.duration)
        .sort((a, b) => a.startTime - b.startTime);

      for (const clip of trackClips) {
        if (clip.type === 'video' && clip.assetId) {
          activeVideoAssetIds.add(clip.assetId);
        }
        if (clip.type === 'compound' && clip.nestedClips) {
          const localTime = time - clip.startTime;
          for (const nested of clip.nestedClips) {
            if (localTime >= nested.startTime && localTime <= nested.startTime + nested.duration) {
              if (nested.type === 'video' && nested.assetId) {
                activeVideoAssetIds.add(nested.assetId);
              }
              this.drawClipLayer(
                ctx,
                W,
                H,
                nested,
                localTime - nested.startTime,
                time,
                assetMap,
                activeAdjustment,
                activeEffect,
                Boolean(options?.isPlaying)
              );
            }
          }
        } else {
          this.drawClipLayer(
            ctx,
            W,
            H,
            clip,
            time - clip.startTime,
            time,
            assetMap,
            activeAdjustment,
            activeEffect,
            Boolean(options?.isPlaying)
          );
        }
      }
    }

    // Immediately pause any cached HTMLVideoElement whose clip was deleted, hidden, or out of range
    for (const [assetId, vid] of this.videoCache.entries()) {
      if (!activeVideoAssetIds.has(assetId) && !vid.paused) {
        vid.pause();
      }
    }

    // Safe-area & rule-of-thirds guides
    if (options?.safeAreaGuides) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 194, 209, 0.35)';
      ctx.lineWidth = Math.max(1, W / 960);
      ctx.setLineDash([8, 6]);
      // Action safe (90%)
      ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
      // Title safe (80%)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
      // Rule of thirds
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(W / 3, 0); ctx.lineTo(W / 3, H);
      ctx.moveTo((2 * W) / 3, 0); ctx.lineTo((2 * W) / 3, H);
      ctx.moveTo(0, H / 3); ctx.lineTo(W, H / 3);
      ctx.moveTo(0, (2 * H) / 3); ctx.lineTo(W, (2 * H) / 3);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawClipLayer(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    clip: Clip,
    localTime: number,
    globalTime: number,
    assetMap: Map<string, MediaAsset>,
    activeAdjustment: ColorAdjustments | null,
    activeEffect: EffectConfig | null,
    isPlaying: boolean
  ) {
    // Evaluate keyframed properties
    let tx = evaluateKeyframeProperty(clip.keyframes, 'x', localTime, clip.transform.x);
    let ty = evaluateKeyframeProperty(clip.keyframes, 'y', localTime, clip.transform.y);
    let sx = evaluateKeyframeProperty(clip.keyframes, 'scaleX', localTime, clip.transform.scaleX);
    let sy = evaluateKeyframeProperty(clip.keyframes, 'scaleY', localTime, clip.transform.scaleY);
    let rot = evaluateKeyframeProperty(clip.keyframes, 'rotation', localTime, clip.transform.rotation);
    let opacity = evaluateKeyframeProperty(clip.keyframes, 'opacity', localTime, clip.transform.opacity) / 100;

    // Apply clip In / Out / Loop animations
    const anim = clip.animation;
    if (anim.inEffect !== 'none' && localTime < anim.inDuration) {
      const p = clamp(localTime / Math.max(0.05, anim.inDuration), 0, 1);
      const easeOut = 1 - Math.pow(1 - p, 3);
      if (anim.inEffect === 'fade') opacity *= easeOut;
      if (anim.inEffect === 'pop') {
        const s = 0.35 + 0.65 * easeOut;
        sx *= s; sy *= s; opacity *= p;
      }
      if (anim.inEffect === 'bounce') {
        const s = 1 + Math.sin(p * Math.PI) * 0.22 * (1 - p);
        sx *= s; sy *= s; opacity *= Math.min(1, p * 2);
      }
      if (anim.inEffect === 'slide-up') {
        ty += (1 - easeOut) * 14;
        opacity *= easeOut;
      }
      if (anim.inEffect === 'slide-left') {
        tx += (1 - easeOut) * 18;
        opacity *= easeOut;
      }
    }

    const timeLeft = clip.duration - localTime;
    if (anim.outEffect !== 'none' && timeLeft < anim.outDuration) {
      const p = clamp(timeLeft / Math.max(0.05, anim.outDuration), 0, 1);
      if (anim.outEffect === 'fade') opacity *= p;
      if (anim.outEffect === 'pop') {
        sx *= 0.4 + 0.6 * p; sy *= 0.4 + 0.6 * p; opacity *= p;
      }
      if (anim.outEffect === 'slide-up') {
        ty -= (1 - p) * 14;
        opacity *= p;
      }
    }

    if (anim.loopEffect === 'float') {
      ty += Math.sin(globalTime * 2.6) * 1.8;
    } else if (anim.loopEffect === 'pulse') {
      const s = 1 + Math.sin(globalTime * 4.5) * 0.04;
      sx *= s; sy *= s;
    } else if (anim.loopEffect === 'shake') {
      tx += Math.sin(globalTime * 34) * 0.8;
      ty += Math.cos(globalTime * 29) * 0.8;
    } else if (anim.loopEffect === 'spin-slow') {
      rot += localTime * 24;
    }

    // Apply Transitions (In / Out)
    let wipeClipProgress: number | null = null;
    if (clip.transitionIn && localTime < clip.transitionIn.duration) {
      const p = clamp(localTime / Math.max(0.05, clip.transitionIn.duration), 0, 1);
      const ease = p * p * (3 - 2 * p);
      switch (clip.transitionIn.id) {
        case 'cross-dissolve':
          opacity *= ease;
          break;
        case 'dip-to-black':
          opacity *= Math.max(0, (p - 0.3) / 0.7);
          break;
        case 'slide-left':
          tx += (1 - ease) * 100;
          break;
        case 'slide-right':
          tx -= (1 - ease) * 100;
          break;
        case 'zoom-in':
          sx *= 0.55 + 0.45 * ease;
          sy *= 0.55 + 0.45 * ease;
          opacity *= ease;
          break;
        case 'glitch':
          tx += (Math.sin(p * 42) * 8) * (1 - p);
          opacity *= Math.min(1, p * 1.4);
          break;
        case 'wipe-right':
          wipeClipProgress = ease;
          break;
      }
    }

    if (clip.transitionOut && timeLeft < clip.transitionOut.duration) {
      const p = clamp(timeLeft / Math.max(0.05, clip.transitionOut.duration), 0, 1);
      const ease = p * p * (3 - 2 * p);
      switch (clip.transitionOut.id) {
        case 'cross-dissolve':
        case 'dip-to-black':
          opacity *= ease;
          break;
        case 'slide-left':
          tx -= (1 - ease) * 100;
          break;
        case 'slide-right':
          tx += (1 - ease) * 100;
          break;
        case 'zoom-in':
          sx *= 1 + (1 - ease) * 0.45;
          sy *= 1 + (1 - ease) * 0.45;
          opacity *= ease;
          break;
      }
    }

    ctx.save();
    ctx.globalAlpha = clamp(opacity, 0, 1);
    ctx.globalCompositeOperation = BLEND_MODE_MAP[clip.transform.blendMode] || 'source-over';

    if (wipeClipProgress !== null) {
      ctx.beginPath();
      ctx.rect(0, 0, W * wipeClipProgress, H);
      ctx.clip();
    }

    const cx = W * 0.5 + (tx / 100) * W;
    const cy = H * 0.5 + (ty / 100) * H;
    ctx.translate(cx, cy);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(sx, sy);

    if (clip.type === 'video' || clip.type === 'image') {
      const asset = clip.assetId ? assetMap.get(clip.assetId) : undefined;
      if (asset) {
        const mediaEl = this.getMediaElement(asset);
        if (mediaEl) {
          let srcW = W;
          let srcH = H;
          let ready = true;

          if (mediaEl instanceof HTMLVideoElement) {
            const targetSrcTime = computeSourceTime(clip, localTime);
            const drift = Math.abs(mediaEl.currentTime - targetSrcTime);
            if (!isPlaying || drift > 0.25) {
              if (mediaEl.readyState >= 1) {
                mediaEl.currentTime = clamp(targetSrcTime, 0, Math.max(0, (mediaEl.duration || asset.duration) - 0.02));
              }
            }
            if (isPlaying && mediaEl.paused && clip.speed.freezeFrameAt === null && !clip.speed.reverse) {
              mediaEl.playbackRate = clamp(clip.speed.rate, 0.25, 4);
              mediaEl.play().catch(() => {});
            } else if ((!isPlaying || clip.speed.freezeFrameAt !== null || clip.speed.reverse) && !mediaEl.paused) {
              mediaEl.pause();
            }
            srcW = mediaEl.videoWidth || W;
            srcH = mediaEl.videoHeight || H;
            ready = mediaEl.readyState >= 2;
          } else {
            srcW = mediaEl.naturalWidth || W;
            srcH = mediaEl.naturalHeight || H;
          }

          if (ready) {
            // Fit media into project frame preserving aspect ratio (cover/contain blend: contain inside canvas)
            const mediaAspect = srcW / Math.max(1, srcH);
            const canvasAspect = W / Math.max(1, H);
            let drawW = W;
            let drawH = H;
            if (mediaAspect > canvasAspect) {
              drawH = W / mediaAspect;
            } else {
              drawW = H * mediaAspect;
            }

            const processed = this.webgl.processSource(
              mediaEl,
              Math.min(srcW, 1280),
              Math.min(srcH, 720),
              clip,
              localTime,
              globalTime,
              activeAdjustment,
              activeEffect
            );
            ctx.drawImage(processed as CanvasImageSource, -drawW / 2, -drawH / 2, drawW, drawH);
          }
        }
      }
    } else if ((clip.type === 'text' || clip.type === 'caption') && clip.text) {
      this.drawTextLayer(ctx, W, clip, localTime);
    } else if (clip.type === 'sticker' && clip.stickerId) {
      this.drawStickerLayer(ctx, W, H, clip.stickerId, globalTime);
    }

    ctx.restore();
  }

  private drawTextLayer(ctx: CanvasRenderingContext2D, W: number, clip: Clip, localTime: number) {
    const t = clip.text!;
    const scaleFactor = W / 1920;
    const fontSize = Math.max(12, Math.round(t.fontSize * scaleFactor));
    const fontStyle = `${t.italic ? 'italic ' : ''}${t.fontWeight} ${fontSize}px "${t.fontFamily}", sans-serif`;
    ctx.font = fontStyle;
    ctx.textAlign = t.align;
    ctx.textBaseline = 'middle';

    let displayContent = t.content;
    if (clip.animation.inEffect === 'typewriter' && localTime < clip.animation.inDuration * 2.5) {
      const chars = Math.max(
        1,
        Math.floor((localTime / Math.max(0.1, clip.animation.inDuration * 2.5)) * t.content.length)
      );
      displayContent = t.content.slice(0, chars);
    }

    const lines = displayContent.split('\n');
    const lineHeightPx = fontSize * t.lineHeight;
    const totalH = lines.length * lineHeightPx;
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width + l.length * t.letterSpacing * scaleFactor), 80);

    // Optional background box
    if (t.backgroundEnabled) {
      const pad = t.backgroundPadding * scaleFactor;
      const boxW = maxLineW + pad * 2.4;
      const boxH = totalH + pad * 1.4;
      const bx = t.align === 'left' ? -pad : t.align === 'right' ? -boxW + pad : -boxW / 2;
      const by = -boxH / 2;
      const r = t.backgroundRadius * scaleFactor;

      ctx.save();
      ctx.globalAlpha *= clamp(t.backgroundOpacity / 100, 0, 1);
      ctx.fillStyle = t.backgroundColor;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, r);
      ctx.fill();
      ctx.restore();
    }

    // Shadow or glow
    if (t.glowEnabled) {
      ctx.shadowColor = t.glowColor;
      ctx.shadowBlur = t.glowBlur * scaleFactor * 1.5;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else if (t.shadowEnabled) {
      ctx.shadowColor = t.shadowColor;
      ctx.shadowBlur = t.shadowBlur * scaleFactor;
      ctx.shadowOffsetX = t.shadowOffsetX * scaleFactor;
      ctx.shadowOffsetY = t.shadowOffsetY * scaleFactor;
    }

    // Word-level karaoke highlight for captions
    if (t.karaokeHighlight && t.words && t.words.length > 0 && lines.length === 1) {
      const words = t.words;
      const spaceW = ctx.measureText(' ').width;
      const widths = words.map((w) => ctx.measureText(w.word).width);
      const fullW = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, words.length - 1);
      let cursorX = t.align === 'left' ? 0 : t.align === 'right' ? -fullW : -fullW / 2;
      ctx.textAlign = 'left';

      words.forEach((w, idx) => {
        const isActive = localTime >= w.start && localTime <= w.end;
        const isPast = localTime > w.end;
        if (t.strokeWidth > 0) {
          ctx.lineWidth = t.strokeWidth * scaleFactor * 2;
          ctx.strokeStyle = t.strokeColor;
          ctx.strokeText(w.word, cursorX, 0);
        }
        ctx.fillStyle = isActive ? t.karaokeColor : isPast ? '#FFFFFF' : 'rgba(255,255,255,0.72)';
        ctx.fillText(w.word, cursorX, 0);
        cursorX += widths[idx] + spaceW;
      });
      return;
    }

    // Standard multi-line render
    lines.forEach((line, idx) => {
      const y = -totalH / 2 + lineHeightPx * (idx + 0.5);
      if (t.strokeWidth > 0) {
        ctx.lineWidth = t.strokeWidth * scaleFactor * 2;
        ctx.strokeStyle = t.strokeColor;
        ctx.strokeText(line, 0, y);
      }
      ctx.fillStyle = t.color;
      ctx.fillText(line, 0, y);
    });
  }

  private drawStickerLayer(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    stickerId: string,
    globalTime: number
  ) {
    const s = W / 1920;
    ctx.save();
    if (stickerId === 'rec-hud') {
      const bw = 420 * s;
      const bh = 220 * s;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 4 * s;
      const corner = 32 * s;
      // 4 viewfinder corners
      const pts: [number, number, number, number][] = [
        [-bw / 2, -bh / 2, 1, 1],
        [bw / 2, -bh / 2, -1, 1],
        [-bw / 2, bh / 2, 1, -1],
        [bw / 2, bh / 2, -1, -1],
      ];
      for (const [x, y, dx, dy] of pts) {
        ctx.beginPath();
        ctx.moveTo(x + dx * corner, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + dy * corner);
        ctx.stroke();
      }
      if (Math.floor(globalTime * 2) % 2 === 0) {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(-bw / 2 + 46 * s, -bh / 2 + 46 * s, 12 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${28 * s}px "JetBrains Mono", monospace`;
      ctx.fillText('REC', -bw / 2 + 70 * s, -bh / 2 + 56 * s);
    } else if (stickerId === 'cinema-bars') {
      const barH = H * 0.12;
      ctx.fillStyle = '#000000';
      ctx.fillRect(-W / 2, -H / 2, W, barH);
      ctx.fillRect(-W / 2, H / 2 - barH, W, barH);
    } else if (stickerId === 'arrow-accent') {
      ctx.strokeStyle = '#00C2D1';
      ctx.lineWidth = 10 * s;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-120 * s, 0);
      ctx.lineTo(100 * s, 0);
      ctx.moveTo(55 * s, -45 * s);
      ctx.lineTo(105 * s, 0);
      ctx.lineTo(55 * s, 45 * s);
      ctx.stroke();
    } else if (stickerId === 'focus-frame') {
      const r = 130 * s;
      ctx.strokeStyle = '#00C2D1';
      ctx.lineWidth = 5 * s;
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.beginPath();
      ctx.moveTo(-24 * s, 0); ctx.lineTo(24 * s, 0);
      ctx.moveTo(0, -24 * s); ctx.lineTo(0, 24 * s);
      ctx.stroke();
    } else if (stickerId === 'new-tag') {
      ctx.fillStyle = '#00C2D1';
      ctx.beginPath();
      ctx.roundRect(-130 * s, -44 * s, 260 * s, 88 * s, 10 * s);
      ctx.fill();
      ctx.fillStyle = '#081014';
      ctx.font = `700 ${34 * s}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('STUDIO CUT', 0, 2 * s);
    } else if (stickerId === 'burst-ring') {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 6 * s;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + globalTime;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 65 * s, Math.sin(a) * 65 * s);
        ctx.lineTo(Math.cos(a) * 115 * s, Math.sin(a) * 115 * s);
        ctx.stroke();
      }
    } else if (stickerId === 'subscribe-bar') {
      ctx.fillStyle = 'rgba(15, 18, 25, 0.88)';
      ctx.strokeStyle = '#00C2D1';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.roundRect(-240 * s, -52 * s, 480 * s, 104 * s, 12 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${30 * s}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText('DIRECTOR EDITION', -205 * s, -6 * s);
      ctx.fillStyle = '#9AA3B2';
      ctx.font = `500 ${20 * s}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('Shot on 35mm Anamorphic', -205 * s, 26 * s);
    } else if (stickerId === 'timecode-burn') {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(-165 * s, -34 * s, 330 * s, 68 * s);
      ctx.fillStyle = '#F1F3F7';
      ctx.font = `600 ${32 * s}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const secs = Math.floor(globalTime);
      const frames = Math.floor((globalTime % 1) * 30);
      ctx.fillText(
        `00:${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}:${String(frames).padStart(2, '0')}`,
        0,
        2 * s
      );
    }
    ctx.restore();
  }

  pauseAllVideos() {
    for (const v of this.videoCache.values()) {
      if (!v.paused) v.pause();
    }
  }

  dispose() {
    this.pauseAllVideos();
    this.webgl.dispose();
    this.imageCache.clear();
    this.videoCache.clear();
  }
}

export const videoCompositor = new VideoCompositor();
