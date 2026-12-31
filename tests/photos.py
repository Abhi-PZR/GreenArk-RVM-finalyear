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
    settings = dict(testAccess="photo", lab=True, upload=True, camera=True, esp=True)
    def route(r):
        request = r.request
        if request.url.startswith(base) and request.method == "GET":
            return r.continue_()
        name = request.url.split("?")[0].split("/")[-1]
        if not request.url.startswith("https://" + project + ".supabase.co/rest/v1/") or (
                request.method not in ("GET","OPTIONS") and name != "rankings"):
            errors.append("Unexpected request: " + name)
            return r.abort()
        data = []
        if name == "profiles":
            data = profile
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
    def open_machine():
        page.goto(base+"?machine=machine1#machine")
        page.reload()
        page.get_by_text("Machine deposits",exact=True).wait_for()
        assert not page.locator('nav a[href="#admin"]').count()
        for label in ("ESP32 capture","Connect & start","Open lid"):
            assert not page.get_by_text(label,exact=True).count()
    def click(label):
        page.get_by_role("button", name=label,exact=True).click()
    def snap(label):
        if os.getenv("GREENARK_SCREENSHOTS"):
            page.wait_for_timeout(500)
            page.screenshot(path=str(Path(os.environ["GREENARK_SCREENSHOTS"])/("Photo-"+label+".png")), full_page=True)
    for access, lab, ids in [("photo",True,[]), ("photo",True,["machine2"]),
                             ("admin",True,["machine1"]), ("photo",False,["machine1"])]:
        settings.update(testAccess=access,lab=lab)
        profile["photo_test_machines"]=ids
        open_machine()
        assert not page.locator(".testPanel").count()
    settings.update(lab=True, camera=False)
    open_machine()
    assert not page.get_by_text("Camera",exact=True).count()
    page.get_by_text("Upload image",exact=True).wait_for()
    settings.update(camera=True,upload=False)
    open_machine()
    assert not page.get_by_text("Upload image",exact=True).count()
    page.get_by_text("Camera",exact=True).wait_for()
    settings.update(upload=True)
    open_machine()
    snap("start")
    for model in ("11","26"):
        page.get_by_label("Photo model").select_option(model)
        with page.expect_file_chooser() as chooser:
            click("Upload image")
        chooser.value.set_files(sys.argv[1])
        page.wait_for_selector(".scanResult",timeout=60000)
        result = page.locator(".scanResult").inner_text()
        print(result)
        assert "Metal can" in page.locator(".scanResult h2").inner_text()
        assert "YOLO"+model+"n" in result and "points" not in result
        assert page.locator(".confidence i").count()==3
        assert not page.locator(".mockSort").count()
        assert page.evaluate("document.documentElement.scrollWidth")<=390
        snap(model)
        click("Done testing")
    click("Camera")
    page.wait_for_function("document.querySelector('video')?.videoWidth>0")
    click("Capture photo")
    page.wait_for_selector(".scanResult",timeout=60000)
    assert page.locator(".scanReport img").evaluate("e=>e.naturalWidth")>0
    assert not page.locator("video").count()
    click("Done testing")
    click("Back to home")
    page.get_by_text("No deposits to show.",exact=True).wait_for()
    assert page.locator(".amount").inner_text().strip().split()[0]=="0"
    assert not errors,errors
    browser.close()
    print("Camera, uploads, both models, test access and zero machine or reward activity passed.")
