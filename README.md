# ProcessScope / 工艺镜

**从器件指标到可解释的工艺剖面。** 一个本地运行的 **TCAD-lite** 概念工具：输入器件/功能目标，输出二维剖面、概念工艺流程、1D 掺杂剖面、解析 Id–Vg / Id–Vd / C–V，以及带明确边界的可信度评估。

> **Model v1.3**：1D 注入/扩散掺杂剖面、1D Poisson 预测 Vth（物理栅金属 Φm）、FinFET/GAA 一阶量子限制、源漏串联电阻、温度相关 Ioff、局部灵敏度与模型版本元数据。
>
> 这不是 Sentaurus/DEVSIM 的替代品，不求解 drift-diffusion/Poisson PDE，不输出可制造的 fab recipe。它用于概念评审、工艺/器件方案讨论和 TCAD 前端准备。

![7nm FinFET 概念剖面](reports/process/fig-cross-finfet.png)

## 快速开始

无需安装依赖、无需构建。

```powershell
# 方式一：直接打开
start process-scope/index.html

# 方式二：本地静态服务器（推荐）
python -m http.server 8124 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8124/process-scope/
```

## 输入

- 一段中文/英文器件描述，例如“7nm FinFET，Vdd 0.75V，Vth 0.25V，Ion 900 µA/µm，Ioff 10 nA/µm，EOT 0.9nm，Lg 7nm”。
- 或使用量化目标字段覆盖文本：Vdd、Vth、EOT、Lg、Ion、Ioff、BV、Ron、温度。
- 可选：器件类型（Planar / FinFET / GAA / LDMOS）、节点、栅介质、栅金属/Φm。

## 输出

1. **二维器件剖面**：层、材料、掺杂区、栅堆叠、STI、接触、关键尺寸；可导出 SVG/PNG。
2. **概念工艺流程**：9–15 步，包含模块、设备、参数、目的、控制点与关键/光刻标记。
3. **1D 掺杂剖面**：注入列表（species/energy/dose）+ 高斯 Rp/ΔRp + Arrhenius 扩散展宽；as-implanted / annealed 对比、xj、剂量回收率。
4. **电学特性**：解析 Id–Vg（对数）、Id–Vd（线性）、C–V、Vth/SS/DIBL/Ion/Ioff/Φm/Cox/Ron/BV，以及量子修正、串联电阻、GIDL 风险指标。
5. **预测 Vth**：Planar/LDMOS 可选物理栅金属，用 1D MOS Poisson（ψs=2φF）预测 Vth，并与目标 Vth 对比；FinFET/GAA 明确标为不适用。
6. **可信性**：模型保真度、输入完整度、内部一致性、校准证据、可追溯性；检查项、局部灵敏度与开放问题。
7. **导出**：Markdown、JSON、独立 HTML 报告、SVG、PNG。

## 模型 v1.3 的改进

- **工艺剖面**：1D 注入/扩散模型；显式给出注入 species/energy/dose、Rp/ΔRp、退火温度/时间、xj 与剂量回收率。
- **预测 Vth**：Planar/LDMOS 支持 TiN、n+ poly、p+ poly、W、Al 等物理 Φm；1D Poisson 在 ψs=2φF 处求 Vth，预测与目标差异进入检查项。
- **量子限制**：FinFET/GAA 增加一阶 `E1 ≈ 1.98/tbody² eV` 修正，`ΔVth,q = 0.5·E1`。
- **输运**：Ion 加入源漏串联电阻 `Rseries`，并对 Lg 引入弱依赖；Ioff 加入温度因子。
- **检查**：串联电阻、量子修正、注入峰值/固溶度、剂量回收、1D Poisson 预测 Vth。
- **灵敏度**：EOT/Lg/Vth/温度四个扰动，输出 ΔSS、ΔDIBL、ΔIon、ΔIoff、ΔΦm。
- **可追溯**：`model.version`、`model.calibration`、参数表与适用范围进入导出结果。

核心公式（详见 `process-scope/assets/process-engine.js`）：

