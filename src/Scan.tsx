import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { createPortal } from "react-dom";
import {
  X,
  Image as Photo,
  KeyRound,
  Camera,
  Flashlight,
  FlashlightOff,
} from "lucide-react";
import { t } from "./language";
function decode(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  w: number,
  h: number,
  limit: number,
  x = 0,
  y = 0,
) {
  const scale = Math.min(1, limit / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return (
    jsQR(
      c.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
    )?.data || ""
  );
}
export async function scan(file: File) {
  if (!file.size || file.size > 16000000) throw Error();
  const im = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    return (
      decode(canvas, im, im.width, im.height, 1200) ||
      (Math.max(im.width, im.height) > 1200
        ? decode(canvas, im, im.width, im.height, 2200)
        : "")
    );
  } finally {
    im.close();
  }
}
export function CameraScan({
  accept,
  onClose,
  onImage,
  onKey,
}: {
  accept: (raw: string) => void;
  onClose: () => void;
  onImage: () => void;
  onKey: () => void;
}) {
  const [live, start] = useState(true),
    [error, fail] = useState(false);
  const [ready, setReady] = useState(false),
    [torch, setTorch] = useState<boolean | null>(null);
  const modal = useRef<HTMLDialogElement>(null),
    focusArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = modal.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const video = useRef<HTMLVideoElement>(null),
    callback = useRef(accept);
  callback.current = accept;
  useEffect(() => {
    if (!live) return;
    setReady(false);
    setTorch(null);
    let closed = false,
      stream: MediaStream | undefined,
      timer: number | undefined;
    const v = video.current!,
      canvas = document.createElement("canvas");
    const stop = () => {
      closed = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      v.srcObject = null;
    };
    const hide = () => {
      if (document.hidden) {
        stop();
        start(false);
      }
    };
    const failed = () => {
      if (!closed) {
        stop();
        start(false);
        fail(true);
      }
    };
    function frame() {
      if (closed) return;
      try {
        if (v.readyState >= 2 && v.videoWidth && v.videoHeight) {
          const box = focusArea.current!.getBoundingClientRect(),
            view = v.getBoundingClientRect();
          const scale = Math.max(
            view.width / v.videoWidth,
            view.height / v.videoHeight,
          );
          if (!scale || !box.width) {
            timer = window.setTimeout(frame, 280);
            return;
          }
          const x =
            v.videoWidth / 2 + (box.left - view.left - view.width / 2) / scale;
          const y =
            v.videoHeight / 2 + (box.top - view.top - view.height / 2) / scale;
          const result = decode(
            canvas,
            v,
            box.width / scale,
            box.height / scale,
            900,
            x,
            y,
          );
          if (result) {
            stop();
            start(false);
            callback.current(result);
            return;
          }
        }
        timer = window.setTimeout(frame, 280);
      } catch {
        failed();
      }
    }
    async function begin() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (closed) {
          stop();
          return;
        }
        if (document.hidden) {
          stop();
          start(false);
          return;
        }
        v.srcObject = stream;
        stream.getVideoTracks()[0].onended = failed;
        await v.play();
        if (closed) return;
        setReady(true);
        const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as
          { torch?: boolean } | undefined;
        if (caps?.torch) setTorch(false);
        frame();
      } catch {
        failed();
      }
    }
    document.addEventListener("visibilitychange", hide);
    void begin();
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [live]);
  async function light() {
    const track = (
      video.current?.srcObject as MediaStream | null
    )?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: !torch } as MediaTrackConstraintSet],
      });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }
  return createPortal(
    <dialog
      ref={modal}
      className="pixCamera"
      aria-labelledby="pixTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {live && <video ref={video} muted playsInline />}
      <div className="captureArea" ref={focusArea}>
        <svg aria-hidden="true" viewBox="0 0 280 280">
          <path d="M4 52V26Q4 4 26 4H52 M228 4H254Q276 4 276 26V52 M276 228V254Q276 276 254 276H228 M52 276H26Q4 276 4 254V228" />
        </svg>
        {live && ready ? (
          <p className="alignPix">
            {t(
              "Enquadre o QR Code",
              "Align the QR code",
              "Encuadra el código QR",
            )}
          </p>
        ) : (
          <div className="cameraNotice" role="status">
            <Camera size={32} />
            <span>
              {live
                ? t("Abrindo câmera…", "Opening camera…", "Abriendo cámara…")
                : error
                  ? t(
                      "Permita o acesso à câmera ou use uma imagem.",
                      "Allow camera access or use an image.",
                      "Permite la cámara o usa una imagen.",
                    )
                  : t("Câmera pausada", "Camera paused", "Cámara en pausa")}
            </span>
            {!live && (
              <button
                type="button"
                onClick={() => {
                  fail(false);
                  start(true);
                }}
              >
                {t("Tentar novamente", "Try again", "Reintentar")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="captureBar">
        <button
          type="button"
          aria-label={t("Fechar câmera", "Close camera", "Cerrar cámara")}
          onClick={onClose}
        >
          <X />
        </button>
        <h2 id="pixTitle">{t("Escanear Pix", "Scan Pix", "Escanear Pix")}</h2>
        {live && torch !== null && (
          <button
            type="button"
            aria-pressed={torch}
            aria-label={t("Lanterna", "Flashlight", "Linterna")}
            onClick={light}
          >
            {torch ? <FlashlightOff /> : <Flashlight />}
          </button>
        )}
      </div>
      <div className="captureOptions">
        <button type="button" onClick={onImage}>
          <Photo />
          {t("Imagem", "Image", "Imagen")}
        </button>
        <button type="button" onClick={onKey}>
          <KeyRound />
          {t("Chave Pix", "Pix key", "Clave Pix")}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
