import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

export type ConnectionConfig = { url: string; key: string };
export type Customer = {
  id: string;
  name: string;
  email: string;
  phone: string;
  companyName: string;
  address: string;
  notes: string;
};
export type Invoice = {
  id: string;
  number: string;
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  subtotal: number;
  tax: number;
  total: number;
  currency: string;
  description: string;
  status: string;
  paidAmount: number;
  documentPath?: string;
};
export type Expense = {
  id: string;
  amount: number;
  currency: string;
  category: string;
  description: string;
  date: string;
  receiptPath?: string;
};
export type Payment = {
  id: string;
  invoiceId: string;
  amount: number;
  date: string;
  method: string;
  currency?: string;
};
export type Store = {
  business: { id?: string; name: string; owner: string; currency: string; language: string };
  customers: Customer[];
  invoices: Invoice[];
  expenses: Expense[];
  payments: Payment[];
};

declare const __INVOICEIQ_SUPABASE_CONFIG__:
  | ConnectionConfig
  | null
  | undefined;

const CONNECTION_KEY = "invoiceiq-connect";
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);
const supabaseRuntime = globalThis as typeof globalThis & {
  __invoiceiqSupabaseClient?: SupabaseClient;
  __invoiceiqSupabaseFingerprint?: string;
};

export function getManagedConnectionConfig(): ConnectionConfig | null {
  try {
    if (typeof __INVOICEIQ_SUPABASE_CONFIG__ === "undefined") return null;
    const config = __INVOICEIQ_SUPABASE_CONFIG__;
    if (!config || !config.url?.trim() || !config.key?.trim()) return null;
    return { url: config.url.trim(), key: config.key.trim() };
  } catch {
    return null;
  }
}

export function readConnectionConfig(): ConnectionConfig | null {
  const managedConfig = getManagedConnectionConfig();
  if (managedConfig) return managedConfig;
  try {
    const value = JSON.parse(localStorage.getItem(CONNECTION_KEY) || "null") as
      | Partial<ConnectionConfig>
      | null;
    if (!value?.url || !value.key) return null;
    return { url: value.url, key: value.key };
  } catch {
    return null;
  }
}

export function saveConnectionConfig(config: ConnectionConfig): void {
  const managedConfig = getManagedConnectionConfig();
  if (
    !managedConfig ||
    managedConfig.url !== config.url ||
    managedConfig.key !== config.key
  ) {
    localStorage.setItem(CONNECTION_KEY, JSON.stringify(config));
  }
  let fingerprint = "";
  try {
    fingerprint = `${new URL(config.url).origin}:${config.key}`;
  } catch {
    // Invalid values are still stored for the form to report to the user.
  }
  if (
    fingerprint &&
    supabaseRuntime.__invoiceiqSupabaseFingerprint === fingerprint
  ) {
    return;
  }
  supabaseRuntime.__invoiceiqSupabaseClient = undefined;
  supabaseRuntime.__invoiceiqSupabaseFingerprint = "";
}

export function getSupabaseClient(config = readConnectionConfig()): SupabaseClient | null {
  if (!config) return null;
  try {
    const url = new URL(config.url);
    if (url.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname)) {
      return null;
    }
    const fingerprint = `${url.origin}:${config.key}`;
    if (
      supabaseRuntime.__invoiceiqSupabaseClient &&
      supabaseRuntime.__invoiceiqSupabaseFingerprint === fingerprint
    ) {
      return supabaseRuntime.__invoiceiqSupabaseClient;
    }
    const client = createClient(url.origin, config.key, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        storageKey: `invoiceiq-auth-${url.hostname}`,
      },
    });
    supabaseRuntime.__invoiceiqSupabaseClient = client;
    supabaseRuntime.__invoiceiqSupabaseFingerprint = fingerprint;
    return client;
  } catch {
    return null;
  }
}

export async function getSessionContext() {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) return null;
  return {
    supabase,
    user: data.session.user,
    session: data.session,
    config: readConnectionConfig()!,
  };
}

const number = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const text = (value: unknown) => (typeof value === "string" ? value : "");
const today = () => new Date().toISOString().slice(0, 10);

