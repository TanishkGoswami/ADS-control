import React, { useEffect, useState } from 'react';
import { Info, PlayCircle, X, Clock, Lightbulb } from 'lucide-react';
import { HELP_GUIDES, HelpGuideId, resolveHelpVideoSource } from '../lib/helpGuides';

interface HelpGuideButtonProps {
  guideId: HelpGuideId;
  className?: string;
}

export const HelpGuideButton: React.FC<HelpGuideButtonProps> = ({ guideId, className = '' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  const guide = HELP_GUIDES[guideId];
  const videoSource = resolveHelpVideoSource(guide?.videoUrl);

  useEffect(() => {
    if (!isOpen) return;
    setVideoFailed(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, guideId]);

  if (!guide) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[#6b7280] hover:text-[#0064e0] hover:bg-blue-50 transition-colors cursor-pointer ${className}`}
        title={`Watch quick guide: ${guide.title}`}
        aria-label={`Open guide for ${guide.title}`}
      >
        <Info className="w-4 h-4" />
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setIsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`help-guide-title-${guide.id}`}
        >
          <div
            className="bg-white border border-[#e5e7eb] rounded-xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-[#f3f4f6] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0064e0] flex items-center justify-center shrink-0">
                  <PlayCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      id={`help-guide-title-${guide.id}`}
                      className="text-sm font-semibold text-[#111827] truncate"
                    >
                      {guide.title}
                    </h2>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6b7280] bg-[#f3f4f6] px-2 py-0.5 rounded-full shrink-0">
                      <Clock className="w-3 h-3" />
                      {guide.duration}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-[#9ca3af] hover:text-[#111827] hover:bg-[#f3f4f6] rounded-lg transition-colors cursor-pointer"
                aria-label="Close guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              <p className="text-xs text-[#4b5563] leading-relaxed">{guide.summary}</p>

              {/* Video Area (Lazy-loaded only when modal is open) */}
              {videoSource && !videoFailed ? (
                <div className="w-full aspect-video rounded-lg overflow-hidden bg-slate-950 border border-[#e5e7eb]">
                  {videoSource.kind === 'iframe' ? (
                    <iframe
                      src={videoSource.src}
                      title={guide.title}
                      className="w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <video
                      src={videoSource.src}
                      autoPlay
                      controls
                      playsInline
                      preload="metadata"
                      onError={() => setVideoFailed(true)}
                      className="w-full h-full object-contain bg-black"
                    />
                  )}
                </div>
              ) : (
                <div className="w-full rounded-lg border border-dashed border-[#d1d5db] bg-[#f9fafb] py-7 px-4 text-center space-y-1.5">
                  <PlayCircle className="w-8 h-8 text-[#9ca3af] mx-auto" />
                  <div className="text-xs font-semibold text-[#374151]">
                    Short video walkthrough coming soon
                  </div>
                  <p className="text-[11px] text-[#6b7280]">
                    Follow the quick steps below in the meantime.
                  </p>
                </div>
              )}

              {/* Quick Steps */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111827]">Quick Steps</div>
                <ol className="space-y-2">
                  {guide.steps.map((step, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-xs text-[#374151] leading-relaxed"
                    >
                      <span className="w-5 h-5 rounded-full bg-blue-50 text-[#0064e0] font-semibold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {guide.tip && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-blue-50/70 border border-blue-100 text-xs text-[#1e40af]">
                  <Lightbulb className="w-4 h-4 text-[#0064e0] shrink-0 mt-0.5" />
                  <span>{guide.tip}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 bg-[#f9fafb] border-t border-[#f3f4f6] flex justify-end">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="h-8 px-4 rounded-lg bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-medium transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
