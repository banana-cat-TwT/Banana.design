/* ------------------------------------------------------------------
   S3 模块化资产 · 道具按模块复用并摆放进场地
   真实替换点：模块资产库检索 / 摆放（provider.kitbashScene）
------------------------------------------------------------------ */
import { buildEnvironment } from '../../render/layout.js';
import { renderGreyboxSheet } from '../../render/shots.js';
import { lightRig } from '../../render/stage.js';
import { DENSITY_LABEL } from '../../data/copy.js';

function moduleStats(env) {
  const map = new Map();
  env.mesh.parts.forEach((p) => {
    if (p.kind === 'structure' || p.module === 'floor_tile') return;
    const row = map.get(p.module) || { module: p.module, label: p.label, count: 0, tris: 0 };
    row.count += 1;
    row.tris += p.tris;
    map.set(p.module, row);
  });
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export async function runS3(ctx) {
  const spec = ctx.sceneSpec;
  ctx.log('KITBASH', `按密度「${DENSITY_LABEL[spec.density]}」摆放模块化道具 · 目标 ${spec.propBudget} 件`);
  await ctx.sleep(220);

  const env = buildEnvironment({ spec, seed: ctx.seed, stage: 'kit', upstream: ctx.upstream });
  ctx.env = env;
  const modules = moduleStats(env);

  ctx.log('KITBASH', `道具 ${env.metrics.propCount} 件 · 模块 ${modules.length} 类 · 复用 ${env.metrics.instanceCount} 次`);
  await ctx.sleep(170);
  ctx.log('KITBASH', `占地 ${env.metrics.occupiedM2} m² · 占用率 ${env.metrics.occupancy}% · 角色避让 ${env.metrics.minClearanceCm ?? '—'} cm`);
  if (env.anchors.item) {
    ctx.log('KITBASH', `主道具台已摆放 · ${env.anchors.item.label}（来自物品线）`);
  }
  if (env.anchors.fx) {
    ctx.log('KITBASH', `特效支点已摆放 · ${env.anchors.fx.type}（来自特效线）`);
  }

  ctx.ui?.setEnv?.(env, { stage: 'kit' });

  const list = {
    schema: 'gah.scene-kitbash/1',
    density: spec.density,
    modules,
    props: env.props.map((p) => ({
      id: p.id, kind: p.kind, label: p.label, module: p.module,
      posCm: p.pos.map((v) => Math.round(v * 100)), radiusCm: Math.round(p.radius * 100),
      rotY: p.rotY, anchor: !!p.anchor
    })),
    metrics: env.metrics
  };
  ctx.addArtifact({
    id: 'kitbash-list', step: 'S3', type: 'json', path: 'kitbash/kit-list.json',
    data: list, mime: 'application/json', label: '模块化资产清单', downloadable: true
  });

  const sheet = renderGreyboxSheet({
    env, spec, character: ctx.character?.mesh ? {
      mesh: ctx.character.mesh,
      skeleton: ctx.character.skeleton,
      clip: ctx.character.clips?.[0] || null
    } : null,
    light: lightRig(spec),
    clay: null
  });
  ctx.addArtifact({
    id: 'kit-sheet', step: 'S3', type: 'image', path: 'kitbash/kit-sheet.png',
    canvas: sheet, label: '模块化资产图', downloadable: true
  });

  await ctx.sleep(160);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S3') };
}
