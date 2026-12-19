/* ------------------------------------------------------------------
   场景线 · 步骤、示例、镜头与 QA 文案
------------------------------------------------------------------ */

export const STEPS = [
  { id: 'S1', name: '场景简述解析', sub: 'SCENE SPEC', icon: 'parse' },
  { id: 'S2', name: '布局灰盒', sub: 'GREYBOX', icon: 'sketch' },
  { id: 'S3', name: '模块化资产', sub: 'KITBASH', icon: 'mesh' },
  { id: 'S4', name: '地形与植被散布', sub: 'SCATTER', icon: 'topo' },
  { id: 'S5', name: '灯光与氛围', sub: 'LIGHTING', icon: 'light' },
  { id: 'S6', name: '烘焙与导出', sub: 'BAKE / EXPORT', icon: 'export' }
];

export const EXAMPLES = [
  '夜间营地 · 火盆与货箱 · 角色站在篝火旁',
  '室内工坊 · 工作台与置物架 · 顶光柔和',
  '黄昏山谷 · 树与断墙 · 广角远景',
  '室内仓库 · 密集货箱 · 俯视全景',
  '夜景废墟 · 稀疏岩石 · 低角度剪影'
];

export const TYPE_LABEL = { indoor: '室内', outdoor: '户外', night: '夜景' };
export const DENSITY_LABEL = { sparse: '稀疏', standard: '标准', dense: '密集' };
export const LIGHT_LABEL = {
  daylight: '日光', dusk: '黄昏', moonlight: '月光', studio: '棚灯', neon: '霓虹'
};
export const SHOT_LABEL = { eye: '平视', high: '俯视', low: '低角度', wide: '广角', close: '特写' };
export const OUTPUT_LABEL = {
  bundle: '场景包 + 预览图', plan: '仅布局平面', light: '仅布光表'
};
export const FX_LABEL = { fire: '火焰', smoke: '烟雾', impact: '能量冲击', rain: '雨水' };

/* QA-S01…S08：场景线验收项，数值来自布局与镜头实测 */
export const QA_ITEMS = [
  { id: 'QA-S01', label: '尺度参照', threshold: '1.70 m 或注明无角色', hint: '角色脚点与场景单位一致（1 单位 = 1 m）' },
  { id: 'QA-S02', label: '布局占用', threshold: '4%–30%（室内 5% 起）', hint: '道具占地面积占场地比例' },
  { id: 'QA-S03', label: '通行避让', threshold: '≥ 120 cm', hint: '角色锚点到最近道具外沿的距离' },
  { id: 'QA-S04', label: '模块复用', threshold: '≥ 3 类模块', hint: '模块化资产按类型复用而不是逐个建模' },
  { id: 'QA-S05', label: '布光一致', threshold: '主光 + 补光 + 2600–7200 K', hint: '布光表与预览使用同一套装配' },
  { id: 'QA-S06', label: '雾与可见度', threshold: '雾 ≤ 75%', hint: '氛围强度不能吃掉主体轮廓' },
  { id: 'QA-S07', label: '镜头覆盖', threshold: '3 个镜头角色入画', hint: '平视 / 俯视 / 特写的主角覆盖检查' },
  { id: 'QA-S08', label: '导出清单', threshold: 'GLB + manifest + 平面图', hint: '逻辑产物与 manifest 一致' }
];

export const ANCHOR_LABEL = { character: '角色', item: '主道具', fx: '特效支点' };
