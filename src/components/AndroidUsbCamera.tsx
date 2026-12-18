import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";

import { CameraImageControls, CameraZoomControls, cropPhoto, DEFAULT_FRAMING, FramedPreview, FramingControls } from "./PhotoFraming";

interface Phone { serial: string; model: string; status: string; sdk: number; usbVerified?: boolean }
interface Props {
  onPhoto: (dataUrl: string) => void;
  onBack: () => void;
  canCapture: boolean;
}

const base = "http://127.0.0.1:18765";
const headers = { "X-Elite-Camera": "1" };

async function bridge(path: string, body?: object, signal?: AbortSignal) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: signal || AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "USB camera companion returned an error.");
  }
  return response;
}

export default function AndroidUsbCamera({ onPhoto, onBack, canCapture }: Props) {
  const [phones, setPhones] = useState<Phone[]>([]);
  const [serial, setSerial] = useState("");
  const [detail, setDetail] = useState(true);
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [frameUrl, setFrameUrl] = useState("");
  const [framing, setFraming] = useState(DEFAULT_FRAMING);
  const [lensZoom, setLensZoom] = useState<number | null>(null);
  const [zoomLimit, setZoomLimit] = useState<"in" | "out" | null>(null);
  const [adjustingFocus, setAdjustingFocus] = useState(false);
  const [focusMessage, setFocusMessage] = useState("");
  const [flashAvailable, setFlashAvailable] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [flashBusy, setFlashBusy] = useState(false);
  const focusTimer = useRef(0);
  const [ratio, setRatio] = useState(4 / 3);
  const previewRef = useRef<HTMLImageElement>(null);
  const frameRef = useRef("");
  const active = useRef(false);
  const generation = useRef(0);

  const clearFrame = () => {
    if (frameRef.current) URL.revokeObjectURL(frameRef.current);
    frameRef.current = "";
    setFrameUrl("");
  };

  const stop = async () => {
    generation.current++;
    window.clearTimeout(focusTimer.current);
    setAdjustingFocus(false);
    setLensZoom(null);
    setFlashAvailable(false);
    setFlashOn(false);
    setFlashBusy(false);
    active.current = false;
    setRunning(false);
    clearFrame();
    await bridge("/stop", {}).catch(() => {});
  };

  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await bridge("/devices");
      const data = await res.json() as { devices: Phone[] };
      setPhones(data.devices);
      setSerial(previous => data.devices.some(d => d.serial === previous)
        ? previous
        : data.devices.find(d => d.status === "device" && d.usbVerified !== false && d.sdk >= 31)?.serial || "");
      if (!data.devices.length) setError("The companion is connected, but ADB sees no USB phone. Try a USB data cable, unlock the phone, enable USB debugging, and rescan.");
    } catch (error) {
      setPhones([]);
      setSerial("");
      setError(error instanceof TypeError
        ? "Cannot reach the Windows companion. Start it and allow local network access for Elite in Chrome or Edge."
        : error instanceof Error ? error.message : "USB detection failed.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void refresh();
    return () => {
      generation.current++;
      window.clearTimeout(focusTimer.current);
      if (active.current) void bridge("/stop", {}).catch(() => {});
      active.current = false;
      if (frameRef.current) URL.revokeObjectURL(frameRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!running) return;
    const abort = new AbortController();
    let timer = 0;
    const started = performance.now();
    let lastFrame = started;
    const poll = async () => {
      try {
        const response = await bridge("/frame", undefined, abort.signal);
        if (abort.signal.aborted) return;
        if (response.status !== 204) {
          const blob = await response.blob();
          if (abort.signal.aborted) return;
          const next = URL.createObjectURL(blob);
          const previous = frameRef.current;
          frameRef.current = next;
          setFrameUrl(next);
          if (previous) URL.revokeObjectURL(previous);
          lastFrame = performance.now();
          setError("");
        } else if (performance.now() - lastFrame > 25000) {
          throw new Error("No USB video received. Unlock the phone, check camera permission, then reconnect.");
        } else if (performance.now() - lastFrame > 4000 && frameRef.current) {
          clearFrame();
        }
        timer = window.setTimeout(() => void poll(), 100);
      } catch (err) {
        if (abort.signal.aborted) return;
        setError(err instanceof Error ? err.message : "USB camera disconnected.");
        void stop();
      }
    };
    void poll();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const start = async (lens = facing) => {
    setBusy(true);
    setError("");
    clearFrame();
    setFraming(DEFAULT_FRAMING);
    setFocusMessage("");
    setZoomLimit(null);
    const request = ++generation.current;
    active.current = true;
    try {
      const response = await bridge("/start", { serial, facing: lens, detail });
      const settings = await response.json() as { cameraZoom?: boolean; cameraFlash?: boolean };
      if (request !== generation.current) {
        void bridge("/stop", {}).catch(() => {});
        return;
      }
      setLensZoom(settings.cameraZoom ? 1 : null);
      setFlashAvailable(settings.cameraFlash === true);
      setRunning(true);
    } catch (err) {
      if (request === generation.current) {
        active.current = false;
        setError(err instanceof Error ? err.message : "Unable to start USB camera.");
      }
    } finally {
      if (request === generation.current) setBusy(false);
    }
  };

  const adjustZoom = async (step: -1 | 1) => {
    if (!running || adjustingFocus || flashBusy) return;
    const request = generation.current;
    const direction = step === 1 ? "in" : "out";
    setAdjustingFocus(true);
    setFocusMessage("");
    try {
      const response = await bridge("/zoom", { direction });
      const settings = await response.json() as { zoom: number; changed: boolean };
      if (request !== generation.current) return;
      setLensZoom(settings.zoom);
      setZoomLimit(settings.changed ? null : direction);
      focusTimer.current = window.setTimeout(() => setAdjustingFocus(false), 750);
    } catch {
      if (request !== generation.current) return;
      setAdjustingFocus(false);
      setFocusMessage("The phone didn't confirm a camera zoom change. Digital framing is available.");
    }
  };

  const toggleFlash = async () => {
    if (!running || !flashAvailable || flashBusy || adjustingFocus) return;
    const request = generation.current;
    setFlashBusy(true);
    setFocusMessage("");
    try {
      const response = await bridge("/torch", { enabled: !flashOn });
      const result = await response.json() as { enabled: boolean };
      if (request === generation.current) setFlashOn(result.enabled);
    } catch {
      if (request === generation.current) setFocusMessage("The phone couldn't change its flash. Check that the rear lens has a flash.");
    } finally {
      if (request === generation.current) setFlashBusy(false);
    }
  };

  const changeLens = async (lens: "back" | "front") => {
    setFacing(lens);
    if (!running) return;
    setBusy(true);
    const stopping = stop();
    const request = generation.current;
    await stopping;
    if (request === generation.current) await start(lens);
  };

  const capture = () => {
    const preview = previewRef.current;
    if (!canCapture || adjustingFocus || flashBusy || !running || !preview?.complete || !preview.naturalWidth) return;
    try {
      onPhoto(cropPhoto(preview, preview.naturalWidth, preview.naturalHeight, framing));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn't take the photo.");
    }
  };

  const selected = phones.find(p => p.serial === serial);
  return (
    <div>
        <h3 className="mb-2 text-sm font-semibold text-emerald-300">Android USB Camera</h3>
      <div className="mb-3 rounded-lg border border-gray-700 bg-gray-800/60 p-3 text-xs text-gray-300">
        <p className="mb-2 font-medium text-white">USB debugging • Android 12+ • Windows x64</p>
        <a href={import.meta.env.BASE_URL + "usb-camera/Elite-USB-Camera.zip?v=6"} download className="inline-block rounded-md bg-emerald-500 px-3 py-2 font-semibold text-white">Download Windows companion</a>
        <p className="mt-2 leading-relaxed">Extract the ZIP and run Start-Elite-USB-Camera.cmd. Setup runs automatically and the window closes when the background camera is ready. Connect your USB phone, approve debugging and allow local network access. Use Stop-Elite-USB-Camera.cmd to stop the companion.</p>
      </div>
      <div className="mb-2 flex gap-2">
        <select aria-label="Connected USB phone" value={serial} onChange={e => setSerial(e.target.value)} disabled={running || busy} className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-800 p-2 text-sm text-white">
          <option value="">Select USB phone</option>
          {phones.map(p => <option key={p.serial} value={p.serial}>{p.model} ({p.serial}) — {p.status === "unauthorized" ? "Approve USB debugging on phone" : p.status === "offline" ? "Offline — reconnect USB" : p.usbVerified === false ? "USB connection not verified" : p.sdk >= 31 ? "Ready" : p.sdk > 0 ? "Android 12+ required" : "Android version unavailable — rescan"}</option>)}
        </select>
        <button disabled={busy || running} onClick={() => void refresh()} className="rounded-lg bg-gray-800 px-3 text-gray-300 disabled:opacity-40" title="Rescan USB phones" aria-label="Rescan USB phones"><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /></button>
      </div>
      <div className="mb-3 flex gap-2">
        <select aria-label="Phone camera lens" value={facing} onChange={e => void changeLens(e.target.value as "back" | "front")} disabled={busy || adjustingFocus || flashBusy} className="flex-1 rounded-lg border border-gray-700 bg-gray-800 p-2 text-sm text-white"><option value="back">Rear camera</option><option value="front">Front camera</option></select>
        {running ? <button onClick={() => void stop()} className="rounded-lg bg-gray-700 px-4 text-sm text-white">Stop</button> : <button disabled={busy || !selected || selected.usbVerified === false || selected.sdk < 31 || selected.status !== "device"} onClick={() => void start()} className="rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Connecting…" : "Start camera"}</button>}
      </div>
      <label className="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-300">
        USB video quality
        <select value={detail ? "detail" : "compatibility"} onChange={event => setDetail(event.target.value === "detail")}
          disabled={running || busy} className="rounded-md border border-gray-700 bg-gray-800 p-1.5 text-white">
          <option value="detail">Higher detail</option>
          <option value="compatibility">Compatibility</option>
        </select>
      </label>
      <CameraImageControls framing={framing} onChange={setFraming} disabled={!frameUrl || !running}
        flash={{
          enabled: flashOn,
          available: flashAvailable,
          busy: flashBusy || adjustingFocus,
          onToggle: () => void toggleFlash(),
          hint: facing === "front" ? "Select Rear camera to use the phone's flash."
            : !running ? "Start the rear camera to use Flash."
            : !flashAvailable ? "Update the Windows companion using the download above, stop the old copy, and start the new one."
            : !frameUrl ? "Waiting for the rear camera preview."
            : undefined,
        }} />
      <FramedPreview ratio={ratio} framing={framing} onFramingChange={setFraming} disabled={!frameUrl || !running}>
        {frameUrl ? (
          <img ref={previewRef} src={frameUrl} alt="Live Android camera" className="h-full w-full object-contain"
            onLoad={event => setRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} />
        ) : (
          <div className="grid h-full place-items-center px-4 text-center text-sm text-gray-400">
            {running ? "Waiting for live USB camera…" : "Connect an Android phone to preview its camera."}
          </div>
        )}
      </FramedPreview>
      {lensZoom !== null && <CameraZoomControls zoom={lensZoom} onZoom={direction => void adjustZoom(direction)}
        disabled={!frameUrl || !running || adjustingFocus || flashBusy} settling={adjustingFocus}
        atMin={zoomLimit === "out"} atMax={zoomLimit === "in" || lensZoom >= 4} />}
      {focusMessage && <p role="status" className="mt-2 text-xs text-amber-300">{focusMessage}</p>}
      <FramingControls value={framing} onChange={setFraming} disabled={!frameUrl || !running} />
      {error && <p role="alert" className="mt-2 text-xs text-amber-300">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button onClick={onBack} className="flex-1 rounded-lg bg-gray-800 py-2.5 text-sm text-gray-300">Back to webcam</button>
        <button disabled={!canCapture || !frameUrl || !running || adjustingFocus || flashBusy} onClick={capture} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-white disabled:opacity-40"><Camera className="h-4 w-4" />Take Photo</button>
      </div>
    </div>
  );
}
