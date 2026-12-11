import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, Usb, X } from "lucide-react";

interface Phone { serial: string; model: string; status: string; sdk: number }
interface Props {
  onPhoto: (dataUrl: string) => void;
  onBack: () => void;
  onClose: () => void;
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

export default function AndroidUsbCamera({ onPhoto, onBack, onClose }: Props) {
  const [phones, setPhones] = useState<Phone[]>([]);
  const [serial, setSerial] = useState("");
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [frameUrl, setFrameUrl] = useState("");
  const latest = useRef<Blob | null>(null);
  const frameRef = useRef("");
  const active = useRef(false);
  const generation = useRef(0);

  const clearFrame = () => {
    latest.current = null;
    if (frameRef.current) URL.revokeObjectURL(frameRef.current);
    frameRef.current = "";
    setFrameUrl("");
  };

  const stop = async () => {
    generation.current++;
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
        : data.devices.find(d => d.status === "device" && d.sdk >= 31)?.serial || "");
      if (!data.devices.length) setError("No USB phones detected. Unlock your phone, enable USB debugging, approve the computer, and check the data cable.");
    } catch {
      setError("Cannot reach Elite USB Camera. Run the Windows companion and allow local network access in your browser.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void refresh();
    return () => {
      generation.current++;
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
          latest.current = blob;
          setFrameUrl(next);
          if (previous) URL.revokeObjectURL(previous);
          lastFrame = performance.now();
          setError("");
        } else if (performance.now() - lastFrame > 25000) {
          throw new Error("No USB video received. Unlock the phone, check camera permission, then reconnect.");
        } else if (performance.now() - lastFrame > 4000 && latest.current) {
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

  const start = async () => {
    setBusy(true);
    setError("");
    clearFrame();
    const request = ++generation.current;
    active.current = true;
    try {
      await bridge("/start", { serial, facing });
      if (request !== generation.current) {
        void bridge("/stop", {}).catch(() => {});
        return;
      }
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

  const capture = () => {
    const blob = latest.current;
    if (!blob) return;
    const reader = new FileReader();
    reader.onload = () => {
      void stop();
      onPhoto(reader.result as string);
    };
    reader.readAsDataURL(blob);
  };

  const selected = phones.find(p => p.serial === serial);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm">
      <div className="max-h-[95vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-gray-900 p-4 shadow-2xl ring-1 ring-white/10">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Usb className="h-5 w-5 text-emerald-400" />Android USB Camera</h2>
          <button onClick={onClose} aria-label="Close camera" className="rounded p-2 text-gray-400 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="mb-3 rounded-lg border border-gray-700 bg-gray-800/60 p-3 text-xs text-gray-300">
          <p className="mb-2 font-medium text-white">USB debugging • Android 12+ • Windows x64</p>
          <a href={import.meta.env.BASE_URL + "usb-camera/Elite-USB-Camera.zip?v=3"} download className="inline-block rounded-md bg-emerald-500 px-3 py-2 font-semibold text-white">Download Windows companion</a>
          <p className="mt-2 leading-relaxed">Extract the ZIP and run Start-Elite-USB-Camera.cmd. Setup runs automatically and the window closes when the background camera is ready. Connect your USB phone, approve debugging and allow local network access. Use Stop-Elite-USB-Camera.cmd to stop the companion.</p>
        </div>
        <div className="mb-2 flex gap-2">
          <select aria-label="Connected USB phone" value={serial} onChange={e => setSerial(e.target.value)} disabled={running || busy} className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-800 p-2 text-sm text-white">
            <option value="">Select USB phone</option>
            {phones.map(p => <option key={p.serial} value={p.serial}>{p.model} ({p.serial}) — {p.status === "device" ? p.sdk >= 31 ? "Ready" : "Android 12+ required" : p.status}</option>)}
          </select>
          <button disabled={busy || running} onClick={() => void refresh()} className="rounded-lg bg-gray-800 px-3 text-gray-300 disabled:opacity-40" title="Refresh USB phones"><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /></button>
        </div>
        <div className="mb-3 flex gap-2">
          <select aria-label="Phone camera lens" value={facing} onChange={e => setFacing(e.target.value as "back" | "front")} disabled={running || busy} className="flex-1 rounded-lg border border-gray-700 bg-gray-800 p-2 text-sm text-white"><option value="back">Rear camera</option><option value="front">Front camera</option></select>
          {running ? <button onClick={() => void stop()} className="rounded-lg bg-gray-700 px-4 text-sm text-white">Stop</button> : <button disabled={busy || !selected || selected.sdk < 31 || selected.status !== "device"} onClick={() => void start()} className="rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Connecting…" : "Start camera"}</button>}
        </div>
        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
          {frameUrl ? <img src={frameUrl} alt="Live Android camera" className="h-full w-full object-contain" /> : <p className="px-4 text-center text-sm text-gray-400">{running ? "Waiting for live USB camera…" : "Connect an Android phone to preview its camera."}</p>}
          {frameUrl && <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-emerald-300">● LIVE USB</span>}
        </div>
        {error && <p role="alert" className="mt-2 text-xs text-amber-300">{error}</p>}
        <div className="mt-3 flex gap-2">
          <button onClick={onBack} className="flex-1 rounded-lg bg-gray-800 py-2.5 text-sm text-gray-300">Back to webcam</button>
          <button disabled={!frameUrl || !running} onClick={capture} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-white disabled:opacity-40"><Camera className="h-4 w-4" />Take Photo</button>
        </div>
      </div>
    </div>
  );
}
