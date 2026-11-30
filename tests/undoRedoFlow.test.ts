// @vitest-environment jsdom

import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BuildCloset from '../src/features/closet/views/BuildCloset.vue'
import { useClosetStore } from '../src/stores/useClosetStore'
import { useRoomStore } from '../src/stores/useRoomStore'
import { useHistoryStore } from '../src/stores/useHistoryStore'
import { useSelectionStore } from '../src/stores/useSelectionStore'

async function createTestRouter() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/closet/build', component: { template: '<div>Build</div>' } },
      { path: '/closet/floorplan', component: { template: '<div>Floorplan</div>' } },
      { path: '/closet/review', component: { template: '<div>Review</div>' } },
    ],
  })
  await router.push('/closet/build')
  await router.isReady()
  return router
}

describe('Standard Undo and Redo behavior', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('undoes cabinet movement and redoes it back via BuildCloset toolbar buttons', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter()
    const closet = useClosetStore()
    const room = useRoomStore()
    const history = useHistoryStore()

    room.walls = [
      { id: 'wall-1', label: '1', position: [0, 0], length: 96, angle: 0, thickness: 5, hasCloset: true, visible: true } as any,
    ]
    closet.towers = []
    history.startWatching()

    const wrapper = mount(BuildCloset, {
      global: { plugins: [router] },
    })
    await flushPromises()

    // Step 1: Place a cabinet
    closet.towers.push({
      id: 'cab-1',
      label: 'Shelves 5',
      wallId: 'wall-1',
      positionAlongWall: 0.25,
      width: 12,
      depth: 15,
      height: 84,
      accessories: [],
    } as any)
    await flushPromises()

    // Step 2: Move cabinet to the right
    closet.updateTower('cab-1', { positionAlongWall: 0.75 })
    await flushPromises()

    expect(closet.towers).toHaveLength(1)
    expect(closet.towers[0]?.positionAlongWall).toBe(0.75)

    // Undo movement -> cabinet returns to 0.25 (still exists!)
    const undoBtn = wrapper.find('button[title="Undo (Ctrl+Z)"]')
    const redoBtn = wrapper.find('button[title="Redo (Ctrl+Shift+Z)"]')
    expect(undoBtn.exists()).toBe(true)
    expect(redoBtn.exists()).toBe(true)

    await undoBtn.trigger('click')
    await flushPromises()
    expect(closet.towers).toHaveLength(1)
    expect(closet.towers[0]?.positionAlongWall).toBe(0.25)

    // Redo movement -> cabinet moves back to the right (0.75)
    await redoBtn.trigger('click')
    await flushPromises()
    expect(closet.towers).toHaveLength(1)
    expect(closet.towers[0]?.positionAlongWall).toBe(0.75)

    // Undo twice -> reverts movement, then reverts cabinet placement
    await undoBtn.trigger('click')
    await flushPromises()
    expect(closet.towers[0]?.positionAlongWall).toBe(0.25)

    await undoBtn.trigger('click')
    await flushPromises()
    expect(closet.towers).toHaveLength(0)

    // Redo twice -> places cabinet back, then moves right again
    await redoBtn.trigger('click')
    await flushPromises()
    expect(closet.towers).toHaveLength(1)
    expect(closet.towers[0]?.positionAlongWall).toBe(0.25)

    await redoBtn.trigger('click')
    await flushPromises()
    expect(closet.towers[0]?.positionAlongWall).toBe(0.75)
  })

  it('batches continuous pointer drag moves into a single undo/redo step', async () => {
    setActivePinia(createPinia())
    const closet = useClosetStore()
    const room = useRoomStore()
    const history = useHistoryStore()

    room.walls = [
      { id: 'wall-1', label: '1', position: [0, 0], length: 96, angle: 0, thickness: 5, hasCloset: true, visible: true } as any,
    ]
    closet.towers = [
      { id: 'cab-1', label: 'Shelves 1', wallId: 'wall-1', positionAlongWall: 0.2, width: 12, depth: 15, height: 84, accessories: [] } as any,
    ]
    history.startWatching()
    await flushPromises()

    history.beginBatch()
    for (const pos of [0.3, 0.4, 0.55, 0.7, 0.8]) {
      closet.updateTower('cab-1', { positionAlongWall: pos })
      await flushPromises()
    }
    history.endBatch()
    await flushPromises()

    expect(history.undoStack).toHaveLength(1)
    expect(closet.towers[0]?.positionAlongWall).toBe(0.8)

    history.undo()
    await flushPromises()
    expect(closet.towers[0]?.positionAlongWall).toBe(0.2)

    history.redo()
    await flushPromises()
    expect(closet.towers[0]?.positionAlongWall).toBe(0.8)
  })

  it('ignores non-design metadata changes and clears redo stack after a new action', async () => {
    setActivePinia(createPinia())
    const closet = useClosetStore()
    const selection = useSelectionStore()
    const history = useHistoryStore()

    closet.towers = [
      { id: 'cab-1', label: 'Shelves 1', positionAlongWall: 0.2, width: 12, depth: 15, height: 84, accessories: [] } as any,
    ]
    history.startWatching()
    await flushPromises()

    // Non-design metadata updates should not record undo entries
    closet.catalogCategories = [{ categoryCode: 'CAS' } as any]
    closet.currentClosetName = 'Renamed Closet'
    selection.selectTower('cab-1')
    await flushPromises()
    expect(history.undoStack).toHaveLength(0)

    // Design change
    closet.updateTower('cab-1', { positionAlongWall: 0.5 })
    await flushPromises()
    expect(history.undoStack).toHaveLength(1)

    history.undo()
    await flushPromises()
    expect(history.canRedo).toBe(true)

    // New design edit clears redoStack
    closet.updateTower('cab-1', { width: 24 })
    await flushPromises()
    expect(history.canRedo).toBe(false)
    expect(closet.towers[0]?.width).toBe(24)
  })
})
