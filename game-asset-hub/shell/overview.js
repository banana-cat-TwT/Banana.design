/* ------------------------------------------------------------------
   覆盖层内容：全链路总览 / 关于演示
------------------------------------------------------------------ */
import { LINES } from './registry.js';

const STATUS_TEXT = { available: '可用', building: '入口预留', planned: '规划中' };
const STATUS_CLASS = { available: 'chip--available', building: 'chip--building', planned: 'chip--planned' };

const EDGES = [
  { from: 'item', to: 'equipment', label: '网格 / 材质槽 / 尺度', depth: 0 },
  { from: 'character', to: 'animation', label: '骨架 / 蒙皮 / 根运动', depth: 1 },
  { from: 'character', to: 'fx', label: '挂点 / 体型', depth: 2 },
  { from: 'item', to: 'fx', label: '材质色彩', depth: 3 },
  { from: 'character', to: 'equipment', label: '体型 / 挂点', depth: 2 },
  { from: 'animation', to: 'equipment', label: '动作片段 / 穿模校验', depth: 3 },
  { from: 'equipment', to: 'scene', label: '模块化资产', depth: 0 },
  { from: 'animation', to: 'scene', label: '动作片段', depth: 1 },
  { from: 'character', to: 'scene', label: '尺度 / 骨架', depth: 2 },
  { from: 'item', to: 'scene', label: '主道具', depth: 3 },
  { from: 'fx', to: 'scene', label: '特效支点', depth: 4 },
  { from: 'scene', to: 'keyart', label: 'manifest / 渲染预设', depth: 0 }
];

export function renderOverview(root, { currentLine, onGo }) {
  const cards = LINES.map((line) => `
    <div class="chain__line">
      <button class="chain__card ${currentLine === line.id ? 'is-current' : ''}" data-go="${line.id}" type="button">
        <span class="chain__no"><span>${line.no}</span><span>${STATUS_TEXT[line.status]}</span></span>
        <span class="chain__name">${line.name}</span>
        <span class="chain__en">${line.en}</span>
        <span class="chain__steps">
          ${line.steps.map((s) => `<span><b>${s.id}</b>${s.name}</span>`).join('')}
        </span>
        <span class="chain__deps">${line.dependencies.length ? '依赖：' + line.dependencies.map(idLabel).join(' / ') : '独立运行'}</span>
      </button>
    </div>`).join('');

  root.innerHTML = `
    <div class="sheet">
      <div class="sheet__head">
        <div>
          <p class="micro">Dependency map</p>
          <h2>全链路总览</h2>
          <p>${LINES.length} 条线按依赖顺序排列。箭头只连接存在数据依赖的线，并标注传递的产物；规划线可查看只读步骤，不承诺运行。</p>
        </div>
        <button class="icon-btn sheet__close" type="button" data-close aria-label="关闭全链路总览">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="sheet__section">
        <div class="chain" data-chain>${cards}</div>
        <div class="legend">
          <span><i></i>可用</span>
          <span><i class="b"></i>入口预留</span>
          <span><i class="p"></i>规划中</span>
        </div>
      </div>
      <p class="chain__note">访客不会看到“因为上游没做完所以按钮是灰的”。每条可用线都能从提示词独立运行；依赖关系只体现在可选的“带入上游产物”入口与后续契约中。</p>
    </div>`;

  root.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => onGo(btn.dataset.go));
  });

  requestAnimationFrame(() => redrawChain(root));
}

export function redrawChain(root) {
  drawChainGraph(root);
}

function idLabel(id) {
  const line = LINES.find((l) => l.id === id);
  return line ? line.name.split(' ')[0] : id;
}

