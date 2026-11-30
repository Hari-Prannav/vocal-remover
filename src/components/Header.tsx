import type { StudioView } from '../types/studio';

interface HeaderProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  onOpenSettings: () => void;
  isAnalyzing: boolean;
}

export function Header({
  activeView,
  onSelectView,
  onOpenSettings,
  isAnalyzing,
}: HeaderProps) {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-surface-container-lowest/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.4)] border-b border-outline-variant/20">
      <div className="h-16 w-full px-4 md:px-6 flex items-center justify-between gap-4">
        {/* Left: Brand + Nav Switcher */}
        <div className="flex items-center gap-4 lg:gap-5">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-primary text-[22px]">
              graphic_eq
            </span>
            <div className="flex items-center gap-2">
              <span className="font-headline-sm text-headline-sm tracking-tight text-on-surface uppercase font-semibold">
                Across The Tracks
              </span>
              <span className="px-1.5 py-0.5 rounded bg-surface-container-high text-primary font-label-sm text-label-sm border border-outline-variant/40 tracking-wider">
                PRO DSP
              </span>
            </div>
          </div>

          <nav
            aria-label="Studio Mode"
            className="hidden md:flex items-center p-1 bg-surface-container-lowest rounded-xl border border-outline-variant/30 gap-1 ml-2 lg:ml-5"
          >
            <button
              type="button"
              onClick={() => onSelectView('vocal-remover')}
              aria-current={activeView === 'vocal-remover' ? 'page' : undefined}
              className={`px-4 py-1.5 font-label-md text-label-md transition-colors rounded-lg cursor-pointer ${
                activeView === 'vocal-remover'
                  ? 'bg-surface-container text-primary font-medium shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              Vocal Remover
            </button>
            <button
              type="button"
              onClick={() => onSelectView('splitter')}
              aria-current={activeView === 'splitter' ? 'page' : undefined}
              className={`px-4 py-1.5 font-label-md text-label-md transition-colors rounded-lg cursor-pointer ${
                activeView === 'splitter'
                  ? 'bg-surface-container text-primary font-medium shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              Splitter
            </button>
          </nav>
        </div>

        {/* Right: Status + Settings + User */}
        <div className="flex items-center gap-3">
          {/* Mobile mode toggle */}
          <div className="flex md:hidden items-center p-0.5 bg-surface-container rounded-lg border border-outline-variant/30">
            <button
              type="button"
              onClick={() => onSelectView('vocal-remover')}
              className={`px-2 py-1 rounded font-label-sm text-label-sm ${
                activeView === 'vocal-remover'
                  ? 'bg-surface-container-high text-primary'
                  : 'text-on-surface-variant'
              }`}
            >
              Remover
            </button>
            <button
              type="button"
              onClick={() => onSelectView('splitter')}
              className={`px-2 py-1 rounded font-label-sm text-label-sm ${
                activeView === 'splitter'
                  ? 'bg-surface-container-high text-primary'
                  : 'text-on-surface-variant'
              }`}
            >
              Splitter
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded bg-surface-container-low border border-outline-variant/20">
            <span
              className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                isAnalyzing ? 'bg-tertiary-container' : 'bg-primary-container'
              }`}
            />
            <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">
              {isAnalyzing ? 'Processing' : 'Online'}
            </span>
          </div>

          <button
            type="button"
            aria-label="DSP Settings"
            onClick={onOpenSettings}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">tune</span>
          </button>

          <div
            title="Studio Engineer"
            className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shadow-[0_0_10px_rgba(0,210,255,0.2)]"
          >
            <span className="material-symbols-outlined text-on-primary text-[18px]">
              person
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
