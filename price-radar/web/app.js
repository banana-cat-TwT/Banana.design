/*
  SPDX-License-Identifier: MIT
  SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
*/

(function () {
  "use strict";

  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var $$ = function (selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); };

  var SAMPLE = window.PRICEHUNTER_SAMPLE || null;
  var PLATFORMS = {
    jd: { name: "京东", color: "#ef4444" },
    taobao: { name: "淘宝", color: "#f59e0b" },
    pdd: { name: "拼多多", color: "#ec4899" }
  };
  var SOURCE_LABELS = { mock: "Mock 确定性数据", live: "授权 API", html: "HTML 快照" };

  var state = {
    data: null,
    isSample: true,
    online: false,
    running: false,
    showAll: false,
    timer: null,
    startedAt: 0,
    source: null,
    stages: new Map()
  };

  var ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return ESCAPES[char];
    });
  }

  function money(value) {
    var number = Number(value);
    if (value == null || isNaN(number)) return "—";
    var decimals = Math.abs(number - Math.round(number)) > 0.005;
    return "¥" + number.toLocaleString("zh-CN", {
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: 2
    });
  }

  function money0(value) {
    var number = Number(value);
    if (value == null || isNaN(number)) return "—";
    return "¥" + Math.round(number).toLocaleString("en-US");
  }

  function fmtSales(value) {
    var number = Number(value) || 0;
    if (number >= 10000) {
      return (number / 10000).toFixed(1).replace(/\.0$/, "") + "万+";
    }
    return number.toLocaleString("zh-CN");
  }

  function fmtPct(value, digits) {
    var number = Number(value);
    if (isNaN(number)) return "—";
    var places = typeof digits === "number" ? digits : 1;
    return (number > 0 ? "+" : "") + number.toFixed(places) + "%";
  }

  function fmtElapsed(ms) {
    var number = Number(ms) || 0;
    return number < 1000 ? Math.round(number) + " ms" : (number / 1000).toFixed(2) + " s";
  }

  function platformInfo(key) {
    return PLATFORMS[key] || { name: key || "—", color: "#8d9c92" };
  }

  function encodeKeywordParam(text) {
    var bytes = new TextEncoder().encode(String(text || ""));
    var binary = "";
    for (var i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function safeUrl(url) {
    var text = String(url || "");
    return /^https?:\/\//i.test(text) ? text : "#";
  }

  function sourceLabel(key) {
    return SOURCE_LABELS[key] || key || "—";
  }

  function stageLabel(stage) {
    if (stage === "init") return "初始化";
    if (stage === "clean") return "清洗";
    if (stage === "analyze") return "分析";
    if (stage === "error") return "错误";
    if (typeof stage === "string" && stage.indexOf("fetch:") === 0) {
      var key = stage.slice(6);
      return "采集 " + platformInfo(key).name;
    }
    return stage || "流程";
  }

  function showToast(message) {
    var toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      toast.classList.remove("show");
    }, 5600);
  }

  function scrollToResults() {
    var target = $("#results");
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function setStatus(online) {
    state.online = !!online;
    var pill = $("#api-status");
    if (pill) {
      pill.classList.toggle("online", state.online);
      pill.classList.toggle("offline", !state.online);
    }
    var text = $("#api-status-text");
    if (text) text.textContent = state.online ? "本地服务在线" : "离线示例";
  }

  function checkHealth() {
    fetch("/api/health", { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("health failed");
        return response.json();
      })
      .then(function (payload) {
        setStatus(!!payload.ok);
      })
      .catch(function () {
        setStatus(false);
      });
  }

  function setRunning(running) {
    state.running = !!running;
    var button = $("#run-btn");
    var label = $("#run-btn-label");
    if (button) {
      button.disabled = state.running;
      button.classList.toggle("is-loading", state.running);
    }
    if (label) label.textContent = state.running ? "采集中…" : "开始采集";
  }

  function resetLog(keyword) {
    state.stages = new Map();
    var lines = $("#run-log-lines");
    if (lines) lines.innerHTML = "";
    var stateText = $("#run-state");
    if (stateText) stateText.textContent = "正在采集「" + keyword + "」";
    var timer = $("#run-timer");
    if (timer) timer.textContent = "0.0s";
    var spinner = $("#run-spinner");
    if (spinner) spinner.classList.remove("hidden");
  }

  function addLog(event) {
    var key = event && event.stage ? event.stage : "stage";
    state.stages.set(key, event || {});
    renderLog();
  }

  function renderLog() {
    var container = $("#run-log-lines");
    if (!container) return;
    var html = "";
    state.stages.forEach(function (event) {
      var status = event.status || "running";
      var icon = status === "done"
        ? '<span class="stage-icon done">✓</span>'
        : (status === "error" ? '<span class="stage-icon error">!</span>' : '<span class="stage-icon running">◌</span>');
      html += '<div class="log-line ' + esc(status) + '">' +
        icon +
        '<span class="log-stage">' + esc(stageLabel(event.stage)) + '</span>' +
        '<span class="log-msg">' + esc(event.message || "") + '</span>' +
        '<span class="log-ms">' + esc(fmtElapsed(event.elapsed_ms || 0)) + '</span>' +
        '</div>';
    });
    container.innerHTML = html;
  }

  function finalizeLog() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    setRunning(false);
    var timer = $("#run-timer");
    if (timer) timer.textContent = ((Date.now() - state.startedAt) / 1000).toFixed(1) + "s";
    var spinner = $("#run-spinner");
    if (spinner) spinner.classList.add("hidden");
    var stateText = $("#run-state");
    if (stateText) stateText.textContent = "采集中断";
  }

  function runCollection() {
    if (state.running) return;
    var keywordInput = $("#keyword-input");
    var keyword = (keywordInput && keywordInput.value.trim()) || "机械键盘";
    var platforms = $$('input[name="platform"]:checked').map(function (input) { return input.value; });
    if (!platforms.length) {
      showToast("请至少选择一个平台。");
      return;
    }
    var limitSelect = $("#limit-select");
    var limit = limitSelect ? limitSelect.value : "9";

    setActiveChip(keyword);
    setRunning(true);
    resetLog(keyword);
    var logPanel = $("#run-log");
    if (logPanel) logPanel.classList.remove("hidden");
    state.startedAt = Date.now();
    state.timer = setInterval(function () {
      var timer = $("#run-timer");
      if (timer) timer.textContent = ((Date.now() - state.startedAt) / 1000).toFixed(1) + "s";
    }, 100);

    if (!state.online) {
      addLog({ stage: "error", status: "error", message: "本地服务离线，无法执行实时采集。", elapsed_ms: 0 });
      finalizeLog();
      showToast("本地服务未连接：请在项目目录运行 python3 -m pricehunter serve，然后刷新页面。示例数据仍可浏览。");
      return;
    }

    if (state.source) {
      try { state.source.close(); } catch (error) { /* ignore */ }
      state.source = null;
    }

    var gotResult = false;
    var retried = false;
    var query = new URLSearchParams({
      kw: encodeKeywordParam(keyword),
      platforms: platforms.join(","),
      limit: limit
    }).toString();
    var source;
    try {
      source = new EventSource("/api/stream?" + query);
    } catch (error) {
      fallbackCollect(keyword, platforms, limit);
      return;
    }
    state.source = source;

    source.addEventListener("stage", function (event) {
      var payload;
      try { payload = JSON.parse(event.data); } catch (error) { return; }
      addLog(payload);
    });

    source.addEventListener("result", function (event) {
      var payload;
      try { payload = JSON.parse(event.data); } catch (error) { return; }
      gotResult = true;
      try { source.close(); } catch (error) { /* ignore */ }
      state.source = null;
      finishRun(payload, false);
    });

    source.addEventListener("error", function () {
      if (gotResult || retried) return;
      retried = true;
      try { source.close(); } catch (error) { /* ignore */ }
      state.source = null;
      addLog({
        stage: "error",
        status: "error",
        message: "SSE 连接中断，改用普通接口重试…",
        elapsed_ms: Date.now() - state.startedAt
      });
      fallbackCollect(keyword, platforms, limit);
    });
  }

  function fallbackCollect(keyword, platforms, limit) {
    var query = new URLSearchParams({
      kw: encodeKeywordParam(keyword),
      platforms: platforms.join(","),
      limit: limit
    }).toString();
    fetch("/api/collect?" + query, { cache: "no-store" })
      .then(function (response) {
        return response.json().then(function (payload) {
          return { ok: response.ok, payload: payload };
        }).catch(function () {
          return { ok: false, payload: { error: "接口返回内容无法解析" } };
        });
      })
      .then(function (result) {
        if (!result.ok || result.payload.error) {
          throw new Error(result.payload.error || "采集失败");
        }
        finishRun(result.payload, false);
      })
      .catch(function (error) {
        addLog({
          stage: "error",
          status: "error",
          message: error.message || "采集失败",
          elapsed_ms: Date.now() - state.startedAt
        });
        finalizeLog();
        showToast("实时采集失败：" + (error.message || "未知错误") + "。可运行 python3 -m pricehunter serve 后重试。");
      });
  }

  function finishRun(data, isSample) {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    setRunning(false);
    var spinner = $("#run-spinner");
    if (spinner) spinner.classList.add("hidden");
    var stateText = $("#run-state");
    if (stateText) stateText.textContent = "采集完成";
    var timer = $("#run-timer");
    if (timer) timer.textContent = fmtElapsed(data.meta.elapsed_ms || (Date.now() - state.startedAt));
    renderAll(data, isSample);
    scrollToResults();
  }

  function setActiveChip(keyword) {
    $$("#keyword-chips .chip").forEach(function (chip) {
      chip.classList.toggle("is-active", chip.getAttribute("data-keyword") === keyword);
    });
  }

  function renderAll(data, isSample) {
    state.data = data || null;
    state.isSample = !!isSample;
    state.showAll = false;
    if (!data) return;

    renderBanner(data, isSample);
    renderKpis(data);
    renderPlatformCards(data);
    renderTrend(data);
    renderRecommendations(data);
    renderDistribution(data);
    renderCleaning(data);
    renderProducts(data);
    renderDataPanel(data);

    var results = $("#results");
    if (results) results.classList.remove("hidden");

    var link = $("#sample-link");
    if (link) {
      link.textContent = isSample
        ? "当前展示「" + data.meta.keyword + "」示例结果 ↓"
        : "当前结果「" + data.meta.keyword + "」↓";
    }
  }

  function renderBanner(data, isSample) {
    var tag = $("#banner-tag");
    if (tag) {
      tag.textContent = isSample ? "示例数据" : "实时采集";
      tag.className = "tag " + (isSample ? "sample" : "live");
    }
    var keyword = $("#banner-keyword");
    if (keyword) keyword.textContent = data.meta.keyword;
    var narrative = $("#banner-narrative");
    if (narrative) narrative.textContent = data.narrative || "";
    var meta = $("#banner-meta");
    if (meta) {
      var generated = String(data.meta.generated_at || "").replace("T", " ");
      var errorText = data.meta.errors && data.meta.errors.length ? " · 告警 " + data.meta.errors.length : "";
      meta.textContent = "生成 " + generated + " · 耗时 " + fmtElapsed(data.meta.elapsed_ms) +
        " · 数据源 " + sourceLabel(data.meta.source) + " · v" + data.meta.version + errorText;
    }
  }

  function renderKpis(data) {
    var counts = {};
    (data.raw_records || []).forEach(function (record) {
      counts[record.platform] = (counts[record.platform] || 0) + 1;
    });
    var countText = Object.keys(counts).map(function (key) {
      return platformInfo(key).name + " " + counts[key];
    }).join(" · ");

    var summary = data.summary || {};
    var set = function (id, value) {
      var node = $("#" + id);
      if (node) node.textContent = value;
    };
    set("kpi-raw", String(summary.raw_count || 0));
    set("kpi-raw-sub", countText || "无平台数据");
    set("kpi-clean", String(summary.clean_count || 0));
    set("kpi-clean-sub", "合并 " + (summary.duplicate_removed || 0) + " · 剔除 " +
      ((summary.outlier_removed || 0) + (summary.invalid_removed || 0)));
    set("kpi-min", money(summary.min_price));
    set("kpi-min-sub", "中位 " + money(summary.median_price) + " · 最高 " + money(summary.max_price));

    var comparison = data.comparison || {};
    var gap = comparison.price_gap || { amount: 0, pct: 0 };
    set("kpi-gap", money(gap.amount));
    set("kpi-gap-sub", (comparison.cheapest_platform_name || "—") + " vs " +
      (comparison.priciest_platform_name || "—") + " · " + Number(gap.pct || 0).toFixed(1) + "%");
  }

  function sparkline(values, color) {
    if (!values || values.length < 2) {
      return '<div class="empty" style="padding:8px 0;font-size:10px">暂无历史</div>';
    }
    var width = 160;
    var height = 38;
    var pad = 3;
    var low = Math.min.apply(null, values);
    var high = Math.max.apply(null, values);
    if (high === low) high = low + 1;
    var points = values.map(function (value, index) {
      var x = pad + (index / (values.length - 1)) * (width - pad * 2);
      var y = height - pad - ((value - low) / (high - low)) * (height - pad * 2);
      return [x, y];
    });
    var line = points.map(function (point) {
      return point[0].toFixed(1) + "," + point[1].toFixed(1);
    }).join(" ");
    var area = "M " + points[0][0].toFixed(1) + "," + (height - pad) + " L " +
      points.map(function (point) {
        return point[0].toFixed(1) + "," + point[1].toFixed(1);
      }).join(" L ") + " L " + points[points.length - 1][0].toFixed(1) + "," + (height - pad) + " Z";
    return '<svg viewBox="0 0 ' + width + " " + height + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<path d="' + area + '" fill="' + color + '" opacity="0.1"></path>' +
      '<polyline points="' + line + '" fill="none" stroke="' + color +
      '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>';
  }

  function renderPlatformCards(data) {
    var container = $("#platform-cards");
    if (!container) return;
    var platforms = (data.comparison && data.comparison.platforms) || [];
    if (!platforms.length) {
      container.innerHTML = '<div class="empty">暂无平台数据</div>';
      return;
    }
    var cheapest = data.comparison.cheapest_platform;
    container.innerHTML = platforms.map(function (item) {
      var info = platformInfo(item.platform);
      var isCheapest = item.platform === cheapest;
      return '<article class="platform-card panel" style="--pc:' + info.color + '">' +
        '<div class="platform-top"><span class="platform-dot"></span>' +
        '<span class="platform-name">' + esc(item.name) + '</span>' +
        (isCheapest ? '<span class="mini-tag">全场最低</span>' : '') +
        '</div>' +
        '<div class="platform-price">' + money(item.min_price) + '<span>起</span></div>' +
        '<div class="platform-stats">' +
        '<span>在售 <b>' + esc(item.count) + '</b></span>' +
        '<span>均价 <b>' + money(item.avg_price) + '</b></span>' +
        '<span>评分 <b>' + Number(item.avg_rating || 0).toFixed(2) + '</b></span>' +
        '<span>月销 <b>' + fmtSales(item.total_sales) + '</b></span>' +
        '</div>' +
        '<div class="spark-mini">' + sparkline(item.spark || [], info.color) + '</div>' +
        '</article>';
    }).join("");
  }

  function renderTrend(data) {
    var chart = $("#trend-chart");
    var tooltip = $("#chart-tooltip");
    var stats = $("#trend-stats");
    var bars = $("#platform-bars");
    if (!chart) return;

    var trend = data.trend || {};
    if (!trend.available || !trend.series || !trend.series.market || !trend.series.market.length) {
      chart.innerHTML = '<div class="empty">当前来源未提供 30 天历史价格，趋势分析不可用。</div>';
      if (tooltip) tooltip.classList.add("hidden");
      if (stats) stats.innerHTML = "";
      if (bars) bars.innerHTML = "";
      return;
    }

    var W = 760;
    var H = 252;
    var pad = { l: 54, r: 16, t: 16, b: 30 };
    var dates = trend.dates || [];
    var series = trend.series;
    var n = dates.length;
    var keys = ["jd", "taobao", "pdd"].filter(function (key) {
      return Array.isArray(series[key]) && series[key].length === n;
    });
    var allValues = series.market.slice();
    keys.forEach(function (key) { allValues = allValues.concat(series[key]); });
    var low = Math.min.apply(null, allValues);
    var high = Math.max.apply(null, allValues);
    if (high === low) {
      high = low * 1.08 + 1;
      low = Math.max(0, low * 0.92);
    }
    var margin = (high - low) * 0.14;
    low = Math.max(0, low - margin);
    high = high + margin;

    function X(index) {
      return pad.l + (n <= 1 ? 0 : (index / (n - 1)) * (W - pad.l - pad.r));
    }
    function Y(value) {
      return pad.t + (1 - (value - low) / (high - low)) * (H - pad.t - pad.b);
    }
    function yLabel(value) {
      if (value >= 10000) return (value / 10000).toFixed(1) + "w";
      return Math.round(value).toLocaleString("en-US");
    }

    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="30 天价格趋势">';
    svg += '<defs><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#c8f751" stop-opacity="0.22"></stop>' +
      '<stop offset="1" stop-color="#c8f751" stop-opacity="0"></stop></linearGradient></defs>';

    for (var index = 0; index < 5; index += 1) {
      var value = low + (high - low) * (index / 4);
      var y = Y(value);
      svg += '<line x1="' + pad.l + '" y1="' + y.toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + y.toFixed(1) +
        '" stroke="rgba(255,255,255,0.06)" stroke-width="1"></line>';
      svg += '<text x="' + (pad.l - 8) + '" y="' + (y + 3.5).toFixed(1) +
        '" text-anchor="end" fill="#8d9c92" font-size="9.5" font-family="monospace">' + yLabel(value) + '</text>';
    }

    var xIndexes = [0, 5, 10, 15, 20, 25, 29].filter(function (i) { return i < n; });
    xIndexes.forEach(function (i) {
      svg += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 8) +
        '" text-anchor="middle" fill="#8d9c92" font-size="9.5" font-family="monospace">' +
        esc(String(dates[i] || "").slice(5)) + '</text>';
    });

    var marketPoints = series.market.map(function (value, i) {
      return X(i).toFixed(1) + "," + Y(value).toFixed(1);
    });
    var area = "M " + X(0).toFixed(1) + "," + (H - pad.b) + " L " + marketPoints.join(" L ") +
      " L " + X(n - 1).toFixed(1) + "," + (H - pad.b) + " Z";
    svg += '<path d="' + area + '" fill="url(#areaGrad)"></path>';

    keys.forEach(function (key) {
      var info = platformInfo(key);
      var points = series[key].map(function (value, i) {
        return X(i).toFixed(1) + "," + Y(value).toFixed(1);
      }).join(" ");
      svg += '<polyline points="' + points + '" fill="none" stroke="' + info.color +
        '" stroke-width="1.6" stroke-opacity="0.9" stroke-linecap="round" stroke-linejoin="round"></polyline>';
    });

    var marketLine = series.market.map(function (value, i) {
      return X(i).toFixed(1) + "," + Y(value).toFixed(1);
    }).join(" ");
    svg += '<polyline points="' + marketLine + '" fill="none" stroke="#c8f751" stroke-width="2.4" ' +
      'stroke-linecap="round" stroke-linejoin="round"></polyline>';
    svg += '<circle cx="' + X(n - 1).toFixed(1) + '" cy="' + Y(series.market[n - 1]).toFixed(1) +
      '" r="3.6" fill="#c8f751" stroke="#070a09" stroke-width="1.5"></circle>';

    svg += '<g id="chart-cross" style="opacity:0;pointer-events:none">' +
      '<line class="cross-line" x1="' + pad.l + '" y1="' + pad.t + '" x2="' + pad.l + '" y2="' + (H - pad.b) +
      '" stroke="rgba(255,255,255,0.28)" stroke-width="1" stroke-dasharray="3 4"></line>';
    svg += '<circle class="cross-dot" data-key="market" r="3.4" fill="#c8f751" stroke="#070a09" stroke-width="1.5"></circle>';
    keys.forEach(function (key) {
      svg += '<circle class="cross-dot" data-key="' + key + '" r="3.2" fill="' + platformInfo(key).color +
        '" stroke="#070a09" stroke-width="1.4"></circle>';
    });
    svg += "</g>";
    svg += '<rect id="chart-overlay" x="' + pad.l + '" y="' + pad.t + '" width="' + (W - pad.l - pad.r) +
      '" height="' + (H - pad.t - pad.b) + '" fill="transparent" style="cursor:crosshair"></rect>';
    svg += "</svg>";

    chart.innerHTML = svg;

    var svgEl = chart.querySelector("svg");
    var overlay = chart.querySelector("#chart-overlay");
    var cross = chart.querySelector("#chart-cross");
    var crossLine = chart.querySelector(".cross-line");
    var dots = {};
    $$(".cross-dot", chart).forEach(function (dot) {
      dots[dot.getAttribute("data-key")] = dot;
    });

    function hideCross() {
      if (cross) cross.style.opacity = "0";
      if (tooltip) tooltip.classList.add("hidden");
    }

    if (overlay && svgEl) {
      overlay.addEventListener("mousemove", function (event) {
        var rect = svgEl.getBoundingClientRect();
        if (!rect.width) return;
        var px = (event.clientX - rect.left) / rect.width * W;
        var approximate = (px - pad.l) / (W - pad.l - pad.r) * (n - 1);
        var index = Math.max(0, Math.min(n - 1, Math.round(approximate)));
        var cx = X(index);
        if (cross) cross.style.opacity = "1";
        if (crossLine) {
          crossLine.setAttribute("x1", cx);
          crossLine.setAttribute("x2", cx);
        }
        Object.keys(dots).forEach(function (key) {
          var values = key === "market" ? series.market : series[key];
          var value = values ? values[index] : null;
          if (value == null) {
            dots[key].style.display = "none";
            return;
          }
          dots[key].style.display = "";
          dots[key].setAttribute("cx", cx);
          dots[key].setAttribute("cy", Y(value));
        });

        var html = '<div class="tt-date">' + esc(dates[index] || "") + '</div>';
        html += '<div class="tt-row"><span><i style="background:#c8f751"></i>市场最低</span><span>' +
          money(series.market[index]) + '</span></div>';
        keys.forEach(function (key) {
          var info = platformInfo(key);
          html += '<div class="tt-row"><span><i style="background:' + info.color + '"></i>' + esc(info.name) +
            '</span><span>' + money(series[key][index]) + '</span></div>';
        });
        if (tooltip) {
          tooltip.innerHTML = html;
          tooltip.classList.remove("hidden");
          var left = (cx / W) * rect.width;
          left = Math.max(84, Math.min(rect.width - 84, left));
          tooltip.style.left = left + "px";
        }
      });
      overlay.addEventListener("mouseleave", hideCross);
    }

    var changes = trend.changes || {};
    var statsItems = [
      { label: "当前最低", value: money(trend.current) },
      {
        label: "7 日变化",
        value: fmtPct(changes["7d"]),
        cls: Number(changes["7d"]) > 0 ? "up" : "down"
      },
      {
        label: "30 日变化",
        value: fmtPct(changes["30d"]),
        cls: Number(changes["30d"]) > 0 ? "up" : "down"
      },
      { label: "30 日分位", value: Number(trend.position_pct || 0).toFixed(1) + "%" },
      { label: "30 日区间", value: money(trend.lowest ? trend.lowest.price : 0) + " – " + money(trend.highest ? trend.highest.price : 0) }
    ];
    if (stats) {
      stats.innerHTML = statsItems.map(function (item) {
        return '<div class="trend-stat"><span>' + esc(item.label) + '</span><b class="' +
          (item.cls || "") + '">' + esc(item.value) + '</b></div>';
      }).join("");
    }

    var platformList = (data.comparison && data.comparison.platforms) || [];
    if (bars) {
      if (!platformList.length) {
        bars.innerHTML = "";
      } else {
        var maxMin = Math.max.apply(null, platformList.map(function (item) { return item.min_price; })) || 1;
        bars.innerHTML = platformList.map(function (item) {
          var info = platformInfo(item.platform);
          var width = Math.max(10, Math.min(100, (item.min_price / maxMin) * 100));
          return '<div class="pbar-row">' +
            '<span class="pbar-name"><i style="background:' + info.color + '"></i>' + esc(item.name) + '</span>' +
            '<div class="pbar-track"><div class="pbar-fill" style="width:' + width.toFixed(1) + '%;background:' + info.color + '"></div></div>' +
            '<span class="pbar-val">' + money(item.min_price) + '</span>' +
            '</div>';
        }).join("") + '<div class="pbar-note">条形越短越便宜</div>';
      }
    }
  }

  function renderRecommendations(data) {
    var container = $("#recommendations");
    if (!container) return;
    var icons = { value: "◈", hot: "↑", trusted: "★", history: "↓" };
    var recommendations = data.recommendations || [];
    if (!recommendations.length) {
      container.innerHTML = '<div class="empty">暂无建议</div>';
      return;
    }
    container.innerHTML = recommendations.map(function (item) {
      var product = item.product || {};
      var firstReason = (item.reasons && item.reasons[0]) || "";
      return '<article class="rec-card ' + esc(item.type) + '">' +
        '<div class="rec-head">' +
        '<span class="rec-icon">' + esc(icons[item.type] || "◆") + '</span>' +
        '<span class="rec-label">' + esc(item.label) + '</span>' +
        '<span class="rec-score">' + Number(item.score || 0).toFixed(1) + '</span>' +
        '</div>' +
        '<a class="rec-title" href="' + esc(safeUrl(product.url)) + '" target="_blank" rel="noopener">' +
        esc(product.title) + '</a>' +
        '<div class="rec-meta">' +
        '<span class="rec-price">' + money(product.effective_price) + '</span>' +
        '<span>' + esc(product.platform_name) + ' · ' + esc(product.shop) + '</span>' +
        '<span>月销 ' + fmtSales(product.sales) + '</span>' +
        '</div>' +
        '<p class="rec-reason">' + esc(firstReason) + '</p>' +
        '</article>';
    }).join("");
  }

  function renderDistribution(data) {
    var bars = $("#distribution-bars");
    var insights = $("#distribution-insights");
    if (!bars) return;
    var products = data.products || [];
    if (!products.length) {
      bars.innerHTML = '<div class="empty">暂无商品</div>';
      if (insights) insights.innerHTML = "";
      return;
    }
    var prices = products.map(function (product) { return Number(product.effective_price) || 0; });
    var low = Math.min.apply(null, prices);
    var high = Math.max.apply(null, prices);
    var step = (high - low) / 5;
    var bins = [];
    for (var i = 0; i < 5; i += 1) {
      bins.push({ jd: 0, taobao: 0, pdd: 0, total: 0, start: low + step * i, end: step > 0 ? low + step * (i + 1) : high });
    }
    products.forEach(function (product) {
      var index = step > 0 ? Math.min(4, Math.max(0, Math.floor((Number(product.effective_price) - low) / step))) : 0;
      if (bins[index][product.platform] != null) bins[index][product.platform] += 1;
      bins[index].total += 1;
    });
    var maxTotal = Math.max.apply(null, bins.map(function (bin) { return bin.total; })) || 1;

    bars.innerHTML = bins.map(function (bin) {
      var segments = ["jd", "taobao", "pdd"].map(function (key) {
        if (!bin[key]) return "";
        var width = bin[key] / maxTotal * 100;
        return '<span class="dist-seg" style="width:' + width.toFixed(2) + '%;background:' + platformInfo(key).color + '"></span>';
      }).join("");
      return '<div class="dist-row">' +
        '<span class="dist-label">' + money0(bin.start) + "–" + money0(bin.end) + '</span>' +
        '<div class="dist-track">' + segments + '</div>' +
        '<span class="dist-count">' + bin.total + '</span>' +
        '</div>';
    }).join("");

    if (insights) {
      var mainIndex = 0;
      bins.forEach(function (bin, index) {
        if (bin.total > bins[mainIndex].total) mainIndex = index;
      });
      var mainBin = bins[mainIndex];
      var mainShare = (mainBin.total / products.length * 100).toFixed(1);
      var cheapest = products.reduce(function (best, product) {
        return !best || product.effective_price < best.effective_price ? product : best;
      }, null);
      var priciest = products.reduce(function (best, product) {
        return !best || product.effective_price > best.effective_price ? product : best;
      }, null);
      var summary = data.summary || {};
      var lines = [
        "主力价格带 " + money0(mainBin.start) + "–" + money0(mainBin.end) + "，占 " + mainShare + "%（" + mainBin.total + " 款）",
        "最便宜 " + money(cheapest.effective_price) + " · " + cheapest.platform_name + "「" + cheapest.title + "」",
        "最贵 " + money(priciest.effective_price) + " · " + priciest.platform_name + " · 价差 " +
          Number(summary.price_spread_pct || 0).toFixed(1) + "% · 中位价 " + money(summary.median_price)
      ];
      insights.innerHTML = lines.map(function (line) { return "<li>" + esc(line) + "</li>"; }).join("");
    }
  }

  function renderCleaning(data) {
    var flow = $("#cleaning-flow");
    var list = $("#removed-list");
    var summary = data.summary || {};
    if (flow) {
      var steps = [
        { label: "原始", value: summary.raw_count || 0, keep: false },
        { label: "合并", value: summary.duplicate_removed || 0, keep: false },
        { label: "剔除", value: (summary.outlier_removed || 0) + (summary.invalid_removed || 0), keep: false },
        { label: "保留", value: summary.clean_count || 0, keep: true }
      ];
      flow.innerHTML = steps.map(function (step, index) {
        return (index ? '<span class="flow-arrow">→</span>' : "") +
          '<div class="flow-step ' + (step.keep ? "keep" : "") + '"><span>' + esc(step.label) + '</span><b>' +
          esc(step.value) + '</b></div>';
      }).join("");
    }
    if (list) {
      var removed = data.removed || [];
      if (!removed.length) {
        list.innerHTML = '<div class="empty">无重复或异常记录</div>';
      } else {
        list.innerHTML = removed.map(function (item) {
          var merged = item.action === "merged";
          return '<div class="removed-item">' +
            '<div class="removed-top">' +
            '<span class="removed-tag ' + (merged ? "merged" : "dropped") + '">' + (merged ? "合并" : "剔除") + '</span>' +
            '<span class="removed-name">' + esc(item.title) + '</span>' +
            '<span class="removed-platform">' + esc(item.platform_name) + '</span>' +
            '</div>' +
            '<div class="removed-reason">' + esc(item.reason) + '</div>' +
            '</div>';
        }).join("");
      }
    }
  }

  function renderProducts(data) {
    var body = $("#product-table-body");
    var toggle = $("#table-toggle");
    if (!body) return;
    var products = data.products || [];
    var visible = state.showAll ? products : products.slice(0, 12);
    body.innerHTML = visible.map(function (product, index) {
      var rank = index + 1;
      var info = platformInfo(product.platform);
      var badges = (product.badges || []).map(function (badge) {
        return '<span class="badge-chip">' + esc(badge) + '</span>';
      }).join("");
      var tags = (product.tags || []).slice(0, 3).map(function (tag) {
        return '<span class="mini-chip">' + esc(tag) + '</span>';
      }).join("");
      var listPrice = Number(product.list_price) > Number(product.effective_price)
        ? '<span class="strike">' + money(product.list_price) + '</span>' : "";
      return '<tr>' +
        '<td class="rank ' + (rank <= 3 ? "top" : "") + '">' + rank + '</td>' +
        '<td><span class="platform-chip" style="--pc:' + info.color + '">' + esc(product.platform_name) + '</span></td>' +
        '<td class="title-cell"><a href="' + esc(safeUrl(product.url)) + '" target="_blank" rel="noopener">' +
        esc(product.title) + '</a><div class="tcell-sub">' + esc(product.shop) + '</div>' +
        (tags ? '<div class="tag-row">' + tags + '</div>' : "") + '</td>' +
        '<td class="price-cell"><strong>' + money(product.effective_price) + '</strong>' + listPrice + '</td>' +
        '<td class="num">' + (Number(product.coupon) > 0 ? "−" + money(product.coupon) : "—") + '</td>' +
        '<td class="num">' + fmtSales(product.sales) + '</td>' +
        '<td class="num rating">' + Number(product.rating || 0).toFixed(1) + '</td>' +
        '<td>' + (badges || "—") + '</td>' +
        '<td><a class="link-out" href="' + esc(safeUrl(product.url)) + '" target="_blank" rel="noopener">查看 ↗</a></td>' +
        '</tr>';
    }).join("");

    if (toggle) {
      toggle.classList.toggle("hidden", products.length <= 12);
      toggle.textContent = state.showAll ? "收起" : "显示全部";
    }
  }

  function highlightJSON(json) {
    var pattern = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
    var out = "";
    var last = 0;
    var match;
    while ((match = pattern.exec(json)) !== null) {
      out += esc(json.slice(last, match.index));
      if (match[1]) {
        if (match[2]) {
          out += '<span class="tok-key">' + esc(match[1]) + '</span>' + esc(match[2]);
        } else {
          out += '<span class="tok-str">' + esc(match[1]) + '</span>';
        }
      } else if (match[3]) {
        out += '<span class="tok-bool">' + esc(match[3]) + '</span>';
      } else {
        out += '<span class="tok-num">' + esc(match[4]) + '</span>';
      }
      last = pattern.lastIndex;
    }
    out += esc(json.slice(last));
    return out;
  }

  function renderDataPanel(data) {
    var raw = $("#raw-json");
    var result = $("#result-json");
    var rawMeta = $("#raw-meta");
    var resultMeta = $("#result-meta");

    var rawRecords = (data.raw_records || []).slice(0, 2);
    if (raw) raw.innerHTML = highlightJSON(JSON.stringify(rawRecords, null, 2));
    if (rawMeta) rawMeta.textContent = (data.raw_records || []).length + " 条原始记录 · 展示前 2 条";

    var trimmed = {
      meta: data.meta,
      summary: data.summary,
      products: (data.products || []).slice(0, 2).map(function (product) {
        var copy = {};
        Object.keys(product).forEach(function (key) {
          copy[key] = key === "history" ? product[key].slice(-7) : product[key];
        });
        return copy;
      }),
      comparison: {
        cheapest_platform: data.comparison.cheapest_platform,
        cheapest_platform_name: data.comparison.cheapest_platform_name,
        priciest_platform: data.comparison.priciest_platform,
        price_gap: data.comparison.price_gap
      },
      trend: {
        available: data.trend.available,
        current: data.trend.current,
        position_pct: data.trend.position_pct,
        changes: data.trend.changes
      },
      badges: data.badges,
      narrative: data.narrative
    };
    if (result) result.innerHTML = highlightJSON(JSON.stringify(trimmed, null, 2));
    if (resultMeta) resultMeta.textContent = (data.products || []).length + " 条商品 · 裁剪视图";
  }

  function csvCell(value) {
    var text = String(value == null ? "" : value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function slug(value) {
    return String(value || "result").replace(/[^\w\u4e00-\u9fff-]+/g, "-").replace(/^-+|-+$/g, "") || "result";
  }

  function download(filename, content, contentType) {
    var blob = new Blob([content], { type: contentType });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
  }

  function downloadJSON() {
    if (!state.data) return;
    var filename = "pricehunter-" + slug(state.data.meta.keyword) + "-" + (state.isSample ? "sample" : "live") + ".json";
    download(filename, JSON.stringify(state.data, null, 2), "application/json;charset=utf-8");
  }

  function downloadCSV() {
    if (!state.data) return;
    var headers = ["排名", "平台", "标题", "店铺", "到手价", "原价", "优惠券", "销量", "评分", "徽章", "标签", "链接", "得分"];
    var lines = [headers.map(csvCell).join(",")];
    (state.data.products || []).forEach(function (product, index) {
      lines.push([
        index + 1,
        product.platform_name,
        product.title,
        product.shop,
        product.effective_price,
        product.list_price,
        product.coupon,
        product.sales,
        product.rating,
        (product.badges || []).join(" / "),
        (product.tags || []).join(" / "),
        product.url,
        product.score
      ].map(csvCell).join(","));
    });
    var filename = "pricehunter-" + slug(state.data.meta.keyword) + "-" + (state.isSample ? "sample" : "live") + ".csv";
    download(filename, "\ufeff" + lines.join("\r\n"), "text/csv;charset=utf-8");
  }

  function bind() {
    var runButton = $("#run-btn");
    if (runButton) runButton.addEventListener("click", runCollection);

    var input = $("#keyword-input");
    if (input) {
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          runCollection();
        }
      });
    }

    $$("#keyword-chips .chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        var keyword = chip.getAttribute("data-keyword") || "";
        if (input) input.value = keyword;
        setActiveChip(keyword);
        runCollection();
      });
    });

    var downloadJsonButton = $("#download-json");
    if (downloadJsonButton) downloadJsonButton.addEventListener("click", downloadJSON);
    var downloadJsonButton2 = $("#download-json-2");
    if (downloadJsonButton2) downloadJsonButton2.addEventListener("click", downloadJSON);
    var downloadCsvButton = $("#download-csv");
    if (downloadCsvButton) downloadCsvButton.addEventListener("click", downloadCSV);

    var toggle = $("#table-toggle");
    if (toggle) {
      toggle.addEventListener("click", function () {
        state.showAll = !state.showAll;
        if (state.data) renderProducts(state.data);
      });
    }

    var sampleLink = $("#sample-link");
    if (sampleLink) {
      sampleLink.addEventListener("click", function (event) {
        event.preventDefault();
        scrollToResults();
      });
    }
  }

  function init() {
    bind();
    if (SAMPLE) renderAll(SAMPLE, true);
    checkHealth();
    setActiveChip((SAMPLE && SAMPLE.meta && SAMPLE.meta.keyword) || "机械键盘");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
