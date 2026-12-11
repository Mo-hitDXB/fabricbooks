import { useState } from 'react';
import { ArrowLeftRight, Landmark, Plus } from 'lucide-react';
import { AC, D, formatDateDMY, todayDubai } from '@fabricbooks/core';
import {
  addLoanTxn, cancelCashTransfer, cashAndBankBalances, live, loanBalance, saveBankAccount, saveCashTransfer, saveLoan, saveOwnerMovement, setOpeningCash,
  type BankAccount, type CashTransfer, type Loan, type LoanTxn,
} from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { money, useBanks, useParties, useQ } from '../app/hooks';
import { Badge, Button, Card, DataTable, Field, Input, Modal, PageHeader, Select, Stat, useAction } from '../components/ui';

export function CashBank() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const banks = useBanks().data ?? [];
  const bal = useQ(['cashbank'], (c) => cashAndBankBalances(c)).data;
  const transfers = useQ(['transfers'], async (c) => (await live<CashTransfer>(c.db, 'cash_transfers', c.companyId)).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const [modal, setModal] = useState<null | 'bank' | 'transfer' | 'owner' | 'opening'>(null);
  const [bank, setBank] = useState<Partial<BankAccount> & { name: string }>({ name: '' });
  const [tr, setTr] = useState({ date: todayDubai(), from_code: AC.CASH as string, to_code: '', amount: '', charges: '', notes: '' });
  const [own, setOwn] = useState({ date: todayDubai(), kind: 'capital' as 'capital' | 'drawings', cash_code: AC.CASH as string, amount: '', notes: '' });
  const [opening, setOpening] = useState({ amount: '', date: todayDubai() });
  const accounts = [{ value: AC.CASH as string, label: 'Cash in hand' }, ...banks.map((b) => ({ value: b.account_code, label: b.name }))];
  const nameOf = (code: string) => accounts.find((a) => a.value === code)?.label ?? code;
  const edit = app.can('cash_bank', 'create');
  return (
    <div>
      <PageHeader title="Cash & Bank" actions={edit && <>
        <Button variant="outline" onClick={() => setModal('opening')}>Opening cash</Button>
        <Button variant="outline" onClick={() => setModal('owner')}>Capital / drawings</Button>
        <Button variant="secondary" onClick={() => { setTr({ ...tr, to_code: banks[0]?.account_code ?? '' }); setModal('transfer'); }}><ArrowLeftRight size={16} />Transfer</Button>
        <Button onClick={() => { setBank({ name: '', opening_balance: '0', opening_date: todayDubai() }); setModal('bank'); }}><Plus size={16} />Bank account</Button>
      </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cash in hand" value={`AED ${money(bal?.cash.toString())}`} />
        <Stat label="Cheques in hand" value={`AED ${money(bal?.chequesInHand.toString())}`} sub="received, not yet cleared" />
        {bal?.banks.map((b) => (
          <button key={b.id} type="button" className="text-left" onClick={() => { if (edit) { setBank(b); setModal('bank'); } }}>
            <Stat label={b.name} value={`AED ${money(b.balance.toString())}`} sub={b.iban ?? b.account_no} />
          </button>
        ))}
      </div>
      <Card title="Transfers">
        <DataTable rows={transfers} rowKey={(t) => t.id} cols={[
          { key: 'd', header: 'Date', render: (t) => formatDateDMY(t.date) },
          { key: 'f', header: 'From', render: (t) => nameOf(t.from_code) },
          { key: 't', header: 'To', render: (t) => nameOf(t.to_code) },
          { key: 'a', header: 'Amount', align: 'right', render: (t) => money(t.amount) },
          { key: 'c', header: 'Charges', align: 'right', render: (t) => (D(t.charges).isZero() ? '' : money(t.charges)) },
          { key: 'n', header: 'Notes', render: (t) => t.notes },
          { key: 'x', header: '', render: (t) => (t.deleted_at ? <Badge color="red">Cancelled</Badge> : edit && <Button size="sm" variant="ghost" onClick={() => { const r = prompt('Reason for cancelling this transfer?'); if (r) run(async () => { await cancelCashTransfer(ctx, t.id, r); app.changed('cash_transfers'); }, 'Cancelled'); }}>Cancel</Button>) },
        ]} empty="No transfers yet." />
      </Card>

      <Modal open={modal === 'bank'} onClose={() => setModal(null)} title={bank.id ? `Edit ${bank.name}` : 'New bank account'} footer={<Button disabled={busy} onClick={() => run(async () => { await saveBankAccount(ctx, bank); app.changed('bank_accounts'); setModal(null); }, 'Saved')}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name (shown in the app)" className="sm:col-span-2"><Input value={bank.name} onChange={(e) => setBank({ ...bank, name: e.target.value })} placeholder="Emirates NBD Current" /></Field>
          <Field label="Bank"><Input value={bank.bank_name ?? ''} onChange={(e) => setBank({ ...bank, bank_name: e.target.value })} /></Field>
          <Field label="Account no."><Input value={bank.account_no ?? ''} onChange={(e) => setBank({ ...bank, account_no: e.target.value })} /></Field>
          <Field label="IBAN" className="sm:col-span-2"><Input value={bank.iban ?? ''} onChange={(e) => setBank({ ...bank, iban: e.target.value.toUpperCase() })} /></Field>
          <Field label="Opening balance"><Input inputMode="decimal" value={bank.opening_balance ?? ''} onChange={(e) => setBank({ ...bank, opening_balance: e.target.value })} /></Field>
          <Field label="As of"><Input type="date" value={bank.opening_date ?? ''} onChange={(e) => setBank({ ...bank, opening_date: e.target.value })} /></Field>
        </div>
      </Modal>
      <Modal open={modal === 'transfer'} onClose={() => setModal(null)} title="Transfer money" footer={<Button disabled={busy} onClick={() => run(async () => { if (tr.from_code === tr.to_code) throw new Error('Choose two different accounts'); await saveCashTransfer(ctx, { ...tr, charges: tr.charges || '0' }); app.changed('cash_transfers'); setModal(null); }, 'Transfer saved')}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From"><Select value={tr.from_code} onChange={(e) => setTr({ ...tr, from_code: e.target.value })} options={accounts} /></Field>
          <Field label="To"><Select value={tr.to_code} onChange={(e) => setTr({ ...tr, to_code: e.target.value })} options={accounts} /></Field>
          <Field label="Amount"><Input inputMode="decimal" value={tr.amount} onChange={(e) => setTr({ ...tr, amount: e.target.value })} /></Field>
          <Field label="Bank charges"><Input inputMode="decimal" value={tr.charges} onChange={(e) => setTr({ ...tr, charges: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={tr.date} onChange={(e) => setTr({ ...tr, date: e.target.value })} /></Field>
          <Field label="Notes"><Input value={tr.notes} onChange={(e) => setTr({ ...tr, notes: e.target.value })} /></Field>
        </div>
      </Modal>
      <Modal open={modal === 'owner'} onClose={() => setModal(null)} title="Owner capital / drawings" footer={<Button disabled={busy} onClick={() => run(async () => { await saveOwnerMovement(ctx, own); app.changed('journal_entries'); setModal(null); }, 'Saved')}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type"><Select value={own.kind} onChange={(e) => setOwn({ ...own, kind: e.target.value as 'capital' | 'drawings' })} options={[{ value: 'capital', label: 'Capital introduced' }, { value: 'drawings', label: 'Drawings (taken out)' }]} /></Field>
          <Field label="Cash / bank"><Select value={own.cash_code} onChange={(e) => setOwn({ ...own, cash_code: e.target.value })} options={accounts} /></Field>
          <Field label="Amount"><Input inputMode="decimal" value={own.amount} onChange={(e) => setOwn({ ...own, amount: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={own.date} onChange={(e) => setOwn({ ...own, date: e.target.value })} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Input value={own.notes} onChange={(e) => setOwn({ ...own, notes: e.target.value })} /></Field>
        </div>
      </Modal>
      <Modal open={modal === 'opening'} onClose={() => setModal(null)} title="Opening cash in hand" footer={<Button disabled={busy} onClick={() => run(async () => { await setOpeningCash(ctx, opening.amount || '0', opening.date); app.changed('journal_entries'); setModal(null); }, 'Saved')}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cash in hand"><Input inputMode="decimal" value={opening.amount} onChange={(e) => setOpening({ ...opening, amount: e.target.value })} /></Field>
          <Field label="As of"><Input type="date" value={opening.date} onChange={(e) => setOpening({ ...opening, date: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

export function Loans() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const banks = useBanks().data ?? [];
  const parties = useParties().data ?? [];
  const loans = useQ(['loans'], async (c) => {
    const ls = await live<Loan>(c.db, 'loans', c.companyId);
    return Promise.all(ls.map(async (l) => ({ ...l, balance: (await loanBalance(c, l.id)).abs() })));
  }).data ?? [];
  const txns = useQ(['loantx'], async (c) => (await live<LoanTxn>(c.db, 'loan_transactions', c.companyId)).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const accounts = [{ value: AC.CASH as string, label: 'Cash in hand' }, ...banks.map((b) => ({ value: b.account_code, label: b.name }))];
  const [nl, setNl] = useState<{ name: string; lender_party_id: string; principal: string; interest_rate: string; start_date: string; cash_account_code: string; notes: string } | null>(null);
  const [tx, setTx] = useState<{ loan_id: string; date: string; kind: LoanTxn['kind']; principal: string; interest: string; cash_account_code: string; notes: string } | null>(null);
  return (
    <div>
      <PageHeader title="Loans" actions={app.can('cash_bank', 'create') && <Button onClick={() => setNl({ name: '', lender_party_id: '', principal: '', interest_rate: '', start_date: todayDubai(), cash_account_code: banks[0]?.account_code ?? AC.CASH, notes: '' })}><Landmark size={16} />New loan</Button>} />
      <DataTable rows={loans} rowKey={(l) => l.id} cols={[
        { key: 'n', header: 'Loan', render: (l) => l.name },
        { key: 'd', header: 'Started', render: (l) => formatDateDMY(l.start_date) },
        { key: 'p', header: 'Principal', align: 'right', render: (l) => money(l.principal) },
        { key: 'r', header: 'Rate', align: 'right', render: (l) => (l.interest_rate ? `${l.interest_rate}%` : '') },
        { key: 'b', header: 'Outstanding', align: 'right', render: (l) => money(l.balance.toString()) },
        { key: 'x', header: '', render: (l) => app.can('cash_bank', 'create') && <Button size="sm" variant="secondary" onClick={() => setTx({ loan_id: l.id, date: todayDubai(), kind: 'repayment', principal: '', interest: '', cash_account_code: banks[0]?.account_code ?? AC.CASH, notes: '' })}>Repay / add</Button> },
      ]} empty="No loans." />
      {txns.length > 0 && (
        <Card title="Loan transactions" className="mt-4">
          <DataTable rows={txns} rowKey={(t) => t.id} cols={[
            { key: 'd', header: 'Date', render: (t) => formatDateDMY(t.date) }, { key: 'l', header: 'Loan', render: (t) => loans.find((l) => l.id === t.loan_id)?.name },
            { key: 'k', header: 'Type', render: (t) => t.kind }, { key: 'p', header: 'Principal', align: 'right', render: (t) => money(t.principal) }, { key: 'i', header: 'Interest', align: 'right', render: (t) => money(t.interest) },
          ]} />
        </Card>
      )}
      <Modal open={!!nl} onClose={() => setNl(null)} title="New loan" footer={<Button disabled={busy} onClick={() => run(async () => { await saveLoan(ctx, { ...nl!, lender_party_id: nl!.lender_party_id || null }); app.changed('loans'); setNl(null); }, 'Loan saved')}>Save</Button>}>
        {nl && <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input value={nl.name} onChange={(e) => setNl({ ...nl, name: e.target.value })} placeholder="e.g. ENBD business loan" /></Field>
          <Field label="Lender (optional)"><Select value={nl.lender_party_id} onChange={(e) => setNl({ ...nl, lender_party_id: e.target.value })} options={parties.map((p) => ({ value: p.id, label: p.name }))} placeholder="—" /></Field>
          <Field label="Received into"><Select value={nl.cash_account_code} onChange={(e) => setNl({ ...nl, cash_account_code: e.target.value })} options={accounts} /></Field>
          <Field label="Amount"><Input inputMode="decimal" value={nl.principal} onChange={(e) => setNl({ ...nl, principal: e.target.value })} /></Field>
          <Field label="Interest % per year"><Input inputMode="decimal" value={nl.interest_rate} onChange={(e) => setNl({ ...nl, interest_rate: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={nl.start_date} onChange={(e) => setNl({ ...nl, start_date: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!tx} onClose={() => setTx(null)} title="Loan transaction" footer={<Button disabled={busy} onClick={() => run(async () => { await addLoanTxn(ctx, { ...tx!, principal: tx!.principal || '0', interest: tx!.interest || '0' }); app.changed('loans'); setTx(null); }, 'Saved')}>Save</Button>}>
        {tx && <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type"><Select value={tx.kind} onChange={(e) => setTx({ ...tx, kind: e.target.value as LoanTxn['kind'] })} options={[{ value: 'repayment', label: 'Repayment (EMI)' }, { value: 'received', label: 'More money received' }, { value: 'interest', label: 'Interest charged' }, { value: 'charge', label: 'Bank charge' }]} /></Field>
          <Field label="Paid from / into"><Select value={tx.cash_account_code} onChange={(e) => setTx({ ...tx, cash_account_code: e.target.value })} options={accounts} /></Field>
          <Field label="Principal"><Input inputMode="decimal" value={tx.principal} onChange={(e) => setTx({ ...tx, principal: e.target.value })} /></Field>
          <Field label="Interest"><Input inputMode="decimal" value={tx.interest} onChange={(e) => setTx({ ...tx, interest: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={tx.date} onChange={(e) => setTx({ ...tx, date: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}
