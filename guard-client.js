/*
  SPDX-License-Identifier: MIT
  SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design (https://banana.design)

  guard-client.js · 访客行为取证采集（复制 / 剪切 / 粘贴 / 右键 / 拖拽 / 爬虫）
  由 anti-bot.js 动态加载，不需要在每个页面加 script 标签。

  后端地址的优先级：
    1. 本脚本自身的 ?api= 参数（anti-bot.js 会带上）
    2. window.BANANA_API_BASE
    3. 本地调试自动用 http://127.0.0.1:8787；线上默认关闭，部署后把 anti-bot.js 里的
       GUARD_API 改成你的后端域名即可
*/
(function () {
    'use strict';

    if (window.__bananaGuardClient) return;
    window.__bananaGuardClient = true;

    function resolveApi() {
        var script = document.currentScript;
        if (script && script.src) {
            try {
                var param = new URL(script.src).searchParams.get('api');
                if (param) return param.replace(/\/$/, '');
            } catch (e) { /* 老浏览器忽略 */ }
        }
        if (window.BANANA_API_BASE) return String(window.BANANA_API_BASE).replace(/\/$/, '');
        return '';
    }

    var API = resolveApi();
    if (!API) return; // 没有配置后端地址时完全静默，避免线上控制台报错

    var MAX_BATCH = 20;
    var FLUSH_INTERVAL = 1000; // 1 秒内没有攒满 20 条就发一次，后台基本能实时看到
    var MIN_COPY_LEN = 8; // 少于该字数不记录，减少噪声
    var queue = [];
    var timer = null;

    // 访客标识：localStorage 持久化，换标签页也认得出是同一台浏览器
    var SID = (function () {
        try {
            var saved = localStorage.getItem('bd_vid');
            if (saved) return saved;
            var value = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
            localStorage.setItem('bd_vid', value);
            return value;
        } catch (e) {
            return '';
        }
    })();

    var FP = (function () {
        var parts = [
            navigator.userAgent,
            screen.width + 'x' + screen.height,
            screen.colorDepth,
            navigator.language || '',
            (navigator.languages || []).join(','),
            new Date().getTimezoneOffset(),
            navigator.hardwareConcurrency || 0,
            navigator.deviceMemory || 0
        ].join('|');
        var hash = 5381;
        for (var i = 0; i < parts.length; i++) {
            hash = ((hash << 5) + hash + parts.charCodeAt(i)) | 0;
        }
        return (hash >>> 0).toString(16);
    })();

    function schedule() {
        if (timer) return;
        timer = setTimeout(function () {
            timer = null;
            flush();
        }, FLUSH_INTERVAL);
    }

    function flush() {
        if (!queue.length) return;
        var batch = queue.splice(0, MAX_BATCH);
        var payload = JSON.stringify({ site: 'banana.design', events: batch });
        var url = API + '/api/collect';
        var sent = false;
        if (navigator.sendBeacon) {
            try {
                sent = navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain;charset=UTF-8' }));
            } catch (e) {
                sent = false;
            }
        }
        if (!sent) {
            try {
                fetch(url, {
                    method: 'POST',
                    body: payload,
                    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                    credentials: 'omit',
                    keepalive: true
                }).catch(function () {});
            } catch (e) { /* 后端没起来时静默 */ }
        }
        if (queue.length) schedule();
    }

    function push(type, meta) {
        queue.push({
            type: type,
            ts: Date.now(),
            page: location.pathname,
            url: location.href,
            title: document.title,
            ref: document.referrer,
            sid: SID,
            fp: FP,
            meta: meta || {}
        });
        if (queue.length >= MAX_BATCH) {
            flush();
        } else {
            schedule();
        }
        return queue[queue.length - 1];
    }

    function targetInfo(e) {
        var el = e.target;
        if (!el || el.nodeType === 3) el = el && el.parentElement;
        var tag = (el && el.tagName ? el.tagName : '').toLowerCase();
        var editable = tag === 'input' || tag === 'textarea' || !!(el && el.isContentEditable);
        var isPassword = tag === 'input' && el.type === 'password';
        return { tag: tag, editable: editable, isPassword: isPassword };
    }

    // 复制 / 剪切：记录字数、时间点与内容摘录（密码框不摘录）
    function onCopy(e) {
        var info = targetInfo(e);
        var selection = window.getSelection();
        var text = selection ? String(selection.toString()) : '';
        if (text.length < MIN_COPY_LEN) return;
        push('copy', {
            len: text.length,
            excerpt: info.isPassword ? '' : text.slice(0, 160),
            editable: info.editable ? 1 : 0,
            tag: info.tag
        });
        setTimeout(function () {
            if (e.defaultPrevented) push('guard', { key: 'copy', tag: info.tag });
        }, 0);
    }

    function onCut(e) {
        var info = targetInfo(e);
        var selection = window.getSelection();
        var text = selection ? String(selection.toString()) : '';
        if (text.length < MIN_COPY_LEN) return;
        push('cut', {
            len: text.length,
            excerpt: info.isPassword ? '' : text.slice(0, 160),
            editable: info.editable ? 1 : 0,
            tag: info.tag
        });
    }

    function onPaste(e) {
        var info = targetInfo(e);
        var text = '';
        try {
            if (e.clipboardData) text = String(e.clipboardData.getData('text') || '');
        } catch (err) { /* 部分浏览器不允许读取 */ }
        push('paste', {
            len: text.length,
            excerpt: info.isPassword ? '' : text.slice(0, 160),
            editable: info.editable ? 1 : 0,
            tag: info.tag
        });
    }

    function onContextMenu(e) {
        var info = targetInfo(e);
        push('contextmenu', { tag: info.tag });
        setTimeout(function () {
            if (e.defaultPrevented) push('guard', { key: 'contextmenu', tag: info.tag });
        }, 0);
    }

    function onDragStart(e) {
        var info = targetInfo(e);
        if (info.tag === 'img') push('drag', { tag: 'img' });
    }

    function onKeyDown(e) {
        var key = String(e.key || '').toLowerCase();
        var modifier = e.ctrlKey || e.metaKey;
        var shortcut = '';
        if (modifier && (key === 's' || key === 'p' || key === 'u' || key === 'a')) shortcut = 'ctrl+' + key;
        if (e.key === 'F12' || (e.shiftKey && modifier && key === 'i')) shortcut = 'devtools';
        if (e.key === 'PrintScreen') shortcut = 'printscreen';
        if (!shortcut) return;
        push('shortcut', { key: shortcut, tag: targetInfo(e).tag });
    }

    try {
        document.addEventListener('copy', onCopy, true);
        document.addEventListener('cut', onCut, true);
        document.addEventListener('paste', onPaste, true);
        document.addEventListener('contextmenu', onContextMenu, true);
        document.addEventListener('dragstart', onDragStart, true);
        document.addEventListener('keydown', onKeyDown, true);
    } catch (e) { /* 事件绑定失败不影响页面 */ }

    // 离开页面时把剩余事件发出去
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) flush();
    });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);

    // 访问事件
    push('pv', { tag: 'page' });

    // anti-bot.js 已拦截时补一条证据
    setTimeout(function () {
        if (document.querySelector('.ab-guard')) {
            push('bot', { why: 'anti-bot', blocked: 1 });
        }
    }, 800);

    // 拉取后端的拦截名单：命中就整页暂停，并把这次命中记成证据
    function applyServerRules() {
        var controller = null;
        var timerId = setTimeout(function () {
            if (controller) controller.abort();
        }, 2500);
        try {
            controller = new AbortController();
            fetch(API + '/api/guard', { credentials: 'omit', signal: controller.signal })
                .then(function (res) { return res.json(); })
                .then(function (rules) {
                    clearTimeout(timerId);
                    var ua = navigator.userAgent.toLowerCase();
                    var list = (rules.uaBlock || []).concat(rules.defaults || []);
                    for (var i = 0; i < list.length; i++) {
                        var rule = String(list[i] || '').toLowerCase().trim();
                        if (rule && ua.indexOf(rule) > -1) {
                            push('bot', { why: 'server-rule:' + rule, blocked: 1 });
                            blockPage();
                            return;
                        }
                    }
                })
                .catch(function () { clearTimeout(timerId); });
        } catch (e) { /* 没有 AbortController 时直接跳过 */ }
    }

    function blockPage() {
        if (document.getElementById('bdc-block')) return;
        var tip = document.createElement('div');
        tip.id = 'bdc-block';
        tip.style.cssText =
            'position:fixed;inset:0;z-index:2147483647;background:#FBF4E8;color:#4A3F33;' +
            'display:flex;align-items:center;justify-content:center;text-align:center;padding:40px;' +
            'font-family:"Helvetica Neue","PingFang SC","Microsoft YaHei",sans-serif;';
        tip.innerHTML =
            '<div><div style="font-size:48px;line-height:1;">🛡️</div>' +
            '<h2 style="font-size:20px;margin:14px 0 8px;letter-spacing:1px;">访问受限</h2>' +
            '<p style="font-size:13px;color:#8A7A68;max-width:340px;line-height:1.7;margin:0 auto;">' +
            '本站检测到异常访问特征，已暂停向该访问者提供内容。<br>如为误判，请更换常规浏览器后重试。</p></div>';
        document.body.appendChild(tip);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyServerRules);
    } else {
        applyServerRules();
    }
})();
