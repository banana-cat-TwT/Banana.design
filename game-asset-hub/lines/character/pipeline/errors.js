/* ------------------------------------------------------------------
   流水线错误类型 · 与错误码表对齐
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
