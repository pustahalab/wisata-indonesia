"""Actual browser screenshots of a test-only virtual camera with a real QR decoder.
Requires Python Playwright, Chromium, Node, FFmpeg, npm dependencies and jsQR 1.4.0.
No production service or physical camera is used.
"""
import argparse, json, os, pathlib, subprocess, tempfile, time
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser()
parser.add_argument('api_package',help='Extracted Squad 5 package with npm ci completed')
parser.add_argument('jsqr_js',help='Path to jsqr/dist/jsQR.js (jsqr@1.4.0)')
parser.add_argument('evidence_dir',help='Output directory')
parser.add_argument('--chromium',help='Path to executable if bundled Chromium unavailable')
args=parser.parse_args()
output=pathlib.Path(args.evidence_dir).resolve(); output.mkdir(parents=True,exist_ok=True)
harness=pathlib.Path(__file__).resolve().with_name('qr-camera-harness.cjs')
with tempfile.TemporaryDirectory(prefix='issue37-camera-') as d:
 work=pathlib.Path(d)
 server=subprocess.Popen(['node',str(harness),str(pathlib.Path(args.api_package).resolve()),str(work),str(pathlib.Path(args.jsqr_js).resolve())],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 try:
  ready=work/'ready.json'
  for _ in range(120):
   if ready.exists(): break
   if server.poll() is not None:raise RuntimeError(server.stdout.read())
   time.sleep(.15)
  config=json.loads(ready.read_text())
  results=[]
  with sync_playwright() as p:
   for case in config['cases']:
    source=work/(case+'.png'); video=work/(case+'.y4m')
    subprocess.run(['ffmpeg','-v','error','-y','-loop','1','-i',str(source),'-vf','scale=440:440:flags=neighbor,pad=640:480:(ow-iw)/2:(oh-ih)/2:white','-t','2','-r','10','-pix_fmt','yuv420p',str(video)],check=True)
    kwargs={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+str(video)]}
    if args.chromium:kwargs['executable_path']=args.chromium
    browser=p.chromium.launch(**kwargs)
    try:
     page=browser.new_page(viewport={'width':1280,'height':850},device_scale_factor=1)
     page.goto(config['origin']+'/?case='+case,wait_until='networkidle')
     page.get_by_role('button',name='Mulai pemindaian virtual').click(timeout=10000)
     page.wait_for_function('window.testResult !== undefined',timeout=20000)
     row=page.evaluate('window.testResult')
     row['browser']=browser.version
     page.screenshot(path=str(output/(case+'-virtual-camera.png')),full_page=True)
     results.append(row);print(json.dumps(row,ensure_ascii=False),flush=True)
    finally:browser.close()
  summary={'environment':{'dateUTC':config['utcDate'],'node':config['node'],'camera':'Chromium virtual camera fed by PNG→Y4M (synthetic)','decoder':'jsQR 1.4.0'},'results':results,'pass':sum(x['result']=='PASS' for x in results),'fail':sum(x['result']=='FAIL' for x in results),'error':sum(x['result']=='ERROR' for x in results)}
  (output/'qr-camera-output.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
  print(json.dumps({'pass':summary['pass'],'fail':summary['fail'],'error':summary['error']}),flush=True)
  if summary['fail'] or summary['error']:raise SystemExit(1)
 finally:
  server.terminate()
  try:server.wait(timeout=5)
  except subprocess.TimeoutExpired:server.kill();server.wait()
