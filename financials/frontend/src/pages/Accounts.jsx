import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { Alert, Empty, PageHeader, Spinner } from "../components/Bits.jsx";
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisMoney, maskAccount, money, shortDate } from "../format.js";

const KINDS = [
  { value: "checking", label: "Betaalrekening" },
  { value: "savings", label: "Spaarrekening" },
  { value: "credit_card", label: "Creditcard" },
];

function AddAccount({ onDone, onError }) {
  const [form, setForm] = useState({ iban: "", display_name: "", kind: "checking" });
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api.createAccount({ ...form, include_in_networth: false });
      onDone(
        `Rekening toegevoegd. ${result.rematched.pending} overboekingen staan nu als intern gemarkeerd ` +
        "(de andere kant is niet geïmporteerd)."
      );
      setForm({ iban: "", display_name: "", kind: "checking" });
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-2 sm:grid-cols-4" onSubmit={submit}>
      <input
        className="input"
        placeholder="NL00BANK0123456789"
        value={form.iban}
        onChange={(e) => setForm({ ...form, iban: e.target.value })}
        required
      />
      <input
        className="input"
        placeholder="Naam (bijv. Gezamenlijke rekening)"
        value={form.display_name}
        onChange={(e) => setForm({ ...form, display_name: e.target.value })}
      />
      <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
        {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
      </select>
      <button className="btn-primary" disabled={busy || form.iban.trim().length < 8}>Toevoegen</button>
    </form>
  );
}

/**
 * Each account stands on its own. `kind` is what decides how it reads at
 * household level: money moved to a savings account is saved, not spent.
 */
export default function Accounts() {
  const [accounts, setAccounts] = useState(null);
  const [history, setHistory] = useState(null);
  const [historyMonths, setHistoryMonths] = useState(12);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.accounts().then(setAccounts).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    api.balanceHistory(historyMonths).then(setHistory).catch(() => {});
  }, [historyMonths]);

  async function patch(id, payload) {
    try {
      await api.updateAccount(id, payload);
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function rematch() {
    setBusy(true);
    try {
      const r = await api.rematchTransfers();
      setNotice(
        `${r.pairs_matched} overboekingen gekoppeld, ${r.settlements_matched} creditcard-afrekeningen verrekend` +
        (r.legs_pending ? `, ${r.legs_pending} wachten op de andere kant.` : ".")
      );
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const total = (accounts || [])
    .filter((a) => a.include_in_networth && !a.archived)
    .reduce((sum, a) => sum + a.balance, 0);

  return (
    <>
      <PageHeader title="Rekeningen" subtitle={accounts ? `Totaal ${money(total)}` : ""}>
        <button className="btn-ghost" onClick={rematch} disabled={busy}>
          Overboekingen opnieuw koppelen
        </button>
      </PageHeader>

      {error && <Alert kind="error" onDismiss={() => setError(null)}>{error}</Alert>}
      {notice && <Alert kind="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}

      {accounts === null ? (
        <Spinner />
      ) : accounts.length === 0 ? (
        <Empty>Nog geen rekeningen. Importeer eerst een CSV-bestand.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((account) => (
            <article key={account.id} className={account.archived ? "card opacity-60" : "card"}>
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold">{maskAccount(account.label)}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {account.card_last4 ? `Creditcard ••${account.card_last4}` : maskAccount(account.iban)}
                  </p>
                </div>
                <p className="whitespace-nowrap text-lg font-semibold">{money(account.balance)}</p>
              </div>

              <dl className="mb-3 grid grid-cols-2 gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div><dt className="inline">Transacties: </dt><dd className="inline">{account.transaction_count}</dd></div>
                <div>
                  <dt className="inline">Periode: </dt>
                  <dd className="inline">
                    {account.first_transaction ? `${shortDate(account.first_transaction)} – ${shortDate(account.last_transaction)}` : "—"}
                  </dd>
                </div>
                {account.settlement_iban && (
                  <div className="col-span-2">
                    <dt className="inline">Wordt afgeschreven van: </dt>
                    <dd className="inline">{maskAccount(account.settlement_iban)}</dd>
                  </div>
                )}
              </dl>

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="label">Naam</label>
                  <input
                    className="input"
                    defaultValue={account.display_name || ""}
                    placeholder={account.card_last4 ? "Creditcard" : "Betaalrekening"}
                    onBlur={(e) => {
                      if (e.target.value !== (account.display_name || "")) {
                        patch(account.id, { display_name: e.target.value });
                      }
                    }}
                  />
                </div>
                <div>
                  <label className="label">Soort</label>
                  <select
                    className="input"
                    value={account.kind}
                    onChange={(e) => patch(account.id, { kind: e.target.value })}
                  >
                    {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                </div>
              </div>

              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={account.include_in_networth}
                  onChange={(e) => patch(account.id, { include_in_networth: e.target.checked })}
                />
                Meetellen in totaalvermogen
              </label>
              <label className="mt-1 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={account.archived}
                  onChange={(e) => patch(account.id, { archived: e.target.checked })}
                />
                Niet meer in gebruik (archiveren)
              </label>
              {account.archived && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Telt niet mee in totalen en geeft geen melding meer als er niets nieuws binnenkomt.
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {history && history.periods.length > 1 && (
        <section className="card mt-6">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">
              Saldoverloop{" "}
              <Link className="text-xs font-normal text-sky-600 dark:text-sky-400" to="/saldoverloop">
                per rekening bekijken →
              </Link>
            </h3>
            <select
              className="input w-auto"
              value={historyMonths}
              onChange={(e) => setHistoryMonths(Number(e.target.value))}
            >
              {[6, 12, 24, 60].map((m) => <option key={m} value={m}>{m} maanden</option>)}
            </select>
          </div>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Uit het saldo dat de bank zelf per transactie meestuurt — dus gelijk aan je afschrift.
            Een rekening zonder mutaties houdt zijn laatst bekende stand vast.
          </p>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={history.periods.map((label, index) => ({
              label,
              Totaal: history.total[index],
              ...Object.fromEntries(history.series.map((s) => [s.label, s.values[index]])),
            }))}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="label" fontSize={11} />
              <YAxis fontSize={11} tickFormatter={axisMoney} />
              <Tooltip formatter={(v) => money(v)} />
              <Line type="monotone" dataKey="Totaal" stroke="#0ea5e9" strokeWidth={2} dot={false} />
              {history.series.map((s, index) => (
                <Line
                  key={s.account_id}
                  type="monotone"
                  dataKey={s.label}
                  stroke={["#94a3b8", "#a78bfa", "#fbbf24", "#34d399", "#fb7185"][index % 5]}
                  strokeWidth={1}
                  dot={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </section>
      )}

      <section className="card mt-6">
        <h3 className="mb-1 font-semibold">Eigen rekening toevoegen zonder import</h3>
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
          Heb je een rekening waarvan je geen CSV importeert — een gezamenlijke rekening bijvoorbeeld? Geld
          dat je daarheen overmaakt telt nu als uitgave. Geef het rekeningnummer hier op, dan worden die
          overboekingen herkend als intern (met de melding dat de andere kant ontbreekt).
        </p>
        <AddAccount onDone={(message) => { setNotice(message); load(); }} onError={setError} />
      </section>

      <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
        Zet een rekening op <strong>Spaarrekening</strong> om geld dat je erheen overmaakt als gespaard te
        laten tellen in plaats van als uitgave. Overboekingen tussen je eigen rekeningen blijven in beide
        rekeningen staan — ze tellen alleen niet mee in het huishoudtotaal.
      </p>
    </>
  );
}
