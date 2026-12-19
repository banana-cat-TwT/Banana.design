/* ------------------------------------------------------------------
   S6 QA 与导出 · 序列帧图集、帧数据、参数清单与 manifest
   真实替换点：图集上传 / 引擎资源入库（provider.export）
------------------------------------------------------------------ */
import { FX_META, QA_ITEMS, OUTPUT_LABEL } from '../../data/copy.js';
import { seamDelta, sampleCurve } from '../../render/atlas.js';
import { hashObject, sha256Hex, formatBytes } from '../../../../shared/mock/deterministic.js';

function check(id, status, value) {
  const def = QA_ITEMS.find((q) => q.id === id) || { label: id, threshold: '' };
  return { id, label: def.label, status, value, threshold: def.threshold, hint: def.hint };
}

function buildQa(ctx) {
  const spec = ctx.fxSpec;
  const plan = ctx.plan;
  const checks = [];
  const frames = ctx.frameData?.frames?.length || 0;

  checks.push(check('QA-F01', frames === plan.frames && ctx.frames?.length === plan.frames ? 'pass' : 'blocker', `${frames} / ${plan.frames}`));

  const cell = spec.budget.cell;
  const cellStatus = cell >= 256 ? 'pass' : cell >= 128 ? 'warn' : 'blocker';
  checks.push(check('QA-F02', cellStatus, `${spec.budget.cols}×${spec.budget.rows} · 单格 ${cell}px`));

  if (plan.loop) {
    const delta = seamDelta(plan) || 0;
    const pct = delta * 100;
    checks.push(check('QA-F03', pct <= 2 ? 'pass' : pct <= 5 ? 'warn' : 'blocker', `${pct.toFixed(2)}%`));
  } else {
    checks.push(check('QA-F03', 'pass', '单次播放'));
  }

  checks.push(check('QA-F04', plan.count <= 320 ? 'pass' : 'warn', `${plan.count} 粒子`));

  const start = sampleCurve(plan.sizeCurve, 0);
  const peak = Math.max(...plan.sizeCurve.map((p) => p.v));
  const end = sampleCurve(plan.sizeCurve, 1);
  // 烟雾属于扩散型，允许消亡尺寸大于出生；其余类型要求出生大、消亡小
  const sizeOk = plan.type === 'smoke' ? end > start * 0.8 : end < peak && peak >= start;
  checks.push(check('QA-F05', sizeOk ? 'pass' : 'warn', `${start.toFixed(2)} → ${peak.toFixed(2)} → ${end.toFixed(2)}`));

  const stops = plan.colorGradient;
  const ordered = stops.every((s, i) => i === 0 || s.t > stops[i - 1].t);
  checks.push(check('QA-F06', ordered && stops.length === 4 ? 'pass' : 'warn', `${stops.length} 站 · ${stops[0].color} → ${stops[stops.length - 1].color}`));

  const hasChar = !!spec.upstream.character;
  const hasItem = !!spec.upstream.item;
  checks.push(check('QA-F07', hasChar || hasItem ? 'pass' : 'blocker', [hasChar ? '角色' : '', hasItem ? '物品' : ''].filter(Boolean).join(' + ') || '无'));

  const ids = new Set(ctx.artifacts.map((a) => a.id));
  const exportOk = ['atlas', 'frames', 'fx-parameters'].every((id) => ids.has(id));
  checks.push(check('QA-F08', exportOk ? 'pass' : 'blocker', exportOk ? '图集 / 帧数据 / 参数清单 / manifest' : '缺件'));

  const blockers = checks.filter((c) => c.status === 'blocker').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  return {
    status: blockers ? 'blocker' : warns ? 'warn' : 'pass',
    blockers,
    warns,
    checks
  };
}

