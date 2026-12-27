"""Check deployed Porsi URLs in disposable browsers, without signing in or writing server data."""
import argparse
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright


def site(value):
    url = urlsplit(value)
    local = url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
    if not url.hostname or (url.scheme != "https" and not local) or url.username is not None or url.query or url.fragment:
        raise argparse.ArgumentTypeError("Use a plain HTTPS site URL, or HTTP on localhost")
    return value.rstrip("/") + "/"


def demo(page):
    loc = page.locator
    expect(loc('meta[name="porsi-storage"]')).to_have_count(0)
    expect(loc("#matched")).to_have_text("148")
    expect(loc(".assignments .route")).to_have_count(3)
    loc('[data-lang="id"]').click()
    expect(loc("#title")).to_have_text("Pengantaran")
    loc('[data-lang="en"]').click()
    expect(loc("#title")).to_have_text("Dispatch")

    def cancel(driver, result):
        loc('[data-action="cancel"]').click()
        expect(loc("#cancel-driver")).to_have_value(driver)
        expect(loc("#cancel-preview")).to_contain_text(result)
        loc('#cancel-form [type="submit"]').click()
        expect(loc("#cancel-form")).to_be_hidden()

    cancel("raka", "recovers 60 meals")
    expect(loc("#matched")).to_have_text("148")
    expect(loc("#content")).to_contain_text("Was Raka")
    expect(loc("#content")).to_contain_text("Was Bimo")
    cancel("bimo", "60 unmatched")
    expect(loc("#matched")).to_have_text("88")
    expect(loc("#unmatched")).to_have_text("60")

    # Prove the public release can reload the modified shift without the network.
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=45000)
    page.context.set_offline(True)
    response = page.reload()
    assert response and response.from_service_worker, "Offline reload missed the service worker"
    expect(loc("#matched")).to_have_text("88")
    loc('[data-action="undo"]').click()
    expect(loc("#matched")).to_have_text("148")
    expect(loc("#content")).to_contain_text("Was Raka")
    loc('[data-action="reset"]').click()
    expect(loc('[data-action="undo"]')).to_be_disabled()
    expect(loc('.assignments [data-driver="raka"]')).to_be_visible()


def team(page):
    loc = page.locator
    expect(loc('meta[name="porsi-storage"]')).to_have_attribute("content", "supabase")
    expect(loc('#login-form [name="email"]')).to_be_visible(timeout=25000)
    expect(loc("#login-form")).to_contain_text("Sign in")
    expect(loc("#matched")).to_have_count(0)
    loc('[data-auth="language"]').click()
    expect(loc("#login-form")).to_contain_text("Masuk")
    assert not page.evaluate("navigator.serviceWorker.controller !== null")

    # Keep the expected 401 out of the browser console. Neither request verifies
    # database connectivity. A separate owner must confirm a real cloud write.
    api = page.url + "api/porsi?route="
    session = page.request.get(api + "auth/session", max_redirects=0)
    assert session.status == 200 and session.json() == {"active": True, "user": None}
    shifts = page.request.get(api + "shifts", max_redirects=0)
    assert shifts.status == 401, f"Expected signed-out shift rejection, got {shifts.status}"
    assert "no-store" in shifts.headers.get("cache-control", "")


def check(browser, address, width, verify):
    with browser.new_context(viewport={"width": width, "height": 900}) as context:
        # Never submit a form to a hosted server, even if the wrong build is served.
        context.route("**/*", lambda route: route.continue_() if route.request.method == "GET" else route.abort())
        page = context.new_page()
        errors = []
        loaded = set()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.on("response", lambda res: loaded.add(res.url) if res.ok else None)
        response = page.goto(address)
        assert response and response.ok and page.url == address, "Expected the canonical Porsi URL"
        # Module descendants can still be loading when the navigation resolves.
        # Wait for this app to render before checking the observed responses.
        page.locator("#matched" if verify is demo else "#login-form").wait_for(timeout=30000)
        for path in ("app.js", "data/shift.js", "data/utterances.js"):
            assert address + path in loaded, f"Missing module {path}"
        verify(page)
        page.locator("img.wordmark:visible").evaluate("image => image.decode()")
        page.evaluate("document.fonts.ready")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2"), "Horizontal overflow"
        assert not errors, errors
    print(f"PASS {verify.__name__} {width}px", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", type=site, help="Public demo URL including its Pages subdirectory")
    parser.add_argument("--team", type=site, help="Canonical team origin, signed-out checks only")
    args = parser.parse_args()
    if not args.demo and not args.team:
        parser.error("Provide --demo, --team or both")
    if args.team and urlsplit(args.team).path != "/":
        parser.error("--team requires the root URL")
    with sync_playwright() as pw:
        try:
            browser = pw.chromium.launch()
        except Error:
            browser = pw.chromium.launch(channel="msedge")
        try:
            for address, verify in ((args.demo, demo), (args.team, team)):
                if address:
                    for width in (390, 1440):
                        check(browser, address, width, verify)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
