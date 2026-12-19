/* ------------------------------------------------------------------
   特效应线 · 步骤、示例、类型元数据与 QA 文案
------------------------------------------------------------------ */

export const STEPS = [
  { id: 'S1', name: '特效需求解析', sub: 'FX SPEC', icon: 'parse' },
  { id: 'S2', name: '发射与运动规划', sub: 'EMITTER PLAN', icon: 'sketch' },
  { id: 'S3', name: '序列帧合成', sub: 'FRAME BAKE', icon: 'mesh' },
  { id: 'S4', name: '图集与帧数据', sub: 'ATLAS PACK', icon: 'topo' },
  { id: 'S5', name: '参数清单', sub: 'PARAM SHEET', icon: 'rig' },
  { id: 'S6', name: 'QA 与导出', sub: 'QA / EXPORT', icon: 'export' }
];

export const EXAMPLES = [
  '篝火 · 橙红火舌向上舔动，底部有暗红余烬',
  '浓烟 · 缓慢上升的灰蓝烟柱，边缘散开',
  '能量冲击 · 剑刃命中爆开的青色冲击环',
  '暴雨 · 斜落的雨线与地面溅水',
  '魔法爆裂 · 紫蓝能量四散，中心过曝'
];

export const FX_META = {
  fire: {
    label: '火焰', en: 'FIRE', mark: '焰',
    shape: 'cone', blend: 'add', softness: 1,
    speed: 0.68, gravity: 0.02, drag: 0.55, turbulence: 0.05,
    spreadDeg: 26, sizeMax: 0.24, lifeScale: 1,
    colors: ['#ffcf00', '#ff9a00', '#d94a00', '#4d1200'],
    sizeCurve: [{ t: 0, v: 0.26 }, { t: 0.22, v: 1 }, { t: 0.62, v: 0.7 }, { t: 1, v: 0.04 }],
    alphaCurve: [{ t: 0, v: 0 }, { t: 0.18, v: 0.13 }, { t: 0.6, v: 0.085 }, { t: 1, v: 0 }],
    anchorY: 0.7
  },
  smoke: {
    label: '烟雾', en: 'SMOKE', mark: '烟',
    shape: 'sphere', blend: 'normal', softness: 1.65,
    speed: 0.55, gravity: -0.03, drag: 0.8, turbulence: 0.13,
    spreadDeg: 42, sizeMax: 0.13, lifeScale: 1.15,
    colors: ['#f0ebdf', '#c7c1b4', '#8f8a80', '#48453f'],
    sizeCurve: [{ t: 0, v: 0.45 }, { t: 0.32, v: 1 }, { t: 0.75, v: 1.22 }, { t: 1, v: 1.42 }],
    alphaCurve: [{ t: 0, v: 0 }, { t: 0.16, v: 0.3 }, { t: 0.6, v: 0.2 }, { t: 1, v: 0 }],
    anchorY: 0.74
  },
  impact: {
    label: '能量冲击', en: 'IMPACT', mark: '冲',
    shape: 'radial', blend: 'add', softness: 0.85,
    speed: 0.92, gravity: 0.16, drag: 0.9, turbulence: 0.03,
    spreadDeg: 360, sizeMax: 0.115, lifeScale: 0.9,
    colors: ['#ffffff', '#a9efff', '#47a9ff', '#6d3cff'],
    sizeCurve: [{ t: 0, v: 0.5 }, { t: 0.16, v: 1 }, { t: 0.55, v: 0.52 }, { t: 1, v: 0.02 }],
    alphaCurve: [{ t: 0, v: 0.5 }, { t: 0.3, v: 0.38 }, { t: 0.7, v: 0.16 }, { t: 1, v: 0 }],
    anchorY: 0.46
  },
  rain: {
    label: '雨水', en: 'RAIN', mark: '雨',
    shape: 'plane', blend: 'normal', softness: 0.6,
    speed: 1.15, gravity: 0.4, drag: 0, turbulence: 0.04,
    spreadDeg: 5, sizeMax: 0.026, lifeScale: 1,
    colors: ['#eaf7ff', '#b9dcf4', '#7fa8c4', '#4c6f88'],
    sizeCurve: [{ t: 0, v: 0.9 }, { t: 0.5, v: 1 }, { t: 1, v: 0.86 }],
    alphaCurve: [{ t: 0, v: 0.08 }, { t: 0.12, v: 0.6 }, { t: 0.85, v: 0.5 }, { t: 1, v: 0.1 }],
    anchorY: -0.12
  }
};

export const TYPE_WORDS = [
  ['rain', ['雨', '暴雨', '降水', '水花', '溅']],
  ['impact', ['冲击', '能量', '爆', '闪电', '魔法', '斩', '火花', '炮']],
  ['smoke', ['烟', '雾', '蒸汽', '尘', '灰']],
  ['fire', ['火', '焰', '燃烧', '篝火', '熔', '余烬']]
];

export const SHAPE_LABEL = {
  cone: '锥形', sphere: '球形', radial: '径向', plane: '平面'
};

export const OUTPUT_LABEL = { atlas: '序列帧图集', spec: '参数清单' };
export const BLEND_LABEL = { add: '叠加 Additive', normal: '正常 Alpha' };

export const QA_ITEMS = [
  { id: 'QA-F01', label: '帧数完整', threshold: '= 序列帧数', hint: '合成帧数与图集帧数据一致' },
  { id: 'QA-F02', label: '图集排布', threshold: '单格 ≥ 256 px', hint: '按帧数自动算行列' },
  { id: 'QA-F03', label: '循环接缝', threshold: '≤ 2%', hint: '首尾帧粒子状态差异' },
  { id: 'QA-F04', label: '粒子预算', threshold: '≤ 320', hint: '同时存活上限' },
  { id: 'QA-F05', label: '尺寸曲线', threshold: '首尾递减', hint: '出生大、消亡小的可读性' },
  { id: 'QA-F06', label: '颜色渐变', threshold: '4 段有序', hint: '渐变色标必须单调递增' },
  { id: 'QA-F07', label: '上游映射', threshold: '角色或物品', hint: '挂点 / 体型 / 材质色彩至少一项' },
  { id: 'QA-F08', label: '导出清单', threshold: '4 件', hint: '图集 / 帧数据 / 参数清单 / manifest' }
];
