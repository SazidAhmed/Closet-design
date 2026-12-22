// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import OpenDesignModal from '../src/components/OpenDesignModal.vue'
import { useClosetStore } from '../src/stores/useClosetStore'
import ClosetService from '../src/services/ClosetService'

vi.mock('../src/services/ClosetService', () => ({
  default: {
    getCatalogCategories: vi.fn().mockResolvedValue([]),
    getCustomParts: vi.fn().mockResolvedValue([]),
    getClosets: vi.fn(),
    getClosetById: vi.fn(),
    saveCloset: vi.fn(),
    updateCloset: vi.fn(),
    deleteCloset: vi.fn(),
    syncClosets: vi.fn(),
  },
}))

describe('OpenDesignModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('lists saved designs with Open button, asks confirmation, and loads all cabinet info on Yes', async () => {
    localStorage.setItem('access_token', 'mock_token_abc')

    const savedDesigns = [
      {
        id: 'closet-db-1',
        name: 'Test two',
        shelves: [
          {
            id: 'tower-1',
            label: 'Shelves 1',
            categoryCode: 'CAS',
            categoryName: 'Shelves',
            catalogId: 190,
            width: 30,
            height: 84,
            depth: 23,
            outset: 0,
            elevation: 0,
            wallId: 'wall-1',
            positionAlongWall: 0.5,
            boxCount: 2,
            accessories: [{ id: 'acc-1', type: 'rod' }],
          },
        ],
        cabinet: { thickness: 0.75, depth: 23, height: 84, width: 96 },
        materials: { finishId: 'miami-linen' },
        created_at: '2026-11-23T19:15:56Z',
        updated_at: '2026-11-23T19:25:55Z',
      },
    ]

    vi.mocked(ClosetService.getClosets).mockResolvedValueOnce(savedDesigns)
    vi.mocked(ClosetService.getClosetById).mockResolvedValueOnce(savedDesigns[0])

    const store = useClosetStore()
    store.createCloset('Old Local Only Design')
    store.addTower()

    const wrapper = mount(OpenDesignModal, {
      props: { open: true },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('Test two')
    expect(wrapper.text()).not.toContain('Old Local Only Design')
    const openBtn = wrapper.find('[data-testid="open-design-btn-closet-db-1"]')
    expect(openBtn.exists()).toBe(true)
    expect(openBtn.text()).toBe('Open')

    await openBtn.trigger('click')
    expect(wrapper.text()).toContain('Opening this design will replace the existing design in the room.')

    const yesBtn = wrapper.find('[data-testid="confirm-open-yes"]')
    expect(yesBtn.exists()).toBe(true)
    await yesBtn.trigger('click')
    await vi.dynamicImportSettled()
    await flushPromises()

    expect(store.currentClosetId).toBe('closet-db-1')
    expect(store.currentClosetName).toBe('Test two')
    expect(store.towers).toHaveLength(1)
    expect(store.towers[0]).toMatchObject({
      id: 'tower-1',
      label: 'Shelves 1',
      categoryCode: 'CAS',
      catalogId: 190,
      width: 30,
      height: 84,
      depth: 23,
    })
    expect(store.towers[0].accessories).toHaveLength(1)
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('asks confirmation before deleting and deletes design from database on Yes', async () => {
    localStorage.setItem('access_token', 'mock_token_abc')

    const savedDesigns = [
      {
        id: 'closet-db-delete',
        name: 'To Delete',
        shelves: [],
        created_at: '2026-11-23T19:15:56Z',
        updated_at: '2026-11-23T19:25:55Z',
      },
    ]

    vi.mocked(ClosetService.getClosets).mockResolvedValueOnce(savedDesigns)
    vi.mocked(ClosetService.deleteCloset).mockResolvedValueOnce({ success: true })

    const wrapper = mount(OpenDesignModal, {
      props: { open: true },
    })

    await flushPromises()

    const deleteBtn = wrapper.find('[data-testid="delete-design-btn-closet-db-delete"]')
    expect(deleteBtn.exists()).toBe(true)
    expect(deleteBtn.text()).toBe('Delete')

    await deleteBtn.trigger('click')
    expect(wrapper.text()).toContain('Are you sure you want to delete the design?')

    const yesBtn = wrapper.find('[data-testid="confirm-delete-yes"]')
    expect(yesBtn.exists()).toBe(true)
    await yesBtn.trigger('click')
    await vi.dynamicImportSettled()
    await flushPromises()

    expect(ClosetService.deleteCloset).toHaveBeenCalledWith('closet-db-delete')
    expect(wrapper.text()).not.toContain('To Delete')
  })

  it('edits and updates a saved design title from the modal and syncs currentClosetName', async () => {
    localStorage.setItem('access_token', 'mock_token_abc')

    const savedDesigns = [
      {
        id: 'closet-db-edit',
        name: 'hjhjhj',
        shelves: [],
        created_at: '2026-12-15T10:00:00Z',
        updated_at: '2026-12-15T10:11:00Z',
      },
    ]

    vi.mocked(ClosetService.getClosets).mockResolvedValueOnce(savedDesigns)
    vi.mocked(ClosetService.updateCloset).mockResolvedValueOnce({
      id: 'closet-db-edit',
      name: 'Master Walk-In',
      updated_at: '2026-12-15T10:20:00Z',
    })

    const store = useClosetStore()
    store.currentClosetId = 'closet-db-edit'
    store.currentClosetName = 'hjhjhj'
    store.closets = [{ id: 'closet-db-edit', name: 'hjhjhj', createdAt: '', updatedAt: '', shelves: [] }]

    const wrapper = mount(OpenDesignModal, {
      props: { open: true },
    })

    await flushPromises()

    const editBtn = wrapper.find('[data-testid="edit-design-btn-closet-db-edit"]')
    expect(editBtn.exists()).toBe(true)
    await editBtn.trigger('click')

    const input = wrapper.find('[data-testid="edit-title-input-closet-db-edit"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe('hjhjhj')

    // Rejects empty title without calling API
    await input.setValue('   ')
    await wrapper.find('[data-testid="save-title-btn-closet-db-edit"]').trigger('click')
    expect(wrapper.text()).toContain('Design title cannot be empty.')
    expect(ClosetService.updateCloset).not.toHaveBeenCalled()

    // Saves valid updated title
    await input.setValue('Master Walk-In')
    await wrapper.find('[data-testid="save-title-btn-closet-db-edit"]').trigger('click')
    await vi.dynamicImportSettled()
    await flushPromises()

    expect(ClosetService.updateCloset).toHaveBeenCalledWith('closet-db-edit', { name: 'Master Walk-In' })
    expect(wrapper.text()).toContain('Master Walk-In')
    expect(wrapper.find('[data-testid="edit-title-input-closet-db-edit"]').exists()).toBe(false)
    expect(store.currentClosetName).toBe('Master Walk-In')
    expect(store.closets[0]?.name).toBe('Master Walk-In')
  })

  it('redirects from FloorPlan to /closet/build with design loaded when opening a saved design', async () => {
    localStorage.setItem('access_token', 'mock_token_abc')
    const { createRouter, createMemoryHistory } = await import('vue-router')
    const { default: FloorPlan } = await import('../src/features/closet/views/FloorPlan.vue')

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/closet/floorplan', component: FloorPlan },
        { path: '/closet/build', component: { template: '<div>Build Closet</div>' } },
      ],
    })
    await router.push('/closet/floorplan')
    await router.isReady()

    const savedDesign = {
      id: 'closet-floorplan-open-1',
      name: 'Custom part-test',
      shelves: [
        {
          id: 'tower-1',
          label: 'Shelves 1',
          categoryCode: 'CAS',
          catalogId: 190,
          width: 30,
          height: 84,
          depth: 23,
          wallId: 'wall-1',
          positionAlongWall: 0.5,
          accessories: [],
        },
      ],
      room: {
        shape: 'rectangular',
        height: 96,
        walls: [
          { id: 'wall-1', length: 96, position: [0, 0], angle: 0, hasCloset: true, thickness: 5, label: '1', visible: true },
        ],
        items: [],
      },
      cabinet: { thickness: 0.75, depth: 23, height: 84, width: 96 },
      materials: { box_materials: { id: 1, title: 'Natural Plywood' } },
      created_at: '2026-12-22T20:07:00Z',
      updated_at: '2026-12-22T20:07:00Z',
    }

    vi.mocked(ClosetService.getClosets).mockResolvedValueOnce([savedDesign])
    vi.mocked(ClosetService.getClosetById).mockResolvedValueOnce(savedDesign)

    const store = useClosetStore()
    const wrapper = mount(FloorPlan, {
      global: {
        plugins: [router],
        stubs: {
          FooterBar: true,
        },
      },
    })
    await flushPromises()

    await wrapper.find('button[title="Open Design"]').trigger('click')
    await flushPromises()

    await wrapper.find('[data-testid="open-design-btn-closet-floorplan-open-1"]').trigger('click')
    await wrapper.find('[data-testid="confirm-open-yes"]').trigger('click')
    await vi.dynamicImportSettled()
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/closet/build')
    expect(store.currentClosetId).toBe('closet-floorplan-open-1')
    expect(store.currentClosetName).toBe('Custom part-test')
    expect(store.towers).toHaveLength(1)
  })
})
