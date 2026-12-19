/* ------------------------------------------------------------------
   步骤耗时计划 · 默认总时长约 9.3s；reduced motion 下 ≤ 1.5s
------------------------------------------------------------------ */
export const STEP_DURATION = {
  S1: 900,
  S2: 1600,
  S3: 1300,
  S4: 1100,
  S5: 1400,
  S6: 1300,
  S7: 1700
};

export const TOTAL_DURATION = Object.values(STEP_DURATION).reduce((a, b) => a + b, 0);
