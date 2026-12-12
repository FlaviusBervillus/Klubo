import { clientFullName, normalizeClientName } from "@/lib/client-payments"
import type { Client } from "@/lib/mock-data"

const FRENCH_MONTHS = [
  "janvier", "fevrier", "mars", "avril", "mai", "juin",
  "juillet", "aout", "septembre", "octobre", "novembre", "decembre",
]

/** Les dates de naissance arrivent sous plusieurs formes ("26 août 2010" depuis l'import Excel,
 * "2010-08-26" depuis la saisie manuelle) : ramenées en ISO pour pouvoir les comparer. */
export function normalizeBirthDate(value: string | null): string | null {
  if (!value) return null
  const v = value.trim()
  if (!v) return null
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const m = normalizeClientName(v).match(/^(\d{1,2})(?:er)? ([a-z]+) (\d{4})$/)
  if (m) {
    const month = FRENCH_MONTHS.indexOf(m[2])
    if (month >= 0) return `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`
  }
  return v
}

/** Mots du nom complet, normalisés (casse, accents, "Mme"/"M." retirés). */
function nameTokens(c: Pick<Client, "firstName" | "lastName">): string[] {
  return normalizeClientName(clientFullName(c as Client))
    .replace(/[.,]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["mme", "mr", "m", "mlle", "madame", "monsieur"].includes(w))
}

/** Clé de nom insensible à l'ordre des mots : "Flavien Berviller" = "BERVILLER Flavien" (nom et
 * prénom parfois inversés à l'import). */
function nameKey(c: Pick<Client, "firstName" | "lastName">): string {
  return [...nameTokens(c)].sort().join(" ")
}

/** `stub` est-elle une version SANS PRÉNOM de `full` ? Ses mots entiers doivent tous appartenir au
 * NOM de famille de `full`, le reste n'étant que des initiales : "S FERMEAUX" ⊂ "Sabrina FERMEAUX",
 * "Francou" ⊂ "Isabelle FRANCOU". Une fiche qui porte un vrai prénom n'est jamais "incomplète" :
 * "Sonia MABIL" (parent) et "Sonia VIAUD MABIL" (enfant) restent deux personnes, même si elles
 * partagent l'email familial et que les deux pratiquent. */
function isNamelessVersionOf(stub: Client, full: Client): boolean {
  const short = nameTokens(stub)
  const long = nameTokens(full)
  if (short.length === 0 || short.length > long.length) return false
  const familyName = nameTokens({ firstName: "", lastName: full.lastName })
  const fullFirstNames = long.filter((w) => !familyName.includes(w))
  // Il faut que `full` ait un prénom que `stub` n'a pas (sinon rien n'est "incomplet").
  if (fullFirstNames.length === 0) return false
  const remainingFamily = [...familyName]
  const remainingFirst = [...fullFirstNames]
  let initials = 0
  for (const w of [...short].sort((a, b) => b.length - a.length)) {
    const i = remainingFamily.indexOf(w)
    if (i >= 0) {
      remainingFamily.splice(i, 1)
      continue
    }
    // Un mot entier qui n'est pas le nom de famille = un prénom : ce n'est pas une fiche incomplète.
    if (w.length > 1) return false
    const j = remainingFirst.findIndex((r) => r.startsWith(w))
    if (j < 0) return false
    remainingFirst.splice(j, 1)
    initials++
  }
  // Au moins le nom de famille doit avoir été retrouvé.
  return short.length - initials > 0
}

export interface DuplicateGroup {
  key: string
  clients: Client[]
}

/** Fiches adhérent qui désignent probablement la même personne :
 * - même nom normalisé, ordre des mots ignoré ("Manon LENOIS" = "lenois manon") ;
 * - ou même email ET une fiche sans prénom ("S FERMEAUX" / "Sabrina FERMEAUX") — cas des fiches
 *   créées par la synchro Stripe à partir d'un paiement "invité" au nom partiel.
 * Jamais regroupées : deux fiches aux dates de naissance différentes, ni deux fiches qui ont chacune
 * un prénom différent — un parent et son enfant qui pratiquent tous les deux restent séparés.
 * Un email est souvent partagé par un parent et ses enfants : une fiche incomplète n'est rattachée
 * que si elle correspond à UNE seule autre personne de cet email ("paquier" avec ALICE et AGATHE
 * PAQUIER reste à part — c'est sans doute le parent). */
