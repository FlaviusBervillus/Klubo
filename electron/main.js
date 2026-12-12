const { app, BrowserWindow, ipcMain, shell, dialog } = require("electron")
const path = require("path")
const fs = require("fs")
const https = require("https")
const crypto = require("crypto")
const { createStaticServer } = require("../scripts/static-server")
const db = require("./db")
const { stripeRequest } = require("./stripe-client")
const stripeSync = require("./stripe-sync")
const gocardlessSync = require("./gocardless-sync")
const megaSync = require("./mega-sync")
const { generateReceiptPdf, renderInvoiceHtml } = require("./invoice-pdf")
const { generateQuotePdf, renderQuoteHtml } = require("./quote-pdf")
const excelImport = require("./excel-import")
const { setupAutoUpdater } = require("./updater")
const nasSync = require("./nas-sync")

const PROTOCOL = "klubo"

// Sur macOS, un simple geste de défilement horizontal (swipe à deux doigts, par ex. en
// survolant un tableau large comme celui des clients) est interprété par Chromium comme un
// "retour en arrière" dans l'historique de navigation. Cette navigation est une vraie requête
// réseau vers l'URL précédente, pas un simple changement d'état côté React : si elle échoue
// (ancienne page détail, port different, etc.), Electron affiche une page d'erreur générique et
// l'historique devient incohérent avec ce que l'utilisateur voit à l'écran. On désactive donc ce
// geste, qui n'a aucune utilité dans une appli de bureau pilotée au clic.
app.commandLine.appendSwitch("disable-features", "OverscrollHistoryNavigation")

// Renommage de l'app ("Electron" -> "Klubo" dans le menu, le Dock, la barre de titre) : le
// dossier de données utilisateur reste explicitement pointé sur l'ancien nom ("my-project",
// utilisé avant ce renommage) pour ne pas perdre l'accès à la base SQLite déjà existante.
app.setName("Klubo")
app.setPath("userData", path.join(app.getPath("appData"), "my-project"))

let mainWindow = null

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "Klubo",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
  })
  mainWindow.loadURL(`http://127.0.0.1:${port}/`)
}

function handleProtocolUrl(url) {
  if (!mainWindow || !url) return
  try {
    const parsed = new URL(url)
    const requisitionId = parsed.searchParams.get("ref") || parsed.hostname
    mainWindow.webContents.send("gocardless:callback", requisitionId)
    mainWindow.focus()
  } catch {
    // URL de callback invalide — on ignore
  }
}

