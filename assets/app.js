(function () {
  'use strict';
  const D = window.ZHINENG_DATA;
  const main = document.getElementById('main');
  if (!D) { main.innerHTML = '<div class="card">資料載入失敗，請稍後再試。</div>'; return; }

  // ---------- helpers ----------
  const TZ_MS = 8 * 3600 * 1000;
  const pad = n => String(n).padStart(2, '0');
  const d8 = ms => { const d = new Date(ms + TZ_MS); return d; };
  const fmtDT = ms => { const d = d8(ms); return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const fmtD = ms => { const d = d8(ms); return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`; };
  const fmtMD = ms => { const d = d8(ms); return `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`; };
  const num = (v, dp = 2) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const money = (v, dp = 2) => (v < 0 ? '-$' : '$') + num(Math.abs(v), dp);
  const sMoney = (v, dp = 2) => (v > 0 ? '+' : '') + money(v, dp);
  const pct = (v, dp = 2) => (v > 0 ? '+' : '') + num(v, dp) + '%';
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const dur = m => { m = Math.round(m); if (m < 60) return m + ' 分'; const h = Math.floor(m / 60); if (h < 24) return `${h} 時 ${m % 60} 分`; return `${Math.floor(h / 24)} 天 ${h % 24} 時`; };
  const sym = s => s.replace(/USDT$/, '');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const kpi = (label, val, foot = '', c = '') => `<div class="card"><div class="kpi-label">${label}</div><div class="kpi-val ${c}">${val}</div>${foot ? `<div class="kpi-foot">${foot}</div>` : ''}</div>`;
  const GREEN = '#0e9f6e', RED = '#e02424', BLUE = '#1a56db';

  Chart.defaults.font.family = "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC','Microsoft JhengHei',sans-serif";
  Chart.defaults.font.size = 11;
  Chart.defaults.color = '#6b7280';
  Chart.defaults.maintainAspectRatio = false;
  let charts = [];
  const mk = (id, cfg) => { const c = new Chart(document.getElementById(id), cfg); charts.push(c); return c; };
  const killCharts = () => { charts.forEach(c => c.destroy()); charts = []; };
  const barCfg = (labels, data, opts = {}) => ({
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: data.map(v => v >= 0 ? 'rgba(14,159,110,.8)' : 'rgba(224,36,36,.8)'), borderRadius: 4, maxBarThickness: 38 }] },
    options: Object.assign({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => sMoney(c.raw) } } }, scales: { x: { grid: { display: false } }, y: { grid: { color: '#f1f2f4' } } } }, opts)
  });

  // ---------- dataset (含歷史專案) ----------
  const HAS_PART = D.trades.some(t => t.src === 'partial'), HAS_HIST = D.trades.some(t => t.src === 'history');
  const ALL_LABEL = HAS_HIST ? (HAS_PART ? '全部（含歷史專案與部分平倉）' : '全部（含歷史專案）') : '全部';
  const DS_LABELS = (() => { const out = {}; let prev = -1; const L = { all: ALL_LABEL, current: HAS_HIST ? '僅目前專案' : '僅目前專案', closed: '僅已完全平倉' };
    Object.keys(L).forEach(k => { const ds = D.datasets[k]; if (!ds) return; const n = D.trades.filter(t => ds.sources.includes(t.src)).length; if (n !== prev) { out[k] = L[k]; prev = n; } });
    return out; })();
  const SRC_TAG = { current: ['已完全平倉', 'src-cur'], partial: ['部分平倉', 'src-mh'], history: ['歷史專案', 'src-mh'] };
  let dsKey = D.defaultDataset || 'all', X, S;
  function setDataset(k) {
    dsKey = DS_LABELS[k] ? k : 'all';
    const ds = D.datasets[dsKey];
    X = Object.assign({}, ds, { trades: D.trades.filter(t => ds.sources.includes(t.src)) });
    S = X.summary;
    document.getElementById('rangeBadge').textContent = `${fmtD(S.firstOpen)} — ${fmtD(S.lastClose)}`;
    buildMonthNav();
  }
  const dsBar = () => Object.keys(DS_LABELS).length < 2 ? '' : `<div class="ds-bar"><span class="ds-label">統計範圍</span><span class="seg ds-seg" id="segDs">${Object.keys(DS_LABELS).map(k => `<button data-ds="${k}" class="${k === dsKey ? 'on' : ''}">${DS_LABELS[k]}</button>`).join('')}</span></div>`;
  const histNotice = () => { const A = D.accounts || {}, cur = A.current || {}, ac = D.archiveCounts || {}, nh = ac.history || 0;
    const np = D.trades.filter(t => t.src === 'partial').length, nc = D.trades.filter(t => t.src === 'current').length;
    const h = A.history || {}, rng = h.firstClose ? `（${fmtD(h.firstClose).replace(/\./g, '/')} — ${fmtD(h.lastClose).replace(/\./g, '/')}）` : '';
    const histTxt = nh ? `另外以 <code>history: true</code> 查詢到 <b>${nh}</b> 筆歷史專案平倉紀錄${rng}。` : `以 <code>history: true</code> 查詢歷史專案目前回傳 <b>0</b> 筆。`;
    return `<div class="notice">ℹ️ <b>資料口徑說明：</b>幣安顯示「${esc(cur.nickname || D.lead.detail.nickname)}」已關閉專案次數（closeLeadCount）為 <b>${cur.closeLeadCount ?? '—'}</b>，${histTxt}幣安公開介面僅保留約 120 天的平倉明細，本站已永久歸檔所有抓到的紀錄，之後即使被幣安清掉也不會消失。${np ? `此帶單員有分批減倉：尚未完全平倉的單（${np} 筆）會顯示「部分平倉」，其盈虧為<b>目前為止已實現的部分</b>，並以最後一次平倉時間歸入月份、不計入平均持倉時間；已完全平倉 ${nc} 筆。切換「僅已完全平倉」可排除這些單。` : `目前平倉明細 ${nc} 筆皆為已完全平倉。`}</div>`; };
  const srcTag = src => { const t = SRC_TAG[src] || [src, '']; return `<span class="tag ${t[1]}">${t[0]}</span>`; };

  // ---------- header ----------
  document.getElementById('updatedPill').innerHTML = `<span class="dot"></span><span class="lbl">最後更新：</span>${esc(D.generatedAtText)} (UTC+8)`;

  // ---------- sidebar ----------
  // 月報酬率（保證金加權）= 該月 Σ已實現盈虧 ÷ 該月 Σ開倉保證金（均價 × 最大持倉量 ÷ 槓桿）
  const RET_BASIS = '保證金加權報酬率 = 該月已實現盈虧 ÷ 該月所有平倉單的開倉保證金合計（均價 × 最大持倉量 ÷ 槓桿）';
  const r1 = v => Math.round(v * 10) / 10;
  const pctPill = (v, title) => `<span class="nb ${cls(v)}" title="${esc(title)}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
  function buildMonthNav() {
    const years = {};
    X.monthly.forEach(m => (years[m.month.slice(0, 4)] = years[m.month.slice(0, 4)] || []).push(m));
    document.getElementById('monthNav').innerHTML = Object.keys(years).sort().reverse().map(y => {
      const ms = years[y], tot = r1(ms.reduce((a, m) => a + r1(m.retPct), 0)), totPnl = ms.reduce((a, m) => a + m.pnl, 0);
      return `<div class="sidebar-group"><div class="sidebar-group-row"><span class="sidebar-group-label">${y} 月份報告</span>` +
        pctPill(tot, `${y} 總和 = 各月百分比相加（${ms.map(m => `${+m.month.slice(5)}月 ${r1(m.retPct) > 0 ? '+' : ''}${r1(m.retPct).toFixed(1)}%`).join(' + ')}）\n合計已實現盈虧 ${sMoney(totPnl)}\n${RET_BASIS}`) + `</div>` +
        ms.slice().reverse().map(m => `<div class="nav-item" data-route="m-${m.month}"><span class="nav-item-label">${+m.month.slice(5)} 月</span>${pctPill(r1(m.retPct), `${m.month.replace('-', '/')} 已實現盈虧 ${sMoney(m.pnl)} ÷ 開倉保證金 ${money(m.margin)}（${m.count} 筆）\n${RET_BASIS}`)}</div>`).join('') +
        `</div>`;
    }).join('');
  }
  const sidebar = document.getElementById('sidebar'), backdrop = document.getElementById('backdrop');
  const closeMenu = () => { sidebar.classList.remove('open'); backdrop.classList.remove('show'); };
  document.getElementById('menuBtn').onclick = () => { sidebar.classList.toggle('open'); backdrop.classList.toggle('show'); };
  backdrop.onclick = closeMenu;
  sidebar.addEventListener('click', e => { const it = e.target.closest('.nav-item'); if (it) { location.hash = it.dataset.route; closeMenu(); } });
  main.addEventListener('click', e => { const b = e.target.closest('#segDs button'); if (!b || b.dataset.ds === dsKey) return; setDataset(b.dataset.ds); route(true); });
  setDataset(dsKey);

  // ---------- overview ----------
  function overview() {
    const L0 = D.lead, de = L0.detail, pf = L0.performance;
    const RNG = ['7D', '30D', '90D', '180D', '365D'];
    const copyRoi = +de.copyAum > 0 ? +de.copierPnl / +de.copyAum * 100 : 0;
    main.innerHTML = `
      <div class="page-title">總覽</div>
      <div class="page-sub">${DS_LABELS[dsKey]} · 平倉明細 ${S.count} 筆（${fmtD(S.firstOpen)} — ${fmtD(S.lastClose)}，時間皆為 UTC+8）</div>
      ${dsBar()}${histNotice()}
      <div class="grid kpis">
        ${RNG.map(t => kpi(`${t} ROI`, pct(pf[t].roi), `盈虧 ${sMoney(pf[t].pnl, 0)}`, cls(pf[t].roi))).join('')}
        ${kpi('累計平倉盈虧', sMoney(S.pnl), `平均每筆 ${sMoney(S.avgPnl)}`, cls(S.pnl))}
        ${kpi('總勝率（平倉）', num(S.winRate, 1) + '%', `${S.wins} 勝 / ${S.losses} 負 · 幣安訂單勝率 30D ${num(pf['30D'].winRate, 1)}%（${pf['30D'].winOrders}/${pf['30D'].totalOrder}）`)}
        ${kpi('總平倉筆數', S.count, Object.entries(X.trades.reduce((a, t) => (a[t.src] = (a[t.src] || 0) + 1, a), {})).map(([k, v]) => `${(SRC_TAG[k] || [k])[0]} ${v}`).join(' · '))}
        ${kpi('最大單筆虧損', S.maxLoss < 0 ? sMoney(S.maxLoss) : '無虧損單', (() => { const t = X.trades.find(t => t.key === S.maxLossTrade); return t && S.maxLoss < 0 ? `${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} ${t.leverage}x · ${fmtD(t.closed)} · ${(SRC_TAG[t.src] || [t.src])[0]}` : '本範圍全部平倉皆獲利'; })(), S.maxLoss < 0 ? 'neg' : '')}
        ${kpi('最大單筆獲利', sMoney(S.maxWin), (() => { const t = X.trades.reduce((a, t) => !a || t.pnl > a.pnl ? t : a, null); return t ? `${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} ${t.leverage}x · ${fmtD(t.closed)}` : ''; })(), 'pos')}
        ${kpi('最大回撤 30D / 90D / 180D', `${num(pf['30D'].mdd)}% / ${num(pf['90D'].mdd)}% / ${num(pf['180D'].mdd)}%`, '幣安官方 MDD', 'neg')}
        ${kpi('平均持倉時間', dur(S.avgHoldMin), `中位數 ${dur(S.medianHoldMin)}${HAS_PART ? ' · 不含部分平倉' : ''}`)}
        ${kpi('管理資金 (AUM)', '$' + num(de.aumAmount, 0), `帶單本金 $${num(de.marginBalance, 0)} · 跟單資金 $${num(de.copyAum, 0)}`)}
        ${kpi('跟單者累計盈虧', sMoney(+de.copierPnl, 0), `約為跟單資金的 ${num(copyRoi, 1)}%（粗估）`, cls(+de.copierPnl))}
      </div>

      <div class="section-title">多週期績效對照（幣安官方）</div>
      <div class="card"><div class="tbl-wrap"><table class="cmp">
        <thead><tr><th>指標</th>${RNG.map(t => `<th>${t}</th>`).join('')}</tr></thead>
        <tbody>
          <tr><td>ROI</td>${RNG.map(t => `<td class="${cls(pf[t].roi)}">${pct(pf[t].roi)}</td>`).join('')}</tr>
          <tr><td>盈虧 (USDT)</td>${RNG.map(t => `<td class="${cls(pf[t].pnl)}">${sMoney(pf[t].pnl, 0)}</td>`).join('')}</tr>
          <tr><td>最大回撤 MDD</td>${RNG.map(t => `<td>${num(pf[t].mdd)}%</td>`).join('')}</tr>
          <tr><td>訂單勝率</td>${RNG.map(t => `<td>${num(pf[t].winRate, 1)}%（${pf[t].winOrders}/${pf[t].totalOrder}）</td>`).join('')}</tr>
          <tr><td>跟單者盈虧 (USDT)</td>${RNG.map(t => `<td class="${cls(pf[t].copierPnl)}">${sMoney(pf[t].copierPnl, 0)}</td>`).join('')}</tr>
        </tbody></table></div>
        <div class="note">幣安的 ROI／盈虧為官方統計口徑（可能含未實現盈虧與資金費等），與本站「逐筆平倉已實現盈虧」不同；兩者並列僅供對照。</div>
      </div>

      <div class="section-title">帶單員資訊</div>
      <div class="card"><div class="tbl-wrap"><table class="cmp info"><tbody>
        <tr><td>專案類型</td><td>${esc(de.portfolioType === 'SIGNAL' ? '訊號帶單（SIGNAL）' : de.portfolioType === 'PUBLIC' ? '公開帶單（PUBLIC）' : (de.portfolioType || '—'))} · ${esc((de.tags || []).join(' / '))}</td></tr>
        <tr><td>leadPortfolioId</td><td>${L0.id}</td></tr>
        <tr><td>開始帶單</td><td>${fmtD(de.startTime)}（已帶單 ${Math.max(1, Math.floor((D.generatedAt - de.startTime) / 86400000))} 天）</td></tr>
        <tr><td>已關閉專案次數 closeLeadCount</td><td>${de.closeLeadCount ?? '—'}</td></tr>
        <tr><td>跟單人數</td><td>${de.currentCopyCount} / ${de.maxCopyCount}（累計跟單 ${de.totalCopyCount} 人）</td></tr>
        <tr><td>帶單本金 marginBalance</td><td>$${num(de.marginBalance)}</td></tr>
        <tr><td>收益分潤</td><td>${num(de.profitSharingRate, 0)}%</td></tr>
        ${D.privateLead ? (() => { const pv = D.privateLead, pd = pv.detail, pp = pv.performance || {}; return `<tr><td>關聯私域專案</td><td style="white-space:normal;line-height:1.7">ID ${esc(pd.leadPortfolioId)} · 分潤 ${num(pd.profitSharingRate, 0)}% · 跟單 ${pd.currentCopyCount} / ${pd.maxCopyCount} 人 · 帶單本金 $${num(pd.marginBalance, 0)} · 跟單者累計盈虧 ${sMoney(+pd.copierPnl, 0)}${pp['30D'] ? ` · 30D ROI ${pct(pp['30D'].roi)}（MDD ${num(pp['30D'].mdd)}%）· 90D ROI ${pct(pp['90D'].roi)}` : ''}<br><span class="muted">私域專案的逐筆平倉明細公開介面未提供（查詢回傳 0 筆），本站逐筆統計僅含公開專案。</span></td></tr>`; })() : ''}
        <tr><td>夏普值 Sharpe</td><td>${num(de.sharpRatio, 2)}</td></tr>
        <tr><td>最低跟單金額</td><td>$${num(de.fixedRadioMinCopyUsd, 0)}</td></tr>
        <tr><td>自我介紹</td><td style="white-space:normal;line-height:1.7;min-width:260px">${esc(de.descTranslate || de.description || '—')}</td></tr>
      </tbody></table></div></div>

      <div class="section-title">即時持倉狀態</div>
      <div class="card">${D.openPositions.length ? `<div class="tbl-wrap"><table><thead><tr><th>幣種</th><th>方向</th><th>數量</th><th>開倉均價</th><th>標記價格</th><th>未實現盈虧</th><th>槓桿</th></tr></thead><tbody>${D.openPositions.map(p => { const amt = +p.positionAmount; const side = p.positionSide === 'BOTH' ? (amt > 0 ? 'Long' : 'Short') : (p.positionSide === 'LONG' ? 'Long' : 'Short'); return `<tr><td><b>${sym(p.symbol)}</b></td><td><span class="tag ${side.toLowerCase()}">${side === 'Long' ? '多' : '空'}</span></td><td>${num(Math.abs(amt), 4)}</td><td>${num(+p.entryPrice, 4)}</td><td>${num(+p.markPrice, 4)}</td><td class="${cls(+p.unrealizedProfit)}">${sMoney(+p.unrealizedProfit)}</td><td>${p.leverage}x</td></tr>`; }).join('')}</tbody></table></div>`
        : D.positionShow === false || (D.positionShow == null && D.lead.detail.positionShow === false) ? `<span class="hidden-badge">🔒 持倉已隱藏（僅跟單可見）</span><div class="note" style="margin-top:10px">帶單員已開啟隱藏倉位，幣安公開介面無法讀取未平倉明細；實際可能有持倉，跟單後才看得到。資料時間 ${esc(D.generatedAtText)}</div>`
        : `<span class="empty-badge">⏸ 目前無持倉</span><span style="margin-left:10px;color:var(--sub);font-size:12px">資料時間 ${esc(D.generatedAtText)}</span>`}</div>

      <div class="section-title">績效走勢</div>
      <div class="card"><div class="card-h"><span class="card-t">累計 ROI / 盈虧走勢（幣安官方）</span>
        <span style="display:flex;gap:8px;flex-wrap:wrap"><span class="seg" id="segType"><button data-v="ROI" class="on">ROI %</button><button data-v="PNL">盈虧 USDT</button></span><span class="seg" id="segRange"><button data-v="30D">30D</button><button data-v="90D" class="on">90D</button><button data-v="180D">180D</button><button data-v="365D">365D</button></span></span></div>
        <div class="chart-box"><canvas id="cTrend"></canvas></div></div>

      <div class="card" style="margin-top:14px"><div class="card-h"><span class="card-t">累計已實現盈虧曲線（逐筆平倉 · ${DS_LABELS[dsKey]}）</span></div><div class="chart-box"><canvas id="cCum"></canvas></div></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">各月已實現盈虧</span></div><div class="chart-box sm"><canvas id="cMonth"></canvas></div></div>
        <div class="card"><div class="card-h"><span class="card-t">各幣種已實現盈虧</span></div><div class="chart-box sm"><canvas id="cSym"></canvas></div></div>
      </div>
      <div class="card" style="margin-top:14px"><div class="card-h"><span class="card-t">幣種統計表</span></div><div class="tbl-wrap"><table class="cmp"><thead><tr><th>幣種</th><th>筆數</th><th>勝率</th><th>已實現盈虧</th><th>平均每筆</th><th>最大單筆</th><th>平均持倉</th></tr></thead><tbody>
        ${X.symbols.map(s => `<tr><td><b>${sym(s.symbol)}</b></td><td>${s.count}</td><td>${num(s.winRate, 1)}%</td><td class="${cls(s.pnl)}">${sMoney(s.pnl)}</td><td>${sMoney(s.avgPnl)}</td><td>${sMoney(s.maxWin)}</td><td>${dur(s.avgHoldMin)}</td></tr>`).join('')}
      </tbody></table></div></div>

      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">多空筆數與盈虧</span></div><div class="chart-box sm"><canvas id="cSide"></canvas></div>
          <div class="note">做多 ${X.sides.Long.count} 筆 · ${sMoney(X.sides.Long.pnl)} · 勝率 ${num(X.sides.Long.winRate, 1)}%　｜　做空 ${X.sides.Short.count} 筆 · ${sMoney(X.sides.Short.pnl)} · 勝率 ${num(X.sides.Short.winRate, 1)}%</div></div>
        <div class="card"><div class="card-h"><span class="card-t">持倉時間分佈</span></div><div class="chart-box sm"><canvas id="cHold"></canvas></div></div>
      </div>`;

    // trend chart
    const st = { type: 'ROI', range: '90D' };
    const trend = mk('cTrend', { type: 'line', data: { labels: [], datasets: [{ data: [], borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .25, pointRadius: 0, borderWidth: 2 }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => st.type === 'ROI' ? pct(c.raw) : sMoney(c.raw) } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    const drawTrend = () => {
      const pts = D.lead.charts[`${st.type}_${st.range}`] || [];
      trend.data.labels = pts.map(p => fmtMD(p[0]));
      trend.data.datasets[0].data = pts.map(p => p[1]);
      trend.update();
      main.querySelector('#cTrend').closest('.card').querySelector('.card-t').textContent = `累計 ${st.type === 'ROI' ? 'ROI (%)' : '盈虧 (USDT)'} 走勢（${st.range}）`;
    };
    [['segType', 'type'], ['segRange', 'range']].forEach(([id, key]) => {
      document.getElementById(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; st[key] = b.dataset.v; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawTrend(); };
    });
    drawTrend();

    const cumT = X.trades.slice().sort((a, b) => a.closed - b.closed); let acc = 0;
    const cumPts = cumT.map(t => (acc += t.pnl, +acc.toFixed(2)));
    mk('cCum', { type: 'line', data: { labels: cumT.map(t => fmtMD(t.closed)), datasets: [{ data: cumPts, borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .15, borderWidth: 2,
      pointRadius: cumT.map(t => t.src === 'current' ? 0 : 2.5), pointBackgroundColor: cumT.map(t => t.src === 'history' ? RED : BLUE) }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { title: c => { const t = cumT[c[0].dataIndex]; return `${fmtDT(t.closed)} · ${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} · ${(SRC_TAG[t.src] || [t.src])[0]}`; }, label: c => `單筆 ${sMoney(cumT[c.dataIndex].pnl)} · 累計 ${sMoney(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    mk('cMonth', barCfg(X.monthly.map(m => m.month.replace('-', '/')), X.monthly.map(m => +m.pnl.toFixed(2))));
    mk('cSym', barCfg(X.symbols.map(s => sym(s.symbol)), X.symbols.map(s => +s.pnl.toFixed(2)), { indexAxis: 'y', scales: { x: { grid: { color: '#f1f2f4' } }, y: { grid: { display: false } } } }));
    mk('cSide', { type: 'bar', data: { labels: ['做多 Long', '做空 Short'], datasets: [
      { label: '筆數', data: [X.sides.Long.count, X.sides.Short.count], backgroundColor: 'rgba(26,86,219,.75)', yAxisID: 'y', borderRadius: 4, maxBarThickness: 46 },
      { label: '已實現盈虧 (USDT)', data: [+X.sides.Long.pnl.toFixed(2), +X.sides.Short.pnl.toFixed(2)], backgroundColor: 'rgba(14,159,110,.75)', yAxisID: 'y1', borderRadius: 4, maxBarThickness: 46 }] },
      options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { grid: { display: false } }, y: { position: 'left', grid: { color: '#f1f2f4' }, title: { display: true, text: '筆數' } }, y1: { position: 'right', grid: { display: false }, title: { display: true, text: 'USDT' } } } } });
    mk('cHold', { type: 'bar', data: { labels: X.holdDist.map(h => h.label), datasets: [
      { label: '筆數', data: X.holdDist.map(h => h.count), backgroundColor: 'rgba(26,86,219,.75)', yAxisID: 'y', borderRadius: 4, maxBarThickness: 40 },
      { type: 'line', label: '盈虧 (USDT)', data: X.holdDist.map(h => +h.pnl.toFixed(2)), borderColor: GREEN, backgroundColor: GREEN, yAxisID: 'y1', tension: .3 }] },
      options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { grid: { display: false } }, y: { grid: { color: '#f1f2f4' }, title: { display: true, text: '筆數' } }, y1: { position: 'right', grid: { display: false }, title: { display: true, text: 'USDT' } } } } });
  }

  // ---------- simulator ----------
  const simState = { capital: 1000, share: +(D.lead.detail.profitSharingRate || 15), mult: 1, slip: 5, range: '30D' };
  function simulator() {
    main.innerHTML = `
      <div class="page-title">跟單試算</div>
      <div class="page-sub">以幣安官方歷史績效（固定比率跟單）換算，已扣收益分潤與滑點折扣；歷史績效不代表未來報酬。注意：帶單員 ROI 為其本金口徑，跟單者實際報酬通常明顯較低（本帶單員跟單者累計盈虧僅約為跟單資金的 ${num(+D.lead.detail.copyAum > 0 ? +D.lead.detail.copierPnl / +D.lead.detail.copyAum * 100 : 0, 1)}%），試算結果請當作上限參考。</div>
      <div class="card"><div class="grid form">
        <div><label>投入本金 (USDT)</label><input type="number" id="iCap" min="0" step="100" value="${simState.capital}"></div>
        <div><label>收益分潤比例 (%)</label><input type="number" id="iShare" min="0" max="100" step="1" value="${simState.share}"></div>
        <div><label>跟單倍率 (x)</label><input type="number" id="iMult" min="0" step="0.1" value="${simState.mult}"></div>
        <div><label>滑點折扣估算 (%)</label><input type="number" id="iSlip" min="0" max="100" step="1" value="${simState.slip}"></div>
      </div></div>
      <div class="section-title">預估淨收益</div>
      <div class="grid kpis" id="simCards"></div>
      <div class="warn" id="simWarn"></div>
      <div class="section-title">模擬資金曲線</div>
      <div class="card"><div class="card-h"><span class="card-t" id="simTitle"></span><span class="seg" id="segSim"><button data-v="30D">30D</button><button data-v="90D">90D</button><button data-v="180D">180D</button><button data-v="365D">365D</button></span></div>
        <div class="chart-box"><canvas id="cSim"></canvas></div>
        <div class="note">曲線以幣安每日累計 ROI 序列 × 本金 × 跟單倍率換算，獲利部分再扣滑點折扣與分潤（簡化估算，實際分潤依幣安結算週期與高水位計算）。</div></div>`;
    const sim = mk('cSim', { type: 'line', data: { labels: [], datasets: [
      { label: '模擬淨值 (USDT)', data: [], borderColor: BLUE, backgroundColor: 'rgba(26,86,219,.08)', fill: true, tension: .25, pointRadius: 0, borderWidth: 2 },
      { label: '投入本金', data: [], borderColor: '#9ca3af', borderDash: [5, 5], pointRadius: 0, borderWidth: 1 }] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}：${money(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: '#f1f2f4' } } } } });
    const netGain = (gross) => gross > 0 ? gross * (1 - simState.slip / 100) * (1 - simState.share / 100) : gross * (1 + simState.slip / 100);
    const calc = () => {
      simState.capital = Math.max(0, +document.getElementById('iCap').value || 0);
      simState.share = Math.min(100, Math.max(0, +document.getElementById('iShare').value || 0));
      simState.mult = Math.max(0, +document.getElementById('iMult').value || 0);
      simState.slip = Math.min(100, Math.max(0, +document.getElementById('iSlip').value || 0));
      const perf = D.lead.performance, base = simState.capital * simState.mult;
      let cards = '';
      ['7D', '30D', '90D', '180D', '365D'].forEach(t => {
        const g = base * perf[t].roi / 100, n = netGain(g);
        cards += kpi(`近 ${t} 績效換算淨收益`, sMoney(n), `歷史 ROI ${pct(perf[t].roi)} → 淨報酬 ${pct(simState.capital ? n / simState.capital * 100 : 0)}`, cls(n));
      });
      const mdd = Math.max(perf['30D'].mdd, perf['90D'].mdd, perf['180D'].mdd), ddAmt = base * mdd / 100;
      cards += kpi('歷史最大回撤金額', '-' + money(ddAmt), `MDD ${num(mdd)}% × 本金 × ${simState.mult}x`, 'neg');
      cards += kpi('建議總止損參考', money(ddAmt * 1.25, 0) + ' ~ ' + money(ddAmt * 1.5, 0), '約為歷史 MDD 的 1.25～1.5 倍');
      document.getElementById('simCards').innerHTML = cards;
      document.getElementById('simWarn').innerHTML = `⚠️ ${esc(D.lead.detail.nickname)}歷史最大回撤 ${num(mdd)}%：以 ${money(simState.capital, 0)} × ${simState.mult}x 計算，中途可能浮虧約 <b>${money(ddAmt, 0)}</b>。止損總額若設太窄，正常回調就可能被強制平倉出場；若不設止損，極端行情需自行監控。`;
      const pts = D.lead.charts['ROI_' + simState.range] || [];
      sim.data.labels = pts.map(p => fmtMD(p[0]));
      sim.data.datasets[0].data = pts.map(p => +(simState.capital + netGain(base * p[1] / 100)).toFixed(2));
      sim.data.datasets[1].data = pts.map(() => simState.capital);
      sim.update();
      document.getElementById('simTitle').textContent = `模擬淨值曲線（${simState.range} · 本金 ${money(simState.capital, 0)}）`;
      document.querySelectorAll('#segSim button').forEach(b => b.classList.toggle('on', b.dataset.v === simState.range));
    };
    main.querySelectorAll('input,select').forEach(el => el.addEventListener('input', calc));
    document.getElementById('segSim').onclick = e => { const b = e.target.closest('button'); if (b) { simState.range = b.dataset.v; calc(); } };
    calc();
  }

  // ---------- monthly ----------
  function monthly(key) {
    const M = X.monthly.find(m => m.month === key);
    if (!M) { main.innerHTML = `<div class="page-title">${key.slice(0, 4)} 年 ${+key.slice(5)} 月 報告</div>${dsBar()}<div class="card" style="margin-top:14px">「${DS_LABELS[dsKey]}」範圍內本月沒有平倉紀錄。</div>`; return; }
    const trades = X.trades.filter(t => t.month === key);
    const syms = [...new Set(trades.map(t => t.symbol))].sort();
    // 與側欄一致的保證金加權報酬率：Σ盈虧 ÷ Σ開倉保證金（均價 × 最大持倉量 ÷ 槓桿）
    const tPct = t => t.margin > 0 ? t.pnl / t.margin * 100 : (Number.isFinite(t.roi) ? t.roi : null);
    const grpPct = ts => { const mg = ts.reduce((a, t) => a + (t.margin > 0 ? t.margin : 0), 0); return mg > 0 ? ts.reduce((a, t) => a + (t.margin > 0 ? t.pnl : 0), 0) / mg * 100 : null; };
    const pTxt = v => v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
    const pSpan = v => `<span class="${v == null ? '' : cls(v)}">${pTxt(v)}</span>`;
    const monthPct = r1(M.retPct);
    const totMargin = trades.reduce((a, t) => a + (t.margin > 0 ? t.margin : 0), 0);
    const ofMargin = v => totMargin > 0 ? v / totMargin * 100 : null;
    const winsT = trades.filter(t => t.pnl > 0), lossT = trades.filter(t => t.pnl <= 0);
    const gw = winsT.reduce((a, t) => a + t.pnl, 0), gl = lossT.reduce((a, t) => a + t.pnl, 0);
    const avgW = winsT.length ? gw / winsT.length : 0, avgL = lossT.length ? gl / lossT.length : 0;
    const ratio = (a, b) => b < 0 ? num(a / -b, 2) : (a > 0 ? '∞' : '—');
    const rr = ratio(avgW, avgL), pf = ratio(gw, gl);
    const noLossNote = lossT.length ? '' : '本月無虧損單';
    const bestT = trades.reduce((a, t) => !a || t.pnl > a.pnl ? t : a, null), worstT = trades.reduce((a, t) => !a || t.pnl < a.pnl ? t : a, null);
    const tDesc = t => `${sym(t.symbol)} ${t.side === 'Long' ? '多' : '空'} · ${pTxt(tPct(t))} / ${sMoney(t.pnl)}`;
    const winShare = gw - gl > 0 ? gw / (gw - gl) * 100 : 0, lossShare = gw - gl > 0 ? -gl / (gw - gl) * 100 : 0;
    const L = trades.filter(t => t.side === 'Long').length, Sh = trades.length - L;
    const symCnt = Object.entries(trades.reduce((a, t) => (a[t.symbol] = (a[t.symbol] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]);
    const row = (k, v, c = '') => `<div class="st-row"><span>${k}</span><b class="${c}">${v}</b></div>`;
    const bar = (label, v, color) => `<div class="hb-row"><div class="hb-top"><span>${label}</span><b>${num(v, 1)}%</b></div><div class="hb-track"><div class="hb-fill" style="width:${Math.max(0, Math.min(100, v))}%;background:${color}"></div></div></div>`;
    main.innerHTML = `
      <div class="page-title">${key.slice(0, 4)} 年 ${+key.slice(5)} 月 報告</div>
      <div class="page-sub">依平倉時間 (UTC+8) 歸屬月份 · ${DS_LABELS[dsKey]} · 報酬率 % ＝ 盈虧 ÷ 開倉保證金（均價 × 最大持倉量 ÷ 槓桿）</div>
      ${dsBar()}${trades.some(t => t.src !== 'current') ? histNotice() : ''}
      <div class="grid kpis7">
        <div class="card kpi-primary"><div class="kpi-label">淨利潤</div><div class="kpi-val">${pTxt(monthPct)}</div><div class="kpi-usd">${sMoney(M.pnl)}</div><div class="kpi-foot">開倉保證金 ${money(totMargin, 0)}</div></div>
        ${kpi('勝率', num(M.winRate, 2) + '%', `${winsT.length} 勝 / ${lossT.length} 負`)}
        ${kpi('盈虧比 R:R', rr, lossT.length ? '平均獲利 ÷ 平均虧損' : noLossNote)}
        ${kpi('獲利因子 PF', pf, lossT.length ? '總獲利 ÷ 總虧損' : noLossNote)}
        ${kpi('總單數', `${M.count} 筆`, `${syms.length} 個幣種`)}
        ${kpi('獲利 / 虧損', `<span class="pos">${winsT.length}</span> / <span class="neg">${lossT.length}</span>`, '筆數')}
        ${trades.some(t => !t.partial) ? kpi('平均持倉時間', dur(M.avgHoldMin), `中位數 ${dur(M.medianHoldMin)}${trades.some(t => t.partial) ? ' · 不含部分平倉' : ''}`) : kpi('平均持倉時間', '—', '本月皆為部分平倉（持倉中）')}
      </div>
      <div class="grid mid2">
        <div class="card"><div class="card-h"><span class="card-t">損益統計明細</span></div>
          ${row('總獲利（獲利單合計）', `${sMoney(gw)}（${pTxt(ofMargin(gw))}）`, 'pos')}
          ${row('總虧損（虧損單合計）', lossT.length ? `${sMoney(gl)}（${pTxt(ofMargin(gl))}）` : '$0.00（0.0%）', lossT.length ? 'neg' : '')}
          ${row('淨利潤', `${sMoney(M.pnl)}（${pTxt(monthPct)}）`, cls(M.pnl))}
          <div class="st-sep"></div>
          ${row('平均每筆獲利', winsT.length ? sMoney(avgW) : '—', 'pos')}
          ${row('平均每筆虧損', lossT.length ? sMoney(avgL) : '—', lossT.length ? 'neg' : '')}
          ${row('盈虧比 (R:R)', rr)}
          ${row('獲利因子 (PF)', pf)}
          <div class="st-sep"></div>
          ${row('最佳交易', bestT ? tDesc(bestT) : '—', bestT ? cls(bestT.pnl) : '')}
          ${row('最差交易', worstT ? tDesc(worstT) : '—', worstT ? cls(worstT.pnl) : '')}
          <div class="st-sep"></div>
          ${bar('總獲利佔比', winShare, GREEN)}${bar('總虧損佔比', lossShare, RED)}${bar('本月勝率', M.winRate, BLUE)}
        </div>
        <div class="stack">
          <div class="card"><div class="card-h"><span class="card-t">勝率分佈</span></div>
            <div class="donut-wrap"><div class="donut"><canvas id="cWin"></canvas><div class="donut-c"><b>${num(M.winRate, 1)}%</b><span>勝率</span></div></div>
              <div class="donut-legend"><div><i style="background:${GREEN}"></i>獲利筆數 <b>${winsT.length}</b></div><div><i style="background:${RED}"></i>虧損筆數 <b>${lossT.length}</b></div><div class="muted">共 ${trades.length} 筆</div></div></div></div>
          <div class="card"><div class="card-h"><span class="card-t">多空方向</span></div>
            <div class="ls-row"><div><span class="tag long">多 / LONG</span> <b>${L}</b> 筆</div><div><b>${Sh}</b> 筆 <span class="tag short">空 / SHORT</span></div></div>
            <div class="ls-bar"><div style="width:${trades.length ? L / trades.length * 100 : 0}%;background:${GREEN}"></div><div style="flex:1;background:${RED}"></div></div>
            <div class="ls-row muted"><span>多單 ${num(trades.length ? L / trades.length * 100 : 0, 1)}%</span><span>空單 ${num(trades.length ? Sh / trades.length * 100 : 0, 1)}%</span></div></div>
          <div class="card"><div class="card-h"><span class="card-t">最多交易幣種</span></div>
            <div class="chips">${symCnt.map(([k, v]) => `<span class="chip">${sym(k)} <b>${v}</b></span>`).join('')}</div></div>
        </div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><div class="card-h"><span class="card-t">每日已實現盈虧</span></div><div class="chart-box sm"><canvas id="cDay"></canvas></div></div>
        <div class="card"><div class="card-h"><span class="card-t">各幣種盈虧</span></div><div class="chart-box sm"><canvas id="cMSym"></canvas></div></div>
      </div>
      <div class="section-title">完整交易紀錄</div>
      <div class="card"><div class="card-h"><span class="card-t" id="tCount"></span><div class="filters">
        <select id="fSym"><option value="">全部幣種</option>${syms.map(s => `<option value="${s}">${sym(s)}</option>`).join('')}</select>
        ${[...new Set(trades.map(t => t.src))].length > 1 ? `<select id="fSrc"><option value="">全部來源</option>${[...new Set(trades.map(t => t.src))].map(k => `<option value="${k}">${(SRC_TAG[k] || [k])[0]}</option>`).join('')}</select>` : ''}
        <select id="fSide"><option value="">全部方向</option><option value="Long">做多</option><option value="Short">做空</option></select></div></div>
        <div class="tbl-wrap"><table><thead><tr><th>#</th><th>來源</th><th>開倉 / 平倉時間 (UTC+8)</th><th>幣種</th><th>方向</th><th class="r">開倉均價</th><th class="r">平倉均價</th><th class="r">已實現盈虧 USDT</th><th class="r">報酬率 %</th><th>持倉時長</th></tr></thead><tbody id="tBody"></tbody></table></div></div>`;
    mk('cWin', { type: 'doughnut', data: { labels: ['獲利', '虧損'], datasets: [{ data: [winsT.length, lossT.length], backgroundColor: [GREEN, RED], borderWidth: 0 }] }, options: { cutout: '72%', plugins: { legend: { display: false } } } });
    const dayPct = M.daily.map(d => grpPct(trades.filter(t => t.day === d[0])));
    const symPct = M.symbols.map(s => grpPct(trades.filter(t => t.symbol === s[0])));
    const tip = arr => ({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${sMoney(c.raw)}（${pTxt(arr[c.dataIndex])}）` } } } });
    mk('cDay', barCfg(M.daily.map(d => d[0].slice(5).replace('-', '/')), M.daily.map(d => +d[1].toFixed(2)), tip(dayPct)));
    mk('cMSym', barCfg(M.symbols.map(s => sym(s[0])), M.symbols.map(s => +s[1].toFixed(2)), Object.assign(tip(symPct), { indexAxis: 'y', scales: { x: { grid: { color: '#f1f2f4' } }, y: { grid: { display: false } } } })));
    const pdp = v => v >= 100 ? 2 : v >= 1 ? 4 : 6;
    const render = () => {
      const fs = document.getElementById('fSym').value, fd = document.getElementById('fSide').value;
      const fsrc = (document.getElementById('fSrc') || {}).value || '';
      const rows = trades.filter(t => (!fs || t.symbol === fs) && (!fd || t.side === fd) && (!fsrc || t.src === fsrc));
      const tot = rows.reduce((a, t) => a + t.pnl, 0), gp = grpPct(rows);
      document.getElementById('tCount').innerHTML = `${rows.length} 筆 · 合計 <span class="${cls(tot)}">${sMoney(tot)}</span>${rows.length ? `<span class="${gp == null ? '' : cls(gp)}">（${pTxt(gp)}）</span>` : ''}`;
      document.getElementById('tBody').innerHTML = rows.map((t, n) => `<tr><td class="muted">${n + 1}</td><td>${srcTag(t.src)}</td><td class="dt">${fmtDT(t.opened)}<br><span class="muted">${fmtDT(t.closed)}</span></td><td><b>${sym(t.symbol)}</b></td><td><span class="tag ${t.side === 'Long' ? 'long' : 'short'}">${t.side === 'Long' ? '多' : '空'}</span></td><td class="r">${num(t.avgCost, pdp(t.avgCost))}</td><td class="r">${num(t.avgClose, pdp(t.avgClose))}</td><td class="r ${cls(t.pnl)}"><b>${sMoney(t.pnl)}</b></td><td class="r" title="${t.margin > 0 ? `${sMoney(t.pnl)} ÷ 開倉保證金 ${money(t.margin)}（${t.leverage}x）` : '幣安 roi 欄位'}">${pSpan(tPct(t))}</td><td>${t.partial ? '<span class="muted">持倉中</span>' : dur(t.holdMin)}</td></tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#6b7280">無符合條件的交易</td></tr>';
    };
    document.getElementById('fSym').onchange = render;
    document.getElementById('fSide').onchange = render;
    if (document.getElementById('fSrc')) document.getElementById('fSrc').onchange = render;
    render();
  }

  // ---------- router ----------
  function route(keepScroll) {
    const r = (location.hash || '#overview').slice(1);
    killCharts();
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.route === r || (r === '' && n.dataset.route === 'overview')));
    if (r === 'sim') simulator();
    else if (r.startsWith('m-')) monthly(r.slice(2));
    else { overview(); document.querySelector('.nav-item[data-route="overview"]').classList.add('active'); }
    if (keepScroll !== true) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => route());
  route();
})();
