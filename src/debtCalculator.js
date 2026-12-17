/**
 * DebtCalculator
 *
 * Pure-static calculation engine for debt payoff planning.
 *
 * Supported strategies: Avalanche (highest APR first), Snowball (lowest balance
 * first), Priority-Lowest (low priority number first), Priority-Highest
 * (high priority number first).
 *
 * Interest model: daily compounding — balance × ((1 + APR/365)^daysInMonth − 1)
 *
 * Promotional APR (#681): a debt with `promoRate` and `promoEndDate` accrues
 * at the promo rate on every day up to and including the end date, then at
 * `interestRate`; the month containing the end date is split by day. With
 * `deferredInterest`, interest at `interestRate` accrues in the background
 * during the promo (starting from `deferredInterestAccrued`) and is added to
 * the balance in the month the promo ends if any balance remains.
 *
 * Payment allocation order each month:
 *   1. Minimum payments to every active debt
 *   2. Remaining overage applied to debts in strategy order
 *   3. Per-month stimulus (extra one-time payments) applied in strategy order
 *
 * Fixed-amount debts (e.g., rent, subscriptions) are date-range-driven and
 * are not subject to interest compounding or payoff logic.
 *
 * Safety limit: 600 months (50 years). Throws if exceeded.
 */

class DebtCalculator {
    /**
     * Calculate a month-by-month payment plan for a list of debts.
     *
     * @param {object[]} debts            - Array of debt objects (credit card or fixed-amount)
     * @param {number}   monthlyPayment   - Total monthly budget available for debt payments
     * @param {string}   [strategy]       - One of: `'avalanche'`, `'snowball'`,
     *                                      `'priority-lowest'`, `'priority-highest'`
     * @param {number|number[]} [monthlyStimulus=0] - Extra one-time payments per month
     *                                      (scalar applied every month, or per-month array)
     * @param {object}   [options]        - #853, for a committed plan
     * @param {string}   [options.startMonth] - `'YYYY-MM'` of month 1 (default: the current month)
     * @param {number[]} [options.settledMonths] - Per debt index, how many leading months its
     *                                      balance already reflects: it still takes its share of
     *                                      those months' money, but its balance does not change.
     *
     * A debt with `noExtra: true` is paid its minimum only (no overage, no stimulus).
     * @returns {{ paymentPlan: object[], workingDebts: object[] }}
     *   `paymentPlan` — array of monthly entries, each with `month`, `date`,
     *   `payments[]`, and `stimulusApplied` map.
     *   `workingDebts` — mutated copies of the input debts with `totalPrincipal`,
     *   `totalInterest`, and `paidOffMonth` filled in.
     * @throws {Error} If `monthlyPayment` is below the total of all minimum payments,
     *   or if the plan exceeds 600 months.
     */
    static calculatePaymentPlan(debts, monthlyPayment, strategy = 'avalanche', monthlyStimulus = 0, { startMonth = null, settledMonths = [], windows = null } = {}) {
        if (!debts || debts.length === 0) {
            throw new Error('No debts provided');
        }

        if (monthlyPayment <= 0) {
            throw new Error('Monthly payment must be greater than 0');
        }

    // Calculate total minimum payments required for all debts
        const totalMinimumPayment = debts.reduce((sum, debt) => {
            return sum + (debt.minimumPayment || 0);
        }, 0);

        // #853: with `windows` the minimums need not fall in the same months; the caller checks.
        if (!windows && monthlyPayment < totalMinimumPayment) {
            throw new Error(`Monthly payment of ${monthlyPayment.toFixed(2)} is less than total minimum payments required (${totalMinimumPayment.toFixed(2)}). Please increase your payment amount.`);
        }

    // Create deep copies of debts to avoid mutating original
        const workingDebts = debts.map(debt => ({
            ...debt,
            balance: debt.debtType === 'fixedAmount' ? debt.fixedAmount : debt.accountBalance,
            paidOffMonth: null,
            totalPrincipal: 0,
            totalInterest: 0,
            // For fixed-amount debts, calculate remaining months
            remainingMonths: debt.debtType === 'fixedAmount' ? 
                this.calculateMonthsBetweenDates(new Date(debt.fixedStartDate), new Date(debt.fixedEndDate)) : 
                null,
            // #681: deferred interest waiting to be charged back at the promo's end.
            deferredAccrued: debt.deferredInterest === true && this.hasPromo(debt)
                ? Math.max(0, Number(debt.deferredInterestAccrued) || 0)
                : 0,
            deferredCharged: 0
        }));

        const paymentPlan = [];
        let month = 1;
        const maxMonths = 600; // Safety limit (50 years)
        const today = new Date();
        const [startYear, startMonth0] = startMonth
            ? [Number(startMonth.slice(0, 4)), Number(startMonth.slice(5, 7)) - 1]
            : [today.getFullYear(), today.getMonth()];

    // Main payoff loop: each iteration is one month
    // #853: past the last unpaid debt, go on to the last settled month and to every debt still to join.
    const lastSettled = Math.max(0, ...settledMonths);
    const isWaiting = (debt, i) => debt.paidOffMonth === -1 && month <= windows[i].from && debt.balance > 0.01;
    while ((this.hasUnpaidDebts(workingDebts) || month <= lastSettled || workingDebts.some(isWaiting)) && month <= maxMonths) {
            // Outside its window a debt is out of the plan: no payment, interest or rank.
            (windows || []).forEach(({ from, to }, i) => {
                const debt = workingDebts[i];
                if (month < from) debt.paidOffMonth = -1;
                else if (debt.paidOffMonth === -1) debt.paidOffMonth = null;
                if (month > to && debt.paidOffMonth === null) Object.assign(debt, { balance: 0, paidOffMonth: to });
            });
            // Calculate the date for this month and days in month
            const monthDate = new Date(startYear, startMonth0 + month - 1);
            const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
            const monthPlan = {
                month,
                date: monthDate,
                payments: [],
                stimulusApplied: {} // Track how much stimulus is applied to each debt this month
            };

            // #853: debts whose balance already includes this month, as they are before it.
            const settled = [];
            workingDebts.forEach((debt, debtIndex) => {
                if (month <= (settledMonths[debtIndex] || 0)) settled.push([debtIndex, { ...debt }]);
            });

            // Determine payment order based on selected strategy (Avalanche, Snowball, etc.).
            // Avalanche ranks by the rate in effect this month (#681).
            // A settled debt ranks even at $0: it was still being paid that month.
            const isSettled = debtIndex => month <= (settledMonths[debtIndex] || 0);
            const paymentOrder = this.getPaymentOrder(
                settled.length === 0 ? workingDebts
                    : workingDebts.map((debt, i) => (isSettled(i) ? { ...debt, balance: Math.max(debt.balance, 0.02) } : debt)),
                strategy, monthDate, daysInMonth);
            // What it owed that month is not known, so it takes its whole share: none of
            // it may spill to another debt, which would then look paid off too early.
            for (const [debtIndex, before] of settled) {
                if (before.debtType !== 'fixedAmount') workingDebts[debtIndex].balance = Number.MAX_SAFE_INTEGER;
            }

            // #681: deferred interest accrues at the regular rate on the
            // balance carried into each promo day.
            for (const debt of workingDebts) {
                if (debt.paidOffMonth || debt.debtType === 'fixedAmount' || debt.deferredInterest !== true) continue;
                const promoDays = this.promoDaysInMonth(debt, monthDate, daysInMonth);
                if (promoDays > 0) {
                    debt.deferredAccrued += debt.balance * (Math.pow(1 + (debt.interestRate || 0) / 100 / 365, promoDays) - 1);
                }
            }

            let remainingPayment = monthlyPayment;
            // #672: interest the minimum pass already accrued this month, per
            // debt, and how much of it the minimum left unpaid. The overage pass
            // must collect only that remainder, never a second month of interest.
            const interestOwed = {};

            // First pass: Apply minimum payments to each debt, with daily compounding interest
            for (const debtIndex of workingDebts.map((_, i) => i)) {
                const debt = workingDebts[debtIndex];
                if (debt.paidOffMonth) continue;

                // Check if this is a fixed-amount debt
                if (debt.debtType === 'fixedAmount') {
                    // For fixed-amount debts, apply the fixed monthly amount if within the date range
                    const currentMonth = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
                    const nextMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1);
                    const startDate = new Date(debt.fixedStartDate);
                    const endDate = new Date(debt.fixedEndDate);
                    endDate.setDate(endDate.getDate() + 1); // Include the entire end date
                    
                    // Check if this month overlaps with the fixed-amount date range
                    if (currentMonth < endDate && nextMonth > startDate) {
                        const payment = debt.fixedAmount;
                        debt.totalPrincipal += payment;
                        remainingPayment -= payment; // Deduct from budget so it isn't treated as overage
                        
                        monthPlan.payments.push({
                            debtIndex,
                            debtName: debt.name,
                            payment: parseFloat(payment.toFixed(2)),
                            principal: parseFloat(payment.toFixed(2)),
                            interest: 0,
                            balance: parseFloat(debt.fixedAmount.toFixed(2)),
                            paidOff: false,
                        });
                    } else if (!debt.paidOffMonth && currentMonth >= endDate) {
                        // Mark as paid off only after the date range has ended
                        debt.paidOffMonth = month;
                    }
                } else {
                    // Credit card debt: apply minimum payment with daily compounding interest
                    const monthlyInterest = this.monthlyInterest(debt, debt.balance, monthDate, daysInMonth);
                    const minimumRequired = debt.minimumPayment || 0;

                    if (minimumRequired > 0) {
                        // Apply minimum payment
                        const minimumPayment = Math.min(minimumRequired, debt.balance + monthlyInterest);
                        const interestPaid = Math.min(monthlyInterest, minimumPayment);
                        const principalPaid = minimumPayment - interestPaid;
                        interestOwed[debtIndex] = monthlyInterest - interestPaid;

                        debt.balance -= principalPaid;
                        debt.totalPrincipal += principalPaid;
                        debt.totalInterest += interestPaid;

                        if (debt.balance <= 0.01) {
                            debt.balance = 0;
                            debt.paidOffMonth = month;
                        }

                        monthPlan.payments.push({
                            debtIndex,
                            debtName: debt.name,
                            payment: parseFloat(minimumPayment.toFixed(2)),
                            principal: parseFloat(principalPaid.toFixed(2)),
                            interest: parseFloat(interestPaid.toFixed(2)),
                            balance: parseFloat(Math.max(0, debt.balance).toFixed(2)),
                            paidOff: debt.paidOffMonth === month,
                            isMinimum: true
                        });

                        remainingPayment -= minimumPayment;
                    }
                }
            }

            // Second pass: Apply any remaining payment (overage) to debts in strategy order
            if (remainingPayment > 0.01) {
                for (const debtIndex of paymentOrder) {
                    const debt = workingDebts[debtIndex];
                    if (debt.paidOffMonth || remainingPayment < 0.01) continue;
                    if (debt.debtType === 'fixedAmount' || debt.noExtra) continue; // Fixed debts never receive overage

                    // Interest still due this month: what the minimum pass left
                    // unpaid (#672), or the month's daily-compounded interest when
                    // this debt had no minimum payment.
                    const monthlyInterest = Object.prototype.hasOwnProperty.call(interestOwed, debtIndex)
                        ? interestOwed[debtIndex]
                        : this.monthlyInterest(debt, debt.balance, monthDate, daysInMonth);
                    const payment = Math.min(remainingPayment, debt.balance + monthlyInterest);

                    if (payment < 0.01) continue;

                    const interestPaid = Math.min(monthlyInterest, payment);
                    const principalPaid = payment - interestPaid;

                    debt.balance -= principalPaid;
                    debt.totalPrincipal += principalPaid;
                    debt.totalInterest += interestPaid;

                    if (debt.balance <= 0.01) {
                        debt.balance = 0;
                        debt.paidOffMonth = month;
                    }

                    // Check if this debt already has a minimum payment entry
                    const existingPaymentIndex = monthPlan.payments.findIndex(p => p.debtIndex === debtIndex);
                    
                    if (existingPaymentIndex >= 0) {
                        // Add to existing minimum payment
                        monthPlan.payments[existingPaymentIndex].payment += parseFloat(payment.toFixed(2));
                        monthPlan.payments[existingPaymentIndex].principal += parseFloat(principalPaid.toFixed(2));
                        monthPlan.payments[existingPaymentIndex].interest += parseFloat(interestPaid.toFixed(2));
                        monthPlan.payments[existingPaymentIndex].balance = parseFloat(Math.max(0, debt.balance).toFixed(2));
                        monthPlan.payments[existingPaymentIndex].paidOff = debt.paidOffMonth === month;
                    } else {
                        // Create new payment entry for extra payment
                        monthPlan.payments.push({
                            debtIndex,
                            debtName: debt.name,
                            payment: parseFloat(payment.toFixed(2)),
                            principal: parseFloat(principalPaid.toFixed(2)),
                            interest: parseFloat(interestPaid.toFixed(2)),
                            balance: parseFloat(Math.max(0, debt.balance).toFixed(2)),
                            paidOff: debt.paidOffMonth === month,
                            isExtra: true
                        });
                    }

                    remainingPayment -= payment;
                }
            }

            // Third pass: Apply stimulus (if any) to debts by strategy order
            // monthlyStimulus may be a number (same each month) or an array of per-month values
            let remainingStimulus = 0;
            if (Array.isArray(monthlyStimulus)) {
                remainingStimulus = monthlyStimulus[month - 1] || 0;
            } else {
                remainingStimulus = monthlyStimulus || 0;
            }
            if (remainingStimulus > 0.01) {
                for (const debtIndex of paymentOrder) {
                    const debt = workingDebts[debtIndex];
                    if (debt.paidOffMonth || remainingStimulus < 0.01) continue;
                    if (debt.debtType === 'fixedAmount' || debt.noExtra) continue; // Fixed debts never receive stimulus

                    // Only apply to principal (no interest on stimulus)
                    const stimulusPayment = Math.min(remainingStimulus, debt.balance);
                    if (stimulusPayment < 0.01) continue;

                    debt.balance -= stimulusPayment;
                    debt.totalPrincipal += stimulusPayment;

                    if (debt.balance <= 0.01) {
                        debt.balance = 0;
                        debt.paidOffMonth = month;
                    }

                    // Add to existing payment entry if present, else create new
                    const existingPaymentIndex = monthPlan.payments.findIndex(p => p.debtIndex === debtIndex);
                    if (existingPaymentIndex >= 0) {
                        monthPlan.payments[existingPaymentIndex].payment += parseFloat(stimulusPayment.toFixed(2));
                        monthPlan.payments[existingPaymentIndex].principal += parseFloat(stimulusPayment.toFixed(2));
                        monthPlan.payments[existingPaymentIndex].balance = parseFloat(Math.max(0, debt.balance).toFixed(2));
                        // #673: a lump sum that clears the debt marks this month's entry.
                        monthPlan.payments[existingPaymentIndex].paidOff = debt.paidOffMonth === month;
                        monthPlan.payments[existingPaymentIndex].isStimulus = true;
                    } else {
                        monthPlan.payments.push({
                            debtIndex,
                            debtName: debt.name,
                            payment: parseFloat(stimulusPayment.toFixed(2)),
                            principal: parseFloat(stimulusPayment.toFixed(2)),
                            interest: 0,
                            balance: parseFloat(Math.max(0, debt.balance).toFixed(2)),
                            paidOff: debt.paidOffMonth === month,
                            isStimulus: true
                        });
                    }
                    // Track stimulus applied for this debt
                    monthPlan.stimulusApplied[debt.name] = (monthPlan.stimulusApplied[debt.name] || 0) + parseFloat(stimulusPayment.toFixed(2));
                    remainingStimulus -= stimulusPayment;
                }
            }

            // #853: the money is spent, but a settled debt's balance stays as recorded.
            for (const [debtIndex, before] of settled) {
                Object.assign(workingDebts[debtIndex], before);
                const entry = monthPlan.payments.find(p => p.debtIndex === debtIndex);
                if (entry && before.debtType !== 'fixedAmount') {
                    entry.balance = parseFloat(before.balance.toFixed(2));
                    entry.paidOff = false;
                    entry.payment = parseFloat(entry.payment.toFixed(2));
                    entry.principal = entry.payment;
                    entry.interest = 0;
                }
            }

            // #681: a deferred-interest promo ending this month with a balance
            // left charges back everything accrued; paid off in time, nothing.
            for (const [debtIndex, debt] of workingDebts.entries()) {
                if (debt.deferredInterest !== true || !this.promoEndsInMonth(debt, monthDate)) continue;
                if (isSettled(debtIndex)) continue;
                const charge = debt.deferredAccrued;
                debt.deferredAccrued = 0;
                if (debt.paidOffMonth || debt.balance <= 0.01 || charge < 0.01) continue;
                debt.balance += charge;
                debt.totalInterest += charge;
                debt.deferredCharged += charge;
                const charged = parseFloat(charge.toFixed(2));
                const entry = monthPlan.payments.find(p => p.debtIndex === debtIndex);
                if (entry) {
                    entry.balance = parseFloat(debt.balance.toFixed(2));
                    entry.deferredInterestCharged = charged;
                } else {
                    monthPlan.payments.push({
                        debtIndex,
                        debtName: debt.name,
                        payment: 0,
                        principal: 0,
                        interest: 0,
                        balance: parseFloat(debt.balance.toFixed(2)),
                        paidOff: false,
                        deferredInterestCharged: charged
                    });
                }
            }

            paymentPlan.push(monthPlan);
            month++;
        }