export function findDuplicateGroups(clients: Client[]): DuplicateGroup[] {
  const parent = new Map<string, string>()
  const find = (id: string): string => {
    const p = parent.get(id) ?? id
    if (p === id) return id
    const root = find(p)
    parent.set(id, root)
    return root
  }
  // Dates de naissance connues de chaque groupe : deux dates différentes = deux personnes (parent et
  // enfant homonymes, frères et sœurs...), on ne les regroupe jamais.
  const births = new Map<string, Set<string>>()
  for (const c of clients) {
    const b = normalizeBirthDate(c.birthDate)
    births.set(c.id, new Set(b ? [b] : []))
  }
  const union = (a: string, b: string) => {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) return
    const ba = births.get(ra)!
    const bb = births.get(rb)!
    const merged = new Set([...ba, ...bb])
    if (merged.size > 1) return
    parent.set(rb, ra)
    births.set(ra, merged)
  }

  const byName = new Map<string, Client[]>()
  for (const c of clients) {
    const key = nameKey(c)
    if (!key) continue
    byName.set(key, [...(byName.get(key) ?? []), c])
  }
  for (const list of byName.values()) for (const c of list.slice(1)) union(list[0].id, c.id)

  const byEmail = new Map<string, Client[]>()
  for (const c of clients) {
    const email = c.email.trim().toLowerCase()
    if (email) byEmail.set(email, [...(byEmail.get(email) ?? []), c])
  }
  for (const list of byEmail.values()) {
    if (list.length < 2) continue
    for (const c of list) {
      const tokens = nameTokens(c)
      const key = nameKey(c)
      // Personnes distinctes (par nom) dont `c` serait une version incomplète, avec le nombre de
      // mots en trop : "Macaigne" ⊂ "Frédéric MACAIGNE" (1) et "Eléonore MACAIGNE COSTA" (2).
      const candidates = new Map<string, { client: Client; extra: number }>()
      for (const other of list) {
        const otherKey = nameKey(other)
        if (otherKey === key || candidates.has(otherKey)) continue
        const otherTokens = nameTokens(other)
        if (isNamelessVersionOf(c, other)) {
          candidates.set(otherKey, { client: other, extra: otherTokens.length - tokens.length })
        }
      }
      if (candidates.size === 0) continue
      // Le plus proche, seulement s'il est seul à cette distance (ALICE et AGATHE PAQUIER pour
      // "paquier" : ambigu, on ne rattache pas).
      const sorted = [...candidates.values()].sort((a, b) => a.extra - b.extra)
      if (sorted.length > 1 && sorted[0].extra === sorted[1].extra) continue
      union(sorted[0].client.id, c.id)
    }
  }

  const groups = new Map<string, Client[]>()
  for (const c of clients) {
    const root = find(c.id)
    groups.set(root, [...(groups.get(root) ?? []), c])
  }
  return Array.from(groups.entries())
    .filter(([, list]) => list.length > 1)
    .map(([root, list]) => ({ key: root, clients: list }))
}

/** Fiche à conserver par défaut : la plus complète (nom et prénom, date de naissance, payeur lié,
 * lien "self"), plutôt que la plus ancienne — souvent une fiche Stripe au nom partiel. */
export function defaultKeep(group: Client[]): string {
  const score = (c: Client) =>
    nameTokens(c).join(" ").length +
    (c.firstName.trim().length > 1 && c.lastName.trim() ? 100 : 0) +
    (c.birthDate ? 50 : 0) +
    (c.payerId ? 20 : 0) +
    (c.payerRelationship === "self" ? 10 : 0)
  return [...group].sort((a, b) => score(b) - score(a))[0].id
}
