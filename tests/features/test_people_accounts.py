#!/usr/bin/env python3
"""
People page and person deletion with account ownership (401(k) loans / account
ownership project, Task 4).

Account balances are attributed to people by ownership share (equal split when
no custom split, 100% for a sole owner such as a Retirement account); accounts
with no owner total in "Unassigned". Deleting a person moves their account
share to a replacement or renormalizes, and persists to the server.
"""

import pytest

from tests.conftest import seed_state, wait_for_api

ALEX, SAM, KIT = 801, 802, 803  # file ids: the import remaps them to server ids


def _pid(page, name):
    return page.evaluate("(n) => window.app.persons.find(p => p.name === n).id", name)



def _acct(acct_id, name, balance, person_ids, **extra):
    return {"id": acct_id, "name": name, "type": extra.pop("type", "Checking"),
            "startingBalance": balance, "personIds": person_ids, **extra}


def _seed(page, accounts):
    seed_state(page, {
        "persons": [{"id": ALEX, "name": "Alex"}, {"id": SAM, "name": "Sam"}],
        "accounts": accounts,
    })
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleSection.active', timeout=5000)
    page.wait_for_selector('#peopleList .income-card', timeout=5000)


def _balance_text(page, name):
    """Account Balances tile text inside the card named `name` (scoped to the list)."""
    return page.evaluate("""(name) => {
        const cards = [...document.querySelectorAll('#peopleList .income-card')];
        const card = cards.find(c => c.querySelector('.income-card-name')?.textContent.trim() === name);
        if (!card) return null;
        const tile = [...card.querySelectorAll('.person-kpi-tile')]
            .find(t => /account balances/i.test(t.textContent));
        return tile ? tile.querySelector('.person-kpi-value').textContent.trim() : null;
    }""", name)


def _delete_person(page, person_id, replacement=None):
    page.evaluate(f"() => {{ window.app.deletePerson({person_id}); }}")
    page.wait_for_selector('#personReplacementModal:not(.hidden)', timeout=5000)
    if replacement is not None:
        page.select_option('#personReplacementSelect', value=str(replacement))
    page.click('#personReplacementConfirmBtn')
    page.wait_for_selector('#deleteConfirmModal:not(.hidden)', timeout=5000)
    page.click('#deleteConfirmBtn')
    page.wait_for_function(f"() => !window.app.persons.some(p => p.id === {person_id})")


def _server_account(page, name, check=lambda a: True):
    rows = wait_for_api(page, '/api/accounts', lambda rs: any(a['name'] == name and check(a) for a in rs))
    return next(a for a in rows if a['name'] == name)


@pytest.mark.feature
def test_joint_account_splits_equally_and_retirement_is_all_one_owner(app_page):
    page = app_page
    _seed(page, [
        _acct(1, "Joint Checking", 1000, [ALEX, SAM]),
        _acct(2, "Alex 401k", 500, [ALEX], type="Retirement", retirementSubtype="401k"),
    ])
    assert _balance_text(page, "Alex") == "$1,000.00"   # 500 of joint + 500 retirement
    assert _balance_text(page, "Sam") == "$500.00"
    assert page.query_selector('#peopleUnassigned') is None


@pytest.mark.feature
def test_custom_split_and_unassigned_bucket_sum_to_account_total(app_page):
    page = app_page
    _seed(page, [
        _acct(1, "Joint", 400, [ALEX, SAM], ownershipSplit={str(ALEX): 0.75, str(SAM): 0.25}),
        _acct(2, "Orphan", 70, []),
    ])
    assert _balance_text(page, "Alex") == "$300.00"
    assert _balance_text(page, "Sam") == "$100.00"
    assert _balance_text(page, "Unassigned") == "$70.00"
    # Per-person tiles plus Unassigned equal the account total.
    shown = sum(float(_balance_text(page, n).replace(chr(36), '').replace(',', '')) for n in ('Alex', 'Sam', 'Unassigned'))
    assert shown == pytest.approx(470.0)


