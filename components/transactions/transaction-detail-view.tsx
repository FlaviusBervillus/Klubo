"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  ArrowLeftIcon,
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  CalendarIcon,
  TagIcon,
  UserIcon,
  FileTextIcon,
  ImageIcon,
  DownloadIcon,
  CreditCardIcon,
  ChevronDownIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { MethodBadge, StatusBadge, Amount } from "@/components/finance-badges"
import { ReceiptPreviewDialog } from "@/components/transactions/receipt-preview-dialog"
import { useClientsStore } from "@/lib/clients-store"
import { clientFullName, findLinkedChildren, normalizeClientName, payerFullName } from "@/lib/client-payments"
import { applyCotisationAutoMatch } from "@/lib/cotisation-matching"
import { useDisciplinesStore } from "@/lib/disciplines-store"
import { applyEquipmentAutoMatch } from "@/lib/equipment-matching"
import { useEquipmentStore } from "@/lib/equipment-store"
import { usePayersStore } from "@/lib/payers-store"
import { useClubSettings } from "@/lib/club-settings"
import { useTranslation } from "@/lib/i18n/context"
import {
  ASSIGNABLE_CATEGORIES,
  formatDate,
  formatEuro,
  type Category,
  type Transaction,
} from "@/lib/mock-data"
import { useSeasonClients } from "@/lib/seasons-store"
import { useTransactionsStore } from "@/lib/transactions-store"

