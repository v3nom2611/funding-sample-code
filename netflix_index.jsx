import React from 'react';
import { createRoot } from 'react-dom/client';
import NetflixApp from './NetflixApp';

(() => {
  'use strict';
  const LOG = '[Funlingo-Netflix]';
  const wrapperToRootMap = new WeakMap();

  /*************** CONFIG *****************/
  const CC_SELECTORS = [
    'button[aria-label*="Subtitles"]',
    'button[aria-label*="Audio & Subtitles"]',
    'button[aria-label*="Closed captions"]',
    'button[aria-label*="CC"]',
    'button[title*="Subtitles"]',
    '[data-uia*="player-srt-button"]',
    'button[data-uia*="player-supplemental-button"]'
  ];

  const CONTROL_BAR_SELECTORS = [
    '.nf-player-controls',
    '[data-uia="player-controls-container"]',
    '[data-uia="control-row"]',
    '[data-uia="control-scrubber-container"]',
    '.PlayerControlsNeo__control-row',
    '.player-controls'
  ];

  const STYLE_ID = 'nf-replace-cc-styles';
  const PAGE_CSS = `
    ::cue { display: none !important; color: transparent !important; text-shadow: none !important; background: transparent !important; }
    ::cue-region { display: none !important; }
    .player-timedtext, [data-uia="player-subtitles"], .subtitles, .subtitle, .timedtext {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    .nf-ext-wrapper { display: inline-flex !important; align-items: center; gap: 6px; margin-left: 4px; }
    .nf-ext-btn {
      font-family: "Helvetica Neue", Arial, sans-serif;
      font-size: 13px; font-weight: 600;
      color: #fff !important;
      background: linear-gradient(180deg, rgba(20,20,20,0.85), rgba(10,10,10,0.65));
      border: 1px solid rgba(255,255,255,0.9);
      border-radius: 4px; padding: 6px 10px; cursor: pointer; pointer-events: auto; user-select: none;
      white-space: nowrap; height: 34px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
    }
    .nf-ext-btn:active { transform: translateY(1px); }
    .nf-ext-hidden { display: none !important; }
  `;

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    try {
      const s = document.createElement('style');
      s.id = STYLE_ID;
      s.textContent = PAGE_CSS;
      (document.head || document.documentElement).appendChild(s);
    } catch (e) {
      console.warn(LOG, 'failed to inject css', e);
    }
  }

  /*************** UTILITIES *****************/
  function findPrimaryVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    for (const v of videos) {
      try {
        const r = v.getBoundingClientRect();
        if (r.width > 100 && r.height > 60 && (v.readyState > 0)) return v;
      } catch (e) {}
    }
    return videos[0] || null;
  }

  function rectIntersectionArea(a, b) {
    if (!a || !b) return 0;
    const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return xOverlap * yOverlap;
  }

  function elementLooksLikePlayerControl(el, videoRect) {
    if (!el || !videoRect) return false;
    try {
      const r = el.getBoundingClientRect();
      if (r.width <= 4 || r.height <= 4) return false;
      const area = rectIntersectionArea(r, videoRect);
      if (area > 50) return true;
      const horizontallyInside = (r.left < videoRect.right && r.right > videoRect.left);
      const bottomProximity = (Math.abs(r.bottom - videoRect.bottom) <= Math.max(48, videoRect.height * 0.12));
      if (horizontallyInside && bottomProximity) return true;
    } catch (e) {}
    return false;
  }

  function findControlBarForVideo(videoRect) {
    let best = { el: null, score: 0 };
    for (const sel of CONTROL_BAR_SELECTORS) {
      try {
        const elements = document.querySelectorAll(sel);
        for (const el of elements) {
          const r = el.getBoundingClientRect();
          const score = rectIntersectionArea(r, videoRect);
          if (score > best.score) best = { el, score };
        }
      } catch (e) {}
    }
    if (best.el) {
      if (best.score > 10) return best.el;
    }

    const candidates = Array.from(document.querySelectorAll('div, section, nav, header'));
    for (const c of candidates) {
      try {
        const btns = c.querySelectorAll && c.querySelectorAll('button');
        if (!btns || btns.length < 2) continue;
        if (elementLooksLikePlayerControl(c, videoRect)) return c;
      } catch (e) {}
    }
    return null;
  }

  function findCaptionButtonsForVideo(videoRect) {
    const results = new Set();
    for (const sel of CC_SELECTORS) {
      try {
        document.querySelectorAll(sel).forEach(n => {
          if (elementLooksLikePlayerControl(n, videoRect)) results.add(n);
        });
      } catch (e) {}
    }
    return Array.from(results);
  }

  /*************** WRAPPER CREATION & SYNCH *****************/
  function createWrapper() {
    const wrapper = document.createElement('div');
    wrapper.className = 'nf-ext-wrapper';
    wrapper.setAttribute('data-nf-ext-wrapper', '1');

    const root = createRoot(wrapper);
    root.render(<NetflixApp />);
    wrapperToRootMap.set(wrapper, root);

    return wrapper;
  }

  function syncWrapperWithControlBar(referenceElement, wrapper) {
    try {
      const controlBar = findNearestControlBar(referenceElement) || referenceElement.parentElement;
      if (!controlBar) return;
      const apply = () => {
        try {
          const cs = window.getComputedStyle(controlBar);
          const hidden = cs.display === 'none' || cs.visibility === 'hidden' || Number(parseFloat(cs.opacity || '1')) < 0.08;
          if (hidden) wrapper.classList.add('nf-ext-hidden'); else wrapper.classList.remove('nf-ext-hidden');
        } catch (e) {}
      };
      apply();
      if (!controlBar._nfExtObserverAttached) {
        const mo = new MutationObserver(() => apply());
        mo.observe(controlBar, { attributes: true, attributeFilter: ['style', 'class'] });
        controlBar._nfExtObserverAttached = true;
        controlBar._nfExtObserver = mo;
      }
      const key = '_nfExtVisibilityInterval';
      if (!controlBar[key]) controlBar[key] = setInterval(apply, 400);
    } catch (e) {
      console.warn(LOG, 'syncWrapperWithControlBar error', e);
    }
  }

  function findNearestControlBar(el) {
    if (!el) return null;
    let cur = el;
    while (cur && cur !== document.documentElement) {
      for (const sel of CONTROL_BAR_SELECTORS) {
        try { if (cur.matches && cur.matches(sel)) return cur; } catch (e) {}
      }
      const cl = (cur.className || '').toString().toLowerCase();
      if (cl.includes('control') || cl.includes('controls') || cl.includes('player')) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function replaceOriginalButton(originalBtn, videoRect) {
    try {
      if (!originalBtn || originalBtn.dataset.nfExtHidden === '1') return null;
      const parent = originalBtn.parentElement;
      if (!parent) return null;

      if (!elementLooksLikePlayerControl(parent, videoRect) && !elementLooksLikePlayerControl(originalBtn, videoRect)) {
        return null;
      }

      const existingWrapper = parent.querySelector('[data-nf-ext-wrapper="1"]');
      if (existingWrapper) {
        originalBtn.style.setProperty('display', 'none', 'important');
        originalBtn.dataset.nfExtHidden = '1';
        return existingWrapper;
      }

      const wrapper = createWrapper();
      parent.insertBefore(wrapper, originalBtn);

      originalBtn.style.setProperty('display', 'none', 'important');
      originalBtn.dataset.nfExtHidden = '1';

      syncWrapperWithControlBar(parent, wrapper);
      console.info(LOG, 'replaced original caption button with custom wrapper');
      return wrapper;
    } catch (e) {
      console.warn(LOG, 'replaceOriginalButton error', e);
      return null;
    }
  }

  function removeAllWrappers() {
    const wrappers = Array.from(document.querySelectorAll('[data-nf-ext-wrapper="1"]'));
    wrappers.forEach(w => {
      try { 
        const root = wrapperToRootMap.get(w);
        if (root) {
            root.unmount();
            wrapperToRootMap.delete(w);
        }
        w.remove(); 
      } catch (e) {}
    });
  }

  /*************** MAIN SCAN/REPLACE LOGIC *****************/
  function scanAndReplace() {
    try {
      injectCss();
      const video = findPrimaryVideo();
      if (!video) {
        removeAllWrappers();
        return;
      }
      const vRect = video.getBoundingClientRect();
      const captionButtons = findCaptionButtonsForVideo(vRect);
      let replacedAny = false;
      for (const btn of captionButtons) {
        if (!btn || btn.dataset.nfExtHidden === '1') continue;
        const r = replaceOriginalButton(btn, vRect);
        if (r) replacedAny = true;
      }

      if (!replacedAny) {
        const ctrlBar = findControlBarForVideo(vRect);
        if (ctrlBar && !ctrlBar.querySelector('[data-nf-ext-wrapper="1"]')) {
          if (elementLooksLikePlayerControl(ctrlBar, vRect)) {
            const wrapper = createWrapper();
            ctrlBar.appendChild(wrapper);
            syncWrapperWithControlBar(ctrlBar, wrapper);
            console.info(LOG, 'fallback inserted wrapper into control bar');
            replacedAny = true;
          }
        }
      }
    } catch (e) {
      console.warn(LOG, 'scanAndReplace error', e);
    }
  }

  /*************** VIDEO CHANGE HANDLING *****************/
  let lastPrimaryVideo = null;

  function handleVideoChangeIfNeeded() {
    const current = findPrimaryVideo();
    if (current !== lastPrimaryVideo) {
      if (lastPrimaryVideo) {
        removeAllWrappers();
        console.info(LOG, 'removed custom buttons due to video change/exit');
      }
      lastPrimaryVideo = current;
      if (lastPrimaryVideo) {
        attachVideoHandlersTo(lastPrimaryVideo);
        setTimeout(() => scanAndReplace(), 200);
      }
    }
  }

  function attachVideoHandlersTo(v) {
    if (!v || v._nfExtAttached) return;
    v._nfExtAttached = true;
    const onEndedOrEmptied = () => {
      removeAllWrappers();
      console.info(LOG, 'video ended/emptied -> removed custom buttons');
    };
    v.addEventListener('ended', onEndedOrEmptied, { passive: true });
    v.addEventListener('emptied', onEndedOrEmptied, { passive: true });
    v.addEventListener('abort', onEndedOrEmptied, { passive: true });
    v.addEventListener('loadeddata', () => { scanAndReplace(); }, { passive: true });
    v.addEventListener('playing', () => { scanAndReplace(); }, { passive: true });
  }

  /************** OBSERVERS + SCHEDULE *****************/
  function throttle(fn, wait) {
    let busy = false;
    return function () {
      if (busy) return;
      busy = true;
      try { fn.apply(this, arguments); } catch (e) { console.warn(LOG, 'throttle call error', e); }
      setTimeout(() => busy = false, wait);
    };
  }

  const throttledScan = throttle(() => {
    handleVideoChangeIfNeeded();
    scanAndReplace();
  }, 300);

  const bodyObserver = new MutationObserver(() => {
    throttledScan();
  });
  bodyObserver.observe(document.body, { childList: true, subtree: true });

  const periodic = setInterval(() => {
    throttledScan();
    const v = findPrimaryVideo();
    if (v) attachVideoHandlersTo(v);
  }, 1100);

  window.addEventListener('resize', throttledScan);
  window.addEventListener('scroll', throttledScan);
  document.addEventListener('visibilitychange', throttledScan);

  // initial
  injectCss();
  handleVideoChangeIfNeeded();
  scanAndReplace();
  console.info(LOG, 'initialized');
})();
