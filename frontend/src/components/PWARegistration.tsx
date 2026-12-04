'use client';

import { useEffect } from 'react';

export default function PWARegistration() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      const registerSW = () => {
        navigator.serviceWorker
          .register('/sw.js')
          .then((registration) => {
            console.log('✨ [PWA] Service Worker registered with scope:', registration.scope);
          })
          .catch((error) => {
            console.error('❌ [PWA] Service Worker registration failed:', error);
          });
      };

      if (document.readyState === 'complete') {
        registerSW();
      } else {
        window.addEventListener('load', registerSW, { once: true });
      }
    }

    // Track visualViewport height & virtual keyboard inset so mobile modals never overflow when the keyboard opens
    const updateViewportVars = () => {
      const root = document.documentElement;
      const vv = window.visualViewport;
      if (vv) {
        root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
        const kbInset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
        root.style.setProperty('--kb-inset', `${kbInset}px`);
      } else {
        root.style.setProperty('--vvh', `${window.innerHeight}px`);
        root.style.setProperty('--kb-inset', '0px');
      }
    };

    updateViewportVars();
    window.visualViewport?.addEventListener('resize', updateViewportVars);
    window.visualViewport?.addEventListener('scroll', updateViewportVars);
    window.addEventListener('resize', updateViewportVars);

    return () => {
      window.visualViewport?.removeEventListener('resize', updateViewportVars);
      window.visualViewport?.removeEventListener('scroll', updateViewportVars);
      window.removeEventListener('resize', updateViewportVars);
    };
  }, []);

  return null;
}
