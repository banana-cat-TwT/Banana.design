/* ------------------------------------------------------------------
   装备线 · 步骤、示例、槽位与 QA 文案
------------------------------------------------------------------ */

export const STEPS = [
  { id: 'S1', name: '装备需求解析', sub: 'SLOT SPEC', icon: 'parse' },
  { id: 'S2', name: '装备造型与白模', sub: 'BLOCKOUT', icon: 'sketch' },
  { id: 'S3', name: '角色体型适配', sub: 'FIT', icon: 'rig' },
  { id: 'S4', name: '挂点绑定', sub: 'SOCKET', icon: 'mesh' },
  { id: 'S5', name: '材质与试穿', sub: 'TEXTURE / TRY-ON', icon: 'topo' },
  { id: 'S6', name: '穿模校验与导出', sub: 'CLIP CHECK / EXPORT', icon: 'export' }
];

export const EXAMPLES = [
  '轻装皮甲 · 单手剑 · 贴身轻快',
  '重板甲 · 战斧 · 沉稳厚重',
  '法袍罩身 · 法杖 · 全套试穿',
  '战术轻甲 · 长枪 · 跟随移动校验',
  '头盔与胸甲 · 跟随奔跑动作验证穿模'
];

export const SLOT_LABEL = { head: '头部', torso: '躯干', weapon: '手持武器' };
export const COVER_LABEL = { all: '全套', head: '仅头部', torso: '仅躯干', weapon: '仅武器' };
export const STYLE_LABEL = { plate: '板甲', leather: '皮甲', robe: '法袍', tech: '轻量战术' };
export const MATERIAL_LABEL = { steel: '钢', bronze: '青铜', leather: '皮革', cloth: '织布', composite: '复合' };
export const WEAPON_LABEL = { sword: '单手剑', axe: '战斧', spear: '长枪', staff: '法杖' };
export const CLIP_LABEL = { idle: '待机', walk: '行走', run: '奔跑', attack: '攻击' };
export const STRATEGY_LABEL = { socket: '骨架挂点', fit: '体型自适应' };
export const OUTPUT_LABEL = { bundle: '装备包 + 试穿图', model: '仅模型清单', sheet: '仅挂点契约' };

/* 挂点命名遵循 C-08：socket_ + 部位；骨骼命名沿用角色线 Humanoid-24 */
export const SOCKET_DEFS = [
  { id: 'helmet', label: '头盔', slot: 'head', bone: 'head', socket: 'socket_head' },
  { id: 'chest', label: '胸甲', slot: 'torso', bone: 'spine02', socket: 'socket_chest' },
  { id: 'pauldron_l', label: '左肩甲', slot: 'torso', bone: 'clavicle_l', socket: 'socket_shoulder_l' },
  { id: 'pauldron_r', label: '右肩甲', slot: 'torso', bone: 'clavicle_r', socket: 'socket_shoulder_r' },
  { id: 'belt', label: '腰带', slot: 'torso', bone: 'pelvis', socket: 'socket_hip' },
  { id: 'weapon', label: '武器', slot: 'weapon', bone: 'hand_r', socket: 'socket_hand_r' }
];

export const QA_ITEMS = [
  { id: 'QA-E01', label: '挂点覆盖', threshold: '100%', hint: '部件全部绑定到命名挂点' },
  { id: 'QA-E02', label: '骨架契约', threshold: '与上游一致', hint: '挂点骨骼存在于角色骨架' },
  { id: 'QA-E03', label: '体型适配', threshold: '0.94–1.12×', hint: '松紧倍率与偏移在阈值内' },
  { id: 'QA-E04', label: '穿戴间隙', threshold: '≥ 设定阈值', hint: '绑定姿态下装备与身体最小间隙' },
  { id: 'QA-E05', label: '动作跟随', threshold: '不穿透', hint: '叠加片段逐帧的装备与身体间隙' },
  { id: 'QA-E06', label: '武器跟随', threshold: '≥ 20 cm 位移', hint: '武器随手骨在攻击 / 奔跑片段中的位移' },
  { id: 'QA-E07', label: '材质槽', threshold: '100%', hint: '每个部件都有材质与颜色' },
  { id: 'QA-E08', label: '导出清单', threshold: 'GLB + sockets.json', hint: '逻辑产物与 manifest 一致' }
];
