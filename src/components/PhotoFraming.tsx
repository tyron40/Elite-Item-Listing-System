import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, FlipHorizontal2, Minus, Plus, RotateCcw, RotateCw, Zap } from "lucide-react";

export const MAX_PRODUCT_PHOTOS = 6;
export const MAX_PHOTO_DETAILS = 500;
const MAX_PHOTO_LENGTH = 750_000;
export const DEFAULT_FRAMING = { zoom: 1, x: 0.5, y: 0.5, rotation: 0, mirrored: false };

export type PhotoFraming = typeof DEFAULT_FRAMING;

const MIN_PAN_ZOOM = 1.25;

export function movePhotoFraming(framing: PhotoFraming, dx: number, dy: number): PhotoFraming {
  return {
    ...framing,
    zoom: framing.zoom === 1 ? MIN_PAN_ZOOM : framing.zoom,
    x: Math.max(0, Math.min(1, framing.x + dx)),
    y: Math.max(0, Math.min(1, framing.y + dy)),
  };
}

export function dragPhotoFraming(framing: PhotoFraming, dx: number, dy: number, width: number, height: number) {
  const zoom = framing.zoom === 1 ? MIN_PAN_ZOOM : framing.zoom;
  return movePhotoFraming(framing, -dx / (width * (zoom - 1)), -dy / (height * (zoom - 1)));
}

export function cropPhoto(
  source: CanvasImageSource,
  width: number,
  height: number,
  { zoom, x, y, rotation, mirrored }: PhotoFraming = DEFAULT_FRAMING,
) {
  if (!width || !height) throw new Error("The image is still loading. Try again.");
  const sideways = rotation % 180 !== 0;
  const orientedWidth = sideways ? height : width;
  const orientedHeight = sideways ? width : height;
  const cropWidth = orientedWidth / zoom;
  const cropHeight = orientedHeight / zoom;
  const scale = Math.min(1, 1600 / Math.max(cropWidth, cropHeight));
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser couldn't prepare the photo.");

  for (const [size, quality] of [[1, 0.9], [1, 0.75], [0.75, 0.75], [0.5, 0.7]]) {
    canvas.width = Math.max(1, Math.round(cropWidth * scale * size));
    canvas.height = Math.max(1, Math.round(cropHeight * scale * size));
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(canvas.width / cropWidth, canvas.height / cropHeight);
    context.translate(-(orientedWidth - cropWidth) * x, -(orientedHeight - cropHeight) * y);
    if (mirrored) {
      context.translate(orientedWidth, 0);
      context.scale(-1, 1);
    }
    context.translate(orientedWidth / 2, orientedHeight / 2);
    context.rotate(rotation * Math.PI / 180);
    context.drawImage(source, -width / 2, -height / 2, width, height);
    const photo = canvas.toDataURL("image/jpeg", quality);
    if (photo.length <= MAX_PHOTO_LENGTH) return photo;
  }
  throw new Error("This photo is too large. Try a smaller image.");
}

