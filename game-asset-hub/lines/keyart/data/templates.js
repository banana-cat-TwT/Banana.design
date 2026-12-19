/* ------------------------------------------------------------------
   宣传图 / PV 线 · 模板、节奏、画幅、调色与素材指引
   真实服务替换点：模板与镜头配方由服务端下发时，保持同一份结构即可。
------------------------------------------------------------------ */

export const ASPECTS = {
  '16:9': { label: '16:9 横版', ratio: 16 / 9, w: 640, h: 360 },
  '9:16': { label: '9:16 竖版', ratio: 9 / 16, w: 360, h: 640 },
  '1:1': { label: '1:1 方形', ratio: 1, w: 480, h: 480 }
};

export const PACING = {
  slow: { id: 'slow', label: '舒缓', minShot: 3.2, transition: 'dissolve', cross: 0.7, drift: 0.45 },
  standard: { id: 'standard', label: '标准', minShot: 2.4, transition: 'dissolve', cross: 0.42, drift: 0.8 },
  fast: { id: 'fast', label: '快切', minShot: 1.6, transition: 'cut', cross: 0, drift: 1.3 }
};

export const GRADES = {
  neutral: { id: 'neutral', label: '中性', tint: null, high: null, desat: false },
  warm: { id: 'warm', label: '暖调', tint: 'rgba(214,132,64,0.13)', high: 'rgba(255,222,176,0.07)', desat: false },
  cool: { id: 'cool', label: '冷调', tint: 'rgba(84,140,190,0.15)', high: 'rgba(198,226,246,0.05)', desat: false },
  noir: { id: 'noir', label: '黑白', tint: 'rgba(28,26,24,0.05)', high: 'rgba(255,255,255,0.04)', desat: true }
};

export const SUBTITLE_MODES = {
  off: { id: 'off', label: '关闭', title: false, lower: false },
  title: { id: 'title', label: '片名条', title: true, lower: false },
  lower: { id: 'lower', label: '下三分之一', title: false, lower: true },
  both: { id: 'both', label: '片名 + 字幕', title: true, lower: true }
};

export const GUIDE = {
  character: { line: 'character', label: '单人角色线' },
  animation: { line: 'animation', label: '角色动画线' },
  equipment: { line: 'equipment', label: '装备线' },
  fx: { line: 'fx', label: '特效线' },
  scene: { line: 'scene', label: '场景线' },
  item: { line: 'item', label: '物品线' }
};

export const MATERIAL_LABEL = {
  character: '角色', animation: '动作', equipment: '装备', fx: '特效', scene: '场景', item: '道具'
};

