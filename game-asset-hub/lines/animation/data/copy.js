/* ------------------------------------------------------------------
   角色动画线 · 步骤、示例、片段与 QA 文案
------------------------------------------------------------------ */

export const STEPS = [
  { id: 'S1', name: '动作需求解析', sub: 'CLIP SPEC', icon: 'parse' },
  { id: 'S2', name: '参考匹配', sub: 'MOTION MATCH', icon: 'sketch' },
  { id: 'S3', name: '重定向', sub: 'RETARGET', icon: 'rig' },
  { id: 'S4', name: '脚部锁定', sub: 'FOOT LOCK', icon: 'mesh' },
  { id: 'S5', name: '循环与节奏校验', sub: 'LOOP CHECK', icon: 'topo' },
  { id: 'S6', name: '导出', sub: 'GLB + CLIP LIST', icon: 'export' }
];

export const EXAMPLES = [
  '基础四式 · 轻快行走与奔跑',
  '安静站立 · 呼吸与重心微摆',
  '蓄力上挑斩击 · 脚步沉稳',
  '突刺攻击 · 重心前压',
  '全力奔跑 · 前倾压低'
];

export const CLIP_META = {
  idle: { label: '待机', en: 'IDLE', mark: '静' },
  walk: { label: '行走', en: 'WALK', mark: '行' },
  run: { label: '奔跑', en: 'RUN', mark: '奔' },
  attack: { label: '攻击', en: 'ATTACK', mark: '击' }
};

export const ATTACK_LABEL = { slash: '横斩', thrust: '突刺', uppercut: '上挑' };
export const SET_LABEL = { all: '基础四式', locomotion: '移动组', combat: '战斗组' };

export const QA_ITEMS = [
  { id: 'QA-A01', label: '循环接缝', threshold: '≤ 0.5°', hint: '首尾帧姿态差' },
  { id: 'QA-A02', label: '脚部穿模', threshold: '≤ 1.2 cm', hint: '脚趾相对地面最低点' },
  { id: 'QA-A03', label: '支撑脚滑步', threshold: '≤ 4 cm/s', hint: '按隐含根速度换算' },
  { id: 'QA-A04', label: '骨骼覆盖', threshold: '100%', hint: '上游骨架骨骼在重建骨架中的匹配率' },
  { id: 'QA-A05', label: '片段时长', threshold: '0.4–3.0 s', hint: '单片段时长' },
  { id: 'QA-A06', label: '采样帧数', threshold: '≥ 12 帧', hint: '每片段关键帧数量' },
  { id: 'QA-A07', label: '根运动约定', threshold: '原地循环', hint: '位移由引擎驱动，片段根节点不漂移' },
  { id: 'QA-A08', label: '导出清单', threshold: 'GLB + clips.json', hint: '逻辑产物与 manifest 一致' }
];
