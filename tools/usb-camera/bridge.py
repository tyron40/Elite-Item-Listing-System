"""Elite Item Listing local, USB-only camera bridge (Windows x64)."""
import hashlib
import io
import json
import os
import pathlib
import platform
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parent
TOOLS = pathlib.Path(os.environ.get("ELITE_CAMERA_TOOLS", str(ROOT / "tools")))
VERSION = "4.0"
ASSET = "scrcpy-win64-v4.0.zip"
DIGEST = "75dbeb5b00e6f64292f26f70900ae55ca397786bdfb0b9bbeb481a0549047457"
FFMPEG_WHEEL = "https://files.pythonhosted.org/packages/2c/c6/fa760e12a2483469e2bf5058c5faff664acf66cadb4df2ad6205b016a73d/imageio_ffmpeg-0.6.0-py3-none-win_amd64.whl"
FFMPEG_DIGEST = "02fa47c83703c37df6bfe4896aab339013f62bf02c5ebf2dce6da56af04ffc0a"
HOST, PORT = "127.0.0.1", 18765
ORIGINS = {"https://eliteitemlisting.pages.dev", "https://tyron40.github.io"}
CREATE_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)

def allowed_origin(origin):
    return origin in ORIGINS or bool(re.fullmatch(r"https://[a-z0-9-]+\.eliteitemlisting\.pages\.dev", origin or ""))

def verified_download(url, digest):
    with urllib.request.urlopen(url, timeout=120) as response:
        archive = response.read()
    if hashlib.sha256(archive).hexdigest() != digest:
        raise RuntimeError("Download checksum failed: " + url)
    return archive

def install_tools():
    if platform.system() != "Windows" or platform.machine().lower() not in ("amd64", "x86_64"):
        raise RuntimeError("This companion currently supports 64-bit Windows on Intel/AMD.")
    base = TOOLS / "scrcpy-win64-v4.0"
    adb, jar = base / "adb.exe", base / "scrcpy-server"
    if not adb.is_file() or not jar.is_file():
        print("[2/3] Downloading verified scrcpy and ADB from GitHub...")
        TOOLS.mkdir(parents=True, exist_ok=True)
        url = f"https://github.com/Genymobile/scrcpy/releases/download/v{VERSION}/{ASSET}"
        archive = verified_download(url, DIGEST)
        with zipfile.ZipFile(io.BytesIO(archive)) as z:
            for info in z.infolist():
                if not (TOOLS / info.filename).resolve().is_relative_to(TOOLS.resolve()):
                    raise RuntimeError("Invalid archive path.")
            z.extractall(TOOLS)
    if not adb.is_file() or not jar.is_file():
        raise RuntimeError("Could not locate scrcpy's ADB and server files.")
    print("[2/3] ADB and scrcpy ready.")
    decoder = TOOLS / "ffmpeg-0.6.0.exe"
    if not decoder.is_file():
        print("[3/3] Downloading verified portable FFmpeg video decoder...")
        archive = verified_download(FFMPEG_WHEEL, FFMPEG_DIGEST)
        with zipfile.ZipFile(io.BytesIO(archive)) as z:
            candidates = [name for name in z.namelist()
                          if name.startswith("imageio_ffmpeg/binaries/")
                          and name.endswith(".exe")]
            if len(candidates) != 1:
                raise RuntimeError("FFmpeg executable missing from the verified archive.")
            temp = decoder.with_suffix(".tmp")
            temp.write_bytes(z.read(candidates[0]))
            temp.replace(decoder)
    print("[3/3] FFmpeg ready. Checking tool startup...")
    for tool, flag in ((adb, "version"), (decoder, "-version")):
        check = subprocess.run([str(tool), flag], capture_output=True, text=True,
                               timeout=20, creationflags=CREATE_FLAGS)
        if check.returncode:
            raise RuntimeError(f"{tool.name} failed to start: {check.stderr.strip() or check.returncode}")
    return str(adb), str(jar), str(decoder)

def run_adb(*args, timeout=12):
    result = subprocess.run([ADB, *args], capture_output=True, text=True,
                            timeout=timeout, creationflags=CREATE_FLAGS)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip() or "ADB command failed.")
    return result.stdout.strip()

