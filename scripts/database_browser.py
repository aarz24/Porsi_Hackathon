"""Check SQLite dispatch through real browser sessions and a server restart."""
import os
import re
import subprocess
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Error, expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SECOND = "Senen evening"
MESSAGE = "Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30."


@contextmanager
def server(database):
    """Use a disposable SQLite file and let the OS choose a free loopback port."""
    proc = subprocess.Popen(
        ["node", "server/start.js"], cwd=ROOT,
        env={**os.environ, "PORSI_DB": str(database.resolve()), "PORT": "0"},
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        encoding="utf-8", errors="replace",
    )
    ready = Event()
    lines = []

    def read_log():
        for line in proc.stdout:
            lines.append(line)
            if "http://127.0.0.1:" in line:
                ready.set()
        ready.set()  # Surface startup errors immediately if the CLI exits.

    reader = Thread(target=read_log, daemon=True)
    reader.start()
    try:
        ready.wait(timeout=20)
        log = "".join(lines)
        address = re.search(r"http://127\.0\.0\.1:[1-9]\d*", log)
        if not address or proc.poll() is not None:
            raise RuntimeError("SQLite server did not start.\n" + log)
        if not database.is_file():
            raise RuntimeError("The server did not open the temporary database.")
        yield address.group() + "/"
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        reader.join(timeout=5)
        proc.stdout.close()