function paymentMethodFromDb(value: string): string {
  return ({ bank_transfer: "Bank transfer", cash: "Cash", card: "Card", other: "Other" })[value] || "Other";
}

function expenseCategoryFromDb(value: string): string {
  return (
    {
      salaries: "Salaries",
      rent: "Rent",
      marketing: "Marketing",
      transportation: "Transportation",
      software: "Software",
      utilities: "Utilities",
      other: "Other",
    }[value] || "Other"
  );
}

function expenseCategoryToDb(value: string): string {
  const key = value.toLowerCase();
  if (key === "salaries" || key === "rent" || key === "marketing" || key === "utilities") return key;
  if (key === "travel" || key === "transportation") return "transportation";
  if (key === "software" || key === "software and subscriptions") return "software";
  return "other";
}

function invoiceStatusFromDb(status: string, total: number, paid: number, dueDate: string): string {
  if (total > 0 && paid >= total - 0.001) return "Paid";
  if (paid > 0) return "Partially paid";
  if (status === "draft") return "Draft";
  if (dueDate && dueDate < today()) return "Overdue";
  return status === "unpaid" ? "Sent" : status.charAt(0).toUpperCase() + status.slice(1);
}

export async function loadRemoteStore(supabase: SupabaseClient, user: User): Promise<Store | null> {
  const profileResult = await supabase
    .from("profiles")
    .select("full_name, preferred_language")
    .eq("id", user.id)
    .maybeSingle();
  if (profileResult.error) throw profileResult.error;

  const { data: businessRow, error: businessError } = await supabase
    .from("businesses")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (businessError) throw businessError;
  if (!businessRow) return null;

  const businessId = businessRow.id as string;
  const [customerResult, invoiceResult, paymentResult, expenseResult] = await Promise.all([
    supabase.from("customers").select("*").eq("business_id", businessId).order("name"),
    supabase.from("invoices").select("*").eq("business_id", businessId).order("created_at", { ascending: false }),
    supabase.from("payments").select("*").eq("business_id", businessId).order("payment_date", { ascending: false }),
    supabase.from("expenses").select("*").eq("business_id", businessId).order("expense_date", { ascending: false }),
  ]);
  for (const result of [customerResult, invoiceResult, paymentResult, expenseResult]) {
    if (result.error) throw result.error;
  }

  const currencyByInvoice = new Map(
    (invoiceResult.data || []).map((row) => [text(row.id), text(row.currency) || "KWD"]),
  );
  const payments: Payment[] = (paymentResult.data || []).map((row) => ({
    id: text(row.id),
    invoiceId: text(row.invoice_id),
    amount: number(row.amount),
    date: text(row.payment_date),
    method: paymentMethodFromDb(text(row.method)),
    currency: currencyByInvoice.get(text(row.invoice_id)) || text(businessRow.default_currency) || "KWD",
  }));
  const paidByInvoice = new Map<string, number>();
  for (const payment of payments) {
    paidByInvoice.set(payment.invoiceId, (paidByInvoice.get(payment.invoiceId) || 0) + payment.amount);
  }
  const invoices: Invoice[] = (invoiceResult.data || []).map((row) => {
    const total = number(row.total);
    const paidAmount = paidByInvoice.get(text(row.id)) || 0;
    const dueDate = text(row.due_date);
    return {
      id: text(row.id),
      number: text(row.invoice_number),
      customerId: text(row.customer_id),
      invoiceDate: text(row.invoice_date),
      dueDate,
      subtotal: number(row.subtotal),
      tax: number(row.tax),
      total,
      currency: text(row.currency) || "KWD",
      description: text(row.description),
      status: invoiceStatusFromDb(text(row.status), total, paidAmount, dueDate),
      paidAmount,
      documentPath: text(row.document_path) || undefined,
    };
  });

  const ownerName =
    text(profileResult.data?.full_name) ||
    text(user.user_metadata?.full_name) ||
    text(user.email).split("@")[0] ||
    "Workspace owner";
  return {
    business: {
      id: businessId,
      name: text(businessRow.name),
      owner: ownerName,
      currency: text(businessRow.default_currency) || "KWD",
      language: text(profileResult.data?.preferred_language) === "ar" ? "ar" : "en",
    },
    customers: (customerResult.data || []).map((row) => ({
      id: text(row.id),
      name: text(row.name),
      email: text(row.email),
      phone: text(row.phone),
      companyName: text(row.company_name),
      address: text(row.address),
      notes: text(row.notes),
    })),
    invoices,
    expenses: (expenseResult.data || []).map((row) => ({
      id: text(row.id),
      amount: number(row.amount),
      currency: text(row.currency) || "KWD",
      category: expenseCategoryFromDb(text(row.category)),
      description: text(row.description),
      date: text(row.expense_date),
      receiptPath: text(row.receipt_path) || undefined,
    })),
    payments,
  };
}