def devices():
    result = []
    rows = run_adb("devices", "-l").splitlines()
    # On Windows older adb builds may omit usb: metadata. The -d transport
    # selector is an independent USB-only fallback if exactly one is present.
    try:
        usb_serial = run_adb("-d", "get-serialno", timeout=5)
    except Exception:
        usb_serial = ""
    for row in rows:
        parts = row.split()
        if len(parts) < 2 or parts[0] == "List":
            continue
        serial, status = parts[0], parts[1]
        if status not in ("device", "unauthorized", "offline"):
            continue
        if not (any(p.startswith("usb:") for p in parts[2:]) or serial == usb_serial):
            continue
        model = next((p[6:].replace("_", " ") for p in parts if p.startswith("model:")), "Android")
        sdk = 0
        if status == "device":
            try:
                sdk = int(run_adb("-s", serial, "shell", "getprop", "ro.build.version.sdk", timeout=5))
            except Exception:
                pass
        result.append({"serial": serial, "model": model, "status": status, "sdk": sdk})
    return result

def extract_jpegs(buffer):
    frames = []
    while True:
        start = buffer.find(b"\xff\xd8")
        if start < 0:
            return frames, buffer[-1:]
        end = buffer.find(b"\xff\xd9", start + 2)
        if end < 0:
            return frames, buffer[start:] if len(buffer) - start < 12_000_000 else b""
        frames.append(buffer[start:end + 2])
        buffer = buffer[end + 2:]

