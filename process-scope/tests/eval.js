/* ProcessScope evaluation harness.
 * Run: node tests/eval.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const engine = require(path.join(__dirname, '..', 'assets', 'process-engine.js'));
const examples = require(path.join(__dirname, '..', 'assets', 'process-examples.js'));

const CASES = [
  {
    id: 'lp-mcu', expectedDevice: 'planar', expectedNode: '40nm',
    layers: ['sub', 'gox', 'gate', 'sdL', 'sdR', 'ctL', 'ctR'],
    metrics: { vth: 0.35, ion: 450, ioff: 1, eot: 1.2 }
  },
  {
    id: 'hp-cpu', expectedDevice: 'finfet', expectedNode: '7nm',
    layers: ['fin', 'goxT', 'gateT', 'sdL', 'sdR'],
    metrics: { vth: 0.25, ion: 900, ioff: 10, eot: 0.9 }
  },
  {
    id: 'gaa-3nm', expectedDevice: 'gaa', expectedNode: '3nm',
    layers: ['sheet0', 'sheet1', 'sheet2', 'gateWrap', 'sdL', 'sdR'],
    metrics: { vth: 0.2, eot: 0.8 }
  },
  {
    id: 'ldmos-60v', expectedDevice: 'ldmos', expectedNode: '180nm',
    layers: ['buried', 'ndrift', 'pbody', 'src', 'drn', 'fox'],
    metrics: { vth: 1.5, eot: 20, bv: 60 }
  }
];

const STRESS = [
  {
    id: 'planar-at-7nm',
    text: '7nm 平面 MOSFET，Vdd 0.75V，Vth 0.25V，EOT 0.9nm，Lg 7nm，Ion 900 µA/µm。',
    note: '工艺路线与节点不匹配，应触发归一与警告。'
  },
  {
    id: 'ldmos-at-5v',
    text: '5V LDMOS，180nm，BV 5V，Ron 50 mΩ·mm²，EOT 10nm。',
    note: '低 BV 功率器件，检查 BV/Ron 与热预算。'
  }
];

function finiteArray(a) { return Array.isArray(a) && a.length > 20 && a.every((x) => Number.isFinite(x)); }
let layerExpected = 0, layerHit = 0, deviceHit = 0, nodeHit = 0;
let pass = 0, warn = 0, fail = 0, confSum = 0;
const rows = CASES.map((spec) => {
  const ex = examples.find((x) => x.id === spec.id);
  const r = engine.generate(ex.text);
  const ids = r.crossSection.layers.map((l) => l.id);
  const missingLayers = spec.layers.filter((x) => !ids.includes(x));
  const c = r.checks.reduce((a, x) => { a[x.status] = (a[x.status] || 0) + 1; return a; }, {});
  const deviceOk = r.meta.device === spec.expectedDevice;
  const nodeOk = r.meta.node === spec.expectedNode;
  layerExpected += spec.layers.length;
  layerHit += spec.layers.length - missingLayers.length;
  if (deviceOk) deviceHit++;
  if (nodeOk) nodeHit++;
  pass += c.pass || 0; warn += c.warn || 0; fail += c.fail || 0;
  confSum += r.confidence.score;
  return {
    id: spec.id,
    title: r.meta.title,
    deviceExpected: spec.expectedDevice,
    deviceActual: r.meta.device,
    deviceOk,
    nodeExpected: spec.expectedNode,
    nodeActual: r.meta.node,
    nodeOk,
    requirements: r.requirements.length,
    coverage: r.coverage.ratio,
    layers: r.crossSection.layers.length,
    expectedLayersMissing: missingLayers,
    layerRecall: Number(((spec.layers.length - missingLayers.length) / spec.layers.length).toFixed(3)),
    steps: r.process.stepCount,
    masks: r.process.maskCount,
    checkPass: c.pass || 0,
    checkWarn: c.warn || 0,
    checkFail: c.fail || 0,
    confidence: r.confidence.score,
    grade: r.confidence.grade,
    metrics: {
      vth: r.metrics.vth,
      ion: Number(r.metrics.ion.toFixed(1)),
      ioff: Number(r.metrics.ioff.toFixed(3)),
      eot: r.metrics.eot,
      ss: Number(r.metrics.ss.toFixed(1)),
      dibl: Number(r.metrics.dibl.toFixed(1)),
      phiM: Number(r.metrics.phiM.toFixed(2)),
      bv: r.metrics.bv,
      ron: r.metrics.ron ? Number(r.metrics.ron.toFixed(1)) : null
    },
    curvesOk: finiteArray(r.curves.idLog) && finiteArray(r.curves.idVd) && finiteArray(r.curves.cv)
  };
});

const stressRows = STRESS.map((s) => {
  const r = engine.generate(s.text);
  return {
    id: s.id,
    note: s.note,
    device: r.meta.device,
    node: r.meta.node,
    nodeAdjusted: r.meta.node !== '7nm' && s.id === 'planar-at-7nm',
    confidence: r.confidence.score,
    checks: r.checks.reduce((a, x) => { a[x.status] = (a[x.status] || 0) + 1; return a; }, {})
  };
});

const summary = {
  caseCount: rows.length,
  deviceAccuracy: { hit: deviceHit, total: rows.length, value: Number((deviceHit / rows.length).toFixed(3)) },
  nodeAccuracy: { hit: nodeHit, total: rows.length, value: Number((nodeHit / rows.length).toFixed(3)) },
  expectedLayerRecall: { hit: layerHit, total: layerExpected, value: Number((layerHit / layerExpected).toFixed(3)) },
  averageConfidence: Number((confSum / rows.length).toFixed(1)),
  checks: { pass, warn, fail },
  curvesFinite: rows.every((x) => x.curvesOk),
  stressCases: stressRows,
  notes: [
    'Layer recall checks expected schematic layers, not manufacturing correctness.',
    'Confidence is a process-quality score for a concept-level analytic model, not a silicon prediction.',
    'Curves are analytic (not drift-diffusion) and are not calibrated to a PDK.',
    'Stress cases are deliberately out-of-range and are expected to lower confidence.'
  ]
};

const out = {
  generatedAt: new Date().toISOString(),
  engineVersion: engine.version,
  githubStarsCheckedAt: '2026-12-07',
  cases: rows,
  summary
};
const outPath = path.join(__dirname, '..', '..', 'reports', 'process', 'eval-results.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
console.log(JSON.stringify(summary, null, 2));
console.log('\nWrote ' + path.resolve(outPath));
