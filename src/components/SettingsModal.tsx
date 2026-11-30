import type { StudioSettings } from '../types/studio';

interface SettingsModalProps {
  open: boolean;
  settings: StudioSettings;
  onChange: (next: StudioSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ open, settings, onChange, onClose }: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-surface-container-low border border-outline-variant/40 shadow-2xl p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-outline-variant/20">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[20px]">tune</span>
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              DSP Engine Configuration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface-variant hover:text-on-surface flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <label className="flex items-center justify-between gap-4">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase">
              Sample Rate
            </span>
            <select
              value={settings.sampleRate}
              onChange={(e) =>
                onChange({
                  ...settings,
                  sampleRate: Number(e.target.value) as StudioSettings['sampleRate'],
                })
              }
              className="bg-surface-container-lowest border border-outline-variant/40 rounded-lg px-3 py-1.5 font-label-md text-label-md text-primary focus:outline-none focus:border-primary"
            >
              <option value={44100}>44,100 Hz</option>
              <option value={48000}>48,000 Hz</option>
              <option value={96000}>96,000 Hz</option>
            </select>
          </label>

          <label className="flex items-center justify-between gap-4">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase">
              Export Bit Depth
            </span>
            <select
              value={settings.bitDepth}
              onChange={(e) =>
                onChange({
                  ...settings,
                  bitDepth: Number(e.target.value) as StudioSettings['bitDepth'],
                })
              }
              className="bg-surface-container-lowest border border-outline-variant/40 rounded-lg px-3 py-1.5 font-label-md text-label-md text-primary focus:outline-none focus:border-primary"
            >
              <option value={16}>16-bit PCM</option>
              <option value={24}>24-bit Lossless</option>
              <option value={32}>32-bit Float</option>
            </select>
          </label>

          <label className="flex items-center justify-between gap-4">
            <span className="font-label-md text-label-md text-on-surface-variant uppercase">
              Latency Mode
            </span>
            <select
              value={settings.latencyMode}
              onChange={(e) =>
                onChange({
                  ...settings,
                  latencyMode: e.target.value as StudioSettings['latencyMode'],
                })
              }
              className="bg-surface-container-lowest border border-outline-variant/40 rounded-lg px-3 py-1.5 font-label-md text-label-md text-on-surface focus:outline-none focus:border-primary"
            >
              <option value="Zero-Phase Precision">Zero-Phase Precision</option>
              <option value="Ultra-Low Latency">Ultra-Low Latency</option>
              <option value="Spectral High-Q">Spectral High-Q</option>
            </select>
          </label>

          <label className="flex items-center justify-between pt-2 border-t border-outline-variant/20 cursor-pointer">
            <span className="font-body-md text-body-md text-on-surface">
              GPU Spectral Acceleration
            </span>
            <input
              type="checkbox"
              checked={settings.gpuAccelerated}
              onChange={(e) =>
                onChange({ ...settings, gpuAccelerated: e.target.checked })
              }
              className="accent-primary-container w-4 h-4 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="font-body-md text-body-md text-on-surface">
              Auto-Normalize WAV Exports
            </span>
            <input
              type="checkbox"
              checked={settings.autoNormalizeExport}
              onChange={(e) =>
                onChange({ ...settings, autoNormalizeExport: e.target.checked })
              }
              className="accent-primary-container w-4 h-4 cursor-pointer"
            />
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-primary-container text-on-primary-container hover:bg-primary font-label-md text-label-md font-semibold transition-colors cursor-pointer"
          >
            Apply &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
}
