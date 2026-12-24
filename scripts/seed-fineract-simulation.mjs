/**
 * Seed the AUreka SIMULATED dataset (100 customers / 1,742 transactions) into a
 * local Apache Fineract 1.16.1 instance for the detailed simulation backend.
 *
 * Run (local docker instance from docker/fineract/):
 *   FINERACT_USERNAME=mifos FINERACT_PASSWORD=<local> FINERACT_INSECURE_TLS=1 \
 *     node --no-warnings scripts/seed-fineract-simulation.mjs
 *
 * Optional: SEED_ONLY=C001,C002 limits seeding to those customer ids.
 * Idempotent: existing products (by name), clients (by externalId), accounts
 * (by product/deposit type) and accounts that already carry transactions are
 * reused, never duplicated. Money amounts come from the dataset generator;
 * loans use a flat-interest product so EMI/outstanding track the dataset
 * (adapter reads always report the live Fineract figures, which may differ
 * by paise from the mock dataset — the through-check script reports both).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateSyntheticDataset, SqliteMockBank } from '../packages/bank/src/index.ts';

if (process.env.FINERACT_INSECURE_TLS === '1') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const BASE = (process.env.FINERACT_BASE_URL ?? 'https://localhost:8443/fineract-provider/api/v1').replace(/\/+$/, '');
const TENANT = process.env.FINERACT_TENANT_ID ?? 'default';
const USER = process.env.FINERACT_USERNAME ?? '';
const PASS = process.env.FINERACT_PASSWORD ?? '';
if (!USER || !PASS) throw new Error('FINERACT_USERNAME and FINERACT_PASSWORD are required (presence only; values never printed).');
const AUTH = `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}`;

const stats = { products: 0, clients: 0, clientsReused: 0, accounts: 0, txnsPosted: 0, txnsFailed: 0, fds: 0, loans: 0, repaymentsFailed: 0 };

async function call(method, p, body) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: { Authorization: AUTH, 'Fineract-Platform-TenantId': TENANT, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) {
    const first = Array.isArray(json?.errors) ? json.errors[0] : undefined;
    throw new Error(`${method} ${p} -> HTTP ${res.status}${first ? ` (${first.parameterName}: ${String(first.developerMessage).slice(0, 120)})` : ''}`);
  }
  return json;
}

const DOW = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())} ${DOW[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function parseDatasetDate(s) {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(s);
  if (!m) throw new Error(`unexpected dataset date: ${s}`);
  return new Date(Date.UTC(Number(m[3]), DOW.indexOf(m[2]), Number(m[1])));
}
function parseIsoDate(s) {
  const [y, mo, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d));
}
function addMonths(d, months) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()));
}

async function findByName(listPath, name) {
  const rows = await call('GET', listPath);
  const arr = Array.isArray(rows) ? rows : [];
  return arr.find((r) => r.name === name) ?? null;
}

async function ensureSavingsProduct(type) {
  const existing = await findByName('/savingsproducts', type);
  if (existing) return existing.id;
  const created = await call('POST', '/savingsproducts', {
    name: type, shortName: type.replace(/[^A-Z]/gi, '').slice(0, 4).toUpperCase() || 'SAV',
    currencyCode: 'INR', digitsAfterDecimal: 2, inMultiplesOf: 0, locale: 'en',
    nominalAnnualInterestRate: 0, interestCompoundingPeriodType: 1, interestPostingPeriodType: 4,
    interestCalculationType: 1, interestCalculationDaysInYearType: 365,
    minRequiredBalance: 0, allowOverdraft: false, accountingRule: 1,
  });
  stats.products += 1;
  return created.resourceId;
}

async function ensureFdProduct(ratePct) {
  const name = `Fixed Deposit ${ratePct}%`;
  const existing = await findByName('/fixeddepositproducts', name);
  if (existing) return existing.id;
  // Deterministic 4-char shortName from the rate (unique per distinct rate,
  // stable across resumed runs): F + base36(rate*100) zero-padded to 3.
  const shortName = `F${Math.round(ratePct * 100).toString(36).toUpperCase().padStart(3, '0')}`;
  const created = await call('POST', '/fixeddepositproducts', {
    name, shortName, description: 'AUreka simulation FD product',
    currencyCode: 'INR', digitsAfterDecimal: 2, inMultiplesOf: 0, locale: 'en',
    nominalAnnualInterestRate: ratePct, interestCompoundingPeriodType: 1, interestPostingPeriodType: 4,
    interestCalculationType: 1, interestCalculationDaysInYearType: 365, accountingRule: 1,
    lockinPeriodFrequency: 0, lockinPeriodFrequencyType: 0, preClosurePenalApplicable: false,
    minDepositTerm: 1, minDepositTermTypeId: 2, maxDepositTerm: 60, maxDepositTermTypeId: 2,
    inMultiplesOfDepositTerm: 1, inMultiplesOfDepositTermTypeId: 2, depositAmount: 1000,
    charts: [{
      name: `${name} chart`, description: 'AUreka FD interest chart', fromDate: '01 Jan 2020',
      dateFormat: 'dd MMM yyyy', locale: 'en', isPrimaryGroupingByAmount: false,
      chartSlabs: [{ periodType: 2, fromPeriod: 1, toPeriod: 60, annualInterestRate: ratePct, description: '1-60 months' }],
    }],
  });
  stats.products += 1;
  return created.resourceId;
}

async function ensureLoanProduct() {
  const existing = await findByName('/loanproducts', 'Personal Loan Flat');
  if (existing) return existing.id;
  const created = await call('POST', '/loanproducts', {
    name: 'Personal Loan Flat', shortName: 'PLF', description: 'AUreka simulation flat personal loan',
    currencyCode: 'INR', digitsAfterDecimal: 2, inMultiplesOf: 0, locale: 'en',
    principal: 270000, minPrincipal: 5000, maxPrincipal: 999999999,
    numberOfRepayments: 36, repaymentEvery: 1, repaymentFrequencyType: 2,
    interestRatePerPeriod: 0.37, interestRateFrequencyType: 2,
    amortizationType: 1, interestType: 1, interestCalculationPeriodType: 1,
    daysInYearType: 365, daysInMonthType: 30, isInterestRecalculationEnabled: false,
    transactionProcessingStrategyCode: 'mifos-standard-strategy', accountingRule: 1,
  });
  stats.products += 1;
  return created.resourceId;
}

async function findClientId(customerId) {
  const body = await call('GET', `/clients?externalId=${encodeURIComponent(customerId)}&limit=2`);
  const items = Array.isArray(body.pageItems) ? body.pageItems : [];
  return items.length > 0 ? items[0].id : null;
}

async function clientAccounts(clientId) {
  const body = await call('GET', `/clients/${clientId}/accounts`);
  return Array.isArray(body.savingsAccounts) ? body.savingsAccounts : [];
}

async function activateSavings(accountId, path, activateDateStr) {
  await call('POST', `${path}/${accountId}?command=approve`, { approvedOnDate: activateDateStr, dateFormat: 'dd MMM yyyy', locale: 'en' });
  await call('POST', `${path}/${accountId}?command=activate`, { activatedOnDate: activateDateStr, dateFormat: 'dd MMM yyyy', locale: 'en' });
}

async function postTxn(accountId, type /* deposit|withdrawal */, date, amount, note) {
  if (!(amount > 0)) return;
  try {
    await call('POST', `/savingsaccounts/${accountId}/transactions?command=${type}`, {
      transactionDate: fmtDate(date), transactionAmount: amount, paymentTypeId: 1, note: String(note).slice(0, 60),
      dateFormat: 'dd MMM yyyy', locale: 'en',
    });
    stats.txnsPosted += 1;
  } catch (err) {
    stats.txnsFailed += 1;
    console.error(`  txn failed (${note} ${amount} on ${fmtDate(date)}): ${err.message}`);
  }
}

