/* ------------------------------------------------------------------
   S2 分镜编排 · 关键帧时间、转场与段落切点
   真实替换点：provider.composeShots
------------------------------------------------------------------ */

export async function runS2(ctx) {
  const plan = ctx.plan;
  const density = plan.density;

  plan.shots.forEach((shot) => {
    const count = shot.role === 'body' ? density : 2;
    shot.keyframes = [];
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0.5 : (i + 0.5) / count;
      shot.keyframes.push({
        u: Number(u.toFixed(3)),
        t: Number((shot.start + shot.duration * u).toFixed(2))
      });
    }
  });

  const body = plan.shots.filter((s) => s.role === 'body');
  const avg = body.reduce((a, s) => a + s.duration, 0) / Math.max(1, body.length);
  const cuts = plan.shots.filter((s) => s.transition === 'cut').length;
  const dissolves = plan.shots.filter((s) => s.transition === 'dissolve').length;

  ctx.log('BOARD', `按 ${plan.template.label} 配方编排 · ${plan.shots.length} 镜（正片 ${body.length}）`);
  await ctx.sleep(220);
  plan.shots.forEach((shot) => {
    const cam = shot.role === 'body' ? `${shot.from} → ${shot.to}` : '固定机位';
    ctx.log('BOARD', `${shot.id} · ${shot.label} · ${shot.duration.toFixed(1)}s · ${cam} · ${shot.clip}${shot.subtitle ? ` · 「${shot.subtitle}」` : ''}`);
  });
  await ctx.sleep(200);
  ctx.log('BOARD', `平均镜长 ${avg.toFixed(2)}s · 切 ${cuts} / 叠化 ${dissolves} · 关键帧密度 ${density}`);
  ctx.log('BOARD', `段落 ${plan.segments.map((s) => s.label).join(' → ')}`);
  await ctx.sleep(180);
}
