// @vitest-environment jsdom

import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TopToolbar from '../src/components/TopToolbar.vue'
import { useClosetStore } from '../src/stores/useClosetStore'
import { useSelectionStore } from '../src/stores/useSelectionStore'
import { useHistoryStore } from '../src/stores/useHistoryStore'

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
    vi.restoreAllMocks()
  })

  it('opens confirmation popup instead of navigating to /closet/type, and cancels on No', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter('/closet/build')
    const closet = useClosetStore()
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

    // Must NOT navigate to /closet/type
    expect(router.currentRoute.value.path).toBe('/closet/build')

    // Confirmation popup is teleported to document.body
    expect(document.body.textContent).toContain(
      'Are you sure you want to start a new design?. All unsaved designs will be lost.',
    )

    const yesBtn = document.body.querySelector('[data-testid="new-design-yes"]') as HTMLButtonElement
    const noBtn = document.body.querySelector('[data-testid="new-design-no"]') as HTMLButtonElement
    expect(yesBtn).toBeTruthy()
    expect(noBtn).toBeTruthy()

    // Clicking No closes modal and preserves existing design
    noBtn.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="new-design-yes"]')).toBeNull()
    expect(closet.towers).toHaveLength(1)
    expect(closet.currentClosetName).toBe('Existing Closet')
  })

  it('shows Enter Closet Name modal on Yes and clears all designs in Build Closet on Proceed', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter('/closet/build')
    const closet = useClosetStore()
    const selection = useSelectionStore()
    const history = useHistoryStore()

    closet.currentClosetName = 'Testing again'
    closet.towers = [
      { id: 't1', label: 'Shelves 1', width: 30, depth: 23, height: 84, accessories: [] } as any,
      { id: 't2', label: 'Drawers 1', width: 24, depth: 23, height: 84, accessories: [] } as any,
    ]
    closet.updateMaterial('box_materials', { id: 1, title: 'Natural Plywood' })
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
    await flushPromises()

    // Step 2: Enter Closet Name modal
    expect(document.body.textContent).toContain('Enter Closet Name')
    expect(document.body.textContent).toContain(
      'Provide a name for this closet to organize and build your design.',
    )

    const input = document.body.querySelector('[data-testid="new-design-name-input"]') as HTMLInputElement
    const proceedBtn = document.body.querySelector('[data-testid="new-design-proceed"]') as HTMLButtonElement
    const cancelBtn = document.body.querySelector('[data-testid="new-design-cancel"]') as HTMLButtonElement
    expect(input).toBeTruthy()
    expect(cancelBtn).toBeTruthy()
    expect(proceedBtn.disabled).toBe(true)

    input.value = 'Fresh Bedroom Closet'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(proceedBtn.disabled).toBe(false)

    proceedBtn.click()
    await flushPromises()

    // Clears all designs in Build Closet UI & closes modal
    expect(document.body.querySelector('[data-testid="new-design-name-input"]')).toBeNull()
    expect(closet.towers).toEqual([])
    expect(closet.currentClosetName).toBe('Fresh Bedroom Closet')
    expect(closet.materials.box_materials).toBeNull()
    expect(selection.selectedTowerId).toBeNull()
    expect(selection.selectedWallId).toBeNull()
    expect(history.undoStack).toHaveLength(0)
    expect(router.currentRoute.value.path).toBe('/closet/build')
    expect(wrapper.emitted('new')).toHaveLength(1)
  })
})
