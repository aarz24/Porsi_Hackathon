"""Exercise the real UI in disposable browser contexts after npm run build."""
import argparse
import csv
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import Error, expect, sync_playwright


class Server(ThreadingHTTPServer):
    request_queue_size = 64


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def copyfile(self, source, target):
        try:
            super().copyfile(source, target)
        except ConnectionError:
            # Navigation can terminate an in-flight worker or image request.
            pass


def check(page, address, width, extended):
    """Follow user-facing controls. Hash navigation is checked after each workspace switch."""
    portable = address.startswith("file:")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.set_default_timeout(7000)
    page.set_default_navigation_timeout(30000)
    loc = page.locator
    press = page.keyboard.press

    def layout():
        page.evaluate("document.fonts.ready")
        clipped = page.evaluate("""() => {
            const checks = document.querySelectorAll(
                'html, #toolbar, #heading, dialog[open], .card, .route, .order, .shift-head, .shift-strip, .review, .policies, ' +
                '.paper-sheet, .roster-row, .travel-times, .journal-body, .mail-run, #sweep, .draft-line, .preview-pickups, .in-test, ' +
                '.review-tally, .review-summary, .review-inputs, .compare-plans, .review-fields, .review-selector'
            );
            return [...checks].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
                .map(el => [el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth]);
        }""")
        assert not clipped, (width, page.url, clipped)
        assert not errors, (width, page.url, errors)

    def action(name):
        loc(f'[data-action="{name}"]:visible').first.click()

    def submit(name):
        loc(f'#{name} [type="submit"]').click()

    def tab(name):
        if width <= 760:
            loc('#toolbar [data-action="menu"]').click()
        link = loc(f'[data-tab="{name}"]')
        link.click()
        expect(link).to_have_attribute("aria-current", "page")
        assert page.url.endswith("#" + name), page.url
        layout()

    def matched(n):
        expect(loc("#matched")).to_have_text(str(n))
        layout()

    def cancel(driver):
        action("cancel")
        expect(loc("#cancel-driver")).to_have_value(driver)
        expect(loc("#cancel-preview .plan-review")).to_be_visible()
        if driver == "raka":
            expect(loc("#cancel-preview")).to_contain_text("recovers 60 meals")
            loc("#cancel-driver").select_option("bimo")
            expect(loc("#cancel-preview")).to_contain_text("recovers 48 meals")
            loc("#cancel-driver").select_option("raka")
            expect(loc('[data-action="undo"]')).to_be_disabled()
        layout()
        submit("cancel-form")
        expect(loc("#cancel-driver")).to_be_hidden()
        expect(loc('[data-action="undo"]')).to_be_in_viewport()

    def keyboard_submit(name):
        # Time inputs expose several keyboard stops depending on the system locale.
        button = loc(f'#{name} [type="submit"]')
        for _ in range(24):
            if button.evaluate("el => el === document.activeElement"):
                break
            press("Tab")
        expect(button).to_be_focused()
        press("Enter")

    def journal():
        with page.expect_download() as saved:
            action("json")
        raw = saved.value.path().read_text(encoding="utf-8")
        assert "data-private" not in raw
        return json.loads(raw)["runs"]

    page.goto(address)
    matched(148)
    wordmark = loc('img.wordmark:visible')
    expect(wordmark).to_have_count(1)
    wordmark.evaluate("img => img.decode()")
    assert wordmark.evaluate("img => img.naturalWidth === 2048 && img.naturalHeight === 2048")
    expect(loc(".map-route")).to_have_count(3)
    expect(loc(".assignments .route")).to_have_count(3)
    expect(loc(".slips .order").first).to_contain_text("Senen Market")
    if extended:
        action("zoom")
        view = loc(".map-viewport")
        box = view.bounding_box()
        start = view.evaluate("el => el.scrollLeft")
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x - 40, y, steps=5)
        page.mouse.up()
        assert view.evaluate("el => el.scrollLeft") > start
        expect(loc("#route-dialog")).to_be_hidden()
        loc('[data-step="0"]').click()
        assert view.evaluate("el => el.scrollLeft") == 0
    assert page.evaluate("""() => ['DM Sans', 'Plus Jakarta Sans'].every(f =>
        [...document.fonts].some(font => font.family.replace(/['"]/g,'') === f && font.status === 'loaded'))""")
    cancel("raka")
    matched(148)
    expect(loc("#content")).to_contain_text("Dewi can carry 48 meals.")
    expect(loc("#content")).to_contain_text("Was Bimo")
    expect(loc("#content")).to_contain_text("Was Raka")
    action("before")
    loc('[data-map="raka"]').focus()
    press("Enter")
    expect(loc("#route-dialog")).to_be_visible()
    expect(loc("#brief")).to_have_count(0)
    press("Escape")
    action("after")
    action("timeline")
    expect(loc(".lane")).to_have_count(3)
    loc('.lane[data-driver="bimo"]').click()
    brief = loc("#brief").input_value()
    for value in ("Cikini", "Dapur Kita", "16:11", "16:25"):
        assert value in brief, (width, value, brief)
    layout()
    if extended:
        loc("#brief").fill(brief + "\nPersonal note")
        page.emulate_media(media="print")
        printed = page.evaluate("""() => {
            const saved = window.print;
            let output;
            window.print = () => {
                const sheet = document.querySelector('.sheet');
                output = [sheet.innerText, sheet.offsetHeight,
                    document.querySelector('#route-dialog').offsetHeight,
                    document.querySelector('#workspace').offsetHeight];
            };
            try { document.querySelector('[data-action=print]').click(); }
            finally { window.print = saved; }
            return output;
        }""")
        page.emulate_media(media="screen")
        assert printed[0] == brief + "\nPersonal note" and printed[1] > 0 and printed[2:] == [0, 0], printed
        expect(loc(".sheet")).to_have_count(0)
    press("Escape")
    action("map")
    action("compare")
    expect(loc("#panel")).to_contain_text("Nearest-first")
    expect(loc(".compare-pickup")).to_have_count(3)
    expect(loc(".compare-recovery")).to_contain_text("88")
    layout()
    press("Escape")
    cancel("bimo")
    matched(88)
    expect(loc("#unmatched")).to_have_text("60")
    first_ticket = loc(".slips .order").first
    expect(first_ticket).to_contain_text("Cikini Café")
    expect(first_ticket).to_contain_text("Unassigned")
    expect(first_ticket.locator(".ticket-open")).to_have_count(0)
    loc(".shortages summary").click()
    expect(loc(".shortages")).to_contain_text("88 meals")
    expect(loc(".shortages")).to_contain_text("Dewi")
    layout()
    loc("[data-recovery]").first.click()
    expect(loc("#forecast")).to_contain_text("88 → 148")
    expect(loc('#edits')).to_contain_text("Available")
    action('discard')
    expect(loc("#forecast")).to_contain_text("88 → 88")
    if extended:
        expect(loc('[data-demo="delay"]')).to_be_disabled()
        tab("insights")
        loc('.in-test [data-try="donor/cikini"]').click()
        expect(loc("#subject")).to_have_value("donor/cikini")
        expect(loc("#subject")).to_be_focused()
        expect(loc("#delay")).to_have_value("0")
        expect(loc('[data-action="apply"]')).to_be_disabled()
        tab("insights")
        loc('[data-try="driver/raka"]').click()
        expect(loc("#subject")).to_have_value("driver/raka")
        expect(loc('#scenario-fields [name="available"]')).to_have_value("false")
        expect(loc("#delay")).to_have_value("0")
    tab("dispatch")
    matched(88)
    if not portable:
        page.reload()
        matched(88)
    action("undo")
    matched(148)
    action("reset")
    expect(loc('[data-action="undo"]')).to_be_disabled()

    # Use just the keyboard for a complete review, from message to confirmed shift.
    loc('[data-action="message"]').focus()
    press("Enter")
    expect(loc("#message-text")).to_be_focused()
    loc("#message-text").fill("Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.")
    keyboard_submit("message-form")
    expect(loc("#review-form .target")).to_have_value("tim")
    expect(loc("#original-message mark")).not_to_have_count(0)
    expect(loc("#preview")).to_contain_text("178")
    expect(loc("#preview .offer-change")).to_contain_text("148 → 178")
    matched(148)
    keyboard_submit("review-form")
    matched(178)
    expect(loc(".map-route")).to_have_count(4)
    action("reset")

    loc('[data-lang="id"]').click()
    expect(loc("html")).to_have_attribute("lang", "id")
    expect(loc("#title")).to_have_text("Pengantaran")
    loc('.assignments [data-driver="raka"]').click()
    assert "Berangkat" in loc("#brief").input_value()
    layout()
    press("Escape")
    for name in ("inbox", "network", "log", "insights", "simulation"):
        tab(name)
        if name == "network":
            expect(loc(".roster-row")).to_have_count(12)
            expect(loc(".trip-time")).to_have_count(6)
            for leg in loc('.trip-time[data-driver="bimo"]').all():
                leg.click()
                expect(loc("#brief")).to_be_visible()
                assert "Bimo" in loc("#brief").input_value()
                press("Escape")
        if name == "log":
            expect(loc(".journal-entry.is-current")).to_have_count(1)
            loc('.journal-entry [data-replay="0"]').click()
            expect(loc('#versus')).to_have_count(0)
            expect(loc('#panel .route')).to_have_count(3)
            layout()
            press("Escape")
            loc(".journal-checks summary").click()
            expect(loc(".journal-checks ul")).to_be_visible()
            layout()
    expect(loc("#sweep .curve")).to_be_visible()
    layout()
    loc('[data-lang="en"]').click()
    loc('[data-demo="delay"]').click()
    expect(loc("#delay-limit")).to_contain_text("Bimo can leave as late as 16:09 WIB")
    expect(loc("#forecast")).to_contain_text("136")
    if width <= 970:
        expect(loc(".lab-labels")).to_be_visible()
        tops = loc("#policies button").evaluate_all("(els) => els.map(e => e.getBoundingClientRect().top)")
        assert len(tops) == 3 and len(set(tops)) == 1, (width, tops)
    expect(loc("#impact")).to_contain_text("136")
    expect(loc("#delay")).to_have_value("10")
    loc("#pickup-breakdown summary").click()
    expect(loc("#pickup-results")).to_contain_text("12 unmatched")
    layout()
    plot = loc("#sweep .plot-enabled")
    box = plot.bounding_box()
    plot.click(position={"x": box["width"] * (56 + 15 * 9) / 526, "y": box["height"] / 2})
    expect(loc("#delay")).to_have_value("9")
    expect(loc("#cursor text")).to_have_text("+9")
    expect(loc(".plot-matched")).to_have_text("148")
    expect(loc(".plot-fixed")).to_have_text("148")
    expect(loc("#pickup-results")).not_to_contain_text("unmatched")
    loc('#sweep [data-delay="13"]').click()
    expect(loc("#delay")).to_have_value("13")
    expect(loc("#forecast")).to_contain_text("→ 88")
    loc('#sweep [data-delay="10"]').click()
    expect(loc("#forecast")).to_contain_text("→ 136")
    expect(loc("#recovery [data-remedy]")).not_to_have_count(0)
    layout()
    action("discard")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    tab("dispatch")
    matched(148)
    expect(loc('[data-action="undo"]')).to_be_disabled()
    if not extended:
        return

    # Insights deep links open an editable preview, leaving the shift untouched.
    tab("insights")
    loc('[data-try="receiver/bale"]').click()
    expect(loc("#subject")).to_have_value("receiver/bale")
    expect(loc("#late")).to_have_value("all")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    tab("insights")
    loc('.in-test [data-try="driver/sari"]').click()
    expect(loc("#subject")).to_have_value("driver/sari")
    expect(loc("#late")).to_have_value("sari")
    expect(loc("#delay")).to_have_value("6")
    expect(loc("#delay")).to_be_focused()
    expect(loc(".plot-fixed")).to_have_text("108")
    # Removing the selected driver must not apply their delay to the whole team.
    loc('#scenario-fields [name="available"]').select_option("false")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    submit("scenario-edit")
    expect(loc("#delay")).to_have_value("0")
    expect(loc("#edits [data-revert]")).to_have_count(1)
    loc('[data-revert="driver/sari/available"]').click()
    expect(loc("#forecast")).to_contain_text("148 → 148")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    loc('[data-demo="delay"]').click()
    loc('#subject').select_option('donor/tim')
    loc('#scenario-fields [name="meals"]').fill("43")
    loc('#scenario-fields [name="active"]').check()
    loc('[data-lang="id"]').click()
    expect(loc('#subject')).to_have_value('donor/tim')
    expect(loc('#scenario-fields [name="meals"]')).to_have_value("43")
    expect(loc('#scenario-fields [name="active"]')).to_be_checked()
    expect(loc("#delay-limit")).to_contain_text("Bimo bisa berangkat hingga 16:09 WIB")
    expect(loc("#forecast")).to_contain_text("136")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    loc('[data-lang="en"]').click()
    loc('[data-revert="delay"]').click()
    expect(loc('#scenario-fields [name="meals"]')).to_have_value("43")
    expect(loc("#delay")).to_have_value("0")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    submit("scenario-edit")
    expect(loc('#edits [data-revert]')).to_have_count(3)
    loc('[data-revert="donor/tim/meals"]').click()
    expect(loc('#scenario-fields [name="meals"]')).to_have_value("30")
    expect(loc('#scenario-fields [name="active"]')).to_be_checked()
    expect(loc('#edits [data-revert]')).to_have_count(2)
    loc('#scenario-fields [name="meals"]').fill("0")
    expect(loc('[data-action="apply"]')).to_be_disabled()
    loc('[data-clear-fields]').click()
    expect(loc('[data-action="apply"]')).to_be_enabled()
    expect(loc('[data-action="undo"]')).to_be_disabled()
    loc('[data-demo="buffer"]').click()
    expect(loc('[data-policy="efficient"]')).to_contain_text("56 min")
    expect(loc('[data-policy="resilient"]')).to_contain_text("63 min")
    loc('[data-policy="resilient"]').click()
    loc("#delay").fill("5")
    expect(loc("#impact")).to_contain_text("fixed routes cover 148")
    loc('[data-policy="efficient"]').click()
    expect(loc("#impact")).to_contain_text("fixed routes cover 108")
    expect(loc("#impact")).to_contain_text("Replanning covers 148")
    loc('[data-demo="delay"]').click()
    for delay, expected in [(9, 148), (10, 136), (13, 88), (10, 136)]:
        loc("#delay").fill(str(delay))
        expect(loc("#impact")).to_contain_text(f"Replanning covers {expected}")
        expect(loc("#forecast")).to_contain_text(f"→ {expected}")
    loc("[data-remedy]").first.click()
    expect(loc("#forecast")).to_contain_text("→ 148")
    loc('[data-demo="delay"]').click()
    action("apply")
    expect(loc("#dialog-title")).to_be_focused()
    expect(loc("#confirm .review-stamp")).to_have_text("12 unmatched")
    expect(loc("#confirm .review-fields")).to_contain_text("16:00 → 16:10")
    expect(loc("#confirm .preview-pickups")).to_contain_text("Cikini Café")
    layout()
    press("Escape")
    expect(loc("#delay")).to_have_value("10")
    expect(loc('[data-action="undo"]')).to_be_disabled()
    action("apply")
    submit("confirm")
    matched(136)
    tab("insights")
    expect(loc(".in-run")).to_have_count(2)
    loc('.in-run[data-replay="0"]').click()
    expect(loc("#versus")).to_have_value("1")
    expect(loc('#run-difference')).to_contain_text("-12 matched")
    loc('#versus').select_option("0")
    expect(loc('#run-difference')).to_contain_text("0 assignment changes")
    expect(loc("#panel [data-driver]")).to_have_count(0)
    layout()
    expect(loc("#versus")).to_be_focused()
    loc('[data-restore="0"]').click()
    # Restoring the initial run is relative to the current shift, not #versus.
    expect(loc("#confirm .review-tally")).to_contain_text("136 → 148")
    loc('#confirm [data-replay="0"]').click()
    expect(loc("#versus")).to_have_value("0")
    loc('[data-restore="0"]').click()
    submit("confirm")
    matched(148)
    tab("insights")
    loc('.in-line[data-driver="sari"]').click()
    expect(loc("#brief")).to_be_visible()
    assert "Sari" in loc("#brief").input_value()
    press("Escape")
    expect(loc(".in-run:visible")).to_have_count(2)
    loc(".in-trend summary").click()
    expect(loc(".in-run:visible")).to_have_count(3)
    loc('.in-earlier [data-replay="0"]').click()
    expect(loc("#versus")).to_have_value("2")
    layout()
    press("Escape")
    tab("log")
    expect(loc(".is-current .journal-delta")).to_contain_text("+12 meals")
    expect(loc(".journal-entry").nth(1).locator(".journal-delta")).to_contain_text("-12 meals")
    runs = journal()
    assert len(runs) == 3 and runs[-1]["source"] == "restore"
    action("undo")
    matched(136)
    action("reset")

    # Restoring Stable keeps its own reference assignments even if the run
    # immediately before restoration was more efficient.
    tab("simulation")
    loc('[data-demo="buffer"]').click()
    loc('[data-policy="resilient"]').click()
    action("apply")
    loc('#confirm [type=checkbox]').check()
    submit("confirm")
    for strategy in ("stable", "efficient"):
        tab("simulation")
        loc(f'[data-policy="{strategy}"]').click()
        action("apply")
        submit("confirm")
    tab("log")
    loc('[data-replay="2"]').click()
    loc('[data-restore="2"]').click()
    expect(loc("#confirm .review-summary")).to_contain_text("56 min → 63 min")
    submit("confirm")
    matched(148)
    if not portable:
        page.reload()
        matched(148)
    tab("log")
    loc('[data-replay="4"]').click()
    loc('#panel details summary').click()
    expect(loc('[data-option="stable"]')).to_contain_text("63 min")
    expect(loc('[data-option="efficient"]')).to_contain_text("56 min")
    layout()
    press("Escape")
    action("reset")

    # Ambiguous and contradictory messages must be resolved or skipped.
    action("message")
    loc('[data-sample="4"]').click()
    submit("message-form")
    expect(loc('#review-form [type="submit"]')).to_be_disabled()
    layout()
    press("Escape")
    matched(148)
    tab("inbox")
    action("message")
    expect(loc("#message-text")).to_have_count(1)
    expect(loc("#message-text")).to_be_focused()
    loc("#message-text").fill("Draft in progress")
    loc('[data-lang="id"]').click()
    expect(loc("#message-text")).to_have_value("Draft in progress")
    loc('#message-form [type="reset"]').click()
    expect(loc("#message-text")).to_have_value("")
    loc('[data-lang="en"]').click()
    loc('.skip').focus()
    press("Enter")
    expect(loc("#main")).to_be_focused()
    assert page.url.endswith("#inbox")
    loc("#message-text").fill("Raka, maaf motor mogok. Aku nggak bisa ikut antar.\nRaka here. I can drive again.")
    submit("message-form")
    expect(loc("#preview")).to_contain_text("Conflicting")
    expect(loc('#review-form [type="submit"]')).to_be_disabled()
    loc(".review .include").last.uncheck()
    expect(loc('#review-form [type="submit"]')).to_be_enabled()
    press("Escape")
    loc('[data-sample="6"]').click()
    submit("message-form")
    expect(loc(".review")).to_have_count(3)
    expect(loc("#preview")).to_contain_text("136 / 178")
    layout()
    submit("review-form")
    matched(136)
    tab("log")
    runs = journal()
    assert len(runs) == 2 and len(runs[-1]["events"]) == 3
    action("undo")
    matched(148)
    expect(loc('[data-action="undo"]')).to_be_disabled()

    action("message")
    raw = "Raka, maaf motor mogok. Aku nggak bisa ikut antar. <i data-private>demo</i>"
    loc("#message-text").fill(raw)
    submit("message-form")
    expect(loc("#original-message")).to_have_text(raw)
    expect(loc("[data-private]")).to_have_count(0)
    expect(loc("#review-form .target")).to_have_value("raka")
    submit("review-form")
    expect(loc("#notice")).to_contain_text("Raka marked unavailable")
    matched(148)
    with page.expect_download() as saved:
        action("csv")
    with saved.value.path().open(encoding="utf-8") as file:
        rows = list(csv.DictReader(file))
    assert {r["driver"] for r in rows} == {"bimo", "dewi", "sari"}
    assert sum(int(r["meals"]) for r in rows) == 148
    assert all(r["departure_wib"] == "16:00" for r in rows)
    tab("inbox")
    loc(".mail-run").first.click()
    expect(loc("#versus")).to_be_visible()
    press("Escape")
    tab("log")
    expect(loc("#content")).to_contain_text("Driver cancellation")
    assert journal()[-1]["events"][0]["target"] == "raka"
    tab("network")
    expect(loc('.trip-time[data-driver="raka"]')).to_have_count(0)
    expect(loc('.trip-time[data-driver="bimo"]')).to_have_text(["11", "11"])
    loc('[data-id="bimo"]').click()
    expect(loc('#edit-form [type="submit"]')).to_be_disabled()
    loc('[name="capacity"]').fill('0')
    expect(loc('#edit-form [type="submit"]')).to_be_disabled()
    loc('[name="capacity"]').fill('60')
    expect(loc('#edit-form [type="submit"]')).to_be_disabled()
    loc('[name="available"]').select_option("false")
    expect(loc('#edit-preview')).to_contain_text('148 → 88 / 148')
    expect(loc('#edit-preview')).to_contain_text('60 unmatched')
    layout()
    submit("edit-form")
    matched(88)
    tab("log")
    assert journal()[-1]["events"][0]["fields"] == {"available": False}
    action("undo")
    matched(148)

    if not portable:
        # The journal is stored in IndexedDB. Test a damaged pending-write copy as well.
        page.wait_for_function("localStorage.getItem('porsi.wave') === null")
        record = page.evaluate("""async () => new Promise((resolve, reject) => {
          const req = indexedDB.open('porsi');
          req.onsuccess = () => {
            const db = req.result;
            const read = db.transaction('journal').objectStore('journal').get('porsi.wave');
            read.onsuccess = () => { db.close(); resolve(read.result); };
            read.onerror = () => reject(read.error);
          };
          req.onerror = () => reject(req.error);
        })""")
        assert record and "data-private" not in record
        page.evaluate("localStorage.setItem('porsi.wave', 'broken')")
        page.reload()
        matched(148)
        expect(loc("#warning")).to_contain_text("Damaged")
        expect(loc('[data-action="undo"]')).to_be_disabled()
        action("reset")
        expect(loc('#warning')).to_have_text('')
        cancel("raka")
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
        page.context.set_offline(True)
        page.reload()
        matched(148)
        expect(loc("#content")).to_contain_text("Was Raka")
        tab("simulation")
        expect(loc("#sweep .curve")).to_be_visible()
        page.reload()
        expect(loc("#sweep .curve")).to_be_visible()
        layout()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--widths", type=int, nargs="+", default=[360, 390, 768, 1024, 1440, 1920])
    parser.add_argument("--source-only", action="store_true", help="Skip the standalone file")
    args = parser.parse_args()
    assert Path("docs/index.html").is_file(), "Run from project root"
    with Server(("127.0.0.1", 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/docs/"
        try:
            browser = pw.chromium.launch()
        except Error:
            browser = pw.chromium.launch(channel="msedge")

        cases = [(w, url) for w in args.widths]
        if not args.source_only:
            cases.append((1280, Path("Porsi.html").resolve().as_uri()))
        try:
            for width, address in cases:
                extended = width in (360, 1440) or address != url
                page = browser.new_page(viewport={"width": width, "height": 900},
                                        reduced_motion="reduce" if width == 390 else "no-preference")
                try:
                    check(page, address, width, extended)
                    print(f"PASS {width}px", "standalone" if address != url else "subdirectory", flush=True)
                finally:
                    page.close()
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
