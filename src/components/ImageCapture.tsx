import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Camera, Check, ImagePlus, RefreshCw, Usb, X } from "lucide-react";
import AndroidUsbCamera from "./AndroidUsbCamera";
import { CameraImageControls, CameraZoomControls, cropPhoto, DEFAULT_FRAMING, FramedPreview, FramingControls, MAX_PHOTO_DETAILS, MAX_PRODUCT_PHOTOS, preparePhotoSelection } from "./PhotoFraming";

interface ImageCaptureProps {
  photos: string[];
  setPhotos: Dispatch<SetStateAction<string[]>>;
  details: string;
  onDetailsChange: (details: string) => void;
  onCapture: (photos: string[], details: string) => Promise<void>;
  onClose: () => void;
}

type CameraZoomRange = { min: number; max: number; step: number };
type LensCapabilities = MediaTrackCapabilities & { zoom?: CameraZoomRange; focusMode?: string[]; torch?: boolean };
type LensSettings = MediaTrackSettings & { zoom?: number; torch?: boolean };
type LensConstraints = MediaTrackConstraintSet & { zoom?: number | boolean; focusMode?: string; torch?: boolean };

type CameraQuality = "auto" | "480" | "720" | "1080";

const cameraSizes = {
  "480": { width: 640, height: 480 },
  "720": { width: 1280, height: 720 },
  "1080": { width: 1920, height: 1080 },
};

// A virtual webcam can return a solid green placeholder instead of real video.
// Only flag a near-uniform, strongly green frame to avoid rejecting green products.
function isGreenFrame(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let green = 0;
  let min = 255;
  let max = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (g > 65 && g > r + 45 && g > b + 45) green++;
    min = Math.min(min, g);
    max = Math.max(max, g);
  }
  return green / (width * height) > 0.985 && max - min < 25;
}

