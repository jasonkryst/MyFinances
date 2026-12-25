#!/usr/bin/env python3
"""
Plan by age (issue #971).

A person can have a birth month (month and year only). Retirement then takes
and shows ages: the household's target "at age N" for a chosen person, and an
income stream's start "at age N" for the stream's own person. Dates stay the
stored values.
"""

from tests.conftest import assert_no_errors, pin_clock, seed_state, wait_for_api

TODAY = "2026-12-15"
TARGET = "2046-12-15"
ACCOUNT = {"id": 9711, "name": "PA 401k", "type": "Retirement", "retirementSubtype": "401k",
           "startingBalance": 100000, "interestRate": 0, "rateOfReturn": 6, "employerMatchPercent": 0,
           "minimumPayment": 0, "catchUpEligible": False, "hsaCoverageType": "selfOnly", "archived": False}
SNAPSHOT = {"id": 97110, "accountId": 9711, "date": "2026-12-01", "balance": 100000, "contribution": 500}
ALEX = {"id": 9712, "name": "PA Alex", "birthMonth": "1980-03"}
BLAKE = {"id": 9713, "name": "PA Blake", "birthMonth": "1975-08"}
NO_MONTH = {"id": 9714, "name": "PA Casey"}


def _seed(page, persons=(ALEX,), streams=(), settings=()):
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [ACCOUNT], "retirementSnapshots": [SNAPSHOT], "persons": list(persons),
                      "retirementTargetDate": TARGET, "retirementIncomes": list(streams),
                      "settings": [{"key": "inflationRatePct", "value": 0}, *settings]})


def _people(page):
    page.click('button[data-page="people"]')
    page.wait_for_selector('#peopleSection.active', timeout=5000)


def _retirement(page):
    page.evaluate("async () => { window.app.switchPage('retirement'); await window.app.renderRetirementPage(); }")
    page.wait_for_selector("#retirementTargetDateInput", timeout=10000)


def _persons(page):
    return page.evaluate("async () => (await (await fetch('/api/persons')).json())")


def _pid(page, person):
    """The id the server gave a seeded person (an import assigns new ids)."""
    return page.evaluate("(n) => window.app.persons.find(p => p.name === n)?.id ?? null", person["name"])


def _sid(page, name):
    return page.evaluate("(n) => window.app.retirementIncomes.find(s => s.name === n)?.id ?? null", name)


# ── People ───────────────────────────────────────────────────────────────────

def test_add_person_with_birth_month_shows_their_age(app_page):
    page = app_page
    pin_clock(page, TODAY)
    _people(page)
    page.fill('#personName', 'PA Dana')
    page.fill('#personBirthMonth', '1980-03')
    page.click('#personFormSubmit')
    card = page.locator('#peopleList .income-card', has_text='PA Dana')
    card.wait_for(timeout=5000)
    assert card.locator('.person-age').inner_text().strip() == 'Age 46'
    wait_for_api(page, '/api/persons', lambda rows: any(r['name'] == 'PA Dana' and r['birthMonth'] == '1980-03' for r in rows))
    page.reload()
    _people(page)
    assert page.locator('#peopleList .income-card', has_text='PA Dana').locator('.person-age').inner_text().strip() == 'Age 46'
    assert_no_errors(page)


def test_birth_month_is_optional(app_page):
    page = app_page
    _people(page)
    page.fill('#personName', 'PA Evan')
    page.click('#personFormSubmit')
    card = page.locator('#peopleList .income-card', has_text='PA Evan')
    card.wait_for(timeout=5000)
    assert card.locator('.person-age').count() == 0
    wait_for_api(page, '/api/persons', lambda rows: any(r['name'] == 'PA Evan' and r['birthMonth'] is None for r in rows))


def test_future_or_too_early_birth_month_is_refused(app_page):
    """Negative: the field says why, and no person is created."""
    page = app_page
    pin_clock(page, TODAY)
    _people(page)
    for bad in ('2027-01', '1899-12'):
        page.fill('#personName', 'PA Bad')
        page.fill('#personBirthMonth', bad)
        page.click('#personFormSubmit')  # submit-no-wait: the submit is refused before any request
        error = page.locator('#personBirthMonthError')
        error.wait_for(state='visible', timeout=5000)
        assert page.get_attribute('#personBirthMonth', 'aria-invalid') == 'true'
        assert 'personBirthMonthError' in (page.get_attribute('#personBirthMonth', 'aria-describedby') or '')
    assert [p for p in _persons(page) if p['name'] == 'PA Bad'] == []
    page.fill('#personBirthMonth', '1990-01')
    assert page.get_attribute('#personBirthMonth', 'aria-invalid') is None


