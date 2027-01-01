import React, { useEffect, useState, useRef, useCallback } from "react";
import {
  ZoomIn,
  ZoomOut,
  AlertCircle,
  RefreshCw,
  Maximize2,
} from "lucide-react";
import { api } from "../../lib/api";
import type { CVLanguageType, CVLayoutSchema } from "../../types";

interface CVLivePreviewProps {
  layoutSchema: CVLayoutSchema;
  jobOfferId?: string | null;
  language?: CVLanguageType;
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
  const [isCompiling, setIsCompiling] = useState(true);
  const [hasCompiledOnce, setHasCompiledOnce] = useState(false);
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
      setHasCompiledOnce(true);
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

  const handleFitToWidth = useCallback(() => {
    const container = previewContainerRef.current;
    if (!container) return;
    // Leave comfortable horizontal padding (p-6 = 48px) around the A4 page
    const availableWidth = container.clientWidth - 48;
    if (availableWidth <= 0) return;
    const fitted = Math.max(
      0.4,
      Math.min(2.0, Math.round((availableWidth / A4_WIDTH_PX) * 100) / 100)
    );
    setZoomScale(fitted);
  }, []);

  // Attach non-passive wheel listener ONLY while Ctrl/Meta is held
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;

    let isCtrlWheelAttached = false;

    const handleCtrlWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const step = 0.05;
        if (e.deltaY < 0) {
          setZoomScale((prev) =>
            Math.min(2.0, Math.round((prev + step) * 100) / 100)
          );
        } else if (e.deltaY > 0) {
          setZoomScale((prev) =>
            Math.max(0.4, Math.round((prev - step) * 100) / 100)
          );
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
      if (
        e.key === "Control" ||
        e.key === "Meta" ||
        (!e.ctrlKey && !e.metaKey)
      ) {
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
    if (
      !relatedTarget ||
      !previewContainerRef.current?.contains(relatedTarget)
    ) {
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

      {/* Enlarged, Comfortable Floating Zoom & Fit Widget in bottom-right corner */}
      <div
        className="absolute bottom-5 right-5 z-20 flex flex-col items-center bg-white/95 dark:bg-neutral-900/95 border border-slate-200/80 dark:border-transparent rounded-2xl shadow-lg dark:shadow-black/50 p-1.5 gap-1 select-none backdrop-blur-sm"
        title="Ctrl + kółko myszy = zoom"
      >
        <button
          type="button"
          onClick={() =>
            setZoomScale((s) =>
              Math.min(2.0, Math.round((s + 0.1) * 100) / 100)
            )
          }
          className="h-9 w-11 flex items-center justify-center text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-neutral-800 rounded-xl cursor-pointer transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          title="Przybliż (Ctrl + scroll w górę)"
          aria-label="Przybliż"
        >
          <ZoomIn className="h-5 w-5" />
        </button>

        <span className="text-xs font-mono px-1.5 py-0.5 text-slate-700 dark:text-neutral-200 select-none min-w-[48px] text-center font-bold">
          {Math.round(zoomScale * 100)}%
        </span>

        <button
          type="button"
          onClick={() =>
            setZoomScale((s) =>
              Math.max(0.4, Math.round((s - 0.1) * 100) / 100)
            )
          }
          className="h-9 w-11 flex items-center justify-center text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-neutral-800 rounded-xl cursor-pointer transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          title="Oddal (Ctrl + scroll w dół)"
          aria-label="Oddal"
        >
          <ZoomOut className="h-5 w-5" />
        </button>

        <div className="w-7 h-px bg-slate-200 dark:bg-neutral-800 my-0.5" />

        <button
          type="button"
          onClick={handleFitToWidth}
          className="h-9 w-11 flex flex-col items-center justify-center text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/50 rounded-xl cursor-pointer transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          title="Dopasuj szerokość kartki A4 do panelu"
          aria-label="Dopasuj do szerokości"
        >
          <Maximize2 className="h-4 w-4" />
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

          {svgPages.length === 0 && (isCompiling || !hasCompiledOnce) ? (
            <div className="py-24 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
              Inicjalizacja i kompilacja wektorowa Typst...
            </div>
          ) : svgPages.length === 0 ? (
            <div className="py-24 text-center text-sm text-slate-400 dark:text-neutral-500">
              Brak stron do wyświetlenia. Upewnij się, że wybrano aktywne
              sekcje.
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
                  <div className="absolute -bottom-5 left-1 text-[10px] text-slate-500 dark:text-neutral-400 font-mono select-none">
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
