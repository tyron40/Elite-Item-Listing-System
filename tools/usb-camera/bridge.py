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
import urllib.error
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path(os.environ.get("ELITE_CAMERA_HOME", str(ROOT)))
TOOLS = pathlib.Path(os.environ.get("ELITE_CAMERA_TOOLS", str(HOME / "tools")))
CONTROL_FILE = HOME / "control.key"
LOG_FILE = HOME / "camera.log"
control_key = ""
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
    rows = []
    for line in run_adb("devices", "-l").splitlines():
        fields = line.split()
        if len(fields) < 2 or fields[1] not in ("device", "unauthorized", "offline"):
            continue
        serial, status, *metadata = fields
        # ADB uses distinct serial formats for network devices and emulators.
        if serial.startswith("emulator-") or ":" in serial or "._adb" in serial.lower():
            continue
        rows.append((serial, status, metadata))

    try:
        usb_serial = run_adb("-d", "get-serialno", timeout=3) if rows else ""
    except Exception:
        usb_serial = ""

    result = []
    for serial, status, metadata in rows:
        verified = serial == usb_serial or any(part.startswith("usb:") for part in metadata)
        if not verified:
            try:
                path = run_adb("-s", serial, "get-devpath", timeout=3).lower()
                verified = path.startswith("usb:") or "usb#" in path
            except Exception:
                pass
        model = next((part[6:].replace("_", " ") for part in metadata if part.startswith("model:")), "Android")
        sdk = 0
        if verified and status == "device":
            try:
                sdk = int(run_adb("-s", serial, "shell", "getprop", "ro.build.version.sdk", timeout=4))
            except Exception:
                pass
        # Show pending and unclassified devices so the operator can diagnose them.
        result.append({"serial": serial, "model": model, "status": status, "sdk": sdk, "usbVerified": verified})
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
    def __init__(self, serial, facing, detail=True):
        self.serial, self.facing = serial, facing
        self.detail = detail
        self.stop_event = threading.Event()
        self.lock = threading.Lock()
        self.frame = None
        self.error = None
        self.last_access = time.monotonic()
        self.last_frame = 0
        self.control_socket = None
        self.zoom = 1.0
        self.zoom_updates = 0
        self.zoom_condition = threading.Condition()
        self.control_lock = threading.Lock()
        self.torch = False
        self.torch_updates = 0
        self.thread = threading.Thread(target=self.work, daemon=True)
        self.thread.start()

    def work(self):
        port = None
        server = decoder = sock = control = None
        tag = f"{secrets.randbelow(2**31):08x}"
        remote = f"/data/local/tmp/elite-camera-{tag}.jar"
        try:
            run_adb("-s", self.serial, "push", JAR, remote, timeout=30)
            if self.stop_event.is_set():
                return
            port = run_adb("-s", self.serial, "forward", "tcp:0", f"localabstract:scrcpy_{tag}")
            max_size, bit_rate = (1920, 8000000) if self.detail else (1280, 4000000)
            args = ["-s", self.serial, "shell", f"CLASSPATH={remote}", "app_process", "/",
                    "com.genymobile.scrcpy.Server", VERSION, f"scid={tag}", "tunnel_forward=true",
                    "audio=false", "control=true", "clipboard_autosync=false", "cleanup=false",
                    "raw_stream=true", "send_dummy_byte=true",
                    "video_source=camera", "video_codec=h264", f"camera_facing={self.facing}",
                    f"max_size={max_size}", "camera_fps=15", f"video_bit_rate={bit_rate}"]
            server = subprocess.Popen([ADB, *args], stdout=subprocess.PIPE,
                                      stderr=subprocess.STDOUT, creationflags=CREATE_FLAGS)

            def read_camera_updates():
                for line in server.stdout:
                    match = re.search(rb"Set camera zoom: ([0-9]+(?:\.[0-9]+)?)", line)
                    if match:
                        with self.zoom_condition:
                            self.zoom = float(match[1])
                            self.zoom_updates += 1
                            self.zoom_condition.notify_all()
                    torch = re.search(rb"Turn camera torch (on|off)", line)
                    if torch:
                        with self.zoom_condition:
                            self.torch = torch[1] == b"on"
                            self.torch_updates += 1
                            self.zoom_condition.notify_all()

            threading.Thread(target=read_camera_updates, daemon=True).start()
            deadline = time.monotonic() + 14
            first = b""
            while time.monotonic() < deadline and not self.stop_event.is_set():
                if server.poll() is not None:
                    raise RuntimeError("Android camera server exited. Check Android 12+, camera permissions, and other camera apps.")
                try:
                    sock = socket.create_connection((HOST, int(port)), timeout=2)
                    sock.settimeout(3)
                    # scrcpy v4.0 sends a marker on the video socket before accepting control.
                    if sock.recv(1) == b"\x00":
                        control = socket.create_connection((HOST, int(port)), timeout=2)
                        sock.settimeout(8)
                        first = sock.recv(65536)
                    if first:
                        break
                except OSError:
                    pass
                if control:
                    control.close()
                    control = None
                if sock:
                    sock.close()
                    sock = None
                time.sleep(.25)
            if self.stop_event.is_set():
                return
            if not first or not sock or not control:
                raise RuntimeError("No USB camera video received. Unlock the phone and enable camera access.")
            self.control_socket = control
            decoder = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", "-f", "h264",
                "-probesize", "32768", "-analyzeduration", "0", "-i", "pipe:0", "-an",
                "-vf", "fps=10", "-c:v", "mjpeg", "-q:v", "2", "-f", "image2pipe", "pipe:1"],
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
            self.control_socket = None
            if control:
                control.close()
            with self.zoom_condition:
                self.zoom_condition.notify_all()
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

    def adjust_zoom(self, direction):
        # These are the two empty camera zoom messages in scrcpy v4.0.
        # The bridge only exposes camera zoom and torch messages.
        with self.control_lock, self.zoom_condition:
            control = self.control_socket
            if not control or self.stop_event.is_set():
                raise RuntimeError("The camera is not ready for zoom.")
            start = self.zoom
            expected = self.zoom_updates + 4
            control.sendall(bytes([19 if direction == "in" else 20]) * 4)
            self.zoom_condition.wait_for(
                lambda: self.zoom_updates >= expected or self.stop_event.is_set(), timeout=1.2
            )
            if self.stop_event.is_set() or self.zoom_updates < expected:
                raise RuntimeError("This Android camera did not report a zoom update.")
            return {"zoom": self.zoom, "changed": abs(self.zoom - start) > 0.001}

    def set_torch(self, enabled):
        with self.control_lock, self.zoom_condition:
            control = self.control_socket
            if self.facing != "back" or not control or self.stop_event.is_set():
                raise RuntimeError("Start the rear camera before using flash.")
            expected = self.torch_updates + 1
            control.sendall(bytes([18, int(enabled)]))
            self.zoom_condition.wait_for(
                lambda: self.torch_updates >= expected or self.stop_event.is_set(), timeout=1.2
            )
            if self.stop_event.is_set() or self.torch_updates < expected or self.torch != enabled:
                raise RuntimeError("The phone did not confirm the flash request.")
            return {"enabled": self.torch}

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

    def _local_control(self):
        return (self.headers.get("Host") == f"{HOST}:{PORT}"
                and not self.headers.get("Origin")
                and bool(control_key)
                and secrets.compare_digest(self.headers.get("X-Elite-Control", ""), control_key))

    def do_GET(self):
        global camera
        if self.path == "/health":
            if not self._local_control():
                return self.reply(403)
            return self.json(200, {"ready": True, "service": "elite-usb-camera"})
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
        if self.path == "/shutdown":
            if not self._local_control():
                return self.reply(403)
            self.json(200, {"ok": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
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
            if self.path == "/torch":
                enabled = data.get("enabled")
                if not isinstance(enabled, bool):
                    return self.json(400, {"error": "Choose flash on or off."})
                with camera_lock:
                    current = camera
                if not current:
                    return self.json(409, {"error": "Start the Android camera first."})
                return self.json(200, current.set_torch(enabled))
            if self.path == "/zoom":
                direction = data.get("direction")
                if direction not in ("in", "out"):
                    return self.json(400, {"error": "Choose zoom in or zoom out."})
                with camera_lock:
                    current = camera
                if not current:
                    return self.json(409, {"error": "Start the Android camera first."})
                return self.json(200, current.adjust_zoom(direction))
            if self.path != "/start":
                return self.reply(404)
            serial, facing = data.get("serial"), data.get("facing")
            selected = next((d for d in devices() if d["serial"] == serial and d["status"] == "device" and d["usbVerified"]), None)
            if not selected or selected["sdk"] < 31 or facing not in ("back", "front"):
                return self.json(400, {"error": "Select an authorized USB Android 12+ device."})
            with camera_lock:
                if camera:
                    camera.stop()
                camera = Camera(serial, facing, detail=data.get("detail") is not False)
            return self.json(200, {"ok": True, "cameraZoom": True, "cameraFlash": facing == "back"})
        except Exception as exc:
            self.json(503, {"error": str(exc)})

camera = None
camera_lock = threading.Lock()

def get_control_key(create=False):
    if not CONTROL_FILE.exists() and create:
        HOME.mkdir(parents=True, exist_ok=True)
        try:
            with CONTROL_FILE.open("x", encoding="ascii") as f:
                f.write(secrets.token_hex(32))
        except FileExistsError:
            pass
    try:
        key = CONTROL_FILE.read_text(encoding="ascii").strip()
    except FileNotFoundError:
        return ""
    return key if re.fullmatch(r"[a-f0-9]{64}", key) else ""

def control_request(path, method="GET"):
    key = get_control_key()
    if not key:
        return False
    req = urllib.request.Request(
        f"http://{HOST}:{PORT}{path}",
        headers={"X-Elite-Control": key},
        method=method,
        data=b"" if method == "POST" else None,
    )
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=2) as response:
            result = json.load(response)
            return result.get("ready") is True if path == "/health" else result.get("ok") is True
    except (OSError, ValueError, urllib.error.URLError):
        return False

def port_busy():
    try:
        with socket.create_connection((HOST, PORT), timeout=0.5):
            return True
    except OSError:
        return False

def start_background():
    if control_request("/health"):
        print("Elite USB Camera is already running in the background.")
        return
    if port_busy():
        raise RuntimeError("Port 18765 is occupied. Close the previous camera companion and retry.")
    install_tools()
    if not get_control_key(create=True):
        raise RuntimeError("Could not create the local service control key.")
    pythonw = pathlib.Path(sys.executable).with_name("pythonw.exe")
    if not pythonw.is_file():
        raise RuntimeError("Portable Python windowless runtime is missing.")
    # Keep the background process independent of the launcher's console.
    proc = subprocess.Popen(
        [str(pythonw), "-u", str(pathlib.Path(__file__).resolve()), "--background"],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "DETACHED_PROCESS", 0) |
                      getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
        close_fds=True,
    )
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        if control_request("/health"):
            print("Elite USB Camera is ready and running in the background.")
            print("You can close this window. Use Stop-Elite-USB-Camera.cmd to stop it.")
            return
        if proc.poll() is not None:
            break
        time.sleep(.35)
    if proc.poll() is None:
        proc.terminate()
    raise RuntimeError(f"Background companion did not start. Check {LOG_FILE}")

