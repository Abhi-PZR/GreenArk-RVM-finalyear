"""Run after npm run demo with dist-demo/ served on localhost, passing a test photo."""
import os
import sys
from playwright.sync_api import sync_playwright
from pathlib import Path

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
        args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    for edition in ['Preview', 'Demo']:
        page=browser.new_page(viewport={'width':390,'height':844})
        page.set_default_timeout(12000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(os.getenv("GREENARK_DEMO_URL","http://127.0.0.1:4169/")+'GreenArk-'+edition+'.html',timeout=60000)
        page.wait_for_selector('.amount')
        page.context.set_offline(True)
        def click(text):
            page.get_by_text(text,exact=True).first.click()
        def go(path):
            page.evaluate('(p)=>location.hash=p',path)
            page.wait_for_timeout(500)
        def snap(name):
            if os.getenv('GREENARK_SCREENSHOTS'):
                page.set_viewport_size({'width':390,'height':1150})
                page.wait_for_timeout(650)
                page.screenshot(path=str(Path(os.environ['GREENARK_SCREENSHOTS'])/(name+'.png')),full_page=True)
        click('Start Machine')
        click('Connect & start')
        page.wait_for_selector('[data-color=green]')
        if edition=='Preview':
            snap('GreenArk-Timer')
            for color in ['amber','red']:
                page.wait_for_selector('[data-color='+color+']')
            page.wait_for_selector('.amount')
            assert 'inactivity' in page.locator('body').inner_text()
            click('Start Machine')
            click('Connect & start')
            click('Back to home')
            page.wait_for_selector('.amount')
            go('admin/lab')
            page.get_by_text('Try the simulator').wait_for()
            assert not errors,errors
            print('Quick preview passes offline countdown, inactivity and zero-deposit exit.')
            continue
        with page.expect_file_chooser() as choose:
            click('Upload image')
        choose.value.set_files(sys.argv[1])
        page.wait_for_selector('.scanResult',timeout=65000)
        print(page.locator('.scanResult').inner_text())
        assert page.locator('.confidence i').count()==3
        assert page.locator('.scanReport img').evaluate('e=>e.naturalWidth')>0
        assert page.evaluate('document.documentElement.scrollWidth')<=390
        snap('GreenArk-Scan')
        page.wait_for_timeout(5200)
        click('Done testing')
        page.wait_for_selector('.timerCircle')
        click('Cancel session')
        page.wait_for_selector('.amount')
        page.wait_for_function("document.querySelector('.amount').innerText.includes('655')")
        click('Start Machine')
        click('Camera')
        page.wait_for_function("document.querySelector('video')?.videoWidth>0")
        click('Capture photo')
        page.wait_for_selector('.scanResult',timeout=60000)
        click('Done testing')
        go('admin/lab')
        page.locator('input[type=file]').set_input_files(sys.argv[1])
        page.get_by_text('What is the actual item?').wait_for(timeout=60000)
        assert 'YOLO26n' in page.locator('main').inner_text()
        print('Both models compared offline.')
        go('admin/settings')
        page.get_by_role('switch',name='Device camera',exact=True).uncheck()
        page.get_by_role('switch',name='ESP32 test capture',exact=True).check()
        click('Save & apply')
        page.get_by_text('Saved successfully').wait_for()
        go('machine')
        assert not page.get_by_text('Camera',exact=True).is_visible()
        assert page.get_by_text('Upload image',exact=True).is_visible()
        assert page.get_by_text('ESP32 capture',exact=True).is_disabled()
        go('admin/settings')
        page.get_by_role('switch',name='YOLO testing mode').uncheck()
        click('Save & apply')
        go('machine')
        assert not page.locator('.testPanel').count()
        go('admin/mqtt')
        assert 'ready' in page.locator('.monitorLog').inner_text()
        assert not errors,errors
        print('Full offline demo passes upload, camera, model, no credit, switches, simulated logs.')
