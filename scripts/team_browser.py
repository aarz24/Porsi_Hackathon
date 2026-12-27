"""Exercise team access in isolated browsers against a temporary SQLite database."""
from contextlib import contextmanager
from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory

from playwright.sync_api import Error, expect, sync_playwright

from database_browser import action, cancel, server, session, submit


def check_layout(page):
    page.evaluate("document.fonts.ready")
    clipped = page.evaluate("""() => [...document.querySelectorAll(
        'html, #toolbar, dialog[open], #owner-form, #join-form, #login-form'
    )].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
      .map(el => [el.id || el.tagName, el.clientWidth, el.scrollWidth])""")
    assert not clipped, (page.viewport_size, clipped)


def signed_out(page):
    expect(page.locator("#login-form")).to_be_visible()
    expect(page.locator("#matched")).to_be_hidden()
    check_layout(page)


@contextmanager
def visitor(browser, address, width):
    # Every visitor starts with an independent cookie jar, including after restart.
    with browser.new_context(viewport={"width": width, "height": 900}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.set_default_timeout(15000)
        page.goto(address)
        signed_out(page)
        yield page
        assert not errors, errors


def open_team(page):
    settings = page.locator('[data-action="settings"]')
    if page.viewport_size["width"] <= 760 and not settings.is_visible():
        action(page, "menu")
    settings.click()
    page.locator('#panel [data-action="team"]').click()


def account_form(page, form, credentials, code=None, reject=False):
    username, password = credentials
    if form == "join-form":
        page.locator('[data-auth="join"]').click()
    fields = page.locator("#" + form)
    fields.locator('[name="username"]').fill(username)
    fields.locator('[name="password"]').fill(password)
    if code:
        fields.locator('[name="code"]').fill(code)
    check_layout(page)
    with page.expect_response(lambda response: response.request.method == "POST") as reply:
        submit(page, form)
    status = reply.value.status
    if reject:
        assert status in (400, 401, 403, 409), (form, status)
        expect(fields).to_be_visible()
        expect(page.locator("#matched")).to_be_hidden()
        return
    assert 200 <= status < 300, (form, status)
    expect(fields).to_be_hidden()
    expect(page.locator("#db-name")).to_have_text("Jakarta")
    check_layout(page)


def check_setup(browser, address, owner, member):
    with session(browser, address, "Jakarta", 148) as coordinator:
        coordinator.goto(address + "#team")
        expect(coordinator.locator('#owner-form')).to_be_visible()
        account_form(coordinator, "owner-form", owner)
        coordinator.reload()
        expect(coordinator.locator("#matched")).to_have_text("148")
        open_team(coordinator)
        coordinator.locator('#panel [data-action="invite"]').click()
        code_input = coordinator.locator("#invite-code")
        expect(code_input).to_be_visible()
        assert code_input.evaluate("el => el.readOnly")
        code = code_input.input_value()
        assert code
        check_layout(coordinator)
        coordinator.keyboard.press("Escape")

        with visitor(browser, address, 360) as volunteer:
            volunteer.locator('[data-auth="language"]').click()
            expect(volunteer.locator('html')).to_have_attribute('lang', 'id')
            expect(volunteer.locator('#login-form')).to_contain_text('Masuk')
            account_form(volunteer, "join-form", member, code)
            expect(volunteer.locator("#matched")).to_have_text("148")
            expect(volunteer.locator('#title')).to_have_text('Pengantaran')
            volunteer.locator('[data-lang="en"]').click()
            with visitor(browser, address, 1440) as later:
                account_form(later, "join-form", ("reserve", token_urlsafe(24)), code, reject=True)
            print("PASS owner setup, mobile join and single-use invitation", flush=True)

            cancel(volunteer, "raka")
            expect(volunteer.locator("#content")).to_contain_text("Was Raka")
            coordinator.reload()
            expect(coordinator.locator("#content")).to_contain_text("Was Raka")
            cancel(coordinator, "bimo")
            expect(coordinator.locator("#matched")).to_have_text("88")
            coordinator.locator('[data-tab="log"]').click()
            coordinator.locator('[data-action="activity"]').click()
            expect(coordinator.locator("#panel")).to_contain_text("volunteer")
            expect(coordinator.locator("#panel")).to_contain_text("coordinator")
            coordinator.keyboard.press("Escape")
            volunteer.reload()
            expect(volunteer.locator("#matched")).to_have_text("88")
            open_team(volunteer)
            logout = volunteer.locator('#panel [data-action="logout"]')
            expect(logout).to_be_visible()
            expect(volunteer.locator('#panel [data-action="invite"]')).to_be_hidden()
            check_layout(volunteer)
            logout.click()
            signed_out(volunteer)
            volunteer.reload()
            signed_out(volunteer)
            print("PASS shared dispatch changes and persistent logout", flush=True)


def check_restart(browser, address, owner, member):
    with visitor(browser, address, 1440) as coordinator, visitor(browser, address, 360) as volunteer:
        account_form(coordinator, "login-form", owner)
        account_form(volunteer, "login-form", member)
        for page in (coordinator, volunteer):
            expect(page.locator("#matched")).to_have_text("88")
        open_team(coordinator)
        revoke = coordinator.locator("#panel [data-revoke]")
        expect(revoke).to_have_count(1)
        check_layout(coordinator)
        revoke.click()
        with coordinator.expect_response(lambda response: response.request.method == "POST") as reply:
            coordinator.locator('[data-action="confirm-revoke"]').click()
        assert reply.value.ok, reply.value.status
        volunteer.reload()
        signed_out(volunteer)
        account_form(volunteer, "login-form", member, reject=True)
        coordinator.reload()
        expect(coordinator.locator("#matched")).to_have_text("88")
        print("PASS restart, sign-in, revoked session and rejected member login", flush=True)


def main():
    owner = ("coordinator", token_urlsafe(24))
    member = ("volunteer", token_urlsafe(24))
    with TemporaryDirectory(prefix="porsi-team-") as directory, sync_playwright() as pw:
        database = Path(directory, "team.sqlite")
        try:
            browser = pw.chromium.launch()
        except Error:
            browser = pw.chromium.launch(channel="msedge")
        try:
            with server(database) as address:
                check_setup(browser, address, owner, member)
            with server(database) as address:
                check_restart(browser, address, owner, member)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
