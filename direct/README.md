# GreenArk • Connect machine1 without Render

The production site can run on Vercel using Supabase and EMQX Cloud Serverless. Leave `VITE_BRIDGE_URL` empty. The old Node service is optional and uses a different protocol.

**For phone or laptop tests**, sign in with an authorized photo tester account at [Start Machine](https://greenark-rvm-finalyear.vercel.app/?machine=machine1#machine). From Home, choose Start Machine, confirm machine1 and click Open lid. Select Camera or Upload image on the scanning page. See [software setup](SOFTWARE.md). Both trained ONNX classifiers run in the browser. This works with both boards unplugged. The test creates no deposit and gives no points.

**For the first ESP32 test**, use the steps below on an idle bench with motors and reward hardware disconnected. These instructions target an AI Thinker ESP32-CAM with OV2640 and a generic ESP32 development board. Check your board and pin map first. The supplied controller reports network status only. It has no GPIO outputs and cannot operate motors. Leave both database control switches off.

## 1. Make private credentials on your own computer

Use the project root and Node.js 22.13+ with npm. Extract the ZIP before running commands. For the small device-only kit, use the supplied package files at its root.

    node direct/provision.mjs

The script only creates local files. It refuses to overwrite a previous pairing.

- `direct/private/emqx.csv` contains separate new passwords for three EMQX usernames.
- `direct/private/pair.sql` pairs the two device hashes and the restricted browser account with machine1 in Supabase.
- `direct/include/camera_secrets.h` and `direct/include/controller_secrets.h` hold the corresponding device and MQTT credentials. Fill in the 2.4 GHz Wi-Fi name and password in each header.

Keep these files, compiled binaries, and the .pio folder private. Never share a ZIP made from a working directory containing them. Do not put device passwords in Vercel, GitHub or chat.

## 2. Set up the EMQX permissions

1. Open **EMQX Cloud → Greenark → Access Control → Authentication**. Replace both existing device passwords using the corresponding rows in the private CSV. Add `machine1-web-wake` with its own password. Retire the previously exposed broad Greenark login or rotate and restrict it if still needed for a separate legacy system. Disconnect old clients.
2. In **Authorization → All Users**, verify that `#` denies both Publish and Subscribe. Check for conflicting client ID rules. In **Username**, replace the old command and image permissions for these accounts with the four rules below. Use `direct/permissions.csv` if your console's import template matches, or enter the rules in the editor. Confirm the effective permissions after saving.

| Username | Allow | Exact topic |
|---|---|---|
| machine1-web-wake | Publish | greenark/machine1/wake/controller |
| machine1-web-wake | Publish | greenark/machine1/wake/camera |
| machine1-controller | Subscribe | greenark/machine1/wake/controller |
| machine1-camera | Subscribe | greenark/machine1/wake/camera |

Treat the web password as public. Authorized session users can see it in their own browsers. Give it no read, management or control access. A client can send unwanted wake requests and consume quota. Monitor usage and rotate it if abused. The old firmware must remain disconnected.

3. While the boards are unplugged, check both routes from your computer.

       npm ci
       node direct/check.mjs

The utility uses the local credentials and sends two non-retained `check` messages. It checks delivery from secure WebSockets on port 8084 at /mqtt to MQTT over TLS on 8883. It sends no Supabase requests. Two PASS lines confirm delivery. They cannot verify physical hardware, restrictive ACLs or controller safety.

## 3. Pair Supabase and upload the firmware

1. The GreenArk database already has the direct machine migration. For a new project, apply the repository migrations in order, then change the project URL and publishable key in both the website and firmware. Use Supabase SQL Editor as the owner to run your generated `direct/private/pair.sql` once. This inserts one private pairing row and refuses duplicate pairing. Leave `allow_control` and `allow_payout` false. Never install a service-role key on a device.
2. Open the **direct** folder in PlatformIO. Upload environment **esp32cam** to the camera and **esp32dev** to the controller bench board. Use the appropriate 3.3 V logic adapter and stable power for the specific board. For manual ESP32-CAM boot selection, ground GPIO0 for flashing and remove the jumper before restarting. Observe the serial monitor at 115200 baud. The board needs time sync and TLS access to Supabase and EMQX. Leave certificate validation enabled.
3. Check for **Verified camera heartbeat** and **MQTT connected**. A controller heartbeat from the bench reports Offline and zero applied settings on purpose. On the website, an authorized tester can see each board's most recent MQTT connection status. A heartbeat verifies the HTTPS device login. The MQTT field reports the board's last broker connection state. Both can be stale between updates.
4. Only an administrator or authorized staff member can request an ESP32 test. In **Admin → Machine settings**, enable testing and ESP32 capture, then save for machine1. Set the tester role appropriately. A photo-only grant does not confer this permission. With the lens aimed only inside the empty chamber, select **ESP32 capture** on the software scanning page or the YOLO lab. Hold one test object in the chamber and review the image, scores and inference time. Disable the test controls afterwards. Leave `ALLOW_AUTOMATIC_CAPTURE` false during bench work.

If the board reports a heartbeat but MQTT is offline, check the EMQX username and password, TLS certificate and port. If MQTT connects but no test arrives, check the exact username ACL, the restricted web login and Supabase pairing. The camera polls over HTTPS every five seconds as a fallback, so a successful photo alone does not prove MQTT delivery. A camera test expires after 15 seconds without a pickup. An MQTT wake contains no photo, user identifier or actuator command. MQTT delivery is a hint to check Supabase. Supabase calls, Wi-Fi, camera exposure and inference still add latency.

## Device contract for the hardware team

The browser uses `greenark_action` with the signed-in user's token. An owner-only FIFO ticket and database deadline protect each turn. The browser subscribes to its session and also polls. The camera and controller POST to `/rest/v1/rpc/greenark_device` using the project publishable key in the apikey header and a JSON body containing `mid, kind, secret, op, payload`. Use `machine1`, the board's own kind and unique device secret, and validated HTTPS. See src/main.cpp for the camera implementation and tests/direct-db.mjs for the full protocol.

- The controller sends `status` with status (Available, Busy, Offline or Fault), applied settings revision, safe, mqtt and measured bin percentages in plastic, metal, other, substitute order. Include assigned for the substitute material, or null when clean. A changed revision returns settings. Validate against local safety limits before acknowledging a revision. Report Available and safe only with a physically verified safe chamber. Threshold crossings add cleaning alerts to the activity log.
- On a wake and periodically as backup, check `take` with an empty payload. For a commissioned controller, poll sooner than the configured request timeout. An empty result means do nothing. The database issues the pending operation once. Check the action, revision, session, cycle, commandId, startAt and expiresAt (Unix milliseconds) and persist processed IDs before acting. Reject stale, unsafe or repeated operations. Never replay a movement after reconnecting. Keep local timers and hardware interlocks independent of Wi-Fi and blocking HTTP.
- Echo session, cycle, commandId and any capture, material or claim identifiers with acknowledgments. Use the following order. A missing confirmation stops progress.

| Issued action | Required device evidence |
|---|---|
| lid | Report open after the open switch, detected on IR, then closed only with lidClosed, oneItem and clear. For a timeout without an item send empty with lidClosed and safe. |
| capture | After startAt the camera sends image with capture and base64 JPEG. The camera test runs independently of a deposit. |
| sort | Use the material and fresh bin readings. If the primary bin reaches overflow, use only a clean or matching substitute with capacity. Send positioned with aligned, capacityOk and lidClosed. |
| tip | Verify the item fell, the tray returned and the chamber is safe. Send deposited with dropConfirmed, trayHome, lidClosed and safe. Only this creates points. |
| reward | Match the claim and independently verify one payout. Send claimed with dispensed and safe. |

On an unsafe condition stop locally and report fault. A loss during a physical operation locks the session for manual inspection. Resolve the actual chamber and any pending claim before an owner clears a fault. Never rely on network timers to close a lid. The firmware here intentionally omits actuator code pending motor driver details, limit switches, obstruction detection, emergency stop, sensor calibration and wiring validation. Automatic deposits also require a commissioned controller, current settings and a fresh camera with automatic capture enabled. Keep physical rewards disabled. A modified browser could falsify model scores. Valuable rewards require trusted inference and independent fraud controls.

Manual phone and uploaded photos stay on the device. ESP32 images pass through a private unlogged database table. The owner can request the image during classification for up to 20 seconds. Scoring or reading a bench image deletes it. Expired rows become inaccessible and are removed on the next device or session sweep. The browser keeps the current image in memory. Aim the camera away from people.

## Repeat the isolated checks in the full source tree

    npm ci
    npm test
    npm ci --prefix tests/postgres --ignore-scripts
    node tests/postgres/run.mjs tests/direct-db.mjs
    npm run build
    python3 -m http.server 4173 --directory dist --bind 127.0.0.1

In a second terminal with Playwright and Chromium available, run `python3 tests/direct_web.py /path/to/can.jpg` and `python3 tests/photos.py /path/to/can.jpg` with a clear photo of a metal can. These tests isolate HTTP and MQTT peers and use the trained models. They create no production records.
