'use strict';
(() => {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const buttons = [...document.querySelectorAll('.tab-btn')];
  const items = [...document.querySelectorAll('.project-item')];
  const grids = [...document.querySelectorAll('.project-grid')];
  const groups = [...document.querySelectorAll('.project-group')];
  const motionButton = document.getElementById('motion-toggle');
  const soundButton = document.getElementById('sfx-toggle-btn');
  const counts = items.reduce((result, item) => {
    result.all++;
    result[item.dataset.category]++;
    return result;
  }, { all: 0, game: 0, web: 0, app: 0 });
  let motionPaused = reduced.matches;
  let soundEnabled = false;
  let audioContext;
  const animations = new WeakMap();

  function track(name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
  }

  function pulse(frequency = 500) {
    if (!soundEnabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audioContext ||= new Audio();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * .65, audioContext.currentTime + .09);
      gain.gain.setValueAtTime(.025, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .12);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + .12);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    } catch (_) { /* Optional sound must never interrupt navigation. */ }
  }

  soundButton.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundButton.setAttribute('aria-pressed', String(soundEnabled));
    const sfxLabel = document.getElementById('sfx-label');
    if (sfxLabel) sfxLabel.textContent = soundEnabled ? '켬' : '끔';
    pulse(650);
  });

  function updateMotion() {
    root.classList.toggle('motion-paused', motionPaused);
    root.dataset.motion = motionPaused ? 'paused' : 'running';
    const labelText = motionPaused ? '모션 재생하기' : '모션 멈추기';
    const iconText = motionPaused ? '▷' : 'Ⅱ';
    const motionLabel = motionButton.querySelector?.('.motion-label');
    const motionIcon = motionButton.querySelector?.('.motion-icon');
    if (motionLabel && motionIcon) {
      motionLabel.textContent = labelText;
      motionIcon.textContent = iconText;
    } else {
      motionButton.textContent = labelText;
    }
    if (motionPaused) items.forEach(item => animations.get(item)?.cancel());
    window.dispatchEvent(new Event('lab:motion'));
  }
  motionButton.addEventListener('click', () => { motionPaused = !motionPaused; updateMotion(); });
  reduced.addEventListener('change', () => { motionPaused = reduced.matches; updateMotion(); });
  updateMotion();

  function animateItem(item, delay = 0) {
    if (motionPaused || reduced.matches || !item.animate) return;
    animations.get(item)?.cancel();
    const animation = item.animate([
      { opacity: .35, transform: 'translateY(24px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration: 650, delay, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
    animations.set(item, animation);
  }

  function filterProjects(category, animate = false) {
    if (!Object.hasOwn(counts, category)) return;
    grids.forEach(grid => grid.classList.toggle('is-filtered', category !== 'all'));
    groups.forEach(group => {
      group.hidden = category !== 'all' && group.dataset.group !== category;
    });
    let visible = 0;
    items.forEach(item => {
      animations.get(item)?.cancel();
      const hidden = category !== 'all' && item.dataset.category !== category;
      item.hidden = hidden;
      const slot = item.closest?.('.project-slot');
      if (slot) slot.hidden = hidden;
      if (!hidden) {
        if (animate) animateItem(item, Math.min(visible, 5) * 45);
        visible++;
      }
    });
    buttons.forEach(button => {
      const active = button.dataset.filter === category;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    document.getElementById('result-count').textContent = `총 ${visible}개`;
    document.getElementById('empty-state').hidden = visible !== 0;
  }

  for (const [category, count] of Object.entries(counts)) {
    document.getElementById(`count-${category}`).textContent = String(count).padStart(2, '0');
  }
  buttons.forEach(button => button.addEventListener('click', () => {
    const category = button.dataset.filter;
    filterProjects(category, true);
    pulse();
    track('category_filter', { category });
    history.replaceState(null, '', `#${category}`);
  }));
  function readHash() {
    // Preserve saved links to the former experiment category; ignore section/top anchors.
    const hash = location.hash.slice(1);
    const category = hash === 'lab' ? 'game' : hash;
    if (!category) filterProjects('all');
    else if (Object.hasOwn(counts, category)) filterProjects(category);
  }
  readHash();
  window.addEventListener('hashchange', readHash);

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          animateItem(entry.target);
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: .08 });
    items.forEach(item => observer.observe(item));
  }

  // Use the same official image locally if Google's image CDN is unavailable.
  document.querySelectorAll('.project-thumbnail').forEach(image => {
    image.addEventListener('error', () => {
      if (image.dataset.fallback) {
        const fallback = image.dataset.fallback;
        delete image.dataset.fallback;
        image.src = fallback;
      } else {
        image.closest('.project-art')?.classList.add('thumbnail-failed');
      }
    });
    if (image.complete && image.naturalWidth === 0) image.dispatchEvent(new Event('error'));
  });

  document.querySelectorAll('.project-card').forEach(card => {
    card.addEventListener('click', () => {
      pulse();
      track('game_enter', {
        game_name: card.dataset.name,
        category: card.closest('.project-item').dataset.category,
        target_url: card.getAttribute('href')
      });
    });
    card.addEventListener('pointerenter', () => pulse(800));
  });
  document.querySelectorAll('a[href*="github.com"]').forEach(link => {
    link.addEventListener('click', () => track('profile_click', { target: 'github' }));
  });

  // Only attach JS scroll-progress fallback when CSS Scroll-Driven Animations are unsupported.
  const supportsScrollTimeline =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('animation-timeline', 'scroll()');
  if (!supportsScrollTimeline) {
    let scrollFrame = 0;
    function updateProgress() {
      scrollFrame = 0;
      const distance = root.scrollHeight - innerHeight;
      root.style.setProperty('--progress', distance > 0 ? Math.max(0, Math.min(1, scrollY / distance)) : 0);
    }
    const scheduleProgress = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(updateProgress); };
    window.addEventListener('scroll', scheduleProgress, { passive: true });
    window.addEventListener('resize', scheduleProgress, { passive: true });
    updateProgress();
  }

  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('page-hidden', document.hidden);
    if (document.hidden && audioContext?.state === 'running') audioContext.suspend().catch(() => {});
  });
  document.getElementById('year').textContent = new Date().getFullYear();
})();
