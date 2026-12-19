/* ------------------------------------------------------------------
   S2 布局灰盒 · 场地、墙体 / 地形与结构模块
   真实替换点：布局求解 / 灰盒预演（provider.layoutScene）
------------------------------------------------------------------ */
import { buildEnvironment } from '../../render/layout.js';
import { renderGreyboxSheet } from '../../render/shots.js';
import { shotCamera } from '../../render/stage.js';
import { TYPE_META } from '../../data/palette.js';
import { SHOT_LABEL } from '../../data/copy.js';

function previewCharacter(ctx) {
  if (!ctx.character?.mesh) return null;
  return {
    mesh: ctx.character.mesh,
    skeleton: ctx.character.skeleton,
    clip: ctx.character.clips?.find((c) => c.name === ctx.character.clipName) || ctx.character.clips?.[0] || null
  };
}

export async function runS2(ctx) {
  const spec = ctx.sceneSpec;
  const meta = TYPE_META[spec.type] || TYPE_META.outdoor;
  ctx.log('GREYBOX', `生成 ${meta.space} · ${meta.surface} · 结构模块按 1 m 网格对齐`);
  await ctx.sleep(200);

  const env = buildEnvironment({ spec, seed: ctx.seed, stage: 'greybox', upstream: ctx.upstream });
  ctx.env = env;
  const structureModules = new Set(env.mesh.parts.filter((p) => p.kind === 'structure').map((p) => p.module));
  ctx.log('GREYBOX', `灰盒完成 · ${env.mesh.tris} tris / ${env.mesh.vertexCount} 顶点 · 结构分段 ${structureModules.size} 类`);
  await ctx.sleep(180);
  ctx.log('GREYBOX', `场地 ${env.metrics.footprintM} m · 面积 ${env.metrics.areaM2} m² · 角色锚点位于原点，朝向 +Z`);
  ctx.log('GREYBOX', `镜头预设 ${SHOT_LABEL[spec.shot]} · 相机距离 ${shotCamera(spec, spec.shot).dist.toFixed(1)} m`);

  const camera = shotCamera(spec, spec.shot, { aspect: 320 / 372 });
  ctx.ui?.setEnv?.(env, { stage: 'greybox' });
  ctx.ui?.setCamera?.(camera, spec.shot);

  const layout = {
    schema: 'gah.scene-layout/1',
    type: spec.type,
    space: meta.space,
    surface: meta.surface,
    footprint: { w: env.metrics.footprintM, d: env.metrics.footprintM },
    heightM: env.metrics.heightM,
    ground: 'y = 0（中心 4 m 压平）',
    tris: env.mesh.tris,
    vertices: env.mesh.vertexCount,
    structureModules: ['floor_tile', 'wall_panel', 'roof_beam', 'terrain_grid', 'hill_backdrop'],
    anchors: env.anchors
  };
  ctx.addArtifact({
    id: 'greybox-layout', step: 'S2', type: 'json', path: 'layout/greybox-layout.json',
    data: layout, mime: 'application/json', label: '灰盒布局'
  });

  const sheet = renderGreyboxSheet({
    env, spec, character: previewCharacter(ctx), cameras: [
      { yaw: 0.42, pitch: 0.12, title: 'FRONT 3/4' },
      { yaw: Math.PI / 2 + 0.2, pitch: 0.12, title: 'SIDE' },
      { yaw: Math.PI - 0.38, pitch: 0.16, title: 'BACK 3/4' }
    ]
  });
  ctx.addArtifact({
    id: 'greybox-sheet', step: 'S2', type: 'image', path: 'layout/greybox-sheet.png',
    canvas: sheet, label: '灰盒三视图', downloadable: true
  });

  ctx.log('GREYBOX', '灰盒三视图已生成 · 比例与角色尺度同一套单位（1 单位 = 1 m）');
  await ctx.sleep(160);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S2') };
}
