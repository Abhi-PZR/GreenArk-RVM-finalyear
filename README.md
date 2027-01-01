# GreenArk Hybrid · web edition

[Software test setup for machine1](direct/SOFTWARE.md) · [Hardware setup](direct/README.md)

React / Vite website with Supabase, two trained 320 px ONNX classifiers, a Vercel Function for isolated test messages and direct EMQX notifications for hardware. No Render service is required. See [machine1 setup](direct/README.md) for credentials, device permissions, ESP32-CAM firmware and the controller network bench. Actuator integration and physical commissioning remain separate work.

## Run locally

Use Node.js 22.13+ or 24 LTS. In this directory run:

    npm ci
    npm run dev

Open the local URL printed by Vite. Use HTTPS or localhost for device camera and QR access. Allow camera access when asked. For a production build use `npm run build` and serve the contents of `dist` from the root of a site. For local testing use `npm run preview`. The prebuilt website ZIP contains those contents already. Vercel can import the source as a Vite app with output directory `dist`. Do not publish the project root as static files.

### Hosted site

The website requires Supabase sign-in, including QR and deep links. Empty accounts show zero points and no rank until they earn points. Only confirmed deposits count. No demo login, sample account, simulated machine or simulated reward is available. A failed connection shows an error and never loads example data. Offline machines show no fill reading. A guard in the Vite build rejects offline sample code and simulator controls.

Use the GitHub production branch `main` with Vercel's Vite preset, build command `npm run build` and output `dist`. Add the final HTTPS origin as the Site URL in Supabase Authentication → URL Configuration. Allow redirects to the root and machine QR links (for example, `https://YOUR-DOMAIN/**` on your own production domain). Keep privileged credentials off Vercel. Leave `VITE_BRIDGE_URL` empty to use direct mode.

### Separate offline demonstration

Run `npm run demo` and open `dist-demo/GreenArk-Demo.html` locally. Only the standalone files include sample activity. Keep this directory separate from the hosted site. Use a separate browser profile on a shared computer. Sample progress, settings and practice deposits are stored in this browser only. Profile → Reset simulation restores the example data. Admin → Simulator is an additional sandbox that does not credit even the demo dashboard.

1. Open Admin → Timing & automation. On phones select it from the section menu. Change lid timeout to 3 seconds and Save & apply. Leave safety timing changes for the mechanical team to review.
2. Open Home → Start Machine → Connect & start. Choose simulated users ahead to test waiting. Open lid, then choose one item within the timeout. Continue or finish. Five items end the session. A simulated claim does not issue a token.
3. Under Admin → Machine settings, toggle test mode and each input. Admin → YOLO testing lab compares the models on your image and saves labels locally for a confusion matrix and CSV export. An ESP32 capture needs the connected web build, a paired camera and an authorized account. Camera and upload are enabled by default in the demo only.
4. Try Admin → Bins & cleaning. Set the plastic level to 85% and insert plastic in a Home simulation to check the substitute bin. The simulator increases a bin by three percentage points per item. These values are illustrative.
5. Run `npm run demo` to regenerate the full standalone GreenArk-Demo.html and a small GreenArk-Preview.html for UI simulation only. The full demo requires a modern browser with DecompressionStream support. It embeds local fonts, the demo, two models and the inference runtime. It requires a modern WebAssembly browser. Large local files can take time to open. This edition disables sign-in. It does not control a physical machine.

## Deposit screen and admin controls

Open Start Machine and enter machine1. The standalone demo has Camera and Upload image enabled. Use either on the connection page or before opening the lid. Upload a photo with one complete object. The full demo and web build run the selected YOLO model on your device. The quick preview contains only the interface. Compare YOLO11n and YOLO26n under Admin → YOLO testing lab. Confidence is the model score for that photo. It does not measure overall accuracy.

Admin → Machine settings controls the master testing mode, each image source, tester access, image visibility, scan animation and report details. Save & apply updates that machine. Manual tests pause the demo countdown and keep balances and bin levels unchanged. In the hosted site, the software scanning page and admin lab support authorized testing. Use [the direct setup guide](direct/README.md) for the camera.

### Testing photos with a member account

A verified member can test photos without staff rights or an MQTT bridge. In the Supabase SQL Editor, the project owner can add a single machine ID to a verified member's list after replacing the address below. To revoke it use `array_remove(p.photo_test_machines, 'machine1')` instead of `array_append` and remove the final condition.

    update public.profiles p
    set photo_test_machines = array_append(p.photo_test_machines, 'machine1')
    from auth.users u
    where p.id = u.id and u.email_confirmed_at is not null and u.deleted_at is null
      and not p.suspended and lower(u.email) = lower('replace-with-verified-email')
      and not ('machine1' = any(p.photo_test_machines));

For that machine, choose **Administrators and selected photo testers** under Admin → Machine settings → Testing access. Enable YOLO testing mode and the desired upload and camera switches. Members can't grant themselves access. The existing switches can hide either button or all tests. The photo permission grants no ESP32 capture or management privileges.

