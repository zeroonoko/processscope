/* ProcessScope — analytic device/process engine (TCAD-lite)
 * Input: device targets / functional description. Output: cross-section, process flow,
 * analytic electrostatics, doping profile, curves, checks and credibility boundaries.
 *
 * This is NOT a drift-diffusion PDE solver. It is a transparent, order-of-magnitude
 * device/process model intended for concept review and as a front-end to DEVSIM/Sentaurus.
 */
(function (root) {
  'use strict';

  var DATA = (typeof module !== 'undefined' && module.exports)
    ? require('./process-data.js')
    : root.ProcessData;

  var NODES = DATA.NODES;
  var DEVICES = DATA.DEVICES;
  var GATES = DATA.GATE_STACKS;
  var MATS = DATA.MATERIALS;
  var APPS = DATA.APPS;
  var REFS = DATA.REFERENCES;
  var STEPS = DATA.STEPS;

  var Q = 1.602e-19;
  var K = 1.381e-23;
  var EPS0 = 8.854e-14;
  var EPS_SI = 11.7 * EPS0;
  var EPS_OX = 3.9 * EPS0;
  var NI = 1.0e10;
  var VSAT = 1.0e7;
  var MODEL_VERSION = '1.3.0';

  // 1D implant/diffusion parameters. Rp and ΔRp are first-order fits in nm per keV;
  // D0/Ea are Arrhenius diffusion parameters in cm²/s and eV. These are planning
  // parameters, not PDK-calibrated values.
  var IMPLANT = {
    B:  { label: 'B',  type: 'acceptor', rpPerKeV: 2.80, drpFrac: 0.30, D0: 0.76, Ea: 3.46 },
    P:  { label: 'P',  type: 'donor',    rpPerKeV: 1.20, drpFrac: 0.28, D0: 3.85, Ea: 3.66 },
    As: { label: 'As', type: 'donor',    rpPerKeV: 0.85, drpFrac: 0.22, D0: 0.32, Ea: 3.60 }
  };
  var K_BOLTZ_EV = 8.617e-5;

  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/\r/g, '')
      .replace(/[×✕]/g, 'x')
      .replace(/[≥≧]/g, '>=')
      .replace(/[≤≦]/g, '<=')
      .replace(/µ|μ/g, 'u')
      .replace(/Ω|ω/g, 'ohm')
      .replace(/\u00a0/g, ' ');
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function round(n, d) { var p = Math.pow(10, d || 0); return Math.round(n * p) / p; }
  function uniq(a) { var s = {}; return (a || []).filter(function (x) { if (s[x]) return false; s[x] = 1; return true; }); }
  function cut(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function log10(x) { return Math.log(x) / Math.LN10; }

  function splitRequirements(text) {
    var clean = String(text || '').replace(/^\s*(?:需求|功能要求|器件要求|requirements?)\s*[:：]\s*/i, '');
    var pieces = clean.split(/\n+|。|；|;/).map(function (s) {
      return s.replace(/^\s*(?:\d+[.)、]|[-*•·])\s*/, '').replace(/\s+/g, ' ').trim();
    }).filter(function (s) { return s.length >= 4; }).slice(0, 12);
    return pieces.map(function (s, i) {
      return { id: 'R' + (i + 1), text: cut(s, 160), norm: norm(s), features: [], kind: 'function', blockIds: [], coverage: 'unmapped', coveredBy: '' };
    });
  }

  var FEATURES = [
    ['device_finfet', 'FinFET', '(?:finfet|鳍式|\\bfin\\b)'],
    ['device_gaa', 'GAA/纳米片', '(?:gaa|nanosheet|纳米片|环栅|全环绕)'],
    ['device_ldmos', 'LDMOS/功率', '(?:ldmos|vdmos|功率|电源|耐压|击穿|\\bbv\\b)'],
    ['device_planar', '平面器件', '(?:planar|平面)'],
    ['app_lowpower', '低功耗', '(?:低功耗|mcu|iot|待机|电池)'],
    ['app_highperformance', '高性能', '(?:高性能|cpu|服务器|hpc|高算力)'],
    ['app_power', '功率应用', '(?:功率|电源管理|电源芯片|ldmos|vdmos|igbt|耐压|击穿)'],
    ['app_rf', '射频', '(?:射频|\\brf\\b|5g|毫米波|通信)'],
    ['app_image', '图像/光电', '(?:图像|cis|像素|光电|sensor)'],
    ['gate_hfo2', 'HfO₂ 高k', '(?:hfo2|hfo₂|高k|high-k)'],
    ['gate_sion', 'SiON', '(?:sion|氮氧化硅)'],
    ['gate_sio2', 'SiO₂', '(?:sio2|sio₂|二氧化硅|栅氧)'],
    ['target_vth', '阈值电压', '(?:vth|阈值)'],
    ['target_ion', '驱动电流', '(?:ion|驱动电流|开态电流)'],
    ['target_ioff', '漏电', '(?:ioff|漏电|关态电流|待机电流)'],
    ['target_eot', 'EOT', '(?:eot|等效氧化层|栅介质厚度)'],
    ['target_bv', '击穿电压', '(?:bv|击穿电压|耐压)'],
    ['target_ron', '导通电阻', '(?:ron|导通电阻)'],
    ['process_sti', 'STI 隔离', '(?:sti|浅槽隔离|隔离)'],
    ['process_anneal', '退火/热预算', '(?:退火|anneal|热预算|激活)'],
    ['process_epi', '外延', '(?:外延|epi|sige|应变)'],
    ['process_release', '沟道释放', '(?:release|释放|inner spacer|内墙)'],
    ['beol', '互连', '(?:互连|铜|cu|钨|w plug|beol|金属)'],
    ['reliability', '可靠性', '(?:可靠性|hci|tddb|em|寿命|失效)']
  ].map(function (x) { return { id: x[0], label: x[1], re: x[2] }; });

  function detectFeatures(reqs, text) {
    var map = {};
    var full = norm(text);
    FEATURES.forEach(function (d) {
      var re = new RegExp(d.re, 'i');
      var ids = [];
      reqs.forEach(function (r) {
        if (re.test(r.norm) && r.features.indexOf(d.id) === -1) {
          r.features.push(d.id);
          ids.push(r.id);
        }
      });
      if (ids.length || re.test(full)) map[d.id] = { id: d.id, label: d.label, reqIds: ids };
    });
    return map;
  }

  function detectApp(text, features) {
    var t = norm(text);
    var best = APPS[APPS.length - 1];
    var bestScore = 0;
    APPS.forEach(function (a) {
      var score = 0;
      a.signals.forEach(function (sig) { if (new RegExp(sig, 'i').test(t)) score += 2; });
      if (score > bestScore) { best = a; bestScore = score; }
    });
    if (features.app_power || features.device_ldmos) best = APPS.filter(function (a) { return a.id === 'power'; })[0] || best;
    if (features.app_image) best = APPS.filter(function (a) { return a.id === 'image'; })[0] || best;
    if (features.app_rf) best = APPS.filter(function (a) { return a.id === 'rf'; })[0] || best;
    if (features.app_highperformance && best.id === 'general') best = APPS.filter(function (a) { return a.id === 'highperformance'; })[0] || best;
    if (features.app_lowpower && best.id === 'general') best = APPS.filter(function (a) { return a.id === 'lowpower'; })[0] || best;
    if (best.id === 'general' && (features.device_gaa || features.device_finfet || features.app_highperformance)) {
      best = APPS.filter(function (a) { return a.id === 'highperformance'; })[0] || best;
    }
    return { app: best, score: bestScore };
  }

  function parseNode(text) {
    var m = norm(text).match(/(\d+(?:\.\d+)?)\s*(?:nm|纳米)/);
    if (!m) return null;
    var v = parseFloat(m[1]);
    if (!isFinite(v)) return null;
    var candidates = Object.keys(NODES).map(function (k) { return { k: k, v: parseFloat(k) }; });
    var best = candidates.reduce(function (a, b) { return Math.abs(b.v - v) < Math.abs(a.v - v) ? b : a; }, candidates[0]);
    return best.k;
  }

  function parseNumber(text, re, scale) {
    var m = norm(text).match(re);
    if (!m) return null;
    var v = parseFloat(m[1]);
    return isFinite(v) ? v * (scale || 1) : null;
  }

  function parseTargets(text, options, node) {
    var t = norm(text);
    var nd = NODES[node] || NODES['40nm'];
    var o = options || {};
    var targets = {
      vdd: nd.vdd, vth: nd.vth, ion: null, ioff: null, eot: nd.eot, lg: nd.lg,
      bv: null, ron: null, temp: 300, na: nd.na
    };

    var vdd = parseNumber(t, /(?:vdd|电源电压|工作电压|电压)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*v/, 1);
    var vth = parseNumber(t, /(?:vth|阈值电压|阈值)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*v/, 1);
    var eot = parseNumber(t, /(?:eot|等效氧化层厚度|等效氧化层)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*nm/, 1);
    var lg = parseNumber(t, /(?:lg|栅长|沟道长度)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*nm/, 1);
    var bv = parseNumber(t, /(?:bv|击穿电压|耐压)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*v/, 1);
    var ron = parseNumber(t, /(?:ron|导通电阻)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(?:mohm|mω|mΩ)\s*(?:·|\.)?\s*mm2?/, 1);
    var tempK = parseNumber(t, /(?:温度|temp|t)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*k\b/, 1);
    if (!tempK) tempK = parseNumber(t, /(\d+(?:\.\d+)?)\s*k\b/, 1);

    var ionM = t.match(/(?:ion|驱动电流|开态电流)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(ua|ma|a)\s*\/?\s*(?:um|u)?/);
    var ioffM = t.match(/(?:ioff|漏电|关态电流|待机电流)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(na|ua|pa|fa)\s*\/?\s*(?:um|u)?/);

    if (vdd !== null) targets.vdd = clamp(vdd, 0.3, 20);
    if (vth !== null) targets.vth = clamp(vth, 0.05, 5);
    if (eot !== null) targets.eot = clamp(eot, 0.5, 100);
    if (lg !== null) targets.lg = clamp(lg, 3, 1000);
    if (bv !== null) targets.bv = clamp(bv, 5, 1200);
    if (ron !== null) targets.ron = clamp(ron, 1, 100000);
    if (tempK !== null) targets.temp = clamp(tempK, 77, 500);
    if (ionM) {
      var iv = parseFloat(ionM[1]);
      if (ionM[2] === 'ma') iv *= 1000;
      if (ionM[2] === 'a') iv *= 1e6;
      targets.ion = clamp(iv, 0.1, 5000);
    }
    if (ioffM) {
      var fv = parseFloat(ioffM[1]);
      if (ioffM[2] === 'ua') fv *= 1000;
      if (ioffM[2] === 'pa') fv /= 1000;
      if (ioffM[2] === 'fa') fv /= 1e6;
      targets.ioff = clamp(fv, 1e-6, 1e6);
    }

    if (o.vdd != null && o.vdd !== '') targets.vdd = clamp(parseFloat(o.vdd), 0.3, 20);
    if (o.vth != null && o.vth !== '') targets.vth = clamp(parseFloat(o.vth), 0.05, 5);
    if (o.eot != null && o.eot !== '') targets.eot = clamp(parseFloat(o.eot), 0.5, 100);
    if (o.lg != null && o.lg !== '') targets.lg = clamp(parseFloat(o.lg), 3, 1000);
    if (o.ion != null && o.ion !== '') targets.ion = clamp(parseFloat(o.ion), 0.1, 5000);
    if (o.ioff != null && o.ioff !== '') targets.ioff = clamp(parseFloat(o.ioff), 1e-6, 1e6);
    if (o.bv != null && o.bv !== '') targets.bv = clamp(parseFloat(o.bv), 5, 1200);
    if (o.ron != null && o.ron !== '') targets.ron = clamp(parseFloat(o.ron), 1, 100000);
    if (o.temp != null && o.temp !== '') targets.temp = clamp(parseFloat(o.temp), 77, 500);

    return targets;
  }

  function pickDevice(features, app, node, requested) {
    if (requested && requested !== 'auto' && DEVICES[requested]) return requested;
    if (features.device_gaa) return 'gaa';
    if (features.device_finfet) return 'finfet';
    if (features.device_ldmos) return 'ldmos';
    if (features.device_planar) return 'planar';
    var n = parseFloat(node);
    if (app.id === 'power' || app.id === 'display') return 'ldmos';
    if (app.id === 'highperformance') return n <= 5 ? 'gaa' : n <= 22 ? 'finfet' : 'planar';
    if (app.id === 'lowpower') return n <= 22 ? 'finfet' : 'planar';
    if (n <= 5) return 'gaa';
    if (n <= 22) return 'finfet';
    if (n <= 28) return 'planar';
    return 'planar';
  }

  function normalizeDevice(deviceId, node, ctxText) {
    var dev = DEVICES[deviceId] || DEVICES.planar;
    var nodeList = dev.nodes;
    if (!node || nodeList.indexOf(node) === -1) {
      var nv = parseFloat(node || dev.defaultNode);
      var best = nodeList.reduce(function (a, b) { return Math.abs(parseFloat(b) - nv) < Math.abs(parseFloat(a) - nv) ? b : a; }, nodeList[0]);
      return { device: dev, node: best, adjusted: best !== node };
    }
    return { device: dev, node: node, adjusted: false };
  }

  function gateChoice(text, options, deviceId, node) {
    if (options && options.gateStack && options.gateStack !== 'auto') return options.gateStack;
    var t = norm(text);
    if (/hfo2|hfo₂|高k|high-k/.test(t)) return 'HfO2';
    if (/sion|氮氧化硅/.test(t)) return 'SiON';
    if (/sio2|sio₂|二氧化硅/.test(t)) return 'SiO2';
    if (deviceId === 'ldmos') return 'SiO2';
    if (deviceId === 'finfet' || deviceId === 'gaa') return 'HfO2';
    return parseFloat(node) <= 28 ? 'HfO2' : 'SiON';
  }

  function annealFor(deviceId) {
    if (deviceId === 'ldmos') return { tempC: 1100, timeS: 3600, label: '1100°C / 60 min drive-in' };
    if (deviceId === 'gaa') return { tempC: 900, timeS: 1, label: '900°C / 1 s laser/spike' };
    if (deviceId === 'finfet') return { tempC: 950, timeS: 1, label: '950°C / 1 s laser/spike' };
    return { tempC: 1000, timeS: 10, label: '1000°C / 10 s spike' };
  }

  function diffusionLength(deviceId) {
    var an = annealFor(deviceId);
    var T = an.tempC + 273.15;
    var D0 = 0.76, Ea = 3.46; // B in Si, cm²/s
    var D = D0 * Math.exp(-Ea / (8.617e-5 * T));
    var Lcm = 2 * Math.sqrt(D * an.timeS);
    return { nm: Lcm * 1e7, D: D, anneal: an, thermal: an.tempC * an.timeS };
  }

  function implantsFor(ctx) {
    var lg = ctx.targets.lg;
    var out;
    if (ctx.deviceId === 'finfet') {
      out = [
        { role: 'channel', species: 'B', dose: 1.0e12, energy: 10 },
        { role: 'LDD', species: 'As', dose: 4.0e14, energy: 10 },
        { role: 'SD', species: 'As', dose: 2.0e15, energy: 15 }
      ];
    } else if (ctx.deviceId === 'gaa') {
      out = [
        { role: 'channel', species: 'B', dose: 5.0e11, energy: 8 },
        { role: 'SD', species: 'P', dose: 1.0e15, energy: 10 }
      ];
    } else if (ctx.deviceId === 'ldmos') {
      out = [
        { role: 'drift', species: 'P', boxDepth: (ctx.device.geometry.tdrift || 5) * 1000, boxConc: ctx.device.geometry.ndrift || 5e16 },
        { role: 'body', species: 'B', dose: 1.0e13, energy: 80 },
        { role: 'SD', species: 'As', dose: 1.0e15, energy: 50, annealTempC: 1000, annealTimeS: 5 },
        { role: 'buried', species: 'As', boxDepth: 1200, boxConc: 1.0e19 }
      ];
    } else {
      out = [
        { role: 'well', species: 'B', dose: 2.0e13, energy: 80 },
        { role: 'channel', species: 'B', dose: 1.2e12, energy: 20 },
        { role: 'LDD', species: 'As', dose: 5.0e14, energy: 15 },
        { role: 'SD', species: 'As', dose: 2.0e15, energy: clamp(18 + lg * 0.3, 20, 45) }
      ];
    }
    return out;
  }

  function buildProcessProfile(ctx) {
    var anneal = ctx.anneal.anneal;
    var T = anneal.tempC + 273.15;
    var implants = implantsFor(ctx);
    var depthMax = ctx.deviceId === 'ldmos' ? 1600 : clamp(Math.max(80, ctx.targets.lg * 6), 80, 300);
    var N = 121;
    var depth = [], asImp = [], ann = [];
    var asD = [], asA = [], anD = [], anA = [];
    for (var i = 0; i < N; i++) {
      var x = i / (N - 1) * depthMax;
      depth.push(round(x, 1));
      var bg = ctx.deviceId === 'ldmos' ? 1.0e15 : ctx.targets.na;
      asD.push(0); asA.push(bg); anD.push(0); anA.push(bg);
    }
    var primary = null;
    implants.forEach(function (im) {
      var sp = IMPLANT[im.species];
      if (!sp) return;
      var isDonor = sp.type === 'donor';
      if (im.boxDepth) {
        for (var j = 0; j < N; j++) {
          if (depth[j] <= im.boxDepth) {
            if (isDonor) { asD[j] += im.boxConc; anD[j] += im.boxConc; }
            else { asA[j] += im.boxConc; anA[j] += im.boxConc; }
          }
        }
        im.rp = 0; im.dRp = 0; im.sigma = 0; im.peak = im.boxConc;
      } else {
        var rp = sp.rpPerKeV * im.energy;
        var dRp = Math.max(1, rp * sp.drpFrac);
        var annT = (im.annealTempC || anneal.tempC) + 273.15;
        var annTime = im.annealTimeS || anneal.timeS;
        var D = sp.D0 * Math.exp(-sp.Ea / (K_BOLTZ_EV * annT));
        var sig = Math.sqrt(dRp * dRp + 2 * D * annTime * 1e14);
        var peak = im.dose / (Math.sqrt(2 * Math.PI) * dRp * 1e-7);
        var peakAnn = im.dose / (Math.sqrt(2 * Math.PI) * sig * 1e-7);
        im.rp = rp; im.dRp = dRp; im.sigma = sig; im.peak = peak; im.peakAnn = peakAnn;
        im.activePeak = Math.min(5e20, peakAnn); im.D = D;
        for (var k = 0; k < N; k++) {
          var xk = depth[k];
          var ga = Math.exp(-0.5 * Math.pow((xk - rp) / dRp, 2));
          var gb = Math.exp(-0.5 * Math.pow((xk - rp) / sig, 2));
          if (isDonor) { asD[k] += peak * ga; anD[k] += peakAnn * gb; }
          else { asA[k] += peak * ga; anA[k] += peakAnn * gb; }
        }
      }
      if (im.role === 'SD' || (!primary && isDonor)) primary = im;
    });
    var net = anD.map(function (d, i) { return d - anA[i]; });
    var peakIdx = 0;
    for (var m = 0; m < net.length; m++) if (net[m] > net[peakIdx]) peakIdx = m;
    var xj = depthMax * 0.2;
    for (var n = peakIdx + 1; n < net.length; n++) {
      if (net[n] <= 0 && net[n - 1] > 0) {
        var f = net[n - 1] / (net[n - 1] - net[n]);
        xj = depth[n - 1] + f * (depth[n] - depth[n - 1]);
        break;
      }
    }
    for (var q = 0; q < N; q++) {
      asImp.push(round(log10(Math.max(1e14, asD[q] + asA[q])), 2));
      ann.push(round(log10(Math.max(1e14, anD[q] + anA[q])), 2));
    }
    var primarySp = primary ? IMPLANT[primary.species] : IMPLANT.As;
    var recoveredDose = primary && primary.dose ? primary.peakAnn * Math.sqrt(2 * Math.PI) * primary.sigma * 1e-7 : 0;
    var doseRatio = primary && primary.dose ? recoveredDose / primary.dose : 1;
    return {
      depth: depth, asImplanted: asImp, annealed: ann,
      xj: round(xj, 1), rp: round(primary ? primary.rp : 0, 1),
      sigma: round(primary ? primary.sigma : 0, 1),
      na: ctx.deviceId === 'ldmos' ? 1e15 : ctx.targets.na,
      species: primary ? primary.species : 'As',
      dose: primary ? primary.dose : 0,
      energy: primary ? primary.energy : 0,
      peak: primary ? primary.peak : 0,
      doseRecovered: round(recoveredDose, 1),
      doseRatio: round(doseRatio, 3),
      implants: implants.map(function (im) {
        return { role: im.role, species: im.species, dose: im.dose || 0, energy: im.energy || 0, rp: round(im.rp || 0, 1), sigma: round(im.sigma || 0, 1), peak: im.peak || 0, peakAnn: im.peakAnn || 0, activePeak: im.activePeak || 0 };
      }),
      thermal: { tempC: anneal.tempC, timeS: anneal.timeS, label: anneal.label },
      depthMax: depthMax,
      note: '1D implant Gaussian + Arrhenius diffusion broadening; no lateral diffusion, clustering, or dose loss.'
    };
  }

  function gateMetalChoice(text, options) {
    if (options && options.phiM) {
      var custom = Number(options.phiM);
      if (isFinite(custom) && custom > 3 && custom < 6) return { id: 'custom', label: 'custom Φm', phiM: custom, source: 'metal' };
    }
    var id = options && options.metal && options.metal !== 'auto' ? options.metal : null;
    if (!id) {
      var s = norm(text);
      if (/tin|氮化钛/.test(s)) id = 'TiN';
      else if (/n\+|n plus|n\+poly|磷掺杂多晶/.test(s)) id = 'nplus';
      else if (/p\+|p plus|p\+poly|硼掺杂多晶/.test(s)) id = 'pplus';
      else if (/\bw\b|钨/.test(s)) id = 'W';
      else if (/\bal\b|铝栅/.test(s)) id = 'Al';
    }
    var m = (DATA.GATE_METALS || {})[id];
    if (!m || m.phiM == null) return { id: 'auto', label: '按目标 Vth 反推', phiM: null, source: 'target' };
    return { id: id, label: m.label, phiM: m.phiM, source: 'metal' };
  }

  function buildContext(input, options) {
    var text = String(input || '').trim();
    var reqs = splitRequirements(text);
    if (!reqs.length) reqs = [{ id: 'R1', text: '（未提供有效需求）', norm: '', features: [], kind: 'unknown', blockIds: [], coverage: 'unmapped', coveredBy: '信息不足' }];
    var features = detectFeatures(reqs, text);
    var appInfo = detectApp(text, features);
    var node = (options && options.node) || parseNode(text) || null;
    var requestedDevice = options && options.device && options.device !== 'auto' ? options.device : null;
    var deviceId = pickDevice(features, appInfo.app, node, requestedDevice);
    var nd = normalizeDevice(deviceId, node, text);
    var dev = nd.device;
    var finalNode = nd.node;
    var gateId = gateChoice(text, options, deviceId, finalNode);
    var gate = GATES[gateId] || GATES.SiON;
    var metal = gateMetalChoice(text, options);
    var targets = parseTargets(text, options, finalNode);
    if (deviceId === 'ldmos') {
      // The MOS channel sits in the P-body; the drift region is much lighter.
      targets.na = 1.0e17;
      if ((!options || !options.vdd) && !/vdd|工作电压|电源电压/.test(norm(text))) {
        targets.vdd = clamp((targets.bv || dev.geometry.bv || 60) / 5, 5, 20);
      }
    }
    if (!targets.ion) targets.ion = null;
    if (!targets.ioff) targets.ioff = null;

    if (reqs.length === 1 && reqs[0].kind === 'unknown') reqs[0].kind = 'unknown';
    reqs.forEach(function (r) {
      if (!r.norm) { r.kind = 'unknown'; return; }
      var isConstraint = /vdd|vth|ion|ioff|eot|lg|bv|ron|温度|nm|v\b|na\//.test(r.norm) && !r.features.some(function (f) { return f.indexOf('device_') === 0 || f.indexOf('process_') === 0 || f === 'beol'; });
      r.kind = r.features.length ? 'function' : isConstraint ? 'constraint' : 'unknown';
    });

    return {
      text: text, reqs: reqs, features: features, app: appInfo.app,
      deviceId: deviceId, device: dev, node: finalNode, nodeAdjusted: nd.adjusted,
      gateId: gateId, gate: gate, gateMetal: metal, phiMPhysical: metal.phiM, targets: targets,
      anneal: diffusionLength(deviceId)
    };
  }

  // 1D MOS capacitor Poisson solve at the threshold condition ψs = 2φF.
  // This is deliberately a 1D diagnostic, not a 2D device solver: it answers
  // "what Vth does this gate metal / body doping / EOT imply?" and exposes
  // the gap to the target Vth.
  function solvePoisson1D(o) {
    var na = Math.max(1e14, o.na || 1e17);
    var T = o.temp || 300;
    var Vt = K * T / Q;
    var ni = NI * Math.pow(T / 300, 1.5) * Math.exp(1.12 / (2 * K_BOLTZ_EV) * (1 / 300 - 1 / T));
    var phiF = Vt * Math.log(na / ni);
    var phiM = o.phiM;
    var Vfb = phiM - (4.05 + 0.56 + phiF);
    var Cox = EPS_OX / (Math.max(0.2, o.eot || 1) * 1e-7);
    var Wd = Math.sqrt(2 * EPS_SI * (2 * phiF) / (Q * na));
    var L = Math.min(2e-4, Math.max(2e-5, 12 * Wd));
    var N = 180;
    var h = L / (N - 1);
    var psiS = 2 * phiF;
    var psi = new Array(N);
    for (var i = 0; i < N; i++) psi[i] = psiS * (1 - i / (N - 1));
    var converged = false;
    var maxDelta = 0;
    var iters = 0;
    for (var iter = 0; iter < 50; iter++) {
      iters = iter + 1;
      var m = N - 2;
      var aa = [], bb = [], cc = [], dd = [];
      for (var j = 1; j < N - 1; j++) {
        var ex1 = Math.max(-40, Math.min(40, (psi[j] - phiF) / Vt));
        var ex2 = Math.max(-40, Math.min(40, (phiF - psi[j]) / Vt));
        var n = ni * Math.exp(ex1);
        var p = ni * Math.exp(ex2);
        var rho = Q * (p - n - na);
        var drho = -Q * (p + n) / Vt;
        var F = (psi[j - 1] - 2 * psi[j] + psi[j + 1]) / (h * h) + rho / EPS_SI;
        aa.push(1 / (h * h));
        bb.push(-2 / (h * h) + drho / EPS_SI);
        cc.push(1 / (h * h));
        dd.push(-F);
      }
      var cp = new Array(m), dp = new Array(m);
      cp[0] = cc[0] / bb[0];
      dp[0] = dd[0] / bb[0];
      for (var k = 1; k < m; k++) {
        var den = bb[k] - aa[k] * cp[k - 1];
        cp[k] = cc[k] / den;
        dp[k] = (dd[k] - aa[k] * dp[k - 1]) / den;
      }
      var delta = new Array(m);
      delta[m - 1] = dp[m - 1];
      for (var q = m - 2; q >= 0; q--) delta[q] = dp[q] - cp[q] * delta[q + 1];
      maxDelta = 0;
      for (var r = 0; r < m; r++) {
        var d = Math.max(-0.05, Math.min(0.05, delta[r]));
        psi[r + 1] += d;
        maxDelta = Math.max(maxDelta, Math.abs(d));
      }
      if (maxDelta < 1e-8) { converged = true; break; }
    }
    var Es = -(psi[1] - psi[0]) / h;
    var Qs = EPS_SI * Es;
    var Vg = Vfb + psiS + Qs / Cox;
    var Qinv = 0;
    for (var z = 0; z < N; z++) {
      var e = Math.max(-40, Math.min(40, (psi[z] - phiF) / Vt));
      Qinv += Q * ni * Math.exp(e) * h;
    }
    return {
      vth: round(Vg, 3), vfb: round(Vfb, 3), phiF: round(phiF, 3), phiM: round(phiM, 3),
      Qs: Qs, Qinv: Qinv, Es: Es, converged: converged, iterations: iters,
      maxDelta: maxDelta, depthNm: round(L * 1e7, 1),
      ss: round(2.3 * Vt * (1 + (EPS_SI / Wd) / Cox) * 1000, 1)
    };
  }

  function physics(ctx) {
    var t = ctx.targets;
    var T = t.temp;
    var Vt = K * T / Q;
    var ni = NI * Math.pow(T / 300, 1.5) * Math.exp(1.12 / (2 * K_BOLTZ_EV) * (1 / 300 - 1 / T));
    var phiF = Vt * Math.log(Math.max(t.na, 1e14) / ni);
    var eotCm = t.eot * 1e-7;
    var Cox = EPS_OX / eotCm;
    var Wd = Math.sqrt(2 * EPS_SI * (2 * phiF) / (Q * t.na));
    var Cd = EPS_SI / Wd;
    var gamma = Math.sqrt(2 * Q * EPS_SI * t.na) / Cox;
    var geom = ctx.deviceId === 'gaa' ? 0.62 : ctx.deviceId === 'finfet' ? 0.78 : 1.0;

    var tBody = ctx.deviceId === 'finfet' ? (ctx.device.geometry.finW || 6)
      : ctx.deviceId === 'gaa' ? (ctx.device.geometry.sheetT || 5)
        : (Wd * 1e7);
    // First subband shift for a hard-wall well: E1 ≈ 1.98/t_body² eV for m*≈0.19m0.
    // Only a fraction is added to the threshold (finite barrier / occupancy).
    var E1 = (ctx.deviceId === 'finfet' || ctx.deviceId === 'gaa') ? 1.98 / Math.pow(Math.max(2, tBody), 2) : 0;
    var quantumShift = 0.5 * E1;

    var VthIdeal = 2 * phiF + gamma * geom * Math.sqrt(2 * phiF) + quantumShift;
    var VfbNeed = t.vth - VthIdeal;
    var phiM = VfbNeed + 4.05 + 0.56 + phiF;

    var ssFloor = 60 * (T / 300);
    var ss = 60 * (1 + Cd / Cox) * geom * (T / 300);
    ss = Math.max(ssFloor, ss);

    var lambda = Math.sqrt((11.7 / (2 * 3.9)) * t.eot * tBody);
    var dibl = clamp(100 * Math.exp(-t.lg / (2 * lambda)), 3, 150);

    var Vov = Math.max(0.02, t.vdd - t.vth);
    var weff = ctx.deviceId === 'finfet' ? 1.9 : ctx.deviceId === 'gaa' ? 1.6 : 1.0;
    var mu0 = ctx.deviceId === 'gaa' ? 180 : ctx.deviceId === 'finfet' ? 220 : ctx.deviceId === 'ldmos' ? 800 : 300;
    var lgFactor = Math.pow(10 / (Math.max(3, t.lg) + 3), 0.15);
    var ion0 = 0.26 * lgFactor * weff * 1e-4 * VSAT * Cox * Vov * 1e6;
    var Rseries = ctx.deviceId === 'gaa' ? 60 : ctx.deviceId === 'finfet' ? 80 : ctx.deviceId === 'ldmos' ? 0 : 120;
    var seriesDrop = (ion0 * 1e-6) * Rseries;
    var ionSeries = ion0 / (1 + seriesDrop / Vov);

    var thermalFactor = Math.exp((T - 300) / 70);
    var ioffRaw = 1e-9 * Math.pow(10, -(t.vth - 0.3) / (ss / 1000)) * 1e9;
    ioffRaw *= Math.pow(10, Math.min(2.0, dibl * t.vdd / ss)) * thermalFactor;
    var ion = t.ion || ionSeries;
    var ioff = t.ioff || ioffRaw;
    var ratio = ioff > 0 ? ion * 1000 / ioff : 0;
    var gm = ion / Math.max(0.02, Vov);
    var gidlRisk = clamp((t.vdd - 1.0) / 1.5, 0, 1) * clamp(1 - t.eot / 3, 0, 1);

    var ron = null, bv = null, bvModel = null, ronTarget = t.ron;
    if (ctx.deviceId === 'ldmos') {
      bv = t.bv || ctx.device.geometry.bv || 60;
      var ldrift = t.bv ? Math.max(0.5, bv / 20) : (ctx.device.geometry.ldrift || 3);
      var ndrift = ctx.device.geometry.ndrift || 5e16;
      var tdrift = ctx.device.geometry.tdrift || 5;
      var rsp = (ldrift * 1e-4) / (Q * mu0 * ndrift * tdrift * 1e-4);
      ron = 0.07 * rsp * 1e5;
      bvModel = 3.5e5 * (ldrift * 1e-4) * 0.55;
      t.ldrift = ldrift;
    }

    var eot = t.eot;
    var tIL = ctx.gateId === 'HfO2' ? 0.5 : 0;
    var physHighK = ctx.gateId === 'HfO2' ? Math.max(0, (eot - tIL) * ctx.gate.k / 3.9) : 0;
    var physical = ctx.gateId === 'HfO2' ? tIL + physHighK : eot;
    var Cdep = Cox * Cd / (Cox + Cd);

    var predictive = null;
    if (ctx.deviceId === 'planar' || ctx.deviceId === 'ldmos') {
      var predPhiM = ctx.phiMPhysical || phiM;
      predictive = solvePoisson1D({ na: t.na, temp: T, eot: t.eot, phiM: predPhiM });
      predictive.source = ctx.phiMPhysical ? 'metal' : 'target';
      predictive.metal = ctx.gateMetal ? ctx.gateMetal.label : '—';
      predictive.target = t.vth;
      predictive.delta = round(predictive.vth - t.vth, 3);
      predictive.applicable = true;
    } else {
      predictive = { applicable: false, source: '2D/3D', note: '1D planar Poisson diagnostics do not apply to FinFET/GAA; use 2D/3D TCAD.' };
    }

    return {
      Vt, ni, phiF, Cox, Wd, Cd, Cdep, gamma, geom, VthIdeal, VfbNeed, phiM, predictive,
      E1, quantumShift, tBody, mu0, Rseries, seriesDrop,
      ss, dibl, ion0, ionRaw: ionSeries, ionSeries, ioffRaw, thermalFactor, ion, ioff, ratio, gm,
      gidlRisk, ron, ronTarget, bv, bvModel,
      eot, physicalGate: physical, tIL, physHighK, lambda,
      cET: eot + 0.4,
      ionTarget: t.ion, ioffTarget: t.ioff,
      ionCalibrated: !!t.ion, ioffCalibrated: !!t.ioff
    };
  }

  function sensitivity(ctx, p) {
    var specs = [
      { id: 'eot+10', label: 'EOT +10%', apply: function (t) { t.eot = t.eot * 1.10; } },
      { id: 'lg+10', label: 'Lg +10%', apply: function (t) { t.lg = t.lg * 1.10; } },
      { id: 'vth+50mV', label: 'Vth +50 mV', apply: function (t) { t.vth = t.vth + 0.05; } },
      { id: 'temp+50K', label: '温度 +50 K', apply: function (t) { t.temp = Math.min(500, t.temp + 50); } }
    ];
    return specs.map(function (s) {
      var c = Object.assign({}, ctx);
      c.targets = Object.assign({}, ctx.targets);
      s.apply(c.targets);
      var q = physics(c);
      return {
        id: s.id, label: s.label,
        dSS: round(q.ss - p.ss, 1),
        dDIBL: round(q.dibl - p.dibl, 1),
        dIonPct: round((q.ionRaw - p.ionRaw) / Math.max(1e-9, p.ionRaw) * 100, 1),
        dIoffPct: round((q.ioffRaw - p.ioffRaw) / Math.max(1e-30, p.ioffRaw) * 100, 1),
        dPhiM: round(q.phiM - p.phiM, 3)
      };
    });
  }

  function uncertainty(ctx, p) {
    if (!(ctx.deviceId === 'planar' || ctx.deviceId === 'ldmos')) {
      return { applicable: false, note: 'Monte Carlo Vth requires the 1D Poisson diagnostic; FinFET/GAA are not applicable.' };
    }
    var seed = 0x5eed1234;
    function rnd() { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; }
    function gauss() { return Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) * Math.cos(2 * Math.PI * rnd()); }
    var eot0 = ctx.targets.eot, lg0 = ctx.targets.lg, na0 = ctx.targets.na, temp0 = ctx.targets.temp;
    var phi0 = ctx.phiMPhysical || p.phiM;
    var rows = [];
    for (var i = 0; i < 160; i++) {
      var c = Object.assign({}, ctx);
      c.targets = Object.assign({}, ctx.targets);
      c.targets.eot = clamp(eot0 * (1 + 0.05 * gauss()), 0.3, 100);
      c.targets.lg = clamp(lg0 * (1 + 0.05 * gauss()), 3, 1000);
      c.targets.na = clamp(na0 * Math.pow(10, 0.08 * gauss()), 1e14, 1e19);
      c.targets.temp = clamp(temp0 + 10 * gauss(), 77, 500);
      c.phiMPhysical = phi0 + 0.05 * gauss();
      var q = physics(c);
      if (!q.predictive || !q.predictive.applicable) continue;
      rows.push({ vth: q.predictive.vth, ss: q.ss, ion: q.ionRaw, ioff: q.ioffRaw });
    }
    if (!rows.length) return { applicable: false, note: 'No converged Monte Carlo samples.' };
    function quant(arr, f) { var a = arr.slice().sort(function (x, y) { return x - y; }); var idx = (a.length - 1) * f; var lo = Math.floor(idx), hi = Math.ceil(idx); return a[lo] + (a[hi] - a[lo]) * (idx - lo); }
    function stats(key) {
      var a = rows.map(function (r) { return r[key]; });
      var mean = a.reduce(function (s, x) { return s + x; }, 0) / a.length;
      var sd = Math.sqrt(a.reduce(function (s, x) { return s + (x - mean) * (x - mean); }, 0) / a.length);
      return { p10: quant(a, 0.1), p50: quant(a, 0.5), p90: quant(a, 0.9), mean: mean, sigma: sd };
    }
    return { applicable: true, n: rows.length, vth: stats('vth'), ss: stats('ss'), ion: stats('ion'), ioff: stats('ioff'), note: 'EOT ±5%, Lg ±5%, Na ±0.08 decade, T ±10 K, Φm ±0.05 eV; deterministic LCG seed.' };
  }

  function buildCurves(ctx, p) {
    var vg = [], idLog = [], idLin = [];
    var Ith = Math.min(p.ion * 0.25, p.ioff * Math.pow(10, ctx.targets.vth / (p.ss / 1000)));
    for (var i = 0; i <= 60; i++) {
      var v = i / 60 * ctx.targets.vdd;
      var sub = Math.min(p.ioff * Math.pow(10, v / (p.ss / 1000)), Ith);
      var above = Ith + (p.ion - Ith) * Math.pow(Math.max(0, (v - ctx.targets.vth)) / Math.max(0.02, ctx.targets.vdd - ctx.targets.vth), 1.1);
      var cur = v > ctx.targets.vth ? above : sub;
      vg.push(round(v, 3));
      idLog.push(round(log10(Math.max(cur, 1e-12)), 2));
      idLin.push(round(cur, 2));
    }
    var vd = [], idVd = [];
    var vdsat = Math.max(0.05, (ctx.targets.vdd - ctx.targets.vth) * 0.6);
    for (var j = 0; j <= 50; j++) {
      var vv = j / 50 * ctx.targets.vdd;
      var cur2 = p.ion * Math.tanh(vv / vdsat) * (1 + 0.02 * vv);
      vd.push(round(vv, 3));
      idVd.push(round(cur2, 1));
    }
    var cvVg = [], cv = [];
    for (var k = 0; k <= 50; k++) {
      var vg2 = -0.5 + k / 50 * (ctx.targets.vdd + 0.5);
      var c = p.Cdep + (p.Cox - p.Cdep) / (1 + Math.exp(-(vg2 - (ctx.targets.vth - 0.12)) / 0.12));
      cvVg.push(round(vg2, 3));
      cv.push(round(c * 1e6, 3)); // µF/cm²
    }
    return { vg: vg, idLog: idLog, idLin: idLin, vd: vd, idVd: idVd, cvVg: cvVg, cv: cv };
  }

  function buildProcess(ctx, p) {
    var t = ctx.targets;
    var dev = ctx.deviceId;
    var template = STEPS[dev] || STEPS.planar;
    var vars = {
      na: t.na.toExponential(1).replace('+', ''),
      sti: ctx.device.geometry.stiDepth || 250,
      gateStack: ctx.gate.label,
      eot: t.eot,
      lg: round(t.lg, 1),
      spacer: ctx.device.geometry.spacer || 18,
      anneal: ctx.anneal.anneal.label,
      xj: ctx.profile.xj,
      finW: ctx.device.geometry.finW || 6,
      finH: ctx.device.geometry.finH || 30,
      finPitch: ctx.device.geometry.finPitch || 40,
      sdEpi: ctx.device.geometry.sdEpi || 14,
      nsheets: ctx.device.geometry.nsheets || 3,
      sheetT: ctx.device.geometry.sheetT || 5,
      sheetGap: ctx.device.geometry.sheetGap || 10,
      sheetW: ctx.device.geometry.sheetW || 20,
      sheetPitch: ctx.device.geometry.sheetPitch || 40,
      ndrift: ctx.device.geometry.ndrift ? ctx.device.geometry.ndrift.toExponential(1) : '5.0e16',
      ldrift: round(t.ldrift || ctx.device.geometry.ldrift || 3, 2),
      bv: t.bv || ctx.device.geometry.bv || 60,
      ron: p.ron ? round(p.ron, 0) : (t.ron || ctx.device.geometry.ron || 500)
    };
    function fill(s) {
      return String(s || '').replace(/\{(\w+)\}/g, function (_, k) { return vars[k] !== undefined ? vars[k] : '{' + k + '}'; });
    }
    var steps = template.map(function (s, i) {
      return {
        id: 'P' + String(i + 1).padStart(2, '0'),
        phase: s.phase,
        phaseLabel: (DATA.PHASES.filter(function (x) { return x.id === s.phase; })[0] || {}).label || s.phase,
        name: s.name, module: s.module, equipment: s.equipment,
        params: fill(s.params), purpose: s.purpose, control: s.control,
        mask: !!s.mask, critical: !!s.critical,
        reqIds: []
      };
    });
    var masks = steps.filter(function (s) { return s.mask; }).length;
    var critical = steps.filter(function (s) { return s.critical; }).length;
    return {
      steps: steps,
      maskCount: masks,
      criticalCount: critical,
      stepCount: steps.length,
      thermal: ctx.anneal,
      phases: DATA.PHASES.map(function (ph) {
        return { id: ph.id, label: ph.label, count: steps.filter(function (s) { return s.phase === ph.id; }).length };
      }).filter(function (x) { return x.count; })
    };
  }

  function rect(id, name, material, x, y, w, h, opts) {
    opts = opts || {};
    var m = MATS[material] || MATS.si;
    return {
      id: id, name: name, material: material, label: opts.label || name,
      x: x, y: y, w: w, h: h, rx: opts.rx || 2,
      fill: opts.fill || m.color, text: opts.text || m.text,
      opacity: opts.opacity == null ? 1 : opts.opacity,
      sub: opts.sub || '', showLabel: opts.showLabel !== false
    };
  }

  function buildCrossSection(ctx, p) {
    var t = ctx.targets;
    var W = 1200, H = 620;
    var layers = [], dims = [], notes = [], legend = {};
    function add(layer) { layers.push(layer); legend[layer.material] = true; }
    var gateMat = ctx.gateId === 'HfO2' ? 'hfo2' : 'sio2';

    if (ctx.deviceId === 'planar') {
      add(rect('sub', 'p-Si 衬底', 'si', 100, 280, 1000, 240, { label: 'p-Si substrate', sub: 'Na ' + t.na.toExponential(1) }));
      add(rect('stiL', 'STI 左', 'sio2', 150, 280, 130, 64, { label: 'STI' }));
      add(rect('stiR', 'STI 右', 'sio2', 920, 280, 130, 64, { label: 'STI' }));
      add(rect('sdL', 'n+ 源', 'nplus', 300, 280, 210, 64, { label: 'n+ Source' }));
      add(rect('sdR', 'n+ 漏', 'nplus', 690, 280, 210, 64, { label: 'n+ Drain' }));
      add(rect('lddL', 'LDD 左', 'nplus', 510, 300, 60, 44, { opacity: 0.72, label: 'LDD', showLabel: false }));
      add(rect('lddR', 'LDD 右', 'nplus', 630, 300, 60, 44, { opacity: 0.72, label: 'LDD', showLabel: false }));
      add(rect('gox', '栅介质', gateMat, 540, 272, 120, 8, { label: ctx.gate.label + ' EOT ' + t.eot + ' nm', showLabel: false }));
      add(rect('gate', '栅电极', 'tin', 540, 228, 120, 44, { label: 'TiN / Poly' }));
      add(rect('spL', '侧墙左', 'sin', 516, 272, 22, 56, { label: 'Spacer', showLabel: false }));
      add(rect('spR', '侧墙右', 'sin', 662, 272, 22, 56, { label: 'Spacer', showLabel: false }));
      add(rect('ctL', '源接触', 'w', 360, 246, 28, 34, { label: 'W' }));
      add(rect('ctR', '漏接触', 'w', 812, 246, 28, 34, { label: 'W' }));
      dims.push({ x1: 540, y1: 208, x2: 660, y2: 208, label: 'Lg = ' + t.lg + ' nm' });
      dims.push({ x1: 300, y1: 360, x2: 690, y2: 360, label: 'S/D 结深 xj ≈ ' + ctx.profile.xj + ' nm' });
      dims.push({ x1: 150, y1: 280, x2: 150, y2: 344, label: 'STI ' + (ctx.device.geometry.stiDepth || 250) + ' nm' });
      notes.push({ x: 610, y: 396, text: 'Vth ' + t.vth + ' V → 所需 Φm ≈ ' + round(p.phiM, 2) + ' eV', anchor: 'middle' });
      notes.push({ x: 610, y: 418, text: 'Na ' + t.na.toExponential(1) + ' cm⁻³ · SS ' + round(p.ss, 0) + ' mV/dec', anchor: 'middle' });
    } else if (ctx.deviceId === 'finfet') {
      add(rect('sub', 'p-Si 衬底', 'si', 100, 360, 1000, 160, { label: 'p-Si substrate' }));
      add(rect('sti', 'STI', 'sio2', 100, 330, 1000, 40, { label: 'STI' }));
      add(rect('fin', 'Fin 沟道', 'si', 558, 210, 36, 180, { label: 'Fin', sub: 'Wfin ' + (ctx.device.geometry.finW || 6) + ' nm' }));
      add(rect('goxT', '栅氧顶', gateMat, 546, 202, 60, 10, { showLabel: false }));
      add(rect('goxL', '栅氧左', gateMat, 546, 210, 10, 60, { showLabel: false }));
      add(rect('goxR', '栅氧右', gateMat, 596, 210, 10, 60, { showLabel: false }));
      add(rect('gateT', '金属栅顶', 'tin', 526, 180, 100, 24, { label: 'Metal gate' }));
      add(rect('gateL', '金属栅左', 'tin', 548, 208, 8, 70, { showLabel: false }));
      add(rect('gateR', '金属栅右', 'tin', 596, 208, 8, 70, { showLabel: false }));
      add(rect('spL', '侧墙左', 'sin', 536, 202, 12, 110, { label: 'Spacer' }));
      add(rect('spR', '侧墙右', 'sin', 604, 202, 12, 110, { label: 'Spacer' }));
      add(rect('sdL', 'S/D 外延左', 'sige', 420, 300, 120, 60, { label: 'SiGe:B / Si:P epi' }));
      add(rect('sdR', 'S/D 外延右', 'sige', 620, 300, 120, 60, { label: 'SiGe:B / Si:P epi' }));
      add(rect('ctL', '源接触', 'w', 470, 266, 26, 34, { label: 'W' }));
      add(rect('ctR', '漏接触', 'w', 664, 266, 26, 34, { label: 'W' }));
      dims.push({ x1: 558, y1: 390, x2: 594, y2: 390, label: 'Wfin = ' + (ctx.device.geometry.finW || 6) + ' nm' });
      dims.push({ x1: 640, y1: 210, x2: 640, y2: 390, label: 'Hfin = ' + (ctx.device.geometry.finH || 30) + ' nm' });
      dims.push({ x1: 526, y1: 166, x2: 626, y2: 166, label: 'Lg = ' + t.lg + ' nm' });
      dims.push({ x1: 420, y1: 380, x2: 540, y2: 380, label: 'S/D epi ' + (ctx.device.geometry.sdEpi || 14) + ' nm' });
      notes.push({ x: 610, y: 450, text: '三面栅控 · Weff = (2Hfin + Wfin) / pitch', anchor: 'middle' });
      notes.push({ x: 610, y: 472, text: 'EOT ' + t.eot + ' nm · SS ' + round(p.ss, 0) + ' mV/dec · DIBL ' + round(p.dibl, 0) + ' mV/V', anchor: 'middle' });
    } else if (ctx.deviceId === 'gaa') {
      var n = ctx.device.geometry.nsheets || 3;
      add(rect('sub', 'p-Si 衬底', 'si', 100, 380, 1000, 140, { label: 'p-Si substrate' }));
      add(rect('sti', 'STI', 'sio2', 100, 350, 1000, 30, { label: 'STI' }));
      add(rect('gateWrap', 'GAA 金属栅', 'tin', 450, 230, 300, 160, { opacity: 0.32, label: 'Gate-all-around metal', showLabel: false }));
      for (var i = 0; i < n; i++) {
        var y = 250 + i * 60;
        add(rect('sheet' + i, '纳米片 ' + (i + 1), 'si', 480, y, 240, 18, { label: i === 0 ? 'Si nanosheet' : '', showLabel: i === 0 }));
        add(rect('spacer' + i, 'inner spacer ' + (i + 1), 'sin', 470, y + 20, 20, 16, { showLabel: false }));
      }
      add(rect('gateTop', '栅顶', 'tin', 450, 214, 300, 14, { showLabel: false }));
      add(rect('gateBot', '栅底', 'tin', 450, 392, 300, 14, { showLabel: false }));
      add(rect('sdL', 'S/D 左', 'sige', 350, 250, 110, 140, { label: 'S/D epi' }));
      add(rect('sdR', 'S/D 右', 'sige', 730, 250, 110, 140, { label: 'S/D epi' }));
      add(rect('ctL', '源接触', 'w', 390, 226, 26, 34, { label: 'W' }));
      add(rect('ctR', '漏接触', 'w', 774, 226, 26, 34, { label: 'W' }));
      dims.push({ x1: 480, y1: 430, x2: 720, y2: 430, label: 'Wsheet = ' + (ctx.device.geometry.sheetW || 20) + ' nm' });
      dims.push({ x1: 744, y1: 250, x2: 744, y2: 268, label: 'Tsheet = ' + (ctx.device.geometry.sheetT || 5) + ' nm' });
      dims.push({ x1: 450, y1: 198, x2: 750, y2: 198, label: 'Lg = ' + t.lg + ' nm · ' + n + ' sheets' });
      notes.push({ x: 610, y: 468, text: '四面栅控 · channel release + inner spacer', anchor: 'middle' });
      notes.push({ x: 610, y: 490, text: 'EOT ' + t.eot + ' nm · SS ' + round(p.ss, 0) + ' mV/dec · DIBL ' + round(p.dibl, 0) + ' mV/V', anchor: 'middle' });
    } else {
      add(rect('sub', 'p-Si 衬底', 'si', 100, 300, 1000, 220, { label: 'p-Si substrate', showLabel: false }));
      add(rect('buried', 'N+ 埋层', 'nplus', 100, 460, 1000, 35, { label: 'N+ buried layer' }));
      add(rect('pepi', 'P 外延', 'pwell', 100, 340, 1000, 120, { label: 'P-epi', opacity: 0.55, showLabel: false }));
      add(rect('ndrift', 'N-drift', 'nwell', 560, 300, 300, 70, { label: 'N-drift', sub: 'Nd ' + (ctx.device.geometry.ndrift || 5e16).toExponential(1) }));
      add(rect('pbody', 'P-body', 'pwell', 470, 300, 110, 70, { label: 'P-body' }));
      add(rect('src', 'N+ 源', 'nplus', 360, 300, 100, 60, { label: 'N+ Source' }));
      add(rect('drn', 'N+ 漏', 'nplus', 840, 300, 100, 60, { label: 'N+ Drain' }));
      add(rect('gox', '厚栅氧', 'sio2', 450, 286, 160, 14, { label: 'SiO₂ ' + t.eot + ' nm', showLabel: false }));
      add(rect('gate', '栅电极', 'tin', 450, 236, 160, 50, { label: 'Poly / Metal gate', sub: 'Lg ' + t.lg + ' nm' }));
      add(rect('fox', '场氧', 'sio2', 610, 286, 230, 14, { label: 'Field oxide' }));
      add(rect('stiL', 'STI 左', 'sio2', 250, 280, 80, 50, { label: 'STI' }));
      add(rect('ctL', '源接触', 'w', 390, 260, 26, 34, { label: 'W' }));
      add(rect('ctR', '漏接触', 'w', 870, 260, 26, 34, { label: 'W' }));
      dims.push({ x1: 560, y1: 410, x2: 860, y2: 410, label: 'Ldrift = ' + round(t.ldrift || 3, 1) + ' µm' });
      dims.push({ x1: 450, y1: 220, x2: 610, y2: 220, label: 'Lg = ' + t.lg + ' nm' });
      dims.push({ x1: 100, y1: 480, x2: 1100, y2: 480, label: 'BV target ' + (t.bv || 60) + ' V · Ron ' + (p.ron ? round(p.ron, 0) : '—') + ' mΩ·mm²' });
      notes.push({ x: 150, y: 372, text: 'P-epi', anchor: 'start' });
      notes.push({ x: 610, y: 432, text: 'p-Si substrate', anchor: 'middle' });
      notes.push({ x: 610, y: 520, text: 'RESURF：漂移区长度/掺杂同时决定 BV 与 Ron', anchor: 'middle' });
    }

    return {
      width: W, height: H,
      title: ctx.device.short + ' / ' + ctx.node,
      subtitle: 'Concept cross-section · not to scale · vertical exaggeration',
      layers: layers,
      dimensions: dims,
      notes: notes,
      legend: Object.keys(legend).map(function (k) { return { material: k, label: MATS[k].label, color: MATS[k].color }; })
    };
  }

  function traceRequirements(ctx, p) {
    var t = ctx.targets;
    ctx.reqs.forEach(function (r) {
      var mapped = [];
      if (r.features.some(function (f) { return f.indexOf('device_') === 0; })) mapped.push('器件架构：' + ctx.device.label);
      if (r.features.indexOf('gate_hfo2') !== -1 || r.features.indexOf('gate_sion') !== -1 || r.features.indexOf('gate_sio2') !== -1) mapped.push('栅介质：' + ctx.gate.label);
      if (r.features.indexOf('target_vth') !== -1) mapped.push('Vth 模型 / 功函数');
      if (r.features.indexOf('target_ion') !== -1) mapped.push('Ion / 驱动模型');
      if (r.features.indexOf('target_ioff') !== -1) mapped.push('Ioff / 亚阈值模型');
      if (r.features.indexOf('target_eot') !== -1) mapped.push('EOT / Cox');
      if (r.features.indexOf('target_bv') !== -1) mapped.push('击穿电压 / 漂移区');
      if (r.features.indexOf('target_ron') !== -1) mapped.push('Ron / 漂移区电阻');
      if (r.features.indexOf('process_sti') !== -1) mapped.push('STI 隔离工艺');
      if (r.features.indexOf('process_anneal') !== -1) mapped.push('激活退火 / 热预算');
      if (r.features.indexOf('process_epi') !== -1) mapped.push('外延 / 应变工程');
      if (r.features.indexOf('process_release') !== -1) mapped.push('Channel release / inner spacer');
      if (r.features.indexOf('beol') !== -1) mapped.push('接触 / BEOL');
      if (r.features.indexOf('reliability') !== -1) mapped.push('可靠性测试');
      r.blockIds = mapped;
      if (mapped.length) { r.coverage = 'covered'; r.coveredBy = mapped.join(' / '); }
      else if (r.norm && /vdd|vth|ion|ioff|eot|lg|bv|ron|nm|温度|v\b/.test(r.norm)) {
        r.coverage = 'constraint';
        r.coveredBy = '全局器件目标（由模型承接）';
      } else {
        r.coverage = 'unmapped';
        r.coveredBy = '未匹配到工艺/器件决策';
      }
    });
  }

  function coverage(reqs) {
    var covered = 0, functional = 0, constraints = 0;
    reqs.forEach(function (r) {
      if (r.kind === 'function') { functional++; if (r.coverage === 'covered') covered++; }
      else if (r.kind === 'constraint') { constraints++; if (r.coverage === 'constraint') covered++; }
    });
    return { total: reqs.length, functional: functional, constraints: constraints, covered: covered, unmapped: reqs.length - covered, ratio: reqs.length ? covered / reqs.length : 0 };
  }

  function buildChecks(ctx, p, cov) {
    var t = ctx.targets, out = [];
    var devOk = ctx.device.nodes.indexOf(ctx.node) !== -1;
    out.push({ id: 'coverage', label: '需求覆盖', status: cov.ratio >= 0.999 ? 'pass' : cov.ratio >= 0.7 ? 'warn' : 'fail', detail: cov.covered + '/' + cov.total + ' 条需求已映射', severity: 'high' });
    out.push({ id: 'device_node', label: '器件/节点匹配', status: devOk ? 'pass' : 'warn', detail: devOk ? ctx.device.label + ' 与 ' + ctx.node + ' 匹配。' : '节点不在该器件的典型范围，已就近归一。', severity: 'medium' });
    var eotPass = ctx.deviceId === 'ldmos' ? (t.eot >= 5 && t.eot <= 100) : (t.eot >= 0.5 && t.eot <= 5);
    var eotWarn = ctx.deviceId === 'ldmos' ? (t.eot >= 3 && t.eot <= 150) : (t.eot <= 8);
    out.push({ id: 'gate_eot', label: '栅介质 EOT', status: eotPass ? 'pass' : eotWarn ? 'warn' : 'fail', detail: 'EOT ' + t.eot + ' nm；物理厚度 ≈ ' + round(p.physicalGate, 2) + ' nm（' + ctx.gate.label + '）。', severity: 'high' });
    var vr = t.vth / t.vdd;
    var vrPass = ctx.deviceId === 'ldmos' ? (vr >= 0.08 && vr <= 0.65) : (vr >= 0.15 && vr <= 0.6);
    var vrWarn = ctx.deviceId === 'ldmos' ? (vr >= 0.05 && vr <= 0.8) : (vr >= 0.1 && vr <= 0.7);
    out.push({ id: 'vth_window', label: 'Vth / Vdd 窗口', status: vrPass ? 'pass' : vrWarn ? 'warn' : 'fail', detail: 'Vth/Vdd = ' + round(vr, 2) + '；目标 ' + t.vth + ' V / ' + t.vdd + ' V。', severity: 'high' });
    var ssPass = ctx.deviceId === 'ldmos' ? 120 : 80;
    var ssWarn = ctx.deviceId === 'ldmos' ? 150 : 100;
    out.push({ id: 'ss', label: '亚阈值摆幅', status: p.ss <= ssPass ? 'pass' : p.ss <= ssWarn ? 'warn' : 'fail', detail: 'SS ≈ ' + round(p.ss, 0) + ' mV/dec（300K 极限 60）；几何因子 ' + round(p.geom, 2) + '。', severity: 'high' });
    out.push({ id: 'dibl', label: '短沟道控制', status: p.dibl <= 35 ? 'pass' : p.dibl <= 60 ? 'warn' : 'fail', detail: 'DIBL ≈ ' + round(p.dibl, 0) + ' mV/V；自然长度 λ ≈ ' + round(p.lambda, 1) + ' nm。', severity: 'high' });
    var seriesRatio = p.seriesDrop / Math.max(0.02, t.vdd - t.vth);
    out.push({ id: 'series', label: '源漏串联电阻', status: seriesRatio <= 0.2 ? 'pass' : seriesRatio <= 0.35 ? 'warn' : 'fail', detail: 'Rseries ≈ ' + p.Rseries + ' Ω·µm；Ion 降幅 ' + Math.round(seriesRatio * 100) + '%。', severity: 'medium' });
    out.push({ id: 'quantum', label: '量子限制校正', status: p.quantumShift <= 0.06 ? 'pass' : p.quantumShift <= 0.1 ? 'warn' : 'fail', detail: 'ΔVth,quantum ≈ ' + round(p.quantumShift * 1000, 1) + ' mV（E1 ≈ ' + round(p.E1 * 1000, 1) + ' meV）。', severity: 'medium' });
    var capped = ctx.profile.implants.some(function (im) { return im.activePeak >= 4.9e20; });
    out.push({ id: 'implant', label: '注入峰值 / 固溶度', status: capped || ctx.profile.doseRatio < 0.7 ? 'warn' : 'pass', detail: (capped ? '电学 active 峰值被 5e20 cm⁻³ 上限截断；' : '') + '化学剂量回收 ' + Math.round(ctx.profile.doseRatio * 100) + '%；激活/固溶度仍需校准。', severity: 'medium' });
    out.push({ id: 'phi_m', label: '功函数可行性', status: p.phiM >= 4.0 && p.phiM <= 5.2 ? 'pass' : p.phiM >= 3.8 && p.phiM <= 5.4 ? 'warn' : 'fail', detail: '目标 Vth 反推 Φm ≈ ' + round(p.phiM, 2) + ' eV；需核对金属/多晶硅功函数。', severity: 'high' });
    if (p.predictive && p.predictive.applicable) {
      var pd = p.predictive;
      var pst = pd.source === 'metal' ? (Math.abs(pd.delta) <= 0.1 ? 'pass' : Math.abs(pd.delta) <= 0.2 ? 'warn' : 'fail') : 'pass';
      out.push({
        id: 'predictive_vth', label: '1D Poisson 预测 Vth',
        status: pst,
        detail: pd.source === 'metal'
          ? '物理 Φm ' + pd.phiM + ' eV → Vth ≈ ' + pd.vth + ' V，目标 ' + pd.target + ' V（Δ ' + (pd.delta > 0 ? '+' : '') + pd.delta + ' V）；' + (pd.converged ? '收敛' : '未完全收敛')
          : '未选择物理栅金属，Φm 由目标 Vth 反推；预测值仅用于自洽检查。',
        severity: 'high'
      });
    }
    var thermalRef = ctx.deviceId === 'ldmos' ? Math.max(400, (t.ldrift || 3) * 1000) : Math.max(3, t.lg);
    var thermalRatio = ctx.anneal.nm / thermalRef;
    out.push({ id: 'thermal', label: '热预算 / 扩散', status: thermalRatio <= 0.35 ? 'pass' : thermalRatio <= 0.7 ? 'warn' : 'fail', detail: '退火扩散长度 ≈ ' + round(ctx.anneal.nm, 1) + ' nm，占' + (ctx.deviceId === 'ldmos' ? '漂移区' : ' Lg ') + '的 ' + Math.round(thermalRatio * 100) + '%。', severity: 'high' });
    var junctionRef = ctx.deviceId === 'ldmos' ? Math.max(400, (t.ldrift || 3) * 1000) : Math.max(3, t.lg);
    var xjRatio = ctx.profile.xj / junctionRef;
    var xjPass = ctx.deviceId === 'finfet' || ctx.deviceId === 'gaa' ? 2.4 : 1.2;
    var xjWarn = ctx.deviceId === 'finfet' || ctx.deviceId === 'gaa' ? 3.4 : 2.0;
    out.push({ id: 'junction', label: '结深 / 特征长度', status: xjRatio <= xjPass ? 'pass' : xjRatio <= xjWarn ? 'warn' : 'fail', detail: 'xj ≈ ' + ctx.profile.xj + ' nm，参考长度 ' + (ctx.deviceId === 'ldmos' ? '漂移区' : 'Lg') + ' ' + (ctx.deviceId === 'ldmos' ? (t.ldrift || 3) * 1000 : t.lg) + ' nm；FinFET/GAA 的 raised S/D 允许更深的纵向结。', severity: 'medium' });
    if (t.ion) {
      var ionErr = Math.abs(p.ionRaw - t.ion) / t.ion;
      out.push({ id: 'ion_target', label: 'Ion 目标一致性', status: ionErr <= 0.25 ? 'pass' : ionErr <= 0.5 ? 'warn' : 'fail', detail: '解析模型 ' + round(p.ionRaw, 0) + ' µA/µm vs 目标 ' + t.ion + ' µA/µm（偏差 ' + Math.round(ionErr * 100) + '%）。', severity: 'high' });
    }
    if (t.ioff) {
      var ioffErr = Math.abs(p.ioffRaw - t.ioff) / t.ioff;
      out.push({ id: 'ioff_target', label: 'Ioff 目标一致性', status: ioffErr <= 0.5 ? 'pass' : ioffErr <= 2 ? 'warn' : 'fail', detail: '解析模型 ' + round(p.ioffRaw, 2) + ' nA/µm vs 目标 ' + t.ioff + ' nA/µm。', severity: 'high' });
    }
    if (ctx.deviceId === 'ldmos') {
      var bv = t.bv || 60, ron = p.ron || 500;
      var bvErr = p.bvModel ? Math.abs(p.bvModel - bv) / bv : 0;
      var ronErr = p.ronTarget ? Math.abs(ron - p.ronTarget) / p.ronTarget : 0;
      out.push({
        id: 'power', label: 'BV / Ron 折衷',
        status: bvErr <= 0.25 && ronErr <= 0.5 ? 'pass' : 'warn',
        detail: 'BV target ' + bv + ' V / 模型 ' + round(p.bvModel || 0, 1) + ' V；Ron 模型 ' + round(ron, 0) + ' / target ' + (p.ronTarget ? round(p.ronTarget, 0) : '—') + ' mΩ·mm²。',
        severity: 'high'
      });
    }
    out.push({ id: 'calibration', label: '校准证据', status: 'warn', detail: '未接入实测/TCAD 校准数据；所有曲线为解析级。', severity: 'high' });
    out.push({ id: 'process', label: '工艺完整性', status: ctx.process.stepCount >= 9 && ctx.process.maskCount >= 4 ? 'pass' : 'warn', detail: ctx.process.stepCount + ' 步；' + ctx.process.maskCount + ' 次光刻；' + ctx.process.criticalCount + ' 个关键步骤。', severity: 'medium' });
    return out;
  }

  function confidence(ctx, p, cov, checks) {
    var passes = checks.filter(function (x) { return x.status === 'pass'; }).length;
    var warns = checks.filter(function (x) { return x.status === 'warn'; }).length;
    var fails = checks.filter(function (x) { return x.status === 'fail'; }).length;
    var complete = clamp((ctx.targets.ion ? 0.15 : 0) + (ctx.targets.ioff ? 0.15 : 0) + (ctx.targets.vth ? 0.15 : 0) + (ctx.targets.eot ? 0.15 : 0) + (ctx.targets.lg ? 0.1 : 0) + 0.3, 0, 1);
    var fidelity = ctx.deviceId === 'gaa' ? 42 : ctx.deviceId === 'finfet' ? 48 : ctx.deviceId === 'ldmos' ? 52 : 58;
    var consistency = clamp(100 * (passes / Math.max(1, passes + warns + fails)) - fails * 8, 25, 100);
    var calibration = 28;
    var traceability = Math.round(cov.ratio * 100);
    var raw = 0.30 * fidelity + 0.25 * (complete * 100) + 0.20 * consistency + 0.15 * calibration + 0.10 * traceability;
    var risk = ctx.deviceId === 'gaa' ? 6 : ctx.deviceId === 'finfet' ? 4 : ctx.deviceId === 'ldmos' ? 3 : 2;
    var score = clamp(Math.round(raw - risk - fails * 4), 0, 78);
    var grade = score >= 75 ? 'B+' : score >= 65 ? 'B' : score >= 50 ? 'C' : 'D';
    var label = score >= 75 ? '可用于方案讨论' : score >= 65 ? '概念级参考' : score >= 50 ? '需大量校准' : '不建议直接使用';
    var dims = [
      { id: 'fidelity', label: '模型保真度', score: fidelity, weight: 30, note: '解析式，不是 PDE/漂移-扩散求解' },
      { id: 'input', label: '输入完整度', score: Math.round(complete * 100), weight: 25, note: 'Vth/Ion/Ioff/EOT/Lg 等目标' },
      { id: 'consistency', label: '内部一致性', score: Math.round(consistency), weight: 20, note: passes + ' pass / ' + warns + ' warn / ' + fails + ' fail' },
      { id: 'calibration', label: '校准证据', score: calibration, weight: 15, note: '无实测/TCAD 校准' },
      { id: 'trace', label: '可追溯性', score: traceability, weight: 10, note: '需求 → 器件/工艺决策' }
    ];
    var cav = [
      '解析模型不求解 Poisson/漂移-扩散方程；不能替代 Sentaurus/DEVSIM。',
      '掺杂剖面按目标结深反推，不是 implant 模拟器的输出。',
      '曲线为示意级，未经过 PDK/硅数据校准。'
    ];
    if (!ctx.targets.ion) cav.push('未给出 Ion 目标，曲线使用解析驱动电流。');
    if (!ctx.targets.ioff) cav.push('未给出 Ioff 目标，漏电由 Vth/SS 外推。');
    if (ctx.deviceId === 'gaa') cav.push('GAA 的 quantum confinement/自热效应未建模。');
    return {
      score: score, grade: grade, label: label,
      statement: '评分衡量“概念级工艺/器件模型”的输入、内部一致性与可追溯性，不代表预测精度或流片成功率。',
      dimensions: dims, passes: passes, warns: warns, fails: fails, riskPenalty: risk, caveats: cav.slice(0, 5)
    };
  }

  function buildDecisions(ctx, p) {
    var t = ctx.targets;
    return [
      { id: 'device', title: '器件架构', choice: ctx.device.label + ' @ ' + ctx.node, why: ctx.device.rationale, alternatives: ctx.deviceId === 'planar' ? 'FinFET/GAA（更好的栅控，更高的工艺复杂度）' : ctx.deviceId === 'ldmos' ? 'VDMOS/IGBT/SiC（更高耐压/电流）' : '平面器件（成本低、短沟道控制差）', reqIds: [] },
      { id: 'gate', title: '栅极堆叠', choice: ctx.gate.label + ' · EOT ' + t.eot + ' nm · Φm ' + round(p.phiM, 2) + ' eV' + (ctx.gateMetal && ctx.gateMetal.source === 'metal' ? '（物理 ' + ctx.gateMetal.label + '）' : '（目标反推）'), why: 'EOT 决定 Cox 与栅控；功函数与沟道掺杂共同把 Vth 调到目标。HfO₂ 用界面层 + 高 k 层换取更小 EOT。', alternatives: 'SiO₂/SiON（工艺简单、EOT 大）', reqIds: [] },
      { id: 'predictive', title: '1D Vth 预测', choice: p.predictive && p.predictive.applicable ? 'Φm ' + p.predictive.phiM + ' eV → Vth ≈ ' + p.predictive.vth + ' V' : '不适用（需要 2D/3D）', why: p.predictive && p.predictive.applicable ? '用 1D MOS Poisson 在 ψs=2φF 处求 Vth；物理 Φm 与目标 Vth 的差异会直接暴露。' : 'FinFET/GAA 的 1D 平面近似不成立；保留解析 Vth 并等待 2D/3D TCAD。', alternatives: '目标 Vth 反推（自洽但不可预测）', reqIds: [] },
      { id: 'channel', title: '沟道/阱', choice: 'Na ' + t.na.toExponential(1) + ' cm⁻³ · ' + (ctx.deviceId === 'finfet' ? 'Fin' : ctx.deviceId === 'gaa' ? 'nanosheet' : 'planar channel'), why: '体掺杂设定耗尽层与 Vth；立体沟道用几何换取更好的静电控制。', alternatives: '轻掺杂/无结（更低漏电、工艺窗口更窄）', reqIds: [] },
      { id: 'junction', title: '源漏与激活', choice: 'xj ≈ ' + ctx.profile.xj + ' nm · ' + ctx.anneal.anneal.label, why: '源漏结深与激活退火决定串联电阻、漏电和短沟道效应；热预算同时扩散掺杂。', alternatives: '激光/闪光退火（更浅结、设备成本高）', reqIds: [] },
      { id: 'process', title: '工艺集成', choice: ctx.process.stepCount + ' 步 / ' + ctx.process.maskCount + ' 次光刻', why: '前道（fin/阱/栅）决定器件；后道（接触/互连）决定 Ron/RC；任一界面缺陷都会污染 Vth/Ioff。', alternatives: '更少掩膜/更成熟节点（性能/面积妥协）', reqIds: [] }
    ];
  }

  function assumptions(ctx, p) {
    return [
      '器件物理采用解析模型：体效应、亚阈值指数、自然长度 DIBL、速度饱和与源漏串联电阻；不是漂移-扩散 PDE。',
      '掺杂剖面由 1D 高斯注入 + Arrhenius 扩散展宽得到，未包含横向扩散、团簇/固溶度、剂量损失与瞬态增强扩散。',
      'FinFET/GAA 增加了一阶量子限制；Planar/LDMOS 可用物理栅金属 Φm 做 1D Poisson Vth 预测；auto 模式仍由目标 Vth 反推。未做费米钉扎、界面态与自热校正。',
      '工艺步骤是概念流程，不代表特定代工厂的 recipe、设备或设计规则。',
      '未包含可靠性（HCI/TDDB/EM）、变异（CD/掺杂/厚度）、自热、封装应力与 GIDL/BTBT。'
    ];
  }

  function questions(ctx) {
    var q = [
      '目标代工厂/节点与可用 PDK 是什么？',
      'Vth/Ion/Ioff 的测试条件（Vds、温度、W/L 归一化）是什么？',
      '栅极功函数/金属方案与 EOT 预算是多少？',
      '热预算上限与结深目标是什么？',
      '是否需要与 Sentaurus/DEVSIM 的 calibration split 对齐？',
      '可靠性目标（HCI、TDDB、EM、BV）与寿命判据是什么？'
    ];
    if (ctx.deviceId === 'gaa') q.push('纳米片释放/回填的工艺窗口与片数预算是多少？');
    if (ctx.deviceId === 'ldmos') q.push('BV/Ron 的测试条件与安全工作区（SOA）是什么？');
    return q.slice(0, 6);
  }

  function refsFor(ctx) {
    var ids = (ctx.device.refs || []).slice();
    ['devsim', 'skywater', 'pytaurus'].forEach(function (x) { if (ids.indexOf(x) === -1) ids.push(x); });
    return uniq(ids).map(function (id) { return REFS.filter(function (r) { return r.id === id; })[0]; }).filter(Boolean);
  }

  function toCrossSectionSvgModel(ctx, cross) {
    return cross;
  }

  function generate(input, options) {
    options = options || {};
    var ctx = buildContext(input, options);
    var profile = buildProcessProfile(ctx);
    ctx.profile = profile;
    var p = physics(ctx);
    var sens = sensitivity(ctx, p);
    var unc = uncertainty(ctx, p);
    var curves = buildCurves(ctx, p);
    var process = buildProcess(ctx, p);
    ctx.process = process;
    traceRequirements(ctx, p);
    var cov = coverage(ctx.reqs);
    var checks = buildChecks(ctx, p, cov);
    var conf = confidence(ctx, p, cov, checks);
    var decisions = buildDecisions(ctx, p);
    var cross = buildCrossSection(ctx, p);

    var title = (ctx.targets.lg ? round(ctx.targets.lg, 0) + 'nm ' : '') + ctx.device.label + ' · ' + ctx.app.label;
    var summary = {
      title: title,
      oneLiner: '面向' + ctx.app.label + '的 ' + ctx.node + ' ' + ctx.device.label + '：Lg ' + round(ctx.targets.lg, 1) + ' nm、EOT ' + ctx.targets.eot + ' nm、Vth ' + ctx.targets.vth + ' V；用 ' + process.stepCount + ' 步概念工艺形成 ' + ctx.gate.label + ' 栅堆叠与 ' + (ctx.deviceId === 'finfet' ? 'Fin' : ctx.deviceId === 'gaa' ? 'nanosheet' : 'planar') + ' 沟道。',
      positioning: '概念级器件/工艺草案；TCAD-lite 解析模型，不是 Sentaurus/DEVSIM 校准结果。',
      keyDecisions: ['器件：' + ctx.device.label, '栅堆叠：' + ctx.gate.label + ' / EOT ' + ctx.targets.eot + ' nm', '工艺：' + process.stepCount + ' 步 / ' + process.maskCount + ' masks'],
      coverageText: cov.covered + '/' + cov.total + ' 条需求可追溯'
    };

    var result = {
      meta: {
        title: title, device: ctx.deviceId, deviceLabel: ctx.device.label, node: ctx.node,
        app: ctx.app.id, appLabel: ctx.app.label, gate: ctx.gateId, gateLabel: ctx.gate.label,
        metal: ctx.gateMetal ? ctx.gateMetal.id : 'auto', metalLabel: ctx.gateMetal ? ctx.gateMetal.label : '—',
        version: MODEL_VERSION, appVersion: DATA.VERSION, generatedAt: new Date().toISOString(), checkedAt: DATA.CHECKED_AT,
        input: ctx.text, empty: !ctx.text,
        targets: ctx.targets, stats: { steps: process.stepCount, masks: process.maskCount, critical: process.criticalCount, requirements: ctx.reqs.length, covered: cov.covered }
      },
      summary: summary, requirements: ctx.reqs, targets: ctx.targets,
      metrics: {
        vth: ctx.targets.vth, vthModel: ctx.targets.vth, ion: p.ion, ionRaw: p.ionRaw, ion0: p.ion0,
        ioff: p.ioff, ioffRaw: p.ioffRaw, eot: ctx.targets.eot, physicalGate: p.physicalGate,
        ss: p.ss, dibl: p.dibl, phiM: p.phiM, cox: p.Cox, cdep: p.Cdep, ratio: p.ratio,
        gm: p.gm, ron: p.ron, ronTarget: p.ronTarget, bv: p.bv, bvModel: p.bvModel,
        vdd: ctx.targets.vdd, temp: ctx.targets.temp, xj: profile.xj,
        quantumShift: p.quantumShift, E1: p.E1, Rseries: p.Rseries, seriesDrop: p.seriesDrop,
        gidlRisk: p.gidlRisk, mu0: p.mu0,
        vthPred: p.predictive && p.predictive.applicable ? p.predictive.vth : null,
        vthDelta: p.predictive && p.predictive.applicable ? p.predictive.delta : null,
        predictive: p.predictive,
        metal: ctx.gateMetal ? ctx.gateMetal.label : '—',
        phiMPhysical: ctx.phiMPhysical,
        ngate: ctx.gateId, anneal: ctx.anneal.anneal.label
      },
      crossSection: cross,
      process: process,
      profiles: profile,
      curves: curves,
      sensitivity: sens,
      uncertainty: unc,
      model: {
        version: MODEL_VERSION,
        calibration: 'none',
        parameters: {
          implantRange: 'Rp = 2.80/1.20/0.85 nm per keV (B/P/As)',
          diffusion: 'D = D0·exp(−Ea/kT); σ² = ΔRp² + 2Dt',
          quantum: 'E1 ≈ 1.98/tbody² eV; ΔVth = 0.5·E1 (FinFET/GAA)',
          predictive: '1D MOS Poisson at ψs=2φF; Vth from physical Φm, planar/LDMOS only',
          uncertainty: '160-sample deterministic Monte Carlo; EOT ±5%, Lg ±5%, Na ±0.08 dec, T ±10 K, Φm ±0.05 eV',
          series: 'Rseries = 60/80/120 Ω·µm (GAA/FinFET/Planar)',
          ion: 'Ion0 = 0.26·lgFactor·Weff·vsat·Cox·(Vdd−Vth); series correction',
          ioff: 'Ioff = I0·10^(−(Vth−0.3)/SS)·10^(DIBL·Vdd/SS)'
        },
        validity: ['Lg 5–1000 nm', 'EOT 0.5–100 nm', 'Vth 0.05–5 V', 'T 77–500 K', 'single-gate 1D approximation'],
        note: 'Analytic/compact model. Not PDE, not calibrated to a PDK or silicon.'
      },
      checks: checks,
      confidence: conf,
      decisions: decisions,
      references: refsFor(ctx),
      assumptions: assumptions(ctx, p),
      openQuestions: questions(ctx),
      coverage: cov,
      equations: [
        { label: 'Cox', formula: 'Cox = εox / EOT', note: '栅电容面密度' },
        { label: 'Vth', formula: 'Vth = Vfb + 2φF + γ√(2φF) + ΔVth,quantum', note: '体效应/功函数 + 有限势阱量子限制' },
        { label: 'SS', formula: 'SS = 60(1 + Cd/Cox)·geom·(T/300)', note: '亚阈值摆幅，60 mV/dec 为室温极限' },
        { label: 'DIBL', formula: 'DIBL ∝ exp(−Lg/2λ)', note: '自然长度 λ 由 EOT 与体厚决定' },
        { label: 'Ion', formula: 'Ion0 = 0.26·lgFactor·Weff·vsat·Cox·(Vdd−Vth); Ion = Ion0/(1+Ion0·Rseries/Vov)', note: '速度饱和 + 源漏串联电阻；lgFactor=(10/(Lg+3))^0.15' },
        { label: 'Ioff', formula: 'Ioff ≈ I0·10^(−(Vth−0.3)/SS)·10^(DIBL·Vdd/SS)', note: '由 Vth/SS/DIBL 外推；未含 GIDL' },
        { label: 'Profile', formula: 'N(x) = Np·exp(−(x−Rp)²/2σ²); σ² = ΔRp² + 2Dt', note: '1D 注入 + Arrhenius 扩散展宽' }
      ]
    };
    return result;
  }

  function mdTable(head, rows) {
    return '| ' + head.join(' | ') + ' |\n| ' + head.map(function () { return '---'; }).join(' | ') + ' |\n' +
      rows.map(function (r) { return '| ' + r.map(function (x) { return String(x == null ? '' : x).replace(/\|/g, '\\|').replace(/\n/g, ' '); }).join(' | ') + ' |'; }).join('\n');
  }

  function toMarkdown(r) {
    var L = [];
    L.push('# ' + r.meta.title, '');
    L.push('> ProcessScope v' + r.meta.version + ' · ' + r.meta.generatedAt + '  ');
    L.push('> ' + r.meta.deviceLabel + ' · ' + r.meta.node + ' · ' + r.meta.appLabel + ' · 可信度 ' + r.confidence.score + '/100', '');
    L.push('## 1. 结论摘要', '', r.summary.oneLiner, '');
    L.push('- 定位：' + r.summary.positioning);
    L.push('- 指标：Vth ' + r.metrics.vth + ' V · Ion ' + round(r.metrics.ion, 0) + ' µA/µm · Ioff ' + round(r.metrics.ioff, 2) + ' nA/µm · EOT ' + r.metrics.eot + ' nm');
    L.push('- 工艺：' + r.process.stepCount + ' 步 · ' + r.process.maskCount + ' masks · ' + r.process.criticalCount + ' 关键步骤', '');
    L.push('## 2. 器件剖面', '', '剖面由 ' + r.crossSection.layers.length + ' 个层/区域组成；详见 HTML/SVG 导出。', '');
    L.push(mdTable(['层/区域', '材料', '说明'], r.crossSection.layers.map(function (l) { return [l.name, l.material, l.sub || l.label]; })), '');
    L.push('## 3. 工艺流程', '');
    L.push(mdTable(['ID', '阶段', '步骤', '设备', '关键参数', '目的'], r.process.steps.map(function (s) { return [s.id, s.phaseLabel, s.name, s.equipment, s.params, s.purpose]; })), '');
    L.push('## 4. 电学指标', '');
    L.push(mdTable(['指标', '数值', '说明'], [
      ['Vth', r.metrics.vth + ' V', '目标值'],
      ['Ion', round(r.metrics.ion, 0) + ' µA/µm', '解析/目标'],
      ['Ioff', round(r.metrics.ioff, 2) + ' nA/µm', '解析/目标'],
      ['SS', round(r.metrics.ss, 0) + ' mV/dec', '亚阈值摆幅'],
      ['DIBL', round(r.metrics.dibl, 0) + ' mV/V', '短沟道控制'],
      ['Φm', round(r.metrics.phiM, 2) + ' eV', '由目标 Vth 反推'],
      ['EOT', r.metrics.eot + ' nm', '等效氧化层厚度'],
      ['Ron', r.metrics.ron ? round(r.metrics.ron, 0) + ' mΩ·mm²' : '—', 'LDMOS 估算'],
      ['BV', r.metrics.bv ? r.metrics.bv + ' V' : '—', 'LDMOS 目标/估算']
    ]), '');
    L.push('## 5. 可信性评估', '', '**' + r.confidence.score + '/100 · ' + r.confidence.grade + ' · ' + r.confidence.label + '**', '', r.confidence.statement, '');
    L.push(mdTable(['维度', '分数', '权重', '说明'], r.confidence.dimensions.map(function (d) { return [d.label, d.score, d.weight + '%', d.note]; })), '');
    L.push('### 检查项', '');
    r.checks.forEach(function (c) { L.push('- **' + c.status.toUpperCase() + '** ' + c.label + '：' + c.detail); });
    L.push('', '### 假设', '');
    r.assumptions.forEach(function (a) { L.push('- ' + a); });
    L.push('', '### 开放问题', '');
    r.openQuestions.forEach(function (q) { L.push('- ' + q); });
    L.push('', '## 6. 参考项目', '');
    r.references.forEach(function (x) { L.push('- [' + x.name + '](' + x.url + ') — ' + x.org + ' · ★ ' + x.stars + ' · ' + x.license, '  - ' + x.borrow); });
    L.push('', '---', '', '**免责声明：** 本报告是概念级器件/工艺草案，不是 Sentaurus/DEVSIM 结果，不是可制造的工艺 recipe，也不是流片签核。');
    return L.join('\n');
  }

  var API = {
    generate: generate,
    toMarkdown: toMarkdown,
    splitRequirements: splitRequirements,
    detectFeatures: detectFeatures,
    parseTargets: parseTargets,
    version: DATA.VERSION
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.ProcessEngine = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
