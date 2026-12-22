// ---------------------------------------------------------------------------
// History & Persistence store — undo/redo + localStorage save/load
// ---------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { watch } from 'vue'
import { useClosetStore } from './useClosetStore'
import { useRoomStore } from './useRoomStore'
import { setActiveCategories } from '../features/closet/domain/closetCatalogs'

const STORAGE_KEY = 'closet-design-save'
const SLOTS_KEY = 'closet-design-slots'
const MAX_HISTORY = 50

export type Snapshot = {
  closet: string // JSON-stringified closet design state
  room: string   // JSON-stringified room state
}

export type DesignSlot = {
  id: string
  name: string
  timestamp: number
  snapshot: Snapshot
}

function pickDesignClosetState(closet: any) {
  return {
    schemaVersion: closet.schemaVersion,
    units: closet.units,
    closetType: closet.closetType,
    cabinet: closet.cabinet,
    towers: closet.towers,
    materials: closet.materials,
    doorOptions: closet.doorOptions,
  }
}

function snapshotKey(snap: Snapshot): string {
  return `${snap.closet}|${snap.room}`
}

export const useHistoryStore = defineStore('history', {
  state: () => ({
    undoStack: [] as Snapshot[],
    redoStack: [] as Snapshot[],
    /** Last committed snapshot so we push the BEFORE state on mutation */
    _lastSnapshot: null as Snapshot | null,
    _lastKey: '' as string,
    /** Batch depth for drag gestures so an entire drag is 1 undo step */
    _batchDepth: 0,
    /** Ensure startWatching registers at most once per store instance */
    _watching: false,
    /** Suppress recording while we are replaying a snapshot */
    _replaying: false,
    /** Debounce timer for auto-save */
    _saveTimer: null as ReturnType<typeof setTimeout> | null,
    /** Suppress echo-back when a cross-tab sync event applied a snapshot */
    _syncInFlight: false,
    /** Named design slots */
    slots: [] as DesignSlot[],
    /** Currently active design slot ID */
    activeSlotId: null as string | null,
  }),

  getters: {
    canUndo: (state) => state.undoStack.length > 0,
    canRedo: (state) => state.redoStack.length > 0,
  },

  actions: {
    // ── Snapshot helpers ──────────────────────────────────────────────────
    _takeSnapshot(): Snapshot {
      const closet = useClosetStore()
      const room = useRoomStore()
      return {
        closet: JSON.stringify(pickDesignClosetState(closet)),
        room: JSON.stringify(room.$state),
      }
    },

    _applySnapshot(snap: Snapshot) {
      this._replaying = true
      try {
        const closet = useClosetStore()
        const room = useRoomStore()
        const parsedCloset = pickDesignClosetState(JSON.parse(snap.closet))
        const parsedRoom = JSON.parse(snap.room)
        if (!parsedRoom.height || parsedRoom.height === 244 || parsedRoom.height > 180) {
          parsedRoom.height = 96
        }

        // $patch preserves array/object reactivity while replacing exact state
        closet.$patch(parsedCloset)
        room.$patch(parsedRoom)

        this._lastSnapshot = this._takeSnapshot()
        this._lastKey = snapshotKey(this._lastSnapshot)

        // Keep selection consistent if a tower was removed by undo/redo
        import('./useSelectionStore')
          .then(({ useSelectionStore }) => {
            const selection = useSelectionStore()
            if (
              selection.selectedTowerId &&
              !closet.towers.some((t) => t.id === selection.selectedTowerId)
            ) {
              selection.selectTower(null)
            }
          })
          .catch(() => {})

        if (closet.syncCurrentCloset) {
          closet.syncCurrentCloset()
        }
        if (closet.catalogCategories && closet.catalogCategories.length > 0) {
          setActiveCategories(closet.catalogCategories)
        }
      } finally {
        this._replaying = false
      }
    },

    /**
     * Flush any pending unrecorded live mutation onto the undoStack.
     * Returns true if a transition was committed.
     */
    _commitPendingChange(): boolean {
      if (this._replaying || this._syncInFlight || this._batchDepth > 0) return false
      const live = this._takeSnapshot()
      const liveKey = snapshotKey(live)

      if (!this._lastSnapshot) {
        this._lastSnapshot = live
        this._lastKey = liveKey
        return false
      }

      if (liveKey === this._lastKey) return false

      const topSnap = this.undoStack[this.undoStack.length - 1]
      if (!topSnap || snapshotKey(topSnap) !== this._lastKey) {
        this.undoStack.push(this._lastSnapshot)
        if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift()
      }
      // Any new change invalidates the redo stack
      this.redoStack.splice(0)
      this._lastSnapshot = live
      this._lastKey = liveKey
      return true
    },

    // ── Record state change ──────────────────────────────────────────────
    /** Push the current state onto the undo stack. Call BEFORE a change. */
    record() {
      if (this._replaying) return
      const snap = this._takeSnapshot()
      const key = snapshotKey(snap)
      const topSnap = this.undoStack[this.undoStack.length - 1]
      if (!topSnap || snapshotKey(topSnap) !== key) {
        this.undoStack.push(snap)
        if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift()
      }
      // Any new change invalidates the redo stack
      this.redoStack.splice(0)
      this._lastSnapshot = snap
      this._lastKey = key
    },

    /** Start a drag/multi-mutation batch (records 1 step on endBatch). */
    beginBatch() {
      if (this._batchDepth === 0) {
        this._commitPendingChange()
      }
      this._batchDepth++
    },

    /** Complete a drag/multi-mutation batch and record a single undo step. */
    endBatch() {
      if (this._batchDepth > 0) {
        this._batchDepth--
      }
      if (this._batchDepth === 0 && this._commitPendingChange()) {
        this.scheduleAutoSave()
      }
    },

    /** Re-sync the baseline snapshot after loading/resetting a design. */
    resetHistorySnapshot() {
      this.undoStack.splice(0)
      this.redoStack.splice(0)
      this._batchDepth = 0
      const live = this._takeSnapshot()
      this._lastSnapshot = live
      this._lastKey = snapshotKey(live)
    },

    // ── Undo / Redo ──────────────────────────────────────────────────────
    undo() {
      if (this._batchDepth > 0) {
        this._batchDepth = 0
      }
      this._commitPendingChange()
      if (!this.canUndo) return
      // Save current state for redo
      this.redoStack.push(this._takeSnapshot())
      const snap = this.undoStack.pop()!
      this._applySnapshot(snap)
      this.scheduleAutoSave()
    },

    redo() {
      if (this._batchDepth > 0) {
        this._batchDepth = 0
      }
      if (!this.canRedo) return
      // Save current state for undo
      this.undoStack.push(this._takeSnapshot())
      const snap = this.redoStack.pop()!
      this._applySnapshot(snap)
      this.scheduleAutoSave()
    },

    // ── LocalStorage persistence ─────────────────────────────────────────
    saveToLocalStorage() {
      try {
        const snap = this._takeSnapshot()
        localStorage.setItem(STORAGE_KEY, JSON.stringify(snap))
        const closet = useClosetStore()
        if (closet.saveToLocalStorage) {
          closet.saveToLocalStorage()
        }
      } catch { /* quota exceeded — silently ignore */ }
    },

    loadFromLocalStorage(): boolean {
      try {
        // Load main save
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const snap: Snapshot = JSON.parse(raw)
          if (snap.closet && snap.room) {
            this._applySnapshot(snap)
          }
        }

        // Load slots
        const rawSlots = localStorage.getItem(SLOTS_KEY)
        if (rawSlots) {
          this.slots = JSON.parse(rawSlots)
        }

        this.resetHistorySnapshot()
        return true
      } catch {
        return false
      }
    },

    clearSave() {
      localStorage.removeItem(STORAGE_KEY)
    },

    // ── Named Design Slots ───────────────────────────────────────────────
    saveNamedDesign(name: string) {
      const snapshot = this._takeSnapshot()
      const timestamp = Date.now()
      const existing = this.slots.find(s => s.name.toLowerCase() === name.toLowerCase())

      if (existing) {
        existing.snapshot = snapshot
        existing.timestamp = timestamp
        this.activeSlotId = existing.id
      } else {
        const newSlot: DesignSlot = {
          id: crypto.randomUUID(),
          name,
          timestamp,
          snapshot
        }
        this.slots.push(newSlot)
        this.activeSlotId = newSlot.id
      }
      this.syncSlotsToLocalStorage()
    },

    loadNamedDesign(id: string) {
      const slot = this.slots.find(s => s.id === id)
      if (slot) {
        this._applySnapshot(slot.snapshot)
        this.activeSlotId = slot.id
        this.resetHistorySnapshot()
        this.saveToLocalStorage()
      }
    },

    deleteNamedDesign(id: string) {
      const idx = this.slots.findIndex(s => s.id === id)
      if (idx !== -1) {
        if (this.activeSlotId === id) this.activeSlotId = null
        this.slots.splice(idx, 1)
        this.syncSlotsToLocalStorage()
      }
    },

    syncSlotsToLocalStorage() {
      try {
        localStorage.setItem(SLOTS_KEY, JSON.stringify(this.slots))
      } catch { /* quota exceeded */ }
    },

    // ── Auto-save with debounce ──────────────────────────────────────────
    scheduleAutoSave() {
      if (this._syncInFlight) return
      if (this._saveTimer !== null) clearTimeout(this._saveTimer)
      this._saveTimer = setTimeout(() => {
        this.saveToLocalStorage()
        this._saveTimer = null
      }, 300)
    },

    // ── Cross-tab sync ───────────────────────────────────────────────────
    /**
     * Listen for localStorage writes from OTHER browser tabs and immediately
     * re-hydrate the room + closet stores so all open tabs stay in sync.
     * Call once from App.vue alongside startWatching().
     */
    startCrossTabSync() {
      window.addEventListener('storage', (e: StorageEvent) => {
        if (e.key !== STORAGE_KEY || e.storageArea !== localStorage) return
        if (this._replaying) return
        if (e.newValue === null) {
          this._syncInFlight = true
          useClosetStore()
            .startNewDesign()
            .finally(() => {
              requestAnimationFrame(() => {
                this._syncInFlight = false
              })
            })
          return
        }
        try {
          const snap: Snapshot = JSON.parse(e.newValue)
          if (snap.closet && snap.room) {
            this._syncInFlight = true
            this._applySnapshot(snap)
            requestAnimationFrame(() => {
              this._syncInFlight = false
            })
          }
        } catch { /* malformed data — ignore */ }
      })
    },

    // ── Watch stores for changes ─────────────────────────────────────────
    /** Call once from App.vue or a plugin to start recording + auto-saving. */
    startWatching() {
      if (this._watching) return
      this._watching = true

      const baseline = this._takeSnapshot()
      this._lastSnapshot = baseline
      this._lastKey = snapshotKey(baseline)

      // Record undo snapshots (pushing previous baseline) and auto-save on design change
      watch(
        () => snapshotKey(this._takeSnapshot()),
        (newKey) => {
          if (this._replaying || this._syncInFlight || this._batchDepth > 0) return
          if (newKey === this._lastKey) return
          if (this._commitPendingChange()) {
            this.scheduleAutoSave()
          }
        },
      )
    },
  },
})
