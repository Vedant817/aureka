import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  extractLast4,
  mapAccountToDebitCard,
  normalizeAccountType,
  normalizeMobile,
  parseBoolStatus,
  selectDemoCustomers,
} from './schema.ts';
import type {
  BankCard,
  BankCustomer,
  BankTransaction,
  DatasetProvenance,
  SavingsAccount,
} from './types.ts';

type RawRow = Record<string, unknown>;

function normKey(k: string): string {
  return k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function normalizeRow(row: RawRow): RawRow {
  const out: RawRow = {};
  for (const [k, v] of Object.entries(row)) {
    out[normKey(k)] = v;
  }
  return out;
}

function pick(row: RawRow, ...aliases: string[]): unknown {
  for (const alias of aliases) {
    const key = normKey(alias);
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return row[key];
    }
  }
  return undefined;
}

function num(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const cleaned = String(v).replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function parseBankDateMs(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const ms = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(ms) ? null : ms;
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day);
    }
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatDate(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === 'object' && v !== null && 'text' in v) {
    return String((v as { text: unknown }).text).trim();
  }
  return String(v ?? '').trim();
}

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v && typeof v === 'object') {
    if ('result' in v) return v.result;
    if ('text' in v) return v.text;
    if ('richText' in v && Array.isArray(v.richText)) {
      return v.richText.map((r) => r.text).join('');
    }
  }
  return v;
}

function sheetToRows(ws: ExcelJS.Worksheet): RawRow[] {
  const headerRow = ws.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = String(cellValue(cell.value) ?? `col_${col}`).trim();
  });
  const rows: RawRow[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj: RawRow = {};
    let nonEmpty = false;
    for (let c = 1; c < headers.length; c++) {
      const h = headers[c];
      if (!h) continue;
      const val = cellValue(row.getCell(c).value);
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        nonEmpty = true;
      }
      obj[h] = val;
    }
    if (nonEmpty) rows.push(normalizeRow(obj));
  }
  return rows;
}

export interface LoadedDataset {
  customers: BankCustomer[];
  provenance: DatasetProvenance;
}

