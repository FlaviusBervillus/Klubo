"use client"

import { useEffect, useRef, useState } from "react"
import { ImageUpIcon, StampIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useClubSettings } from "@/lib/club-settings"
import { useTranslation } from "@/lib/i18n/context"

function ImageFieldUpload({
  label,
  value,
  onChange,
  changeLabel,
  removeLabel,
}: {
  label: string
  value: string | null
  onChange: (dataUrl: string | null) => void
  changeLabel: string
  removeLabel: string
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => onChange(String(reader.result))
    reader.readAsDataURL(file)
    e.target.value = ""
  }

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex items-center gap-3">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt={label} className="size-full object-contain" />
          ) : (
            <StampIcon className="size-6 text-muted-foreground" />
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleChange}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
          <ImageUpIcon data-icon="inline-start" />
          {changeLabel}
        </Button>
        {value ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={removeLabel}
            onClick={() => onChange(null)}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
    </Field>
  )
}

export function ClubIdentityCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const { settings, update } = useClubSettings()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [name, setName] = useState(settings.name)
  const [season, setSeason] = useState(settings.season)
  const [stripeAccountName, setStripeAccountName] = useState(
    settings.stripeAccountName,
  )
  const [address, setAddress] = useState(settings.address)
  const [phone, setPhone] = useState(settings.phone)
  const [rna, setRna] = useState(settings.rna)
  const [siret, setSiret] = useState(settings.siret)
  const [iban, setIban] = useState(settings.iban)
  const [bic, setBic] = useState(settings.bic)
  const [tvaMention, setTvaMention] = useState(settings.tvaMention)
  const [insuranceText, setInsuranceText] = useState(settings.insuranceText)
  const [signatoryRole, setSignatoryRole] = useState(settings.signatoryRole ?? "")

  useEffect(() => {
    setName(settings.name)
    setSeason(settings.season)
    setStripeAccountName(settings.stripeAccountName)
    setAddress(settings.address)
    setPhone(settings.phone)
    setRna(settings.rna)
    setSiret(settings.siret)
    setIban(settings.iban)
    setBic(settings.bic)
    setTvaMention(settings.tvaMention)
    setInsuranceText(settings.insuranceText)
    setSignatoryRole(settings.signatoryRole ?? "")
  }, [
    settings.name,
    settings.season,
    settings.stripeAccountName,
    settings.address,
    settings.phone,
    settings.rna,
    settings.siret,
    settings.iban,
    settings.bic,
    settings.tvaMention,
    settings.insuranceText,
    settings.signatoryRole,
  ])

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      update({ logoUrl: String(reader.result) })
    }
    reader.readAsDataURL(file)
    e.target.value = ""
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await update({
      name,
      season,
      stripeAccountName,
      address,
      phone,
      rna,
      siret,
      iban,
      bic,
      tvaMention,
      insuranceText,
      signatoryRole,
    })
    toast.success(t.settings.identitySaved)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.settings.clubIdentityTitle}</CardTitle>
        <CardDescription>{t.settings.clubIdentitySubtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-6 sm:flex-row">
        <fieldset disabled={!canEdit} className="contents">
          <div className="flex flex-col items-center gap-2">
            <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted">
              {settings.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={settings.logoUrl}
                  alt={settings.name}
                  className="size-full object-cover"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src="/klubo-icon.svg" alt="Klubo" className="size-full" />
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleLogoChange}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImageUpIcon data-icon="inline-start" />
              {t.settings.changeLogo}
            </Button>
            {settings.logoUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={() => update({ logoUrl: null })}
              >
                <XIcon data-icon="inline-start" />
                {t.settings.removeLogo}
              </Button>
            ) : null}
          </div>

          <FieldGroup className="flex-1">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="club-name">
                  {t.settings.fieldClubName}
                </FieldLabel>
                <Input
                  id="club-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="club-season">
                  {t.settings.fieldSeason}
                </FieldLabel>
                <Input
                  id="club-season"
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  placeholder="Saison 2026 — 2027"
                  required
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="club-stripe-name">
                {t.settings.fieldStripeAccountName}
              </FieldLabel>
              <Input
                id="club-stripe-name"
                value={stripeAccountName}
                onChange={(e) => setStripeAccountName(e.target.value)}
                placeholder="USJA Kung-Fu — Cotisations"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="club-address">
                  {t.settings.fieldAddress}
                </FieldLabel>
                <Input
                  id="club-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="14 Rue Louis Armand, 44470 Carquefou"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="club-phone">
                  {t.settings.fieldPhone}
                </FieldLabel>
                <Input
                  id="club-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+33 6 79 81 95 05"
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="club-rna">{t.settings.fieldRna}</FieldLabel>
                <Input
                  id="club-rna"
                  value={rna}
                  onChange={(e) => setRna(e.target.value)}
                  placeholder="W442029842"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="club-siret">{t.settings.fieldSiret}</FieldLabel>
                <Input
                  id="club-siret"
                  value={siret}
                  onChange={(e) => setSiret(e.target.value)}
                  placeholder="123 456 789 00012"
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="club-iban">{t.settings.fieldIban}</FieldLabel>
                <Input
                  id="club-iban"
                  value={iban}
                  onChange={(e) => setIban(e.target.value)}
                  placeholder="FR76 XXXX XXXX XXXX XXXX XXXX XXX"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="club-bic">{t.settings.fieldBic}</FieldLabel>
                <Input
                  id="club-bic"
                  value={bic}
                  onChange={(e) => setBic(e.target.value)}
                  placeholder="XXXXXXXX"
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="club-tva-mention">{t.settings.fieldTvaMention}</FieldLabel>
              <Input
                id="club-tva-mention"
                value={tvaMention}
                onChange={(e) => setTvaMention(e.target.value)}
                placeholder="TVA non applicable, art. 261-7-1° a du CGI"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="club-insurance">{t.settings.fieldInsuranceText}</FieldLabel>
              <Textarea
                id="club-insurance"
                rows={2}
                value={insuranceText}
                onChange={(e) => setInsuranceText(e.target.value)}
                placeholder={t.settings.fieldInsuranceTextPlaceholder}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <ImageFieldUpload
                label={t.settings.fieldStamp}
                changeLabel={t.settings.changeStamp}
                removeLabel={t.settings.removeStamp}
                value={settings.stampUrl}
                onChange={(url) => update({ stampUrl: url })}
              />
              <ImageFieldUpload
                label={t.settings.fieldSignature}
                changeLabel={t.settings.changeSignature}
                removeLabel={t.settings.removeSignature}
                value={settings.signatureUrl}
                onChange={(url) => update({ signatureUrl: url })}
              />
            </div>
            <Field>
              <FieldLabel htmlFor="club-signatory-role">
                {t.settings.fieldSignatoryRole}
              </FieldLabel>
              <Input
                id="club-signatory-role"
                value={signatoryRole}
                onChange={(e) => setSignatoryRole(e.target.value)}
                placeholder={t.settings.signatoryRolePlaceholder}
              />
            </Field>
            <Button type="submit" className="w-fit">
              {t.common.save}
            </Button>
          </FieldGroup>
        </fieldset>
        </form>
      </CardContent>
    </Card>
  )
}
