/* ------------------------------------------------------------------
   S5 材质与试穿 · 材质槽、试穿图，并把视口切换到可播放状态
   真实替换点：材质烘焙 / 贴图生成 / 试穿渲染（provider.tryOnGear）
------------------------------------------------------------------ */
import { MATERIAL_LIB } from '../../render/gear.js';
import { renderTryOnSheet } from '../../render/sheet.js';
import { MATERIAL_LABEL, OUTPUT_LABEL } from '../../data/copy.js';

export async function runS5(ctx) {
  const gear = ctx.gear;
  const merged = ctx.merged;
  const skeleton = ctx.skeleton;
  const spec = ctx.equipSpec;
  if (!gear || !merged) {
    ctx.log('ERR', 'GEAR_MISSING · 缺少白模产物');
    throw new Error('缺少白模产物');
  }
  const mat = MATERIAL_LIB[spec.material] || MATERIAL_LIB.steel;
  ctx.log('TEXTURE', `主材质 ${MATERIAL_LABEL[spec.material]} · 粗糙度 ${mat.rough.toFixed(2)} · 金属度 ${mat.metal.toFixed(2)}`);
  await ctx.sleep(220);

  const sheet = {
    schema: 'gah.equip-materials/1',
    primary: { id: spec.material, label: mat.label, color: mat.color, roughness: mat.rough, metallic: mat.metal },
    parts: gear.parts.map((p) => ({
      id: p.id,
      material: spec.material,
      color: p.color,
      roughness: p.rough,
      metallic: p.metal
    })),
    textureSize: 2048,
    platform: ctx.params.G05 || 'pc'
  };
  ctx.materialSheet = sheet;
  ctx.addArtifact({
    id: 'material-sheet', step: 'S5', type: 'json', path: 'texture/material-sheet.json',
    data: sheet, mime: 'application/json', label: '材质槽清单'
  });
  ctx.log('TEXTURE', `材质槽 ${sheet.parts.length} 个 · 贴图 2K · 平台 ${sheet.platform.toUpperCase()}`);
  await ctx.sleep(220);

  const tryOn = renderTryOnSheet(merged, skeleton, ctx.clips || [], spec);
  ctx.addArtifact({
    id: 'try-on-sheet', step: 'S5', type: 'image', path: 'preview/try-on-sheet.png',
    canvas: tryOn, label: '试穿图', downloadable: true
  });
  ctx.ui?.setTryOn?.({ gear, merged, sheet, canvas: tryOn });
  ctx.log('TEXTURE', `试穿图已生成 · ${(ctx.clips || []).map((c) => c.name).join(' / ') || 'idle'} · 默认展示 ${OUTPUT_LABEL[spec.output]}`);
  await ctx.sleep(200);

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S5') };
}
