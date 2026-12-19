/* ------------------------------------------------------------------
   演示 Provider · 与真实 Provider 同一接口
   每个 capability 委托给对应步骤的本地程序实现。
------------------------------------------------------------------ */
import { runS1 } from '../pipeline/steps/s1-brief.js';
import { runS2 } from '../pipeline/steps/s2-concept.js';
import { runS3 } from '../pipeline/steps/s3-blockout.js';
import { runS4 } from '../pipeline/steps/s4-topo.js';
import { runS5 } from '../pipeline/steps/s5-rig.js';
import { runS6 } from '../pipeline/steps/s6-texture.js';
import { runS7 } from '../pipeline/steps/s7-export.js';

const wrap = (fn) => async (req) => {
  const result = await fn(req.ctx);
  return {
    jobId: `job_${req.stepId}_${req.ctx.runId.slice(-4)}`,
    status: result.status === 'warn' ? 'succeeded' : result.status,
    artifacts: result.artifacts || [],
    providerMeta: { procedural: true, stepId: req.stepId }
  };
};

export const MockCharacterProvider = {
  id: 'local-procedural',
  mode: 'mock',
  version: '0.1.0',
  capabilities() {
    return ['parseBrief', 'concept', 'blockout', 'retopo', 'rig', 'texture', 'animate', 'export'];
  },
  parseBrief: wrap(runS1),
  concept: wrap(runS2),
  blockout: wrap(runS3),
  retopo: wrap(runS4),
  rig: wrap(runS5),
  texture: wrap(runS6),
  export: wrap(runS7),
  async poll(jobId) {
    return { jobId, status: 'succeeded', artifacts: [] };
  },
  async cancel() {
    /* 本地同步步骤无需取消远端任务 */
  }
};
