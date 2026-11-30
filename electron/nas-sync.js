const os = require("os")
const db = require("./db")

// Fichier non commité (voir .gitignore, modèle nas-sync-defaults.example.js) — absent tant que
// personne n'a construit l'app avec les vraies valeurs du club, donc toujours accédé avec un repli.
let nasSyncDefaults = { DEFAULT_SERVER_URL: "", DEFAULT_API_KEY: "" }
try {
  nasSyncDefaults = require("./nas-sync-defaults")
} catch {
  // Pas de config intégrée — l'utilisateur devra la saisir manuellement dans Paramètres.
}

const BACKGROUND_INTERVAL_MS = 2 * 60 * 60 * 1000 // 2h, voir Phase C du plan de sync NAS
const PULL_PAGE_LIMIT = 500
// Clé sync_meta (strictement locale, jamais synchronisée — voir shared/sync-schema.js) où est gardé
// le token propre à CE poste, obtenu une seule fois via /devices/enroll (voir ensureDeviceToken).
const DEVICE_TOKEN_META_KEY = "nas_device_token"

let intervalHandle = null
let isSyncing = false
let onStatusChange = null // callback(status) — câblé par electron/main.js pour pousser vers le renderer

/** Configuration NAS — volontairement dans `settings` (texte en clair) et non dans le coffre-fort
 * chiffré : contrairement aux clés Stripe/GoCardless, elle doit être lisible par le process
 * principal SANS que le trésorier ait déverrouillé le coffre-fort, pour que la synchro en tâche de
 * fond (démarrage + toutes les 2h) fonctionne de façon totalement autonome. */
/** La config enregistrée en base (synchronisée, modifiable depuis Paramètres) prime toujours sur
 * celle intégrée au build — elle ne sert que de repli pour qu'un poste tout neuf, qui n'a encore
 * rien synchronisé, puisse quand même rejoindre le NAS du club dès son premier démarrage.
 *
 * `apiKey` ici est la clé d'ENRÔLEMENT (voir ensureDeviceToken) — plus la clé de synchro elle-même
 * depuis le système de token par poste : elle ne sert plus qu'à obtenir, une seule fois par poste,
 * un token qui lui est propre et individuellement révocable (voir serveur nas-sync-server). */
function getConfig() {
  const settings = db.getSettings()
  return {
    serverUrl: settings.nasSyncUrl || nasSyncDefaults.DEFAULT_SERVER_URL || "",
    apiKey: settings.nasSyncApiKey || nasSyncDefaults.DEFAULT_API_KEY || "",
  }
}

function setConfig({ serverUrl, apiKey }) {
  if (serverUrl !== undefined) db.setSetting("nasSyncUrl", serverUrl)
  if (apiKey !== undefined) db.setSetting("nasSyncApiKey", apiKey)
}

function getStatus() {
  const { serverUrl } = getConfig()
  return {
    configured: !!serverUrl,
    lastSyncedAt: db.getSyncMeta("nas_last_synced_at"),
    lastError: db.getSyncMeta("nas_last_error"),
    pendingConflictsCount: db.getConflicts().length,
    syncing: isSyncing,
  }
}

function setOnStatusChange(callback) {
  onStatusChange = callback
}

function emitStatus() {
  if (onStatusChange) onStatusChange(getStatus())
}

/** `secret` est soit la clé d'enrôlement (pour /devices*), soit le token propre à ce poste (pour
 * /sync/push et /sync/pull) — le serveur distingue les deux par la route, pas par un en-tête
 * différent (voir server.js). */
async function request(serverUrl, secret, path, options = {}) {
  const res = await fetch(`${serverUrl}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${secret}`,
    },
  })
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) {
    throw new Error(body?.error || `Erreur serveur NAS (HTTP ${res.status})`)
  }
  return body
}

