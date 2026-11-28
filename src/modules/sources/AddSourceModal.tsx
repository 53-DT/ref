import React, { useEffect, useState } from 'react';
import { HardDrive, Lock, Server, X } from 'lucide-react';
import { validateConnectInput } from '../contracts/logic';
import type { SourceKind, SourceProfile } from '../contracts/types';
import { connectSourceModule, SOURCE_MODULES } from './registry';

interface AddSourceModalProps {
  open: boolean;
  onClose: () => void;
  onConnected: (profile: SourceProfile) => void;
}

export const AddSourceModal: React.FC<AddSourceModalProps> = ({
  open,
  onClose,
  onConnected,
}) => {
  const [kind, setKind] = useState<SourceKind>('smb');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('445');
  const [share, setShare] = useState('');
  const [label, setLabel] = useState('');
  const [guest, setGuest] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [saveCredentials, setSaveCredentials] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedModule = SOURCE_MODULES[kind];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedModule.available) {
      setError(`${selectedModule.displayName} adapter is a modular slot; connect via SMB or Local Media.`);
      return;
    }

    const parsedPort = Number.parseInt(port, 10) || 445;
    const payload = {
      kind,
      label: label.trim() || undefined,
      host: host.trim(),
      port: parsedPort,
      share: share.trim(),
      username: guest ? 'guest' : username.trim(),
      password: guest ? '' : password,
      guest,
      saveCredentials,
    };

    const validationError = validateConnectInput(payload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const profile = await connectSourceModule(payload);
      setPassword('');
      onConnected(profile);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-source-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80">
          <div>
            <h2 id="add-source-title" className="text-lg font-semibold text-zinc-100">
              Add Media Source
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Credentials are sealed locally in the Storage module.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add source dialog"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Source Module Selector */}
          <div className="grid grid-cols-3 gap-2">
            {(['smb', 'local', 'gdrive'] as SourceKind[]).map((provider) => {
              const mod = SOURCE_MODULES[provider];
              const active = kind === provider;
              return (
                <button
                  key={provider}
                  type="button"
                  onClick={() => {
                    setKind(provider);
                    setError(null);
                  }}
                  className={`flex flex-col items-start gap-1 p-3 rounded-xl border text-left transition-all focus-visible:ring-2 focus-visible:ring-white ${
                    active
                      ? 'border-sky-400 bg-sky-500/10 text-white'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {provider === 'smb' ? (
                      <Server className="w-3.5 h-3.5 text-sky-400" />
                    ) : (
                      <HardDrive className="w-3.5 h-3.5 text-sky-400" />
                    )}
                    <span>{mod.displayName}</span>
                  </div>
                  <span className="text-[11px] text-zinc-500">
                    {mod.available ? 'Ready' : 'Module slot'}
                  </span>
                </button>
              );
            })}
          </div>

          {kind === 'smb' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor="smb-host" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Server IP or Hostname
                  </label>
                  <input
                    id="smb-host"
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="192.168.29.131"
                    autoFocus
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="smb-port" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Port
                  </label>
                  <input
                    id="smb-port"
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 font-mono tabular-nums focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="smb-share" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Share Name
                  </label>
                  <input
                    id="smb-share"
                    type="text"
                    value={share}
                    onChange={(e) => setShare(e.target.value)}
                    placeholder="Movies"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="smb-label" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Sidebar Label (Optional)
                  </label>
                  <input
                    id="smb-label"
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="192.168.29.131"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5">
                <div>
                  <span className="text-sm font-medium text-zinc-200">Guest Access</span>
                  <p className="text-xs text-zinc-500">Connect without a username or password</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={guest}
                  aria-label="Guest Access"
                  onClick={() => setGuest((v) => !v)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-white ${
                    guest ? 'bg-sky-500' : 'bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      guest ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {!guest && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="smb-user" className="block text-xs font-medium text-zinc-300 mb-1.5">
                        Username
                      </label>
                      <input
                        id="smb-user"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="media"
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="smb-pass" className="block text-xs font-medium text-zinc-300 mb-1.5">
                        Password
                      </label>
                      <input
                        id="smb-pass"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveCredentials}
                      onChange={(e) => setSaveCredentials(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-sky-500 focus:ring-sky-500"
                    />
                    <Lock className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Seal password in encrypted Storage vault</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {kind === 'local' && (
            <div className="space-y-3">
              <p className="text-sm text-zinc-400">
                Reconnect or rename the built-in Local Media &amp; TV Recovery Test library.
              </p>
              <div>
                <label htmlFor="local-label" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Display Name
                </label>
                <input
                  id="local-label"
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Local Media"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {kind === 'gdrive' && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-300">
              <p className="font-medium text-zinc-100">Google Drive Module Slot</p>
              <p className="text-xs text-zinc-400 mt-1">
                This slot implements the shared SourceModuleLink contract so OAuth-based cloud sources
                attach directly to the Files sidebar, Storage vault, and Player without changing UI code.
              </p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedModule.available}
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-sky-400 transition-colors"
            >
              {submitting ? 'Connecting…' : 'Connect Source'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
