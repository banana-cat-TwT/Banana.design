/* ------------------------------------------------------------------
   S2 概念设定图 · Canvas2D 程序化三版候选 + 四视图
   真实替换点：文生图 / 多视图（provider.concept）
------------------------------------------------------------------ */
import { drawCandidates, drawConceptSheet } from '../../render/paint.js';
import { makeCanvas } from '../../render/soft.js';

function strip(canvases) {
  const w = canvases[0].width;
  const h = canvases[0].height;
  const c = makeCanvas(w * canvases.length, h);
  const ctx = c.getContext('2d');
  canvases.forEach((cv, i) => {
    ctx.drawImage(cv, i * w, 0);
    if (i > 0) {
      ctx.fillStyle = 'rgba(58,46,28,.2)';
      ctx.fillRect(i * w, 0, 1, h);
    }
  });
  return c;
}

export async function runS2(ctx) {
  const spec = ctx.spec;
  const rng = ctx.rng.fork('concept');
  ctx.log('SKETCH', '并行生成 3 版轮廓候选');
  await ctx.sleep(420);

  const { canvases, mats } = drawCandidates(spec, rng);
  const sheet = drawConceptSheet(spec, 'A', rng.fork('sheet'));

  const scores = ['A', 'B', 'C'].map((v) => ({ id: v, score: Number((8.1 + rng.next() * 0.7).toFixed(1)) }));
  const low = ctx.takeFault('concept:low');
  if (low) {
    scores[0].score = 4.0;
    ctx.log('WARN', 'CONCEPT_LOW_SCORE · 候选 A 轮廓评分 4.0 / 10，建议换候选');
  }

  if (spec.costume.complexity === 'complex' && ctx.params.G03 === 'draft') {
    ctx.log('WARN', 'CONCEPT_DETAIL_REDUCED · 草稿精度下复杂服装细节将被简化');
  }

  const selected = 'A';
  ctx.log('SKETCH', `选定候选 A · 轮廓评分 ${scores[0].score.toFixed(1)} / 10`);
  await ctx.sleep(380);

  const concept = {
    candidates: scores.map((s, i) => ({
      id: s.id,
      score: s.score,
      silhouette: ['standard', 'heavy', 'slender'][i],
      palette: { primary: mats.primary, secondary: mats.secondary, accent: mats.accent }
    })),
    selected,
    viewBox: '2048x1024',
    sheetVersion: 1
  };

  ctx.concept = { canvases, sheet, selected, scores, mats };

  ctx.addArtifact({
    id: 'concept-candidates', step: 'S2', type: 'image', path: 'concept/candidates.png',
    canvas: strip(canvases), label: '三版候选'
  });
  ctx.addArtifact({
    id: 'concept-sheet', step: 'S2', type: 'image', path: 'concept/sheet.png',
    canvas: sheet, label: '四视图拼图'
  });
  ctx.addArtifact({
    id: 'concept-json', step: 'S2', type: 'json', path: 'concept/concept.json',
    data: concept, mime: 'application/json'
  });

  ctx.ui?.setConcept?.(ctx.concept);
  ctx.log('SKETCH', `生成四视图拼图 · ${concept.viewBox.replace('x', ' × ')} · 代理图带角标`);
  await ctx.sleep(300);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S2') };
}
