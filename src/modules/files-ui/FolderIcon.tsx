import React from 'react';
import { FileAudio, FileText, Film, File } from 'lucide-react';
import type { MediaEntry } from '../contracts/types';

export const MacFolderIcon: React.FC<{ className?: string }> = ({ className = 'w-16 h-14' }) => (
  <svg
    viewBox="0 0 80 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Folder back tab */}
    <path
      d="M4 12C4 7.58172 7.58172 4 12 4H28.6863C30.808 4 32.8429 4.84285 34.3431 6.34315L38.6569 10.6569C40.1571 12.1571 42.192 13 44.3137 13H68C72.4183 13 76 16.5817 76 21V52C76 56.4183 72.4183 60 68 60H12C7.58172 60 4 56.4183 4 52V12Z"
      fill="#38A5EB"
    />
    {/* Subtle top highlight lip */}
    <rect x="4" y="16" width="72" height="44" rx="8" fill="url(#folderGrad)" />
    <defs>
      <linearGradient id="folderGrad" x1="40" y1="16" x2="40" y2="60" gradientUnits="userSpaceOnUse">
        <stop stopColor="#66C7FF" />
        <stop offset="1" stopColor="#42AEEB" />
      </linearGradient>
    </defs>
  </svg>
);

export const EntryGlyph: React.FC<{
  entry: MediaEntry;
  size?: 'grid' | 'list';
}> = ({ entry, size = 'grid' }) => {
  if (entry.isDirectory) {
    return <MacFolderIcon className={size === 'grid' ? 'w-16 h-13' : 'w-6 h-5 shrink-0'} />;
  }

  if (size === 'list') {
    if (entry.mediaKind === 'video') {
      return <Film className="w-5 h-5 text-sky-400 shrink-0" />;
    }
    if (entry.mediaKind === 'subtitle') {
      return <FileText className="w-5 h-5 text-amber-400 shrink-0" />;
    }
    if (entry.mediaKind === 'audio') {
      return <FileAudio className="w-5 h-5 text-emerald-400 shrink-0" />;
    }
    return <File className="w-5 h-5 text-zinc-400 shrink-0" />;
  }

  const extLabel = entry.extension ? entry.extension.toUpperCase() : 'FILE';
  return (
    <div className="w-16 h-13 rounded-xl border border-zinc-700/80 bg-zinc-900/90 flex flex-col items-center justify-center gap-1 shadow-sm">
      {entry.mediaKind === 'video' ? (
        <Film className="w-5 h-5 text-sky-400" />
      ) : entry.mediaKind === 'subtitle' ? (
        <FileText className="w-5 h-5 text-amber-400" />
      ) : entry.mediaKind === 'audio' ? (
        <FileAudio className="w-5 h-5 text-emerald-400" />
      ) : (
        <File className="w-5 h-5 text-zinc-400" />
      )}
      <span className="text-[10px] font-mono font-semibold tracking-wider text-zinc-400">
        {extLabel}
      </span>
    </div>
  );
};
