/* ProcessScope — demo briefs for device/process exploration. */
(function (root) {
  'use strict';

  var EXAMPLES = [
    {
      id: 'lp-mcu',
      label: '40nm 低功耗 MCU',
      short: 'LP MCU',
      device: 'planar',
      text: '低功耗 MCU，40nm 平面 MOSFET：\n' +
        '- Vdd 1.1V，Vth 0.35V，EOT 1.2nm，Lg 40nm。\n' +
        '- Ion 450 µA/µm，Ioff 1 nA/µm。\n' +
        '- 要求低漏电、STI 隔离与 Cu 互连。'
    },
    {
      id: 'hp-cpu',
      label: '7nm 高性能 CPU',
      short: '7nm FINFET',
      device: 'finfet',
      text: '高性能 CPU，7nm FinFET：\n' +
        '- Vdd 0.75V，Vth 0.25V，EOT 0.9nm，Lg 7nm，Fin 宽 6nm。\n' +
        '- Ion 900 µA/µm，Ioff 10 nA/µm。\n' +
        '- 要求高驱动、低 DIBL，HfO2/TiN 金属栅与 S/D 外延。'
    },
    {
      id: 'gaa-3nm',
      label: '3nm GAA 纳米片',
      short: '3nm GAA',
      device: 'gaa',
      text: '3nm GAA 纳米片：\n' +
        '- Vdd 0.7V，Vth 0.2V，EOT 0.8nm，Lg 12nm。\n' +
        '- 3 层 nanosheet，sheet 宽 20nm，片厚 5nm。\n' +
        '- 要求四面栅控、低漏电，channel release + inner spacer。'
    },
    {
      id: 'ldmos-60v',
      label: '60V LDMOS 电源',
      short: '60V LDMOS',
      device: 'ldmos',
      text: '60V LDMOS 电源管理，180nm：\n' +
        '- Vth 1.5V，BV 60V，Ron 500 mΩ·mm²。\n' +
        '- EOT 20nm，厚栅氧，STI/场氧隔离。\n' +
        '- 要求高耐压、低导通电阻与厚金属互连。'
    }
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = EXAMPLES;
  root.ProcessExamples = EXAMPLES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