export default function ImageCapture({ photos, setPhotos, details, onDetailsChange, onCapture, onClose }: ImageCaptureProps) {
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [framing, setFraming] = useState(DEFAULT_FRAMING);
  const [cameraZoom, setCameraZoom] = useState<{ value: number; range: CameraZoomRange } | null>(null);
  const [adjustingFocus, setAdjustingFocus] = useState(false);
  const [flashAvailable, setFlashAvailable] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [flashBusy, setFlashBusy] = useState(false);
  const focusTimer = useRef(0);
  const [frameRatio, setFrameRatio] = useState(4 / 3);
  const [uploading, setUploading] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [usbMode, setUsbMode] = useState(false);
  const [quality, setQuality] = useState<CameraQuality>("auto");
  const [starting, setStarting] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [greenFrame, setGreenFrame] = useState(false);
  const [resolution, setResolution] = useState("");
  const [previewMode, setPreviewMode] = useState<"standard" | "compatible">("standard");
  const previewRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    requestRef.current++;
    window.clearTimeout(focusTimer.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const startCamera = async (deviceId = "", cameraQuality: CameraQuality = "auto") => {
    stopCamera();
    const request = requestRef.current;
    setStream(null);
    setFrameReady(false);
    setGreenFrame(false);
    setResolution("");
    setFraming(DEFAULT_FRAMING);
    setCameraZoom(null);
    setFlashAvailable(false);
    setFlashOn(false);
    setFlashBusy(false);
    setAdjustingFocus(false);
    setStarting(true);
    setError(null);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is not available in this browser.");
      }

      const video: MediaTrackConstraints & LensConstraints = deviceId
        ? { deviceId: { exact: deviceId } }
        : { facingMode: { ideal: "environment" } };

      // Auto leaves the resolution/frame rate up to the camera driver, which
      // is especially useful for DroidCam and other virtual webcams.
      if (cameraQuality !== "auto") {
        const size = cameraSizes[cameraQuality];
        video.width = { ideal: size.width };
        video.height = { ideal: size.height };
        video.frameRate = { ideal: 30 };
      }

      let mediaStream: MediaStream;
      const supportsZoom = (navigator.mediaDevices.getSupportedConstraints() as MediaTrackSupportedConstraints & { zoom?: boolean }).zoom;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: supportsZoom ? { ...video, zoom: true } as MediaTrackConstraints : video,
          audio: false,
        });
      } catch (error) {
        if (!supportsZoom || request !== requestRef.current ||
            !(error instanceof DOMException) || !["NotAllowedError", "OverconstrainedError"].includes(error.name)) throw error;
        mediaStream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }
      if (request !== requestRef.current) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = mediaStream;
      setStream(mediaStream);
      const track = mediaStream.getVideoTracks()[0];
      const actualDevice = track?.getSettings().deviceId;
      const lens = track?.getCapabilities?.() as LensCapabilities | undefined;
      setFlashAvailable(lens?.torch === true);
      if (track && lens?.zoom && lens.zoom.max > lens.zoom.min) {
        setCameraZoom({ value: (track.getSettings() as LensSettings).zoom ?? lens.zoom.min, range: lens.zoom });
      }
      if (track && lens?.focusMode?.includes("continuous")) {
        void track.applyConstraints({ ...track.getConstraints(), advanced: [
          { focusMode: "continuous" } as LensConstraints,
        ] }).catch(() => {});
      }
      if (/droidcam|virtual camera/i.test(track?.label || "")) setPreviewMode("compatible");
      if (actualDevice) setSelectedDeviceId(actualDevice);

      // A failure to enumerate cameras should not interrupt a working feed.
      try {
        const allDevices = await navigator.mediaDevices.enumerateDevices();
        if (request !== requestRef.current) return;
        const cams = allDevices.filter((d) => d.kind === "videoinput");
        setDevices(cams);
        setSelectedDeviceId(actualDevice || deviceId || cams.find((d) => d.label === track?.label)?.deviceId || "");
      } catch {
        // The current stream can still be used.
      }
    } catch (err) {
      if (request !== requestRef.current) return;
      const name = err instanceof Error ? err.name : "";
      setError(name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in your browser, then reconnect."
        : "Could not open this camera. Make sure DroidCam is running, close other camera apps, or select Auto / 480p and reconnect.");
      try {
        const allDevices = await navigator.mediaDevices.enumerateDevices();
        if (request === requestRef.current) setDevices(allDevices.filter((d) => d.kind === "videoinput"));
      } catch {
        // Upload remains available even without camera access.
      }
    } finally {
      if (request === requestRef.current) setStarting(false);
    }
  };

  useEffect(() => {
    void startCamera();
    return stopCamera;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return;
    setFrameReady(false);
    video.srcObject = stream;
    void video.play().catch(() => {
      if (video.srcObject === stream) setError("The preview could not start. Press Reconnect to try again.");
    });

    const sample = document.createElement("canvas");
    sample.width = 32;
    sample.height = 24;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    let sawFrame = false;
    let cancelled = false;
    let processing = false;
    const track = stream.getVideoTracks()[0];
    // Chromium's ImageCapture can retrieve frames directly from the track,
    // bypassing the normal video element rendering path.
    const DirectCapture = (window as unknown as {
      ImageCapture?: new (track: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> };
    }).ImageCapture;
    let directCapture: { grabFrame: () => Promise<ImageBitmap> } | undefined;
    if (previewMode === "compatible" && DirectCapture && track) {
      try { directCapture = new DirectCapture(track); } catch { /* fall back to video frames */ }
    }

    const inspect = async () => {
      if (cancelled || streamRef.current !== stream || processing) return;
      const ready = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.videoWidth > 0 && video.videoHeight > 0 &&
        track?.readyState === "live" && !track.muted;
      if (!ready) {
        setFrameReady(false);
        return;
      }
      processing = true;
      let bitmap: ImageBitmap | undefined;
      try {
        let source: CanvasImageSource = video;
        let width = video.videoWidth;
        let height = video.videoHeight;
        if (!ctx) return;
        ctx.drawImage(source, 0, 0, sample.width, sample.height);
        let green = isGreenFrame(ctx, sample.width, sample.height);
        // Only request direct frames when the ordinary decoded pixels are bad.
        // A working video-to-canvas path is cheaper and avoids driver contention.
        if (green && directCapture) {
          try {
            const pending = directCapture.grabFrame();
            let expired = false;
            let timer = 0;
            try {
              bitmap = await Promise.race([
                pending.then((frame) => {
                  if (expired) frame.close();
                  return frame;
                }),
                new Promise<never>((_, reject) => {
                  timer = window.setTimeout(() => {
                    expired = true;
                    reject(new Error("Direct camera frame timed out"));
                  }, 1500);
                }),
              ]);
            } finally {
              window.clearTimeout(timer);
            }
            if (cancelled || streamRef.current !== stream) return;
            ctx.drawImage(bitmap, 0, 0, sample.width, sample.height);
            if (!isGreenFrame(ctx, sample.width, sample.height)) {
              source = bitmap;
              width = bitmap.width;
              height = bitmap.height;
              green = false;
            }
          } catch {
            directCapture = undefined;
          }
        }
        if (cancelled || streamRef.current !== stream) return;
        if (previewMode === "compatible" && previewRef.current) {
          const canvas = previewRef.current;
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          canvas.getContext("2d")?.drawImage(source, 0, 0, width, height);
        }
        setGreenFrame(green);
        setFrameReady(true);
        setResolution(`${width} × ${height}`);
        setFrameRatio(width / height);
        if (!sawFrame) {
          sawFrame = true;
          setError((previous) => previous?.startsWith("No camera frames received") ? null : previous);
        }
      } catch {
        setFrameReady(false);
      } finally {
        bitmap?.close();
        processing = false;
      }
    };
    const poll = window.setInterval(() => void inspect(), previewMode === "compatible" ? 80 : 400);
    const timeout = window.setTimeout(() => {
      if (!sawFrame && !cancelled) {
        setError("No camera frames received. Start DroidCam on your phone and PC, then reconnect.");
      }
    }, 8000);
    void inspect();

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      window.clearTimeout(timeout);
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [stream, previewMode]);

  const adjustCameraZoom = async (direction: -1 | 1) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !cameraZoom || adjustingFocus || flashBusy) return;
    const request = requestRef.current;
    const { value, range } = cameraZoom;
    const step = range.step > 0 ? range.step : 0.01;
    const proposed = value + direction * Math.max(0.25, step);
    const snapped = range.min + Math.round((proposed - range.min) / step) * step;
    const zoom = Math.max(range.min, Math.min(range.max, Number(snapped.toFixed(5))));
    const lens = track.getCapabilities() as LensCapabilities;
    const mode = lens.focusMode?.includes("continuous") ? "continuous"
      : lens.focusMode?.includes("single-shot") ? "single-shot" : undefined;
    const constraints = track.getConstraints();
    setAdjustingFocus(true);
    try {
      await track.applyConstraints({ ...constraints, advanced: [
        { zoom } as LensConstraints,
        ...(mode ? [{ focusMode: mode } as LensConstraints] : []),
        ...(flashOn ? [{ torch: true } as LensConstraints] : []),
      ] });
      if (request !== requestRef.current) return;
      const applied = (track.getSettings() as LensSettings).zoom;
      if (applied === undefined || (Math.abs(applied - value) < 0.001 && Math.abs(zoom - value) >= 0.001)) {
        throw new Error("Camera zoom did not change.");
      }
      setCameraZoom({ value: applied, range });
      focusTimer.current = window.setTimeout(() => setAdjustingFocus(false), 650);
    } catch {
      if (request !== requestRef.current) return;
      setAdjustingFocus(false);
      setPhotoError("This camera didn't accept the zoom change. Digital framing is available.");
    }
  };

  const toggleFlash = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !flashAvailable || flashBusy || adjustingFocus) return;
    const request = requestRef.current;
    const next = !flashOn;
    const constraints = track.getConstraints();
    setFlashBusy(true);
    try {
      const advanced = (constraints.advanced ?? []).filter(item => !("torch" in item));
      await track.applyConstraints({ ...constraints, advanced: [...advanced, { torch: next } as LensConstraints] });
      if (request !== requestRef.current) return;
      const applied = (track.getSettings() as LensSettings).torch;
      if (applied !== next) throw new Error("Camera did not report the requested flash state.");
      setFlashOn(applied);
      setPhotoError("");
    } catch {
      if (request === requestRef.current) setPhotoError("The camera couldn't change its flash. Try the rear camera.");
    } finally {
      if (request === requestRef.current) setFlashBusy(false);
    }
  };

  const canAddPhoto = !uploading && !identifying && photos.length < MAX_PRODUCT_PHOTOS;

  const addPhoto = (photo: string) => {
    setPhotos(previous => previous.length < MAX_PRODUCT_PHOTOS ? [...previous, photo] : previous);
    setPhotoError("");
  };

  const handleCapture = () => {
    const video = videoRef.current;
    const canvas = previewMode === "compatible" ? previewRef.current : null;
    if (!canAddPhoto || adjustingFocus || flashBusy || !video || !frameReady || greenFrame ||
      streamRef.current?.getVideoTracks()[0]?.readyState !== "live") return;
    try {
      addPhoto(cropPhoto(canvas || video, canvas?.width || video.videoWidth,
        canvas?.height || video.videoHeight, framing));
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Couldn't take the photo.");
    }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || !canAddPhoto) return;
    setUploading(true);
    setPhotoError("");
    const selected = await preparePhotoSelection(files, photos.length);
    setPhotos(previous => [...previous, ...selected.photos].slice(0, MAX_PRODUCT_PHOTOS));
    setPhotoError(selected.error);
    setUploading(false);
  };

  const identifyProduct = async () => {
    setIdentifying(true);
    setPhotoError("");
    try {
      await onCapture(photos, details);
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Couldn't identify the item. Try another photo.");
    } finally {
      setIdentifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Identify by photo" className="max-h-[95vh] w-full max-w-xl overflow-y-auto rounded-2xl">
        <div className="rounded-2xl bg-gray-900 p-4 shadow-2xl ring-1 ring-white/10">
          {/* Header */}
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <Camera className="h-5 w-5 text-emerald-400" />
              Identify by Photo
            </h2>
            <button
              onClick={onClose}
              aria-label="Back to search with photos"
              disabled={identifying || uploading}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <label className="mb-3 block text-sm font-medium text-gray-200">
            Product details <span className="font-normal text-gray-400">(optional)</span>
            <textarea
              value={details.slice(0, MAX_PHOTO_DETAILS)}
              onChange={event => onDetailsChange(event.target.value)}
              maxLength={MAX_PHOTO_DETAILS}
              disabled={identifying}
              rows={2}
              placeholder="Brand, model number, label text, or anything the photos don't show"
              className="mt-1 block w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white placeholder:text-gray-400"
            />
          </label>

          {usbMode ? (
            <AndroidUsbCamera
              canCapture={canAddPhoto}
              onPhoto={addPhoto}
              onBack={() => {
                setUsbMode(false);
                void startCamera(selectedDeviceId, quality);
              }}
            />
          ) : (
            <>
              <button
                onClick={() => {
                  stopCamera();
                  setStream(null);
                  setStarting(false);
                  setError(null);
                  setUsbMode(true);
                }}
                className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                <Usb className="h-4 w-4" /> Android USB Camera (No DroidCam)
              </button>
              <div className="mb-3 space-y-2">
                <div className="flex gap-2">
                  <select
                    aria-label="Camera source"
                    value={selectedDeviceId}
                    onChange={(e) => {
                      setSelectedDeviceId(e.target.value);
                      void startCamera(e.target.value, quality);
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                  >
                    <option value="">Default camera</option>
                    {devices.filter((d) => d.deviceId).map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => void startCamera(selectedDeviceId, quality)}
                    disabled={starting}
                    className="flex items-center gap-1 rounded-lg bg-gray-800 px-2 text-xs text-gray-300 hover:text-white disabled:opacity-50"
                    title="Reconnect camera"
                  >
                    <RefreshCw className={`h-4 w-4 ${starting ? "animate-spin" : ""}`} />
                    Reconnect
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="photo-camera-quality" className="text-xs text-gray-400">Video quality</label>
                  <select
                    id="photo-camera-quality"
                    value={quality}
                    onChange={(e) => {
                      const nextQuality = e.target.value as CameraQuality;
                      setQuality(nextQuality);
                      void startCamera(selectedDeviceId, nextQuality);
                    }}
                    className="rounded-lg border border-gray-700 bg-gray-800 px-2 py-1 text-xs text-white"
                  >
                    <option value="auto">Auto (compatibility)</option>
                    <option value="480">480p</option>
                    <option value="720">720p</option>
                    <option value="1080">1080p</option>
                  </select>
                  <span className="ml-auto text-xs text-gray-400">{resolution || (starting ? "Connecting..." : "Waiting for video")}</span>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="photo-preview-mode" className="text-xs text-gray-400">Preview mode</label>
                  <select
                    id="photo-preview-mode"
                    value={previewMode}
                    onChange={(e) => {
                      setFrameReady(false);
                      setGreenFrame(false);
                      setPreviewMode(e.target.value as "standard" | "compatible");
                    }}
                    className="rounded-lg border border-gray-700 bg-gray-800 px-2 py-1 text-xs text-white"
                  >
                    <option value="standard">Standard video</option>
                    <option value="compatible">Compatibility (DroidCam)</option>
                  </select>
                </div>
              </div>
              <CameraImageControls framing={framing} onChange={setFraming} disabled={!frameReady || greenFrame}
                flash={{
                  enabled: flashOn,
                  available: flashAvailable,
                  busy: flashBusy || adjustingFocus,
                  onToggle: () => void toggleFlash(),
                  hint: !frameReady || greenFrame
                    ? "Flash becomes available when a supported camera is live."
                    : !flashAvailable
                      ? "This camera doesn't expose a flash to the browser. Try your phone's rear camera or Android USB Camera."
                      : undefined,
                }} />
              <FramedPreview ratio={frameRatio} framing={framing} onFramingChange={setFraming} disabled={!frameReady || greenFrame}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={previewMode === "compatible" ? "absolute inset-0 h-full w-full opacity-0 pointer-events-none" : "h-full w-full object-contain"}
                />
                {previewMode === "compatible" && <canvas ref={previewRef} className="h-full w-full object-contain" />}
              </FramedPreview>
              {cameraZoom && <CameraZoomControls zoom={cameraZoom.value} onZoom={direction => void adjustCameraZoom(direction)}
                disabled={!frameReady || greenFrame || adjustingFocus || flashBusy} settling={adjustingFocus}
                atMin={cameraZoom.value <= cameraZoom.range.min} atMax={cameraZoom.value >= cameraZoom.range.max} />}
              <FramingControls value={framing} onChange={setFraming} disabled={!frameReady || greenFrame} />
              {greenFrame && (
                <p role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
                  The camera is sending a solid green frame. If using DroidCam, exit and reopen its PC client, check that the phone preview is live, then select DroidCam Video and press Reconnect. Try Auto or 480p and switch Preview mode if needed.
                </p>
              )}
              <button
                type="button"
                onClick={handleCapture}
                disabled={!canAddPhoto || starting || adjustingFocus || flashBusy || !frameReady || greenFrame}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-gray-800 py-2.5 text-sm font-semibold text-white hover:bg-gray-700 disabled:opacity-40"
              >
                <Camera className="h-4 w-4" /> Take Photo
              </button>
            </>
          )}

          <section className="mt-4 border-t border-gray-700 pt-3" aria-label="Photos for this lookup">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-white" aria-live="polite">{photos.length} / {MAX_PRODUCT_PHOTOS} photos</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={!canAddPhoto}
                className="flex items-center gap-2 rounded-lg bg-gray-800 px-3 py-2 text-sm text-white hover:bg-gray-700 disabled:opacity-40"
              >
                <ImagePlus className="h-4 w-4" /> {uploading ? "Preparing photos…" : "Upload Photos"}
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileUpload} className="hidden" />
            </div>
            <p className="mt-1 text-xs text-gray-400">Show the whole item. Extra angles or a label can help narrow the match.</p>
            {photos.length > 0 && (
              <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {photos.map((photo, index) => (
                  <li key={index} className="relative aspect-square overflow-hidden rounded-md bg-gray-800">
                    <img src={photo} alt={`Product photo ${index + 1}`} className="h-full w-full object-contain" />
                    <button
                      type="button"
                      aria-label={`Remove photo ${index + 1}`}
                      title={`Remove photo ${index + 1}`}
                      disabled={identifying}
                      onClick={() => setPhotos(previous => previous.filter((_, i) => i !== index))}
                      className="absolute right-1 top-1 rounded-md bg-black/75 p-1 text-white hover:bg-red-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {photoError && <p role="alert" className="mt-2 text-sm text-red-400">{photoError}</p>}
            <button type="button" onClick={onClose} disabled={uploading || identifying}
              className="mt-3 w-full rounded-lg border border-gray-600 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
              Back to Search
            </button>
            <button
              type="button"
              onClick={() => void identifyProduct()}
              disabled={!photos.length || uploading || identifying}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-40"
            >
              <Check className="h-4 w-4" /> {identifying ? "Checking photos and listings…" : "Search with Photos"}
            </button>
          </section>
          {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}
