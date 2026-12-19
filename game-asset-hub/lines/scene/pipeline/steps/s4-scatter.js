/* ------------------------------------------------------------------
   S4 地形与植被散布 · 地形细节、草簇与灌木补密
   真实替换点：地形细分 / 植被散布（provider.scatterScene）
------------------------------------------------------------------ */
import { buildEnvironment, terrainAt } from '../../render/layout.js';
import { lightRig, shotCamera } from '../../render/stage.js';
import { renderStill } from '../../render/shots.js';

export async function runS4(ctx) {
  const spec = ctx.sceneSpec;
  const indoor = spec.type === 'indoor';
  ctx.log('SCATTER', indoor
    ? '室内：地毯与地面杂物补密，保持通行区域净空'
    : `地形起伏 ±${(Number(spec.heightM) * 0.26).toFixed(2)} m · 草簇与灌木按密度散布`);
  await ctx.sleep(200);

  const env = buildEnvironment({ spec, seed: ctx.seed, stage: 'scatter', upstream: ctx.upstream });
  ctx.env = env;
  ctx.log('SCATTER', `散布完成 · 场景总计 ${env.mesh.tris} tris · ${env.metrics.propCount} 件道具 / 锚点`);
  await ctx.sleep(160);

  const scatterModules = Object.entries(env.modules)
    .filter(([id]) => ['veg_grass', 'veg_bush', 'deco_clutter'].includes(id))
    .map(([module, count]) => ({ module, count }));

  const report = {
    schema: 'gah.scene-scatter/1',
    type: spec.type,
    terrain: indoor
      ? { mode: 'flat', amplitudeM: 0 }
      : { mode: 'rolling', amplitudeM: Number((Number(spec.heightM) * 0.26).toFixed(2)), flattenRadiusM: 2.2 },
    scatterModules,
    anchors: env.anchors,
    metrics: env.metrics,
    samples: [
      { at: [0, 0], y: terrainAt(spec, 0, 0) },
      { at: [Number(spec.scaleM) / 3, 0], y: terrainAt(spec, Number(spec.scaleM) / 3, 0) },
      { at: [0, -Number(spec.scaleM) / 3], y: terrainAt(spec, 0, -Number(spec.scaleM) / 3) }
    ]
  };
  ctx.addArtifact({
    id: 'scatter-report', step: 'S4', type: 'json', path: 'terrain/scatter-report.json',
    data: report, mime: 'application/json', label: '散布报告', downloadable: true
  });

  ctx.ui?.setEnv?.(env, { stage: 'scatter' });

  const camera = shotCamera(spec, spec.shot, { aspect: 640 / 420 });
  ctx.camera = camera;
  const still = renderStill(env, spec, ctx.character?.mesh ? {
    mesh: ctx.character.mesh, skeleton: ctx.character.skeleton,
    clip: ctx.character.clips?.find((c) => c.name === ctx.character.clipName) || ctx.character.clips?.[0] || null
  } : null, camera, lightRig(spec));
  ctx.addArtifact({
    id: 'scene-preview', step: 'S4', type: 'image', path: 'preview/scene-preview.png',
    canvas: still, label: '组合预览', downloadable: true
  });

  ctx.log('SCATTER', env.anchors.character?.hasCharacter
    ? '组合预览已生成 · 角色 / 装备已摆入场景，可与道具比对尺度'
    : '组合预览已生成 · 当前只有环境，没有角色');
  await ctx.sleep(150);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S4') };
}
