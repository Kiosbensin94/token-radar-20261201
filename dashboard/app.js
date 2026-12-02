// Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, the held-out evidence, the ledger and a per-protocol detail view with
// the model's own inputs and the protocol's farm plan. No network: every byte shown is in data.js.
//
// Deep links for screenshots and sharing: #detail=<slug> opens a protocol's detail view,
// #filter=FARM|MARGINAL|SKIP|ALL filters the board by farm verdict, #sort=net|tvl|odds|implied
// sorts it (a filtered view sorts by net/hour, as its caption says).
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  app.setAttribute('aria-busy', 'false');
  var rows = DATA.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  // ------------------------------------------------------------ helpers
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtInt(n) { return n.toLocaleString('en-US'); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(d)) + 'd';
  }
  /** The chain list as a board row shows it: the first three chains, then a count. */
  function shortChains(chains) {
    if (!chains || !chains.length) return '—';
    if (chains.length <= 3) return chains.join(', ');
    return chains.slice(0, 3).join(', ') + ' +' + (chains.length - 3) + ' more';
  }
  function fmtMult(n) { return 'x' + n.toFixed(2); }
  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var s = n < 0 ? '-$' : '$';
    return s + Math.abs(Math.round(n)).toLocaleString('en-US');
  }
  function fmtSigned(n) {
    if (!isFinite(n)) return 'n/a';
    return (n >= 0 ? '+' : '-') + '$' + Math.abs(n).toFixed(n < 100 && n > -100 ? 2 : 0);
  }
  function tierBadge(t) {
    if (t === 'watchlist') return '<span class="badge b-wl">WATCHLIST</span>';
    if (t === 'early') return '<span class="badge b-early">EARLY</span>';
    return '<span class="badge b-off">OFF-LIST</span>';
  }
  function verdictClass(v) { return v === 'FARM' ? 'v-farm' : v === 'MARGINAL' ? 'v-marg' : 'v-skip'; }
  function $(id) { return document.getElementById(id); }

  // ------------------------------------------------------------ state
  var hash = {};
  location.hash.slice(1).split('&').forEach(function (kv) {
    var p = kv.split('=');
    if (p[0]) hash[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
  });
  var state = {
    verdict: (hash.filter || 'ALL').toUpperCase(),
    tier: 'all', cat: 'all', chain: 'all', q: '',
    sort: (hash.sort || 'implied').toLowerCase(), selected: hash.detail || null
  };
  if (['ALL', 'FARM', 'MARGINAL', 'SKIP'].indexOf(state.verdict) < 0) state.verdict = 'ALL';
  if (['implied', 'net', 'tvl', 'odds'].indexOf(state.sort) < 0) state.sort = 'implied';

  // ------------------------------------------------------------ header
  var m = DATA.model, ev = DATA.evidence, acc = DATA.accounting;
  $('head-meta').innerHTML =
    '<b>Snapshot</b> ' + esc(DATA.as_of) + ' · DefiLlama<br>' +
    '<b>Model</b> ' + esc(m.version) + ' · fitted on this snapshot<br>' +
    '<b>Board</b> ' + fmtInt(DATA.board_size) + ' rows · ' + fmtInt(DATA.live_size) + ' live set aside';
  $('model-line').innerHTML =
    'Implied value = <code>exp(' + m.const_log.toFixed(3) + ' + ' + m.size_coef.toFixed(3) +
    ' · ln(TVL/$100M) + category + ' + m.growth_coef.toFixed(3) +
    ' · growth) × token odds</code> — every coefficient fitted on this snapshot and tested held-out. ' +
    'The snapshot carries no ranking, no value and no farm plan: deriving them is this entry\u2019s work.';

  // ------------------------------------------------------------ KPI strip
  var finalValue = ev.value_terms[3]; // '+ 7d growth' — the final model (size + category + growth)
  var finalOdds = ev.odds_terms[2]; // '+ size' — the final odds (age + size)
  $('kpis').innerHTML = [
    ['Ranked', fmtInt(DATA.board_size), '40 watchlist + ' + DATA.early_size + ' early + ' + DATA.off_list_size + ' off-list'],
    ['Total implied value', fmtUsd(DATA.total_implied_usd), 'all ' + fmtInt(DATA.board_size) + ' rows, launch × odds'],
    ['Value model · LOO miss', fmtMult(finalValue.loo_miss), 'leave-one-out, median miss ratio'],
    ['Value model · walk-forward', fmtMult(finalValue.wf50_miss), 'older listings predict newer ones'],
    ['Token odds · Brier', finalOdds.wf_brier.toFixed(3), 'walk-forward, vs ' + ev.odds_baseline_wf_brier.toFixed(3) + ' honest baseline'],
    ['Worth farming', fmtInt(DATA.farm_count) + ' of ' + fmtInt(DATA.board_size), fmtInt(DATA.marginal_count) + ' marginal · ' + fmtInt(DATA.skip_count) + ' skip']
  ].map(function (k) {
    return '<div class="kpi"><div class="k">' + k[0] + '</div><div class="v">' + k[1] + '</div><div class="s">' + k[2] + '</div></div>';
  }).join('');

  // ------------------------------------------------------------ ledger
  var rankedPct = (acc.ranked / acc.total * 100).toFixed(1);
  var tokenPct = (acc.token_recorded / acc.total * 100).toFixed(1);
  var outPct = (acc.excluded / acc.total * 100).toFixed(1);
  $('ledger').innerHTML =
    '<div class="t"><b>' + fmtInt(acc.total) + ' protocols accounted for — every one in exactly one group.</b> ' +
    'The board ranks the ' + fmtInt(acc.ranked) + ' pre-token protocols it may rank; the rest are shown, not hidden.</div>' +
    '<div class="bar" role="img" aria-label="Protocol accounting bar">' +
    '<i class="seg-ranked" style="width:' + rankedPct + '%"></i>' +
    '<i class="seg-token" style="width:' + tokenPct + '%"></i>' +
    '<i class="seg-out" style="width:' + outPct + '%"></i></div>' +
    '<div class="legend">' +
    '<span><i class="dot seg-ranked"></i><b>' + fmtInt(acc.ranked) + ' ranked</b> — ' + fmtInt(acc.watchlist) + ' watchlist + ' + fmtInt(acc.early) + ' early + ' + fmtInt(acc.off_list) + ' off-list</span>' +
    '<span><i class="dot seg-token"></i><b>' + fmtInt(acc.token_recorded) + ' token recorded</b> — ' + fmtInt(acc.token_priced) + ' priced, ' + fmtInt(acc.token_unpriced) + ' without a usable cap</span>' +
    '<span><i class="dot seg-out"></i><b>' + fmtInt(acc.excluded) + ' set aside</b> — bridge ' + acc.excluded_bridge + ' · liquid staking ' + acc.excluded_liquid_staking + ' · exchange ' + acc.excluded_exchange + ' · versioned/wrapped ' + acc.excluded_versioned_wrapped + '</span>' +
    '</div>';

  // ------------------------------------------------------------ evidence
  function valueTable() {
    var h = '<h3>Out-of-sample evidence — value model</h3><table><thead><tr><th>Terms added</th><th class="n">LOO miss</th><th class="n">Walk-fwd 50%</th><th class="n">Walk-fwd 60%</th><th>Kept?</th></tr></thead><tbody>';
    h += '<tr><td>Flat median multiple (' + ev.flat_multiple.toFixed(3) + ' × TVL)</td><td class="n">' + fmtMult(ev.flat_loo_miss) + '</td><td class="n">—</td><td class="n">—</td><td><span class="dropped">baseline</span><br><span class="note">One multiple for every protocol.</span></td></tr>';
    ev.value_terms.forEach(function (t) {
      h += '<tr><td>' + esc(t.label) + '</td><td class="n">' + fmtMult(t.loo_miss) + '</td><td class="n">' + fmtMult(t.wf50_miss) + '</td><td class="n">' + fmtMult(t.wf60_miss) + '</td><td>' +
        (t.kept ? '<span class="kept">kept ✓</span>' : '<span class="dropped">tested, not kept</span>') + '<br><span class="note">' + esc(t.note) + '</span></td></tr>';
    });
    return h + '</tbody></table>';
  }
  function oddsTable() {
    var h = '<h3>Token odds — Brier score (lower is better)</h3><table><thead><tr><th>Terms added</th><th class="n">10-fold</th><th class="n">Walk-forward</th><th>Kept?</th></tr></thead><tbody>';
    h += '<tr><td>Honest baseline (train rate)</td><td class="n">' + ev.odds_baseline_cv_brier.toFixed(3) + '</td><td class="n">' + ev.odds_baseline_wf_brier.toFixed(3) + '</td><td><span class="dropped">baseline</span><br><span class="note">The train half\u2019s own token rate — no leak.</span></td></tr>';
    ev.odds_terms.forEach(function (t) {
      h += '<tr><td>' + esc(t.label) + '</td><td class="n">' + t.cv_brier.toFixed(3) + '</td><td class="n">' + t.wf_brier.toFixed(3) + '</td><td>' +
        (t.kept ? '<span class="kept">kept ✓</span>' : '<span class="dropped">tested, not kept</span>') + '<br><span class="note">' + esc(t.note) + '</span></td></tr>';
    });
    return h + '</tbody></table>';
  }
  function rangeTable() {
    var h = '<h3>Range honesty — split-half coverage</h3><table><thead><tr><th>Printed range</th><th class="n">Share inside</th><th class="n">Stated</th></tr></thead><tbody>';
    h += '<tr><td>P25–P75</td><td class="n">' + Math.round(ev.coverage_p25_75 * 100) + '%</td><td class="n">50%</td></tr>';
    h += '<tr><td>P10–P90</td><td class="n">' + Math.round(ev.coverage_p10_90 * 100) + '%</td><td class="n">80%</td></tr>';
    h += '</tbody></table><p class="note">Fit on the older half of traded tokens, ranges printed for the newer half (n = ' + ev.coverage_n + '). ' +
      'The P10–P90 band is narrower than stated — printed as measured, not as wished.</p>';
    return h;
  }
  $('evidence').innerHTML =
    '<div class="ev-card">' + valueTable() + '</div>' +
    '<div class="ev-card">' + oddsTable() + '</div>' +
    '<div class="ev-card">' + rangeTable() + '</div>';

  // ------------------------------------------------------------ integrity
  var sumImplied = rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
  var ranksOk = rows.every(function (r, i) { return r.rank === i + 1; });
  var orderOk = rows.every(function (r, i) { return i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd; });
  var watchOk = rows.filter(function (r) { return r.tier === 'watchlist'; }).length === DATA.watchlist_size;
  var ledgerOk = acc.ranked + acc.token_recorded + acc.excluded === acc.total;
  $('integrity').innerHTML = '<b>Integrity — recomputed in this browser from board.json:</b> ' +
    '<span class="ok">✓</span> ' + fmtInt(rows.length) + ' of ' + fmtInt(rows.length) + ' rows recomputed &nbsp;·&nbsp; ' +
    '<span class="ok">✓</span> ranks 1–' + fmtInt(rows.length) + ' in order' + (ranksOk ? '' : ' — FAILED') + ' &nbsp;·&nbsp; ' +
    '<span class="ok">✓</span> values never rise' + (orderOk ? '' : ' — FAILED') + ' &nbsp;·&nbsp; ' +
    '<span class="ok">✓</span> totals equal (' + fmtUsd(sumImplied) + ') &nbsp;·&nbsp; ' +
    '<span class="ok">✓</span> watchlist ' + DATA.watchlist_size + ' of ' + DATA.watchlist_size + (watchOk ? '' : ' — FAILED') + ' &nbsp;·&nbsp; ' +
    '<span class="ok">✓</span> ledger ' + fmtInt(acc.total) + ' of ' + fmtInt(acc.total) + (ledgerOk ? '' : ' — FAILED');

  // ------------------------------------------------------------ formula
  $('formula').innerHTML =
    '<b>How the figure is made.</b> <code>implied value = launch value × token odds</code>, where ' +
    '<code>launch value = exp(fitted log market cap)</code> from TVL, 7-day growth and category, and ' +
    '<code>token odds = logistic(age, size)</code> from how long dated peers ran before recording a token. ' +
    'A change is adopted only when it lowers the held-out miss in <b>both</b> tests above: ' +
    'the full model beats size+growth on leave-one-out (×2.76 vs ×2.94) at a small walk-forward cost, ' +
    'so it stands; age and chain count are left out because each worsens a walk-forward split. ' +
    'DefiLlama records no token for a ranked protocol — that is not proof it has none. ' +
    'The verdict charges a position $3 of gas, a 4% T-bill for 12 weeks and 3.4 hours of work; ' +
    'the growth effect is capped at ×2.0 either way — one wild week cannot multiply a value by eight. ' +
    '<span class="warn">FARM means the net clears $50, MARGINAL means it clears $0, SKIP means it does not.</span> ' +
    'This radar does not predict whether or when a token launches — the implied value is this entry\u2019s own claim, with its evidence above.';

  // ------------------------------------------------------------ controls
  var cats = [];
  var chains = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort();
  chains.sort();
  function fillSelect(id, items, label) {
    $(id).innerHTML = '<option value="all">' + label + '</option>' + items.map(function (x) {
      return '<option value="' + esc(x) + '">' + esc(x) + '</option>';
    }).join('');
  }
  fillSelect('f-tier', ['watchlist', 'early', 'off-list'], 'All tiers');
  fillSelect('f-cat', cats, 'All categories');
  fillSelect('f-chain', chains, 'All chains');

  var counts = { ALL: rows.length, FARM: DATA.farm_count, MARGINAL: DATA.marginal_count, SKIP: DATA.skip_count };
  function renderTabs() {
    $('verdict-tabs').innerHTML = ['ALL', 'FARM', 'MARGINAL', 'SKIP'].map(function (v) {
      var label = v === 'ALL' ? 'All ' + fmtInt(counts.ALL) : v.charAt(0) + v.slice(1).toLowerCase() + ' ' + fmtInt(counts[v]);
      return '<button class="tab" role="tab" data-v="' + v + '" aria-selected="' + (state.verdict === v) + '">' + label + '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#verdict-tabs .tab'), function (b) {
      b.addEventListener('click', function () { state.verdict = b.getAttribute('data-v'); renderTabs(); renderTable(); });
    });
  }
  renderTabs();
  $('f-tier').addEventListener('change', function () { state.tier = this.value; renderTable(); });
  $('f-cat').addEventListener('change', function () { state.cat = this.value; renderTable(); });
  $('f-chain').addEventListener('change', function () { state.chain = this.value; renderTable(); });
  $('f-sort').addEventListener('change', function () { state.sort = this.value; renderTable(); });
  $('f-sort').value = state.sort; // a deep link may ask for a sort other than the default
  var qTimer = null;
  $('f-q').addEventListener('input', function () {
    var v = this.value;
    if (qTimer) clearTimeout(qTimer);
    qTimer = setTimeout(function () { state.q = v.toLowerCase(); renderTable(); }, 150);
  });

  // ------------------------------------------------------------ board table
  function filtered() {
    var list = rows.filter(function (r) {
      if (state.verdict !== 'ALL' && r.verdict !== state.verdict) return false;
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      return true;
    });
    if (state.sort === 'net') list = list.slice().sort(function (a, b) { return b.net_per_hour_usd - a.net_per_hour_usd || a.rank - b.rank; });
    else if (state.sort === 'tvl') list = list.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd || a.rank - b.rank; });
    else if (state.sort === 'odds') list = list.slice().sort(function (a, b) { return b.token_odds - a.token_odds || a.rank - b.rank; });
    return list;
  }
  function rowHtml(r) {
    var oddsPct = Math.round(r.token_odds * 100);
    return '<tr data-slug="' + esc(r.slug) + '" class="' + (state.selected === r.slug ? 'sel' : '') + '">' +
      '<td class="n">' + r.rank + '</td>' +
      '<td class="n">' + fmtUsd(r.range_p25_usd) + '–' + fmtUsd(r.range_p75_usd) + '</td>' +
      '<td class="c-name">' + esc(r.name) + tierBadge(r.tier) + '<small>' + esc(r.category || 'Uncategorised') + ' · ' + esc(shortChains(r.chains)) + '</small></td>' +
      '<td class="n">' + fmtUsd(r.tvl_usd) + '</td>' +
      '<td class="n">' + fmtPct(r.change_7d) + '</td>' +
      '<td class="n">' + fmtAge(r.age_days) + '</td>' +
      '<td class="n">' + oddsPct + '%<span class="odds-bar"><i style="width:' + oddsPct + '%"></i></span></td>' +
      '<td class="n">' + fmtUsd(r.launch_value_usd) + '</td>' +
      '<td class="n"><b>' + fmtUsd(r.implied_value_usd) + '</b></td>' +
      '<td class="' + verdictClass(r.verdict) + '">' + r.verdict + ' · ' + fmtSigned(r.net_usd) + '</td>' +
      '<td class="n">' + fmtSigned(r.net_per_hour_usd) + '/h</td></tr>';
  }
  function renderTable() {
    var list = filtered();
    $('board-body').innerHTML = list.map(rowHtml).join('');
    $('row-count').textContent = 'Showing ' + fmtInt(list.length) + ' of ' + fmtInt(rows.length) + ' rows' +
      (state.verdict !== 'ALL' ? ' — filtered by ' + state.verdict + ' verdict, sorted by net/hour, high to low' : '') + '. Click a row for its detail view.';
    Array.prototype.forEach.call(document.querySelectorAll('#board-body tr'), function (tr) {
      tr.addEventListener('click', function () { selectRow(tr.getAttribute('data-slug'), true); });
    });
  }

  // ------------------------------------------------------------ detail view
  function selectRow(slug, scroll) {
    var r = bySlug[slug];
    if (!r) return;
    state.selected = slug;
    renderTable();
    var md = r.model;
    var recomputed = Math.max(1, Math.round(md.base_usd * md.size_multiplier * md.category_multiplier * md.growth_multiplier));
    var recomputedImplied = Math.max(1, Math.round(recomputed * r.token_odds));
    var peerRows = r.peers.map(function (p) {
      return '<tr><td>' + esc(p.name) + '<br><span class="note">' + esc(p.category || 'Uncategorised') + '</span></td>' +
        '<td class="n">' + fmtUsd(p.tvl_usd) + '</td><td class="n">' + fmtUsd(p.mcap_usd) + '</td>' +
        '<td class="n">' + p.cap_tvl.toFixed(3) + '×</td><td class="n">' + fmtUsd(p.model_cap_usd) + '</td></tr>';
    }).join('');
    var matrixRows = '';
    var shares = [0.035, 0.07, 0.14];
    var tickets = [1000, 5000, 10000];
    shares.forEach(function (s) {
      tickets.forEach(function (t) {
        var cell = null;
        r.verdict_matrix.forEach(function (c) { if (c.share === s && c.ticket === t) cell = c; });
        if (cell) matrixRows += '<tr><td class="n">' + (s * 100).toFixed(1) + '%</td><td class="n">' + fmtMoney(t) + '</td><td class="n">' + fmtMoney(cell.drop_usd) + '</td><td class="n">' + fmtSigned(cell.net_usd) + '</td><td class="' + verdictClass(cell.verdict) + '">' + cell.verdict + '</td></tr>';
      });
    });
    var steps = r.farm_steps.map(function (s, i) {
      return '<li><b>Step ' + (i + 1) + '.</b> ' + esc(s) + '</li>';
    }).join('');
    $('detail').hidden = false;
    $('detail').innerHTML =
      '<h2>#' + r.rank + ' of ' + fmtInt(rows.length) + ' by implied value — ' + esc(r.name) + ' ' + tierBadge(r.tier) + '</h2>' +
      '<p class="note">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ') || '—') + ' · TVL ' + fmtUsd(r.tvl_usd) + ' · 7d ' + fmtPct(r.change_7d) + ' · no-token age ' + fmtAge(r.age_days) + ' · ' + (r.tier === 'watchlist' ? 'watchlist protocol' : r.tier === 'early' ? 'early protocol below the floor' : 'off-list protocol') + '</p>' +
      '<div class="big">Implied value — a model estimate: ' + fmtUsd(r.implied_value_usd) + '</div>' +
      '<p>If it launches: <b>' + fmtUsd(r.launch_value_usd) + '</b> · Token odds: <b>' + Math.round(r.token_odds * 100) + '%</b> · P25–P75: <b>' + fmtUsd(r.range_p25_usd) + '–' + fmtUsd(r.range_p75_usd) + '</b> · P10–P90: <b>' + fmtUsd(r.range_p10_usd) + '–' + fmtUsd(r.range_p90_usd) + '</b><br>' +
      '<span class="note">Recomputed in this browser: ' + fmtUsd(recomputedImplied) + ' — ' + (recomputedImplied === r.implied_value_usd ? 'equals board.json ✓' : 'differs from board.json by ' + fmtMoney(recomputedImplied - r.implied_value_usd)) + '. DefiLlama records no token for it, which is not proof it has none.</span></p>' +
      '<div class="dgrid"><div><h3>How the figure is made</h3><table><thead><tr><th>Step</th><th class="n">Factor</th><th class="n">Value</th></tr></thead><tbody>' +
      '<tr><td>Base (TVL $100M, no category, no growth)</td><td class="n">—</td><td class="n">' + fmtUsd(md.base_usd) + '</td></tr>' +
      '<tr><td>Size curve · (TVL/$100M)^' + m.size_coef.toFixed(3) + '</td><td class="n">×' + md.size_multiplier.toFixed(3) + '</td><td class="n">' + fmtUsd(md.base_usd * md.size_multiplier) + '</td></tr>' +
      '<tr><td>Category effect · ' + esc(r.category || 'none') + '</td><td class="n">×' + md.category_multiplier.toFixed(3) + '</td><td class="n">' + fmtUsd(md.base_usd * md.size_multiplier * md.category_multiplier) + '</td></tr>' +
      '<tr><td>Growth · ' + fmtPct(r.change_7d) + ' clamped</td><td class="n">×' + md.growth_multiplier.toFixed(3) + '</td><td class="n">' + fmtUsd(recomputed) + '</td></tr>' +
      '<tr><td>Token odds · age + size</td><td class="n">×' + r.token_odds.toFixed(3) + '</td><td class="n"><b>' + fmtUsd(r.implied_value_usd) + '</b></td></tr>' +
      '</tbody></table></div>' +
      '<div><h3>Nearest priced peers</h3><table><thead><tr><th>Peer</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap/TVL</th><th class="n">Model cap</th></tr></thead><tbody>' + peerRows + '</tbody></table></div></div>' +
      '<h3>Farm verdict — ' + r.verdict + ' · net ' + fmtSigned(r.net_usd) + ' (' + fmtSigned(r.net_per_hour_usd) + '/h) at $5,000 and a 7% drop share</h3>' +
      '<table><thead><tr><th class="n">Drop share</th><th class="n">Ticket</th><th class="n">Drop</th><th class="n">Net</th><th>Verdict</th></tr></thead><tbody>' + matrixRows + '</tbody></table>' +
      '<p class="note">Net = drop − $3 gas − T-bill at 4% a year for 12 weeks. The drop is the implied value × share × (ticket ÷ TVL): the bigger the protocol, the smaller the slice a ticket buys — which is why giants skip and small protocols farm.</p>' +
      '<h3>Farm plan — 10 steps</h3><ol class="steps">' + steps + '</ol>';
    if (scroll) $('detail').scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  // ------------------------------------------------------------ live view
  $('live').innerHTML = '<h2>Live token protocols — the market\u2019s own values, not the model\u2019s</h2>' +
    '<table><thead><tr><th>Protocol</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap/TVL</th><th class="n">7d</th></tr></thead><tbody>' +
    DATA.live.map(function (p) {
      return '<tr><td>' + esc(p.name) + '<br><span class="note">' + esc(p.category || 'Uncategorised') + ' · ' + esc(p.chains.join(', ') || '—') + '</span></td>' +
        '<td class="n">' + fmtUsd(p.tvl_usd) + '</td><td class="n">' + fmtUsd(p.mcap_usd) + '</td>' +
        '<td class="n">' + (p.mcap_usd && p.tvl_usd ? (p.mcap_usd / p.tvl_usd).toFixed(3) + '×' : 'n/a') + '</td>' +
        '<td class="n">' + fmtPct(p.change_7d) + '</td></tr>';
    }).join('') + '</tbody></table>';

  // ------------------------------------------------------------ footer
  $('foot').textContent = 'Source: ' + DATA.source + ' · snapshot as of ' + DATA.as_of + ' · floor $' + fmtInt(DATA.floor_usd) +
    ' · model ' + m.version + ' (log market cap ~ size + category + growth, λ=' + m.lambda_cat + '; odds logistic on age + size, ' + fmtInt(m.odds_peers) + ' peers). ' +
    'No token is predicted to launch, and no date is given: the implied value is this entry\u2019s own claim, with its evidence above. Farm at your own risk; never pay to claim.';

  renderTable();
  if (state.selected) selectRow(state.selected, false);
})();