async function uploadFile(
  supabase: SupabaseClient,
  businessId: string,
  folder: "invoices" | "receipts",
  file: File,
): Promise<string> {
  if (!ACCEPTED_TYPES.has(file.type)) throw new Error("Choose a PDF, JPEG, or PNG file.");
  if (file.size > MAX_FILE_SIZE) throw new Error("Files must be 10 MB or smaller.");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "document";
  const path = `${businessId}/${folder}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage.from("invoice-documents").upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export async function saveCustomer(
  supabase: SupabaseClient,
  businessId: string,
  customer: Partial<Customer> & { id?: string },
) {
  const record = {
    ...(customer.id ? { id: customer.id } : {}),
    business_id: businessId,
    name: customer.name?.trim() || "",
    email: customer.email?.trim() || null,
    phone: customer.phone?.trim() || null,
    company_name: customer.companyName?.trim() || null,
    address: customer.address?.trim() || null,
    notes: customer.notes?.trim() || null,
  };
  const { error } = await supabase.from("customers").upsert(record).select().single();
  if (error) throw error;
}

export async function saveInvoice(
  supabase: SupabaseClient,
  businessId: string,
  form: Record<string, unknown>,
  file?: File | null,
) {
  const customerEmail = text(form.customerEmail);
  let customerId = typeof form.customerId === "string" ? form.customerId : "";
  if (!customerId && typeof form.customer === "string" && form.customer.trim()) {
    const { data: existing, error: lookupError } = await supabase
      .from("customers")
      .select("id,name,email")
      .eq("business_id", businessId)
      .ilike("name", form.customer.trim())
      .limit(1)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) {
      customerId = existing.id;
      if (!text(existing.email) && customerEmail) {
        const { error: customerEmailError } = await supabase
          .from("customers")
          .update({ email: customerEmail })
          .eq("business_id", businessId)
          .eq("id", customerId);
        if (customerEmailError) throw customerEmailError;
      }
    }
    else {
      const { data: created, error: createError } = await supabase
        .from("customers")
        .insert({
          business_id: businessId,
          name: form.customer.trim(),
          email: customerEmail || null,
        })
        .select("id")
        .single();
      if (createError) throw createError;
      customerId = created.id;
    }
  }

  let documentPath = typeof form.documentPath === "string" ? form.documentPath : null;
  if (file) documentPath = await uploadFile(supabase, businessId, "invoices", file);
  const total =
    form.total != null && String(form.total).trim() !== ""
      ? number(form.total)
      : number(form.subtotal) + number(form.tax);
  const status = text(form.status).toLowerCase();
  const mappedStatus = status === "draft" ? "draft" : status === "paid" ? "unpaid" : "sent";
  const record = {
    ...(typeof form.id === "string" ? { id: form.id } : { id: crypto.randomUUID() }),
    business_id: businessId,
    customer_id: customerId || null,
    invoice_number: text(form.number) || `INV-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    invoice_date: text(form.invoiceDate) || today(),
    due_date: text(form.dueDate) || null,
    subtotal: number(form.subtotal),
    tax: number(form.tax),
    total,
    currency: (text(form.currency) || "KWD").toUpperCase(),
    description: text(form.description),
    status: mappedStatus,
    document_path: documentPath,
  };
  const { error } = await supabase.from("invoices").upsert(record).select().single();
  if (error) throw error;
  const { error: clearItemsError } = await supabase
    .from("invoice_items")
    .delete()
    .eq("business_id", businessId)
    .eq("invoice_id", record.id);
  if (clearItemsError) throw clearItemsError;
  const { error: itemError } = await supabase.from("invoice_items").insert({
    business_id: businessId,
    invoice_id: record.id,
    description: text(form.description) || "Invoice item",
    quantity: 1,
    unit_price: number(form.subtotal),
    amount: number(form.subtotal),
  });
  if (itemError) throw itemError;
}

