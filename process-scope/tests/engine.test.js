/* Run: node tests/engine.test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const engine = require(path.join(__dirname, '..', 'assets', 'process-engine.js'));
const examples = require(path.join(__dirname, '..', 'assets', 'process-examples.js'));

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name); console.log('       ' + (e && e.message ? e.message : e)); }
}
function blank(r) { const c = JSON.parse(JSON.stringify(r)); delete c.meta.generatedAt; return c; }

console.log('\nProcessScope engine tests\n');

const planar = engine.generate(examples[0].text);
const finfet = engine.generate(examples[1].text);
const gaa = engine.generate(examples[2].text);
const ldmos = engine.generate(examples[3].text);

test('planar: device, node, app, metrics', () => {
  assert.strictEqual(planar.meta.device, 'planar');
  assert.strictEqual(planar.meta.node, '40nm');
  assert.strictEqual(planar.meta.app, 'lowpower');
  assert.ok(Math.abs(planar.metrics.vth - 0.35) < 1e-6);
  assert.ok(Math.abs(planar.metrics.ion - 450) < 1e-6);
  assert.ok(Math.abs(planar.metrics.ioff - 1) < 1e-6);
  assert.ok(Math.abs(planar.metrics.eot - 1.2) < 1e-6);
  assert.ok(planar.metrics.phiM > 3.8 && planar.metrics.phiM < 5.4);
});

test('planar: cross-section has substrate, gate, S/D, contacts', () => {
  const ids = planar.crossSection.layers.map((l) => l.id);
  ['sub', 'gox', 'gate', 'sdL', 'sdR', 'ctL', 'ctR'].forEach((id) => assert.ok(ids.includes(id), 'missing ' + id));
  assert.ok(planar.crossSection.dimensions.length >= 2);
  assert.ok(planar.crossSection.layers.every((l) => l.w > 0 && l.h > 0));
});

test('planar: process flow covers the main modules', () => {
  assert.ok(planar.process.stepCount >= 12);
  assert.ok(planar.process.maskCount >= 5);
  const names = planar.process.steps.map((s) => s.name).join(' ');
  ['STI', '栅介质', '源漏', '金属-1'].forEach((k) => assert.ok(names.includes(k), 'missing step ' + k));
  assert.ok(planar.process.phases.reduce((n, p) => n + p.count, 0) === planar.process.stepCount);
});

test('finfet: device, app, fin layers and high-k gate', () => {
  assert.strictEqual(finfet.meta.device, 'finfet');
  assert.strictEqual(finfet.meta.node, '7nm');
  assert.strictEqual(finfet.meta.app, 'highperformance');
  const ids = finfet.crossSection.layers.map((l) => l.id);
  ['fin', 'goxT', 'gateT', 'sdL', 'sdR'].forEach((id) => assert.ok(ids.includes(id), 'missing ' + id));
  assert.ok(['HfO2', 'HfO₂'].some((x) => (finfet.meta.gateLabel || '').includes(x)));
});

test('gaa: nanosheet stack and high-performance default', () => {
  assert.strictEqual(gaa.meta.device, 'gaa');
  assert.strictEqual(gaa.meta.app, 'highperformance');
  const ids = gaa.crossSection.layers.map((l) => l.id);
  ['sheet0', 'sheet1', 'sheet2', 'gateWrap', 'sdL', 'sdR'].forEach((id) => assert.ok(ids.includes(id), 'missing ' + id));
  assert.ok(gaa.metrics.ss <= 75);
});

test('ldmos: power device, thick oxide, BV/Ron', () => {
  assert.strictEqual(ldmos.meta.device, 'ldmos');
  assert.strictEqual(ldmos.meta.app, 'power');
  assert.ok(Math.abs(ldmos.metrics.eot - 20) < 1e-6);
  assert.ok(ldmos.metrics.bv >= 60);
  assert.ok(ldmos.metrics.ron > 0);
  const ids = ldmos.crossSection.layers.map((l) => l.id);
  ['buried', 'ndrift', 'pbody', 'src', 'drn', 'fox'].forEach((id) => assert.ok(ids.includes(id), 'missing ' + id));
});

test('all cases: curves are finite, measured length', () => {
  [planar, finfet, gaa, ldmos].forEach((r) => {
    ['vg', 'idLog', 'idLin', 'vd', 'idVd', 'cvVg', 'cv'].forEach((k) => {
      assert.ok(Array.isArray(r.curves[k]) && r.curves[k].length > 20, k + ' missing');
      r.curves[k].forEach((v) => assert.ok(Number.isFinite(v), k + ' has non-finite value'));
    });
  });
});

test('all cases: metrics finite and process steps valid', () => {
  [planar, finfet, gaa, ldmos].forEach((r) => {
    ['vth', 'ion', 'ioff', 'eot', 'ss', 'dibl', 'phiM', 'cox'].forEach((k) => assert.ok(Number.isFinite(r.metrics[k]), k + ' not finite'));
    assert.ok(r.process.steps.length === r.process.stepCount);
    r.process.steps.forEach((s) => {
      assert.ok(s.id && s.name && s.phase && s.params, 'bad step ' + s.id);
      assert.ok(!/\{\w+\}/.test(s.params), 'unfilled placeholder: ' + s.params);
    });
  });
});

test('all cases: layer ids and dimension labels are valid', () => {
  [planar, finfet, gaa, ldmos].forEach((r) => {
    const ids = new Set();
    r.crossSection.layers.forEach((l) => { assert.ok(!ids.has(l.id), 'duplicate layer ' + l.id); ids.add(l.id); });
    r.crossSection.dimensions.forEach((d) => assert.ok(d.label, 'dimension missing label'));
  });
});

test('checks always expose pass/warn/fail and a statement', () => {
  [planar, finfet, gaa, ldmos].forEach((r) => {
    assert.ok(r.checks.length >= 12);
    r.checks.forEach((c) => assert.ok(['pass', 'warn', 'fail'].includes(c.status), 'bad status'));
    assert.ok(r.confidence.statement.includes('不代表'));
  });
});

test('1D process profile exposes implant metadata and positive xj', () => {
  [planar, finfet, gaa, ldmos].forEach((r) => {
    assert.ok(r.profiles.xj > 0, r.meta.device + ' xj');
    assert.ok(r.profiles.implants.length >= 2, r.meta.device + ' implants');
    assert.ok(r.profiles.implants.every((x) => x.role && x.species), 'implant role/species');
    assert.ok(r.metrics.xj === r.profiles.xj);
  });
});

test('quantum confinement is active only for FinFET/GAA', () => {
  assert.strictEqual(planar.metrics.quantumShift, 0);
  assert.ok(finfet.metrics.quantumShift > 0);
  assert.ok(gaa.metrics.quantumShift > 0);
  assert.ok(gaa.metrics.quantumShift > finfet.metrics.quantumShift);
});

test('series resistance reduces the raw drive current', () => {
  [planar, finfet, gaa].forEach((r) => {
    assert.ok(r.metrics.Rseries > 0);
    assert.ok(r.metrics.ionRaw <= r.metrics.ion0 + 1e-9);
    assert.ok(r.metrics.seriesDrop > 0);
  });
});

test('sensitivity table is computed and finite', () => {
  [planar, finfet, gaa, ldmos].forEach((r) => {
    assert.strictEqual(r.sensitivity.length, 4);
    r.sensitivity.forEach((s) => {
      ['dSS', 'dDIBL', 'dIonPct', 'dIoffPct', 'dPhiM'].forEach((k) => assert.ok(Number.isFinite(s[k]), k));
    });
  });
});

test('higher EOT degrades SS and lowers raw Ion', () => {
  const lo = engine.generate(examples[0].text, { eot: '0.9' });
  const hi = engine.generate(examples[0].text, { eot: '2.4' });
  assert.ok(hi.metrics.ss > lo.metrics.ss);
  assert.ok(hi.metrics.ionRaw < lo.metrics.ionRaw);
});

test('higher Vth lowers Ioff at fixed targets', () => {
  const lo = engine.generate('40nm 平面 MOSFET，Vdd 1.1V，Vth 0.25V，EOT 1.2nm，Lg 40nm。');
  const hi = engine.generate('40nm 平面 MOSFET，Vdd 1.1V，Vth 0.45V，EOT 1.2nm，Lg 40nm。');
  assert.ok(hi.metrics.ioff < lo.metrics.ioff);
});

test('model metadata exposes version, calibration state and validity', () => {
  assert.ok(planar.model.version);
  assert.strictEqual(planar.model.calibration, 'none');
  assert.ok(planar.model.validity.length >= 4);
});

test('1D Poisson predicts Vth with a physical gate metal', () => {
  const r = engine.generate('40nm 平面 MOSFET，Vdd 1.1V，Vth 0.35V，EOT 1.2nm，Lg 40nm。', { metal: 'TiN' });
  assert.strictEqual(r.meta.metal, 'TiN');
  assert.ok(r.metrics.predictive.applicable);
  assert.ok(r.metrics.predictive.converged);
  assert.strictEqual(r.metrics.predictive.phiM, 4.6);
  assert.ok(Number.isFinite(r.metrics.vthPred));
  assert.ok(Math.abs(r.metrics.vthDelta) > 0.01);
  assert.ok(r.checks.some((c) => c.id === 'predictive_vth'));
});

test('auto metal stays target-inverted and predictive is self-consistent', () => {
  const r = engine.generate(examples[0].text);
  assert.strictEqual(r.meta.metal, 'auto');
  assert.strictEqual(r.metrics.predictive.source, 'target');
  assert.ok(Math.abs(r.metrics.vthDelta) < 0.03);
});

test('1D Poisson diagnostics do not pretend to apply to FinFET/GAA', () => {
  assert.strictEqual(finfet.metrics.predictive.applicable, false);
  assert.strictEqual(gaa.metrics.predictive.applicable, false);
});

test('Monte Carlo uncertainty is deterministic and ordered', () => {
  assert.ok(planar.uncertainty.applicable);
  assert.strictEqual(planar.uncertainty.n, 160);
  assert.ok(planar.uncertainty.vth.p10 < planar.uncertainty.vth.p50);
  assert.ok(planar.uncertainty.vth.p50 < planar.uncertainty.vth.p90);
  assert.ok(planar.uncertainty.ion.p10 < planar.uncertainty.ion.p90);
  const again = engine.generate(examples[0].text);
  assert.strictEqual(again.uncertainty.vth.p50, planar.uncertainty.vth.p50);
});

test('Monte Carlo is skipped where 1D Poisson is not applicable', () => {
  assert.strictEqual(finfet.uncertainty.applicable, false);
  assert.strictEqual(gaa.uncertainty.applicable, false);
  assert.ok(finfet.uncertainty.note.includes('not applicable'));
});

test('1D Poisson Vth agrees with the depletion approximation', () => {
  const r = engine.generate('40nm 平面 MOSFET，Vdd 1.1V，Vth 0.35V，EOT 1.2nm，Lg 40nm。', { metal: 'TiN' });
  const Vt = 0.025852;
  const phiF = Vt * Math.log(5e17 / 1e10);
  const Cox = 3.9 * 8.854e-14 / 1.2e-7;
  const Qd = Math.sqrt(2 * 1.602e-19 * 11.7 * 8.854e-14 * 5e17 * 2 * phiF);
  const analytic = (4.6 - (4.05 + 0.56 + phiF)) + 2 * phiF + Qd / Cox;
  assert.ok(Math.abs(r.metrics.vthPred - analytic) < 0.03, r.metrics.vthPred + ' vs ' + analytic);
});

test('deterministic output apart from timestamp', () => {
  assert.deepStrictEqual(blank(engine.generate(examples[1].text)), blank(engine.generate(examples[1].text)));
});

test('explicit node override wins over text', () => {
  const r = engine.generate(examples[1].text, { node: '5nm' });
  assert.strictEqual(r.meta.node, '5nm');
});

test('explicit device override wins', () => {
  const r = engine.generate('7nm 逻辑器件，Vth 0.25V，EOT 0.9nm。', { device: 'gaa', node: '3nm' });
  assert.strictEqual(r.meta.device, 'gaa');
  assert.strictEqual(r.meta.node, '3nm');
});

test('invalid/empty input does not crash', () => {
  const r = engine.generate('');
  assert.ok(r.meta.empty);
  assert.ok(r.checks.length >= 10);
  assert.ok(r.confidence.score <= 55);
});

test('markdown export contains process, metrics and disclaimer', () => {
  const md = engine.toMarkdown(finfet);
  assert.ok(md.includes('## 3. 工艺流程'));
  assert.ok(md.includes('## 4. 电学指标'));
  assert.ok(md.includes('不是 Sentaurus/DEVSIM'));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exitCode = failed ? 1 : 0;
