#!/usr/bin/env python3
"""
Account owner controls, the 401(k) "Employer plan income" link and the
unassigned-retirement prompt (401(k) loans / account ownership project, Task 5).
"""

import pytest

from tests.conftest import seed_state, submit_account_form, wait_for_api

ALEX, SAM = 811, 812  # file ids: the import remaps them to server ids


def _income(inc_id, name, person):
    return {"id": inc_id, "name": name, "amount": 1000, "frequency": "monthly",
            "firstPayDate": "2026-01-02", "personId": person}


def _seed(page, accounts=None, incomes=None):
    seed_state(page, {
        "persons": [{"id": ALEX, "name": "Alex"}, {"id": SAM, "name": "Sam"}],
        "accounts": accounts or [],
        "incomes": incomes or [],
    })
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.evaluate("window.app.refreshCurrentPageData()")


def _open_form(page):
    # The collapse toggle only shows on phone widths; on desktop the form is always open.
    toggle = page.locator('#accountFormToggle')
    if toggle.is_visible() and toggle.get_attribute('aria-expanded') == 'false':
        toggle.click()
    page.wait_for_selector('#accountName', state='visible', timeout=5000)


def _pid(page, name):
    return page.evaluate("(n) => window.app.persons.find(p => p.name === n).id", name)


def _edit(page, name):
    page.evaluate("(n) => window.app.startEditAccount(window.app.accounts.find(a => a.name === n).id)", name)
    page.wait_for_selector('#accountList .acct-card--editing', timeout=5000)


def _k401(name, person_ids, acct_id=21):
    return {"id": acct_id, "name": name, "type": "Retirement", "retirementSubtype": "401k",
            "startingBalance": 500, "personIds": person_ids}


@pytest.mark.feature
def test_add_form_retirement_shows_single_owner_select_and_hides_split(app_page):
    page = app_page
    _seed(page)
    _open_form(page)
    page.select_option('#accountType', 'Checking')
    assert page.is_visible('#accountPersons')
    assert not page.is_visible('#accountOwnerSingle')
    page.select_option('#accountPersons', label=['Alex', 'Sam'])
    assert page.is_visible('#accountOwnership')
    page.select_option('#accountType', 'Retirement')
    assert page.is_visible('#accountOwnerSingle')
    assert not page.is_visible('#accountPersons')
    assert not page.is_visible('#accountOwnership')
    # Changing to Retirement kept only the first owner
    assert page.input_value('#accountOwnerSingle') == str(_pid(page, "Alex"))
    # Changing away keeps that owner
    page.select_option('#accountType', 'Savings')
    assert page.evaluate("[...document.getElementById('accountPersons').selectedOptions].map(o => o.text)") == ["Alex"]


@pytest.mark.feature
def test_add_checking_with_two_owners_persists_split(app_page):
    page = app_page
    _seed(page)
    _open_form(page)
    page.fill('#accountName', 'Joint')
    page.select_option('#accountType', 'Checking')
    page.fill('#accountStartingBalance', '100')
    page.select_option('#accountPersons', label=['Alex', 'Sam'])
    page.check('#accountOwnership [data-ownership-mode][value="custom"]')
    page.fill('#accountOwnership [data-ownership-pct]:first-of-type', '70')
    submit_account_form(page)
    rows = wait_for_api(page, '/api/accounts', lambda rs: any(a['name'] == 'Joint' and len(a['personIds']) == 2 for a in rs))
    joint = next(a for a in rows if a['name'] == 'Joint')
    assert sorted(joint['ownershipSplit'].values()) == [0.3, 0.7]


@pytest.mark.feature
def test_add_retirement_account_saves_single_owner_no_split(app_page):
    page = app_page
    _seed(page)
    _open_form(page)
    page.fill('#accountName', 'Alex 401k')
    page.select_option('#accountType', 'Retirement')
    page.fill('#accountStartingBalance', '100')
    page.select_option('#accountOwnerSingle', label='Sam')
    submit_account_form(page)
    sam = _pid(page, "Sam")
    rows = wait_for_api(page, '/api/accounts', lambda rs: any(a['name'] == 'Alex 401k' and a['personIds'] == [sam] for a in rs))
    assert next(a for a in rows if a['name'] == 'Alex 401k')['ownershipSplit'] is None