def test_edit_person_sets_and_clears_birth_month(app_page):
    page = app_page
    pin_clock(page, TODAY)
    seed_state(page, {"persons": [NO_MONTH]})
    _people(page)
    pid = _pid(page, NO_MONTH)
    page.click(f'[data-person-action="edit"][data-person-id="{pid}"]')
    page.fill(f'#pe-birth-{pid}', '1975-08')
    page.click(f'[data-person-action="save"][data-person-id="{pid}"]')
    card = page.locator('#peopleList .income-card', has_text='PA Casey')
    assert card.locator('.person-age').inner_text().strip() == 'Age 51'
    wait_for_api(page, '/api/persons', lambda rows: rows[0]['birthMonth'] == '1975-08')

    page.click(f'[data-person-action="edit"][data-person-id="{pid}"]')
    assert page.input_value(f'#pe-birth-{pid}') == '1975-08'
    page.fill(f'#pe-birth-{pid}', '')
    page.click(f'[data-person-action="save"][data-person-id="{pid}"]')
    assert page.locator('#peopleList .income-card', has_text='PA Casey').locator('.person-age').count() == 0
    wait_for_api(page, '/api/persons', lambda rows: rows[0]['birthMonth'] is None)


def test_edit_refuses_a_future_birth_month(app_page):
    """Negative: the edit row stays open with the error, and nothing is saved."""
    page = app_page
    pin_clock(page, TODAY)
    seed_state(page, {"persons": [ALEX]})
    _people(page)
    pid = _pid(page, ALEX)
    page.click(f'[data-person-action="edit"][data-person-id="{pid}"]')
    page.fill(f'#pe-birth-{pid}', '2030-01')
    page.click(f'[data-person-action="save"][data-person-id="{pid}"]')
    page.locator(f'#pe-birth-{pid}-error').wait_for(state='visible', timeout=5000)
    assert page.get_attribute(f'#pe-birth-{pid}', 'aria-invalid') == 'true'
    assert _persons(page)[0]['birthMonth'] == '1980-03'


# ── Retirement target ────────────────────────────────────────────────────────

def test_target_shows_the_age_and_takes_one(app_page):
    page = app_page
    _seed(page)
    _retirement(page)
    assert page.locator('#retirementTargetAgeNote').inner_text().strip() == 'PA Alex is 66 then'
    assert page.locator('#retirementTargetAgePerson').count() == 0, 'one person with a birth month: no picker'
    assert page.input_value('#retirementTargetAge') == '66'
    page.fill('#retirementTargetAge', '60')
    page.dispatch_event('#retirementTargetAge', 'change')
    page.wait_for_function("() => window.app.retirementTargetDate === '2040-03-01'", timeout=5000)
    assert page.input_value('#retirementTargetDateInput') == '2040-03-01'
    assert page.locator('#retirementTargetAgeNote').inner_text().strip() == 'PA Alex is 60 then'
    wait_for_api(page, '/api/plan-settings', lambda s: s.get('retirementTargetDate') == '2040-03-01')
    assert_no_errors(page)


def test_target_age_is_absent_without_a_birth_month(app_page):
    """Negative: no one has a birth month, so Retirement takes only a date."""
    page = app_page
    _seed(page, persons=(NO_MONTH,))
    _retirement(page)
    assert page.locator('#retirementTargetAge').count() == 0
    assert page.locator('#retirementTargetAgeNote').count() == 0


def test_target_age_out_of_range_is_refused(app_page):
    """Negative: an age past 120 (or a fraction) keeps the date and says why."""
    page = app_page
    _seed(page)
    _retirement(page)
    for bad in ('121', '60.5', '-1'):
        page.fill('#retirementTargetAge', bad)
        page.dispatch_event('#retirementTargetAge', 'change')
        page.locator('#retirementTargetAgeError').wait_for(state='visible', timeout=5000)
        assert page.get_attribute('#retirementTargetAge', 'aria-invalid') == 'true'
    assert page.evaluate("() => window.app.retirementTargetDate") == TARGET