export function buildCustomersFromRows(
  customerRows: RawRow[],
  txnRows: RawRow[],
  sourcePath: string,
  sourceKind: DatasetProvenance['sourceKind'] = 'OFFICIAL_UC3_EXCEL',
): LoadedDataset {
  const customers: BankCustomer[] = [];
  const accountToCustomer = new Map<string, string>();

  customerRows.forEach((raw, idx) => {
    const row = normalizeRow(raw);
    const cifRaw = pick(row, 'cif_id', 'cif', 'customer_id', 'cust_id');
    const id = String(cifRaw ?? `CUST-${String(idx + 1).padStart(3, '0')}`).trim();
    const name = String(pick(row, 'name', 'customer_name', 'full_name') ?? `Customer ${id}`).trim();
    const mobile = normalizeMobile(String(pick(row, 'mobile_number', 'mobile_no', 'mobile', 'phone', 'registered_mobile') ?? ''));

    const savingsAccounts: SavingsAccount[] = [];
    for (const slot of [1, 2, 3]) {
      const acctNum = pick(
        row,
        `savings_account_${slot}_number`,
        `savings_acct_${slot}`,
        `savings_${slot}_number`,
        `sa${slot}_number`,
        `account_${slot}_number`,
        `account_number_${slot}`,
        `sa_${slot}_no`,
        ...(slot === 1 ? ['savings_account_number', 'account_number', 'sa_number'] : []),
      );
      const acctType = pick(
        row,
        `savings_account_${slot}_type`,
        `savings_acct_${slot}_type`,
        `savings_${slot}_type`,
        `sa${slot}_type`,
        `account_${slot}_type`,
        `account_type_${slot}`,
        ...(slot === 1 ? ['savings_account_type', 'account_type', 'sa_type'] : []),
      );
      const acctBal = num(
        pick(
          row,
          `savings_account_${slot}_balance`,
          `balance_${slot}`,
          `savings_${slot}_balance`,
          `sa${slot}_balance`,
          `account_${slot}_balance`,
          `balance_${slot}`,
          ...(slot === 1 ? ['savings_balance', 'account_balance', 'balance'] : []),
        ),
      );
      if (acctNum !== undefined || acctBal !== undefined) {
        const accountNumber = String(acctNum ?? `AU-${id}-SA${slot}`).trim();
        const type = normalizeAccountType(String(acctType ?? 'Value'));
        savingsAccounts.push({
          accountNumber,
          last4: extractLast4(accountNumber),
          type,
          balance: acctBal ?? 0,
        });
        accountToCustomer.set(accountNumber, id);
      }
    }

    const fdBal = num(pick(row, 'fd_balance', 'fixed_deposit_balance', 'td_balance'));
    const fdRate = num(pick(row, 'fd_interest_rate', 'fd_rate', 'interest_rate'));
    const fdMat = formatDate(pick(row, 'fd_maturity_date', 'maturity_date', 'td_maturity_date'));
    const fd = fdBal !== undefined && fdBal > 0 ? { balance: fdBal, ratePct: fdRate ?? null, maturity: fdMat } : null;

    const loanBal = num(pick(row, 'loan_balance', 'loan_outstanding'));
    const loanEmi = num(pick(row, 'emi_amount', 'loan_emi', 'emi'));
    const emisPaid = num(pick(row, 'emis_paid', 'emi_paid'));
    const emisLeft = num(pick(row, 'emis_left', 'emis_remaining', 'emi_left'));
    const emiDue = formatDate(pick(row, 'emi_due_date', 'loan_due_date'));
    const loanAcct = pick(row, 'loan_account_number', 'loan_account', 'loan_id');
    const loan =
      (loanBal !== undefined && loanBal > 0) || (loanEmi !== undefined && loanEmi > 0)
        ? {
            last4: loanAcct === undefined ? null : extractLast4(String(loanAcct)),
            balance: loanBal ?? 0,
            emi: loanEmi ?? 0,
            paid: emisPaid ?? 0,
            left: emisLeft ?? 0,
            due: emiDue,
          }
        : null;

    const cards: BankCard[] = [];
    const debitLast4 = pick(row, 'debit_card_last_4', 'debit_card_last4', 'debit_last_4', 'debit_last4', 'dc_last4');
    if (debitLast4 !== undefined) {
      const primarySavingsType = savingsAccounts[0]?.type ?? 'Value';
      cards.push({
        id: `${id}-debit`,
        customerId: id,
        kind: 'debit',
        last4: extractLast4(String(debitLast4)),
        variant: mapAccountToDebitCard(primarySavingsType),
        status: 'ACTIVE',
        ecom: parseBoolStatus(pick(row, 'ecom_status', 'ecom', 'dc_ecom'), true),
        pos: parseBoolStatus(pick(row, 'pos_status', 'pos', 'dc_pos'), true),
        atm: parseBoolStatus(pick(row, 'atm_status', 'atm', 'dc_atm'), true),
      });
    }

    const creditLast4 = pick(row, 'credit_card_last_4', 'credit_card_last4', 'credit_last_4', 'credit_last4', 'cc_last4');
    if (creditLast4 !== undefined) {
      cards.push({
        id: `${id}-credit`,
        customerId: id,
        kind: 'credit',
        last4: extractLast4(String(creditLast4)),
        variant: String(pick(row, 'credit_card_type', 'card_type', 'cc_type') ?? 'Credit Card').trim(),
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
        outstanding: num(pick(row, 'credit_card_outstanding', 'cc_outstanding', 'outstanding')) ?? 0,
        limit: num(pick(row, 'credit_card_limit', 'cc_limit', 'credit_limit', 'limit')) ?? 0,
        dueDate: formatDate(pick(row, 'credit_card_due_date', 'cc_due_date', 'due_date')),
        billDate: formatDate(pick(row, 'credit_card_bill_date', 'cc_bill_date', 'bill_date')),
      });
    }

    customers.push({
      id,
      cifId: id,
      name,
      mobile,
      savingsAccounts,
      fd,
      loan,
      cards,
      txns: [],
    });
  });

  const byCustomerId = new Map(customers.map((c) => [c.id, c]));

  txnRows.forEach((raw, idx) => {
    const row = normalizeRow(raw);
    const accountNumber = String(pick(row, 'account_number', 'account_no', 'acct_no', 'account') ?? '').trim();
    const explicitCust = pick(row, 'cif_id', 'customer_id', 'cif');
    const acctLast4 = extractLast4(accountNumber);
    const last4Matches = customers.filter((c) => c.savingsAccounts.some((s) => s.last4 === acctLast4));
    const customerId =
      (explicitCust ? String(explicitCust).trim() : undefined) ??
      accountToCustomer.get(accountNumber) ??
      (last4Matches.length === 1 ? last4Matches[0].id : undefined);

    if (!customerId) return;
    const customer = byCustomerId.get(customerId);
    if (!customer) return;

    const dirRaw = String(pick(row, 'credit_debit', 'dr_cr', 'type', 'direction', 'txn_type') ?? 'DR')
      .trim()
      .toUpperCase();
    const dir: 'DR' | 'CR' = dirRaw.startsWith('CR') || dirRaw.includes('CREDIT') ? 'CR' : 'DR';
    const txn: BankTransaction = {
      id: String(pick(row, 'transaction_id', 'txn_id', 'id') ?? `TXN-${String(idx + 1).padStart(4, '0')}`).trim(),
      customerId,
      accountNumber,
      date: formatDate(pick(row, 'date', 'txn_date', 'transaction_date')),
      desc: String(pick(row, 'description', 'txn_description', 'merchant', 'narration', 'particulars') ?? 'TRANSACTION').trim(),
      amount: num(pick(row, 'amount', 'txn_amount')) ?? 0,
      dir,
    };
    customer.txns.push(txn);
  });
  for (const cu of customers) {
    cu.txns.sort((a, b) => {
      const ta = parseBankDateMs(a.date);
      const tb = parseBankDateMs(b.date);
      if (ta === null || tb === null) return 0;
      return ta - tb;
    });
  }

  const provenance: DatasetProvenance = {
    sourceKind,
    label: 'SIMULATED',
    loadedAt: new Date().toISOString(),
    sourcePath,
    customerCount: customers.length,
    transactionCount: customers.reduce((sum, c) => sum + c.txns.length, 0),
    demoSlots: selectDemoCustomers(customers),
  };

  return { customers, provenance };
}

