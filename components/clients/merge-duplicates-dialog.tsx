"use client"

import { useEffect, useMemo, useState } from "react"
import { CopyIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { useClientsStore } from "@/lib/clients-store"
import { clientFullName, normalizeClientName } from "@/lib/client-payments"
import { useTranslation } from "@/lib/i18n/context"
import type { Client } from "@/lib/mock-data"
import { useSeasons } from "@/lib/seasons-store"
import { useTransactionsStore } from "@/lib/transactions-store"

const FRENCH_MONTHS = [
  "janvier", "fevrier", "mars", "avril", "mai", "juin",
  "juillet", "aout", "septembre", "octobre", "novembre", "decembre",
]

/** Les dates de naissance arrivent sous plusieurs formes ("26 août 2010" depuis l'import Excel,
 * "2010-08-26" depuis la saisie manuelle) : ramenées en ISO pour pouvoir les comparer. */
function normalizeBirthDate(value: string | null): string | null {
  if (!value) return null
  const v = value.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const m = normalizeClientName(v).match(/^(\d{1,2})(?:er)? ([a-z]+) (\d{4})$/)
  if (m) {
    const month = FRENCH_MONTHS.indexOf(m[2])
    if (month >= 0) return `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`
  }
  return v
}

/** Deux fiches du groupe se contredisent-elles (emails ou dates de naissance renseignés et
 * différents) ? Signal d'homonymes possibles : on prévient, sans bloquer la fusion. */
function hasConflict(group: Client[]): boolean {
  const emails = new Set(group.map((c) => c.email.trim().toLowerCase()).filter(Boolean))
  const births = new Set(group.map((c) => normalizeBirthDate(c.birthDate)).filter(Boolean))
  return emails.size > 1 || births.size > 1
}

/** Fiche conservée par défaut : celle déjà reliée à un payeur, sinon la plus ancienne (la liste
 * des clients est triée par date de création). */
function defaultKeep(group: Client[]): string {
  return (group.find((c) => c.payerId) ?? group[0]).id
}

export function MergeDuplicatesDialog() {
  const { t } = useTranslation()
  const { clients, mergeClients } = useClientsStore()
  const { seasons, reloadActiveSeasonMap, getOtherSeasonRoster } = useSeasons()
  const { refresh: refreshTransactions } = useTransactionsStore()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [keepByGroup, setKeepByGroup] = useState<Record<string, string>>({})
  const [seasonsByClient, setSeasonsByClient] = useState<Record<string, string[]>>({})

  // Regroupement par nom normalisé (casse et accents ignorés) : "Manon LENOIS" = "Manon Lenois".
  const groups = useMemo(() => {
    const byName = new Map<string, Client[]>()
    for (const c of clients) {
      const key = normalizeClientName(clientFullName(c))
      if (!key) continue
      byName.set(key, [...(byName.get(key) ?? []), c])
    }
    return Array.from(byName.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({ key, clients: list }))
  }, [clients])

  useEffect(() => {
    if (!open) return
    setKeepByGroup({})
    // Saisons auxquelles chaque fiche est inscrite, pour aider à reconnaître la même personne.
    let cancelled = false
    Promise.all(
      seasons.map(async (s) => ({ label: s.label, map: await getOtherSeasonRoster(s.id) })),
    ).then((results) => {
      if (cancelled) return
      const next: Record<string, string[]> = {}
      for (const { label, map } of results) {
        for (const id of Object.keys(map)) next[id] = [...(next[id] ?? []), label]
      }
      setSeasonsByClient(next)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seasons])

  if (groups.length === 0) return null

  function keepIdFor(group: { key: string; clients: Client[] }) {
    return keepByGroup[group.key] ?? defaultKeep(group.clients)
  }

  async function mergeGroup(group: { key: string; clients: Client[] }) {
    const keepId = keepIdFor(group)
    let merged = 0
    for (const c of group.clients) {
      if (c.id === keepId) continue
      const result = await mergeClients(keepId, c.id)
      if (result.ok) merged++
    }
    return merged
  }

  async function finish(merged: number) {
    await Promise.all([reloadActiveSeasonMap(), refreshTransactions()])
    setBusy(false)
    toast.success(t.clients.duplicatesMerged.replace("{count}", String(merged)))
  }

  async function handleMergeOne(group: { key: string; clients: Client[] }) {
    setBusy(true)
    const merged = await mergeGroup(group)
    await finish(merged)
  }

  async function handleMergeAll() {
    setBusy(true)
    let merged = 0
    for (const group of groups) merged += await mergeGroup(group)
    await finish(merged)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline">
            <CopyIcon data-icon="inline-start" />
            {t.clients.duplicatesButton.replace("{count}", String(groups.length))}
          </Button>
        }
      />
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t.clients.duplicatesTitle}</DialogTitle>
          <DialogDescription>{t.clients.duplicatesDescription}</DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto py-2">
          {groups.map((group) => {
            const keepId = keepIdFor(group)
            const conflict = hasConflict(group.clients)
            return (
              <div key={group.key} className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{clientFullName(group.clients[0])}</p>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => handleMergeOne(group)}>
                    {t.clients.duplicatesMerge}
                  </Button>
                </div>
                {conflict ? (
                  <p className="text-xs text-destructive">{t.clients.duplicatesConflict}</p>
                ) : null}
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.clients.map((c) => {
                    const isKeep = c.id === keepId
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={busy}
                        onClick={() => setKeepByGroup((k) => ({ ...k, [group.key]: c.id }))}
                        className={`flex flex-col gap-0.5 rounded-md border p-2 text-left text-xs ${
                          isKeep ? "border-primary bg-primary/5" : "opacity-70"
                        }`}
                      >
                        {isKeep ? (
                          <span className="font-medium text-primary">{t.clients.duplicatesKeep}</span>
                        ) : null}
                        <span>{clientFullName(c)}</span>
                        <span className="text-muted-foreground">{c.email || "—"}</span>
                        <span className="text-muted-foreground">{c.birthDate || "—"}</span>
                        <span className="text-muted-foreground">
                          {t.clients.duplicatesSeasons} : {(seasonsByClient[c.id] ?? []).join(", ") || "—"}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline">{t.common.cancel}</Button>} />
          <Button onClick={handleMergeAll} disabled={busy}>
            {t.clients.duplicatesMergeAll}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
