'use strict';
/* Photorealistic Three.js citrus tree with procedural PBR textures, natural IBL,
   multi-height organic branching, dense clumped canopy with GPU wind & translucency,
   sculpted oil-pore tangerines, mossy root bed, and interactive harvest physics.
   The SVG vector tree remains available when WebGL or the CDN is unavailable. */
(() => {
  const stage = document.querySelector('.tree-stage');
  const fallback = document.getElementById('citrus-tree');
  if (!stage || !fallback || !window.THREE) return;
  const T = window.THREE;

  let renderer;
  try {
    renderer = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
  } catch (_) {
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'tree-canvas';
  renderer.domElement.setAttribute('tabindex', '0');
  renderer.domElement.setAttribute('role', 'group');
  renderer.domElement.setAttribute('aria-roledescription', '인터랙티브 3D 귤나무');
  renderer.domElement.setAttribute('aria-label', '3D 귤나무. 열매를 누르거나 드래그해 흔들 수 있습니다.');
  renderer.domElement.setAttribute('aria-describedby', 'tree-keyboard-hint');
  stage.insertBefore(renderer.domElement, fallback);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  // Deterministic PRNG & tileable 2D fBm noise
  function makeRng(initialSeed) {
    let s = initialSeed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  function hash2(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function tileNoise(x, y, px, py, seed) {
    const gx = x * px;
    const gy = y * py;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % px) + px) % px;
    const iy0 = ((y0 % py) + py) % py;
    const ix1 = (ix0 + 1) % px;
    const iy1 = (iy0 + 1) % py;
    const n00 = hash2(ix0, iy0, seed);
    const n10 = hash2(ix1, iy0, seed);
    const n01 = hash2(ix0, iy1, seed);
    const n11 = hash2(ix1, iy1, seed);
    return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
  }
  function fbmTile(x, y, px, py, octaves, seed) {
    let value = 0;
    let amp = 0.5;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      value += amp * tileNoise(x, y, px << o, py << o, seed + o * 31);
      norm += amp;
      amp *= 0.5;
    }
    return value / norm;
  }

  function configureTexture(canvas, isColor = true, repeat = false) {
    const tex = new T.CanvasTexture(canvas);
    tex.anisotropy = maxAniso;
    if (isColor) tex.encoding = T.sRGBEncoding;
    if (repeat) {
      tex.wrapS = T.RepeatWrapping;
      tex.wrapT = T.RepeatWrapping;
    }
    tex.needsUpdate = true;
    return tex;
  }

  // 1. Balanced Natural Daylight IBL Environment Map (controlled intensity so foliage stays deep green)
  function createNaturalEnvironment() {
    const envScene = new T.Scene();
    const pmrem = new T.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const domeCanvas = document.createElement('canvas');
    domeCanvas.width = 512;
    domeCanvas.height = 256;
    const ctx = domeCanvas.getContext('2d');
    const skyGrad = ctx.createLinearGradient(0, 0, 0, 256);
    skyGrad.addColorStop(0.0, '#6e94ba');
    skyGrad.addColorStop(0.32, '#9eb9ce');
    skyGrad.addColorStop(0.50, '#d8d3c5');
    skyGrad.addColorStop(0.68, '#8d8370');
    skyGrad.addColorStop(1.0, '#4f493e');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, 512, 256);

    // Focused golden morning sun highlight
    const sunGrad = ctx.createRadialGradient(132, 60, 2, 132, 60, 58);
    sunGrad.addColorStop(0.0, 'rgba(255, 248, 224, 1)');
    sunGrad.addColorStop(0.28, 'rgba(255, 232, 190, 0.78)');
    sunGrad.addColorStop(1.0, 'rgba(255, 224, 175, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, 512, 256);

    const domeTex = new T.CanvasTexture(domeCanvas);
    domeTex.encoding = T.sRGBEncoding;
    envScene.add(new T.Mesh(
      new T.SphereGeometry(20, 32, 16),
      new T.MeshBasicMaterial({ map: domeTex, side: T.BackSide })
    ));

    // Crisp specular key light panel for subtle glossy glints on fruit & leaves
    const sunCard = new T.Mesh(
      new T.PlaneGeometry(5.5, 5.5),
      new T.MeshBasicMaterial({ color: new T.Color(1.55, 1.44, 1.24), side: T.DoubleSide })
    );
    sunCard.position.set(-7.5, 10.5, 7.5);
    sunCard.lookAt(0, 0, 0);
    envScene.add(sunCard);

    const envRT = pmrem.fromScene(envScene, 0.045);
    domeTex.dispose();
    pmrem.dispose();
    return envRT.texture;
  }

  // 2. Procedural Citrus Woody Bark Maps (deep vertical fissures, lenticels, moss flecks)
  function createBarkMaps() {
    const size = 256;
    const albedoCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
    albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;
    const aCtx = albedoCanvas.getContext('2d');
    const bCtx = bumpCanvas.getContext('2d');
    const rCtx = roughCanvas.getContext('2d');
    const aImg = aCtx.createImageData(size, size);
    const bImg = bCtx.createImageData(size, size);
    const rImg = rCtx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const warp = (fbmTile(u, v, 4, 4, 3, 17) - 0.5) * 0.16;
        const ridge = fbmTile(u + warp, v, 16, 3, 4, 41);
        const fine = fbmTile(u, v, 32, 20, 3, 83);
        const lenticel = tileNoise(u, v, 7, 38, 109);
        const lichen = fbmTile(u, v, 6, 6, 3, 211);

        const furrow = Math.pow(Math.max(0, Math.min(1, ridge * 0.76 + fine * 0.24)), 1.45);
        const lenticelMark = lenticel > 0.88 ? (lenticel - 0.88) * 4.2 : 0;
        const lichenBlend = lichen > 0.74 ? Math.min(1, (lichen - 0.74) * 3.0) * 0.38 : 0;

        // Natural warm weathered gray-brown citrus bark (visible grain even in shade)
        let r = 74 + furrow * 78 + lenticelMark * 24;
        let g = 58 + furrow * 62 + lenticelMark * 19;
        let b = 45 + furrow * 46 + lenticelMark * 14;

        // Subtle sage-olive lichen flecks
        r = r * (1 - lichenBlend) + 114 * lichenBlend;
        g = g * (1 - lichenBlend) + 126 * lichenBlend;
        b = b * (1 - lichenBlend) + 92 * lichenBlend;

        const idx = (y * size + x) * 4;
        aImg.data[idx] = Math.min(255, r);
        aImg.data[idx + 1] = Math.min(255, g);
        aImg.data[idx + 2] = Math.min(255, b);
        aImg.data[idx + 3] = 255;

        const bumpVal = Math.max(0, Math.min(255, Math.round((furrow * 0.8 + fine * 0.2 + lenticelMark * 0.12) * 255)));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
        bImg.data[idx + 3] = 255;

        const roughVal = Math.max(198, Math.min(250, Math.round((0.96 - furrow * 0.14) * 255)));
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
        rImg.data[idx + 3] = 255;
      }
    }
    aCtx.putImageData(aImg, 0, 0);
    bCtx.putImageData(bImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);
    return {
      map: configureTexture(albedoCanvas, true, true),
      bumpMap: configureTexture(bumpCanvas, false, true),
      roughnessMap: configureTexture(roughCanvas, false, true)
    };
  }

  // 3. Procedural Jeju Tangerine Peel Maps (rich saturated orange + thousands of oil gland pores)
  function createFruitMaps() {
    const w = 512;
    const h = 256;
    const albedoCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    albedoCanvas.width = bumpCanvas.width = roughCanvas.width = w;
    albedoCanvas.height = bumpCanvas.height = roughCanvas.height = h;
    const aCtx = albedoCanvas.getContext('2d');
    const bCtx = bumpCanvas.getContext('2d');
    const rCtx = roughCanvas.getContext('2d');

    // Vibrant sun-ripened Jeju tangerine orange with subtle olive-gold stem shoulder
    const grad = aCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#a68c1e');
    grad.addColorStop(0.08, '#f07f0e');
    grad.addColorStop(0.24, '#ff860d');
    grad.addColorStop(0.60, '#fa7308');
    grad.addColorStop(0.88, '#ee6506');
    grad.addColorStop(1.0, '#d45608');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, 0, w, h);

    bCtx.fillStyle = '#d4d4d4';
    bCtx.fillRect(0, 0, w, h);
    rCtx.fillStyle = '#5c5c5c';
    rCtx.fillRect(0, 0, w, h);

    // Subtle organic sun-ripened golden blush & warm orange mottling
    const rng = makeRng(4409);
    for (let i = 0; i < 160; i++) {
      const cx = rng() * w;
      const cy = rng() * h;
      const rad = 16 + rng() * 38;
      const bright = rng() > 0.42;
      const mGrad = aCtx.createRadialGradient(cx, cy, 1, cx, cy, rad);
      mGrad.addColorStop(0, bright ? 'rgba(255, 178, 36, 0.18)' : 'rgba(218, 78, 4, 0.14)');
      mGrad.addColorStop(1, 'rgba(255, 128, 12, 0)');
      aCtx.fillStyle = mGrad;
      aCtx.beginPath();
      aCtx.arc(cx, cy, rad, 0, Math.PI * 2);
      aCtx.fill();
    }

    // Citrus peel oil-gland dimples (crisp tactile pores)
    for (let i = 0; i < 4200; i++) {
      const x = rng() * w;
      const y = 8 + rng() * (h - 16);
      const lat = (y / h - 0.5) * Math.PI;
      const stretch = 1 / Math.max(0.28, Math.cos(lat));
      const rx = (1.15 + rng() * 1.15) * Math.min(2.6, stretch);
      const ry = 1.15 + rng() * 1.15;

      // Subtle warm amber oil-gland pore tint
      aCtx.fillStyle = `rgba(176, 66, 0, ${0.15 + rng() * 0.12})`;
      aCtx.beginPath();
      aCtx.ellipse(x, y, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
      aCtx.fill();

      // Deep pore pit + raised rim in bump map
      const dGrad = bCtx.createRadialGradient(x, y, 0.1, x, y, Math.max(rx, ry) * 1.3);
      dGrad.addColorStop(0.0, 'rgba(22, 22, 22, 0.92)');
      dGrad.addColorStop(0.52, 'rgba(128, 128, 128, 0.55)');
      dGrad.addColorStop(0.85, 'rgba(248, 248, 248, 0.42)');
      dGrad.addColorStop(1.0, 'rgba(212, 212, 212, 0)');
      bCtx.fillStyle = dGrad;
      bCtx.beginPath();
      bCtx.ellipse(x, y, rx * 1.3, ry * 1.3, 0, 0, Math.PI * 2);
      bCtx.fill();

      rCtx.fillStyle = `rgba(155, 155, 155, ${0.38 + rng() * 0.25})`;
      rCtx.beginPath();
      rCtx.ellipse(x, y, rx * 0.9, ry * 0.9, 0, 0, Math.PI * 2);
      rCtx.fill();
    }

    return {
      map: configureTexture(albedoCanvas, true, true),
      bumpMap: configureTexture(bumpCanvas, false, true),
      roughnessMap: configureTexture(roughCanvas, false, true)
    };
  }

  // 4. Procedural Citrus Leaf Maps (deep rich botanical emerald with luminous midrib & pinnate veins)
  function createLeafMaps() {
    const w = 256;
    const h = 512;
    const albedoCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    albedoCanvas.width = bumpCanvas.width = roughCanvas.width = w;
    albedoCanvas.height = bumpCanvas.height = roughCanvas.height = h;
    const aCtx = albedoCanvas.getContext('2d');
    const bCtx = bumpCanvas.getContext('2d');
    const rCtx = roughCanvas.getContext('2d');

    // Deep botanical leaf green (modulated per-instance with bright near-white/green multipliers)
    const leafGrad = aCtx.createLinearGradient(0, h, 0, 0);
    leafGrad.addColorStop(0.0, '#2a5422');
    leafGrad.addColorStop(0.22, '#346629');
    leafGrad.addColorStop(0.68, '#3f762f');
    leafGrad.addColorStop(1.0, '#4f8834');
    aCtx.fillStyle = leafGrad;
    aCtx.fillRect(0, 0, w, h);

    // Rich darkening along blade margins for natural 3D depth
    const edgeGrad = aCtx.createLinearGradient(0, 0, w, 0);
    edgeGrad.addColorStop(0.0, 'rgba(12, 34, 14, 0.36)');
    edgeGrad.addColorStop(0.22, 'rgba(12, 34, 14, 0)');
    edgeGrad.addColorStop(0.5, 'rgba(155, 198, 92, 0.1)');
    edgeGrad.addColorStop(0.78, 'rgba(12, 34, 14, 0)');
    edgeGrad.addColorStop(1.0, 'rgba(12, 34, 14, 0.36)');
    aCtx.fillStyle = edgeGrad;
    aCtx.fillRect(0, 0, w, h);

    // Subtle organic chlorophyll variation
    const rng = makeRng(8821);
    for (let i = 0; i < 420; i++) {
      const px = rng() * w;
      const py = rng() * h;
      const pr = 3 + rng() * 11;
      aCtx.fillStyle = rng() > 0.5 ? 'rgba(120, 175, 65, 0.08)' : 'rgba(10, 32, 12, 0.09)';
      aCtx.beginPath();
      aCtx.arc(px, py, pr, 0, Math.PI * 2);
      aCtx.fill();
    }

    bCtx.fillStyle = '#888888';
    bCtx.fillRect(0, 0, w, h);
    rCtx.fillStyle = '#707070'; // Natural waxy satin sheen (~0.44)
    rCtx.fillRect(0, 0, w, h);

    // Pinnate lateral veins
    const veinPairs = 9;
    for (let i = 1; i <= veinPairs; i++) {
      const t = i / (veinPairs + 1.15);
      const yStart = h * (1 - t * 0.86 - 0.05);
      const yEnd = yStart - h * (0.09 - t * 0.028);
      const reach = w * 0.43 * Math.sin(Math.PI * Math.min(0.95, t * 0.94 + 0.06));
      for (const side of [-1, 1]) {
        const cx1 = w * 0.5 + side * reach * 0.45;
        const cy1 = yStart - h * 0.025;
        const cx2 = w * 0.5 + side * reach * 0.86;
        const cy2 = yEnd + h * 0.025;
        const ex = w * 0.5 + side * reach;
        const ey = yEnd;

        aCtx.strokeStyle = 'rgba(146, 186, 86, 0.46)';
        aCtx.lineWidth = Math.max(1.3, 3.4 * (1 - t * 0.6));
        aCtx.lineCap = 'round';
        aCtx.beginPath();
        aCtx.moveTo(w * 0.5, yStart);
        aCtx.bezierCurveTo(cx1, cy1, cx2, cy2, ex, ey);
        aCtx.stroke();

        bCtx.strokeStyle = 'rgba(220, 220, 220, 0.78)';
        bCtx.lineWidth = Math.max(1.6, 4.4 * (1 - t * 0.6));
        bCtx.beginPath();
        bCtx.moveTo(w * 0.5, yStart);
        bCtx.bezierCurveTo(cx1, cy1, cx2, cy2, ex, ey);
        bCtx.stroke();

        rCtx.strokeStyle = 'rgba(155, 155, 155, 0.55)';
        rCtx.lineWidth = Math.max(1.6, 3.6 * (1 - t * 0.6));
        rCtx.beginPath();
        rCtx.moveTo(w * 0.5, yStart);
        rCtx.bezierCurveTo(cx1, cy1, cx2, cy2, ex, ey);
        rCtx.stroke();
      }
    }

    // Prominent tapering central midrib
    const drawMidrib = (ctx, color, baseWidth) => {
      for (let s = 0; s < 36; s++) {
        const t0 = s / 36;
        const t1 = (s + 1) / 36;
        const y0 = h * (1 - t0 * 0.96);
        const y1 = h * (1 - t1 * 0.96);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.1, baseWidth * (1 - t0 * 0.84));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(w * 0.5, y0);
        ctx.lineTo(w * 0.5, y1);
        ctx.stroke();
      }
    };
    drawMidrib(aCtx, 'rgba(166, 202, 102, 0.82)', 8.0);
    drawMidrib(bCtx, 'rgba(248, 248, 248, 0.92)', 9.5);
    drawMidrib(rCtx, 'rgba(165, 165, 165, 0.65)', 8.0);

    return {
      map: configureTexture(albedoCanvas, true, false),
      bumpMap: configureTexture(bumpCanvas, false, false),
      roughnessMap: configureTexture(roughCanvas, false, false)
    };
  }

  // 5. Procedural Damp Loam Soil, Garden Moss & Soft Contact Shadow Maps
  function createGroundMaps() {
    const size = 512;
    const albedoCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const alphaCanvas = document.createElement('canvas');
    albedoCanvas.width = bumpCanvas.width = alphaCanvas.width = size;
    albedoCanvas.height = bumpCanvas.height = alphaCanvas.height = size;
    const aCtx = albedoCanvas.getContext('2d');
    const bCtx = bumpCanvas.getContext('2d');
    const alCtx = alphaCanvas.getContext('2d');

    const aImg = aCtx.createImageData(size, size);
    const bImg = bCtx.createImageData(size, size);
    const alImg = alCtx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const ny = (y / size) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 2 - 1;
        const dist = Math.hypot(nx, ny);
        const u = x / size;
        const v = y / size;

        const soilN = fbmTile(u, v, 10, 10, 4, 307);
        const fineN = fbmTile(u, v, 30, 30, 3, 409);
        const mossN = fbmTile(u, v, 6, 6, 3, 521);
        const edgeNoise = (fbmTile(u, v, 7, 7, 3, 613) - 0.5) * 0.14;

        // Rich dark damp loam near root collar blending into warm dry garden soil & moss patches
        const centerDark = Math.max(0, 1 - dist * 1.4);
        const mossMask = Math.max(0, Math.min(1, (mossN - 0.44) * 3.5)) * Math.max(0, 1 - dist * 1.05);

        let r = 114 + soilN * 42 + fineN * 18 - centerDark * 44;
        let g = 93 + soilN * 34 + fineN * 15 - centerDark * 36;
        let b = 74 + soilN * 24 + fineN * 11 - centerDark * 28;

        // Velvety olive-emerald garden moss around base
        r = r * (1 - mossMask * 0.68) + (62 + fineN * 24) * (mossMask * 0.68);
        g = g * (1 - mossMask * 0.68) + (90 + fineN * 30) * (mossMask * 0.68);
        b = b * (1 - mossMask * 0.68) + (44 + fineN * 16) * (mossMask * 0.68);

        const fadeDist = dist + edgeNoise;
        const alpha = Math.max(0, Math.min(1, 1 - Math.max(0, (fadeDist - 0.56) / 0.38)));
        const smoothAlpha = alpha * alpha * (3 - 2 * alpha);

        const idx = (y * size + x) * 4;
        aImg.data[idx] = Math.max(0, Math.min(255, r));
        aImg.data[idx + 1] = Math.max(0, Math.min(255, g));
        aImg.data[idx + 2] = Math.max(0, Math.min(255, b));
        aImg.data[idx + 3] = 255;

        const bumpVal = Math.max(0, Math.min(255, Math.round((soilN * 0.52 + fineN * 0.48) * 255)));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
        bImg.data[idx + 3] = 255;

        const aVal = Math.round(smoothAlpha * 255);
        alImg.data[idx] = alImg.data[idx + 1] = alImg.data[idx + 2] = aVal;
        alImg.data[idx + 3] = 255;
      }
    }
    aCtx.putImageData(aImg, 0, 0);
    bCtx.putImageData(bImg, 0, 0);
    alCtx.putImageData(alImg, 0, 0);

    return {
      map: configureTexture(albedoCanvas, true, false),
      bumpMap: configureTexture(bumpCanvas, false, false),
      alphaMap: configureTexture(alphaCanvas, false, false)
    };
  }

  function createContactShadowTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(34, 28, 20, 0.36)');
    grad.addColorStop(0.42, 'rgba(46, 38, 28, 0.18)');
    grad.addColorStop(0.75, 'rgba(64, 54, 40, 0.05)');
    grad.addColorStop(1.0, 'rgba(64, 54, 40, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new T.CanvasTexture(canvas);
    tex.encoding = T.sRGBEncoding;
    return tex;
  }

  // Scene, Camera & Photographic Lighting Setup
  const scene = new T.Scene();
  scene.environment = createNaturalEnvironment();
  const camera = new T.PerspectiveCamera(33, 1, 0.1, 100);
  const root = new T.Group();
  scene.add(root);

  const raycaster = new T.Raycaster();
  const pointer = new T.Vector2();
  const count = document.getElementById('fruit-count');

  // PBR Materials
  const barkMaps = createBarkMaps();
  const barkMaterial = new T.MeshStandardMaterial({
    map: barkMaps.map,
    bumpMap: barkMaps.bumpMap,
    bumpScale: 0.072,
    roughnessMap: barkMaps.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.56
  });
  const twigMaterial = new T.MeshStandardMaterial({
    color: 0x6e6844,
    map: barkMaps.map,
    bumpMap: barkMaps.bumpMap,
    bumpScale: 0.026,
    roughness: 0.85,
    metalness: 0.0,
    envMapIntensity: 0.48
  });

  const fruitMaps = createFruitMaps();
  // Subtle ripe/golden-orange variations without double-darkening the albedo
  const fruitBaseColors = [0xffffff, 0xfff6e0, 0xffeacc, 0xfff9d6, 0xffe2be];
  const fruitMaterials = fruitBaseColors.map((tint, idx) => new T.MeshPhysicalMaterial({
    color: tint,
    map: fruitMaps.map,
    bumpMap: fruitMaps.bumpMap,
    bumpScale: 0.034,
    roughnessMap: fruitMaps.roughnessMap,
    roughness: 0.35 + (idx % 3) * 0.035,
    metalness: 0.0,
    clearcoat: 0.30,
    clearcoatRoughness: 0.30,
    reflectivity: 0.52,
    envMapIntensity: 0.52
  }));

  const calyxMaterial = new T.MeshStandardMaterial({
    color: 0x2d5422,
    roughness: 0.72,
    metalness: 0.0,
    side: T.DoubleSide,
    envMapIntensity: 0.3
  });

  const leafMaps = createLeafMaps();
  const stemLeafMaterial = new T.MeshPhysicalMaterial({
    color: 0xc2d8a8,
    map: leafMaps.map,
    bumpMap: leafMaps.bumpMap,
    bumpScale: 0.018,
    roughnessMap: leafMaps.roughnessMap,
    roughness: 0.44,
    metalness: 0.0,
    clearcoat: 0.16,
    clearcoatRoughness: 0.42,
    side: T.DoubleSide,
    envMapIntensity: 0.34
  });

  // Instanced Leaf Material with GPU wind sway + natural sunlit subsurface translucency
  const windUniforms = {
    uTime: { value: 0 },
    uWindAmp: { value: 1.0 },
    uSunDir: { value: new T.Vector3(-3.8, 8.2, 7.2).normalize() }
  };
  const leafMaterial = new T.MeshPhysicalMaterial({
    color: 0xffffff,
    map: leafMaps.map,
    bumpMap: leafMaps.bumpMap,
    bumpScale: 0.02,
    roughnessMap: leafMaps.roughnessMap,
    roughness: 0.46,
    metalness: 0.0,
    clearcoat: 0.16,
    clearcoatRoughness: 0.44,
    side: T.DoubleSide,
    envMapIntensity: 0.34
  });
  leafMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.uniforms.uSunDir = windUniforms.uSunDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWindAmp;
        varying vec3 vLeafWorldNormal;
        varying vec3 vLeafWorldPos;
        varying float vLeafTip;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLeafTip = uv.y;
        #ifdef USE_INSTANCING
          vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 instPos = vec3(0.0);
        #endif
        float phase = instPos.x * 1.7 + instPos.y * 1.15 + instPos.z * 1.5;
        float gust = sin(uTime * 1.55 + phase) * 0.65 + sin(uTime * 3.1 + phase * 1.9) * 0.35;
        float flex = uv.y * uv.y * 0.036 * uWindAmp;
        transformed.z += gust * flex;
        transformed.y += cos(uTime * 2.15 + phase) * flex * 0.4;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 leafWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          leafWp = instanceMatrix * leafWp;
        #endif
        leafWp = modelMatrix * leafWp;
        vLeafWorldPos = leafWp.xyz;
        mat3 leafNormMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          leafNormMat = leafNormMat * mat3(instanceMatrix);
        #endif
        vLeafWorldNormal = normalize(leafNormMat * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        varying vec3 vLeafWorldNormal;
        varying vec3 vLeafWorldPos;
        varying float vLeafTip;`
      )
      .replace(
        '#include <tonemapping_fragment>',
        `vec3 viewDirW = normalize(cameraPosition - vLeafWorldPos);
        vec3 nW = normalize(vLeafWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        float backScatter = pow(clamp(dot(viewDirW, -uSunDir + nW * 0.38), 0.0, 1.0), 2.8);
        float sunWrap = clamp((dot(nW, uSunDir) + 0.45) / 1.45, 0.0, 1.0);
        float canopyHeight = smoothstep(2.1, 5.2, vLeafWorldPos.y);
        vec3 sssTint = vec3(0.32, 0.56, 0.08) * (backScatter * 0.42 + sunWrap * 0.065) * (0.4 + 0.6 * vLeafTip) * (0.5 + 0.5 * canopyHeight);
        gl_FragColor.rgb += sssTint * diffuseColor.rgb;
        #include <tonemapping_fragment>`
      );
  };

  // Sculpted Chiaroscuro Sunlight (warm sun slightly frontal to reveal bark grain & peel pores)
  scene.add(new T.HemisphereLight(0xe0ecfa, 0x6b624d, 0.5));

  const sun = new T.DirectionalLight(0xfff2d8, 1.66);
  sun.position.set(-3.8, 8.2, 7.2);
  sun.castShadow = true;
  const shadowSize = stage.clientWidth < 600 ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 22;
  sun.shadow.camera.left = -4.5;
  sun.shadow.camera.right = 4.5;
  sun.shadow.camera.top = 6.8;
  sun.shadow.camera.bottom = -2.2;
  sun.shadow.normalBias = 0.032;
  sun.shadow.bias = -0.00025;
  sun.shadow.radius = 2.4;
  scene.add(sun);

  const skyFill = new T.DirectionalLight(0xcbe2fa, 0.22);
  skyFill.position.set(5.5, 4.2, -2.2);
  scene.add(skyFill);

  const warmRim = new T.DirectionalLight(0xffca8f, 0.34);
  warmRim.position.set(2.4, 5.4, -5.8);
  scene.add(warmRim);

  // Natural soil & moss ground mound + soft studio contact shadow
  const groundMaps = createGroundMaps();
  const moundGeometry = new T.CircleGeometry(2.75, 64, 0, Math.PI * 2);
  moundGeometry.rotateX(-Math.PI / 2);
  const mPos = moundGeometry.attributes.position;
  for (let i = 0; i < mPos.count; i++) {
    const x = mPos.getX(i);
    const z = mPos.getZ(i);
    const rNorm = Math.hypot(x / 2.55, z / 1.8);
    const dome = Math.max(0, 1 - rNorm * rNorm);
    const undulation = (Math.sin(x * 2.2 + 0.5) * Math.cos(z * 2.5 - 0.3)) * 0.025 * dome;
    mPos.setY(i, Math.pow(dome, 1.45) * 0.27 + undulation - 0.14);
  }
  moundGeometry.computeVertexNormals();
  const groundMound = new T.Mesh(
    moundGeometry,
    new T.MeshStandardMaterial({
      map: groundMaps.map,
      bumpMap: groundMaps.bumpMap,
      bumpScale: 0.055,
      alphaMap: groundMaps.alphaMap,
      transparent: true,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.22
    })
  );
  groundMound.scale.set(1.04, 1, 0.72);
  groundMound.receiveShadow = true;
  groundMound.renderOrder = 2;
  scene.add(groundMound);

  const contactShadow = new T.Mesh(
    new T.PlaneGeometry(7.0, 4.6),
    new T.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0.18, -0.148, -0.06);
  contactShadow.renderOrder = 1;
  scene.add(contactShadow);

  function groundHeightAt(x, z) {
    const rNorm = Math.hypot(x / (2.55 * 1.04), z / (1.8 * 0.72));
    const dome = Math.max(0, 1 - rNorm * rNorm);
    return Math.pow(dome, 1.45) * 0.27 - 0.14;
  }

  // Sculpted Realistic Citrus Leaf Geometry (broader ovate mandarin blade + arched tip + V-cup)
  function createCitrusLeafGeometry() {
    const segU = 10;
    const vertices = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segU; i++) {
      const t = i / segU; // 0 = base/petiole, 1 = gently pointed apex
      const len = 0.47;
      const y = t * len;

      let halfW;
      if (t < 0.12) {
        halfW = 0.015 + (t / 0.12) * 0.048;
      } else {
        const u = (t - 0.12) / 0.88;
        halfW = 0.175 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.82)), 0.82);
      }

      const archZ = Math.sin(t * Math.PI * 0.86) * 0.058 - Math.pow(t, 2.3) * 0.088;
      const cup = halfW * 0.22;
      const roll = halfW * 0.07;

      const row = [
        [-halfW, y, archZ + cup - roll, 0.0, t],
        [-halfW * 0.48, y, archZ + cup * 0.42, 0.25, t],
        [0, y, archZ - 0.008, 0.5, t],
        [halfW * 0.48, y, archZ + cup * 0.42, 0.75, t],
        [halfW, y, archZ + cup - roll, 1.0, t]
      ];
      for (const [vx, vy, vz, uu, vv] of row) {
        vertices.push(vx, vy, vz);
        uvs.push(uu, vv);
      }
      if (i < segU) {
        for (let j = 0; j < 4; j++) {
          const a = i * 5 + j;
          const b = a + 5;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // Sculpted Realistic Tangerine Geometry (oblate mandarin + recessed pleated crown + navel)
  function createTangerineGeometry() {
    const geo = new T.SphereGeometry(1, 36, 26);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const theta = Math.atan2(z, x);
      const rHoriz = Math.hypot(x, z);

      const bellyBoost = 1 + 0.048 * Math.exp(-Math.pow((y + 0.12) * 2.2, 2));
      x *= bellyBoost;
      z *= bellyBoost;
      y *= 0.85;

      if (y > 0.42) {
        const crown = Math.max(0, 1 - rHoriz / 0.58);
        const pleats = Math.cos(theta * 10) * 0.025 + Math.cos(theta * 5 + 0.8) * 0.014;
        y -= Math.pow(crown, 2.0) * 0.18;
        y += pleats * crown * (1 - crown) * 1.45;
      }

      if (y < -0.52) {
        const navel = Math.max(0, 1 - rHoriz / 0.48);
        y += Math.pow(navel, 2.2) * 0.08;
      }

      const asym = 1 + 0.02 * Math.sin(theta * 2 + 0.5) + 0.014 * Math.cos(theta * 3 - 0.9);
      pos.setXYZ(i, x * asym, y, z * asym);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 5-pointed star calyx geometry
  function createCalyxGeometry() {
    const vertices = [];
    const indices = [];
    const points = 5;
    vertices.push(0, 0.015, 0);
    for (let i = 0; i < points; i++) {
      const a0 = (i / points) * Math.PI * 2;
      const aMid = ((i + 0.5) / points) * Math.PI * 2;
      const tipR = 0.30;
      const notchR = 0.13;
      vertices.push(Math.cos(a0) * tipR, -0.022, Math.sin(a0) * tipR);
      vertices.push(Math.cos(aMid) * notchR, 0.01, Math.sin(aMid) * notchR);
    }
    for (let i = 0; i < points; i++) {
      const tip = 1 + i * 2;
      const notch = tip + 1;
      const nextTip = 1 + ((i + 1) % points) * 2;
      indices.push(0, tip, notch, 0, notch, nextTip);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  const leafGeometry = createCitrusLeafGeometry();
  const fruitGeometry = createTangerineGeometry();
  const calyxGeometry = createCalyxGeometry();
  const stemGeometry = new T.CylinderGeometry(0.013, 0.021, 0.12, 7);

  // Tree State
  const rng = makeRng(2026);
  const leafInstances = [];
  const fruits = [];
  const fruitTargets = [];
  const fruitAnchors = [];
  const falling = [];
  const fallingLeaves = [];
  let harvested = 0;
  let frame = 0;
  let lastTime = 0;
  let elapsed = 0;
  let visible = true;
  let drag = null;
  let hoveredFruit = null;
  const pull = { x: 0, z: 0, vx: 0, vz: 0, targetX: 0, targetZ: 0 };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const paused = () => document.documentElement.dataset.motion === 'paused' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // UV-mapped Organic Bark Tube (with optional fluted root flare)
  function createBarkTube(points, bottomRadius, topRadius, material, options = {}) {
    const { sides = 12, rootFlare = false, castShadow = true } = options;
    const curve = new T.CatmullRomCurve3(points);
    const totalLen = curve.getLength();
    const segments = Math.max(8, Math.round(totalLen * 8));
    const vertices = [];
    const uvs = [];
    const indices = [];

    const upRef = new T.Vector3(0, 0, 1);
    const altRef = new T.Vector3(1, 0, 0);

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const at = curve.getPoint(t);
      const tangent = curve.getTangent(t).normalize();
      const ref = Math.abs(tangent.dot(upRef)) > 0.92 ? altRef : upRef;
      const across = new T.Vector3().crossVectors(ref, tangent).normalize();
      const around = new T.Vector3().crossVectors(tangent, across).normalize();

      const baseR = (bottomRadius * (1 - t) + topRadius * t) * (1 + Math.sin(Math.PI * t) * 0.045);
      const vCoord = (t * totalLen) / Math.max(0.22, (bottomRadius + topRadius) * 2.0);

      for (let s = 0; s <= sides; s++) {
        const uCoord = s / sides;
        const theta = uCoord * Math.PI * 2;
        let radius = baseR;
        if (rootFlare && t < 0.38) {
          const flareFactor = Math.pow(1 - t / 0.38, 2.0);
          const lobes = 0.65 + 0.35 * Math.sin(theta * 5 + 0.4) + 0.18 * Math.cos(theta * 3 - 0.7);
          radius *= 1 + flareFactor * (0.62 * lobes);
        } else {
          radius *= 1 + 0.05 * Math.sin(theta * 3 + t * 9.5);
        }
        const point = at.clone()
          .addScaledVector(across, Math.cos(theta) * radius)
          .addScaledVector(around, Math.sin(theta) * radius);
        vertices.push(point.x, point.y, point.z);
        uvs.push(uCoord, vCoord);

        if (i < segments && s < sides) {
          const a = i * (sides + 1) + s;
          const b = a + sides + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  // Exposed surface roots gripping the soil mound organically
  const rootDirections = [
    [-0.95, 0.38], [-0.48, -0.78], [0.58, -0.72], [0.98, 0.22], [0.10, 0.88]
  ];
  for (const [rx, rz] of rootDirections) {
    const len = 0.62 + rng() * 0.32;
    const p0 = new T.Vector3(rx * 0.10, 0.34, rz * 0.10);
    const p1 = new T.Vector3(rx * len * 0.55, 0.05, rz * len * 0.55);
    const p2 = new T.Vector3(rx * len, -0.14, rz * len);
    createBarkTube([p0, p1, p2], 0.125, 0.032, barkMaterial, { sides: 8, castShadow: true });
  }

  // Natural sinuous citrus trunk extending gracefully into the central leader
  const trunkPoints = [
    new T.Vector3(-0.04, -0.14, 0.01),
    new T.Vector3(0.06, 0.52, 0.04),
    new T.Vector3(0.11, 1.18, -0.03),
    new T.Vector3(0.01, 1.82, 0.02),
    new T.Vector3(-0.05, 2.38, -0.02)
  ];
  const trunkCurve = new T.CatmullRomCurve3(trunkPoints);
  createBarkTube(trunkPoints, 0.32, 0.145, barkMaterial, { sides: 16, rootFlare: true });

  // Dense, rounded canopy phyllotaxis generator with interior self-occlusion
  const canopyCenter = new T.Vector3(0, 3.35, 0);
  const leafDummy = new T.Object3D();
  const upVec = new T.Vector3(0, 1, 0);
  const basisMat = new T.Matrix4();
  const leafX = new T.Vector3();
  const leafY = new T.Vector3();
  const leafZ = new T.Vector3();

  function addLeafClump(originPos, shootDir, countLeaves, scaleBase, spreadRadius = 0.32) {
    const dir = shootDir.clone().normalize();
    const right = new T.Vector3().crossVectors(upVec, dir);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    right.normalize();
    const orthoUp = new T.Vector3().crossVectors(dir, right).normalize();

    for (let i = 0; i < countLeaves; i++) {
      const frac = i / Math.max(1, countLeaves - 1);
      const goldenAngle = i * 2.39996 + rng() * 0.42;
      const radial = (0.04 + Math.pow(rng(), 0.72) * spreadRadius) * scaleBase;
      const pos = originPos.clone()
        .addScaledVector(dir, (frac - 0.25) * 0.48 * scaleBase)
        .addScaledVector(right, Math.cos(goldenAngle) * radial)
        .addScaledVector(orthoUp, Math.sin(goldenAngle) * radial);

      // Blade length (+Y) points outward & gently drooping; blade top (+Z) faces sky/sun
      const outward = pos.clone().sub(canopyCenter);
      outward.y = outward.y * 0.38 + (rng() - 0.42) * 0.55;
      outward.normalize();
      leafY.copy(outward)
        .addScaledVector(right, Math.cos(goldenAngle) * 0.52)
        .addScaledVector(orthoUp, Math.sin(goldenAngle) * 0.42)
        .add(new T.Vector3((rng() - 0.5) * 0.42, (rng() - 0.42) * 0.32, (rng() - 0.5) * 0.42))
        .normalize();

      const skyHint = new T.Vector3((rng() - 0.5) * 0.5, 1.0, (rng() - 0.3) * 0.5).normalize();
      leafX.crossVectors(leafY, skyHint);
      if (leafX.lengthSq() < 0.005) leafX.set(1, 0, 0);
      leafX.normalize();
      leafZ.crossVectors(leafX, leafY).normalize();
      basisMat.makeBasis(leafX, leafY, leafZ);

      leafDummy.position.copy(pos);
      leafDummy.quaternion.setFromRotationMatrix(basisMat);
      leafDummy.rotateY((rng() - 0.5) * 0.65);

      const s = scaleBase * (0.72 + rng() * 0.52);
      leafDummy.scale.set(s * (0.92 + rng() * 0.22), s, s);
      leafDummy.updateMatrix();

      // Convert sRGB color multipliers to linear space so deep emerald tones render accurately
      const distFromCore = pos.distanceTo(canopyCenter);
      const exposure = clamp((distFromCore - 0.75) / 2.25, 0, 1);
      const heightTint = clamp((pos.y - 2.15) / 2.65, 0, 1);
      const isNewShoot = exposure > 0.72 && heightTint > 0.48 && rng() > 0.68;

      const color = new T.Color();
      if (isNewShoot) {
        // Warm sunlit young spring citrus flush
        color.setHSL(0.245 + (rng() - 0.5) * 0.03, 0.46 + rng() * 0.14, 0.72 + rng() * 0.16);
      } else {
        // Modulate over deep botanical leaf texture: dark shadowed interior -> lush sunlit exterior
        const hue = 0.295 + (rng() - 0.5) * 0.04 - exposure * 0.025;
        const sat = 0.28 + exposure * 0.18 + (rng() - 0.5) * 0.08;
        const light = 0.34 + exposure * 0.38 + heightTint * 0.16 + (rng() - 0.5) * 0.08;
        color.setHSL(hue, clamp(sat, 0.18, 0.58), clamp(light, 0.26, 0.88));
      }
      color.convertSRGBToLinear();

      leafInstances.push({ matrix: leafDummy.matrix.clone(), color });
    }
  }

  // Multi-order recursive branching (Primary -> Secondary -> Tertiary Twigs)
  function growBranch(start, vector, radius, depth) {
    const end = start.clone().add(vector);
    const mid = start.clone().lerp(end, 0.5).add(
      new T.Vector3((rng() - 0.5) * 0.18, 0.06 + rng() * 0.08, (rng() - 0.5) * 0.18)
    );
    const mat = depth <= 1 ? twigMaterial : barkMaterial;
    const sides = depth >= 2 ? 10 : depth === 1 ? 7 : 5;
    createBarkTube([start, mid, end], radius, radius * 0.6, mat, { sides, castShadow: depth >= 1 });

    if (depth <= 1 && Math.abs(end.x) < 3.0 && end.y > 2.35 && end.y < 4.9) {
      fruitAnchors.push(end.clone());
    }

    if (depth === 2) {
      // Soft mid-bough foliage sprigs so lower branches blend organically into the crown
      addLeafClump(end.clone().lerp(mid, 0.2), vector, 10, 0.78, 0.28);
    } else if (depth === 1) {
      addLeafClump(mid, vector, 14, 0.86, 0.34);
      addLeafClump(end, vector, 18, 0.94, 0.36);
    } else if (depth === 0) {
      addLeafClump(mid, vector, 18, 0.96, 0.36);
      addLeafClump(end, vector, 26, 1.04, 0.42);
      return;
    }

    const childCount = depth === 2 ? 3 : 2;
    for (let c = 0; c < childCount; c++) {
      const spreadAngle = (c / Math.max(1, childCount - 1) - 0.5) * 1.48 + (rng() - 0.5) * 0.42;
      const next = vector.clone().multiplyScalar(depth === 2 ? 0.62 : 0.65);
      next.applyAxisAngle(upVec, spreadAngle);
      next.x += (c - (childCount - 1) / 2) * (depth === 2 ? 0.22 : 0.16) + (rng() - 0.5) * 0.2;
      next.y = Math.max(0.24, next.y * (depth === 2 ? 0.72 : 0.68) + (rng() - 0.22) * 0.25);
      next.z += (rng() - 0.5) * 0.44;
      growBranch(end, next, radius * 0.6, depth - 1);
    }
  }

  // Primary structural boughs emerging at staggered heights along the trunk (eliminates V-broom split)
  const boughSpecs = [
    { t: 0.74, vec: [-1.42, 0.95, 0.45], rad: 0.135 },
    { t: 0.79, vec: [1.46, 0.92, -0.35], rad: 0.132 },
    { t: 0.84, vec: [-1.12, 1.28, -0.58], rad: 0.125 },
    { t: 0.88, vec: [1.15, 1.32, 0.52], rad: 0.125 },
    { t: 0.93, vec: [-0.45, 1.42, 0.65], rad: 0.118 },
    { t: 0.96, vec: [0.42, 1.48, -0.52], rad: 0.118 },
    { t: 1.00, vec: [-0.04, 1.52, 0.08], rad: 0.122 } // Central crown leader filling the heart of the canopy
  ];
  boughSpecs.forEach(({ t, vec, rad }) => {
    const startPt = trunkCurve.getPoint(t);
    growBranch(startPt, new T.Vector3(vec[0], vec[1], vec[2]), rad, 2);
  });

  // Interior depth-fill foliage clusters so the crown feels lush, rounded, and shadowed inside
  const coreClumps = [
    [0.0, 3.45, 0.25], [-0.75, 3.3, 0.55], [0.78, 3.35, 0.48],
    [0.08, 3.85, -0.35], [-0.55, 3.9, 0.1], [0.58, 3.92, 0.05]
  ];
  for (const [cx, cy, cz] of coreClumps) {
    addLeafClump(new T.Vector3(cx, cy, cz), new T.Vector3(cx * 0.2, 1, cz * 0.2), 26, 0.95, 0.48);
  }

  // Single GPU-instanced mesh for all ~2,500+ leaves (1 draw call!)
  const instancedLeaves = new T.InstancedMesh(leafGeometry, leafMaterial, leafInstances.length);
  instancedLeaves.castShadow = true;
  instancedLeaves.receiveShadow = true;
  leafInstances.forEach((entry, i) => {
    instancedLeaves.setMatrixAt(i, entry.matrix);
    instancedLeaves.setColorAt(i, entry.color);
  });
  instancedLeaves.instanceMatrix.needsUpdate = true;
  if (instancedLeaves.instanceColor) instancedLeaves.instanceColor.needsUpdate = true;
  root.add(instancedLeaves);

  // Add realistic hanging Jeju tangerines tucked naturally among leaves & branches
  function addFruit(anchor, position, radius) {
    const group = new T.Group();
    group.position.copy(position);

    const mat = fruitMaterials[Math.floor(rng() * fruitMaterials.length)];
    const sphere = new T.Mesh(fruitGeometry, mat);
    sphere.scale.setScalar(radius);
    sphere.rotation.set((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22);
    sphere.castShadow = true;
    sphere.receiveShadow = true;
    group.add(sphere);

    // 5-pointed calyx nestled into the recessed fruit crown
    const calyx = new T.Mesh(calyxGeometry, calyxMaterial);
    calyx.position.y = radius * 0.77;
    calyx.scale.setScalar(radius * 1.15);
    calyx.rotation.y = rng() * Math.PI * 2;
    group.add(calyx);

    const stem = new T.Mesh(stemGeometry, twigMaterial);
    stem.position.y = radius * 0.8 + 0.05;
    stem.rotation.z = (rng() - 0.5) * 0.24;
    group.add(stem);

    // 1~2 crisp companion leaves right beside the fruit stem
    const stemLeaves = 1 + (rng() > 0.45 ? 1 : 0);
    for (let i = 0; i < stemLeaves; i++) {
      const cLeaf = new T.Mesh(leafGeometry, stemLeafMaterial);
      cLeaf.position.set(0, radius * 0.82 + 0.04, 0);
      cLeaf.rotation.set(0.78 + rng() * 0.35, i * 2.6 + rng() * 0.8, (rng() - 0.5) * 0.4);
      cLeaf.scale.setScalar(0.45 + rng() * 0.12);
      cLeaf.castShadow = true;
      group.add(cLeaf);
    }

    root.add(group);

    // Curved connecting twig from real branch tip to fruit stem
    const twigTop = anchor.clone();
    const twigBot = position.clone().add(new T.Vector3(0, radius * 0.8 + 0.09, 0));
    const twigMid = twigTop.clone().lerp(twigBot, 0.5).add(new T.Vector3((rng() - 0.5) * 0.04, 0.02, 0.03));
    const twig = createBarkTube([twigTop, twigMid, twigBot], 0.016, 0.010, twigMaterial, { sides: 5, castShadow: false });

    const fruit = {
      group,
      sphere,
      twig,
      home: position.clone(),
      radius,
      attached: true,
      velocity: new T.Vector3(),
      angVel: new T.Vector3(),
      wiggle: 0
    };
    sphere.userData.fruit = fruit;
    fruits.push(fruit);
    fruitTargets.push(sphere);
  }

  // Editorial spread of 20 tangerines nestled naturally throughout the lush canopy
  const fruitLayout = [
    [-2.35, 3.10], [-2.05, 3.82], [-1.72, 2.72], [-1.42, 4.18],
    [-1.12, 3.38], [-0.78, 4.32], [-0.55, 2.82], [-0.22, 3.68],
    [0.12, 4.38], [0.45, 2.86], [0.76, 3.55], [1.08, 4.24],
    [1.42, 2.78], [1.72, 3.84], [2.05, 2.95], [2.32, 3.64],
    [-1.48, 3.12], [0.95, 3.14], [-0.15, 3.18], [0.35, 3.92]
  ];
  const availableAnchors = fruitAnchors.slice();
  for (const [targetX, targetY] of fruitLayout) {
    if (!availableAnchors.length) break;
    const drop = targetY < 3 ? 0.24 + rng() * 0.1 : 0.16 + rng() * 0.08;
    let best = 0;
    let bestScore = Infinity;
    for (let i = 0; i < availableAnchors.length; i++) {
      const a = availableAnchors[i];
      const score = (a.x - targetX) ** 2 + (a.y - targetY - drop) ** 2 * 0.85 + (a.z - 0.65) ** 2 * 0.42;
      if (score < bestScore) { best = i; bestScore = score; }
    }
    const anchor = availableAnchors.splice(best, 1)[0];
    const radius = 0.164 + rng() * 0.036;
    const position = anchor.clone().add(new T.Vector3((rng() - 0.5) * 0.09, -drop, 0.22 + rng() * 0.24));
    addFruit(anchor, position, radius);
  }

  // Earthy dark volcanic pebbles & delicate moss-grass tufts around the root collar
  const pebbleGeo = new T.DodecahedronGeometry(0.048, 1);
  const pebbleMat = new T.MeshStandardMaterial({ color: 0x4f473e, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.2 });
  for (let i = 0; i < 12; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = 0.42 + rng() * 1.25;
    const px = Math.cos(ang) * dist;
    const pz = Math.sin(ang) * dist * 0.68;
    const pebble = new T.Mesh(pebbleGeo, pebbleMat);
    const ps = 0.45 + rng() * 0.85;
    pebble.scale.set(ps * 1.3, ps * 0.5, ps);
    pebble.position.set(px, groundHeightAt(px, pz) + 0.01 * ps, pz);
    pebble.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    pebble.receiveShadow = true;
    scene.add(pebble);
  }

  // Delicate gracefully curved low moss-grass blades grounding the roots
  const bladeGeo = new T.BufferGeometry();
  bladeGeo.setAttribute('position', new T.Float32BufferAttribute([
    -0.011, 0, 0,          0.011, 0, 0,
    -0.009, 0.045, 0.014,  0.009, 0.045, 0.014,
    -0.006, 0.088, 0.042,  0.006, 0.088, 0.042,
     0,     0.125, 0.085
  ], 3));
  bladeGeo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  bladeGeo.computeVertexNormals();
  const bladeMat = new T.MeshStandardMaterial({
    color: 0x5c7c3e,
    roughness: 0.84,
    metalness: 0.0,
    side: T.DoubleSide,
    envMapIntensity: 0.22
  });
  const grassCount = 84;
  const grassMesh = new T.InstancedMesh(bladeGeo, bladeMat, grassCount);
  grassMesh.receiveShadow = true;
  const grassDummy = new T.Object3D();
  for (let i = 0; i < grassCount; i++) {
    const tuft = Math.floor(i / 7);
    const baseAngle = (tuft / 12) * Math.PI * 2 + 0.35;
    const baseDist = 0.34 + (tuft % 3) * 0.32;
    const gx = Math.cos(baseAngle) * baseDist + (rng() - 0.5) * 0.24;
    const gz = Math.sin(baseAngle) * baseDist * 0.72 + (rng() - 0.5) * 0.18;
    grassDummy.position.set(gx, groundHeightAt(gx, gz) - 0.008, gz);
    grassDummy.rotation.set((rng() - 0.3) * 0.45, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
    const gs = 0.65 + rng() * 0.75;
    grassDummy.scale.set(gs, gs * (0.75 + rng() * 0.5), gs);
    grassDummy.updateMatrix();
    grassMesh.setMatrixAt(i, grassDummy.matrix);
    const gc = new T.Color().setHSL(0.265 + (rng() - 0.5) * 0.04, 0.34 + rng() * 0.14, 0.32 + rng() * 0.12).convertSRGBToLinear();
    grassMesh.setColorAt(i, gc);
  }
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  scene.add(grassMesh);

  // A few naturally resting fallen citrus leaves on the soil mound
  const restingLeafMat = new T.MeshStandardMaterial({
    color: 0x8ea660,
    map: leafMaps.map,
    roughness: 0.72,
    side: T.DoubleSide,
    envMapIntensity: 0.25
  });
  [[-0.85, 0.35], [0.92, 0.28], [0.42, -0.58], [-0.48, 0.68]].forEach(([lx, lz], i) => {
    const resting = new T.Mesh(leafGeometry, restingLeafMat);
    resting.position.set(lx, groundHeightAt(lx, lz) + 0.022, lz);
    resting.rotation.set(Math.PI * 0.48, i * 1.45 + 0.6, 0.12);
    resting.scale.setScalar(0.62 + (i % 2) * 0.14);
    resting.receiveShadow = true;
    scene.add(resting);
  });

  // Dynamic fluttering leaf particles released when harvesting or shaking
  const fallingLeafMat = new T.MeshStandardMaterial({
    color: 0xb6d098,
    map: leafMaps.map,
    roughness: 0.54,
    side: T.DoubleSide,
    envMapIntensity: 0.3
  });
  function spawnFlutteringLeaves(originPos, countToSpawn = 3) {
    if (paused()) return;
    for (let i = 0; i < countToSpawn; i++) {
      const mesh = new T.Mesh(leafGeometry, fallingLeafMat);
      mesh.position.copy(originPos).add(
        new T.Vector3((rng() - 0.5) * 0.55, (rng() - 0.3) * 0.4, (rng() - 0.5) * 0.45)
      );
      mesh.scale.setScalar(0.65 + rng() * 0.32);
      mesh.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      scene.add(mesh);
      fallingLeaves.push({
        mesh,
        vy: -0.008 - rng() * 0.01,
        driftPhase: rng() * Math.PI * 2,
        driftSpeed: 0.06 + rng() * 0.05,
        spin: new T.Vector3((rng() - 0.5) * 0.08, (rng() - 0.5) * 0.1, (rng() - 0.5) * 0.08),
        age: 0,
        settled: false
      });
    }
    while (fallingLeaves.length > 24) {
      const old = fallingLeaves.shift();
      scene.remove(old.mesh);
    }
  }

  function sizeScene() {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.set(0, 3.1, width < 600 ? Math.max(14.8, 14.8 * 374 / width) : 12.7);
    camera.lookAt(0, 2.45, 0);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  function settleFruit(fruit) {
    const floorY = groundHeightAt(fruit.group.position.x, fruit.group.position.z);
    fruit.group.position.y = floorY + fruit.radius * 0.85;
  }

  function pluck(fruit) {
    if (!fruit.attached) return;
    fruit.group.updateWorldMatrix(true, false);
    const worldPosition = fruit.group.getWorldPosition(new T.Vector3());
    root.remove(fruit.group);
    scene.add(fruit.group);
    fruit.group.position.copy(worldPosition);
    fruit.twig.visible = false;
    fruit.attached = false;
    if (hoveredFruit === fruit) {
      hoveredFruit = null;
      renderer.domElement.style.cursor = '';
    }
    count.textContent = String(++harvested).padStart(2, '0');
    spawnFlutteringLeaves(worldPosition, 2);
    if (paused()) {
      settleFruit(fruit);
      renderer.render(scene, camera);
    } else {
      fruit.velocity.set((rng() - 0.5) * 0.06, 0.025, (rng() - 0.5) * 0.045);
      fruit.angVel.set((rng() - 0.5) * 0.11, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.11);
      pull.vz += (worldPosition.x > 0 ? -1 : 1) * 0.012;
      falling.push(fruit);
      schedule();
    }
  }

  function pluckNextFruit() {
    const next = fruits.find(fruit => fruit.attached);
    if (next) pluck(next);
  }

  function dropFruit() {
    const available = fruits.filter(fruit => fruit.attached);
    const toDrop = Math.min(3, available.length);
    for (let i = 0; i < toDrop; i++) {
      pluck(available.splice(Math.floor(rng() * available.length), 1)[0]);
    }
    spawnFlutteringLeaves(new T.Vector3((rng() - 0.5) * 2.2, 3.6, 0.4), 4);
  }

  function shakeByKeyboard(direction) {
    dropFruit();
    if (!paused()) {
      pull.vz += direction * 0.045;
      schedule();
    }
  }

  function reset() {
    falling.length = 0;
    while (fallingLeaves.length) {
      scene.remove(fallingLeaves.pop().mesh);
    }
    harvested = 0;
    count.textContent = '00';
    fruits.forEach(fruit => {
      scene.remove(fruit.group);
      root.add(fruit.group);
      fruit.group.position.copy(fruit.home);
      fruit.group.rotation.set(0, 0, 0);
      fruit.twig.visible = true;
      fruit.attached = true;
      fruit.wiggle = 0;
    });
    root.rotation.set(0, 0, 0);
    Object.assign(pull, { x: 0, z: 0, vx: 0, vz: 0, targetX: 0, targetZ: 0 });
    drag = null;
    renderer.render(scene, camera);
  }

  function render(time) {
    frame = 0;
    if (!visible || document.hidden) return;
    const dt = Math.min((time - (lastTime || time)) / 16.67, 2);
    lastTime = time;

    if (!paused()) {
      elapsed += dt * 0.01667;
      windUniforms.uTime.value = elapsed;
      const swayIntensity = Math.min(2.6, 1.0 + (Math.abs(pull.vz) + Math.abs(pull.vx)) * 22);
      windUniforms.uWindAmp.value += (swayIntensity - windUniforms.uWindAmp.value) * Math.min(1, 0.1 * dt);

      const stiffness = drag ? 0.18 : 0.062;
      const damping = Math.pow(drag ? 0.72 : 0.85, dt);
      pull.vz = (pull.vz + (pull.targetZ - pull.z) * stiffness * dt) * damping;
      pull.vx = (pull.vx + (pull.targetX - pull.x) * stiffness * dt) * damping;
      pull.z += pull.vz * dt;
      pull.x += pull.vx * dt;

      root.rotation.z = pull.z + (drag ? 0 : Math.sin(elapsed * 0.92) * 0.018);
      root.rotation.x = pull.x + (drag ? 0 : Math.sin(elapsed * 0.71 + 1.2) * 0.006);
      if (!drag) {
        root.rotation.y += (Math.sin(elapsed * 0.52 + 0.4) * 0.016 - root.rotation.y) * Math.min(1, 0.045 * dt);
      }

      for (let i = 0; i < fruits.length; i++) {
        const fruit = fruits[i];
        if (!fruit.attached) continue;
        if (fruit.wiggle > 0.001) {
          fruit.wiggle *= Math.pow(0.88, dt);
          fruit.group.rotation.z = Math.sin(elapsed * 22 + i) * fruit.wiggle;
        } else if (fruit.group.rotation.z !== 0) {
          fruit.group.rotation.z = 0;
        }
      }

      for (let i = falling.length - 1; i >= 0; i--) {
        const fruit = falling[i];
        fruit.velocity.y -= 0.0098 * dt;
        fruit.group.position.addScaledVector(fruit.velocity, dt);
        fruit.group.rotation.x += fruit.angVel.x * dt;
        fruit.group.rotation.y += fruit.angVel.y * dt;
        fruit.group.rotation.z += fruit.angVel.z * dt;

        const floorY = groundHeightAt(fruit.group.position.x, fruit.group.position.z) + fruit.radius * 0.85;
        if (fruit.group.position.y <= floorY) {
          fruit.group.position.y = floorY;
          fruit.velocity.y *= -0.34;
          fruit.velocity.x *= 0.80;
          fruit.velocity.z *= 0.80;
          fruit.angVel.multiplyScalar(0.75);
          if (Math.abs(fruit.velocity.y) < 0.012 && Math.hypot(fruit.velocity.x, fruit.velocity.z) < 0.012) {
            settleFruit(fruit);
            falling.splice(i, 1);
          }
        }
      }

      for (let i = 0; i < fallingLeaves.length; i++) {
        const lf = fallingLeaves[i];
        if (lf.settled) continue;
        lf.age += dt;
        const flutter = Math.sin(lf.age * lf.driftSpeed + lf.driftPhase);
        lf.mesh.position.x += flutter * 0.018 * dt;
        lf.mesh.position.z += Math.cos(lf.age * lf.driftSpeed * 0.8 + lf.driftPhase) * 0.012 * dt;
        lf.mesh.position.y += lf.vy * dt;
        lf.mesh.rotation.x += lf.spin.x * dt;
        lf.mesh.rotation.y += lf.spin.y * dt;
        lf.mesh.rotation.z += lf.spin.z * dt;

        const floorY = groundHeightAt(lf.mesh.position.x, lf.mesh.position.z) + 0.022;
        if (lf.mesh.position.y <= floorY) {
          lf.mesh.position.y = floorY;
          lf.mesh.rotation.x = Math.PI * 0.48;
          lf.settled = true;
        }
      }
    }

    renderer.render(scene, camera);
    if (!paused()) schedule();
  }

  function schedule() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
  }

  function hitTestFruit(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = (event.clientX - rect.left) / rect.width * 2 - 1;
    pointer.y = -(event.clientY - rect.top) / rect.height * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(
      fruitTargets.filter(mesh => mesh.userData.fruit.attached),
      false
    )[0];
    return hit ? hit.object.userData.fruit : null;
  }

  renderer.domElement.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, lastX: event.clientX, distance: 0, pointerType: event.pointerType, captured: false };
    if (event.pointerType !== 'touch') {
      renderer.domElement.setPointerCapture(event.pointerId);
      drag.captured = true;
    }
  });

  renderer.domElement.addEventListener('pointermove', event => {
    if (!drag) {
      if (event.pointerType === 'mouse') {
        const hit = hitTestFruit(event);
        if (hit !== hoveredFruit) {
          hoveredFruit = hit;
          renderer.domElement.style.cursor = hit ? 'pointer' : '';
          if (hit && !paused()) {
            hit.wiggle = 0.09;
            schedule();
          }
        }
      }
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.distance = Math.max(drag.distance, Math.hypot(dx, dy));
    if (drag.pointerType === 'touch' && !drag.captured) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
        drag = null;
        return;
      }
      if (Math.abs(dx) > 6) {
        renderer.domElement.setPointerCapture(event.pointerId);
        drag.captured = true;
      }
    }
    if (drag.distance > 6) {
      const rect = renderer.domElement.getBoundingClientRect();
      pull.targetZ = clamp((drag.x - event.clientX) / rect.width * 0.85, -0.2, 0.2);
      pull.targetX = clamp((event.clientY - drag.y) / rect.height * 0.6, -0.15, 0.15);
      root.rotation.y = clamp(root.rotation.y + (event.clientX - drag.lastX) * 0.0018, -0.34, 0.34);
      if (paused()) {
        pull.z = pull.targetZ;
        pull.x = pull.targetX;
        root.rotation.z = pull.z;
        root.rotation.x = pull.x;
        renderer.render(scene, camera);
      } else schedule();
    }
    drag.lastX = event.clientX;
  });

  renderer.domElement.addEventListener('pointerleave', () => {
    if (hoveredFruit) {
      hoveredFruit = null;
      renderer.domElement.style.cursor = '';
    }
  });

  renderer.domElement.addEventListener('pointerup', event => {
    if (!drag) return;
    const distance = Math.max(drag.distance, Math.hypot(event.clientX - drag.x, event.clientY - drag.y));
    const releasedZ = pull.z;
    drag = null;
    pull.targetZ = 0;
    pull.targetX = 0;
    if (distance > 25) {
      dropFruit();
      if (!paused()) pull.vz -= releasedZ * 0.12;
    } else if (distance < 8) {
      const hit = hitTestFruit(event);
      if (hit) pluck(hit);
    }
    if (paused()) {
      pull.z = pull.x = 0;
      root.rotation.z = root.rotation.x = root.rotation.y = 0;
      renderer.render(scene, camera);
    } else schedule();
  });

  renderer.domElement.addEventListener('pointercancel', () => {
    drag = null;
    pull.targetZ = pull.targetX = 0;
    schedule();
  });

  renderer.domElement.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      pluckNextFruit();
    } else if (event.key === ' ') {
      event.preventDefault();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      shakeByKeyboard(1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      shakeByKeyboard(-1);
    }
  });

  renderer.domElement.addEventListener('keyup', event => {
    if (event.key === ' ') {
      event.preventDefault();
      pluckNextFruit();
    }
  });

  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    stage.classList.remove('tree-3d-ready');
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    stage.classList.add('tree-3d-ready');
    sizeScene();
    schedule();
  });

  document.getElementById('reset-tree').addEventListener('click', reset);

  window.addEventListener('lab:motion', () => {
    if (paused()) {
      falling.splice(0).forEach(settleFruit);
      fallingLeaves.forEach(lf => {
        if (!lf.settled) {
          lf.mesh.position.y = groundHeightAt(lf.mesh.position.x, lf.mesh.position.z) + 0.022;
          lf.mesh.rotation.x = Math.PI * 0.48;
          lf.settled = true;
        }
      });
      Object.assign(pull, { x: 0, z: 0, vx: 0, vz: 0, targetX: 0, targetZ: 0 });
      root.rotation.x = root.rotation.y = root.rotation.z = 0;
      renderer.render(scene, camera);
    } else schedule();
  });

  document.addEventListener('visibilitychange', () => { lastTime = 0; if (!document.hidden) schedule(); });
  if ('ResizeObserver' in window) new ResizeObserver(sizeScene).observe(stage);
  else window.addEventListener('resize', sizeScene);
  if ('IntersectionObserver' in window) new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    lastTime = 0;
    if (visible) schedule();
  }).observe(stage);

  sizeScene();
  stage.classList.add('tree-3d-ready');
  window.tree3dReady = true;
  schedule();
})();