@pytest.mark.feature
def test_person_with_no_accounts_has_no_balance_tile_and_no_unassigned_card(app_page):
    page = app_page
    _seed(page, [_acct(1, "Alex Only", 250, [ALEX])])
    assert _balance_text(page, "Alex") == "$250.00"
    assert _balance_text(page, "Sam") is None
    assert page.query_selector('#peopleUnassigned') is None


@pytest.mark.feature
def test_delete_person_renormalizes_joint_account_and_persists(app_page):
    page = app_page
    _seed(page, [_acct(1, "Joint", 1000, [ALEX, SAM], ownershipSplit={str(ALEX): 0.6, str(SAM): 0.4})])
    _delete_person(page, _pid(page, "Sam"))
    acct = page.evaluate("window.app.accounts[0]")
    assert acct['personIds'] == [_pid(page, "Alex")]
    assert acct['ownershipSplit'] is None
    alex = _pid(page, "Alex")
    server = _server_account(page, "Joint", lambda a: a['personIds'] == [alex])
    assert server['personIds'] == [alex]
    assert server['ownershipSplit'] is None
    assert _balance_text(page, "Alex") == "$1,000.00"


@pytest.mark.feature
def test_delete_person_moves_share_to_replacement(app_page):
    page = app_page
    seed_state(page, {
        "persons": [{"id": ALEX, "name": "Alex"}, {"id": SAM, "name": "Sam"}, {"id": KIT, "name": "Kit"}],
        "accounts": [_acct(1, "Joint", 1000, [ALEX, SAM], ownershipSplit={str(ALEX): 0.7, str(SAM): 0.3})],
    })
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card', timeout=5000)
    _delete_person(page, _pid(page, "Sam"), replacement=_pid(page, "Kit"))
    alex, kit = _pid(page, "Alex"), _pid(page, "Kit")
    server = _server_account(page, "Joint", lambda a: sorted(a['personIds']) == sorted([alex, kit]))
    assert server['ownershipSplit'][str(alex)] == pytest.approx(0.7)
    assert server['ownershipSplit'][str(kit)] == pytest.approx(0.3)
    assert _balance_text(page, "Kit") == "$300.00"


@pytest.mark.feature
def test_delete_sole_owner_of_retirement_account_leaves_it_unassigned(app_page):
    page = app_page
    _seed(page, [_acct(2, "Sam 401k", 800, [SAM], type="Retirement", retirementSubtype="401k")])
    _delete_person(page, _pid(page, "Sam"))
    server = _server_account(page, "Sam 401k", lambda a: a['personIds'] == [])
    assert server['personIds'] == []
    assert server['ownershipSplit'] is None
    page.wait_for_selector('#peopleUnassigned', timeout=5000)
    assert _balance_text(page, "Unassigned") == "$800.00"


@pytest.mark.feature
def test_cancelling_person_delete_leaves_accounts_unchanged(app_page):
    page = app_page
    _seed(page, [_acct(1, "Joint", 1000, [ALEX, SAM])])
    sam = _pid(page, "Sam")
    page.evaluate("(id) => { window.app.deletePerson(id); }", sam)
    page.wait_for_selector('#personReplacementModal:not(.hidden)', timeout=5000)
    page.click('#personReplacementCancelBtn')
    page.wait_for_selector('#personReplacementModal', state='hidden', timeout=5000)
    assert page.evaluate("window.app.accounts[0].personIds") == [_pid(page, "Alex"), sam]
    assert page.evaluate("window.app.persons.length") == 2


@pytest.mark.feature
def test_people_tile_matches_accounts_page_balance(app_page):
    """For an account with a balance-history entry, the People tile equals the balance the
    Accounts page shows, so the two surfaces agree."""
    page = app_page
    seed_state(page, {
        "persons": [{"id": ALEX, "name": "Alex"}],
        "accounts": [_acct(1, "Nest Egg", 100, [ALEX], type="Savings")],
        "balanceHistory": [{"id": 1, "accountId": 1, "debtId": None, "date": "2026-01-01", "balance": 900, "minimumPayment": 0}],
    })
    page.evaluate("window.app.switchPage('accounts')")
    page.wait_for_selector('#accountsSection.active .acct-card', timeout=5000)
    accounts_page = page.evaluate("""() => {
        const card = [...document.querySelectorAll('#accountsSection .acct-card')]
            .find(c => c.textContent.includes('Nest Egg'));
        const items = [...card.querySelectorAll('.acct-balance-item')];
        return items[items.length - 1].querySelector('.acct-balance-value').textContent.trim();
    }""")
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card', timeout=5000)
    assert accounts_page.startswith('$')
    assert _balance_text(page, "Alex") == accounts_page