@contextmanager
def session(browser, address, name, matched):
    # Separate contexts cannot share localStorage, IndexedDB or a service worker.
    with browser.new_context(viewport={"width": 1440, "height": 900}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.set_default_timeout(10000)
        page.goto(address)
        expect(page.locator("#db-name")).to_have_text(name)
        expect(page.locator("#matched")).to_have_text(str(matched))
        yield page
        assert not errors, errors


def action(page, name):
    page.locator(f'#toolbar [data-action="{name}"], #heading [data-action="{name}"]').click()


def submit(page, form):
    page.locator(f'#{form} [type="submit"]').click()


def cancel(page, driver):
    action(page, "cancel")
    expect(page.locator("#cancel-driver")).to_have_value(driver)
    submit(page, "cancel-form")
    expect(page.locator("#cancel-form")).to_be_hidden()


def switch(page, name, matched):
    action(page, "database")
    page.locator("[data-switch-shift]").get_by_text(name, exact=True).click()
    expect(page.locator("#db-name")).to_have_text(name)
    expect(page.locator("#matched")).to_have_text(str(matched))


def check_review(browser, address):
    with session(browser, address, "Jakarta", 148) as page:
        page.locator('[data-tab="network"]').click()
        page.locator('[data-id="raka"]').click()
        expect(page.locator('#edit-form [type=submit]')).to_be_disabled()
        page.locator('#edit-form [name="available"]').select_option('false')
        expect(page.locator('#edit-preview')).to_contain_text("56 min → 65 min")
        # Check the pending state in the same task as submission so even a fast
        # localhost response cannot race the assertions. No artificial latency.
        pending = page.evaluate("""() => {
            const panel = document.querySelector('#panel');
            const form = panel.querySelector('#edit-form');
            form.requestSubmit();
            const cancel = new Event('cancel', {cancelable:true});
            panel.dispatchEvent(cancel);
            return [form.inert, cancel.defaultPrevented, panel.getAttribute('aria-busy')];
        }""")
        assert pending == [True, True, 'true'], pending
        expect(page.locator('#panel')).to_be_hidden()
        expect(page.locator('#content')).to_contain_text("Was Raka")
        page.reload()
        page.locator('[data-tab="log"]').click()
        expect(page.locator('.journal-entry')).to_have_count(2)
        page.locator('[data-replay="0"]').click()
        page.locator('[data-restore="0"]').click()
        expect(page.locator('#confirm .review-summary')).to_contain_text("65 min → 56 min")
        submit(page, "confirm")
        expect(page.locator('#panel')).to_be_hidden()
        page.reload()
        page.locator('[data-tab="log"]').click()
        expect(page.locator('.journal-entry')).to_have_count(3)
        expect(page.locator('.is-current')).to_contain_text("Restored shift")
    print("PASS network review, pending save guard and restored SQLite plan", flush=True)


def check_conflict(browser, address):
    with session(browser, address, "Jakarta", 148) as editor, \
            session(browser, address, "Jakarta", 148) as other:
        action(editor, "cancel")
        # Keep a distinct change pending. Accepting it would lose the other
        # coordinator's edit or silently cancel a second driver.
        editor.locator("#cancel-driver").select_option("bimo")
        cancel(other, "raka")
        expect(other.locator("#content")).to_contain_text("Was Raka")
        submit(editor, "cancel-form")
        expect(editor.locator("#db-alert")).to_be_visible()
        editor.locator('#db-alert [data-action="reload-shift"]').click()
        expect(editor.locator("#db-alert")).to_be_hidden()
        expect(editor.locator("#content")).to_contain_text("Was Raka")
        expect(editor.locator("#matched")).to_have_text("148")
        cancel(editor, "bimo")
        expect(editor.locator("#matched")).to_have_text("88")
        expect(editor.locator("#unmatched")).to_have_text("60")
    print("PASS concurrent edit rejected, refreshed and reapplied", flush=True)


def check_shifts(browser, address):
    with session(browser, address, "Jakarta", 88) as page:
        action(page, "database")
        page.locator("#shift-name").fill(SECOND)
        submit(page, "create-shift")
        expect(page.locator("#db-name")).to_have_text(SECOND)
        expect(page.locator("#matched")).to_have_text("148")
        shift_id = parse_qs(urlsplit(page.url).query)["shift"][0]

        cancel(page, "raka")
        expect(page.locator("#content")).to_contain_text("Was Raka")
        action(page, "reset")
        submit(page, "confirm")
        expect(page.locator('[data-action="undo"]')).to_be_disabled()
        expect(page.locator('[data-map="raka"]')).to_have_count(1)
        switch(page, "Jakarta", 88)
        switch(page, SECOND, 148)

        writes = []
        page.on("request", lambda req: writes.append(req.post_data or "") if req.method == "POST" else None)
        action(page, "message")
        page.locator("#message-text").fill(MESSAGE)
        submit(page, "message-form")
        expect(page.locator("#preview")).to_contain_text("178")
        expect(page.locator("#matched")).to_have_text("148")
        assert not writes, "An unconfirmed message reached the server"
        submit(page, "review-form")
        expect(page.locator("#matched")).to_have_text("178")
        assert writes and all("Masih ada" not in body for body in writes), "Check message privacy"
        switch(page, "Jakarta", 88)
    print("PASS independent named shifts, reset and message confirmation", flush=True)
    return shift_id


def check_import_and_connection(browser, address):
    with session(browser, address, "Jakarta", 88) as page:
        page.locator('[data-tab="log"]').click()
        with page.expect_download() as download:
            page.locator('#content [data-action="json"]').click()
        snapshot = download.value.path().read_bytes()
        page.set_viewport_size({"width": 360, "height": 900})
        action(page, "database")
        page.locator("#shift-name").fill("Salinan sif Jakarta")
        page.locator("#shift-source").select_option("file")
        page.locator("#shift-file").set_input_files({
            "name": "porsi-runs.json", "mimeType": "application/json", "buffer": snapshot
        })
        submit(page, "create-shift")
        expect(page.locator("#db-name")).to_have_text("Salinan sif Jakarta")
        expect(page.locator("#matched")).to_have_text("88")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        action(page, "cancel")
        page.context.set_offline(True)
        submit(page, "cancel-form")
        expect(page.locator("#db-alert")).to_be_visible()
        expect(page.locator("#matched")).to_have_text("88")
        page.context.set_offline(False)
        page.locator('#db-alert [data-action="reload-shift"]').click()
        expect(page.locator("#db-alert")).to_be_hidden()
        expect(page.locator("#matched")).to_have_text("88")
        action(page, "undo")
        expect(page.locator("#matched")).to_have_text("148")
        switch(page, "Jakarta", 88)
    print("PASS mobile JSON import and failed write recovery", flush=True)


def main():
    with TemporaryDirectory(prefix="porsi-browser-") as directory, sync_playwright() as pw:
        database = Path(directory, "test.sqlite")
        try:
            browser = pw.chromium.launch()
        except Error:
            browser = pw.chromium.launch(channel="msedge")
        try:
            with server(Path(directory, "review.sqlite")) as address:
                check_review(browser, address)
            with server(database) as address:
                check_conflict(browser, address)
                shift_id = check_shifts(browser, address)
                check_import_and_connection(browser, address)
            with server(database) as address:
                with session(browser, address + "?shift=" + shift_id, SECOND, 178) as page:
                    expect(page.locator(".map-route")).to_have_count(4)
                    action(page, "undo")
                    expect(page.locator("#matched")).to_have_text("148")
                    switch(page, "Jakarta", 88)
                with session(browser, address, "Jakarta", 88) as page:
                    switch(page, SECOND, 148)
            print("PASS SQLite restart, direct shift link and persisted undo", flush=True)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
