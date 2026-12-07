/* SPDX-License-Identifier: MIT
   SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design */

(function () {
  'use strict';

  const PLATFORMS = {
    jd: { name: '京东', color: '#ff5f5f' },
    taobao: { name: '淘宝', color: '#ffb020' },
    pdd: { name: '拼多多', color: '#f472b6' }
  };
  const TREND_COLORS = { market: '#c8f751', jd: '#ff5f5f', taobao: '#ffb020', pdd: '#f472b6' };

  const $ = (id) => document.getElementById(id);
  const state = {
    data: null,
    live: false,
    apiOnline: false,
    showAll: false,
    trendGeometry: null,
    toastTimer: null
  };

  /* ---------------- utils ---------------- */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function fmtPrice(value) {
    const n = Number(value) || 0;
    return '¥' + n.toLocaleString('zh-CN', {
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      maximumFractionDigits: 2
    });
  }

  function fmtSales(value) {
    const n = Number(value) || 0;
    return n >= 10000 ? (n / 10000).toFixed(1) + '万' : n.toLocaleString('zh-CN');
  }

  function fmtPct(value, digits) {
    const n = Number(value) || 0;
    return (n > 0 ? '+' : '') + n.toFixed(digits == null ? 1 : digits) + '%';
  }

  function platformOf(code) {
    return PLATFORMS[code] || { name: code, color: '#8d9c92' };
  }

  function showToast(message, duration) {
    const toast = $('toast');
    toast.innerHTML = message;
    toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove('show'), duration || 4600);
  }

  function sparkline(values, width, height) {
    if (!values || values.length < 2) return '';
    const pad = 2;
    const low = Math.min.apply(null, values);
    const high = Math.max.apply(null, values);
    const span = high - low || 1;
    const step = (width - pad * 2) / (values.length - 1);
    const points = values.map((v, i) => {
      const x = pad + i * step;
      const y = pad + (height - pad * 2) * (1 - (v - low) / span);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return '<svg class="platform-spark" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + points + '"/></svg>';
  }

  /* ---------------- render: header ---------------- */
  function renderBanner(data, live) {
    const keyword = data.meta.keyword;
    $('resultTag').textContent = live ? '实时采集' : '示例数据';
    $('resultTag').classList.toggle('live', live);
    $('resultKeyword').textContent = keyword;
    $('resultDesc').textContent = data.narrative;
    $('resultTime').textContent = (data.meta.generated_at || '') +
      ' · 耗时 ' + (data.meta.elapsed_ms || 0) + 'ms';
  }

  function renderKpis(data) {
    const s = data.summary;
    const counts = { jd: 0, taobao: 0, pdd: 0 };
    data.raw_records.forEach((r) => { counts[r.platform] = (counts[r.platform] || 0) + 1; });
    const countText = Object.keys(counts).filter((k) => counts[k]).map((k) => platformOf(k).name + ' ' + counts[k]).join(' · ');
    const gap = data.comparison.price_gap;
    const cheap = data.comparison.cheapest_platform_name;
    const pricey = platformOf(data.comparison.priciest_platform).name;
    const cards = [
      {
        label: '采集商品',
        value: String(s.raw_count) + '<small>件</small>',
        sub: countText || '—'
      },
      {
        label: '清洗后保留',
        value: String(s.clean_count) + '<small>件</small>',
        sub: '合并 ' + s.duplicate_removed + ' · 剔除 ' + (s.outlier_removed + s.invalid_removed)
      },
      {
        label: '最低到手价',
        value: fmtPrice(s.min_price),
        cls: 'lime',
        sub: '中位 ' + fmtPrice(s.median_price) + ' · 最高 ' + fmtPrice(s.max_price)
      },
      {
        label: '平台最低价差',
        value: gap.pct.toFixed(1) + '<small>%</small>',
        sub: cheap + ' 比 ' + pricey + ' 低 ' + fmtPrice(gap.amount)
      }
    ];
    $('kpis').innerHTML = cards.map((card) =>
      '<article class="kpi">' +
        '<div class="kpi-label">' + esc(card.label) + '</div>' +
        '<div class="kpi-value ' + (card.cls || '') + '">' + card.value + '</div>' +
        '<div class="kpi-sub">' + esc(card.sub) + '</div>' +
      '</article>'
    ).join('');
  }

  function renderPlatformCards(data) {
    const entries = data.comparison.platforms;
    const globalMin = Math.min.apply(null, entries.map((e) => e.min_price));
    $('platformCards').innerHTML = entries.map((entry, index) => {
      const color = platformOf(entry.platform).color;
      const delta = entry.min_price <= globalMin + 0.001 ? '全场最低' : '+' + ((entry.min_price / globalMin - 1) * 100).toFixed(0) + '%';
      return '<article class="platform-card" style="--pc:' + color + '">' +
        '<div class="platform-card-head">' +
          '<span class="platform-name"><i></i>' + esc(entry.name) + '</span>' +
          '<span class="platform-rank">' + (index === 0 ? '最低价' : delta) + '</span>' +
        '</div>' +
        '<div class="platform-price">' + fmtPrice(entry.min_price) + '<span>起</span></div>' +
        '<div class="platform-meta">' +
          '<span>在售 <b>' + entry.count + '</b></span>' +
          '<span>均价 <b>' + fmtPrice(entry.avg_price) + '</b></span>' +
          '<span>评分 <b>' + entry.avg_rating.toFixed(2) + '</b></span>' +
          '<span>月销 <b>' + fmtSales(entry.total_sales) + '</b></span>' +
        '</div>' +
        sparkline(entry.spark, 220, 30) +
      '</article>';
    }).join('');
  }

  /* ---------------- render: trend chart ---------------- */
  function renderTrend(data) {
    const trend = data.trend;
    const legend = $('trendLegend');
    if (!trend || !trend.available) {
      $('trendChart').innerHTML = '<div class="empty-state">历史价格数据不足，无法绘制趋势。</div>';
      $('trendStats').innerHTML = '';
      $('trendCompare').innerHTML = '';
      legend.innerHTML = '';
      return;
    }

    const keys = ['market', 'jd', 'taobao', 'pdd'].filter((k) => trend.series[k] && trend.series[k].length);
    const names = { market: '市场最低', jd: '京东', taobao: '淘宝', pdd: '拼多多' };
    legend.innerHTML = keys.map((k) =>
      '<span><i style="background:' + TREND_COLORS[k] + '"></i>' + names[k] + '</span>'
    ).join('');

    const allValues = [];
    keys.forEach((k) => allValues.push.apply(allValues, trend.series[k]));
    let low = Math.min.apply(null, allValues);
    let high = Math.max.apply(null, allValues);
    const padding = (high - low || high * 0.1 || 1) * 0.12;
    low = Math.max(0, low - padding);
    high = high + padding;

    const W = 760, H = 252;
    const pad = { l: 54, r: 16, t: 16, b: 30 };
    const n = trend.dates.length;
    const x = (i) => pad.l + (W - pad.l - pad.r) * (i / Math.max(n - 1, 1));
    const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - (v - low) / (high - low || 1));

    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="30 天价格趋势">';
    svg += '<defs><linearGradient id="marketFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#c8f751" stop-opacity=".18"/>' +
      '<stop offset="100%" stop-color="#c8f751" stop-opacity="0"/></linearGradient></defs>';

    for (let g = 0; g <= 4; g += 1) {
      const value = low + (high - low) * (g / 4);
      const gy = y(value);
      svg += '<line x1="' + pad.l + '" y1="' + gy.toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(255,255,255,.07)" stroke-dasharray="3 5"/>';
      svg += '<text x="' + (pad.l - 9) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" fill="#66756c" font-size="9.5" font-family="monospace">' + fmtPrice(Math.round(value)) + '</text>';
    }

    const labelEvery = Math.ceil(n / 6);
    trend.dates.forEach((date, i) => {
      if (i % labelEvery !== 0 && i !== n - 1) return;
      svg += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle" fill="#66756c" font-size="9.5" font-family="monospace">' + esc(date) + '</text>';
    });

    const market = trend.series.market || [];
    if (market.length) {
      let area = 'M' + x(0).toFixed(1) + ',' + (H - pad.b);
      market.forEach((v, i) => { area += ' L' + x(i).toFixed(1) + ',' + y(v).toFixed(1); });
      area += ' L' + x(market.length - 1).toFixed(1) + ',' + (H - pad.b) + ' Z';
      svg += '<path d="' + area + '" fill="url(#marketFill)"/>';
    }

    keys.forEach((key) => {
      if (key === 'market') return;
      const series = trend.series[key];
      const path = series.map((v, i) => (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ');
      svg += '<path d="' + path + '" fill="none" stroke="' + TREND_COLORS[key] + '" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" opacity=".72"/>';
    });

    if (market.length) {
      const path = market.map((v, i) => (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ');
      svg += '<path d="' + path + '" fill="none" stroke="#c8f751" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>';
      svg += '<circle cx="' + x(market.length - 1).toFixed(1) + '" cy="' + y(market[market.length - 1]).toFixed(1) + '" r="4" fill="#c8f751" stroke="#0b100e" stroke-width="2"/>';
    }

    svg += '<line id="trendHoverLine" x1="0" y1="' + pad.t + '" x2="0" y2="' + (H - pad.b) + '" stroke="rgba(255,255,255,.22)" stroke-dasharray="2 3" opacity="0"/>';
    svg += '<rect id="trendOverlay" x="' + pad.l + '" y="' + pad.t + '" width="' + (W - pad.l - pad.r) + '" height="' + (H - pad.t - pad.b) + '" fill="transparent" style="cursor:crosshair"/>';
    svg += '</svg>';

    $('trendChart').innerHTML = svg + '<div class="chart-tip" id="trendTip"></div>';
    state.trendGeometry = { W, H, pad, n, x, y, keys, trend };
    bindTrendHover();

    const change7 = trend.changes['7d'];
    const change30 = trend.changes['30d'];
    const pos = trend.position_pct;
    const tag = pos <= 30 ? '低位' : (pos <= 70 ? '中位' : '高位');
    const tagColor = pos <= 30 ? 'down' : (pos <= 70 ? '' : 'up');
    $('trendStats').innerHTML =
      '<div class="trend-stat">当前市场最低<b class="lime">' + fmtPrice(trend.current) + '</b></div>' +
      '<div class="trend-stat">30 日变化<b class="' + (change30 <= 0 ? 'down' : 'up') + '">' + fmtPct(change30) + '</b></div>' +
      '<div class="trend-stat">7 日变化<b class="' + (change7 <= 0 ? 'down' : 'up') + '">' + fmtPct(change7) + '</b></div>' +
      '<div class="trend-stat">30 天分位<b class="' + tagColor + '">' + pos + '% · ' + tag + '</b></div>' +
      '<div class="trend-stat">区间<b>' + fmtPrice(trend.lowest.price) + ' ~ ' + fmtPrice(trend.highest.price) + '</b></div>';

    const entries = data.comparison.platforms;
    const globalMin = Math.min.apply(null, entries.map((entry) => entry.min_price));
    const maxMin = Math.max.apply(null, entries.map((entry) => entry.min_price));
    $('trendCompare').innerHTML = '<div class="trend-compare-title">平台最低价对比 · 条形越短越便宜</div>' +
      entries.map((entry) => {
        const width = maxMin ? (entry.min_price / maxMin) * 100 : 100;
        const delta = entry.min_price <= globalMin + 0.001 ? '最低' : '+' + ((entry.min_price / globalMin - 1) * 100).toFixed(0) + '%';
        return '<div class="compare-row" style="--pc:' + platformOf(entry.platform).color + '">' +
          '<span>' + esc(entry.name) + '</span>' +
          '<span class="compare-track"><span class="compare-fill" style="width:' + width.toFixed(1) + '%"></span></span>' +
          '<span class="compare-price">' + fmtPrice(entry.min_price) + '</span>' +
          '<span class="compare-delta">' + delta + '</span>' +
        '</div>';
      }).join('');
  }

  function bindTrendHover() {
    const overlay = $('trendOverlay');
    const line = $('trendHoverLine');
    const tip = $('trendTip');
    if (!overlay || !line || !tip) return;
    const g = state.trendGeometry;
    const svg = overlay.ownerSVGElement;
    const chart = $('trendChart');

    function move(event) {
      const rect = svg.getBoundingClientRect();
      const scale = g.W / rect.width;
      const viewX = (event.clientX - rect.left) * scale;
      const raw = (viewX - g.pad.l) / ((g.W - g.pad.l - g.pad.r) / Math.max(g.n - 1, 1));
      const index = Math.max(0, Math.min(g.n - 1, Math.round(raw)));
      const px = g.x(index);
      line.setAttribute('x1', px);
      line.setAttribute('x2', px);
      line.setAttribute('opacity', '1');

      const market = g.trend.series.market || [];
      let rows = '';
      ['market', 'jd', 'taobao', 'pdd'].forEach((key) => {
        const series = g.trend.series[key];
        if (!series || series[index] == null) return;
        rows += '<div class="tip-row"><span><i style="background:' + TREND_COLORS[key] + '"></i>' +
          (key === 'market' ? '市场最低' : platformOf(key).name) + '</span><b>' + fmtPrice(series[index]) + '</b></div>';
      });
      tip.innerHTML = '<div class="tip-date">' + esc(g.trend.dates[index]) + '</div>' + rows;
      tip.classList.add('on');
      const leftPct = (px / g.W) * 100;
      const topValue = market[index] != null ? market[index] : g.trend.current;
      const topPct = (g.y(topValue) / g.H) * 100;
      tip.style.left = leftPct + '%';
      tip.style.top = Math.max(14, topPct) + '%';
    }

    overlay.addEventListener('pointermove', move);
    overlay.addEventListener('pointerenter', move);
    overlay.addEventListener('pointerleave', function () {
      line.setAttribute('opacity', '0');
      tip.classList.remove('on');
    });
  }

  /* ---------------- render: recommendations ---------------- */
  function renderRecommendations(data) {
    const icons = { value: '★', sales: '◆', rating: '●', history: '▼' };
    $('recList').innerHTML = data.recommendations.map((item) => {
      const p = item.product;
      return '<div class="rec-item" data-type="' + esc(item.type) + '">' +
        '<div class="rec-badge">' + (icons[item.type] || '★') + '</div>' +
        '<div class="rec-body">' +
          '<div class="rec-top"><span class="rec-label">' + esc(item.label) + '</span>' +
            '<span class="rec-score">综合 ' + item.score.toFixed(0) + '/100</span></div>' +
          '<a class="rec-title" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(p.title) + '">' + esc(p.title) + '</a>' +
          '<div class="rec-bottom"><span class="rec-price">' + fmtPrice(p.effective_price) + '</span>' +
            '<span>' + esc(p.platform_name) + '</span><span>' + esc(p.shop) + '</span>' +
            '<span>月销 ' + fmtSales(p.sales) + '</span></div>' +
          '<div class="rec-reason">' + esc(item.reasons[0] || '') + '</div>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  /* ---------------- render: distribution ---------------- */
  function renderDistribution(data) {
    const products = data.products;
    const prices = products.map((p) => p.effective_price);
    const low = Math.min.apply(null, prices);
    const high = Math.max.apply(null, prices);
    const bins = 5;
    const step = high > low ? (high - low) / bins : 1;
    const buckets = Array.from({ length: bins }, () => ({ total: 0, jd: 0, taobao: 0, pdd: 0 }));
    products.forEach((p) => {
      let index = step ? Math.floor((p.effective_price - low) / step) : 0;
      index = Math.max(0, Math.min(bins - 1, index));
      buckets[index].total += 1;
      buckets[index][p.platform] = (buckets[index][p.platform] || 0) + 1;
    });
    const max = Math.max.apply(null, buckets.map((b) => b.total)) || 1;

    $('distChart').innerHTML = buckets.map((bucket, index) => {
      const left = low + step * index;
      const right = low + step * (index + 1);
      const segments = ['jd', 'taobao', 'pdd'].map((code) => {
        if (!bucket[code]) return '';
        const width = (bucket[code] / max) * 100;
        return '<div class="dist-seg ' + code + '" style="width:' + width.toFixed(2) + '%" title="' +
          platformOf(code).name + ' ' + bucket[code] + ' 件"></div>';
      }).join('');
      return '<div class="dist-row">' +
        '<span class="dist-label">' + fmtPrice(left) + '–' + fmtPrice(right) + '</span>' +
        '<div class="dist-bar">' + segments + '</div>' +
        '<span class="dist-count">' + bucket.total + '</span>' +
      '</div>';
    }).join('');

    $('distLegend').innerHTML = '<span><i class="jd"></i>京东</span><span><i class="taobao"></i>淘宝</span><span><i class="pdd"></i>拼多多</span><span style="margin-left:auto">共 ' + products.length + ' 件有效商品</span>';

    let mainIndex = 0;
    buckets.forEach((bucket, index) => { if (bucket.total > buckets[mainIndex].total) mainIndex = index; });
    const main = buckets[mainIndex];
    const mainLeft = low + step * mainIndex;
    const mainRight = low + step * (mainIndex + 1);
    const mainPct = products.length ? Math.round((main.total / products.length) * 100) : 0;
    const cheapest = products[0];
    const priciest = products[products.length - 1];
    $('distInsight').innerHTML =
      '<div><span class="accent">主力价格带</span> ' + fmtPrice(mainLeft) + '–' + fmtPrice(mainRight) +
        ' · <b>' + main.total + '</b> 件（' + mainPct + '%）</div>' +
      '<div>最便宜 <b>' + fmtPrice(cheapest.effective_price) + '</b> · ' + esc(cheapest.platform_name) +
        '　|　最贵 <b>' + fmtPrice(priciest.effective_price) + '</b> · ' + esc(priciest.platform_name) + '</div>' +
      '<div>价格跨度 <b>' + data.summary.price_spread_pct.toFixed(1) + '%</b> · 中位价 <b>' + fmtPrice(data.summary.median_price) + '</b></div>';
  }

  /* ---------------- render: cleaning ---------------- */
  function renderCleaning(data) {
    const s = data.summary;
    $('cleanCount').textContent = data.removed.length + ' 条处理记录';
    $('cleanFlow').innerHTML =
      '<div class="clean-step"><b>' + s.raw_count + '</b><span>原始记录</span></div>' +
      '<span class="clean-arrow">→</span>' +
      '<div class="clean-step warn"><b>-' + s.duplicate_removed + '</b><span>重复合并</span></div>' +
      '<span class="clean-arrow">→</span>' +
      '<div class="clean-step warn"><b>-' + (s.outlier_removed + s.invalid_removed) + '</b><span>异常剔除</span></div>' +
      '<span class="clean-arrow">→</span>' +
      '<div class="clean-step accent"><b>' + s.clean_count + '</b><span>有效商品</span></div>';

    if (!data.removed.length) {
      $('cleanList').innerHTML = '<li class="muted">本次没有需要合并或剔除的记录。</li>';
      return;
    }
    $('cleanList').innerHTML = data.removed.map((item) =>
      '<li>' +
        '<span class="clean-tag ' + (item.action === 'merged' ? 'merged' : 'dropped') + '">' +
          (item.action === 'merged' ? '合并' : '剔除') + '</span>' +
        '<span class="clean-text"><b title="' + esc(item.title) + '">' + esc(item.title) + '</b>' +
          '<span>' + esc(item.platform_name) + ' · ' + fmtPrice(item.price) + ' · ' + esc(item.reason) + '</span></span>' +
      '</li>'
    ).join('');
  }

  /* ---------------- render: table ---------------- */
  function renderTable(data) {
    const products = data.products;
    const limit = state.showAll ? products.length : Math.min(12, products.length);
    const rows = products.slice(0, limit).map((p, index) => {
      const color = platformOf(p.platform).color;
      const discount = p.list_price && p.list_price > p.effective_price
        ? '<small>' + fmtPrice(p.list_price) + '</small>' : '';
      const badges = (p.badges || []).map((badge, bi) => {
        let cls = 'badge';
        if (bi === 0) cls += ' primary';
        if (/最低|低位|大额/.test(badge)) cls += ' warn';
        return '<span class="' + cls + '">' + esc(badge) + '</span>';
      }).join('');
      const tags = (p.tags || []).slice(0, 2).map((tag) => '<span class="mini-tag">' + esc(tag) + '</span>').join('');
      const rankClass = index === 0 ? 'top1' : (index === 1 ? 'top2' : (index === 2 ? 'top3' : ''));
      return '<tr>' +
        '<td><span class="rank-badge ' + rankClass + '">' + (index + 1) + '</span></td>' +
        '<td><span class="platform-cell ' + esc(p.platform) + '" style="--pc:' + color + '"><i></i>' + esc(p.platform_name) + '</span></td>' +
        '<td class="title-cell"><a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(p.title) + '">' + esc(p.title) + '</a>' +
          '<div class="shop-line"><span>' + esc(p.shop) + '</span>' + tags + '</div></td>' +
        '<td class="num price-cell">' + fmtPrice(p.effective_price) + discount + '</td>' +
        '<td class="num"><span class="coupon">' + (p.coupon > 0 ? '-' + fmtPrice(p.coupon) : '—') + '</span></td>' +
        '<td class="num"><span class="mono-val">' + fmtSales(p.sales) + '</span></td>' +
        '<td class="num"><span class="mono-val">' + p.rating.toFixed(1) + '</span></td>' +
        '<td>' + (badges || '<span class="muted">—</span>') + '</td>' +
        '<td class="num"><a class="row-link" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" aria-label="打开商品链接">↗</a></td>' +
      '</tr>';
    }).join('');

    $('productRows').innerHTML = rows;
    $('tableFootNote').textContent = '共 ' + products.length + ' 件 · 当前展示 ' + limit + ' 件 · 按到手价升序';
    const btn = $('showAllBtn');
    btn.hidden = products.length <= 12;
    btn.textContent = state.showAll ? '收起' : '显示全部 ' + products.length + ' 件';
  }

  /* ---------------- render: raw / result code ---------------- */
  function highlightJson(value) {
    const raw = JSON.stringify(value, null, 2);
    const pattern = /("(\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;
    let last = 0;
    let out = '';
    raw.replace(pattern, (match, token, _escaped, _rest, offset) => {
      out += esc(raw.slice(last, offset));
      let cls = 'n';
      if (/^"/.test(match)) cls = /:$/.test(match) ? 'k' : 's';
      else if (/true|false|null/.test(match)) cls = 'k';
      out += '<span class="' + cls + '">' + esc(match) + '</span>';
      last = offset + match.length;
      return match;
    });
    out += esc(raw.slice(last));
    return out;
  }

  function renderCode(data) {
    const rawPreview = data.raw_records.slice(0, 2);
    const resultPreview = {
      meta: {
        keyword: data.meta.keyword,
        platforms: data.meta.platforms,
        source: data.meta.source,
        generated_at: data.meta.generated_at,
        elapsed_ms: data.meta.elapsed_ms
      },
      summary: data.summary,
      comparison: {
        cheapest_platform: data.comparison.cheapest_platform,
        price_gap: data.comparison.price_gap,
        platforms: data.comparison.platforms.map((entry) => ({
          platform: entry.platform,
          name: entry.name,
          count: entry.count,
          min_price: entry.min_price,
          avg_price: entry.avg_price
        }))
      },
      products: data.products.slice(0, 2).map((p) => ({
        platform_name: p.platform_name,
        title: p.title,
        effective_price: p.effective_price,
        sales: p.sales,
        rating: p.rating,
        shop: p.shop,
        badges: p.badges,
        score: p.score
      })),
      recommendations: data.recommendations.map((item) => ({
        label: item.label,
        score: item.score,
        title: item.product.title,
        platform: item.product.platform_name,
        effective_price: item.product.effective_price
      })),
      trend: data.trend.available ? {
        current: data.trend.current,
        changes: data.trend.changes,
        position_pct: data.trend.position_pct,
        lowest: data.trend.lowest
      } : { available: false }
    };
    $('rawCode').innerHTML = highlightJson(rawPreview);
    $('resultCode').innerHTML = highlightJson(resultPreview);
    $('rawMeta').textContent = data.raw_records.length + ' 条 · 展示前 2 条';
    $('resultMetaCode').textContent = data.products.length + ' 条 · 展示前 2 条';
  }

  /* ---------------- render all ---------------- */
  function renderAll(data, options) {
    state.data = data;
    state.live = !!(options && options.live);
    state.showAll = false;
    renderBanner(data, state.live);
    renderKpis(data);
    renderPlatformCards(data);
    renderTrend(data);
    renderRecommendations(data);
    renderDistribution(data);
    renderCleaning(data);
    renderTable(data);
    renderCode(data);

    const section = document.querySelector('.result-section');
    section.classList.remove('is-fresh');
    void section.offsetWidth;
    section.classList.add('is-fresh');
  }

  /* ---------------- API status ---------------- */
  function setApiStatus(online) {
    state.apiOnline = online;
    const el = $('apiStatus');
    el.classList.toggle('online', online);
    $('apiStatusText').textContent = online ? '本地服务在线' : '离线示例';
    el.title = online ? '已连接 PriceRadar 本地 API，可现场运行采集' : '未连接本地服务，当前展示内置示例数据';
  }

  async function detectApi() {
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) throw new Error('offline');
      const payload = await response.json();
      setApiStatus(!!payload.ok);
    } catch (error) {
      setApiStatus(false);
    }
  }

  /* ---------------- run pipeline ---------------- */
  let runStartedAt = 0;
  let runTimer = null;

  function startRunLog(keyword, platforms) {
    $('runLogPanel').hidden = false;
    $('runLogLines').innerHTML = '';
    $('runLogPanel').querySelector('.runlog-title').innerHTML = '<i class="spinner"></i>正在运行采集脚本';
    $('runElapsed').textContent = '0.0s';
    runStartedAt = performance.now();
    clearInterval(runTimer);
    runTimer = setInterval(() => {
      $('runElapsed').textContent = ((performance.now() - runStartedAt) / 1000).toFixed(1) + 's';
    }, 100);
  }

  function stopRunLog(doneText) {
    clearInterval(runTimer);
    $('runElapsed').textContent = ((performance.now() - runStartedAt) / 1000).toFixed(1) + 's';
    const title = $('runLogPanel').querySelector('.runlog-title');
    title.innerHTML = doneText || '采集完成';
  }

  function appendStage(event) {
    if (!event || event.type !== 'stage') return;
    const key = event.stage;
    const container = $('runLogLines');
    let node = container.querySelector('[data-stage="' + key + '"]');
    if (!node) {
      node = document.createElement('div');
      node.dataset.stage = key;
      container.appendChild(node);
    }
    const elapsed = ((performance.now() - runStartedAt) / 1000).toFixed(1);
    const icon = event.status === 'done' ? '✓' : (event.status === 'error' ? '!' : '◌');
    node.className = 'log-line ' + (event.status || 'running');
    node.innerHTML = '<span class="t">+' + elapsed + 's</span>' +
      '<span class="st">' + icon + '</span>' +
      '<span class="msg">' + esc(event.message) + '</span>' +
      (event.elapsed_ms ? '<span class="ms">' + event.elapsed_ms + 'ms</span>' : '');
    container.scrollTop = container.scrollHeight;
  }

  function finishRun(data) {
    stopRunLog('采集完成 · ' + data.summary.raw_count + ' → ' + data.summary.clean_count + ' 条');
    renderAll(data, { live: true });
    setApiStatus(true);
    setTimeout(() => {
      $('overview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 220);
  }

  function failRun(message) {
    stopRunLog('采集失败');
    const container = $('runLogLines');
    const node = document.createElement('div');
    node.className = 'log-line error';
    node.innerHTML = '<span class="t">error</span><span class="st">!</span><span class="msg">' + esc(message) + '</span>';
    container.appendChild(node);
    container.scrollTop = container.scrollHeight;
    setRunBusy(false);
    showToast('<b>采集失败：</b>' + esc(message));
  }

  function setRunBusy(busy) {
    const btn = $('runBtn');
    btn.disabled = busy;
    btn.classList.toggle('loading', busy);
    btn.querySelector('.run-label').textContent = busy ? '采集中' : '开始采集';
  }

  function readForm() {
    const keyword = $('keywordInput').value.trim();
    if (!keyword) {
      showToast('请先输入搜索关键词');
      $('keywordInput').focus();
      return null;
    }
    const platforms = Array.prototype.slice.call(document.querySelectorAll('.platform-pick input:checked')).map((input) => input.value);
    if (!platforms.length) {
      showToast('请至少选择一个采集平台');
      return null;
    }
    return { keyword, platforms, limit: $('limitSelect').value };
  }

  function runFetch(form) {
    const url = '/api/collect?keyword=' + encodeURIComponent(form.keyword) +
      '&platforms=' + encodeURIComponent(form.platforms.join(',')) + '&limit=' + encodeURIComponent(form.limit);
    return fetch(url, { cache: 'no-store' }).then((response) => response.json()).then((payload) => {
      if (!payload || payload.ok === false) throw new Error(payload && payload.error ? payload.error : '服务返回异常');
      finishRun(payload);
    });
  }

  function runStream(form) {
    return new Promise((resolve) => {
      if (!window.EventSource) {
        runFetch(form).then(resolve).catch((error) => { failRun(error.message); resolve(); });
        return;
      }
      let settled = false;
      const url = '/api/stream?keyword=' + encodeURIComponent(form.keyword) +
        '&platforms=' + encodeURIComponent(form.platforms.join(',')) + '&limit=' + encodeURIComponent(form.limit);
      const source = new EventSource(url);
      const guard = setTimeout(() => {
        if (settled) return;
        settled = true;
        source.close();
        runFetch(form).catch((error) => { failRun(error.message); }).then(resolve);
      }, 20000);

      source.addEventListener('stage', (event) => {
        try { appendStage(JSON.parse(event.data)); } catch (error) { /* ignore */ }
      });
      source.addEventListener('result', (event) => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        source.close();
        try {
          finishRun(JSON.parse(event.data));
        } catch (error) {
          failRun('结果解析失败');
        }
        resolve();
      });
      source.addEventListener('error', (event) => {
        if (event && event.data) {
          if (settled) return;
          settled = true;
          clearTimeout(guard);
          source.close();
          try { failRun(JSON.parse(event.data).message || '采集失败'); } catch (error) { failRun('采集失败'); }
          resolve();
        }
      });
      source.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        source.close();
        runFetch(form).catch((error) => { failRun(error.message); }).then(resolve);
      };
    });
  }

  async function run() {
    const form = readForm();
    if (!form) return;
    if (!state.apiOnline) {
      showToast('<b>未连接本地服务。</b>请在 price-radar 目录运行 <b>python3 -m pricehunter serve</b>，再通过 http://127.0.0.1:8787 打开本页，即可现场采集。当前仍展示内置示例数据。', 8000);
      return;
    }
    setRunBusy(true);
    startRunLog(form.keyword, form.platforms);
    try {
      await runStream(form);
    } finally {
      setRunBusy(false);
    }
  }

  /* ---------------- downloads ---------------- */
  function download(filename, content, type) {
    const blob = new Blob([content], { type: type || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 800);
  }

  function fileBase() {
    const keyword = state.data ? state.data.meta.keyword : 'price-radar';
    return 'pricehunter-' + keyword.replace(/[\\/:*?"<>|\s]+/g, '-');
  }

  function downloadJson() {
    if (!state.data) return;
    download(fileBase() + '.json', JSON.stringify(state.data, null, 2), 'application/json;charset=utf-8');
    showToast('已下载完整 JSON 结果');
  }

  function downloadCsv() {
    if (!state.data) return;
    const header = ['排名', '平台', '商品', '到手价', '标价', '优惠券', '月销量', '店铺评分', '店铺', '标记', '性价比分', '链接'];
    const lines = [header.join(',')];
    state.data.products.forEach((p, index) => {
      const cells = [
        index + 1, p.platform_name, p.title, p.effective_price, p.price, p.coupon,
        p.sales, p.rating, p.shop, (p.badges || []).join(' / '), p.score, p.url
      ];
      lines.push(cells.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(','));
    });
    download(fileBase() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    showToast('已下载商品明细 CSV');
  }

  /* ---------------- init ---------------- */
  function bindEvents() {
    $('runBtn').addEventListener('click', function (event) {
      event.preventDefault();
      run();
    });
    $('keywordInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') run();
    });
    document.querySelectorAll('.chip[data-keyword]').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('keywordInput').value = chip.dataset.keyword;
        $('keywordInput').focus();
      });
    });
    document.querySelectorAll('.platform-pick input').forEach((input) => {
      input.addEventListener('change', () => {
        input.closest('.platform-pick').classList.toggle('is-on', input.checked);
      });
    });
    $('showAllBtn').addEventListener('click', () => {
      state.showAll = !state.showAll;
      if (state.data) renderTable(state.data);
    });
    ['downloadJsonBtn', 'downloadJsonBtn2'].forEach((id) => $(id).addEventListener('click', downloadJson));
    ['downloadCsvBtn', 'downloadCsvBtn2'].forEach((id) => $(id).addEventListener('click', downloadCsv));
  }

  function init() {
    bindEvents();
    if (window.PRICEHUNTER_SAMPLE) {
      renderAll(window.PRICEHUNTER_SAMPLE, { live: false });
    } else {
      $('resultDesc').textContent = '未找到内置示例数据，请运行 python3 -m pricehunter sample 生成，或启动本地服务。';
      $('kpis').innerHTML = '<div class="empty-state" style="grid-column:1/-1">暂无示例数据</div>';
    }
    detectApi();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