Open Start Machine or `/?machine=machine1#machine`. Sign in to Home, click Start Machine, confirm the ID, then choose Open lid. Choose Camera or Upload image on the scanning page. The model selector affects only local scans. Software mode uses a separate temporary turn with no physical credits or claims. For a local regression check, serve the production build at 127.0.0.1:4173 and run `python3 tests/photos.py /path/to/can.jpg`. The test uses local account fixtures with real model files.

On live accounts the manual panel defaults to hidden. With a commissioned controller, an IR event followed by confirmation of one item and a closed lid triggers a photo. The active browser receives it through Supabase and classifies it locally. A database function checks the three scores and requests sorting. Only a confirmed drop awards points. The expected bin is an estimate from the available fill readings. Actual routing belongs to the controller. ESP32 frames use temporary private storage in Supabase. See the direct guide for expiry and deletion. Hiding the photo affects the display only. The signed-in user's browser still receives image data for inference. Use a fixed camera pointed only inside the chamber.

Admin → Timing & automation adjusts the following defaults in seconds.

| Stage | Seconds | When time runs out |
|---|---:|---|
| Open lid on immediate access | 5 | Release turn and go home |
| Open lid after queue handoff | 5 | Release turn and go home |
| Open lid without an item | 6 | Controller closes when clear and confirms closure |
| Decide whether to continue | 10 | Finish the session |
| Claim an eligible reward | 15 | Keep the points and go home without a token |
| Reward confirmation | 3 | Go home |
| Thank-you screen | 3 | Go home |

Back to home or Cancel session before the first item skips the reward screen. The ring counts down in green, amber and red. An other-waste-only session ends with a thank you. Admin → MQTT shows simulation steps in the demo and recent events from this browser in direct mode. Use its CSV export for troubleshooting.

## Supabase

The preconfigured browser uses the publishable project URL and key for greenark_supabase-finalyear. Override them in .env.local using .env.example and rebuild to change projects. Never put privileged credentials in VITE_ variables. The five SQL migrations have already been applied to the selected project. For a fresh project, use the migrations in order. Emails, passwords and verification are handled by Supabase Auth.

Set the Auth Site URL and allowlisted callback URLs to the real website origin for verification and recovery before opening registration. Use Sign in → Create account and verify the email. No user gets admin by default. A trusted project owner can promote their own confirmed account using the Supabase SQL Editor after substituting their exact address:

    update public.profiles as p set role = 'admin'
    from auth.users as u where p.id = u.id and u.email_confirmed_at is not null
      and lower(u.email) = lower('replace-with-owner-email')
    returning p.id;

Refresh after promotion. Only an admin can register machines, change settings, suspend members or grant cleaning staff access. The website masks leaderboard names for other users. A QR code links to the hosted site with ?machine=machine1. Generate it from the deployed address. Dashboard counters and history read up to the latest 1,000 visible rows. The leaderboard aggregates all stored points. Cleaning alerts are in-app, without SMS or push delivery. Use an operator-reviewed process for account deletion or disputes.

## Hardware boundary

In hardware mode the browser receives only a dedicated publish-only wake login for paired sessions. Device secrets stay on the boards. Supabase checks requests and physical confirmations. Only the optional legacy configuration with VITE_BRIDGE_URL uses an always-on Node server, documented in bridge/README.md. This software is a prototype. Do not attach motors until interlocks and physical emergency stops are independently validated. Keep reward dispensing disabled. A modified client can forge AI scores. Optical classification alone is insufficient proof for high-value rewards.

## Checks and model notes

Run `npm test` for command policy tests. With the preview server running, use `python tests/smoke.py` with Python Playwright and Chromium installed. Override CHROMIUM or GREENARK_URL as needed. Use a fresh browser profile. The browser tests use isolated fixtures. To check both standalone editions, serve dist-demo on loopback port 4169 and run `python3 tests/simulation.py` and `python3 tests/offline.py /path/to/photo.jpg`. For the connected flow, use a small, clearly recognizable metal can JPEG and run these commands from the source directory on Linux.

    VITE_BRIDGE_URL=ws://localhost:4181/bridge VITE_SUPABASE_URL=http://127.0.0.1:4182 VITE_SUPABASE_PUBLISHABLE_KEY=test-only npx vite build --outDir /tmp/ga-live-dist
    python3 tests/connected.py /path/to/can.jpg

The connected check exercises the actual gateway, WebSocket transport, MQTT.js and ONNX model against a loopback test broker, simulated camera and controller, and in-memory account and database fixtures. Never deploy that local test build. The regular production build uses your own environment configuration.

See public/models/RESULTS.md and SOURCES.md for the earlier evaluation and attributions. The two models reached 90% raw accuracy on the prior 110-image holdout. Neither is validated for this machine. The lab includes a contrast guard and uncertain-result hold, but cannot reliably detect empty trays, multiple items or glass. Validate on chamber photos and use hardware checks. Review Ultralytics licensing and dataset rights before external distribution. The ONNX Web runtime license is in public/ort.
