/* ------------------------------------------------------------------
   线条注册表 · 外壳只认识这里的元数据与参数 schema
   模块实现不进入外壳。
------------------------------------------------------------------ */

export const VERSION = '0.1.0';

export const PALETTES = {
  moss: {
    label: '苔绿陶土',
    primary: '#7d8a72', secondary: '#b55631', accent: '#c9a24a', skin: '#d8b79a'
  },
  slate: {
    label: '冷灰蓝',
    primary: '#5c7385', secondary: '#8a9aa6', accent: '#d7c9a6', skin: '#dcc0a8'
  },
  cream: {
    label: '暖奶油',
    primary: '#e8dcc0', secondary: '#c9a97e', accent: '#8a6b4f', skin: '#e5c3a4'
  },
  vivid: {
    label: '高饱和',
    primary: '#cf5030', secondary: '#2f6f7a', accent: '#e8b13a', skin: '#c98f6a'
  },
  custom: {
    label: '自定义',
    primary: '#8c9a7a', secondary: '#a9552f', accent: '#d3a548', skin: '#d8b79a'
  }
};

export const SKIN_TONES = [
  { value: '#e8cbb4', label: '浅瓷' },
  { value: '#d8b79a', label: '暖陶' },
  { value: '#b9825c', label: '蜜棕' },
  { value: '#8d5f42', label: '深褐' },
  { value: '#e9d6c8', label: '冷白' }
];

const S = (id, name, sub) => ({ id, name, sub });

