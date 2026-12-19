/* ------------------------------------------------------------------
   步骤执行器 · 每步经 Provider 接口调用，保留取消与重试语义
------------------------------------------------------------------ */
import { STEPS } from '../data/copy.js';
import { CancelledError, BlockedError } from './errors.js';

const CAPABILITY = {
  S1: 'parseBrief',
  S2: 'concept',
  S3: 'blockout',
  S4: 'retopo',
  S5: 'rig',
  S6: 'texture',
  S7: 'export'
};

export async function runPipeline(ctx, { fromIndex = 0 } = {}) {
  for (let i = fromIndex; i < STEPS.length; i++) {
    const step = STEPS[i];
    if (ctx.cancelled) throw new CancelledError();
    ctx.beginStep(i, step);

    let attempt = 1;
    for (;;) {
      try {
        const req = {
          runId: ctx.runId,
          stepId: step.id,
          inputs: ctx.artifacts,
          params: ctx.params,
          spec: ctx.spec,
          seed: ctx.seed,
          idempotencyKey: `${ctx.runId}:${step.id}:${attempt}`,
          ctx
        };
        // [PROVIDER_HOOK] 演示实现见 providers/mock.js；真实实现替换此调用
        const result = await ctx.provider[CAPABILITY[step.id]](req);
        ctx.completeStep(step.id, result?.status === 'succeeded' ? 'done' : 'warn');
        break;
      } catch (err) {
        if (err.name === 'CancelledError') throw err;
        if (err.name === 'BlockedError') {
          ctx.markBlocked(step.id, err.info);
          return { blocked: true };
        }
        if (err.name === 'ProviderError' && err.retryable && attempt === 1) {
          attempt += 1;
          ctx.retryStep(step.id, err);
          continue;
        }
        ctx.failStep(step.id, err);
        throw err;
      }
    }

    if (ctx.cancelled) throw new CancelledError();
    if (ctx.blocked) return { blocked: true };
  }
  return { blocked: false };
}