class Camera:
    def __init__(self, serial, facing):
        self.serial, self.facing = serial, facing
        self.stop_event = threading.Event()
        self.lock = threading.Lock()
        self.frame = None
        self.error = None
        self.last_access = time.monotonic()
        self.last_frame = 0
        self.thread = threading.Thread(target=self.work, daemon=True)
        self.thread.start()

    def work(self):
        port = None
        server = decoder = sock = None
        tag = f"{secrets.randbelow(2**31):08x}"
        remote = f"/data/local/tmp/elite-camera-{tag}.jar"
        try:
            run_adb("-s", self.serial, "push", JAR, remote, timeout=30)
            if self.stop_event.is_set():
                return
            port = run_adb("-s", self.serial, "forward", "tcp:0", f"localabstract:scrcpy_{tag}")
            args = ["-s", self.serial, "shell", f"CLASSPATH={remote}", "app_process", "/",
                    "com.genymobile.scrcpy.Server", VERSION, f"scid={tag}", "tunnel_forward=true",
                    "audio=false", "control=false", "cleanup=false", "raw_stream=true",
                    "video_source=camera", "video_codec=h264", f"camera_facing={self.facing}",
                    "max_size=1280", "camera_fps=15", "video_bit_rate=4000000"]
            server = subprocess.Popen([ADB, *args], stdout=subprocess.DEVNULL,
                                      stderr=subprocess.DEVNULL, creationflags=CREATE_FLAGS)
            deadline = time.monotonic() + 14
            first = b""
            while time.monotonic() < deadline and not self.stop_event.is_set():
                if server.poll() is not None:
                    raise RuntimeError("Android camera server exited. Check Android 12+, camera permissions, and other camera apps.")
                try:
                    sock = socket.create_connection((HOST, int(port)), timeout=2)
                    sock.settimeout(8)
                    first = sock.recv(65536)
                    if first:
                        break
                except OSError:
                    pass
                if sock:
                    sock.close()
                    sock = None
                time.sleep(.25)
            if self.stop_event.is_set():
                return
            if not first or not sock:
                raise RuntimeError("No USB camera video received. Unlock the phone and enable camera access.")
            decoder = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-f", "h264",
                "-probesize", "32768", "-analyzeduration", "0", "-i", "pipe:0", "-an",
                "-vf", "fps=10", "-c:v", "mjpeg", "-q:v", "4", "-f", "image2pipe", "pipe:1"],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                creationflags=CREATE_FLAGS, bufsize=0)
            def feed():
                try:
                    view = memoryview(first)
                    while view:
                        n = decoder.stdin.write(view)
                        if not n:
                            return
                        view = view[n:]
                    while not self.stop_event.is_set():
                        try:
                            chunk = sock.recv(65536)
                        except socket.timeout:
                            continue
                        if not chunk:
                            break
                        # Raw pipe writes can be partial.
                        view = memoryview(chunk)
                        while view:
                            n = decoder.stdin.write(view)
                            if not n:
                                return
                            view = view[n:]
                except (OSError, ValueError):
                    pass
                finally:
                    try:
                        decoder.stdin.close()
                    except OSError:
                        pass
            threading.Thread(target=feed, daemon=True).start()
            # A watchdog also stops video when the browser stops requesting frames.
            def watchdog():
                while not self.stop_event.wait(1):
                    if time.monotonic() - self.last_access > 20:
                        self.stop_event.set()
                        break
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                if decoder.poll() is None:
                    decoder.terminate()
            threading.Thread(target=watchdog, daemon=True).start()
            buffer = b""
            while not self.stop_event.is_set():
                data = decoder.stdout.read(65536)
                if not data:
                    break
                frames, buffer = extract_jpegs(buffer + data)
                if frames:
                    with self.lock:
                        self.frame = frames[-1]
                        self.last_frame = time.monotonic()
            if not self.stop_event.is_set():
                raise RuntimeError("USB camera stream ended. Reconnect the phone and restart the camera.")
        except Exception as exc:
            with self.lock:
                self.error = str(exc)
        finally:
            self.stop_event.set()
            if sock:
                sock.close()
            for proc in (decoder, server):
                if proc and proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        proc.kill()
            if port:
                try:
                    run_adb("-s", self.serial, "forward", "--remove", f"tcp:{port}", timeout=4)
                except Exception:
                    pass
            try:
                run_adb("-s", self.serial, "shell", "rm", "-f", remote, timeout=4)
            except Exception:
                pass

    def stop(self):
        self.stop_event.set()
        self.thread.join(timeout=5)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def _authorize(self):
        return self.headers.get("Host") == f"{HOST}:{PORT}" and allowed_origin(self.headers.get("Origin"))

    def reply(self, status, data=b"", content_type="application/json"):
        self.send_response(status)
        if self._authorize():
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
            self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (ConnectionError, OSError):
            pass

    def json(self, status, value):
        self.reply(status, json.dumps(value).encode())

    def do_OPTIONS(self):
        if not self._authorize():
            return self.reply(403)
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Elite-Camera")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")
        self.end_headers()

    def do_GET(self):
        global camera
        if not self._authorize() or self.headers.get("X-Elite-Camera") != "1":
            return self.reply(403)
        try:
            if self.path == "/devices":
                return self.json(200, {"devices": devices()})
            if self.path == "/frame":
                with camera_lock:
                    current = camera
                if not current:
                    return self.json(409, {"error": "No camera started."})
                with current.lock:
                    current.last_access = time.monotonic()
                    if current.error:
                        return self.json(503, {"error": current.error})
                    if current.frame and time.monotonic() - current.last_frame < 4:
                        return self.reply(200, current.frame, "image/jpeg")
                    if current.stop_event.is_set():
                        return self.json(409, {"error": "Camera stopped. Reconnect."})
                    return self.reply(204)
            return self.reply(404)
        except Exception as exc:
            self.json(503, {"error": str(exc)})

    def do_POST(self):
        global camera
        if not self._authorize() or self.headers.get("X-Elite-Camera") != "1":
            return self.reply(403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 4096 or length < 0:
                return self.reply(413)
            data = json.loads(self.rfile.read(length) or b"{}")
            if self.path == "/stop":
                with camera_lock:
                    if camera:
                        camera.stop()
                        camera = None
                return self.json(200, {"ok": True})
            if self.path != "/start":
                return self.reply(404)
            serial, facing = data.get("serial"), data.get("facing")
            selected = next((d for d in devices() if d["serial"] == serial and d["status"] == "device"), None)
            if not selected or selected["sdk"] < 31 or facing not in ("back", "front"):
                return self.json(400, {"error": "Select an authorized USB Android 12+ device."})
            with camera_lock:
                if camera:
                    camera.stop()
                camera = Camera(serial, facing)
            return self.json(200, {"ok": True})
        except Exception as exc:
            self.json(503, {"error": str(exc)})

camera = None
camera_lock = threading.Lock()

if __name__ == "__main__":
    try:
        ADB, JAR, FFMPEG = install_tools()
        with ThreadingHTTPServer((HOST, PORT), Handler) as server:
            print("\nElite USB Camera is ready. Connect an Android phone by USB, authorize debugging,")
            print("and open Android USB Camera on https://eliteitemlisting.pages.dev/.")
            print("Keep this window open. Press Ctrl+C to stop.")
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        print(f"Camera companion failed: {exc}")
        traceback.print_exc()
        sys.exit(1)
    finally:
        if camera:
            camera.stop()

