// 每日新闻自动更新脚本
// 流程：抓取新闻源 → DeepSeek 归纳成结构化卡片 → 写入 index.html 今日新闻 + script.js 往期回顾
// 依赖：Node 20+ 原生 fetch，无第三方包

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(process.cwd());
const INDEX = path.join(ROOT, 'index.html');
const SCRIPT = path.join(ROOT, 'script.js');

const API_KEY = process.env.DEEPSEEK_API_KEY;
const API_BASE = process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com';

// 北京时间日期
function today() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sql(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// ---------- 1. 抓新闻源 ----------

const FEEDS = [
  {
    key: 'ai',
    urls: [
      'https://news.google.com/rss/search?q=AI%20OR%20%E5%A4%A7%E6%A8%A1%E5%9E%8B&hl=zh-CN&gl=CN&ceid=CN:zh-Hans',
      'https://www.bing.com/news/search?q=AI+%E5%A4%A7%E6%A8%A1%E5%9E%8B&format=rss',
      'https://www.ithome.com/rss/',
      'https://www.cnbeta.com.tw/backend.php'
    ]
  },
  {
    key: 'game',
    urls: [
      'https://news.google.com/rss/search?q=%E6%B8%B8%E6%88%8F%20AI&hl=zh-CN&gl=CN&ceid=CN:zh-Hans',
      'https://www.bing.com/news/search?q=%E6%B8%B8%E6%88%8F+AI+%E5%8A%A8%E6%80%81&format=rss',
      'https://www.ithome.com/rss/',
      'https://www.cnbeta.com.tw/backend.php'
    ]
  },
  {
    key: 'ai3d',
    urls: [
      'https://news.google.com/rss/search?q=AI%203D%20%E5%BB%BA%E6%A8%A1%20OR%203D%E7%94%9F%E6%88%90&hl=zh-CN&gl=CN&ceid=CN:zh-Hans',
      'https://www.bing.com/news/search?q=AI+3D+%E7%94%9F%E6%88%90+%E5%BB%BA%E6%A8%A1&format=rss',
      'https://www.ithome.com/rss/',
      'https://www.cnbeta.com.tw/backend.php'
    ]
  }
];

function parseRss(xml) {
  const items = [];
  const blocks = xml.split(/<item[\s>]/).slice(1);
  for (const b of blocks) {
    const pick = (tag) => {
      const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
      if (!m) return '';
      return m[1]
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .trim();
    };
    const title = pick('title');
    if (!title) continue;
    items.push({ title, desc: pick('description').slice(0, 200), date: pick('pubDate') });
  }
  return items;
}

async function fetchFeed(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BananaDesignNewsBot/1.0)' },
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parseRss(await res.text());
  } catch (e) {
    console.warn(`[WARN] 新闻源抓取失败 ${url}: ${e.message}`);
    return [];
  }
}

async function collect() {
  const out = { ai: [], game: [], ai3d: [] };
  for (const feed of FEEDS) {
    for (const url of feed.urls) {
      const items = await fetchFeed(url);
      out[feed.key].push(...items);
    }
    // 去重
    const seen = new Set();
    out[feed.key] = out[feed.key].filter((i) => {
      const k = i.title.slice(0, 30);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    console.log(`[INFO] ${feed.key} 抓取到 ${out[feed.key].length} 条`);
  }
  return out;
}

// ---------- 2. 调 DeepSeek 归纳 ----------

async function askDeepSeek(headlines, date, include3d) {
  const formatList = (items) =>
    items.slice(0, 40).map((h, i) => `${i + 1}. ${h.title}`).join('\n');
  const ai3dSection = include3d
    ? `\n\n【AI 3D 行业方向】\n${formatList(headlines.ai3d)}`
    : '';
  const ai3dSchema = include3d
    ? `,\n  "ai3d": { "preview": "一句话概括本期AI 3D行业要点（不超过60字，用、分隔）", "cards": [{"title":"标题","desc":"60-90字说明，只写清单里能推断出的信息","tags":["标签1","标签2","标签3"]}] }`
    : '';

  const payload = {
    model: 'deepseek-chat',
    temperature: 0.3,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          '你是游戏、AI 与 3D 行业的资深新闻编辑。只依据用户提供的标题清单归纳，不要编造清单之外的事实、数字或人名。输出严格 JSON。'
      },
      {
        role: 'user',
        content: `今天是 ${date}。以下是今天抓到的新闻标题：\n\n【AI 方向】\n${formatList(headlines.ai)}\n\n【游戏方向】\n${formatList(headlines.game)}${ai3dSection}\n\n请各挑出最重要的 4 条，输出 JSON：\n{\n  "ai": { "preview": "一句话概括本期AI要点（不超过60字，用、分隔）", "cards": [{"title":"标题","desc":"60-90字说明，只写清单里能推断出的信息","tags":["标签1","标签2","标签3"]}] },\n  "game": { "preview": "...", "cards": [...] }${ai3dSchema}\n}\n要求：cards 必须 4 条；tags 必须 3 个短词；不要出现"据清单""标题显示"等措辞；不确定的信息用"待确认"表述，不要造假。`
      }
    ]
  };

  const res = await fetch(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120000)
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`DeepSeek API ${res.status}: ${body.slice(0, 300)}`);
  }

  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  const json = JSON.parse(text.replace(/^```json\s*/i, '').replace(/```$/, '').trim());
  return json;
}

