> Legacy Node gateway mode only. For Vercel without Render, use [the direct device guide](../direct/README.md).

# GreenArk camera for machine1

This PlatformIO project targets an AI Thinker ESP32-CAM with an OV2640 sensor. Check the pin map in src/main.cpp before using another board. This program operates the camera only. It does not drive any lid, tray, bin, or token hardware.

## First photo without a controller

1. Use a private bench setup with the lens pointed at the empty chamber or a single test object. Leave the controller and actuators disconnected. Change every exposed EMQX password to a fresh, different value and disconnect old clients.
2. Check the EMQX permissions for machine1-camera. It subscribes to greenark/machine1/command/capture and publishes only to greenark/machine1/image, greenark/machine1/camera/status and greenark/machine1/camera/error. Use the separate Greenark backend account on the host. Verify that the All Users deny rule and username exceptions are effective. The CA and hostname are in include/GreenArkTLS.h.
3. Copy include/secrets.example.h to include/secrets.h locally. Set the 2.4 GHz Wi-Fi network, Wi-Fi password and the new camera-only MQTT password. Leave ALLOW_AUTOMATIC_CAPTURE false. Keep secrets.h private and outside any archive or repository.
4. Open this folder in PlatformIO. Build and upload with the ESP32-CAM in flash mode using a suitable 3.3 V logic adapter and a stable board power supply. For boards without automatic boot selection, ground GPIO0 for flashing, remove that jumper and reset for normal use. Monitor serial output at 115200 baud. The board needs internet connectivity for time synchronization and TLS on port 8883. Look for “Ready for bench capture”.
5. Follow bridge/README.md in the website source. Set ENABLE_CAMERA_TESTS=true on the server. Keep ENABLE_HARDWARE=false and ENABLE_REWARDS=false. Configure the real HTTPS site origin and its VITE_BRIDGE_URL, then rebuild the web app. The standalone demonstration cannot contact a camera.
6. Sign in with an administrator account. In Admin → Machine settings, choose machine1, enable YOLO testing mode and ESP32 test capture, then Save & apply. Leave maintenance mode off. In Start Machine, enter machine1. Press ESP32 capture under Manual testing before joining the queue. No main-controller heartbeat is needed in camera-only mode.
7. Verify the photo and three-class report. Done testing clears the page. Check Admin → MQTT for the capture request and image size. If a test times out, check the camera status, time synchronization, permissions, image size, bridge switches and website origin. Repeat with an empty tray only for diagnostics. A three-class classifier can mistake an empty tray for an object.

## Camera protocol

The endpoint is MQTT over TLS on the host in GreenArkTLS.h. A capture request carries test=true and UUIDs for commandId, session and capture, plus expiresAt in Unix milliseconds. Stale requests are ignored. The camera sends a non-retained JSON reply with session, capture and jpeg. The JPEG is base64 without a data URL prefix. It is sent once at QoS 0 using PubSubClient. A lost image requires a new request. The firmware limits JSON to 64,000 bytes. Reduce the frame size to FRAMESIZE_QVGA or raise the JPEG quality number for stronger compression if the diagnostic shows invalid_frame_or_too_large.

The automatic path is optional. After the controller and its safety checks are commissioned, set ALLOW_AUTOMATIC_CAPTURE true and reflash. The controller first confirms one item and a safely closed lid to the bridge. It then sends the same capture command with test=false, a UUID cycle, lidClosed=true and oneItem=true. Use fresh capture and command UUIDs for each attempt. The camera relies on controller statements. It cannot check mechanical safety. Configure a unique camera account and topic prefix per machine. The controller firmware, bin logic and payout verification are separate hardware work.