/** Obtient le token propre à ce poste, en l'enrôlant une seule fois auprès du serveur si ce n'est
 * pas déjà fait (voir DEVICE_TOKEN_META_KEY) — jamais réenrôlé automatiquement ensuite : si le
 * serveur le refuse (ex. poste révoqué par un admin, voir listDevices/revokeDevice plus bas), la
 * synchro doit rester en échec plutôt que de silencieusement redemander un nouveau token avec la
 * clé d'enrôlement, ce qui annulerait toute révocation. */
async function ensureDeviceToken(serverUrl, enrollmentKey, deviceId) {
  const existing = db.getSyncMeta(DEVICE_TOKEN_META_KEY)
  if (existing) return existing
  if (!enrollmentKey) {
    throw new Error("Synchronisation NAS non configurée (clé d'enrôlement manquante)")
  }
  const response = await request(serverUrl, enrollmentKey, "/devices/enroll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId, label: os.hostname() }),
  })
  db.setSyncMeta(DEVICE_TOKEN_META_KEY, response.token)
  return response.token
}

/** Tire les changements du NAS depuis le dernier curseur connu et les applique localement — voir
 * l'algorithme détaillé dans le plan (Phase C) : écho de nos propres changements ignoré (déjà
 * appliqué localement), changement d'un autre poste appliqué directement si la ligne locale n'a pas
 * de modification en attente, sinon mis en file de conflits. */
async function pull(serverUrl, token, deviceId) {
  while (true) {
    const since = db.getPullCursor()
    const response = await request(
      serverUrl,
      token,
      `/sync/pull?since=${since}&limit=${PULL_PAGE_LIMIT}&deviceId=${encodeURIComponent(deviceId)}`,
    )
    const changes = response.changes || []
    if (changes.length === 0) break

    for (const change of changes) {
      const { table, rowId, op, payload, version, deviceId: originDeviceId } = change
      if (originDeviceId === deviceId) {
        // Écho de notre propre push déjà appliqué localement — juste confirmer le curseur par ligne.
        db.setRowSyncedVersion(table, rowId, version)
        continue
      }

      if (db.hasUnresolvedConflict(table, rowId)) {
        // Déjà en conflit pour cette ligne, en attente de résolution — ne pas en ajouter un second.
        continue
      }

      const syncedVersion = db.getRowSyncedVersion(table, rowId)
      const localVersion = db.getRowCurrentVersion(table, rowId) ?? 0
      if (localVersion <= syncedVersion) {
        // Aucune modification locale en attente pour cette ligne : on applique directement.
        if (op === "delete") {
          db.applyRemoteDelete(table, rowId, version)
        } else {
          db.applyRemoteUpsert(table, rowId, payload)
        }
        db.setRowSyncedVersion(table, rowId, version)
      } else {
        // Modifiée localement ET à distance depuis le dernier point commun : conflit, signalé au
        // trésorier plutôt que résolu seul (voir components/parametres/sync-conflict-dialog).
        db.addConflict({
          table,
          rowId,
          localPayload: db.getRowPayloadByRowId(table, rowId),
          remotePayload: payload,
          remoteVersion: version,
        })
      }
    }

    db.setPullCursor(response.latestSeq)
    if (changes.length < PULL_PAGE_LIMIT) break
  }
}

/** Pousse les changements locaux pas encore confirmés par le NAS, un par un (pas de gros lot
 * unique) : chaque envoi dépend du résultat du précédent pour la même ligne (le `baseVersion`
 * correct change dès qu'une version est appliquée), donc les traiter en séquence évite de calculer
 * un `baseVersion` obsolète pour une 2e modification de la même ligne dans le même cycle. */
