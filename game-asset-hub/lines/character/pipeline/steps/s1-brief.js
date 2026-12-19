/* ------------------------------------------------------------------
   S1 需求解析 · 关键词抽取 → CharacterSpec
   真实替换点：结构化抽取服务 / LLM（provider.parseBrief）
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import { hairColorFromWord } from '../../data/colors.js';
import { ARCHETYPE_LABEL } from '../../data/copy.js';

const COLOR_WORDS = {
  红: '#a8402f', 赤: '#a8402f', 朱: '#a8402f',
  蓝: '#3e5a74', 紫: '#6a4d76', 绿: '#5f7a55', 青: '#4c7a72',
  银: '#d9d4c4', 白: '#eee9dd', 黑: '#2a2520', 金: '#c9a24a',
  棕: '#6b4a33', 灰: '#8a857a', 橙: '#c46a34', 黄: '#c9a24a'
};

const PALETTE_FALLBACK = {
  moss: { accent: '#c9a24a', skin: '#d8b79a' },
  slate: { accent: '#d7c9a6', skin: '#dcc0a8' },
  cream: { accent: '#8a6b4f', skin: '#e5c3a4' },
  vivid: { accent: '#e8b13a', skin: '#c98f6a' },
  custom: { accent: '#c9a24a', skin: '#d8b79a' }
};

const ARCHETYPES = [
  ['knight', ['骑士', '圣骑士', 'paladin', '女骑士']],
  ['warrior', ['战士', '雇佣兵', '蛮族', '武者', '斗士', '将军']],
  ['mage', ['法师', '巫师', '术士', '魔法师', '咒术师']],
  ['ranger', ['游侠', '弓箭手', '猎人', '斥候', '射手']],
  ['rogue', ['盗贼', '刺客', '忍者', '潜行者', '赛博忍者']],
  ['construct', ['机器人', '构装体', '机械', '仿生', '机甲', '机兵']],
  ['beastfolk', ['兽人', '半兽', '猫人', '狼人', '牛头人']],
  ['civilian', ['平民', '村民', '商人', 'npc', '工匠']]
];

const SCENE_WORDS = ['森林', '城市', '房间', '山谷', '地图', '地牢', '酒馆', '村庄', '战场', '场景', '环境', '废墟', '神殿'];
const PROP_WORDS = ['剑', '刀', '盾', '药水', '宝箱', '椅子', '桌子', '灯', '钥匙', '宝石', '雕像', '旗帜', '卷轴', '靴子', '帽子', '头盔', '背包'];
const BEAST_WORDS = ['飞龙', '巨龙', '四足', '兽形', '狼', '虎', '狮', '鹰', '蛇', '马匹'];

function findWord(text, list) {
  return list.find((w) => text.includes(w)) || null;
}

function colorNear(text, nouns) {
  for (const [word, hex] of Object.entries(COLOR_WORDS)) {
    for (const noun of nouns) {
      const i = text.indexOf(noun);
      if (i < 0) continue;
      const window = text.slice(Math.max(0, i - 4), i + noun.length);
      if (window.includes(word)) return hex;
    }
  }
  return null;
}

function infer(text, params, explicit) {
  const hits = new Set();
  const hints = {};
  const isExplicit = (id) => explicit.includes(id);

  let archetype = params.C01;
  for (const [value, words] of ARCHETYPES) {
    if (words.some((w) => text.includes(w))) {
      if (!isExplicit('C01')) { archetype = value; hints.C01 = value; }
      hits.add('archetype');
      break;
    }
  }

  let bodyType = params.C02;
  const chibiWord = /q版|Q版|chibi|大头|萌系/.test(text);
  if (chibiWord) {
    if (!isExplicit('C02')) { bodyType = 'chibi'; hints.C02 = 'chibi'; }
    hits.add('body');
  } else {
    const bodyTable = [
      ['male', ['成男', '男性', '男人', '大叔', '壮汉']],
      ['female', ['成女', '女性', '女人', '少女', '女骑士', '女法师', '女弓箭手', '女忍']],
      ['boy', ['少年', '男孩', '正太']],
      ['girl', ['萝莉', '小女孩', '女童']]
    ];
    for (const [value, words] of bodyTable) {
      if (words.some((w) => text.includes(w))) {
        if (!isExplicit('C02')) { bodyType = value; hints.C02 = value; }
        hits.add('body');
        break;
      }
    }
  }

  let ageBand = 'adult';
  if (/少女|少年|年轻/.test(text)) ageBand = 'teen';
  else if (/老者|老人|长者/.test(text)) ageBand = 'elder';
  else if (/小孩|儿童|孩童/.test(text)) ageBand = 'child';

  let headRatio = Number(params.C03);
  if (bodyType === 'chibi') headRatio = 3;
  else {
    const m = text.match(/([3-8](?:\.\d)?)\s*头身/);
    if (m && !isExplicit('C03')) {
      headRatio = Number(m[1]);
      hints.C03 = headRatio;
      hits.add('headRatio');
    }
  }

  let complexity = params.C06;
  const costumePieces = [];
  const complexWords = ['板甲', '重甲', '铠甲', '全身甲', '长袍', '法袍', '礼服', '机甲', '复杂'];
  const mediumWords = ['皮甲', '轻甲', '锁甲', '外套', '忍者服', '紧身衣'];
  const simpleWords = ['布衣', '麻衣', '轻装', '便服', '简单'];
  if (complexWords.some((w) => text.includes(w))) {
    if (!isExplicit('C06')) { complexity = 'complex'; hints.C06 = 'complex'; }
    hits.add('costume');
  } else if (mediumWords.some((w) => text.includes(w))) {
    if (!isExplicit('C06')) { complexity = 'medium'; hints.C06 = 'medium'; }
    hits.add('costume');
  } else if (simpleWords.some((w) => text.includes(w))) {
    if (!isExplicit('C06')) { complexity = 'simple'; hints.C06 = 'simple'; }
    hits.add('costume');
  }
  ['板甲', '重甲', '皮甲', '长袍', '法袍', '披风', '斗篷', '腰带', '护肩', '头盔', '紧身衣'].forEach((w) => {
    if (text.includes(w)) costumePieces.push(w);
  });

  let hairStyle = params.C07;
  const hairTable = [
    ['helmet', ['头盔', '全盔', '战盔']],
    ['long', ['长发', '披肩发']],
    ['tied', ['束发', '马尾', '发辫', '辫子']],
    ['short', ['短发', '寸头']],
    ['bald', ['光头', '秃']]
  ];
  for (const [value, words] of hairTable) {
    if (words.some((w) => text.includes(w))) {
      if (!isExplicit('C07')) { hairStyle = value; hints.C07 = value; }
      hits.add('hair');
      break;
    }
  }

  let hairWord = null;
  if (/银发|白发/.test(text)) hairWord = 'silver';
  else if (/黑发/.test(text)) hairWord = 'black';
  else if (/金发/.test(text)) hairWord = 'blonde';
  else if (/红发/.test(text)) hairWord = 'red';
  else if (/蓝发/.test(text)) hairWord = 'blue';
  else if (/紫发/.test(text)) hairWord = 'violet';
  let hairColor = hairWord ? hairColorFromWord(hairWord) : '#6b4a33';
  if (hairWord) hits.add('hairColor');

  let primary = params.C09;
  let secondary = params.C10;
  const primaryWord = colorNear(text, ['衣服', '长袍', '法袍', '铠甲', '皮甲', '甲', '袍', '衣', '裙', '紧身衣', '忍者服', '战衣']);
  const secondaryWord = colorNear(text, ['披风', '斗篷', '腰带', '镶边', '点缀', '围巾']);
  if (primaryWord && !isExplicit('C09')) { primary = primaryWord; hints.C09 = primaryWord; hits.add('color'); }
  if (secondaryWord && !isExplicit('C10')) { secondary = secondaryWord; hints.C10 = secondaryWord; hits.add('color'); }

  let style = params.G01;
  const styleMap = [
    ['semi', /半写实/],
    ['realistic', /写实/],
    ['stylized', /风格化/],
    ['cartoon', /卡通/],
    ['chibi', /q版|Q版/]
  ];
  for (const [value, re] of styleMap) {
    if (re.test(text)) {
      if (!isExplicit('G01')) { style = value; hints.G01 = value; }
      hits.add('style');
      break;
    }
  }
  if (chibiWord && !isExplicit('G01')) { style = 'chibi'; hints.G01 = 'chibi'; }

  let pose = params.C05;
  if (/t[- ]?pose/i.test(text)) { if (!isExplicit('C05')) { pose = 't'; hints.C05 = 't'; } hits.add('pose'); }
  else if (/a[- ]?pose/i.test(text)) { if (!isExplicit('C05')) { pose = 'a'; hints.C05 = 'a'; } hits.add('pose'); }
  else if (/自然站姿/.test(text)) { if (!isExplicit('C05')) { pose = 'natural'; hints.C05 = 'natural'; } hits.add('pose'); }

  let accessoryLevel = params.C11;
  const accessoryWords = [];
  ['披风', '背包', '护肩', '面具', '腰包', '围巾'].forEach((w) => { if (text.includes(w)) accessoryWords.push(w); });
  if (accessoryWords.length) {
    const level = accessoryWords.length >= 3 ? 'heavy' : accessoryWords.length >= 2 ? 'medium' : 'light';
    if (!isExplicit('C11')) { accessoryLevel = level; hints.C11 = level; }
    hits.add('accessory');
  }

  let animationSet = params.C14;
  if (/待机/.test(text)) {
    if (!isExplicit('C14')) { animationSet = 'idle'; hints.C14 = 'idle'; }
    hits.add('animation');
  } else if (/行走|跑步|战斗/.test(text)) {
    if (!isExplicit('C14')) { animationSet = 'idle'; hints.C14 = 'idle'; }
    hits.add('animation');
  }

  let budgetTris = Number(params.C16);
  if (/低模|草稿/.test(text)) { budgetTris = Math.min(budgetTris, 8000); if (!isExplicit('C16')) hints.C16 = budgetTris; hits.add('budget'); }
  if (/高模/.test(text)) { budgetTris = Math.max(budgetTris, 30000); if (!isExplicit('C16')) hints.C16 = budgetTris; hits.add('budget'); }

  let texSize = Number(params.G04);
  if (/4k/i.test(text)) { texSize = 4096; hits.add('texSize'); }

  let platform = params.G05;
  if (/手游|移动端|手机/.test(text)) platform = 'mobile';
  else if (/主机/.test(text)) platform = 'console';

  const beastWord = findWord(text, BEAST_WORDS);
  const robotWord = /机器人|机械|仿生/.test(text);
  const charSignals = hits.size > 0 || /人形|角色|人物|战士|法师|骑士|游侠|盗贼|忍者|兽人/.test(text);
  const propWord = findWord(text, PROP_WORDS);
  const sceneWord = findWord(text, SCENE_WORDS);

  let subjectType = 'character';
  if (robotWord && !charSignals && !/人形|机器人战士/.test(text)) {
    subjectType = 'prop';
  } else if (!charSignals && beastWord) {
    subjectType = 'beast';
  } else if (!charSignals && propWord) {
    subjectType = 'prop';
  } else if (!charSignals && sceneWord) {
    subjectType = 'scene';
  } else if (!charSignals) {
    subjectType = 'unknown';
  }
  if (subjectType === 'character' && beastWord && !/兽人|半兽/.test(text)) subjectType = 'beast';

  let confidence = 0.45 + hits.size * 0.1;
  if (subjectType !== 'character') confidence = 0.2;
  else if (hits.size === 0) confidence = 0.2;
  confidence = Math.min(0.95, confidence);

  const bodyDefaults = { male: 178, female: 168, boy: 152, girl: 150, chibi: 120 };
  let heightCm = bodyDefaults[bodyType] || 168;
  if (archetype === 'beastfolk') heightCm += 18;
  if (archetype === 'construct') heightCm = 185;
  const hm = text.match(/身高\s*(\d{2,3})\s*(cm|厘米)?/);
  if (hm) heightCm = Number(hm[1]);
  if (/矮小|娇小/.test(text)) heightCm = Math.max(120, heightCm - 16);

  const paletteKey = params.G02 || 'moss';
  const accent = PALETTE_FALLBACK[paletteKey]?.accent || '#c9a24a';

  return {
    spec: {
      schema: 'gah.character-spec/1',
      subject: text.slice(0, 24),
      archetype,
      bodyType,
      ageBand,
      headRatio,
      heightCm,
      proportion: params.C04,
      pose,
      costume: {
        complexity,
        pieces: costumePieces.length ? [...new Set(costumePieces)] : (complexity === 'complex' ? ['板甲', '披风'] : complexity === 'medium' ? ['皮甲', '腰带'] : ['布衣']),
        palette: { primary, secondary, accent }
      },
      hair: { style: hairStyle, color: hairColor },
      skinTone: params.C08,
      accessories: accessoryWords.length ? accessoryWords : (accessoryLevel === 'heavy' ? ['腰带', '护肩', '腰包'] : accessoryLevel === 'medium' ? ['腰带', '护肩'] : accessoryLevel === 'light' ? ['腰带'] : []),
      style: style === 'semi' ? 'semi-realistic' : style === 'chibi' ? 'chibi' : style,
      rigStandard: params.C13,
      facial: params.C12,
      animationSet,
      budgetTris,
      texSize,
      confidence: Number(confidence.toFixed(2)),
      assumptions: [],
      unresolved: [],
      subjectType,
      accessoryLevel,
      paletteId: paletteKey,
      platform,
      texStyle: params.C15,
      faceType: params.C17,
      unit: params.C18,
      forward: params.C19,
      origin: params.C20
    },
    hints,
    hits: hits.size
  };
}

export async function runS1(ctx) {
  const { prompt } = ctx;
  const started = Date.now();
  ctx.log('SYS', '任务已接收 · 本地模拟模式');
  await ctx.sleep(190);
  ctx.log('PARSE', `接收描述「${prompt}」`);
  await ctx.sleep(220);

  const { spec, hints, hits } = infer(prompt, ctx.params, ctx.explicit);

  const conf = Math.round(spec.confidence * 100) / 100;
  ctx.log('PARSE', `识别原型：${ARCHETYPE_LABEL[spec.archetype] || '自定义'} · 体型：${cnBody(spec.bodyType)} · 服装：${cnCost(spec.costume.complexity)}`);
  await ctx.sleep(200);

  const assumptions = [];
  const explicit = ctx.explicit;
  if (!hints.C03 && !(spec.bodyType === 'chibi')) assumptions.push('未指定头身比，按 ' + spec.headRatio + ' 头身');
  if (!hints.C07) assumptions.push('未指定发型，按' + cnHair(spec.hair.style));
  if (!hints.C06) assumptions.push('未指定服装复杂度，按' + cnCost(spec.costume.complexity));
  if (!hints.G01) assumptions.push('未指定风格，按' + cnStyle(spec.style));
  if (!hints.C14) assumptions.push('未指定动画，按待机');
  if (!hints.C11) assumptions.push('未指定配件，按轻配件');
  if (spec.bodyType === 'chibi') assumptions.unshift('Q版体型，头身比锁定 3');
  spec.assumptions = assumptions.slice(0, 6);
  spec.unresolved = spec.confidence < 0.5
    ? (spec.subjectType === 'unknown' ? ['角色原型', '体型', '服装方向'] : ['细节方向'])
    : [];

  const fillCount = Math.min(6, assumptions.length);
  ctx.log('PARSE', `补全 ${fillCount} 项：${spec.assumptions.slice(0, 3).map((s) => s.replace(/^未指定/, '')).join('、')} · 置信度 ${conf.toFixed(2)}`);
  await ctx.sleep(180);

  if (spec.subjectType === 'unknown') {
    ctx.log('WARN', 'BRIEF_AMBIGUOUS · 描述偏模糊，按默认体型推断，可在产物中查看假设');
  }
  if (spec.subjectType === 'beast') {
    ctx.log('WARN', 'BRIEF_NON_HUMAN · 检测到非类人主体，将在白模阶段提示');
  }

  const summary = {
    schema: 'gah.brief-summary/1',
    summary: `按${cnStyle(spec.style)}${cnBody(spec.bodyType)}生成${ARCHETYPE_LABEL[spec.archetype] || '角色'}，${spec.costume.pieces.join('、')}`,
    confidence: spec.confidence,
    assumptions: spec.assumptions,
    unresolved: spec.unresolved,
    subjectType: spec.subjectType,
    hits
  };

  ctx.spec = spec;
  ctx.brief = summary;

  ctx.addArtifact({
    id: 'spec', step: 'S1', type: 'json', path: 'spec/character-spec.json',
    data: { ...spec, paramHints: hints }, mime: 'application/json'
  });
  ctx.addArtifact({
    id: 'brief-summary', step: 'S1', type: 'json', path: 'spec/brief-summary.json',
    data: summary, mime: 'application/json'
  });

  if (spec.subjectType === 'prop') {
    ctx.log('WARN', 'BRIEF_NOT_CHARACTER · 这更像一件物品');
    throw new BlockedError({
      code: 'BRIEF_NOT_CHARACTER',
      message: '这更像一件物品。要在这条线继续，会按通用人形生成占位角色。',
      stepId: 'S1',
      resumeStep: 1,
      prompt,
      actions: [
        { id: 'item', label: '切换到物品线' },
        { id: 'force', label: '仍然生成通用人形' }
      ]
    });
  }
  if (spec.subjectType === 'scene') {
    ctx.log('WARN', 'BRIEF_NOT_CHARACTER · 这更像一个场景');
    throw new BlockedError({
      code: 'BRIEF_NOT_CHARACTER',
      message: '这更像一个场景，场景线仍在规划中。可以返回修改描述，或按通用人形继续。',
      stepId: 'S1',
      resumeStep: 1,
      prompt,
      actions: [
        { id: 'overview', label: '查看规划线' },
        { id: 'force', label: '仍然生成通用人形' }
      ]
    });
  }

  ctx.log('PARSE', `解析完成 · ${Date.now() - started}ms`);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S1') };
}

function cnBody(v) {
  return { male: '成男', female: '成女', boy: '少年', girl: '少女', chibi: 'Q版' }[v] || v;
}
function cnCost(v) {
  return { simple: '基础', medium: '中等', complex: '复杂' }[v] || v;
}
function cnHair(v) {
  return { short: '短发', long: '长发', tied: '束发', bald: '光头', helmet: '头盔' }[v] || v;
}
function cnStyle(v) {
  return { realistic: '写实', 'semi-realistic': '半写实', stylized: '风格化', cartoon: '卡通', chibi: 'Q版' }[v] || v;
}
