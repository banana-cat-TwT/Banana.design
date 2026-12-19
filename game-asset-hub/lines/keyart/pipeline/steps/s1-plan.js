/* ------------------------------------------------------------------
   S1 素材清点与段落规划
   核心素材缺失直接阻断：明确缺哪一段、去跑哪条线，不拿别的素材硬凑。
   真实替换点：provider.parseStoryboard
------------------------------------------------------------------ */
import { planFilm, deriveTitle, materialState, coreMissing, describeMissing } from '../../data/plan.js';
import { applyOutfitPlan } from '../../data/outfits.js';
import { TEMPLATES, MATERIAL_LABEL, GUIDE } from '../../data/templates.js';
import { BlockedError } from '../errors.js';

export async function runS1(ctx) {
  const template = TEMPLATES[ctx.params.K01] || TEMPLATES.showcase;
  const mats = materialState(ctx.upstream);
  ctx.log('SYS', `模板 ${template.no} · ${template.label} · 种子 ${ctx.seed} · 上游 ${ctx.upstreamLabel || '无'}`);
  ctx.log('SYS', '宣传图任务已接收 · 先清点素材，再排段落');

  const have = Object.keys(mats).filter((k) => mats[k]).map((k) => MATERIAL_LABEL[k]);
  const lack = Object.keys(mats).filter((k) => !mats[k]).map((k) => MATERIAL_LABEL[k]);
  ctx.log('MANIFEST', `已接入 ${have.length ? have.join(' / ') : '无'}${lack.length ? ` · 未接入 ${lack.join(' / ')}` : ''}`);
  await ctx.sleep(160);

  const title = deriveTitle(ctx.prompt, ctx.upstream, template);
  ctx.title = title;

  const missingCore = coreMissing(template.id, ctx.upstream);
  if (missingCore.length) {
    const text = `${template.label}需要${missingCore.map((m) => MATERIAL_LABEL[m.id]).join(' / ')}素材才能成片`;
    const hint = missingCore.map((m) => `去跑${GUIDE[m.id].label}`).join(' / ');
    ctx.log('WARN', `UPSTREAM_MISSING · ${text}；${hint}`);
    ctx.block({
      code: 'UPSTREAM_MISSING',
      text,
      hint,
      goLine: missingCore[0].line,
      missing: missingCore.map((m) => ({ id: m.id, label: MATERIAL_LABEL[m.id], guide: GUIDE[m.id].label, line: m.line }))
    });
    throw new BlockedError({ code: 'UPSTREAM_MISSING', message: text });
  }

  const plan = planFilm({
    templateId: template.id,
    duration: Number(ctx.params.K02) || 18,
    pacingId: ctx.params.K03 || 'standard',
    params: ctx.params,
    seed: ctx.seed,
    upstream: ctx.upstream,
    title,
    prompt: ctx.prompt
  });

  if (!plan.ok) {
    ctx.log('WARN', `UPSTREAM_MISSING · ${describeMissing(plan)}`);
    ctx.block({
      code: 'UPSTREAM_MISSING',
      text: '素材不足，无法排出完整分镜',
      hint: describeMissing(plan),
      goLine: plan.missing[0]?.line,
      missing: plan.missing.map((m) => ({ id: m.id, label: MATERIAL_LABEL[m.id], guide: m.label, line: m.line }))
    });
    throw new BlockedError({ code: 'UPSTREAM_MISSING', message: '素材不足' });
  }

  // 套装编排：段落 → 套装 → 镜头，与界面预览同一套规则
  const outfits = (ctx.cast?.outfits || []).map((o) => ({ id: o.id, name: o.name }));
  const { explicitMissing } = applyOutfitPlan(plan, {
    outfits,
    outfitBySegment: ctx.outfitBySegment || {},
    characters: ctx.cast?.characters || {},
    fallbackCharacter: ctx.cast?.character || null,
    scene: ctx.upstream?.scene || null,
    k10: ctx.params.K10
  });
  if (explicitMissing) {
    const name = outfits.find((o) => o.id === explicitMissing)?.name || '指定套装';
    const text = `指定的套装「${name}」不在装备线产物里，不能用别的套装顶替`;
    ctx.log('WARN', `OUTFIT_MISSING · ${text}；去装备线补这套，或把「默认套装」改回自动`);
    ctx.block({
      code: 'OUTFIT_MISSING',
      text,
      hint: '去跑装备 / 换装线补这套，或把默认套装改回自动',
      goLine: 'equipment',
      missing: [{ id: 'equipment', label: MATERIAL_LABEL.equipment, guide: GUIDE.equipment.label, line: 'equipment' }]
    });
    throw new BlockedError({ code: 'OUTFIT_MISSING', message: text });
  }
  const usedOutfits = [...new Set(Object.values(plan.outfitBySegment || {}).filter(Boolean))];
  if (usedOutfits.length) {
    ctx.log('PLAN', `套装 ${usedOutfits.length} 套 · ${plan.segments.map((seg) => `${seg.label}→${outfits.find((o) => o.id === plan.outfitBySegment[seg.id])?.name || '—'}`).join(' · ')}`);
  }

  ctx.plan = plan;
  ctx.log('PLAN', `片名「${title}」 · ${plan.duration.toFixed(1)}s · ${plan.shots.length} 镜 · ${plan.segments.length} 段`);
  await ctx.sleep(180);
  plan.segments.forEach((seg) => {
    const shots = plan.shots.filter((s) => seg.shots.includes(s.id));
    ctx.log('PLAN', `段落 ${seg.id} ${seg.label} · ${seg.start.toFixed(1)}–${seg.end.toFixed(1)}s · ${shots.map((s) => s.label).join(' / ')}`);
  });
  plan.warnings.forEach((w) => ctx.log('WARN', `PLAN_ADJUSTED · ${w}`));
  if (plan.missing.length) {
    plan.missing.forEach((m) => ctx.log('WARN', `MATERIAL_SHORT · ${m.message}`));
  }
  await ctx.sleep(200);
}