@pytest.mark.feature
@pytest.mark.parametrize("with_replacement", [False, True])
def test_delete_person_income_401k_link(app_page, with_replacement):
    """Income linked to Sam's 401(k): with no replacement the account is unassigned and the
    link stays valid; with a replacement the account has an owner while the income's person
    becomes null, so the link is cleared."""
    page = app_page
    seed_state(page, {
        "persons": [{"id": ALEX, "name": "Alex"}, {"id": SAM, "name": "Sam"}],
        "accounts": [_acct(2, "Sam 401k", 800, [SAM], type="Retirement", retirementSubtype="401k")],
        "incomes": [{"id": 900, "name": "Sam Pay", "amount": 1000, "frequency": "monthly",
                     "firstPayDate": "2026-01-02", "personId": SAM, "retirementAccountId": 2}],
    })
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card', timeout=5000)
    acct_id = page.evaluate("window.app.accounts[0].id")
    assert page.evaluate("window.app.incomes[0].retirementAccountId") == acct_id
    alex = _pid(page, "Alex")
    _delete_person(page, _pid(page, "Sam"), replacement=alex if with_replacement else None)
    expected_link = None if with_replacement else acct_id
    rows = wait_for_api(page, '/api/incomes', lambda rs: any(
        r['name'] == "Sam Pay" and r['personId'] is None and r['retirementAccountId'] == expected_link for r in rs))
    assert rows
    account = _server_account(page, "Sam 401k")
    assert account['personIds'] == ([alex] if with_replacement else [])


def _seed_loan(page, extra_debts=()):
    """Sam's 401(k), his pay linked to it, a loan on it owned by Sam (and optional plain debts)."""
    seed_state(page, {
        "persons": [{"id": ALEX, "name": "Alex"}, {"id": SAM, "name": "Sam"}],
        "accounts": [_acct(2, "Sam 401k", 800, [SAM], type="Retirement", retirementSubtype="401k"),
                     _acct(3, "Checking", 100, [])],
        "incomes": [{"id": 900, "name": "Sam Pay", "amount": 1000, "frequency": "biweekly",
                     "firstPayDate": "2026-01-02", "personId": SAM, "retirementAccountId": 2, "accountId": 3}],
        "debts": [{"id": 700, "name": "Sam 401k loan", "debtType": "retirementLoan", "accountBalance": 2600,
                   "originalBalance": 2600, "interestRate": 5, "retirementAccountId": 2, "incomeId": 900,
                   "loanPayments": 26, "paycheckPayment": 100, "personIds": [SAM]}, *extra_debts],
    })
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card', timeout=5000)


def _server_debt(page, name, check=lambda d: True):
    rows = wait_for_api(page, '/api/debts', lambda rs: any(d['name'] == name and check(d) for d in rs))
    return next(d for d in rows if d['name'] == name)


@pytest.mark.feature
def test_delete_loan_owner_without_replacement_unassigns_account_and_loan(app_page):
    page = app_page
    _seed_loan(page)
    sam = _pid(page, "Sam")
    _delete_person(page, sam)
    loan = _server_debt(page, "Sam 401k loan", lambda d: d['personIds'] == [])
    assert loan['debtType'] == 'retirementLoan'
    assert _server_account(page, "Sam 401k")['personIds'] == []
    income = wait_for_api(page, '/api/incomes', lambda rs: any(r['name'] == "Sam Pay" and r['personId'] is None for r in rs))[0]
    assert income['retirementAccountId'] is not None  # unassigned account: the link stays valid
    assert sam not in loan['personIds']


