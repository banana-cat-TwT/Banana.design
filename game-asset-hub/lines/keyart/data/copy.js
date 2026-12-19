/* ------------------------------------------------------------------
   宣传图 / PV 线 · 文案、步骤、示例
------------------------------------------------------------------ */

export const STEPS = [
  { id: 'S1', name: '素材清点与段落规划', en: 'MANIFEST IN', sub: '清点上游 · 规划段落', icon: 'manifest' },
  { id: 'S2', name: '分镜编排', en: 'STORYBOARD', sub: '镜头 · 切点 · 字幕', icon: 'board' },
  { id: 'S3', name: '镜头与运镜', en: 'CAMERA BLOCKING', sub: '机位 · 运镜 · 入画', icon: 'camera' },
  { id: 'S4', name: '关键帧渲染', en: 'KEYFRAME RENDER', sub: '逐镜出帧 · 海报', icon: 'frame' },
  { id: 'S5', name: '剪辑与字幕', en: 'EDIT / TITLE', sub: '转场 · 字幕 · 片头尾', icon: 'edit' },
  { id: 'S6', name: '成片合成与导出', en: 'COMPOSITE / EXPORT', sub: '成片包 · 时间轴 · QA', icon: 'export' }
];

export const STEP_DURATION = { S1: 860, S2: 1180, S3: 960, S4: 1620, S5: 1140, S6: 1240 };

export const EXAMPLES = [
  '角色展示 · 装备细节 · 招式定格',
  '战斗片段 · 交锋特写 · 快切',
  '氛围先导 · 夜景环境 · 缓推',
  '竖版 15 秒 · 角色剪影 · 冷调'
];

export const STEP_HINT = '6 步 · 约 7 秒 · 本地模拟 · 素材不足会明确标注';

export const VIDEO_FPS = 12;

export const FILM_FPS_LABEL = '12 fps';
