// domain/finance/catalog — Finance's fixed lists: currencies, categories, fee kinds, account
// types, investment and asset kinds. Data only.

// Currencies people here are likely to use. The ECB publishes rates for all but
// the ones marked manual; those need a rate entered in Money settings.
export const CURRENCIES = ["MYR", "SGD", "IDR", "USD", "EUR", "GBP", "AUD", "NZD", "JPY", "CNY", "HKD", "KRW", "THB", "PHP", "INR", "CAD", "CHF",
  "VND", "TWD", "AED", "SAR", "BND"];
export const MANUAL_ONLY = new Set(["VND", "TWD", "AED", "SAR", "BND"]);

// [emoji, name, group]  group: needs | wants | savings | income
export const DEFAULT_CATS = [
  ["🛒", "Groceries", "needs"], ["🏠", "Rent", "needs"], ["💡", "Bills", "needs"], ["🚌", "Transport", "needs"],
  ["💊", "Health", "needs"], ["🛡️", "Insurance", "needs"], ["🏦", "Loan", "needs"], ["📚", "Education", "needs"], ["🧸", "Kids", "needs"],
  ["🧾", "Fees & charges", "needs"], ["🏛️", "Tax", "needs"],
  ["🍔", "Food", "wants"], ["🎬", "Fun", "wants"], ["🛍️", "Shopping", "wants"], ["✈️", "Travel", "wants"], ["🎁", "Gifts", "wants"],
  ["💕", "Dates", "wants"], ["📱", "Subscriptions", "wants"], ["🤲", "Charity & zakat", "wants"], ["👨‍👩‍👧", "Family support", "needs"],
  ["🐷", "Savings", "savings"], ["📈", "Investment", "savings"], ["↔️", "Transfer", "wants"], ["📦", "Other", "wants"],
];
export const DEFAULT_INCOME = [["💰", "Salary", "income"], ["🎉", "Bonus", "income"], ["💸", "Side income", "income"], ["🏘️", "Rental", "income"],
  ["📈", "Dividends", "income"], ["🏦", "Interest", "income"], ["🎁", "Gift", "income"], ["↩️", "Refund", "income"], ["↔️", "Transfer", "income"], ["📦", "Other income", "income"]];

export const FEE_TYPES = [
  ["bank", "Bank / account fee"], ["card", "Card annual fee"], ["sst", "Service tax / GST / VAT on fees"], ["fx", "Currency conversion"],
  ["transfer", "Transfer / remittance fee"], ["atm", "ATM / cash withdrawal"], ["late", "Late payment / penalty"], ["interest", "Interest charged"],
  ["cash_advance", "Cash advance fee"], ["platform", "Platform / brokerage fee"], ["sales_charge", "Sales charge / load"], ["mgmt", "Management fee"],
  ["stamp", "Stamp duty"], ["legal", "Legal / notary fee"], ["processing", "Loan processing / early settlement"], ["other", "Other"],
];

export const ACCOUNT_TYPES = {
  bank: ["🏦", "Bank account", "asset", true], cash: ["💵", "Cash", "asset", true], ewallet: ["📲", "E-wallet", "asset", true],
  investment: ["📈", "Investment account", "asset", false], retirement: ["🧓", "Pension (EPF / CPF / BPJS)", "asset", false], property: ["🏡", "Property", "asset", false],
  card: ["💳", "Credit card", "liability", false], loan: ["🧾", "Loan", "liability", false], other: ["📦", "Other", "asset", false],
};

// ── investments ────────────────────────────────────────────────────────────
// [emoji, label, how it's usually tracked]. "units" = units × price (shares,
// ETFs, crypto); "value" = just money in, money out and what it's worth now
// (FD, EPF, a broker / fund-manager account, property).
export const ASSETS = {
  stock: ["📊", "Shares", "units"], etf: ["🧺", "ETF / index fund", "units"], fund: ["🏛️", "Unit trust / mutual fund", "units"],
  managed: ["🤝", "Broker / fund manager / robo account", "value"], fd: ["🏦", "Fixed deposit", "value"],
  pension: ["🧓", "EPF / CPF / pension / ASB", "value"], bond: ["📜", "Bond / sukuk", "value"], reit: ["🏢", "REIT", "units"],
  gold: ["🪙", "Gold", "units"], crypto: ["🪙", "Crypto", "units"], property: ["🏡", "Property", "value"],
  cash: ["💵", "Money market / cash fund", "value"], other: ["📦", "Other", "value"],
};

// ── things you own (home, car, land, jewellery…) ───────────────────────────
// [emoji, label, typical yearly change %]. Cars lose roughly 15% a year in
// Malaysia; homes and land have tended to gain a few % (they can also fall).
export const ASSET_TYPES = {
  home: ["🏡", "Home / property", 3], car: ["🚗", "Car", -15], motorbike: ["🏍️", "Motorbike", -15], land: ["🌳", "Land", 4],
  jewellery: ["💍", "Jewellery / watches", 0], electronics: ["💻", "Electronics / gadgets", -25], other: ["📦", "Something else", 0],
};

// Drawn icons for the categories (custom categories without one use their own emoji).
export const CATEGORY_ICON = {
  Groceries: "shop", Rent: "home", Bills: "bulb", Transport: "car", Health: "health", Insurance: "shield", Loan: "bank",
  Education: "school", Kids: "family", "Fees & charges": "fees", Tax: "receipt", Food: "food", Fun: "film", Shopping: "shop",
  Travel: "globe", Gifts: "gift", Dates: "heart", Subscriptions: "repeat", "Charity & zakat": "care", "Family support": "family",
  Savings: "coins", Investment: "trending", Transfer: "swap", Other: "more",
  Salary: "briefcase", Bonus: "sparkle", "Side income": "coin", Rental: "home", "Other income": "income", Refund: "undo", Dividends: "trending",
};
// Which accounts are "wallets" on the command header (everyday money and cards), in order.
export const WALLET_TYPES = ["cash", "bank", "ewallet", "card"];
