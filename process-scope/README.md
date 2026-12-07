# ProcessScope / 工艺镜

**从器件指标到可解释的工艺剖面。** 一个本地运行的 TCAD-lite 概念工具：输入器件/功能目标，输出二维剖面、概念工艺流程、掺杂剖面、解析 Id–Vg / Id–Vd / C–V，以及带明确边界的可信度评估。

> **Model v1.3**：1D 注入/扩散掺杂剖面、1D Poisson 预测 Vth（物理栅金属 Φm）、FinFET/GAA 一阶量子限制、源漏串联电阻、温度相关 Ioff、局部灵敏度与模型版本元数据。
>
> 这不是 Sentaurus/DEVSIM 的替代品，不求解 drift-diffusion/Poisson PDE，不输出可制造的 fab recipe。它用于概念评审、工艺/器件方案讨论和 TCAD 前端准备。

## 快速开始

无需安装依赖、无需构建。

```powershell
# 方式一：直接打开
start index.html

# 方式二：本地静态服务器（推荐，避免个别浏览器的 file:// 限制）
python -m http.server 8124 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8124
```

## 输入

- 一段中文/英文器件描述，例如“7nm FinFET，Vdd 0.75V，Vth 0.25V，Ion 900 µA/µm，Ioff 10 nA/µm，EOT 0.9nm，Lg 7nm”。
- 或使用量化目标字段覆盖文本：Vdd、Vth、EOT、Lg、Ion、Ioff、BV、Ron、温度。
- 可选：器件类型（Planar / FinFET / GAA / LDMOS）、节点、栅介质。

## 输出

1. **二维器件剖面**：层、材料、掺杂区、栅堆叠、STI、接触、关键尺寸；可导出 SVG/PNG。
2. **概念工艺流程**：9–15 步，包含模块、设备、参数、目的、控制点与关键/光刻标记。
3. **掺杂剖面**：每个器件模板的 1D 注入（species/energy/dose）+ Arrhenius 退火扩散展宽；as-implanted / annealed 对比。
4. **电学特性**：解析 Id–Vg（对数）、Id–Vd（线性）、C–V、Vth/SS/DIBL/Ion/Ioff/Φm/Cox/Ron/BV。
5. **可信性**：模型保真度、输入完整度、内部一致性、校准证据、可追溯性；检查项与开放问题。
6. **导出**：Markdown、JSON、独立 HTML 报告、SVG、PNG。

## 四个器件模板

| 模板 | 节点 | 关键几何/工艺 |
|---|---|---|
| Planar MOSFET | 180–28nm | Lg、EOT、xj、STI、spacer、LDD/Halo、S/D 退火 |
| FinFET | 22–5nm | finW/finH/pitch、dummy gate、S/D epi、RMG |
| GAA Nanosheet | 5–2nm | sheetW/sheetT/gap/nsheets、inner spacer、channel release |
| LDMOS | 180–40nm | Ldrift/Nd/tdrift、埋层、场氧、P-body、BV/Ron |

## 模型与边界

核心方程（详见 `assets/process-engine.js`）：

- `Cox = εox / EOT`
- `Vth = Vfb + 2φF + γ√(2φF) + ΔVth,quantum`；可选物理栅金属 Φm 做 1D Poisson 预测，auto 模式由目标 Vth 反推 Φm
- `SS = 60·(1 + Cd/Cox)·geom·(T/300)`
- `DIBL ∝ exp(−Lg/2λ)`
- `Ion0 = 0.26·lgFactor·Weff·vsat·Cox·(Vdd−Vth)`；`lgFactor=(10/(Lg+3))^0.15`，`Ion = Ion0/(1+Ion0·Rseries/Vov)`
- `Ioff ≈ I0·10^(−(Vth−0.3)/SS)·10^(DIBL·Vdd/SS)·e^((T−300)/70)`
- `N(x)=Np·exp(−(x−Rp)²/2σ²)`；`σ²=ΔRp²+2Dt`（1D 注入 + 退火扩散）
- `Ron ≈ 0.07·Ldrift/(qμNd·tdrift)`

**明确不包含**：2D/3D PDE 求解、自洽量子/自热、GIDL/BTBT、统计变异、应力/应变、光刻/刻蚀/沉积 PDE、PDK 校准、硅数据校准。1D Poisson 只用于 Planar/LDMOS 的 Vth 诊断。

## 测试与评估

```powershell
node tests/engine.test.js   # 28 个单元/回归测试
node tests/eval.js          # 4 个案例 + 2 个压力案例，输出 JSON
```

当前结果（2026-12-07，model v1.3）：

- 28/28 测试通过
- 4/4 器件识别、4/4 节点识别
- 24/24 预期剖面层命中
- 52 pass / 11 warn / 0 fail
- 平均可信度 63.3/100（概念级）
- 压力案例：7nm Planar → 归一 28nm、41/100；5V LDMOS → 55/100

## 文件结构

```
process-scope/
  index.html
  assets/
    process-data.js       # 器件/节点/工艺/参考资料知识库
    process-engine.js     # 解析、剖面、工艺、解析物理、检查、评分
    process-examples.js   # 4 个示例
    app.js                # UI、SVG 剖面、图表、导出
    styles.css
  tests/
    engine.test.js
    eval.js
```

## 参考资料（GitHub）

- DEVSIM — https://github.com/devsim/devsim
- SkyWater PDK — https://github.com/google/skywater-pdk
- PyTaurus — https://github.com/thomashirtz/pytaurus
- devphys — https://github.com/joaln27/devphys
- FerroX — https://github.com/AMReX-Microelectronics/FerroX
- Semiconductor Device Modeling — https://github.com/LaelaZorana/semiconductor-device-modeling
- 半导体器件虚拟仿真实验平台 — https://github.com/samaLin/Semiconductor-Device-Virtual-Simulation-Experiment-Platform
- FoMpy — https://github.com/gabrielesp/FoMpy

Stars/许可证数据截至 2026-12-07；引用不等于复制代码，详见报告。

## 可信性报告

`../reports/ProcessScope-Credibility-Report.pdf`

报告说明：为什么做 TCAD-lite、GitHub 现有工作、模型公式、验证结果、局限与路线图。结论是**有条件可信**（概念评审/方案讨论），**不可直接流片**。
