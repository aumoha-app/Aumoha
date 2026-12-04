'use client';

import { useState, useEffect, ReactNode } from 'react';
import Header from './Header';
import BottomNav from './BottomNav';
import { useAuth } from '../context/AuthContext';
import AuthScreen from './AuthScreen';
import OnboardingScreen from './OnboardingScreen';
import PopupModal, { PopupConfig } from './PopupModal';

interface AppShellProps {
  children: ReactNode;
  backdropImage?: string;
  bgColor?: string;
}

export default function AppShell({ children, backdropImage, bgColor = '#F5F2EC' }: AppShellProps) {
  const { firebaseUser, loading, isNewUser } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState(false);
  const [popupConfig, setPopupConfig] = useState<PopupConfig | null>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined') {
      const checkInstalled = () => {
        const isStandalone =
          window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: minimal-ui)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches ||
          window.matchMedia('(display-mode: window-controls-overlay)').matches ||
          (window.navigator as any).standalone === true ||
          document.referrer.startsWith('android-app://') ||
          localStorage.getItem('aumoha_pwa_installed') === 'true';
        setIsPwaInstalled(isStandalone);
      };

      checkInstalled();

      const standaloneMql = window.matchMedia('(display-mode: standalone)');
      standaloneMql.addEventListener?.('change', checkInstalled);

      const handleBeforeInstallPrompt = (e: Event) => {
        e.preventDefault();
        localStorage.removeItem('aumoha_pwa_installed');
        setIsPwaInstalled(false);
        setDeferredPrompt(e);
      };

      const handleAppInstalled = () => {
        localStorage.setItem('aumoha_pwa_installed', 'true');
        setIsPwaInstalled(true);
        setDeferredPrompt(null);
      };

      window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.addEventListener('appinstalled', handleAppInstalled);

      return () => {
        standaloneMql.removeEventListener?.('change', checkInstalled);
        window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.removeEventListener('appinstalled', handleAppInstalled);
      };
    }
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      console.log(`User response to install: ${outcome}`);
      if (outcome === 'accepted') {
        localStorage.setItem('aumoha_pwa_installed', 'true');
        setIsPwaInstalled(true);
      }
      setDeferredPrompt(null);
    } else {
      setPopupConfig({
        title: 'Install Aumoha App',
        message: 'To install Aumoha on your device:\n\n1. Open browser menu (⋮ or Share ⎋)\n2. Tap "Add to Home Screen" or "Install App"',
        type: 'info',
        confirmText: 'Got It'
      });
    }
  };

  if (!mounted || loading) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex flex-col items-center justify-center font-sans select-none">
        <div className="relative w-28 h-28 flex items-center justify-center">
          <img
            src="/running_sketch_dog.png"
            alt="Loading..."
            className="w-20 h-20 object-contain animate-small-hop"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col font-sans text-charcoal relative overflow-x-hidden" style={{ backgroundColor: bgColor }}>
      {popupConfig && <PopupModal config={popupConfig} onClose={() => setPopupConfig(null)} />}

      {/* Full-Screen Backdrop Layer - Extended height so it covers full hero section */}
      {backdropImage && (
        <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden">
          <div className="relative w-full h-[720px] sm:h-[840px] md:h-[950px] overflow-hidden">
            <img
              src={backdropImage}
              alt="Soft sunlight backdrop"
              className="w-full h-full object-cover object-[75%_top] sm:object-top opacity-90 mix-blend-multiply"
            />
            {/* Soft Dissolve Gradient Overlay from below */}
            <div className="absolute inset-x-0 bottom-0 h-36 sm:h-52" style={{ background: `linear-gradient(to top, ${bgColor} 0%, ${bgColor}e6 40%, ${bgColor}80 75%, transparent 100%)` }} />
          </div>
        </div>
      )}

      {/* GLOBAL TOP BRAND HEADER */}
      <Header onInstallClick={handleInstallClick} showInstall={!isPwaInstalled} />

      {/* MAIN CONTENT AREA */}
      <div className="flex-grow w-full max-w-3xl md:max-w-5xl lg:max-w-6xl mx-auto px-4 sm:px-6 pt-1 sm:pt-2 pb-24 sm:pb-32 relative z-10">
        {!firebaseUser ? (
          <AuthScreen />
        ) : isNewUser ? (
          <OnboardingScreen />
        ) : (
          children
        )}
      </div>

      {/* BOTTOM TAB NAVIGATION BAR */}
      {firebaseUser && !isNewUser && (
        <BottomNav />
      )}
    </div>
  );
}