- `Cox = εox / EOT`
- `Vth = Vfb + 2φF + γ√(2φF) + ΔVth,q`；物理 Φm 时由 1D Poisson 预测
- `SS = 60·(1 + Cd/Cox)·geom·(T/300)`
- `DIBL ∝ exp(−Lg/2λ)`
- `Ion0 = 0.26·lgFactor·Weff·vsat·Cox·(Vdd−Vth)`；`Ion = Ion0/(1+Ion0·Rseries/Vov)`
- `Ioff ≈ I0·10^(−(Vth−0.3)/SS)·10^(DIBL·Vdd/SS)·e^((T−300)/70)`
- `N(x)=Np·exp(−(x−Rp)²/2σ²)`；`σ²=ΔRp²+2Dt`
- `Ron ≈ 0.07·Ldrift/(qμNd·tdrift)`

## 器件模板

| 模板 | 节点 | 关键几何/工艺 |
|---|---|---|
| Planar MOSFET | 180–28nm | Lg、EOT、xj、STI、spacer、LDD/Halo、S/D 退火 |
| FinFET | 22–5nm | finW/finH/pitch、dummy gate、S/D epi、RMG |
| GAA Nanosheet | 5–2nm | sheetW/sheetT/gap/nsheets、inner spacer、channel release |
| LDMOS | 180–40nm | Ldrift/Nd/tdrift、埋层、场氧、P-body、BV/Ron |

## 验证

```powershell
node process-scope/tests/engine.test.js   # 25 个单元/回归测试
node process-scope/tests/eval.js          # 4 个案例 + 2 个压力案例
```

当前结果（2026-12-07，model v1.3）：

- 25/25 测试通过
- 4/4 器件识别、4/4 节点识别
- 24/24 预期剖面层命中
- 52 pass / 11 warn / 0 fail
- 平均可信度 **63.3/100**（概念级）
- 压力案例：7nm Planar → 归一 28nm、41/100；5V LDMOS → 55/100

## 可信性报告

完整报告：[`reports/ProcessScope-Credibility-Report.pdf`](reports/ProcessScope-Credibility-Report.pdf)

报告结论：**有条件可信**——适合概念评审、方案讨论、TCAD 前端；**不可直接流片**，不能替代 Sentaurus/DEVSIM，不能生成可制造 recipe。

报告覆盖：任务范围、GitHub 项目扫描、方法与公式、可信性框架、测试结果、局限与路线图。

## 目录

```
process-scope/
  index.html
  assets/
    process-data.js       # 器件/节点/工艺/金属/参考资料知识库
    process-engine.js     # 1D 工艺/1D Poisson/解析物理/检查/评分
    process-examples.js
    app.js                # UI、SVG 剖面、图表、导出
    styles.css
  tests/
    engine.test.js
    eval.js
reports/
  ProcessScope-Credibility-Report.pdf
  process/                 # 报告 HTML、插图、评估 JSON
```

## 参考项目

报告对以下项目做了 stars/license/可借鉴点/边界核对：

- [DEVSIM](https://github.com/devsim/devsim) — 有限体积 TCAD 器件求解器
- [SkyWater PDK](https://github.com/google/skywater-pdk) — 130nm 开放 PDK
- [PyTaurus](https://github.com/thomashirtz/pytaurus) — Sentaurus 自动化
- [devphys](https://github.com/joaln27/devphys) — Sky130 校准 TCAD
- [FerroX](https://github.com/AMReX-Microelectronics/FerroX) — 相场铁电器件
- [Semiconductor Device Modeling](https://github.com/LaelaZorana/semiconductor-device-modeling) — 解析器件模型
- [半导体器件虚拟仿真实验平台](https://github.com/samaLin/Semiconductor-Device-Virtual-Simulation-Experiment-Platform) — 教学仿真
- [FoMpy](https://github.com/gabrielesp/FoMpy) — TCAD 指标提取

引用这些项目不代表复制其代码或模型；只借鉴分层、接口与验证思路。

## 说明

- 本仓库未声明开源许可证；引用项目遵循各自许可证。
- 所有器件结构、工艺步骤、曲线与指标均为概念级/解析级结果，必须由目标工艺/器件专家复核，并用独立 TCAD 或硅数据校准后才可用于工程决策。
