/* ------------------------------------------------------------------
   宣传图 / PV 线 · 流水线错误语义（与其余六条线一致）
------------------------------------------------------------------ */

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'CancelledError';
  }
}

export class BlockedError extends Error {
  constructor(info) {
    super(info.message || 'blocked');
    this.name = 'BlockedError';
    this.info = info;
  }
}

export class ProviderError extends Error {
  constructor(code, message, { retryable = true, stepId = '' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.retryable = retryable;
    this.stepId = stepId;
  }
}