export async function recordPayment(
  supabase: SupabaseClient,
  businessId: string,
  invoice: Invoice,
  amount: number,
  method: string,
) {
  const remaining = Math.max(0, invoice.total - invoice.paidAmount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > remaining + 0.001) {
    throw new Error("Payment must be greater than zero and no more than the remaining balance.");
  }
  const normalizedMethod = method.toLowerCase();
  const mappedMethod =
    normalizedMethod.includes("bank") ? "bank_transfer" :
      normalizedMethod === "cash" ? "cash" :
        normalizedMethod === "card" || normalizedMethod === "knet" ? "card" : "other";
  const { error } = await supabase.from("payments").insert({
    business_id: businessId,
    invoice_id: invoice.id,
    amount,
    payment_date: today(),
    method: mappedMethod,
  });
  if (error) throw error;
}

export async function saveReminder(
  supabase: SupabaseClient,
  businessId: string,
  invoiceId: string,
  body: string,
  language: string,
) {
  const { error } = await supabase.from("reminders").insert({
    business_id: businessId,
    invoice_id: invoiceId,
    body,
    language: language === "ar" ? "ar" : "en",
    sent_at: null,
  });
  if (error) throw error;
}

export async function saveExpense(
  supabase: SupabaseClient,
  businessId: string,
  form: Record<string, unknown>,
  file?: File | null,
) {
  let receiptPath = typeof form.receiptPath === "string" ? form.receiptPath : null;
  if (file) receiptPath = await uploadFile(supabase, businessId, "receipts", file);
  const record = {
    ...(typeof form.id === "string" ? { id: form.id } : { id: crypto.randomUUID() }),
    business_id: businessId,
    amount: number(form.amount),
    currency: text(form.currency) || "KWD",
    category: expenseCategoryToDb(text(form.category)),
    description: text(form.description),
    expense_date: text(form.date) || today(),
    receipt_path: receiptPath,
  };
  const { error } = await supabase.from("expenses").upsert(record).select().single();
  if (error) throw error;
}

export async function deleteOwnedRecord(
  supabase: SupabaseClient,
  table: "invoices" | "customers" | "expenses",
  id: string,
) {
  let filePath: string | null = null;
  if (table === "invoices") {
    const { data, error: lookupError } = await supabase
      .from("invoices")
      .select("document_path")
      .eq("id", id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    filePath = typeof data?.document_path === "string" ? data.document_path : null;
  } else if (table === "expenses") {
    const { data, error: lookupError } = await supabase
      .from("expenses")
      .select("receipt_path")
      .eq("id", id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    filePath = typeof data?.receipt_path === "string" ? data.receipt_path : null;
  }
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) throw error;
  if (filePath) {
    const { error: storageError } = await supabase.storage.from("invoice-documents").remove([filePath]);
    if (storageError) throw new Error(`Record deleted, but its stored file could not be removed: ${storageError.message}`);
  }
}

export async function updateBusiness(
  supabase: SupabaseClient,
  store: Store,
  user: User,
) {
  if (!store.business.id) return;
  const { error } = await supabase
    .from("businesses")
    .update({ name: store.business.name, default_currency: store.business.currency })
    .eq("id", store.business.id)
    .eq("owner_id", user.id);
  if (error) throw error;
  const { error: profileError } = await supabase
    .from("profiles")
    .upsert({
      id: user.id,
      full_name: store.business.owner,
      preferred_language: store.business.language,
    });
  if (profileError) throw profileError;
}

export async function createBusiness(
  supabase: SupabaseClient,
  user: User,
  form: { name: string; owner: string; currency: string; language?: string },
) {
  const { error: profileError } = await supabase.from("profiles").upsert({
    id: user.id,
    full_name: form.owner,
    preferred_language: form.language === "ar" ? "ar" : "en",
  });
  if (profileError) throw profileError;
  const { data, error } = await supabase
    .from("businesses")
    .insert({ owner_id: user.id, name: form.name, default_currency: form.currency })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}
