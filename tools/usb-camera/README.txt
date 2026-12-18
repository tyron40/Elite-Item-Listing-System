ELITE ITEM LISTING — ANDROID USB CAMERA (BACKGROUND EDITION)
Windows 10/11 x64 Intel/AMD + Android 12 or newer.
No separately installed Python, ADB, FFmpeg, DroidCam or Wi-Fi required.

1. Extract ALL files from the ZIP. Open the extracted folder.
2. Double-click Start-Elite-USB-Camera.cmd. On first launch it downloads
   verified portable Python, ADB, scrcpy and FFmpeg. The setup window closes
   automatically when the camera service is ready. No terminal needs to remain open.
3. Connect a phone with a data-capable USB cable, enable Android Developer
   options > USB debugging and accept the authorization prompt on the phone.
4. Open https://eliteitemlisting.pages.dev/ > Take Photo > Android USB Camera.
   Allow local network access, select the phone and press Start camera.
   Use Camera zoom for Android camera adjustments and Digital framing to pan.
   Turn on Flash to use the rear camera's light while previewing. Selecting the
   front camera or stopping the stream releases the light. Rotate and Flip
   apply to both the camera preview and saved photos.
   Wait while focus adjusts before taking a photo. Camera zoom and focus depend
   on the phone and selected lens. Older companions only offer digital framing.

MANAGE THE COMPANION
- Check-Elite-USB-Camera.cmd: shows whether the service is running.
- Stop-Elite-USB-Camera.cmd: stops the service and releases the camera.
- Start-Elite-USB-Camera.cmd: starts it again; no duplicate service is opened.
- It keeps running until stopped or you sign out/restart Windows. It does NOT
  auto-start at login. Closing the photo tool stops the active video stream.

First setup requires internet access. Later starts reuse the portable tools.
No system PATH changes or administrator privileges required.
Log files: %LOCALAPPDATA%\EliteUsbCamera\setup.log and camera.log.
If setup fails, its terminal stays open. Do not disable antivirus; inspect
any exact detection. OEM USB drivers may be required for some Android models.
The service is local-only (127.0.0.1) and has no microphone access.

For detection troubleshooting, run Check-Elite-USB-Camera.cmd to see ADB's device list.
If a phone is unauthorized, unlock it and approve Allow USB debugging.
