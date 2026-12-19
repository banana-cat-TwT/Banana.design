/* ------------------------------------------------------------------
   S2 装备造型与白模 · 生成体块并挂到绑定骨骼上
   真实替换点：程序化 / 模型库建模（provider.modelGear）
------------------------------------------------------------------ */
import { buildGear, mergeMeshes } from '../../render/gear.js';
import { renderBlockoutSheet } from '../../render/sheet.js';
import { SLOT_LABEL } from '../../data/copy.js';

export async function runS2(ctx) {
  const skeleton = ctx.skeleton;
  const body = ctx.bodyMesh;
  if (!skeleton || !body) {
    ctx.log('ERR', 'RIG_MISSING · 缺少角色骨架或身体网格');
    throw new Error('缺少角色骨架或身体网格');
  }
  const spec = ctx.equipSpec;

  ctx.log('BLOCKOUT', `开始生成 ${spec.slots.map((s) => SLOT_LABEL[s]).join(' / ')} · 松紧 ${spec.fit.toFixed(2)}×`);
  await ctx.sleep(220);

  const gear = buildGear({ skeleton, params: ctx.params });
  ctx.log('BLOCKOUT', `体块完成 · ${gear.parts.length} 个部件 · ${gear.mesh.tris} tris · ${gear.mesh.vertexCount} 顶点`);
  await ctx.sleep(240);

  const merged = mergeMeshes(body, gear.mesh);
  ctx.ui?.setGear?.({ gear, merged, mode: 'blockout' });

  const blockout = {
    schema: 'gah.gear-blockout/1',
    parts: gear.parts.map((p) => ({
      id: p.id,
      label: p.label,
      slot: p.slot,
      socket: p.socket,
      bone: p.bone,
      tris: p.tris,
      vertices: p.vertexCount,
      offsetCm: 0,
      material: ctx.params.E03 || 'steel'
    })),
    tris: gear.mesh.tris,
    vertices: gear.mesh.vertexCount,
    coverage: gear.coverage,
    style: gear.style
  };

  ctx.addArtifact({
    id: 'gear-blockout', step: 'S2', type: 'json', path: 'model/gear-blockout.json',
    data: blockout, mime: 'application/json', label: '装备白模清单'
  });

  const sheet = renderBlockoutSheet(merged, skeleton, ctx.clips?.[0]);
  ctx.addArtifact({
    id: 'blockout-sheet', step: 'S2', type: 'image', path: 'model/gear-blockout.png',
    canvas: sheet, label: '白模三视图', downloadable: true
  });

  ctx.gear = gear;
  ctx.merged = merged;
  ctx.log('BLOCKOUT', `白模三视图已生成 · 挂点 ${gear.sockets.map((s) => s.socket).join(', ')}`);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S2') };
}
