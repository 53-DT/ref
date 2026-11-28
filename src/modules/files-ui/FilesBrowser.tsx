import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Globe,
  HardDrive,
  LayoutGrid,
  List,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  filterMediaEntries,
  formatBytes,
  parentPosixPath,
} from '../contracts/logic';
import type { MediaEntry, SourceProfile } from '../contracts/types';
import { EntryGlyph } from './FolderIcon';
import { useDpadNavigation, type FocusZone } from './useDpadNavigation';

interface FilesBrowserProps {
  sources: SourceProfile[];
  activeSourceId: string | null;
  currentPath: string;
  entries: MediaEntry[];
  loading: boolean;
  error: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  onSelectSource: (sourceId: string) => void;
  onAddSourceClick: () => void;
  onRemoveSource: (sourceId: string) => Promise<void>;
  onNavigateFolder: (path: string) => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onPlayEntry: (entry: MediaEntry) => void;
  onOpenSettings: () => void;
  modalOpen: boolean;
}

export const FilesBrowser: React.FC<FilesBrowserProps> = ({
  sources,
  activeSourceId,
  currentPath,
  entries,
  loading,
  error,
  canGoBack,
  canGoForward,
  onSelectSource,
  onAddSourceClick,
  onRemoveSource,
  onNavigateFolder,
  onGoBack,
  onGoForward,
  onPlayEntry,
  onOpenSettings,
  modalOpen,
}) => {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // D-pad focus state
  const [zone, setZone] = useState<FocusZone>('grid');
  const [sidebarIdx, setSidebarIdx] = useState(0);
  const [gridIdx, setGridIdx] = useState(0);
  const [gridColumns, setGridColumns] = useState(6);

  // Long-press remove prompt state
  const [sourceToRemove, setSourceToRemove] = useState<SourceProfile | null>(null);
  const [holdingSourceId, setHoldingSourceId] = useState<string | null>(null);
  const pointerHoldRef = useRef<number | null>(null);
  const longPressedPointerRef = useRef(false);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = useMemo(
    () => filterMediaEntries(entries, searchQuery),
    [entries, searchQuery]
  );

  // Keep sidebar index synced with active source
  useEffect(() => {
    if (!activeSourceId) return;
    const idx = sources.findIndex((s) => s.id === activeSourceId);
    if (idx >= 0) setSidebarIdx(idx);
  }, [activeSourceId, sources]);

  // Reset grid selection when directory changes
  useEffect(() => {
    setGridIdx(0);
    setSelectedIds(new Set());
  }, [currentPath, activeSourceId]);

  // Measure responsive grid columns for D-pad Up/Down math
  useEffect(() => {
    const updateCols = () => {
      if (viewMode === 'list') {
        setGridColumns(1);
        return;
      }
      const w = gridContainerRef.current?.clientWidth ?? 900;
      if (w >= 1100) setGridColumns(6);
      else if (w >= 860) setGridColumns(5);
      else if (w >= 640) setGridColumns(4);
      else if (w >= 440) setGridColumns(3);
      else setGridColumns(2);
    };
    updateCols();
    window.addEventListener('resize', updateCols);
    return () => window.removeEventListener('resize', updateCols);
  }, [viewMode]);

  const activeSource = sources.find((s) => s.id === activeSourceId) ?? null;

  const activateEntry = useCallback(
    (entry: MediaEntry) => {
      if (selectMode) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(entry.id)) next.delete(entry.id);
          else next.add(entry.id);
          return next;
        });
        return;
      }
      if (entry.isDirectory) {
        onNavigateFolder(entry.path);
      } else if (entry.mediaKind === 'video' || entry.mediaKind === 'audio') {
        onPlayEntry(entry);
      }
    },
    [selectMode, onNavigateFolder, onPlayEntry]
  );

  useDpadNavigation({
    enabled: !modalOpen && !sourceToRemove,
    zone,
    setZone,
    sidebarCount: sources.length,
    sidebarIndex: sidebarIdx,
    setSidebarIndex: setSidebarIdx,
    gridCount: visibleEntries.length,
    gridIndex: gridIdx,
    setGridIndex: setGridIdx,
    columns: gridColumns,
    onActivateSidebar: (idx) => {
      const src = sources[idx];
      if (src) {
        onSelectSource(src.id);
        setZone('grid');
      }
    },
    onLongPressSidebar: (idx) => {
      const src = sources[idx];
      if (src) setSourceToRemove(src);
    },
    onActivateGrid: (idx) => {
      const entry = visibleEntries[idx];
      if (entry) activateEntry(entry);
    },
    onBack: () => {
      if (selectMode) {
        setSelectMode(false);
        setSelectedIds(new Set());
        return;
      }
      if (searchOpen && searchQuery) {
        setSearchQuery('');
        return;
      }
      if (currentPath !== '/') {
        onNavigateFolder(parentPosixPath(currentPath));
      } else if (canGoBack) {
        onGoBack();
      }
    },
  });

  // Pointer long-press helpers for sidebar sources (supports touch & mouse hold)
  const startSourceHold = (source: SourceProfile) => {
    longPressedPointerRef.current = false;
    setHoldingSourceId(source.id);
    if (pointerHoldRef.current !== null) {
      window.clearTimeout(pointerHoldRef.current);
    }
    pointerHoldRef.current = window.setTimeout(() => {
      longPressedPointerRef.current = true;
      setHoldingSourceId(null);
      setSourceToRemove(source);
    }, 550);
  };

  const cancelSourceHold = () => {
    setHoldingSourceId(null);
    if (pointerHoldRef.current !== null) {
      window.clearTimeout(pointerHoldRef.current);
      pointerHoldRef.current = null;
    }
  };

  const pathSegments = useMemo(() => {
    if (currentPath === '/') return [];
    return currentPath.split('/').filter(Boolean);
  }, [currentPath]);

  const currentFolderTitle =
    pathSegments.length > 0
      ? pathSegments[pathSegments.length - 1]
      : activeSource?.label ?? 'Files';

  const selectedPlayable = useMemo(
    () =>
      visibleEntries.filter(
        (e) => selectedIds.has(e.id) && (e.mediaKind === 'video' || e.mediaKind === 'audio')
      ),
    [visibleEntries, selectedIds]
  );

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#09090b] text-zinc-100 select-none">
      {/* Mobile backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* LEFT SIDEBAR: Minimal Files Split Layout ("Sources" + "+" button only) */}
      <aside
        aria-label="Media Sources"
        className={`${
          mobileSidebarOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden md:flex'
        } w-64 shrink-0 border-r border-zinc-800/80 bg-[#121216] flex-col justify-between`}
      >
        <div className="p-4 flex-1 overflow-y-auto">
          <div className="flex items-center justify-between px-2 mb-5">
            <span className="text-base font-semibold tracking-tight text-zinc-100 font-display">
              Files
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Settings"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 focus-visible:ring-2 focus-visible:ring-white transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close sources sidebar"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 md:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Sources header + "+" button per reference screenshot */}
          <div className="flex items-center justify-between px-2 mb-2">
            <h2 className="text-xs font-semibold tracking-wide text-zinc-400">
              Sources
            </h2>
            <button
              type="button"
              onClick={onAddSourceClick}
              aria-label="Add Source"
              title="Add Source"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-white transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {sources.length === 0 ? (
            <div className="px-2 py-4 text-xs text-zinc-500">
              No sources added yet. Press + to connect an SMB share or local media.
            </div>
          ) : (
            <ul className="space-y-1" role="list">
              {sources.map((src, idx) => {
                const isActive = src.id === activeSourceId;
                const isDpadFocused = zone === 'sidebar' && sidebarIdx === idx;
                const isHolding = holdingSourceId === src.id;
                return (
                  <li key={src.id} className="group relative">
                    <button
                      type="button"
                      data-dpad-item="true"
                      onPointerDown={() => startSourceHold(src)}
                      onPointerUp={cancelSourceHold}
                      onPointerLeave={cancelSourceHold}
                      onPointerCancel={cancelSourceHold}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setSourceToRemove(src);
                      }}
                      onClick={() => {
                        if (longPressedPointerRef.current) {
                          longPressedPointerRef.current = false;
                          return;
                        }
                        setSidebarIdx(idx);
                        setZone('sidebar');
                        onSelectSource(src.id);
                      }}
                      className={`dpad-focusable w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition-all ${
                        isDpadFocused
                          ? 'bg-white text-zinc-950 font-semibold shadow-sm scale-[1.01]'
                          : isActive
                          ? 'bg-zinc-800/90 text-white font-medium'
                          : 'text-zinc-300 hover:bg-zinc-800/50 hover:text-white'
                      } ${isHolding ? 'scale-[0.97] opacity-80' : ''}`}
                    >
                      {src.kind === 'smb' ? (
                        <Globe
                          className={`w-4 h-4 shrink-0 ${
                            isDpadFocused ? 'text-sky-600' : 'text-sky-400'
                          }`}
                        />
                      ) : (
                        <HardDrive
                          className={`w-4 h-4 shrink-0 ${
                            isDpadFocused ? 'text-sky-600' : 'text-sky-400'
                          }`}
                        />
                      )}
                      <span className="truncate flex-1">{src.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSourceToRemove(src);
                      }}
                      aria-label={`Remove source ${src.label}`}
                      title="Remove source (or long press)"
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-900/70 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="p-4 border-t border-zinc-800/70 text-[11px] text-zinc-500">
          <span>Hold source or press Delete to remove</span>
        </div>
      </aside>

      {/* RIGHT MAIN PANE: Files App Header + Folder Grid / List */}
      <main className="flex-1 flex flex-col min-w-0 bg-[#070709]">
        {/* Top Toolbar */}
        <header className="h-16 shrink-0 px-4 md:px-6 flex items-center justify-between gap-3 border-b border-zinc-900">
          <div className="flex items-center gap-2.5 md:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open sources"
              className="md:hidden w-9 h-9 rounded-full bg-zinc-900/90 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1 rounded-full bg-zinc-900/90 border border-zinc-800 p-1 shrink-0">
              <button
                type="button"
                onClick={onGoBack}
                disabled={!canGoBack && currentPath === '/'}
                aria-label="Back"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onGoForward}
                disabled={!canGoForward}
                aria-label="Forward"
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-white transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="min-w-0">
              <h1 className="text-lg font-semibold text-zinc-100 truncate font-display">
                {currentFolderTitle}
              </h1>
              {pathSegments.length > 0 && (
                <nav aria-label="Folder breadcrumbs" className="flex items-center gap-1 text-xs text-zinc-500 truncate">
                  <button
                    type="button"
                    onClick={() => onNavigateFolder('/')}
                    className="hover:text-zinc-200 transition-colors"
                  >
                    {activeSource?.label ?? 'Root'}
                  </button>
                  {pathSegments.map((seg, i) => {
                    const segPath = '/' + pathSegments.slice(0, i + 1).join('/');
                    return (
                      <React.Fragment key={segPath}>
                        <span aria-hidden="true">/</span>
                        <button
                          type="button"
                          onClick={() => onNavigateFolder(segPath)}
                          className="hover:text-zinc-200 truncate transition-colors"
                        >
                          {seg}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </nav>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {searchOpen && (
              <div className="flex items-center gap-1.5 rounded-full bg-zinc-900 border border-zinc-700 px-3 py-1.5">
                <Search className="w-3.5 h-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter files…"
                  aria-label="Filter files"
                  autoFocus
                  className="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none w-36"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear filter"
                    className="text-zinc-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds(new Set());
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:ring-2 focus-visible:ring-white ${
                selectMode
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-zinc-900/90 text-zinc-200 border-zinc-800 hover:bg-zinc-800'
              }`}
            >
              {selectMode ? 'Done' : 'Select'}
            </button>

            <div className="flex items-center rounded-full bg-zinc-900/90 border border-zinc-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={`p-1.5 rounded-full transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-zinc-700 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={`p-1.5 rounded-full transition-colors ${
                  viewMode === 'list'
                    ? 'bg-zinc-700 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Toggle search"
              aria-pressed={searchOpen}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors focus-visible:ring-2 focus-visible:ring-white ${
                searchOpen
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-zinc-900/90 text-zinc-300 border-zinc-800 hover:text-white hover:bg-zinc-800'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Multi-select contextual action bar */}
        {selectMode && (
          <div className="px-6 py-2.5 bg-zinc-900/80 border-b border-zinc-800 flex items-center justify-between text-xs">
            <span className="text-zinc-300 tabular-nums">
              {selectedIds.size} item{selectedIds.size === 1 ? '' : 's'} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedPlayable.length === 0}
                onClick={() => {
                  if (selectedPlayable[0]) {
                    setSelectMode(false);
                    onPlayEntry(selectedPlayable[0]);
                  }
                }}
                className="px-3 py-1 rounded-lg bg-sky-500 text-zinc-950 font-semibold disabled:opacity-35 hover:bg-sky-400 transition-colors"
              >
                Play Selected
              </button>
            </div>
          </div>
        )}

        {/* Directory Canvas */}
        <div
          ref={gridContainerRef}
          className="flex-1 overflow-y-auto px-8 py-7"
          onClick={() => setZone('grid')}
        >
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-6">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex flex-col items-center gap-2.5 p-3 animate-pulse">
                  <div className="w-16 h-13 rounded-xl bg-zinc-800/80" />
                  <div className="w-20 h-3 rounded bg-zinc-800/70" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="max-w-md mx-auto mt-16 rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
              <p className="text-sm font-medium text-red-200">{error}</p>
              <button
                type="button"
                onClick={() => onNavigateFolder(currentPath)}
                className="mt-4 px-4 py-2 rounded-xl bg-zinc-900 text-xs font-medium text-white border border-zinc-700 hover:bg-zinc-800"
              >
                Retry
              </button>
            </div>
          ) : !activeSource ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
              <FolderOpen className="w-12 h-12 text-zinc-600 mb-3" />
              <h2 className="text-base font-semibold text-zinc-200">Select or add a Source</h2>
              <p className="text-xs text-zinc-500 mt-1">
                Pick a source on the left or press + to connect an SMB network share.
              </p>
              <button
                type="button"
                onClick={onAddSourceClick}
                className="mt-4 px-4 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
              >
                Add Source
              </button>
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
              <FolderOpen className="w-10 h-10 text-zinc-600 mb-3" />
              <p className="text-sm font-medium text-zinc-300">
                {searchQuery ? 'No matching files found' : 'This folder is empty'}
              </p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-3 px-3.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  Clear filter
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <div
              className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-6 gap-y-7"
              role="grid"
              aria-label="Files and folders"
            >
              {visibleEntries.map((entry, idx) => {
                const isFocused = zone === 'grid' && gridIdx === idx;
                const isSelected = selectedIds.has(entry.id);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    data-dpad-item="true"
                    onClick={() => {
                      setZone('grid');
                      setGridIdx(idx);
                      activateEntry(entry);
                    }}
                    className={`dpad-focusable group relative flex flex-col items-center text-center p-3 rounded-2xl focus-visible:outline-none ${
                      isFocused
                        ? 'bg-zinc-800/90 ring-2 ring-white/90 scale-[1.04] shadow-lg'
                        : isSelected
                        ? 'bg-sky-500/15 ring-1 ring-sky-400'
                        : 'hover:bg-zinc-900/90'
                    }`}
                  >
                    {selectMode && (
                      <span
                        className={`absolute top-2.5 right-2.5 w-5 h-5 rounded-full flex items-center justify-center border ${
                          isSelected
                            ? 'bg-sky-500 border-sky-400 text-zinc-950'
                            : 'border-zinc-600 bg-zinc-900/80'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </span>
                    )}
                    <div className="mb-2.5 transition-transform duration-150 group-hover:scale-105">
                      <EntryGlyph entry={entry} size="grid" />
                    </div>
                    <span className="text-xs font-medium text-zinc-100 leading-snug line-clamp-2 break-all max-w-full">
                      {entry.name}
                    </span>
                    {!entry.isDirectory && (
                      <span className="mt-1 text-[11px] text-zinc-500 font-mono tabular-nums">
                        {formatBytes(entry.size)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-zinc-900 border border-zinc-900 rounded-2xl overflow-hidden bg-zinc-950/60">
              {visibleEntries.map((entry, idx) => {
                const isFocused = zone === 'grid' && gridIdx === idx;
                const isSelected = selectedIds.has(entry.id);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    data-dpad-item="true"
                    onClick={() => {
                      setZone('grid');
                      setGridIdx(idx);
                      activateEntry(entry);
                    }}
                    className={`dpad-focusable w-full flex items-center justify-between gap-4 px-4 h-12 text-left ${
                      isFocused
                        ? 'bg-white text-zinc-950 font-medium'
                        : isSelected
                        ? 'bg-sky-500/15 text-white'
                        : 'hover:bg-zinc-900/80 text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <EntryGlyph entry={entry} size="list" />
                      <span className="text-sm truncate">{entry.name}</span>
                    </div>
                    <div className="flex items-center gap-6 shrink-0 text-xs font-mono tabular-nums">
                      <span className={isFocused ? 'text-zinc-700' : 'text-zinc-500'}>
                        {entry.isDirectory ? 'Folder' : formatBytes(entry.size)}
                      </span>
                      <ChevronRight
                        className={`w-4 h-4 ${isFocused ? 'text-zinc-700' : 'text-zinc-600'}`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Long-Press Remove Source Confirmation Modal */}
      {sourceToRemove && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-source-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
            <h2 id="remove-source-title" className="text-base font-semibold text-zinc-100">
              Remove source?
            </h2>
            <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
              Remove <span className="text-zinc-200 font-medium">{sourceToRemove.label}</span> and
              clear any sealed credentials stored for it.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSourceToRemove(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = sourceToRemove;
                  setSourceToRemove(null);
                  await onRemoveSource(target.id);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-500 focus-visible:ring-2 focus-visible:ring-white"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
