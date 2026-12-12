"use client"

import { useState } from "react"
import { PlusIcon } from "lucide-react"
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
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group"
import { useAuth } from "@/lib/auth-context"
import { useTranslation } from "@/lib/i18n/context"
import {
  ALL_PAYMENT_METHODS,
  ASSIGNABLE_CATEGORIES,
  type Category,
  type PaymentMethod,
  type TransactionType,
} from "@/lib/mock-data"
import { usePayersStore } from "@/lib/payers-store"
import { canCreateTransaction } from "@/lib/permissions"
import { useTransactionsStore } from "@/lib/transactions-store"

const emptyForm = {
  description: "",
  amount: "",
  quantity: "",
  unitPrice: "",
  date: new Date().toISOString().slice(0, 10),
  category: "Cotisations" as Category,
  method: "especes" as PaymentMethod,
}

function parseLocaleNumber(value: string): number | null {
  const n = parseFloat(value.replace(",", "."))
  return Number.isFinite(n) ? n : null
}

/** Recalcule le montant à partir de quantité × prix unitaire (ex. une demi-journée à 20€/jour :
 * quantité 0,5, prix unitaire 20 → montant 10) quand les deux sont renseignés et valides ; sinon on
 * laisse le montant tel que l'utilisateur l'a saisi à la main. */
function computeAmount(quantity: string, unitPrice: string, fallback: string) {
  const qty = parseLocaleNumber(quantity)
  const price = parseLocaleNumber(unitPrice)
  if (qty === null || price === null) return fallback
  return (qty * price).toFixed(2)
}

