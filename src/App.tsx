/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Cloud, CloudOff } from 'lucide-react';
import {
  Chapter,
  CustomAudioSource,
  CustomRecitationConfig,
  CustomVoiceMapping,
  DividedAyahPreset,
  ReciterProfile,
  SavedLearningWord,
} from './types/quran';
import { MushafDashboard, DashboardLayoutMode } from './components/MushafDashboard';
import { RecitationBuilder } from './components/RecitationBuilder';
import { RecitationPlayerBar } from './components/RecitationPlayerBar';
import { ResearchMatrixView } from './components/ResearchMatrixView';
import { AudioDivisionView } from './components/AudioDivisionView';
import { HizbRevisionView } from './components/HizbRevisionView';
import { TarteelModeView } from './components/TarteelModeView';
import { LearningFolderView } from './components/LearningFolderView';
import { VocabularyView } from './components/VocabularyView';
import { StorageBackupModal } from './components/StorageBackupModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PistachioParticles } from './components/PistachioParticles';
import { auth, testConnection } from './firebase';
import { loadCustomAudioMeta } from './utils/customAudioStore';
import { loadDividedAyahPresets, loadVoiceMappings } from './utils/audioDivisionStore';
import {
  deleteLearningWordFromCloud,
  deletePlaylistFromCloud,
  ensureUserProfileDoc,
  loadAllRevisionQuartersFromCloud,
  loadLearningWordsFromCloud,
  loadLocalLearningWords,
  loadLocalPlaylists,
  loadLocalRevisionMasks,
  loadLocalTarteelEmbedUrl,
  loadPlaylistsFromCloud,
  loadTarteelEmbedUrlFromCloud,
  QuarterMaskMap,
  requestBrowserPersistentStorage,
  saveLocalLearningWords,
  saveLocalPlaylists,
  saveLocalTarteelEmbedUrl,
  syncLearningWordToCloud,
  syncPlaylistToCloud,
  syncRevisionQuarterToCloud,
  syncTarteelEmbedUrlToCloud,
  syncVoiceRecordingsFromCloud,
} from './utils/cloudSyncStore';

