const { contextBridge, ipcRenderer } = require("electron")

/**
 * Pont exposé au renderer. Toutes les opérations sensibles (Stripe, GoCardless,
 * Mega, base de données) transitent par IPC vers le process principal (Node) :
 * le renderer ne fait jamais lui-même de requête réseau vers un service tiers
 * ni d'accès disque direct.
 */
contextBridge.exposeInMainWorld("electronAPI", {
  db: {
    getUsers: () => ipcRenderer.invoke("db:getUsers"),
    countUsers: () => ipcRenderer.invoke("db:countUsers"),
    findUserByEmail: (email) => ipcRenderer.invoke("db:findUserByEmail", email),
    createUser: (user) => ipcRenderer.invoke("db:createUser", user),
    updateUser: (id, patch) => ipcRenderer.invoke("db:updateUser", id, patch),
    deleteUser: (id) => ipcRenderer.invoke("db:deleteUser", id),

    getClients: () => ipcRenderer.invoke("db:getClients"),
    createClient: (client) => ipcRenderer.invoke("db:createClient", client),
    updateClient: (id, patch) => ipcRenderer.invoke("db:updateClient", id, patch),
    deleteClient: (id) => ipcRenderer.invoke("db:deleteClient", id),
    mergeClients: (keepId, dropId) => ipcRenderer.invoke("db:mergeClients", keepId, dropId),

    getPayers: () => ipcRenderer.invoke("db:getPayers"),
    createPayer: (payer) => ipcRenderer.invoke("db:createPayer", payer),
    updatePayer: (id, patch) => ipcRenderer.invoke("db:updatePayer", id, patch),
    deletePayer: (id) => ipcRenderer.invoke("db:deletePayer", id),
    deletePayerCascade: (id) => ipcRenderer.invoke("db:deletePayerCascade", id),
    ensurePayerForClient: (clientId) => ipcRenderer.invoke("db:ensurePayerForClient", clientId),
    findOrCreatePayerByName: (firstName, lastName, isOrganization) =>
      ipcRenderer.invoke("db:findOrCreatePayerByName", firstName, lastName, isOrganization),
    analyzeExcelImport: () => ipcRenderer.invoke("clients:analyze-excel-import"),
    applyExcelImport: (items, decisions) =>
      ipcRenderer.invoke("clients:apply-excel-import", items, decisions),
    undoImportBatch: (batchId) => ipcRenderer.invoke("clients:undo-import", batchId),
    listImportBatches: () => ipcRenderer.invoke("clients:list-import-batches"),

    getFixedAssets: () => ipcRenderer.invoke("db:getFixedAssets"),
    createFixedAsset: (asset) => ipcRenderer.invoke("db:createFixedAsset", asset),
    updateFixedAsset: (id, patch) => ipcRenderer.invoke("db:updateFixedAsset", id, patch),
    deleteFixedAsset: (id) => ipcRenderer.invoke("db:deleteFixedAsset", id),

    getDebts: () => ipcRenderer.invoke("db:getDebts"),
    createDebt: (debt) => ipcRenderer.invoke("db:createDebt", debt),
    updateDebt: (id, patch) => ipcRenderer.invoke("db:updateDebt", id, patch),
    deleteDebt: (id) => ipcRenderer.invoke("db:deleteDebt", id),

    getCotisationPrices: () => ipcRenderer.invoke("db:getCotisationPrices"),
    setCotisationPrice: (courseType, price) =>
      ipcRenderer.invoke("db:setCotisationPrice", courseType, price),

    getEquipmentItems: () => ipcRenderer.invoke("db:getEquipmentItems"),
    createEquipmentItem: (item) => ipcRenderer.invoke("db:createEquipmentItem", item),
    updateEquipmentItem: (id, patch) => ipcRenderer.invoke("db:updateEquipmentItem", id, patch),
    deleteEquipmentItem: (id) => ipcRenderer.invoke("db:deleteEquipmentItem", id),

    getDisciplines: () => ipcRenderer.invoke("db:getDisciplines"),
    createDiscipline: (discipline) => ipcRenderer.invoke("db:createDiscipline", discipline),
    updateDiscipline: (id, patch) => ipcRenderer.invoke("db:updateDiscipline", id, patch),
    deleteDiscipline: (id) => ipcRenderer.invoke("db:deleteDiscipline", id),

    getQuotes: () => ipcRenderer.invoke("db:getQuotes"),
    createQuote: (quote) => ipcRenderer.invoke("db:createQuote", quote),
    updateQuote: (id, patch) => ipcRenderer.invoke("db:updateQuote", id, patch),
    deleteQuote: (id) => ipcRenderer.invoke("db:deleteQuote", id),

    getTransactions: () => ipcRenderer.invoke("db:getTransactions"),
    createTransaction: (tx) => ipcRenderer.invoke("db:createTransaction", tx),
    updateTransaction: (id, patch) => ipcRenderer.invoke("db:updateTransaction", id, patch),
    deleteManualTransaction: (id) => ipcRenderer.invoke("db:deleteManualTransaction", id),

    getBankTransactions: () => ipcRenderer.invoke("db:getBankTransactions"),

    getSettings: () => ipcRenderer.invoke("db:getSettings"),
    setSetting: (key, value) => ipcRenderer.invoke("db:setSetting", key, value),
    getSyncState: (provider) => ipcRenderer.invoke("db:getSyncState", provider),

    getSeasons: () => ipcRenderer.invoke("db:getSeasons"),
    createSeason: (season) => ipcRenderer.invoke("db:createSeason", season),
    updateSeason: (id, patch) => ipcRenderer.invoke("db:updateSeason", id, patch),
    deleteSeason: (id) => ipcRenderer.invoke("db:deleteSeason", id),
    deleteSeasonCascade: (id) => ipcRenderer.invoke("db:deleteSeasonCascade", id),
    getClientSeasonMap: (seasonId) => ipcRenderer.invoke("db:getClientSeasonMap", seasonId),
    setClientSeason: (clientId, seasonId, payload) =>
      ipcRenderer.invoke("db:setClientSeason", clientId, seasonId, payload),
    deleteClientSeason: (clientId, seasonId) =>
      ipcRenderer.invoke("db:deleteClientSeason", clientId, seasonId),
    resetSeasonClients: (seasonId) => ipcRenderer.invoke("db:resetSeasonClients", seasonId),
  },
  vault: {
    read: () => ipcRenderer.invoke("vault:read"),
    write: (payload) => ipcRenderer.invoke("vault:write", payload),
  },
  resetAppData: () => ipcRenderer.invoke("app:reset-data"),
  prepareReceipt: (transactionId, forcedClientId) =>
    ipcRenderer.invoke("receipts:prepare", transactionId, forcedClientId),
  renderReceiptPreview: (transactionId, overrides, forcedClientId) =>
    ipcRenderer.invoke("receipts:render-preview", transactionId, overrides, forcedClientId),
  downloadReceipt: (transactionId, overrides, forcedClientId) =>
    ipcRenderer.invoke("receipts:download", transactionId, overrides, forcedClientId),
  downloadReceiptsBulk: (items) => ipcRenderer.invoke("receipts:download-bulk", items),
  renderReceiptPreviewVirtual: (overrides) =>
    ipcRenderer.invoke("receipts:render-preview-virtual", overrides),
  downloadReceiptVirtual: (overrides) => ipcRenderer.invoke("receipts:download-virtual", overrides),
  downloadStripeInvoice: (transactionId) =>
    ipcRenderer.invoke("receipts:download-stripe-invoice", transactionId),
  renderQuotePreview: (quoteId) => ipcRenderer.invoke("quotes:render-preview", quoteId),
  downloadQuote: (quoteId) => ipcRenderer.invoke("quotes:download", quoteId),
  testStripeConnection: (secretKey) => ipcRenderer.invoke("stripe:test-connection", secretKey),
  syncStripe: (secretKey) => ipcRenderer.invoke("stripe:sync-all", secretKey),
  gocardless: {
    listInstitutions: (secretId, secretKey, country) =>
      ipcRenderer.invoke("gocardless:list-institutions", secretId, secretKey, country),
    startConsent: (secretId, secretKey, institutionId) =>
      ipcRenderer.invoke("gocardless:start-consent", secretId, secretKey, institutionId),
    completeSync: (secretId, secretKey, requisitionId) =>
      ipcRenderer.invoke("gocardless:complete-sync", secretId, secretKey, requisitionId),
    onCallback: (listener) => {
      const handler = (_event, requisitionId) => listener(requisitionId)
      ipcRenderer.on("gocardless:callback", handler)
      return () => ipcRenderer.removeListener("gocardless:callback", handler)
    },
  },
  mega: {
    backup: (email, password) => ipcRenderer.invoke("mega:backup", email, password),
    listBackups: (email, password) => ipcRenderer.invoke("mega:list-backups", email, password),
    restore: (email, password, fileId) =>
      ipcRenderer.invoke("mega:restore", email, password, fileId),
  },
  nas: {
    syncNow: () => ipcRenderer.invoke("nas:syncNow"),
    getStatus: () => ipcRenderer.invoke("nas:getStatus"),
    getConflicts: () => ipcRenderer.invoke("nas:getConflicts"),
    resolveConflict: (id, resolution) => ipcRenderer.invoke("nas:resolveConflict", id, resolution),
    getConfig: () => ipcRenderer.invoke("nas:getConfig"),
    setConfig: (config) => ipcRenderer.invoke("nas:setConfig", config),
    getDeviceId: () => ipcRenderer.invoke("nas:getDeviceId"),
    getDevices: () => ipcRenderer.invoke("nas:getDevices"),
    revokeDevice: (deviceId) => ipcRenderer.invoke("nas:revokeDevice", deviceId),
    onStatusChange: (listener) => {
      const handler = (_event, status) => listener(status)
      ipcRenderer.on("nas:status-changed", handler)
      return () => ipcRenderer.removeListener("nas:status-changed", handler)
    },
  },
})
