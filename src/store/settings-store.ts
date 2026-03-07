import { create } from "zustand"

const STORAGE_KEY = "crypto-ledger-settings"
const DUST_THRESHOLD_DKK = 1

function getStored(): { showIdColumns: boolean; hideDustTransactions: boolean } {
  if (typeof window === "undefined") return { showIdColumns: true, hideDustTransactions: true }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { showIdColumns?: boolean; hideDustTransactions?: boolean }
      return {
        showIdColumns: parsed.showIdColumns ?? true,
        hideDustTransactions: parsed.hideDustTransactions ?? true,
      }
    }
  } catch {
    // ignore
  }
  return { showIdColumns: true, hideDustTransactions: true }
}

type StoredSettings = { showIdColumns: boolean; hideDustTransactions: boolean }

function save(s: StoredSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    // ignore
  }
}

export function isDustRow(totalValueDkk: string | undefined): boolean {
  const v = parseFloat(String(totalValueDkk ?? "").replace(/,/g, ""))
  return !Number.isNaN(v) && Math.abs(v) < DUST_THRESHOLD_DKK
}

type SettingsState = {
  showIdColumns: boolean
  hideDustTransactions: boolean
  setShowIdColumns: (value: boolean) => void
  setHideDustTransactions: (value: boolean) => void
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...getStored(),

  setShowIdColumns(value) {
    const s = get()
    set({ showIdColumns: value })
    save({ ...s, showIdColumns: value })
  },

  setHideDustTransactions(value) {
    const s = get()
    set({ hideDustTransactions: value })
    save({ ...s, hideDustTransactions: value })
  },
}))
