/* ------------------------------------------------------------------
   角色线文案与常量 · 集中管理，便于后续翻译
------------------------------------------------------------------ */

export const EXAMPLES = [
  '穿皮甲的少女弓箭手',
  '银发女骑士，板甲，红色披风，半写实',
  'Q版小法师，紫色帽子，卡通',
  '赛博忍者，紧身衣，霓虹点缀',
  '肌肉发达的兽人战士，重甲，写实',
  '人形机器人，白色亮面，战士'
];

export const STEPS = [
  { id: 'S1', name: '需求解析', sub: 'BRIEF → SPEC', tag: 'PARSE', icon: 'parse' },
  { id: 'S2', name: '概念设定图', sub: 'CONCEPT SHEET', tag: 'SKETCH', icon: 'sketch' },
  { id: 'S3', name: '白模体块', sub: 'BLOCKOUT', tag: 'MESH', icon: 'mesh' },
  { id: 'S4', name: '拓扑与 UV', sub: 'RETOPO / UV', tag: 'TOPO', icon: 'topo' },
  { id: 'S5', name: '骨骼绑定', sub: 'RIG / SKIN', tag: 'RIG', icon: 'rig' },
  { id: 'S6', name: '材质与贴图', sub: 'PBR TEXTURE', tag: 'TEX', icon: 'tex' },
  { id: 'S7', name: '动画校验与导出', sub: 'ANIM / QA / EXPORT', tag: 'EXPORT', icon: 'export' }
];

export const TAG_LABEL = {
  SYS: 'SYS', PARSE: 'PARSE', SKETCH: 'SKETCH', MESH: 'MESH', TOPO: 'TOPO', UV: 'UV',
  RIG: 'RIG', TEX: 'TEX', MAT: 'MAT', ANIM: 'ANIM', QA: 'QA', EXPORT: 'EXPORT',
  WARN: 'WARN', ERR: 'ERR', OK: 'OK'
};

export const ARCHETYPE_LABEL = {
  knight: '骑士', warrior: '战士', mage: '法师', ranger: '游侠', rogue: '盗贼',
  civilian: '平民', construct: '构装体', beastfolk: '兽人', custom: '自定义'
};

export const ARCHETYPE_EN = {
  knight: 'KNIGHT', warrior: 'WARRIOR', mage: 'MAGE', ranger: 'RANGER', rogue: 'ROGUE',
  civilian: 'CIVILIAN', construct: 'CONSTRUCT', beastfolk: 'BEASTFOLK', custom: 'CUSTOM'
};

export const BODY_LABEL = {
  male: '成男', female: '成女', boy: '少年', girl: '少女', chibi: 'Q版'
};

export const STYLE_LABEL = {
  realistic: '写实', 'semi-realistic': '半写实', stylized: '风格化', cartoon: '卡通', chibi: 'Q版'
};

export const COSTUME_LABEL = { simple: '基础', medium: '中等', complex: '复杂' };
export const HAIR_LABEL = { short: '短发', long: '长发', tied: '束发', bald: '光头', helmet: '头盔' };
export const ANIM_LABEL = { none: '静态', idle: '待机' };

export const QA_ITEMS = [
  { id: 'QA-01', label: '三角面预算', threshold: '≤ 预算' },
  { id: 'QA-02', label: '非流形边', threshold: '= 0' },
  { id: 'QA-03', label: '退化面', threshold: '= 0' },
  { id: 'QA-04', label: 'UV 重叠', threshold: '≤ 2%' },
  { id: 'QA-05', label: '贴图密度差异', threshold: '≤ 15%' },
  { id: 'QA-06', label: '未加权顶点', threshold: '= 0' },
  { id: 'QA-07', label: '每顶点影响数', threshold: '≤ 4' },
  { id: 'QA-08', label: '标准骨齐全', threshold: '24 / 24' },
  { id: 'QA-09', label: '必需贴图', threshold: 'albedo 必需' },
  { id: 'QA-10', label: '待机循环首尾差', threshold: '≤ 0.5%' },
  { id: 'QA-11', label: '导出体积', threshold: '≤ 20 MB' },
  { id: 'QA-12', label: '单位 / 朝向 / 原点', threshold: '符合 C-04' }
];

export const EMPTY_HINT = '先写一句角色描述，或点一个示例。';

export const STEP_LABELS = STEPS.reduce((acc, s) => { acc[s.id] = s.name; return acc; }, {});
