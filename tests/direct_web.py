"""Real browser MQTT 5 client, ONNX inference and UI. All network peers isolated."""
import base64
from datetime import datetime, timezone
import os
from pathlib import Path
import sys
from uuid import uuid4
from playwright.sync_api import sync_playwright

base = "http://127.0.0.1:4173/"
project = os.getenv("GREENARK_TEST_PROJECT", "xxcrnhzfhzzngzplapda")
image = "data:image/jpeg;base64," + base64.b64encode(Path(sys.argv[1]).read_bytes()).decode()
session, capture = str(uuid4()), str(uuid4())
errors, messages, scores = [], [], []
state = dict(session=session, remainingMs=10000, deposits=[], rewardEnabled=True)

def waiting(phase, target):
    state.update(phase=phase, command=str(uuid4()), wake=target)

def update(req):
    op = req["op"]
    if op == "join":
        state.update(phase="ready")
        return dict(state, wakePassword="isolated-only")
    assert req["sid"] == session
    if op == "open":
        waiting("opening", "controller")
    if op == "scores":
        assert req["payload"]["capture"] == capture
        row = req["payload"]["scores"]
        assert len(row) == 3 and row[0] > max(row[1:])
        scores.extend(row)
        waiting("position", "controller")
    if op == "end":
        state.update(phase="summary")
    if op == "claim":
        waiting("paying", "controller")
    if op == "sync" and "wake" in state:
        phase = state["phase"]
        if len(messages) >= {"opening":1, "capture":2, "position":3, "tip":4, "paying":5}[phase]:
            state.pop("wake")
            if phase == "opening":
                waiting("capture", "camera")
            if phase == "capture":
                state.update(phase="classify", capture=capture)
                return dict(state, image=image)
            if phase == "position":
                waiting("tip","controller")
            if phase == "tip":
                state.update(phase="success", deposits=[dict(id=str(uuid4()), machine="machine1",
                    owner="local", material="metal", points=5, session=session, created_at=now())])
            if phase == "paying":
                state.update(phase="claimed")
    return state

def now():
    return datetime.now(timezone.utc).isoformat()

def route(r):
    request = r.request
    if request.url.startswith(base) and request.method == "GET":
        return r.continue_()
    name = request.url.split("?")[0].split("/")[-1]
    if not request.url.startswith("https://" + project + ".supabase.co/rest/v1/") or (
            request.method not in ("GET","OPTIONS") and name not in ("rankings","greenark_action")):
        errors.append("Unexpected request " + name)
        return r.abort()
    data = []
    if name == "profiles":
        data = dict(id="local",name="Local",role="user",suspended=False,photo_test_machines=[])
    if name == "machines":
        data = [dict(id="machine1",name="Machine 1",settings=dict(tokens=True, automatic=True),
             bins=[10,20,30,40],status="Available",revision=2,applied=2,control_enabled=True,
             last_seen=now(),camera_seen=now(),controller_ready=True)]
    if request.method == "POST" and name == "greenark_action":
        data = update(request.post_data_json)
    r.fulfill(json=data,headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*",
                                 "Access-Control-Allow-Methods":"GET,POST,OPTIONS"})

def socket(ws):
    if ws.url.startswith("wss://" + project + ".supabase.co/realtime/"):
        return
    assert ws.url == "wss://i5660668.aka.ap-southeast-1.emqxsl.com:8084/mqtt",ws.url
    buf = bytearray()
    def packet(data):
        buf.extend(data)
        while len(buf)>=2:
            length = 0
            for i in range(1,5):
                if len(buf)<=i:
                    return
                length += (buf[i]&127) << (7*(i-1))
                if buf[i]<128:
                    break
            end=i+1+length
            if end>len(buf):
                return
            typ=buf[0]
            body=bytes(buf[i+1:end])
            del buf[:end]
            if typ==16:
                assert b"MQTT\x05" in body and b"machine1-web-wake" in body and b"isolated-only" in body
                ws.send(b"\x20\x03\x00\x00\x00")
            elif typ==50:
                stop=2+int.from_bytes(body[:2],"big")
                topic=body[2:stop].decode()
                assert topic.startswith("greenark/machine1/wake/")
                assert body[stop+2:]==b"\x05\x02\x00\x00\x00\x03check"
                messages.append(topic.split("/")[-1])
                ws.send(b"\x40\x02"+body[stop:stop+2])
            else:
                assert typ==224,typ
    ws.on_message(packet)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM","/usr/bin/chromium"))
    page=browser.new_page(viewport={"width":390,"height":844})
    page.set_default_timeout(18000)
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.add_init_script("""localStorage.setItem("sb-%s-auth-token",JSON.stringify({
        access_token:"test-only",refresh_token:"test-only",expires_at:Date.now()/1000+3600,user:{id:"local"}
    }))""" % project)
    page.route("**/*",route)
    page.route_web_socket("**/*",socket)
    try:
        page.goto(base+"?machine=machine1#machine")
        page.wait_for_url("**#home")
        page.wait_for_timeout(600)
        for label in ["Start Machine","Connect & start","Open lid","End session","Claim reward"]:
            page.get_by_role("button",name=label,exact=True).click()
        page.get_by_text("Reward collected",exact=True).first.wait_for()
        page.wait_for_url("**#home",timeout=6000)
        assert messages == ["controller","camera","controller","controller","controller"]
        assert not errors and len(scores)==3,errors
        print("PASS Direct MQTT, real ONNX metal scores, one confirmed drop, reward, home",messages,scores)
    except Exception:
        print("Error",errors,messages,state.get("phase"),page.locator("body").inner_text()[:580])
        raise
    finally:
        browser.close()
