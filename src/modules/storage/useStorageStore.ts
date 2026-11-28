import { useCallback, useEffect, useState } from 'react';
import { apiUrl } from '../contracts/apiBase';
import { DEFAULT_APP_SETTINGS } from '../contracts/logic';
import type {
  AppSettings,
  SourceProfile,
  StorageOverview,
} from '../contracts/types';

export interface StorageState {
  sources: SourceProfile[];
  settings: AppSettings;
  overview: StorageOverview | null;
  loading: boolean;
  error: string | null;
}

export function useStorageStore() {
  const [state, setState] = useState<StorageState>({
    sources: [],
    settings: DEFAULT_APP_SETTINGS,
    overview: null,
    loading: true,
    error: null,
  });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/storage/state'));
      if (!res.ok) throw new Error('Could not load storage state');
      const data = (await res.json()) as {
        sources: SourceProfile[];
        settings: AppSettings;
        overview: StorageOverview;
      };
      setState({
        sources: data.sources,
        settings: data.settings,
        overview: data.overview,
        loading: false,
        error: null,
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: (err as Error).message,
      }));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        playback: {
          ...prev.settings.playback,
          ...(patch.playback ?? {}),
          hud: {
            ...prev.settings.playback.hud,
            ...(patch.playback?.hud ?? {}),
          },
        },
        audioSubtitles: {
          ...prev.settings.audioSubtitles,
          ...(patch.audioSubtitles ?? {}),
        },
        recovery: {
          ...prev.settings.recovery,
          ...(patch.recovery ?? {}),
        },
      },
    }));

    try {
      const res = await fetch(apiUrl('/api/storage/settings'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { settings: AppSettings };
        setState((prev) => ({ ...prev, settings: data.settings }));
      }
    } catch {
      // keep optimistic update; next refresh reconciles
    }
  }, []);

  const addOrUpdateSource = useCallback((source: SourceProfile) => {
    setState((prev) => {
      const exists = prev.sources.some((s) => s.id === source.id);
      const nextSources = exists
        ? prev.sources.map((s) => (s.id === source.id ? source : s))
        : [...prev.sources, source];
      return {
        ...prev,
        sources: nextSources,
        overview: prev.overview
          ? {
              ...prev.overview,
              savedSourceCount: nextSources.length,
              sealedCredentialCount: nextSources.filter((s) => s.hasSavedCredential).length,
            }
          : prev.overview,
      };
    });
  }, []);

  const removeSource = useCallback(async (sourceId: string) => {
    const res = await fetch(apiUrl(`/api/storage/sources/${encodeURIComponent(sourceId)}`), {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error('Could not remove source');
    }
    setState((prev) => {
      const nextSources = prev.sources.filter((s) => s.id !== sourceId);
      return {
        ...prev,
        sources: nextSources,
        overview: prev.overview
          ? {
              ...prev.overview,
              savedSourceCount: nextSources.length,
              sealedCredentialCount: nextSources.filter((s) => s.hasSavedCredential).length,
            }
          : prev.overview,
      };
    });
  }, []);

  const clearCredential = useCallback(async (sourceId: string) => {
    const res = await fetch(
      apiUrl(`/api/storage/sources/${encodeURIComponent(sourceId)}/credential`),
      { method: 'DELETE' }
    );
    if (!res.ok) throw new Error('Could not clear saved credential');
    const data = (await res.json()) as { source: SourceProfile };
    setState((prev) => {
      const nextSources = prev.sources.map((s) => (s.id === sourceId ? data.source : s));
      return {
        ...prev,
        sources: nextSources,
        overview: prev.overview
          ? {
              ...prev.overview,
              sealedCredentialCount: nextSources.filter((s) => s.hasSavedCredential).length,
            }
          : prev.overview,
      };
    });
  }, []);

  return {
    ...state,
    refresh,
    updateSettings,
    addOrUpdateSource,
    removeSource,
    clearCredential,
  };
}
