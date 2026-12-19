/* ------------------------------------------------------------------
   特效流水线耗时计划 · 默认总时长约 6 秒；reduced motion 下更短
------------------------------------------------------------------ */
export const STEP_DURATION = {
  S1: 720,
  S2: 900,
  S3: 1480,
  S4: 1180,
  S5: 780,
  S6: 900
};

export const TOTAL_DURATION = Object.values(STEP_DURATION).reduce((a, b) => a + b, 0);
