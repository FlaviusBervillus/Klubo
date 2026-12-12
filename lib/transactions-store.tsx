"use client"

import { createContext, useContext, useEffect, useState } from "react"

import type {
  Category,
  PaymentMethod,
  Transaction,
  TransactionStatus,
  TransactionType,
} from "@/lib/mock-data"
import type { DbTransaction } from "@/types/electron"

function api() {
  return typeof window !== "undefined" ? window.electronAPI : undefined
}

function rowToTransaction(row: DbTransaction): Transaction {
  return {
    id: row.id,
    date: row.date,
    description: row.description,
    member: row.member,
    linkedClientId: row.linked_client_id ?? null,
    linkedPayerId: row.linked_payer_id ?? null,
    invoiceNumber: row.invoice_number ?? null,
    method: row.method as PaymentMethod,
    category: (row.category ?? "Non catégorisé") as Category,
    type: row.type as TransactionType,
    amount: row.amount,
    status: row.status as TransactionStatus,
    stripe: row.stripe_charge_id
      ? {
          paymentIntentId: row.stripe_payment_intent_id ?? "",
          chargeId: row.stripe_charge_id,
          fee: row.stripe_fee ?? 0,
          net: row.stripe_net ?? 0,
          raw: row.stripe_raw_json ? JSON.parse(row.stripe_raw_json) : {},
        }
      : undefined,
    justificatif: row.justificatif_type
      ? {
          type: row.justificatif_type as "pdf" | "image",
          name: row.justificatif_name ?? "",
        }
      : undefined,
  }
}

export interface NewTransaction {
  [key: string]: unknown
  date: string
  description: string
  member: string | null
  method: PaymentMethod
  category: Category
  type: TransactionType
  amount: number
  status: TransactionStatus
  /** Repris tels quels dans l'aperçu de facturation (voir receipts:prepare) au lieu de qté 1 ×
   * montant total — ex. 0,5 jour à 20 €, voir components/add-transaction-dialog.tsx. */
  quantity?: number | null
  unitPrice?: number | null
}

const TransactionsContext = createContext<{
  transactions: Transaction[]
  loaded: boolean
  available: boolean
  getTransaction: (id: string) => Transaction | undefined
  categorize: (id: string, category: Category) => Promise<void>
  updateMember: (id: string, member: string | null) => Promise<void>
  updateDescription: (id: string, description: string) => Promise<void>
  updateLinkedClient: (id: string, clientId: string | null) => Promise<void>
  updateLinkedPayer: (id: string, payerId: string | null) => Promise<void>
  addTransaction: (input: NewTransaction) => Promise<void>
  deleteTransaction: (id: string) => Promise<{ ok: true } | { ok: false; error?: string }>
  refresh: () => Promise<void>
} | null>(null)

export function TransactionsProvider({ children }: { children: React.ReactNode }) {
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loaded, setLoaded] = useState(false)
  const available = !!api()

  async function refresh() {
    const electronApi = api()
    if (!electronApi) {
      setLoaded(true)
      return
    }
    const rows = await electronApi.db.getTransactions()
    setTransactions(rows.map(rowToTransaction))
    setLoaded(true)
  }

  useEffect(() => {
    refresh()
  }, [])

  async function categorize(id: string, category: Category) {
    const electronApi = api()
    if (!electronApi) return
    await electronApi.db.updateTransaction(id, { category, status: "valide" })
    setTransactions((prev) =>
      prev.map((tx) => (tx.id === id ? { ...tx, category, status: "valide" } : tx)),
    )
  }

  async function updateMember(id: string, member: string | null) {
    const electronApi = api()
    if (!electronApi) return
    await electronApi.db.updateTransaction(id, { member })
    setTransactions((prev) =>
      prev.map((tx) => (tx.id === id ? { ...tx, member } : tx)),
    )
  }

  async function updateDescription(id: string, description: string) {
    const electronApi = api()
    if (!electronApi) return
    await electronApi.db.updateTransaction(id, { description })
    setTransactions((prev) =>
      prev.map((tx) => (tx.id === id ? { ...tx, description } : tx)),
    )
  }

  async function updateLinkedClient(id: string, clientId: string | null) {
    const electronApi = api()
    if (!electronApi) return
    await electronApi.db.updateTransaction(id, { linkedClientId: clientId })
    setTransactions((prev) =>
      prev.map((tx) => (tx.id === id ? { ...tx, linkedClientId: clientId } : tx)),
    )
  }

  async function updateLinkedPayer(id: string, payerId: string | null) {
    const electronApi = api()
    if (!electronApi) return
    await electronApi.db.updateTransaction(id, { linkedPayerId: payerId })
    setTransactions((prev) =>
      prev.map((tx) => (tx.id === id ? { ...tx, linkedPayerId: payerId } : tx)),
    )
  }

  async function addTransaction(input: NewTransaction) {
    const electronApi = api()
    if (!electronApi) return
    await electronApi.db.createTransaction(input)
    await refresh()
  }

  async function deleteTransaction(id: string): Promise<{ ok: true } | { ok: false; error?: string }> {
    const electronApi = api()
    if (!electronApi) return { ok: false }
    const result = await electronApi.db.deleteManualTransaction(id)
    if (result.ok) setTransactions((prev) => prev.filter((tx) => tx.id !== id))
    return result
  }

  function getTransaction(id: string) {
    return transactions.find((tx) => tx.id === id)
  }

  return (
    <TransactionsContext.Provider
      value={{
        transactions,
        loaded,
        available,
        getTransaction,
        categorize,
        updateMember,
        updateDescription,
        updateLinkedClient,
        updateLinkedPayer,
        addTransaction,
        deleteTransaction,
        refresh,
      }}
    >
      {children}
    </TransactionsContext.Provider>
  )
}

export function useTransactionsStore() {
  const ctx = useContext(TransactionsContext)
  if (!ctx) {
    throw new Error("useTransactionsStore must be used within a TransactionsProvider")
  }
  return ctx
}
