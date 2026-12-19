/* ------------------------------------------------------------------
   场景线配色与布光预设
   同一份定义同时供预览渲染（stage.js）与布光表产物（S5）使用，
   保证「面板参数 → 画面 → 产物」三处说的是同一件事。
------------------------------------------------------------------ */

/* 与外壳色盘 id 对齐：场景只借主色 / 辅色 / 点缀，不改上游资产 */
export const SCENE_PALETTES = {
  moss: { accent: '#b55631', secondary: '#8a9a7b', cloth: '#7d8a72', wood: '#8a6b4f', stone: '#8f8b7e' },
  slate: { accent: '#d7c9a6', secondary: '#5c7385', cloth: '#7b8b96', wood: '#6d6154', stone: '#8b9096' },
  cream: { accent: '#8a6b4f', secondary: '#c9a97e', cloth: '#cbb896', wood: '#8a6b4f', stone: '#a9a294' },
  vivid: { accent: '#e8b13a', secondary: '#2f6f7a', cloth: '#cf5030', wood: '#7a5433', stone: '#7f8790' },
  custom: { accent: '#d3a548', secondary: '#a9552f', cloth: '#8c9a7a', wood: '#86664a', stone: '#8e8a7c' }
};

export function paletteFor(id) {
  return SCENE_PALETTES[id] || SCENE_PALETTES.moss;
}

/* 三类场景的材质基色；夜景只压暗基色，不改几何 */
const SURFACES = {
  indoor: {
    floor: '#7f7058', floorAlt: '#736550', wall: '#b3a58d', wallAlt: '#a89880',
    trim: '#6d5b45', ceiling: '#9c8f79', path: '#a1957f', grass: '#7f8a6a',
    rock: '#8f8b7e', foliage: '#657a4f', window: '#ffe9b8', metal: '#7d848a'
  },
  outdoor: {
    floor: '#77855c', floorAlt: '#6d7a53', wall: '#9a9384', wallAlt: '#8d8677',
    trim: '#6b5f49', ceiling: '#8b8f7c', path: '#b3a483', grass: '#71804f',
    rock: '#948d80', foliage: '#5d7a4a', window: '#ffe9b8', metal: '#7d848a'
  },
  night: {
    floor: '#3f4a3a', floorAlt: '#374232', wall: '#4b4f56', wallAlt: '#43474e',
    trim: '#33322c', ceiling: '#3a3f3f', path: '#5c5a4c', grass: '#39452f',
    rock: '#4a4a4a', foliage: '#33452f', window: '#ffdda0', metal: '#5c646c'
  }
};

export function surfaceFor(type) {
  return SURFACES[type] || SURFACES.outdoor;
}

/* 光照预设：key/fill 为方向（Y-up），颜色按色温二次校正
   sky 为画布背景渐变两端，fog 为雾色；stars 只在夜景 / 霓虹开 */
export const LIGHT_PRESETS = {
  daylight: {
    label: '日光', key: [0.44, 0.82, 0.38], keyColor: '#fff4e0', fillColor: '#93a6b8',
    ambient: 0.46, rim: 0.18, fogColor: '#cdd4cf', fogScale: 1,
    sky: ['#e9e3d3', '#c6c2b2'], stars: false, exposure: 1.02
  },
  dusk: {
    label: '黄昏', key: [-0.58, 0.26, 0.6], keyColor: '#ffb877', fillColor: '#6b6f92',
    ambient: 0.3, rim: 0.32, fogColor: '#c48a63', fogScale: 1.2,
    sky: ['#e5a877', '#8d6c78'], stars: false, exposure: 0.96
  },
  moonlight: {
    label: '月光', key: [-0.34, 0.6, 0.52], keyColor: '#b9cdf2', fillColor: '#3a4a6b',
    ambient: 0.17, rim: 0.42, fogColor: '#2b3a55', fogScale: 1.35,
    sky: ['#17243b', '#090f1b'], stars: true, exposure: 0.92
  },
  studio: {
    label: '棚灯', key: [0.3, 0.88, 0.34], keyColor: '#ffffff', fillColor: '#c8ccd4',
    ambient: 0.56, rim: 0.1, fogColor: '#d8d4c8', fogScale: 0.4,
    sky: ['#e8e4dc', '#cec9bd'], stars: false, exposure: 1.0
  },
  neon: {
    label: '霓虹', key: [0.52, 0.5, 0.32], keyColor: '#ff7ad9', fillColor: '#37c7e0',
    ambient: 0.24, rim: 0.52, fogColor: '#231a34', fogScale: 1.1,
    sky: ['#1c1531', '#0a0714'], stars: true, exposure: 0.94
  }
};

export function lightFor(id) {
  return LIGHT_PRESETS[id] || LIGHT_PRESETS.daylight;
}

/* 色温 → 0.8–1.15 的冷暖倍率，叠加在 key 色上 */
export function kelvinScale(kelvin) {
  const k = Math.max(2200, Math.min(8000, Number(kelvin) || 5200));
  return Number((0.82 + ((k - 2200) / 5800) * 0.33).toFixed(3));
}

/* 色温 → 轻微色偏，暖光偏橙、冷光偏青 */
export function kelvinTint(kelvin) {
  const k = Math.max(2200, Math.min(8000, Number(kelvin) || 5200));
  const t = (k - 2200) / 5800;
  return {
    r: 1.04 - t * 0.1,
    g: 1.0 - Math.abs(t - 0.5) * 0.06,
    b: 0.9 + t * 0.16
  };
}

export const TYPE_META = {
  indoor: { label: '室内', space: '房间', surface: '木地板 + 抹灰墙', ceiling: true, terrain: false },
  outdoor: { label: '户外', space: '场地', surface: '起伏草地 + 土路', ceiling: false, terrain: true },
  night: { label: '夜景', space: '夜间场地', surface: '起伏草地 + 夜雾', ceiling: false, terrain: true }
};

export const DENSITY_META = {
  sparse: { label: '稀疏', count: 6 },
  standard: { label: '标准', count: 11 },
  dense: { label: '密集', count: 17 }
};

export const SHOT_META = {
  eye: { label: '平视', yaw: 0.56, pitch: 0.05, fov: 34, distScale: 0.32, distPad: 3.0, targetY: 1.05 },
  high: { label: '俯视', yaw: 0.72, pitch: 0.56, fov: 36, distScale: 0.4, distPad: 3.6, targetY: 0.9 },
  low: { label: '低角度', yaw: 0.36, pitch: -0.05, fov: 40, distScale: 0.28, distPad: 2.4, targetY: 1.3 },
  wide: { label: '广角', yaw: 0.86, pitch: 0.12, fov: 50, distScale: 0.26, distPad: 2.9, targetY: 1.15 },
  close: { label: '特写', yaw: 0.92, pitch: 0.02, fov: 28, distScale: 0, distPad: 3.0, targetY: 1.16 }
};

export const OUTPUT_META = {
  bundle: { label: '场景包 + 预览图' },
  plan: { label: '仅布局平面' },
  light: { label: '仅布光表' }
};

/* 特效类型 → 场景里粒子基色（无特效产物时也能按类型回落） */
export const FX_TINT = {
  fire: ['#ffd08a', '#ff7a3c', '#7a2f16'],
  smoke: ['#cfc9bd', '#8a8579', '#4a4741'],
  impact: ['#bfe9ff', '#4fb3e8', '#123a5c'],
  rain: ['#cfe4ef', '#7fa8bd', '#2c3f4d']
};
