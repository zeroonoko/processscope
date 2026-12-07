/* ProcessScope — browser application */
(function () {
  'use strict';

  var DATA = window.ProcessData;
  var ENGINE = window.ProcessEngine;
  var EXAMPLES = window.ProcessExamples || [];
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MATS = DATA.MATERIALS;
  var state = { result: null, tab: 'cross', zoom: 1, loading: false, layerFilter: null, activeBlock: null };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmt(n, d) { var x = Number(n); return isFinite(x) ? x.toFixed(d == null ? 1 : d) : '—'; }
  function fmtIoff(n) { var x = Number(n); if (!isFinite(x)) return '—'; return x < 0.01 ? '<0.01' : x.toFixed(2); }
  function table(head, rows) {
    return '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table>';
  }
  function fmtDate(iso) { try { return new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; } }
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200); }
  function el(tag, attrs) { var e = document.createElementNS(SVG_NS, tag); if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }
  function txt(parent, x, y, s, cls, anchor) { var t = el('text', { x: x, y: y, 'class': cls }); if (anchor) t.setAttribute('text-anchor', anchor); t.textContent = s; parent.appendChild(t); return t; }

  function renderPresets() {
    $('#presets').innerHTML = EXAMPLES.map(function (ex, i) { return '<button type="button" class="preset-chip" data-example="' + i + '" role="listitem">' + esc(ex.label) + '</button>'; }).join('');
    $('#presets').onclick = function (e) {
      var b = e.target.closest('[data-example]'); if (!b) return;
      var ex = EXAMPLES[Number(b.getAttribute('data-example'))]; if (!ex) return;
      setInput(ex.text);
      $$('.preset-chip').forEach(function (x) { x.classList.toggle('active', x === b); });
      doGenerate(true, true);
    };
  }

  function setInput(text) {
    $('#requirements').value = text;
    ['vddInput', 'vthInput', 'eotInput', 'lgInput', 'ionInput', 'ioffInput', 'bvInput', 'ronInput', 'tempInput'].forEach(function (id) { $('#' + id).value = ''; });
    $('#deviceSelect').value = 'auto';
    $('#nodeSelect').value = '';
    $('#gateSelect').value = 'auto';
    $('#metalSelect').value = 'auto';
    updateInputMeta();
  }

  function updateInputMeta() {
    var text = $('#requirements').value;
    $('#charCount').textContent = text.length + ' 字';
    if (text.trim().length < 8) { $('#deviceHint').textContent = '等待识别'; return; }
    try {
      var reqs = ENGINE.splitRequirements(text);
      var feats = ENGINE.detectFeatures(reqs, text);
      var dev = feats.device_gaa ? 'GAA 纳米片' : feats.device_finfet ? 'FinFET' : feats.device_ldmos ? 'LDMOS' : feats.device_planar ? '平面 MOSFET' : '待判定';
      var targetCount = ['target_vth', 'target_ion', 'target_ioff', 'target_eot', 'target_bv', 'target_ron'].filter(function (k) { return feats[k]; }).length;
      $('#deviceHint').textContent = '识别：' + dev;
      $('#inputDevice').textContent = dev;
      $('#inputTargets').textContent = reqs.length + ' 条需求 · ' + targetCount + ' 类指标';
    } catch (e) { $('#deviceHint').textContent = '待生成'; }
    var active = -1; EXAMPLES.forEach(function (ex, i) { if (ex.text.trim() === text.trim()) active = i; });
    $$('.preset-chip').forEach(function (b) { b.classList.toggle('active', Number(b.getAttribute('data-example')) === active); });
  }

  function readOptions() {
    return {
      device: $('#deviceSelect').value || 'auto',
      node: $('#nodeSelect').value || undefined,
      gateStack: $('#gateSelect').value || 'auto',
      metal: $('#metalSelect').value || 'auto',
      temp: $('#tempInput').value.trim() || undefined,
      vdd: $('#vddInput').value.trim() || undefined,
      vth: $('#vthInput').value.trim() || undefined,
      eot: $('#eotInput').value.trim() || undefined,
      lg: $('#lgInput').value.trim() || undefined,
      ion: $('#ionInput').value.trim() || undefined,
      ioff: $('#ioffInput').value.trim() || undefined,
      bv: $('#bvInput').value.trim() || undefined,
      ron: $('#ronInput').value.trim() || undefined
    };
  }

  function doGenerate(animate, scroll) {
    if (state.loading) return;
    var text = $('#requirements').value.trim();
    if (text.length < 8) { toast('请先写一段器件/工艺要求。'); $('#requirements').focus(); return; }
    state.loading = true;
    var btn = $('#generateBtn'), label = $('.btn-label', btn);
    btn.disabled = true; btn.classList.add('is-loading'); label.textContent = '解析器件…';
    function finish() {
      try {
        var r = ENGINE.generate(text, readOptions());
        state.result = r; state.zoom = 1; state.layerFilter = null;
        renderAll(r); setTab('cross');
        if (scroll) setTimeout(function () { $('#output').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
      } catch (err) {
        console.error(err); toast('生成失败：' + (err && err.message ? err.message : '未知错误'));
      } finally {
        state.loading = false; btn.disabled = false; btn.classList.remove('is-loading'); label.textContent = '生成器件与工艺';
      }
    }
    if (animate === false) finish(); else setTimeout(finish, 420);
  }

  function loadExample(i, animate) {
    var ex = EXAMPLES[i] || EXAMPLES[0]; if (!ex) return;
    setInput(ex.text);
    $$('.preset-chip').forEach(function (b) { b.classList.toggle('active', Number(b.getAttribute('data-example')) === i); });
    doGenerate(animate === false ? false : true, false);
  }

  function renderAll(r) {
    renderHeader(r); renderKpis(r); renderCross(r); renderProcess(r); renderCharts(r); renderExplain(r); renderCredibility(r); renderReferences(r);
    $('#inputDevice').textContent = r.meta.deviceLabel;
    $('#inputTargets').textContent = r.meta.stats.requirements + ' 条需求 · ' + r.process.stepCount + ' 步工艺';
  }

  function renderHeader(r) {
    $('#resultTitle').textContent = r.meta.title;
    $('#resultSummary').textContent = r.summary.oneLiner;
    var b = $('#confidenceBadge'); b.textContent = r.confidence.score + ' / 100 · ' + r.confidence.grade;
    b.className = 'confidence-badge' + (r.confidence.score >= 65 ? '' : r.confidence.score >= 50 ? ' warn' : ' bad');
    $('#deviceBadge').textContent = r.meta.deviceLabel;
    $('#nodeBadge').textContent = r.meta.node + ' · ' + r.meta.appLabel;
    $('#gateBadge').textContent = r.meta.gateLabel + ' / EOT ' + r.metrics.eot + ' nm';
    $('#crossNote').textContent = r.crossSection.layers.length + ' layers · ' + r.process.stepCount + ' steps · ' + r.process.maskCount + ' masks';
    var scope = $('#scopeBadge');
    if (scope) scope.textContent = 'TCAD-lite / MODEL v' + r.meta.version;
    var metal = $('#metalSelect');
    if (metal && r.meta.metal) metal.value = r.meta.metal;
    $('#heroSteps').textContent = r.process.stepCount;
    $('#heroMasks').textContent = r.process.maskCount;
    $('#heroScore').textContent = r.confidence.score;
    document.title = r.meta.title + ' · ProcessScope';
  }

  function renderKpis(r) {
    $('#kpiVth').textContent = fmt(r.metrics.vth, 2);
    $('#kpiIon').textContent = fmt(r.metrics.ion, 0);
    $('#kpiIoff').textContent = fmtIoff(r.metrics.ioff);
    $('#kpiEot').textContent = fmt(r.metrics.eot, 2);
    $('#kpiSteps').textContent = r.process.stepCount;
    $('#kpiScore').textContent = r.confidence.score;
    $('#kpiGrade').textContent = '/ 100 · ' + r.confidence.grade;
    $('#confidenceFill').style.width = r.confidence.score + '%';
    $('#confidenceCaption').textContent = r.confidence.label + ' · 解析模型，非 PDE/TCAD 校准';
  }

  // ------------------------------------------------------------ cross-section
  function renderCross(r) {
    var cs = r.crossSection;
    var svg = $('#crossSvg');
    svg.innerHTML = '';
    var minY = Infinity, maxY = -Infinity;
    cs.layers.forEach(function (l) { minY = Math.min(minY, l.y); maxY = Math.max(maxY, l.y + l.h); });
    cs.dimensions.forEach(function (d) { minY = Math.min(minY, d.y1, d.y2); maxY = Math.max(maxY, d.y1, d.y2); });
    cs.notes.forEach(function (n) { minY = Math.min(minY, n.y - 10); maxY = Math.max(maxY, n.y + 10); });
    var vbY = Math.max(0, minY - 42);
    var vbH = Math.min(cs.height - vbY, maxY + 42 - vbY);
    svg.setAttribute('viewBox', '0 ' + vbY + ' ' + cs.width + ' ' + vbH);
    svg.setAttribute('width', cs.width); svg.setAttribute('height', vbH);
    svg.style.width = '100%'; state.zoom = 1; $('#zoomValue').textContent = '100%';

    var defs = el('defs');
    [['start', '#c26a3d'], ['end', '#c26a3d']].forEach(function (x) {
      var m = el('marker', { id: 'dim-' + x[0], viewBox: '0 0 10 10', refX: x[0] === 'end' ? '8' : '2', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto' });
      m.appendChild(el('path', { d: x[0] === 'end' ? 'M0 0 L10 5 L0 10z' : 'M10 0 L0 5 L10 10z', fill: x[1] }));
      defs.appendChild(m);
    });
    var grid = el('pattern', { id: 'procGrid', width: 18, height: 18, patternUnits: 'userSpaceOnUse' });
    grid.appendChild(el('path', { d: 'M18 0 L0 0 0 18', fill: 'none', stroke: '#17211d', 'stroke-width': '.3', opacity: '.08' }));
    defs.appendChild(grid);
    svg.appendChild(defs);

    svg.appendChild(el('rect', { x: 10, y: vbY + 10, width: cs.width - 20, height: vbH - 20, rx: 14, 'class': 'proc-frame' }));
    svg.appendChild(el('rect', { x: 18, y: vbY + 18, width: cs.width - 36, height: vbH - 36, rx: 10, fill: 'url(#procGrid)' }));
    svg.appendChild(el('rect', { x: 24, y: vbY + 24, width: cs.width - 48, height: vbH - 48, rx: 8, 'class': 'proc-inner' }));
    txt(svg, 36, vbY + 32, 'PROCESS CROSS-SECTION / ' + r.meta.device.toUpperCase(), 'proc-title');
    txt(svg, cs.width - 36, vbY + 32, 'TARGETS + ANALYTIC MODEL · NOT TO SCALE', 'proc-stamp', 'end');

    cs.layers.forEach(function (l) {
      var g = el('g', { 'class': 'proc-layer', 'data-layer': l.id, tabindex: '0', role: 'button' });
      g.appendChild(el('rect', { x: l.x, y: l.y, width: l.w, height: l.h, rx: l.rx, fill: l.fill, stroke: '#5f6b64', 'stroke-opacity': '.35', 'stroke-width': '1', opacity: l.opacity }));
      if (l.showLabel !== false && l.h >= 24) {
        txt(g, l.x + l.w / 2, l.y + l.h / 2 - 1, l.label, 'proc-layer-label', 'middle').setAttribute('fill', l.text);
        if (l.sub) txt(g, l.x + l.w / 2, l.y + l.h / 2 + 11, l.sub, 'proc-layer-sub', 'middle').setAttribute('fill', l.text);
      }
      var title = el('title'); title.textContent = l.name + ' — ' + (MATS[l.material] ? MATS[l.material].label : l.material); g.appendChild(title);
      svg.appendChild(g);
    });

    cs.dimensions.forEach(function (d) {
      var horizontal = Math.abs(d.y2 - d.y1) < 2;
      var p = el('path', { d: 'M ' + d.x1 + ' ' + d.y1 + ' L ' + d.x2 + ' ' + d.y2, 'class': 'dim-line', 'marker-start': 'url(#dim-start)', 'marker-end': 'url(#dim-end)' });
      svg.appendChild(p);
      var mx = (d.x1 + d.x2) / 2, my = (d.y1 + d.y2) / 2;
      var label = d.label;
      var w = Math.max(30, label.length * 4.4 + 8);
      if (horizontal) {
        svg.appendChild(el('rect', { x: mx - w / 2, y: my - 15, width: w, height: 11, rx: 2, 'class': 'dim-bg' }));
        txt(svg, mx, my - 6, label, 'dim-label', 'middle');
      } else {
        svg.appendChild(el('rect', { x: d.x1 + 6, y: my - 6, width: w, height: 11, rx: 2, 'class': 'dim-bg' }));
        txt(svg, d.x1 + 10, my + 2, label, 'dim-label');
      }
    });

    cs.notes.forEach(function (n) {
      txt(svg, n.x, n.y, n.text, 'proc-note', n.anchor || 'start');
    });

    // legend
    $('#layerLegend').innerHTML = cs.legend.map(function (x) { return '<button type="button" class="legend-item" data-mat="' + esc(x.material) + '"><i style="background:' + x.color + '"></i>' + esc(x.label) + '</button>'; }).join('');
    $('#layerLegend').onclick = function (e) {
      var b = e.target.closest('[data-mat]'); if (!b) return;
      var m = b.getAttribute('data-mat'); state.layerFilter = state.layerFilter === m ? null : m;
      $$('.proc-layer', svg).forEach(function (g) {
        var l = cs.layers.filter(function (x) { return x.id === g.getAttribute('data-layer'); })[0];
        g.classList.toggle('is-dim', !!state.layerFilter && (!l || l.material !== state.layerFilter));
      });
      $$('.legend-item').forEach(function (x) { x.classList.toggle('muted', !!state.layerFilter && x.getAttribute('data-mat') !== state.layerFilter); });
    };

    svg.onclick = function (e) {
      var g = e.target.closest('.proc-layer'); if (g) openLayer(g.getAttribute('data-layer'));
    };
    svg.onkeydown = function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var g = e.target.closest('.proc-layer'); if (g) { e.preventDefault(); openLayer(g.getAttribute('data-layer')); }
    };
  }

  // ------------------------------------------------------------ process
  function renderProcess(r) {
    var p = r.process;
    $('#processSummary').innerHTML = '<div><b>' + p.stepCount + '</b><span>PROCESS STEPS</span></div><div><b>' + p.maskCount + '</b><span>LITHO MASKS</span></div><div><b>' + p.criticalCount + '</b><span>CRITICAL STEPS</span></div><div><b>' + esc(p.thermal.anneal.label) + '</b><span>THERMAL BUDGET</span></div>';
    $('#processFlow').innerHTML = p.phases.map(function (ph) {
      var steps = p.steps.filter(function (s) { return s.phase === ph.id; });
      return '<section class="phase-block"><div class="phase-head"><h4>' + esc(ph.label) + '</h4><span>' + steps.length + ' steps</span></div>' +
        steps.map(function (s) {
          return '<div class="process-step"><div class="step-id">' + esc(s.id) + '</div><div><div class="step-name">' + esc(s.name) + '</div><div class="step-meta">' + esc(s.module) + ' · ' + esc(s.equipment) + '</div><div class="step-badges">' + (s.mask ? '<span class="step-badge mask">MASK</span>' : '') + (s.critical ? '<span class="step-badge critical">CRITICAL</span>' : '') + '</div></div><div class="step-params">' + esc(s.params) + '</div><div class="step-purpose">' + esc(s.purpose) + '<div class="step-control">控制：' + esc(s.control) + '</div></div></div>';
        }).join('') + '</section>';
    }).join('');
  }

  // ------------------------------------------------------------ charts
  function renderCharts(r) {
    var c = r.curves;
    $('#chartGrid').innerHTML = [
      chartCard('Id–Vg（对数）', 'log10(A/µm) · Vds = Vdd', 'idvg'),
      chartCard('Id–Vd（线性）', 'µA/µm · Vgs = Vdd', 'idvd'),
      chartCard('C–V（示意）', 'µF/cm² · 低频', 'cv'),
      '<article class="chart-card wide"><h4>掺杂剖面（1D）</h4><p>log10(cm⁻³) · 深度 nm · as-implanted vs annealed</p><div id="dopingLegend" class="chart-legend"></div><svg class="chart-svg" id="chart-dope" viewBox="0 0 1100 230"></svg></article>'
    ].join('');
    drawChart($('#chart-idvg'), c.vg, c.idLog, { yLabel: 'log10 Id', xLabel: 'Vg (V)', vth: r.metrics.vth, log: true, color: '#c26a3d' });
    drawChart($('#chart-idvd'), c.vd, c.idVd, { yLabel: 'Id (µA/µm)', xLabel: 'Vd (V)', color: '#0f766e' });
    drawChart($('#chart-cv'), c.cvVg, c.cv, { yLabel: 'C (µF/cm²)', xLabel: 'Vg (V)', vth: r.metrics.vth, color: '#7251b5' });
    drawDopingChart($('#chart-dope'), r.profiles);
    $('#dopingLegend').innerHTML = '<span><i style="background:#c26a3d"></i>as-implanted</span><span><i style="background:#0f766e"></i>after anneal</span><span><i style="background:#2456d8"></i>xj ≈ ' + r.profiles.xj + ' nm</span>';

    var m = r.metrics;
    $('#metricsGrid').innerHTML = [
      ['Vth', fmt(m.vth, 2), 'V · target'],
      ['Ion', fmt(m.ion, 0), 'µA/µm'],
      ['Ioff', fmtIoff(m.ioff), 'nA/µm'],
      ['SS', fmt(m.ss, 0), 'mV/dec'],
      ['DIBL', fmt(m.dibl, 0), 'mV/V'],
      ['Φm', fmt(m.phiM, 2), 'eV · required'],
      ['Cox', fmt(m.cox * 1e6, 2), 'µF/cm²'],
      ['EOT / phys.', fmt(m.eot, 2) + ' / ' + fmt(m.physicalGate, 2), 'nm'],
      ['Ion/Ioff', m.ratio > 0 ? m.ratio.toExponential(1) : '—', 'ratio'],
      ['gm', fmt(m.gm, 0), 'µA/V/µm'],
      ['xj', fmt(m.xj, 1), 'nm · 1D'],
      ['ΔVth,q', fmt(m.quantumShift * 1000, 1), 'mV'],
      ['Rseries', fmt(m.Rseries, 0), 'Ω·µm'],
      ['Vth pred', m.vthPred != null ? fmt(m.vthPred, 3) : '—', m.vthDelta != null ? 'Δ ' + (m.vthDelta > 0 ? '+' : '') + fmt(m.vthDelta, 3) + ' V' : '1D N/A'],
      ['GIDL risk', fmt(m.gidlRisk, 2), '0–1 · not in Ioff'],
      ['BV', m.bv ? fmt(m.bv, 0) : '—', 'V'],
      ['Ron', m.ron ? fmt(m.ron, 0) : '—', 'mΩ·mm²']
    ].map(function (x) { return '<div class="metric-card"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></div>'; }).join('');
  }
  function chartCard(title, sub, id) {
    return '<article class="chart-card"><h4>' + esc(title) + '</h4><p>' + esc(sub) + '</p><svg class="chart-svg" id="chart-' + id + '" viewBox="0 0 520 260"></svg></article>';
  }
  function drawChart(svg, xs, ys, o) {
    if (!svg || !xs || !ys) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var W = 520, H = 260, L = 48, R = 14, T = 14, B = 34;
    var xmin = Math.min.apply(null, xs), xmax = Math.max.apply(null, xs);
    var ymin = Math.min.apply(null, ys), ymax = Math.max.apply(null, ys);
    if (o.log) { ymin = Math.max(-12, Math.floor(ymin)); ymax = Math.max(ymin + 1, Math.ceil(ymax)); }
    else { ymin = Math.min(0, ymin); ymax = ymax * 1.08; }
    function X(x) { return L + (x - xmin) / Math.max(1e-9, xmax - xmin) * (W - L - R); }
    function Y(y) { return H - B - (y - ymin) / Math.max(1e-9, ymax - ymin) * (H - T - B); }
    for (var i = 0; i <= 4; i++) {
      var y = ymin + (ymax - ymin) * i / 4;
      svg.appendChild(el('line', { x1: L, y1: Y(y), x2: W - R, y2: Y(y), 'class': 'chart-grid-line' }));
      txt(svg, L - 6, Y(y) + 2, o.log ? Math.round(y) : fmt(y, 1), 'chart-tick', 'end');
    }
    for (var j = 0; j <= 4; j++) {
      var x = xmin + (xmax - xmin) * j / 4;
      svg.appendChild(el('line', { x1: X(x), y1: T, x2: X(x), y2: H - B, 'class': 'chart-grid-line' }));
      txt(svg, X(x), H - B + 12, fmt(x, 2), 'chart-tick', 'middle');
    }
    svg.appendChild(el('line', { x1: L, y1: H - B, x2: W - R, y2: H - B, 'class': 'chart-axis' }));
    svg.appendChild(el('line', { x1: L, y1: T, x2: L, y2: H - B, 'class': 'chart-axis' }));
    txt(svg, (L + W - R) / 2, H - 5, o.xLabel, 'chart-label', 'middle');
    var yl = txt(svg, 8, T + 8, o.yLabel, 'chart-label');
    yl.setAttribute('transform', 'rotate(-90 8 ' + (T + 8) + ')');
    if (o.vth != null && o.vth > xmin && o.vth < xmax) {
      svg.appendChild(el('line', { x1: X(o.vth), y1: T, x2: X(o.vth), y2: H - B, 'class': 'chart-vth' }));
      txt(svg, X(o.vth) + 3, T + 8, 'Vth', 'chart-tick');
    }
    var d = '';
    for (var k = 0; k < xs.length; k++) d += (k ? ' L ' : 'M ') + X(xs[k]).toFixed(2) + ' ' + Y(ys[k]).toFixed(2);
    svg.appendChild(el('path', { d: d, 'class': 'chart-line', stroke: o.color || '#c26a3d' }));
    var last = xs.length - 1;
    svg.appendChild(el('circle', { cx: X(xs[last]), cy: Y(ys[last]), r: 3, fill: o.color || '#c26a3d' }));
  }

  function drawDopingChart(svg, prof) {
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var W = 1100, H = 230, L = 56, R = 18, T = 18, B = 34;
    var xs = prof.depth, y1 = prof.asImplanted, y2 = prof.annealed;
    var xmax = Math.max.apply(null, xs), ymin = Math.min.apply(null, y1.concat(y2)) - 0.5, ymax = Math.max.apply(null, y1.concat(y2)) + 0.5;
    function X(x) { return L + x / xmax * (W - L - R); }
    function Y(y) { return H - B - (y - ymin) / (ymax - ymin) * (H - T - B); }
    for (var i = 0; i <= 4; i++) {
      var y = ymin + (ymax - ymin) * i / 4;
      svg.appendChild(el('line', { x1: L, y1: Y(y), x2: W - R, y2: Y(y), 'class': 'chart-grid-line' }));
      txt(svg, L - 6, Y(y) + 2, fmt(y, 1), 'chart-tick', 'end');
    }
    for (var j = 0; j <= 5; j++) {
      var x = xmax * j / 5;
      svg.appendChild(el('line', { x1: X(x), y1: T, x2: X(x), y2: H - B, 'class': 'chart-grid-line' }));
      txt(svg, X(x), H - B + 12, fmt(x, 0), 'chart-tick', 'middle');
    }
    svg.appendChild(el('line', { x1: L, y1: H - B, x2: W - R, y2: H - B, 'class': 'chart-axis' }));
    svg.appendChild(el('line', { x1: L, y1: T, x2: L, y2: H - B, 'class': 'chart-axis' }));
    txt(svg, (L + W - R) / 2, H - 5, 'depth (nm)', 'chart-label', 'middle');
    var yl = txt(svg, 10, T + 8, 'log10 N (cm⁻³)', 'chart-label'); yl.setAttribute('transform', 'rotate(-90 10 ' + (T + 8) + ')');
    function path(ys, color) { var d = ''; for (var k = 0; k < xs.length; k++) d += (k ? ' L ' : 'M ') + X(xs[k]).toFixed(2) + ' ' + Y(ys[k]).toFixed(2); var p = el('path', { d: d, 'class': 'chart-line', stroke: color }); svg.appendChild(p); }
    path(y1, '#c26a3d'); path(y2, '#0f766e');
    svg.appendChild(el('line', { x1: X(prof.xj), y1: T, x2: X(prof.xj), y2: H - B, 'class': 'chart-vth' }));
    txt(svg, X(prof.xj) + 3, T + 8, 'xj', 'chart-tick');
  }

  // ------------------------------------------------------------ explain
  function renderExplain(r) {
    $('#decisionGrid').innerHTML = r.decisions.map(function (d, i) {
      return '<article class="decision-card"><div class="d-title">' + esc(d.title) + '</div><h4>' + esc(d.choice) + '</h4><p>' + esc(d.why) + '</p><div class="alt">替代：' + esc(d.alternatives) + '</div></article>';
    }).join('');
    $('#equationList').innerHTML = r.equations.map(function (e) { return '<div class="equation-row"><b>' + esc(e.label) + '</b><code>' + esc(e.formula) + '</code><span>' + esc(e.note) + '</span></div>'; }).join('');
    $('#assumptionList').innerHTML = r.assumptions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('');
    $('#sensitivityTable').innerHTML = table(
      ['扰动', 'ΔSS', 'ΔDIBL', 'ΔIon', 'ΔIoff', 'ΔΦm'],
      r.sensitivity.map(function (s) {
        return [s.label, (s.dSS > 0 ? '+' : '') + s.dSS, (s.dDIBL > 0 ? '+' : '') + s.dDIBL, (s.dIonPct > 0 ? '+' : '') + s.dIonPct + '%', (s.dIoffPct > 0 ? '+' : '') + s.dIoffPct + '%', (s.dPhiM > 0 ? '+' : '') + s.dPhiM];
      })
    );
    var u = r.uncertainty;
    if (u && u.applicable) {
      $('#uncertaintyTable').innerHTML = table(
        ['量', 'P10', 'P50', 'P90', 'σ'],
        [
          ['Vth (V)', fmt(u.vth.p10, 3), fmt(u.vth.p50, 3), fmt(u.vth.p90, 3), fmt(u.vth.sigma, 3)],
          ['SS (mV/dec)', fmt(u.ss.p10, 1), fmt(u.ss.p50, 1), fmt(u.ss.p90, 1), fmt(u.ss.sigma, 1)],
          ['Ion (µA/µm)', fmt(u.ion.p10, 0), fmt(u.ion.p50, 0), fmt(u.ion.p90, 0), fmt(u.ion.sigma, 0)],
          ['Ioff (nA/µm)', fmtIoff(u.ioff.p10), fmtIoff(u.ioff.p50), fmtIoff(u.ioff.p90), fmtIoff(u.ioff.sigma)]
        ]
      ) + '<p class="small">' + esc(u.note) + '</p>';
    } else {
      $('#uncertaintyTable').innerHTML = '<p class="small">' + esc(u ? u.note : '不适用') + '</p>';
    }
  }

  // ------------------------------------------------------------ credibility
  function renderCredibility(r) {
    var c = r.confidence;
    $('#scoreRing').style.setProperty('--score', c.score);
    $('#scoreValue').textContent = c.score; $('#scoreGrade').textContent = c.grade + ' / ' + c.label;
    $('#scoreLabel').textContent = c.label; $('#scoreStatement').textContent = c.statement;
    var risk = $('#riskNote'); if (c.riskPenalty) { risk.hidden = false; risk.textContent = '领域/模型风险校正：−' + c.riskPenalty; } else risk.hidden = true;
    $('#dimensionList').innerHTML = c.dimensions.map(function (d) { return '<div class="dimension-row"><span>' + esc(d.label) + '</span><div class="d-bar"><i style="width:' + d.score + '%"></i></div><b>' + d.score + '</b><div class="dimension-note">' + esc(d.note) + ' · 权重 ' + d.weight + '%</div></div>'; }).join('');
    $('#checkSummary').textContent = c.passes + ' pass · ' + c.warns + ' warn · ' + c.fails + ' fail';
    $('#checkList').innerHTML = r.checks.map(function (x) {
      var icon = x.status === 'pass' ? '✓' : x.status === 'warn' ? '!' : '×';
      return '<div class="check-row"><span class="check-icon ' + x.status + '">' + icon + '</span><div><b>' + esc(x.label) + '</b><span>' + esc(x.detail) + '</span></div></div>';
    }).join('');
    $('#questionList').innerHTML = r.openQuestions.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('');
    $('#traceList').innerHTML = r.requirements.map(function (x) {
      var cls = x.coverage === 'covered' ? 'ok' : x.coverage === 'constraint' ? 'warn' : 'bad';
      return '<div class="trace-row"><div class="trace-id">' + esc(x.id) + '</div><div><span class="' + cls + '">' + esc(x.coverage) + '</span> · ' + esc(x.text) + '<br><span>' + esc(x.coveredBy) + '</span></div></div>';
    }).join('');
  }

  // ------------------------------------------------------------ references
  function renderReferences(r) {
    var intro = [
      ['开放 TCAD 求解器', 'DEVSIM：有限体积漂移-扩散/泊松，Python 脚本化；真实物理求解的下游。'],
      ['真实 PDK / 工艺栈', 'SkyWater 130nm PDK：层栈、材料与设计规则；校准层名/厚度/边界的现实参照。'],
      ['自动化与校准', 'PyTaurus（Sentaurus 自动化）、devphys（Sky130 校准 TCAD）：工业路径与证据链。']
    ];
    $('#refIntro').innerHTML = intro.map(function (x) { return '<div class="ref-intro-card"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('');
    var max = Math.max.apply(null, r.references.map(function (x) { return x.stars; }).concat([1]));
    $('#referenceGrid').innerHTML = r.references.map(function (x) {
      return '<article class="reference-card"><div class="ref-top"><div><h4>' + esc(x.name) + '</h4><div class="ref-org">' + esc(x.org) + ' · ' + esc(x.year) + '</div></div><div class="ref-stars">★ ' + x.stars + '</div></div><span class="ref-cat">' + esc(x.category) + '</span><p class="ref-borrow">' + esc(x.borrow) + '</p><p class="ref-boundary">边界：' + esc(x.boundary) + '</p><div class="ref-stars-bar"><span style="width:' + Math.round(x.stars / max * 100) + '%"></span></div><div class="ref-license">' + esc(x.license) + ' · <a href="' + esc(x.url) + '" target="_blank" rel="noopener">GitHub ↗</a></div></article>';
    }).join('');
  }

  // ------------------------------------------------------------ layer sheet
  function openLayer(id) {
    if (!state.result) return;
    var l = state.result.crossSection.layers.filter(function (x) { return x.id === id; })[0]; if (!l) return;
    var mat = MATS[l.material] || { label: l.material };
    var proc = state.result.process.steps.filter(function (s) { return s.name.indexOf(l.name.split(' ')[0]) !== -1; });
    $('#sheetKicker').textContent = 'LAYER / ' + mat.label.toUpperCase();
    $('#sheetTitle').textContent = l.name; $('#sheetSub').textContent = mat.label + ' · ' + l.w + ' × ' + l.h + ' (view units)';
    $('#sheetBody').innerHTML = section('材料', '<p>' + esc(mat.label) + ' · ' + esc(l.material) + '</p>') +
      section('工艺说明', '<p>' + esc(l.sub || l.label) + '</p>') +
      section('关联工艺步骤', proc.length ? '<ul>' + proc.map(function (s) { return '<li>' + esc(s.id) + ' ' + esc(s.name) + '</li>'; }).join('') + '</ul>' : '<p>该层由多个步骤组合形成，详见工艺流程。</p>') +
      section('边界', '<p>剖面是概念示意，尺寸为解析/目标值，不是版图或 SEM 测量。</p>');
    $('#layerSheet').hidden = false; document.body.style.overflow = 'hidden';
  }
  function section(t, html) { return '<div class="sheet-section"><h4>' + esc(t) + '</h4>' + html + '</div>'; }
  function closeSheet() { $('#layerSheet').hidden = true; document.body.style.overflow = ''; }

  // ------------------------------------------------------------ tabs
  function setTab(name) {
    state.tab = name;
    $$('.tab').forEach(function (t) { var on = t.getAttribute('data-tab') === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $$('.tab-panel').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== name; });
  }

  // ------------------------------------------------------------ exports
  function download(name, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 500);
  }
  function slug(r) { return 'processscope-' + r.meta.device + '-' + new Date().toISOString().slice(0, 10); }
  function exportMd() { if (!state.result) return; download(slug(state.result) + '.md', ENGINE.toMarkdown(state.result), 'text/markdown;charset=utf-8'); toast('Markdown 已导出'); }
  function exportJson() { if (!state.result) return; download(slug(state.result) + '.json', JSON.stringify(state.result, null, 2), 'application/json;charset=utf-8'); toast('JSON 已导出'); }

  function svgCss() {
    return '.proc-frame{fill:#fffdf8;stroke:#cfc6b5}.proc-inner{fill:none;stroke:#ded6c7;stroke-dasharray:1 4}.proc-title,.proc-stamp{font-family:Consolas,monospace;font-size:7.5px;fill:#908675}.proc-layer-label{font-family:"PingFang SC","Microsoft YaHei",sans-serif;font-size:10px;font-weight:650}.proc-layer-sub{font-family:Consolas,monospace;font-size:6.8px}.dim-line{stroke:#c26a3d;stroke-width:1;fill:none}.dim-label{font-family:Consolas,monospace;font-size:7.5px;fill:#8a3f1e}.dim-bg{fill:#fffdf7;opacity:.9}.proc-note{font-family:"PingFang SC","Microsoft YaHei",sans-serif;font-size:9px;fill:#4c5b53}';
  }
  function svgMarkup() {
    var svg = $('#crossSvg').cloneNode(true);
    svg.setAttribute('xmlns', SVG_NS);
    var style = document.createElementNS(SVG_NS, 'style'); style.textContent = svgCss(); svg.insertBefore(style, svg.firstChild);
    $$('.is-dim', svg).forEach(function (x) { x.classList.remove('is-dim'); });
    $$('title', svg).forEach(function (x) { x.remove(); });
    return new XMLSerializer().serializeToString(svg);
  }
  function downloadSvg() { if (!state.result) return; download(slug(state.result) + '-cross-section.svg', '<?xml version="1.0" encoding="UTF-8"?>\n' + svgMarkup(), 'image/svg+xml;charset=utf-8'); toast('SVG 已导出'); }
  function downloadPng() {
    if (!state.result) return;
    var svg = $('#crossSvg'), w = Number(svg.getAttribute('width')) || 1200, h = Number(svg.getAttribute('height')) || 620;
    var blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svgMarkup()], { type: 'image/svg+xml;charset=utf-8' });
    var u = URL.createObjectURL(blob), img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas'), s = 2; c.width = w * s; c.height = h * s;
      var ctx = c.getContext('2d'); ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob(function (b) { var uu = URL.createObjectURL(b), a = document.createElement('a'); a.href = uu; a.download = slug(state.result) + '-cross-section.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(uu); }, 500); toast('PNG 已导出'); }, 'image/png');
    };
    img.onerror = function () { URL.revokeObjectURL(u); toast('PNG 导出失败，请用 SVG。'); };
    img.src = u;
  }
  function setZoom(z) { state.zoom = Math.max(0.8, Math.min(2.4, z)); $('#crossSvg').style.width = (state.zoom * 100) + '%'; $('#zoomValue').textContent = Math.round(state.zoom * 100) + '%'; }
  function toggleFullscreen() {
    var c = $('#diagramCard'); var on = c.classList.toggle('is-full');
    $('#fullscreenBtn').textContent = on ? '退出' : '全屏'; $('#svgWrap').style.maxHeight = on ? 'none' : '';
    setTimeout(function () { setZoom(state.zoom); }, 50);
  }

  function exportHtml() {
    if (!state.result) return;
    var r = state.result;
    var charts = $$('#chartGrid .chart-svg').map(function (s) { return s.outerHTML; }).join('');
    var steps = r.process.steps.map(function (s) { return '<tr><td>' + esc(s.id) + '</td><td>' + esc(s.name) + '</td><td>' + esc(s.params) + '</td><td>' + esc(s.purpose) + '</td></tr>'; }).join('');
    var checks = r.checks.map(function (c) { return '<li><b class="' + esc(c.status) + '">' + esc(c.status.toUpperCase()) + '</b> ' + esc(c.label) + '：' + esc(c.detail) + '</li>'; }).join('');
    var html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(r.meta.title) + ' — ProcessScope</title><style>' +
      'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#f3efe5;color:#17211d;margin:0;padding:38px;line-height:1.65}h1{font-family:Georgia,"Songti SC",serif;font-size:40px;line-height:1.1;margin:8px 0 10px;max-width:1080px;margin-left:auto;margin-right:auto}.kicker{max-width:1080px;margin:0 auto;font-family:Consolas,monospace;font-size:9px;letter-spacing:.15em;color:#69746c}.lead{max-width:1080px;margin:0 auto 18px;font-size:12px;color:#69746c}.badges{max-width:1080px;margin:0 auto;display:flex;gap:6px;flex-wrap:wrap}.badges span{font-family:Consolas,monospace;font-size:9px;border:1px solid #d8d0bf;padding:3px 6px;border-radius:3px;color:#69746c}.kpis{max-width:1080px;margin:18px auto;display:flex;gap:8px}.kpis div{flex:1;background:#fffdf7;border:1px solid #d8d0bf;padding:10px}.kpis b{display:block;font-family:Georgia,serif;font-size:24px}.kpis span{font-family:Consolas,monospace;font-size:8px;color:#8b938d}h2{max-width:1080px;margin:30px auto 10px;font-family:Georgia,"Songti SC",serif;font-weight:500;font-size:25px;border-top:1px solid #d8d0bf;padding-top:14px}.svgbox{max-width:1080px;margin:0 auto;border:1px solid #d8d0bf;background:#fffdf7;overflow:auto}.svgbox svg{display:block;width:100%;height:auto}.charts{max-width:1080px;margin:0 auto;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}.charts svg{width:100%;height:auto;border:1px solid #d8d0bf;background:#fffdf7}.chart-line{fill:none;stroke:#c26a3d;stroke-width:1.8}.chart-axis{stroke:#cfc6b5}.chart-grid-line{stroke:#e8e1d3;stroke-dasharray:2 4}.chart-tick,.chart-label{font-family:Consolas,monospace;font-size:7px;fill:#8b938d}.chart-vth{stroke:#2456d8;stroke-dasharray:3 3}table{max-width:1080px;margin:0 auto;border-collapse:collapse;width:100%;font-size:10px}th,td{border-bottom:1px solid #e1dacb;padding:6px 7px;text-align:left;vertical-align:top}th{font-family:Consolas,monospace;font-size:8px;color:#8b938d}ul{max-width:1080px;margin:8px auto;font-size:10px;color:#4d5851}li{margin:3px 0;font-size:10px}.pass{color:#2f7d5b}.warn{color:#b7791f}.fail{color:#c94a35}.callout{max-width:1080px;margin:0 auto;border-left:3px solid #b7791f;background:#faf1dc;padding:9px 12px;font-size:10px;color:#6e5a33}footer{max-width:1080px;margin:30px auto 0;border-top:1px solid #d8d0bf;padding-top:10px;font-family:Consolas,monospace;font-size:8px;color:#8b938d}' +
      svgCss() + '</style></head><body><div class="kicker">PROCESSSCOPE / CONCEPT DEVICE + PROCESS REPORT</div><h1>' + esc(r.meta.title) + '</h1><p class="lead">' + esc(r.summary.oneLiner) + '</p><div class="badges"><span>' + esc(r.meta.deviceLabel) + '</span><span>' + esc(r.meta.node) + '</span><span>可信度 ' + r.confidence.score + '/100 · ' + r.confidence.grade + '</span><span>' + esc(fmtDate(r.meta.generatedAt)) + '</span></div>' +
      '<div class="callout">概念级器件/工艺草案；解析模型，不是 Sentaurus/DEVSIM 校准结果，也不是可制造 recipe。</div>' +
      '<div class="kpis"><div><b>' + fmt(r.metrics.vth, 2) + '</b><span>Vth (V)</span></div><div><b>' + fmt(r.metrics.ion, 0) + '</b><span>Ion (µA/µm)</span></div><div><b>' + fmt(r.metrics.ioff, 2) + '</b><span>Ioff (nA/µm)</span></div><div><b>' + fmt(r.metrics.eot, 2) + '</b><span>EOT (nm)</span></div><div><b>' + r.process.stepCount + '</b><span>steps</span></div><div><b>' + r.confidence.score + '</b><span>credibility</span></div></div>' +
      '<h2>01 / 器件剖面</h2><div class="svgbox">' + svgMarkup() + '</div>' +
      '<h2>02 / 电学特性</h2><div class="charts">' + charts + '</div>' +
      '<h2>03 / 工艺流程</h2><table><thead><tr><th>ID</th><th>步骤</th><th>参数</th><th>目的</th></tr></thead><tbody>' + steps + '</tbody></table>' +
      '<h2>04 / 可信性</h2><p style="max-width:1080px;margin:0 auto;font-size:12px"><b>' + r.confidence.score + '/100 · ' + r.confidence.grade + ' · ' + esc(r.confidence.label) + '</b></p><p style="max-width:1080px;margin:6px auto;font-size:10px;color:#69746c">' + esc(r.confidence.statement) + '</p><ul>' + checks + '</ul>' +
      '<h2>05 / 假设与开放问题</h2><ul>' + r.assumptions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + r.openQuestions.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ul>' +
      '<footer>ProcessScope v' + esc(r.meta.version) + ' · ' + esc(r.meta.checkedAt) + ' · 所有数字需专家复核</footer></body></html>';
    download(slug(r) + '-report.html', html, 'text/html;charset=utf-8'); toast('独立 HTML 报告已导出');
  }

  // ------------------------------------------------------------ events
  function bind() {
    $('#requirements').addEventListener('input', updateInputMeta);
    $('#generateBtn').addEventListener('click', function () { doGenerate(true, true); });
    $('#requirements').addEventListener('keydown', function (e) { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); doGenerate(true, true); } });
    $('#loadDemo').addEventListener('click', function () { loadExample(0, true); });
    $$('.tab').forEach(function (t) { t.addEventListener('click', function () { setTab(t.getAttribute('data-tab')); }); });
    $$('[data-jump-tab]').forEach(function (b) { b.addEventListener('click', function () { setTab(b.getAttribute('data-jump-tab')); $('#workbench').scrollIntoView({ behavior: 'smooth', block: 'start' }); }); });
    $('#exportMd').addEventListener('click', exportMd);
    $('#exportJson').addEventListener('click', exportJson);
    $('#exportHtml').addEventListener('click', exportHtml);
    $('#downloadSvg').addEventListener('click', downloadSvg);
    $('#downloadPng').addEventListener('click', downloadPng);
    $('#zoomIn').addEventListener('click', function () { setZoom(state.zoom + .15); });
    $('#zoomOut').addEventListener('click', function () { setZoom(state.zoom - .15); });
    $('#fitBtn').addEventListener('click', function () { setZoom(1); });
    $('#fullscreenBtn').addEventListener('click', toggleFullscreen);
    $$('[data-close-sheet]').forEach(function (x) { x.addEventListener('click', closeSheet); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeSheet();
        var c = $('#diagramCard'); if (c.classList.contains('is-full')) toggleFullscreen();
      }
    });
  }

  function boot() {
    if (new URLSearchParams(location.search).get('embed') === '1') document.body.classList.add('is-embed');
    $('#nodeSelect').innerHTML = '<option value="">自动 / 文本</option>' + DATA.NODE_OPTIONS.map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('');
    $('#metalSelect').innerHTML = (DATA.GATE_METAL_OPTIONS || [{ id: 'auto', label: '按目标 Vth 反推' }]).map(function (m) { return '<option value="' + m.id + '">' + m.label + '</option>'; }).join('');
    renderPresets(); bind();
    var tabs = ['cross', 'process', 'curves', 'explain', 'credibility', 'references'];
    var exParam = new URLSearchParams(location.search).get('example');
    var exIndex = EXAMPLES.findIndex(function (x) { return x.id === exParam; });
    loadExample(exIndex >= 0 ? exIndex : 0, false);
    var hash = (location.hash || '').replace('#', '');
    if (tabs.indexOf(hash) !== -1) setTab(hash);
    window.addEventListener('hashchange', function () { var h = (location.hash || '').replace('#', ''); if (tabs.indexOf(h) !== -1) setTab(h); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
