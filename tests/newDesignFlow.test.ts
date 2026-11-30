// @vitest-environment jsdom

import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TopToolbar from '../src/components/TopToolbar.vue'
import { useClosetStore } from '../src/stores/useClosetStore'
import { useRoomStore } from '../src/stores/useRoomStore'
import { useSelectionStore } from '../src/stores/useSelectionStore'
import { useHistoryStore } from '../src/stores/useHistoryStore'

const { saveClosetMock, deleteClosetMock } = vi.hoisted(() => ({
  saveClosetMock: vi.fn(),
  deleteClosetMock: vi.fn(),
}))

vi.mock('../src/services/ClosetService', () => ({
  default: {
    saveCloset: saveClosetMock,
    deleteCloset: deleteClosetMock,
    getClosets: vi.fn().mockResolvedValue([]),
  },
}))

async function createTestRouter(initialPath = '/closet/build') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/closet/type', component: { template: '<div>Type</div>' } },
      { path: '/closet/build', component: { template: '<div>Build</div>' } },
      { path: '/closet/floorplan', component: { template: '<div>Floorplan</div>' } },
    ],
  })
  await router.push(initialPath)
  await router.isReady()
  return router
}

describe('TopToolbar New Design popup flow', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    saveClosetMock.mockReset()
    deleteClosetMock.mockReset()
  })

  it('opens confirmation popup instead of navigating to /closet/type, and cancels on No', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter('/closet/build')
    const closet = useClosetStore()
    closet.currentClosetId = 'existing-id'
    closet.currentClosetName = 'Existing Closet'
    closet.towers = [
      { id: 't1', label: 'Shelves 1', width: 30, depth: 16, height: 84, accessories: [] } as any,
    ]

    const wrapper = mount(TopToolbar, {
      global: {
        plugins: [router],
      },
    })

    const newBtn = wrapper.find('button[title="New Design"]')
    expect(newBtn.exists()).toBe(true)

    await newBtn.trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/closet/build')
    expect(document.body.textContent).toContain(
      'Are you sure you want to start a new design?. All unsaved designs will be lost.',
    )

    const yesBtn = document.body.querySelector('[data-testid="new-design-yes"]') as HTMLButtonElement
    const noBtn = document.body.querySelector('[data-testid="new-design-no"]') as HTMLButtonElement
    expect(yesBtn).toBeTruthy()
    expect(noBtn).toBeTruthy()

    noBtn.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="new-design-yes"]')).toBeNull()
    expect(closet.towers).toHaveLength(1)
    expect(closet.currentClosetName).toBe('Existing Closet')
    expect(closet.currentClosetId).toBe('existing-id')
    expect(router.currentRoute.value.path).toBe('/closet/build')
  })

  it('redirects to /closet/floorplan and clears designs without saving to DB when clicking Yes', async () => {
    vi.useFakeTimers()
    try {
      setActivePinia(createPinia())
      localStorage.setItem('access_token', 'test-token')
      const router = await createTestRouter('/closet/build')
      const closet = useClosetStore()
      const room = useRoomStore()
      const selection = useSelectionStore()
      const history = useHistoryStore()

      closet.currentClosetId = 'existing-id'
      closet.currentClosetName = 'Testing again'
      closet.towers = [
        { id: 't1', label: 'Shelves 1', width: 30, depth: 23, height: 84, accessories: [] } as any,
        { id: 't2', label: 'Drawers 1', width: 24, depth: 23, height: 84, accessories: [] } as any,
      ]
      closet.updateMaterial('box_materials', { id: 1, title: 'Natural Plywood' })
      room.items.push({ id: 'item-1', type: 'window', category: 'wall_decorator' } as any)
      selection.selectTower('t1')
      history.undoStack.push({ closet: '{}', room: '{}' })

      const wrapper = mount(TopToolbar, {
        global: {
          plugins: [router],
        },
      })

      await wrapper.find('button[title="New Design"]').trigger('click')
      await flushPromises()

      const yesBtn = document.body.querySelector('[data-testid="new-design-yes"]') as HTMLButtonElement
      yesBtn.click()

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe('/closet/floorplan')
      })
      await flushPromises()
      vi.advanceTimersByTime(3000)
      await flushPromises()

      // Modal is closed and did NOT open Enter Closet Name
      expect(document.body.querySelector('[data-testid="new-design-yes"]')).toBeNull()
      expect(document.body.textContent).not.toContain('Enter Closet Name')

      // Clears workspace and active closet ID/name
      expect(closet.towers).toEqual([])
      expect(closet.currentClosetId).toBeNull()
      expect(closet.currentClosetName).toBe('')
      expect(closet.materials.box_materials).toBeNull()
      expect(room.items).toHaveLength(0)
      expect(selection.selectedTowerId).toBeNull()
      expect(selection.selectedWallId).toBeNull()
      expect(history.undoStack).toHaveLength(0)

      // Must NOT save or delete anything in the database
      expect(saveClosetMock).not.toHaveBeenCalled()
      expect(deleteClosetMock).not.toHaveBeenCalled()
      expect(wrapper.emitted('new')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
