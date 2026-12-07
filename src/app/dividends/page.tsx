import { Suspense } from "react";
import { deleteDividend } from "@/app/actions";
import { DeleteButton } from "@/components/delete-button";
import { DividendForm } from "@/components/dividend-form";
import { getDividends, getKnownSymbols, todayIso } from "@/lib/data";
import { date, money, splitSymbol } from "@/lib/format";

export default function DividendsPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dividends</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Log the amount credited to your bank. Dividends count towards total return and XIRR.
        </p>
      </div>
      <Suspense fallback={<div className="card h-40 animate-pulse" />}>
        <Form />
      </Suspense>
      <Suspense fallback={<div className="card h-64 animate-pulse" />}>
        <DividendList />
      </Suspense>
    </div>
  );
}

async function Form() {
  const symbols = await getKnownSymbols();
  return <DividendForm today={todayIso()} symbols={symbols} />;
}

async function DividendList() {
  const { dividends, names } = await getDividends();

  if (dividends.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No dividends recorded yet.</p>;
  }

  const byYear = new Map<string, number>();
  for (const d of dividends) {
    const fy = financialYear(d.payDate);
    byYear.set(fy, (byYear.get(fy) ?? 0) + d.amount);
  }
  const total = dividends.reduce((s, d) => s + d.amount, 0);

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">All time</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{money(total)}</div>
        </div>
        {[...byYear].slice(0, 3).map(([fy, amount]) => (
          <div key={fy} className="card p-4">
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{fy}</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{money(amount)}</div>
          </div>
        ))}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          History · {dividends.length}
        </h2>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-b border-zinc-200 text-right dark:border-zinc-800">
              <tr>
                <th className="th text-left">Date</th>
                <th className="th text-left">Stock</th>
                <th className="th">Amount</th>
                <th className="th text-left">Notes</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-right dark:divide-zinc-800">
              {dividends.map((d) => {
                const { ticker, exchange } = splitSymbol(d.symbol);
                return (
                  <tr key={d.id}>
                    <td className="td text-left text-zinc-500 dark:text-zinc-400">{date(d.payDate)}</td>
                    <td className="td text-left">
                      <span className="font-medium">{ticker}</span>
                      <span className="ml-1.5 text-[10px] text-zinc-400">{exchange}</span>
                      {names[d.symbol] && (
                        <div className="max-w-48 truncate text-xs text-zinc-500 dark:text-zinc-400">{names[d.symbol]}</div>
                      )}
                    </td>
                    <td className="td font-medium text-emerald-600 dark:text-emerald-400">{money(d.amount)}</td>
                    <td className="td max-w-64 truncate text-left text-zinc-500 dark:text-zinc-400">{d.notes}</td>
                    <td className="td">
                      <DeleteButton
                        action={deleteDividend.bind(null, d.id)}
                        confirmText={`Delete ${money(d.amount)} dividend from ${ticker}?`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** Indian financial year, e.g. 2026-05-10 -> "FY 2026–27". */
function financialYear(iso: string) {
  const [y, m] = iso.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `FY ${start}–${String(start + 1).slice(2)}`;
}
