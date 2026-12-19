/* ------------------------------------------------------------------
   宣传图 / PV 线 · 步骤执行器
   与其余线条同构：provider 负责每一步的真实能力，演示实现落到本地步骤；
   逐步上报进度，支持取消与从第 N 步局部重跑。
   素材不足由 S1 判定：核心素材缺失即阻断并给补的指引。
------------------------------------------------------------------ */
import { STEPS } from '../data/copy.js';
import { CancelledError } from './errors.js';

const CAPABILITY = {
  S1: 'parseStoryboard',
  S2: 'composeShots',
  S3: 'blockCamera',
  S4: 'renderFrames',
  S5: 'editFilm',
  S6: 'exportFilm'
};

export async function runPipeline(ctx, { fromIndex = 0 } = {}) {
  for (let i = fromIndex; i < STEPS.length; i++) {
    const step = STEPS[i];
    if (ctx.cancelled) throw new CancelledError();
    ctx.beginStep(i, step);
    if (ctx.cancelled) throw new CancelledError();
    const capability = CAPABILITY[step.id];
    await ctx.provider[capability]({
      runId: ctx.runId,
      stepId: step.id,
      inputs: ctx.artifacts,
      upstream: ctx.upstream,
      params: ctx.params,
      ctx
    });
    ctx.finishStep(i);
  }
}
