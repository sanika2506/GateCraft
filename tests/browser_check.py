"""Browser acceptance check for GateCraft Lite.

Needs Python with Playwright:  pip install playwright && playwright install chromium
Run from anywhere:             python tests/browser_check.py
Set CHROME=/path/to/chrome to use an installed browser instead.
"""
import asyncio, json, os, pathlib
from playwright.async_api import async_playwright
URL = os.environ.get('GATECRAFT_URL') or (pathlib.Path(__file__).resolve().parent.parent / 'index.html').as_uri()
LAUNCH = {'args': ['--no-sandbox', '--allow-file-access-from-files']}
if os.environ.get('CHROME'): LAUNCH['executable_path'] = os.environ['CHROME']
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)
        ctx = await b.new_context(viewport={'width':1440,'height':900}, accept_downloads=True)
        pg = await ctx.new_page()
        errs=[]
        pg.on('console', lambda m: errs.append(m.type+': '+m.text) if m.type in ('error','warning') else None)
        pg.on('pageerror', lambda e: errs.append('PAGEERROR '+str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1800)
        ev = pg.evaluate
        to_bench = lambda: pg.evaluate("document.getElementById('bench').scrollIntoView({behavior:'instant'})")
        await to_bench(); await pg.wait_for_timeout(400)
        async def cell_xy(cx, cy):  # board px → client
            return await ev("""([x,y])=>{const s=document.getElementById('board');const p=s.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(s.getScreenCTM());return [q.x,q.y]}""",[cx,cy])
        async def click_board(x,y):
            X,Y = await cell_xy(x,y); await pg.mouse.click(X,Y)
        async def pin(id): await pg.locator(f'[data-pin="{id}"] .pin-hit').click(force=True)
        st = lambda: ev("({gates:[...GC.app.state.circuit.gates.keys()], wires:[...GC.app.state.circuit.wires.values()].map(w=>w.from+'>'+w.to), tick:GC.app.state.tick, mode:GC.app.ui.mode, status:document.getElementById('status').textContent})")
        def ok(condition, message):
            if not condition:
                raise AssertionError(message)
            print('PASS ' + message)

        # --- half adder first-10-seconds
        await pg.locator('[data-id="g2"] .gate-hit').click(force=True)   # flip B
        s = await ev("[GC.app.state.pinState.get('g3:out'),GC.app.state.pinState.get('g4:out'),document.getElementById('equation').textContent]")
        ok(s[0]==1 and s[1]==0, 'outputs hold after flipping B '+str(s))
        await pg.click('#btn-step')
        s = await ev("[GC.app.state.pinState.get('g3:out'),GC.app.state.pinState.get('g4:out'),document.getElementById('equation').textContent,GC.app.state.tick]")
        ok(s[:2]==[0,1] and s[3]==1 and '1 + 1 = 10' in s[2], 'one tick later reads 1 + 1 = 10: '+str(s))

        # --- checkpoint 1: build AND circuit by hand
        await pg.click('[data-action="clear"]'); await pg.click('#clear-confirm')
        ok((await st())['gates']==[], 'clear empties the board')
        async def place(part, cx, cy):
            await pg.click(f'[data-part="{part}"]'); await click_board(cx*40+ (60 if part in('AND','OR','XOR','NOR','NOT') else 40), cy*40+40)
        await place('TOGGLE',3,3); await place('TOGGLE',3,8); await place('AND',10,5); await place('LED',18,5)
        s = await st(); ok(s['gates']==['g1','g2','g3','g4'], 'placed four parts '+str(s['gates']))
        await pg.click('[data-part="OR"]'); await click_board(10*40+60,5*40+40)
        s = await st(); ok(len(s['gates'])==4 and s['mode']=='place', 'overlap rejected: '+s['status'])
        await pg.keyboard.press('Escape')
        await pin('g1:out'); await pin('g3:in0'); await pin('g2:out'); await pin('g3:in1'); await pin('g3:out'); await pin('g4:in0')
        s = await st(); ok(len(s['wires'])==3, 'three wires '+str(s['wires']))
        # rejects
        await pin('g1:out'); await pin('g3:in0'); s= await st(); ok(len(s['wires'])==3 and 'already wired' in s['status'], 'occupied input keeps wire: '+s['status'])
        await pin('g2:out'); s=await st(); ok('outputs' in s['status'].lower(), 'out-out rejected: '+s['status'])
        await pg.keyboard.press('Escape'); ok((await st())['mode']=='idle','escape cancels wire')
        await pin('g3:in0'); await pin('g3:in1'); s=await st(); ok('inputs' in s['status'].lower(), 'in-in rejected: '+s['status']); await pg.keyboard.press('Escape')
        # truth table
        res=[]
        for a,bv in [(0,0),(0,1),(1,0),(1,1)]:
            await ev("([a,b])=>{const A=GC.app.state.circuit.toggles; if(A.get('g1')!==a) GC.app.flipToggle('g1'); if(A.get('g2')!==b) GC.app.flipToggle('g2');}",[a,bv])
            await pg.click('#btn-step'); res.append(await ev("GC.app.state.pinState.get('g4:in0')||0"))
        ok(res==[0,0,0,1], 'AND truth table by UI '+str(res))
        # toggle by click vs drag
        v0 = await ev("GC.app.state.circuit.toggles.get('g1')")
        X,Y = await cell_xy(3*40+34,3*40+50)
        await pg.mouse.move(X,Y); await pg.mouse.down(); await pg.mouse.move(X+40,Y+70,steps=6); await pg.mouse.up()
        s2 = await ev("[GC.app.state.circuit.toggles.get('g1'), GC.app.state.circuit.gates.get('g1').x, GC.app.state.circuit.gates.get('g1').y]")
        ok(s2[0]==v0 and (s2[1],s2[2])!=(3,3), 'dragging a switch moves it without flipping '+str(s2))
        await pg.mouse.click(*(await cell_xy(s2[1]*40+34,s2[2]*40+50)))
        ok((await ev("GC.app.state.circuit.toggles.get('g1')"))!=v0, 'click flips switch')
        # move AND
        X,Y = await cell_xy(10*40+60,5*40+40)
        await pg.mouse.move(X,Y); await pg.mouse.down(); await pg.mouse.move(X+90,Y+60,steps=8); await pg.mouse.up()
        g = await ev("GC.app.state.circuit.gates.get('g3')"); ok((g['x'],g['y'])!=(10,5), 'AND moved to '+str((g['x'],g['y'])))
        # start a wire from AND output then delete gate
        await pin('g3:out'); await pg.mouse.move(X+300,Y+200)
        ok(await pg.locator('#layer-overlay .pending').count()==1,'pending wire preview visible')
        await ev("GC.app.removeGate('g3')")
        s=await st(); ok(s['wires']==[] and 'g3' not in s['gates'] and s['mode']=='idle','gate delete removes 3 wires and pending wire: '+s['status'])
        ok(await pg.locator('#layer-overlay .pending').count()==0 and await pg.locator('.wire').count()==0,'no stray wire nodes on screen')
        await pg.click('#btn-step'); ok(True,'step after delete')
        # delete via keyboard + wire click
        await place('NOT',10,12)
        ids = (await st())['gates']; nid = ids[-1]
        await pin('g2:out'); await pin(nid+':in0')
        ok(len((await st())['wires'])==1,'wire to new NOT ('+nid+')')
        await pg.mouse.click(*(await ev("()=>{const w=document.querySelector('.wire .wire-hit');const q=w.getPointAtLength(w.getTotalLength()/2);const s=document.getElementById('board');const p=s.createSVGPoint();p.x=q.x;p.y=q.y;const r=p.matrixTransform(s.getScreenCTM());return [r.x,r.y]}")))
        ok(len((await st())['wires'])==0,'clicking a wire removes it')
        await pg.locator(f'[data-id="{nid}"] .gate-hit').click(force=True); await pg.keyboard.press('Delete')
        ok(nid not in (await st())['gates'],'Delete key removes selected part')
        # keyboard placement
        await pg.keyboard.press('4'); await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter')
        s=await st(); ok(len(s['gates'])==4 and s['mode']=='idle','keyboard placed XOR: '+s['status'])

        # --- checkpoint 2
        await pg.click('.presets [data-preset="sr-latch"]'); await pg.wait_for_timeout(900)
        await pg.locator('[data-id="g2"] .gate-hit').click(force=True)
        tr=[]
        q = "[GC.app.state.pinState.get('g3:out'),GC.app.state.pinState.get('g4:out')]"
        tr.append(await ev(q)); await pg.click('#btn-step'); tr.append(await ev(q)); await pg.click('#btn-step'); tr.append(await ev(q))
        await pg.locator('[data-id="g2"] .gate-hit').click(force=True); await pg.click('#btn-step'); tr.append(await ev(q))
        ok(tr==[[0,1],[0,0],[1,0],[1,0]],'latch trace via UI '+str(tr))
        await pg.click('.presets [data-preset="oscillator"]'); await pg.wait_for_timeout(300)
        await pg.click('#btn-run'); await pg.wait_for_timeout(1300)
        t1=(await st())['tick']; ok(t1>=2,'oscillator running, tick '+str(t1))
        await ev("()=>{const s=document.getElementById('speed'); s.value=50; s.dispatchEvent(new Event('input',{bubbles:true}))}")
        await pg.wait_for_timeout(600); t2=(await st())['tick']; ok(t2-t1>=8,'speed 50 ms: +'+str(t2-t1)+' ticks in 600 ms')
        # editor not frozen: place a part while running
        await place('LED',22,12); ok('g' in (await st())['gates'][-1],'can edit while running')
        for _ in range(5): await pg.click('#btn-run')
        if await ev("GC.app.clock.running"): await pg.click('#btn-run')
        t=(await st())['tick']; await pg.wait_for_timeout(250); ok((await st())['tick']==t,'paused stays paused')
        await pg.click('#btn-step'); ok((await st())['tick']==t+1,'single step adds one')
        await pg.click('#btn-run'); await pg.click('#btn-step'); t=(await st())['tick']; await pg.wait_for_timeout(200); ok((await st())['tick']==t and not await ev("GC.app.clock.running"),'step pauses playback')
        await ev("()=>{const s=document.getElementById('speed'); s.value=1000; s.dispatchEvent(new Event('input',{bubbles:true}))}"); await pg.wait_for_timeout(150)
        ok(not await ev("GC.app.clock.running"),'changing speed while paused stays paused')

        await pg.evaluate("window.scrollTo({top:0,behavior:'instant'})"); await pg.wait_for_timeout(400)
        await pg.evaluate("document.activeElement.blur()"); t=(await st())['tick']; await pg.keyboard.press('s'); await pg.keyboard.press('1')
        s_=await st(); ok(s_['tick']==t and s_['mode']=='idle','shortcuts stay quiet while the bench is off screen')
        await to_bench(); await pg.wait_for_timeout(400)
        # --- checkpoint 3
        await pg.click('.presets [data-preset="sr-latch"]'); await pg.wait_for_timeout(200)
        await pg.locator('[data-id="g2"] .gate-hit').click(force=True); await pg.click('#btn-step'); await pg.click('#btn-step')
        await pg.locator('[data-id="g2"] .gate-hit').click(force=True); await pg.click('#btn-step')
        await pg.reload(); await pg.wait_for_timeout(1800); await to_bench(); await pg.wait_for_timeout(400)
        s=await ev("[GC.app.state.pinState.get('g3:out'),GC.app.state.pinState.get('g4:out'),GC.app.state.tick,GC.app.clock.running,document.getElementById('status').textContent]")
        ok(s[:4]==[1,0,3,False],'autosave restored latch bit, paused: '+str(s))
        await pg.click('[data-action="export"]'); txt = await pg.input_value('#export-text'); data=json.loads(txt)
        ok(data['version']==1 and data['snapshot']['outputs']=={'g3':1,'g4':0},'export JSON has snapshot')
        async with pg.expect_download() as dl: await pg.click('#export-download')
        d = await dl.value; ok(d.suggested_filename.endswith('.json'),'download '+d.suggested_filename)
        await pg.locator('#dlg-export button[type=submit]').click()
        async def imp(text):
            await pg.click('[data-action="import"]'); await pg.fill('#import-text', text); await pg.click('#import-load'); await pg.wait_for_timeout(100)
            errs_ = await pg.locator('#import-errors li').all_text_contents(); open_ = await ev("document.getElementById('dlg-import').open")
            return errs_, open_
        before = await st()
        e,o = await imp('{ nope'); ok(o and e and 'JSON' in e[0],'malformed JSON rejected: '+str(e))
        bad = json.loads(txt); bad['wires'][0]['to']='g3:in5'; await pg.locator('#dlg-import button[type=submit]').click()
        e,o = await imp(json.dumps(bad)); ok(o and e,'missing pin rejected: '+str(e))
        bad = json.loads(txt); bad['wires'][1]['to']=bad['wires'][0]['to']; await pg.locator('#dlg-import button[type=submit]').click()
        e,o = await imp(json.dumps(bad)); ok(o and e,'two wires into one input rejected: '+str(e))
        after = await st(); ok(before['gates']==after['gates'] and before['wires']==after['wires'],'active board preserved after bad imports')
        await pg.locator('#dlg-import button[type=submit]').click()
        stale = {"version":1,"nextId":6,"gates":[{"id":"g1","type":"TOGGLE","x":2,"y":3,"value":0},{"id":"g2","type":"NOT","x":6,"y":3},{"id":"g3","type":"LED","x":10,"y":3}],"wires":[{"id":"w4","from":"g1:out","to":"g2:in0"},{"id":"w92","from":"g2:out","to":"g3:in0"}]}
        e,o = await imp(json.dumps(stale)); ok(not o and not e,'valid import closes dialog')
        await place('AND',14,8); ok((await st())['gates'][-1]=='g93','new gate id after stale counter: '+(await st())['gates'][-1])
        await place('OR', 20, 12)
        ok(await ev("Array.from(GC.app.state.circuit.gates.values()).some(g => g.type === 'OR')"), 'OR placed on the board')
        await pg.click('[data-action="import"]')
        await pg.set_input_files('#import-file', {'name':d.suggested_filename, 'mimeType':'application/json', 'buffer':(await d.path()).read_bytes()})
        await pg.wait_for_function("document.getElementById('import-text').value.includes('snapshot')")
        await pg.click('#import-load')
        ok(await ev(q) == [1, 0] and (await st())['tick'] == 3, 'downloaded file restores latch outputs and tick')
        await pg.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError')}})")
        await pg.reload()
        await pg.click('#btn-step')
        w = await ev("[document.getElementById('storage-warning').hidden, GC.app.state.circuit.gates.size, GC.app.state.tick]")
        ok(w == [False, 6, 1], 'blocked storage shows warning and allows a tick: ' + str(w))
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.emulate_media(reduced_motion='reduce')
        await pg.reload()
        await pg.click('#lp-menu-btn')
        await pg.click('#lp-menu a[href="#faq"]')
        ok(await pg.get_attribute('#lp-menu-btn', 'aria-expanded') == 'false', 'mobile navigation closes after selecting FAQ')
        faq = pg.get_by_role('button', name='Where is my circuit saved?')
        await faq.click()
        ok(await faq.get_attribute('aria-expanded') == 'true', 'mobile FAQ expands')
        await pg.click('[data-action="theme"]')
        ok(await pg.get_attribute('html', 'data-theme') == 'day', 'mobile bench switches to day theme')
        ok(not errs, 'browser console and page errors: ' + str(errs))
        await b.close()
asyncio.run(main())