@pytest.mark.feature
def test_editor_owner_controls_follow_type(app_page):
    page = app_page
    _seed(page, [{"id": 20, "name": "Joint", "type": "Checking", "startingBalance": 5, "personIds": [ALEX, SAM]}])
    _edit(page, "Joint")
    card = '#accountList .acct-card--editing'
    assert page.is_visible(f'{card} [id^="ac-persons-"]')
    assert not page.is_visible(f'{card} [id^="ac-owner-"]')
    page.select_option(f'{card} [id^="ac-type-"]', 'Retirement')
    assert page.is_visible(f'{card} [id^="ac-owner-"]')
    assert not page.is_visible(f'{card} [id^="ac-persons-"]')
    assert page.input_value(f'{card} [id^="ac-owner-"]') == str(_pid(page, "Alex"))


@pytest.mark.feature
def test_employer_plan_income_lists_only_owner_incomes(app_page):
    page = app_page
    _seed(page, [_k401("Sam 401k", [SAM])],
          [_income(901, "Alex Pay", ALEX), _income(902, "Sam Pay", SAM), _income(903, "Sam Side", SAM)])
    _edit(page, "Sam 401k")
    names = page.evaluate("[...document.querySelectorAll('#accountList [id^=\"ac-planincome-\"]:not([id*=\"error\"]) option')].map(o => o.text)")
    assert "Sam Pay" in names and "Sam Side" in names
    assert "Alex Pay" not in names


@pytest.mark.feature
def test_employer_plan_income_all_incomes_without_owner(app_page):
    page = app_page
    _seed(page, [_k401("Orphan 401k", [])], [_income(901, "Alex Pay", ALEX), _income(902, "Sam Pay", SAM)])
    _edit(page, "Orphan 401k")
    names = page.evaluate("[...document.querySelectorAll('#accountList [id^=\"ac-planincome-\"]:not([id*=\"error\"]) option')].map(o => o.text)")
    assert "Alex Pay" in names and "Sam Pay" in names


@pytest.mark.feature
def test_employer_plan_income_hidden_for_non_401k(app_page):
    page = app_page
    _seed(page, [{"id": 22, "name": "Roth", "type": "Retirement", "retirementSubtype": "Roth IRA",
                  "startingBalance": 1, "personIds": [SAM]},
                 {"id": 23, "name": "Chk", "type": "Checking", "startingBalance": 1, "personIds": []}])
    for name in ("Roth", "Chk"):
        _edit(page, name)
        assert not page.is_visible('#accountList [id^="ac-plangroup-"]')
        page.evaluate("window.app.cancelEditAccount()")


@pytest.mark.feature
def test_choose_employer_plan_income_persists_and_replaces(app_page):
    page = app_page
    _seed(page, [_k401("Sam 401k", [SAM])], [_income(902, "Sam Pay", SAM), _income(903, "Sam Side", SAM)])
    _edit(page, "Sam 401k")
    sel = '#accountList [id^="ac-planincome-"]:not([id*="error"])'
    page.select_option(sel, label="Sam Pay")
    acct = page.evaluate("window.app.accounts[0].id")
    wait_for_api(page, '/api/incomes', lambda rs: any(r['name'] == 'Sam Pay' and r['retirementAccountId'] == acct for r in rs))
    page.select_option(sel, label="Sam Side")
    rows = wait_for_api(page, '/api/incomes', lambda rs: any(r['name'] == 'Sam Side' and r['retirementAccountId'] == acct for r in rs)
                        and any(r['name'] == 'Sam Pay' and r['retirementAccountId'] is None for r in rs))
    assert rows
    page.reload()
    page.wait_for_function("window.app && window.app.incomes.length === 2")
    assert page.evaluate("window.app.incomes.find(i => i.name === 'Sam Side').retirementAccountId") == acct


@pytest.mark.feature
def test_owner_change_mismatching_linked_income_shows_message_and_save_unlinks(app_page):
    page = app_page
    _seed(page, [_k401("Sam 401k", [SAM])], [{**_income(902, "Sam Pay", SAM), "retirementAccountId": 21}])
    _edit(page, "Sam 401k")
    card = '#accountList .acct-card--editing'
    assert page.locator(f'{card} [id^="ac-planincome-error-"]').inner_text().strip() == ""
    page.select_option(f'{card} [id^="ac-owner-"]', label='Alex')
    err = page.locator(f'{card} [id^="ac-planincome-error-"]')
    page.wait_for_function("document.querySelector('#accountList [id^=\"ac-planincome-error-\"]').textContent.trim() !== ''")
    assert page.get_attribute(f'{card} [id^="ac-planincome-"]:not([id*="error"])', 'aria-invalid') == 'true'
    assert err.get_attribute("aria-live") is None
    page.click(f'{card} [data-account-action="save"]')
    wait_for_api(page, '/api/incomes', lambda rs: any(r['name'] == 'Sam Pay' and r['retirementAccountId'] is None for r in rs))
    alex = _pid(page, "Alex")
    wait_for_api(page, '/api/accounts', lambda rs: any(a['name'] == 'Sam 401k' and a['personIds'] == [alex] for a in rs))


