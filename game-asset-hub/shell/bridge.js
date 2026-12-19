/* ------------------------------------------------------------------
   postMessage 桥 · 握手、超时、消息校验、高度同步
   外壳与 iframe 模块之间唯一通道。
------------------------------------------------------------------ */

let seq = 0;
const nextId = () => 'm_' + String(++seq).padStart(3, '0');

export class LineBridge {
  constructor({ lineId, url, title, getInit, onEvent, onReady, onFail }) {
    this.lineId = lineId;
    this.url = url;
    this.title = title || '线条模块';
    this.getInit = getInit;
    this.onEvent = onEvent || (() => {});
    this.onReady = onReady || (() => {});
    this.onFail = onFail || (() => {});
    this.iframe = null;
    this.ready = false;
    this.dead = false;
    this.queue = [];
    this.invalid = 0;
    this.timer = 0;
    this._onMessage = this._handleMessage.bind(this);
    window.addEventListener('message', this._onMessage);
  }

  mount(host) {
    if (this.iframe) return this.iframe;
    const iframe = document.createElement('iframe');
    iframe.title = `${this.title}线条模块`;
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('allow', 'fullscreen');
    iframe.setAttribute('allowfullscreen', '');
    iframe.src = `${this.url}?embed=1&v=1`;
    iframe.style.height = '420px';
    iframe.addEventListener('load', () => {
      this._armTimeout();
    });
    this.iframe = iframe;
    host.appendChild(iframe);
    this._armTimeout();
    return iframe;
  }

  _armTimeout() {
    clearTimeout(this.timer);
    if (this.ready) return;
    this.timer = setTimeout(() => {
      if (this.ready) return;
      this.dead = true;
      this.onFail({ reason: 'timeout' });
    }, 3000);
  }

  _handleMessage(event) {
    if (this.dead || !this.iframe) return;
    if (event.origin !== location.origin) return;
    if (event.source !== this.iframe.contentWindow) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.v !== 1 || typeof data.type !== 'string') {
      this.invalid += 1;
      console.warn('[bridge] 非法消息', data);
      if (this.invalid >= 5) {
        this.dead = true;
        this.onFail({ reason: 'invalid-messages' });
      }
      return;
    }
    this.invalid = 0;
    const { type, payload } = data;

    if (type === 'gah:ready') {
      // iframe 可能被单独重载（开发期强刷、浏览器恢复），第二次 ready 也要重新下发 init
      this.ready = true;
      this.dead = false;
      clearTimeout(this.timer);
      const init = this.getInit ? this.getInit() : {};
      this._post('gah:init', init);
      this.queue.forEach(([t, p]) => this._post(t, p));
      this.queue = [];
      this.onReady(payload || {});
      return;
    }
    if (type === 'gah:resize') {
      const h = Math.max(280, Math.min(24000, Math.round(Number(payload?.height) || 0)));
      if (h && this.iframe) this.iframe.style.height = h + 'px';
      return;
    }
    if (!this.ready) return;
    this.onEvent(type, payload);
  }

  _post(type, payload) {
    if (!this.iframe) return;
    const msg = { v: 1, id: nextId(), type, payload: payload || {} };
    if (this.ready) {
      this.iframe.contentWindow?.postMessage(msg, location.origin);
    } else {
      if (this.queue.length < 20) this.queue.push([type, payload]);
    }
  }

  send(type, payload) {
    if (this.dead) return false;
    this._post(type, payload);
    return true;
  }

  setVisible(visible) {
    this.send('gah:visibility', { visible: !!visible });
  }

  destroy() {
    clearTimeout(this.timer);
    window.removeEventListener('message', this._onMessage);
    this.dead = true;
    this.iframe?.remove();
    this.iframe = null;
  }
}
