import { create } from "zustand"

const STORAGE_KEY = "crypto-ledger-settings"

function getStored(): { showIdColumns: boolean } {
  if (typeof window === "undefined") return { showIdColumns: true }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { showIdColumns?: boolean }
      return { showIdColumns: parsed.showIdColumns ?? true }
    }
  } catch {
    // ignore
  }
  return { showIdColumns: true }
}

function save(showIdColumns: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ showIdColumns }))
  } catch {
    // ignore
  }
}

type SettingsState = {
  showIdColumns: boolean
  setShowIdColumns: (value: boolean) => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  ...getStored(),

  setShowIdColumns(value) {
    set({ showIdColumns: value })
    save(value)
  },
}))