export const TEMPLATES = {
  showcase: {
    id: 'showcase',
    no: 'T1',
    label: '角色展示',
    en: 'CHARACTER SHOWCASE',
    blurb: '全身环绕 → 装备细节 → 招式定格',
    core: ['character'],
    chapters: ['造型段', '动作段'],
    body: [
      {
        key: 'orbit', label: '全身环绕', chapter: 0, shot: 'wide', clip: 'idle',
        from: 'wide', to: 'eye', weight: 1.25,
        caption: '{name} · 全身比例', sources: ['character']
      },
      {
        key: 'detail', label: '装备细节', chapter: 0, shot: 'close', clip: 'idle',
        from: 'close', to: 'close', weight: 0.95,
        caption: '装备 · {gear}', sources: ['character', 'equipment'], needs: ['equipment']
      },
      {
        key: 'move', label: '招式定格', chapter: 1, shot: 'low', clip: 'attack',
        from: 'low', to: 'eye', weight: 1.1,
        caption: '动作 · {clip}', sources: ['character', 'animation'], needs: ['animation']
      },
      {
        key: 'hero', label: '英雄机位', chapter: 1, shot: 'eye', clip: 'idle',
        from: 'eye', to: 'close', weight: 1.0,
        caption: '{title}', sources: ['character']
      }
    ]
  },
  combat: {
    id: 'combat',
    no: 'T2',
    label: '战斗片段',
    en: 'COMBAT BEAT',
    blurb: '对峙 → 起手 → 交锋 → 收势',
    core: ['character', 'animation'],
    chapters: ['对峙段', '交锋段'],
    body: [
      {
        key: 'standoff', label: '对峙', chapter: 0, shot: 'eye', clip: 'idle',
        from: 'eye', to: 'low', weight: 1.05,
        caption: '对峙 · {name}', sources: ['character', 'animation']
      },
      {
        key: 'windup', label: '起手', chapter: 0, shot: 'low', clip: 'run',
        from: 'low', to: 'wide', weight: 0.95,
        caption: '起手 · 冲刺', sources: ['character', 'animation']
      },
      {
        key: 'clash', label: '交锋', chapter: 1, shot: 'close', clip: 'attack',
        from: 'close', to: 'low', weight: 0.9,
        caption: '交锋 · {fx}', sources: ['character', 'animation', 'fx'], optional: ['fx']
      },
      {
        key: 'recover', label: '收势', chapter: 1, shot: 'wide', clip: 'attack',
        from: 'wide', to: 'eye', weight: 1.0,
        caption: '收势 · {title}', sources: ['character', 'animation']
      }
    ]
  },
  teaser: {
    id: 'teaser',
    no: 'T3',
    label: '氛围先导',
    en: 'ATMOSPHERIC TEASER',
    blurb: '环境建立 → 细节 → 剪影 → 收束',
    core: ['scene'],
    chapters: ['环境段', '人物段'],
    body: [
      {
        key: 'establish', label: '环境建立', chapter: 0, shot: 'wide', clip: 'idle',
        from: 'wide', to: 'high', weight: 1.3,
        caption: '{place}', sources: ['scene']
      },
      {
        key: 'texture', label: '细节', chapter: 0, shot: 'close', clip: 'idle',
        from: 'close', to: 'eye', weight: 0.95,
        caption: '{place} · 细节', sources: ['scene', 'fx'], optional: ['fx']
      },
      {
        key: 'silhouette', label: '剪影', chapter: 1, shot: 'low', clip: 'idle',
        from: 'low', to: 'close', weight: 1.0,
        caption: '{name} · 剪影', sources: ['character', 'scene'], needs: ['character']
      },
      {
        key: 'close', label: '收束', chapter: 1, shot: 'wide', clip: 'idle',
        from: 'eye', to: 'wide', weight: 1.1,
        caption: '{title}', sources: ['scene']
      }
    ]
  }
};

/* QA 定义：与其余线条同构，blocker 会阻断导出 */
export const QA_DEFS = [
  { id: 'QA-K01', label: '时长一致', threshold: '时间轴合计与目标时长误差 ≤ 0.2s', hint: '镜头时长取自同一份时间轴' },
  { id: 'QA-K02', label: '关键帧覆盖', threshold: '每镜 ≥ 设定密度', hint: '关键帧用于分镜表与成片回放' },
  { id: 'QA-K03', label: '主体入画', threshold: '有角色的镜头头脚入画', hint: '用角色 1.7 m 尺度做构图校验' },
  { id: 'QA-K04', label: '段落切换', threshold: '≥ 2 个正片段落', hint: '段落之间有明确的转场与章节标记' },
  { id: 'QA-K05', label: '字幕安全区', threshold: '字幕宽度 ≤ 画幅 88%', hint: '超宽会截断并给建议' },
  { id: 'QA-K06', label: '缺素材标注', threshold: '跳过的镜头全部写入分镜脚本', hint: '缺什么写什么，不用其它素材替代' },
  { id: 'QA-K07', label: '画幅与模板', threshold: '画幅比例与安全区一致', hint: '竖版会收紧左右安全区' },
  { id: 'QA-K08', label: '调色与曝光', threshold: '调色已应用且平均亮度在 18%–86%', hint: '过曝或死黑会提示' }
];
