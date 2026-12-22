/**
 * CREDÉ Smooth Interactive App Layer
 * - Zero-lag synchronous window.open() + fire-and-forget click analytics
 * - Unified 9-platform Indian mini-site grid with category filter + debounced search
 * - rAF-throttled 3D card tilt (no repaint stutter)
 * - Full live backend integration with clean offline fallback
 */
(function () {
  const api = window.CredeApi;
  let currentUser = null;
  let authMode = 'signin';
  let activeCategory = 'all';
  let activeStore = 'Amazon';
  let activeUpiRail = 'gpay';
  let calcConfig = { totalBps: 50, platformBps: 20, participantBps: 30 };

  const STORE_THEMES = {
    amazon: { headerBg: '#131921', headerFg: '#FFFFFF', host: 'amazon.in', cats: ['Electronics', 'Essentials', 'Audio'], search: 'Search Amazon.in', imgs: ['images/image_1.png', 'images/image_2.png'] },
    flipkart: { headerBg: '#2874F0', headerFg: '#FFFFFF', host: 'flipkart.com', cats: ['Mobiles', 'TVs', 'Appliances'], search: 'Search Flipkart', imgs: ['images/image_3.png', 'images/image_4.png'] },
    myntra: { headerBg: '#FF3F6C', headerFg: '#FFFFFF', host: 'myntra.com', cats: ['Men', 'Women', 'Sneakers'], search: 'Search styles & brands', imgs: ['images/image_5.png', 'images/image_6.png'] },
    ajio: { headerBg: '#2C4152', headerFg: '#FFFFFF', host: 'ajio.com', cats: ['Indie', 'Trends', 'Luxe'], search: 'Search AJIO trends' },
    meesho: { headerBg: '#9F2089', headerFg: '#FFFFFF', host: 'meesho.com', cats: ['Kurtis', 'Kitchen', 'Home'], search: 'Search Meesho finds' },
    nykaa: { headerBg: '#FC2779', headerFg: '#FFFFFF', host: 'nykaa.com', cats: ['Skincare', 'Makeup', 'Wellness'], search: 'Search Nykaa beauty' },
    'tata-cliq': { headerBg: '#1E2A78', headerFg: '#FFFFFF', host: 'tatacliq.com', cats: ['Tech', 'Watches', 'Luxury'], search: 'Search Tata CLiQ' },
    croma: { headerBg: '#121212', headerFg: '#00E9BF', host: 'croma.com', cats: ['Laptops', 'Audio', 'Smart TVs'], search: 'Search Croma tech' },
    'reliance-digital': { headerBg: '#003399', headerFg: '#FFFFFF', host: 'reliancedigital.in', cats: ['Phones', 'Laptops', 'Audio'], search: 'Search Reliance Digital' },
  };

  const FALLBACK_PLATFORMS = [
    { slug: 'amazon', name: 'Amazon', category: 'shopping', description: 'Electronics, essentials & everyday picks.', logoRef: 'https://cdn.simpleicons.org/amazon/110F25', browseUrl: 'https://www.amazon.in', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'flipkart', name: 'Flipkart', category: 'shopping', description: 'Mobiles, TVs, appliances & fashion.', logoRef: 'https://cdn.simpleicons.org/flipkart/2874F0', browseUrl: 'https://www.flipkart.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'myntra', name: 'Myntra', category: 'fashion', description: 'Fashion, footwear & lifestyle brands.', logoRef: 'https://cdn.simpleicons.org/myntra/FF3F6C', browseUrl: 'https://www.myntra.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'ajio', name: 'Ajio', category: 'fashion', description: 'Contemporary apparel & sneaker edits.', logoRef: 'https://cdn.simpleicons.org/relianceindustries/2C4152', browseUrl: 'https://www.ajio.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'meesho', name: 'Meesho', category: 'shopping', description: 'Value-led home, kitchen & daily finds.', logoRef: 'https://cdn.simpleicons.org/meesho/EA4C89', browseUrl: 'https://www.meesho.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'nykaa', name: 'Nykaa', category: 'fashion', description: 'Beauty, skincare & wellness essentials.', logoRef: 'https://cdn.simpleicons.org/nykaa/FC2779', browseUrl: 'https://www.nykaa.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'tata-cliq', name: 'Tata CLiQ', category: 'electronics', description: 'Tech, watches & curated lifestyle.', logoRef: 'https://cdn.simpleicons.org/tata/1E2A78', browseUrl: 'https://www.tatacliq.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'croma', name: 'Croma', category: 'electronics', description: 'Laptops, smart TVs, audio & gadgets.', logoRef: 'https://cdn.simpleicons.org/croma/00E9BF', browseUrl: 'https://www.croma.com', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
    { slug: 'reliance-digital', name: 'Reliance Digital', category: 'electronics', description: 'Personal tech & home entertainment.', logoRef: 'https://cdn.simpleicons.org/relianceindustries/003399', browseUrl: 'https://www.reliancedigital.in', integrationStatus: 'NOT_CONNECTED', checkoutAvailable: false },
  ];

  const FALLBACK_RAILS = [
    { code: 'gpay', name: 'Google Pay', category: 'UPI', tagline: 'Fast UPI app intent' },
    { code: 'phonepe', name: 'PhonePe', category: 'UPI', tagline: 'Instant UPI & autopay' },
    { code: 'navi', name: 'Navi UPI', category: 'UPI', tagline: 'Simple QR & UPI pay' },
    { code: 'paytm', name: 'Paytm', category: 'UPI', tagline: 'UPI & wallet rails' },
    { code: 'bhim', name: 'BHIM UPI', category: 'UPI', tagline: 'NPCI direct UPI' },
    { code: 'amazon-pay', name: 'Amazon Pay', category: 'UPI', tagline: 'Seamless UPI checkout' },
    { code: 'cred-upi', name: 'CRED UPI', category: 'UPI', tagline: 'One-tap approval' },
    { code: 'netbanking', name: 'e-Banking', category: 'EBANKING', tagline: 'HDFC · SBI · ICICI · Axis' },
  ];

  let platforms = FALLBACK_PLATFORMS;
  let upiRails = FALLBACK_RAILS;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let toastTimer = null;

  function toast(msg) {
    const el = $('crede-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function formatINR(paiseBig) {
    const abs = paiseBig < 0n ? -paiseBig : paiseBig;
    const major = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const minor = (abs % 100n).toString().padStart(2, '0');
    return `${paiseBig < 0n ? '-' : ''}₹${major}.${minor}`;
  }

  function statusMeta(st) {
    if (st === 'SIMULATED') return { label: 'Demo Sandbox', cls: 'bg-powder-blue text-on-powder-blue' };
    if (st === 'ACTIVE') return { label: 'Active', cls: 'bg-muted-mint text-on-muted-mint' };
    return { label: 'External', cls: 'bg-white/20 text-white' };
  }

  function upiLogoSvg(code) {
    const svgs = {
      gpay: `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#fff"/><path d="M27.6 20.2c0-.6-.1-1.1-.2-1.6H20v3.2h4.3c-.2 1-.8 1.9-1.6 2.4v2h2.6c1.5-1.4 2.3-3.5 2.3-6z" fill="#4285F4"/><path d="M20 28c2.2 0 4-.7 5.3-1.9l-2.6-2c-.7.5-1.6.8-2.7.8-2.1 0-3.8-1.4-4.5-3.3h-2.7v2.1C14.1 26.3 16.8 28 20 28z" fill="#34A853"/><path d="M15.5 21.6c-.2-.5-.2-1-.2-1.6s.1-1.1.2-1.6v-2.1h-2.7C12.3 17.4 12 18.7 12 20s.3 2.6.8 3.7l2.7-2.1z" fill="#FBBC05"/><path d="M20 15.1c1.2 0 2.2.4 3.1 1.2l2.3-2.3C24 12.7 22.2 12 20 12c-3.2 0-5.9 1.7-7.2 4.3l2.7 2.1c.7-1.9 2.4-3.3 4.5-3.3z" fill="#EA4335"/></svg>`,
      phonepe: `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#5F259F"/><text x="20" y="27" text-anchor="middle" fill="#fff" font-size="20" font-weight="800" font-family="Plus Jakarta Sans,sans-serif">पे</text></svg>`,
      navi: `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#001A12"/><path d="M12 27V13l10 10V13" stroke="#00E676" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="27" cy="14" r="3" fill="#00E676"/></svg>`,
      paytm: `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#fff"/><text x="20" y="24" text-anchor="middle" font-size="11" font-weight="800" font-family="Plus Jakarta Sans,sans-serif"><tspan fill="#002E6E">pay</tspan><tspan fill="#00BAF2">tm</tspan></text></svg>`,
      bhim: `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#fff"/><path d="M11 28l9-16 4 8-13 8z" fill="#FF7722"/><path d="M19 28l8-16 3 8-11 8z" fill="#138808"/></svg>`,
      'amazon-pay': `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#232F3E"/><text x="20" y="21" text-anchor="middle" fill="#fff" font-size="10" font-weight="700" font-family="Plus Jakarta Sans,sans-serif">pay</text><path d="M11 25c5.5 3.5 12.5 3.5 18 0" stroke="#FF9900" stroke-width="2.5" stroke-linecap="round" fill="none"/></svg>`,
      'cred-upi': `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#0D0D0D"/><path d="M13 13h14v10l-7 5-7-5V13z" stroke="#FAF8F3" stroke-width="2" fill="none"/><path d="M16.5 17.5h7M16.5 21h4.5" stroke="#D3EDE2" stroke-width="1.8" stroke-linecap="round"/></svg>`,
      netbanking: `<svg viewBox="0 0 40 40" class="w-9 h-9" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#1E6F50"/><path d="M10 17l10-6 10 6H10zM13 19v8M20 19v8M27 19v8M10 29h20" stroke="#FAF8F3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    };
    return svgs[code] || svgs.netbanking;
  }

  // ---- Modals ----
  function openModal(id) { $(id)?.removeAttribute('hidden'); }
  function closeModal(id) { $(id)?.setAttribute('hidden', ''); }
  function openPanel(eyebrow, title, html) {
    $('panel-eyebrow').textContent = eyebrow;
    $('panel-title').textContent = title;
    $('panel-body').innerHTML = html;
    openModal('panel-modal');
  }

  // ---- Mobile Drawer ----
  const menuToggle = $('mobile-menu-toggle');
  const mobileDrawer = $('mobile-nav-drawer');
  menuToggle?.addEventListener('click', () => {
    const open = mobileDrawer.hasAttribute('hidden');
    if (open) mobileDrawer.removeAttribute('hidden');
    else mobileDrawer.setAttribute('hidden', '');
    menuToggle.setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('.mobile-nav-link').forEach((a) =>
    a.addEventListener('click', () => {
      mobileDrawer.setAttribute('hidden', '');
      menuToggle.setAttribute('aria-expanded', 'false');
    }),
  );

  // ---- Smooth rAF-throttled 3D Hero Card ----
  const heroCard = $('crede-hero-card');
  let flipped = false;
  let cardRaf = null;
  function toggleCardFlip() {
    if (!heroCard) return;
    flipped = !flipped;
    heroCard.classList.toggle('is-flipped', flipped);
    heroCard.setAttribute('aria-pressed', String(flipped));
    $('crede-card-flip-label').textContent = flipped ? 'Show front' : 'Flip card';
  }
  heroCard?.addEventListener('click', toggleCardFlip);
  heroCard?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCardFlip(); } });
  $('crede-card-flip-btn')?.addEventListener('click', toggleCardFlip);
  if (heroCard && !reducedMotion) {
    heroCard.addEventListener('mousemove', (e) => {
      if (flipped || cardRaf) return;
      const cx = e.clientX, cy = e.clientY;
      cardRaf = requestAnimationFrame(() => {
        cardRaf = null;
        const r = heroCard.getBoundingClientRect();
        const x = (cx - r.left) / r.width - 0.5;
        const y = (cy - r.top) / r.height - 0.5;
        heroCard.style.transform = `rotateY(${(x * 12).toFixed(2)}deg) rotateX(${(-y * 9).toFixed(2)}deg)`;
      });
    }, { passive: true });
    heroCard.addEventListener('mouseleave', () => {
      if (!flipped) heroCard.style.transform = 'rotateY(0deg) rotateX(0deg)';
    });
  }

  // ---- Auth Modal ----
  function showAuthError(msg) {
    const el = $('auth-error');
    if (!el) return;
    if (msg) { el.textContent = msg; el.removeAttribute('hidden'); }
    else { el.textContent = ''; el.setAttribute('hidden', ''); }
  }
  function setAuthTab(mode) {
    authMode = mode;
    showAuthError('');
    document.querySelectorAll('[data-auth-tab]').forEach((b) => {
      const active = b.dataset.authTab === mode;
      b.classList.toggle('bg-light-primary', active);
      b.classList.toggle('text-white', active);
      b.classList.toggle('text-light-primary', !active);
    });
    $('auth-name-row').toggleAttribute('hidden', mode !== 'signup');
    $('auth-pw-wrap').toggleAttribute('hidden', mode === 'waitlist');
    $('auth-pw-strength-wrap')?.toggleAttribute('hidden', mode !== 'signup');
    $('auth-mfa-wrap').toggleAttribute('hidden', mode !== 'signin');
    $('auth-demo-row').toggleAttribute('hidden', mode !== 'signin');
    const pw = $('auth-password');
    pw.required = mode !== 'waitlist';
    pw.minLength = mode === 'signup' ? 10 : 0;
    $('auth-pw-label').textContent = mode === 'signup' ? 'Password (min 10 chars)' : 'Password';
    $('auth-modal-title').textContent = mode === 'signin' ? 'Welcome back' : mode === 'signup' ? 'Create account' : 'Join waitlist';
    $('auth-modal-copy').textContent = mode === 'signin' ? 'Sign in to load your live dashboard.' : mode === 'signup' ? 'Protected with Argon2id hashing.' : 'Get early integration updates.';
    $('auth-submit-btn').textContent = mode === 'signin' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Join Waitlist';
  }
  function openAuth(mode) {
    setAuthTab(mode === 'signup' ? 'signup' : mode === 'waitlist' ? 'waitlist' : 'signin');
    openModal('auth-modal');
    requestAnimationFrame(() => $('auth-email')?.focus());
  }

  $('auth-password')?.addEventListener('input', (e) => {
    const v = e.target.value;
    let s = 0;
    if (v.length >= 10) s++;
    if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
    if (/\d/.test(v)) s++;
    if (/[^A-Za-z0-9]/.test(v)) s++;
    const bar = $('auth-pw-strength-bar');
    const lbl = $('auth-pw-strength-label');
    const lv = [
      { w: '15%', c: 'bg-[#BA1A1A]', t: 'Too short' },
      { w: '35%', c: 'bg-warning', t: 'Weak' },
      { w: '60%', c: 'bg-warning', t: 'Fair' },
      { w: '84%', c: 'bg-success', t: 'Strong' },
      { w: '100%', c: 'bg-success', t: 'Excellent' },
    ][v.length === 0 ? 0 : Math.min(4, s)];
    bar.style.width = v.length === 0 ? '0%' : lv.w;
    bar.className = `h-full transition-all duration-150 ${lv.c}`;
    lbl.textContent = v.length === 0 ? 'Min 10 chars' : lv.t;
  });

  $('fill-demo-customer')?.addEventListener('click', () => {
    showAuthError('');
    $('auth-email').value = 'demo.customer@crede.example';
    $('auth-password').value = 'CredeDemo#2026';
  });
  $('fill-demo-admin')?.addEventListener('click', () => {
    showAuthError('');
    $('auth-email').value = 'demo.admin@crede.example';
    $('auth-password').value = 'CredeDemo#2026';
  });

  $('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('');
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    const mfaCode = $('auth-mfa').value.trim() || undefined;
    const btn = $('auth-submit-btn');
    if (authMode === 'signup' && password.length < 10) {
      showAuthError('Password must be at least 10 characters.');
      return;
    }
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Please wait…';
    try {
      if (authMode === 'waitlist') {
        const res = await api.waitlist(email, 'landing');
        toast(res.message || 'Added to waitlist.');
        closeModal('auth-modal');
      } else if (authMode === 'signup') {
        await api.register({ email, password, firstName: $('auth-first').value.trim() || 'Rohan', lastName: $('auth-last').value.trim() || 'Mishra' });
        await api.login({ email, password });
        toast('Account created & signed in!');
        closeModal('auth-modal');
        await refreshSessionUI();
      } else {
        await api.login({ email, password, ...(mfaCode ? { mfaCode } : {}) });
        toast('Signed in to CREDÉ.');
        closeModal('auth-modal');
        await refreshSessionUI();
      }
    } catch (err) {
      showAuthError(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  function renderNav() {
    const desk = $('nav-auth-desktop');
    const mob = $('nav-auth-mobile');
    if (currentUser) {
      const name = esc(currentUser.profile?.firstName || 'Member');
      const pill = `<span class="rounded-full bg-pastel-lavender text-on-pastel-lavender px-3 py-1.5 font-label text-label-sm">${name}</span>`;
      desk.innerHTML = `${pill}<button type="button" id="signout-desk" class="crede-btn rounded-full px-4 py-2 font-label text-label-lg hover:bg-soft-cream">Sign Out</button>`;
      mob.innerHTML = `${pill}<button type="button" id="signout-mob" class="crede-btn rounded-full bg-white border border-light-outline-variant py-2.5 font-label text-label-lg">Sign Out</button>`;
      const logout = async () => {
        await api.logout().catch(() => {});
        currentUser = null;
        renderNav();
        resetDashboard();
        toast('Signed out.');
      };
      $('signout-desk').addEventListener('click', logout);
      $('signout-mob').addEventListener('click', logout);
    } else {
      desk.innerHTML = `<button type="button" data-open-auth="signin" class="crede-btn rounded-full px-4 py-2 font-label text-label-lg hover:bg-soft-cream">Sign In</button><button type="button" data-open-auth="signup" class="crede-btn rounded-full bg-light-primary text-white px-5 py-2 font-label text-label-lg hover:bg-light-primary-container">Get Started</button>`;
      mob.innerHTML = `<button type="button" data-open-auth="signin" class="crede-btn rounded-full bg-white border border-light-outline-variant py-2.5 font-label text-label-lg">Sign In</button><button type="button" data-open-auth="signup" class="crede-btn rounded-full bg-light-primary text-white py-2.5 font-label text-label-lg">Get Started</button>`;
    }
  }

  // ---- Unified 9-Platform 3D Mini-Site Grid ----
  function renderPlatforms(filter = '') {
    const grid = $('platform-directory-grid');
    if (!grid) return;
    const q = filter.trim().toLowerCase();
    const list = platforms.filter((p) => {
      const cat = p.category || FALLBACK_PLATFORMS.find((f) => f.slug === p.slug)?.category || 'shopping';
      const catMatch = activeCategory === 'all' || cat === activeCategory;
      const qMatch = !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
      return catMatch && qMatch;
    });

    if (!list.length) {
      grid.innerHTML = `<p class="col-span-full py-6 text-body-sm text-light-on-surface-variant">No platforms match your filter.</p>`;
      return;
    }

    grid.innerHTML = list.map((p) => {
      const st = statusMeta(p.integrationStatus);
      const th = STORE_THEMES[p.slug] || { headerBg: '#110F25', headerFg: '#FFFFFF', host: p.slug, cats: ['Shop'], search: `Search ${p.name}` };
      const preview = th.imgs
        ? `<div class="grid grid-cols-2 gap-2">${th.imgs.map((src, i) => `<div class="h-24 rounded-md overflow-hidden bg-soft-cream border border-light-outline-variant/60"><img src="${src}" alt="${esc(p.name)} preview ${i + 1}" loading="lazy" class="w-full h-full object-cover"></div>`).join('')}</div>`
        : `<div class="h-24 rounded-md border border-light-outline-variant/70 p-3 flex flex-col justify-between" style="background:linear-gradient(135deg, ${th.headerBg}12, #FAF8F3)">
            <div class="rounded-full bg-white border border-light-outline-variant px-2.5 py-1 flex items-center gap-1.5 text-[11px] text-light-secondary"><span class="material-symbols-outlined text-[13px]" aria-hidden="true">search</span><span class="truncate">${esc(th.search)}</span></div>
            <div class="flex flex-wrap gap-1.5">${th.cats.map((c) => `<span class="rounded-full bg-white border border-light-outline-variant px-2 py-0.5 font-label text-[10px] text-light-primary">${esc(c)}</span>`).join('')}</div>
          </div>`;

      return `<article class="mini-site-card rounded-xl border border-light-outline-variant bg-white overflow-hidden flex flex-col justify-between">
        <div>
          <div class="bg-soft-cream px-3 py-1.5 border-b border-light-outline-variant flex items-center justify-between gap-2">
            <div class="flex gap-1"><span class="w-2 h-2 rounded-full bg-gentle-peach"></span><span class="w-2 h-2 rounded-full bg-powder-blue"></span><span class="w-2 h-2 rounded-full bg-muted-mint"></span></div>
            <span class="font-mono text-[11px] text-light-secondary truncate">www.${esc(th.host)}</span>
            <span class="material-symbols-outlined text-[13px] text-light-secondary" aria-hidden="true">lock</span>
          </div>
          <div class="px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:${th.headerBg};color:${th.headerFg}">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-7 h-7 rounded-md bg-white inline-flex items-center justify-center shrink-0">
                <img src="${esc(p.logoRef)}" alt="${esc(p.name)} logo" class="w-4 h-4 object-contain" onerror="this.style.display='none';this.nextElementSibling.style.display='inline'">
                <span style="display:none;color:${th.headerBg}" class="font-headline font-bold text-xs">${esc(p.name[0])}</span>
              </span>
              <span class="font-headline text-label-lg font-bold truncate">${esc(p.name)}</span>
            </div>
            <span class="rounded-full ${st.cls} px-2 py-0.5 font-label text-[10px] shrink-0">${esc(st.label)}</span>
          </div>
          <div class="p-3.5 flex flex-col gap-2.5">
            ${preview}
            <p class="font-body text-body-sm text-light-on-surface-variant">${esc(p.description)}</p>
          </div>
        </div>
        <div class="px-3.5 py-3 border-t border-light-outline-variant/60 flex items-center justify-between gap-2">
          <button type="button" data-platform-details="${esc(p.slug)}" class="crede-btn font-label text-label-sm text-light-secondary hover:text-light-primary">Preview</button>
          <button type="button" data-visit-platform="${esc(p.slug)}" class="crede-btn inline-flex items-center gap-1 rounded-full bg-light-primary text-white px-3.5 py-1.5 font-label text-label-sm hover:bg-light-primary-container">Visit Site <span class="material-symbols-outlined text-[14px]" aria-hidden="true">open_in_new</span></button>
        </div>
      </article>`;
    }).join('');
  }

  // Non-blocking instant redirect (0ms latency, never popup-blocked!)
  function visitPlatform(slug) {
    const p = platforms.find((x) => x.slug === slug);
    const url = p?.browseUrl;
    if (!url || !/^https:\/\//i.test(url)) {
      toast('Official URL unavailable.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    toast(`Opening ${p.name} in a new tab.`);
    // Fire-and-forget click analytics (never blocks button!)
    fetch(`${api.baseUrl}/marketplaces/${encodeURIComponent(slug)}/click`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => {});
  }

  async function showPlatformDetails(slug) {
    const p = platforms.find((x) => x.slug === slug);
    const th = STORE_THEMES[slug] || { headerBg: '#110F25', headerFg: '#FFFFFF', host: slug, cats: ['Shop'], search: `Search ${p?.name || slug}` };
    const head = `
      <div class="rounded-xl overflow-hidden border border-light-outline-variant">
        <div class="px-4 py-4 flex items-center justify-between gap-3" style="background:${th.headerBg};color:${th.headerFg}">
          <div class="flex items-center gap-2.5">
            <span class="w-9 h-9 rounded-lg bg-white inline-flex items-center justify-center"><img src="${esc(p?.logoRef || '')}" alt="${esc(p?.name || slug)}" class="w-5 h-5 object-contain" onerror="this.style.display='none'"></span>
            <div><div class="font-headline text-title-md font-bold">${esc(p?.name || slug)}</div><div class="text-label-sm opacity-80">www.${esc(th.host)}</div></div>
          </div>
          <button type="button" data-visit-platform="${esc(slug)}" class="crede-btn rounded-full bg-white text-light-primary px-4 py-1.5 font-label text-label-sm">Open Site ↗</button>
        </div>
        <div class="p-3 bg-warm-ivory flex flex-wrap gap-2">${th.cats.map((c) => `<span class="rounded-full bg-white border border-light-outline-variant px-3 py-1 font-label text-label-sm">${esc(c)}</span>`).join('')}</div>
      </div>`;
    openPanel('Mini-Site Preview', p?.name || slug, `${head}<p>${esc(p?.description || '')}</p><div id="preview-catalog-slot" class="text-label-sm">Loading status…</div>`);
    try {
      const [status, products] = await Promise.all([api.marketplaceStatus(slug), api.marketplaceProducts(slug)]);
      const slot = $('preview-catalog-slot');
      if (!slot) return;
      slot.innerHTML = products.length
        ? products.map((pr) => `<div class="flex items-center justify-between gap-2 py-2 border-t border-light-outline-variant/60"><div><b class="text-light-primary">${esc(pr.title)}</b><div class="text-label-sm">${esc(pr.category)}</div></div><span class="font-mono text-light-primary">${esc(pr.price.formatted)}</span>${status.checkoutAvailable ? `<button type="button" data-demo-checkout="${esc(slug)}" data-amount="${esc(pr.price.amountMinor)}" data-prod="${esc(pr.id)}" class="crede-btn rounded-full bg-light-primary text-white px-3 py-1 text-label-sm">Demo Pay</button>` : ''}</div>`).join('')
        : `<span>${esc(status.notice)}</span>`;
    } catch {
      const slot = $('preview-catalog-slot');
      if (slot) slot.textContent = 'Click Open Site ↗ to browse the official website directly.';
    }
  }

  // Category filters & debounced search
  document.querySelectorAll('#platform-filters [data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      document.querySelectorAll('#platform-filters [data-cat]').forEach((b) => {
        const on = b === btn;
        b.className = `crede-btn rounded-full px-4 py-1.5 font-label text-label-sm border ${on ? 'bg-light-primary text-white border-light-primary' : 'bg-white text-light-primary border-light-outline-variant hover:bg-soft-cream'}`;
      });
      renderPlatforms($('platform-search')?.value || '');
    });
  });

  let searchTimer = null;
  $('platform-search')?.addEventListener('input', (e) => {
    const val = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderPlatforms(val), 110);
  });

  // ---- UPI & e-Banking Rails ----
  function renderUpiRails() {
    const grid = $('upi-rails-grid');
    if (!grid) return;
    grid.innerHTML = upiRails.map((r) => {
      const sel = r.code === activeUpiRail;
      return `<button type="button" data-upi-rail="${esc(r.code)}" class="upi-tile crede-btn text-left rounded-xl p-4 border flex flex-col gap-2.5 ${sel ? 'is-selected bg-white text-light-primary border-white' : 'bg-white/10 text-white border-white/15 hover:bg-white/15'}">
        <div class="flex items-center justify-between gap-2">${upiLogoSvg(r.code)}<span class="rounded-full px-2 py-0.5 font-mono text-[10px] ${sel ? 'bg-muted-mint text-on-muted-mint' : 'bg-white/12 text-white/80'}">${r.category === 'EBANKING' ? 'BANK' : 'UPI'}</span></div>
        <div><div class="font-headline text-title-md leading-tight">${esc(r.name)}</div><div class="text-label-sm ${sel ? 'text-light-secondary' : 'text-white/65'}">${esc(r.tagline)}</div></div>
      </button>`;
    }).join('');
    const cur = upiRails.find((r) => r.code === activeUpiRail);
    if (cur && $('upi-selected-pill')) $('upi-selected-pill').textContent = `Selected: ${cur.name}`;
  }

  // ---- Reward Estimator ----
  const slider = $('calc-amount-slider');
  const methodSel = $('calc-method-select');
  function updateCalc() {
    if (!slider) return;
    const baseMinor = BigInt(slider.value || '10000') * 100n;
    const totalBps = BigInt(calcConfig.totalBps || 0);
    const platBps = BigInt(calcConfig.platformBps || 0);
    const rewardTotal = totalBps > 0n ? (baseMinor * totalBps) / 10000n : 0n;
    const rewardPlat = totalBps > 0n ? (rewardTotal * platBps) / totalBps : 0n;
    const rewardPart = rewardTotal - rewardPlat;

    $('calc-amount-display').textContent = `₹${Number(slider.value).toLocaleString('en-IN')}`;
    $('calc-summary-label').textContent = `${activeStore} • ${methodSel?.value || 'UPI'}`;
    $('calc-rate-badge').textContent = `${(Number(totalBps) / 100).toFixed(1)}% total`;
    $('calc-row-total').textContent = formatINR(baseMinor);
    $('calc-row-reward-total').textContent = formatINR(rewardTotal);
    $('calc-row-reward-platform').textContent = formatINR(rewardPlat);
    $('calc-row-reward-participant').textContent = formatINR(rewardPart);
    $('calc-row-final').textContent = formatINR(baseMinor);
    $('calc-cta-text').textContent = `Authorize ${formatINR(baseMinor)} (Demo)`;
  }

  document.querySelectorAll('.calc-store-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      activeStore = btn.dataset.calcStore;
      document.querySelectorAll('.calc-store-btn').forEach((b) => {
        const on = b === btn;
        b.className = `calc-store-btn crede-btn rounded-lg border py-2.5 font-label text-label-lg ${on ? 'border-light-primary bg-light-primary text-white' : 'border-light-outline-variant bg-soft-cream text-light-primary'}`;
      });
      updateCalc();
    }),
  );
  document.querySelectorAll('.calc-preset-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      slider.value = btn.dataset.calcPreset;
      document.querySelectorAll('.calc-preset-btn').forEach((b) => {
        const on = b === btn;
        b.className = `calc-preset-btn crede-btn rounded-full border px-3 py-1 font-mono text-mono-sm ${on ? 'bg-powder-blue border-light-primary text-on-powder-blue' : 'bg-soft-cream border-light-outline-variant text-light-primary'}`;
      });
      updateCalc();
    }),
  );
  slider?.addEventListener('input', updateCalc);
  methodSel?.addEventListener('change', updateCalc);

  $('calc-cta-btn')?.addEventListener('click', async () => {
    if (!currentUser) { openAuth('signin'); return; }
    const btn = $('calc-cta-btn');
    btn.disabled = true;
    try {
      const amountMinor = (BigInt(slider.value || '10000') * 100n).toString();
      const pi = await api.createPaymentIntent({ amountMinor, currency: 'INR', idempotencyKey: `est_${Date.now()}`, description: `${activeStore} (${methodSel.value}) demo` });
      const cap = await api.confirmPaymentIntent(pi.id);
      toast(`Payment ${cap.reference} confirmed!`);
      await loadDashboard();
      document.getElementById('dashboard')?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) { toast(err.message); }
    finally { btn.disabled = false; }
  });

  // ---- Dashboard ----
  function resetDashboard() {
    $('dash-status-badge').textContent = 'Sign in required';
    $('dash-greeting').textContent = 'Overview';
    $('dash-caption').textContent = 'Sign in to load live account data.';
    $('dash-payable').textContent = '—';
    $('dash-pending').textContent = '—';
    $('dash-paid').textContent = '—';
    $('dash-tx-count').textContent = '—';
    $('dash-refresh-btn').setAttribute('hidden', '');
    $('add-method-btn').setAttribute('hidden', '');
    $('dash-actions').innerHTML = `<button type="button" data-open-auth="signin" class="crede-btn rounded-full bg-light-primary text-white px-5 py-2 font-label text-label-sm">Sign In</button>`;
    $('dash-transactions').innerHTML = `<p class="py-3 text-body-sm text-light-on-surface-variant">No live transactions loaded yet.</p>`;
    $('dash-methods').textContent = 'Sign in to view tokenized payment methods.';
    $('dash-notifications').textContent = 'Sign in to view notifications.';
    $('dash-notif-count').textContent = '0';
    $('admin-console-slot').innerHTML = '';
    $('hero-card-holder').textContent = 'ROHAN MISHRA';
    $('hero-card-number').textContent = '•••• •••• •••• 4821';
    $('hero-back-status').textContent = 'Ready';
    $('hero-back-ref').textContent = '—';
    $('hero-back-amount').textContent = '—';
    $('privacy-mfa-badge').textContent = 'Setup';
    $('privacy-sessions-badge').textContent = 'Manage';
  }

  async function loadDashboard() {
    if (!currentUser) return resetDashboard();
    try {
      const [d, notifs] = await Promise.all([api.dashboardOverview(), api.dashboardNotifications()]);
      $('dash-status-badge').textContent = d.greeting.isDemo ? 'Live · Demo Mode' : 'Live';
      $('dash-greeting').textContent = `Welcome, ${d.greeting.firstName}`;
      $('dash-caption').textContent = `Payable rewards · KYC ${d.accountStatus.verificationStatus}`;
      $('dash-payable').textContent = d.rewards.payable.formatted;
      $('dash-pending').textContent = d.rewards.pending.formatted;
      $('dash-paid').textContent = d.rewards.paid.formatted;
      $('dash-tx-count').textContent = String(d.paymentActivity.totalTransactions);
      $('dash-refresh-btn').removeAttribute('hidden');
      $('add-method-btn').removeAttribute('hidden');
      $('privacy-mfa-badge').textContent = d.accountStatus.mfaEnabled ? 'Enabled' : 'Setup';
      $('privacy-sessions-badge').textContent = `${d.accountStatus.activeSessions} active`;

      $('dash-actions').innerHTML = `
        <button type="button" id="dash-demo-pay-btn" class="crede-btn rounded-full bg-light-primary text-white px-4 py-2 font-label text-label-sm">Run ₹10,000 Demo</button>
        <button type="button" id="dash-payout-btn" class="crede-btn rounded-full bg-soft-cream border border-light-outline-variant px-4 py-2 font-label text-label-sm">Request ₹10 Payout</button>`;
      $('dash-demo-pay-btn').addEventListener('click', async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const pi = await api.createPaymentIntent({ amountMinor: '1000000', currency: 'INR', idempotencyKey: `dash_${Date.now()}`, description: 'CREDÉ ₹10,000 demo payment' });
          await api.confirmPaymentIntent(pi.id);
          toast('₹10,000 demo payment captured & reward accrued!');
          await loadDashboard();
        } catch (err) { toast(err.message); b.disabled = false; }
      });
      $('dash-payout-btn').addEventListener('click', async () => {
        try {
          const p = await api.requestRewardPayout({ amountMinor: '1000', idempotencyKey: `pay_${Date.now()}` });
          toast(`Payout ${p.reference} requested.`);
          await loadDashboard();
        } catch (err) { toast(err.message); }
      });

      $('dash-transactions').innerHTML = d.paymentActivity.recentTransactions.length
        ? d.paymentActivity.recentTransactions.map((t) => `<div class="py-2.5 flex items-center justify-between gap-2"><div class="min-w-0"><div class="font-label text-label-lg truncate">${esc(t.description || t.reference)}</div><div class="font-mono text-label-sm text-light-secondary">${esc(t.status)} · ${esc(t.reference)}</div></div><div class="flex items-center gap-2 shrink-0"><span class="font-mono text-mono-sm">${esc(t.amount.formatted)}</span>${t.status === 'CAPTURED' ? `<button type="button" data-refund-id="${esc(t.id)}" class="crede-btn rounded-full bg-soft-cream border border-light-outline-variant px-2.5 py-0.5 text-label-sm">Refund</button>` : ''}</div></div>`).join('')
        : `<p class="py-3 text-body-sm text-light-on-surface-variant">No transactions yet.</p>`;

      $('dash-methods').innerHTML = d.connectedPaymentMethods.length
        ? d.connectedPaymentMethods.map((m) => `<div class="rounded-lg bg-soft-cream/70 border border-light-outline-variant p-3 flex items-center justify-between gap-2"><div><b class="font-label text-light-primary">${esc(m.brand || m.type)} •••• ${esc(m.last4 || '----')}</b><div class="text-label-sm">${esc(m.holderLabel || 'Tokenized')}</div></div><button type="button" data-del-method="${esc(m.id)}" class="crede-btn font-label text-label-sm text-[#93000A]">Remove</button></div>`).join('')
        : `<p class="text-body-sm">No tokenized methods yet.</p>`;

      const unread = notifs.filter((n) => !n.readAt).length;
      $('dash-notif-count').textContent = String(unread);
      $('dash-notifications').innerHTML = notifs.length
        ? notifs.slice(0, 8).map((n) => `<div class="rounded-lg border border-light-outline-variant p-2.5 ${n.readAt ? 'bg-warm-ivory/40' : 'bg-powder-blue/30'}"><div class="flex justify-between gap-2"><b class="text-label-sm text-light-primary">${esc(n.title)}</b>${!n.readAt ? `<button type="button" data-read-notif="${esc(n.id)}" class="text-label-sm text-light-secondary">Mark read</button>` : ''}</div><div class="text-label-sm mt-0.5">${esc(n.body)}</div></div>`).join('')
        : `All caught up.`;

      const pm = d.connectedPaymentMethods[0];
      if (pm) {
        $('hero-card-number').textContent = `•••• •••• •••• ${pm.last4 || '4821'}`;
        $('hero-card-expiry').textContent = `${String(pm.expiryMonth || '09').padStart(2, '0')}/${String(pm.expiryYear || '29').slice(-2)}`;
      }
      const lt = d.paymentActivity.recentTransactions[0];
      if (lt) {
        $('hero-back-status').textContent = lt.status;
        $('hero-back-ref').textContent = lt.reference;
        $('hero-back-amount').textContent = lt.amount.formatted;
      }

      if (currentUser.roles?.includes('ADMIN')) {
        $('admin-console-slot').innerHTML = `<button type="button" id="open-admin-btn" class="crede-btn w-full rounded-lg bg-light-primary text-white p-3.5 font-label text-label-lg">Open Admin Console ↗</button>`;
        $('open-admin-btn').addEventListener('click', openAdminConsole);
      } else {
        $('admin-console-slot').innerHTML = '';
      }
    } catch (err) { toast(err.message); }
  }

  $('dash-refresh-btn')?.addEventListener('click', loadDashboard);
  $('add-method-btn')?.addEventListener('click', async () => {
    try {
      const s = await api.setupPaymentMethod({ holderLabel: 'Rohan Mishra · Tokenized' });
      toast(`Added ${s.tokenizedMethod?.brand || ''} •••• ${s.tokenizedMethod?.last4 || ''}`);
      await loadDashboard();
    } catch (err) { toast(err.message); }
  });

  // ---- Privacy / MFA / Admin ----
  async function openPrivacyCenter() {
    if (!currentUser) { openAuth('signin'); return; }
    try {
      const [sessions, settings] = await Promise.all([api.activeSessions(), api.privacySettings()]);
      const rows = sessions.map((s) => `<div class="flex items-center justify-between gap-2 py-2 border-t border-light-outline-variant/60"><div><b class="text-light-primary">${esc(s.userAgent || 'Browser')}</b><div class="text-label-sm">${esc(s.ipAddress || 'local')}${s.isCurrent ? ' · Current' : ''}</div></div>${s.isCurrent ? '<span class="rounded-full bg-muted-mint text-on-muted-mint px-2.5 py-0.5 text-label-sm">This device</span>' : `<button type="button" data-revoke-sid="${esc(s.id)}" class="crede-btn rounded-full bg-soft-cream border px-3 py-1 text-label-sm">Revoke</button>`}</div>`).join('');
      openPanel('Privacy & Security', 'Your Controls', `
        <div>${rows}</div>
        <div class="pt-3 border-t border-light-outline-variant flex flex-col gap-2">
          <label class="flex justify-between"><span class="text-body-sm">Login alerts</span><input type="checkbox" id="priv-login-alerts" ${settings.loginAlerts ? 'checked' : ''} class="rounded text-light-primary"></label>
          <label class="flex justify-between"><span class="text-body-sm">Analytics opt-in</span><input type="checkbox" id="priv-analytics" ${settings.analyticsOptIn ? 'checked' : ''} class="rounded text-light-primary"></label>
          <div class="flex flex-wrap gap-2 pt-2">
            <button type="button" id="priv-save-btn" class="crede-btn rounded-full bg-light-primary text-white px-4 py-2 font-label text-label-sm">Save</button>
            <button type="button" id="priv-export-btn" class="crede-btn rounded-full bg-soft-cream border px-4 py-2 font-label text-label-sm">Data Export</button>
            <button type="button" id="priv-logout-all-btn" class="crede-btn rounded-full bg-[#FFDAD6] text-[#93000A] px-4 py-2 font-label text-label-sm">Sign Out All</button>
          </div>
        </div>`);
      $('priv-save-btn').addEventListener('click', async () => { await api.updatePrivacySettings({ loginAlerts: $('priv-login-alerts').checked, analyticsOptIn: $('priv-analytics').checked }); toast('Saved.'); });
      $('priv-export-btn').addEventListener('click', async () => { await api.requestDataExport(); toast('Export requested.'); });
      $('priv-logout-all-btn').addEventListener('click', async () => { await api.logoutAll(); currentUser = null; closeModal('panel-modal'); renderNav(); resetDashboard(); toast('Signed out from all devices.'); });
    } catch (err) { toast(err.message); }
  }
  async function openMfaSetup() {
    if (!currentUser) { openAuth('signin'); return; }
    try {
      const setup = await api.setupMfa();
      openPanel('TOTP MFA', 'Authenticator Setup', `
        <div class="rounded-lg bg-soft-cream p-3 font-mono text-mono-sm text-light-primary break-all">${esc(setup.secret)}</div>
        <div class="flex gap-2"><input id="mfa-verify-code" maxlength="6" inputmode="numeric" placeholder="6-digit code" class="flex-1 rounded-lg border px-3 py-2 font-mono"><button type="button" id="mfa-confirm-btn" class="crede-btn rounded-full bg-light-primary text-white px-5 py-2 font-label text-label-sm">Enable</button></div>
        <p class="text-label-sm">Recovery codes: <span class="font-mono">${setup.recoveryCodes.map(esc).join(', ')}</span></p>`);
      $('mfa-confirm-btn').addEventListener('click', async () => {
        try { await api.enableMfa($('mfa-verify-code').value.trim()); toast('MFA enabled!'); closeModal('panel-modal'); await loadDashboard(); }
        catch (err) { toast(err.message); }
      });
    } catch (err) { toast(err.message); }
  }
  async function openAdminConsole() {
    try {
      const [dash, alerts, tickets] = await Promise.all([api.adminDashboard(), api.adminRiskAlerts(), api.adminSupportTickets()]);
      openPanel('Admin Operations', 'CREDÉ Console', `
        <div class="grid grid-cols-3 gap-2">
          <div class="rounded-lg bg-soft-cream p-3"><span class="text-label-sm block">Users</span><b class="font-headline text-headline-sm">${dash.usersCount}</b></div>
          <div class="rounded-lg bg-powder-blue/45 p-3"><span class="text-label-sm block">Payments</span><b class="font-headline text-headline-sm">${dash.paymentsCount}</b></div>
          <div class="rounded-lg bg-gentle-peach/60 p-3"><span class="text-label-sm block">Alerts</span><b class="font-headline text-headline-sm">${dash.openRiskAlerts}</b></div>
        </div>
        <button type="button" id="admin-recon-btn" class="crede-btn rounded-full bg-light-primary text-white px-4 py-2 font-label text-label-sm w-fit">Run Ledger Reconciliation</button>
        <div id="admin-recon-out" class="text-label-sm"></div>
        <div class="text-label-sm"><b>Tickets (${tickets.items.length}):</b> ${tickets.items.slice(0, 4).map((t) => esc(t.subject)).join(' · ') || 'None'}</div>
        <div class="text-label-sm"><b>Risk Alerts (${alerts.items.length}):</b> ${alerts.items.slice(0, 3).map((a) => esc(a.summary)).join(' · ') || 'None'}</div>`);
      $('admin-recon-btn').addEventListener('click', async () => {
        const r = await api.runLedgerReconciliation();
        $('admin-recon-out').innerHTML = `<span class="rounded-full bg-muted-mint text-on-muted-mint px-2.5 py-0.5">${r.balanced ? 'BALANCED ✓' : 'MISMATCH'}</span> ${esc(r.totalDebits.formatted)} = ${esc(r.totalCredits.formatted)}`;
      });
    } catch (err) { toast(err.message); }
  }

  $('open-privacy-btn')?.addEventListener('click', openPrivacyCenter);
  $('open-mfa-btn')?.addEventListener('click', openMfaSetup);

  // Support form
  $('support-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('sup-submit-btn');
    const fb = $('sup-feedback');
    btn.disabled = true;
    try {
      const res = await api.createSupportTicket({ email: $('sup-email').value.trim(), subject: $('sup-subject').value.trim(), message: $('sup-message').value.trim() });
      fb.className = 'rounded-lg px-3.5 py-2 text-body-sm bg-muted-mint text-on-muted-mint';
      fb.textContent = `Ticket ${res.reference} submitted!`;
      fb.removeAttribute('hidden');
      $('support-form').reset();
    } catch (err) {
      fb.className = 'rounded-lg px-3.5 py-2 text-body-sm bg-[#FFDAD6] text-[#93000A]';
      fb.textContent = err.message;
      fb.removeAttribute('hidden');
    } finally { btn.disabled = false; }
  });

  // ---- Motto Deep-Dive Designer Transition ----
  function activateMottoPillar(pillar, scrollToSection = false) {
    const valid = ['security', 'payments', 'rewards'];
    const key = valid.includes(pillar) ? pillar : 'security';

    document.querySelectorAll('[data-motto-tab]').forEach((btn) => {
      const on = btn.dataset.mottoTab === key;
      btn.setAttribute('aria-selected', String(on));
      btn.className = `motto-tab crede-btn rounded-full px-4 py-2 font-label text-label-sm ${on ? 'bg-white text-light-primary' : 'bg-white/10 text-white border border-white/15 hover:bg-white/20'}`;
    });

    valid.forEach((k) => {
      const panel = $(`motto-panel-${k}`);
      if (!panel) return;
      if (k === key) {
        panel.removeAttribute('hidden');
        panel.classList.remove('motto-panel-enter');
        void panel.offsetWidth; // Restart crisp CSS entrance transition
        panel.classList.add('motto-panel-enter');
      } else {
        panel.setAttribute('hidden', '');
      }
    });

    if (scrollToSection) {
      const target = $('motto-deep-dive');
      const shell = $('motto-dive-shell');
      if (target) {
        target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
        if (shell && !reducedMotion) {
          shell.classList.remove('motto-spotlight');
          setTimeout(() => {
            void shell.offsetWidth;
            shell.classList.add('motto-spotlight');
          }, 420);
        }
      }
    }
  }

  // Single delegated click handler (fast, zero duplicate listeners!)
  document.addEventListener('click', async (e) => {
    const mottoJump = e.target.closest('[data-motto-jump]');
    if (mottoJump) return activateMottoPillar(mottoJump.dataset.mottoJump, true);

    const mottoTab = e.target.closest('[data-motto-tab]');
    if (mottoTab) return activateMottoPillar(mottoTab.dataset.mottoTab, false);

    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) return closeModal(closeBtn.dataset.closeModal);
    if (e.target.id === 'auth-modal') return closeModal('auth-modal');
    if (e.target.id === 'panel-modal') return closeModal('panel-modal');

    const authBtn = e.target.closest('[data-open-auth]');
    if (authBtn) return openAuth(authBtn.dataset.openAuth);

    const tabBtn = e.target.closest('[data-auth-tab]');
    if (tabBtn) return setAuthTab(tabBtn.dataset.authTab);

    const railBtn = e.target.closest('[data-upi-rail]');
    if (railBtn) {
      activeUpiRail = railBtn.dataset.upiRail;
      renderUpiRails();
      const sel = upiRails.find((r) => r.code === activeUpiRail);
      if (sel && methodSel) { methodSel.value = sel.category === 'EBANKING' ? 'NetBanking' : 'UPI'; updateCalc(); }
      return;
    }

    const visitBtn = e.target.closest('[data-visit-platform]');
    if (visitBtn) return visitPlatform(visitBtn.dataset.visitPlatform);

    const detBtn = e.target.closest('[data-platform-details]');
    if (detBtn) return showPlatformDetails(detBtn.dataset.platformDetails);

    const chkBtn = e.target.closest('[data-demo-checkout]');
    if (chkBtn) {
      if (!currentUser) { closeModal('panel-modal'); openAuth('signin'); return; }
      chkBtn.disabled = true;
      try {
        const chk = await api.createCheckoutSession(chkBtn.dataset.demoCheckout, { amountMinor: chkBtn.dataset.amount, productId: chkBtn.dataset.prod, idempotencyKey: `ui_${Date.now()}` });
        const cap = await api.confirmPaymentIntent(chk.paymentIntent.id);
        toast(`Payment ${cap.reference} confirmed (${cap.amount.formatted}).`);
        closeModal('panel-modal');
        await loadDashboard();
      } catch (err) { toast(err.message); chkBtn.disabled = false; }
      return;
    }

    const delM = e.target.closest('[data-del-method]');
    if (delM) { try { await api.deletePaymentMethod(delM.dataset.delMethod); toast('Removed.'); await loadDashboard(); } catch (err) { toast(err.message); } return; }

    const refBtn = e.target.closest('[data-refund-id]');
    if (refBtn) { refBtn.disabled = true; try { await api.refundPaymentIntent(refBtn.dataset.refundId, { reason: 'Customer demo refund', idempotencyKey: `ref_${Date.now()}` }); toast('Refund processed.'); await loadDashboard(); } catch (err) { toast(err.message); refBtn.disabled = false; } return; }

    const rn = e.target.closest('[data-read-notif]');
    if (rn) { try { await api.markNotificationRead(rn.dataset.readNotif); await loadDashboard(); } catch (err) { toast(err.message); } return; }

    const rev = e.target.closest('[data-revoke-sid]');
    if (rev) { try { await api.revokeSession(rev.dataset.revokeSid); toast('Session revoked.'); await openPrivacyCenter(); } catch (err) { toast(err.message); } }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal('auth-modal'); closeModal('panel-modal'); } });

  async function refreshSessionUI() {
    try { currentUser = await api.me(); renderNav(); await loadDashboard(); }
    catch { currentUser = null; renderNav(); resetDashboard(); }
  }

  async function init() {
    renderPlatforms();
    renderUpiRails();
    updateCalc();

    const h = await api.checkHealth();
    const dot = $('api-status-dot');
    const txt = $('api-status-text');
    if (h.online) {
      dot.className = 'w-2 h-2 rounded-full bg-success';
      txt.textContent = h.demoMode ? 'API online · Demo' : 'API online';
      const [mpRes, railRes, cfgRes] = await Promise.allSettled([
        api.listMarketplaces(),
        api.paymentMethodsCatalog(),
        api.calculatorConfig(),
      ]);
      if (mpRes.status === 'fulfilled' && Array.isArray(mpRes.value) && mpRes.value.length) {
        platforms = mpRes.value;
        renderPlatforms($('platform-search')?.value || '');
      }
      if (railRes.status === 'fulfilled' && railRes.value?.rails?.length) {
        upiRails = railRes.value.rails;
        renderUpiRails();
      }
      if (cfgRes.status === 'fulfilled' && cfgRes.value?.available) {
        calcConfig = cfgRes.value;
        $('calc-source-label').textContent = `Live campaign: ${cfgRes.value.code}`;
        updateCalc();
      }
      if (api.accessToken) await refreshSessionUI();
    } else {
      dot.className = 'w-2 h-2 rounded-full bg-warning';
      txt.textContent = 'Offline · Direct links ready';
    }
  }

  // Smooth GPU scroll progress bar + section reveal + active nav spy
  const progressBar = $('crede-scroll-progress');
  const navLinks = Array.from(document.querySelectorAll('.crede-nav-link'));
  const observedSections = navLinks
    .map((a) => document.querySelector(a.getAttribute('href')))
    .filter(Boolean);
  let scrollRaf = null;

  function updateScrollEffects() {
    scrollRaf = null;
    if (progressBar) {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.min(1, Math.max(0, window.scrollY / max));
      progressBar.style.transform = `scaleX(${pct.toFixed(4)})`;
    }
    const probeY = window.scrollY + 140;
    let activeId = '';
    for (let i = 0; i < observedSections.length; i++) {
      const s = observedSections[i];
      if (s.offsetTop <= probeY) activeId = s.id;
    }
    navLinks.forEach((a) => {
      a.classList.toggle('is-active', a.getAttribute('href') === `#${activeId}`);
    });
  }
  window.addEventListener('scroll', () => {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollEffects);
  }, { passive: true });

  const reveals = document.querySelectorAll('.crede-reveal');
  if (reducedMotion || !('IntersectionObserver' in window)) {
    reveals.forEach((el) => el.classList.add('is-visible'));
  } else {
    const revObs = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });
    reveals.forEach((el) => revObs.observe(el));
  }
  updateScrollEffects();

  init();
})();