export async function preparePhotoUpload(file: File) {
  if (file.size > 25_000_000) throw new Error("This file is over 25 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return cropPhoto(image, image.naturalWidth, image.naturalHeight);
  } catch (error) {
    if (error instanceof DOMException) throw new Error("Use an image format your browser can open, such as JPEG or PNG.");
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function preparePhotoSelection(files: File[], currentCount: number) {
  const remaining = Math.max(0, MAX_PRODUCT_PHOTOS - currentCount);
  const photos: string[] = [];
  const errors: string[] = [];
  for (const file of files.slice(0, remaining)) {
    try {
      photos.push(await preparePhotoUpload(file));
    } catch (error) {
      errors.push(`${file.name}: ${error instanceof Error ? error.message : "Couldn't open image."}`);
    }
  }
  if (files.length > remaining) {
    errors.push(`Up to ${MAX_PRODUCT_PHOTOS} photos fit in one lookup.`);
  }
  return { photos, error: errors.join(" ") };
}

export function FramedPreview({ ratio, framing, onFramingChange, disabled, children }: {
  ratio: number;
  framing: PhotoFraming;
  onFramingChange: (framing: PhotoFraming) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const drag = useRef<{ pointer: number; x: number; y: number; framing: PhotoFraming; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || !event.isPrimary || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, framing, moved: false };
    setDragging(true);
  };

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (disabled || !current || event.pointerId !== current.pointer) return;
    const x = event.clientX - current.x;
    const y = event.clientY - current.y;
    if (!current.moved && Math.hypot(x, y) < 5) return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    current.framing = dragPhotoFraming(current.framing, x, y, width, height);
    current.x = event.clientX;
    current.y = event.clientY;
    current.moved = true;
    onFramingChange(current.framing);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  };

  const sideways = framing.rotation % 180 !== 0;
  const displayedRatio = sideways ? 1 / ratio : ratio;
  return (
    <div className="flex justify-center overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
      <div
        className={`relative overflow-hidden ${disabled ? "" : `touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}`}
        aria-label="Camera preview. Drag to reposition the photo."
        style={{ width: `min(100%, ${displayedRatio * 36}vh)`, aspectRatio: displayedRatio }}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDragStart={event => event.preventDefault()}
        onContextMenu={event => { if (!disabled) event.preventDefault(); }}
      >
        <div className="absolute inset-0" style={{
          transform: `scale(${framing.zoom})`,
          transformOrigin: `${framing.x * 100}% ${framing.y * 100}%`,
        }}>
          <div className="absolute left-1/2 top-1/2" style={{
            width: sideways ? `${ratio * 100}%` : "100%",
            height: sideways ? `${100 / ratio}%` : "100%",
            transform: `translate(-50%, -50%) scaleX(${framing.mirrored ? -1 : 1}) rotate(${framing.rotation}deg)`,
          }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CameraImageControls({ framing, onChange, disabled, flash }: {
  framing: PhotoFraming;
  onChange: (framing: PhotoFraming) => void;
  disabled?: boolean;
  flash: { enabled: boolean; available: boolean; busy?: boolean; onToggle: () => void; hint?: ReactNode };
}) {
  const button = "flex h-9 items-center gap-1.5 rounded-md bg-gray-800 px-2 text-xs font-medium text-white hover:bg-gray-700 disabled:opacity-40";
  const rotate = (degrees: number) => onChange({ ...framing, rotation: (framing.rotation + degrees + 360) % 360, x: 0.5, y: 0.5 });
  return (
    <div className="my-2 flex flex-wrap gap-2" role="group" aria-label="Flash and photo orientation">
      <button type="button" className={button} aria-pressed={flash.enabled} disabled={disabled || !flash.available || flash.busy}
        onClick={flash.onToggle}><Zap size={15} /> Flash {flash.enabled ? "On" : "Off"}</button>
      <button type="button" className={button} aria-label="Rotate photo left" disabled={disabled}
        onClick={() => rotate(-90)}><RotateCcw size={15} /> Rotate left</button>
      <button type="button" className={button} aria-label="Rotate photo right" disabled={disabled}
        onClick={() => rotate(90)}><RotateCw size={15} /> Rotate right</button>
      <button type="button" className={button} aria-pressed={framing.mirrored} disabled={disabled}
        onClick={() => onChange({ ...framing, mirrored: !framing.mirrored, x: 1 - framing.x })}><FlipHorizontal2 size={15} /> Flip</button>
      {flash.hint && <p className="w-full text-xs text-gray-300">{flash.hint}</p>}
    </div>
  );
}

export function CameraZoomControls({ zoom, onZoom, disabled, settling, atMin, atMax }: {
  zoom: number;
  onZoom: (direction: -1 | 1) => void;
  disabled?: boolean;
  settling?: boolean;
  atMin?: boolean;
  atMax?: boolean;
}) {
  const button = "grid size-9 place-items-center rounded-md bg-gray-800 text-white hover:bg-gray-700 disabled:opacity-40";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-200" role="group" aria-label="Camera zoom">
      <span className="font-medium">Camera zoom</span>
      <button type="button" className={button} title="Zoom camera out" aria-label="Zoom camera out" disabled={disabled || atMin} onClick={() => onZoom(-1)}><Minus size={16} /></button>
      <output className="w-12 text-center tabular-nums">{Number(zoom.toFixed(2))}×</output>
      <button type="button" className={button} title="Zoom camera in" aria-label="Zoom camera in" disabled={disabled || atMax} onClick={() => onZoom(1)}><Plus size={16} /></button>
      {settling && <span role="status" className="text-xs text-gray-400">Adjusting focus…</span>}
    </div>
  );
}

export function FramingControls({ value, onChange, disabled }: {
  value: PhotoFraming;
  onChange: (value: PhotoFraming) => void;
  disabled?: boolean;
}) {
  const button = "flex h-9 min-w-9 items-center justify-center rounded-md bg-gray-800 px-2 text-gray-100 hover:bg-gray-700 disabled:opacity-40";
  const pan = (x: number, y: number) => onChange(movePhotoFraming(value, x, y));
  const zoom = (amount: number) => {
    const next = Math.max(1, Math.min(4, amount));
    onChange(next === 1 ? { ...value, zoom: 1, x: 0.5, y: 0.5 } : { ...value, zoom: next });
  };

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2" role="group" aria-label="Digital framing">
      <div className="flex items-center gap-1">
        <span className="text-xs text-gray-400">Digital framing</span>
        <button type="button" className={button} title="Zoom out" aria-label="Zoom out" disabled={disabled || value.zoom === 1} onClick={() => zoom(value.zoom - 0.25)}><Minus size={16} /></button>
        <output className="w-12 text-center text-sm tabular-nums text-gray-200" aria-label="Zoom level">{value.zoom}×</output>
        <button type="button" className={button} title="Zoom in" aria-label="Zoom in" disabled={disabled || value.zoom === 4} onClick={() => zoom(value.zoom + 0.25)}><Plus size={16} /></button>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" className={button} title="Pan left" aria-label="Pan left" disabled={disabled || value.x === 0} onClick={() => pan(-0.125, 0)}><ArrowLeft size={16} /></button>
        <button type="button" className={button} title="Pan up" aria-label="Pan up" disabled={disabled || value.y === 0} onClick={() => pan(0, -0.125)}><ArrowUp size={16} /></button>
        <button type="button" className={button} title="Pan down" aria-label="Pan down" disabled={disabled || value.y === 1} onClick={() => pan(0, 0.125)}><ArrowDown size={16} /></button>
        <button type="button" className={button} title="Pan right" aria-label="Pan right" disabled={disabled || value.x === 1} onClick={() => pan(0.125, 0)}><ArrowRight size={16} /></button>
        <button type="button" className={button + " text-xs"} disabled={disabled || value.zoom === 1} onClick={() => zoom(1)}>Reset</button>
      </div>
      <p className="w-full text-xs text-gray-400">Drag the preview or use the arrows to frame the photo.</p>
    </div>
  );
}
