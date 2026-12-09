import { Suspense } from "react";
import { deleteTransaction } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { ImportForm } from "@/components/import-form";
import { TransactionForm } from "@/components/transaction-form";
import { getKnownSymbols, getTransactions, todayIso } from "@/lib/data";
import { date, money, quantity, splitSymbol } from "@/lib/format";

export default function TransactionsPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Your trade history. With a broker connected, holdings come from the broker and these trades add
          XIRR and realised P&amp;L.
        </p>
      </div>
      <Suspense fallback={<div className="card h-56 animate-pulse" />}>
        <Form />
      </Suspense>
      <ImportForm />
      <Suspense fallback={<div className="card h-64 animate-pulse" />}>
        <TransactionList />
      </Suspense>
    </div>
  );
}

async function Form() {
  const symbols = await getKnownSymbols();
  return <TransactionForm today={todayIso()} symbols={symbols.map((s) => splitSymbol(s).ticker)} />;
}

async function TransactionList() {
  const { transactions, names } = await getTransactions();

  if (transactions.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No transactions yet.</p>;
  }

  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
        History · {transactions.length}
      </h2>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
            <tr>
              <th className="th text-left">Date</th>
              <th className="th text-left">Stock</th>
              <th className="th text-left">Type</th>
              <th className="th">Qty</th>
              <th className="th">Price</th>
              <th className="th">Charges</th>
              <th className="th">Net amount</th>
              <th className="th text-left">Notes</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-right dark:divide-zinc-800">
            {transactions.map((t) => {
              const { ticker, exchange } = splitSymbol(t.symbol);
              const net = t.quantity * t.price + (t.type === "BUY" ? t.fees : -t.fees);
              return (
                <tr key={t.id}>
                  <td className="td text-left text-zinc-500 dark:text-zinc-400">{date(t.tradeDate)}</td>
                  <td className="td text-left">
                    <span className="font-medium">{ticker}</span>
                    <span className="ml-1.5 text-[10px] text-zinc-400">{exchange}</span>
                    {names[t.symbol] && (
                      <div className="max-w-48 truncate text-xs text-zinc-500 dark:text-zinc-400">{names[t.symbol]}</div>
                    )}
                  </td>
                  <td className="td text-left">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                        t.type === "BUY"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                          : "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-400"
                      }`}
                    >
                      {t.type}
                    </span>
                  </td>
                  <td className="td">{quantity(t.quantity)}</td>
                  <td className="td">{money(t.price)}</td>
                  <td className="td text-zinc-500 dark:text-zinc-400">{t.fees ? money(t.fees) : "—"}</td>
                  <td className="td font-medium">{money(net)}</td>
                  <td className="td max-w-48 truncate text-left text-zinc-500 dark:text-zinc-400">{t.notes}</td>
                  <td className="td">
                    <DeleteButton
                      action={deleteTransaction.bind(null, t.id)}
                      confirmText={`Delete ${t.type.toLowerCase()} of ${quantity(t.quantity)} ${ticker} on ${date(t.tradeDate)}?`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
