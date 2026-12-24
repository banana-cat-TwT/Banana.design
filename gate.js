/*
 * Banana.design 访问软门（客户端校验）
 * 说明：密码不存明文，仅存简单哈希；属「防君子不防小人」的软门。
 * 通过前隐藏页面真实内容，通过后写入 localStorage（按域名共享）；每天 0 点或连续 4 小时未打开即失效，需重新输入。
 */
(function () {
    // 维护模式开关：true=维护中（访客跳转 maintenance.html），恢复网站时改成 false
    var MAINTENANCE = false;
    if (MAINTENANCE) {
        var _maintBypass = false;
        try { _maintBypass = localStorage.getItem('bc_maint_bypass') === '1'; } catch (e) {}
        var _path = location.pathname.toLowerCase();
        if (!_maintBypass && _path.indexOf('maintenance.html') === -1 && _path.indexOf('gate-3d.html') === -1) {
            location.replace('maintenance.html');
            return;
        }
    }

    var GATE_HASH = '7c7c2e23';
    var AUTH_SALT = 'bc_site_2026';
    var STORAGE_KEY = 'bc_site_pass';

    function hashPin(s) {
        var h = 5381;
        for (var i = 0; i < s.length; i++) {
            h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
        }
        return h.toString(16);
    }

    var MAX_AGE = 4 * 60 * 60 * 1000; // 连续 4 小时未打开就失效

    function isSameDay(a, b) {
        var d1 = new Date(a), d2 = new Date(b);
        return d1.getFullYear() === d2.getFullYear() &&
            d1.getMonth() === d2.getMonth() &&
            d1.getDate() === d2.getDate();
    }

    function dayKey(t) {
        var d = new Date(t);
        return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    }

    function authSig(t) {
        return hashPin(AUTH_SALT + ':' + GATE_HASH + ':' + dayKey(t));
    }

    // 每天 0 点自动刷新一次，让仍开着的页面重新走密码校验
    (function () {
        var now = new Date();
        var next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
        var ms = next - now;
        if (ms > 0) { setTimeout(function () { location.reload(); }, ms); }
    })();

    var granted = false;
    try {
        var v = localStorage.getItem(STORAGE_KEY);
        if (v) {
            var sep = v.indexOf(':');
            if (sep >= 0) {
                var storedTs = parseInt(v.slice(0, sep), 10);
                if (storedTs) {
                    var nowTs = Date.now();
                    granted = (nowTs - storedTs < MAX_AGE) && isSameDay(storedTs, nowTs) && (v === storedTs + ':' + authSig(storedTs));
                }
            }
        }
    } catch (e) {}

    if (granted) {
        // 已放行时刷新活动时间，让 4 小时从「最近一次打开」起算
        try {
            var refreshTs = Date.now();
            localStorage.setItem(STORAGE_KEY, refreshTs + ':' + authSig(refreshTs));
        } catch (e) {}
        return;
    }

    // 未解锁：跳转到 3D 交互密码门（gate-3d.html），解锁后由其回跳原页面
    if (location.pathname.toLowerCase().indexOf('gate-3d.html') === -1) {
        var next = encodeURIComponent(location.href);
        location.replace('gate-3d.html?next=' + next);
        return;
    }

    // 兜底：若已在 gate-3d.html 但脚本被单独引用（异常场景），仍保留原遮罩密码门
    document.body.classList.add('gate-locked');

    function createStyle() {
        var style = document.createElement('style');
        style.textContent =
            '#access-gate{position:fixed;inset:0;z-index:99999;background:#f7f1e8;display:flex;align-items:center;justify-content:center;padding:1rem;}' +
            '#access-gate .gate-card{background:#fffdf9;border:1px solid #ecd9c4;border-radius:14px;padding:2.5rem 2.25rem 2rem;text-align:center;box-shadow:0 10px 30px rgba(90,66,44,0.08);max-width:340px;width:100%;}' +
            '#access-gate h2{margin:0 0 0.5rem;font-size:1.35rem;color:#5a4634;}' +
            '#access-gate .gate-desc{margin:0 0 1.5rem;color:#9a8a76;font-size:0.9rem;}' +
            '#access-gate input{width:100%;text-align:center;font-size:1.7rem;letter-spacing:0.5em;padding:0.6rem 0 0.6rem 0.5em;border:1px solid #e0d2bd;border-radius:8px;outline:none;color:#5a4634;background:#fbf7f0;box-sizing:border-box;}' +
            '#access-gate input:focus{border-color:#e8833a;}' +
            '#access-gate button{margin-top:1.2rem;width:100%;padding:0.7rem;background:#e8833a;color:#fff;border:none;border-radius:8px;font-size:1rem;cursor:pointer;transition:background .2s;}' +
            '#access-gate button:hover{background:#d4722e;}' +
            '#access-gate .gate-error{color:#d4722e;font-size:0.85rem;line-height:1.4;min-height:1.2em;margin-top:0.8rem;}' +
            '#access-gate .gate-note{margin:0.9rem 0 0;color:#9a8a76;font-size:0.78rem;line-height:1.6;}' +
            '#access-gate .gate-ipnote{margin:0 0 1.1rem;padding:0.45rem 0.65rem;color:#9a8a76;font-size:0.76rem;line-height:1.6;background:#fbf7f0;border:1px dashed #e0d2bd;border-radius:8px;}' +
            'body.gate-locked>*:not(#access-gate){display:none!important;}';
        document.head.appendChild(style);
    }

    function createGate() {
        var gate = document.createElement('div');
        gate.id = 'access-gate';
        gate.innerHTML =
            '<div class="gate-card">' +
            '<h2>请输入访问密码</h2>' +
            '<p class="gate-desc">输入密码后即可进入网站</p>' +
            '<p class="gate-ipnote">涉及第三方保密协议与知识产权的内容不在此展示。相关细节的披露会触发违约赔偿，恕不展开。</p>' +
            '<p class="gate-note">本站自 2026年9月30日 起启用访问密码。此前收到分享链接的朋友，若还不知道密码，可以来问我，也可以在作品集首页右下角查看。</p>' +
            '<input id="gate-input" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="off">' +
            '<button id="gate-btn" type="button">进入</button>' +
            '<div class="gate-error" id="gate-error"></div>' +
            '</div>';
        return gate;
    }

    createStyle();
    var gate = createGate();
    document.body.appendChild(gate);

    var input = document.getElementById('gate-input');
    var btn = document.getElementById('gate-btn');
    var err = document.getElementById('gate-error');

    function allow() {
        try {
            var allowTs = Date.now();
            localStorage.setItem(STORAGE_KEY, allowTs + ':' + authSig(allowTs));
        } catch (e) {}
        document.body.classList.remove('gate-locked');
        gate.style.display = 'none';
        // 解锁后内容才恢复渲染，主动触发一次滚动/缩放检测，让弹性动画、视差等按真实布局重新计算
        window.dispatchEvent(new Event('scroll'));
        window.dispatchEvent(new Event('resize'));
    }
    function deny() {
        err.textContent = '密码不正确，请重试';
        input.value = '';
        input.focus();
    }
    function check() {
        if (hashPin(input.value) === GATE_HASH) { allow(); } else { deny(); }
    }

    btn.addEventListener('click', check);
    input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { check(); }
    });
    input.focus();
})();