async function seedSavingsAccount(clientId, customer, acct) {
  const accounts = await clientAccounts(clientId);
  let ref = accounts.find((a) => a.depositType?.id === 100 && a.productName === acct.type);
  if (!ref) {
    const productId = await ensureSavingsProduct(acct.type);
    const created = await call('POST', '/savingsaccounts', {
      clientId, productId, accountNo: acct.accountNumber, submittedOnDate: '01 Jan 2020', dateFormat: 'dd MMM yyyy', locale: 'en',
    });
    // With a custom accountNo the create response omits resourceId/savingsId
    // (verified live on 1.16.1); resolve the id from the client accounts list.
    let newAccountId = created.resourceId ?? created.savingsId;
    if (!newAccountId) {
      const now = await clientAccounts(clientId);
      const found = now.find((a) => a.accountNo === acct.accountNumber);
      newAccountId = found?.id;
    }
    if (!newAccountId) throw new Error(`savings account id unresolved for ${customer.id} ${acct.accountNumber}`);
    await activateSavings(newAccountId, '/savingsaccounts', '01 Jan 2020');
    ref = { id: newAccountId };
    stats.accounts += 1;
  }
  const accountId = ref.id;
  // A reused account may sit in submitted/approved state (e.g. from an
  // interrupted earlier run); transactions require an active account.
  const current = await call('GET', `/savingsaccounts/${accountId}`);
  if (current.status?.active !== true) {
    await activateSavings(accountId, '/savingsaccounts', '01 Jan 2020');
  }
  const detail = await call('GET', `/savingsaccounts/${accountId}?associations=transactions`);
  const existingTxns = Array.isArray(detail.transactions) ? detail.transactions : [];
  if (existingTxns.length > 0) {
    console.log(`  ${customer.id} acct ${acct.last4}: ${existingTxns.length} txns already present, skipping txn seed`);
    return;
  }
  const txns = customer.txns.filter((t) => t.accountNumber.endsWith(acct.last4));
  const sorted = [...txns].sort((a, b) => (a.date < b.date ? -1 : 1));
  let net = 0;
  let prefix = 0;
  let minPrefix = 0;
  for (const t of sorted) {
    prefix += t.dir === 'CR' ? t.amount : -t.amount;
    if (prefix < minPrefix) minPrefix = prefix;
  }
  net = prefix;
  let opening = acct.balance - net;
  if (opening + minPrefix < 0) opening = -minPrefix;
  const firstDate = sorted.length > 0 ? parseIsoDate(sorted[0].date) : new Date(Date.UTC(2020, 0, 1));
  const openingDate = new Date(firstDate.getTime() - 86_400_000);
  await postTxn(accountId, 'deposit', openingDate, opening, 'OPENING');
  for (const t of sorted) {
    await postTxn(accountId, t.dir === 'CR' ? 'deposit' : 'withdrawal', parseIsoDate(t.date), t.amount, t.desc);
  }
  const computed = opening + net;
  const diff = acct.balance - computed;
  if (diff !== 0) {
    const lastDate = sorted.length > 0 ? parseIsoDate(sorted[sorted.length - 1].date) : openingDate;
    const adjDate = new Date(lastDate.getTime() + 86_400_000);
    await postTxn(accountId, diff > 0 ? 'deposit' : 'withdrawal', adjDate, Math.abs(diff), 'SEED-ADJ');
  }
}

