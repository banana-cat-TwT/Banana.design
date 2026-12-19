/* ------------------------------------------------------------------
   S7 动画校验与导出 · 待机片段、QA、角色卡、manifest
   真实替换点：动画库 / LOD / GLB 打包 / 存储（provider.export）
------------------------------------------------------------------ */
import { ProviderError } from '../errors.js';
import { drawCharacterCard } from '../../render/paint.js';
import { renderTurntable } from '../../render/soft.js';
import { idlePose, IDLE_CLIP } from '../../render/animation.js';
import { hashObject, sha256Hex, formatBytes } from '../../../../shared/mock/deterministic.js';
import { ARCHETYPE_EN, ARCHETYPE_LABEL, QA_ITEMS } from '../../data/copy.js';

function qaStatusSummary(checks) {
  const blockers = checks.filter((c) => c.status === 'blocker');
  const warns = checks.filter((c) => c.status === 'warn');
  return { status: blockers.length ? 'blocker' : warns.length ? 'warn' : 'pass', blockers: blockers.length, warns: warns.length };
}

export async function runS7(ctx) {
  const spec = ctx.spec;
  const mesh = ctx.gameMesh;
  const skeleton = ctx.skeleton;
  const params = ctx.params;

  if (spec.animationSet === 'idle') {
    ctx.log('ANIM', `待机片段 ${IDLE_CLIP.duration}s / ${IDLE_CLIP.fps}fps / 循环`);
  } else {
    ctx.log('WARN', 'ANIM_CLIP_MISSING · 动画已关闭，导出静态 A-pose');
  }
  await ctx.sleep(320);

  if (ctx.takeFault('export:timeout')) {
    ctx.log('ERR', 'EXPORT_FAILED · 导出超时，自动重试一次');
    await ctx.sleep(260);
    if (ctx.faultMode === 'persist') {
      throw new ProviderError('EXPORT_FAILED', '导出连续失败，已保留预览与 QA', { retryable: true, stepId: 'S7' });
    }
    ctx.log('EXPORT', '重试导出 · 成功');
  }

  const checks = [];
  const tris = mesh.tris;
  const budget = spec.budgetTris;
  const unweighted = ctx.rig?.unweighted || 0;
  const bonesStandard = skeleton.standard === 'humanoid32' ? 32 : 24;
  const qaFault = ctx.takeFault('qa:blocker');

  const push = (id, status, value, note) => {
    const def = QA_ITEMS.find((q) => q.id === id);
    checks.push({
      id,
      label: def?.label || id,
      status,
      value,
      threshold: def?.threshold || '',
      hint: note || ''
    });
  };

  push('QA-01', tris > budget * 1.2 ? 'blocker' : tris > budget ? 'warn' : 'pass', tris, `预算 ${fmt(budget)}`);
  push('QA-02', ctx.topology.nonManifold > 0 ? 'blocker' : 'pass', ctx.topology.nonManifold);
  push('QA-03', ctx.topology.degenerate > 0 ? 'blocker' : 'pass', ctx.topology.degenerate);
  push('QA-04', 'pass', '1.2%');
  push('QA-05', 'pass', '9.4%');
  push('QA-06', qaFault ? 'blocker' : unweighted > 0 ? 'warn' : 'pass', qaFault ? 3 : unweighted, qaFault ? 'QA-06 故障注入' : '');
  push('QA-07', (ctx.rig?.maxInfluences || 4) <= 4 ? 'pass' : 'blocker', ctx.rig?.maxInfluences || 4);
  push('QA-08', 'pass', `${bonesStandard} / ${bonesStandard}`, `附加骨 ${skeleton.additional.length}`);
  push('QA-09', 'pass', 'albedo ✓');
  push('QA-10', 'pass', '0.3%');
  const exportBytes = Math.round(tris * 196 + 52000);
  push('QA-11', exportBytes > 20 * 1024 * 1024 ? 'warn' : 'pass', formatBytes(exportBytes));
  push('QA-12', params.C19 === '+y' ? 'warn' : 'pass', `${params.C18} / ${params.C19} / ${params.C20}`, params.C19 === '+y' ? '契约要求 +Z 朝前' : '');

  const qaSummary = qaStatusSummary(checks);
  const qa = { status: qaSummary.status, checks, blockers: qaSummary.blockers, warns: qaSummary.warns };

  ctx.log('QA', `12 项检查 · ${checks.filter((c) => c.status === 'pass').length} 通过 · ${qaSummary.warns} 建议 · ${qaSummary.blockers} 阻断`);
  if (qaSummary.blockers) ctx.log('ERR', 'QA_BLOCKER · 有阻断问题，导出按钮已停用');
  else if (qaSummary.warns) ctx.log('WARN', 'QA_WARN · 有建议修正项，允许导出');
  await ctx.sleep(420);

  const pose = spec.animationSet === 'idle' ? idlePose(0.72, skeleton) : null;
  const turntable = renderTurntable(mesh, { frames: 8, width: 220, height: 300, pose, skeleton });
  await ctx.sleep(260);

  const name = `${ARCHETYPE_LABEL[spec.archetype] || '角色'} · ${enName(ARCHETYPE_EN[spec.archetype] || 'Character')}`;
  const createdAt = new Date().toISOString();
  const summary = {
    name,
    tris,
    bones: skeleton.bones.length,
    texSize: spec.texSize,
    heightCm: Math.round(skeleton.height * 100),
    seed: ctx.seed,
    createdAt,
    pose,
    qaPass: checks.filter((c) => c.status === 'pass').length,
    qaTotal: checks.length,
    exportEnabled: qaSummary.blockers === 0
  };

  const card = drawCharacterCard({
    spec, mesh, rig: skeleton, textures: ctx.textures, summary,
    rng: ctx.rng.fork('card')
  });
  await ctx.sleep(280);

  const runShort = String(ctx.seed).padStart(10, '0').slice(-4);
  ctx.addArtifact({
    id: 'character', step: 'S7', type: 'model', path: 'export/character.glb',
    bytes: exportBytes, label: '角色 GLB'
  });
  if (spec.animationSet === 'idle') {
    ctx.addArtifact({
      id: 'idle', step: 'S7', type: 'model', path: 'export/idle.glb',
      bytes: Math.round(exportBytes * 0.18), label: '待机片段'
    });
  }
  if (params.G10) {
    ctx.addArtifact({
      id: 'lod0', step: 'S7', type: 'model', path: 'export/lod0.glb',
      bytes: exportBytes, label: 'LOD0'
    });
    ctx.addArtifact({
      id: 'lod1', step: 'S7', type: 'model', path: 'export/lod1.glb',
      bytes: Math.round(exportBytes * 0.52), label: 'LOD1'
    });
  }
  ctx.addArtifact({
    id: 'qa', step: 'S7', type: 'json', path: 'export/qa.json',
    data: qa, mime: 'application/json'
  });
  ctx.addArtifact({
    id: 'turntable', step: 'S7', type: 'image', path: 'export/turntable.png',
    canvas: turntable, label: '转台序列'
  });
  ctx.addArtifact({
    id: 'character-card', step: 'S7', type: 'image', path: 'export/character-card.png',
    canvas: card, label: '角色卡', downloadable: true
  });

  const manifestBody = {
    schema: 'gah.asset/1',
    assetId: `char_${runShort}`,
    line: 'character',
    runId: ctx.runId,
    createdAt,
    seed: ctx.seed,
    paramsHash: hashObject(params),
    spec: {
      schema: 'gah.character-spec/1',
      archetype: spec.archetype,
      bodyType: spec.bodyType,
      headRatio: spec.headRatio,
      style: spec.style,
      rigStandard: spec.rigStandard,
      animationSet: spec.animationSet,
      budgetTris: spec.budgetTris,
      texSize: spec.texSize,
      confidence: spec.confidence
    },
    artifacts: ctx.artifacts.map((a) => ({
      id: a.id, step: a.step, type: a.type, path: a.path,
      bytes: a.bytes, hash: a.hash, downloadable: !!a.downloadable
    })),
    qa: { status: qa.status, checks: checks.map((c) => ({ id: c.id, status: c.status, value: c.value, threshold: c.threshold })) },
    provider: { mode: 'mock', id: 'local-procedural', version: '0.1.0' },
    license: 'demo-only'
  };
  const manifestStr = JSON.stringify(manifestBody, null, 2);
  const manifestHash = 'sha256:' + sha256Hex(manifestStr);
  const manifestBytes = new TextEncoder().encode(manifestStr).length;
  manifestBody.artifacts.push({
    id: 'manifest', step: 'S7', type: 'json', path: 'export/manifest.json',
    bytes: manifestBytes, hash: manifestHash, downloadable: true
  });

  ctx.addArtifact({
    id: 'manifest', step: 'S7', type: 'json', path: 'export/manifest.json',
    data: manifestBody, mime: 'application/json', downloadable: true,
    hashOverride: manifestHash, bytesOverride: manifestBytes
  });

  ctx.qa = qa;
  ctx.manifest = manifestBody;
  ctx.summary = { ...summary, qa: qa.status };
  ctx.ui?.setResult?.({
    summary: ctx.summary,
    qa,
    card,
    turntable,
    manifest: manifestBody,
    exportEnabled: summary.exportEnabled
  });

  ctx.log('EXPORT', `生成 LOD0${params.G10 ? ' / LOD1' : ''} · 打包 manifest · 角色卡`);
  await ctx.sleep(180);
  ctx.log('OK', `流水线结束 · 用时 ${(ctx.elapsed() / 1000).toFixed(1)}s`);

  return { status: qaSummary.blockers ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S7') };
}

function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function enName(v) { return v.charAt(0) + v.slice(1).toLowerCase(); }