def stop_background():
    if not control_request("/health"):
        if port_busy():
            raise RuntimeError("Another process or an older companion is using port 18765.")
        print("Elite USB Camera is not running.")
        return
    if not control_request("/shutdown", "POST"):
        raise RuntimeError("Unable to stop the companion.")
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        if not port_busy():
            print("Elite USB Camera stopped.")
            return
        time.sleep(.3)
    raise RuntimeError("Camera companion is still stopping. Try again shortly.")

def serve():
    global ADB, JAR, FFMPEG, control_key
    control_key = get_control_key(create=True)
    if not control_key:
        raise RuntimeError("Could not read the local service control key.")
    ADB, JAR, FFMPEG = install_tools()
    with ThreadingHTTPServer((HOST, PORT), Handler) as server:
        print("Elite USB Camera is ready.")
        print("Open Android USB Camera on https://eliteitemlisting.pages.dev/.")
        server.serve_forever()

if __name__ == "__main__":
    background_log = None
    try:
        if "--background" in sys.argv:
            HOME.mkdir(parents=True, exist_ok=True)
            background_log = LOG_FILE.open("w", buffering=1, encoding="utf-8")
            sys.stdout = sys.stderr = background_log
            serve()
        elif "--start" in sys.argv:
            start_background()
        elif "--stop" in sys.argv:
            stop_background()
        elif "--status" in sys.argv:
            running = control_request("/health")
            print("Elite USB Camera is running." if running else "Elite USB Camera is not running.")
            sys.exit(0 if running else 1)
        else:
            serve()
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        print(f"Camera companion failed: {exc}")
        traceback.print_exc()
        sys.exit(1)
    finally:
        if camera:
            camera.stop()
        if background_log:
            background_log.flush()
