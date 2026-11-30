"use client"

import { useEffect, useState } from "react"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Empty } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { useTranslation } from "@/lib/i18n/context"
import { formatDate } from "@/lib/mock-data"
import type { NasSyncDevice } from "@/types/electron"

function api() {
  return typeof window !== "undefined" ? window.electronAPI : undefined
}

/** Liste/révoque les appareils enrôlés sur le NAS — voir le système de token par poste dans
 * electron/nas-sync.js : chaque poste a son propre token, révocable individuellement ici sans
 * affecter les autres ni jamais devoir changer la clé d'enrôlement elle-même. */
export function NasDevicesDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [devices, setDevices] = useState<NasSyncDevice[] | null>(null)
  const [thisDeviceId, setThisDeviceId] = useState("")
  const [loadError, setLoadError] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<NasSyncDevice | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    const electronApi = api()
    if (!electronApi) return
    setLoadError(false)
    const [deviceId, result] = await Promise.all([electronApi.nas.getDeviceId(), electronApi.nas.getDevices()])
    setThisDeviceId(deviceId)
    if (result.ok) {
      setDevices(result.devices)
    } else {
      setLoadError(true)
    }
  }

  useEffect(() => {
    if (open) load()
  }, [open])

  async function handleRevoke() {
    if (!revokeTarget) return
    const electronApi = api()
    if (!electronApi) return
    setBusy(true)
    const result = await electronApi.nas.revokeDevice(revokeTarget.id)
    setBusy(false)
    setRevokeTarget(null)
    if (result.ok) {
      toast.success(t.settings.nasSyncDeviceRevokeDone)
      load()
    } else {
      toast.error(result.error || t.settings.nasSyncDevicesLoadError)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t.settings.nasSyncDevicesTitle}</DialogTitle>
            <DialogDescription>{t.settings.nasSyncDevicesDescription}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-0">
            {loadError ? (
              <p className="text-sm text-destructive">{t.settings.nasSyncDevicesLoadError}</p>
            ) : devices === null ? null : devices.length === 0 ? (
              <Empty className="border-0 py-6">
                <p className="text-sm text-muted-foreground">{t.settings.nasSyncNoDevices}</p>
              </Empty>
            ) : (
              devices.map((d, i) => (
                <div key={d.id}>
                  {i > 0 ? <Separator /> : null}
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        {d.label || d.id.slice(0, 8)}
                        {d.id === thisDeviceId ? (
                          <Badge variant="outline" className="font-normal">
                            {t.settings.nasSyncDeviceThisOne}
                          </Badge>
                        ) : null}
                        {d.revokedAt ? (
                          <Badge
                            variant="outline"
                            className="border-transparent bg-destructive/10 font-normal text-destructive"
                          >
                            {t.settings.nasSyncDeviceRevoked}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t.settings.nasSyncDeviceCreatedAt} {formatDate(d.createdAt, true)}
                        {" · "}
                        {t.settings.nasSyncDeviceLastSeen}{" "}
                        {d.lastSeenAt ? formatDate(d.lastSeenAt, true) : t.settings.nasSyncDeviceNeverSynced}
                      </p>
                    </div>
                    {!d.revokedAt ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t.settings.nasSyncDeviceRevoke}
                        onClick={() => setRevokeTarget(d)}
                      >
                        <Trash2Icon />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>

          <DialogFooter>
            <DialogClose render={<Button variant="outline">{t.common.cancel}</Button>} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revokeTarget} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.settings.nasSyncDeviceRevokeConfirmTitle}</DialogTitle>
            <DialogDescription>{t.settings.nasSyncDeviceRevokeConfirmDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">{t.common.cancel}</Button>} />
            <Button variant="destructive" onClick={handleRevoke} disabled={busy}>
              {t.settings.nasSyncDeviceRevoke}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