@pytest.mark.feature
def test_owner_change_keeping_matching_income_keeps_link(app_page):
    page = app_page
    _seed(page, [{**_k401("Joint 401k", [])}], [{**_income(902, "Sam Pay", SAM), "retirementAccountId": 21}])
    _edit(page, "Joint 401k")
    card = '#accountList .acct-card--editing'
    page.select_option(f'{card} [id^="ac-owner-"]', label='Sam')
    assert page.locator(f'{card} [id^="ac-planincome-error-"]').inner_text().strip() == ""
    page.click(f'{card} [data-account-action="save"]')
    sam = _pid(page, "Sam")
    wait_for_api(page, '/api/accounts', lambda rs: any(a['name'] == 'Joint 401k' and a['personIds'] == [sam] for a in rs))
    acct = page.evaluate("window.app.accounts[0].id")
    assert page.evaluate("window.app.incomes[0].retirementAccountId") == acct
    # The server state too: a wrongly sent unlink PATCH would null the link there.
    rows = wait_for_api(page, '/api/incomes', lambda rs: any(r['name'] == 'Sam Pay' for r in rs))
    assert next(r for r in rows if r['name'] == 'Sam Pay')['retirementAccountId'] == acct


@pytest.mark.feature
def test_unassigned_retirement_card_shows_prompt_assigned_does_not(app_page):
    page = app_page
    _seed(page, [_k401("Orphan 401k", [], 21),
                 _k401("Sam 401k", [SAM], 22),
                 {"id": 23, "name": "Chk", "type": "Checking", "startingBalance": 1, "personIds": []}])
    def prompt(name):
        return page.evaluate("""(n) => {
            const card = [...document.querySelectorAll('#accountList .acct-card')]
                .find(c => c.querySelector('.acct-card-name')?.textContent.includes(n));
            const p = card && card.querySelector('.acct-owner-prompt');
            return p ? { text: p.textContent.trim(), role: p.getAttribute('role'), live: p.getAttribute('aria-live') } : null;
        }""", name)
    p = prompt("Orphan 401k")
    assert p and p["text"] and p["role"] != "alert" and p["live"] is None
    assert prompt("Sam 401k") is None
    assert prompt("Chk") is None


@pytest.mark.feature
def test_owner_controls_have_accessible_names_starting_with_visible_text(app_page):
    page = app_page
    _seed(page, [_k401("Sam 401k", [SAM]),
                 {"id": 22, "name": "Joint", "type": "Checking", "startingBalance": 5, "personIds": [ALEX, SAM]}],
          [_income(902, "Sam Pay", SAM)])

    def assert_named(scope, label_selector, control_selector, prefix):
        """The visible label text starts with `prefix`, and it is the control's accessible name."""
        label = scope.locator(label_selector).first
        text = label.inner_text().strip()
        assert text.startswith(prefix), f"{label_selector}: {text!r}"
        assert scope.get_by_label(text, exact=True).count() == 1, f"{control_selector} has no name {text!r}"
        control = scope.locator(control_selector).first
        assert control.get_attribute('id') == label.get_attribute('for')
        aria = control.get_attribute('aria-label')
        assert aria is None or aria.startswith(text)

    # Add form
    _open_form(page)
    form = page.locator('#accountForm')
    assert_named(form, 'label[for="accountPersons"]', '#accountPersons', "Owner")
    assert_named(form, 'label[for="accountOwnerSingle"]', '#accountOwnerSingle', "Owner")

    # Inline editor: the Retirement card has the single owner and the plan income select
    _edit(page, "Sam 401k")
    card = page.locator('#accountList .acct-card--editing')
    assert_named(card, 'label[for^="ac-owner-"]', '[id^="ac-owner-"]', "Owner")
    assert_named(card, 'label[for^="ac-planincome-"]', '[id^="ac-planincome-"]:not([id*="error"])', "Employer")
    page.evaluate("window.app.cancelEditAccount && window.app.cancelEditAccount()")

    # Inline editor: a multi-owner account has the Owners control
    _edit(page, "Joint")
    card = page.locator('#accountList .acct-card--editing')
    assert_named(card, 'label[for^="ac-persons-"]', '[id^="ac-persons-"]', "Owner")