export async function loadExcelWorkbook(filePath: string): Promise<LoadedDataset> {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Workbook not found: ${abs}`);
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(abs);

  const findSheet = (candidates: string[]): ExcelJS.Worksheet | undefined => {
    for (const ws of wb.worksheets) {
      const n = normKey(ws.name);
      if (candidates.some((c) => n.includes(c))) return ws;
    }
    return undefined;
  };

  const cmSheet = findSheet(['customer_master', 'customer', 'master']) ?? wb.worksheets[0];
  if (!cmSheet) {
    throw new Error(`No worksheets found in ${abs}`);
  }
  const txnSheet = findSheet(['last_5_transactions', 'transactions', 'txn']);

  const customerRows = sheetToRows(cmSheet);
  const txnRows = txnSheet ? sheetToRows(txnSheet) : [];
  if (customerRows.length === 0) {
    throw new Error(`Customer_Master sheet "${cmSheet.name}" has 0 data rows.`);
  }
  return buildCustomersFromRows(customerRows, txnRows, abs, 'OFFICIAL_UC3_EXCEL');
}

export function loadJsonDataset(filePath: string): LoadedDataset {
  const abs = path.resolve(filePath);
  const parsed = JSON.parse(fs.readFileSync(abs, 'utf8')) as {
    customers: BankCustomer[];
    sourceKind?: DatasetProvenance['sourceKind'];
  };
  if (!Array.isArray(parsed.customers)) {
    throw new Error(`Invalid JSON bank dataset at ${abs}: expected { customers: [...] }`);
  }
  const sourceKind = parsed.sourceKind ?? 'SYNTHETIC_SEED';
  return {
    customers: parsed.customers,
    provenance: {
      sourceKind,
      label: 'SIMULATED',
      loadedAt: new Date().toISOString(),
      sourcePath: abs,
      customerCount: parsed.customers.length,
      transactionCount: parsed.customers.reduce((acc, c) => acc + c.txns.length, 0),
      demoSlots: selectDemoCustomers(parsed.customers),
    },
  };
}