function drawChainGraph(root) {
  const chain = root.querySelector('[data-chain]');
  if (!chain) return;
  const old = chain.querySelector('.chain__graph');
  if (old) old.remove();
  if (window.innerWidth < 1024) return;

  const cards = new Map();
  chain.querySelectorAll('[data-go]').forEach((el) => {
    const rect = el.getBoundingClientRect();
    const base = chain.getBoundingClientRect();
    cards.set(el.dataset.go, {
      cx: rect.left - base.left + rect.width / 2,
      bottom: rect.bottom - base.top
    });
  });
  const rect = chain.getBoundingClientRect();
  const height = rect.height;
  const maxDepth = 3;
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'chain__graph');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${rect.width} ${height}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:visible';

  EDGES.forEach((edge, index) => {
    const a = cards.get(edge.from);
    const b = cards.get(edge.to);
    if (!a || !b) return;
    const y0 = a.bottom - 4;
    const y1 = b.bottom - 4;
    const dip = 16 + edge.depth * 15;
    const midX = (a.cx + b.cx) / 2;
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', `M ${a.cx} ${y0} C ${a.cx} ${y0 + dip}, ${b.cx} ${y1 + dip}, ${b.cx} ${y1}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'rgba(122,107,84,.55)');
    path.setAttribute('stroke-width', '1');
    path.setAttribute('stroke-dasharray', '3 3');
    svg.appendChild(path);

    const dot = document.createElementNS(svgNS, 'circle');
    dot.setAttribute('cx', String(b.cx));
    dot.setAttribute('cy', String(y1));
    dot.setAttribute('r', '2');
    dot.setAttribute('fill', 'rgba(122,107,84,.7)');
    svg.appendChild(dot);

    const text = document.createElementNS(svgNS, 'text');
    text.setAttribute('x', String(midX));
    // 多条边共用一段横向区间时，按序号错开高度，避免标签互相压住
    text.setAttribute('y', String(y0 + dip * 0.62 + 3 + (index % 3) * 12));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '8.5');
    text.setAttribute('fill', 'rgba(122,107,84,.9)');
    text.setAttribute('font-family', 'Consolas, monospace');
    text.setAttribute('paint-order', 'stroke');
    text.setAttribute('stroke', 'rgba(248,242,230,.92)');
    text.setAttribute('stroke-width', '3');
    text.textContent = edge.label;
    svg.appendChild(text);
  });

  chain.style.paddingBottom = Math.max(44, 44 + maxDepth * 12) + 'px';
  svg.style.height = String(chain.getBoundingClientRect().height) + 'px';
  svg.setAttribute('viewBox', `0 0 ${chain.getBoundingClientRect().width} ${chain.getBoundingClientRect().height}`);
  chain.appendChild(svg);
}

export function renderAbout(root) {
  root.innerHTML = `
    <div class="sheet">
      <div class="sheet__head">
        <div>
          <p class="micro">About this demo</p>
          <h2>关于演示</h2>
          <p>这是一个个人作品集里的交互演示区：用程序化代理产物，把“游戏美术从概念图到成片”的链路讲清楚，而不是只放一个生成按钮。</p>
        </div>
        <button class="icon-btn sheet__close" type="button" data-close aria-label="关闭关于演示">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="about-grid">
        <div>
          <h3>本轮范围</h3>
          <ul class="about-list">
            <li><b>外壳</b>左导航、Hash 路由、深链、参数面板、模块生命周期、全链路总览。</li>
            <li><b>角色线</b>7 步流水线、程序化人形与蒙皮、程序化贴图、QA、角色卡与 manifest。</li>
            <li><b>动画线</b>承接角色骨架的 6 步流水线，四动作片段、脚部锁定与循环校验。</li>
            <li><b>特效线</b>6 步流水线，程序化粒子模拟，序列帧图集与引擎参数清单两档产物。</li>
            <li><b>装备线</b>6 步流水线，头盔 / 胸甲 / 武器按角色骨架挂点绑定，叠加动画片段做穿模校验与试穿导出。</li>
            <li><b>规划线</b>六、七只提供只读步骤预览与依赖说明。</li>
          </ul>
        </div>
        <div>
          <h3>真实性说明</h3>
          <div class="about-box">
            <p>所有图像、网格、贴图、骨骼与 manifest 均由浏览器内的确定性程序生成，标注为“代理产物”。演示模式不发起任何网络请求，不使用真实模型，也不代表真实生成质量。</p>
          </div>
          <div class="about-box">
            <p>真实服务接入位已按契约留好：模块只依赖 <span class="mono">AssetProvider</span> 接口，替换 Provider 即可切换为远端任务，UI、步骤条与产物清单无需重写。</p>
          </div>
        </div>
      </div>
      <div class="about-grid">
        <div>
          <h3>快捷键</h3>
          <ul class="about-list">
            <li><b>← →</b>左导航切换线条，Enter 进入</li>
            <li><b>拖拽</b>旋转视口，滚轮缩放，双击复位</li>
            <li><b>R</b>视口聚焦时复位相机，<b>空格</b>播放 / 暂停待机</li>
            <li><b>Esc</b>关闭覆盖层与产物抽屉</li>
          </ul>
        </div>
        <div>
          <h3>契约版本</h3>
          <div class="about-box">
            <p class="mono" style="font-size:10px;line-height:1.9">
              gah.asset/1 · 产物清单<br>
              gah.character-spec/1 · 角色规格<br>
              gah:event v1 · 事件协议<br>
              Humanoid-24 · 骨骼命名<br>
              skin / hair / cloth · 材质槽
            </p>
          </div>
        </div>
      </div>
    </div>`;
}
