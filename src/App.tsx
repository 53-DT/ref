import { useCallback, useEffect, useState } from 'react';
import { normalizePosixPath } from './modules/contracts/logic';
import type { MediaEntry, PreparedPlayback, SourceProfile } from './modules/contracts/types';
import { FilesBrowser } from './modules/files-ui/FilesBrowser';
import { VideoPlayer } from './modules/player/VideoPlayer';
import { SettingsView } from './modules/settings/SettingsView';
import { AddSourceModal } from './modules/sources/AddSourceModal';
import { browseSourceDirectory, prepareSourcePlayback } from './modules/sources/registry';
import { useStorageStore } from './modules/storage/useStorageStore';

type AppRoute = 'files' | 'settings';

interface BrowseLocation {
  sourceId: string;
  path: string;
}

export default function App() {
  const storage = useStorageStore();

  const [route, setRoute] = useState<AppRoute>('files');
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Active source & directory history
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [currentPath, setCurrentPath] = useState('/');
  const [backStack, setBackStack] = useState<BrowseLocation[]>([]);
  const [forwardStack, setForwardStack] = useState<BrowseLocation[]>([]);
  const [entries, setEntries] = useState<MediaEntry[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  // Active player session
  const [preparedPlayback, setPreparedPlayback] = useState<PreparedPlayback | null>(null);
  const [preparingMedia, setPreparingMedia] = useState(false);

  const loadDirectory = useCallback(async (sourceId: string, dirPath: string) => {
    const normalized = normalizePosixPath(dirPath);
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const items = await browseSourceDirectory(sourceId, normalized);
      setEntries(items);
      setActiveSourceId(sourceId);
      setCurrentPath(normalized);
    } catch (err) {
      setBrowseError((err as Error).message);
      setEntries([]);
    } finally {
      setBrowseLoading(false);
    }
  }, []);

  // Select first source automatically once storage loads
  useEffect(() => {
    if (storage.loading) return;
    if (!activeSourceId && storage.sources.length > 0) {
      void loadDirectory(storage.sources[0].id, '/');
    } else if (
      activeSourceId &&
      !storage.sources.some((s) => s.id === activeSourceId)
    ) {
      const next = storage.sources[0] ?? null;
      if (next) {
        setBackStack([]);
        setForwardStack([]);
        void loadDirectory(next.id, '/');
      } else {
        setActiveSourceId(null);
        setEntries([]);
        setCurrentPath('/');
      }
    }
  }, [storage.loading, storage.sources, activeSourceId, loadDirectory]);

  const handleSelectSource = useCallback(
    (sourceId: string) => {
      if (sourceId === activeSourceId && currentPath === '/') return;
      if (activeSourceId) {
        setBackStack((prev) => [...prev, { sourceId: activeSourceId, path: currentPath }]);
        setForwardStack([]);
      }
      void loadDirectory(sourceId, '/');
    },
    [activeSourceId, currentPath, loadDirectory]
  );

  const handleNavigateFolder = useCallback(
    (nextPath: string) => {
      if (!activeSourceId) return;
      const normalized = normalizePosixPath(nextPath);
      if (normalized !== currentPath) {
        setBackStack((prev) => [...prev, { sourceId: activeSourceId, path: currentPath }]);
        setForwardStack([]);
      }
      void loadDirectory(activeSourceId, normalized);
    },
    [activeSourceId, currentPath, loadDirectory]
  );

  const handleGoBack = useCallback(() => {
    if (backStack.length === 0) return;
    const prev = backStack[backStack.length - 1];
    setBackStack((s) => s.slice(0, -1));
    if (activeSourceId) {
      setForwardStack((f) => [...f, { sourceId: activeSourceId, path: currentPath }]);
    }
    void loadDirectory(prev.sourceId, prev.path);
  }, [backStack, activeSourceId, currentPath, loadDirectory]);

  const handleGoForward = useCallback(() => {
    if (forwardStack.length === 0) return;
    const next = forwardStack[forwardStack.length - 1];
    setForwardStack((f) => f.slice(0, -1));
    if (activeSourceId) {
      setBackStack((b) => [...b, { sourceId: activeSourceId, path: currentPath }]);
    }
    void loadDirectory(next.sourceId, next.path);
  }, [forwardStack, activeSourceId, currentPath, loadDirectory]);

  const handleConnectedSource = useCallback(
    (profile: SourceProfile) => {
      storage.addOrUpdateSource(profile);
      setBackStack([]);
      setForwardStack([]);
      void loadDirectory(profile.id, '/');
    },
    [storage, loadDirectory]
  );

  const handlePlayEntry = useCallback(
    async (entry: MediaEntry) => {
      if (!activeSourceId) return;
      setPreparingMedia(true);
      setBrowseError(null);
      try {
        const prepared = await prepareSourcePlayback(activeSourceId, entry.path);
        setPreparedPlayback(prepared);
      } catch (err) {
        setBrowseError((err as Error).message);
      } finally {
        setPreparingMedia(false);
      }
    },
    [activeSourceId]
  );

  return (
    <>
      {route === 'files' ? (
        <FilesBrowser
          sources={storage.sources}
          activeSourceId={activeSourceId}
          currentPath={currentPath}
          entries={entries}
          loading={storage.loading || browseLoading}
          error={browseError || storage.error}
          canGoBack={backStack.length > 0}
          canGoForward={forwardStack.length > 0}
          onSelectSource={handleSelectSource}
          onAddSourceClick={() => setAddModalOpen(true)}
          onRemoveSource={storage.removeSource}
          onNavigateFolder={handleNavigateFolder}
          onGoBack={handleGoBack}
          onGoForward={handleGoForward}
          onPlayEntry={handlePlayEntry}
          onOpenSettings={() => setRoute('settings')}
          modalOpen={addModalOpen || Boolean(preparedPlayback)}
        />
      ) : (
        <SettingsView
          settings={storage.settings}
          sources={storage.sources}
          overview={storage.overview}
          onUpdateSettings={storage.updateSettings}
          onClearCredential={storage.clearCredential}
          onRemoveSource={storage.removeSource}
          onClose={() => setRoute('files')}
        />
      )}

      <AddSourceModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onConnected={handleConnectedSource}
      />

      {preparingMedia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950 px-6 py-4 text-sm text-zinc-200 shadow-xl">
            Preparing playback stream…
          </div>
        </div>
      )}

      {preparedPlayback && (
        <VideoPlayer
          prepared={preparedPlayback}
          settings={storage.settings}
          onUpdateSettings={storage.updateSettings}
          onSwitchMedia={handlePlayEntry}
          onExit={() => setPreparedPlayback(null)}
        />
      )}
    </>
  );
}
