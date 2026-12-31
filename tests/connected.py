"""Verify the actual website through MQTT on loopback using only test doubles for external systems."""
import os
import sys
from datetime import datetime,timezone
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from subprocess import Popen, PIPE
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright

@contextmanager
def bench():
    directory=Path(os.getenv("GREENARK_BENCH_DIST","/tmp/ga-live-dist"))
    assert directory.joinpath('index.html').exists()
    with ThreadingHTTPServer(('127.0.0.1',4180),partial(SimpleHTTPRequestHandler,directory=directory)) as http:
        Thread(target=http.serve_forever,daemon=True).start()
        with Popen(['node','tests/bench.mjs',sys.argv[1]],stdout=PIPE,text=True) as proc:
            try:
                assert proc.stdout.readline().strip()=='local bench ready'
                yield
            finally:
                proc.terminate()
                http.shutdown()
                print(proc.stdout.read())
with bench(),sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'))
    page=browser.new_page(viewport={'width':390,'height':920})
    page.set_default_timeout(25000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m: print(m.text[:120]) if m.type=='error' else None)
    page.add_init_script("""localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token:'local-test',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'test-user'}}))""")
    def route(r):
        req=r.request
        if req.url.startswith('http://127.0.0.1:4180/'):
            return r.continue_()
        if not req.url.startswith('http://127.0.0.1:4182/'):
            return r.abort()
        name=req.url.split('?')[0].split('/')[-1]
        data=[]
        if name=='profiles':
            data={'id':'test-user','name':'Test operator','role':'user','suspended':False}
        if name=='machines':
            data=[{'id':'machine1','name':'Machine 1','settings':{'lab':False,'tokens':True},'bins':[64,40,20,0],'status':'Available','revision':1,'applied':1,'last_seen':datetime.now(timezone.utc).isoformat()}]
        r.fulfill(json=data,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'})
    page.route('**/*',route)
    page.route_web_socket('ws://127.0.0.1:4182/**',lambda socket:None)
    page.add_init_script("localStorage.setItem('ga:demoV1', 'invalid legacy demo')")
    page.goto('http://127.0.0.1:4180/#home')
    page.get_by_text('No deposits to show.',exact=True).wait_for()
    assert page.locator('.amount').inner_text().strip().split()[0]=='0'
    assert page.locator('.stat strong').all_inner_texts()==['0','0','0','—']
    assert not page.locator('.demoTag, .demoNote, nav a[href="#admin"]').count()
    page.evaluate("location.hash='leaderboard'")
    page.get_by_text('No ranked members yet.',exact=True).wait_for()
    page.evaluate("location.hash='rewards'")
    page.get_by_text('No claims yet.',exact=True).wait_for()
    page.evaluate("location.hash='machine'")
    assert 'simulat' not in page.locator('body').inner_text().lower()
    page.get_by_text('Connect & start',exact=True).wait_for()
    assert not page.locator('.testPanel').count()
    page.get_by_text('Connect & start',exact=True).click()
    page.evaluate("""() => {
      window.sawScan = false;
      const observer = new MutationObserver(() => {
        if (document.querySelector('.scanReport .photo i') && document.body.textContent.includes('Scanning with YOLO')) {
          window.sawScan = true;
          observer.disconnect();
        }
      });
      observer.observe(document.body, {childList:true,subtree:true});
    }""")
    page.get_by_text('Open lid',exact=True).click()
    page.wait_for_selector('.scanReport img')
    page.wait_for_function('window.sawScan')
    page.wait_for_selector('.scanResult')
    page.get_by_text('Deposit successful').wait_for()
    print(page.locator('main').inner_text())
    assert 'Metal can' in page.locator('.scanResult h2').inner_text()
    assert '1/5' in page.locator('.metrics').inner_text()
    assert '+5 points' in page.locator('main').inner_text()
    assert page.evaluate('document.documentElement.scrollWidth')<=390
    page.get_by_text('End session',exact=True).click()
    page.get_by_text('Claim reward',exact=True).click()
    page.get_by_text('Reward collected').wait_for()
    page.wait_for_selector('.amount')
    assert not errors,errors
    print("Connected web flow passed from session start through the camera, YOLO, sort, drop, reward and automatic return.")
