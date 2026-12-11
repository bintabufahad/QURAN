import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Download,
  Upload,
  ShieldCheck,
  X,
  Loader2,
  LogOut,
  CheckCircle2,
  HardDrive,
} from 'lucide-react';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  exportFullWorkspaceBackup,
  getStorageQuotaSummary,
  importFullWorkspaceBackup,
  requestBrowserPersistentStorage,
} from '../utils/cloudSyncStore';

interface StorageBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  firebaseUser: User | null;
  syncingCloud: boolean;
  onTriggerCloudSync: () => Promise<void>;
  onBackupImported: () => void;
  counts: {
    quartersStarted: number;
    voiceClips: number;
    presets: number;
    playlists: number;
  };
}

export const StorageBackupModal: React.FC<StorageBackupModalProps> = ({
  isOpen,
  onClose,
  firebaseUser,
  syncingCloud,
  onTriggerCloudSync,
  onBackupImported,
  counts,
}) => {
  const [quotaInfo, setQuotaInfo] = useState<{
    usedMb: number;
    quotaMb: number;
    persisted: boolean;
  }>({ usedMb: 0, quotaMb: 0, persisted: false });
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    requestBrowserPersistentStorage().then(() => {
      getStorageQuotaSummary().then(setQuotaInfo);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Sign-in failed. Allow popups and try again.');
    }
  };

  const handleExportBackup = async () => {
    setBusyMsg('Packaging voice clips, revision grid & presets…');
    setErrorMsg(null);
    try {
      const jsonStr = await exportFullWorkspaceBackup();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `bayan-mushaf-backup-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBusyMsg('Full backup downloaded safely!');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to export backup');
      setBusyMsg(null);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyMsg('Restoring backup into app…');
    setErrorMsg(null);
    try {
      const text = await file.text();
      const res = await importFullWorkspaceBackup(text);
      onBackupImported();
      setBusyMsg(
        `Restored ${res.importedQuarters} 1/4 Hizbs, ${res.importedVoices} voice clip(s), and ${res.importedPresets} division preset(s)!`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not parse backup file.');
      setBusyMsg(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-4 py-3 bg-[#EEF4DF] border-b border-[#B6CDA2]/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-emerald-950 text-sm">
            <Cloud className="w-4 h-4 text-emerald-800" />
            <span>الحفظ السحابي والنسخ الاحتياطي · Cloud Sync & Storage</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg bg-white border border-[#B6CDA2] hover:bg-red-50 hover:text-red-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto custom-scrollbar space-y-4 text-xs">
          {/* Cloud Sync Section */}
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-stone-900 flex items-center gap-1.5">
                {firebaseUser ? (
                  <Cloud className="w-4 h-4 text-emerald-700" />
                ) : (
                  <CloudOff className="w-4 h-4 text-stone-500" />
                )}
                <span>Firebase Cloud Sync (Survives GitHub & Redeploys)</span>
              </div>
            </div>

            {firebaseUser ? (
              <div className="space-y-2">
                <div className="px-2.5 py-2 rounded-lg bg-[#EEF4DF] border border-[#B6CDA2] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-emerald-950 truncate">
                      {firebaseUser.displayName || 'Signed In'}
                    </div>
                    <div className="text-[11px] text-stone-600 truncate">{firebaseUser.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => signOut(auth)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#B6CDA2] text-[11px] font-bold hover:bg-red-50 hover:text-red-700"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign out</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-stone-600">
                    Syncs your 1/4 Hizb 50× grid, voice clips (&le; 500KB), division presets & playlists automatically.
                  </span>
                  <button
                    type="button"
                    onClick={onTriggerCloudSync}
                    disabled={syncingCloud}
                    className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-bold hover:bg-emerald-900 disabled:opacity-50 shrink-0 inline-flex items-center gap-1.5"
                  >
                    {syncingCloud && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{syncingCloud ? 'Syncing…' : 'Sync Now'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] text-stone-600 leading-relaxed">
                  Sign in with Google so your 1/4 Hizb progress, voice clips, presets & playlists persist in Firestore across GitHub updates, Render redeploys, and other devices.
                </p>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="w-full py-2 rounded-xl bg-emerald-800 text-white font-bold hover:bg-emerald-900 transition-colors"
                >
                  Sign In with Google for Cloud Sync
                </button>
              </div>
            )}
          </div>

          {/* Local IndexedDB Persistent Storage Summary */}
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-stone-900 flex items-center gap-1.5">
                <HardDrive className="w-4 h-4 text-emerald-800" />
                <span>Local Device Storage (IndexedDB)</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                {quotaInfo.persisted ? 'Persistent Protected' : 'Browser Storage Active'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center">
              <div className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/50">
                <div className="font-mono-tabular font-bold text-sm">{counts.quartersStarted}</div>
                <div className="text-[10px] text-stone-600">1/4 Hizbs</div>
              </div>
              <div className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/50">
                <div className="font-mono-tabular font-bold text-sm">{counts.voiceClips}</div>
                <div className="text-[10px] text-stone-600">Voice Clips</div>
              </div>
              <div className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/50">
                <div className="font-mono-tabular font-bold text-sm">{counts.presets}</div>
                <div className="text-[10px] text-stone-600">Divisions</div>
              </div>
              <div className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/50">
                <div className="font-mono-tabular font-bold text-sm">{quotaInfo.usedMb} MB</div>
                <div className="text-[10px] text-stone-600">Local Used</div>
              </div>
            </div>

            <p className="text-[10.5px] text-stone-500 leading-relaxed">
              Your uploaded custom Mushaf PDF / page images stay stored directly inside this browser&apos;s IndexedDB so large PDFs load instantly offline (not wiped by Render deploys).
            </p>
          </div>

          {/* Portable File Export & Restore */}
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2.5">
            <div className="font-bold text-stone-900">Portable File Backup & Restore</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#B6CDA2] text-black font-bold hover:bg-[#a3be8c]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Backup (.json)</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/25"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore Backup</span>
              </button>
            </div>

            {busyMsg && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{busyMsg}</span>
              </div>
            )}
            {errorMsg && (
              <div className="px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-800">
                {errorMsg}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
