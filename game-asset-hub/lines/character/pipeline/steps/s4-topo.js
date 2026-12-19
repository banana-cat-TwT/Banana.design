/* ------------------------------------------------------------------
   S4 拓扑与 UV · 低模派生、UV 布局、拓扑报告
   真实替换点：自动拓扑 + UV 打包（provider.retopo）
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import { buildMesh, meshStats } from '../../render/humanoid.js';
import { drawUvLayout } from '../../render/paint.js';

export async function runS4(ctx) {
  const spec = ctx.spec;
  const skeleton = ctx.skeleton;
  const params = ctx.params;
  let budget = Math.max(3000, Math.min(40000, Number(params.C16) || 15000));

  if (params.G05 === 'mobile' && budget > 15000) {
    budget = 15000;
    ctx.log('TOPO', 'TOPO_BUDGET_CLAMPED · 移动平台面数上限 15k，已钳制');
  }
  if (spec.bodyType === 'chibi' && budget > 8000) {
    budget = 8000;
    ctx.log('TOPO', 'TOPO_BUDGET_CLAMPED · Q版面数上限 8k，已钳制');
  }
  if (params.G03 === 'draft' && spec.costume.complexity === 'complex' && budget < 8000) {
    budget = 8000;
    ctx.log('WARN', 'TOPO_BUDGET_TOO_LOW · 复杂服装与草稿精度冲突，预算提升到 8k');
  }
  spec.budgetTris = budget;

  ctx.log('TOPO', '焊接顶点 · 重排肩肘髋膝环线');
  await ctx.sleep(360);

  const mesh = buildMesh(spec, skeleton, 'game');
  mesh.budget = budget;
  const stats = meshStats(mesh);
  stats.texelDensityPxPerCm = Number(((Number(params.G04) || 2048) / (spec.heightCm * 0.88)).toFixed(1));
  stats.tris = mesh.tris;
  stats.quads = Math.round(mesh.tris * 0.62);

  const nonManifold = ctx.takeFault('topo:nonmanifold');
  if (nonManifold) {
    stats.nonManifold = 3;
    stats.degenerate = 0;
    ctx.log('ERR', 'TOPO_NON_MANIFOLD · 检测到 3 条非流形边，S5 已阻断');
  }

  ctx.log('UV', `展开 ${stats.islands} 个 UV 岛 · 打包率 ${Math.round(stats.packingEfficiency * 100)}% · 贴图密度 ${stats.texelDensityPxPerCm} px/cm`);
  await ctx.sleep(320);

  const uvCanvas = drawUvLayout(spec, 900);
  ctx.log('TOPO', `三角面 ${fmt(stats.tris)} · 四边面 ${fmt(stats.quads)} · 贴图密度一致性检查通过`);
  await ctx.sleep(240);

  ctx.gameMesh = mesh;
  ctx.topology = stats;
  ctx.ui?.setTopo?.({ mesh, stats, uvCanvas, budget });

  ctx.addArtifact({
    id: 'game-mesh', step: 'S4', type: 'model', path: 'mesh/game-mesh.glb',
    bytes: Math.round(mesh.tris * 142 + 18000), label: '游戏网格'
  });
  ctx.addArtifact({
    id: 'topology', step: 'S4', type: 'json', path: 'mesh/topology.json',
    data: stats, mime: 'application/json'
  });
  ctx.addArtifact({
    id: 'uv-layout', step: 'S4', type: 'image', path: 'mesh/uv-layout.png',
    canvas: uvCanvas, label: 'UV 布局'
  });

  if (stats.nonManifold > 0) {
    throw new BlockedError({
      code: 'TOPO_NON_MANIFOLD',
      message: '拓扑存在 3 条非流形边，自动焊接一次后仍未消除。重跑 S4 可复用 S1–S3 产物。',
      stepId: 'S4',
      resumeStep: 3,
      actions: [{ id: 'retry-step', label: '重跑 S4' }]
    });
  }

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S4') };
}

function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
