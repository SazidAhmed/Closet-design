// @vitest-environment jsdom

import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TopToolbar from '../src/components/TopToolbar.vue'
import { useClosetStore } from '../src/stores/useClosetStore'
import { useSelectionStore } from '../src/stores/useSelectionStore'

const { saveClosetMock } = vi.hoisted(() => ({
  saveClosetMock: vi.fn(),
}))

vi.mock('../src/services/ClosetService', () => ({
  default: {
    saveCloset: saveClosetMock,
    getClosets: vi.fn().mockResolvedValue([]),
  },
}))

async function createTestRouter(initialPath = '/closet/build') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/closet/build', component: { template: '<div>Build</div>' } },
    ],
  })
  await router.push(initialPath)
  await router.isReady()
  return router
}

describe('TopToolbar Save As popup flow', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    saveClosetMock.mockReset()
  })

  it('places Save As button between Open Design and Save Design', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter('/closet/build')

    const wrapper = mount(TopToolbar, {
      global: { plugins: [router] },
    })

    const actionTitles = wrapper
      .findAll('.toolbar-actions button.toolbar-btn')
      .map((b) => b.attributes('title'))

    const openIdx = actionTitles.indexOf('Open Design')
    const saveAsIdx = actionTitles.indexOf('Save As')
    const saveIdx = actionTitles.findIndex((t) => t?.includes('Save Design'))

    expect(openIdx).toBeGreaterThanOrEqual(0)
    expect(saveAsIdx).toBe(openIdx + 1)
    expect(saveIdx).toBe(saveAsIdx + 1)

    expect(wrapper.find('button[title="Share Design"]').exists()).toBe(false)
    expect(wrapper.find('button[title="Fullscreen"]').exists()).toBe(false)
    expect(wrapper.find('button[title="Settings"]').exists()).toBe(false)
    expect(wrapper.find('button[title="Help"]').exists()).toBe(false)
    expect(wrapper.find('button[title="Sign In"]').exists()).toBe(false)
  })

  it('saves design to DB under new name, updates active closet title/ID for future saves, and preserves UI', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter('/closet/build')
    localStorage.setItem('access_token', 'test-token')

    const closet = useClosetStore()
    const selection = useSelectionStore()

    closet.currentClosetId = 'existing-closet-id'
    closet.currentClosetName = 'Testing again'
    closet.towers = [
      { id: 't1', label: 'Shelves 1', width: 30, depth: 23, height: 84, accessories: [] } as any,
      { id: 't2', label: 'Shelves 2', width: 18, depth: 23, height: 84, accessories: [] } as any,
    ]
    selection.selectTower('t1')

    saveClosetMock.mockImplementation(async (payload) => ({
      id: payload.id,
      name: payload.name,
      shelves: payload.shelves,
      created_at: '2026-11-30T12:00:00Z',
      updated_at: '2026-11-30T12:00:00Z',
    }))

    const wrapper = mount(TopToolbar, {
      global: { plugins: [router] },
    })

    await wrapper.find('button[title="Save As"]').trigger('click')
    await flushPromises()

    // Modal rendered with required label
    expect(document.body.textContent).toContain('Save the closet design as')

    const input = document.body.querySelector('[data-testid="save-as-name-input"]') as HTMLInputElement
    const submitBtn = document.body.querySelector('[data-testid="save-as-submit"]') as HTMLButtonElement
    expect(input).toBeTruthy()
    expect(submitBtn.disabled).toBe(true)

    input.value = 'Testing Copy'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(submitBtn.disabled).toBe(false)

    submitBtn.click()
    await vi.waitFor(() => {
      expect(saveClosetMock).toHaveBeenCalledTimes(1)
    })
    await flushPromises()

    const sentPayload = saveClosetMock.mock.calls[0]?.[0]
    expect(sentPayload.name).toBe('Testing Copy')
    expect(sentPayload.id).not.toBe('existing-closet-id')
    expect(sentPayload.shelves).toHaveLength(2)

    // UI is NOT cleared and switches active title/ID to the new saved closet
    expect(document.body.querySelector('[data-testid="save-as-name-input"]')).toBeNull()
    expect(closet.currentClosetId).toBe(sentPayload.id)
    expect(closet.currentClosetId).not.toBe('existing-closet-id')
    expect(closet.currentClosetName).toBe('Testing Copy')
    expect(closet.towers).toHaveLength(2)
    expect(selection.selectedTowerId).toBe('t1')

    // Any subsequent save writes to the new closet title & ID
    await closet.saveCurrentClosetExplicitly()
    expect(saveClosetMock).toHaveBeenCalledTimes(2)
    const followUpPayload = saveClosetMock.mock.calls[1]?.[0]
    expect(followUpPayload.id).toBe(sentPayload.id)
    expect(followUpPayload.name).toBe('Testing Copy')
  })

  it('displays error inside modal when user is not signed in', async () => {
    setActivePinia(createPinia())
    const router = await createTestRouter('/closet/build')

    const wrapper = mount(TopToolbar, {
      global: { plugins: [router] },
    })

    await wrapper.find('button[title="Save As"]').trigger('click')
    await flushPromises()

    const input = document.body.querySelector('[data-testid="save-as-name-input"]') as HTMLInputElement
    input.value = 'Unauth Closet'
    input.dispatchEvent(new Event('input'))
    await flushPromises()

    const submitBtn = document.body.querySelector('[data-testid="save-as-submit"]') as HTMLButtonElement
    submitBtn.click()
    await flushPromises()

    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Please sign in')
    expect(document.body.querySelector('[data-testid="save-as-name-input"]')).toBeTruthy()
  })
})
