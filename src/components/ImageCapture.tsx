import { useEffect, useRef, useState } from "react";
import { Camera, Check, ImagePlus, Loader2, RefreshCw, Usb, X } from "lucide-react";
import AndroidUsbCamera from "./AndroidUsbCamera";

interface ImageCaptureProps {
  onCapture: (imageData: string) => void;
  onClose: () => void;
}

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

export default function ImageCapture({ onCapture, onClose }: ImageCaptureProps) {
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [usbMode, setUsbMode] = useState(false);
  const [capturedViaUsb, setCapturedViaUsb] = useState(false);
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
    setStarting(true);
    setError(null);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is not available in this browser.");
      }

      const video: MediaTrackConstraints = deviceId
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

      const mediaStream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      if (request !== requestRef.current) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = mediaStream;
      setStream(mediaStream);
      const track = mediaStream.getVideoTracks()[0];
      const actualDevice = track?.getSettings().deviceId;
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

  const handleCapture = () => {
    const video = videoRef.current;
    const liveCanvas = previewMode === "compatible" ? previewRef.current : null;
    if (!video || !frameReady || greenFrame || streamRef.current?.getVideoTracks()[0]?.readyState !== "live") return;
    const canvas = document.createElement("canvas");
    canvas.width = liveCanvas?.width || video.videoWidth;
    canvas.height = liveCanvas?.height || video.videoHeight;
    if (!canvas.width || !canvas.height) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(liveCanvas || video, 0, 0);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    setCapturedImage(dataUrl);
    setCapturedViaUsb(false);
    stopCamera();
    setStream(null);
    setError(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCapturedImage(reader.result as string);
      setCapturedViaUsb(false);
      stopCamera();
      setStream(null);
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleConfirm = () => {
    if (!capturedImage) return;
    setUploading(true);
    onCapture(capturedImage);
  };

  const handleRetake = () => {
    setCapturedImage(null);
    if (capturedViaUsb) {
      setUsbMode(true);
      return;
    }
    void startCamera(selectedDeviceId, quality);
  };

  if (usbMode && !capturedImage) {
    return <AndroidUsbCamera
      onPhoto={(image) => {
        setCapturedImage(image);
        setCapturedViaUsb(true);
        setUsbMode(false);
        setError(null);
      }}
      onBack={() => {
        setUsbMode(false);
        setCapturedViaUsb(false);
        void startCamera(selectedDeviceId, quality);
      }}
      onClose={onClose}
    />;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-lg p-4">
        <div className="rounded-2xl bg-gray-900 p-4 shadow-2xl ring-1 ring-white/10">
          {/* Header */}
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <Camera className="h-5 w-5 text-emerald-400" />
              Identify by Photo
            </h2>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Camera / Preview area */}
          {capturedImage ? (
            <div className="relative overflow-hidden rounded-xl ring-1 ring-white/10">
              <img src={capturedImage} alt="Captured product" className="w-full" />
            </div>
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
              <div className="relative overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={previewMode === "compatible" ? "absolute inset-0 h-full w-full opacity-0 pointer-events-none" : "w-full object-contain"}
                  style={{ aspectRatio: "4/3" }}
                />
                {previewMode === "compatible" && <canvas ref={previewRef} className="w-full object-contain" style={{ aspectRatio: "4/3" }} />}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
                  <div className="flex h-full w-full flex-col items-center justify-center rounded-lg border-2 border-emerald-400/70 bg-black/10">
                    <div className="rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">Center the product here</div>
                  </div>
                </div>
              </div>
              {greenFrame && (
                <p role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
                  The camera is sending a solid green frame. If using DroidCam, exit and reopen its PC client, check that the phone preview is live, then select DroidCam Video and press Reconnect. Try Auto or 480p and switch Preview mode if needed.
                </p>
              )}
              <p className="mt-2 text-center text-xs text-gray-400">Use good lighting and keep the product inside the frame</p>
            </>
          )}

          {/* Action buttons */}
          {capturedImage ? (
            <div className="mt-3 flex gap-2">
              <button
                onClick={handleRetake}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gray-800 py-2.5 text-sm font-medium text-gray-300 transition hover:bg-gray-700"
              >
                <RefreshCw className="h-4 w-4" />
                Retake
              </button>
              <button
                onClick={handleConfirm}
                disabled={uploading}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Identifying...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    Identify Product
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="mt-3 flex gap-2">
              <button
                onClick={handleCapture}
                disabled={starting || !frameReady || greenFrame}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                Take Photo
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gray-800 py-2.5 text-sm font-medium text-gray-300 transition hover:bg-gray-700"
              >
                <ImagePlus className="h-4 w-4" />
                Upload Photo
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          )}

          {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
          <p className="mt-3 text-center text-xs text-gray-500">
            Take a clear photo of the product or its label/model number
          </p>
        </div>
      </div>
    </div>
  );
}
