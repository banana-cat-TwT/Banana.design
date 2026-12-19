/* ------------------------------------------------------------------
   S6 导出 · 动作清单、接触表、QA 与 manifest
   真实替换点：GLB 打包 / 动作库存储（provider.export）
------------------------------------------------------------------ */
import { makeCanvas, renderStill } from '../../../character/render/soft.js';
import { hashObject, sha256Hex, formatBytes } from '../../../../shared/mock/deterministic.js';
import { sampleClip } from '../../render/clips.js';
import { ATTACK_LABEL, SET_LABEL } from '../../data/copy.js';

const PHASES = {
  idle: [0.16, 0.56],
  walk: [0.06, 0.30],
  run: [0.06, 0.26],
  attack: [0.30, 0.52]
};

function contactSheet(clips, skeleton, mesh) {
  const cellW = 240;
  const cellH = 320;
  const canvas = makeCanvas(cellW * clips.length, cellH * 2 + 26);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  labelText(ctx, 'MOTION CONTACT SHEET · LOCAL PROXY', 12, 17, 'rgba(238,229,211,0.62)');
  clips.forEach((clip, col) => {
    const times = PHASES[clip.name] || [0.2, 0.5];
    times.forEach((f, row) => {
      const cell = makeCanvas(cellW, cellH);
      const pose = sampleClip(clip, clip.duration * f);
      renderStill(cell, mesh, {
        pose, skeleton, yaw: 0.78, pitch: 0.06, zoom: 1.06, background: true
      });
      ctx.drawImage(cell, col * cellW, 26 + row * cellH);
      ctx.fillStyle = 'rgba(23,19,13,0.72)';
      ctx.fillRect(col * cellW, 26 + row * cellH + cellH - 22, cellW, 22);
      ctx.fillStyle = 'rgba(238,229,211,0.85)';
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(row === 0 ? `${clip.label} · ${f.toFixed(2)}s` : `PHASE ${row + 1} · ${f.toFixed(2)}s`, col * cellW + 10, 26 + row * cellH + cellH - 8);
      if (col > 0) {
        ctx.fillStyle = 'rgba(238,229,211,0.14)';
        ctx.fillRect(col * cellW, 26, 1, cellH * 2);
      }
    });
  });

  return canvas;
}

function labelText(ctx, text, x, y, color) {
  ctx.fillStyle = color;
  ctx.font = '10px Consolas, monospace';
  ctx.fillText(text, x, y);
}

export async function runS6(ctx) {
  const clips = ctx.clips || [];
  const skeleton = ctx.skeleton;
  const mesh = ctx.mesh;
  const params = ctx.params;
  const spec = ctx.clipSpec;
  const qa = ctx.qa || { status: 'pass', checks: [] };

  ctx.log('EXPORT', `打包 ${clips.length} 个动作片段 · ${spec.rigStandard.toUpperCase()} · ${spec.fps}fps`);
  await ctx.sleep(200);

  const sheet = contactSheet(clips, skeleton, mesh);
  ctx.log('EXPORT', '生成动作接触表 · 每片段 2 个关键相位');
  await ctx.sleep(220);

  const createdAt = new Date().toISOString();
  const runShort = String(ctx.seed).padStart(10, '0').slice(-4);
  const totalFrames = clips.reduce((sum, c) => sum + c.frames.length, 0);
  const glbBytes = Math.round(mesh.tris * 46 + totalFrames * skeleton.bones.length * 16 + 24000);
  const sourceName = ctx.upstream?.summary?.name || ctx.upstream?.spec?.subject || '上游角色';

  const summary = {
    name: `${sourceName} · ${SET_LABEL[spec.set] || spec.set}`,
    clips: clips.length,
    fps: spec.fps,
    frames: totalFrames,
    bones: skeleton.bones.length,
    duration: Number(clips.reduce((sum, c) => sum + c.duration, 0).toFixed(2)),
    attack: ATTACK_LABEL[spec.attackType] || spec.attackType,
    seed: ctx.seed,
    createdAt,
    qaPass: qa.checks.filter((c) => c.status === 'pass').length,
    qaTotal: qa.checks.length,
    exportEnabled: qa.status !== 'blocker'
  };

  const clipList = clips.map((c) => ({
    name: c.name,
    label: c.label,
    duration: c.duration,
    fps: c.fps,
    frames: c.frames.length,
    loop: c.loop,
    bones: c.bones.length,
    strideCm: c.meta?.stride ? Math.round(c.meta.stride * 100) : null,
    stanceRatio: c.meta?.stance ?? null
  }));

  ctx.addArtifact({
    id: 'animation', step: 'S6', type: 'model', path: 'export/animation.glb',
    bytes: glbBytes, label: '动画 GLB'
  });
  ctx.addArtifact({
    id: 'clips', step: 'S6', type: 'json', path: 'export/clips.json',
    data: {
      schema: 'gah.clip-list/1',
      sourceAssetId: spec.sourceAssetId,
      rigStandard: spec.rigStandard,
      clips: clipList
    },
    mime: 'application/json', label: '动作清单', downloadable: true
  });
  ctx.addArtifact({
    id: 'contact-sheet', step: 'S6', type: 'image', path: 'export/contact-sheet.png',
    canvas: sheet, label: '动作接触表', downloadable: true
  });

  const manifestBody = {
    schema: 'gah.asset/1',
    assetId: `anim_${runShort}`,
    line: 'animation',
    runId: ctx.runId,
    createdAt,
    seed: ctx.seed,
    paramsHash: hashObject(params),
    spec: {
      schema: 'gah.animation-spec/1',
      sourceAssetId: spec.sourceAssetId,
      rigStandard: spec.rigStandard,
      set: spec.set,
      fps: spec.fps,
      speedScale: spec.speedScale,
      attackType: spec.attackType,
      footLock: spec.footLock,
      upperBody: spec.upperBody,
      clips: clipList
    },
    artifacts: ctx.artifacts.map((a) => ({
      id: a.id, step: a.step, type: a.type, path: a.path,
      bytes: a.bytes, hash: a.hash, downloadable: !!a.downloadable
    })),
    qa: {
      status: qa.status,
      checks: qa.checks.map((c) => ({ id: c.id, status: c.status, value: c.value, threshold: c.threshold }))
    },
    provider: { mode: 'mock', id: 'local-procedural-animation', version: '0.1.0' },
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

  ctx.manifest = manifestBody;
  ctx.summary = { ...summary, qa: qa.status };
  ctx.ui?.setResult?.({
    summary: ctx.summary,
    qa,
    contactSheet: sheet,
    manifest: manifestBody,
    clips,
    exportEnabled: summary.exportEnabled
  });

  ctx.log('EXPORT', `导出 animation.glb · ${formatBytes(glbBytes)} · clips.json · 接触表 · manifest`);
  await ctx.sleep(180);
  ctx.log('OK', `动画流水线结束 · 用时 ${(ctx.elapsed() / 1000).toFixed(1)}s`);

  return { status: qa.status === 'blocker' ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S6') };
}
