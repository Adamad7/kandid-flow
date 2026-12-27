import React, { useEffect, useState, useRef } from "react";
import {
  ZoomIn,
  ZoomOut,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { api } from "../../lib/api";
import type { CVLayoutSchema } from "../../types";

interface CVLivePreviewProps {
  layoutSchema: CVLayoutSchema;
  jobOfferId?: string | null;
  language?: string;
  onExportPdf?: () => void;
  isExportingPdf?: boolean;
  onElementClick?: (targetId: string) => void;
}

const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.52;

const enhancePreviewSvg = (svg: string): string => {
  return svg.replace(
    /(<a\b[^>]*\b(?:href|xlink:href)="kf-target:[^"]*"[^>]*>\s*<rect\b)([^>]*?)width="([0-9.]+)"\s+height="([0-9.]+)"([^>]*?\/>\s*<\/a>)/gi,
    (_, prefix, mid, wStr, hStr, suffix) => {
      if (mid.includes('x="') || suffix.includes('x="')) {
        return `${prefix}${mid}width="${wStr}" height="${hStr}"${suffix}`;
      }
      const w = parseFloat(wStr);
      const h = parseFloat(hStr);
      const padX = 5;
      const padY = 3.5;
      return `${prefix}${mid}x="-${padX}" y="-${padY}" width="${(w + padX * 2).toFixed(2)}" height="${(h + padY * 2).toFixed(2)}" rx="4" ry="4"${suffix}`;
    }
  );
};

const CVLivePreviewComponent: React.FC<CVLivePreviewProps> = ({
  layoutSchema,
  jobOfferId,
  language = "pl",
  onElementClick,
}) => {
  const [svgPages, setSvgPages] = useState<string[]>([]);
  const [isCompiling, setIsCompiling] = useState(false);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(0.9);

  const previewContainerRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const currentHoverTargetRef = useRef<string | null>(null);
  const hoveredElementsRef = useRef<Element[]>([]);
  const isScrollingRef = useRef(false);

  const clearHovered = () => {
    if (hoveredElementsRef.current.length > 0) {
      hoveredElementsRef.current.forEach((el) => {
        el.classList.remove("kf-hovered", "typst-hover-active");
      });
      hoveredElementsRef.current = [];
    }
    currentHoverTargetRef.current = null;
  };

  // Clear hovered highlight when svg pages update
  useEffect(() => {
    clearHovered();
  }, [svgPages]);

  // Clean up hovered highlights on unmount
  useEffect(() => {
    return () => {
      clearHovered();
    };
  }, []);

  const triggerPreview = async () => {
    try {
      setIsCompiling(true);
      setCompileError(null);

      const res = await api.cv.preview({
        sections: layoutSchema.sections.map((s) => s.id),
        job_offer_id: jobOfferId,
        language: language,
        layout_schema: layoutSchema,
      });

      setSvgPages((res.svg_pages || []).map(enhancePreviewSvg));
    } catch {
      setCompileError(
        "Błąd kompilacji podglądu Typst. Sprawdź poprawność wprowadzonych danych."
      );
    } finally {
      setIsCompiling(false);
    }
  };

  // Debounced 400ms preview compilation
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      triggerPreview();
    }, 400);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [layoutSchema, jobOfferId, language]);

  // Attach non-passive wheel listener ONLY while Ctrl/Meta is held so normal
  // scrolling stays 100% compositor-threaded (even while editing inputs in the left pane).
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;

    let isCtrlWheelAttached = false;

    const handleCtrlWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const step = 0.05;
        if (e.deltaY < 0) {
          setZoomScale((prev) => Math.min(2.0, Math.round((prev + step) * 100) / 100));
        } else if (e.deltaY > 0) {
          setZoomScale((prev) => Math.max(0.4, Math.round((prev - step) * 100) / 100));
        }
      }
    };

    const attachCtrlWheel = () => {
      if (isCtrlWheelAttached) return;
      container.addEventListener("wheel", handleCtrlWheel, { passive: false });
      isCtrlWheelAttached = true;
    };

    const detachCtrlWheel = () => {
      if (!isCtrlWheelAttached) return;
      container.removeEventListener("wheel", handleCtrlWheel);
      isCtrlWheelAttached = false;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta" || e.ctrlKey || e.metaKey) {
        attachCtrlWheel();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta" || (!e.ctrlKey && !e.metaKey)) {
        detachCtrlWheel();
      }
    };

    const handlePointerEnter = (e: PointerEvent) => {
      if (e.ctrlKey || e.metaKey) {
        attachCtrlWheel();
      } else {
        detachCtrlWheel();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", detachCtrlWheel);
    container.addEventListener("pointerenter", handlePointerEnter);

    return () => {
      detachCtrlWheel();
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", detachCtrlWheel);
      container.removeEventListener("pointerenter", handlePointerEnter);
    };
  }, []);

  // Suspend SVG hover DOM queries and class mutations while actively scrolling
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;

    let scrollEndTimer: ReturnType<typeof setTimeout> | null = null;

    const handleScroll = () => {
      if (!isScrollingRef.current) {
        isScrollingRef.current = true;
        clearHovered();
      }
      if (scrollEndTimer !== null) {
        clearTimeout(scrollEndTimer);
      }
      scrollEndTimer = setTimeout(() => {
        isScrollingRef.current = false;
        scrollEndTimer = null;
      }, 120);
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (scrollEndTimer !== null) {
        clearTimeout(scrollEndTimer);
      }
    };
  }, []);

  const handlePreviewClick = (e: React.MouseEvent) => {
    const target = e.target as Element | null;
    if (!target) return;
    const link =
      target.closest('a[href^="kf-target:"], a[xlink\\:href^="kf-target:"]') ||
      target.closest("a");
    if (link) {
      const href =
        link.getAttribute("href") || link.getAttribute("xlink:href") || "";
      if (href.startsWith("kf-target:")) {
        e.preventDefault();
        const targetId = href.slice("kf-target:".length);
        if (targetId && onElementClick) {
          onElementClick(targetId);
        }
      }
    }
  };

  const handlePreviewMouseOver = (e: React.MouseEvent) => {
    if (isScrollingRef.current) return;
    const target = e.target as Element | null;
    if (!target) return;
    const link =
      target.closest('a[href^="kf-target:"], a[xlink\\:href^="kf-target:"]') ||
      target.closest("a");

    const href =
      link?.getAttribute("href") || link?.getAttribute("xlink:href") || null;
    const targetId = href && href.startsWith("kf-target:") ? href : null;

    if (link && targetId && !link.hasAttribute("title")) {
      link.setAttribute("title", "Kliknij, aby edytować");
    }

    if (currentHoverTargetRef.current !== targetId) {
      if (hoveredElementsRef.current.length > 0) {
        hoveredElementsRef.current.forEach((el) => {
          el.classList.remove("kf-hovered", "typst-hover-active");
        });
        hoveredElementsRef.current = [];
      }

      currentHoverTargetRef.current = targetId;

      if (targetId && previewContainerRef.current) {
        const safeTarget = targetId.replace(/["\\]/g, "\\$&");
        const matchingLinks = Array.from(
          previewContainerRef.current.querySelectorAll(
            `a[href="${safeTarget}"], a[xlink\\:href="${safeTarget}"]`
          )
        );
        matchingLinks.forEach((el) => {
          el.classList.add("kf-hovered", "typst-hover-active");
        });
        hoveredElementsRef.current = matchingLinks;
      }
    }
  };

  const handlePreviewMouseOut = (e: React.MouseEvent) => {
    const relatedTarget = e.relatedTarget as Node | null;
    if (!relatedTarget || !previewContainerRef.current?.contains(relatedTarget)) {
      clearHovered();
    }
  };

  return (
    <div className="relative flex flex-col h-full w-full bg-secondary/60 dark:bg-neutral-950 overflow-hidden [contain:layout_paint_style]">
      {/* Discreet compilation indicator */}
      {isCompiling && (
        <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 dark:bg-neutral-900/95 border border-slate-200/80 dark:border-transparent shadow-none text-xs font-semibold text-brand-600 dark:text-brand-400 select-none animate-pulse">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          <span>Kompilacja...</span>
        </div>
      )}

      {/* Floating vertical Zoom Controls in bottom-right corner */}
      <div
        className="absolute bottom-6 right-6 z-20 flex flex-col items-center bg-white/95 dark:bg-neutral-900/95 border border-slate-200/80 dark:border-transparent rounded-xl shadow-none p-1 gap-1 select-none"
        title="Ctrl + kółko myszy = zoom"
      >
        <button
          type="button"
          onClick={() => setZoomScale((s) => Math.max(0.4, Math.round((s - 0.1) * 100) / 100))}
          className="p-2 text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 rounded-lg cursor-pointer transition-colors"
          title="Oddal (Ctrl + scroll w dół)"
          aria-label="Oddal"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <span className="text-xs font-mono px-1 py-0.5 text-slate-600 dark:text-neutral-300 select-none min-w-[42px] text-center font-medium">
          {Math.round(zoomScale * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoomScale((s) => Math.min(2.0, Math.round((s + 0.1) * 100) / 100))}
          className="p-2 text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 rounded-lg cursor-pointer transition-colors"
          title="Przybliż (Ctrl + scroll w górę)"
          aria-label="Przybliż"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
      </div>

      {/* Pages Canvas */}
      <div
        ref={previewContainerRef}
        onClick={handlePreviewClick}
        onMouseOver={handlePreviewMouseOver}
        onMouseOut={handlePreviewMouseOut}
        onMouseLeave={clearHovered}
        className="flex-1 overflow-auto overscroll-contain p-6 [contain:layout_paint_style]"
      >
        <div className="min-w-full w-fit flex flex-col items-center gap-8 pb-8">
          {compileError && (
            <div className="w-full max-w-xl rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 p-3.5 text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{compileError}</span>
            </div>
          )}

          {svgPages.length === 0 && isCompiling ? (
            <div className="py-24 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
              Inicjalizacja i kompilacja wektorowa Typst...
            </div>
          ) : svgPages.length === 0 ? (
            <div className="py-24 text-center text-sm text-slate-400 dark:text-neutral-500">
              Brak stron do wyświetlenia. Upewnij się, że wybrano aktywne sekcje.
            </div>
          ) : (
            svgPages.map((pageSvg, idx) => {
              const scaledWidth = Math.round(A4_WIDTH_PX * zoomScale);
              const scaledHeight = Math.round(A4_HEIGHT_PX * zoomScale);

              return (
                <div
                  key={idx}
                  className="relative shrink-0 flex flex-col items-center select-text"
                >
                  <div
                    className="bg-white shadow-lg dark:shadow-2xl dark:shadow-black/70 rounded-sm overflow-hidden border border-slate-200/60 dark:border-transparent [contain:strict] [transform:translateZ(0)] [backface-visibility:hidden]"
                    style={{
                      width: `${scaledWidth}px`,
                      height: `${scaledHeight}px`,
                    }}
                  >
                    <div
                      className={
                        onElementClick
                          ? "cv-preview-page typst-page-svg w-full h-full select-text [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
                          : "cv-preview-page w-full h-full pointer-events-none select-none [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
                      }
                      dangerouslySetInnerHTML={{ __html: pageSvg }}
                    />
                  </div>
                  <div className="absolute -bottom-5 right-2 text-[10px] text-slate-400 dark:text-neutral-500 font-mono select-none">
                    Strona {idx + 1} z {svgPages.length}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const CVLivePreview = React.memo(CVLivePreviewComponent);
