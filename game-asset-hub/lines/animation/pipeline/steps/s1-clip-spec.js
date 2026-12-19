/* ------------------------------------------------------------------
   S1 动作需求解析 · 上游角色契约 + 参数 + 提示词 → ClipSpec
   真实替换点：动作意图解析 / 动作库检索（provider.parseClip）
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import { ATTACK_LABEL, SET_LABEL } from '../../data/copy.js';
import { clipSetFor } from '../../render/clips.js';

const ATTACK_WORDS = [
  ['thrust', ['突刺', '直刺', '穿刺', '枪']],
  ['uppercut', ['上挑', '挑斩', '升龙', '撩']],
  ['slash', ['横斩', '挥砍', '斩击', '劈砍', '砍']]
];

function pickAttack(text, fallback, explicit) {
  if (explicit.includes('A04')) return fallback;
  for (const [value, words] of ATTACK_WORDS) {
    if (words.some((w) => text.includes(w))) return value;
  }
  return fallback;
}

function pickSpeed(text, fallback, explicit) {
  if (explicit.includes('A02')) return fallback;
  if (/轻快|快速|敏捷/.test(text)) return Math.min(1.4, Number((fallback * 1.1).toFixed(2)));
  if (/沉重|缓慢|蓄力|厚重/.test(text)) return Math.max(0.7, Number((fallback * 0.88).toFixed(2)));
  return fallback;
}

function specProblem(spec) {
  if (!spec) return '缺少 CharacterSpec';
  if (!spec.bodyType || !spec.hair?.style) return 'CharacterSpec 缺少体型或发型字段';
  if (!Number.isFinite(Number(spec.heightCm)) || !Number.isFinite(Number(spec.headRatio))) {
    return 'CharacterSpec 缺少尺度或头身比';
  }
  return '';
}

/* 参数 / 提示词 → ClipSpec；S1 与局部重跑共用，避免重跑时沿用旧攻击类型 */
export function deriveClipSpec({ upstream, params, explicit = [], prompt = '', seed = 0 }) {
  const text = prompt || '';
  const attackType = pickAttack(text, params.A04 || 'slash', explicit);
  const speedScale = pickSpeed(text, Number(params.A02) || 1, explicit);
  const fps = [24, 30, 60].includes(Number(params.A03)) ? Number(params.A03) : 30;
  const set = ['all', 'locomotion', 'combat'].includes(params.A01) ? params.A01 : 'all';
  return {
    schema: 'gah.animation-spec/1',
    sourceAssetId: upstream?.assetId || 'char_unknown',
    set,
    clips: clipSetFor(set),
    fps,
    speedScale,
    attackType,
    footLock: params.A05 === 'strict' ? 'strict' : 'standard',
    upperBody: params.A06 === 'off' ? 'off' : 'breath',
    rigStandard: upstream?.rig?.standard || upstream?.spec?.rigStandard || 'humanoid24',
    seed
  };
}

export async function runS1(ctx) {
  const upstream = ctx.upstream;
  const problem = specProblem(upstream?.spec);
  if (!upstream || problem) {
    ctx.log('ERR', `UPSTREAM_MISSING · ${problem || '尚未承接角色线产物'}`);
    throw new BlockedError({
      code: 'UPSTREAM_MISSING',
      message: '动画线需要角色线的骨架、绑定姿态与尺度。请先完成一次单人角色线运行，再回到这里生成动作。',
      stepId: 'S1',
      actions: [
        { id: 'go-character', label: '去跑单人角色线' },
        { id: 'dismiss', label: '稍后' }
      ]
    });
  }

  const spec = upstream.spec;
  ctx.log('SYS', '动作任务已接收 · 复用上游角色契约');
  await ctx.sleep(180);

  const params = ctx.params;
  const text = ctx.prompt || '';
  const clipSpec = deriveClipSpec({
    upstream, params, explicit: ctx.explicit, prompt: text, seed: ctx.seed
  });
  const attackType = clipSpec.attackType;
  const speedScale = clipSpec.speedScale;
  const fps = clipSpec.fps;
  const set = clipSpec.set;
  const clips = clipSpec.clips;
  const rigStandard = clipSpec.rigStandard;
  ctx.clipSpec = clipSpec;

  ctx.log('PARSE', `上游角色 ${upstream.assetId || '—'} · ${rigStandard.toUpperCase()} · ${upstream.rig?.bones?.length || '—'} 骨`);
  await ctx.sleep(160);
  ctx.log('PARSE', `动作组「${SET_LABEL[set] || set}」· ${clips.length} 个片段 · ${fps} fps · 攻击「${ATTACK_LABEL[attackType]}」`);
  await ctx.sleep(150);

  const summary = {
    schema: 'gah.clip-brief/1',
    summary: `${SET_LABEL[set] || set} · ${clips.map((c) => ({ idle: '待机', walk: '行走', run: '奔跑', attack: '攻击' }[c])).join(' / ')}`,
    attackType,
    speedScale,
    fps,
    source: upstream.assetId || ''
  };

  ctx.addArtifact({
    id: 'clip-spec', step: 'S1', type: 'json', path: 'spec/animation-spec.json',
    data: clipSpec, mime: 'application/json', label: '动作规格'
  });
  ctx.addArtifact({
    id: 'clip-brief', step: 'S1', type: 'json', path: 'spec/clip-brief.json',
    data: summary, mime: 'application/json', label: '动作摘要'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S1') };
}
