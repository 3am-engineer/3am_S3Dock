import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { call } from "./api";
import FileIcon from "./FileIcon";
type Source =
  | { rootId: string; relative: string }
  | { connectionId: string; bucket: string; key: string };
type Preview = {
  kind: "image" | "video" | "audio" | "pdf";
  url: string;
  local: boolean;
};
export default function FilePreview({
  source,
  name,
}: {
  source: Source;
  name: string;
}) {
  const [preview, setPreview] = useState<Preview | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const identity = JSON.stringify(source);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setError("");
    call<Preview>(
      "rootId" in source ? "local_preview" : "remote_preview",
      source,
    )
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [identity, retry]);
  const url = preview?.local ? convertFileSrc(preview.url) : preview?.url;
  return (
    <div className="media-preview">
      {error ? (
        <div className="preview-unavailable">
          <FileIcon object={{ name, isFolder: false }} size={44} />
          <p>{error}</p>
          <button className="button" onClick={() => setRetry((v) => v + 1)}>
            <RefreshCw size={14} />
            Retry preview
          </button>
        </div>
      ) : !preview ? (
        <div className="preview-unavailable">
          <LoaderCircle className="spin" />
          <p>Loading preview…</p>
        </div>
      ) : preview.kind === "pdf" ? (
        <PdfPreview key={identity + retry} data={preview.url} />
      ) : preview.kind === "image" ? (
        <img
          src={url}
          alt={name}
          onError={() => setError("This image could not be decoded.")}
        />
      ) : preview.kind === "video" ? (
        <>
          <video
            key={url}
            src={url}
            controls
            playsInline
            autoPlay
            muted
            preload="metadata"
            onError={() =>
              setError(
                "Video could not play. The codec may be unsupported or the preview link may have expired. Retry or download the original.",
              )
            }
          />
          <p className="media-caption">
            Streaming preview · starts muted · use the player to unmute or go
            fullscreen
          </p>
        </>
      ) : (
        <audio
          key={url}
          src={url}
          controls
          preload="metadata"
          onError={() =>
            setError("Audio could not play. Retry or download the original.")
          }
        />
      )}
    </div>
  );
}
function PdfPreview({ data }: { data: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<import("pdfjs-dist").PDFDocumentProxy | null>(
    null,
  );
  const [page, setPage] = useState(1),
    [zoom, setZoom] = useState(1),
    [error, setError] = useState(""),
    [rendering, setRendering] = useState(true);
  useEffect(() => {
    let cancelled = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    (async () => {
      const lib = await import("pdfjs-dist");
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      if (cancelled) return;
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      const bytes = Uint8Array.from(
        atob(data.slice(data.indexOf(",") + 1)),
        (c) => c.charCodeAt(0),
      );
      task = lib.getDocument({
        data: bytes,
        cMapUrl: "/pdfjs/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/pdfjs/standard_fonts/",
        wasmUrl: "/pdfjs/wasm/",
      });
      const document = await task.promise;
      if (!cancelled) setPdf(document);
    })().catch((e) => {
      if (!cancelled) {
        setError(String(e));
        setRendering(false);
      }
    });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [data]);
  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let cancelled = false;
    let task: import("pdfjs-dist").RenderTask | undefined;
    setRendering(true);
    setError("");
    pdf
      .getPage(page)
      .then((p) => {
        if (cancelled || !canvas.current) return;
        const target = canvas.current;
        const natural = p.getViewport({ scale: 1 });
        const width =
          Math.min(target.parentElement?.clientWidth || 580, 800) - 24;
        const viewport = p.getViewport({
          scale: Math.max(0.25, width / natural.width) * zoom,
        });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        target.width = Math.floor(viewport.width * ratio);
        target.height = Math.floor(viewport.height * ratio);
        target.style.width = `${viewport.width}px`;
        target.style.height = `${viewport.height}px`;
        task = p.render({
          canvas: target,
          viewport,
          transform: [ratio, 0, 0, ratio, 0, 0],
        });
        return task.promise;
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page, zoom]);
  return (
    <div className="pdf-preview">
      <div className="pdf-controls">
        <button
          className="icon-button"
          aria-label="Previous PDF page"
          disabled={page <= 1}
          onClick={() => setPage((v) => v - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        <span>
          Page {page} / {pdf?.numPages ?? "…"}
        </span>
        <button
          className="icon-button"
          aria-label="Next PDF page"
          disabled={!pdf || page >= pdf.numPages}
          onClick={() => setPage((v) => v + 1)}
        >
          <ChevronRight size={17} />
        </button>
        <button
          className="icon-button"
          aria-label="Zoom out PDF"
          disabled={zoom <= 0.5}
          onClick={() => setZoom((v) => v - 0.25)}
        >
          <ZoomOut size={17} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          className="icon-button"
          aria-label="Zoom in PDF"
          disabled={zoom >= 2}
          onClick={() => setZoom((v) => v + 0.25)}
        >
          <ZoomIn size={17} />
        </button>
      </div>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {rendering && (
        <p className="media-caption" role="status">
          Rendering PDF…
        </p>
      )}
      <div className="pdf-canvas">
        <canvas ref={canvas} aria-label={`PDF page ${page}`} />
      </div>
    </div>
  );
}