        // #671: only a plan with debts still unpaid after the last allowed month
        // is too long; one that finishes in exactly month 600 is fine.
        if (this.hasUnpaidDebts(workingDebts)) {
            throw new Error('Payment plan exceeds 50 years. Monthly payment may be too low.');
        }

        return { paymentPlan, workingDebts };
    }

    /**
     * Return `true` if any credit-card debt still has a balance > 0.01.
     * Fixed-amount debts are excluded — they are date-range-driven, not balance-driven.
     * @param {object[]} debts - Working debt copies from `calculatePaymentPlan`
     * @returns {boolean}
     */
    static hasUnpaidDebts(debts) {
        return debts.some(debt => {
            if (debt.paidOffMonth) return false;
            if (debt.debtType === 'fixedAmount') return false; // Fixed debts are date-range-driven, not balance-driven
            return debt.balance > 0.01;
        });
    }

    /**
     * @deprecated Used only for reporting. The main payoff loop uses daily compounding directly.
     */
    /**
     * Calculate total interest accrued in a month (not used in main payoff, for reporting only)
     */
    static calculateMonthlyInterest(debts) {
        return debts.reduce((total, debt) => {
            if (debt.paidOffMonth) return total;
            return total + (debt.balance * debt.interestRate) / 100 / 12;
        }, 0);
    }

    /**
     * Return the array of debt indices in the order payments should be applied
     * for the given strategy (skipping already-paid-off debts).
     *
     * | Strategy           | Order                                |
     * |--------------------|--------------------------------------|
     * | `avalanche`        | Highest APR first                    |
     * | `snowball`         | Lowest balance first                 |
     * | `priority-lowest`  | Lowest priority number first (1 = low)|
     * | `priority-highest` | Highest priority number first         |
     *
     * @param {object[]} debts    - Working debt array
     * @param {string}   strategy - Strategy key
     * @returns {number[]} Ordered array of indices into `debts`
     */
    static getPaymentOrder(debts, strategy, monthDate = null, daysInMonth = 0) {
        const activeDebts = debts
            .map((debt, index) => ({ ...debt, index }))
            .filter(debt => debt.paidOffMonth === null && debt.balance > 0.01);

        switch (strategy) {
            case 'snowball':
                // Lowest balance first
                return activeDebts
                    .sort((a, b) => a.balance - b.balance)
                    .map(d => d.index);

            case 'avalanche': {
                // Highest interest rate first: the rate in effect this month
                // when one is given (#681), else the regular rate.
                // A caller-supplied rankingRate (the 401(k) loan's effective
                // cost) replaces the rate for ordering only; interest accrues
                // at the stated rate.
                const rate = d => (Number.isFinite(d.rankingRate)
                    ? d.rankingRate
                    : (monthDate ? this.rateForMonth(d, monthDate, daysInMonth) : (d.interestRate || 0)));
                return activeDebts
                    .sort((a, b) => rate(b) - rate(a))
                    .map(d => d.index);
            }

            case 'priority-lowest':
                // Lowest priority number first (1 = lowest)
                return activeDebts
                    .sort((a, b) => {
                        const priorityA = a.priority || 0;
                        const priorityB = b.priority || 0;
                        return priorityA - priorityB;
                    })
                    .map(d => d.index);

            case 'priority-highest':
                // Highest priority number first (10 = highest)
                return activeDebts
                    .sort((a, b) => {
                        const priorityA = a.priority || 0;
                        const priorityB = b.priority || 0;
                        return priorityB - priorityA;
                    })
                    .map(d => d.index);

            default:
                return activeDebts.map(d => d.index);
        }
    }

    /**
     * #681: true when the debt has a usable promo: a rate from 0 to 100 and a
     * YYYY-MM-DD end date.
     * @param {object} debt
     * @returns {boolean}
     */
    static hasPromo(debt) {
        if (debt?.debtType === 'retirementLoan') return false; // never has a promo
        const rate = debt?.promoRate;
        return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && rate <= 100
            && typeof debt.promoEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(debt.promoEndDate);
    }

    /**
     * #681: how many days of the month containing `monthDate` are on or
     * before the promo end date (0 without a promo, or once it has ended).
     * @param {object} debt
     * @param {Date} monthDate - any date in the month (its year and month are used)
     * @param {number} daysInMonth
     * @returns {number}
     */
    static promoDaysInMonth(debt, monthDate, daysInMonth) {
        if (!this.hasPromo(debt)) return 0;
        const [y, m, d] = debt.promoEndDate.split('-').map(Number);
        const endKey = y * 12 + (m - 1);
        const monthKey = monthDate.getFullYear() * 12 + monthDate.getMonth();
        if (endKey < monthKey) return 0;
        if (endKey > monthKey) return daysInMonth;
        return Math.min(d, daysInMonth);
    }

    /**
     * #681: true when the promo end date falls in the month containing `monthDate`.
     * @param {object} debt
     * @param {Date} monthDate
     * @returns {boolean}
     */
    static promoEndsInMonth(debt, monthDate) {
        if (!this.hasPromo(debt)) return false;
        const [y, m] = debt.promoEndDate.split('-').map(Number);
        return y === monthDate.getFullYear() && m - 1 === monthDate.getMonth();
    }

    /**
     * #681: one month of daily-compounded interest on `balance`, at the promo
     * rate for the promo days and the regular rate for the rest.
     * @param {object} debt
     * @param {number} balance
     * @param {Date} monthDate
     * @param {number} daysInMonth
     * @returns {number}
     */
    static monthlyInterest(debt, balance, monthDate, daysInMonth) {
        const promoDays = this.promoDaysInMonth(debt, monthDate, daysInMonth);
        const promoFactor = promoDays > 0 ? Math.pow(1 + debt.promoRate / 100 / 365, promoDays) : 1;
        const regularFactor = Math.pow(1 + (debt.interestRate || 0) / 100 / 365, daysInMonth - promoDays);
        return balance * (promoFactor * regularFactor - 1);
    }

    /**
     * #681: the APR in effect at the end of the month: the promo rate only
     * when the promo covers the whole month.
     * @param {object} debt
     * @param {Date} monthDate
     * @param {number} daysInMonth
     * @returns {number}
     */
    static rateForMonth(debt, monthDate, daysInMonth) {
        return this.promoDaysInMonth(debt, monthDate, daysInMonth) >= daysInMonth
            ? debt.promoRate
            : (debt.interestRate || 0);
    }

    /**
     * Compute high-level summary statistics from a completed payment plan.
     * @param {object[]} workingDebts - Mutated debt copies from `calculatePaymentPlan`
     * @param {object[]} paymentPlan  - The plan array
     * @returns {{ totalDebt, totalInterest, totalPaid, monthsToPayOff, payOffDate }}
     */
    static generateSummary(workingDebts, paymentPlan) {
        const totalDebt = workingDebts.reduce((sum, d) => sum + d.accountBalance, 0);
        const totalInterest = workingDebts.reduce((sum, d) => sum + d.totalInterest, 0);
        const totalMonths = paymentPlan.length;
        const maxPayOffDate = Math.max(...workingDebts.map(d => d.paidOffMonth || 0));

        return {
            totalDebt: parseFloat(totalDebt.toFixed(2)),
            totalInterest: parseFloat(totalInterest.toFixed(2)),
            totalPaid: parseFloat((totalDebt + totalInterest).toFixed(2)),
            monthsToPayOff: totalMonths,
            payOffDate: this.getPayOffDate(totalMonths)
        };
    }

    /**
     * Return the calendar date that is `months` months from today.
     * @param {number} months
     * @returns {Date}
     */
    static getPayOffDate(months) {
        const today = new Date();
        const payOffDate = new Date(today.getFullYear(), today.getMonth() + months, today.getDate());
        return payOffDate;
    }

    /**
     * Return the plan start month.
     * If today is after the 15th, the plan starts next month; otherwise it
     * starts the current month. This avoids a partial-month as month 1.
     * @returns {Date} First day of the starting month
     */
    static getStartingMonth() {
        const today = new Date();
        const day = today.getDate();
        
        if (day > 15) {
            // After 15th, start from next month
            return new Date(today.getFullYear(), today.getMonth() + 1, 1);
        } else {
            // Before or on 15th, start from current month
            return new Date(today.getFullYear(), today.getMonth(), 1);
        }
    }

    /**
     * Return a human-readable month label for a zero-based month offset from
     * the plan start (e.g., offset 0 → "January 2025").
     * @param {number} monthOffset - Months after the starting month
     * @returns {string} e.g., `"March 2026"`
     */
    static getMonthName(monthOffset) {
        const startDate = this.getStartingMonth();
        const targetDate = new Date(startDate.getFullYear(), startDate.getMonth() + monthOffset, 1);
        return targetDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }

    /**
     * Format a Date to a readable locale string (e.g., `"January 1, 2025"`).
     * @param {Date} date
     * @returns {string}
     */
    static formatDate(date) {
        return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    }

    /**
     * Count the whole calendar months between two dates by stepping forward
     * one month at a time. Used to determine the duration of fixed-amount debts.
     * @param {Date} startDate
     * @param {Date} endDate
     * @returns {number} Number of whole months
     */
    static calculateMonthsBetweenDates(startDate, endDate) {
        const start = new Date(startDate);
        const end = new Date(endDate);
        let months = 0;
        const tempDate = new Date(start);
        
        while (tempDate < end) {
            months++;
            tempDate.setMonth(tempDate.getMonth() + 1);
        }
        
        return months;
    }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DebtCalculator;
}