@pytest.mark.feature
def test_delete_loan_owner_with_replacement_keeps_loan_and_account_owner_equal(app_page):
    page = app_page
    _seed_loan(page)
    alex = _pid(page, "Alex")
    _delete_person(page, _pid(page, "Sam"), replacement=alex)
    loan = _server_debt(page, "Sam 401k loan", lambda d: d['personIds'] == [alex])
    account = _server_account(page, "Sam 401k", lambda a: a['personIds'] == [alex])
    assert loan['personIds'] == account['personIds'] == [alex]
    assert loan['debtType'] == 'retirementLoan' and loan['incomeId'] is not None
    wait_for_api(page, '/api/incomes', lambda rs: any(r['name'] == "Sam Pay" and r['personId'] is None and r['retirementAccountId'] is None for r in rs))


@pytest.mark.feature
def test_plain_debt_of_deleted_person_still_moves_to_replacement(app_page):
    page = app_page
    _seed_loan(page, extra_debts=[{"id": 701, "name": "Sam Visa", "debtType": "creditCard", "accountBalance": 50,
                                   "originalBalance": 50, "interestRate": 20, "minimumPayment": 5, "personIds": [SAM]}])
    alex = _pid(page, "Alex")
    _delete_person(page, _pid(page, "Sam"), replacement=alex)
    assert _server_debt(page, "Sam Visa", lambda d: d['personIds'] == [alex])
    assert _server_debt(page, "Sam 401k loan", lambda d: d['personIds'] == [alex])


@pytest.mark.feature
def test_failed_debt_save_during_person_delete_reloads_and_keeps_the_person(app_page_no_sw):
    page = app_page_no_sw
    _seed_loan(page, extra_debts=[{"id": 701, "name": "Sam Visa", "debtType": "creditCard", "accountBalance": 50,
                                   "originalBalance": 50, "interestRate": 20, "minimumPayment": 5, "personIds": [SAM]}])
    sam = _pid(page, "Sam")
    page.route("**/api/debts/*", lambda route: route.fulfill(status=500, body='{}', content_type='application/json')
               if route.request.method == 'PATCH' else route.continue_())
    page.evaluate(f"() => {{ window.app.deletePerson({sam}); }}")
    page.wait_for_selector('#personReplacementModal:not(.hidden)', timeout=5000)
    page.click('#personReplacementConfirmBtn')
    page.wait_for_selector('#deleteConfirmModal:not(.hidden)', timeout=5000)
    page.click('#deleteConfirmBtn')
    page.wait_for_function(f"() => window.app.persons.some(p => p.id === {sam}) "
                           "&& window.app.debts.find(d => d.name === 'Sam Visa').personIds.includes(" + str(sam) + ")",
                           timeout=10000)
    assert any(p['id'] == sam for p in wait_for_api(page, '/api/persons', lambda rs: True))


_API_JS = """
    async ([method, path, body]) => {
        const csrf = (document.cookie.split('; ').find(c => c.startsWith('csrf=')) || '').slice(5);
        const r = await fetch(path, {
            method,
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
            body: body === null ? undefined : JSON.stringify(body),
        });
        if (!r.ok) throw new Error(method + ' ' + path + ' -> ' + r.status);
        const text = await r.text();
        return text ? JSON.parse(text) : null;
    }
"""


def _api(page, method, path, body=None):
    return page.evaluate(_API_JS, [method, path, body])


def _server_snapshot(page):
    return {p: _api(page, 'GET', p) for p in ('/api/persons', '/api/accounts', '/api/incomes', '/api/debts')}


def _seed_loan_without_income(page):
    """The loan of Sam's 401(k) with its income deleted afterwards (income_id NULL on the server)."""
    _seed_loan(page, extra_debts=[{"id": 701, "name": "Sam Visa", "debtType": "creditCard", "accountBalance": 50,
                                   "originalBalance": 50, "interestRate": 20, "minimumPayment": 5, "personIds": [SAM]}])
    income_id = _api(page, 'GET', '/api/incomes')[0]['id']
    _api(page, 'DELETE', f'/api/incomes/{income_id}')
    page.reload()
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card', timeout=5000)
    assert next(d for d in _api(page, 'GET', '/api/debts') if d['name'] == "Sam 401k loan")['incomeId'] is None


