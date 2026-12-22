/* Gowshanker S — Portfolio 2026 */
(() => {
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const html = document.documentElement;
  const isTouch = matchMedia('(hover: none)').matches;
  const capture = /[?&]capture\b/.test(location.search); // full-page export: no motion
  if (capture) { html.classList.add('capture'); document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading = 'eager'); }
  const reduced = capture || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = () => innerWidth > 820;
  // Videos live in ./videos (compressed copies for the web)
  const V = p => 'videos/' + p.split('/').map(encodeURIComponent).join('/');
  const hasGSAP = typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined';

  /* ---------- split text into words ---------- */
  function split(el) {
    const walk = node => {
      [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) {
          const parts = n.textContent.split(/(\s+)/);
          const frag = document.createDocumentFragment();
          parts.forEach(p => {
            if (!p) return;
            if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(' ')); return; }
            const w = document.createElement('span'); w.className = 'w';
            const i = document.createElement('span'); i.textContent = p; w.appendChild(i); frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      });
    };
    walk(el);
  }
  $$('.split').forEach(split);

  /* ---------- nav ---------- */
  const nav = $('#nav'); let lastY = 0;
  const onScroll = y => {
    nav.classList.toggle('scrolled', y > 60);
    nav.classList.toggle('hide', y > 400 && y > lastY && !html.classList.contains('menu-open'));
    lastY = y;
  };
  $('#burger').addEventListener('click', () => html.classList.toggle('menu-open'));
  $$('#mmenu a').forEach(a => a.addEventListener('click', () => html.classList.remove('menu-open')));

  /* ---------- smooth scroll ---------- */
  let lenis = null;
  if (window.Lenis && !reduced) {
    lenis = new Lenis({ duration: 1.15, smoothWheel: true });
    lenis.on('scroll', e => { onScroll(e.scroll); hasGSAP && ScrollTrigger.update(); });
    if (hasGSAP) { gsap.ticker.add(t => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0); }
    else { const raf = t => { lenis.raf(t); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }
    $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
      const id = a.getAttribute('href'); if (id.length < 2) return;
      const t = $(id); if (!t) return; e.preventDefault(); lenis.scrollTo(t, { offset: 0 });
    }));
  } else addEventListener('scroll', () => onScroll(scrollY), { passive: true });

  /* ---------- cursor ---------- */
  const cur = $('#cursor'), curTxt = $('#cursorTxt');
  if (!isTouch) {
    let mx = innerWidth / 2, my = innerHeight / 2, cx = mx, cy = my;
    addEventListener('mousemove', e => { mx = e.clientX; my = e.clientY; });
    const loop = () => { cx += (mx - cx) * .2; cy += (my - cy) * .2; cur.style.transform = `translate(${cx}px,${cy}px)`; requestAnimationFrame(loop); }; loop();
    const label = (sel, txt) => $$(sel).forEach(el => {
      el.addEventListener('mouseenter', () => { curTxt.textContent = el.dataset.cursor || txt; cur.classList.add('big'); });
      el.addEventListener('mouseleave', () => cur.classList.remove('big'));
    });
    label('.vcard,.playbig', 'Play'); label('[data-lb]', 'View'); label('.cat', 'Open'); label('[data-cursor]', '');
  }

  /* ---------- magnetic buttons ---------- */
  if (!isTouch) $$('.magnet').forEach(b => {
    b.addEventListener('mousemove', e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .25}px,${(e.clientY - r.top - r.height / 2) * .3}px)`; });
    b.addEventListener('mouseleave', () => b.style.transform = '');
  });

  /* ---------- video hover previews ---------- */
  $$('.vcard').forEach(card => {
    const v = $('video.pv', card), bar = $('.prog', card);
    if (!v) return;
    if (v.classList.contains('still')) { v.src = V(v.dataset.still) + '#t=4'; v.style.opacity = 1; v.dataset.ready = v.dataset.still === card.dataset.play ? 'full' : ''; }
    const load = () => { if (!v.dataset.ready) { v.src = V(card.dataset.play); v.dataset.ready = 'full'; } };
    if (!isTouch) {
      card.addEventListener('mouseenter', () => { if (card.classList.contains('inline')) return; load(); v.currentTime = v.classList.contains('still') ? 4 : 0; v.play().then(() => card.classList.add('playing')).catch(() => {}); });
      card.addEventListener('mouseleave', () => { if (card.classList.contains('inline')) return; v.pause(); card.classList.remove('playing'); });
      v.addEventListener('timeupdate', () => { if (bar && v.duration) bar.style.width = (v.currentTime / v.duration * 100) + '%'; });
    }
    // play right inside the card, with sound + controls
    const x = document.createElement('button'); x.className = 'vx'; x.type = 'button'; x.setAttribute('aria-label', 'Close video'); x.textContent = '×'; card.appendChild(x);
    const stop = () => { v.pause(); v.controls = false; v.muted = true; v.loop = true; card.classList.remove('inline', 'playing'); };
    card._stopInline = stop;
    x.addEventListener('click', e => { e.stopPropagation(); stop(); });
    v.addEventListener('ended', () => { if (card.classList.contains('inline')) stop(); });
    card.addEventListener('click', e => {
      if (card.classList.contains('inline')) return;
      $$('.vcard.inline').forEach(o => o._stopInline && o._stopInline());
      stopReel && stopReel();
      if (v.dataset.ready !== 'full') { v.src = V(card.dataset.play); v.dataset.ready = 'full'; }
      v.muted = false; v.loop = false; v.controls = true; v.currentTime = 0;
      card.classList.add('inline', 'playing');
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    });
  });
  // auto-pause any film that scrolls out of view
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.intersectionRatio < 0.35) { const v = $('video.pv', e.target); if (v && !v.paused) v.pause(); }
    }), { threshold: [0, 0.35] });
    $$('.vcard').forEach(c => io.observe(c));
  }
  /* showreel plays in place on the opener */
  let stopReel = null;
  $$('.playbig').forEach(b => b.addEventListener('click', () => {
    const op = b.closest('.opener'), rv = $('#reelBg');
    if (!rv.src) rv.src = V(rv.dataset.v);
    $$('.vcard.inline').forEach(o => o._stopInline && o._stopInline());
    rv.muted = false; rv.controls = true; rv.currentTime = 0; op.classList.add('reel-on');
    rv.play().catch(() => {});
    stopReel = () => { rv.muted = true; rv.controls = false; op.classList.remove('reel-on'); stopReel = null; };
    if (!op.querySelector('.vx')) { const x = document.createElement('button'); x.className = 'vx'; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Close showreel'); x.addEventListener('click', () => stopReel && stopReel()); op.appendChild(x); }
  }));

  /* ---------- video modal ---------- */
  const vm = $('#vmodal'), vp = $('#vplayer');
  function openVideo(path, title) {
    $('#vtitle').textContent = title || '';
    vp.src = V(path); vm.showModal(); lenis && lenis.stop();
    vp.play().catch(() => {});
  }
  /* ---------- lightbox ---------- */
  const lb = $('#lb'), lbimg = $('#lbimg');
  $$('[data-lb]').forEach(el => el.addEventListener('click', () => {
    lbimg.classList.remove('zoom'); lbimg.src = el.dataset.lb; lbHint();
    lb.showModal(); lb.querySelector('.inner').scrollTop = 0; lenis && lenis.stop();
  }));
  const lbh = $('#lb .lbhint');
  function lbHint() { if (lbh) lbh.textContent = lbimg.classList.contains('zoom') ? 'Click image to fit screen' : 'Click image to zoom in'; }
  lbimg.addEventListener('click', e => {
    e.stopPropagation();
    lbimg.classList.toggle('zoom'); lbHint();
    if (!lbimg.classList.contains('zoom')) lb.querySelector('.inner').scrollTop = 0;
  });
  [vm, lb].forEach(d => {
    d.addEventListener('click', e => { if (e.target === d || e.target.matches('[data-close]') || e.target.classList.contains('inner')) d.close(); });
    d.addEventListener('close', () => { if (d === vm) { vp.pause(); vp.removeAttribute('src'); vp.load(); } lenis && lenis.start(); });
  });

  /* ---------- tall images pan on hover ---------- */
  const setPan = p => { const img = $('img', p); const d = img.offsetHeight - p.offsetHeight; p.style.setProperty('--pan', `-${Math.max(0, d)}px`); p.style.setProperty('--dur', `${Math.min(14, Math.max(2.5, d / 450))}s`); };
  $$('.pan').forEach(p => { const img = $('img', p); img.complete ? setPan(p) : img.addEventListener('load', () => setPan(p)); });
  addEventListener('resize', () => $$('.pan').forEach(setPan));

  /* ---------- category hover image ---------- */
  const ci = $('#catimg'), cii = $('img', ci);
  // preload every preview so hovering never shows the previous category's image
  const catCache = {};
  $$('.cat').forEach(c => { const im = new Image(); im.src = c.dataset.img; catCache[c.dataset.img] = im; });
  let catCur = '';
  if (!isTouch) $$('.cat').forEach(c => {
    c.addEventListener('mouseenter', () => {
      catCur = c.dataset.img;
      const show = () => { if (catCur === c.dataset.img) { cii.src = c.dataset.img; ci.classList.add('on'); } };
      ci.classList.remove('on');
      const im = catCache[c.dataset.img];
      im.complete ? show() : im.addEventListener('load', show, { once: true });
    });
    c.addEventListener('mouseleave', () => ci.classList.remove('on'));
    c.addEventListener('mousemove', e => { ci.style.left = (e.clientX + 30) + 'px'; ci.style.top = (e.clientY - 120) + 'px'; });
  });

  /* ---------- showreel background ---------- */
  const reel = $('#reelBg');
  const startReel = () => { if (!reel.src) reel.src = V(reel.dataset.v); reel.play().catch(() => {}); };
  if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(e => (e.isIntersecting && e.intersectionRatio >= .35) ? (stopReel ? null : startReel()) : (reel.pause(), stopReel && stopReel())), { threshold: [0, .35] }).observe(reel);

  /* ---------- loader ---------- */
  const imgs = $$('img').filter(i => !i.closest('#catimg') && i.loading !== 'lazy').slice(0, 8);
  let done = 0; const total = imgs.length || 1;
  const countEl = $('#count'), barEl = $('#bar');
  let shown = 0, target = 0;
  imgs.forEach(i => { const f = () => { done++; target = done / total * 100; }; i.complete ? f() : (i.addEventListener('load', f), i.addEventListener('error', f)); });
  const t0 = performance.now();
  const tick = () => {
    const minT = Math.min(100, (performance.now() - t0) / 12); // at least ~1.4s
    const goal = Math.min(target, minT);
    if (shown < goal) shown = Math.min(goal, shown + Math.max(.8, (goal - shown) * .12));
    countEl.textContent = Math.round(shown); barEl.style.width = shown + '%';
    if (shown >= 100) return finish();
    requestAnimationFrame(tick);
  };
  setTimeout(() => { target = 100; }, 2800); // never block on slow images
  setTimeout(() => finish(), 4500);           // hard fallback (e.g. background tab)
  requestAnimationFrame(tick);

  let finished = false;
  function finish() {
    if (finished) return; finished = true;
    setTimeout(() => html.classList.add('loaded'), 1600); // never leave the loader up
    const loader = $('#loader');
    if (hasGSAP && !reduced) {
      gsap.to(loader, { yPercent: -100, duration: .9, ease: 'expo.inOut', onComplete: () => { html.classList.add('loaded'); } });
      intro();
    } else html.classList.add('loaded');
  }

  /* ---------- animations ---------- */
  if (!hasGSAP || reduced) return;
  gsap.registerPlugin(ScrollTrigger);
  html.classList.add('anim');

  function intro() {
    const tl = gsap.timeline({ delay: .35 });
    tl.from('.hero h1 .ch b', { yPercent: 110, duration: 1.1, ease: 'expo.out', stagger: .05 })
      .from('#heroO', { scale: 0, rotate: -200, duration: 1.2, ease: 'back.out(1.6)' }, '-=.9')
      .from('.hrev', { y: 30, opacity: 0, duration: .8, ease: 'power3.out', stagger: .08 }, '-=.8')
      .from('.hst', { scale: 0, opacity: 0, duration: .7, ease: 'back.out(2)', stagger: .1 }, '-=.5')
      .from('.hero .doodle', { scale: 0, duration: .6, ease: 'back.out(3)' }, '-=.4');
  }

  // generic reveal
  gsap.set('.rv', { opacity: 0, y: 40 });
  ScrollTrigger.batch('.rv', {
    start: 'top 88%',
    onEnter: b => gsap.to(b, { opacity: 1, y: 0, duration: 1, ease: 'power3.out', stagger: .08, overwrite: true })
  });

  // split headings
  $$('.split').forEach(el => {
    gsap.from($$('.w>span', el), { yPercent: 115, rotate: 4, duration: 1.1, ease: 'expo.out', stagger: .06,
      scrollTrigger: { trigger: el, start: 'top 88%' } });
  });

  // selection boxes (reference "Figma selection" look)
  $$('.selbox').forEach(s => {
    const tl = gsap.timeline({ scrollTrigger: { trigger: s, start: 'top 80%' } });
    tl.from($('.bx', s), { clipPath: 'inset(0 100% 0 0)', duration: .8, ease: 'power3.inOut' })
      .from($$('.hd', s), { scale: 0, duration: .4, ease: 'back.out(3)', stagger: .05 }, '-=.3')
      .from($$('.sz', s), { opacity: 0, x: -10, duration: .4 }, '-=.2');
  });

  // opener background slow zoom
  $$('.opener > .bgimg, .opener > video').forEach(m => {
    gsap.fromTo(m, { scale: 1.15 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: m.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });

  // big name band slides
  gsap.fromTo('#bandText', { scale: .82, letterSpacing: '.06em' }, { scale: 1, letterSpacing: '0em', ease: 'none', scrollTrigger: { trigger: '.band', start: 'top bottom', end: 'center center', scrub: true } });

  // parallax
  $$('[data-speed]').forEach(el => {
    const s = parseFloat(el.dataset.speed);
    gsap.to(el, { yPercent: s * -100, ease: 'none', scrollTrigger: { trigger: el.closest('section') || el, start: 'top bottom', end: 'bottom top', scrub: true } });
  });

  // poses pop in
  $$('.pose').forEach(p => gsap.from(p, { y: 80, rotate: -6, opacity: 0, duration: 1.2, ease: 'back.out(1.4)', scrollTrigger: { trigger: p, start: 'top 92%' } }));

  // counters
  $$('.cnt').forEach(c => {
    const o = { v: 0 }; c.textContent = '0';
    gsap.to(o, { v: +c.dataset.to, duration: 2, ease: 'power2.out', scrollTrigger: { trigger: c, start: 'top 85%' }, onUpdate: () => c.textContent = Math.round(o.v) });
  });

  // big outlined numbers
  $$('.big-no').forEach(n => gsap.from(n, { xPercent: -30, opacity: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: n, start: 'top 85%' } }));

  // leadership process rail
  const steps = $$('#process li');
  ScrollTrigger.create({
    trigger: '#process', start: 'top 75%', end: 'bottom 45%', scrub: true,
    onUpdate: self => {
      gsap.set('#rail', { scaleX: self.progress });
      steps.forEach((li, i) => li.classList.toggle('on', self.progress >= i / (steps.length - 1) - .02));
    }
  });
  gsap.from('.pillar', { y: 60, opacity: 0, rotate: 2, duration: 1, ease: 'power3.out', stagger: .12, scrollTrigger: { trigger: '.pillars', start: 'top 85%' } });

  // storyboards fan out
  gsap.from('.boardstack .card', { rotate: 0, x: 0, y: 60, opacity: 0, duration: 1.2, ease: 'expo.out', stagger: .15, scrollTrigger: { trigger: '.boardstack', start: 'top 80%' } });

  // bento tiles: subtle stagger scale
  $$('.bento, .sb, .pins').forEach(g => gsap.from($$(':scope > *', g), { scale: .94, duration: 1, ease: 'power3.out', stagger: .05, scrollTrigger: { trigger: g, start: 'top 85%' } }));

  // horizontal archive (desktop pin)
  ScrollTrigger.matchMedia({
    '(min-width: 821px)': () => {
      const track = $('#htrack');
      const dist = () => track.scrollWidth - innerWidth;
      gsap.to(track, { x: () => -dist(), ease: 'none',
        scrollTrigger: { trigger: '#archive', start: 'top top', end: () => '+=' + dist(), pin: true, scrub: 1, invalidateOnRefresh: true, anticipatePin: 1 } });
    }
  });

  // contact
  gsap.from('.contact h2 .w>span', { scale: .4, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: '.contact h2', start: 'top 90%' } });

  addEventListener('load', () => { ScrollTrigger.refresh(); $$('.pan').forEach(setPan); });
})();
