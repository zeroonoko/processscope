/* ProcessScope — device/process knowledge base
 * All dimensions are planning-level. Physics is analytic (TCAD-lite), not a PDE solve.
 */
(function (root) {
  'use strict';

  var CHECKED_AT = '2026-12-07';

  var NODES = {
    '180nm': { lg: 180, eot: 3.0, vdd: 1.8, vth: 0.50, na: 2.0e17 },
    '130nm': { lg: 130, eot: 2.2, vdd: 1.5, vth: 0.45, na: 2.5e17 },
    '90nm': { lg: 90, eot: 1.8, vdd: 1.2, vth: 0.40, na: 3.0e17 },
    '65nm': { lg: 65, eot: 1.4, vdd: 1.1, vth: 0.35, na: 4.0e17 },
    '45nm': { lg: 45, eot: 1.2, vdd: 1.1, vth: 0.35, na: 5.0e17 },
    '40nm': { lg: 40, eot: 1.2, vdd: 1.1, vth: 0.35, na: 5.0e17 },
    '28nm': { lg: 28, eot: 1.0, vdd: 1.0, vth: 0.30, na: 6.0e17 },
    '22nm': { lg: 22, eot: 0.9, vdd: 0.9, vth: 0.28, na: 7.0e17 },
    '16nm': { lg: 16, eot: 0.9, vdd: 0.85, vth: 0.26, na: 8.0e17 },
    '14nm': { lg: 14, eot: 0.9, vdd: 0.8, vth: 0.25, na: 8.0e17 },
    '10nm': { lg: 10, eot: 0.85, vdd: 0.75, vth: 0.23, na: 9.0e17 },
    '7nm': { lg: 7, eot: 0.9, vdd: 0.75, vth: 0.25, na: 1.0e18 },
    '5nm': { lg: 5, eot: 0.8, vdd: 0.70, vth: 0.22, na: 1.0e18 },
    '3nm': { lg: 12, eot: 0.8, vdd: 0.70, vth: 0.20, na: 8.0e17 },
    '2nm': { lg: 10, eot: 0.75, vdd: 0.65, vth: 0.18, na: 8.0e17 }
  };

  var DEVICES = {
    planar: {
      label: '平面 MOSFET',
      short: 'PLANAR MOSFET',
      nodes: ['180nm', '130nm', '90nm', '65nm', '45nm', '40nm', '28nm'],
      defaultNode: '40nm',
      gateDefault: 'SiON',
      defaultApp: 'lowpower',
      geometry: { stiDepth: 250, xj: 35, spacer: 18, contact: 30 },
      color: '#e4572e',
      summary: '平面栅 + 离子注入源漏，工艺成熟、成本低；40nm 以上仍是 MCU、模拟与电源管理的主力。',
      rationale: '平面器件的栅控能力有限，短沟道效应在 28nm 以下迅速恶化；如果目标只是低功耗控制或模拟接口，平面工艺比 FinFET 更经济。',
      refs: ['skywater', 'devsim', 'laela', 'sama']
    },
    finfet: {
      label: 'FinFET 鳍式场效应晶体管',
      short: 'FINFET',
      nodes: ['22nm', '16nm', '14nm', '10nm', '7nm', '5nm'],
      defaultNode: '7nm',
      gateDefault: 'HfO2',
      defaultApp: 'highperformance',
      geometry: { finW: 6, finH: 30, finPitch: 40, sdEpi: 14, stiDepth: 80 },
      color: '#d98b1f',
      summary: '栅极三面包裹 fin，改善短沟道控制；22–5nm 高性能逻辑的主流选择。',
      rationale: 'FinFET 用立体沟道换取更好的栅控与驱动；代价是 fin 图形化、S/D 外延、自对准与寄生成分更复杂。',
      refs: ['devsim', 'skywater', 'devphys', 'pytaurus']
    },
    gaa: {
      label: 'GAA 纳米片晶体管',
      short: 'GAA NANOSHEET',
      nodes: ['5nm', '3nm', '2nm'],
      defaultNode: '3nm',
      gateDefault: 'HfO2',
      defaultApp: 'highperformance',
      geometry: { sheetW: 20, sheetT: 5, sheetGap: 10, nsheets: 3, sheetPitch: 40, sdEpi: 12 },
      color: '#2f7fed',
      summary: '栅极四面包裹纳米片，静电控制最好；需要 channel release、inner spacer 与高选择比刻蚀。',
      rationale: 'GAA 把栅控从三面提升到四面，是 3nm 以下继续缩放的主要路线；但工艺窗口窄，任何释放/回填缺陷都会直接损伤 Vth 与 Ioff。',
      refs: ['devsim', 'ferrox', 'devphys', 'pytaurus']
    },
    ldmos: {
      label: 'LDMOS 功率器件',
      short: 'LDMOS',
      nodes: ['180nm', '130nm', '90nm', '65nm', '40nm'],
      defaultNode: '180nm',
      gateDefault: 'SiO2',
      defaultApp: 'power',
      geometry: { ldrift: 3.0, ndrift: 5.0e16, tdrift: 5.0, bv: 60, ron: 500 },
      color: '#2e7d5b',
      summary: '横向漂移区承受高压，源漏同侧，适合电源管理、驱动与车载；BV 与 Ron 是核心折衷。',
      rationale: 'LDMOS 的漂移区长度和掺杂决定击穿电压，也同时决定导通电阻；这是“耐压 vs 损耗”的经典 trade-off。',
      refs: ['skywater', 'devsim', 'laela']
    }
  };

  var GATE_STACKS = {
    SiO2: { label: 'SiO₂', k: 3.9, color: '#cfe3f2', note: '成熟、低漏电、EOT 较大；适合厚栅氧功率/模拟。' },
    SiON: { label: 'SiON', k: 4.5, color: '#b9d9ea', note: '比 SiO₂ 更高的介电常数，45–28nm 常用。' },
    HfO2: { label: 'HfO₂', k: 25, color: '#d8c7ef', note: '高 k 栅介质，需要界面层；先进节点主流。' },
    Al2O3: { label: 'Al₂O₃', k: 9, color: '#e3d2ed', note: '常用于界面/功函数调节或存储器件。' }
  };

  var MATERIALS = {
    si: { label: 'Si', color: '#d9c7a3', text: '#3d3323' },
    sige: { label: 'SiGe', color: '#c7b18a', text: '#3d3323' },
    sio2: { label: 'SiO₂', color: '#cfe3f2', text: '#27445a' },
    sin: { label: 'SiN', color: '#b9c4cc', text: '#2f3a40' },
    hfo2: { label: 'HfO₂', color: '#d8c7ef', text: '#3c2d54' },
    tin: { label: 'TiN', color: '#7d8794', text: '#fffdf7' },
    w: { label: 'W', color: '#5d6670', text: '#fffdf7' },
    cu: { label: 'Cu', color: '#c97b4a', text: '#fffdf7' },
    nisi: { label: 'NiSi', color: '#9aa3ad', text: '#1e2a24' },
    nplus: { label: 'n+ Si', color: '#e4572e', text: '#fffdf7' },
    pplus: { label: 'p+ Si', color: '#2456d8', text: '#fffdf7' },
    nwell: { label: 'n-well', color: '#f0b84a', text: '#3b2b0d' },
    pwell: { label: 'p-well', color: '#8c6bbf', text: '#fffdf7' },
    depletion: { label: '耗尽区', color: '#f4e6c8', text: '#5d4a22' },
    lowk: { label: 'Low-k', color: '#e6dfd2', text: '#5a5145' }
  };

  var APPS = [
    { id: 'lowpower', label: '低功耗逻辑 / MCU', signals: ['低功耗', 'mcu', 'iot', '待机', '电池', 'lp'], devices: ['planar', 'finfet'], nodeBias: 'mature' },
    { id: 'highperformance', label: '高性能逻辑 / CPU', signals: ['高性能', 'cpu', '服务器', 'hpc', '高算力', 'hp'], devices: ['finfet', 'gaa'], nodeBias: 'advanced' },
    { id: 'power', label: '功率 / 电源管理', signals: ['功率', '电源管理', '电源芯片', 'ldmos', 'vdmos', 'igbt', '耐压', '击穿'], devices: ['ldmos'], nodeBias: 'mature' },
    { id: 'rf', label: '射频 / 通信', signals: ['射频', 'rf', '5g', '毫米波', '通信', 'wifi'], devices: ['planar', 'finfet'], nodeBias: 'mature' },
    { id: 'image', label: '图像传感器 / 光电', signals: ['图像', 'cis', '像素', '光电', 'sensor'], devices: ['planar'], nodeBias: 'mature' },
    { id: 'display', label: '显示驱动 / 高压', signals: ['显示', '驱动', 'ddi', '高压', 'oled'], devices: ['ldmos', 'planar'], nodeBias: 'mature' },
    { id: 'general', label: '通用逻辑', signals: ['通用', '逻辑', 'soc', 'asic'], devices: ['planar', 'finfet', 'gaa'], nodeBias: 'auto' }
  ];

  var REFERENCES = [
    {
      id: 'devsim', name: 'DEVSIM', org: 'DEVSIM', url: 'https://github.com/devsim/devsim',
      stars: 332, license: 'Apache-2.0', category: 'TCAD 器件求解器', year: '2013',
      borrow: '有限体积法求解漂移-扩散/Poisson 方程；Python 脚本化；是我们“真实 TCAD 接口”的首选下游。',
      boundary: '需要网格、材料参数、掺杂/缺陷模型与收敛调参；不是一键式工艺剖面生成器。'
    },
    {
      id: 'skywater', name: 'SkyWater PDK', org: 'Google / SkyWater', url: 'https://github.com/google/skywater-pdk',
      stars: 3828, license: 'Apache-2.0', category: '开放 PDK / 工艺栈', year: '2020',
      borrow: '130nm 真实工艺的层栈、设计规则与器件模型；用于校准“层名/厚度/材料”的命名与边界。',
      boundary: 'PDK 描述的是可制造工艺，不是器件物理仿真器；不能直接给出 I-V。'
    },
    {
      id: 'pytaurus', name: 'PyTaurus', org: 'Thomas Hirtz', url: 'https://github.com/thomashirtz/pytaurus',
      stars: 72, license: 'Apache-2.0', category: 'Sentaurus 自动化', year: '2020',
      borrow: 'Python 封装 Sentaurus SDE/SDevice；说明工业 TCAD 的输入是结构+物理模型+偏置扫描。',
      boundary: '依赖商业 Sentaurus 许可证；本项目不复刻其物理模型。'
    },
    {
      id: 'devphys', name: 'devphys', org: 'joaln27', url: 'https://github.com/joaln27/devphys',
      stars: 6, license: 'Apache-2.0', category: '开源 TCAD / 校准', year: '2026',
      borrow: 'Sky130 上的漂移-扩散 TCAD，覆盖 300–77K 与冻析效应；展示“校准到硅”的证据链。',
      boundary: '项目年轻、规模小；不能直接外推到 3nm GAA。'
    },
    {
      id: 'ferrox', name: 'FerroX', org: 'AMReX Microelectronics', url: 'https://github.com/AMReX-Microelectronics/FerroX',
      stars: 41, license: 'See repository', category: '相场 / 铁电器件', year: '2021',
      borrow: '三维相场+静电耦合，展示多物理场 TCAD 的架构：网格、材料本构、求解器、可视化分层。',
      boundary: '面向铁电材料，不是硅 CMOS 工艺仿真。'
    },
    {
      id: 'laela', name: 'Semiconductor Device Modeling', org: 'LaelaZorana', url: 'https://github.com/LaelaZorana/semiconductor-device-modeling',
      stars: 0, license: 'MIT', category: '解析器件模型', year: '2026',
      borrow: 'MOSFET I-V、PN 结漂移-扩散、C-V、缩放与可靠性；与本工具的解析模型最接近。',
      boundary: '教学/模型代码，未经工业 PDK 校准。'
    },
    {
      id: 'sama', name: '半导体器件虚拟仿真实验平台', org: 'samaLin', url: 'https://github.com/samaLin/Semiconductor-Device-Virtual-Simulation-Experiment-Platform',
      stars: 4, license: 'No license declared', category: '教学仿真 / 可视化', year: '2023',
      borrow: 'PN 结、BJT、MOSCAP、能带与迁移率的可视化组织方式；适合教学型剖面/曲线交互。',
      boundary: '教学实验平台，不是可制造工艺 flow。'
    },
    {
      id: 'fompy', name: 'FoMpy', org: 'Gabriele Spoto', url: 'https://github.com/gabrielesp/FoMpy',
      stars: 3, license: 'GPL-3.0', category: 'TCAD 指标提取', year: '2019',
      borrow: '从器件仿真结果提取 Vth、SS、Ion/Ioff 等 FoM；提醒我们“曲线”必须变成可比较的指标。',
      boundary: '依赖外部仿真数据；不生成器件结构。'
    }
  ];

  var PROCESS_PHASES = [
    { id: 'substrate', label: '衬底 / 阱' },
    { id: 'isolation', label: '隔离' },
    { id: 'gate', label: '栅极 / 沟道' },
    { id: 'source_drain', label: '源漏 / 激活' },
    { id: 'contact', label: '接触 / 互连' },
    { id: 'test', label: '钝化 / 测试' }
  ];

  var STEPS = {
    planar: [
      { phase: 'substrate', name: '衬底准备与清洗', module: 'Substrate', equipment: 'RCA clean + HF dip', params: 'p-Si(100)，Na={na} cm⁻³；表面粗糙度 <0.2 nm', purpose: '建立器件衬底与掺杂基线。', control: '金属污染、颗粒、表面微粗糙度', mask: false, critical: true },
      { phase: 'isolation', name: 'Pad oxide / nitride 硬掩模', module: 'Isolation', equipment: 'Thermal oxidation + LPCVD SiN', params: 'Pad SiO₂ 10 nm；SiN 80 nm', purpose: '为 STI 刻蚀提供硬掩模与 CMP 停止层。', control: '应力、针孔、厚度均匀性', mask: false, critical: false },
      { phase: 'isolation', name: 'STI 沟槽刻蚀与填充', module: 'Isolation', equipment: 'DUV litho + RIE + HDP-CVD + CMP', params: '沟槽深 {sti} nm；SiO₂ 填充；CMP 停在 SiN', purpose: '形成有源区之间的横向隔离，降低寄生漏电。', control: '沟槽角度、填充空洞、CMP dishing', mask: true, critical: true },
      { phase: 'substrate', name: '阱注入与退火', module: 'Well', equipment: 'Ion implanter + RTA', params: 'P-well / N-well；剂量 1e12–1e13 cm⁻²；退火 1000°C/10 s', purpose: '设定衬底极性、隔离与体电位。', control: '阱边界、剂量、光刻对准', mask: true, critical: true },
      { phase: 'gate', name: 'Vth 调节注入', module: 'Channel', equipment: 'Ion implanter', params: 'B/As 低能注入；剂量按目标 Vth 反推', purpose: '把阈值电压调到目标窗口；与功函数共同决定 Vth。', control: '剂量、能量、通道掺杂剖面', mask: true, critical: true },
      { phase: 'gate', name: '栅介质形成', module: 'Gate stack', equipment: 'ISSG oxidation / ALD', params: '{gateStack}；EOT {eot} nm；界面层 0.5 nm', purpose: '形成栅电容与沟道控制；EOT 决定 Cox 与短沟道控制。', control: '厚度、界面态、漏电、击穿', mask: false, critical: true },
      { phase: 'gate', name: '栅电极沉积与图形化', module: 'Gate', equipment: 'PVD TiN / LPCVD poly + litho + RIE', params: 'Lg {lg} nm；TiN/Poly 厚度 30–80 nm', purpose: '定义栅长与功函数；Lg 直接决定驱动与短沟道效应。', control: 'CD、侧壁角度、功函数均匀性', mask: true, critical: true },
      { phase: 'source_drain', name: 'LDD / Halo 注入', module: 'Extension', equipment: 'Ion implanter', params: '低能 As/B；Halo 角度 25–45°', purpose: '降低短沟道效应与热载流子；形成轻掺杂扩展区。', control: '结深、横向扩散、对准', mask: true, critical: true },
      { phase: 'source_drain', name: '侧墙沉积与刻蚀', module: 'Spacer', equipment: 'LPCVD SiN/SiO₂ + RIE', params: 'Spacer 宽度 {spacer} nm', purpose: '隔离栅与源漏，控制 S/D 注入距离。', control: '宽度、形貌、SiN/SiO₂ 选择比', mask: false, critical: false },
      { phase: 'source_drain', name: '源漏注入与激活退火', module: 'S/D', equipment: 'Ion implanter + spike RTA', params: 'As/P 1e15 cm⁻²；{anneal}；xj 目标 {xj} nm', purpose: '形成低阻源漏与结；激活退火同时扩散掺杂。', control: '剂量、结深、激活率、扩散', mask: true, critical: true },
      { phase: 'contact', name: '硅化物形成', module: 'Silicide', equipment: 'PVD Ni + RTA + selective etch', params: 'NiSi；RTA 400–500°C', purpose: '降低接触电阻；NiSi 在窄线宽下更稳定。', control: '相变、厚度、结泄漏', mask: false, critical: false },
      { phase: 'contact', name: 'ILD 沉积与 CMP', module: 'BEOL', equipment: 'PECVD SiO₂/low-k + CMP', params: 'ILD 300–600 nm；CMP 平坦化', purpose: '形成接触孔/金属前的介质与平坦化。', control: '厚度、介电常数、CMP 均匀性', mask: false, critical: false },
      { phase: 'contact', name: '接触孔与 W 塞', module: 'Contact', equipment: 'Litho + RIE + PVD Ti/TiN + CVD W + CMP', params: '接触 CD 40–80 nm；W 塞', purpose: '把 S/D/G 接到金属-1。', control: '接触电阻、空洞、套刻', mask: true, critical: true },
      { phase: 'contact', name: '金属-1 与钝化', module: 'BEOL', equipment: 'Cu damascene + PECVD SiN', params: 'M1 Cu；钝化 SiN 300–500 nm', purpose: '完成局部互连、焊盘与表面保护。', control: '电迁移、应力、针孔', mask: true, critical: false },
      { phase: 'test', name: 'WAT / 可靠性测试', module: 'Test', equipment: 'Parametric tester + HCI/TDDB', params: 'Vth/Ion/Ioff/SS；HCI、TDDB、EM', purpose: '用测试结构验证工艺窗口与可靠性。', control: '测试条件、统计样本、温度', mask: false, critical: true }
    ],
    finfet: [
      { phase: 'substrate', name: '衬底与 Fin 图形化', module: 'Fin', equipment: 'DUV/EUV litho + RIE', params: 'Fin W {finW} nm；Fin H {finH} nm；Pitch {finPitch} nm', purpose: '定义立体沟道；fin 宽度决定栅控与驱动。', control: 'CD、侧壁粗糙度、fin 高度', mask: true, critical: true },
      { phase: 'isolation', name: 'STI 填充与 Fin reveal', module: 'Isolation', equipment: 'HDP-CVD + CMP + wet/dry etch', params: 'STI 深 {sti} nm；reveal 高度 20–30 nm', purpose: '隔离相邻 fin，并暴露有效沟道高度。', control: 'CMP dishing、reveal 均匀性、寄生电容', mask: true, critical: true },
      { phase: 'gate', name: 'Dummy gate 形成', module: 'Gate', equipment: 'LPCVD poly/SiN + litho + RIE', params: 'Dummy Lg {lg} nm；poly/SiN', purpose: '为自对准 S/D 与替换金属栅提供占位。', control: 'CD、垂直度、对准', mask: true, critical: true },
      { phase: 'source_drain', name: 'LDD / Halo 注入', module: 'Extension', equipment: 'Ion implanter', params: '低能 As/B；Halo 角度注入', purpose: '抑制短沟道效应；形成扩展区。', control: '结深、横向扩散、fin 掺杂', mask: true, critical: true },
      { phase: 'source_drain', name: '侧墙与 S/D 外延', module: 'S/D epi', equipment: 'LPCVD SiN + RIE + selective epi', params: 'Si:P / SiGe:B；epi 厚度 {sdEpi} nm', purpose: '降低 S/D 电阻，给沟道施加应力。', control: '外延选择比、缺陷、应力、掺杂', mask: true, critical: true },
      { phase: 'source_drain', name: 'ILD 与 CMP', module: 'BEOL', equipment: 'PECVD SiO₂ + CMP', params: 'ILD 400–800 nm；CMP 停在 dummy gate', purpose: '为替换金属栅做平坦化。', control: 'dishing、厚度、dummy gate 暴露', mask: false, critical: false },
      { phase: 'gate', name: 'Dummy gate 去除', module: 'RMG', equipment: 'Selective wet/dry etch', params: '去除 poly/SiN；保留 spacer', purpose: '打开栅极沟槽，准备高 k/金属栅。', control: '选择比、沟槽形貌、残留', mask: false, critical: true },
      { phase: 'gate', name: '高 k / 金属栅填充', module: 'Gate stack', equipment: 'ALD HfO₂ + PVD TiN/W + CMP', params: '{gateStack}；EOT {eot} nm；TiN 功函数层', purpose: '形成四面栅控与目标功函数。', control: 'EOT、功函数、填充空洞、Vth', mask: false, critical: true },
      { phase: 'contact', name: '接触孔与 W 塞', module: 'Contact', equipment: 'Litho + RIE + Ti/TiN + CVD W + CMP', params: 'Contact CD 20–40 nm', purpose: '连接 S/D/G 与金属-1。', control: '接触电阻、套刻、空洞', mask: true, critical: true },
      { phase: 'contact', name: '金属-1 / BEOL', module: 'BEOL', equipment: 'Cu damascene + low-k', params: 'M1/M2 Cu；low-k ILD', purpose: '完成局部/全局互连。', control: 'RC delay、EM、CMP', mask: true, critical: false },
      { phase: 'test', name: 'WAT / 可靠性', module: 'Test', equipment: 'Parametric + HCI/TDDB/EM', params: 'Vth/Ion/Ioff/SS/DIBL', purpose: '验证 fin 工艺窗口与可靠性。', control: '统计、温度、失效判据', mask: false, critical: true }
    ],
    gaa: [
      { phase: 'substrate', name: 'Si/SiGe 超晶格外延', module: 'Superlattice', equipment: 'RPCVD epitaxy', params: '{nsheets} 层 SiGe/Si；sheet T {sheetT} nm；Gap {sheetGap} nm', purpose: '定义纳米片堆叠与沟道厚度。', control: '厚度、界面陡度、应变', mask: false, critical: true },
      { phase: 'substrate', name: 'Fin / 台面刻蚀', module: 'Fin', equipment: 'EUV litho + RIE', params: 'Sheet W {sheetW} nm；Pitch {sheetPitch} nm', purpose: '定义纳米片宽度与密度。', control: 'CD、侧壁垂直度、损伤', mask: true, critical: true },
      { phase: 'isolation', name: 'STI 与底部隔离', module: 'Isolation', equipment: 'HDP-CVD + CMP + etchback', params: 'STI 填充；底部隔离', purpose: '隔离相邻器件与衬底寄生。', control: '填充、CMP、隔离漏电', mask: true, critical: true },
      { phase: 'source_drain', name: 'Inner spacer 形成', module: 'Inner spacer', equipment: 'Selective SiGe etch + ALD SiN + etchback', params: 'Inner spacer 5–8 nm', purpose: '隔离栅与 S/D，降低寄生电容。', control: 'SiGe 横向刻蚀量、SiN 回填', mask: false, critical: true },
      { phase: 'source_drain', name: 'S/D 外延', module: 'S/D epi', equipment: 'Selective epi Si:P / SiGe:B', params: 'Epi 厚度 {sdEpi} nm', purpose: '形成低阻源漏与沟道应力。', control: '选择比、缺陷、掺杂', mask: true, critical: true },
      { phase: 'gate', name: 'Dummy gate 与 ILD', module: 'Gate', equipment: 'Poly/SiN + PECVD + CMP', params: 'Dummy gate；ILD CMP', purpose: '为替换金属栅与 channel release 提供平台。', control: '平坦化、CD', mask: true, critical: false },
      { phase: 'gate', name: 'Dummy gate 去除', module: 'RMG', equipment: 'Selective etch', params: '去除 dummy gate；暴露 SiGe/Si 叠层', purpose: '打开栅极区域。', control: '选择比、残留', mask: false, critical: true },
      { phase: 'gate', name: 'Channel release', module: 'Release', equipment: 'Selective SiGe etch', params: 'SiGe 横向去除；Si 片悬空', purpose: '释放纳米片，形成四面栅控。', control: '选择比、片弯曲、残留', mask: false, critical: true },
      { phase: 'gate', name: 'Gate-all-around 栅堆叠', module: 'Gate stack', equipment: 'ALD HfO₂ + TiN + W + CMP', params: '{gateStack}；EOT {eot} nm；环绕 {nsheets} 片', purpose: '形成四面栅控与目标 Vth。', control: 'EOT、覆盖、填充、Vth', mask: false, critical: true },
      { phase: 'contact', name: '接触与 BEOL', module: 'Contact/BEOL', equipment: 'Litho + RIE + W + Cu damascene', params: 'Contact CD 15–30 nm；M1 Cu', purpose: '连接 S/D/G 与互连。', control: '接触电阻、套刻、RC', mask: true, critical: true },
      { phase: 'test', name: 'WAT / 可靠性', module: 'Test', equipment: 'Parametric + HCI/TDDB', params: 'Vth/Ion/Ioff/SS/DIBL', purpose: '验证 GAA 工艺窗口与可靠性。', control: '统计、温度、失效判据', mask: false, critical: true }
    ],
    ldmos: [
      { phase: 'substrate', name: 'P 衬底与埋层', module: 'Substrate', equipment: 'Implant + drive-in', params: 'P-sub；N+ buried layer；{anneal}', purpose: '提供高压隔离与低阻电流路径。', control: '埋层剂量、结深、隔离', mask: true, critical: true },
      { phase: 'substrate', name: 'P 外延', module: 'Epi', equipment: 'RPCVD', params: 'P-epi 3–8 µm； doping 1e15 cm⁻³', purpose: '设定漂移区背景与击穿。', control: '厚度、掺杂、缺陷', mask: false, critical: true },
      { phase: 'isolation', name: 'STI / 场氧', module: 'Isolation', equipment: 'Litho + RIE + thermal oxidation', params: 'STI 300–500 nm；场氧', purpose: '隔离高压器件与低压逻辑。', control: '厚度、鸟嘴、击穿', mask: true, critical: true },
      { phase: 'gate', name: 'N-drift 注入', module: 'Drift', equipment: 'Ion implanter + drive-in', params: 'Nd {ndrift} cm⁻³；Ldrift {ldrift} µm', purpose: '承受高压；漂移区长度/掺杂决定 BV 与 Ron。', control: '剂量、结深、横向扩散', mask: true, critical: true },
      { phase: 'gate', name: 'P-body 注入', module: 'Body', equipment: 'Ion implanter', params: 'B 剂量 1e13–1e14 cm⁻²', purpose: '形成沟道与源体短接。', control: '结深、Vth、闩锁', mask: true, critical: true },
      { phase: 'gate', name: '厚栅氧与栅电极', module: 'Gate', equipment: 'Thermal oxidation + poly deposition + RIE', params: 'SiO₂ {eot} nm；Lg {lg} nm', purpose: '承受栅压；定义沟道长度。', control: '厚度、CD、栅氧完整性', mask: true, critical: true },
      { phase: 'source_drain', name: 'N+ 源漏注入', module: 'S/D', equipment: 'Ion implanter + RTA', params: 'As/P 1e15 cm⁻²；{anneal}', purpose: '形成低阻源漏与体接触。', control: '剂量、结深、接触电阻', mask: true, critical: true },
      { phase: 'contact', name: '接触与金属', module: 'BEOL', equipment: 'W plug + Al/Cu', params: 'Contact；M1 厚金属', purpose: '承载大电流；降低 Ron。', control: '电流密度、EM、热', mask: true, critical: true },
      { phase: 'test', name: 'BV / Ron / 可靠性', module: 'Test', equipment: 'High-voltage curve tracer + HTRB', params: 'BV {bv} V；Ron {ron} mΩ·mm²', purpose: '验证耐压、导通损耗与可靠性。', control: '温度、雪崩能量、长期漂移', mask: false, critical: true }
    ]
  };

  var GATE_METALS = {
    auto: { label: '按目标 Vth 反推', phiM: null, note: '用目标 Vth 反解 Φm，预测值与目标自洽但不独立。' },
    TiN: { label: 'TiN', phiM: 4.60, note: '常见功函数金属；Φm 为近似值。' },
    nplus: { label: 'n+ poly', phiM: 4.05, note: 'n+ 多晶硅，低功函数。' },
    pplus: { label: 'p+ poly', phiM: 5.10, note: 'p+ 多晶硅，高功函数。' },
    W: { label: 'W', phiM: 4.55, note: '钨金属栅。' },
    Al: { label: 'Al', phiM: 4.28, note: '铝栅，成熟工艺。' }
  };

  var DATA = {
    VERSION: '1.0.0',
    CHECKED_AT: CHECKED_AT,
    NODES: NODES,
    DEVICES: DEVICES,
    GATE_STACKS: GATE_STACKS,
    GATE_METALS: GATE_METALS,
    MATERIALS: MATERIALS,
    APPS: APPS,
    REFERENCES: REFERENCES,
    PHASES: PROCESS_PHASES,
    STEPS: STEPS,
    DEVICE_OPTIONS: [
      { id: 'auto', label: '自动识别' },
      { id: 'planar', label: '平面 MOSFET' },
      { id: 'finfet', label: 'FinFET' },
      { id: 'gaa', label: 'GAA 纳米片' },
      { id: 'ldmos', label: 'LDMOS 功率' }
    ],
    NODE_OPTIONS: ['180nm', '130nm', '90nm', '65nm', '45nm', '40nm', '28nm', '22nm', '16nm', '14nm', '10nm', '7nm', '5nm', '3nm', '2nm'],
    GATE_OPTIONS: [
      { id: 'auto', label: '自动' },
      { id: 'SiO2', label: 'SiO₂' },
      { id: 'SiON', label: 'SiON' },
      { id: 'HfO2', label: 'HfO₂' },
      { id: 'Al2O3', label: 'Al₂O₃' }
    ],
    GATE_METAL_OPTIONS: [
      { id: 'auto', label: '按目标 Vth 反推' },
      { id: 'TiN', label: 'TiN (4.60 eV)' },
      { id: 'nplus', label: 'n+ poly (4.05 eV)' },
      { id: 'pplus', label: 'p+ poly (5.10 eV)' },
      { id: 'W', label: 'W (4.55 eV)' },
      { id: 'Al', label: 'Al (4.28 eV)' }
    ]
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  root.ProcessData = DATA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
