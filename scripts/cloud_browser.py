"""Smoke-test the Vercel build against the local cloud handler and in-memory PostgreSQL."""
import json
import os
import re
import subprocess
from contextlib import contextmanager
from secrets import token_urlsafe
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright

from database_browser import ROOT, action, cancel, submit
from team_browser import check_layout, open_team, signed_out

EMAIL = "owner@example.invalid"
DIST = ROOT / "dist"


@contextmanager
def fixture(password, recovery):
    proc = subprocess.Popen(
        ["node", "scripts/cloud_fixture.js"], cwd=ROOT, text=True, stdout=subprocess.PIPE,
        env={**os.environ, "PORSI_TEST_PASSWORD": password, "PORSI_TEST_RECOVERY": recovery},
    )
    try:
        address = proc.stdout.readline().strip()
        if not re.fullmatch(r"http://127\.0\.0\.1:\d+/", address):
            raise RuntimeError("Local cloud fixture did not start")
        yield address
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        proc.stdout.close()


@contextmanager
def visitor(browser, address, width):
    # Serve dist with Vercel's browser headers. Only the loopback handler
    # receives real network traffic, even for password recovery.
    config = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    headers = {h["key"]: h["value"] for rule in config["headers"] if rule["source"] == "/(.*)"
               for h in rule["headers"]}
    errors = []

    def respond(route):
        url = route.request.url
        if not url.startswith(address):
            errors.append("Unexpected network request outside local fixture")
            return route.abort()
        path = urlsplit(url).path
        if path == "/api/porsi":
            return route.continue_()
        file = (DIST / (path.lstrip("/") or "index.html")).resolve()
        if not file.is_relative_to(DIST) or not file.is_file():
            return route.fulfill(status=404, body="")
        content_type = "text/javascript" if file.suffix == ".js" else None
        route.fulfill(path=file, headers=headers, content_type=content_type)

    with browser.new_context(viewport={"width": width, "height": 900}, service_workers="block") as context:
        context.route("**/*", respond)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(10000)
        yield page
        assert not errors, errors


def login(page, password):
    page.locator('#login-form [name="email"]').fill(EMAIL)
    page.locator('#login-form [name="password"]').fill(password)
    submit(page, "login-form")


def logout(page):
    open_team(page)
    expect(page.locator('#panel [data-action="invite"]')).to_be_hidden()
    page.locator('#panel [data-action="logout"]').click()
    signed_out(page)
    assert not page.context.cookies(), "Session cookies survived logout"
    page.reload()
    signed_out(page)


def check_workspace(page, address, password, recovery):
    page.goto(address)
    signed_out(page)
    expect(page.locator("#login-form")).to_contain_text("Sign in")
    expect(page.locator('[data-auth="join"]')).to_have_count(0)
    page.locator('[data-auth="language"]').click()
    expect(page.locator("html")).to_have_attribute("lang", "id")
    expect(page.locator("#login-form")).to_contain_text("Masuk")
    check_layout(page)
    login(page, password)
    expect(page.locator("#start-cloud")).to_contain_text("Jakarta")
    cookies = page.context.cookies()
    assert len(cookies) == 2 and all(c["httpOnly"] and c["secure"] for c in cookies)
    assert not page.evaluate("document.cookie")
    page.locator("#start-cloud").click()
    expect(page.locator("#db-name")).to_have_text("Jakarta")
    expect(page.locator("#title")).to_have_text("Pengantaran")
    expect(page.locator("#matched")).to_have_text("148")
    page.locator('[data-lang="en"]').click()
    print("PASS mobile bilingual sign-in, protected cookies and first team shift", flush=True)

    cancel(page, "raka")
    expect(page.locator("#content")).to_contain_text("Was Raka")
    cancel(page, "bimo")
    expect(page.locator("#matched")).to_have_text("88")
    page.reload()
    expect(page.locator("#matched")).to_have_text("88")
    action(page, "menu")
    page.locator('[data-tab="log"]').click()
    page.locator('[data-action="activity"]').click()
    expect(page.locator("#panel")).to_contain_text("local.owner")
    check_layout(page)
    page.keyboard.press("Escape")
    logout(page)
    print("PASS persisted dispatch edits, activity attribution and logout", flush=True)

    page.locator('[data-auth="forgot"]').click()
    page.locator('#forgot-form [name="email"]').fill(EMAIL)
    submit(page, "forgot-form")
    expect(page.locator("#forgot-form .team-status")).to_contain_text("inbox")
    page.goto(page.url.split("#")[0] + "#recover=" + recovery)
    expect(page.locator("#recover-form")).to_be_visible()
    assert not urlsplit(page.url).fragment
    page.locator('#recover-form [name="password"]').fill("🍲" * 19)
    submit(page, "recover-form")
    expect(page.locator("#recover-form .team-error")).not_to_be_empty()


def check_recovery(page, address, recovery, old_password):
    password = token_urlsafe(24)
    page.goto(address + "#recover=" + recovery)
    expect(page.locator("#recover-form")).to_be_visible()
    assert page.url == address
    assert recovery not in page.content()
    assert recovery not in page.evaluate("JSON.stringify([localStorage, sessionStorage, history.state])")
    page.locator('#recover-form [name="password"]').fill(password)
    submit(page, "recover-form")
    expect(page.locator("#matched")).to_have_text("88")
    logout(page)
    login(page, old_password)
    expect(page.locator("#login-form .team-error")).to_contain_text("password")
    login(page, password)
    expect(page.locator("#matched")).to_have_text("88")
    print("PASS reset request, scrubbed recovery fragment and new-password sign-in", flush=True)


def main():
    if not (DIST / "index.html").is_file():
        raise RuntimeError("Run npm run build:cloud before this test.")
    password, recovery = token_urlsafe(24), token_urlsafe(32)
    with fixture(password, recovery) as address, sync_playwright() as pw:
        try:
            browser = pw.chromium.launch()
        except Error:
            browser = pw.chromium.launch(channel="msedge")
        try:
            with visitor(browser, address, 360) as mobile:
                check_workspace(mobile, address, password, recovery)
            with visitor(browser, address, 1440) as desktop:
                check_recovery(desktop, address, recovery, password)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
