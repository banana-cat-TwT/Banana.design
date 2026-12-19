/* ------------------------------------------------------------------
   角色线颜色工具 · 色盘、风格化调整、材质派生
------------------------------------------------------------------ */

export function hexToRgb(hex) {
  let h = String(hex || '#888888').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

export function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.r + (B.r - A.r) * t, A.g + (B.g - A.g) * t, A.b + (B.b - A.b) * t);
}

export function shade(hex, amount) {
  return amount >= 0 ? mix(hex, '#ffffff', amount) : mix(hex, '#0d0a06', -amount);
}

export function withAlpha(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function adjust(hex, { sat = 1, light = 1, hue = 0 }) {
  const { r, g, b } = hexToRgb(hex);
  const rr = r / 255, gg = g / 255, bb = b / 255;
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6;
    else if (max === gg) h = ((bb - rr) / d + 2) / 6;
    else h = ((rr - gg) / d + 4) / 6;
  }
  h = (h + hue + 1) % 1;
  s = Math.max(0, Math.min(1, s * sat));
  const l2 = Math.max(0.03, Math.min(0.97, l * light));
  const q = l2 < 0.5 ? l2 * (1 + s) : l2 + s - l2 * s;
  const p = 2 * l2 - q;
  const hue2rgb = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return rgbToHex(hue2rgb(h + 1 / 3) * 255, hue2rgb(h) * 255, hue2rgb(h - 1 / 3) * 255);
}

const HAIR_COLORS = {
  silver: '#d9d4c4',
  black: '#241f1b',
  brown: '#6b4a33',
  blonde: '#d8b46a',
  red: '#a54a2c',
  blue: '#3e5a74',
  violet: '#6a4d76',
  white: '#eee9dd'
};

export function hairColorFromWord(word) {
  return HAIR_COLORS[word] || HAIR_COLORS.brown;
}

export function deriveMaterials(spec) {
  const palette = spec.costume.palette;
  const style = spec.style;
  const light = style === 'chibi' ? 1.08 : style === 'cartoon' ? 1.02 : style === 'realistic' ? 0.94 : 1;
  const sat = style === 'realistic' ? 0.82 : style === 'semi-realistic' ? 0.92 : style === 'cartoon' || style === 'chibi' ? 1.1 : 1;
  const adj = (hex) => adjust(hex, { sat, light });

  const primary = adj(palette.primary);
  const secondary = adj(palette.secondary);
  const accent = adj(palette.accent);
  const skin = adj(spec.skinTone);
  const hair = adj(spec.hair.color);

  return {
    skin,
    skinShade: shade(skin, -0.18),
    hair,
    primary,
    primaryDark: shade(primary, -0.2),
    secondary,
    secondaryDark: shade(secondary, -0.22),
    accent,
    leather: mix(secondary, '#3a2a1e', 0.58),
    leatherDark: mix(secondary, '#241a12', 0.72),
    metal: mix(accent, '#b8b3a6', 0.45),
    metalDark: mix(accent, '#5f594d', 0.5),
    cloth: mix(primary, secondary, 0.35),
    boot: mix(secondary, '#2f261d', 0.7),
    eye: mix(hair, '#1a1512', 0.7),
    emissive: spec.archetype === 'construct' ? accent : mix(accent, '#000000', 0.55)
  };
}

export function roughnessFor(island) {
  switch (island) {
    case 'head':
    case 'arms': return 0.55;
    case 'hair': return 0.68;
    case 'torso': return 0.78;
    case 'cloth': return 0.82;
    case 'legs': return 0.7;
    case 'leather': return 0.45;
    case 'metal': return 0.24;
    default: return 0.7;
  }
}

export function metallicFor(island) {
  return island === 'metal' ? 0.85 : 0;
}
