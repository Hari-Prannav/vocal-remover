interface FooterProps {
  sampleRate: number;
  isAnalyzing: boolean;
}

export function Footer({ sampleRate, isAnalyzing }: FooterProps) {
  return (
    <footer className="w-full bg-surface-container-lowest border-t border-outline-variant/20 mt-auto">
      <div className="h-12 w-full px-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-on-surface-variant text-[16px]">
            file_download_done
          </span>
          <span className="font-label-sm text-label-sm text-on-surface-variant">
            Across The Tracks Audio Engine • Studio Edition
          </span>
          <span className="hidden md:inline text-outline-variant">·</span>
          <span className="hidden md:inline font-label-sm text-label-sm text-on-surface-variant/70">
            {(sampleRate / 1000).toFixed(1)} kHz / 32-BIT FLOAT
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isAnalyzing ? 'bg-tertiary-container animate-ping' : 'bg-primary'
            }`}
          />
          <span className="font-label-sm text-label-sm text-primary tracking-wider uppercase">
            {isAnalyzing ? 'ISOLATING STEMS' : 'SYSTEM READY'}
          </span>
        </div>
      </div>
    </footer>
  );
}
