import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { useSettingsStore } from "@/store/settings-store"
import { Settings } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"

export function SettingsDialog() {
  const showIdColumns = useSettingsStore((s) => s.showIdColumns)
  const setShowIdColumns = useSettingsStore((s) => s.setShowIdColumns)
  const hideDustTransactions = useSettingsStore((s) => s.hideDustTransactions)
  const setHideDustTransactions = useSettingsStore((s) => s.setHideDustTransactions)

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex size-9 items-center justify-center rounded-md border border-input bg-background text-foreground shadow-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Open settings"
        >
          <Settings className="size-4" />
        </button>
      </DialogTrigger>
      <DialogContent className="text-foreground dark:text-white">
        <DialogHeader>
          <DialogTitle className="dark:text-white">Settings</DialogTitle>
          <DialogDescription className="dark:text-neutral-300">
            Control which columns appear and which transactions are shown.
          </DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer items-center gap-3 pt-2 text-sm font-normal dark:text-neutral-200">
          <Checkbox
            checked={showIdColumns}
            onCheckedChange={(checked) => setShowIdColumns(checked === true)}
          />
          <span>Show Exchange TX ID and Blockchain TX ID columns</span>
        </label>
        <label className="flex cursor-pointer items-center gap-3 pt-2 text-sm font-normal dark:text-neutral-200">
          <Checkbox
            checked={hideDustTransactions}
            onCheckedChange={(checked) => setHideDustTransactions(checked === true)}
          />
          <span>Hide dust transactions (&lt; 1 DKK)</span>
        </label>
      </DialogContent>
    </Dialog>
  )
}
