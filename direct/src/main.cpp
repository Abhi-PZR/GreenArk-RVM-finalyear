// The controller build is a network bench target. It has no motor outputs.
// Camera bench capture requires an authorized request and distinct device key.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <memory>
#include "GreenArkTLS.h"
#include "ApiTLS.h"

#ifdef GA_CAMERA
#include "Chamber.h"
#include <mbedtls/base64.h>
#define KIND "camera"
#if __has_include("camera_secrets.h")
#include "camera_secrets.h"
#else
#include "example.h"
#endif
#else
#define KIND "controller"
#if __has_include("controller_secrets.h")
#include "controller_secrets.h"
#else
#include "example.h"
#endif
#endif

static const char endpoint[]="https://xxcrnhzfhzzngzplapda.supabase.co/rest/v1/rpc/greenark_device";
static const char publicKey[]="sb_publishable_iS3K22hMZBEXvxCZcRLkPA_JIUIDceN";
static const char wakeTopic[]="greenark/" MACHINE_ID "/wake/" KIND;
WiFiClientSecure transport;
PubSubClient broker(transport);
bool wake=false;
uint32_t lastStatus=0,lastTake=0,lastConnect=0;
uint32_t interval=10000;
int64_t nowMs(){
  timeval tv; gettimeofday(&tv,nullptr);
  return int64_t(tv.tv_sec)*1000+tv.tv_usec/1000;
}

bool rpc(const char *op, JsonDocument& payload, JsonDocument& reply) {
  WiFiClientSecure https;
  https.setCACert(API_CA);
  HTTPClient request;
  request.setConnectTimeout(4000);
  request.setTimeout(5000);
  if(!request.begin(https,endpoint)) return false;
  request.addHeader("Content-Type","application/json");
  request.addHeader("apikey",publicKey);
  // Identifiers are generated hex strings, never user input.
  String body;
  const size_t size=measureJson(payload);
  if(!body.reserve(270)) return false;
  body="{\"mid\":\"" MACHINE_ID "\",\"kind\":\"" KIND "\",\"secret\":\"" DEVICE_SECRET "\",\"op\":\"";
  body+=op;body+="\",\"payload\":";
  // ArduinoJson 7 clears String destinations. Write directly after the header.
  const size_t header = body.length();
  std::unique_ptr<char[]> packet(new(std::nothrow) char[header+size+2]);
  if(!packet || !body.endsWith(":"))return false;
  memcpy(packet.get(),body.c_str(),header);
  if(serializeJson(payload,packet.get()+header,size+1)!=size) return false;
  packet[header+size]='}';
  int code=request.POST((uint8_t*)packet.get(),header+size+1);
  bool ok=code==200 && !deserializeJson(reply,request.getString());
  request.end();
  if(!ok)Serial.printf("GreenArk %s failed (HTTP %d)\n",op,code);
  return ok;
}

void status(){
  JsonDocument p,reply;
#ifndef GA_CAMERA
  // Never advertise availability, revision acceptance or sensor readings
  // until a calibrated controller with physical interlocks is installed.
  p["status"]="Offline";p["applied"]=0;p["safe"]=false;
#else
  p["online"]=true;
#endif
  p["mqtt"]=broker.connected();
  if(rpc("status",p,reply)&&!reply["revision"].isNull()){
    int seconds=reply["heartbeat"]|10;
    interval=1000*constrain(seconds,5,12);
    Serial.printf("Verified %s heartbeat, settings revision %d\n",KIND,reply["revision"].as<int>());
  }
}

