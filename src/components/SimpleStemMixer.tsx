import type { CSSProperties } from 'react';
import { formatTimecode } from '../audio/stemEngine';

export interface SimpleStemLane {
  id: string;
  label: string;
  sublabel?: string;
  gain: number; // 0..100
  muted: boolean;
  peaks: number[];
  accentHex: string;
  onGainChange: (gain: number) => void;
  onToggleMute: () => void;
}

interface SimpleStemMixerProps {
  lanes: SimpleStemLane[];
  durationSeconds: number;
  currentTime: number;
  isPlaying: boolean;
  pitchSemitones: number;
  tempo: number;
  exportOptions: Array<{ value: string; label: string }>;
  selectedExport: string;
  isExporting: boolean;
  onSelectExport: (value: string) => void;
  onDownload: () => Promise<void>;
  onSeek: (seconds: number) => void;
  onTogglePlay: () => Promise<void>;
  onSkipBy: (delta: number) => void;
  onPitchChange: (semitones: number) => void;
  onTempoChange: (tempo: number) => void;
}

export function SimpleStemMixer({
  lanes,
  durationSeconds,
  currentTime,
  isPlaying,
  pitchSemitones,
  tempo,
  exportOptions,
  selectedExport,
  isExporting,
  onSelectExport,
  onDownload,
  onSeek,
  onTogglePlay,
  onSkipBy,
  onPitchChange,
  onTempoChange,
}: SimpleStemMixerProps) {
  const progressRatio =
    durationSeconds > 0
      ? Math.max(0, Math.min(1, currentTime / durationSeconds))
      : 0;
  const playheadPct = `${(progressRatio * 100).toFixed(2)}%`;

  const rulerTicks = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((ratio) => ({
    left: `${ratio * 100}%`,
    label: formatTimecode(ratio * durationSeconds, false),
  }));

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * durationSeconds);
  };

  const laneHeightClass = lanes.length <= 2 ? 'h-28 md:h-32' : 'h-20 md:h-22';

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Main Unified Mixer Card */}
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/25 p-4 md:p-5 shadow-xl">
        <div className="flex flex-col md:flex-row items-stretch gap-4">
          {/* Left Column: Simple Speaker + Label + Percentage + Volume Slider Cards */}
          <div className="w-full md:w-64 lg:w-72 shrink-0 flex flex-col justify-between gap-2.5">
            {lanes.map((lane) => {
              const displayGain = lane.muted ? 0 : lane.gain;
              const sliderBg = `linear-gradient(to right, ${lane.accentHex} ${displayGain}%, #2a292e ${displayGain}%)`;

              return (
                <div
                  key={lane.id}
                  className={`flex-1 rounded-xl bg-surface-container border border-outline-variant/20 px-4 py-3 flex flex-col justify-center gap-2.5 ${laneHeightClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={lane.onToggleMute}
                      title={lane.muted ? `Unmute ${lane.label}` : `Mute ${lane.label}`}
                      className="flex items-center gap-2 text-on-surface hover:text-primary transition-colors cursor-pointer"
                    >
                      <span
                        className="material-symbols-outlined text-[19px]"
                        style={{
                          color: lane.muted ? '#859399' : lane.accentHex,
                        }}
                      >
                        {lane.muted || lane.gain === 0 ? 'volume_off' : 'volume_up'}
                      </span>
                      <span className="font-body-md text-body-md font-medium text-on-surface">
                        {lane.label}
                      </span>
                      {lane.sublabel && (
                        <span className="font-label-sm text-label-sm text-on-surface-variant/70">
                          {lane.sublabel}
                        </span>
                      )}
                    </button>

                    <span className="font-label-md text-label-md text-on-surface-variant">
                      {displayGain}%
                    </span>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={displayGain}
                    onChange={(e) => lane.onGainChange(Number(e.target.value))}
                    style={
                      {
                        '--slider-track': sliderBg,
                        '--slider-thumb': '#f4f4f7',
                        '--slider-glow': `${lane.accentHex}66`,
                      } as CSSProperties
                    }
                    className="w-full daw-slider"
                    aria-label={`${lane.label} volume`}
                  />
                </div>
              );
            })}
          </div>

          {/* Right Column: Synchronized Stacked Mirrored Waveforms + Playhead + Time Ruler */}
          <div
            onClick={handleScrub}
            title="Click anywhere on waveform to seek"
            className="flex-1 bg-surface-container-lowest rounded-xl border border-outline-variant/20 relative overflow-hidden flex flex-col cursor-pointer select-none"
          >
            {/* Continuous vertical red/coral playhead + floating timecode badge */}
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-[#ff3b5c] z-30 pointer-events-none shadow-[0_0_10px_rgba(255,59,92,0.7)]"
              style={{ left: playheadPct }}
            >
              <div className="absolute top-1.5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-surface-container-high border border-outline-variant/40 font-label-sm text-label-sm text-on-surface whitespace-nowrap shadow-md">
                {formatTimecode(currentTime, false)}
              </div>
            </div>

            {/* Stacked Waveform Lanes */}
            <div className="flex-1 flex flex-col">
              {lanes.map((lane, laneIdx) => {
                const isMuted = lane.muted || lane.gain === 0;
                return (
                  <div
                    key={lane.id}
                    className={`relative flex items-center px-1 ${laneHeightClass} ${
                      laneIdx < lanes.length - 1 ? 'border-b border-outline-variant/15' : ''
                    }`}
                    style={{
                      opacity: isMuted ? 0.25 : Math.max(0.35, lane.gain / 100),
                    }}
                  >
                    {/* Center zero-line */}
                    <div
                      className="absolute left-0 right-0 top-1/2 h-px pointer-events-none opacity-30"
                      style={{ backgroundColor: lane.accentHex }}
                    />

                    {/* Mirrored Waveform Bars */}
                    <div className="w-full h-[80%] flex items-center gap-[2px] relative z-10">
                      {lane.peaks.map((height, idx) => {
                        const barRatio = idx / lane.peaks.length;
                        const played = barRatio <= progressRatio;
                        return (
                          <div
                            key={idx}
                            style={{
                              height: `${height}%`,
                              backgroundColor: lane.accentHex,
                              opacity: played ? 1 : 0.48,
                            }}
                            className="flex-1 rounded-full transition-opacity duration-100"
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Time Ruler */}
            <div className="relative h-6 border-t border-outline-variant/15 bg-surface-container-lowest/90 pointer-events-none">
              {rulerTicks.map((tick) => (
                <div
                  key={tick.left}
                  style={{ left: tick.left }}
                  className="absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center justify-center"
                >
                  <div className="w-px h-1.5 bg-outline-variant/50 mb-0.5" />
                  <span className="font-label-sm text-label-sm text-on-surface-variant/70">
                    {tick.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Pitch & Speed/Tempo Cards (matching reference simple controls) */}
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <div className="w-full sm:w-72 rounded-xl bg-surface-container border border-outline-variant/20 px-4 py-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => onPitchChange(0)}
              title="Reset Pitch to 0"
              className="flex items-center gap-2 text-on-surface hover:text-primary transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px] text-secondary">
                music_note
              </span>
              <span className="font-body-md text-body-md font-medium">Pitch</span>
            </button>
            <span className="font-label-md text-label-md text-on-surface">
              {pitchSemitones >= 0 ? `+${pitchSemitones}` : pitchSemitones}
            </span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={pitchSemitones}
            onChange={(e) => onPitchChange(Number(e.target.value))}
            style={
              {
                '--slider-track': `linear-gradient(to right, #8b5cf6 ${((pitchSemitones + 12) / 24) * 100}%, #2a292e ${((pitchSemitones + 12) / 24) * 100}%)`,
                '--slider-thumb': '#f4f4f7',
                '--slider-glow': 'rgba(139, 92, 246, 0.5)',
              } as CSSProperties
            }
            className="w-full daw-slider"
            aria-label="Pitch shift in semitones"
          />
        </div>

        <div className="w-full sm:w-72 rounded-xl bg-surface-container border border-outline-variant/20 px-4 py-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => onTempoChange(1)}
              title="Reset Speed/Tempo to 1.00x"
              className="flex items-center gap-2 text-on-surface hover:text-primary transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px] text-primary">
                speed
              </span>
              <span className="font-body-md text-body-md font-medium">Speed/Tempo</span>
            </button>
            <span className="font-label-md text-label-md text-on-surface">
              {tempo.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={1.5}
            step={0.05}
            value={tempo}
            onChange={(e) => onTempoChange(Number(e.target.value))}
            style={
              {
                '--slider-track': `linear-gradient(to right, #00d2ff ${((tempo - 0.5) / 1.0) * 100}%, #2a292e ${((tempo - 0.5) / 1.0) * 100}%)`,
                '--slider-thumb': '#f4f4f7',
                '--slider-glow': 'rgba(0, 210, 255, 0.5)',
              } as CSSProperties
            }
            className="w-full daw-slider"
            aria-label="Speed and tempo"
          />
        </div>
      </div>

      {/* Simple Transport & Download Bar */}
      <div className="sticky bottom-4 z-40 rounded-xl bg-surface-container-lowest/95 backdrop-blur-xl border border-outline-variant/25 px-5 py-3 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="hidden md:flex items-center gap-2 font-label-md text-label-md text-on-surface-variant">
          <span className="text-primary">{formatTimecode(currentTime, false)}</span>
          <span>/</span>
          <span>{formatTimecode(durationSeconds, false)}</span>
        </div>

        {/* Center Transport: Rewind / Play-Pause / Forward */}
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => onSkipBy(-10)}
            title="Rewind 10s"
            className="w-10 h-10 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[22px]">fast_rewind</span>
          </button>

          <button
            type="button"
            onClick={() => void onTogglePlay()}
            title={isPlaying ? 'Pause' : 'Play'}
            className="w-12 h-12 rounded-full bg-on-surface text-surface hover:bg-primary transition-all active:scale-95 flex items-center justify-center shadow-[0_0_18px_rgba(0,210,255,0.25)] cursor-pointer"
          >
            <span
              className="material-symbols-outlined text-[28px]"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              {isPlaying ? 'pause' : 'play_arrow'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSkipBy(10)}
            title="Forward 10s"
            className="w-10 h-10 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[22px]">fast_forward</span>
          </button>
        </div>

        {/* Right: Simple Export Selector + Download Button */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
          <select
            value={selectedExport}
            onChange={(e) => onSelectExport(e.target.value)}
            aria-label="Export stem selection"
            className="bg-surface-container border border-outline-variant/40 rounded-lg px-3 py-2 font-label-md text-label-md text-on-surface focus:outline-none focus:border-primary cursor-pointer"
          >
            {exportOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isExporting}
            onClick={() => void onDownload()}
            className="px-5 py-2 rounded-lg bg-secondary-container hover:bg-secondary hover:text-on-secondary text-on-secondary-container font-label-md text-label-md font-semibold flex items-center gap-1.5 transition-all active:scale-95 shadow-[0_0_16px_rgba(87,27,193,0.4)] cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>{isExporting ? 'Exporting...' : 'Download'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