async function push(serverUrl, token, deviceId) {
  const unpushed = db.getUnpushedChanges()
  for (const change of unpushed) {
    const { seq, table_name: table, row_id: rowId, op, payload_json: payloadJson } = change
    if (db.hasUnresolvedConflict(table, rowId)) continue // en attente de résolution, ne pas retenter

    const baseVersion = db.getRowSyncedVersion(table, rowId)
    const payload = payloadJson ? JSON.parse(payloadJson) : null
    const response = await request(serverUrl, token, "/sync/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, changes: [{ table, rowId, op, payload, baseVersion }] }),
    })
    const result = response.results?.[0]
    if (!result) continue

    if (result.status === "applied") {
      db.markChangePushed(seq)
      db.setRowSyncedVersion(table, rowId, result.newVersion)
    } else if (result.status === "conflict") {
      db.addConflict({
        table,
        rowId,
        localPayload: payload ?? db.getRowPayloadByRowId(table, rowId),
        remotePayload: result.serverPayload,
        remoteVersion: result.serverVersion,
      })
    }
  }
}

async function runSyncCycle() {
  const { serverUrl, apiKey: enrollmentKey } = getConfig()
  if (!serverUrl || !enrollmentKey) return { ok: false, error: "Synchronisation NAS non configurée" }
  if (isSyncing) return { ok: false, error: "Synchronisation déjà en cours" }

  isSyncing = true
  emitStatus()
  try {
    const deviceId = db.getSyncDeviceId()
    const token = await ensureDeviceToken(serverUrl, enrollmentKey, deviceId)
    await pull(serverUrl, token, deviceId)
    await push(serverUrl, token, deviceId)
    db.setSyncMeta("nas_last_synced_at", new Date().toISOString())
    db.setSyncMeta("nas_last_error", "")
    return { ok: true, pendingConflicts: db.getConflicts().length }
  } catch (err) {
    // Échec silencieux côté UX (voir Phase C du plan) : le NAS est souvent hors du réseau local
    // (trésorier au travail, à la maison...) — ce n'est jamais une erreur bloquante, juste
    // consignée pour le badge "non synchronisé depuis...".
    const message = err instanceof Error ? err.message : String(err)
    db.setSyncMeta("nas_last_error", message)
    return { ok: false, error: message }
  } finally {
    isSyncing = false
    emitStatus()
  }
}

function startBackgroundSync() {
  if (intervalHandle) return
  runSyncCycle()
  intervalHandle = setInterval(runSyncCycle, BACKGROUND_INTERVAL_MS)
}

function stopBackgroundSync() {
  if (intervalHandle) {
    clearInterval(intervalHandle)
    intervalHandle = null
  }
}

async function resolveConflict(id, resolution) {
  if (resolution === "local") {
    db.resolveConflictKeepLocal(id)
  } else {
    db.resolveConflictKeepRemote(id)
  }
  emitStatus()
  // Propage la résolution tout de suite plutôt que d'attendre le prochain cycle programmé.
  return runSyncCycle()
}

/** Liste les appareils enrôlés sur le NAS (voir carte "Appareils" dans Paramètres) — utilise la clé
 * d'enrôlement, jamais un token de poste (voir isAdminAuthorized côté serveur). */
async function listDevices() {
  const { serverUrl, apiKey: enrollmentKey } = getConfig()
  if (!serverUrl || !enrollmentKey) return { ok: false, error: "Synchronisation NAS non configurée" }
  try {
    const response = await request(serverUrl, enrollmentKey, "/devices")
    return { ok: true, devices: response.devices }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Révoque un appareil (ex. poste perdu/volé) : son token devient inutilisable, les autres postes ne
 * sont pas affectés et n'ont rien à reconfigurer — voir revokeDevice côté serveur. */
async function revokeDevice(deviceId) {
  const { serverUrl, apiKey: enrollmentKey } = getConfig()
  if (!serverUrl || !enrollmentKey) return { ok: false, error: "Synchronisation NAS non configurée" }
  try {
    await request(serverUrl, enrollmentKey, `/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: "POST",
    })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

module.exports = {
  getConfig,
  setConfig,
  getStatus,
  setOnStatusChange,
  runSyncCycle,
  startBackgroundSync,
  stopBackgroundSync,
  resolveConflict,
  getConflicts: db.getConflicts,
  getDeviceId: db.getSyncDeviceId,
  listDevices,
  revokeDevice,
}
