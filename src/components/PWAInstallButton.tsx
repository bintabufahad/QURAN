import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  return (
    <>
      <button
        type="button"
        onClick={async () => {
          if (isInstallable) {
            await install();
          } else {
            setShowGuide(true);
          }
        }}
        title="Install as Standalone App (No Chrome browser bar)"
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#B6CDA2]/60 bg-[#B6CDA2]/15 text-[#B6CDA2] hover:bg-[#B6CDA2] hover:text-black text-[11px] font-bold transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 p-4 shadow-2xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#B6CDA2]/50">
              <div className="flex items-center gap-2 font-bold text-emerald-950 text-sm">
                <Smartphone className="w-4 h-4 text-emerald-800" />
                <span>Install Bayan Al-Mushaf App</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 rounded-lg hover:bg-[#B6CDA2]/30"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-1.5 text-stone-700 leading-relaxed">
                <p>To launch full-screen without Safari/Chrome bars on iPad or iPhone:</p>
                <p>1. Tap the <strong>Share</strong> icon in Safari toolbar.</p>
                <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
              </div>
            ) : (
              <div className="space-y-1.5 text-stone-700 leading-relaxed">
                <p>
                  This app is configured as a <strong>Standalone App (PWA)</strong> — when installed, it opens like a native app with no Chrome address bar.
                </p>
                <p>1. Open the Chrome menu (<strong>⋮</strong>) at the top right.</p>
                <p>
                  2. Tap <strong>Add to Home Screen</strong> → choose <strong>Install</strong> (not just shortcut) or tap the install icon in the address bar.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-xl bg-[#B6CDA2] text-black font-bold hover:bg-[#a3be8c]"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-400 bg-amber-950/95 px-3 py-1.5 text-xs font-semibold text-amber-100 shadow-xl">
      <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
      <span>Offline Mode — Local IndexedDB & cached pages active</span>
    </div>
  );
};