def test_two_people_pick_whose_age_and_it_is_remembered(app_page):
    page = app_page
    _seed(page, persons=(ALEX, BLAKE, NO_MONTH))
    _retirement(page)
    picker = page.locator('#retirementTargetAgePerson')
    assert picker.locator('option').all_inner_texts() == ['PA Alex', 'PA Blake'], 'only people with a birth month'
    blake = _pid(page, BLAKE)
    picker.select_option(str(blake))
    page.wait_for_function(
        "() => document.getElementById('retirementTargetAgeNote')?.textContent.trim() === 'PA Blake is 71 then'", timeout=5000)
    wait_for_api(page, '/api/settings', lambda rows: any(
        r['key'] == 'retirementAgePersonId' and r['value'] == blake for r in rows))
    page.fill('#retirementTargetAge', '65')
    page.dispatch_event('#retirementTargetAge', 'change')
    page.wait_for_function("() => window.app.retirementTargetDate === '2040-08-01'", timeout=5000)
    page.reload()
    _retirement(page)
    assert page.locator('#retirementTargetAgePerson').input_value() == str(blake)
    assert page.locator('#retirementTargetAgeNote').inner_text().strip() == 'PA Blake is 65 then'


# ── Income streams ───────────────────────────────────────────────────────────

def _ss(**extra):
    s = {"id": 9715, "name": "PA Social Security", "kind": "socialSecurity", "personId": ALEX["id"], "basis": "today",
         "colaPct": 0, "survivorPct": None, "archived": False, "chosenOption": 1,
         "options": [{"startDate": "2042-03-01", "monthlyAmount": 1500}, {"startDate": "2047-03-01", "monthlyAmount": 2100}]}
    s.update(extra)
    return s


def test_stream_start_is_shown_with_its_persons_age(app_page):
    page = app_page
    _seed(page, streams=[_ss()])
    _retirement(page)
    sid = _sid(page, _ss()["name"])
    row = page.locator(f'#retireIncome-{sid}')
    assert '(age 67)' in row.locator('[data-retire-income-start]').inner_text()
    cells = page.locator(f'#retireIncomeCompare-{sid} tbody tr td:first-child').all_inner_texts()
    assert [c.split('(')[1].split(')')[0] for c in cells] == ['age 62', 'age 67']


def test_stream_option_at_age_fills_its_date(app_page):
    page = app_page
    _seed(page)
    _retirement(page)
    page.click('#retireIncomeAdd')
    modal = page.locator('#retireIncomeFormModal')
    modal.wait_for(timeout=5000)
    page.fill('#retireIncomeName', 'PA Pension')
    page.select_option('#retireIncomeKind', 'pension')
    page.select_option('#retireIncomePerson', str(_pid(page, ALEX)))
    age = modal.locator('[data-option-age]').first
    age.wait_for(state='visible', timeout=5000)
    age.fill('65')
    age.dispatch_event('input')
    assert modal.locator('[data-option-date]').first.input_value() == '2045-03-01'
    modal.locator('[data-option-date]').first.fill('2046-03-01')
    modal.locator('[data-option-date]').first.dispatch_event('input')
    assert age.input_value() == '66'
    modal.locator('[data-option-amount]').first.fill('900')
    modal.locator('[data-modal-save]').click()
    modal.wait_for(state='detached', timeout=5000)
    wait_for_api(page, '/api/retirement-incomes', lambda rows: any(
        r['name'] == 'PA Pension' and r['options'][0]['startDate'] == '2046-03-01' for r in rows))
    assert_no_errors(page)


def test_stream_age_needs_its_own_persons_birth_month(app_page):
    """Negative: no age field for a stream with no owner, or one whose owner has no birth month."""
    page = app_page
    _seed(page, persons=(ALEX, NO_MONTH))
    _retirement(page)
    page.click('#retireIncomeAdd')
    modal = page.locator('#retireIncomeFormModal')
    modal.wait_for(timeout=5000)
    page.select_option('#retireIncomePerson', '')
    assert not modal.locator('[data-option-age]').first.is_visible()
    page.select_option('#retireIncomePerson', str(_pid(page, NO_MONTH)))
    assert not modal.locator('[data-option-age]').first.is_visible()
    page.select_option('#retireIncomePerson', str(_pid(page, ALEX)))
    assert modal.locator('[data-option-age]').first.is_visible()
