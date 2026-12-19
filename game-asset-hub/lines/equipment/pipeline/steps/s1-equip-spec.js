/* ------------------------------------------------------------------
   S1 装备需求解析 · 角色上游 + 参数 + 提示词 → Equip Spec
   真实替换点：装备意图解析 / 资产库检索（provider.parseEquip）
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import {
  COVER_LABEL, STYLE_LABEL, MATERIAL_LABEL, WEAPON_LABEL, SLOT_LABEL, STRATEGY_LABEL, OUTPUT_LABEL
} from '../../data/copy.js';
import { clipSetFor } from '../../../animation/render/clips.js';

const WORD_TABLE = [
  ['style', [
    ['plate', ['板甲', '重甲', '骑士', '重装']],
    ['leather', ['皮甲', '轻甲', '游侠', '皮']],
    ['robe', ['法袍', '长袍', '布甲', '法师']],
    ['tech', ['战术', '轻量', '机能', '特工']]
  ]],
  ['material', [
    ['steel', ['钢', '铁', '金属']],
    ['bronze', ['青铜', '黄铜', '铜']],
    ['leather', ['皮革', '皮']],
    ['cloth', ['布', '织']],
    ['composite', ['复合', '碳纤', '陶']]
  ]],
  ['weapon', [
    ['axe', ['斧']],
    ['spear', ['枪', '矛']],
    ['staff', ['法杖', '杖']],
    ['sword', ['剑', '刀']]
  ]]
];

function pick(text, key, fallback, explicit, paramId) {
  if (explicit.includes(paramId)) return fallback;
  const group = WORD_TABLE.find((g) => g[0] === key);
  if (!group) return fallback;
  for (const [value, words] of group[1]) {
    if (words.some((w) => text.includes(w))) return value;
  }
  return fallback;
}

function coverageFromWords(text, fallback) {
  const head = /头盔|头甲/.test(text);
  const torso = /胸甲|护胸|躯干|肩甲/.test(text);
  const weapon = /武器|剑|斧|枪|法杖/.test(text);
  if (head && torso && weapon) return 'all';
  if (head && !torso && !weapon) return 'head';
  if (torso && !head && !weapon) return 'torso';
  if (weapon && !head && !torso) return 'weapon';
  return fallback;
}

function fitFromWords(text, fallback, explicit) {
  if (explicit.includes('E04')) return fallback;
  if (/贴身|紧身|轻快/.test(text)) return Math.min(fallback, 0.98);
  if (/宽松|厚重|宽大/.test(text)) return Math.max(fallback, 1.06);
  return fallback;
}

function characterProblem(upstream) {
  if (!upstream) return '尚未承接角色线产物';
  if (!upstream.spec) return '角色产物缺少 CharacterSpec';
  if (!upstream.rig && !upstream.summary) return '角色产物缺少骨架 / 摘要';
  if (!upstream.spec.heightCm || !upstream.spec.headRatio) return 'CharacterSpec 缺少尺度或头身比';
  return '';
}

export function deriveEquipSpec({ upstream, params, explicit = [], prompt = '', seed = 0 }) {
  const text = prompt || '';
  const coverage = explicit.includes('E01')
    ? (params.E01 || 'all')
    : coverageFromWords(text, params.E01 || 'all');
  const style = pick(text, 'style', params.E02 || 'plate', explicit, 'E02');
  const material = pick(text, 'material', params.E03 || 'steel', explicit, 'E03');
  const weapon = pick(text, 'weapon', params.E06 || 'sword', explicit, 'E06');
  const fit = fitFromWords(text, Number(params.E04) || 1, explicit);
  const strategy = params.E05 === 'fit' ? 'fit' : 'socket';
  const clearanceCm = Number(params.E08) || 1.2;
  const output = ['bundle', 'model', 'sheet'].includes(params.E09) ? params.E09 : 'bundle';

  const animSpec = upstream?.animation?.spec || null;
  const clipMode = ['auto', 'idle', 'walk', 'run', 'attack'].includes(params.E07) ? params.E07 : 'auto';
  let clips = ['idle'];
  if (animSpec) {
    const set = animSpec.set || 'all';
    clips = Array.isArray(animSpec.clips) && animSpec.clips.length ? animSpec.clips.slice() : clipSetFor(set);
  }
  if (clipMode !== 'auto') clips = [clipMode];
  if (!clips.length) clips = ['idle'];

  const slots = coverage === 'all' ? ['head', 'torso', 'weapon'] : [coverage];
  return {
    schema: 'gah.equip-spec/1',
    coverage,
    slots,
    style,
    material,
    weapon,
    fit: Number(fit.toFixed(2)),
    socketStrategy: strategy,
    clipMode,
    clips,
    clearanceCm,
    output,
    prompt: text,
    upstream: {
      character: upstream?.character ? {
        assetId: upstream.character.assetId || '',
        name: upstream.character.name || upstream.character.spec?.subject || '',
        heightCm: upstream.character.spec?.heightCm,
        headRatio: upstream.character.spec?.headRatio,
        bodyType: upstream.character.spec?.bodyType,
        rigStandard: upstream.character.rig?.standard || upstream.character.spec?.rigStandard || 'humanoid24',
        boneCount: upstream.character.rig?.bones?.length || 0
      } : null,
      item: upstream?.item ? {
        assetId: upstream.item.assetId || '',
        name: upstream.item.name || upstream.item.summary?.name || '',
        seed: upstream.item.seed
      } : null,
      animation: animSpec ? {
        assetId: upstream.animation.assetId || '',
        name: upstream.animation.name || upstream.animation.summary?.name || '',
        clips,
        fps: animSpec.fps || 30
      } : null,
      fallbackClip: 'idle'
    },
    seed
  };
}

export async function runS1(ctx) {
  const upstream = ctx.upstream;
  const problem = characterProblem(upstream?.character);
  if (problem) {
    ctx.log('ERR', `UPSTREAM_MISSING · ${problem}`);
    throw new BlockedError({
      code: 'UPSTREAM_MISSING',
      message: '装备线需要角色线的骨架与体型契约才能挂点试穿。请先完成一次单人角色线运行，再回到这里。',
      stepId: 'S1',
      actions: [
        { id: 'go-character', label: '去跑单人角色线' },
        { id: 'dismiss', label: '稍后' }
      ]
    });
  }

  ctx.log('SYS', `装备任务已接收 · 套装 ${ctx.outfit?.name || '默认'} · 复用上游角色骨架与绑定姿态`);
  await ctx.sleep(160);

  const spec = deriveEquipSpec({
    upstream, params: ctx.params, explicit: ctx.explicit, prompt: ctx.prompt, seed: ctx.seed
  });
  // 套装标识随规格一起进产物与导出清单
  spec.outfit = ctx.outfit ? { id: ctx.outfit.id, name: ctx.outfit.name } : null;
  ctx.equipSpec = spec;

  const char = spec.upstream.character;
  ctx.log('PARSE', `角色 ${char.assetId || '—'} · ${String(char.rigStandard).toUpperCase()} · ${char.boneCount || '—'} 骨 · ${char.heightCm || '—'} cm`);
  await ctx.sleep(140);
  ctx.log('PARSE', `覆盖「${COVER_LABEL[spec.coverage]}」· ${STYLE_LABEL[spec.style]} · 主材质 ${MATERIAL_LABEL[spec.material]} · ${WEAPON_LABEL[spec.weapon]}`);
  await ctx.sleep(140);
  ctx.log('PARSE', `挂点策略 ${STRATEGY_LABEL[spec.socketStrategy]} · 松紧 ${spec.fit.toFixed(2)}× · 校验片段 ${spec.clips.join(' / ')}`);
  if (!spec.upstream.animation) {
    ctx.log('WARN', 'ANIMATION_MISSING · 未接入动画线产物，本次只用待机片段做穿模校验');
  }
  if (!spec.upstream.item) {
    ctx.log('WARN', 'ITEM_MISSING · 未接入物品线产物，材质按参数与角色色盘派生');
  }

  const brief = {
    schema: 'gah.equip-brief/1',
    summary: `${COVER_LABEL[spec.coverage]} · ${STYLE_LABEL[spec.style]} · ${WEAPON_LABEL[spec.weapon]}`,
    slots: spec.slots.map((s) => SLOT_LABEL[s]),
    strategy: STRATEGY_LABEL[spec.socketStrategy],
    clips: spec.clips,
    output: OUTPUT_LABEL[spec.output],
    source: char.assetId || '',
    outfit: spec.outfit
  };

  ctx.addArtifact({
    id: 'equip-spec', step: 'S1', type: 'json', path: 'spec/equip-spec.json',
    data: spec, mime: 'application/json', label: '装备规格'
  });
  ctx.addArtifact({
    id: 'equip-brief', step: 'S1', type: 'json', path: 'spec/equip-brief.json',
    data: brief, mime: 'application/json', label: '装备摘要'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S1') };
}