async function seedFd(clientId, customer) {
  const accounts = await clientAccounts(clientId);
  const existingFd = accounts.find((a) => a.depositType?.id === 200);
  if (existingFd) {
    const current = await call('GET', `/fixeddepositaccounts/${existingFd.id}`);
    if (current.status?.active !== true) {
      const maturity = parseDatasetDate(customer.fd.maturity);
      await activateSavings(existingFd.id, '/fixeddepositaccounts', fmtDate(addMonths(maturity, -12)));
    }
    return;
  }
  const productId = await ensureFdProduct(customer.fd.ratePct ?? 6.5);
  const maturity = parseDatasetDate(customer.fd.maturity);
  // Submitted date must not be in the future (Fineract rejects it), so widen
  // the deposit period until the submitted date is safely in the past while
  // keeping the maturity date exact.
  let depositPeriod = 12;
  let submitted = addMonths(maturity, -depositPeriod);
  const latestAllowed = new Date(Date.now() - 86_400_000);
  while (submitted.getTime() > latestAllowed.getTime() && depositPeriod < 60) {
    depositPeriod += 1;
    submitted = addMonths(maturity, -depositPeriod);
  }
  const created = await call('POST', '/fixeddepositaccounts', {
    clientId, productId, accountNo: `AU-FD-${customer.id}`, submittedOnDate: fmtDate(submitted), depositAmount: customer.fd.balance,
    depositPeriod, depositPeriodFrequencyId: 2, dateFormat: 'dd MMM yyyy', locale: 'en',
  });
  await activateSavings(created.resourceId, '/fixeddepositaccounts', fmtDate(submitted));
  stats.fds += 1;
}