type ActiveView =
  | 'dashboard'
  | 'revision'
  | 'vocabulary'
  | 'learning-folder'
  | 'recitation-builder'
  | 'audio-division'
  | 'sources';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [reciters, setReciters] = useState<ReciterProfile[]>([]);
  const [savedPlaylists, setSavedPlaylists] = useState<CustomRecitationConfig[]>(() =>
    loadLocalPlaylists()
  );
  const [customAudioSources, setCustomAudioSources] = useState<CustomAudioSource[]>(() =>
    loadCustomAudioMeta()
  );
  const [voiceMappings, setVoiceMappings] = useState<CustomVoiceMapping[]>(() =>
    loadVoiceMappings()
  );
  const [dividedPresets, setDividedPresets] = useState<DividedAyahPreset[]>(() =>
    loadDividedAyahPresets()
  );
  const [preferredDividedPreset, setPreferredDividedPreset] = useState<{
    presetId: string;
    nonce: number;
    autoPlay?: boolean;
  } | null>(null);
  const [revisionMasks, setRevisionMasks] = useState<QuarterMaskMap>(() =>
    loadLocalRevisionMasks()
  );
  const [tarteelEmbedUrl, setTarteelEmbedUrl] = useState<string>(() =>
    loadLocalTarteelEmbedUrl()
  );
  const [learningWords, setLearningWords] = useState<SavedLearningWord[]>(() =>
    loadLocalLearningWords()
  );
  const [divisionSeedAyahKey, setDivisionSeedAyahKey] = useState<string>('');
  const [divisionSeedCustomAudioId, setDivisionSeedCustomAudioId] = useState<string>('');
  const [activeRecitationConfig, setActiveRecitationConfig] =
    useState<CustomRecitationConfig | null>(null);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState<number>(0);
  const [activePlayingAyahKey, setActivePlayingAyahKey] = useState<string | null>(null);
  const [externalJump, setExternalJump] = useState<{
    page: number;
    ayahKey?: string;
    wordIndex?: number;
    nonce: number;
  } | null>(null);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [showStorageModal, setShowStorageModal] = useState(false);

  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    requestBrowserPersistentStorage().catch(() => {});
    testConnection().catch(() => {});
  }, []);

  const handleChangeTarteelEmbedUrl = useCallback(
    (url: string) => {
      const normalized = url.trim();
      setTarteelEmbedUrl(normalized);
      saveLocalTarteelEmbedUrl(normalized);
      if (firebaseUser) {
        syncTarteelEmbedUrlToCloud(firebaseUser, normalized).catch(() => {});
      }
    },
    [firebaseUser]
  );

  const handleSaveLearningWord = useCallback(
    (word: SavedLearningWord) => {
      setLearningWords((prev) => {
        const next = [word, ...prev.filter((w) => w.id !== word.id)];
        saveLocalLearningWords(next);
        return next;
      });
      if (firebaseUser) {
        syncLearningWordToCloud(firebaseUser, word).catch(() => {});
      }
    },
    [firebaseUser]
  );

  const handleRemoveLearningWord = useCallback(
    (wordId: string) => {
      setLearningWords((prev) => {
        const next = prev.filter((w) => w.id !== wordId);
        saveLocalLearningWords(next);
        return next;
      });
      if (firebaseUser) {
        deleteLearningWordFromCloud(firebaseUser, wordId).catch(() => {});
      }
    },
    [firebaseUser]
  );

  const runCloudSync = useCallback(async (user: User) => {
    setSyncingCloud(true);
    try {
      await ensureUserProfileDoc(user);
      const localMasks = loadLocalRevisionMasks();
      // Push any local-only quarters before pulling union
      for (const [k, mask] of Object.entries(localMasks)) {
        const qNum = Number(k);
        if (qNum >= 1 && qNum <= 240 && typeof mask === 'string') {
          await syncRevisionQuarterToCloud(user, qNum, mask).catch(() => {});
        }
      }
      const localWords = loadLocalLearningWords();
      for (const lw of localWords) {
        await syncLearningWordToCloud(user, lw).catch(() => {});
      }
      const [mergedMasks, mergedVoices, mergedPlaylists, mergedLearningWords, cloudTarteelUrl] =
        await Promise.all([
          loadAllRevisionQuartersFromCloud(user).catch(() => loadLocalRevisionMasks()),
          syncVoiceRecordingsFromCloud(user).catch(() => loadVoiceMappings()),
          loadPlaylistsFromCloud(user).catch(() => loadLocalPlaylists()),
          loadLearningWordsFromCloud(user).catch(() => loadLocalLearningWords()),
          loadTarteelEmbedUrlFromCloud(user).catch(() => ''),
        ]);
      setRevisionMasks(mergedMasks);
      setVoiceMappings(mergedVoices);
      setSavedPlaylists(mergedPlaylists);
      setLearningWords(mergedLearningWords);
      if (cloudTarteelUrl) {
        setTarteelEmbedUrl(cloudTarteelUrl);
        saveLocalTarteelEmbedUrl(cloudTarteelUrl);
      }
    } finally {
      setSyncingCloud(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        runCloudSync(user).catch(() => {});
      }
    });
    return () => unsub();
  }, [runCloudSync]);

  useEffect(() => {
    const syncViewportIfNotEditing = () => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    const onFocusOut = () => {
      window.setTimeout(syncViewportIfNotEditing, 180);
    };
    window.addEventListener('resize', syncViewportIfNotEditing);
    window.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('resize', syncViewportIfNotEditing);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  const effectiveLayout: DashboardLayoutMode = useMemo(() => {
    // Quarter-screen / split-mode compact strip (e.g. 1/4th bottom split while Focus Timer uses top 3/4)
    if (viewport.height <= 460 || (viewport.width <= 380 && viewport.height <= 540)) {
      return 'quarter';
    }
    if (viewport.width < 768) {
      return 'mobile';
    }
    if (viewport.height > viewport.width) {
      return 'portrait';
    }
    return 'landscape';
  }, [viewport]);

  useEffect(() => {
    fetch('/api/chapters?v=v2-15line', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setChapters(d.chapters || []))
      .catch(() => {});

    fetch('/api/reciters')
      .then((r) => r.json())
      .then((d) => setReciters(d.reciters || []))
      .catch(() => {});

    fetch('/api/recitations/playlists')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.playlists)) {
          const local = loadLocalPlaylists();
          const byId = new Map<string, CustomRecitationConfig>(
            local.map((p) => [p.id, p])
          );
          for (const p of d.playlists as CustomRecitationConfig[]) {
            if (p?.id) byId.set(p.id, p);
          }
          const merged = Array.from(byId.values());
          saveLocalPlaylists(merged);
          setSavedPlaylists(merged);
        }
      })
      .catch(() => {});
  }, []);

  const handleSavePlaylist = async (config: CustomRecitationConfig) => {
    const id = config.id || `rec-${Date.now()}`;
    const savedItem: CustomRecitationConfig = {
      ...config,
      id,
      updatedAt: new Date().toISOString(),
    };
    const nextLocal = [savedItem, ...savedPlaylists.filter((p) => p.id !== id)];
    saveLocalPlaylists(nextLocal);
    setSavedPlaylists(nextLocal);

    if (firebaseUser) {
      syncPlaylistToCloud(firebaseUser, savedItem).catch(() => {});
    }

    try {
      const res = await fetch('/api/recitations/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(savedItem),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.playlists)) {
          const byId = new Map<string, CustomRecitationConfig>(
            nextLocal.map((p) => [p.id, p])
          );
          for (const p of data.playlists as CustomRecitationConfig[]) {
            if (p?.id && !byId.has(p.id)) byId.set(p.id, p);
          }
          const merged = Array.from(byId.values());
          saveLocalPlaylists(merged);
          setSavedPlaylists(merged);
        }
      }
    } catch {
      // localStorage + Firestore keep playlists preserved offline or across redeploys
    }
  };

  const handleDeletePlaylist = async (id: string) => {
    const nextLocal = savedPlaylists.filter((p) => p.id !== id);
    saveLocalPlaylists(nextLocal);
    setSavedPlaylists(nextLocal);

    if (firebaseUser) {
      deletePlaylistFromCloud(firebaseUser, id).catch(() => {});
    }

    try {
      await fetch(`/api/recitations/playlists/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore network error
    }
  };

  const handleStartCustomPlayback = (config: CustomRecitationConfig, startSegmentIdx = 0) => {
    const startSeg = config.segments[startSegmentIdx] || config.segments[0];
    const customSrc = startSeg?.customAudioId
      ? customAudioSources.find((s) => s.id === startSeg.customAudioId)
      : undefined;
    const targetSurah = startSeg?.surah || customSrc?.surah || config.surah || 1;
    const targetAyah = startSeg?.startAyah || customSrc?.startAyah || 1;
    const targetAyahKey = `${targetSurah}:${targetAyah}`;
    const initialTargetPage =
      customSrc?.pageStart || chapters.find((c) => c.id === targetSurah)?.pages?.[0] || 1;

    setExternalJump({
      page: initialTargetPage,
      ayahKey: targetAyahKey,
      nonce: Date.now(),
    });
    setActiveRecitationConfig(config);
    setActiveSegmentIdx(startSegmentIdx);
    setActiveView('dashboard');

    if (!customSrc?.pageStart && targetAyah > 1) {
      fetch(`/api/surah/${targetSurah}/verses`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const match = (data?.verses || []).find(
            (v: { verse_key?: string; page_number?: number; words?: Array<{ v2_page?: number }> }) =>
              v.verse_key === targetAyahKey
          );
          const exactPage =
            match?.words?.find((w: { v2_page?: number }) => w.v2_page)?.v2_page ||
            match?.page_number;
          if (exactPage && exactPage !== initialTargetPage) {
            setExternalJump({
              page: exactPage,
              ayahKey: targetAyahKey,
              nonce: Date.now(),
            });
          }
        })
        .catch(() => {});
    }
  };

  const handleUsePresetInMushaf = useCallback(
    (preset: DividedAyahPreset, autoPlay = true) => {
      const firstPart = preset.parts[0];
      const targetSurah = firstPart?.surahNumber || preset.surah || 1;
      const targetAyah =
        firstPart?.ayahNumber || preset.startAyah || preset.ayah || 1;
      const targetAyahKey = `${targetSurah}:${targetAyah}`;
      const fallbackPage =
        preset.pageStart ||
        chapters.find((c) => c.id === targetSurah)?.pages?.[0] ||
        1;

      setDividedPresets((prev) => [preset, ...prev.filter((p) => p.id !== preset.id)]);
      setActiveRecitationConfig(null);
      setActivePlayingAyahKey(null);
      setPreferredDividedPreset({ presetId: preset.id, nonce: Date.now(), autoPlay });
      setExternalJump({
        page: fallbackPage,
        ayahKey: targetAyahKey,
        nonce: Date.now(),
      });
      setActiveView('dashboard');

      if (!preset.pageStart && targetAyah > 1) {
        fetch(`/api/surah/${targetSurah}/verses`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            const match = (data?.verses || []).find(
              (v: {
                verse_key?: string;
                page_number?: number;
                words?: Array<{ v2_page?: number }>;
              }) => v.verse_key === targetAyahKey
            );
            const exactPage =
              match?.words?.find((w: { v2_page?: number }) => w.v2_page)?.v2_page ||
              match?.page_number;
            if (exactPage && exactPage !== fallbackPage) {
              setExternalJump({
                page: exactPage,
                ayahKey: targetAyahKey,
                nonce: Date.now(),
              });
            }
          })
          .catch(() => {});
      }
    },
    [chapters]
  );

  const handleBackupImported = useCallback(() => {
    setRevisionMasks(loadLocalRevisionMasks());
    setVoiceMappings(loadVoiceMappings());
    setDividedPresets(loadDividedAyahPresets());
    setSavedPlaylists(loadLocalPlaylists());
    setLearningWords(loadLocalLearningWords());
    if (firebaseUser) {
      runCloudSync(firebaseUser).catch(() => {});
    }
  }, [firebaseUser, runCloudSync]);

  const hideTopHeader = activeView === 'dashboard' && effectiveLayout === 'quarter';
  const quartersStartedCount = useMemo(
    () => Object.values(revisionMasks).filter((m) => typeof m === 'string' && m.includes('1')).length,
    [revisionMasks]
  );

  return (
    <div className="min-h-screen flex flex-col bg-black text-stone-900 relative overflow-x-hidden">
      {/* Pistachio Green (#B6CDA2) Reference Background with Water Reflections & Glitter */}
      <PistachioParticles />

      {/* Slim Top Navigation Bar (hidden automatically in 1/4th Split Mode to maximize space) */}
      {!hideTopHeader && (
        <header className="sticky top-0 z-40 border-b border-[#B6CDA2]/25 bg-black/85 backdrop-blur-md">
          <div className="max-w-[1720px] mx-auto px-2.5 sm:px-6 h-12 flex items-center justify-between gap-2 overflow-x-auto custom-scrollbar">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="font-ar text-sm sm:text-base font-bold text-[#B6CDA2] whitespace-nowrap shrink-0 min-h-[36px] flex items-center"
            >
              <span>بيان المصحف</span>
              <span className="hidden sm:inline">&nbsp;· Bayan Al-Mushaf</span>
            </button>

            <nav className="flex items-center gap-1 sm:gap-2 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setActiveView('dashboard')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  activeView === 'dashboard'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                المصحف
              </button>
              <button
                type="button"
                onClick={() => setActiveView('revision')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  activeView === 'revision'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                المراجعة
              </button>
              <button
                type="button"
                onClick={() => setActiveView('vocabulary')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  activeView === 'vocabulary'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                المفردات
              </button>
              <button
                type="button"
                onClick={() => setActiveView('learning-folder')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap font-mono-tabular ${
                  activeView === 'learning-folder'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                مجلد التعلم{learningWords.length > 0 ? ` (${learningWords.length})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setActiveView('recitation-builder')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  activeView === 'recitation-builder'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                إنشاء تلاوة
              </button>
              <button
                type="button"
                onClick={() => {
                  setDivisionSeedAyahKey('');
                  setDivisionSeedCustomAudioId('');
                  setActiveView('audio-division');
                }}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg font-medium transition-colors whitespace-nowrap ${
                  activeView === 'audio-division'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                تقسيم الصوت
              </button>
              <button
                type="button"
                onClick={() => setActiveView('sources')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  activeView === 'sources'
                    ? 'bg-[#B6CDA2] text-black font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                المصادر
              </button>

              <button
                type="button"
                onClick={() => setShowStorageModal(true)}
                title="الحفظ السحابي والنسخ الاحتياطي"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  firebaseUser
                    ? 'border-emerald-500/60 bg-emerald-950/70 text-[#B6CDA2] hover:bg-emerald-900'
                    : 'border-stone-700 bg-stone-900/70 text-stone-300 hover:text-white'
                }`}
              >
                {firebaseUser ? (
                  <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-stone-400" />
                )}
                <span className="hidden md:inline">
                  {syncingCloud ? 'جاري المزامنة…' : firebaseUser ? 'متزامن' : 'النسخ'}
                </span>
              </button>

              <PWAInstallButton />
            </nav>
          </div>
        </header>
      )}

      {/* Main Content (no z-index stacking context here so maximized panels z-[80] sit cleanly above sticky header z-40) */}
      <main className={`flex-1 ${activeRecitationConfig ? 'pb-20' : ''}`}>
        {activeView === 'dashboard' && (
          <MushafDashboard
            chapters={chapters}
            reciters={reciters}
            layoutMode={effectiveLayout}
            activePlayingAyahKey={activePlayingAyahKey}
            voiceMappings={voiceMappings}
            customAudioSources={customAudioSources}
            dividedPresets={dividedPresets}
            preferredDividedPreset={preferredDividedPreset}
            tarteelEmbedUrl={tarteelEmbedUrl}
            onChangeTarteelEmbedUrl={handleChangeTarteelEmbedUrl}
            revisionMasks={revisionMasks}
            onChangeRevisionMasks={setRevisionMasks}
            firebaseUser={firebaseUser}
            learningWords={learningWords}
            onSaveLearningWord={handleSaveLearningWord}
            onRemoveLearningWord={handleRemoveLearningWord}
            onOpenLearningFolder={() => setActiveView('learning-folder')}
            externalJump={externalJump}
            onOpenCreateRecitation={() => setActiveView('recitation-builder')}
            onOpenAudioDivision={(ayahKey) => {
              setDivisionSeedAyahKey(ayahKey);
              setDivisionSeedCustomAudioId('');
              setActiveView('audio-division');
            }}
          />
        )}

        {activeView === 'revision' && (
          <div className="max-w-[1720px] mx-auto px-2.5 sm:px-4 py-2.5">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,42%)_minmax(0,58%)] gap-3 items-start">
              <div className="relative z-10 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2 shadow-xl flex flex-col min-h-[340px] lg:h-[calc(100vh-88px)]">
                <TarteelModeView
                  embedUrl={tarteelEmbedUrl}
                  onChangeEmbedUrl={handleChangeTarteelEmbedUrl}
                  compactHeader
                />
              </div>
              <div className="min-w-0">
                <HizbRevisionView
                  revisionMasks={revisionMasks}
                  onChangeRevisionMasks={setRevisionMasks}
                  firebaseUser={firebaseUser}
                  onJumpToMushafPage={(pageNumber, ayahKey) => {
                    setExternalJump({ page: pageNumber, ayahKey, nonce: Date.now() });
                    setActiveView('dashboard');
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {activeView === 'vocabulary' && (
          <div className="relative z-10">
            <VocabularyView
              chapters={chapters}
              onJumpToMushaf={(surah, ayah, wordIndex) => {
                const fallbackPage = chapters.find((c) => c.id === surah)?.pages?.[0] || 1;
                setExternalJump({
                  page: fallbackPage,
                  ayahKey: `${surah}:${ayah}`,
                  wordIndex,
                  nonce: Date.now(),
                });
                setActiveView('dashboard');
                fetch(`/api/surah/${surah}/verses`)
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d) => {
                    const match = (d?.verses || []).find(
                      (v: { verse_key?: string; page_number?: number; words?: Array<{ v2_page?: number }> }) =>
                        v.verse_key === `${surah}:${ayah}`
                    );
                    const exactPage =
                      match?.words?.find((w: { v2_page?: number }) => w.v2_page)?.v2_page ||
                      match?.page_number;
                    if (exactPage && exactPage !== fallbackPage) {
                      setExternalJump({
                        page: exactPage,
                        ayahKey: `${surah}:${ayah}`,
                        wordIndex,
                        nonce: Date.now(),
                      });
                    }
                  })
                  .catch(() => {});
              }}
            />
          </div>
        )}

        {activeView === 'learning-folder' && (
          <div className="relative z-10 max-w-[1440px] mx-auto px-3 sm:px-5 py-4">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="mb-3 px-3.5 py-1.5 text-xs rounded-lg bg-[#FCF9F0] border-2 border-[#B6CDA2] text-stone-900 font-semibold hover:bg-[#B6CDA2]/20 transition-colors"
            >
              ← العودة للمصحف
            </button>
            <LearningFolderView
              words={learningWords}
              chapters={chapters}
              onSaveOrUpdateWord={handleSaveLearningWord}
              onRemoveWord={handleRemoveLearningWord}
              onJumpToMushafWord={(surah, ayah, wordIndex, pageNumber) => {
                const fallbackPage = pageNumber || chapters.find((c) => c.id === surah)?.pages?.[0] || 1;
                setExternalJump({
                  page: fallbackPage,
                  ayahKey: `${surah}:${ayah}`,
                  wordIndex,
                  nonce: Date.now(),
                });
                setActiveView('dashboard');
                if (!pageNumber) {
                  fetch(`/api/surah/${surah}/verses`)
                    .then((r) => (r.ok ? r.json() : null))
                    .then((d) => {
                      const match = (d?.verses || []).find(
                        (v: { verse_key?: string; page_number?: number; words?: Array<{ v2_page?: number }> }) =>
                          v.verse_key === `${surah}:${ayah}`
                      );
                      const exactPage =
                        match?.words?.find((w: { v2_page?: number }) => w.v2_page)?.v2_page ||
                        match?.page_number;
                      if (exactPage && exactPage !== fallbackPage) {
                        setExternalJump({
                          page: exactPage,
                          ayahKey: `${surah}:${ayah}`,
                          wordIndex,
                          nonce: Date.now(),
                        });
                      }
                    })
                    .catch(() => {});
                }
              }}
            />
          </div>
        )}

        {activeView === 'recitation-builder' && (
          <div className="relative z-10 max-w-[1440px] mx-auto px-4 py-4">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="mb-3 px-3.5 py-1.5 text-xs rounded-lg bg-[#FCF9F0] border-2 border-[#B6CDA2] text-stone-900 font-semibold hover:bg-[#B6CDA2]/20 transition-colors"
            >
              ← العودة للمصحف
            </button>
            <RecitationBuilder
              chapters={chapters}
              reciters={reciters}
              customAudioSources={customAudioSources}
              onUpdateCustomAudioSources={setCustomAudioSources}
              savedPlaylists={savedPlaylists}
              onSavePlaylist={handleSavePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onStartPlayback={handleStartCustomPlayback}
              activeConfigId={activeRecitationConfig?.id}
              onDivideCustomAudio={(srcId) => {
                setDivisionSeedAyahKey('');
                setDivisionSeedCustomAudioId(srcId);
                setActiveView('audio-division');
              }}
            />
          </div>
        )}

        {activeView === 'audio-division' && (
          <div
            className={`w-full max-w-[1440px] mx-auto px-1.5 sm:px-3 py-1.5 sm:py-2 flex flex-col overflow-hidden ${
              hideTopHeader ? 'h-[100dvh]' : 'h-[calc(100dvh-49px)]'
            } ${activeRecitationConfig ? 'pb-16' : ''}`}
          >
            <AudioDivisionView
              chapters={chapters}
              reciters={reciters}
              initialAyahKey={divisionSeedAyahKey}
              initialCustomAudioId={divisionSeedCustomAudioId}
              customAudioSources={customAudioSources}
              onUpdateCustomAudioSources={setCustomAudioSources}
              voiceMappings={voiceMappings}
              onVoiceMappingsChange={setVoiceMappings}
              dividedPresets={dividedPresets}
              onDividedPresetsChange={(next, activePresetId) => {
                setDividedPresets(next);
                if (activePresetId) {
                  setPreferredDividedPreset({
                    presetId: activePresetId,
                    nonce: Date.now(),
                    autoPlay: false,
                  });
                }
              }}
              onUsePresetInMushaf={handleUsePresetInMushaf}
              onBackToMushaf={() => setActiveView('dashboard')}
              firebaseUser={firebaseUser}
            />
          </div>
        )}

        {activeView === 'sources' && (
          <div className="relative z-10 max-w-[1440px] mx-auto px-4 py-4">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="mb-3 px-3.5 py-1.5 text-xs rounded-lg bg-[#FCF9F0] border-2 border-[#B6CDA2] text-stone-900 font-semibold hover:bg-[#B6CDA2]/20 transition-colors"
            >
              ← العودة للمصحف
            </button>
            <ResearchMatrixView
              reciters={reciters}
              onNavigateToLab={() => setActiveView('dashboard')}
            />
          </div>
        )}
      </main>

      {/* Active Custom Multi-Reciter Playback Bar */}
      {activeRecitationConfig && (
        <RecitationPlayerBar
          config={activeRecitationConfig}
          startSegmentIdx={activeSegmentIdx}
          chapters={chapters}
          reciters={reciters}
          customAudioSources={customAudioSources}
          onActiveAyahChange={setActivePlayingAyahKey}
          onClose={() => {
            setActiveRecitationConfig(null);
            setActivePlayingAyahKey(null);
          }}
        />
      )}

      <StorageBackupModal
        isOpen={showStorageModal}
        onClose={() => setShowStorageModal(false)}
        firebaseUser={firebaseUser}
        syncingCloud={syncingCloud}
        onTriggerCloudSync={() => (firebaseUser ? runCloudSync(firebaseUser) : Promise.resolve())}
        onBackupImported={handleBackupImported}
        counts={{
          quartersStarted: quartersStartedCount,
          voiceClips: voiceMappings.length,
          presets: dividedPresets.length,
          playlists: savedPlaylists.length,
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
