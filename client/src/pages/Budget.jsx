import { useEffect, useRef, useState } from "react";
import {
  FiDownload,
  FiEdit3,
  FiPlus,
  FiTrash2,
  FiX,
  FiLock,
  FiChevronDown,
} from "react-icons/fi";
import { read } from "../store";
import { write } from "../api";
import { dateKey, displayDate, daySummary } from "./production.js";
import {
  minorUnits,
  totals,
  expenseCSV,
  dayLabel,
  categories,
  currencies,
} from "./ledger";
import "./budget.css";

const blank = { currency: "INR", limit: 0, allocations: {}, expenses: [] };
const amountInput = (name, value, required = false) => (
  <input
    name={name}
    inputMode="decimal"
    required={required}
    defaultValue={value ? (value / 100).toFixed(2) : ""}
    placeholder="0.00"
  />
);
function calculatePlan(form) {
  const allocations = Object.fromEntries(
    categories.map((key) => [key, minorUnits(form.get(key), true)]),
  );
  const limit = Object.values(allocations).reduce(
    (sum, amount) => sum + amount,
    minorUnits(form.get("reserve"), true),
  );
  if (limit > 1e12)
    throw new Error("Total budget cannot exceed 10,000,000,000.");
  return { allocations, limit };
}

function Entry({ item, data, days, save, close }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const plan = item === "plan";
  const [total, setTotal] = useState(data.limit);
  const reserve =
    data.limit - Object.values(data.allocations).reduce((a, b) => a + b, 0);
  function updateTotal(event) {
    try {
      setTotal(calculatePlan(new FormData(event.currentTarget)).limit);
      report("");
    } catch {
      setTotal(null);
    }
  }
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    try {
      let next;
      if (plan) {
        const { limit, allocations } = calculatePlan(form);
        if (!limit)
          throw new Error("Enter at least one allocation or reserve amount.");
        next = {
          ...data,
          limit,
          allocations,
          currency: form.get("currency") || data.currency,
        };
      } else if (event.nativeEvent.submitter?.value === "delete") {
        if (
          !window.confirm(
            "Delete “" + item.description + "” from the expense ledger?",
          )
        )
          return;
        next = {
          ...data,
          expenses: data.expenses.filter((e) => e.id !== item.id),
        };
      } else {
        const description = form.get("description").trim();
        if (!description) throw new Error("Enter a description.");
        const row = {
          id: item.id || crypto.randomUUID(),
          description,
          category: form.get("category"),
          amount: minorUnits(form.get("amount")),
          vendor: form.get("vendor").trim(),
          date: form.get("date"),
          dayId: form.get("dayId") || undefined,
          paid: form.get("status") === "paid",
        };
        next = {
          ...data,
          expenses: item.id
            ? data.expenses.map((e) => (e.id === item.id ? row : e))
            : [row, ...data.expenses],
        };
      }
      setBusy(true);
      await save(next);
      close();
    } catch (e) {
      setBusy(false);
      report(e.message);
    }
  }
  return (
    <dialog
      className="prep-dialog ledger-dialog"
      ref={dialog}
      aria-labelledby="entry-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit} onChange={plan ? updateTotal : undefined}>
        <header>
          <h2 id="entry-title">
            {plan ? "Project budget" : item.id ? "Edit expense" : "Add expense"}
          </h2>
          <button
            disabled={busy}
            aria-label="Close"
            type="button"
            onClick={close}
          >
            <FiX />
          </button>
        </header>
        <fieldset disabled={busy}>
          {plan ? (
            <>
              <div className="ledger-pair">
                <label className="prep-field">
                  Total budget
                  <input
                    readOnly
                    value={total === null ? "" : (total / 100).toFixed(2)}
                  />
                </label>
                <label className="prep-field">
                  Currency
                  <select
                    name="currency"
                    defaultValue={data.currency}
                    disabled={!!data.expenses.length}
                  >
                    {currencies.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                The total updates as you type. Use the optional reserve for
                funds you haven’t assigned to a category.
                {!!data.expenses.length &&
                  " Currency is fixed while expenses exist."}
              </small>
              <div className="ledger-pair">
                {categories.map((c) => (
                  <label key={c} className="prep-field">
                    {c}
                    {amountInput(c, data.allocations[c])}
                  </label>
                ))}
                <label className="prep-field">
                  Unallocated reserve
                  {amountInput("reserve", reserve)}
                </label>
              </div>
            </>
          ) : (
            <>
              <label className="prep-field">
                Description
                <input
                  name="description"
                  required
                  maxLength={240}
                  defaultValue={item.description}
                />
              </label>
              <div className="ledger-pair">
                <label className="prep-field">
                  Amount ({data.currency})
                  {amountInput("amount", item.amount, true)}
                </label>
                <label className="prep-field">
                  Payment status
                  <select
                    name="status"
                    defaultValue={item.paid ? "paid" : "unpaid"}
                  >
                    <option value="unpaid">Unpaid</option>
                    <option value="paid">Settled</option>
                  </select>
                </label>
              </div>
              <label className="prep-field">
                Category
                <select
                  name="category"
                  required
                  defaultValue={item.category || ""}
                >
                  <option value="" disabled>
                    Choose category
                  </option>
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="prep-field">
                Vendor
                <input
                  name="vendor"
                  maxLength={120}
                  defaultValue={item.vendor}
                />
              </label>
              <label className="prep-field">
                Expense date
                <input
                  name="date"
                  type="date"
                  required
                  defaultValue={item.date || dateKey(new Date())}
                />
              </label>
              <label className="prep-field">
                Shoot day
                <select name="dayId" defaultValue={item.dayId || ""}>
                  <option value="">General expense</option>
                  {item.dayId && !days.some((d) => d.id === item.dayId) && (
                    <option value={item.dayId}>Removed shoot day</option>
                  )}
                  {days.map((d) => (
                    <option key={d.id} value={d.id}>
                      {displayDate(d.date)} · {d.meeting}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="gold" disabled={busy}>
            {busy ? "Saving…" : plan ? "Save budget" : "Save expense"}
          </button>
          {item.id && (
            <button
              className="prep-delete"
              formNoValidate
              value="delete"
              disabled={busy}
            >
              <FiTrash2 />
              Delete
            </button>
          )}
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export default function Budget({ project, days, episode }) {
  const key = "budget:" + project.id;
  const [data, setData] = useState(() => read(key, blank, episode?.id));
  const [item, edit] = useState(null);
  const [query, search] = useState("");
  const [category, choose] = useState("");
  const [status, filter] = useState("");
  const [byDay, group] = useState(false);
  const [expanded, expand] = useState("");
  const [savingId, setSavingId] = useState(null);
  const [paymentError, setPaymentError] = useState("");
  const { currency, limit, expenses, allocations } = data;
  const money =
    currency === "INR"
      ? new Intl.NumberFormat("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : new Intl.NumberFormat("en-GB", { style: "currency", currency });
  function fmt(n) {
    if (currency !== "INR") return money.format(n / 100);
    // Older system fonts can lack U+20B9. Keep the text for copying and speech.
    return (
      <bdi className="ledger-inr">
        {n < 0 ? "-" : ""}
        <i className="sr-only">₹</i>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 14 20">
          <path
            d="M1 1h12M1 6h12M4 1c7 0 7 10 0 10H2l8 8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
        {money.format(Math.abs(n) / 100)}
      </bdi>
    );
  }
  const { paid, due, total } = totals(expenses);
  const left = limit - total;
  const pct = limit ? Math.min(100, (total / limit) * 100) : 0;
  const ordered = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const visible = expenses
    .filter(
      (e) =>
        (!category || category === e.category) &&
        (!status || e.paid === (status === "paid")) &&
        [e.description, e.vendor, e.category, e.date, dayLabel(e, days)]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  async function save(next, keepFilters = false) {
    await write(key, next, episode?.id);
    setData(next);
    setPaymentError("");
    if (keepFilters) return;
    search("");
    choose("");
    filter("");
  }
  async function changePayment(categoryName, paid, expenseId) {
    if (savingId) return;
    setSavingId(categoryName);
    setPaymentError("");
    try {
      await save(
        {
          ...data,
          expenses: expenses.map((row) =>
            row.category === categoryName &&
            (!expenseId || row.id === expenseId)
              ? { ...row, paid }
              : row,
          ),
        },
        true,
      );
    } catch (error) {
      setPaymentError("Payment status was not saved. " + error.message);
    } finally {
      setSavingId(null);
    }
  }
  function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(["\uFEFF", expenseCSV(visible, currency, days)], {
        type: "text/csv;charset=utf-8",
      }),
    );
    link.download =
      project.name.replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 80) +
      (episode ? " episode " + (episode.number || "archive") : "") +
      " expenses.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return (
    <section className="prep production ledger">
      <div className="prep-intro">
        <div>
          <h1>Budget</h1>
          <p>
            <FiLock /> Only you can see this project’s finances.
          </p>
        </div>
        <div className="shoot-controls">
          <button
            className={limit ? "glass" : "gold"}
            disabled={!!savingId}
            onClick={() => edit("plan")}
          >
            <FiEdit3 />
            {limit ? "Edit budget" : "Set budget"}
          </button>
          {!!limit && (
            <button
              className="gold"
              disabled={!!savingId}
              onClick={() => edit({})}
            >
              <FiPlus />
              Add expense
            </button>
          )}
        </div>
      </div>
      {!limit ? (
        <p className="prep-empty">
          Set the production budget and choose a currency to start tracking
          expenses.
        </p>
      ) : (
        <>
          <section className="ledger-summary" aria-label="Budget overview">
            <div className="ledger-balance">
              <div>
                <p>{left < 0 ? "Over budget" : "Remaining"}</p>
                <strong className={left < 0 ? "over" : ""}>
                  {fmt(Math.abs(left))}
                </strong>
              </div>
              <div>
                <p>Budget · {currency}</p>
                <strong>{fmt(limit)}</strong>
              </div>
            </div>
            <div className="ledger-meter" aria-hidden="true">
              <i style={{ width: Math.min((paid / limit) * 100, 100) + "%" }} />
              <i
                style={{ width: Math.max(0, pct - (paid / limit) * 100) + "%" }}
              />
            </div>
            <div className="ledger-totals">
              <span>
                Settled <b>{fmt(paid)}</b>
              </span>
              <span>
                Unpaid <b>{fmt(due)}</b>
              </span>
              <span>
                Total costs <b>{fmt(total)}</b>
              </span>
            </div>
          </section>
          <div className="ledger-layout">
            <section className="ledger-book">
              <div className="shoot-bar">
                <h2>Expenses</h2>
                <button
                  disabled={!visible.length || !!savingId}
                  onClick={download}
                >
                  <FiDownload />
                  Export CSV
                </button>
              </div>
              {!!expenses.length && (
                <div className="ledger-filters">
                  <input
                    type="search"
                    placeholder="Search expenses"
                    aria-label="Search expenses"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  <select
                    aria-label="Filter category"
                    value={category}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">All categories</option>
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter payment"
                    value={status}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">All payments</option>
                    <option value="paid">Settled</option>
                    <option value="unpaid">Unpaid</option>
                  </select>
                </div>
              )}
              {!visible.length && (
                <p className="prep-empty">
                  {expenses.length
                    ? "No matching expenses."
                    : "No expenses recorded."}
                </p>
              )}
              {visible.map((e) => (
                <div key={e.id} className="ledger-line">
                  <button
                    className="ledger-edit"
                    disabled={!!savingId}
                    aria-label={"Edit " + e.description}
                    onClick={() => edit(e)}
                  >
                    <span>
                      <b>{e.description}</b>
                      <small>
                        {[e.vendor, e.category, displayDate(e.date)]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      {e.dayId && <small>Shoot · {dayLabel(e, days)}</small>}
                    </span>
                    <span>
                      <b>{fmt(e.amount)}</b>
                      <small className={e.paid ? "settled" : "due"}>
                        {e.paid ? "Settled" : "Unpaid"}
                      </small>
                    </span>
                    <FiEdit3 />
                  </button>
                </div>
              ))}
              {!!visible.length && (
                <p className="ledger-subtotal">
                  {visible.length} shown · {fmt(totals(visible).total)}
                </p>
              )}
            </section>
            <aside>
              <div className="ledger-tabs">
                <button aria-pressed={!byDay} onClick={() => group(false)}>
                  Categories
                </button>
                <button aria-pressed={byDay} onClick={() => group(true)}>
                  Shoot days
                </button>
              </div>
              {paymentError && <p role="alert">{paymentError}</p>}
              {byDay ? (
                <>
                  {ordered.map((day) => (
                    <div className="ledger-split" key={day.id}>
                      <div>
                        <b>{displayDate(day.date)}</b>
                        <strong>
                          {fmt(
                            totals(expenses.filter((e) => e.dayId === day.id))
                              .total,
                          )}
                        </strong>
                      </div>
                      <small>{daySummary(day)}</small>
                    </div>
                  ))}
                  <div className="ledger-split">
                    <div>
                      General expenses
                      <strong>
                        {fmt(totals(expenses.filter((e) => !e.dayId)).total)}
                      </strong>
                    </div>
                  </div>
                  {expenses.some(
                    (e) => e.dayId && !days.some((d) => d.id === e.dayId),
                  ) && (
                    <div className="ledger-split">
                      <div>
                        Removed shoot days
                        <strong>
                          {fmt(
                            totals(
                              expenses.filter(
                                (e) =>
                                  e.dayId &&
                                  !days.some((d) => d.id === e.dayId),
                              ),
                            ).total,
                          )}
                        </strong>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>
                    Unallocated ·{" "}
                    {fmt(
                      limit -
                        Object.values(allocations).reduce((a, b) => a + b, 0),
                    )}
                  </p>
                  {categories.map((c) => {
                    const entries = expenses.filter((e) => e.category === c);
                    const {
                      total: spent,
                      paid: settled,
                      due: unpaid,
                    } = totals(entries);
                    const open = expanded === c;
                    const payment = unpaid
                      ? settled
                        ? "mixed"
                        : "unpaid"
                      : "paid";
                    const cap = allocations[c];
                    if (!spent && !cap) return null;
                    return (
                      <div className="ledger-split ledger-category" key={c}>
                        <button
                          className="category-toggle"
                          aria-label={c}
                          aria-expanded={open}
                          onClick={() => expand(open ? "" : c)}
                        >
                          <span>
                            <b>{c}</b>
                            <strong>{fmt(spent)}</strong>
                            <FiChevronDown />
                          </span>
                          <small>
                            {cap ? <>Allocated {fmt(cap)}</> : "No allocation"}
                          </small>
                          {!!cap && spent > cap && (
                            <small className="over">
                              {fmt(spent - cap)} over allocation
                            </small>
                          )}
                        </button>
                        {open && (
                          <section
                            className="category-payments"
                            aria-label={c + " payments"}
                          >
                            {entries.length ? (
                              <>
                                <label>
                                  {entries.length > 1
                                    ? "All " + entries.length + " payments"
                                    : "Payment status"}
                                  <select
                                    aria-label={"Payment status for " + c}
                                    disabled={!!savingId}
                                    value={payment}
                                    className={unpaid ? "due" : "settled"}
                                    onChange={(event) =>
                                      changePayment(
                                        c,
                                        event.target.value === "paid",
                                      )
                                    }
                                  >
                                    {payment === "mixed" && (
                                      <option value="mixed" disabled>
                                        Partly settled
                                      </option>
                                    )}
                                    <option value="unpaid">Unpaid</option>
                                    <option value="paid">Settled</option>
                                  </select>
                                </label>
                                <small role="status">
                                  {savingId === c ? (
                                    "Saving…"
                                  ) : (
                                    <>
                                      Settled {fmt(settled)} · Unpaid{" "}
                                      {fmt(unpaid)}
                                    </>
                                  )}
                                </small>
                                {entries.map((entry) => (
                                  <label key={entry.id}>
                                    <span>
                                      {entry.description}
                                      <small>
                                        {fmt(entry.amount)} ·{" "}
                                        {displayDate(entry.date)}
                                      </small>
                                    </span>
                                    {entries.length > 1 && (
                                      <select
                                        aria-label={
                                          "Payment status for " +
                                          entry.description
                                        }
                                        disabled={!!savingId}
                                        value={entry.paid ? "paid" : "unpaid"}
                                        className={
                                          entry.paid ? "settled" : "due"
                                        }
                                        onChange={(event) =>
                                          changePayment(
                                            c,
                                            event.target.value === "paid",
                                            entry.id,
                                          )
                                        }
                                      >
                                        <option value="unpaid">Unpaid</option>
                                        <option value="paid">Settled</option>
                                      </select>
                                    )}
                                  </label>
                                ))}
                              </>
                            ) : (
                              <small>No expenses recorded yet.</small>
                            )}
                            <button
                              disabled={!!savingId}
                              onClick={() => edit({ category: c })}
                            >
                              + Add expense
                            </button>
                            {!entries.length && (
                              <button
                                disabled={!!savingId}
                                onClick={() =>
                                  edit({
                                    category: c,
                                    description: c + " payment",
                                    amount: cap,
                                    paid: true,
                                  })
                                }
                              >
                                Record settlement
                              </button>
                            )}
                          </section>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </aside>
          </div>
        </>
      )}
      {item && (
        <Entry
          {...{ data, item, save }}
          days={ordered}
          close={() => edit(null)}
        />
      )}
    </section>
  );
}