async function seedLoan(clientId, customer, loanProductId) {
  const list = await call('GET', `/loans?clientId=${clientId}&limit=5`);
  const items = Array.isArray(list.pageItems) ? list.pageItems : [];
  if (items.length > 0) return;
  const loan = customer.loan;
  const totalPeriods = loan.paid + loan.left;
  let principal = Math.round((loan.balance * totalPeriods) / Math.max(1, loan.left));
  // Generated mock loans can imply unrealistic principals (balance/emi/left
  // are independent in the generator). Cap into the product range and warn:
  // the adapter always reports live Fineract figures, so this only affects
  // how closely generated-customer loans track the mock dataset.
  if (principal > 4900000) {
    console.error(`  ${customer.id}: derived principal ${principal} capped to 4900000 (mock loan figures internally inconsistent)`);
    principal = 4900000;
  }
  if (principal < 5000) principal = 5000;
  const principalPerPeriod = principal / totalPeriods;
  const ratePerPeriod = principalPerPeriod > 0 ? Math.max(0, ((loan.emi - principalPerPeriod) / principal) * 100) : 0;
  const nextDue = parseDatasetDate(loan.due);
  const disbursement = addMonths(nextDue, -(loan.paid + 1));
  const created = await call('POST', '/loans', {
    clientId, productId: loanProductId, accountNo: `LN-${customer.id}-${loan.last4 ?? '0000'}`, loanType: 'individual',
    submittedOnDate: fmtDate(disbursement), expectedDisbursementDate: fmtDate(disbursement),
    principal, loanTermFrequency: totalPeriods, loanTermFrequencyType: 2,
    numberOfRepayments: totalPeriods, repaymentEvery: 1, repaymentFrequencyType: 2,
    interestRatePerPeriod: Number(ratePerPeriod.toFixed(4)), interestRateFrequencyType: 2,
    amortizationType: 1, interestType: 1, interestCalculationPeriodType: 1, daysInYearType: 365,
    transactionProcessingStrategyCode: 'mifos-standard-strategy',
    dateFormat: 'dd MMM yyyy', locale: 'en',
  });
  const loanId = created.resourceId;
  await call('POST', `/loans/${loanId}?command=approve`, { approvedOnDate: fmtDate(disbursement), dateFormat: 'dd MMM yyyy', locale: 'en' });
  await call('POST', `/loans/${loanId}?command=disburse`, {
    actualDisbursementDate: fmtDate(disbursement), transactionAmount: principal, dateFormat: 'dd MMM yyyy', locale: 'en',
  });
  stats.loans += 1;
  // Repay the schedule's exact installment (flat-rate rounding makes it a
  // few paise different from the dataset EMI); repaying the dataset EMI
  // verbatim would leave every period fractionally incomplete in Fineract.
  let installment = loan.emi;
  try {
    const detail = await call('GET', `/loans/${loanId}?associations=repaymentSchedule`);
    const firstPeriod = (detail.repaymentSchedule?.periods ?? []).find((p) => p.period === 1);
    if (firstPeriod && typeof firstPeriod.totalOriginalDueForPeriod === 'number') {
      installment = firstPeriod.totalOriginalDueForPeriod;
    }
  } catch { /* fall back to dataset EMI */ }
  for (let i = 1; i <= loan.paid; i += 1) {
    const repayDate = addMonths(nextDue, i - loan.paid - 1);
    try {
      await call('POST', `/loans/${loanId}/transactions?command=repayment`, {
        transactionDate: fmtDate(repayDate), transactionAmount: installment, dateFormat: 'dd MMM yyyy', locale: 'en',
      });
    } catch (err) {
      stats.repaymentsFailed += 1;
      console.error(`  repayment ${i}/${loan.paid} failed for ${customer.id}: ${err.message}`);
    }
  }
}

async function main() {
  const only = (process.env.SEED_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const overlayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-fineract-overlay-'));
  const overlay = new SqliteMockBank(path.join(overlayDir, 'overlay.db'));
  const customers = overlay.listCustomers();
  overlay.close();
  fs.rmSync(overlayDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

  const targets = only.length > 0 ? customers.filter((c) => only.includes(c.id)) : customers;
  console.log(`Seeding ${targets.length} customers into ${BASE} (tenant ${TENANT})`);
  const loanProductId = await ensureLoanProduct();
  for (const customer of targets) {
    let clientId = await findClientId(customer.id);
    if (clientId === null) {
      const [first, ...rest] = customer.name.replace(/\s*\(SYNTHETIC\)/, '').trim().split(' ');
      const created = await call('POST', '/clients', {
        officeId: 1, legalFormId: 1, firstname: first, lastname: rest.join(' ') || first,
        mobileNo: customer.mobile, externalId: customer.id, active: true,
        submittedOnDate: '01 Jan 2020', activationDate: '01 Jan 2020', dateFormat: 'dd MMM yyyy', locale: 'en',
      });
      clientId = created.resourceId;
      stats.clients += 1;
    } else {
      stats.clientsReused += 1;
    }
    for (const acct of customer.savingsAccounts) {
      await seedSavingsAccount(clientId, customer, acct);
    }
    if (customer.fd) await seedFd(clientId, customer);
    if (customer.loan) await seedLoan(clientId, customer, loanProductId);
    console.log(`  ${customer.id} done`);
  }
  console.log('SEED SUMMARY', JSON.stringify(stats));
}

await main();
