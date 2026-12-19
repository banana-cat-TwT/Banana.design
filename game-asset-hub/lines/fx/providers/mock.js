/* ------------------------------------------------------------------
   特效演示 Provider · 与真实特效服务保持同一接口
   真实实现放在同目录，由 shared/providers/registry.js 选择。
------------------------------------------------------------------ */
import { runS1 } from '../pipeline/steps/s1-fx-spec.js';
import { runS2 } from '../pipeline/steps/s2-emitter-plan.js';
import { runS3 } from '../pipeline/steps/s3-bake-frames.js';
import { runS4 } from '../pipeline/steps/s4-atlas-pack.js';
import { runS5 } from '../pipeline/steps/s5-param-sheet.js';
import { runS6 } from '../pipeline/steps/s6-export.js';

const wrap = (fn) => async (req) => {
  const result = await fn(req.ctx);
  return {
    jobId: `job_${req.stepId}_${req.ctx.runId.slice(-4)}`,
    status: result.status === 'warn' ? 'succeeded' : result.status,
    artifacts: result.artifacts || [],
    providerMeta: { procedural: true, stepId: req.stepId, line: 'fx' }
  };
};

export const MockFxProvider = {
  id: 'local-procedural-fx',
  mode: 'mock',
  version: '0.1.0',
  capabilities() {
    return ['parseFx', 'planEmitter', 'bakeFrames', 'packAtlas', 'describeFx', 'export'];
  },
  parseFx: wrap(runS1),
  planEmitter: wrap(runS2),
  bakeFrames: wrap(runS3),
  packAtlas: wrap(runS4),
  describeFx: wrap(runS5),
  export: wrap(runS6),
  async poll(jobId) {
    return { jobId, status: 'succeeded', artifacts: [] };
  },
  async cancel() {
    /* 本地同步步骤无需取消远端任务 */
  }
};
