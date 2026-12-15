from pathlib import Path
import argparse
import json
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("path", type=Path, nargs="?", default=Path("dist/RoomSlate.html"))
parser.add_argument("--channel")
parser.add_argument("--screens", type=Path)
args = parser.parse_args()
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel)
    page = browser.new_page(offline=True, viewport={"width": 1400, "height": 950})
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda req: errors.append(req.url) if req.url.startswith("http") else None)
    page.goto(args.path.resolve().as_uri())
    loc = page.locator
    loc("#report:enabled").wait_for()
    for width in (1400, 1024, 820, 320, 390):
        page.set_viewport_size({"width":width, "height":844})
        page.wait_for_timeout(120)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        if args.screens and width in (1400,390):
            args.screens.mkdir(exist_ok=True, parents=True)
            img = "preview.png" if width == 1400 else "mobile.png"
            page.screenshot(path=args.screens / img, full_page=True)
    assert loc("#results tbody tr").count() == 3
    assert "1.26 s" in loc("#caption").inner_text()
    loc("#before").click()
    assert loc("#waves rect[fill='url(#gap)']").count()==0
    loc("#after").click()
    assert loc("#waves rect[fill='url(#gap)']").count()>=3
    loc("#caption button").first.click()
    loc("#play:has-text('Ⅱ')").wait_for()
    loc("#stop").click()
    loc("#timeline").click()
    loc("#listen").select_option("b")
    loc("#play").click()
    loc("#play:has-text('Ⅱ')").wait_for()
    loc("#stop").click()
    def download(key):
        with page.expect_download() as event:
            loc("#"+key).click()
        return event.value.path().read_bytes()
    import struct
    data=json.loads(download("report"))
    assert data["segments"][0]["cut"]==9.73
    assert "wav" not in str(data)
    binary=download("split")
    assert struct.unpack_from("<HI",binary,22)==(2,24000)
    assert len(binary)==44+30*24000*4
    single=download("single")
    assert len(single)==44+30*24000*2
    assert not any(single[44+11*48000:44+11*48000+512])
    page.set_viewport_size({"width":1400,"height":950})
    for key in ("a","b"):
        with page.expect_file_chooser() as p:
            loc("#"+key).click()
        p.value.set_files({"name":"voice.wav","mimeType":"audio/wav","buffer":single})
        loc("#"+key+"File:has-text('voice.wav')").wait_for()
    loc("#report:enabled").wait_for()
    assert abs(page.evaluate("report.segments[0].delay"))<.001
    loc("#radius").select_option("2")
    loc("#report:enabled").wait_for()
    loc("#guide").click()
    loc("#close").click()
    loc("#demo").click()
    loc("#report:enabled").wait_for()
    assert not errors, errors
    browser.close()
    print("PASS offline desktop, mobile, interactions and exports")
