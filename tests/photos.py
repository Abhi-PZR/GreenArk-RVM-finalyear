"""Test real inference in a hosted build with all account and machine traffic isolated locally."""
import os
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

base = "http://127.0.0.1:4173/"
project = os.getenv("GREENARK_TEST_PROJECT", "xxcrnhzfhzzngzplapda")
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.set_default_timeout(30000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""localStorage.setItem("sb-%s-auth-token", JSON.stringify({
        access_token:"test-only",refresh_token:"test-only",expires_at:Date.now()/1000+3600,user:{id:"local"}
    }))""" % project)
    profile = dict(id="local", name="Local", role="user", suspended=False, photo_test_machines=[])
    messages, events, turns, saved = [], [], [], []
    page.on("console",lambda m:messages.append(m.text))
    settings = dict(hardwareRequired=False,debug=True,returnHome=1,resultTime=2,delay=.5,settle=.2,capture=0,scanTime=.5,openWait=5,testAccess="photo", lab=True, upload=True, camera=True, esp=True)
    def route(r):
        request = r.request
        if request.url.startswith(base) and request.method == "GET":
            return r.continue_()
        if request.url==base+"api/test-events":
            batch=request.post_data_json["events"]
            events.extend(batch)
            assert request.headers["authorization"]=="Bearer test-only"
            return r.fulfill(json=dict(topic="greenark/machine1/test/events", traces=[
              dict(payload=e,publishedAt=1,ackAt=2,receivedAt=3) for e in batch]))
        name = request.url.split("?")[0].split("/")[-1]
        if not request.url.startswith("https://" + project + ".supabase.co/rest/v1/") or (
                request.method not in ("GET","OPTIONS") and name not in ("rankings","software_turn","manage")):
            errors.append("Unexpected request: " + name)
            return r.abort()
        data = []
        if name=="software_turn" and request.method=="POST":
            op = request.post_data_json["op"]
            turns.append(op)
            data=dict(phase={"join":"ready","open":"scanning","release":"ended","sync":"scanning"}[op],seconds=settings["openWait"])
        if name=="manage" and request.method=="POST":
            saved.append(request.post_data_json)
            settings.update(saved[-1]["payload"]["settings"])
        if name == "profiles":
            data = profile if "id=eq." in request.url else [profile]
        if name == "machines":
            data = [dict(id="machine1",name="Machine 1",settings=settings,
                         bins=[0,0,0,0],status="Offline",revision=2,applied=0)]
        r.fulfill(json=data,headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*",
                                     "Access-Control-Allow-Methods":"GET,POST,OPTIONS"})
    page.route("**/*",route)
    def socket(ws):
        if not ws.url.startswith("wss://" + project + ".supabase.co/realtime/"):
            errors.append("Unexpected socket")
    page.route_web_socket("**/*",socket)
    def click(name):
        page.get_by_role("button",name=name,exact=True).click()
    def snap(name):
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"),name
        if os.getenv("GREENARK_SCREENSHOTS"):
            page.wait_for_timeout(420)
            page.screenshot(path=str(Path(os.environ["GREENARK_SCREENSHOTS"])/(name+".png")), full_page=True)
    def home():
        page.wait_for_url("**#home")
        page.get_by_role("button",name="Start Machine",exact=True).wait_for()
    def enter(scan=True):
        page.goto(base+"?machine=machine1#machine")
        page.reload()
        home()
        page.wait_for_timeout(700)
        click("Start Machine")
        assert page.get_by_label("Machine name").input_value()=="machine1"
        for label in ["Upload image","Camera","Open lid"]:
            assert not page.get_by_role("button",name=label,exact=True).count()
        click("Connect & start")
        page.get_by_role("button",name="Open lid",exact=True).wait_for()
        snap("Ready")
        if scan:
            click("Open lid")
            page.get_by_text("Scan your item",exact=True).wait_for()
    enter(False)
    click("Cancel session")
    home()
    assert not page.get_by_text("Session complete",exact=True).count()
    settings["openWait"]=3
    enter(False)
    home()
    page.wait_for_timeout(250)
    assert "SESSION_TIMEOUT" in [e["action"] for e in events]
    settings["openWait"]=5
    for access,lab,ids in [("photo",True,[]),("photo",True,["machine2"]),("admin",True,["machine1"]),("photo",False,["machine1"])]:
        settings.update(testAccess=access,lab=lab)
        profile["photo_test_machines"]=ids
        enter()
        assert not page.locator(".scanChoices").count()
        click("Cancel session")
        home()
    settings.update(lab=True,camera=False)
    enter()
    assert not page.get_by_text("Camera",exact=True).count()
    click("Cancel session")
    home()
    settings.update(camera=True,upload=False)
    enter()
    assert not page.get_by_text("Upload image",exact=True).count()
    click("Camera")
    page.wait_for_function("document.querySelector('video')?.videoWidth>0")
    click("Capture photo")
    page.wait_for_selector(".scanReport img")
    assert page.locator(".scanReport img").evaluate("e=>e.naturalWidth>0")
    assert not page.locator("video").count()
    click("Cancel session")
    home()
    settings.update(upload=True)
    enter()
    snap("Scan")
    assert not page.get_by_text("ESP32 capture",exact=True).count()
    for model in ("11","26"):
        page.get_by_label("Photo model").select_option(model)
        with page.expect_file_chooser() as chooser:
            click("Upload image")
        chooser.value.set_files(sys.argv[1])
        page.wait_for_selector(".scanResult",timeout=60000)
        result=page.locator(".scanResult").inner_text()
        print(result)
        assert "Metal can" in result and "YOLO"+model+"n" in result
        assert page.locator(".confidence i").count()==3
        snap("Result"+model)
        click("Continue deposit" if model=="11" else "End session")
    page.get_by_text("10 test points",exact=True).first.wait_for()
    snap("Reward")
    click("Claim reward")
    page.get_by_text("Test reward claimed",exact=True).wait_for()
    home()
    page.wait_for_timeout(350)
    assert page.locator(".amount").inner_text().strip().split()[0]=="0"
    assert all(any(key in m for m in messages) for key in ["[MQTT] PUBLISH","[MQTT] PUBACK","[MQTT] RECEIVED"])
    actions=[e['action'] for e in events]
    assert all(a in actions for a in ["START_MACHINE","SESSION_START","OPEN_LID","OBJECT_DETECTED","CLOSE_LID","CAPTURE_IMAGE","METAL_DETECTED","DEPOSIT_COMPLETE","CONTINUE_DEPOSIT","END_SESSION","CLAIM_REWARD","MACHINE_IDLE"])
    assert not any("image" in e for e in events)
    assert not errors,errors
    profile.update(role="admin")
    page.goto(base+"#admin/timing")
    page.reload()
    page.get_by_role("heading",name="Timing & automation",exact=True).wait_for()
    snap("Timing")
    click("Increase Open lid response")
    assert page.locator("#openWait").input_value()=="6"
    click("Decrease Open lid response")
    page.locator("#openWait").fill("10")
    click("Save & apply")
    page.wait_for_timeout(500)
    assert saved and saved[-1]["payload"]["settings"]["openWait"]==10
    assert not errors,errors
    browser.close()
    print("PASS Home, access, expiry, mobile timing controls, camera, both models, test MQTT event order and reward isolation")
