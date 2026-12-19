/* ------------------------------------------------------------------
   S1 特效需求解析 · 上游产物 + 参数 + 提示词 → FxSpec
   真实替换点：特效意图解析 / 类型识别（provider.parseFx）
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import { FX_META, TYPE_WORDS, OUTPUT_LABEL, SHAPE_LABEL } from '../../data/copy.js';
import { seedFrom } from '../../../../shared/mock/deterministic.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function inferType(text, fallback, explicit) {
  if (explicit.includes('F01')) return fallback;
  for (const [type, words] of TYPE_WORDS) {
    if (words.some((w) => text.includes(w))) return type;
  }
  return fallback;
}

/** 角色上游：只接受完整跑完（含 rig / summary）的产物，S1 局部 SPEC 不算 */
function readCharacter(upstream) {
  const c = upstream?.character;
  if (!c || !c.spec) return null;
  if (!c.rig && !c.summary) return null;
  const bones = c.rig?.bones || [];
  const socket = bones.find((b) => /hand|wrist|weapon|socket/i.test(String(b.name)));
  return {
    assetId: c.assetId || 'char_unknown',
    name: c.name || c.summary?.name || c.spec.subject || '角色',
    heightCm: Number(c.spec.heightCm) || 0,
    socket: { name: socket?.name || 'hand.R', heightRatio: 0.62 },
    rigStandard: c.rig?.standard || c.spec.rigStandard || 'humanoid24',
    bones: bones.length
  };
}

/** 物品上游：外壳把 gah:done 的 summary 包成轻量产物，这里只取材质与色彩信息 */
function readItem(upstream) {
  const it = upstream?.item;
  if (!it) return null;
  const summary = it.summary || {};
  const name = it.name || summary.name || '物品';
  return {
    assetId: it.assetId || 'item_local',
    name,
    material: summary.material || '默认材质',
    seed: summary.seed ?? 0,
    tris: summary.tris ?? null
  };
}

/** 参数 / 提示词 → FxSpec；S1 与局部重跑共用，避免重跑沿用旧类型与预算 */
export function deriveFxSpec({ upstream, params, explicit = [], prompt = '', seed = 0 }) {
  const text = prompt || '';
  const type = inferType(text, FX_META[params.F01] ? params.F01 : 'fire', explicit);
  const meta = FX_META[type];
  const frames = [12, 16, 24].includes(Number(params.F06)) ? Number(params.F06) : 16;
  const atlasSize = [1024, 2048, 4096].includes(Number(params.F07)) ? Number(params.F07) : 2048;
  const lifetime = clamp(Number(params.F04) || 1.1, 0.4, 2.4);
  const count = clamp(Math.round(Number(params.F03) || 140), 40, 320);
  const shape = ['auto', 'cone', 'sphere', 'radial', 'plane'].includes(params.F05) ? params.F05 : 'auto';
  const cols = Math.ceil(Math.sqrt(frames));
  const rows = Math.ceil(frames / cols);
  const cell = Math.floor(atlasSize / cols);
  let fps = clamp(Math.round(frames / (lifetime * 1.2)), 8, 30);
  const duration = Number((frames / fps).toFixed(3));

  const character = readCharacter(upstream);
  const item = readItem(upstream);
  const tintShiftDeg = item ? (seedFrom(item.name + '|' + item.material) % 61) - 30 : 0;
  const sizeScale = character?.heightCm ? Number(clamp(character.heightCm / 170, 0.86, 1.22).toFixed(2)) : 1;
  // 冲击类的原点是角色手部挂点高度；火焰 / 烟雾贴地；雨水从天上来
  const anchorY = character && type === 'impact' ? character.socket.heightRatio : meta.anchorY;

  return {
    schema: 'gah.fx-spec/1',
    type,
    output: params.F02 === 'spec' ? 'spec' : 'atlas',
    loop: params.F08 !== false,
    prompt: text,
    anchor: { x: 0.5, y: Number(anchorY.toFixed(3)), space: 'normalized' },
    emission: { count, lifetime, shape },
    upstream: {
      character: character
        ? { assetId: character.assetId, name: character.name, heightCm: character.heightCm, socket: character.socket }
        : null,
      item: item ? { assetId: item.assetId, name: item.name, material: item.material, seed: item.seed } : null,
      tintShiftDeg,
      sizeScale
    },
    budget: { frames, fps, duration, atlasSize, cols, rows, cell },
    seed
  };
}

export async function runS1(ctx) {
  const character = readCharacter(ctx.upstream);
  const item = readItem(ctx.upstream);
  if (!character && !item) {
    ctx.log('ERR', 'UPSTREAM_MISSING · 尚未承接角色线或物品线产物');
    throw new BlockedError({
      code: 'UPSTREAM_MISSING',
      message: '特效线需要上游产物来确定挂点、体型或材质色彩。请先完成一次单人角色线或物品线运行，再回到这里生成特效。',
      stepId: 'S1',
      actions: [
        { id: 'go-character', label: '去跑单人角色线' },
        { id: 'go-item', label: '去跑物品线' },
        { id: 'dismiss', label: '稍后' }
      ]
    });
  }

  ctx.log('SYS', '特效任务已接收 · 读取上游产物');
  await ctx.sleep(170);

  const spec = deriveFxSpec({
    upstream: ctx.upstream, params: ctx.params, explicit: ctx.explicit, prompt: ctx.prompt, seed: ctx.seed
  });
  ctx.fxSpec = spec;

  const meta = FX_META[spec.type];
  const shape = spec.emission.shape === 'auto' ? meta.shape : spec.emission.shape;
  ctx.log('PARSE', `类型「${meta.label}」· ${OUTPUT_LABEL[spec.output]} · ${SHAPE_LABEL[shape] || shape}发射`);
  await ctx.sleep(150);
  ctx.log('PARSE', `${spec.budget.frames} 帧 · ${spec.budget.fps} fps · 单次 ${spec.budget.duration.toFixed(2)}s · ${spec.budget.atlasSize} 图集`);
  await ctx.sleep(130);

  const sources = [];
  if (spec.upstream.character) sources.push(`角色 ${spec.upstream.character.name} · ${spec.upstream.character.heightCm || '—'}cm · 挂点 ${spec.upstream.character.socket.name}`);
  if (spec.upstream.item) sources.push(`物品 ${spec.upstream.item.name} · ${spec.upstream.item.material}`);
  ctx.log('PARSE', `上游映射 · ${sources.join(' / ')}${sources.length < 2 ? '（单源可用）' : ''}`);
  await ctx.sleep(120);

  const brief = {
    schema: 'gah.fx-brief/1',
    summary: `${meta.label} · ${spec.budget.frames} 帧 · ${spec.emission.count} 粒子`,
    type: spec.type,
    typeLabel: meta.label,
    output: spec.output,
    outputLabel: OUTPUT_LABEL[spec.output],
    shape,
    shapeLabel: SHAPE_LABEL[shape] || shape,
    sources
  };

  ctx.addArtifact({
    id: 'fx-spec', step: 'S1', type: 'json', path: 'spec/fx-spec.json',
    data: spec, mime: 'application/json', label: '特效规格'
  });
  ctx.addArtifact({
    id: 'fx-brief', step: 'S1', type: 'json', path: 'spec/fx-brief.json',
    data: brief, mime: 'application/json', label: '特效摘要'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S1') };
}
