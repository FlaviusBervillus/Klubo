export {}

export interface DbUser {
  id: string
  name: string
  email: string
  role: string
  security_question: string | null
}

export interface ReceiptOverrides {
  payerId: string | null
  firstName: string
  lastName: string
  email: string
  address: string
  /** Quantité et prix unitaire affichés sur la ligne de la facture — modifiables pour les stages
   * (ex. 0,5 jour à 40 € tarif extérieur ou 5 € tarif club), indépendamment du montant réellement
   * encaissé (tx.amount), qui reste inchangé pour la comptabilité. */
  invoiceQty?: number | null
  invoiceUnitPrice?: number | null
}

export interface VirtualReceiptOverrides {
  firstName: string
  lastName: string
  email: string
  address: string
  description: string
}

export interface DbClient {
  id: string
  first_name: string
  last_name: string
  email: string
  address: string
  status: string
  method: string
  paid: number
  phone: string
  birth_date: string | null
  postal_code: string
  city: string
  payer_id: string | null
  board_role: string | null
  payer_relationship: string | null
}

export interface DbPayer {
  id: string
  stripe_customer_id: string | null
  first_name: string
  last_name: string
  email: string
  phone: string
  address: string
  postal_code: string
  city: string
  is_organization: number
}

export interface ImportPlanItem {
  rowIndex: number
  firstName: string
  lastName: string
  email: string
  phone: string
  address: string
  postalCode: string
  city: string
  birthDate: string | null
  category: string
  season: string
  courseType: string | null
  kind: "create" | "update"
  matchedClientId: string | null
  existingSnapshot: {
    firstName: string
    lastName: string
    email: string
    phone: string
    address: string
    postalCode: string
    city: string
    birthDate: string | null
    status: string
  } | null
  patch: Record<string, unknown> | null
  relatedClientId: string | null
  relatedClientName: string | null
  relatedPayerId: string | null
  relatedPayerName: string | null
  clusterRowIndexes: number[]
}

export interface ImportDecision {
  proceed?: boolean
  guardian?:
    | { type: "row"; rowIndex: number }
    | { type: "client"; clientId: string }
    | { type: "payer"; payerId: string }
    | null
}

export interface ImportBatch {
  id: string
  created_count: number
  updated_count: number
  skipped_count: number
  undone: number
  created_at: string
}

export interface DbFixedAsset {
  id: string
  label: string
  purchase_amount: number
  purchase_date: string
  depreciation_years: number
  disposed: number
  notes: string
}

export interface DbDebt {
  id: string
  label: string
  amount: number
  date: string
  due_date: string | null
  settled: number
  notes: string
}

export interface DbEquipmentItem {
  id: string
  label: string
  stock_quantity: number
  purchase_price: number
  sale_price: number
  notes: string
}

export interface DbDiscipline {
  id: string
  label: string
  price: number
}

export interface DbQuote {
  id: string
  number: string
  date: string
  title: string
  subtitle: string
  season_label: string
  emitter_lines: string
  recipient_lines: string
  info_title: string
  info_text: string
  prestation_title: string
  prestation_text: string
  items_json: string
  terms_title: string
  terms_text: string
  validity_text: string
  signature_left_label: string
  signature_right_label: string
  created_at: string
}

export interface DbTransaction {
  id: string
  date: string
  description: string
  member: string | null
  method: string
  category: string | null
  type: string
  amount: number
  status: string
  justificatif_type: string | null
  justificatif_name: string | null
  stripe_payment_intent_id: string | null
  stripe_charge_id: string | null
  stripe_fee: number | null
  stripe_net: number | null
  stripe_raw_json: string | null
  stripe_invoice_pdf_url: string | null
  linked_client_id: string | null
  linked_payer_id: string | null
  invoice_number: string | null
  quantity: number | null
  unit_price: number | null
}

export interface DbBankTransaction {
  id: string
  gocardless_account_id: string
  date: string
  description: string | null
  amount: number
  raw_json: string | null
}

export interface VaultRow {
  salt_b64: string
  iv_b64: string
  ciphertext_b64: string
}

export interface DbSeason {
  id: string
  label: string
  start_date: string
  end_date: string
}

