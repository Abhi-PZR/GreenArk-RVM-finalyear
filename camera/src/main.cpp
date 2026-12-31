// GreenArk bench camera. AI Thinker ESP32-CAM, OV2640. No actuator commands.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <esp_camera.h>
#include <mbedtls/base64.h>
#include <time.h>
#include "GreenArkTLS.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

#define ROOT "greenark/" MACHINE_ID "/"
WiFiClientSecure tls;
PubSubClient mqtt(tls);
static const char request[] = ROOT "command/capture";
static const char statusTopic[] = ROOT "camera/status";
static const char imageTopic[] = ROOT "image";
static String session, capture, lastId;
static int64_t expires;
static uint32_t lastStatus;
static int64_t nowMs() {
  timeval t;
  gettimeofday(&t, nullptr);
  return int64_t(t.tv_sec) * 1000 + t.tv_usec / 1000;
}

bool initCamera() {
  camera_config_t c = {};
  c.pin_d0 = 5; c.pin_d1 = 18; c.pin_d2 = 19; c.pin_d3 = 21;
  c.pin_d4 = 36; c.pin_d5 = 39; c.pin_d6 = 34; c.pin_d7 = 35;
  c.pin_xclk = 0; c.pin_pclk = 22; c.pin_vsync = 25; c.pin_href = 23;
  c.pin_sccb_sda = 26; c.pin_sccb_scl = 27; c.pin_pwdn = 32; c.pin_reset = -1;
  c.xclk_freq_hz = 20000000;
  c.ledc_timer = LEDC_TIMER_0;
  c.ledc_channel = LEDC_CHANNEL_0;
  c.pixel_format = PIXFORMAT_JPEG;
  c.frame_size = psramFound() ? FRAMESIZE_VGA : FRAMESIZE_QVGA;
  c.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  c.jpeg_quality = 15;
  c.fb_count = 1;
  return esp_camera_init(&c) == ESP_OK;
}

bool validId(const char* v) {
  return v && strlen(v) == 36 && strspn(v, "abcdef0123456789-") == 36;
}

void onRequest(char* topic, byte* data, unsigned int size) {
  JsonDocument msg;
  if (strcmp(topic, request) != 0 || capture.length() ||
      deserializeJson(msg, data, size) || !msg["test"].is<bool>()) return;
  // In bench mode even a well-formed production command is ignored.
  if (!msg["test"].as<bool>() && (!ALLOW_AUTOMATIC_CAPTURE ||
      !validId(msg["cycle"]) || msg["lidClosed"].as<bool>() != true ||
      msg["oneItem"].as<bool>() != true)) return;
  const char *s = msg["session"], *c = msg["capture"], *id = msg["commandId"];
  const int64_t until = msg["expiresAt"] | int64_t(0);
  if (!validId(s) || !validId(c) || !validId(id) || lastId == id ||
      nowMs() >= until || until - nowMs() > 10000) return;
  session = s; capture = c; lastId = id; expires = until;
}

void reportError(const char* reason) {
  JsonDocument doc;
  doc["session"] = session;
  doc["capture"] = capture;
  doc["event"] = reason;
  String out;
  serializeJson(doc, out);
  mqtt.publish(ROOT "camera/error", out.c_str(), false);
}

void takePhoto() {
  camera_fb_t* frame = esp_camera_fb_get();
  if (frame) esp_camera_fb_return(frame); // Discard the buffered exposure.
  if (nowMs() >= expires) return;
  frame = esp_camera_fb_get();
  if (!frame) { reportError("capture_failed"); return; }
  // PubSubClient 2.8 uses a 16-bit remaining length in its streaming header.
  const String header = String("{\"session\":\"") + session +
      "\",\"capture\":\"" + capture + "\",\"jpeg\":\"";
  const size_t length = header.length() + ((frame->len + 2) / 3) * 4 + 2;
  if (frame->format != PIXFORMAT_JPEG || !frame->len || length > 64000) {
    esp_camera_fb_return(frame);
    reportError("invalid_frame_or_too_large");
    return;
  }
  bool ok = mqtt.beginPublish(imageTopic, length, false) &&
            mqtt.write((const uint8_t*)header.c_str(), header.length()) == header.length();
  static unsigned char encoded[1025];
  for (size_t i = 0; ok && i < frame->len; i += 768) {
    size_t written = 0;
    ok = !mbedtls_base64_encode(encoded, sizeof(encoded), &written,
         frame->buf + i, std::min(size_t(768), frame->len - i)) &&
         mqtt.write(encoded, written) == written;
  }
  esp_camera_fb_return(frame);
  if (!ok || mqtt.write((const uint8_t*)"\"}", 2) != 2 || !mqtt.endPublish())
    tls.stop(); // Never reuse a stream after a partial packet.
  else Serial.println("Sent test image");
}

void setup() {
  Serial.begin(115200);
  if (!strlen(WIFI_SSID) || !strlen(CAMERA_PASSWORD) || !initCamera()) {
    Serial.println("Check include/secrets.h and camera wiring.");
    while (true) delay(1000);
  }
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  tls.setCACert(GREENARK_CA);
  mqtt.setServer(GREENARK_HOST, GREENARK_PORT);
  mqtt.setCallback(onRequest);
  mqtt.setBufferSize(1024);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED || time(nullptr) < 1700000000) {
    delay(500);
    return;
  }
  if (!mqtt.connected()) {
    String id = String("ga-camera-") + String((uint32_t)ESP.getEfuseMac(), HEX);
    if (!mqtt.connect(id.c_str(), CAMERA_USER, CAMERA_PASSWORD, statusTopic, 0,
                      false, "{\"status\":\"Offline\"}") ||
        !mqtt.subscribe(request, 1)) {
      tls.stop();
      Serial.println("MQTT unavailable. Retrying");
      delay(5000);
      return;
    }
    Serial.println("Ready for bench capture");
    lastStatus = millis() - 30000;
  }
  mqtt.loop();
  if (capture.length()) {
    if (mqtt.connected() && nowMs() < expires) takePhoto();
    capture = ""; session = "";
  }
  if (millis() - lastStatus >= 30000) {
    lastStatus = millis();
    mqtt.publish(statusTopic, "{\"status\":\"Available\"}", false);
  }
  delay(5);
}