export const LINES = [
  {
    id: 'item',
    no: '01',
    name: '物品 / 道具',
    en: 'ITEM',
    status: 'available',
    version: '0.1.0',
    blurb: '一句话拼装可拖拽查看的物品 · 6 步流水线',
    dependencies: [],
    supportedParams: ['G01', 'G02'],
    steps: [
      S('S1', '需求解析', '关键词 → 类别与配色'),
      S('S2', '体块拼装', '程序化几何体组合'),
      S('S3', '网格整理', '倒角与轴心校正'),
      S('S4', '材质着色', '色盘与表面质感'),
      S('S5', '预览校验', '六步动画与拖拽'),
      S('S6', '导出清单', 'GLB 逻辑产物')
    ],
    moduleUrl: 'lines/item/module.html',
    note: '存量线以 iframe + bridge 并入，生成逻辑沿用原型的程序化拼装；v1 只映射风格与色盘两个全局参数。'
  },
  {
    id: 'character',
    no: '02',
    name: '单人角色',
    en: 'CHARACTER',
    status: 'available',
    version: '0.1.0',
    blurb: '从一句描述到可导出的游戏角色 · 7 步流水线',
    dependencies: [],
    supportedParams: 'all',
    steps: [
      S('S1', '需求解析', 'BRIEF → SPEC'),
      S('S2', '概念设定图', 'CONCEPT SHEET'),
      S('S3', '白模体块', 'BLOCKOUT'),
      S('S4', '拓扑与 UV', 'RETOPO / UV'),
      S('S5', '骨骼绑定', 'RIG / SKIN'),
      S('S6', '材质与贴图', 'PBR TEXTURE'),
      S('S7', '动画校验与导出', 'ANIM / QA / EXPORT')
    ],
    moduleUrl: 'lines/character/module.html',
    note: '首发线：产出网格、UV、骨骼、蒙皮、贴图、待机动画与导出清单。'
  },
  {
    id: 'animation',
    no: '03',
    name: '角色动画',
    en: 'ANIMATION',
    status: 'available',
    version: '0.1.0',
    blurb: '承接角色骨架 · 待机 / 行走 / 奔跑 / 攻击',
    dependencies: ['character'],
    supportedParams: ['G06', 'G07', 'G08', 'A01', 'A02', 'A03', 'A04', 'A05', 'A06'],
    steps: [
      S('S1', '动作需求解析', 'CLIP SPEC'),
      S('S2', '参考匹配', 'MOTION MATCH'),
      S('S3', '重定向', 'RETARGET'),
      S('S4', '脚部锁定与穿模修正', 'FOOT LOCK'),
      S('S5', '循环与节奏校验', 'LOOP CHECK'),
      S('S6', '导出', 'GLB + CLIP LIST')
    ],
    moduleUrl: 'lines/animation/module.html',
    note: '承接单人角色线冻结的骨骼命名、绑定姿态与尺度契约；无角色产物时只提示、不空跑。'
  },
  {
    id: 'fx',
    no: '04',
    name: '特效 / 粒子',
    en: 'FX',
    status: 'available',
    version: '0.1.0',
    blurb: '火焰 / 烟雾 / 能量冲击 / 雨水 · 序列帧图集与参数清单',
    dependencies: ['character', 'item'],
    supportedParams: ['G06', 'G07', 'F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08'],
    steps: [
      S('S1', '特效需求解析', 'FX SPEC'),
      S('S2', '发射与运动规划', 'EMITTER PLAN'),
      S('S3', '序列帧合成', 'FRAME BAKE'),
      S('S4', '图集与帧数据', 'ATLAS PACK'),
      S('S5', '参数清单', 'PARAM SHEET'),
      S('S6', 'QA 与导出', 'QA / EXPORT')
    ],
    moduleUrl: 'lines/fx/module.html',
    note: '承接角色线的体型/挂点与物品线的材质色彩；两者都缺时只提示、不空跑。默认产出序列帧图集，可切换为参数清单。'
  },
  {
    id: 'equipment',
    no: '05',
    name: '装备 / 换装',
    en: 'EQUIPMENT',
    status: 'available',
    version: '0.1.0',
    blurb: '头盔 / 胸甲 / 武器 · 挂上角色骨架跟着动作动',
    dependencies: ['item', 'character', 'animation'],
    supportedParams: ['G06', 'G07', 'G08', 'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09'],
    steps: [
      S('S1', '装备需求解析', 'SLOT SPEC'),
      S('S2', '装备造型与白模', 'BLOCKOUT'),
      S('S3', '角色体型适配', 'FIT'),
      S('S4', '挂点绑定', 'SOCKET'),
      S('S5', '材质与试穿', 'TEXTURE / TRY-ON'),
      S('S6', '穿模校验与导出', 'CLIP CHECK / EXPORT')
    ],
    moduleUrl: 'lines/equipment/module.html',
    note: '承接角色线骨架与体型、动画线片段做叠加校验；物品线可带入材质与来源。无角色骨架时只提示、不空跑。'
  },
  {
    id: 'scene',
    no: '06',
    name: '场景 / 环境',
    en: 'SCENE',
    status: 'available',
    version: '0.1.0',
    blurb: '灰盒布局、模块化资产与布光 · 6 步流水线',
    dependencies: ['item', 'character', 'animation', 'equipment', 'fx'],
    supportedParams: ['G02', 'G07', 'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09'],
    steps: [
      S('S1', '场景简述解析', 'SCENE SPEC'),
      S('S2', '布局灰盒', 'GREYBOX'),
      S('S3', '模块化资产', 'KITBASH'),
      S('S4', '地形与植被散布', 'SCATTER'),
      S('S5', '灯光与氛围', 'LIGHTING'),
      S('S6', '烘焙与导出', 'BAKE / EXPORT')
    ],
    moduleUrl: 'lines/scene/module.html',
    note: '承接角色 1.7 m 尺度参照与装备挂点；无上游时只生成环境，并在产物与预览里明确标注「仅环境 · 无角色」。'
  },
  {
    id: 'keyart',
    no: '07',
    name: '宣传图 / PV',
    en: 'KEYART / PV',
    status: 'available',
    version: '0.1.0',
    blurb: '把前六条线的产物剪成片 · 6 步流水线',
    dependencies: ['item', 'character', 'animation', 'equipment', 'fx', 'scene'],
    supportedParams: ['G07', 'K01', 'K02', 'K03', 'K04', 'K05', 'K06', 'K07', 'K08', 'K09', 'K10'],
    steps: [
      S('S1', '素材清点与段落规划', 'MANIFEST IN'),
      S('S2', '分镜编排', 'STORYBOARD'),
      S('S3', '镜头与运镜', 'CAMERA BLOCKING'),
      S('S4', '关键帧渲染', 'KEYFRAME RENDER'),
      S('S5', '剪辑与字幕', 'EDIT / TITLE'),
      S('S6', '成片合成与导出', 'COMPOSITE / EXPORT')
    ],
    moduleUrl: 'lines/keyart/module.html',
    note: '最后一个环节：按模板把角色 / 动作 / 装备 / 特效 / 场景剪成连续成片，输出分镜脚本、关键帧、时间轴与可播放成片包；缺素材只标注、不替代。'
  }
];

const opt = (value, label, extra = {}) => ({ value, label, ...extra });