function validate(json, include3d) {
  const check = (side) => {
    if (!json[side] || !Array.isArray(json[side].cards)) throw new Error(`${side} 结构缺失`);
    if (json[side].cards.length < 4) throw new Error(`${side} 卡片不足 4 条`);
    json[side].cards = json[side].cards.slice(0, 4).map((c) => ({
      title: String(c.title || '').slice(0, 60),
      desc: String(c.desc || '').slice(0, 200),
      tags: (Array.isArray(c.tags) ? c.tags : []).slice(0, 3).map((t) => String(t).slice(0, 12))
    }));
    json[side].preview = String(json[side].preview || '').slice(0, 120);
    if (json[side].cards.some((c) => !c.title)) throw new Error(`${side} 存在空标题`);
  };
  check('ai');
  check('game');
  if (include3d) {
    try {
      check('ai3d');
    } catch (e) {
      console.warn(`[WARN] AI 3D 卡片生成失败，本次跳过该栏目: ${e.message}`);
      delete json.ai3d;
    }
  }
  return json;
}

// ---------- 3. 写回页面 ----------

const NUMS = ['①', '②', '③'];

function renderCards(cards, EOL) {
  return cards
    .slice(0, 3)
    .map(
      (c, i) => `                        <div class="news-card news-card-${i + 1} elastic-element">
                            <div class="news-number">${NUMS[i]}</div>
                            <div class="news-info">
                                <h3>${esc(c.title)}</h3>
                                <p>${esc(c.desc)}</p>
                                <div class="news-tags">
${c.tags.map((t) => `                                    <span class="tag">${esc(t)}</span>`).join(EOL)}
                                </div>
                            </div>
                        </div>`
    )
    .join(EOL + EOL);
}

function patchIndex(html, date, json, include3d) {
  let out = html;
  const EOL = out.includes('\r\n') ? '\r\n' : '\n';

  // 标题日期
  const dateRe = /(每日新闻<\/span>\s*\|\s*)\d{4}-\d{2}-\d{2}/;
  if (!dateRe.test(out)) throw new Error('未找到每日新闻标题日期');
  out = out.replace(dateRe, `$1${date}`);

  // 两个容器
  const replaceContainer = (src, id, cards) => {
    const open = `<div class="news-container" id="${id}">`;
    const i = src.indexOf(open);
    if (i === -1) throw new Error(`未找到容器 ${id}`);
    const start = i + open.length;
    const endMarker = '<button class="news-slider-btn next-btn"';
    const j = src.indexOf(endMarker, start);
    if (j === -1) throw new Error(`未找到 ${id} 的结束位置`);
    const body = `${EOL}${renderCards(cards, EOL)}${EOL}                    </div>${EOL}                    `;
    return src.slice(0, start) + body + src.slice(j);
  };

  out = replaceContainer(out, 'aiNewsContainer', json.ai.cards);
  out = replaceContainer(out, 'gameNewsContainer', json.game.cards);
  if (include3d) out = replaceContainer(out, 'ai3dNewsContainer', json.ai3d.cards);
  return out;
}

function patchArchive(js, category, date, entry) {
  const EOL = js.includes('\r\n') ? '\r\n' : '\n';
  const markerMatch = new RegExp(`\\r?\\n    ${category}: \\{\\r?\\n`).exec(js);
  if (!markerMatch) throw new Error(`未找到 archiveData.${category}`);

  const insertAt = markerMatch.index + markerMatch[0].length;
  const nextCategory = js.slice(insertAt).search(/\r?\n {4}[A-Za-z_$][\w$]*: \{/);
  const blockEnd = nextCategory === -1 ? js.length : insertAt + nextCategory;
  const existing = js.slice(insertAt, blockEnd);
  if (existing.includes(`'${date}':`)) {
    console.log(`[INFO] archiveData.${category} 已存在 ${date}，跳过插入`);
    return js;
  }

  const cardsJs = entry.cards
    .map(
      (c) =>
        `            { title: '${sql(c.title)}', desc: '${sql(c.desc)}', tags: [${c.tags
          .map((t) => `'${sql(t)}'`)
          .join(', ')}] }`
    )
    .join(`,${EOL}`);

  const block = `        '${date}': { preview: '${sql(entry.preview)}', cards: [${EOL}${cardsJs}${EOL}        ]},${EOL}`;

  return js.slice(0, insertAt) + block + js.slice(insertAt);
}

// ---------- 4. 主流程 ----------

async function main() {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error('缺少 DEEPSEEK_API_KEY 环境变量');
  }
  const date = today();
  console.log(`[INFO] 开始更新 ${date}`);

  const headlines = await collect();
  if (headlines.ai.length < 3 || headlines.game.length < 3) {
    throw new Error('新闻源抓取不足，本次跳过（避免写入无效内容）');
  }

  const has3d = headlines.ai3d.length >= 3;
  if (!has3d) console.warn('[WARN] AI 3D 新闻源不足 3 条，本次跳过该栏目');

  const json = validate(await askDeepSeek(headlines, date, has3d), has3d);
  const include3d = !!json.ai3d;
  console.log('[INFO] DeepSeek 归纳完成');

  const indexPath = INDEX;
  const scriptPath = SCRIPT;

  const html = fs.readFileSync(indexPath, 'utf8');
  fs.writeFileSync(indexPath, patchIndex(html, date, json, include3d), 'utf8');

  let js = fs.readFileSync(scriptPath, 'utf8');
  js = patchArchive(js, 'ai', date, json.ai);
  js = patchArchive(js, 'game', date, json.game);
  if (include3d) js = patchArchive(js, 'ai3d', date, json.ai3d);
  fs.writeFileSync(scriptPath, js, 'utf8');

  console.log(`[OK] 已写入 ${date}：AI ${json.ai.cards.length} 条 / 游戏 ${json.game.cards.length} 条${include3d ? ' / AI 3D ' + json.ai3d.cards.length + ' 条' : ''}`);
}

module.exports = { patchIndex, patchArchive, validate, renderCards };

if (require.main === module) {
  main().catch((e) => {
    console.error('[FATAL]', e.message);
    process.exit(1);
  });
}