declare global {
  interface Window {
    /** Exposé par electron/preload.js — absent dans la version web statique. */
    electronAPI?: {
      db: {
        getUsers: () => Promise<DbUser[]>
        countUsers: () => Promise<number>
        findUserByEmail: (
          email: string,
        ) => Promise<
          | (DbUser & { password_hash: string; security_answer_hash: string | null; totp_secret: string | null })
          | null
        >
        createUser: (user: Record<string, unknown>) => Promise<void>
        updateUser: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteUser: (id: string) => Promise<void>

        getClients: () => Promise<DbClient[]>
        createClient: (client: Record<string, unknown>) => Promise<void>
        updateClient: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteClient: (id: string) => Promise<void>
        mergeClients: (
          keepId: string,
          dropId: string,
        ) => Promise<
          | { ok: true; movedSeasons: number; movedTransactions: number }
          | { ok: false; error?: string }
        >

        getPayers: () => Promise<DbPayer[]>
        createPayer: (
          payer: Record<string, unknown>,
        ) => Promise<{ ok: true; id: string } | { ok: false; error?: string }>
        updatePayer: (id: string, patch: Record<string, unknown>) => Promise<void>
        deletePayer: (id: string) => Promise<void>
        deletePayerCascade: (id: string) => Promise<{ ok: true; deletedClients: number }>
        ensurePayerForClient: (clientId: string) => Promise<string | null>
        findOrCreatePayerByName: (
          firstName: string,
          lastName: string,
          isOrganization?: boolean,
        ) => Promise<string>

        analyzeExcelImport: () => Promise<
          | { ok: true; items: ImportPlanItem[] }
          | { ok: false; error?: string; canceled?: boolean }
        >
        applyExcelImport: (
          items: ImportPlanItem[],
          decisions: Record<number, ImportDecision>,
        ) => Promise<
          | { ok: true; batchId: string; created: number; updated: number; skipped: number; linked: number }
          | { ok: false; error?: string }
        >
        undoImportBatch: (batchId: string) => Promise<{ ok: true } | { ok: false; error?: string }>
        listImportBatches: () => Promise<ImportBatch[]>

        getFixedAssets: () => Promise<DbFixedAsset[]>
        createFixedAsset: (asset: Record<string, unknown>) => Promise<void>
        updateFixedAsset: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteFixedAsset: (id: string) => Promise<void>

        getDebts: () => Promise<DbDebt[]>
        createDebt: (debt: Record<string, unknown>) => Promise<void>
        updateDebt: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteDebt: (id: string) => Promise<void>

        getCotisationPrices: () => Promise<Record<string, number>>
        setCotisationPrice: (courseType: string, price: number) => Promise<void>

        getEquipmentItems: () => Promise<DbEquipmentItem[]>
        createEquipmentItem: (item: Record<string, unknown>) => Promise<void>
        updateEquipmentItem: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteEquipmentItem: (id: string) => Promise<void>

        getDisciplines: () => Promise<DbDiscipline[]>
        createDiscipline: (
          discipline: Record<string, unknown>,
        ) => Promise<{ ok: true } | { ok: false; error?: string }>
        updateDiscipline: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteDiscipline: (id: string) => Promise<void>

        getQuotes: () => Promise<DbQuote[]>
        createQuote: (quote: Record<string, unknown>) => Promise<{ ok: true; id: string }>
        updateQuote: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteQuote: (id: string) => Promise<void>

        getTransactions: () => Promise<DbTransaction[]>
        createTransaction: (tx: Record<string, unknown>) => Promise<void>
        updateTransaction: (id: string, patch: Record<string, unknown>) => Promise<void>
        deleteManualTransaction: (id: string) => Promise<{ ok: true } | { ok: false; error?: string }>

        getBankTransactions: () => Promise<DbBankTransaction[]>

        getSettings: () => Promise<Record<string, string>>
        setSetting: (key: string, value: string) => Promise<void>
        getSyncState: (
          provider: string,
        ) => Promise<{ cursor: string | null; last_synced_at: string } | null>

        getSeasons: () => Promise<DbSeason[]>
        createSeason: (season: { id?: string; label: string; startDate: string; endDate: string }) => Promise<void>
        updateSeason: (
          id: string,
          patch: Partial<{ label: string; startDate: string; endDate: string }>,
        ) => Promise<void>
        deleteSeason: (id: string) => Promise<void>
        deleteSeasonCascade: (id: string) => Promise<
          | { ok: true; deletedTransactions: number; deletedClients: number; deletedPayers: number }
          | { ok: false; error?: string }
        >
        getClientSeasonMap: (
          seasonId: string,
        ) => Promise<Record<string, { status: string; paid: boolean }>>
        setClientSeason: (
          clientId: string,
          seasonId: string,
          payload: { status: string; paid: boolean },
        ) => Promise<void>
        deleteClientSeason: (clientId: string, seasonId: string) => Promise<void>
        resetSeasonClients: (seasonId: string) => Promise<void>
      }
      vault: {
        read: () => Promise<VaultRow | null>
        write: (payload: VaultRow) => Promise<void>
      }
      resetAppData: () => Promise<void>
      prepareReceipt: (transactionId: string, forcedClientId?: string | null) => Promise<
        | {
            ok: true
            tx: {
              id: string
              description: string
              amount: number
              date: string
              method: string
              invoiceNumber: string | null
              quantity: number | null
              unitPrice: number | null
            }
            client: DbPayer | null
            stripeInvoicePdfUrl: string | null
          }
        | { ok: false; error?: string }
      >
      renderReceiptPreview: (
        transactionId: string,
        overrides?: ReceiptOverrides,
        forcedClientId?: string | null,
      ) => Promise<{ ok: true; html: string } | { ok: false; error?: string }>
      downloadReceipt: (
        transactionId: string,
        overrides?: ReceiptOverrides,
        forcedClientId?: string | null,
      ) => Promise<{ ok: true; path: string } | { ok: false; error?: string; canceled?: boolean }>
      downloadReceiptsBulk: (
        items: { transactionId: string; clientId: string; firstName: string; lastName: string }[],
      ) => Promise<
        | { ok: true; count: number; dir: string; errors: string[] }
        | { ok: false; error?: string; canceled?: boolean }
      >
      renderReceiptPreviewVirtual: (
        overrides: VirtualReceiptOverrides,
      ) => Promise<{ ok: true; html: string } | { ok: false; error?: string }>
      downloadReceiptVirtual: (
        overrides: VirtualReceiptOverrides,
      ) => Promise<{ ok: true; path: string } | { ok: false; error?: string; canceled?: boolean }>
      downloadStripeInvoice: (
        transactionId: string,
      ) => Promise<{ ok: true; path: string } | { ok: false; error?: string; canceled?: boolean }>
      renderQuotePreview: (
        quoteId: string,
      ) => Promise<{ ok: true; html: string } | { ok: false; error?: string }>
      downloadQuote: (
        quoteId: string,
      ) => Promise<{ ok: true; path: string } | { ok: false; error?: string; canceled?: boolean }>
      testStripeConnection: (secretKey: string) => Promise<
        | { ok: true; available: { amount: number; currency: string }[] }
        | { ok: false; error: string }
      >
      syncStripe: (secretKey: string) => Promise<
        | { ok: true; customers: number; charges: number; refunds: number; disputes: number; subscriptions: number }
        | { ok: false; error: string }
      >
      gocardless: {
        listInstitutions: (
          secretId: string,
          secretKey: string,
          country: string,
        ) => Promise<{ ok: true; institutions: { id: string; name: string }[] } | { ok: false; error: string }>
        startConsent: (
          secretId: string,
          secretKey: string,
          institutionId: string,
        ) => Promise<{ ok: true; requisitionId: string } | { ok: false; error: string }>
        completeSync: (
          secretId: string,
          secretKey: string,
          requisitionId: string,
        ) => Promise<{ ok: true; count: number } | { ok: false; error: string }>
        onCallback: (listener: (requisitionId: string) => void) => () => void
      }
      mega: {
        backup: (
          email: string,
          password: string,
        ) => Promise<{ ok: true; fileName: string; size: number } | { ok: false; error: string }>
        listBackups: (
          email: string,
          password: string,
        ) => Promise<
          | { ok: true; backups: { id: string; name: string; size: number; timestamp: number }[] }
          | { ok: false; error: string }
        >
        restore: (
          email: string,
          password: string,
          fileId: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
      }
      nas: {
        syncNow: () => Promise<{ ok: true; pendingConflicts: number } | { ok: false; error: string }>
        getStatus: () => Promise<NasSyncStatus>
        getConflicts: () => Promise<NasSyncConflict[]>
        resolveConflict: (
          id: string,
          resolution: "local" | "remote",
        ) => Promise<{ ok: true; pendingConflicts: number } | { ok: false; error: string }>
        getConfig: () => Promise<{ serverUrl: string; apiKey: string }>
        setConfig: (config: { serverUrl?: string; apiKey?: string }) => Promise<void>
        getDeviceId: () => Promise<string>
        getDevices: () => Promise<
          { ok: true; devices: NasSyncDevice[] } | { ok: false; error: string }
        >
        revokeDevice: (deviceId: string) => Promise<{ ok: true } | { ok: false; error: string }>
        onStatusChange: (listener: (status: NasSyncStatus) => void) => () => void
      }
    }
  }
}

export interface NasSyncDevice {
  id: string
  label: string
  createdAt: string
  lastSeenAt: string | null
  revokedAt: string | null
}

export interface NasSyncStatus {
  configured: boolean
  lastSyncedAt: string | null
  lastError: string | null
  pendingConflictsCount: number
  syncing: boolean
}

export interface NasSyncConflict {
  id: string
  table: string
  rowId: string
  // `null` quand ce côté du conflit est une suppression (voir electron/nas-sync.js).
  localPayload: Record<string, unknown> | null
  remotePayload: Record<string, unknown> | null
  detectedAt: string
}