#ifdef GA_CAMERA
bool capture(const JsonDocument& cmd,JsonDocument& p){
  const bool bench=cmd["test"] | false;
  if(cmd["action"]!="capture" || (!bench && !ALLOW_AUTOMATIC_CAPTURE))return false;
  const int64_t expiry=cmd["expiresAt"].as<int64_t>();
  const int64_t start=cmd["startAt"].as<int64_t>();
  if(expiry<=nowMs()||expiry<=start||expiry-start>5000||start>nowMs()+11000)return false;
  while(nowMs()<start){broker.loop();delay(10);}
  if(nowMs()>=expiry)return false;
  camera_fb_t *frame=esp_camera_fb_get();
  if(frame)esp_camera_fb_return(frame);
  if(nowMs()>=expiry)return false;
  frame=esp_camera_fb_get();
  if(!frame)return false;
  bool ok=false;
  if(frame->format==PIXFORMAT_JPEG && frame->len>0 && frame->len<64000){
    size_t room=4*((frame->len+2)/3)+1, written=0;
    std::unique_ptr<unsigned char[]> data(new(std::nothrow) unsigned char[room]);
    if(data && !mbedtls_base64_encode(data.get(),room,&written,frame->buf,frame->len)){
      p["jpeg"]=reinterpret_cast<char*>(data.get());
      ok=!p.overflowed();
    }
  }
  esp_camera_fb_return(frame);
  return ok;
}

void pollCamera(){
  JsonDocument blank,cmd,p,response;
  blank.to<JsonObject>();
  if(!rpc("take",blank,cmd)||cmd["action"].isNull())return;
  for(auto field:{"session","commandId","cycle","capture"})p[field]=cmd[field];
  bool ok=capture(cmd,p);
  // A lost response must never cause an automatic repeat capture.
  if(rpc(ok?"image":"fault",p,response) && response["accepted"]==true)
    Serial.println(ok?"Image delivered":"Camera fault recorded");
}
#endif

void setup(){
  Serial.begin(115200);
  if(!strlen(WIFI_SSID)||strlen(DEVICE_SECRET)<32){
    Serial.println("Provision this board before use.");
    while(true)delay(1000);
  }
#ifdef GA_CAMERA
  if(!initCamera()){Serial.println("Camera failed");while(true)delay(1000);}
#endif
  WiFi.mode(WIFI_STA);WiFi.setAutoReconnect(true);WiFi.begin(WIFI_SSID,WIFI_PASSWORD);
  configTime(0,0,"pool.ntp.org","time.google.com");
  transport.setCACert(GREENARK_CA);
  broker.setServer(GREENARK_HOST,GREENARK_PORT);
  broker.setSocketTimeout(3);
  broker.setCallback([](char* topic,byte* msg,unsigned int len){
    // The broker cannot command movement or capture. Ignore every other payload.
    if(!strcmp(wakeTopic,topic)&&len==5&&!memcmp(msg,"check",5))wake=true;
  });
}

void loop(){
  if(WiFi.status()!=WL_CONNECTED||time(nullptr)<1700000000){delay(150);return;}
  uint32_t t=millis();
  if(!lastStatus||t-lastStatus>=interval){lastStatus=t;status();}
  if(strlen(MQTT_PASSWORD)&&!broker.connected()&&(!lastConnect||millis()-lastConnect>=15000)){
    lastConnect=millis();
    const String id=String("ga-")+KIND+"-"+String((uint32_t)ESP.getEfuseMac(),HEX);
    if(broker.connect(id.c_str(),MACHINE_ID "-" KIND,MQTT_PASSWORD)){
      broker.subscribe(wakeTopic,1);Serial.println("MQTT connected");
    }else Serial.printf("MQTT unavailable (%d)\n",broker.state());
  }
  broker.loop();
  t=millis();
  if((wake&&t-lastTake>=600)||t-lastTake>=5000){
    const bool notified=wake;
    if(notified) Serial.println("MQTT wake received");
    lastTake=t;wake=false;
#ifdef GA_CAMERA
    pollCamera();
#else
    // This target is deliberately unable to take or acknowledge actuator commands.
    if(notified && t-lastStatus>=2000){lastStatus=t;status();}
    // Integrate your calibrated controller here following direct/README.md.
#endif
  }
  delay(10);
}
