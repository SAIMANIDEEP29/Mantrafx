const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const dialog = $('dialog');
const dialogTitle = $('.dialog-title');
const article = $('article');
const intro = $('#intro');
const processSection = $('#process');
const processLine = $('#process-line');
const processButterfly = $('#process-butterfly');
const processSteps = $$('#process li');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function el(tag, text = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function button(text, click) {
  const btn = el('button', text);
  btn.type = 'button';
  btn.onclick = click;
  return btn;
}

// --- Multi-Page Router ---
const routeTitles = {
  home: 'Mantra FX — Creative Studio, Vijayawada',
  about: 'About Us — Mantra FX',
  services: 'Services — Mantra FX',
  portfolio: 'Portfolio — Mantra FX',
  process: 'Our Process — Mantra FX',
  contact: 'Contact & Request a Quote — Mantra FX',
};

function resolveRoute(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/admin') return 'home';
  const slug = clean.slice(1);
  return routeTitles[slug] ? slug : 'home';
}

function applyRoute(pathname = location.pathname, search = location.search) {
  const route = resolveRoute(pathname);
  document.body.dataset.route = route;
  document.title = routeTitles[route];

  for (const page of $$('.page[data-page]')) {
    page.hidden = page.dataset.page !== route;
  }

  const targetPath = route === 'home' ? '/' : '/' + route;
  $$('header nav a[data-link]').forEach((a) => {
    a.classList.toggle('active', a.dataset.link === targetPath);
  });

  if (route === 'contact' && search) {
    const svc = new URLSearchParams(search).get('service');
    const select = $('#quote select[name="service"]');
    if (svc && select) {
      const match = [...select.options].find((o) => o.value === svc);
      if (match) select.value = svc;
    }
  }

  updateProcessTimeline();
  observeReveals();
}

function navigate(href) {
  const url = new URL(href, location.origin);
  history.pushState({}, '', url.pathname + url.search + url.hash);
  applyRoute(url.pathname, url.search);
  nav.classList.remove('open');
  menuBtn.setAttribute('aria-expanded', 'false');
  if (url.hash && $(url.hash)) {
    $(url.hash).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
  } else {
    scrollTo({ top: 0, behavior: 'auto' });
  }
}

document.addEventListener('click', (e) => {
  const link = e.target?.closest?.('a[data-link]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(link.getAttribute('href'));
});

addEventListener('popstate', () => applyRoute(location.pathname, location.search));

// --- Intro: The Awakening ---
let introTimer;
let introAnim;

function stopIntroParticles() {
  if (introAnim) cancelAnimationFrame(introAnim);
  introAnim = null;
}

function startIntroParticles() {
  const canvas = $('#intro-fx');
  if (!canvas || reduce) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = innerWidth;
  canvas.height = innerHeight;

  const particles = Array.from({ length: 48 }, () => ({
    x: innerWidth * 0.5 + (Math.random() - 0.5) * Math.min(innerWidth * 0.55, 420),
    y: innerHeight * 0.5 + (Math.random() - 0.5) * 140,
    vx: (Math.random() - 0.5) * 0.7,
    vy: -0.4 - Math.random() * 1.1,
    r: 1 + Math.random() * 2.2,
    alpha: 0.25 + Math.random() * 0.75,
  }));

  const tick = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= 0.004;
      if (p.alpha <= 0 || p.y < 0) {
        p.x = innerWidth * 0.5 + (Math.random() - 0.2) * 260;
        p.y = innerHeight * 0.52 + (Math.random() - 0.5) * 80;
        p.alpha = 0.85;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 204, 0, ${p.alpha.toFixed(2)})`;
      ctx.fill();
    }
    introAnim = requestAnimationFrame(tick);
  };
  tick();
}

function reveal() {
  if (intro.hidden || intro.classList.contains('leaving')) return;
  clearTimeout(introTimer);
  intro.classList.add('leaving');
  setTimeout(() => {
    intro.hidden = true;
    intro.classList.remove('leaving', 'fast');
    stopIntroParticles();
  }, 550);
  if (!reduce) {
    $('#flight')?.animate(
      [
        { transform: 'translate(-22%, 0) scale(0.18)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 1000, easing: 'ease-out' }
    );
  }
}

if (
  !reduce &&
  !location.hash &&
  location.pathname === '/' &&
  performance.getEntriesByType('navigation')[0]?.type === 'navigate'
) {
  const seen = sessionStorage.getItem('mantra_seen') === '1';
  sessionStorage.setItem('mantra_seen', '1');
  if (seen) intro.classList.add('fast');
  intro.hidden = false;
  startIntroParticles();
  intro.onclick = reveal;
  $('#skip-intro').onclick = (e) => {
    e.stopPropagation();
    reveal();
  };
  introTimer = setTimeout(reveal, seen ? 2000 : 5000);
}

// --- Mobile Navigation ---
const menuBtn = $('#menu');
const nav = $('header nav');
function closeMenu() {
  nav.classList.remove('open');
  menuBtn.setAttribute('aria-expanded', 'false');
}
menuBtn.onclick = (e) => {
  e.stopPropagation();
  const open = nav.classList.toggle('open');
  menuBtn.setAttribute('aria-expanded', String(open));
};
nav.onclick = closeMenu;
document.addEventListener('click', (e) => {
  if (nav.classList.contains('open') && !e.target?.closest?.('header')) closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('open')) {
    closeMenu();
    menuBtn.focus();
  }
});

// --- Magnetic Hover (no cursor circle) ---
if (!reduce && matchMedia('(pointer: fine)').matches) {
  for (const mag of $$('.magnetic')) {
    mag.addEventListener('pointermove', (e) => {
      const r = mag.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      mag.style.transform = `translate(${(dx * 0.14).toFixed(1)}px, ${(dy * 0.14).toFixed(1)}px)`;
    });
    mag.addEventListener('pointerleave', () => {
      mag.style.transform = '';
    });
  }
}

// --- Subtle Audio ---
let audio;
function playUiTick() {
  if (!audio || audio.state !== 'running') return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 528;
  gain.gain.setValueAtTime(0.014, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.14);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.15);
}

$('#sound').onclick = async function () {
  if (!audio) {
    audio = new AudioContext();
    for (const f of [110, 164.81, 220, 329.63]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const lfo = audio.createOscillator();
      const mod = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      gain.gain.value = 0.014;
      lfo.frequency.value = f / 900;
      mod.gain.value = 0.009;
      lfo.connect(mod).connect(gain.gain);
      osc.connect(gain).connect(audio.destination);
      osc.start();
      lfo.start();
    }
    await audio.resume();
  } else if (audio.state === 'running') {
    await audio.suspend();
  } else {
    await audio.resume();
  }
  this.textContent = '▥   Sound ' + (audio.state === 'running' ? 'on' : 'off');
  playUiTick();
};

document.addEventListener('click', (e) => {
  if (e.target?.closest?.('button, a') && e.target.id !== 'sound') playUiTick();
});

// --- Default Studio Data ---
const names = [
  'Brand design',
  'Web design',
  'Social media content',
  'Video editing',
  'VFX & 3D',
];
const desc = [
  'From the first pencil line to a complete set of marks, colours and type.',
  'Responsive websites designed around how your customers browse.',
  'Reels, campaign graphics and posts made for mobile screens.',
  'A tight cut, colour grade and sound mix give every scene its rhythm.',
  'Product renders, compositing and motion take the camera beyond the set.',
];
const serviceDeliverables = [
  ['Logo & monogram construction', 'Colour palette & typography pairing', 'Brand guidelines & print-ready stationery'],
  ['Custom responsive UI architecture', 'Interactive motion & micro-interactions', 'Fast, accessible front-end build'],
  ['Vertical 9:16 reels & kinetic stories', 'Campaign posters & launch carousels', 'Platform-ready social templates'],
  ['Commercial & event rhythm cutting', 'Cinema colour grading & LUT matching', 'Dialogue cleanup & sound design'],
  ['3D product modeling & metallic look-dev', 'Motion tracking & VFX compositing', 'Looping 3D hero & launch animations'],
];

let projects = [
  {
    title: 'Gilt',
    i: 0,
    desc: 'Monogram construction, golden foil identity system, and print-ready brand kit.',
  },
  {
    title: 'Index',
    i: 1,
    desc: 'Interactive editorial web layout with 3D motion framing and fast navigation.',
  },
  {
    title: 'Pulse',
    i: 2,
    desc: 'High-retention vertical reels and kinetic typography campaign posts.',
  },
  {
    title: 'Fast cut',
    i: 3,
    desc: 'Pacing-driven edit paired with warm golden cinema colour grading.',
  },
  {
    title: 'Orbit',
    i: 4,
    desc: 'Metallic 3D product render transitioning from wireframe to final composite.',
  },
];
let reel = null;
let studio = {
  headline: 'Crafting your ideas with our edits.',
  about:
    'Mantra FX is a creative studio in Vijayawada. We design identities, build websites and bring stories to life through editing, animation and visual effects.',
  phone: '9640205851',
  email: 'mantra.fx.26@gmail.com',
  instagram: 'mantra_fx_2026',
  address:
    'Second Floor, 8-270, MRF Building, NTR Marg, Kamayyathopu Center, Kanuru, Vijayawada 520007',
  review: '',
};

const demoMarks = ['M / FX', 'INDEX ↗', 'Pulse', 'CUT · GRADE', ''];

function art(p, full = false, overrideUrl = null, overrideVideo = false) {
  const src = overrideUrl || p.url;
  const isVid = overrideUrl ? overrideVideo : p.video;
  if (src) {
    const media = el(isVid ? 'video' : 'img');
    media.src = src;
    if (isVid) {
      media.controls = full;
      media.playsInline = true;
      media.muted = !full;
      media.loop = !full;
      if (full) {
        media.autoplay = true;
      } else {
        media.onmouseenter = () => media.play().catch(() => {});
        media.onmouseleave = () => media.pause();
      }
    } else if (p.title) {
      media.alt = p.title;
    }
    return media;
  }
  const div = el('div');
  div.className = 'demo d' + p.i;
  div.append(el('i', demoMarks[p.i] || ''));
  return div;
}

function buildComparison(p, full = false) {
  const wrap = el('div');
  wrap.className = 'ba-wrap';

  const afterWrap = el('div');
  afterWrap.className = 'ba-after';
  const afterMedia = art(p, full);
  if (afterMedia.tagName === 'VIDEO') afterMedia.autoplay = false;
  afterWrap.append(afterMedia);

  const beforeWrap = el('div');
  beforeWrap.className = 'ba-before';
  const beforeMedia = p.beforeUrl
    ? art(p, false, p.beforeUrl, p.beforeVideo)
    : afterMedia.cloneNode(true);
  if (beforeMedia.tagName === 'VIDEO') {
    beforeMedia.controls = false;
    beforeMedia.muted = true;
    beforeMedia.autoplay = false;
    afterMedia.addEventListener('play', () => beforeMedia.play().catch(() => {}));
    afterMedia.addEventListener('pause', () => beforeMedia.pause());
    afterMedia.addEventListener('seeked', () => {
      beforeMedia.currentTime = afterMedia.currentTime;
    });
  }
  beforeWrap.append(beforeMedia);

  const handle = el('div');
  handle.className = 'ba-handle';

  wrap.append(afterWrap, beforeWrap, handle);

  const range = el('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.value = '50';
  range.setAttribute('aria-label', 'Colour grade comparison');

  const update = () => {
    const pct = Number(range.value);
    beforeWrap.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    handle.style.left = `${pct}%`;
  };
  range.oninput = update;
  update();

  let dragging = false;
  const scrub = (clientX) => {
    const rect = wrap.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    range.value = String(Math.round(pct));
    update();
  };
  wrap.addEventListener('pointerdown', (e) => {
    dragging = true;
    wrap.setPointerCapture?.(e.pointerId);
    scrub(e.clientX);
  });
  wrap.addEventListener('pointermove', (e) => {
    if (dragging) scrub(e.clientX);
  });
  wrap.addEventListener('pointerup', () => (dragging = false));
  wrap.addEventListener('pointercancel', () => (dragging = false));

  const label = el('div');
  label.className = 'ba-label';
  label.append(el('span', 'Before / Raw'), el('span', 'After / Graded'));

  const box = el('div');
  box.append(wrap, label, range);
  return { box, primaryMedia: afterMedia };
}

function makeProjectCard(p) {
  const card = button('', () => {
    const nodes = [];
    if (p.beforeUrl || p.i === 3) {
      nodes.push(buildComparison(p, true).box);
    } else {
      nodes.push(art(p, true));
    }
    nodes.push(el('h3', p.title));
    nodes.push(el('small', names[p.i] + (p.url ? '' : ' · Demo concept')));
    if (p.desc) nodes.push(el('p', p.desc));
    openBox('Project view', ...nodes);
  });
  card.className = 'card';
  card.append(
    art(p),
    el('h3', p.title),
    el('small', names[p.i] + (p.url ? '' : ' / Demo')),
    p.desc ? el('p', p.desc) : el('span')
  );
  if (p.desc) card.lastChild.className = 'card-desc';
  return card;
}

let timer;
function openBox(title, ...nodes) {
  dialogTitle.textContent = title;
  article.replaceChildren(...nodes);
  if (!dialog.open) dialog.showModal();
}

$('#close').onclick = () => dialog.close();
dialog.onclose = () => {
  clearInterval(timer);
  timer = null;
  article.replaceChildren();
};

$('#play').onclick = () => {
  if (reel) {
    openBox('Studio showreel', art(reel, true));
    return;
  }
  if (!projects.length) return;
  let idx = 0;
  const slide = () => {
    const p = projects[idx++ % projects.length];
    openBox(
      'Demo reel',
      el('small', 'Studio preview / ' + names[p.i]),
      art(p),
      el('h3', p.title + (p.url ? '' : ' · Motion study')),
      p.desc ? el('p', p.desc) : el('span')
    );
  };
  slide();
  clearInterval(timer);
  timer = setInterval(slide, 2700);
};

function formatPhoneDisplay(raw) {
  const clean = (raw || '').trim();
  if (!clean) return '';
  return clean.startsWith('+') ? clean : '+91 ' + clean;
}

function formatPhoneHref(raw) {
  const digits = (raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '#contact';
  return 'tel:' + (digits.startsWith('+') ? digits : '+91' + digits);
}

function render() {
  // 1. Hero & Shared Bio/Contacts
  const h = $('#hero h1');
  h.replaceChildren();
  if (studio.headline === 'Crafting your ideas with our edits.') {
    h.append('Crafting your', el('br'), 'ideas with', el('br'), el('em', 'our edits.'));
    h.style.maxWidth = '';
  } else {
    h.textContent = studio.headline;
    h.style.maxWidth = '14ch';
    h.style.overflowWrap = 'anywhere';
  }

  $('#home-bio').textContent = studio.about;
  $('#bio').textContent = studio.about;
  $('#home-contact-summary').textContent = `${formatPhoneDisplay(studio.phone)} · ${studio.email} · Kanuru, Vijayawada`;
  $('#foot-contact').textContent = `${formatPhoneDisplay(studio.phone)} · ${studio.email}`;

  const details = $('#details');
  details.replaceChildren();
  const contacts = [
    [formatPhoneDisplay(studio.phone), formatPhoneHref(studio.phone)],
    [studio.email, 'mailto:' + studio.email],
    ['@' + studio.instagram, 'https://instagram.com/' + encodeURIComponent(studio.instagram)],
  ];
  for (const [txt, url] of contacts) {
    if (!txt) continue;
    const a = el('a', txt);
    a.href = url;
    if (url.startsWith('http')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    details.append(a, el('br'));
  }
  if (studio.address) details.append(el('p', studio.address));

  const reviews = $('#reviews');
  reviews.hidden = !studio.review;
  $('#reviews-body').replaceChildren(el('p', studio.review));

  // 2. Home: Services Preview Grid + Featured Work (4 items)
  const homeSvcGrid = $('#home-services-grid');
  homeSvcGrid.replaceChildren();
  names.forEach((n, i) => {
    const card = el('a');
    card.className = 'svc-preview-card';
    card.href = '/services#service-' + i;
    card.dataset.link = '/services';
    const proj = projects.find((p) => p.i === i) || { i, title: n };
    const media = art(proj, false);
    card.append(media, el('small', `0${i + 1}`), el('h3', n), el('p', desc[i]));
    homeSvcGrid.append(card);
  });

  const homeGallery = $('#home-gallery');
  homeGallery.replaceChildren();
  for (const p of projects.slice(0, 4)) {
    homeGallery.append(makeProjectCard(p));
  }

  // 3. Dedicated Services Page Showcase
  const jump = $('#service-jump');
  const showcase = $('#services-showcase');
  const quoteSelect = $('#quote select[name="service"]');
  jump.replaceChildren();
  showcase.replaceChildren();
  quoteSelect.length = 1;

  names.forEach((n, i) => {
    const jumpLink = el('a', `0${i + 1} · ${n}`);
    jumpLink.href = '#service-' + i;
    jump.append(jumpLink);

    const card = el('article');
    card.id = 'service-' + i;
    card.className = 'service-card-full' + (i % 2 === 1 ? ' flip' : '');

    const infoCol = el('div');
    infoCol.className = 'service-info-col';
    infoCol.append(el('small', `Service 0${i + 1}`), el('h2', n), el('p', desc[i]));

    const ul = el('ul');
    ul.className = 'service-deliverables';
    for (const item of serviceDeliverables[i] || []) {
      ul.append(el('li', item));
    }

    const reqLink = el('a', `Request quote for ${n} ↗`);
    reqLink.className = 'service-cta';
    reqLink.href = '/contact?service=' + encodeURIComponent(n);
    reqLink.dataset.link = '/contact';
    infoCol.append(ul, reqLink);

    const visualCol = el('div');
    visualCol.className = 'service-visual-col';
    const proj = projects.find((p) => p.i === i) || { i, title: n };

    if (i === 3) {
      visualCol.append(buildComparison(proj, true).box);
    } else {
      const visualBox = el('div');
      visualBox.className = 'visual-box';
      const primaryMedia = art(proj, true);
      if (primaryMedia.tagName === 'VIDEO') primaryMedia.autoplay = false;
      visualBox.append(primaryMedia);
      visualCol.append(visualBox);
    }

    card.append(infoCol, visualCol);
    showcase.append(card);
    quoteSelect.add(new Option(n, n));
  });

  // 4. Dedicated Portfolio Page Gallery + Filters
  function filter(idx) {
    $('#filters').replaceChildren();
    $('#gallery').replaceChildren();
    ['All', ...names].forEach((n, i) => {
      const b = button(n, () => filter(i - 1));
      if (i - 1 === idx) b.className = 'active';
      $('#filters').append(b);
    });

    for (const p of projects.filter((p) => idx < 0 || p.i === idx)) {
      $('#gallery').append(makeProjectCard(p));
    }

    if (!$('#gallery').children.length) {
      $('#gallery').textContent = 'Projects coming soon.';
    }
  }

  filter(-1);
  $('#play').hidden = !projects.length && !reel;
  $('#play').lastChild.textContent = reel ? ' Watch showreel' : ' Watch demo reel';
}

// --- API Helpers ---
async function api(route, data = {}) {
  const headers = { 'X-Studio': 'local' };
  if (!(data instanceof File)) headers['Content-Type'] = 'application/json';
  const r = await fetch('/api/' + route, {
    method: 'POST',
    headers,
    body: data instanceof File ? data : JSON.stringify(data),
  });
  if (!r.ok) throw Error('Request failed. Check your input or sign in again.');
  return r.json();
}

applyRoute(location.pathname, location.search);

const loaded = api('site')
  .then((s) => {
    if (s.studio) {
      studio = { ...studio, ...s.studio };
      projects = Array.isArray(s.projects) ? s.projects : projects;
      reel = s.reel || null;
      if (Array.isArray(s.names) && s.names.length === 5) names.splice(0, 5, ...s.names);
      if (Array.isArray(s.desc) && s.desc.length === 5) desc.splice(0, 5, ...s.desc);
    }
    render();
    applyRoute(location.pathname, location.search);
  })
  .catch(() => {
    render();
    applyRoute(location.pathname, location.search);
  });

$('#quote output').textContent = 'Local preview · Requests stay on this computer.';
$('#quote').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const submitBtn = form.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try {
    const q = await api('quote', Object.fromEntries(new FormData(form)));
    form.reset();
    $('#quote output').textContent = 'Request #' + q.id + ' saved locally.';
  } catch {
    $('#quote output').textContent = 'Unable to save. Check the fields and try again.';
  } finally {
    submitBtn.disabled = false;
  }
};

async function upload(f) {
  if (
    f.size > 150_000_000 ||
    !['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'].includes(f.type)
  ) {
    throw Error('Use JPG, PNG, WebP, MP4 or WebM up to 150 MB.');
  }
  return (await api('upload', f)).url;
}

// --- Admin Panel ---
async function admin() {
  await loaded;
  let data;
  try {
    data = await api('admin');
  } catch {
    const pass = el('input');
    pass.type = 'password';
    pass.placeholder = 'Administrator password';
    const msg = el('output');
    const login = button('Sign in ↗', async () => {
      try {
        await api('login', { password: pass.value });
        admin();
      } catch {
        msg.textContent = 'Sign-in failed.';
      }
    });
    pass.onkeydown = (e) => {
      if (e.key === 'Enter') login.click();
    };
    openBox('Studio login', pass, login, msg);
    return;
  }

  const draft = structuredClone({ studio, projects, reel, names, desc });
  let pending = 0;
  const statusMsg = el('output');

  openBox(
    'Studio admin',
    el('p', `${data.views} page views · ${data.quotes.length} requests · Local only`)
  );

  function field(parent, label, value, set, type = 'text') {
    const l = el('label', label);
    const input = el(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') input.type = type;
    input.value = value || '';
    if (type === 'file') {
      input.onchange = () => {
        if (input.files[0]) set(input.files[0]);
      };
    } else {
      input.onchange = () => set(input.value);
    }
    l.append(input);
    parent.append(l);
    return input;
  }

  function group(label) {
    const d = el('details');
    d.append(el('summary', label));
    article.append(d);
    return d;
  }

  const inbox = group('Quote requests');
  if (!data.quotes.length) inbox.append(el('p', 'No quote requests yet.'));
  for (const q of data.quotes) {
    const item = el('details');
    const state = el('select');
    item.append(el('summary', `#${q.id} ${q.value.name} · ${q.status}`));
    for (const [key, v] of Object.entries(q.value)) {
      if (v) item.append(el('p', `${key} — ${v}`));
    }
    item.append(el('div', `${q.created} UTC · Email ${q.mail}`));
    for (const n of ['New', 'In progress', 'Closed']) state.add(new Option(n, n));
    state.value = q.status;
    state.onchange = () =>
      api('status', { id: q.id, status: state.value })
        .then(() => {
          item.querySelector('summary').textContent = `#${q.id} ${q.value.name} · ${state.value}`;
        })
        .catch(() => alert('Could not save status'));
    item.append(state);
    inbox.append(item);
  }

  const info = group('Studio & contact');
  for (const k of ['headline', 'about', 'phone', 'email', 'instagram', 'address', 'review']) {
    field(
      info,
      k.charAt(0).toUpperCase() + k.slice(1),
      draft.studio[k],
      (v) => (draft.studio[k] = v),
      k === 'about' ? 'textarea' : 'text'
    );
  }

  const servicesGroup = group('Services');
  const serviceSelect = el('select');
  const syncServiceSelect = () => {
    const prev = serviceSelect.selectedIndex;
    serviceSelect.replaceChildren();
    draft.names.forEach((n) => serviceSelect.add(new Option(n)));
    if (prev >= 0 && prev < draft.names.length) serviceSelect.selectedIndex = prev;
  };
  draft.names.forEach((n, i) => {
    field(servicesGroup, 'Service ' + (i + 1), n, (v) => {
      draft.names[i] = v;
      syncServiceSelect();
      refreshProjects();
    });
    field(servicesGroup, 'Description', draft.desc[i], (v) => (draft.desc[i] = v), 'textarea');
  });

  const panel = group('Work & showreel');
  function fileField(parent, label, accept, done) {
    const input = field(
      parent,
      label,
      '',
      async (f) => {
        pending++;
        statusMsg.textContent = 'Uploading media…';
        try {
          const url = await upload(f);
          done(url, f);
          statusMsg.textContent = 'Upload ready. Click Save changes to publish.';
        } catch (e) {
          alert(e.message);
          statusMsg.textContent = '';
        } finally {
          pending--;
        }
      },
      'file'
    );
    input.accept = accept;
    return input;
  }

  const reelBox = el('div');
  reelBox.className = 'admin-card';
  const reelStatus = el('p');
  const updateReelStatus = () => {
    reelStatus.textContent = draft.reel
      ? 'Showreel uploaded: ' + draft.reel.url
      : 'Using demo reel (no custom showreel uploaded).';
  };
  updateReelStatus();
  reelBox.append(reelStatus);
  fileField(reelBox, 'Replace showreel (MP4/WebM)', 'video/mp4,video/webm', (url) => {
    draft.reel = { url, video: true };
    updateReelStatus();
  });
  reelBox.append(
    button('Clear showreel', () => {
      draft.reel = null;
      updateReelStatus();
    })
  );
  panel.append(reelBox);

  syncServiceSelect();
  panel.append(el('label', 'Service for new project'), serviceSelect);
  fileField(
    panel,
    'Add project media (Image or Video)',
    'video/mp4,video/webm,image/png,image/jpeg,image/webp',
    (url, f) => {
      const cleanName = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      draft.projects.unshift({
        title: cleanName || 'New project',
        i: Math.max(0, serviceSelect.selectedIndex),
        desc: '',
        url,
        video: f.type.startsWith('video'),
      });
      refreshProjects();
    }
  );

  const list = el('div');
  panel.append(list);

  function refreshProjects() {
    list.replaceChildren();
    draft.projects.forEach((p, i) => {
      const card = el('div');
      card.className = 'admin-card';
      if (p.url) {
        const thumb = el(p.video ? 'video' : 'img');
        thumb.src = p.url;
        thumb.className = 'admin-thumb';
        thumb.muted = true;
        card.append(thumb);
      }
      field(card, 'Project title', p.title, (v) => (p.title = v));

      const svcLabel = el('label', 'Service category');
      const svcSel = el('select');
      draft.names.forEach((name, idx) => svcSel.add(new Option(name, String(idx))));
      svcSel.value = String(p.i);
      svcSel.onchange = () => (p.i = Number(svcSel.value));
      svcLabel.append(svcSel);
      card.append(svcLabel);

      field(card, 'Project description', p.desc || '', (v) => (p.desc = v), 'textarea');

      fileField(
        card,
        p.beforeUrl ? 'Replace before-grade media' : 'Add before-grade media (optional)',
        'video/mp4,video/webm,image/png,image/jpeg,image/webp',
        (url, f) => {
          p.beforeUrl = url;
          p.beforeVideo = f.type.startsWith('video');
          refreshProjects();
        }
      );

      const row = el('div');
      row.className = 'admin-row';
      if (i > 0) {
        row.append(
          button('Move up ↑', () => {
            [draft.projects[i - 1], draft.projects[i]] = [draft.projects[i], draft.projects[i - 1]];
            refreshProjects();
          })
        );
      }
      if (i < draft.projects.length - 1) {
        row.append(
          button('Move down ↓', () => {
            [draft.projects[i + 1], draft.projects[i]] = [draft.projects[i], draft.projects[i + 1]];
            refreshProjects();
          })
        );
      }
      if (p.beforeUrl) {
        row.append(
          button('Remove before media', () => {
            delete p.beforeUrl;
            delete p.beforeVideo;
            refreshProjects();
          })
        );
      }
      row.append(
        button('Remove ×', () => {
          draft.projects.splice(i, 1);
          refreshProjects();
        })
      );
      card.append(row);
      list.append(card);
    });
  }

  refreshProjects();

  const actions = el('div');
  actions.className = 'admin-actions';
  actions.append(
    button('Save changes ↗', async () => {
      if (pending) return alert('Wait for uploads to finish.');
      try {
        await api('save', draft);
        studio = structuredClone(draft.studio);
        projects = structuredClone(draft.projects);
        reel = structuredClone(draft.reel);
        names.splice(0, 5, ...draft.names);
        desc.splice(0, 5, ...draft.desc);
        render();
        statusMsg.textContent = 'Changes saved.';
        dialog.close();
      } catch (e) {
        alert(e.message);
      }
    }),
    button('Sign out', async () => {
      await api('logout');
      location.href = '/';
    })
  );
  article.append(statusMsg, actions);
}

$('.foot-links').prepend(button('Admin', admin));
if (location.hash === '#admin' || location.pathname === '/admin') admin();

// --- Scroll-Driven Process Butterfly Timeline ---
function updateProcessTimeline() {
  if (!processSection || !processLine || !processButterfly) return;
  const page = processSection.closest('.page');
  if (page && page.hidden) return;
  const r = processSection.getBoundingClientRect();
  const total = r.height + innerHeight * 0.4;
  const raw = (innerHeight * 0.72 - r.top) / total;
  const pct = Math.max(0, Math.min(1, raw));
  const widthPct = (pct * 100).toFixed(1) + '%';
  processLine.style.width = widthPct;
  processButterfly.style.left = widthPct;
  processSteps.forEach((step, idx) => {
    step.classList.toggle('reached', pct >= idx / Math.max(1, processSteps.length - 1) - 0.05);
  });
}

addEventListener('scroll', updateProcessTimeline, { passive: true });
addEventListener('resize', updateProcessTimeline, { passive: true });
updateProcessTimeline();

function observeReveals() {
  if (reduce || typeof IntersectionObserver === 'undefined') return;
  const obs = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.animate(
        [
          { opacity: 0, transform: 'translateY(18px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 500, easing: 'ease-out' }
      );
      obs.unobserve(e.target);
    }
  });
  $$('.page:not([hidden]) section h2, .page:not([hidden]) .std-card, .page:not([hidden]) .pillars > div').forEach((n) =>
    obs.observe(n)
  );
}
