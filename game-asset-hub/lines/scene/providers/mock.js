/* ------------------------------------------------------------------
   场景演示 Provider · 与真实场景服务保持同一接口
   真实实现放同目录（如 remote.js），由 shared/providers/registry.js 选择。
------------------------------------------------------------------ */
import { runS1 } from '../pipeline/steps/s1-scene-spec.js';
import { runS2 } from '../pipeline/steps/s2-greybox.js';
import { runS3 } from '../pipeline/steps/s3-kitbash.js';
import { runS4 } from '../pipeline/steps/s4-scatter.js';
import { runS5 } from '../pipeline/steps/s5-lighting.js';
import { runS6 } from '../pipeline/steps/s6-bake-export.js';

const wrap = (fn) => async (req) => {
  const result = await fn(req.ctx);
  return {
    jobId: `job_${req.stepId}_${req.ctx.runId.slice(-4)}`,
    status: result.status === 'warn' ? 'succeeded' : result.status,
    artifacts: result.artifacts || [],
    providerMeta: { procedural: true, stepId: req.stepId, line: 'scene' }
  };
};

export const MockSceneProvider = {
  id: 'local-procedural-scene',
  mode: 'mock',
  version: '0.1.0',
  capabilities() {
    return ['parseScene', 'layoutScene', 'kitbashScene', 'scatterScene', 'lightScene', 'bakeScene', 'export'];
  },
  parseScene: wrap(runS1),
  layoutScene: wrap(runS2),
  kitbashScene: wrap(runS3),
  scatterScene: wrap(runS4),
  lightScene: wrap(runS5),
  bakeScene: wrap(runS6),
  async poll(jobId) {
    return { jobId, status: 'succeeded', artifacts: [] };
  },
  async cancel() {
    /* 本地同步步骤无需取消远端任务 */
  }
};
