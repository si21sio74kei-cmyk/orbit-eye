# 轨道之眼 · OrbitEye — 太空遥测与 3D 全球轨道态势平台

> **"立足地球，仰望星空 — 实时太空遥测 · 3D 全息全球态势沙盘 · 手势交互太阳系与深空"**

![Python](https://img.shields.io/badge/python-3.9+-blue.svg)
![Three.js](https://img.shields.io/badge/3D-Three.js_r128-6cb6e8.svg)
![MediaPipe](https://img.shields.io/badge/Gesture-MediaPipe_Hands-4fd1a5.svg)
![Vercel](https://img.shields.io/badge/Deploy-Vercel_Serverless-black.svg)
![Version](https://img.shields.io/badge/version-2.0-blue.svg)

---

## 快速启动（一键演示）

```bash
pip install -r requirements.txt
python Space_Data_Center.py
# 打开首页仪表盘与全球轨道态势：http://127.0.0.1:5500
# 直接打开太阳系与深空手势页：http://127.0.0.1:5500/solar
```

- **零配置运行**：API Key 优先读取环境变量 / `.env`（见 `.env.example`），未配置时自动使用演示密钥或内置离线数据。
- **全离线兜底**：任意外部 API（NASA / NOAA / CelesTrak / Open-Meteo）超时或断网时自动回退到本地真实编目/估算数据，前端按数据源诚实标注（`实时 / 归档 / 推算 / 演示`），演示永不白屏。
- **Vercel 开箱部署**：已内置 `api/index.py`、`vercel.json`、`.vercelignore`、只读文件系统 `/tmp` 缓存适配与静态资源 CDN 缓存头。

---

## 三大核心模块

### 1. 遥测仪表盘（Page 0 · `DS` / 快捷键 `1`）
- **态势快捷指令条**：顶部 4 栏一键直达「3D 全球轨道态势（实时在轨卫星总数）」「双点测距与卫星链路」「航天物理计算器」与「太阳系深空沙盘」。
- **焦点 3D 地球 + ISS 实时追踪**：本地 2K NASA 贴图（颜色/法线/高光/云层）+ 浏览器/IP 自动观测点定位 + 大圆通信弧线 + 一键展开全息态势沙盘。
- **三大专项工作区（11 个遥测面板）**：
  - `环境与观测`：全球 26 城气象与 AQI、太阳风暴与近地小行星（NEO）、观星评分与 6 周月面照度曲线；
  - `深空图鉴`：NASA 每日天文图（APOD）、地球/火星/月球天体影像、火星好奇号天气、系外行星档案；
  - `任务与资讯`：SpaceX 与全球即将发射任务、全球航天新闻头条。

### 2. 3D 全球轨道态势沙盘（Page 2 · `GL` / 快捷键 `3`）
- **三视图全息地球**：自定义 GLSL Shader 实时渲染「全息经纬网格（含 3D 测地线壳 + 雷达扫描波）/ 矢量国界 / 写实地球」一键切换，按当前 UTC 实时计算太阳直射点与昼夜晨昏线。
- **176 国离线矢量边界与航天态势档案**：内置 170 KB 离线球面国界矢量，支持悬停高亮、点击聚焦与国家/发射场/空间站速搜；右侧抽屉聚合展示 CelesTrak SATCAT 真实各国在轨活跃卫星数与全球排名、航天机构、测控站、当地时间、实时天气及 ISS 直线距离。
- **多轨道卫星群 & 18 座全球发射场**：实时渲染多类在轨卫星点并高亮 **ISS（51.6° 轨道环）**与 **中国空间站·天宫 CSS（41.5° 轨道环）**，支持按「全部 / 空间站 / 星链 / 气象导航」筛选；文昌、酒泉、肯尼迪、Starbase、拜科努尔、库鲁等 18 座发射场以 3D 脉冲光柱呈现。
- **三大实用工具**：
  - **ISS / 天宫双站肉眼可见过境雷达**：点击任意国家、发射场或地球表面坐标设为虚拟观测站，绘出 1,500 km 球面覆盖锥，结合太阳高度角与地影圆柱体模型标注「肉眼可见」窗口，支持一键复制观测计划；
  - **球面双点测距与光速/卫星链路延迟器**：地球任选 A/B 两点绘制立体大圆航线，实时对比真空光速、海底光纤、LEO 星链（550 km）与 GEO 同步星（35,786 km）往返延迟 RTT；
  - **航天物理与轨道动力学计算器**：滑动轨道高度（200–36,000 km）实时套用开普勒第三定律计算周期、圆轨道速度、逃逸速度与地面覆盖半径，并联动 3D 地球外的轨道预览环；附带深空光行时与太阳系行星重力换算。
- **大屏演示控制**：底栏内置「巡航」自动匀速自转与「归位」一键复位视角。

### 3. 太阳系与深空手势 3D 页（Page 1 · `SS` / `/solar`）
- **真实开普勒轨道与 GLSL 行星着色器**：9 大天体按 NASA 半长轴推导公转角速度，含 8,192 粒子小行星带、土星环、日冕等离子体场与流星雨。
- **程序化电影级深空两站**：
  - **M87\* 黑洞**：广义相对论测地线光线偏折 raymarch（螺旋极坐标吸积盘、近视界高精度自然光子环、相对论多普勒色移与背景爱因斯坦弧）；
  - **创生之柱（M16）**：96 步体积光 raymarch + 3 点自阴影 + IGN 去噪抖动 + 菲涅耳电离金边与柱顶原恒星暖红外微光。
- **MediaPipe 手势 + 键鼠双模交互**：支持真实摄像头手势自适应防抖滤波（握拳拉近、张手拉远与转星、捏合开信息卡、双指部署地球卫星网、单指边缘切站），无摄像头时支持鼠标拖拽旋转、滚轮缩放/深空推近与键盘方向键切星。

---

## 快捷键

| 按键 | 功能 |
|---|---|
| `1` / `2` / `3` | 切换遥测仪表盘 / 太阳系入口 / 3D 全球轨道态势 |
| `Esc` | 关闭当前搜索下拉、退出标定/测距或收起抽屉 |
| `←` / `→`（`/solar` 页） | 切换太阳系行星与深空天体（创生之柱 / M87\* 黑洞） |

---

## 核心 API 端点

| 端点 | 说明 |
|---|---|
| `GET /` · `GET /solar` | 主多页应用 / 太阳系与深空 3D 独立页 |
| `GET /api/space/iss` | ISS 实时坐标、与观测点距离及过境预测 |
| `GET /api/space/pass-predict?lat=&lon=&target=iss\|css` | 全球任意坐标 ISS / 天宫双站过境与肉眼可见判定 |
| `GET /api/space/country-profile?code=CN` | 国家航天态势档案（SATCAT 卫星数 + 发射场 + 实时气象） |
| `GET /api/space/launch-sites` | 全球 18 座主要航天发射场坐标与规格 |
| `GET /api/space/global-cities` | 全球 20 城实时昼夜与观星指数信标 |
| `GET /api/space/satellites` · `GET /api/space/tle` | CelesTrak SATCAT 权威国别编目与多星轨道 TLE |
| `GET /api/space/weather?city=` | 全球 26 城天气与 AQI（Open-Meteo + 兜底） |
| `GET /api/space/solar-storm` · `GET /api/space/neo` | NOAA/NASA 太阳风暴与近地小行星监测 |
| `GET /api/space/apod` · `GET /api/space/space-body` | NASA 每日天文图与地/火/月天体影像 |
| `GET /api/space/mars-weather` · `GET /api/space/exoplanets` | 火星地表气象与系外行星档案 |
| `GET /api/space/launches` · `GET /api/space/news` | 全球航天发射日程与新闻 |
| `GET /api/space/observing` · `GET /api/space/moon-calendar` | 观星条件评分与未来 6 周月相月历 |
| `GET /api/space/planet-info?planet=` · `GET /api/space/health` | 行星物理资料与系统健康状态 |

---

## 项目结构

```text
orbit-eye/
  Space_Data_Center.py          Flask 主服务（26+ API、离线兜底、Vercel 只读缓存与 CDN 头）
  api/index.py                  Vercel Serverless WSGI 入口
  vercel.json                   Vercel 路由重写与函数超时配置
  .vercelignore                 Vercel 部署瘦身排除清单
  .gitignore                    Git 上传排除清单（排除 .venv/.workbuddy/缓存/问题清单等）
  .satcat_owners.json           离线 SATCAT 国别卫星数基准缓存（2 KB）
  requirements.txt              Python 依赖（Flask / flask-cors / requests）
  web/
    dashboard.html              主多页前端（DS 遥测 / SS 入口 / GL 全球轨道态势）
    solar-system.html           太阳系与深空 3D 手势交互页
    static/
      css/                      datav.css · globe.css · solar.css · tailwind-lite.css
      js/                       dashboard.js · tactical_globe.js · solar.js · deep_space.js · planet_shaders.js
      data/                     world-countries.json (176国矢量) · space_profiles.json (28国/18发射场)
      textures/                 NASA 2K 地球与行星贴图（14 张）
```

---

## 技术栈与开发者

- **技术栈**：Python (Flask) + HTML/CSS/Vanilla JS (Three.js r128, GLSL, MediaPipe Hands) + NASA / NOAA / CelesTrak / Open-Meteo / SpaceDevs APIs
- **跨端适配**：已通过桌面（1440×900）、笔记本（1280×800）、平板（834×1112）与手机（390×844）全四端布局验收
- **版本**：v2.0（高中计算机科学期末项目）
