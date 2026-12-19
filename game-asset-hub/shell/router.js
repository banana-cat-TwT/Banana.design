/* ------------------------------------------------------------------
   Hash 路由 · #/item · #/character?preset=... · #/overview
------------------------------------------------------------------ */
import { getLine } from './registry.js';

export function parseRoute(hash = location.hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const path = (pathPart || '').replace(/\/+$/, '');
  const query = new URLSearchParams(queryPart || '');
  if (path === 'overview') return { name: 'overview', lineId: null, query };
  if (!path) return { name: 'line', lineId: 'item', query, empty: true };
  const line = getLine(path);
  if (!line) return { name: 'line', lineId: 'item', query, unknown: path };
  return { name: 'line', lineId: path, query };
}

export class Router {
  constructor(onRoute) {
    this.onRoute = onRoute;
    this.current = null;
    this._onHash = () => this._emit();
    window.addEventListener('hashchange', this._onHash);
  }

  start() {
    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      history.replaceState(null, '', '#/item');
    }
    this._emit();
  }

  _emit() {
    const route = parseRoute();
    this.current = route;
    this.onRoute(route);
  }

  go(path, { replace = false } = {}) {
    const target = path.startsWith('#') ? path : '#/' + path.replace(/^\//, '');
    if (location.hash === target) return;
    if (replace) {
      history.replaceState(null, '', target);
      this._emit();
    } else {
      location.hash = target;
    }
  }

  destroy() {
    window.removeEventListener('hashchange', this._onHash);
  }
}
