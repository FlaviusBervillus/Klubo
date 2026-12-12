"use client"

import { useState } from "react"
import { MonitorXIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ForgotPasswordDialog } from "@/components/account/forgot-password-dialog"
import { LanguageToggle } from "@/components/language-toggle"
import { useAuth } from "@/lib/auth-context"
import { useClubSettings } from "@/lib/club-settings"
import { useTranslation } from "@/lib/i18n/context"
import type { Role } from "@/lib/mock-data"

// Pas "admin" : une personne qui rejoint un club déjà existant sur le NAS crée son propre compte,
// jamais un compte administrateur (voir createUserAccount dans lib/auth-context.tsx) — seul un
// admin déjà connecté peut promouvoir quelqu'un via Utilisateurs.
const JOINABLE_ROLES: Role[] = ["tresorier", "president", "secretaire"]

export default function LoginPage() {
  const { available, needsSetup, needsUserAccount, login, createFirstAdmin, createUserAccount } =
    useAuth()
  const { t } = useTranslation()
  const { settings } = useClubSettings()
  // Déclenché manuellement depuis le bouton "Créer un compte" du panneau de connexion — distinct de
  // needsUserAccount, qui ne force cet écran qu'une fois, au tout premier démarrage sur un poste qui
  // vient de rejoindre un club déjà existant (voir lib/auth-context.tsx).
  const [wantsCreateAccount, setWantsCreateAccount] = useState(false)

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 p-4">
      <div className="absolute top-4 right-4">
        <LanguageToggle />
      </div>

      <div className="flex flex-col items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/klubo-logo.svg" alt="Klubo" className="h-16 w-auto" />
        <div className="flex items-center gap-2">
          {settings.logoUrl ? (
            <div className="flex size-8 items-center justify-center overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={settings.logoUrl}
                alt={settings.name}
                className="size-full object-cover"
              />
            </div>
          ) : null}
          <span className="text-sm font-medium text-muted-foreground">
            {settings.name}
          </span>
        </div>
      </div>

      {!available ? (
        <DesktopRequiredCard />
      ) : needsSetup ? (
        <SetupCard onCreate={createFirstAdmin} />
      ) : needsUserAccount || wantsCreateAccount ? (
        <CreateAccountCard
          onCreate={createUserAccount}
          onBack={needsUserAccount ? undefined : () => setWantsCreateAccount(false)}
        />
      ) : (
        <LoginCard onLogin={login} onCreateAccount={() => setWantsCreateAccount(true)} />
      )}
    </div>
  )
}

function DesktopRequiredCard() {
  const { t } = useTranslation()
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <MonitorXIcon className="size-5" />
          {t.login.desktopRequiredTitle}
        </CardTitle>
        <CardDescription>{t.login.desktopRequiredDescription}</CardDescription>
      </CardHeader>
    </Card>
  )
}

function SetupCard({
  onCreate,
}: {
  onCreate: (input: { name: string; email: string; password: string }) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 6) {
      setError(t.account.passwordTooShort)
      return
    }
    if (password !== confirm) {
      setError(t.account.passwordMismatch)
      return
    }
    await onCreate({ name, email, password })
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">{t.login.setupTitle}</CardTitle>
        <CardDescription>{t.login.setupDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="setup-name">{t.account.name}</FieldLabel>
              <Input id="setup-name" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-email">{t.login.email}</FieldLabel>
              <Input
                id="setup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-password">{t.login.password}</FieldLabel>
              <Input
                id="setup-password"
                type="password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setError("")
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-confirm">
                {t.account.confirmNewPassword}
              </FieldLabel>
              <Input
                id="setup-confirm"
                type="password"
                required
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value)
                  setError("")
                }}
              />
            </Field>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full">
              {t.login.setupSubmit}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

function CreateAccountCard({
  onCreate,
  onBack,
}: {
  onCreate: (input: {
    name: string
    email: string
    password: string
    role: Role
  }) => Promise<boolean>
  /** Absent lors du flux de premier démarrage forcé (needsUserAccount) : il n'y a alors personne à
   * qui revenir se connecter puisque ce poste n'a encore aucun compte local. */
  onBack?: () => void
}) {
  const { t } = useTranslation()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<Role>("secretaire")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 6) {
      setError(t.account.passwordTooShort)
      return
    }
    if (password !== confirm) {
      setError(t.account.passwordMismatch)
      return
    }
    await onCreate({ name, email, password, role })
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">{t.login.createAccountTitle}</CardTitle>
        <CardDescription>{t.login.createAccountDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="create-account-name">{t.account.name}</FieldLabel>
              <Input
                id="create-account-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="create-account-email">{t.login.email}</FieldLabel>
              <Input
                id="create-account-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>{t.login.createAccountRoleLabel}</FieldLabel>
              <Select value={role} onValueChange={(v) => v && setRole(v as Role)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {JOINABLE_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {t.roles[r]}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="create-account-password">{t.login.password}</FieldLabel>
              <Input
                id="create-account-password"
                type="password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setError("")
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="create-account-confirm">
                {t.account.confirmNewPassword}
              </FieldLabel>
              <Input
                id="create-account-confirm"
                type="password"
                required
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value)
                  setError("")
                }}
              />
            </Field>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full">
              {t.login.createAccountSubmit}
            </Button>
            {onBack ? (
              <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
                {t.login.backToLogin}
              </Button>
            ) : null}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

/** Dernier e-mail utilisé pour se connecter — mémorisé pour éviter de le ressaisir après une
 * déconnexion, le mot de passe restant lui toujours à retaper (voir handleSubmit ci-dessous). */
const LAST_LOGIN_EMAIL_KEY = "klubo:last-login-email"

function LoginCard({
  onLogin,
  onCreateAccount,
}: {
  onLogin: (email: string, password: string) => Promise<boolean>
  onCreateAccount: () => void
}) {
  const { t } = useTranslation()
  const [email, setEmail] = useState(() =>
    typeof window !== "undefined" ? window.localStorage.getItem(LAST_LOGIN_EMAIL_KEY) ?? "" : "",
  )
  const [password, setPassword] = useState("")
  const [error, setError] = useState(false)
  // Coché par défaut — le mot de passe, lui, n'est jamais mémorisé quel que soit ce choix.
  const [rememberEmail, setRememberEmail] = useState(true)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const ok = await onLogin(email, password)
    if (!ok) {
      setError(true)
      return
    }
    if (rememberEmail) {
      window.localStorage.setItem(LAST_LOGIN_EMAIL_KEY, email)
    } else {
      window.localStorage.removeItem(LAST_LOGIN_EMAIL_KEY)
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">{t.login.title}</CardTitle>
        <CardDescription>{t.login.subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="login-email">{t.login.email}</FieldLabel>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  setError(false)
                }}
              />
            </Field>
            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel htmlFor="login-password">
                  {t.login.password}
                </FieldLabel>
                <ForgotPasswordDialog />
              </div>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setError(false)
                }}
              />
            </Field>

            <div className="flex items-center gap-2">
              <Checkbox
                id="login-remember-email"
                checked={rememberEmail}
                onCheckedChange={setRememberEmail}
              />
              <FieldLabel htmlFor="login-remember-email" className="font-normal">
                {t.login.rememberEmail}
              </FieldLabel>
            </div>

            {error ? (
              <p className="text-sm text-destructive">
                {t.login.invalidCredentials}
              </p>
            ) : null}

            <Button type="submit" className="w-full">
              {t.login.submit}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={onCreateAccount}>
              {t.login.createAccountLink}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