export function TransactionDetailView() {
  const { t } = useTranslation()
  const searchParams = useSearchParams()
  const router = useRouter()
  const id = searchParams.get("id") ?? ""
  const {
    getTransaction,
    loaded,
    categorize: categorizeInStore,
    updateMember: updateMemberInStore,
    updateDescription: updateDescriptionInStore,
    updateLinkedClient: updateLinkedClientInStore,
    updateLinkedPayer: updateLinkedPayerInStore,
    deleteTransaction: deleteTransactionInStore,
  } = useTransactionsStore()
  const { clients, updateClient } = useClientsStore()
  const { payers } = usePayersStore()
  const { setClientSeasonInfo, hasActiveSeason } = useSeasonClients()
  const { disciplines } = useDisciplinesStore()
  const prices = Object.fromEntries(disciplines.map((d) => [d.label, d.price]))
  const { items: equipmentItems, updateItem: updateEquipmentItem } = useEquipmentStore()
  const tx = getTransaction(id)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)

  if (!loaded) return null
  if (!tx) {
    return (
      <p className="text-sm text-muted-foreground">
        {t.transactions.noResults}
      </p>
    )
  }

  const signed = tx.type === "entree" ? tx.amount : -tx.amount

  // tx.amount reflète déjà le montant restant après un éventuel remboursement (voir
  // stripe-sync.js) : le montant brut d'origine et le montant remboursé se lisent dans le
  // payload Stripe brut, seule source qui garde la trace de la charge avant remboursement.
  const stripeRaw = tx.stripe?.raw as { amount?: number; amount_refunded?: number } | undefined
  const originalGrossAmount = stripeRaw?.amount != null ? stripeRaw.amount / 100 : tx.amount
  const refundedAmount = stripeRaw?.amount_refunded ? stripeRaw.amount_refunded / 100 : 0

  const txId = tx.id
  const txMember = tx.member
  const txAmount = tx.amount
  const txDescription = tx.description
  // Une écriture Stripe/bancaire est remplie automatiquement par la synchro — seule une écriture
  // saisie à la main (espèces/chèque, jamais produite par Stripe) doit pouvoir être corrigée après
  // coup sans risquer de désynchroniser la source externe.
  const isManualCashOrCheque = !tx.stripe && (tx.method === "especes" || tx.method === "cheque")
  // Toute écriture saisie à la main (jamais produite par la synchro Stripe, y compris les tentatives
  // échouées "pi_…") peut être supprimée — même règle que deleteManualTransaction côté Electron.
  const isManualEntry = !tx.stripe && tx.method !== "stripe" && !tx.id.startsWith("pi_")

  async function confirmDelete() {
    setDeleteBusy(true)
    const result = await deleteTransactionInStore(txId)
    setDeleteBusy(false)
    if (!result.ok) {
      toast.error(result.error ?? t.transactionDetail.deleteError)
      return
    }
    setDeleteOpen(false)
    toast.success(t.transactionDetail.deleted)
    router.push("/transactions")
  }

  function openReceiptPreview() {
    setPreviewOpen(true)
  }

  function changeCategory(targetCategory: Category) {
    categorizeInStore(txId, targetCategory)
    toast.success(t.transactions.categoryChanged, {
      description: t.categories[targetCategory],
    })
    if (targetCategory === "Cotisations") {
      applyCotisationAutoMatch({ member: txMember, amount: txAmount }, clients, prices, {
        hasActiveSeason,
        setClientSeasonInfo,
        updateClient,
      }).then((result) => {
        if (!result) return
        toast.success(
          result.courseUpdated
            ? t.transactions.cotisationMatchedCourse
                .replace("{name}", result.clientName)
                .replace("{course}", t.courseTypes[result.courseUpdated] ?? result.courseUpdated)
            : t.transactions.cotisationMatchedPaid.replace("{name}", result.clientName),
        )
      })
    }
    if (targetCategory === "Équipements") {
      applyEquipmentAutoMatch(txAmount, equipmentItems, updateEquipmentItem, txDescription).then((result) => {
        if (!result) return
        toast.success(
          t.transactions.equipmentMatched
            .replace("{label}", result.label)
            .replace("{stock}", String(result.remainingStock)),
          result.alreadyEmpty ? { description: t.transactions.equipmentAlreadyEmpty } : undefined,
        )
      })
    }
  }

  const categoryItems = ASSIGNABLE_CATEGORIES.map((c) => ({
    value: c,
    label: t.categories[c],
  }))

  // "Nom Prénom" partout dans ce détail : c'est l'ordre des listes Payeurs/Adhérents.
  const displayName = (p: { firstName: string; lastName: string }) => `${p.lastName} ${p.firstName}`.trim()
  const byDisplayName = <T extends { firstName: string; lastName: string }>(a: T, b: T) =>
    displayName(a).localeCompare(displayName(b), "fr", { sensitivity: "base" })

  const sortedClients = [...clients].sort(byDisplayName)
  const clientSelectItems = [
    { value: "none", label: t.transactionDetail.none },
    ...sortedClients.map((c) => ({ value: c.id, label: displayName(c) })),
  ]

  // Un payeur qui est lui-même adhérent (fiche adhérent "self", ou même nom qu'un adhérent) se choisit
  // UNIQUEMENT via "Adhérent lié" — sinon on risquerait de saisir la même personne deux fois.
  const clientNames = new Set(clients.map((c) => normalizeClientName(clientFullName(c))))
  const selfPayerIds = new Set(
    clients.filter((c) => c.payerId && c.payerRelationship === "self").map((c) => c.payerId as string),
  )
  const isAdherentPayer = (p: (typeof payers)[number]) =>
    selfPayerIds.has(p.id) || clientNames.has(normalizeClientName(payerFullName(p)))
  const payerOnlyOptions = payers.filter((p) => !isAdherentPayer(p)).sort(byDisplayName)

  // Le champ affiche la fiche payeur liée (et non le texte figé de la transaction) : un renommage
  // dans l'onglet Payeurs se voit donc immédiatement ici.
  const linkedPayer = tx.linkedPayerId ? payers.find((p) => p.id === tx.linkedPayerId) : undefined
  const payerInputValue = linkedPayer ? displayName(linkedPayer) : (tx.member ?? "")

  /** Cherche une personne par nom, saisi dans un ordre ou l'autre ("Nom Prénom" ou "Prénom Nom"). */
  function matchesName(p: { firstName: string; lastName: string }, value: string) {
    const v = normalizeClientName(value)
    return (
      normalizeClientName(`${p.lastName} ${p.firstName}`) === v ||
      normalizeClientName(`${p.firstName} ${p.lastName}`) === v
    )
  }

  // Cas fréquent : un parent règle la cotisation de son enfant, la transaction reste à son nom —
  // on le détecte (via le payeur, pas l'adhérent) pour proposer de réattribuer directement à
  // l'enfant inscrit.
  const matchedPayer = tx.member
    ? payers.find((p) => normalizeClientName(payerFullName(p)) === normalizeClientName(tx.member!))
    : undefined
  const linkedChildren = matchedPayer ? findLinkedChildren(matchedPayer, clients) : []

  function reassignToChild(childId: string) {
    updateLinkedClientInStore(txId, childId)
  }

  /** Saisir un nom dans "Payeur lié" doit vraiment LIER un payeur (pas juste afficher du texte) pour
   * que la facture puisse être générée même quand Stripe n'a fourni aucun nom (carte sans nom de
   * facturation) ou pour un stagiaire sans fiche existante — on retrouve ou crée le payeur
   * correspondant, et ce lien explicite survit à toute resynchro Stripe (voir resolveClientForInvoice). */
  async function updateMemberAndLinkPayer(value: string) {
    if (!value) {
      await updateMemberInStore(txId, null)
      await updateLinkedPayerInStore(txId, null)
      return
    }
    // Nom d'un adhérent : on le rattache comme adhérent (et son propre payeur s'il en a un) au lieu
    // de créer une fiche payeur en double.
    const adherent = clients.find((c) => matchesName(c, value))
    if (adherent) {
      await selectAdherent(adherent.id)
      toast.info(t.transactionDetail.payerIsAdherent.replace("{name}", displayName(adherent)))
      return
    }
    const existing = payerOnlyOptions.find((p) => matchesName(p, value))
    if (existing) {
      await selectExistingPayer(existing)
      return
    }
    const electronApi = window.electronAPI
    if (!electronApi) return
    // Saisie attendue dans l'ordre affiché : "Nom Prénom".
    const parts = value.trim().split(/\s+/)
    const lastName = parts[0] || ""
    const firstName = parts.slice(1).join(" ") || ""
    await updateMemberInStore(txId, `${firstName} ${lastName}`.trim())
    const payerId = await electronApi.db.findOrCreatePayerByName(firstName, lastName)
    await updateLinkedPayerInStore(txId, payerId)
  }

  /** Adhérent lié : s'il est son propre payeur, la transaction est aussi liée à cette fiche payeur —
   * pas besoin de le ressaisir dans "Payeur lié". */
  async function selectAdherent(clientId: string | null) {
    await updateLinkedClientInStore(txId, clientId)
    const client = clientId ? clients.find((c) => c.id === clientId) : undefined
    if (client && client.payerRelationship === "self" && client.payerId) {
      await updateMemberInStore(txId, clientFullName(client))
      await updateLinkedPayerInStore(txId, client.payerId)
    }
  }

  /** Choisir un payeur déjà existant dans le menu (voir DropdownMenu ci-dessous) : lie directement
   * son id, sans repasser par findOrCreatePayerByName — évite tout risque de doublon par variation
   * de casse/espaces, et remplace le menu déroulant natif <datalist>, dont la liste ne défilait pas
   * correctement une fois longue. */
  async function selectExistingPayer(payer: (typeof payers)[number]) {
    const name = `${payer.firstName} ${payer.lastName}`.trim()
    await updateMemberInStore(txId, name || null)
    await updateLinkedPayerInStore(txId, payer.id)
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <Button
        variant="ghost"
        size="sm"
        className="w-fit -ml-2 text-muted-foreground"
        nativeButton={false}
        render={<Link href="/transactions" />}
      >
        <ArrowLeftIcon data-icon="inline-start" />
        {t.transactionDetail.back}
      </Button>

      <Dialog open={deleteOpen} onOpenChange={(open) => !deleteBusy && setDeleteOpen(open)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.transactionDetail.deleteConfirmTitle}</DialogTitle>
            <DialogDescription>
              {t.transactionDetail.deleteConfirmDescription.replace("{name}", tx.description)}
              {tx.invoiceNumber
                ? " " + t.transactionDetail.deleteConfirmInvoice.replace("{number}", tx.invoiceNumber)
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">{t.common.cancel}</Button>} />
            <Button variant="destructive" onClick={confirmDelete} disabled={deleteBusy}>
              {t.transactionDetail.deleteButton}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {tx.id}
            </span>
            <StatusBadge status={tx.status} />
          </div>
          {isManualCashOrCheque ? (
            <Input
              key={`${tx.id}-desc-${tx.description}`}
              defaultValue={tx.description}
              className="h-9 w-full max-w-md border-transparent bg-transparent px-0 text-2xl font-semibold tracking-tight hover:border-input hover:px-2 focus-visible:px-2"
              onBlur={(e) => {
                const value = e.target.value.trim()
                if (value && value !== tx.description) {
                  updateDescriptionInStore(txId, value)
                }
              }}
            />
          ) : (
            <h2 className="text-2xl font-semibold tracking-tight">
              {tx.description}
            </h2>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Amount value={signed} className="text-3xl" />
          {isManualEntry ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-destructive"
              aria-label={t.transactionDetail.deleteButton}
              title={t.transactionDetail.deleteButton}
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2Icon className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t.transactionDetail.metadata}
            </CardTitle>
            <CardDescription>
              {t.transactionDetail.metadataSubtitle}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-0">
            <MetaRow icon={CalendarIcon} label={t.transactionDetail.date}>
              {formatDate(tx.date, true)}
            </MetaRow>
            <Separator />
            <MetaRow
              icon={tx.type === "entree" ? ArrowDownLeftIcon : ArrowUpRightIcon}
              label={t.transactionDetail.direction}
            >
              {tx.type === "entree"
                ? t.transactionDetail.directionIn
                : t.transactionDetail.directionOut}
            </MetaRow>
            <Separator />
            <MetaRow icon={CreditCardIcon} label={t.transactionDetail.exactAmount}>
              <span className="font-mono tabular-nums">
                {formatEuro(tx.amount)}
              </span>
            </MetaRow>
            <Separator />
            <MetaRow icon={TagIcon} label={t.transactionDetail.category}>
              {tx.status === "a_categoriser" ? (
                <Badge
                  variant="outline"
                  className="border-warning/40 bg-warning/15 text-[oklch(0.45_0.12_55)] dark:text-[oklch(0.82_0.14_65)]"
                >
                  {t.statuses.a_categoriser}
                </Badge>
              ) : (
                <Select
                  items={categoryItems}
                  value={tx.category}
                  onValueChange={(v) => changeCategory(v as Category)}
                >
                  <SelectTrigger size="sm" className="h-7 border-transparent bg-transparent pr-1.5 pl-2 font-medium hover:border-input">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {categoryItems.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              )}
            </MetaRow>
            <Separator />
            <MetaRow icon={CreditCardIcon} label={t.transactionDetail.method}>
              <MethodBadge method={tx.method} />
            </MetaRow>
            <Separator />
            <MetaRow icon={UserIcon} label={t.transactionDetail.linkedMember}>
              <div className="flex items-center gap-0.5">
                <Input
                  key={`${tx.id}-${payerInputValue}`}
                  defaultValue={payerInputValue}
                  placeholder={t.transactionDetail.none}
                  className="h-7 w-36 border-transparent bg-transparent px-2 text-right text-sm font-medium hover:border-input"
                  onBlur={(e) => {
                    const value = e.target.value.trim()
                    if (value !== payerInputValue) {
                      updateMemberAndLinkPayer(value)
                    }
                  }}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-6"
                        aria-label={t.transactionDetail.pickExistingPayer}
                      />
                    }
                  >
                    <ChevronDownIcon className="size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-64">
                    {payerOnlyOptions.length === 0 ? (
                      <DropdownMenuItem disabled>{t.transactionDetail.none}</DropdownMenuItem>
                    ) : (
                      payerOnlyOptions.map((p) => (
                        <DropdownMenuItem key={p.id} onClick={() => selectExistingPayer(p)}>
                          {displayName(p)}
                        </DropdownMenuItem>
                      ))
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </MetaRow>
            <Separator />
            <MetaRow icon={UserIcon} label={t.transactionDetail.linkedAdherentLabel}>
              <Select
                items={clientSelectItems}
                value={tx.linkedClientId ?? "none"}
                onValueChange={(v) => selectAdherent(v && v !== "none" ? v : null)}
              >
                <SelectTrigger size="sm" className="h-7 border-transparent bg-transparent pr-1.5 pl-2 font-medium hover:border-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="none">{t.transactionDetail.none}</SelectItem>
                    {sortedClients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {displayName(c)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </MetaRow>
            <p className="px-1 pb-1 text-xs text-muted-foreground">{t.transactionDetail.linkedAdherentHint}</p>
            <Separator />
            <MetaRow icon={FileTextIcon} label={t.transactionDetail.invoiceNumber}>
              <span className="font-mono text-sm">{tx.invoiceNumber || t.transactionDetail.invoiceNumberPending}</span>
            </MetaRow>
            {linkedChildren.length > 0 && !tx.linkedClientId ? (
              <div className="flex flex-wrap items-center gap-1.5 px-1 pt-2 pb-1">
                <span className="text-xs text-muted-foreground">
                  {t.transactionDetail.guardianHint}
                </span>
                {linkedChildren.map((child) => (
                  <Button
                    key={child.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => reassignToChild(child.id)}
                  >
                    {clientFullName(child)}
                  </Button>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="text-base">
              {t.transactionDetail.receipt}
            </CardTitle>
            <CardDescription>
              {tx.justificatif ? tx.justificatif.name : t.transactionDetail.receiptPreviewHint}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed bg-muted/40 p-6">
              <ReceiptPreview tx={tx} />
            </div>
            <Button variant="outline" className="w-full" onClick={openReceiptPreview}>
              <DownloadIcon data-icon="inline-start" />
              {t.transactionDetail.downloadReceipt}
            </Button>
          </CardContent>
        </Card>
      </div>

      {tx.stripe ? (
        <Card>
          <CardContent className="pt-6">
            <Accordion defaultValue={["stripe"]}>
              <AccordionItem value="stripe" className="border-0">
                <AccordionTrigger className="hover:no-underline">
                  <span className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-md bg-[oklch(0.55_0.13_265)]/12 text-[oklch(0.5_0.15_265)] dark:text-[oklch(0.75_0.12_265)]">
                      <CreditCardIcon className="size-4" />
                    </span>
                    {t.transactionDetail.stripeDetails}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <StripeStat label={t.transactionDetail.grossAmount}>
                      {formatEuro(originalGrossAmount)}
                    </StripeStat>
                    <StripeStat label={t.transactionDetail.stripeFee}>
                      <span className="text-destructive">
                        − {formatEuro(tx.stripe.fee)}
                      </span>
                    </StripeStat>
                    {refundedAmount > 0 ? (
                      <StripeStat label={t.transactionDetail.refundedAmount}>
                        <span className="text-[oklch(0.5_0.15_265)] dark:text-[oklch(0.75_0.12_265)]">
                          − {formatEuro(refundedAmount)}
                        </span>
                      </StripeStat>
                    ) : null}
                    <StripeStat label={t.transactionDetail.netAmount}>
                      <span className="text-success dark:text-[oklch(0.74_0.14_155)]">
                        {formatEuro(tx.stripe.net)}
                      </span>
                    </StripeStat>
                  </div>

                  <dl className="flex flex-col gap-2 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-muted-foreground">PaymentIntent</dt>
                      <dd className="font-mono text-xs">
                        {tx.stripe.paymentIntentId}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-muted-foreground">Charge</dt>
                      <dd className="font-mono text-xs">
                        {tx.stripe.chargeId}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t.transactionDetail.rawPayload}
                    </span>
                    <pre className="max-h-72 overflow-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed">
                      {JSON.stringify(tx.stripe.raw, null, 2)}
                    </pre>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </CardContent>
        </Card>
      ) : null}

      <ReceiptPreviewDialog transactionId={previewOpen ? tx.id : null} onOpenChange={setPreviewOpen} />
    </div>
  )
}

function MetaRow({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="size-4" />
        {label}
      </span>
      <span className="text-right text-sm font-medium">{children}</span>
    </div>
  )
}

function StripeStat({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-card p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono text-lg font-semibold tabular-nums">
        {children}
      </span>
    </div>
  )
}

function ReceiptPreview({ tx }: { tx: Transaction }) {
  const { t } = useTranslation()
  const isImage = tx.justificatif?.type === "image"
  return (
    <Dialog>
      <DialogTrigger
        render={
          <button
            type="button"
            className="group/preview flex w-full max-w-xs flex-col gap-3 rounded-md border bg-card p-4 text-left shadow-sm transition-colors hover:border-ring"
          />
        }
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {isImage ? (
              <ImageIcon className="size-3.5" />
            ) : (
              <FileTextIcon className="size-3.5" />
            )}
            {isImage ? t.transactionDetail.imageLabel : t.transactionDetail.pdfLabel}
          </span>
          <Badge variant="secondary" className="text-[10px]">
            {t.transactionDetail.receipt}
          </Badge>
        </div>
        <ReceiptDocument tx={tx} />
        <span className="text-center text-xs text-muted-foreground opacity-0 transition-opacity group-hover/preview:opacity-100">
          {t.transactionDetail.clickToEnlarge}
        </span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx.justificatif?.name}</DialogTitle>
          <DialogDescription>
            {t.transactionDetail.previewDescriptionPrefix} {tx.id}.
          </DialogDescription>
        </DialogHeader>
        <ReceiptDocument tx={tx} large />
      </DialogContent>
    </Dialog>
  )
}

function ReceiptDocument({
  tx,
  large = false,
}: {
  tx: Transaction
  large?: boolean
}) {
  const { settings } = useClubSettings()
  const { t } = useTranslation()

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-md border bg-background p-4 font-mono",
        large ? "text-sm" : "text-[11px]",
      )}
    >
      <div className="flex flex-col items-center gap-0.5 border-b border-dashed pb-3 text-center">
        <span className="font-semibold">{settings.name}</span>
        <span className="text-muted-foreground">{t.transactionDetail.receiptDocTitle}</span>
      </div>
      <dl className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{t.transactionDetail.date}</dt>
          <dd>{formatDate(tx.date, true)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{t.transactionDetail.reference}</dt>
          <dd className="max-w-40 truncate text-right" title={tx.id}>
            {tx.id}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{t.transactionDetail.reason}</dt>
          <dd className="max-w-40 truncate text-right">{tx.description}</dd>
        </div>
        {tx.member ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t.transactionDetail.linkedMember}</dt>
            <dd>{tx.member}</dd>
          </div>
        ) : null}
      </dl>
      <Separator />
      <div className="flex items-center justify-between font-semibold">
        <span>{t.common.total}</span>
        <span className="tabular-nums">{formatEuro(tx.amount)}</span>
      </div>
    </div>
  )
}