export async function runS6(ctx) {
  const spec = ctx.fxSpec;
  const plan = ctx.plan;
  const meta = FX_META[spec.type];
  const atlas = ctx.atlas;
  const frameData = ctx.frameData;
  const qa = buildQa(ctx);

  ctx.log('QA', `${qa.checks.filter((c) => c.status === 'pass').length}/${qa.checks.length} 通过 · ${qa.blockers} 阻断 · ${qa.warns} 建议`);
  await ctx.sleep(180);

  const createdAt = new Date().toISOString();
  const runShort = String(ctx.seed).padStart(10, '0').slice(-4);
  const sourceName = spec.upstream.character?.name || spec.upstream.item?.name || '独立';
  const summary = {
    name: `${sourceName} · ${meta.label}`,
    type: spec.type,
    label: meta.label,
    output: spec.output,
    outputLabel: OUTPUT_LABEL[spec.output],
    particles: plan.count,
    frames: plan.frames,
    fps: plan.fps,
    duration: plan.duration,
    atlas: `${atlas.width}×${atlas.height}`,
    cell: spec.budget.cell,
    blend: plan.blend,
    seed: ctx.seed,
    createdAt,
    qaPass: qa.checks.filter((c) => c.status === 'pass').length,
    qaTotal: qa.checks.length,
    exportEnabled: qa.status !== 'blocker'
  };

  const manifestBody = {
    schema: 'gah.asset/1',
    assetId: `fx_${runShort}`,
    line: 'fx',
    runId: ctx.runId,
    createdAt,
    seed: ctx.seed,
    paramsHash: hashObject(ctx.params),
    spec: {
      schema: 'gah.fx-spec/1',
      type: spec.type,
      output: spec.output,
      loop: spec.loop,
      anchor: spec.anchor,
      budget: spec.budget,
      upstream: spec.upstream,
      atlas: frameData?.image,
      atlasFile: 'atlas/fx-atlas.png',
      frameData: 'atlas/frames.json',
      parameterSheet: 'spec/fx-parameters.json',
      engineHint: ctx.sheet?.engineHint
    },
    artifacts: ctx.artifacts.map((a) => ({
      id: a.id, step: a.step, type: a.type, path: a.path,
      bytes: a.bytes, hash: a.hash, downloadable: !!a.downloadable
    })),
    qa: {
      status: qa.status,
      checks: qa.checks.map((c) => ({ id: c.id, status: c.status, value: c.value, threshold: c.threshold }))
    },
    provider: { mode: 'mock', id: 'local-procedural-fx', version: '0.1.0' },
    license: 'demo-only'
  };

  const manifestStr = JSON.stringify(manifestBody, null, 2);
  const manifestHash = 'sha256:' + sha256Hex(manifestStr);
  const manifestBytes = new TextEncoder().encode(manifestStr).length;
  manifestBody.artifacts.push({
    id: 'manifest', step: 'S6', type: 'json', path: 'export/manifest.json',
    bytes: manifestBytes, hash: manifestHash, downloadable: true
  });

  ctx.addArtifact({
    id: 'manifest', step: 'S6', type: 'json', path: 'export/manifest.json',
    data: manifestBody, mime: 'application/json', downloadable: true,
    hashOverride: manifestHash, bytesOverride: manifestBytes
  });

  ctx.qa = qa;
  ctx.summary = { ...summary, qa: qa.status };
  ctx.manifest = manifestBody;
  ctx.ui?.setResult?.({
    summary: ctx.summary,
    qa,
    sheet: ctx.sheet,
    atlas,
    frameData,
    frames: ctx.frames,
    plan,
    exportEnabled: summary.exportEnabled
  });

  ctx.log('EXPORT', `导出 fx-atlas.png · ${formatBytes(atlas.width * atlas.height * 0.06 + 6400)} · frames.json · 参数清单 · manifest`);
  await ctx.sleep(150);
  ctx.log('OK', `特效流水线结束 · 用时 ${(ctx.elapsed() / 1000).toFixed(1)}s`);

  return { status: qa.status === 'blocker' ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S6') };
}
