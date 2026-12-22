/**
 * CREDÉ Finance 3D Ambient Canvas (60fps, GPU-conscious)
 * Renders unmistakable fintech visuals:
 *   - Floating 3D bank-card silhouettes with metallic EMV chip
 *   - Rotating ₹ Rupee coin medallions
 *   - Connected payment-network ledger nodes with animated signal pulses
 *   - Minimal ascending bar-chart glyphs
 * Zero external dependencies, DPR capped at 1.5, pauses offscreen/hidden/reduced-motion.
 */
(function () {
  const canvas = document.getElementById('crede-3d-canvas');
  if (!canvas || !canvas.getContext) return;

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = null;
  let visible = true;
  let tabActive = !document.hidden;
  let targetX = 0;
  let targetY = 0;
  let smoothX = 0;
  let smoothY = 0;

  // Payment network nodes (normalized coordinates)
  const nodes = [
    { x: 0.56, y: 0.16, r: 4 },
    { x: 0.72, y: 0.12, r: 5 },
    { x: 0.90, y: 0.22, r: 4 },
    { x: 0.64, y: 0.36, r: 4 },
    { x: 0.84, y: 0.44, r: 5 },
    { x: 0.52, y: 0.78, r: 4 },
    { x: 0.74, y: 0.84, r: 5 },
    { x: 0.92, y: 0.76, r: 4 },
    { x: 0.12, y: 0.82, r: 4 },
    { x: 0.28, y: 0.90, r: 3.5 },
  ];
  const links = [[0,1],[1,2],[0,3],[1,4],[2,4],[3,4],[3,5],[4,6],[5,6],[6,7],[4,7],[8,9],[5,9]];

  // Floating ₹ Rupee coins
  const coins = [
    { x: 0.61, y: 0.22, r: 22, speed: 0.9, phase: 0.4, tone: '#D3EDE2', ink: '#173A2E' },
    { x: 0.93, y: 0.38, r: 18, speed: 1.1, phase: 2.1, tone: '#E6DFF8', ink: '#262040' },
    { x: 0.50, y: 0.82, r: 17, speed: 0.85, phase: 4.0, tone: '#FADFD4', ink: '#4A2518' },
    { x: 0.08, y: 0.74, r: 15, speed: 1.0, phase: 1.3, tone: '#D8EAF8', ink: '#1B354D' },
  ];

  // Subtle floating mini bank-card silhouettes
  const miniCards = [
    { x: 0.84, y: 0.17, w: 66, h: 42, rot: -0.22, speed: 0.6, phase: 0.8, bg: 'rgba(216,234,248,0.52)', stroke: 'rgba(27,53,77,0.22)' },
    { x: 0.55, y: 0.66, w: 58, h: 36, rot: 0.16, speed: 0.5, phase: 2.6, bg: 'rgba(230,223,248,0.48)', stroke: 'rgba(38,32,64,0.20)' },
    { x: 0.18, y: 0.85, w: 52, h: 33, rot: -0.14, speed: 0.55, phase: 4.2, bg: 'rgba(211,237,226,0.48)', stroke: 'rgba(23,58,46,0.20)' },
  ];

  function resize() {
    const parent = canvas.parentElement;
    if (!parent) return;
    width = parent.clientWidth;
    height = parent.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (reducedMotion) draw(0);
  }

  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function draw(t) {
    ctx.clearRect(0, 0, width, height);
    smoothX += (targetX - smoothX) * 0.06;
    smoothY += (targetY - smoothY) * 0.06;

    const scale = width < 640 ? 0.68 : 1;

    // 1. Payment network links & animated pulse dots
    ctx.lineWidth = 1;
    for (let i = 0; i < links.length; i++) {
      const a = nodes[links[i][0]];
      const b = nodes[links[i][1]];
      const ax = a.x * width + smoothX * 14;
      const ay = a.y * height + smoothY * 10;
      const bx = b.x * width + smoothX * 14;
      const by = b.y * height + smoothY * 10;

      ctx.strokeStyle = 'rgba(17,15,37,0.08)';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Traveling transaction packet pulse
      const p = ((t * 0.22 + i * 0.19) % 1);
      const px = ax + (bx - ax) * p;
      const py = ay + (by - ay) * p;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(30,111,80,0.45)' : 'rgba(130,118,159,0.45)';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Network nodes
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const nx = n.x * width + smoothX * 14;
      const ny = n.y * height + smoothY * 10;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeStyle = 'rgba(17,15,37,0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(nx, ny, n.r * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 2. Subtle ascending growth bars glyph (bottom-right)
    if (width >= 640) {
      const gx = width * 0.89 + smoothX * 18;
      const gy = height * 0.88 + smoothY * 10;
      const heights = [12, 20, 17, 29, 38];
      for (let i = 0; i < heights.length; i++) {
        const h = heights[i] + Math.sin(t * 1.4 + i * 0.6) * 3;
        ctx.fillStyle = i === heights.length - 1 ? 'rgba(30,111,80,0.22)' : 'rgba(130,118,159,0.16)';
        roundedRect(gx + i * 11, gy - h, 7, h, 3);
        ctx.fill();
      }
    }

    // 3. Floating 3D-tilting bank card silhouettes
    for (let i = 0; i < miniCards.length; i++) {
      const c = miniCards[i];
      const cx = c.x * width + smoothX * 26;
      const cy = c.y * height + Math.sin(t * c.speed + c.phase) * 9 + smoothY * 16;
      const w = c.w * scale;
      const h = c.h * scale;
      const tiltX = Math.cos(t * 0.45 + c.phase) * 0.14;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(c.rot + Math.sin(t * 0.4 + c.phase) * 0.05);
      ctx.transform(1, tiltX, 0, 1, 0, 0);

      roundedRect(-w / 2, -h / 2, w, h, 8 * scale);
      ctx.fillStyle = c.bg;
      ctx.fill();
      ctx.strokeStyle = c.stroke;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // EMV chip silhouette
      roundedRect(-w / 2 + 8 * scale, -4 * scale, 11 * scale, 8 * scale, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fill();
      ctx.strokeStyle = c.stroke;
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Masked card dots
      ctx.fillStyle = c.stroke;
      for (let d = 0; d < 4; d++) {
        ctx.beginPath();
        ctx.arc(-w / 2 + (10 + d * 7) * scale, h / 2 - 9 * scale, 1.5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. Rotating ₹ Rupee Coin Medallions
    for (let i = 0; i < coins.length; i++) {
      const coin = coins[i];
      const cx = coin.x * width + smoothX * 22;
      const cy = coin.y * height + Math.sin(t * coin.speed + coin.phase) * 10 + smoothY * 14;
      const r = coin.r * scale;
      const spin = Math.max(0.45, Math.abs(Math.cos(t * 0.65 + coin.phase)));

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(spin, 1);

      // Coin rim depth
      ctx.fillStyle = 'rgba(17,15,37,0.09)';
      ctx.beginPath();
      ctx.arc(3, 2, r, 0, Math.PI * 2);
      ctx.fill();

      // Face
      ctx.fillStyle = coin.tone;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner ring
      ctx.strokeStyle = coin.ink;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();

      // Crisp ₹ glyph
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = coin.ink;
      ctx.font = `700 ${Math.round(r * 0.95)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('₹', 0, 1);
      ctx.restore();
    }
  }

  function loop(nowMs) {
    if (!visible || !tabActive || reducedMotion) {
      rafId = null;
      return;
    }
    draw(nowMs / 1000);
    rafId = requestAnimationFrame(loop);
  }

  function start() {
    if (reducedMotion || rafId !== null || !visible || !tabActive) return;
    rafId = requestAnimationFrame(loop);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('mousemove', (e) => {
    targetX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    targetY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    tabActive = !document.hidden;
    if (tabActive) start();
  });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      visible = Boolean(entries[0] && entries[0].isIntersecting);
      if (visible) start();
    }, { threshold: 0.05 }).observe(canvas);
  }

  resize();
  if (!reducedMotion) start();
})();
