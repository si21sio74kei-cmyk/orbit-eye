/* ═══════════════════════════════════════════════════════════════
   OrbitEye · Tactical Globe Engine (pg-2)
   3D Holographic Mesh Earth · 176 Countries · Real-Time Satellites
   Launch Sites · UTC Day/Night Terminator · Custom ISS Pass Radar
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const API_BASE = (location.protocol === 'file:') ? 'http://127.0.0.1:5500/api/space' : '/api/space';
  const EARTH_R = 2.0;
  const EARTH_KM = 6371.0;
  const COVERAGE_KM = 1500.0;
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const d = document.createElement('div');
    d.textContent = String(v);
    return d.innerHTML;
  };

  // 与 dashboard.js / Three.js 纹理 UV 完全一致的球面坐标转换
  function latLonToVec3(lat, lon, r) {
    const phi = (90 - lat) * DEG2RAD;
    const theta = (lon + 180) * DEG2RAD;
    const sp = Math.sin(phi);
    return new THREE.Vector3(
      -r * sp * Math.cos(theta),
      r * Math.cos(phi),
      r * sp * Math.sin(theta)
    );
  }

  function vec3ToLatLon(v) {
    const n = v.clone().normalize();
    const lat = Math.asin(THREE.MathUtils.clamp(n.y, -1, 1)) * RAD2DEG;
    let theta = Math.atan2(n.z, -n.x);
    if (theta < 0) theta += Math.PI * 2;
    const lon = theta * RAD2DEG - 180;
    return { lat, lon };
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const dLat = (lat2 - lat1) * DEG2RAD;
    const dLon = (lon2 - lon1) * DEG2RAD;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  // 根据当前 UTC 计算太阳直射点（赤纬 + 太阳经度）
  function computeSubsolarPoint(date) {
    const d = date || new Date();
    const start = Date.UTC(d.getUTCFullYear(), 0, 0);
    const dayOfYear = (d.getTime() - start) / 86400000;
    // 太阳赤纬近似（±23.44°）
    const dec = -23.44 * Math.cos((2 * Math.PI / 365.24) * (dayOfYear + 10));
    const utcHours = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
    // 12:00 UTC 太阳直射 0° 经线，每小时西移 15°
    let sunLon = (12 - utcHours) * 15;
    while (sunLon > 180) sunLon -= 360;
    while (sunLon < -180) sunLon += 360;
    return { lat: dec, lon: sunLon };
  }

  // 射线法判断点是否在多边形内（含跨日期变更线防护）
  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (Math.abs(xi - xj) > 180) continue; // 避免跨 ±180° 伪边
      const intersect = ((yi > lat) !== (yj > lat)) &&
        (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // 球面大圆弧点列（可抬升高度）
  function greatCircleArc(lat1, lon1, lat2, lon2, baseR, lift, segs) {
    const a = latLonToVec3(lat1, lon1, 1).normalize();
    const b = latLonToVec3(lat2, lon2, 1).normalize();
    const dot = THREE.MathUtils.clamp(a.dot(b), -1, 1);
    const omega = Math.acos(dot);
    const pts = [];
    if (omega < 1e-4) {
      return [a.clone().multiplyScalar(baseR), b.clone().multiplyScalar(baseR)];
    }
    const so = Math.sin(omega);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = a.clone().multiplyScalar(Math.sin((1 - t) * omega) / so)
        .add(b.clone().multiplyScalar(Math.sin(t * omega) / so)).normalize();
      const arch = Math.sin(Math.PI * t) * lift * Math.min(1, omega / 1.2);
      pts.push(p.multiplyScalar(baseR + arch));
    }
    return pts;
  }

  // 构造球面边界线段几何体（多边形外环）
  function buildBordersGeometry(rings, radius) {
    const positions = [];
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let i = 0; i < ring.length - 1; i++) {
        const p1 = ring[i], p2 = ring[i + 1];
        if (Math.abs(p1[0] - p2[0]) > 160) continue;
        const v1 = latLonToVec3(p1[1], p1[0], radius);
        const v2 = latLonToVec3(p2[1], p2[0], radius);
        positions.push(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }

  // 在球面 (lat, lon) 周围构造指定半径（km）的球面圆环
  function buildSphericalCapRing(lat, lon, kmRadius, sphereR, segs) {
    const center = latLonToVec3(lat, lon, 1).normalize();
    const upRef = Math.abs(center.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const tangent1 = new THREE.Vector3().crossVectors(upRef, center).normalize();
    const tangent2 = new THREE.Vector3().crossVectors(center, tangent1).normalize();
    const ang = kmRadius / EARTH_KM;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const dir = center.clone().multiplyScalar(ca)
        .add(tangent1.clone().multiplyScalar(sa * Math.cos(a)))
        .add(tangent2.clone().multiplyScalar(sa * Math.sin(a)))
        .normalize();
      pts.push(dir.multiplyScalar(sphereR));
    }
    return pts;
  }

  // 解析 TLE 第 2 行开普勒要素
  function parseTLEOrbital(sat) {
    const name = (sat.name || '').trim();
    const l2 = sat.tle2 || '';
    let inc = 53.0, raan = Math.random() * 360, ma = Math.random() * 360, mm = 15.0;
    if (l2.length >= 63) {
      const pInc = parseFloat(l2.slice(8, 16));
      const pRaan = parseFloat(l2.slice(17, 25));
      const pMa = parseFloat(l2.slice(43, 51));
      const pMm = parseFloat(l2.slice(52, 63));
      if (isFinite(pInc)) inc = pInc;
      if (isFinite(pRaan)) raan = pRaan;
      if (isFinite(pMa)) ma = pMa;
      if (isFinite(pMm) && pMm > 0.5) mm = pMm;
    }
    // 由平均运动 (rev/day) 反推轨道半长轴 (km) -> 渲染高度
    const nRadSec = (mm * 2 * Math.PI) / 86400;
    const mu = 398600.4418;
    const aKm = Math.cbrt(mu / (nRadSec * nRadSec));
    const altKm = Math.max(220, Math.min(36500, aKm - EARTH_KM));
    // 非线性高度映射：LEO 紧凑贴球，MEO/GEO 舒展不飞出视野
    const rScale = EARTH_R + 0.08 + Math.min(0.85, Math.pow(altKm / 420, 0.42) * 0.14);

    const upper = name.toUpperCase();
    let cat = 'other';
    if (upper.includes('ISS') || upper.includes('ZARYA') || upper.includes('CSS') || upper.includes('TIANHE') || upper.includes('TIANGONG')) {
      cat = 'stations';
    } else if (upper.includes('STARLINK') || upper.includes('ONEWEB')) {
      cat = 'starlink';
    } else if (upper.includes('NOAA') || upper.includes('METEOR') || upper.includes('FENGYUN') ||
               upper.includes('GPS') || upper.includes('BEIDOU') || upper.includes('GALILEO') ||
               upper.includes('GLONASS') || upper.includes('COSMOS') || upper.includes('GOES')) {
      cat = 'weather_nav';
    }

    return {
      name,
      cat,
      incRad: inc * DEG2RAD,
      raanRad: raan * DEG2RAD,
      maRad: ma * DEG2RAD,
      angVelRadSec: (mm * 2 * Math.PI) / 86400,
      altKm: Math.round(altKm),
      incDeg: +inc.toFixed(1),
      r: rScale,
    };
  }

  // 计算开普勒圆轨道在 tSec 后的 3D 位置（地固参考系近似）
  function satPositionAt(el, elapsedSec, outVec) {
    // 加速 12x 仅用于卫星云肉眼可见的缓慢移动；ISS 另由真实坐标校准
    const u = el.maRad + el.angVelRadSec * elapsedSec * 12.0;
    const cu = Math.cos(u), su = Math.sin(u);
    const ci = Math.cos(el.incRad), si = Math.sin(el.incRad);
    const cr = Math.cos(el.raanRad - elapsedSec * 0.0005);
    const sr = Math.sin(el.raanRad - elapsedSec * 0.0005);
    const xEci = (cr * cu - sr * su * ci);
    const yEci = (sr * cu + cr * su * ci);
    const zEci = (su * si);
    // 映射到 Three.js Y-up 坐标系
    outVec.set(-xEci * el.r, zEci * el.r, yEci * el.r);
    return outVec;
  }

  // ── 状态容器 ──
  const state = {
    mounted: false,
    active: false,
    viewMode: 'mesh',        // 'mesh' | 'vector' | 'photo'
    satFilter: 'all',        // 'all' | 'stations' | 'starlink' | 'weather_nav'
    passTarget: 'iss',       // 'iss' | 'css'
    pickObserverMode: false,
    measureMode: false,
    measurePts: [],          // [{ name, lat, lon }, ...]
    calcMode: false,
    layers: {
      satellites: true,
      sites: true,
      dayNight: true,
      cities: true,
      radar: true,
    },
    countries: [],
    countryByCode: new Map(),
    satcatMap: new Map(),
    satcatTotal: 17493,
    satcatSource: 'celestrak-satcat',
    launchSites: [],
    cities: [],
    sats: [],
    tleSource: 'local',
    iss: { lat: 22.2, lon: 113.5, source: 'local' },
    css: { lat: 34.0, lon: 108.0, altKm: 392, incDeg: 41.5 },
    observer: { name: '澳门（默认）', lat: 22.1989, lon: 113.5491 },
    hoveredCountry: null,
    selectedCountry: null,
    selectedTarget: null,    // { kind: 'country'|'site'|'station'|'city'|'observer', ... }
    railTab: 'countries',    // 'countries' | 'sites'
    railCollapsed: false,
    flyAnim: null,
    clockTimer: null,
    issTimer: null,
    startTs: performance.now(),
  };

  // Three.js 对象句柄
  let scene, camera, renderer, controls;
  let earthHoloMesh, holoUniforms, geoWireMesh, photoEarthMesh, photoCloudsMesh, sunLight;
  let bordersGroup, allBordersLine, hoverBorderLine, selectBorderLine, reticleRing;
  let satPoints, satGeo, satColors, issGroup, issRing, cssGroup, cssRing;
  let sitesGroup, siteHitMeshes = [], sitePulseRings = [];
  let citiesGroup, cityHitMeshes = [];
  let observerGroup, observerConeGroup, issArcMesh;
  let measureGroup, calcOrbitRing;
  let raycaster, pointerDownPos = null;
  let animId = null;

  const prefersReducedMotion = () =>
    !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ── 1. 初始化 Three.js 全息地球场景 ──
  function initThree() {
    const wrap = document.getElementById('tg-canvas-wrap');
    if (!wrap) return;
    const W = wrap.clientWidth || window.innerWidth - 62;
    const H = wrap.clientHeight || window.innerHeight;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 200);
    // 默认对准亚太/中国区域
    camera.position.copy(latLonToVec3(26, 108, 6.2));

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    wrap.innerHTML = '';
    wrap.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 2.85;
    controls.maxDistance = 10.5;
    controls.rotateSpeed = 0.65;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 0.55;
    controls.target.set(0, 0, 0);

    raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 0.08;

    // 稀疏深空星场背景
    const starCount = 1100;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 28 + Math.random() * 42;
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      starPos[i * 3] = r * s * Math.cos(a);
      starPos[i * 3 + 1] = r * u;
      starPos[i * 3 + 2] = r * s * Math.sin(a);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x8cc8ef, size: 0.085, transparent: true, opacity: 0.42, depthWrite: false });
    scene.add(new THREE.Points(starGeo, starMat));

    // 光源（供写实模式使用）
    scene.add(new THREE.AmbientLight(0x3a5270, 0.72));
    sunLight = new THREE.DirectionalLight(0xf6fbff, 2.1);
    scene.add(sunLight);

    // A) 全息网格 / 矢量国界核心球（自定义 GLSL 着色器）
    const sunPt = computeSubsolarPoint();
    const sunVec = latLonToVec3(sunPt.lat, sunPt.lon, 1).normalize();
    holoUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunVec },
      uDayNight: { value: 1.0 },
      uScanOn: { value: 1.0 },
      uMode: { value: 0.0 }, // 0 = mesh, 1 = vector
    };

    const holoMat = new THREE.ShaderMaterial({
      uniforms: holoUniforms,
      vertexShader: `
        varying vec3 vLocal;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          vLocal = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform float uDayNight;
        uniform float uScanOn;
        uniform float uMode;
        varying vec3 vLocal;
        varying vec3 vNormalW;
        varying vec3 vViewDir;

        const float PI = 3.14159265359;

        void main() {
          vec3 p = normalize(vLocal);
          float lat = asin(clamp(p.y, -1.0, 1.0)) * 57.29578;
          float lon = atan(p.z, -p.x) * 57.29578;

          // 经纬网线（mesh: 15°主网 + 5°辅网；vector: 30°极淡参考线）
          float majorStep = mix(15.0, 30.0, uMode);
          float dLatMaj = abs(fract(lat / majorStep + 0.5) - 0.5) * majorStep;
          float dLonMaj = abs(fract(lon / majorStep + 0.5) - 0.5) * majorStep * max(0.22, cos(lat * 0.017453));
          float majLine = 1.0 - smoothstep(0.10, 0.34, min(dLatMaj, dLonMaj));

          float dLatMin = abs(fract(lat / 5.0 + 0.5) - 0.5) * 5.0;
          float dLonMin = abs(fract(lon / 5.0 + 0.5) - 0.5) * 5.0 * max(0.25, cos(lat * 0.017453));
          float minLine = (1.0 - smoothstep(0.05, 0.16, min(dLatMin, dLonMin))) * (1.0 - uMode);

          // 极点纬度基准圈（赤道、回归线）
          float eqLine = 1.0 - smoothstep(0.08, 0.28, abs(lat));

          // 昼夜晨昏线
          float ndl = dot(normalize(vNormalW), normalize(uSunDir));
          float dayFactor = smoothstep(-0.14, 0.16, ndl);
          float twilight = exp(-abs(ndl) * 20.0);

          // 基础海洋底色（克制深观测蓝灰）
          vec3 nightCol = mix(vec3(0.018, 0.036, 0.068), vec3(0.022, 0.038, 0.062), uMode);
          vec3 dayCol   = mix(vec3(0.044, 0.095, 0.165), vec3(0.040, 0.072, 0.118), uMode);
          vec3 col = mix(dayCol, mix(nightCol, dayCol, dayFactor), uDayNight);

          // 网格叠色
          vec3 gridCol = vec3(0.42, 0.71, 0.91);
          col += gridCol * (majLine * mix(0.24, 0.09, uMode) + minLine * 0.055 + eqLine * 0.18);

          // 晨昏分界细光带
          if (uDayNight > 0.5) {
            col += vec3(0.54, 0.80, 0.96) * twilight * 0.22;
          }

          // 雷达扫描波（南北向极简细环扫过）
          if (uScanOn > 0.5) {
            float sweepLat = 90.0 - mod(uTime * 22.0, 210.0);
            float distSweep = lat - sweepLat;
            float ring = exp(-abs(distSweep) * 0.95) * step(-24.0, distSweep);
            float trail = smoothstep(26.0, 0.0, distSweep) * step(0.0, distSweep) * 0.10;
            col += vec3(0.42, 0.76, 0.96) * (ring * 0.34 + trail);
          }

          // 菲涅耳大气边缘柔光
          float fres = pow(1.0 - clamp(dot(normalize(vNormalW), normalize(vViewDir)), 0.0, 1.0), 3.1);
          col += vec3(0.42, 0.72, 0.92) * fres * 0.45;

          gl_FragColor = vec4(col, 0.98);
        }
      `,
      transparent: false,
    });
    earthHoloMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 96, 64), holoMat);
    scene.add(earthHoloMesh);

    // 外层极轻测地线 3D 网格壳（仅 mesh 模式开启，强化 3D 网格体量感）
    const geoWireMat = new THREE.MeshBasicMaterial({
      color: 0x6cb6e8,
      wireframe: true,
      transparent: true,
      opacity: 0.075,
      depthWrite: false,
    });
    geoWireMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(EARTH_R + 0.005, 3), geoWireMat);
    scene.add(geoWireMesh);

    // 外层大气光晕壳
    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float rim = pow(clamp(0.72 - dot(normalize(vN), normalize(vV)), 0.0, 1.0), 3.4);
          gl_FragColor = vec4(0.42, 0.71, 0.91, rim * 0.48);
        }
      `,
      side: THREE.FrontSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(EARTH_R * 1.045, 64, 48), atmosMat));

    // B) 写实地球球体（复用本地 2K NASA 纹理，photo 模式可见）
    const tl = new THREE.TextureLoader();
    const photoMat = new THREE.MeshPhongMaterial({ color: 0x224466, shininess: 16, specular: 0x3b5c7a });
    photoEarthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 64, 64), photoMat);
    photoEarthMesh.visible = false;
    scene.add(photoEarthMesh);
    tl.load('/static/textures/earth_atmos_2048.jpg', (t) => { photoMat.map = t; photoMat.color.set(0xffffff); photoMat.needsUpdate = true; });
    tl.load('/static/textures/earth_normal_2048.jpg', (t) => { photoMat.normalMap = t; photoMat.normalScale = new THREE.Vector2(0.8, 0.8); photoMat.needsUpdate = true; });
    tl.load('/static/textures/earth_specular_2048.jpg', (t) => { photoMat.specularMap = t; photoMat.needsUpdate = true; });

    const cloudMat = new THREE.MeshPhongMaterial({ transparent: true, opacity: 0.36, depthWrite: false });
    photoCloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R + 0.015, 64, 48), cloudMat);
    photoCloudsMesh.visible = false;
    scene.add(photoCloudsMesh);
    tl.load('/static/textures/earth_clouds_1024.png', (t) => { cloudMat.map = t; cloudMat.needsUpdate = true; });

    // C) 国界线容器
    bordersGroup = new THREE.Group();
    scene.add(bordersGroup);

    // 锁定准星环（贴合所选国家/目标中心点）
    const rPts = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      rPts.push(new THREE.Vector3(Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0));
    }
    const rGeo = new THREE.BufferGeometry().setFromPoints(rPts);
    reticleRing = new THREE.LineLoop(rGeo, new THREE.LineBasicMaterial({ color: 0xb8e8ff, transparent: true, opacity: 0.92 }));
    reticleRing.visible = false;
    scene.add(reticleRing);

    // D) 发射场、城市、观测点、ISS 与轨道容器
    sitesGroup = new THREE.Group();
    scene.add(sitesGroup);

    citiesGroup = new THREE.Group();
    scene.add(citiesGroup);

    observerGroup = new THREE.Group();
    scene.add(observerGroup);

    observerConeGroup = new THREE.Group();
    scene.add(observerConeGroup);

    issArcMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.82 })
    );
    scene.add(issArcMesh);

    // 实用工具图层：双点测距大圆弧组 + 轨道动力学实时预览环
    measureGroup = new THREE.Group();
    scene.add(measureGroup);

    calcOrbitRing = buildOrbitRing(28.5, 20, EARTH_R + 0.14, 0x9bd7f5, 0.72);
    calcOrbitRing.visible = false;
    scene.add(calcOrbitRing);

    initTrackedStations();
    updateSunDirection();
    bindCanvasEvents(wrap);

    window.addEventListener('resize', handleResize);
  }

  function initTrackedStations() {
    // ISS 标志点 + 51.6° 倾角轨道环
    issGroup = new THREE.Group();
    const issCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x4fd1a5 })
    );
    const issHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.052, 0.066, 24),
      new THREE.MeshBasicMaterial({ color: 0x4fd1a5, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    issCore.userData = { hitKind: 'station', stationId: 'ISS' };
    issGroup.add(issCore, issHalo);
    issGroup.userData = { halo: issHalo };
    scene.add(issGroup);

    issRing = buildOrbitRing(51.6, 0, EARTH_R + 0.14, 0x4fd1a5, 0.34);
    scene.add(issRing);

    // CSS 中国空间站（天宫）标志点 + 41.5° 倾角轨道环
    cssGroup = new THREE.Group();
    const cssCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x9bd7f5 })
    );
    const cssHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.048, 0.06, 24),
      new THREE.MeshBasicMaterial({ color: 0x9bd7f5, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
    );
    cssCore.userData = { hitKind: 'station', stationId: 'CSS' };
    cssGroup.add(cssCore, cssHalo);
    cssGroup.userData = { halo: cssHalo };
    scene.add(cssGroup);

    cssRing = buildOrbitRing(41.5, 48, EARTH_R + 0.125, 0x6cb6e8, 0.25);
    scene.add(cssRing);
  }

  function buildOrbitRing(incDeg, raanDeg, radius, colorHex, opacity) {
    const pts = [];
    const inc = incDeg * DEG2RAD;
    const raan = raanDeg * DEG2RAD;
    for (let i = 0; i <= 128; i++) {
      const u = (i / 128) * Math.PI * 2;
      const cu = Math.cos(u), su = Math.sin(u);
      const x = Math.cos(raan) * cu - Math.sin(raan) * su * Math.cos(inc);
      const y = Math.sin(raan) * cu + Math.cos(raan) * su * Math.cos(inc);
      const z = su * Math.sin(inc);
      pts.push(new THREE.Vector3(-x * radius, z * radius, y * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity }));
  }

  function updateSunDirection() {
    const sub = computeSubsolarPoint();
    const dir = latLonToVec3(sub.lat, sub.lon, 1).normalize();
    if (holoUniforms) holoUniforms.uSunDir.value.copy(dir);
    if (sunLight) sunLight.position.copy(dir.clone().multiplyScalar(12));
    const el = document.getElementById('tg-sun-pos');
    if (el) {
      const ns = sub.lat >= 0 ? 'N' : 'S';
      const ew = sub.lon >= 0 ? 'E' : 'W';
      el.textContent = `${Math.abs(sub.lat).toFixed(1)}°${ns} ${Math.abs(sub.lon).toFixed(1)}°${ew}`;
    }
  }

  // ── 2. 加载离线国界 + SATCAT + 发射场 + TLE + 城市 ──
  async function loadAllData() {
    await Promise.allSettled([
      loadCountries(),
      loadSatcatStats(),
      loadLaunchSites(),
      loadTLEConstellation(),
      loadCities(),
      refreshISS(),
    ]);
    renderRailList();
    // 同步首页已获取的用户设备/IP观测点
    if (window._orbitEyeObserver && isFinite(window._orbitEyeObserver.lat)) {
      state.observer = {
        lat: window._orbitEyeObserver.lat,
        lon: window._orbitEyeObserver.lon,
        name: window._orbitEyeObserver.label || '当前位置',
      };
    }
    applyObserverVisual(state.observer.lat, state.observer.lon, state.observer.name, false);
    // 默认聚焦中国档案（若用户已从首页直达测距/轨道计算工具，绝不覆盖当前工具抽屉）
    const cn = state.countryByCode.get('CN');
    if (cn && !state.selectedTarget && !state.measureMode && !state.calcMode) {
      selectCountry(cn, false);
    }
  }

  async function loadCountries() {
    try {
      const res = await fetch('/static/data/world-countries.json');
      const data = await res.json();
      state.countries = data.countries || [];
      state.countryByCode.clear();
      const allRings = [];
      for (const c of state.countries) {
        state.countryByCode.set(c.c, c);
        for (const ring of c.p) allRings.push(ring);
      }
      if (allBordersLine) {
        bordersGroup.remove(allBordersLine);
        allBordersLine.geometry.dispose();
      }
      const geo = buildBordersGeometry(allRings, EARTH_R + 0.008);
      allBordersLine = new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ color: 0x7bc2ee, transparent: true, opacity: 0.56 })
      );
      bordersGroup.add(allBordersLine);
    } catch (e) {
      console.warn('[TacticalGlobe] world-countries load failed', e);
    }
  }

  async function loadSatcatStats() {
    try {
      const res = await fetch(API_BASE + '/satellites');
      const d = await res.json();
      const tot = parseInt(String(d.total || '17493').replace(/,/g, ''), 10);
      if (isFinite(tot) && tot > 0) state.satcatTotal = tot;
      state.satcatSource = d._source || 'celestrak-satcat';
      state.satcatMap.clear();
      let rank = 0;
      for (const item of (d.countries || [])) {
        const code = (item.code || '').toUpperCase();
        if (code === 'ORG' || code === 'OT' || code === 'EU') continue;
        rank++;
        state.satcatMap.set(code, { count: Number(item.count) || 0, rank, name: item.name });
      }
      const totEl = document.getElementById('tg-sat-total');
      if (totEl) totEl.textContent = state.satcatTotal.toLocaleString();
    } catch (e) {}
  }

  async function loadLaunchSites() {
    try {
      const res = await fetch(API_BASE + '/launch-sites');
      const d = await res.json();
      state.launchSites = d.sites || [];
      buildLaunchSitesMeshes();
    } catch (e) {}
  }

  function buildLaunchSitesMeshes() {
    while (sitesGroup.children.length) sitesGroup.remove(sitesGroup.children[0]);
    siteHitMeshes = [];
    sitePulseRings = [];

    const pillarGeo = new THREE.CylinderGeometry(0.006, 0.011, 0.14, 8);
    const tipGeo = new THREE.SphereGeometry(0.018, 10, 10);
    const hitGeo = new THREE.SphereGeometry(0.055, 8, 8);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const ringGeo = new THREE.RingGeometry(0.024, 0.036, 20);

    for (const site of state.launchSites) {
      const grp = new THREE.Group();
      const pos = latLonToVec3(site.lat, site.lon, EARTH_R + 0.008);
      const normal = pos.clone().normalize();

      // 柱体沿球面法向竖起
      const pillarMat = new THREE.MeshBasicMaterial({ color: 0xe6b45c, transparent: true, opacity: 0.78 });
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.copy(pos).addScaledVector(normal, 0.07);
      pillar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);

      const tip = new THREE.Mesh(tipGeo, new THREE.MeshBasicMaterial({ color: 0xffe0a3 }));
      tip.position.copy(pos).addScaledVector(normal, 0.145);

      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xe6b45c, side: THREE.DoubleSide, transparent: true, opacity: 0.65
      }));
      ring.position.copy(pos).addScaledVector(normal, 0.004);
      ring.lookAt(pos.clone().add(normal));
      ring.userData = { phase: Math.random() * Math.PI * 2 };
      sitePulseRings.push(ring);

      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.copy(pos).addScaledVector(normal, 0.07);
      hit.userData = { hitKind: 'site', site };
      siteHitMeshes.push(hit);

      grp.add(pillar, tip, ring, hit);
      sitesGroup.add(grp);
    }
    sitesGroup.visible = state.layers.sites;
  }

  async function loadCities() {
    try {
      const res = await fetch(API_BASE + '/global-cities');
      const d = await res.json();
      state.cities = d.cities || [];
      buildCitiesMeshes();
    } catch (e) {}
  }

  function buildCitiesMeshes() {
    while (citiesGroup.children.length) citiesGroup.remove(citiesGroup.children[0]);
    cityHitMeshes = [];

    const dotGeo = new THREE.OctahedronGeometry(0.022, 0);
    const hitGeo = new THREE.SphereGeometry(0.052, 8, 8);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (const c of state.cities) {
      const pos = latLonToVec3(c.lat, c.lon, EARTH_R + 0.022);
      const color = (c.is_night && c.observing_score >= 68) ? 0x4fd1a5 : 0x6cb6e8;
      const mesh = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color }));
      mesh.position.copy(pos);

      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.copy(pos);
      hit.userData = { hitKind: 'city', city: c };
      cityHitMeshes.push(hit);

      citiesGroup.add(mesh, hit);
    }
    citiesGroup.visible = state.layers.cities;
  }

  async function loadTLEConstellation() {
    try {
      const res = await fetch(API_BASE + '/tle');
      const d = await res.json();
      state.tleSource = d._source || 'local';
      const raw = d.sats || [];
      // 优先保留空间站、气象/导航与精选星链，总量控制在 720 颗以保证 60fps
      const stations = [], weatherNav = [], starlink = [], others = [];
      for (const s of raw) {
        const parsed = parseTLEOrbital(s);
        if (parsed.cat === 'stations') stations.push(parsed);
        else if (parsed.cat === 'weather_nav') weatherNav.push(parsed);
        else if (parsed.cat === 'starlink') starlink.push(parsed);
        else others.push(parsed);
      }
      const picked = [
        ...stations.slice(0, 20),
        ...weatherNav.slice(0, 180),
        ...starlink.slice(0, 320),
        ...others.slice(0, 200),
      ];
      state.sats = picked;
      buildSatellitePoints();
      updateTLEBadge();
    } catch (e) {}
  }

  function buildSatellitePoints() {
    if (satPoints) {
      scene.remove(satPoints);
      satPoints.geometry.dispose();
      satPoints.material.dispose();
    }
    const n = state.sats.length;
    if (!n) return;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    satGeo = new THREE.BufferGeometry();
    satGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    satGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    satColors = col;

    // 圆形柔光粒子贴图（纯 Canvas 生成，零外部依赖）
    const cv = document.createElement('canvas');
    cv.width = 32; cv.height = 32;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(180,230,255,0.75)');
    g.addColorStop(1, 'rgba(108,182,232,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(cv);

    const mat = new THREE.PointsMaterial({
      size: 0.068,
      map: tex,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    satPoints = new THREE.Points(satGeo, mat);
    satPoints.visible = state.layers.satellites;
    scene.add(satPoints);
    updateSatellitePositions(0);
  }

  const _tmpV = new THREE.Vector3();
  function updateSatellitePositions(elapsedSec) {
    if (!satGeo || !state.sats.length) return;
    const posArr = satGeo.attributes.position.array;
    const colArr = satGeo.attributes.color.array;
    const flt = state.satFilter;

    for (let i = 0; i < state.sats.length; i++) {
      const s = state.sats[i];
      const show = (flt === 'all') || (s.cat === flt);
      if (!show) {
        posArr[i * 3] = 0; posArr[i * 3 + 1] = 0; posArr[i * 3 + 2] = 0;
        continue;
      }
      satPositionAt(s, elapsedSec, _tmpV);
      posArr[i * 3] = _tmpV.x;
      posArr[i * 3 + 1] = _tmpV.y;
      posArr[i * 3 + 2] = _tmpV.z;

      if (s.cat === 'stations') {
        colArr[i * 3] = 0.35; colArr[i * 3 + 1] = 0.90; colArr[i * 3 + 2] = 0.72;
      } else if (s.cat === 'weather_nav') {
        colArr[i * 3] = 0.90; colArr[i * 3 + 1] = 0.76; colArr[i * 3 + 2] = 0.44;
      } else {
        colArr[i * 3] = 0.56; colArr[i * 3 + 1] = 0.82; colArr[i * 3 + 2] = 0.98;
      }
    }
    satGeo.attributes.position.needsUpdate = true;
    satGeo.attributes.color.needsUpdate = true;

    // 同步推进 CSS 天宫空间站位置（41.5° 倾角, 92 分钟周期）
    const nowSec = Date.now() / 1000;
    const cssPhase = ((nowSec / (92.0 * 60)) * Math.PI * 2) % (Math.PI * 2);
    state.css.lat = 41.5 * Math.sin(cssPhase);
    state.css.lon = (((nowSec * 0.062) % 360) - 180);
    if (cssGroup) {
      const cp = latLonToVec3(state.css.lat, state.css.lon, EARTH_R + 0.125);
      cssGroup.position.copy(cp);
      cssGroup.userData.halo.lookAt(camera.position);
    }
    if (issGroup) {
      issGroup.userData.halo.lookAt(camera.position);
    }
  }

  async function refreshISS() {
    try {
      const res = await fetch(API_BASE + '/iss');
      const d = await res.json();
      if (d && d.iss_position) {
        state.iss.lat = parseFloat(d.iss_position.latitude);
        state.iss.lon = parseFloat(d.iss_position.longitude);
        state.iss.source = d._source || 'local';
        if (issGroup) {
          issGroup.position.copy(latLonToVec3(state.iss.lat, state.iss.lon, EARTH_R + 0.14));
        }
        updateObserverIssArc();
        const el = document.getElementById('tg-iss-pos');
        if (el) el.textContent = `${state.iss.lat.toFixed(2)}°, ${state.iss.lon.toFixed(2)}°`;
      }
    } catch (e) {}
  }

  function updateTLEBadge() {
    const el = document.getElementById('tg-tle-src');
    if (!el) return;
    const isLive = state.tleSource === 'celestrak';
    el.textContent = isLive ? 'TLE 实时' : 'TLE 仿真兜底';
    el.style.color = isLive ? 'var(--good)' : 'var(--warn)';
  }

  // ── 3. 观测点标定 + 1500km 覆盖锥 + ISS 大圆通信弧 ──
  function applyObserverVisual(lat, lon, name, fetchPasses) {
    state.observer = { lat, lon, name: name || '自定义观测点' };
    while (observerGroup.children.length) observerGroup.remove(observerGroup.children[0]);
    while (observerConeGroup.children.length) observerConeGroup.remove(observerConeGroup.children[0]);

    const pos = latLonToVec3(lat, lon, EARTH_R + 0.014);
    const normal = pos.clone().normalize();

    // 观测点主标信标
    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xe87878 })
    );
    pin.position.copy(pos);
    observerGroup.add(pin);

    // 1500km 球面覆盖边界环（外圈 + 内圈）
    const outerPts = buildSphericalCapRing(lat, lon, COVERAGE_KM, EARTH_R + 0.013, 72);
    const innerPts = buildSphericalCapRing(lat, lon, COVERAGE_KM * 0.5, EARTH_R + 0.012, 48);
    observerConeGroup.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(outerPts),
      new THREE.LineBasicMaterial({ color: 0xe87878, transparent: true, opacity: 0.78 })
    ));
    observerConeGroup.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(innerPts),
      new THREE.LineBasicMaterial({ color: 0xe87878, transparent: true, opacity: 0.34 })
    ));

    // 半透明接收波束锥（从观测点向外张开至 408km 轨道高度）
    const coneH = 0.145;
    const coneTopR = Math.sin(COVERAGE_KM / EARTH_KM) * (EARTH_R + 0.14) * 0.45;
    const coneGeo = new THREE.CylinderGeometry(coneTopR, 0.012, coneH, 32, 1, true);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xe87878,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.copy(pos).addScaledVector(normal, coneH * 0.5);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    observerConeGroup.add(cone);

    updateObserverIssArc();

    const obsEl = document.getElementById('tg-obs-label');
    if (obsEl) obsEl.textContent = `${state.observer.name} (${lat.toFixed(1)}°, ${lon.toFixed(1)}°)`;

    if (fetchPasses) {
      fetchAndRenderPasses(lat, lon, name);
    }
  }

  function updateObserverIssArc() {
    if (!issArcMesh) return;
    const tgt = state.passTarget === 'css' ? state.css : state.iss;
    const pts = greatCircleArc(
      state.observer.lat, state.observer.lon,
      tgt.lat, tgt.lon,
      EARTH_R + 0.03, 0.24, 72
    );
    const curve = new THREE.CatmullRomCurve3(pts);
    issArcMesh.geometry.dispose();
    issArcMesh.geometry = new THREE.TubeGeometry(curve, 72, 0.007, 6, false);
    issArcMesh.material.color.setHex(state.passTarget === 'css' ? 0x9bd7f5 : 0x4fd1a5);
  }

  async function fetchAndRenderPasses(lat, lon, name, targetOverride) {
    if (targetOverride) state.passTarget = targetOverride;
    const tgt = state.passTarget || 'iss';
    updateObserverIssArc();
    const host = document.getElementById('tg-pass-box');
    if (!host) return;
    const label = tgt === 'css' ? '中国空间站·天宫' : '国际空间站 ISS';
    host.innerHTML = `<div class="tg-kv"><span class="k">正在计算 ${label} 过境与肉眼可见窗口…</span></div>`;
    try {
      const res = await fetch(`${API_BASE}/pass-predict?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&name=${encodeURIComponent(name || '')}&target=${tgt}`);
      const d = await res.json();
      const passes = d.passes || [];
      const linkTxt = d.in_range ? '<span style="color:var(--good)">信号覆盖窗内 (&lt;1500 km)</span>' : '<span style="color:var(--dim)">地平线外待机</span>';
      const visSummary = d.visible_count > 0
        ? `<span style="color:var(--good)">${d.visible_count} 次肉眼可见</span>`
        : '<span style="color:var(--dim)">暂无肉眼可见</span>';

      let html = `
        <div class="tg-pass-toolbar">
          <div class="tg-pass-switch">
            <button type="button" class="tg-pass-sw-btn ${tgt === 'iss' ? 'on' : ''}" data-ptgt="iss">ISS</button>
            <button type="button" class="tg-pass-sw-btn ${tgt === 'css' ? 'on' : ''}" data-ptgt="css">天宫 CSS</button>
          </div>
          <button type="button" class="tg-copy-btn" id="tg-copy-passes">复制计划</button>
        </div>
        <div class="tg-kv" style="margin-bottom:6px;">
          <span class="k">当前距离 · 可见性</span>
          <span class="v" style="font-family:var(--mono);">${esc(d.current_distance_km)} km · ${visSummary}</span>
        </div>
        <div class="tg-kv" style="margin-bottom:6px;">
          <span class="k">天线链路</span>
          <span class="v">${linkTxt}</span>
        </div>`;

      if (!passes.length) {
        html += '<div class="tg-kv"><span class="k">未来 36 小时内暂无覆盖窗（极地高纬度轨道倾角限制）</span></div>';
      } else {
        html += passes.slice(0, 5).map((p) => {
          const isVis = !!p.visible;
          const badge = isVis
            ? '<span class="tg-vis-pill yes">肉眼可见</span>'
            : `<span class="tg-vis-pill no">${esc((p.visibility_label || '不可见').slice(0, 4))}</span>`;
          return `<div class="tg-pass-row ${isVis ? 'visible' : ''}" title="${esc(p.start_time_hkt || '')} · ${esc(p.visibility_label || '')}">
            <span class="t">+${esc(p.start_in_minutes)}m</span>
            <span class="m">${esc(p.duration_minutes)}min · ${esc(p.max_elevation_deg)}°</span>
            ${badge}
          </div>`;
        }).join('');
      }
      host.innerHTML = html;

      host.querySelectorAll('.tg-pass-sw-btn').forEach((btn) => {
        btn.addEventListener('click', () => fetchAndRenderPasses(lat, lon, name, btn.dataset.ptgt));
      });
      document.getElementById('tg-copy-passes')?.addEventListener('click', (ev) => {
        const lines = [
          `OrbitEye 过境观测计划 · ${d.target_name || label}`,
          `观测点：${name || state.observer.name} (${Number(lat).toFixed(2)}°, ${Number(lon).toFixed(2)}°)`,
          ...passes.slice(0, 5).map((p, idx) =>
            `${idx + 1}. ${p.start_time_hkt} | 历时 ${p.duration_minutes}min | 最大仰角 ${p.max_elevation_deg}° | ${p.visibility_label || ''}`
          ),
        ];
        const text = lines.join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(() => {});
        }
        ev.currentTarget.textContent = '已复制 ✓';
        setTimeout(() => { if (ev.currentTarget) ev.currentTarget.textContent = '复制计划'; }, 1600);
      });
    } catch (e) {
      host.innerHTML = '<div class="tg-kv"><span class="k">过境预测服务暂不可用</span></div>';
    }
  }

  // ── 实用工具 A：球面双点测距与光速/卫星链路延迟器 ──
  function clearMeasureVisuals() {
    if (!measureGroup) return;
    while (measureGroup.children.length) {
      const ch = measureGroup.children[0];
      measureGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }
  }

  function addMeasurePoint(name, lat, lon) {
    if (state.measurePts.length >= 2) state.measurePts = [];
    state.measurePts.push({ name, lat, lon });
    renderMeasureState();
  }

  function renderMeasureState() {
    clearMeasureVisuals();
    const pts = state.measurePts;
    pts.forEach((p, idx) => {
      const pos = latLonToVec3(p.lat, p.lon, EARTH_R + 0.025);
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(0.036, 16, 16),
        new THREE.MeshBasicMaterial({ color: idx === 0 ? 0x4fd1a5 : 0xe6b45c })
      );
      pin.position.copy(pos);
      measureGroup.add(pin);
    });

    if (pts.length === 2) {
      const [a, b] = pts;
      const arcPts = greatCircleArc(a.lat, a.lon, b.lat, b.lon, EARTH_R + 0.025, 0.34, 84);
      const curve = new THREE.CatmullRomCurve3(arcPts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 84, 0.010, 8, false),
        new THREE.MeshBasicMaterial({ color: 0x9bd7f5, transparent: true, opacity: 0.92 })
      );
      measureGroup.add(tube);
      const midLat = (a.lat + b.lat) / 2;
      let dLon = b.lon - a.lon;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      const midLon = a.lon + dLon / 2;
      flyCameraTo(midLat, midLon, 5.4);
    }
    renderMeasureDrawer();
  }

  function renderMeasureDrawer() {
    openDrawer();
    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');
    if (headTitle) headTitle.textContent = '球面测距与卫星链路';
    if (headCode) headCode.textContent = 'LINK TOOL';
    if (headMeta) headMeta.textContent = '大圆航线 · 光纤 / LEO / GEO 通信延迟对比';
    if (!body) return;

    const presets = [
      { label: '文昌 ↔ 肯尼迪', a: { name: '文昌发射场', lat: 19.61, lon: 110.95 }, b: { name: '肯尼迪中心', lat: 28.61, lon: -80.60 } },
      { label: '北京 ↔ 伦敦', a: { name: '北京', lat: 39.90, lon: 116.41 }, b: { name: '伦敦', lat: 51.51, lon: -0.13 } },
      { label: '澳门 ↔ 拜科努尔', a: { name: '澳门', lat: 22.20, lon: 113.55 }, b: { name: '拜科努尔', lat: 45.97, lon: 63.31 } },
    ];

    const presetHtml = presets.map((pr, i) => `<button type="button" class="tg-preset-btn" data-mp="${i}">${esc(pr.label)}</button>`).join('');
    let resultHtml = '';
    if (state.measurePts.length === 0) {
      resultHtml = '<div class="tg-kv"><span class="k">请在地球上点击起点 A（或直接点上方快捷路线）</span></div>';
    } else if (state.measurePts.length === 1) {
      const a = state.measurePts[0];
      resultHtml = `<div class="tg-kv"><span class="k">已定起点 A</span><span class="v" style="color:var(--good);">${esc(a.name)} (${a.lat.toFixed(1)}°, ${a.lon.toFixed(1)}°)</span></div>
        <div class="tg-kv"><span class="k">下一步</span><span class="v">请在地球上点击终点 B</span></div>`;
    } else {
      const [a, b] = state.measurePts;
      const distKm = haversineKm(a.lat, a.lon, b.lat, b.lon);
      const arcDeg = (distKm / EARTH_KM) * RAD2DEG;
      const tzDiff = Math.abs(Math.round(b.lon / 15) - Math.round(a.lon / 15));
      const flightHr = (distKm / 880).toFixed(1);
      const lightOneWayMs = distKm / 299.792;
      const fiberRttMs = (distKm / 204.0) * 2.0 + 6.0;
      // LEO 星链 550km（星间激光真空近似）与 GEO 35,786km 单跳斜距 RTT 物理估算
      const leoRttMs = ((distKm + 2 * 550) / 299.792) * 2.0 + 12.0;
      const geoSlant = Math.sqrt(35786 * 35786 + Math.pow(Math.min(distKm, 12000) * 0.5, 2));
      const geoRttMs = ((geoSlant * 4.0) / 299.792) + 25.0;

      resultHtml = `
        <div class="tg-metrics-strip">
          <div class="tg-metric"><span class="tg-metric-k">球面大圆距离</span><span class="tg-metric-v accent">${Math.round(distKm).toLocaleString()}</span><span class="tg-metric-s">km · ${arcDeg.toFixed(1)}°</span></div>
          <div class="tg-metric"><span class="tg-metric-k">LEO 卫星 RTT</span><span class="tg-metric-v good">${Math.round(leoRttMs)} ms</span><span class="tg-metric-s">550 km 低轨</span></div>
          <div class="tg-metric"><span class="tg-metric-k">GEO 同步 RTT</span><span class="tg-metric-v">${Math.round(geoRttMs)} ms</span><span class="tg-metric-s">35,786 km</span></div>
        </div>
        <div class="tg-section">
          <div class="tg-sec-h"><span>端到端链路明细</span><span class="tg-sec-tag">物理模型估算</span></div>
          <div class="tg-kv-list">
            <div class="tg-kv"><span class="k">起点 A → 终点 B</span><span class="v">${esc(a.name)} → ${esc(b.name)}</span></div>
            <div class="tg-kv"><span class="k">理论经度时差</span><span class="v">${tzDiff} 小时</span></div>
            <div class="tg-kv"><span class="k">民航直飞耗时</span><span class="v">约 ${flightHr} 小时 (880 km/h)</span></div>
            <div class="tg-kv"><span class="k">真空光速单程</span><span class="v" style="font-family:var(--mono);">${lightOneWayMs.toFixed(1)} ms</span></div>
            <div class="tg-kv"><span class="k">海底光纤往返</span><span class="v" style="font-family:var(--mono);">约 ${Math.round(fiberRttMs)} ms (n≈1.47)</span></div>
          </div>
        </div>`;
    }

    body.innerHTML = `
      <div class="tg-section">
        <div class="tg-sec-h"><span>快捷演示路线</span><span class="tg-sec-tag">一键测算</span></div>
        <div class="tg-presets">${presetHtml}</div>
      </div>
      ${resultHtml}
      <div class="tg-action-row">
        <button type="button" class="tg-btn-ghost" id="tg-m-clear" style="flex:1;">重置选点</button>
        <button type="button" class="tg-btn-primary" id="tg-m-exit" style="flex:1;">退出测距模式</button>
      </div>
    `;

    body.querySelectorAll('[data-mp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pr = presets[Number(btn.dataset.mp)];
        state.measurePts = [pr.a, pr.b];
        renderMeasureState();
      });
    });
    document.getElementById('tg-m-clear')?.addEventListener('click', () => {
      state.measurePts = [];
      renderMeasureState();
    });
    document.getElementById('tg-m-exit')?.addEventListener('click', () => setMeasureMode(false));
  }

  function setMeasureMode(enabled) {
    state.measureMode = !!enabled;
    if (state.measureMode) {
      setPickObserverMode(false);
      setCalcMode(false);
      // 平板/窄屏开启测距时自动收起左栏，让横幅与地球视野零遮挡
      if (window.innerWidth <= 1120) setRailCollapsed(true);
    } else {
      clearMeasureVisuals();
      state.measurePts = [];
    }
    const wrap = document.getElementById('tg-canvas-wrap');
    const banner = document.getElementById('tg-pick-banner');
    const bannerTxt = document.getElementById('tg-pick-text');
    const btn = document.querySelector('.tg-layer-btn[data-action="measure"]');
    if (wrap) wrap.classList.toggle('pick-observer', state.measureMode || state.pickObserverMode);
    if (btn) btn.classList.toggle('on', state.measureMode);
    if (banner && bannerTxt) {
      if (state.measureMode) {
        bannerTxt.textContent = '双点测距模式：依次点击地球上任意两个国家、发射场或地表位置（A → B）';
        banner.classList.add('show');
      } else if (!state.pickObserverMode) {
        banner.classList.remove('show');
      }
    }
    if (state.measureMode) renderMeasureDrawer();
  }

  // ── 实用工具 B：航天物理与轨道动力学计算器（联动 3D 实时轨道预览环）──
  function updateCalcOrbitVisual(altKm) {
    if (!calcOrbitRing) return;
    const rScale = EARTH_R + 0.08 + Math.min(1.65, Math.pow(altKm / 420, 0.44) * 0.14);
    const scale = rScale / (EARTH_R + 0.14);
    calcOrbitRing.scale.setScalar(scale);
    calcOrbitRing.visible = state.calcMode;
  }

  function setCalcMode(enabled) {
    state.calcMode = !!enabled;
    const btn = document.querySelector('.tg-layer-btn[data-action="calc"]');
    if (btn) btn.classList.toggle('on', state.calcMode);
    if (calcOrbitRing) calcOrbitRing.visible = state.calcMode;
    if (state.calcMode) {
      setPickObserverMode(false);
      if (state.measureMode) setMeasureMode(false);
      renderOrbitCalculator(408, 60);
    }
  }

  function renderOrbitCalculator(initAlt, initMass) {
    openDrawer();
    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');
    if (headTitle) headTitle.textContent = '航天物理与轨道计算器';
    if (headCode) headCode.textContent = 'PHYSICS LAB';
    if (headMeta) headMeta.textContent = '开普勒第三定律 · 宇宙速度 · 深空光行时 · 行星重力';
    if (!body) return;

    // 根据会合周期近似当前地火距离（0.52 ~ 2.52 AU）
    const daysSinceOpp = (Date.now() / 86400000 - 20103) % 779.94;
    const marsAu = 1.524 - Math.cos((daysSinceOpp / 779.94) * Math.PI * 2) * 0.98;
    const marsLightMin = (marsAu * 499.0 / 60.0).toFixed(1);

    body.innerHTML = `
      <div class="tg-section">
        <div class="tg-sec-h"><span>环地圆轨道动力学</span><span class="tg-sec-tag">3D 轨道环联动</span></div>
        <div class="tg-presets">
          <button type="button" class="tg-preset-btn" data-alt="392">天宫 392km</button>
          <button type="button" class="tg-preset-btn" data-alt="408">ISS 408km</button>
          <button type="button" class="tg-preset-btn" data-alt="550">星链 550km</button>
          <button type="button" class="tg-preset-btn" data-alt="21500">北斗 21,500km</button>
          <button type="button" class="tg-preset-btn" data-alt="35786">同步 GEO</button>
        </div>
        <div class="tg-slider-wrap">
          <div class="tg-slider-top"><span>轨道高度 h</span><b id="tg-calc-h-val">${initAlt} km</b></div>
          <input id="tg-calc-alt" class="tg-range" type="range" min="200" max="36000" step="10" value="${initAlt}">
        </div>
        <div class="tg-metrics-strip" id="tg-calc-out"></div>
        <div class="tg-kv-list" id="tg-calc-extra"></div>
      </div>

      <div class="tg-section">
        <div class="tg-sec-h"><span>深空光速单程通信延迟</span><span class="tg-sec-tag">c = 299,792 km/s</span></div>
        <div class="tg-kv-list">
          <div class="tg-kv"><span class="k">地球 ↔ 月球 (38.4万 km)</span><span class="v" style="font-family:var(--mono);color:var(--accent);">1.28 秒</span></div>
          <div class="tg-kv"><span class="k">地球 ↔ 太阳 (1.00 AU)</span><span class="v" style="font-family:var(--mono);">8 分 19 秒</span></div>
          <div class="tg-kv"><span class="k">地球 ↔ 火星 (约 ${marsAu.toFixed(2)} AU)</span><span class="v" style="font-family:var(--mono);color:var(--good);">约 ${marsLightMin} 分钟</span></div>
          <div class="tg-kv"><span class="k">地球 ↔ 旅行者一号</span><span class="v" style="font-family:var(--mono);">约 23 小时 05 分</span></div>
        </div>
      </div>

      <div class="tg-section">
        <div class="tg-sec-h"><span>太阳系表面重力换算</span><span class="tg-sec-tag">等效重量 (kg)</span></div>
        <div class="tg-slider-wrap">
          <div class="tg-slider-top"><span>地球参考质量</span><b id="tg-calc-m-val">${initMass} kg</b></div>
          <input id="tg-calc-mass" class="tg-range" type="range" min="30" max="120" step="1" value="${initMass}">
        </div>
        <div class="tg-grav-grid" id="tg-grav-grid"></div>
      </div>
    `;

    const mu = 398600.4418;
    const recalcOrbit = (h) => {
      const r = EARTH_KM + h;
      const vOrb = Math.sqrt(mu / r);
      const vEsc = vOrb * Math.SQRT2;
      const periodMin = (2 * Math.PI * Math.sqrt(Math.pow(r, 3) / mu)) / 60;
      const revsPerDay = 1436.07 / periodMin;
      const footprintKm = EARTH_KM * Math.acos(EARTH_KM / r);
      const pTxt = periodMin >= 180 ? `${(periodMin / 60).toFixed(2)} h` : `${periodMin.toFixed(1)} m`;

      const hEl = document.getElementById('tg-calc-h-val');
      if (hEl) hEl.textContent = `${h.toLocaleString()} km`;
      const out = document.getElementById('tg-calc-out');
      if (out) {
        out.innerHTML = `
          <div class="tg-metric"><span class="tg-metric-k">轨道周期 T</span><span class="tg-metric-v accent">${pTxt}</span><span class="tg-metric-s">${revsPerDay.toFixed(2)} 圈/日</span></div>
          <div class="tg-metric"><span class="tg-metric-k">圆轨道速度</span><span class="tg-metric-v good">${vOrb.toFixed(2)}</span><span class="tg-metric-s">km/s</span></div>
          <div class="tg-metric"><span class="tg-metric-k">地面覆盖半径</span><span class="tg-metric-v">${Math.round(footprintKm).toLocaleString()}</span><span class="tg-metric-s">km 地平线</span></div>
        `;
      }
      const ext = document.getElementById('tg-calc-extra');
      if (ext) {
        const regime = h < 2000 ? '低地球轨道 (LEO)' : (h < 35000 ? '中地球轨道 (MEO)' : '地球静止轨道 (GEO)');
        ext.innerHTML = `
          <div class="tg-kv"><span class="k">轨道分类</span><span class="v">${regime}</span></div>
          <div class="tg-kv"><span class="k">该高度逃逸速度</span><span class="v" style="font-family:var(--mono);">${vEsc.toFixed(2)} km/s</span></div>
        `;
      }
      updateCalcOrbitVisual(h);
    };

    const recalcGravity = (m) => {
      const mEl = document.getElementById('tg-calc-m-val');
      if (mEl) mEl.textContent = `${m} kg`;
      const bodies = [
        ['月球 (0.165g)', 0.165], ['火星 (0.379g)', 0.379],
        ['金星 (0.904g)', 0.904], ['土星 (1.065g)', 1.065],
        ['木星 (2.528g)', 2.528], ['太阳 (27.9g)', 27.9],
      ];
      const gg = document.getElementById('tg-grav-grid');
      if (gg) {
        gg.innerHTML = bodies.map(([lbl, g]) =>
          `<div class="tg-grav-cell"><span>${lbl}</span><b>${(m * g).toFixed(1)} kg</b></div>`
        ).join('');
      }
    };

    const altInput = document.getElementById('tg-calc-alt');
    const massInput = document.getElementById('tg-calc-mass');
    altInput?.addEventListener('input', () => recalcOrbit(Number(altInput.value)));
    massInput?.addEventListener('input', () => recalcGravity(Number(massInput.value)));
    body.querySelectorAll('[data-alt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.alt);
        if (altInput) altInput.value = String(val);
        recalcOrbit(val);
      });
    });

    recalcOrbit(initAlt);
    recalcGravity(initMass);
  }

  // ── 4. 国家高亮 / 相机飞行 / 交互拾取 ──
  function setCountryHighlight(country, isSelect) {
    const prev = isSelect ? selectBorderLine : hoverBorderLine;
    if (prev) {
      bordersGroup.remove(prev);
      prev.geometry.dispose();
      prev.material.dispose();
      if (isSelect) selectBorderLine = null; else hoverBorderLine = null;
    }
    if (!country) return;
    const radius = isSelect ? EARTH_R + 0.015 : EARTH_R + 0.012;
    const color = isSelect ? 0xeaf8ff : 0x9bd7f5;
    const geo = buildBordersGeometry(country.p, radius);
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: isSelect ? 0.98 : 0.78 }));
    bordersGroup.add(line);
    if (isSelect) selectBorderLine = line; else hoverBorderLine = line;
  }

  function placeReticle(lat, lon) {
    if (!reticleRing) return;
    const pos = latLonToVec3(lat, lon, EARTH_R + 0.02);
    reticleRing.position.copy(pos);
    reticleRing.lookAt(pos.clone().multiplyScalar(2));
    reticleRing.visible = true;
  }

  function flyCameraTo(lat, lon, targetDist) {
    if (!camera || !controls) return;
    const dist = targetDist || THREE.MathUtils.clamp(camera.position.length(), 4.4, 5.8);
    const to = latLonToVec3(lat, lon, dist);
    if (prefersReducedMotion()) {
      camera.position.copy(to);
      controls.update();
      return;
    }
    state.flyAnim = {
      from: camera.position.clone(),
      to,
      t0: performance.now(),
      dur: 820,
    };
  }

  function findCountryAt(lat, lon) {
    for (let i = 0; i < state.countries.length; i++) {
      const c = state.countries[i];
      const b = c.b;
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      for (let r = 0; r < c.p.length; r++) {
        if (pointInRing(lon, lat, c.p[r])) return c;
      }
    }
    return null;
  }

  function getPointerNDC(ev, el) {
    const rect = el.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      lx: ev.clientX - rect.left,
      ly: ev.clientY - rect.top,
    };
  }

  function bindCanvasEvents(wrap) {
    const tip = document.getElementById('tg-tooltip');

    wrap.addEventListener('pointerdown', (ev) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
      state.flyAnim = null; // 用户主动拖动立即中断自动飞行
    });

    wrap.addEventListener('pointermove', (ev) => {
      if (!state.active || !camera) return;
      const ndc = getPointerNDC(ev, wrap);
      raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);

      // 优先检测发射场 / 空间站 / 城市信标
      const extraTargets = [];
      if (state.layers.sites) extraTargets.push(...siteHitMeshes);
      if (state.layers.satellites) {
        if (issGroup) extraTargets.push(issGroup.children[0]);
        if (cssGroup) extraTargets.push(cssGroup.children[0]);
      }
      if (state.layers.cities) extraTargets.push(...cityHitMeshes);

      const extraHits = raycaster.intersectObjects(extraTargets, false);
      if (extraHits.length) {
        const ud = extraHits[0].object.userData;
        if (state.hoveredCountry) {
          state.hoveredCountry = null;
          setCountryHighlight(null, false);
        }
        if (tip) {
          if (ud.hitKind === 'site') {
            tip.innerHTML = `${esc(ud.site.name)}<span class="sub">航天发射场 · ${esc(ud.site.country)}</span>`;
          } else if (ud.hitKind === 'station') {
            tip.innerHTML = ud.stationId === 'ISS'
              ? `国际空间站 ISS<span class="sub">实时轨道 · 408 km · 51.6°</span>`
              : `中国空间站 · 天宫 CSS<span class="sub">近地轨道 · 392 km · 41.5°</span>`;
          } else if (ud.hitKind === 'city') {
            tip.innerHTML = `${esc(ud.city.city)} · ${esc(ud.city.temp)}°C ${esc(ud.city.weather)}<span class="sub">观星 ${esc(ud.city.observing_score)}/100 · ${ud.city.is_night ? '夜间窗口' : '白昼'}</span>`;
          }
          tip.style.left = ndc.lx + 'px';
          tip.style.top = ndc.ly + 'px';
          tip.classList.add('show');
        }
        wrap.style.cursor = 'pointer';
        return;
      }

      // 其次检测地球表面国家
      const targetGlobe = state.viewMode === 'photo' ? photoEarthMesh : earthHoloMesh;
      const hits = raycaster.intersectObject(targetGlobe, false);
      if (hits.length) {
        const { lat, lon } = vec3ToLatLon(hits[0].point);
        if (state.pickObserverMode) {
          if (tip) {
            tip.innerHTML = `点击标定观测点<span class="sub">${lat.toFixed(2)}°, ${lon.toFixed(2)}°</span>`;
            tip.style.left = ndc.lx + 'px';
            tip.style.top = ndc.ly + 'px';
            tip.classList.add('show');
          }
          return;
        }
        const c = findCountryAt(lat, lon);
        if (c !== state.hoveredCountry) {
          state.hoveredCountry = c;
          setCountryHighlight(c, false);
        }
        if (c && tip) {
          const rec = state.satcatMap.get(c.c);
          const satTxt = rec ? `在轨 ${rec.count.toLocaleString()} 颗 · 全球 #${rec.rank}` : `${c.r || '点击查看态势档案'}`;
          tip.innerHTML = `${esc(c.zh)} <span style="color:var(--dim);font-family:var(--mono);font-size:10px;">${esc(c.c)}</span><span class="sub">${esc(satTxt)}</span>`;
          tip.style.left = ndc.lx + 'px';
          tip.style.top = ndc.ly + 'px';
          tip.classList.add('show');
          wrap.style.cursor = 'pointer';
          return;
        }
      } else if (state.hoveredCountry) {
        state.hoveredCountry = null;
        setCountryHighlight(null, false);
      }

      if (tip) tip.classList.remove('show');
      wrap.style.cursor = state.pickObserverMode ? 'crosshair' : 'grab';
    });

    wrap.addEventListener('pointerleave', () => {
      if (tip) tip.classList.remove('show');
      if (state.hoveredCountry) {
        state.hoveredCountry = null;
        setCountryHighlight(null, false);
      }
    });

    wrap.addEventListener('pointerup', (ev) => {
      if (!pointerDownPos) return;
      const dx = ev.clientX - pointerDownPos.x;
      const dy = ev.clientY - pointerDownPos.y;
      pointerDownPos = null;
      if (Math.hypot(dx, dy) > 6) return; // 拖拽旋转，不触发点击

      const ndc = getPointerNDC(ev, wrap);
      raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);

      // 1. 若处于自由标定观测点模式或双点测距模式
      if (state.pickObserverMode || state.measureMode) {
        const extraHitsM = raycaster.intersectObjects([...siteHitMeshes, ...cityHitMeshes], false);
        if (extraHitsM.length) {
          const ud = extraHitsM[0].object.userData;
          const pt = ud.hitKind === 'site'
            ? { name: ud.site.name, lat: ud.site.lat, lon: ud.site.lon }
            : { name: ud.city.city, lat: ud.city.lat, lon: ud.city.lon };
          if (state.measureMode) { addMeasurePoint(pt.name, pt.lat, pt.lon); return; }
          setPickObserverMode(false);
          openObserverDossier(pt.lat, pt.lon, pt.name);
          return;
        }
        const targetGlobe = state.viewMode === 'photo' ? photoEarthMesh : earthHoloMesh;
        const hits = raycaster.intersectObject(targetGlobe, false);
        if (hits.length) {
          const { lat, lon } = vec3ToLatLon(hits[0].point);
          const c = findCountryAt(lat, lon);
          const lbl = c ? c.zh : `地表 (${lat.toFixed(1)}°, ${lon.toFixed(1)}°)`;
          if (state.measureMode) { addMeasurePoint(lbl, lat, lon); return; }
          setPickObserverMode(false);
          openObserverDossier(lat, lon, c ? `${c.zh} 观测站` : '海域观测点');
        }
        return;
      }

      // 2. 点击发射场 / 空间站 / 城市信标
      const extraTargets = [];
      if (state.layers.sites) extraTargets.push(...siteHitMeshes);
      if (state.layers.satellites) {
        if (issGroup) extraTargets.push(issGroup.children[0]);
        if (cssGroup) extraTargets.push(cssGroup.children[0]);
      }
      if (state.layers.cities) extraTargets.push(...cityHitMeshes);
      const extraHits = raycaster.intersectObjects(extraTargets, false);
      if (extraHits.length) {
        const ud = extraHits[0].object.userData;
        if (ud.hitKind === 'site') { selectLaunchSite(ud.site); return; }
        if (ud.hitKind === 'station') { selectStation(ud.stationId); return; }
        if (ud.hitKind === 'city') { selectCity(ud.city); return; }
      }

      // 3. 点击国家
      const targetGlobe = state.viewMode === 'photo' ? photoEarthMesh : earthHoloMesh;
      const hits = raycaster.intersectObject(targetGlobe, false);
      if (hits.length) {
        const { lat, lon } = vec3ToLatLon(hits[0].point);
        const c = findCountryAt(lat, lon);
        if (c) selectCountry(c, true);
      }
    });
  }

  function setRailCollapsed(col) {
    state.railCollapsed = col;
    const rail = document.getElementById('tg-rail');
    const railToggle = document.getElementById('tg-rail-open');
    if (rail) rail.classList.toggle('collapsed', col);
    if (railToggle) railToggle.classList.toggle('show', col);
  }

  // ── 5. 各类目标选择与右侧情报抽屉渲染 ──
  function openDrawer() {
    const dr = document.getElementById('tg-drawer');
    if (dr) dr.classList.remove('closed');
    // 窄屏下展开抽屉时自动收起左侧榜单，彻底杜绝两者重叠
    if (window.innerWidth <= 820) setRailCollapsed(true);
  }

  function closeDrawer() {
    const dr = document.getElementById('tg-drawer');
    if (dr) dr.classList.add('closed');
  }

  async function selectCountry(country, fly) {
    if (!country) return;
    state.selectedCountry = country;
    state.selectedTarget = { kind: 'country', code: country.c, lat: country.ct[0], lon: country.ct[1], name: country.zh };
    setCountryHighlight(country, true);
    placeReticle(country.ct[0], country.ct[1]);
    if (fly !== false) flyCameraTo(country.ct[0], country.ct[1], 4.8);
    openDrawer();
    highlightRailActive('country', country.c);

    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');

    if (headTitle) headTitle.textContent = country.zh;
    if (headCode) headCode.textContent = country.c;
    if (headMeta) headMeta.textContent = `${country.en} · ${country.ct[0].toFixed(2)}°, ${country.ct[1].toFixed(2)}°`;
    if (body) body.innerHTML = '<div class="tg-kv"><span class="k">正在同步国家航天态势档案与气象遥测…</span></div>';

    try {
      const url = `${API_BASE}/country-profile?code=${encodeURIComponent(country.c)}&lat=${country.ct[0]}&lon=${country.ct[1]}&name=${encodeURIComponent(country.zh)}`;
      const res = await fetch(url);
      const d = await res.json();
      if (!state.selectedTarget || state.selectedTarget.code !== country.c) return;
      renderCountryProfile(d, country);
    } catch (e) {
      if (body) body.innerHTML = '<div class="tg-kv"><span class="k">档案拉取失败，请稍后重试。</span></div>';
    }
  }

  function renderCountryProfile(d, country) {
    const body = document.getElementById('tg-dr-body');
    if (!body) return;
    const sat = d.satellites || {};
    const wx = d.weather || {};
    const sites = d.launch_sites || [];
    const rankTxt = sat.rank ? `全球 #${sat.rank} · 占比 ${sat.share_pct}%` : '国际协作节点';
    const wxSrcTag = wx._source === 'open-meteo' ? '实时气象' : '气候推算';

    const sitesHtml = sites.length
      ? sites.map((s) => `
          <button class="tg-site-chip" data-site-id="${esc(s.id)}">
            <div class="tg-site-chip-top">
              <span>${esc(s.name)}</span>
              <span style="font-family:var(--mono);font-size:10px;color:var(--warn);">${s.lat.toFixed(1)}°, ${s.lon.toFixed(1)}°</span>
            </div>
            <div class="tg-site-chip-sub">${esc(s.rockets)} · ${esc(s.orbit_types)}</div>
          </button>`).join('')
      : `<div class="tg-kv"><span class="k">本土发射场</span><span class="v">依托国际商业或合作发射港</span></div>`;

    const hlHtml = (d.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('');

    body.innerHTML = `
      <div class="tg-action-row">
        <button class="tg-btn-primary" id="tg-set-obs-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
          设为 ISS 观测点
        </button>
        <button class="tg-btn-ghost" id="tg-fly-iss-btn">追踪 ISS</button>
      </div>

      <div class="tg-metrics-strip">
        <div class="tg-metric">
          <span class="tg-metric-k">在轨活跃卫星</span>
          <span class="tg-metric-v accent">${Number(sat.count || 0).toLocaleString()}</span>
          <span class="tg-metric-s">${esc(rankTxt)}</span>
        </div>
        <div class="tg-metric">
          <span class="tg-metric-k">当地时间</span>
          <span class="tg-metric-v">${esc(d.local_time || '--:--')}</span>
          <span class="tg-metric-s">${esc(d.tz_label || 'UTC')}</span>
        </div>
        <div class="tg-metric">
          <span class="tg-metric-k">距 ISS 直线</span>
          <span class="tg-metric-v good">${Math.round(d.iss_distance_km || 0).toLocaleString()}</span>
          <span class="tg-metric-s">km 大圆距离</span>
        </div>
      </div>

      <div class="tg-section">
        <div class="tg-sec-h"><span>航天架构与测控能力</span><span class="tg-sec-tag">${d.has_detail ? '深度档案' : '基础档案'}</span></div>
        <div class="tg-kv-list">
          <div class="tg-kv"><span class="k">航天机构</span><span class="v">${esc(d.agency)}</span></div>
          <div class="tg-kv"><span class="k">能力层级</span><span class="v">${esc(d.tier)}</span></div>
          <div class="tg-kv"><span class="k">深空/测控</span><span class="v">${esc(d.dsn_station)}</span></div>
        </div>
        <ul class="tg-bullets" style="margin-top:4px;">${hlHtml}</ul>
      </div>

      <div class="tg-section">
        <div class="tg-sec-h"><span>主要航天发射场 (${sites.length})</span><span class="tg-sec-tag">点击聚焦</span></div>
        <div style="display:flex;flex-direction:column;gap:6px;">${sitesHtml}</div>
      </div>

      <div class="tg-section">
        <div class="tg-sec-h"><span>${esc(d.capital || country.zh)} · 地面气象与观星</span><span class="tg-sec-tag">${wxSrcTag}</span></div>
        <div class="tg-kv-list">
          <div class="tg-kv"><span class="k">实况天气</span><span class="v">${esc(wx.weather || '--')} · ${esc(wx.temp)}°C · 湿度 ${esc(wx.humidity)}%</span></div>
          <div class="tg-kv"><span class="k">风力 / 云量</span><span class="v">${esc(wx.wind_dir)} ${esc(wx.wind_power)}级 · 云量 ${wx.cloud_cover != null ? esc(wx.cloud_cover) + '%' : '--'}</span></div>
          <div class="tg-kv"><span class="k">观星评分</span><span class="v" style="color:var(--good);">${esc(wx.observing_score)} / 100 (${esc(wx.observing_grade)})</span></div>
        </div>
      </div>

      <div class="tg-section">
        <div class="tg-sec-h"><span>ISS 过境雷达预测</span><span class="tg-sec-tag">1500 km 覆盖锥</span></div>
        <div id="tg-pass-box"><div class="tg-kv"><span class="k">点击上方「设为 ISS 观测点」生成该国专属过境窗口与覆盖锥</span></div></div>
      </div>
    `;

    document.getElementById('tg-set-obs-btn')?.addEventListener('click', () => {
      applyObserverVisual(d.lat, d.lon, `${d.name} (${d.capital})`, true);
    });
    document.getElementById('tg-fly-iss-btn')?.addEventListener('click', () => selectStation('ISS'));
    body.querySelectorAll('.tg-site-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const site = state.launchSites.find((s) => s.id === btn.dataset.siteId);
        if (site) selectLaunchSite(site);
      });
    });
  }

  function selectLaunchSite(site) {
    if (!site) return;
    state.selectedTarget = { kind: 'site', id: site.id, lat: site.lat, lon: site.lon, name: site.name };
    placeReticle(site.lat, site.lon);
    flyCameraTo(site.lat, site.lon, 3.85);
    openDrawer();
    highlightRailActive('site', site.id);

    const distIss = Math.round(haversineKm(site.lat, site.lon, state.iss.lat, state.iss.lon));
    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');

    if (headTitle) headTitle.textContent = site.name;
    if (headCode) headCode.textContent = 'LAUNCHPAD';
    if (headMeta) headMeta.textContent = `${site.en} · ${site.lat.toFixed(3)}°, ${site.lon.toFixed(3)}°`;
    if (body) {
      body.innerHTML = `
        <div class="tg-action-row">
          <button class="tg-btn-primary" id="tg-site-obs-btn">设为观测点并算过境</button>
          <button class="tg-btn-ghost" id="tg-site-country-btn">所属国档案</button>
        </div>
        <div class="tg-metrics-strip">
          <div class="tg-metric">
            <span class="tg-metric-k">发射场纬度</span>
            <span class="tg-metric-v accent">${site.lat.toFixed(2)}°</span>
            <span class="tg-metric-s">${Math.abs(site.lat) < 25 ? '低纬加速优势' : '中高纬/极轨'}</span>
          </div>
          <div class="tg-metric">
            <span class="tg-metric-k">所属国家</span>
            <span class="tg-metric-v" style="font-size:13px;">${esc(site.country)}</span>
            <span class="tg-metric-s">${esc(site.code)}</span>
          </div>
          <div class="tg-metric">
            <span class="tg-metric-k">距 ISS 直线</span>
            <span class="tg-metric-v good">${distIss.toLocaleString()}</span>
            <span class="tg-metric-s">km</span>
          </div>
        </div>
        <div class="tg-section">
          <div class="tg-sec-h"><span>发射场技术规格</span><span class="tg-sec-tag">${esc(site.operator)}</span></div>
          <div class="tg-kv-list">
            <div class="tg-kv"><span class="k">主力火箭</span><span class="v">${esc(site.rockets)}</span></div>
            <div class="tg-kv"><span class="k">典型轨道</span><span class="v">${esc(site.orbit_types)}</span></div>
          </div>
          <p style="font-size:12px;line-height:1.6;color:#cfe0ef;margin-top:4px;">${esc(site.summary)}</p>
        </div>
        <div class="tg-section">
          <div class="tg-sec-h"><span>ISS 过境雷达预测</span><span class="tg-sec-tag">1500 km 覆盖锥</span></div>
          <div id="tg-pass-box"></div>
        </div>
      `;
      document.getElementById('tg-site-obs-btn')?.addEventListener('click', () => {
        applyObserverVisual(site.lat, site.lon, site.name, true);
      });
      document.getElementById('tg-site-country-btn')?.addEventListener('click', () => {
        const c = state.countryByCode.get(site.code);
        if (c) selectCountry(c, true);
      });
      applyObserverVisual(site.lat, site.lon, site.name, true);
    }
  }

  function selectStation(stationId) {
    const isISS = stationId === 'ISS';
    const lat = isISS ? state.iss.lat : state.css.lat;
    const lon = isISS ? state.iss.lon : state.css.lon;
    state.selectedTarget = { kind: 'station', id: stationId, lat, lon };
    placeReticle(lat, lon);
    flyCameraTo(lat, lon, 4.4);
    openDrawer();

    const distObs = Math.round(haversineKm(lat, lon, state.observer.lat, state.observer.lon));
    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');

    if (headTitle) headTitle.textContent = isISS ? '国际空间站 ISS' : '中国空间站 · 天宫';
    if (headCode) headCode.textContent = isISS ? 'NORAD 25544' : 'CSS TIANHE';
    if (headMeta) headMeta.textContent = `星下点 ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
    if (body) {
      body.innerHTML = `
        <div class="tg-metrics-strip">
          <div class="tg-metric">
            <span class="tg-metric-k">轨道高度</span>
            <span class="tg-metric-v accent">${isISS ? '408' : '392'} km</span>
            <span class="tg-metric-s">近地轨道 LEO</span>
          </div>
          <div class="tg-metric">
            <span class="tg-metric-k">轨道倾角</span>
            <span class="tg-metric-v">${isISS ? '51.6°' : '41.5°'}</span>
            <span class="tg-metric-s">约 92 分钟/圈</span>
          </div>
          <div class="tg-metric">
            <span class="tg-metric-k">距当前观测点</span>
            <span class="tg-metric-v good">${distObs.toLocaleString()}</span>
            <span class="tg-metric-s">km</span>
          </div>
        </div>
        <div class="tg-section">
          <div class="tg-sec-h"><span>空间站实时遥测</span><span class="tg-sec-tag">${isISS ? (state.iss.source === 'live' ? '实时' : '推算') : '轨道推算'}</span></div>
          <div class="tg-kv-list">
            <div class="tg-kv"><span class="k">第一宇宙速度</span><span class="v">7.66 km/s (约 27,600 km/h)</span></div>
            <div class="tg-kv"><span class="k">每日绕地圈数</span><span class="v">约 15.5 圈</span></div>
            <div class="tg-kv"><span class="k">当前观测参考</span><span class="v">${esc(state.observer.name)}</span></div>
          </div>
        </div>
        <div class="tg-section">
          <div class="tg-sec-h"><span>对当前观测点的 ISS 过境预测</span><span class="tg-sec-tag">1500 km 覆盖锥</span></div>
          <div id="tg-pass-box"></div>
        </div>
      `;
      fetchAndRenderPasses(state.observer.lat, state.observer.lon, state.observer.name);
    }
  }

  function selectCity(city) {
    if (!city) return;
    state.selectedTarget = { kind: 'city', name: city.city, lat: city.lat, lon: city.lon };
    placeReticle(city.lat, city.lon);
    flyCameraTo(city.lat, city.lon, 4.2);
    openDrawer();

    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');

    if (headTitle) headTitle.textContent = `${city.city} · 地面信标`;
    if (headCode) headCode.textContent = city.code;
    if (headMeta) headMeta.textContent = `${city.lat.toFixed(2)}°, ${city.lon.toFixed(2)}° · ${city.is_night ? '当前夜间' : '当前白昼'}`;
    if (body) {
      body.innerHTML = `
        <div class="tg-action-row">
          <button class="tg-btn-primary" id="tg-city-obs-btn">设为观测点</button>
          <button class="tg-btn-ghost" id="tg-city-country-btn">查看所属国</button>
        </div>
        <div class="tg-metrics-strip">
          <div class="tg-metric"><span class="tg-metric-k">气温</span><span class="tg-metric-v accent">${esc(city.temp)}°C</span><span class="tg-metric-s">${esc(city.weather)}</span></div>
          <div class="tg-metric"><span class="tg-metric-k">空气 AQI</span><span class="tg-metric-v">${esc(city.aqi)}</span><span class="tg-metric-s">地面大气</span></div>
          <div class="tg-metric"><span class="tg-metric-k">观星评分</span><span class="tg-metric-v good">${esc(city.observing_score)}</span><span class="tg-metric-s">${esc(city.observing_grade)}</span></div>
        </div>
        <div class="tg-section">
          <div class="tg-sec-h"><span>ISS 过境窗口预测</span><span class="tg-sec-tag">1500 km 覆盖锥</span></div>
          <div id="tg-pass-box"></div>
        </div>
      `;
      document.getElementById('tg-city-obs-btn')?.addEventListener('click', () => applyObserverVisual(city.lat, city.lon, city.city, true));
      document.getElementById('tg-city-country-btn')?.addEventListener('click', () => {
        const c = state.countryByCode.get(city.code);
        if (c) selectCountry(c, true);
      });
      applyObserverVisual(city.lat, city.lon, city.city, true);
    }
  }

  function openObserverDossier(lat, lon, label) {
    placeReticle(lat, lon);
    flyCameraTo(lat, lon, 4.3);
    openDrawer();
    const headTitle = document.getElementById('tg-dr-title');
    const headCode = document.getElementById('tg-dr-code');
    const headMeta = document.getElementById('tg-dr-meta');
    const body = document.getElementById('tg-dr-body');

    if (headTitle) headTitle.textContent = label;
    if (headCode) headCode.textContent = 'OBSERVER';
    if (headMeta) headMeta.textContent = `${lat.toFixed(3)}°, ${lon.toFixed(3)}° · 覆盖半径 1,500 km`;
    if (body) {
      body.innerHTML = `
        <div class="tg-section">
          <div class="tg-sec-h"><span>自定义观测站 · ISS 过境雷达</span><span class="tg-sec-tag">已标定覆盖锥</span></div>
          <div id="tg-pass-box"></div>
        </div>
      `;
    }
    applyObserverVisual(lat, lon, label, true);
  }

  // ── 6. 左侧速览榜单 & 搜索框 & 控制条绑定 ──
  function renderRailList() {
    const body = document.getElementById('tg-rail-body');
    if (!body) return;
    if (state.railTab === 'countries') {
      const ranked = [...state.satcatMap.entries()]
        .map(([code, info]) => ({ code, count: info.count, rank: info.rank, country: state.countryByCode.get(code), fallbackName: info.name }))
        .filter((x) => x.country)
        .sort((a, b) => b.count - a.count)
        .slice(0, 24);
      body.innerHTML = ranked.map((x) => `
        <button class="tg-rail-row" data-kind="country" data-id="${esc(x.code)}">
          <div style="min-width:0;">
            <div class="tg-rail-name">${esc(x.country.zh)}</div>
            <div class="tg-rail-sub">#${x.rank} · ${esc(x.code)} · ${esc(x.country.r)}</div>
          </div>
          <span class="tg-rail-val">${x.count.toLocaleString()}</span>
        </button>`).join('');
    } else {
      body.innerHTML = state.launchSites.map((s) => `
        <button class="tg-rail-row" data-kind="site" data-id="${esc(s.id)}">
          <div style="min-width:0;">
            <div class="tg-rail-name">${esc(s.name)}</div>
            <div class="tg-rail-sub">${esc(s.country)} · ${esc(s.operator)}</div>
          </div>
          <span class="tg-rail-val site">${s.lat.toFixed(0)}°</span>
        </button>`).join('');
    }

    body.querySelectorAll('.tg-rail-row').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.kind === 'country') {
          const c = state.countryByCode.get(btn.dataset.id);
          if (c) selectCountry(c, true);
        } else {
          const s = state.launchSites.find((x) => x.id === btn.dataset.id);
          if (s) selectLaunchSite(s);
        }
      });
    });
  }

  function highlightRailActive(kind, id) {
    document.querySelectorAll('#tg-rail-body .tg-rail-row').forEach((r) => {
      r.classList.toggle('active', r.dataset.kind === kind && r.dataset.id === id);
    });
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    document.querySelectorAll('#tg-view-seg .tg-seg-btn').forEach((b) => {
      b.classList.toggle('on', b.dataset.mode === mode);
    });
    if (!earthHoloMesh) return;
    if (mode === 'photo') {
      earthHoloMesh.visible = false;
      geoWireMesh.visible = false;
      photoEarthMesh.visible = true;
      photoCloudsMesh.visible = true;
      if (allBordersLine) allBordersLine.material.opacity = 0.34;
    } else if (mode === 'vector') {
      earthHoloMesh.visible = true;
      geoWireMesh.visible = false;
      photoEarthMesh.visible = false;
      photoCloudsMesh.visible = false;
      holoUniforms.uMode.value = 1.0;
      if (allBordersLine) allBordersLine.material.opacity = 0.78;
    } else {
      earthHoloMesh.visible = true;
      geoWireMesh.visible = true;
      photoEarthMesh.visible = false;
      photoCloudsMesh.visible = false;
      holoUniforms.uMode.value = 0.0;
      if (allBordersLine) allBordersLine.material.opacity = 0.58;
    }
  }

  function toggleLayer(layerKey) {
    state.layers[layerKey] = !state.layers[layerKey];
    const on = state.layers[layerKey];
    document.querySelectorAll(`.tg-layer-btn[data-layer="${layerKey}"]`).forEach((b) => b.classList.toggle('on', on));
    if (layerKey === 'satellites') {
      if (satPoints) satPoints.visible = on;
      if (issGroup) issGroup.visible = on;
      if (issRing) issRing.visible = on;
      if (cssGroup) cssGroup.visible = on;
      if (cssRing) cssRing.visible = on;
    } else if (layerKey === 'sites' && sitesGroup) {
      sitesGroup.visible = on;
    } else if (layerKey === 'cities' && citiesGroup) {
      citiesGroup.visible = on;
    } else if (layerKey === 'dayNight' && holoUniforms) {
      holoUniforms.uDayNight.value = on ? 1.0 : 0.0;
    } else if (layerKey === 'radar' && holoUniforms) {
      holoUniforms.uScanOn.value = on ? 1.0 : 0.0;
    }
  }

  function setPickObserverMode(enabled) {
    state.pickObserverMode = !!enabled;
    if (state.pickObserverMode) {
      if (state.measureMode) setMeasureMode(false);
      if (state.calcMode) setCalcMode(false);
    }
    const wrap = document.getElementById('tg-canvas-wrap');
    const banner = document.getElementById('tg-pick-banner');
    const bannerTxt = document.getElementById('tg-pick-text');
    const btn = document.querySelector('.tg-layer-btn[data-action="pick-obs"]');
    if (wrap) wrap.classList.toggle('pick-observer', state.pickObserverMode || state.measureMode);
    if (banner && bannerTxt) {
      if (state.pickObserverMode) {
        bannerTxt.textContent = '点击地球表面任意位置即可设为虚拟观测站，计算专属 ISS/天宫过境窗口';
        banner.classList.add('show');
      } else if (!state.measureMode) {
        banner.classList.remove('show');
      }
    }
    if (btn) btn.classList.toggle('on', state.pickObserverMode);
  }

  function bindUIEvents() {
    // 视图切换
    document.querySelectorAll('#tg-view-seg .tg-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => setViewMode(btn.dataset.mode));
    });
    // 图层开关
    document.querySelectorAll('.tg-layer-btn[data-layer]').forEach((btn) => {
      btn.addEventListener('click', () => toggleLayer(btn.dataset.layer));
    });
    // 实用工具：自由标定观测点 / 双点测距 / 轨道物理计算器
    document.querySelector('.tg-layer-btn[data-action="pick-obs"]')?.addEventListener('click', () => {
      setPickObserverMode(!state.pickObserverMode);
    });
    document.querySelector('.tg-layer-btn[data-action="measure"]')?.addEventListener('click', () => {
      setMeasureMode(!state.measureMode);
    });
    document.querySelector('.tg-layer-btn[data-action="calc"]')?.addEventListener('click', () => {
      setCalcMode(!state.calcMode);
    });
    document.getElementById('tg-pick-cancel')?.addEventListener('click', () => {
      setPickObserverMode(false);
      if (state.measureMode) setMeasureMode(false);
    });

    // 左侧栏 Tab 与折叠
    document.querySelectorAll('.tg-rail-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.railTab = tab.dataset.rtab;
        document.querySelectorAll('.tg-rail-tab').forEach((t) => t.classList.toggle('on', t === tab));
        renderRailList();
      });
    });
    document.getElementById('tg-rail-close')?.addEventListener('click', () => setRailCollapsed(true));
    document.getElementById('tg-rail-open')?.addEventListener('click', () => {
      // 窄屏下展开左侧榜单时自动收起底部抽屉，彻底避免重叠
      if (window.innerWidth <= 820) closeDrawer();
      setRailCollapsed(false);
    });
    if (window.innerWidth <= 820) setRailCollapsed(true);

    // 巡航自转与一键重置视角（大屏演示友好）
    const autoRotBtn = document.getElementById('tg-autorot-btn');
    autoRotBtn?.addEventListener('click', () => {
      if (!controls) return;
      const next = !controls.autoRotate;
      controls.autoRotate = next && !prefersReducedMotion();
      autoRotBtn.classList.toggle('on', controls.autoRotate);
      autoRotBtn.textContent = controls.autoRotate ? '巡航中' : '巡航';
    });
    document.getElementById('tg-reset-cam-btn')?.addEventListener('click', () => {
      if (controls) {
        controls.autoRotate = false;
        if (autoRotBtn) {
          autoRotBtn.classList.remove('on');
          autoRotBtn.textContent = '巡航';
        }
      }
      flyCameraTo(26, 108, 6.2);
    });

    // 右侧抽屉关闭
    document.getElementById('tg-dr-close')?.addEventListener('click', closeDrawer);

    // 卫星分类筛选
    document.querySelectorAll('.tg-sf-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.satFilter = pill.dataset.satcat;
        document.querySelectorAll('.tg-sf-pill').forEach((p) => p.classList.toggle('on', p === pill));
        updateSatellitePositions((performance.now() - state.startTs) / 1000);
      });
    });

    // 搜索框（支持国家中文/英文/ISO、发射场、ISS/天宫）
    const input = document.getElementById('tg-search-input');
    const clearBtn = document.getElementById('tg-search-clear');
    const resBox = document.getElementById('tg-search-results');

    const renderSearch = (q) => {
      const kw = (q || '').trim().toLowerCase();
      if (clearBtn) clearBtn.classList.toggle('show', kw.length > 0);
      if (!kw) {
        if (resBox) resBox.classList.remove('open');
        return;
      }
      const matches = [];
      if ('iss 国际空间站 zarya'.includes(kw)) {
        matches.push({ kind: 'station', id: 'ISS', label: '国际空间站 ISS', badge: '空间站' });
      }
      if ('css 天宫 中国空间站 tianhe'.includes(kw)) {
        matches.push({ kind: 'station', id: 'CSS', label: '中国空间站 · 天宫', badge: '空间站' });
      }
      // 国家名称精确/前缀匹配优先于发射场，搜索"美国"/"中国"时国家排第一位
      for (const c of state.countries) {
        if (c.zh.toLowerCase().includes(kw) || c.en.toLowerCase().includes(kw) || c.c.toLowerCase() === kw) {
          const exact = c.zh.toLowerCase() === kw || c.c.toLowerCase() === kw || c.en.toLowerCase() === kw;
          matches.push({ kind: 'country', obj: c, label: `${c.zh} · ${c.en}`, badge: c.c, prio: exact ? 0 : 1 });
        }
      }
      for (const s of state.launchSites) {
        if (s.name.toLowerCase().includes(kw) || s.en.toLowerCase().includes(kw) || s.country.toLowerCase().includes(kw)) {
          matches.push({ kind: 'site', obj: s, label: `${s.name} (${s.country})`, badge: '发射场', prio: 2 });
        }
      }
      matches.sort((a, b) => (a.prio ?? 0) - (b.prio ?? 0));
      const top = matches.slice(0, 10);
      if (!top.length) {
        resBox.innerHTML = '<div class="tg-sr-empty">未匹配到国家、发射场或空间站</div>';
      } else {
        resBox.innerHTML = top.map((m, idx) =>
          `<button class="tg-sr-item" data-idx="${idx}"><span>${esc(m.label)}</span><span class="tg-sr-kind ${m.kind === 'site' ? 'site' : ''}">${esc(m.badge)}</span></button>`
        ).join('');
        resBox.querySelectorAll('.tg-sr-item').forEach((btn) => {
          btn.addEventListener('click', () => {
            const item = top[Number(btn.dataset.idx)];
            resBox.classList.remove('open');
            input.value = '';
            if (clearBtn) clearBtn.classList.remove('show');
            if (item.kind === 'country') selectCountry(item.obj, true);
            else if (item.kind === 'site') selectLaunchSite(item.obj);
            else if (item.kind === 'station') selectStation(item.id);
          });
        });
      }
      resBox.classList.add('open');
    };

    input?.addEventListener('input', (e) => renderSearch(e.target.value));
    input?.addEventListener('focus', (e) => { if (e.target.value.trim()) renderSearch(e.target.value); });
    clearBtn?.addEventListener('click', () => {
      if (input) input.value = '';
      renderSearch('');
      input?.focus();
    });
    document.addEventListener('click', (e) => {
      if (resBox && !e.target.closest('.tg-search-wrap')) resBox.classList.remove('open');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.active) {
        if (state.pickObserverMode) setPickObserverMode(false);
        else if (resBox?.classList.contains('open')) resBox.classList.remove('open');
        else closeDrawer();
      }
    });
  }

  // ── 7. 渲染循环与生命周期 ──
  function handleResize() {
    if (!renderer || !camera) return;
    const wrap = document.getElementById('tg-canvas-wrap');
    if (!wrap) return;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (w < 10 || h < 10) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function tick(now) {
    if (!state.active) {
      animId = null;
      return;
    }
    animId = requestAnimationFrame(tick);
    const elapsed = (now - state.startTs) / 1000;
    const rm = prefersReducedMotion();

    if (holoUniforms && !rm) {
      holoUniforms.uTime.value = elapsed;
    }
    if (photoCloudsMesh && photoCloudsMesh.visible && !rm) {
      photoCloudsMesh.rotation.y += 0.00018;
    }
    if (state.layers.satellites && !rm) {
      updateSatellitePositions(elapsed);
    }
    if (state.layers.sites && !rm) {
      for (let i = 0; i < sitePulseRings.length; i++) {
        const ring = sitePulseRings[i];
        const p = (elapsed * 0.9 + ring.userData.phase) % 1;
        const sc = 0.8 + p * 1.4;
        ring.scale.set(sc, sc, 1);
        ring.material.opacity = (1 - p) * 0.7;
      }
    }
    if (reticleRing && reticleRing.visible && !rm) {
      reticleRing.rotation.z = elapsed * 0.6;
    }

    // 平滑相机飞行
    if (state.flyAnim) {
      const k = Math.min(1, (now - state.flyAnim.t0) / state.flyAnim.dur);
      const ease = 1 - Math.pow(1 - k, 3);
      camera.position.copy(state.flyAnim.from).lerp(state.flyAnim.to, ease);
      if (k >= 1) state.flyAnim = null;
    }

    controls.update();
    renderer.render(scene, camera);
  }

  function updateUTCClock() {
    const el = document.getElementById('tg-utc-clk');
    if (!el) return;
    const d = new Date();
    el.textContent = d.toISOString().slice(11, 19);
  }

  function mount() {
    if (state.mounted) {
      resume();
      return;
    }
    state.mounted = true;
    state.active = true;
    initThree();
    bindUIEvents();
    updateUTCClock();
    state.clockTimer = setInterval(() => {
      if (!state.active) return;
      updateUTCClock();
      updateSunDirection();
    }, 1000);
    state.issTimer = setInterval(() => {
      if (state.active) refreshISS();
    }, 15000);
    loadAllData();
    handleResize();
    tick(performance.now());
  }

  function resume() {
    if (!state.mounted) {
      mount();
      return;
    }
    state.active = true;
    setTimeout(handleResize, 60);
    updateUTCClock();
    updateSunDirection();
    if (!animId) tick(performance.now());
  }

  function pause() {
    state.active = false;
    if (animId) {
      cancelAnimationFrame(animId);
      animId = null;
    }
  }

  window.TacticalGlobe = {
    mount,
    resume,
    pause,
    setViewMode,
    toggleLayer,
    selectCountryByCode: (code) => {
      const c = state.countryByCode.get((code || '').toUpperCase());
      if (c) selectCountry(c, true);
    },
    selectLaunchSiteById: (id) => {
      const s = state.launchSites.find((x) => x.id === id);
      if (s) selectLaunchSite(s);
    },
    selectStation,
    setObserver: (lat, lon, name) => applyObserverVisual(lat, lon, name, true),
    openMeasure: () => setMeasureMode(true),
    openCalculator: () => setCalcMode(true),
    getState: () => ({
      mounted: state.mounted,
      active: state.active,
      viewMode: state.viewMode,
      countryCount: state.countries.length,
      launchSiteCount: state.launchSites.length,
      satCount: state.sats.length,
      cityCount: state.cities.length,
      selectedTarget: state.selectedTarget,
      observer: state.observer,
    }),
  };
})();
