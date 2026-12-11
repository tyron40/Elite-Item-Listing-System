ELITE ITEM LISTING — ANDROID USB CAMERA (AUTOMATIC SETUP)
Windows 10/11 x64 Intel/AMD + Android 12 or newer.
No separately installed Python, ADB, FFmpeg, DroidCam or Wi-Fi required.

1. Right-click the ZIP and choose Extract All. Open the extracted folder.
2. Double-click Start-Elite-USB-Camera.cmd.
   On first launch it downloads portable Python, ADB, scrcpy and FFmpeg from
   their published distribution sources, verifies SHA-256 hashes, and checks
   that the tools launch. No system PATH changes or administrator access.
3. Keep the terminal open until it says Elite USB Camera is ready.
4. Connect an Android phone with a data-capable USB cable.
   Turn on Developer options > USB debugging and approve the computer on your phone.
5. Open https://eliteitemlisting.pages.dev/ > Take Photo > Android USB Camera.
   Allow browser local network access, select the phone and press Start camera.
6. Close the photo tool to stop streaming. Press Ctrl+C in the companion to exit.

The first setup needs internet access (approximately 50+ MB of downloads).
Subsequent launches reuse the portable tools. Setup files and error logs live in
%LOCALAPPDATA%\EliteUsbCamera (setup.log). The terminal stays open on errors.
Do not disable antivirus or bypass a security warning; inspect the exact detection.

Android OEM USB drivers may still be required for specific phones, and Android
must authorize USB debugging. The companion cannot override those permissions.
If your ADB driver cannot identify USB transport, connect one phone at a time.
The local server binds to 127.0.0.1 and accepts requests from the listing website.
Only captured product images are submitted to the listing tool.
