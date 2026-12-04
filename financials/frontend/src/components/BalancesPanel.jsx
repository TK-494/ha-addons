import { Link } from "react-router-dom";
import { maskAccount, money, shortDate } from "../format.js";

const KIND_LABELS = {
  checking: "Betaalrekening",
  savings: "Spaarrekening",
  credit_card: "Creditcard",
};

// Current balance per account, straight from the newest bank line. Independent
// of the period picker: "what is in my accounts now" has one answer.
export default function BalancesPanel({ accounts }) {
  const shown = accounts.filter((a) => !a.archived);
  if (shown.length === 0) return null;

  const total = shown.filter((a) => a.include_in_networth).reduce((sum, a) => sum + a.balance, 0);
  const checking = shown
    .filter((a) => a.kind === "checking" && a.include_in_networth)
    .reduce((sum, a) => sum + a.balance, 0);

  return (
    <section className="card mb-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Saldo nu</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Betaalrekeningen <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{money(checking)}</span>
          {" · "}Totaal <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{money(total)}</span>
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((a) => (
          <li key={a.id} className={`rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700 ${a.include_in_networth ? "" : "opacity-60"}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-sm font-medium">{maskAccount(a.label)}</span>
              <span className={`whitespace-nowrap font-semibold tabular-nums ${a.balance < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                {money(a.balance)}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {KIND_LABELS[a.kind] || a.kind}
              {a.last_transaction && ` · t/m ${shortDate(a.last_transaction)}`}
              {a.kind === "credit_card" && " · nog te betalen"}
              {a.kind !== "credit_card" && a.balance_source === "calculated" && " · berekend, geen banksaldo"}
              {!a.include_in_networth && " · telt niet mee"}
            </p>
            {a.kind === "credit_card" && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {a.credit_limit ? (
                  <>Nog <span className="font-medium tabular-nums text-slate-700 dark:text-slate-200">{money(a.available_credit)}</span> beschikbaar van {money(a.credit_limit)}</>
                ) : (
                  <Link className="underline" to="/instellingen">Stel de limiet in</Link>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Saldo volgens de laatst geïmporteerde bankregel. <Link className="underline" to="/rekeningen">Rekeningen beheren</Link>
      </p>
    </section>
  );
}
