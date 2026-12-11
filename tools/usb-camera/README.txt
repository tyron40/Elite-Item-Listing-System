ELITE ITEM LISTING — ANDROID USB CAMERA
Windows 10/11 x64 + Android 12 or newer; no DroidCam or Wi-Fi required.

1. Extract ALL files from the ZIP. Install Python 3.10+ from python.org if needed.
2. Run Start-Elite-USB-Camera.cmd. First run downloads verified scrcpy 4.0 and FFmpeg decoder.
3. Connect an Android phone with a data-capable USB cable. Turn on Developer options > USB debugging.
4. Unlock the phone and approve Allow USB debugging for this computer.
5. On https://eliteitemlisting.pages.dev/ open Take Photo > Android USB Camera.
6. Allow browser local network access when prompted. Refresh devices, select the phone,
   select front or rear camera, then Start camera. Capture a photo when live preview appears.
7. Close the photo tool to stop streaming. Close the helper when done.

The helper intentionally accepts only eligible USB devices. If your ADB driver does not identify
USB transport, unplug other phones until only one is connected. Unauthorized/offline phones
may not appear; check the phone prompt and Windows Android OEM USB driver.

This is an application-specific camera stream, NOT a system-wide Windows webcam.
For supported Android 14+ phones, native USB Webcam mode works directly with the site's
ordinary camera option and doesn't need this helper.
Only the approved listing site may access the local helper; it listens on 127.0.0.1 and keeps
frames in memory. No microphone access. Image upload still occurs only via Identify Product.