export const GLOBAL_PARAMS = [
  {
    id: 'G01', scope: 'global', group: 'style', label: '风格', type: 'segmented',
    options: [opt('realistic', '写实'), opt('semi', '半写实'), opt('stylized', '风格化'), opt('cartoon', '卡通'), opt('chibi', 'Q版')],
    default: 'stylized', infer: true, affects: ['S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
    note: '影响轮廓、着色与贴图笔触'
  },
  {
    id: 'G02', scope: 'global', group: 'style', label: '色盘', type: 'select',
    options: [opt('moss', '苔绿陶土'), opt('slate', '冷灰蓝'), opt('cream', '暖奶油'), opt('vivid', '高饱和'), opt('custom', '自定义')],
    default: 'moss', infer: true, affects: ['S2', 'S6', 'S7'],
    note: '自定义时可单独调整主色 / 辅色 / 点缀'
  },
  {
    id: 'G03', scope: 'global', group: 'precision', label: '精度档', type: 'segmented',
    options: [opt('draft', '草稿'), opt('standard', '标准'), opt('high', '高')],
    default: 'standard', affects: ['S3', 'S4', 'S5', 'S6', 'S7'],
    note: '映射为面数与贴图预算'
  },
  {
    id: 'G04', scope: 'global', group: 'precision', label: '贴图尺寸', type: 'segmented',
    options: [opt('1024', '1K'), opt('2048', '2K'), opt('4096', '4K')],
    default: '2048', affects: ['S6', 'S7'],
    note: '移动平台会自动降为 2K'
  },
  {
    id: 'G05', scope: 'global', group: 'precision', label: '目标平台', type: 'select',
    options: [opt('pc', 'PC'), opt('console', '主机'), opt('mobile', '移动')],
    default: 'pc', affects: ['S4', 'S7'],
    note: '影响预算上限、LOD 与导出'
  },
  {
    id: 'G06', scope: 'global', group: 'output', label: '视口背景', type: 'segmented',
    options: [opt('paper', '纸色'), opt('dark', '深灰'), opt('transparent', '透明')],
    default: 'paper', affects: [],
    note: '仅影响预览，不进入产物'
  },
  {
    id: 'G07', scope: 'global', group: 'output', label: '种子', type: 'number',
    min: 0, max: 4294967295, step: 1, default: 0, auto: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
    note: '自动模式下由提示词与参数派生，相同输入结果一致'
  },
  {
    id: 'G08', scope: 'global', group: 'output', label: '导出格式', type: 'select',
    options: [opt('glb', 'GLB'), opt('fbx', 'FBX'), opt('usdz', 'USDZ')],
    default: 'glb', affects: ['S7'],
    note: '演示模式只导出 manifest 与角色卡'
  },
  {
    id: 'G09', scope: 'global', group: 'output', label: '布光', type: 'select',
    options: [opt('three', '三点'), opt('studio', '棚拍'), opt('rim', '轮廓')],
    default: 'three', affects: ['S7'],
    note: '角色卡与预览共用'
  },
  {
    id: 'G10', scope: 'global', group: 'output', label: 'LOD', type: 'toggle',
    default: false, affects: ['S4', 'S7'],
    note: '开启时生成 LOD0 / LOD1'
  }
];

export const CHARACTER_PARAMS = [
  {
    id: 'C01', scope: 'line', group: 'base', label: '角色原型', type: 'select',
    options: [opt('knight', '骑士'), opt('warrior', '战士'), opt('mage', '法师'), opt('ranger', '游侠'), opt('rogue', '盗贼'), opt('civilian', '平民'), opt('construct', '构装体'), opt('beastfolk', '兽人'), opt('custom', '自定义')],
    default: 'ranger', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
    note: '影响轮廓、服装与配件'
  },
  {
    id: 'C02', scope: 'line', group: 'base', label: '体型', type: 'segmented',
    options: [opt('male', '成男'), opt('female', '成女'), opt('boy', '少年'), opt('girl', '少女'), opt('chibi', 'Q版')],
    default: 'female', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
    note: 'Q版会锁定头身比为 3'
  },
  {
    id: 'C03', scope: 'line', group: 'base', label: '头身比', type: 'range',
    min: 3, max: 8, step: 0.5, unit: '头', default: 7, infer: true,
    affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
    note: 'Q版体型下由系统锁定'
  },
  {
    id: 'C04', scope: 'line', group: 'base', label: '比例风格', type: 'segmented',
    options: [opt('standard', '标准'), opt('heroic', '英雄'), opt('slender', '修长')],
    default: 'standard', affects: ['S2', 'S3', 'S4', 'S5', 'S6', 'S7'],
    note: '影响肩宽与腿长'
  },
  {
    id: 'C05', scope: 'line', group: 'base', label: '绑定姿态', type: 'segmented',
    options: [opt('a', 'A-pose'), opt('t', 'T-pose'), opt('natural', '自然站姿')],
    default: 'a', affects: ['S3', 'S4', 'S5', 'S7'],
    note: '自然站姿只影响预览与待机，不改绑定契约'
  },
  {
    id: 'C06', scope: 'line', group: 'look', label: '服装复杂度', type: 'segmented',
    options: [opt('simple', '基础'), opt('medium', '中等'), opt('complex', '复杂')],
    default: 'medium', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S6', 'S7'],
    note: '影响附加体块与材质槽数量'
  },
  {
    id: 'C07', scope: 'line', group: 'look', label: '发型', type: 'select',
    options: [opt('short', '短发'), opt('long', '长发'), opt('tied', '束发'), opt('bald', '光头'), opt('helmet', '头盔')],
    default: 'tied', infer: true, affects: ['S2', 'S3', 'S4', 'S6'],
    note: '长发会增加 2 根附加发束骨'
  },
  {
    id: 'C08', scope: 'line', group: 'look', label: '肤色', type: 'color',
    options: SKIN_TONES.map((s) => opt(s.value, s.label, { swatch: s.value })),
    default: '#d8b79a', affects: ['S2', 'S6'],
    note: '自定义色盘可覆盖'
  },
  {
    id: 'C09', scope: 'line', group: 'look', label: '服装主色', type: 'color',
    options: Object.entries(PALETTES).filter(([k]) => k !== 'custom').map(([, p]) => opt(p.primary, p.label, { swatch: p.primary })),
    default: '#7d8a72', infer: true, affects: ['S2', 'S6'],
    note: '跟随全局色盘，可单独覆盖'
  },
  {
    id: 'C10', scope: 'line', group: 'look', label: '服装辅色', type: 'color',
    options: Object.entries(PALETTES).filter(([k]) => k !== 'custom').map(([, p]) => opt(p.secondary, p.label, { swatch: p.secondary })),
    default: '#b55631', infer: true, affects: ['S2', 'S6'],
    note: '用于披风、镶边与点缀'
  },
  {
    id: 'C11', scope: 'line', group: 'look', label: '配件', type: 'segmented',
    options: [opt('none', '无'), opt('light', '轻'), opt('medium', '中'), opt('heavy', '重')],
    default: 'light', infer: true, affects: ['S2', 'S3', 'S4', 'S6'],
    note: '重配件会增加体块与面数'
  },
  {
    id: 'C12', scope: 'line', group: 'rig', label: '表情', type: 'select',
    options: [opt('none', '无'), opt('basic12', '12 基础'), opt('arkit52', '52 ARKit', { disabled: true, reason: '规划中，B2 前不开放' })],
    default: 'basic12', affects: ['S1', 'S5', 'S7'],
    note: '演示以头部微动作代替表情形变'
  },
  {
    id: 'C13', scope: 'line', group: 'rig', label: '骨架', type: 'select',
    options: [opt('humanoid24', 'Humanoid-24'), opt('humanoid32', 'Humanoid-32')],
    default: 'humanoid24', affects: ['S1', 'S5', 'S7'],
    note: '32 在双手各加 4 根手指骨'
  },
  {
    id: 'C14', scope: 'line', group: 'rig', label: '动画', type: 'select',
    options: [opt('none', '无'), opt('idle', '待机')],
    default: 'idle', infer: true, affects: ['S1', 'S7'],
    note: '行走与战斗在动画线'
  },
  {
    id: 'C15', scope: 'line', group: 'texture', label: '贴图风格', type: 'segmented',
    options: [opt('cartoon', '卡通色块'), opt('handpainted', '手绘'), opt('pbr', '写实 PBR')],
    default: 'cartoon', affects: ['S2', 'S6'],
    note: '与全局风格联动'
  },
  {
    id: 'C16', scope: 'line', group: 'texture', label: '面数预算', type: 'range',
    min: 3000, max: 40000, step: 1000, unit: 'tri', default: 15000, infer: true,
    affects: ['S3', 'S4', 'S5', 'S6', 'S7'],
    note: '精度档与平台会自动钳制'
  },
  {
    id: 'C17', scope: 'line', group: 'texture', label: '面类型', type: 'segmented',
    options: [opt('quads', '四边面优先'), opt('tri', '三角面')],
    default: 'quads', affects: ['S4', 'S7'],
    note: 'GLB 导出时三角化，报告保留四边面统计'
  },
  {
    id: 'C18', scope: 'line', group: 'advanced', label: '单位', type: 'select',
    options: [opt('cm', '厘米'), opt('m', '米')],
    default: 'cm', advanced: true, affects: ['S3', 'S4', 'S5', 'S7'],
    note: '契约：1 单位 = 1 m，报告用 cm'
  },
  {
    id: 'C19', scope: 'line', group: 'advanced', label: '朝向', type: 'segmented',
    options: [opt('+z', '+Z'), opt('+y', '+Y')],
    default: '+z', advanced: true, affects: ['S3', 'S4', 'S5', 'S7'],
    note: 'Y-up，+Z 朝前'
  },
  {
    id: 'C20', scope: 'line', group: 'advanced', label: '原点', type: 'segmented',
    options: [opt('foot', '脚底'), opt('pelvis', '骨盆')],
    default: 'foot', advanced: true, affects: ['S3', 'S4', 'S5', 'S7'],
    note: '脚底原点便于场景摆放'
  }
];

export const ANIMATION_PARAMS = [
  {
    id: 'A01', scope: 'line', group: 'clip', label: '动作组', type: 'select',
    options: [opt('all', '基础四式'), opt('locomotion', '移动组'), opt('combat', '战斗组')],
    default: 'all', affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '基础四式：待机 / 行走 / 奔跑 / 攻击'
  },
  {
    id: 'A02', scope: 'line', group: 'clip', label: '节奏倍率', type: 'range',
    min: 0.7, max: 1.4, step: 0.05, unit: '×', default: 1,
    affects: ['S2', 'S3', 'S4', 'S5', 'S6'],
    note: '放大步频与攻击速度，不改骨架'
  },
  {
    id: 'A03', scope: 'line', group: 'clip', label: '采样帧率', type: 'segmented',
    options: [opt('24', '24 fps'), opt('30', '30 fps'), opt('60', '60 fps')],
    default: '30', affects: ['S3', 'S4', 'S5', 'S6'],
    note: '关键帧采样密度，60 fps 更顺滑'
  },
  {
    id: 'A04', scope: 'line', group: 'motion', label: '攻击类型', type: 'select',
    options: [opt('slash', '横斩'), opt('thrust', '突刺'), opt('uppercut', '上挑')],
    default: 'slash', affects: ['S2', 'S3', 'S4', 'S5', 'S6'],
    note: '只影响攻击片段的上肢轨迹与节奏'
  },
  {
    id: 'A05', scope: 'line', group: 'motion', label: '脚部锁定', type: 'segmented',
    options: [opt('standard', '标准'), opt('strict', '严格')],
    default: 'standard', affects: ['S4', 'S5', 'S6'],
    note: '严格模式收紧滑步与穿模阈值'
  },
  {
    id: 'A06', scope: 'line', group: 'motion', label: '上身叠加', type: 'segmented',
    options: [opt('breath', '呼吸'), opt('off', '关闭')],
    default: 'breath', affects: ['S3', 'S4', 'S5', 'S6'],
    note: '叠加脊柱与头部的呼吸层，不影响下肢'
  }
];

export const FX_PARAMS = [
  {
    id: 'F01', scope: 'line', group: 'fx', label: '特效类型', type: 'select',
    options: [opt('fire', '火焰'), opt('smoke', '烟雾'), opt('impact', '能量冲击'), opt('rain', '雨水')],
    default: 'fire', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '决定发射形状、颜色渐变与混合模式的默认值'
  },
  {
    id: 'F02', scope: 'line', group: 'fx', label: '输出档', type: 'segmented',
    options: [opt('atlas', '序列帧图集'), opt('spec', '参数清单')],
    default: 'atlas', affects: [],
    note: '两档产物都会生成，这里只决定默认展示与首选下载'
  },
  {
    id: 'F03', scope: 'line', group: 'emit', label: '粒子数量', type: 'range',
    min: 40, max: 320, step: 10, unit: '个', default: 140,
    affects: ['S2', 'S3', 'S4', 'S5', 'S6'],
    note: '单次循环内的同时存活上限，映射到引擎的 Max Particles'
  },
  {
    id: 'F04', scope: 'line', group: 'emit', label: '生命期', type: 'range',
    min: 0.4, max: 2.4, step: 0.1, unit: 's', default: 1.1,
    affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '单个粒子的存活时长，同时决定循环周期与帧率换算'
  },
  {
    id: 'F05', scope: 'line', group: 'emit', label: '发射形状', type: 'select',
    options: [opt('auto', '跟随类型'), opt('cone', '锥形'), opt('sphere', '球形'), opt('radial', '径向'), opt('plane', '平面')],
    default: 'auto', affects: ['S2', 'S3', 'S4', 'S5', 'S6'],
    note: '跟随类型时火焰用锥形、烟雾用球形、冲击用径向、雨水用平面'
  },
  {
    id: 'F06', scope: 'line', group: 'pack', label: '序列帧数', type: 'segmented',
    options: [opt('12', '12 帧'), opt('16', '16 帧'), opt('24', '24 帧')],
    default: '16', affects: ['S1', 'S3', 'S4', 'S5', 'S6'],
    note: '帧数越多节奏越顺，图集单元格越小'
  },
  {
    id: 'F07', scope: 'line', group: 'pack', label: '图集规格', type: 'segmented',
    options: [opt('1024', '1K'), opt('2048', '2K'), opt('4096', '4K')],
    default: '2048', affects: ['S1', 'S4', 'S5', 'S6'],
    note: '按帧数自动排布行列，移动平台自动降为 2K'
  },
  {
    id: 'F08', scope: 'line', group: 'pack', label: '循环', type: 'toggle',
    default: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '开启时首尾帧可无缝衔接，适合常驻特效'
  }
];

export const EQUIPMENT_PARAMS = [
  {
    id: 'E01', scope: 'line', group: 'equip', label: '装备覆盖', type: 'segmented',
    options: [opt('all', '全套'), opt('head', '仅头部'), opt('torso', '仅躯干'), opt('weapon', '仅武器')],
    default: 'all', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '头部挂 helmet 槽、躯干挂 chest 槽、武器挂 hand_r 槽'
  },
  {
    id: 'E02', scope: 'line', group: 'equip', label: '装备风格', type: 'select',
    options: [opt('plate', '板甲'), opt('leather', '皮甲'), opt('robe', '法袍'), opt('tech', '轻量战术')],
    default: 'plate', infer: true, affects: ['S1', 'S2', 'S5', 'S6'],
    note: '决定体块厚度、边缘轮廓与装饰密度'
  },
  {
    id: 'E03', scope: 'line', group: 'equip', label: '主材质', type: 'select',
    options: [opt('steel', '钢'), opt('bronze', '青铜'), opt('leather', '皮革'), opt('cloth', '织布'), opt('composite', '复合')],
    default: 'steel', infer: true, affects: ['S2', 'S5', 'S6'],
    note: '映射到材质槽 metal / leather / cloth，并影响粗糙度'
  },
  {
    id: 'E04', scope: 'line', group: 'fit', label: '体型松紧', type: 'range',
    min: 0.94, max: 1.12, step: 0.01, unit: '×', default: 1,
    affects: ['S2', 'S3', 'S4', 'S5', 'S6'],
    note: '小于 1 收紧内衬间隙，大于 1 放宽；松紧会直接影响穿模校验'
  },
  {
    id: 'E05', scope: 'line', group: 'fit', label: '挂点策略', type: 'segmented',
    options: [opt('socket', '骨架挂点'), opt('fit', '体型自适应')],
    default: 'socket', affects: ['S3', 'S4', 'S6'],
    note: '骨架挂点严格按 C-08 命名绑定；自适应会按体型微调偏移'
  },
  {
    id: 'E06', scope: 'line', group: 'fit', label: '武器类型', type: 'select',
    options: [opt('sword', '单手剑'), opt('axe', '战斧'), opt('spear', '长枪'), opt('staff', '法杖')],
    default: 'sword', infer: true, affects: ['S1', 'S2', 'S4', 'S6'],
    note: '只影响 hand_r 槽的武器体块与握持长度'
  },
  {
    id: 'E07', scope: 'line', group: 'play', label: '叠加动作', type: 'select',
    options: [opt('auto', '跟随动画线'), opt('idle', '待机'), opt('walk', '行走'), opt('run', '奔跑'), opt('attack', '攻击')],
    default: 'auto', affects: ['S6'],
    note: '跟随动画线时用其片段做穿模校验；无动画产物则退回待机'
  },
  {
    id: 'E08', scope: 'line', group: 'out', label: '穿模阈值', type: 'range',
    min: 0.5, max: 3, step: 0.1, unit: 'cm', default: 1.2,
    affects: ['S6'],
    note: '低于阈值的间隙记为建议修正项，穿透即阻断导出'
  },
  {
    id: 'E09', scope: 'line', group: 'out', label: '导出档', type: 'segmented',
    options: [opt('bundle', '装备包 + 试穿图'), opt('model', '仅模型清单'), opt('sheet', '仅挂点契约')],
    default: 'bundle', affects: [],
    note: '各档产物都会生成，这里只决定默认展示与首选下载'
  }
];

export const SCENE_PARAMS = [
  {
    id: 'S01', scope: 'line', group: 'scene', label: '场景类型', type: 'segmented',
    options: [opt('indoor', '室内'), opt('outdoor', '户外'), opt('night', '夜景')],
    default: 'outdoor', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '夜景沿用户外布局，改用夜间布光、灯位与雾'
  },
  {
    id: 'S02', scope: 'line', group: 'layout', label: '场地尺度', type: 'range',
    min: 8, max: 48, step: 1, unit: 'm', default: 16, infer: true,
    affects: ['S2', 'S3', 'S4', 'S5', 'S6'],
    note: '室内按单间边长、户外按场地直径；中心 4 m 内地形压平用于站位'
  },
  {
    id: 'S03', scope: 'line', group: 'layout', label: '层高 / 起伏', type: 'range',
    min: 2.2, max: 8, step: 0.1, unit: 'm', default: 3.2,
    affects: ['S2', 'S4', 'S6'],
    note: '室内映射为层高，户外 / 夜景映射为地形起伏幅度'
  },
  {
    id: 'S04', scope: 'line', group: 'layout', label: '道具密度', type: 'segmented',
    options: [opt('sparse', '稀疏'), opt('standard', '标准'), opt('dense', '密集')],
    default: 'standard', infer: true, affects: ['S3', 'S4', 'S6'],
    note: '决定模块化道具实例数；角色锚点始终保留 1.45 m 通行空间'
  },
  {
    id: 'S05', scope: 'line', group: 'light', label: '光照预设', type: 'select',
    options: [opt('daylight', '日光'), opt('dusk', '黄昏'), opt('moonlight', '月光'), opt('studio', '棚灯'), opt('neon', '霓虹')],
    default: 'daylight', infer: true, affects: ['S5', 'S6'],
    note: '主光方向、补光、环境光与轮廓光一起切换；夜景会自动转为月光'
  },
  {
    id: 'S06', scope: 'line', group: 'light', label: '色温', type: 'range',
    min: 2600, max: 7200, step: 100, unit: 'K', default: 5200,
    affects: ['S5', 'S6'],
    note: '叠加在主光色上，同时写进布光表与下游宣传图'
  },
  {
    id: 'S07', scope: 'line', group: 'light', label: '雾 / 氛围', type: 'range',
    min: 0, max: 1, step: 0.05, default: 0.25,
    affects: ['S5', 'S6'],
    note: '按深度混入雾色；超过 75% 会阻断导出，避免吃掉主体轮廓'
  },
  {
    id: 'S08', scope: 'line', group: 'shot', label: '镜头角度', type: 'select',
    options: [opt('eye', '平视'), opt('high', '俯视'), opt('low', '低角度'), opt('wide', '广角'), opt('close', '特写')],
    default: 'eye', infer: true, affects: ['S6'],
    note: '预设相机距离 / 俯仰 / 视场，拖拽可在此基础上微调'
  },
  {
    id: 'S09', scope: 'line', group: 'shot', label: '导出档', type: 'segmented',
    options: [opt('bundle', '场景包 + 预览图'), opt('plan', '仅布局平面'), opt('light', '仅布光表')],
    default: 'bundle', affects: [],
    note: '各档产物都会生成，这里只决定默认展示与首选下载'
  }
];

export const KEYART_PARAMS = [
  {
    id: 'K01', scope: 'line', group: 'template', label: '成片模板', type: 'segmented',
    options: [opt('showcase', '角色展示'), opt('combat', '战斗片段'), opt('teaser', '氛围先导')],
    default: 'showcase', infer: true, affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '角色展示要角色；战斗片段要角色 + 动作；氛围先导要场景'
  },
  {
    id: 'K02', scope: 'line', group: 'cut', label: '成片时长', type: 'range',
    min: 8, max: 40, step: 1, unit: 's', default: 18,
    affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '不足时会先减镜头；仍不够会按时长下限回调并给出提示'
  },
  {
    id: 'K03', scope: 'line', group: 'cut', label: '剪辑节奏', type: 'segmented',
    options: [opt('slow', '舒缓'), opt('standard', '标准'), opt('fast', '快切')],
    default: 'standard', infer: true, affects: ['S2', 'S3', 'S5', 'S6'],
    note: '决定单镜最短时长、转场方式与运镜漂移'
  },
  {
    id: 'K04', scope: 'line', group: 'frame', label: '画幅', type: 'segmented',
    options: [opt('16:9', '16:9 横版'), opt('9:16', '9:16 竖版'), opt('1:1', '1:1 方形')],
    default: '16:9', affects: ['S3', 'S4', 'S5', 'S6'],
    note: '预览与关键帧都按同一画幅渲染，安全区随画幅收紧'
  },
  {
    id: 'K05', scope: 'line', group: 'titles', label: '字幕条', type: 'segmented',
    options: [opt('off', '关闭'), opt('title', '片名条'), opt('lower', '下三分之一'), opt('both', '全部')],
    default: 'lower', affects: ['S5', 'S6'],
    note: '片名条只叠在标题与收束镜，下三分之一逐镜出现'
  },
  {
    id: 'K06', scope: 'line', group: 'titles', label: '片头', type: 'toggle',
    default: true, affects: ['S1', 'S5', 'S6'],
    note: '片头标题卡用首镜的一帧压暗做底'
  },
  {
    id: 'K07', scope: 'line', group: 'titles', label: '片尾', type: 'toggle',
    default: true, affects: ['S1', 'S5', 'S6'],
    note: '片尾卡标注演示代理，避免被当成最终画质'
  },
  {
    id: 'K08', scope: 'line', group: 'frame', label: '调色', type: 'segmented',
    options: [opt('neutral', '中性'), opt('warm', '暖调'), opt('cool', '冷调'), opt('noir', '黑白')],
    default: 'warm', affects: ['S4', 'S5', 'S6'],
    note: '调色同时作用于预览、关键帧与海报'
  },
  {
    id: 'K09', scope: 'line', group: 'cut', label: '关键帧密度', type: 'segmented',
    options: [opt('2', '2 帧/镜'), opt('3', '3 帧/镜'), opt('4', '4 帧/镜')],
    default: '3', affects: ['S2', 'S4', 'S6'],
    note: '关键帧越多分镜表越细，成片回放包也越大'
  },
  {
    id: 'K10', scope: 'line', group: 'cut', label: '默认套装', type: 'select',
    options: [opt('auto', '自动（沿用场景 / 第一套）')],
    default: 'auto', dynamic: 'outfits', affects: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: '套装来自装备线产物；每个段落还能在预览下方单独指定'
  }
];

export const GROUP_META = {
  style: { title: '风格与色盘', scope: 'global' },
  precision: { title: '精度与平台', scope: 'global' },
  output: { title: '输出与预览', scope: 'global' },
  base: { title: '角色基础', scope: 'line' },
  look: { title: '造型与配色', scope: 'line' },
  rig: { title: '绑定与动画', scope: 'line' },
  texture: { title: '贴图与预算', scope: 'line' },
  advanced: { title: '高级 · 契约项', scope: 'line' },
  clip: { title: '动作与节奏', scope: 'line' },
  motion: { title: '修正与叠加', scope: 'line' },
  fx: { title: '特效与输出', scope: 'line' },
  emit: { title: '发射与生命期', scope: 'line' },
  pack: { title: '图集与循环', scope: 'line' },
  equip: { title: '装备与槽位', scope: 'line' },
  fit: { title: '适配与挂点', scope: 'line' },
  play: { title: '动作叠加与校验', scope: 'line' },
  out: { title: '导出与产物', scope: 'line' },
  scene: { title: '场景与类型', scope: 'line' },
  layout: { title: '布局与尺度', scope: 'line' },
  light: { title: '布光与氛围', scope: 'line' },
  shot: { title: '镜头与导出', scope: 'line' },
  template: { title: '成片模板', scope: 'line' },
  cut: { title: '时长与节奏', scope: 'line' },
  frame: { title: '画幅与调色', scope: 'line' },
  titles: { title: '字幕与片头片尾', scope: 'line' }
};

export const GLOBAL_GROUP_ORDER = ['style', 'precision', 'output'];
export const CHARACTER_GROUP_ORDER = ['base', 'look', 'rig', 'texture', 'advanced'];
export const ANIMATION_GROUP_ORDER = ['clip', 'motion'];
export const FX_GROUP_ORDER = ['fx', 'emit', 'pack'];
export const EQUIPMENT_GROUP_ORDER = ['equip', 'fit', 'play', 'out'];
export const SCENE_GROUP_ORDER = ['scene', 'layout', 'light', 'shot'];
export const KEYART_GROUP_ORDER = ['template', 'cut', 'frame', 'titles'];

export const PRESETS = {
  'stylized-ranger': {
    name: '风格化游侠',
    meta: '风格化 / 成女 / 7 头身',
    params: {
      G01: 'stylized', G02: 'moss', G03: 'standard', G04: '2048',
      C01: 'ranger', C02: 'female', C03: 7, C04: 'standard', C05: 'a',
      C06: 'medium', C07: 'tied', C11: 'light', C15: 'cartoon',
      C16: 15000, C14: 'idle'
    }
  },
  'realistic-mercenary': {
    name: '写实雇佣兵',
    meta: '半写实 / 成男 / 复杂服装',
    params: {
      G01: 'semi', G02: 'slate', G03: 'high', G04: '4096',
      C01: 'warrior', C02: 'male', C03: 7.5, C04: 'heroic', C05: 'a',
      C06: 'complex', C07: 'short', C11: 'heavy', C15: 'pbr',
      C16: 30000, C14: 'idle'
    }
  },
  'chibi-companion': {
    name: 'Q版伙伴',
    meta: 'Q版 / 3 头身 / 卡通色块',
    params: {
      G01: 'chibi', G02: 'cream', G03: 'draft', G04: '1024',
      C01: 'mage', C02: 'chibi', C03: 3, C04: 'standard', C05: 'a',
      C06: 'simple', C07: 'short', C11: 'light', C15: 'cartoon',
      C16: 8000, C14: 'idle'
    }
  },
  'cyber-ninja': {
    name: '赛博忍者',
    meta: '卡通 / 高饱和 / 复杂服装',
    params: {
      G01: 'cartoon', G02: 'vivid', G03: 'standard', G04: '2048',
      C01: 'rogue', C02: 'female', C03: 7, C04: 'slender', C05: 'a',
      C06: 'complex', C07: 'tied', C11: 'medium', C15: 'cartoon',
      C16: 15000, C14: 'idle'
    }
  }
};

export function getLine(id) {
  return LINES.find((l) => l.id === id) || null;
}

export function lineParams(line) {
  if (!line) return [];
  if (line.supportedParams === 'all') return CHARACTER_PARAMS.slice();
  if (line.id === 'animation') return ANIMATION_PARAMS.slice();
  if (line.id === 'fx') return FX_PARAMS.slice();
  if (line.id === 'equipment') return EQUIPMENT_PARAMS.slice();
  if (line.id === 'scene') return SCENE_PARAMS.slice();
  if (line.id === 'keyart') return KEYART_PARAMS.slice();
  return CHARACTER_PARAMS.filter((p) => line.supportedParams.includes(p.id));
}

export function paramsForLine(line) {
  if (!line) return [];
  // 全部全局参数都渲染，本线不支持的由面板置灰并给出原因
  return [...GLOBAL_PARAMS, ...lineParams(line)];
}
