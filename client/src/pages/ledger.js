export const categories = [
  "Cast",
  "Crew",
  "Equipment",
  "Locations",
  "Art & wardrobe",
  "Travel",
  "Catering",
  "Post-production",
  "Other",
];
export const currencies = ["INR", "USD", "EUR", "GBP", "AUD", "CAD", "AED"];

export function minorUnits(input, allowZero = false) {
  const value = input.trim() || (allowZero ? "0" : "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(value))
    throw new Error("Enter amounts using digits and up to two decimal places.");
  const [whole, part = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  if (amount > 1e12 || (!allowZero && !amount))
    throw new Error("Enter an amount between 0.01 and 10,000,000,000.");
  return amount;
}

export function totals(expenses) {
  let paid = 0,
    due = 0;
  for (const e of expenses) {
    if (e.paid) paid += e.amount;
    else due += e.amount;
  }
  return { paid, due, total: paid + due };
}

export function dayLabel(expense, days) {
  if (!expense.dayId) return "General";
  return (
    days.find((day) => day.id === expense.dayId)?.date || "Removed shoot day"
  );
}

export function expenseCSV(expenses, currency, days) {
  const cell = (value) => {
    const safe = /^[\s\p{Cc}]*[=+@-]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return [
    [
      "Date",
      "Description",
      "Category",
      "Vendor",
      "Shoot day",
      "Status",
      "Currency",
      "Amount",
    ],
    ...expenses.map((e) => [
      e.date,
      e.description,
      e.category,
      e.vendor,
      dayLabel(e, days),
      e.paid ? "Settled" : "Unpaid",
      currency,
      (e.amount / 100).toFixed(2),
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
