"""Check the hosted build with a fresh browser. No account creation or server writes."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

url = os.getenv("GREENARK_URL", "http://localhost:4173/").rstrip("/") + "/"
pictures = os.getenv("GREENARK_SCREENSHOTS")
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"))
    page = browser.new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""localStorage.setItem('ga:demoV1', '{"people":[{"name":"Stale account"}]}')""")
    def check(heading):
        page.get_by_role("heading", name=heading, exact=True).wait_for()
        assert not page.locator(".amount, .testPanel, nav, .demoTag, .demoNote").count()
        body = page.locator("body").inner_text().lower()
        assert all(word not in body for word in ["stale account", "demo mode", "simulat", "start machine"])
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), heading
    def click(label):
        page.get_by_role("button", name=label, exact=True).click()
    for width in [390, 768, 1440]:
        page.set_viewport_size({"width": width, "height": 844})
        page.goto(url)
        check("Welcome back")
        page.evaluate("document.fonts.ready")
        if pictures:
            page.wait_for_timeout(500)
            page.screenshot(path=str(Path(pictures) / f"GreenArk-SignIn-{width}.png"),full_page=True)
        click("Create account")
        check("Create account")
        page.get_by_label("Full name").wait_for()
        click("Back to sign in")
        click("Forgot password?")
        check("Forgot password")
        click("Back to sign in")
        check("Welcome back")
    for route in ["#home", "#history", "#rewards", "#leaderboard", "#admin/simulator", "?machine=machine1#machine"]:
        page.goto(url + route)
        check("Welcome back")
    assert not errors, errors
    browser.close()
    print("Sign-in, registration, recovery, protected pages, QR entry and stale demo storage passed.")