/* ---------- Enregistrement du schéma d'URL pour le retour de consentement GoCardless ---------- */
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])])
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on("second-instance", (_event, argv) => {
    const url = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`))
    if (url) handleProtocolUrl(url)
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

app.on("open-url", (event, url) => {
  event.preventDefault()
  handleProtocolUrl(url)
})

/* ---------- IPC : base de données ---------- */
ipcMain.handle("db:getUsers", () => db.getUsers())
ipcMain.handle("db:countUsers", () => db.countUsers())
ipcMain.handle("db:findUserByEmail", (_e, email) => db.findUserByEmail(email) ?? null)
ipcMain.handle("db:createUser", (_e, user) => {
  db.createUser({ ...user, id: user.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateUser", (_e, id, patch) => db.updateUser(id, patch))
ipcMain.handle("db:deleteUser", (_e, id) => db.deleteUser(id))

ipcMain.handle("db:getClients", () => db.getClients())
ipcMain.handle("db:createClient", (_e, client) => {
  db.createClient({ ...client, id: client.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateClient", (_e, id, patch) => db.updateClient(id, patch))
ipcMain.handle("db:deleteClient", (_e, id) => db.deleteClient(id))
ipcMain.handle("db:mergeClients", (_e, keepId, dropId) => db.mergeClients(keepId, dropId))

ipcMain.handle("db:getPayers", () => db.getPayers())
ipcMain.handle("db:createPayer", (_e, payer) => {
  const id = payer.id || crypto.randomUUID()
  db.createPayer({ ...payer, id })
  return { ok: true, id }
})
ipcMain.handle("db:updatePayer", (_e, id, patch) => db.updatePayer(id, patch))
ipcMain.handle("db:deletePayer", (_e, id) => db.deletePayer(id))
ipcMain.handle("db:deletePayerCascade", (_e, id) => db.deletePayerCascade(id))
ipcMain.handle("db:ensurePayerForClient", (_e, clientId) => db.ensurePayerForClient(clientId))
ipcMain.handle("db:findOrCreatePayerByName", (_e, firstName, lastName, isOrganization) =>
  db.findOrCreatePayerByName(firstName, lastName, !!isOrganization),
)

ipcMain.handle("clients:analyze-excel-import", async () => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: "Importer un fichier de clients",
      filters: [
        { name: "Excel / CSV", extensions: ["xlsx", "xls", "csv"] },
        { name: "Excel", extensions: ["xlsx", "xls"] },
        { name: "CSV", extensions: ["csv"] },
      ],
      properties: ["openFile"],
    })
    if (canceled || !filePaths[0]) return { ok: false, canceled: true }
    const items = await excelImport.analyzeImport(filePaths[0])
    return { ok: true, items }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("clients:apply-excel-import", (_e, items, decisions) => {
  try {
    const result = excelImport.applyImport(items, decisions)
    return { ok: true, ...result }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("clients:undo-import", (_e, batchId) => {
  try {
    excelImport.undoImport(batchId)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("clients:list-import-batches", () => db.getImportBatches())

ipcMain.handle("db:getFixedAssets", () => db.getFixedAssets())
ipcMain.handle("db:createFixedAsset", (_e, asset) => {
  db.createFixedAsset({ ...asset, id: asset.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateFixedAsset", (_e, id, patch) => db.updateFixedAsset(id, patch))
ipcMain.handle("db:deleteFixedAsset", (_e, id) => db.deleteFixedAsset(id))

ipcMain.handle("db:getDebts", () => db.getDebts())
ipcMain.handle("db:createDebt", (_e, debt) => {
  db.createDebt({ ...debt, id: debt.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateDebt", (_e, id, patch) => db.updateDebt(id, patch))
ipcMain.handle("db:deleteDebt", (_e, id) => db.deleteDebt(id))

ipcMain.handle("db:getCotisationPrices", () => db.getCotisationPrices())
ipcMain.handle("db:setCotisationPrice", (_e, courseType, price) => db.setCotisationPrice(courseType, price))

ipcMain.handle("db:getEquipmentItems", () => db.getEquipmentItems())
ipcMain.handle("db:createEquipmentItem", (_e, item) => {
  db.createEquipmentItem({ ...item, id: item.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateEquipmentItem", (_e, id, patch) => db.updateEquipmentItem(id, patch))
ipcMain.handle("db:deleteEquipmentItem", (_e, id) => db.deleteEquipmentItem(id))

ipcMain.handle("db:getDisciplines", () => db.getDisciplines())
ipcMain.handle("db:createDiscipline", (_e, discipline) => {
  try {
    db.createDiscipline({ ...discipline, id: discipline.id || crypto.randomUUID() })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})
ipcMain.handle("db:updateDiscipline", (_e, id, patch) => db.updateDiscipline(id, patch))
ipcMain.handle("db:deleteDiscipline", (_e, id) => db.deleteDiscipline(id))

ipcMain.handle("db:getQuotes", () => db.getQuotes())
ipcMain.handle("db:createQuote", (_e, quote) => {
  const id = db.createQuote({ ...quote, id: quote.id || crypto.randomUUID() })
  return { ok: true, id }
})
ipcMain.handle("db:updateQuote", (_e, id, patch) => db.updateQuote(id, patch))
ipcMain.handle("db:deleteQuote", (_e, id) => db.deleteQuote(id))

/** Ligne SQL (snake_case, items_json en texte) -> objet attendu par renderQuoteHtml. */
function rowToQuoteForRender(row) {
  let items = []
  try {
    items = JSON.parse(row.items_json || "[]")
  } catch {
    items = []
  }
  return {
    number: row.number,
    date: row.date,
    title: row.title,
    subtitle: row.subtitle,
    seasonLabel: row.season_label,
    emitterLines: row.emitter_lines,
    recipientLines: row.recipient_lines,
    infoTitle: row.info_title,
    infoText: row.info_text,
    prestationTitle: row.prestation_title,
    prestationText: row.prestation_text,
    items,
    termsTitle: row.terms_title,
    termsText: row.terms_text,
    validityText: row.validity_text,
    signatureLeftLabel: row.signature_left_label,
    signatureRightLabel: row.signature_right_label,
  }
}

ipcMain.handle("quotes:render-preview", (_e, quoteId) => {
  try {
    const row = db.getQuoteById(quoteId)
    if (!row) return { ok: false, error: "Devis introuvable" }
    const html = renderQuoteHtml(rowToQuoteForRender(row), getClubSettings())
    return { ok: true, html }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("quotes:download", async (_e, quoteId) => {
  try {
    const row = db.getQuoteById(quoteId)
    if (!row) return { ok: false, error: "Devis introuvable" }
    const pdfBuffer = await generateQuotePdf(rowToQuoteForRender(row), getClubSettings())
    const safeName = (row.recipient_lines.split("\n")[0] || row.number || "devis").replace(/[^a-zA-Z0-9]+/g, "_")
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Enregistrer le devis",
      defaultPath: `Devis_${safeName}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    fs.writeFileSync(filePath, pdfBuffer)
    return { ok: true, path: filePath }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("db:getTransactions", () => db.getTransactions())
ipcMain.handle("db:createTransaction", (_e, tx) => {
  db.createTransaction({ ...tx, id: tx.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateTransaction", (_e, id, patch) => db.updateTransaction(id, patch))
ipcMain.handle("db:deleteManualTransaction", (_e, id) => db.deleteManualTransaction(id))

ipcMain.handle("db:getBankTransactions", () => db.getBankTransactions())

ipcMain.handle("db:getSettings", () => db.getSettings())
ipcMain.handle("db:getSyncState", (_e, provider) => db.getSyncState(provider) ?? null)
ipcMain.handle("db:setSetting", (_e, key, value) => db.setSetting(key, value))

ipcMain.handle("db:getSeasons", () => db.getSeasons())
ipcMain.handle("db:createSeason", (_e, season) => {
  db.createSeason({ ...season, id: season.id || crypto.randomUUID() })
})
ipcMain.handle("db:updateSeason", (_e, id, patch) => db.updateSeason(id, patch))
ipcMain.handle("db:deleteSeason", (_e, id) => db.deleteSeason(id))
ipcMain.handle("db:deleteSeasonCascade", (_e, id) => db.deleteSeasonCascade(id))
ipcMain.handle("db:getClientSeasonMap", (_e, seasonId) => db.getClientSeasonMap(seasonId))
ipcMain.handle("db:setClientSeason", (_e, clientId, seasonId, payload) =>
  db.setClientSeason(clientId, seasonId, payload),
)
ipcMain.handle("db:deleteClientSeason", (_e, clientId, seasonId) => db.deleteClientSeason(clientId, seasonId))
ipcMain.handle("db:resetSeasonClients", (_e, seasonId) => db.resetSeasonClients(seasonId))

ipcMain.handle("vault:read", () => db.getVault() ?? null)
ipcMain.handle("vault:write", (_e, payload) => db.setVault(payload))

/** Supprime TOUTES les données locales (transactions, clients, paramètres, coffre-fort chiffré —
 * tout vit dans l'unique fichier SQLite) puis relance l'app : équivalent d'une désinstallation
 * complète suivie d'une réinstallation propre, sans dépendre d'un hook de désinstallation système
 * (macOS n'en fournit aucun pour un simple glisser-déposer vers la Corbeille). */
ipcMain.handle("app:reset-data", () => {
  const dbPath = db.getDbFilePath()
  db.closeDb()
  for (const suffix of ["", "-wal", "-shm"]) {
    const filePath = dbPath + suffix
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  }
  app.relaunch()
  app.exit(0)
})

/* ---------- IPC : justificatifs de paiement (PDF) ---------- */

function getClubSettings() {
  const settings = db.getSettings()
  return {
    name: settings.clubName || "Club",
    address: settings.clubAddress || "",
    phone: settings.clubPhone || "",
    rna: settings.clubRna || "",
    siret: settings.clubSiret || "",
    iban: settings.clubIban || "",
    bic: settings.clubBic || "",
    tvaMention: settings.clubTvaMention || "",
    insuranceText: settings.clubInsuranceText || "",
    logoUrl: settings.clubLogoUrl || null,
    stampUrl: settings.clubStampUrl || null,
    signatureUrl: settings.clubSignatureUrl || null,
    signatoryRole: settings.clubSignatoryRole || null,
  }
}

/** Qui facture-t-on pour cet adhérent : lui-même, sauf s'il est explicitement déclaré "enfant" d'un
 * payeur (depuis la fiche payeur, payer_relationship) — alors la facture doit porter le nom du
 * PARENT (c'est lui qui a réglé et qui a besoin du justificatif), le nom de l'enfant étant ajouté
 * dans le descriptif par computeDescriptionSuffix ci-dessous. */
function resolveClientIdentity(client) {
  if (client.payer_id && client.payer_relationship !== "self") {
    const payer = db.getPayerById(client.payer_id)
    if (payer) return payer
  }
  return client
}

function normalizePersonName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
}

/** Payeur de la transaction elle-même, indépendamment de l'adhérent concerné : payeur explicitement
 * lié (ex. nom saisi à la main quand Stripe n'en fournit aucun), sinon celui retrouvé
 * automatiquement via Stripe, sinon une fiche payeur portant exactement le nom affiché comme
 * "payeur" de la transaction (tx.member — même rapprochement que transaction-detail-view.tsx). */
function findTransactionPayer(tx) {
  if (tx.linked_payer_id) {
    const payer = db.getPayerById(tx.linked_payer_id)
    if (payer) return payer
  }
  const detected = db.findPayerForTransaction(tx)
  if (detected) return detected
  if (tx.member) {
    const target = normalizePersonName(tx.member)
    return db.getPayers().find((p) => normalizePersonName(`${p.first_name} ${p.last_name}`) === target) ?? null
  }
  return null
}

/** Personne à facturer pour une transaction, et adhérent concerné (pour le descriptif).
 * La facture est TOUJOURS au nom de celui qui a payé : si l'adhérent associé (forcedClientId, ex.
 * bouton facture de l'onglet Adhérents, ou le champ "Adhérent lié" de la transaction) est déclaré
 * enfant d'un payeur, c'est ce payeur ; sinon le payeur de la transaction (ex. le parent qui a
 * réglé par carte alors que l'enfant n'est pas encore rattaché à sa fiche) ; à défaut, l'adhérent
 * lui-même. */
function resolveInvoiceParties(tx, forcedClientId) {
  const clientId = forcedClientId || tx.linked_client_id
  const client = clientId ? db.getClientById(clientId) : null
  if (client) {
    const identity = resolveClientIdentity(client)
    if (identity !== client) return { billed: identity, adherent: client }
    const txPayer = findTransactionPayer(tx)
    // Payeur "self" de l'adhérent = la même personne : pas d'adhérent à mentionner en plus.
    if (txPayer && txPayer.id !== client.payer_id) return { billed: txPayer, adherent: client }
    return { billed: client, adherent: null }
  }
  return { billed: findTransactionPayer(tx), adherent: null }
}

function resolveClientForInvoice(tx, forcedClientId) {
  return resolveInvoiceParties(tx, forcedClientId).billed
}

/** Nom à ajouter dans le descriptif de la facture (ex. "Lucas FRANCOU") quand l'adhérent concerné
 * n'est pas la personne nommée sur la facture (parent payeur) — indépendant de "overrides" : reste
 * correct même une fois que le formulaire d'aperçu a pré-rempli le nom du parent. */
function computeDescriptionSuffix(tx, forcedClientId) {
  const { adherent } = resolveInvoiceParties(tx, forcedClientId)
  if (!adherent) return null
  return `${adherent.first_name} ${adherent.last_name}`.trim()
}

function applyDescriptionSuffix(tx, descriptionSuffix) {
  if (!descriptionSuffix) return tx
  return { ...tx, description: `${tx.description} — ${descriptionSuffix}` }
}

/** Payeur à facturer : celui retrouvé automatiquement, sauf si le trésorier a lié/saisi autre chose dans l'aperçu. */
function resolveClient(tx, overrides, forcedClientId) {
  if (!overrides) return resolveClientForInvoice(tx, forcedClientId)
  return {
    id: overrides.clientId || null,
    first_name: overrides.firstName || "",
    last_name: overrides.lastName || "",
    email: overrides.email || "",
    address: overrides.address || "",
  }
}

ipcMain.handle("receipts:prepare", (_e, transactionId, forcedClientId) => {
  const tx = db.getTransactionById(transactionId)
  if (!tx) return { ok: false, error: "Transaction introuvable" }
  const client = resolveClientForInvoice(tx, forcedClientId)
  const invoiceNumber = db.getOrAssignInvoiceNumber(tx.id)
  return {
    ok: true,
    tx: {
      id: tx.id,
      description: tx.description,
      amount: tx.amount,
      date: tx.date,
      method: tx.method,
      invoiceNumber,
      quantity: tx.quantity ?? null,
      unitPrice: tx.unit_price ?? null,
    },
    client: client ?? null,
    stripeInvoicePdfUrl: tx.stripe_invoice_pdf_url || null,
  }
})

/** Suit les redirections (les liens de facture Stripe en font parfois vers un CDN). */
function downloadUrlToBuffer(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (redirectsLeft <= 0) return reject(new Error("Trop de redirections"))
          res.resume()
          resolve(downloadUrlToBuffer(res.headers.location, redirectsLeft - 1))
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          reject(new Error(`Téléchargement de la facture Stripe échoué (HTTP ${res.statusCode})`))
          return
        }
        const chunks = []
        res.on("data", (chunk) => chunks.push(chunk))
        res.on("end", () => resolve(Buffer.concat(chunks)))
        res.on("error", reject)
      })
      .on("error", reject)
  })
}