export function AddTransactionDialog({
  trigger,
}: {
  trigger?: React.ReactNode
}) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { addTransaction, updateLinkedPayer, available } = useTransactionsStore()
  const { payers, findOrCreatePayerByName } = usePayersStore()
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<TransactionType>("entree")
  const [form, setForm] = useState(emptyForm)
  const [payerIsOrganization, setPayerIsOrganization] = useState(false)
  const [memberFirstName, setMemberFirstName] = useState("")
  const [memberLastName, setMemberLastName] = useState("")
  const [linkedPayerId, setLinkedPayerId] = useState<string | null>(null)
  const [showSuggestions, setShowSuggestions] = useState(false)

  // Le secrétaire peut tout consulter/modifier une transaction existante, mais ne peut pas en créer
  // une nouvelle — voir lib/permissions.ts.
  if (!canCreateTransaction(session?.role)) return null

  const memberName = payerIsOrganization
    ? memberFirstName.trim()
    : `${memberFirstName} ${memberLastName}`.trim()

  // Suggestions filtrées sur le nom déjà tapé — si rien ne correspond, la saisie libre reste
  // acceptée telle quelle : un nouveau payeur (personne ou organisme) est alors créé à la
  // validation, voir handleSubmit.
  const query = memberName.toLowerCase()
  const suggestions = query
    ? payers
        .filter((p) => `${p.firstName} ${p.lastName}`.trim().toLowerCase().includes(query))
        .slice(0, 6)
    : []

  function selectSuggestion(payer: (typeof payers)[number]) {
    setPayerIsOrganization(payer.isOrganization)
    setMemberFirstName(payer.firstName)
    setMemberLastName(payer.isOrganization ? "" : payer.lastName)
    setLinkedPayerId(payer.id)
    setShowSuggestions(false)
  }

  function resetMember() {
    setPayerIsOrganization(false)
    setMemberFirstName("")
    setMemberLastName("")
    setLinkedPayerId(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!available) {
      toast.error(t.settings.electronOnlyFeature)
      return
    }
    const id = crypto.randomUUID()
    await addTransaction({
      id,
      description: form.description,
      amount: Number(form.amount),
      date: new Date(form.date).toISOString(),
      category: form.category,
      method: form.method,
      member: memberName || null,
      type,
      status: "valide",
      quantity: parseLocaleNumber(form.quantity),
      unitPrice: parseLocaleNumber(form.unitPrice),
    })
    // Un nom tapé mais non choisi dans les suggestions doit créer (ou retrouver) un vrai payeur,
    // sinon la facturation ne pourrait jamais s'appuyer sur lui — voir findOrCreatePayerByName.
    const payerId = linkedPayerId
      ?? (memberName
        ? await findOrCreatePayerByName(
            memberFirstName.trim(),
            memberLastName.trim(),
            payerIsOrganization,
          )
        : null)
    if (payerId) {
      await updateLinkedPayer(id, payerId)
    }
    setForm(emptyForm)
    setType("entree")
    resetMember()
    setOpen(false)
    toast.success(t.transactions.savedTitle, {
      description: t.transactions.savedDescription,
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ? (
            (trigger as React.ReactElement)
          ) : (
            <Button>
              <PlusIcon data-icon="inline-start" />
              {t.transactions.addTransaction}
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{t.transactions.newDialogTitle}</DialogTitle>
            <DialogDescription>
              {t.transactions.newDialogSubtitle}
            </DialogDescription>
          </DialogHeader>

          <FieldGroup className="py-4">
            <Field>
              <FieldLabel>{t.transactions.operationDirectionLabel}</FieldLabel>
              <ToggleGroup
                value={[type]}
                onValueChange={(v) => v[0] && setType(v[0] as TransactionType)}
                className="w-full"
              >
                <ToggleGroupItem value="entree" className="flex-1">
                  {t.transactionDetail.directionIn}
                </ToggleGroupItem>
                <ToggleGroupItem value="sortie" className="flex-1">
                  {t.transactionDetail.directionOut}
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field>
              <FieldLabel htmlFor="tx-desc">{t.transactions.descriptionLabel}</FieldLabel>
              <Input
                id="tx-desc"
                placeholder={t.transactions.descriptionPlaceholder}
                required
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel htmlFor="tx-quantity">{t.transactions.quantityLabel}</FieldLabel>
                <Input
                  id="tx-quantity"
                  type="number"
                  step="0.5"
                  min="0"
                  placeholder="1"
                  value={form.quantity}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      quantity: e.target.value,
                      amount: computeAmount(e.target.value, f.unitPrice, f.amount),
                    }))
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="tx-unit-price">{t.transactions.unitPriceLabel}</FieldLabel>
                <Input
                  id="tx-unit-price"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={form.unitPrice}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      unitPrice: e.target.value,
                      amount: computeAmount(f.quantity, e.target.value, f.amount),
                    }))
                  }
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel htmlFor="tx-amount">{t.transactions.amountLabel}</FieldLabel>
                <Input
                  id="tx-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  required
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="tx-date">{t.transactionDetail.date}</FieldLabel>
                <Input
                  id="tx-date"
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel>{t.transactionDetail.category}</FieldLabel>
                <Select
                  defaultValue="Cotisations"
                  value={form.category}
                  onValueChange={(v) => v && setForm((f) => ({ ...f, category: v as Category }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t.common.choose} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {ASSIGNABLE_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {t.categories[c]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>{t.transactionDetail.method}</FieldLabel>
                <Select
                  defaultValue="especes"
                  value={form.method}
                  onValueChange={(v) => v && setForm((f) => ({ ...f, method: v as PaymentMethod }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t.common.choose} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {ALL_PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {t.methods[m]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="relative">
              <FieldLabel>{t.transactions.linkedMemberOptionalLabel}</FieldLabel>
              <Field orientation="horizontal" className="mt-1.5 mb-2">
                <FieldLabel htmlFor="tx-payer-is-organization" className="text-xs font-normal text-muted-foreground">
                  {t.payers.isOrganizationLabel}
                </FieldLabel>
                <Switch
                  id="tx-payer-is-organization"
                  checked={payerIsOrganization}
                  onCheckedChange={(checked) => {
                    setPayerIsOrganization(checked)
                    if (checked) setMemberLastName("")
                    setLinkedPayerId(null)
                  }}
                />
              </Field>

              {payerIsOrganization ? (
                <Input
                  id="tx-member-org"
                  placeholder={t.payers.organizationNameLabel}
                  autoComplete="off"
                  value={memberFirstName}
                  onChange={(e) => {
                    setMemberFirstName(e.target.value)
                    setLinkedPayerId(null)
                    setShowSuggestions(true)
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setShowSuggestions(false)}
                />
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  <Input
                    id="tx-member-first"
                    placeholder={t.clients.colFirstName}
                    autoComplete="off"
                    value={memberFirstName}
                    onChange={(e) => {
                      setMemberFirstName(e.target.value)
                      setLinkedPayerId(null)
                      setShowSuggestions(true)
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setShowSuggestions(false)}
                  />
                  <Input
                    id="tx-member-last"
                    placeholder={t.clients.colLastName}
                    autoComplete="off"
                    value={memberLastName}
                    onChange={(e) => {
                      setMemberLastName(e.target.value)
                      setLinkedPayerId(null)
                      setShowSuggestions(true)
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setShowSuggestions(false)}
                  />
                </div>
              )}

              {showSuggestions && suggestions.length > 0 ? (
                <div className="absolute top-full z-10 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                  {suggestions.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="block w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        selectSuggestion(p)
                      }}
                    >
                      {`${p.firstName} ${p.lastName}`.trim()}
                    </button>
                  ))}
                </div>
              ) : null}
              <FieldDescription>
                {t.transactions.linkedMemberHint}
              </FieldDescription>
            </div>
          </FieldGroup>

          <DialogFooter>
            <DialogClose render={<Button variant="outline">{t.common.cancel}</Button>} />
            <Button type="submit">{t.common.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
