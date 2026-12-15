"""Read-only site UI smoke with synthetic chat and feature responses in a clean browser."""
from playwright.sync_api import sync_playwright,expect
import argparse
import json
from urllib.parse import urlsplit


def run(browser,width,origin):
    context=browser.new_context(viewport={"width":width,"height":860},service_workers="block")
    page=context.new_page()
    page.set_default_timeout(8000)
    features={}
    sends=[]
    audits=[]
    def handle(route):
        req=route.request
        path=urlsplit(req.url).path
        if urlsplit(req.url).netloc!=urlsplit(origin).netloc:return route.abort()
        if path=="/api/models":return route.fulfill(json={"data":[{"id":"fixtureA"},{"id":"fixtureB"}],"engineReady":True,"profiles":{}})
        if path=="/api/versions":return route.fulfill(json={"available":False})
        if path=="/api/features":
            if features.get("failure"):return route.fulfill(status=503,json={})
            return route.fulfill(json=features)
        if path=="/api/advisory":
            audits.append(req.post_data_json)
            return route.fulfill(status=503,json={"status":"unavailable"})
        if path=="/api/chat":
            body=req.post_data_json
            sends.append(body)
            data=[dict(choices=[dict(delta={"content":"公式 $x=2$"})]),dict(model=body["model"],choices=[dict(delta={},finish_reason="stop")])]
            return route.fulfill(content_type="text/event-stream",body="".join("data: "+json.dumps(d)+"\n\n" for d in data)+"data: [DONE]\n\n")
        if path=="/api/metrics":return route.fulfill(status=503,json={})
        if path.startswith("/api/"):return route.fulfill(status=503,json={})
        if req.method not in ("GET","HEAD"):return route.abort()
        return route.continue_()
    errors=[]
    page.on("pageerror",lambda _:errors.append(True))
    page.route("**/*",handle)
    page.goto(origin,wait_until="domcontentloaded",timeout=30000)
    def label(name):return page.locator('[aria-label="'+name+'"]')
    field=label("输入消息")
    expect(field).to_be_enabled(timeout=20000)
    expect(page.locator(".desk-bar i.connected")).to_have_count(1,timeout=25000)
    def send(text):
        field.fill(text)
        label("发送消息").click()
        expect(label("发送消息")).to_be_visible()
        expect(field).to_have_value("")
    send(" first  ")
    expect(page.get_by_text("公式",exact=False).first).to_be_attached()
    assert sends[0]["messages"]==[{"role":"user","content":" first  "}]
    mobile=width<600
    for key in ["off","research","lab","advisory","failure","advisory"]:
        features.clear()
        if key!="off":features[key]=True
        with page.expect_response("**/api/features"):
            page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        if mobile:label("更多工具").click()
        research=page.locator('a[href="/research"]:visible')
        lab=page.locator('button:visible').filter(has_text="EvoScientist")
        expect(research).to_have_count(int(key=="research"))
        expect(lab).to_have_count(0)  # stale feature responses cannot restore retired tools
        if mobile:label("更多工具").click()
        expect(page.locator(".desk-check")).to_have_count(int(key=="advisory"))
    assert not audits
    page.locator(".desk-check").first.click()
    expect(page.get_by_text("重新检查公式")).to_be_visible()
    assert audits==[{"question":" first  ","answer":"公式 $x=2$"}]
    editor=label("会话系统指令")
    editor.click()
    area=label("系统指令内容")
    expect(area).to_be_focused()
    area.fill("draft discarded")
    page.keyboard.press("Escape")
    editor.click()
    expect(area).to_have_value("")
    area.fill("explicit rule")
    page.keyboard.press("Control+Enter")
    expect(editor).to_have_attribute("aria-pressed","true")
    label("选择对话模型").click()
    page.locator('.desk-bar .desk-list button[aria-pressed=false]:visible').first.click()
    send("second")
    assert sends[-1]["model"]!=sends[0]["model"]
    assert sends[-1]["messages"]==[{"role":"system","content":"explicit rule"},{"role":"user","content":" first  "},{"role":"assistant","content":"公式 $x=2$"},{"role":"user","content":"second"}]
    editor.click()
    page.get_by_role("button",name="清除指令").click()
    send("third")
    assert not any(m["role"]=="system" for m in sends[-1]["messages"])
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert len(audits)==1
    editor.click()
    area.fill("comparison")
    page.get_by_role("button",name="保存",exact=True).click()
    label("模型对比").click()
    page.locator(".desk-right .desk-list button:visible").first.click()
    send("compare")
    assert {item["model"] for item in sends[-2:]}=={"fixtureA","fixtureB"}
    for item in sends[-2:]:
        assert [m for m in item["messages"] if m["role"]=="system"]==[{"role":"system","content":"comparison"}]
    assert len(audits)==1 and not errors
    print("PASS",width,"synthetic chats",len(sends),"manual audits",len(audits),flush=True)
    context.close()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--origin",required=True)
    parser.add_argument("--channel",default=None)
    args=parser.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel=args.channel,headless=True)
        try:
            for width in [1366,375]:
                run(b,width,args.origin)
        finally:b.close()
