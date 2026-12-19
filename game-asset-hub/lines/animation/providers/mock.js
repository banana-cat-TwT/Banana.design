/* ------------------------------------------------------------------
   动画演示 Provider · 与真实动作服务保持同一接口
   真实实现放在同目录，由 shared/providers/registry.js 选择。
------------------------------------------------------------------ */
import { runS1 } from '../pipeline/steps/s1-clip-spec.js';
import { runS2 } from '../pipeline/steps/s2-motion-match.js';
import { runS3 } from '../pipeline/steps/s3-retarget.js';
import { runS4 } from '../pipeline/steps/s4-foot-lock.js';
import { runS5 } from '../pipeline/steps/s5-loop-check.js';
import { runS6 } from '../pipeline/steps/s6-export.js';

const wrap = (fn) => async (req) => {
  const result = await fn(req.ctx);
  return {
    jobId: `job_${req.stepId}_${req.ctx.runId.slice(-4)}`,
    status: result.status === 'warn' ? 'succeeded' : result.status,
    artifacts: result.artifacts || [],
    providerMeta: { procedural: true, stepId: req.stepId, line: 'animation' }
  };
};

export const MockAnimationProvider = {
  id: 'local-procedural-animation',
  mode: 'mock',
  version: '0.1.0',
  capabilities() {
    return ['parseClip', 'matchMotion', 'retarget', 'footLock', 'validateLoop', 'export'];
  },
  parseClip: wrap(runS1),
  matchMotion: wrap(runS2),
  retarget: wrap(runS3),
  footLock: wrap(runS4),
  validateLoop: wrap(runS5),
  export: wrap(runS6),
  async poll(jobId) {
    return { jobId, status: 'succeeded', artifacts: [] };
  },
  async cancel() {
    /* 本地同步步骤无需取消远端任务 */
  }
};
