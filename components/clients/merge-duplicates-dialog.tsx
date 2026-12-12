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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useClientsStore } from "@/lib/clients-store"
import { defaultKeep, findDuplicateGroups, normalizeBirthDate } from "@/lib/client-duplicates"
import { usePayersStore } from "@/lib/payers-store"
import { clientFullName, payerFullName } from "@/lib/client-payments"
import { useTranslation } from "@/lib/i18n/context"
import type { Client } from "@/lib/mock-data"
import { useSeasons } from "@/lib/seasons-store"
import { useTransactionsStore } from "@/lib/transactions-store"

/** Deux fiches du groupe se contredisent-elles (emails ou dates de naissance renseignés et
 * différents) ? Signal d'homonymes possibles : on prévient, sans bloquer la fusion. */
function hasConflict(group: Client[]): boolean {
  const emails = new Set(group.map((c) => c.email.trim().toLowerCase()).filter(Boolean))
  const births = new Set(group.map((c) => normalizeBirthDate(c.birthDate)).filter(Boolean))
  return emails.size > 1 || births.size > 1
}

/** Fiche conservée par défaut : celle déjà reliée à un payeur, sinon la plus ancienne (la liste
 * des clients est triée par date de création). */

export function MergeDuplicatesDialog() {
  const { t } = useTranslation()
  const { clients, mergeClients } = useClientsStore()
  const { payers } = usePayersStore()
  function relationshipLabel(c: Client): string | null {
    if (!c.payerId || !c.payerRelationship) return null
    if (c.payerRelationship === "self") return t.clients.duplicatesRoleSelf
    const payer = payers.find((p) => p.id === c.payerId)
    return t.clients.duplicatesRoleChild.replace("{payer}", payer ? payerFullName(payer) : "—")
  }
  const { seasons, reloadActiveSeasonMap, getOtherSeasonRoster } = useSeasons()
  const { refresh: refreshTransactions } = useTransactionsStore()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [keepByGroup, setKeepByGroup] = useState<Record<string, string>>({})
  const [seasonsByClient, setSeasonsByClient] = useState<Record<string, string[]>>({})
  // Fusion manuelle : pour une même personne que la détection automatique, volontairement prudente
  // (parents/enfants), ne regroupe pas — ex. "Sonia MABIL" et "Sonia VIAUD MABIL".
  const [manualKeepId, setManualKeepId] = useState<string | null>(null)
  const [manualDropId, setManualDropId] = useState<string | null>(null)

  // Même nom normalisé, ou même email avec un nom incomplet (voir lib/client-duplicates.ts).
  const groups = useMemo(() => findDuplicateGroups(clients), [clients])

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

  const clientItems = [...clients]
    .sort((a, b) =>
      `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "fr", { sensitivity: "base" }),
    )
    .map((c) => ({ value: c.id, label: `${c.lastName} ${c.firstName}`.trim() || "—", client: c }))
  const manualKeep = clients.find((c) => c.id === manualKeepId)
  const manualDrop = clients.find((c) => c.id === manualDropId)
  const manualConflict = manualKeep && manualDrop ? hasConflict([manualKeep, manualDrop]) : false

  function describe(c: Client) {
    return [c.email || null, c.birthDate || null, relationshipLabel(c)].filter(Boolean).join(" · ")
  }

  async function handleManualMerge() {
    if (!manualKeepId || !manualDropId || manualKeepId === manualDropId) return
    setBusy(true)
    const result = await mergeClients(manualKeepId, manualDropId)
    await finish(result.ok ? 1 : 0)
    if (result.ok) {
      setManualKeepId(null)
      setManualDropId(null)
    }
  }

  function clientSelect(value: string | null, onChange: (v: string | null) => void, exclude: string | null) {
    return (
      <Select
        items={clientItems.map(({ value, label }) => ({ value, label }))}
        value={value}
        onValueChange={(v) => onChange(v ? String(v) : null)}
      >
        <SelectTrigger size="sm" className="w-full">
          <SelectValue placeholder={t.clients.duplicatesManualPick} />
        </SelectTrigger>
        <SelectContent className="max-h-64">
          <SelectGroup>
            {clientItems
              .filter((i) => i.value !== exclude)
              .map((i) => (
                <SelectItem key={i.value} value={i.value}>
                  {i.label}
                </SelectItem>
              ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    )
  }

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
            {groups.length > 0
              ? t.clients.duplicatesButton.replace("{count}", String(groups.length))
              : t.clients.duplicatesButtonNone}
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
                  <p className="text-sm font-medium">
                    {clientFullName(group.clients.find((c) => c.id === keepId) ?? group.clients[0])}
                  </p>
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
                        {relationshipLabel(c) ? (
                          <span className="text-muted-foreground">{relationshipLabel(c)}</span>
                        ) : null}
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

          <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
            <p className="text-sm font-medium">{t.clients.duplicatesManualTitle}</p>
            <p className="text-xs text-muted-foreground">{t.clients.duplicatesManualHint}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-primary">{t.clients.duplicatesKeep}</span>
                {clientSelect(manualKeepId, setManualKeepId, manualDropId)}
                {manualKeep ? <span className="text-xs text-muted-foreground">{describe(manualKeep)}</span> : null}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium">{t.clients.duplicatesManualDrop}</span>
                {clientSelect(manualDropId, setManualDropId, manualKeepId)}
                {manualDrop ? <span className="text-xs text-muted-foreground">{describe(manualDrop)}</span> : null}
              </div>
            </div>
            {manualConflict ? (
              <p className="text-xs text-destructive">{t.clients.duplicatesConflict}</p>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className="self-end"
              disabled={busy || !manualKeepId || !manualDropId || manualKeepId === manualDropId}
              onClick={handleManualMerge}
            >
              {t.clients.duplicatesMerge}
            </Button>
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline">{t.common.cancel}</Button>} />
          {groups.length > 0 ? (
            <Button onClick={handleMergeAll} disabled={busy}>
              {t.clients.duplicatesMergeAll}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