/** Télécharge la vraie facture PDF émise par Stripe (Stripe Invoicing) pour une transaction. */
ipcMain.handle("receipts:download-stripe-invoice", async (_e, transactionId) => {
  try {
    const tx = db.getTransactionById(transactionId)
    if (!tx?.stripe_invoice_pdf_url) return { ok: false, error: "Aucune facture Stripe pour cette transaction" }
    const pdfBuffer = await downloadUrlToBuffer(tx.stripe_invoice_pdf_url)
    const safeName = (tx.member || tx.id).replace(/[^a-zA-Z0-9]+/g, "_")
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Enregistrer la facture Stripe",
      defaultPath: `Facture_Stripe_${safeName}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    fs.writeFileSync(filePath, pdfBuffer)
    return { ok: true, path: filePath }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("receipts:render-preview", (_e, transactionId, overrides, forcedClientId) => {
  try {
    const tx = db.getTransactionById(transactionId)
    if (!tx) return { ok: false, error: "Transaction introuvable" }
    const invoiceNumber = db.getOrAssignInvoiceNumber(tx.id)
    const txForInvoice = applyDescriptionSuffix(
      {
        ...tx,
        invoice_number: invoiceNumber,
        invoice_qty: overrides?.invoiceQty ?? null,
        invoice_unit_price: overrides?.invoiceUnitPrice ?? null,
      },
      computeDescriptionSuffix(tx, forcedClientId),
    )
    const html = renderInvoiceHtml(txForInvoice, getClubSettings(), resolveClient(tx, overrides, forcedClientId))
    return { ok: true, html }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("receipts:download", async (_e, transactionId, overrides, forcedClientId) => {
  try {
    const tx = db.getTransactionById(transactionId)
    if (!tx) return { ok: false, error: "Transaction introuvable" }
    const invoiceNumber = db.getOrAssignInvoiceNumber(tx.id)
    const txForInvoice = applyDescriptionSuffix(
      {
        ...tx,
        invoice_number: invoiceNumber,
        invoice_qty: overrides?.invoiceQty ?? null,
        invoice_unit_price: overrides?.invoiceUnitPrice ?? null,
      },
      computeDescriptionSuffix(tx, forcedClientId),
    )
    let client = resolveClient(tx, overrides, forcedClientId)
    if (overrides) {
      const payerId = overrides.clientId || db.findPayerForTransaction(tx)?.id || null
      if (payerId) {
        db.updatePayer(payerId, {
          firstName: overrides.firstName,
          lastName: overrides.lastName,
          email: overrides.email,
          address: overrides.address,
        })
        client = { ...client, id: payerId }
      }
    }
    const pdfBuffer = await generateReceiptPdf(txForInvoice, getClubSettings(), client)
    const safeName = (`${client?.first_name || ""} ${client?.last_name || ""}`.trim() || tx.member || tx.id).replace(
      /[^a-zA-Z0-9]+/g,
      "_",
    )
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Enregistrer le justificatif",
      defaultPath: `Facture_${safeName}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    fs.writeFileSync(filePath, pdfBuffer)
    return { ok: true, path: filePath }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

/** Facture "virtuelle" : ne correspond à aucune transaction réelle, utilisée pour exonérer de
 * cotisation les membres du bureau (facture à 0 € portant leur rôle en description, comme preuve
 * administrative qu'ils ne doivent rien). */
function virtualTxFromOverrides(overrides) {
  return {
    id: `virtual-${crypto.randomUUID()}`,
    date: new Date().toISOString().slice(0, 10),
    description: overrides?.description || "Membre du Bureau",
    amount: 0,
    method: "especes",
    category: null,
  }
}

function virtualClientFromOverrides(overrides) {
  return {
    first_name: overrides?.firstName || "",
    last_name: overrides?.lastName || "",
    email: overrides?.email || "",
    address: overrides?.address || "",
  }
}

ipcMain.handle("receipts:render-preview-virtual", (_e, overrides) => {
  try {
    const html = renderInvoiceHtml(
      virtualTxFromOverrides(overrides),
      getClubSettings(),
      virtualClientFromOverrides(overrides),
    )
    return { ok: true, html }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("receipts:download-virtual", async (_e, overrides) => {
  try {
    const tx = virtualTxFromOverrides(overrides)
    const client = virtualClientFromOverrides(overrides)
    const pdfBuffer = await generateReceiptPdf(tx, getClubSettings(), client)
    const safeName = (`${client.first_name} ${client.last_name}`.trim() || "Facture").replace(
      /[^a-zA-Z0-9]+/g,
      "_",
    )
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Enregistrer le justificatif",
      defaultPath: `Facture_${safeName}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    fs.writeFileSync(filePath, pdfBuffer)
    return { ok: true, path: filePath }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

/** Nom de fichier sûr et unique dans le dossier choisi (ajoute un suffixe numérique en cas de doublon,
 * ex. deux adhérents homonymes). */
function uniqueReceiptFilename(dir, firstName, lastName, usedNames) {
  const safeName = `${firstName} ${lastName}`.trim().replace(/[^a-zA-Z0-9]+/g, "_") || "Facture"
  let candidate = `Facture_${safeName}.pdf`
  let n = 2
  while (usedNames.has(candidate)) {
    candidate = `Facture_${safeName}_${n}.pdf`
    n += 1
  }
  usedNames.add(candidate)
  return path.join(dir, candidate)
}

/** Génère en une fois les factures de plusieurs transactions (ex. tous les adhérents acquittés de
 * l'onglet Adhérents) dans un dossier choisi par le trésorier, au lieu de les télécharger une par une. */
ipcMain.handle("receipts:download-bulk", async (_e, items) => {
  try {
    if (!Array.isArray(items) || items.length === 0) {
      return { ok: false, error: "Aucune facture à générer" }
    }
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: "Choisir le dossier d'export des factures",
      properties: ["openDirectory", "createDirectory"],
    })
    if (canceled || !filePaths?.[0]) return { ok: false, canceled: true }
    const dir = filePaths[0]
    const settings = getClubSettings()
    const usedNames = new Set()
    let count = 0
    const errors = []
    for (const item of items) {
      const adherent = db.getClientById(item.clientId)
      const adherentFirstName = adherent?.first_name || item.firstName || ""
      const adherentLastName = adherent?.last_name || item.lastName || ""
      try {
        const tx = db.getTransactionById(item.transactionId)
        if (!tx || !adherent) {
          errors.push(`${adherentFirstName} ${adherentLastName}`.trim())
          continue
        }
        // La facture est au nom du payeur si l'adhérent ne l'est pas lui-même (voir resolveInvoiceParties),
        // mais le fichier reste nommé d'après l'adhérent lui-même — plus simple à retrouver dans le
        // dossier d'export, même quand plusieurs enfants partagent le même payeur.
        const client = resolveClientForInvoice(tx, item.clientId)
        const invoiceNumber = db.getOrAssignInvoiceNumber(tx.id)
        const txForInvoice = applyDescriptionSuffix(
          { ...tx, invoice_number: invoiceNumber },
          computeDescriptionSuffix(tx, item.clientId),
        )
        const pdfBuffer = await generateReceiptPdf(txForInvoice, settings, client)
        const filePath = uniqueReceiptFilename(dir, adherentFirstName, adherentLastName, usedNames)
        fs.writeFileSync(filePath, pdfBuffer)
        count += 1
      } catch {
        errors.push(`${adherentFirstName} ${adherentLastName}`.trim())
      }
    }
    return { ok: true, count, dir, errors }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

/**
 * Une fois la saison active terminée, on exige une sauvegarde Mega (donc un point de
 * restauration sûr) avant d'accepter d'y mélanger les paiements de la saison suivante.
 * Renvoie un message d'erreur si la synchro doit être bloquée, sinon null.
 */
function requireBackupBeforeStripeSync() {
  const settings = db.getSettings()
  const activeSeasonId = settings.activeSeasonId
  if (!activeSeasonId) return null
  const season = db.getSeasons().find((s) => s.id === activeSeasonId)
  if (!season) return null

  const today = new Date().toISOString().slice(0, 10)
  if (today <= season.end_date) return null // saison encore en cours

  const megaState = db.getSyncState("mega")
  if (!megaState?.last_synced_at || megaState.last_synced_at < season.end_date) {
    return `La saison "${season.label}" est terminée : faites une sauvegarde Mega avant de synchroniser Stripe pour la nouvelle saison (Paramètres → Sauvegarde).`
  }
  return null
}

/* ---------- IPC : Stripe ---------- */
ipcMain.handle("stripe:test-connection", async (_event, secretKey) => {
  if (!secretKey || typeof secretKey !== "string") {
    return { ok: false, error: "Clé secrète manquante" }
  }
  try {
    const balance = await stripeRequest("/v1/balance", secretKey)
    return { ok: true, available: balance.available ?? [] }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("stripe:sync-all", async (_event, secretKey) => {
  const blockReason = requireBackupBeforeStripeSync()
  if (blockReason) return { ok: false, error: blockReason }
  try {
    const result = await stripeSync.syncAll(secretKey)
    return { ok: true, ...result }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

/* ---------- IPC : GoCardless ---------- */
ipcMain.handle("gocardless:list-institutions", async (_e, secretId, secretKey, country) => {
  try {
    const institutions = await gocardlessSync.listInstitutions(secretId, secretKey, country)
    return { ok: true, institutions }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("gocardless:start-consent", async (_e, secretId, secretKey, institutionId) => {
  try {
    const { requisitionId, link } = await gocardlessSync.startConsent(
      secretId,
      secretKey,
      institutionId,
      `${PROTOCOL}://gocardless-callback`,
    )
    await shell.openExternal(link)
    return { ok: true, requisitionId }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("gocardless:complete-sync", async (_e, secretId, secretKey, requisitionId) => {
  try {
    const count = await gocardlessSync.completeSync(secretId, secretKey, requisitionId)
    return { ok: true, count }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

/* ---------- IPC : Mega ---------- */
ipcMain.handle("mega:backup", async (_e, email, password) => {
  try {
    const result = await megaSync.backup(email, password)
    return { ok: true, ...result }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("mega:list-backups", async (_e, email, password) => {
  try {
    const backups = await megaSync.listBackups(email, password)
    return { ok: true, backups }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle("mega:restore", async (_e, email, password, fileId) => {
  try {
    await megaSync.restore(email, password, fileId)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

/* ---------- Synchronisation NAS ---------- */
ipcMain.handle("nas:syncNow", () => nasSync.runSyncCycle())
ipcMain.handle("nas:getStatus", () => nasSync.getStatus())
ipcMain.handle("nas:getConflicts", () => nasSync.getConflicts())
ipcMain.handle("nas:resolveConflict", (_e, id, resolution) => nasSync.resolveConflict(id, resolution))
ipcMain.handle("nas:getConfig", () => nasSync.getConfig())
ipcMain.handle("nas:setConfig", (_e, config) => nasSync.setConfig(config))
ipcMain.handle("nas:getDeviceId", () => nasSync.getDeviceId())
ipcMain.handle("nas:getDevices", () => nasSync.listDevices())
ipcMain.handle("nas:revokeDevice", (_e, deviceId) => nasSync.revokeDevice(deviceId))

// Pousse le statut (succès, échec silencieux, nouveaux conflits) à toutes les fenêtres dès qu'un
// cycle de sync se termine, pour que la carte Paramètres se mette à jour sans avoir à sonder.
nasSync.setOnStatusChange((status) => {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("nas:status-changed", status)
  }
})

/* ---------- Cycle de vie de l'app ---------- */
app.whenReady().then(() => {
  if (process.platform === "darwin" && app.dock) {
    app.dock.setIcon(path.join(__dirname, "..", "build", "icon.png"))
  }

  const outDir = path.join(__dirname, "..", "out")
  const server = createStaticServer(outDir)

  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address()
    createWindow(port)
    // Inutile (et bruyant) en dev, où il n'y a pas de Release GitHub correspondant à la version locale.
    if (app.isPackaged) setupAutoUpdater(mainWindow)
  })

  // Démarre tout de suite (si configurée) puis toutes les 2h — voir electron/nas-sync.js. Un échec
  // (NAS hors réseau) reste silencieux, seul le statut exposé à l'UI change.
  nasSync.startBackgroundSync()

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const address = server.address()
      if (address) createWindow(address.port)
    }
  })
})

app.on("window-all-closed", () => {
  db.closeDb()
  if (process.platform !== "darwin") app.quit()
})

app.on("before-quit", () => {
  nasSync.stopBackgroundSync()
})