@pytest.mark.feature
def test_delete_is_refused_for_a_loan_owner_whose_loan_has_no_income_and_nothing_changes(app_page):
    page = app_page
    _seed_loan_without_income(page)
    sam = _pid(page, "Sam")
    before = _server_snapshot(page)
    page.evaluate(f"() => {{ window.app.deletePerson({sam}); }}")
    page.wait_for_selector('#alertModal:not(.hidden)', timeout=5000)
    text = page.inner_text('#alertModalMessage')
    assert "Sam 401k loan" in text and "Sam" in text and "401(k)" in text
    assert page.query_selector('#personReplacementModal:not(.hidden)') is None
    page.click('#alertModalOkBtn')
    page.wait_for_selector('#alertModal.hidden', state='attached', timeout=5000)
    assert page.evaluate(f"window.app.persons.some(p => p.id === {sam})")
    assert _server_snapshot(page) == before


@pytest.mark.feature
def test_delete_succeeds_after_the_loan_is_relinked_to_an_income(app_page):
    page = app_page
    _seed_loan_without_income(page)
    sam = _pid(page, "Sam")
    alex = _pid(page, "Alex")
    account_id = next(a['id'] for a in _api(page, 'GET', '/api/accounts') if a['name'] == "Sam 401k")
    loan_id = next(d['id'] for d in _api(page, 'GET', '/api/debts') if d['name'] == "Sam 401k loan")
    income = _api(page, 'POST', '/api/incomes', {"name": "New Pay", "amount": 1000, "frequency": "biweekly",
                                                 "firstPayDate": "2026-01-02", "personId": sam})
    _api(page, 'PATCH', f'/api/debts/{loan_id}', {"incomeId": income['id']})
    page.reload()
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card', timeout=5000)
    _delete_person(page, sam, replacement=alex)
    loan = _server_debt(page, "Sam 401k loan", lambda d: d['personIds'] == [alex])
    assert loan['incomeId'] == income['id']
    assert _server_account(page, "Sam 401k", lambda a: a['personIds'] == [alex])['id'] == account_id
    assert _server_debt(page, "Sam Visa", lambda d: d['personIds'] == [alex])


@pytest.mark.feature
def test_failed_loan_save_reloads_to_the_server_state(app_page_no_sw):
    page = app_page_no_sw
    _seed_loan(page)
    sam = _pid(page, "Sam")
    loan_id = next(d['id'] for d in _api(page, 'GET', '/api/debts') if d['name'] == "Sam 401k loan")
    page.route(f"**/api/debts/{loan_id}", lambda route: route.fulfill(status=500, body='{}', content_type='application/json')
               if route.request.method == 'PATCH' else route.continue_())
    page.evaluate(f"() => {{ window.app.deletePerson({sam}); }}")
    page.wait_for_selector('#personReplacementModal:not(.hidden)', timeout=5000)
    page.click('#personReplacementConfirmBtn')
    page.wait_for_selector('#deleteConfirmModal:not(.hidden)', timeout=5000)
    page.click('#deleteConfirmBtn')
    # The loan is the last write: its failure reloads, and the app then matches the server.
    page.wait_for_function(f"""() => {{
        const loan = window.app.debts.find(d => d.name === 'Sam 401k loan');
        return window.app.persons.some(p => p.id === {sam}) && loan && loan.personIds.includes({sam});
    }}""", timeout=10000)
    server = _server_snapshot(page)
    app_state = page.evaluate("""() => ({
        persons: window.app.persons.map(p => p.id).sort(),
        accounts: window.app.accounts.map(a => [a.name, a.personIds]),
        debts: window.app.debts.map(d => [d.name, d.personIds]),
    })""")
    assert app_state['persons'] == sorted(p['id'] for p in server['/api/persons'])
    assert app_state['accounts'] == [[a['name'], a['personIds']] for a in server['/api/accounts']]
    assert app_state['debts'] == [[d['name'], d['personIds']] for d in server['/api/debts']]
