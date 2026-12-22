// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { buildClosetDetailsReport } from '../src/features/closet/domain/closetDetailsReport'
import { createClosetDetailsPdfDocument } from '../src/features/closet/utils/generateClosetDetailsPdf'
import type { ClosetCatalogCategory } from '../src/features/closet/domain/closetCatalogs'
import type { Tower } from '../src/features/closet/domain/types/tower'

// Stub router & child components for lightweight ReviewPage button-gating test
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({ push: vi.fn(), currentRoute: { value: { path: '/closet/review' } } }),
    useRoute: () => ({ path: '/closet/review', query: {} } as any),
  }
})

describe('Closet Details Report & PDF', () => {
  const sampleCategories: ClosetCatalogCategory[] = [
    {
      doorMode: 'with_doors',
      categoryCode: 'CAS',
      categoryName: 'Shelves',
      catalogs: [
        {
          catalogId: 190,
          code: 'CAS128423-429623',
          minW: 12,
          maxW: 42,
          minD: 23,
          maxD: 23,
          minH: 84,
          maxH: 96,
          cabinets: [
            {
              id: 3665,
              code: 'CAS158423',
              description: '1 Door, 1 Fixed & 6 Adj Shelves',
              width: 15,
              height: 84,
              depth: 23,
              minW: 13,
              maxW: 16,
              minH: 80,
              maxH: 85,
              minD: 23,
              maxD: 23,
              boxOptions: [2],
              numberOfShelves: 7,
              numOfDrawers: 0,
              numOfRollouts: 0,
              basePrice: '450.00',
            },
          ],
        },
      ],
    },
    {
      doorMode: 'without_doors',
      categoryCode: 'CAS',
      categoryName: 'Shelves',
      cornerCatalogIds: [215],
      catalogs: [
        {
          catalogId: 215,
          code: 'CRB058415-159615',
          minW: 1,
          maxW: 16,
          minD: 15,
          maxD: 16,
          minH: 84,
          maxH: 96,
          cabinets: [
            {
              id: 4100,
              code: 'CRB088415',
              description: 'Corner Right Bridge Shelves',
              width: 8,
              height: 84,
              depth: 15,
              minW: 6,
              maxW: 10,
              minH: 80,
              maxH: 85,
              minD: 15,
              maxD: 16,
              boxOptions: [2],
              numberOfShelves: 5,
              numOfDrawers: 0,
              numOfRollouts: 0,
              basePrice: '200.00',
            },
          ],
        },
      ],
    },
  ]

  const sampleMaterials = {
    box_materials: { id: 1, title: 'Natural Plywood' },
    door_types: { id: 1, title: 'Slab' },
    door_finish_materials: { id: 1, title: 'Melamine' },
    door_finish_material_colors: { id: 1177, color: 'White Melamine', has_grain: 0 },
    grains: { id: 1, title: 'N/A' },
    closet_rod_style: { id: 2, title: 'Matte Chrome' },
    custom_part_material: { id: 21, title: 'Zenit' },
    custom_part_material_color: { id: 601, title: 'Albero SM (NEW)' },
    custom_part_grain: { id: 'na', title: 'N/A' },
  }

  it('builds report with cabinets first, then custom parts, resolving DB descriptions and aggregating identical items without pricing', () => {
    const towers: any[] = [
      // Custom part listed BEFORE cabinets in raw array to verify sorting/separation
      {
        id: 'part_1',
        label: 'Panel',
        partType: 'panel',
        width: 0.75,
        height: 84,
        depth: 23,
        attachedToTowerId: 'cab_1',
        accessories: [],
      },
      {
        id: 'cab_1',
        label: 'Shelves 1',
        doorMode: 'with_doors',
        categoryCode: 'CAS',
        categoryName: 'Shelves',
        cabinetId: 3665,
        cabinetCode: 'CAS158423',
        width: 15,
        height: 84,
        depth: 23,
        doorCount: 1,
        doorHinge: 'left',
        accessories: [],
      },
      {
        id: 'cab_2',
        label: 'Shelves 2',
        doorMode: 'with_doors',
        categoryCode: 'CAS',
        categoryName: 'Shelves',
        cabinetId: 3665,
        cabinetCode: 'CAS158423',
        width: 15,
        height: 84,
        depth: 23,
        doorCount: 1,
        doorHinge: 'left',
        accessories: [],
      },
      {
        id: 'cab_3',
        label: 'Corner Shelves',
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        categoryName: 'Shelves',
        cabinetId: 4001,
        cabinetCode: 'CAS158415',
        width: 30,
        height: 84,
        depth: 15,
        boxCount: 2,
        isCorner: true,
        cornerBridgeWidth: 8,
        cornerBridgeDepth: 15,
        bridgeCabinetId: 4100,
        bridgeCabinetCode: 'CRB088415',
        accessories: [],
      },
    ]

    const report = buildClosetDetailsReport({
      closetName: 'Master Closet',
      orderId: 'order-123',
      towers: towers as Tower[],
      materials: sampleMaterials,
      catalogCategories: sampleCategories,
      customParts: [{ id: 1, title: 'Panel' }],
      generatedAt: 'Dec 7, 2026',
    })

    // Cabinets grouped & ordered first
    expect(report.cabinets).toHaveLength(3)
    expect(report.cabinets[0]).toEqual({
      quantity: 2,
      code: 'CAS158423',
      description: '1 Door, 1 Fixed & 6 Adj Shelves | W: 15", H: 84", D: 23" | Left Hinge',
    })
    expect(report.cabinets[1]?.code).toBe('CAS158415')
    expect(report.cabinets[2]).toEqual({
      quantity: 1,
      code: 'CRB088415',
      description: 'Corner Right Bridge Shelves | W: 8", H: 84", D: 15"',
    })

    // Custom parts listed second
    expect(report.customParts).toHaveLength(1)
    expect(report.customParts[0]?.code).toBe('Panel')
    expect(report.customParts[0]?.description).toContain('Attached to CAS158423')
    expect(report.customParts[0]?.description).toContain('Zenit - Albero SM (NEW)')

    // Ensure no pricing text appears in the serialized report
    const serialized = JSON.stringify(report)
    expect(serialized).not.toContain('450')
    expect(serialized).not.toContain('200')
    expect(serialized).not.toContain('$')
  })

  it('creates a valid PDF document without throwing', () => {
    const report = buildClosetDetailsReport({
      closetName: 'Walk-In Closet',
      orderId: 'ord-1',
      towers: [
        {
          id: 'c1',
          label: 'Shelves',
          doorMode: 'without_doors',
          categoryCode: 'CAS',
          cabinetCode: 'CAS248415',
          width: 24,
          height: 84,
          depth: 15,
          boxCount: 2,
          accessories: [],
        },
      ],
      materials: sampleMaterials,
      catalogCategories: sampleCategories,
    })

    const doc = createClosetDetailsPdfDocument(report)
    const pdfOutput = doc.output('datauristring')
    expect(pdfOutput).toContain('data:application/pdf')
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1)
  })

  it('maps custom part dimensions, converts L Shape Horizontal to L Shape Vertical, omits NONE dimensions, and omits L Shape orientation in Closet Details report', () => {
    const report = buildClosetDetailsReport({
      closetName: 'Custom Parts Mapping Closet',
      orderId: 'ord-map',
      towers: [
        {
          id: 'p1',
          label: 'Panel 4',
          partType: 'panel',
          width: 0.75,
          height: 84,
          depth: 15,
          accessories: [],
        } as Tower,
        {
          id: 'f1',
          label: 'Filler 1',
          partType: 'filler',
          width: 3,
          height: 84,
          depth: 0.75,
          accessories: [],
        } as Tower,
        {
          id: 'tk1',
          label: 'Toe Kick 1',
          partType: 'toe kick',
          width: 30,
          height: 4.5,
          depth: 0.75,
          accessories: [],
        } as Tower,
        {
          id: 'lv1',
          label: 'L Shape Vertical 1',
          partType: 'l shape vertical',
          width: 3,
          height: 84,
          depth: 3,
          orientation: 'right',
          accessories: [],
        } as Tower,
        {
          id: 'lh1',
          label: 'L Shape Horizontal 1',
          partType: 'l shape horizontal',
          width: 30,
          height: 3,
          depth: 3,
          accessories: [],
        } as Tower,
      ],
      materials: sampleMaterials,
      customParts: [
        { id: 1, title: 'Panel' },
        { id: 2, title: 'Filler' },
        { id: 3, title: 'Toe Kick' },
        { id: 4, title: 'L Shape Vertical' },
        { id: 5, title: 'L Shape Horizontal' },
      ],
      generatedAt: 'Dec 20, 2026',
    })

    expect(report.customParts).toHaveLength(5)

    // Panel: W=Closet D (15), H=Closet H (84), D=NONE
    expect(report.customParts[0]?.code).toBe('Panel')
    expect(report.customParts[0]?.description).toContain('W: 15", H: 84"')
    expect(report.customParts[0]?.description).not.toContain('0.75')
    expect(report.customParts[0]?.description).not.toContain('D:')

    // Filler: W=Closet W (3), H=Closet H (84), D=NONE
    expect(report.customParts[1]?.code).toBe('Filler')
    expect(report.customParts[1]?.description).toContain('W: 3", H: 84"')
    expect(report.customParts[1]?.description).not.toContain('0.75')
    expect(report.customParts[1]?.description).not.toContain('D:')

    // Toe Kick: W=Closet H (4.5), H=Closet W (30), D=NONE
    expect(report.customParts[2]?.code).toBe('Toe Kick')
    expect(report.customParts[2]?.description).toContain('W: 4.5", H: 30"')
    expect(report.customParts[2]?.description).not.toContain('0.75')
    expect(report.customParts[2]?.description).not.toContain('D:')

    // L Shape Vertical: W=3, H=84, D=3, NO Orientation
    expect(report.customParts[3]?.code).toBe('L Shape Vertical')
    expect(report.customParts[3]?.description).toContain('W: 3", H: 84", D: 3"')
    expect(report.customParts[3]?.description).not.toContain('Orientation')

    // L Shape Horizontal -> L Shape Vertical: W=Closet H (3), H=Closet W (30), D=3, NO Orientation
    expect(report.customParts[4]?.code).toBe('L Shape Vertical')
    expect(report.customParts[4]?.description).toContain('W: 3", H: 30", D: 3"')
    expect(report.customParts[4]?.description).not.toContain('Horizontal')
    expect(report.customParts[4]?.description).not.toContain('Orientation')
  })
})

describe('ReviewPage Action Buttons Gating', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('renders Closet Details, Generate Drawings, and Send to Cart disabled until all materials are selected', async () => {
    const { default: ReviewPage } = await import('../src/features/closet/views/ReviewPage.vue')
    const { useClosetStore } = await import('../src/stores/useClosetStore')

    const store = useClosetStore()
    store.towers = [
      {
        id: 't1',
        label: 'Double Hanging 1',
        doorMode: 'without_doors',
        categoryCode: 'CDH',
        catalogId: 206,
        width: 24,
        height: 84,
        depth: 18,
        accessories: [{ type: 'rod', position: 'high', count: 1 }],
      },
    ]
    store.catalogCategories = [
      {
        doorMode: 'without_doors',
        categoryCode: 'CDH',
        categoryName: 'Double Hanging',
        catalogs: [
          {
            catalogId: 206,
            code: 'CDH128418-459618',
            minW: 12,
            maxW: 45,
            minD: 18,
            maxD: 20,
            minH: 84,
            maxH: 96,
            has_closet_rod: 1,
            cabinets: [],
          },
        ],
      },
    ]
    store.roomComponents = {
      box_materials: [{ id: 1, title: 'Natural Plywood' }],
      box_material_colors: [],
      door_types: [{ id: 1, title: 'Slab' }],
      door_finish_materials: [{ id: 1, door_type_id: 1, title: 'Melamine' }],
      door_finish_material_colors: [{ id: 1177, door_finish_material_id: 1, color: 'White Melamine', has_grain: 0 }],
      grains: [{ id: 1, title: 'N/A' }],
      drawer_types: [{ id: 8, title: 'Blum Undermount Melamine' }],
      drawer_materials: [{ id: 30, drawer_type_id: 8, title: 'White Melamine' }],
      closet_rod_styles: [{ id: 2, title: 'Matte Chrome' }],
    }
    store.customPartMaterials = [
      { id: 21, material_id: 21, title: 'Zenit', vertical_grain: 0, material_colors: [{ id: 601, color: 'Albero SM', has_grain: 0 }] },
    ]
    vi.spyOn(store, 'loadRoomComponents').mockResolvedValue(store.roomComponents)
    vi.spyOn(store, 'loadCustomPartMaterials').mockResolvedValue(store.customPartMaterials)
    vi.spyOn(store, 'loadCatalogs').mockResolvedValue()
    vi.spyOn(store, 'loadCustomParts').mockResolvedValue()

    const wrapper = mount(ReviewPage, {
      global: {
        stubs: {
          TopToolbar: true,
          OpenDesignModal: true,
          FooterBar: true,
          MaterialSelectionForm: true,
        },
      },
    })

    const getBtn = (label: string) =>
      wrapper.findAll('button').find((b) => b.text().includes(label))!

    const detailsBtn = getBtn('Closet Details')
    const drawingsBtn = getBtn('Generate Drawings')
    const cartBtn = getBtn('Send to Cart')

    expect(detailsBtn.exists()).toBe(true)
    expect(drawingsBtn.exists()).toBe(true)
    expect(cartBtn.exists()).toBe(true)

    // Initially disabled because Box Material and Closet Rod are not selected
    expect((detailsBtn.element as HTMLButtonElement).disabled).toBe(true)
    expect((drawingsBtn.element as HTMLButtonElement).disabled).toBe(true)
    expect((cartBtn.element as HTMLButtonElement).disabled).toBe(true)

    // Select Box Material and Closet Rod (no custom parts in room, so custom part materials are not required)
    store.setMaterials({
      box_materials: { id: 1, title: 'Natural Plywood' },
      closet_rod_style: { id: 2, title: 'Matte Chrome' },
    })
    await wrapper.vm.$nextTick()

    expect((detailsBtn.element as HTMLButtonElement).disabled).toBe(false)
    expect((drawingsBtn.element as HTMLButtonElement).disabled).toBe(false)
    expect((cartBtn.element as HTMLButtonElement).disabled).toBe(false)
  })

  it('shows only the design title in ReviewPage header without edit options, Order ID, or room tab pill', async () => {
    const { default: ReviewPage } = await import('../src/features/closet/views/ReviewPage.vue')
    const { useClosetStore } = await import('../src/stores/useClosetStore')

    const store = useClosetStore()
    store.currentClosetName = 'Master Walk-In'
    store.currentClosetId = 'order-999'
    vi.spyOn(store, 'loadRoomComponents').mockResolvedValue(null)
    vi.spyOn(store, 'loadCustomPartMaterials').mockResolvedValue([])
    vi.spyOn(store, 'loadCatalogs').mockResolvedValue()
    vi.spyOn(store, 'loadCustomParts').mockResolvedValue()

    const wrapper = mount(ReviewPage, {
      global: {
        stubs: {
          TopToolbar: true,
          OpenDesignModal: true,
          FooterBar: true,
          MaterialSelectionForm: true,
        },
      },
    })

    const header = wrapper.find('.order-header-card')
    expect(header.exists()).toBe(true)
    expect(header.text()).toBe('Master Walk-In')
    expect(wrapper.text()).not.toContain('Order ID:')
    expect(wrapper.text()).not.toContain('Configure your order specifications below')
    expect(wrapper.find('.room-tab-pill').exists()).toBe(false)
    expect(wrapper.find('button[title="Rename order"]').exists()).toBe(false)
    expect(wrapper.find('button[title="Rename room"]').exists()).toBe(false)
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('hides custom parts dropdowns in MaterialSelectionForm when room has no custom parts and shows them when custom parts exist', async () => {
    const { default: MaterialSelectionForm } = await import(
      '../src/features/closet/components/materials/MaterialSelectionForm.vue'
    )

    const roomComponents = {
      box_materials: [{ id: 1, title: 'Natural Plywood' }],
      box_material_colors: [],
      closet_rod_styles: [{ id: 2, title: 'Matte Chrome' }],
    }
    const customPartMaterials = [
      { id: 21, material_id: 21, title: 'Zenit', vertical_grain: 0, material_colors: [{ id: 601, color: 'Albero SM', has_grain: 0 }] },
    ]
    const stubOpts = {
      global: {
        stubs: {
          HierarchicalMaterialSelector: { props: ['label'], template: '<div class="mock-field">{{ label }}</div>' },
          SelectComponent: { props: ['label'], template: '<div class="mock-field">{{ label }}</div>' },
          GlassMirrorTypeSelector: true,
          MultiLevelSelectComponent: true,
          ReadOnlyGrainField: true,
        },
      },
    }

    // Without custom parts, Closet Rod is still shown (because CDH has_closet_rod: 1), but hidden for CAS (has_closet_rod: 0)
    const withoutCustomParts = mount(MaterialSelectionForm, {
      ...stubOpts,
      props: {
        materials: {},
        roomComponents,
        customPartMaterials,
        catalogCategories: [
          {
            doorMode: 'without_doors',
            categoryCode: 'CAS',
            catalogs: [{ catalogId: 205, code: 'CAS128415-459615', has_closet_rod: 0, cabinets: [] }],
          },
          {
            doorMode: 'without_doors',
            categoryCode: 'CDH',
            catalogs: [{ catalogId: 206, code: 'CDH128418-459618', has_closet_rod: 1, cabinets: [] }],
          },
        ],
        towers: [{ id: 't1', label: 'Shelves 1', doorMode: 'without_doors', categoryCode: 'CAS', catalogId: 205 }],
      },
    })
    expect(withoutCustomParts.text()).toContain('Box Material')
    expect(withoutCustomParts.text()).not.toContain('Closet Rod')
    expect(withoutCustomParts.text()).not.toContain('Custom Parts Material')
    expect(withoutCustomParts.text()).not.toContain('Custom Parts Material Color')

    const withRodAndCustomParts = mount(MaterialSelectionForm, {
      ...stubOpts,
      props: {
        materials: {},
        roomComponents,
        customPartMaterials,
        catalogCategories: [
          {
            doorMode: 'without_doors',
            categoryCode: 'CDH',
            catalogs: [{ catalogId: 206, code: 'CDH128418-459618', has_closet_rod: 1, cabinets: [] }],
          },
        ],
        towers: [
          { id: 't1', label: 'Double Hanging 1', doorMode: 'without_doors', categoryCode: 'CDH', catalogId: 206 },
          { id: 'p1', label: 'Panel 1', partType: 'panel' },
        ],
      },
    })
    expect(withRodAndCustomParts.text()).toContain('Closet Rod')
    expect(withRodAndCustomParts.text()).toContain('Custom Parts Material')
    expect(withRodAndCustomParts.text()).toContain('Custom Parts Material Color')
  })

  it('renders Glass Door Grain below Glass Door Color and auto-selects N/A or Vertical based on color has_grain', async () => {
    const { default: MaterialSelectionForm } = await import(
      '../src/features/closet/components/materials/MaterialSelectionForm.vue'
    )

    const roomComponents = {
      box_materials: [{ id: 1, title: 'White Plywood' }],
      box_material_colors: [],
      door_finish_materials: [{ id: 45, door_type_id: 7, title: 'Shinoki Glass Door' }],
      door_finish_material_colors: [
        { id: 901, door_finish_material_id: 45, color: 'Frozen Walnut', has_grain: 1 },
        { id: 902, door_finish_material_id: 45, color: 'Arena HG', has_grain: 0 },
      ],
      grains: [
        { id: 1, title: 'N/A' },
        { id: 2, title: 'Vertical' },
      ],
      closet_rod_styles: [{ id: 2, title: 'Matte Chrome' }],
    }

    const glassTower = [{ id: 'g1', label: 'Shelves 1', doorMode: 'with_doors', isGlassDoor: true, categoryCode: 'CAS' }]
    const baseStubs = {
      HierarchicalMaterialSelector: true,
      SelectComponent: { props: ['label'], template: '<div class="mock-select">{{ label }}</div>' },
      GlassMirrorTypeSelector: true,
      MultiLevelSelectComponent: true,
      ReadOnlyGrainField: {
        props: ['label', 'grain'],
        template: '<div class="mock-grain" :data-label="label">{{ label }}: {{ grain?.title }}</div>',
      },
    }

    const verticalWrapper = mount(MaterialSelectionForm, {
      global: { stubs: baseStubs },
      props: {
        towers: glassTower,
        roomComponents,
        materials: {
          glass_door_materials: { id: 45, title: 'Shinoki Glass Door' },
          glass_door_material_colors: { id: 901, color: 'Frozen Walnut', has_grain: 1 },
        },
      },
    })
    const glassDoorTypeField = verticalWrapper.find('[data-testid="glass-door-type-field"]')
    expect(glassDoorTypeField.exists()).toBe(true)
    expect(glassDoorTypeField.text()).toContain('Door Type')
    expect(glassDoorTypeField.text()).toContain('Glass Doors')

    const verticalGrain = verticalWrapper.find('[data-label="Glass Door Grain"]')
    expect(verticalGrain.exists()).toBe(true)
    expect(verticalGrain.text()).toContain('Glass Door Grain: Vertical')
    const html = verticalWrapper.html()
    expect(html.indexOf('Glass Door Grain')).toBeGreaterThan(html.indexOf('Glass Door Color'))

    const naWrapper = mount(MaterialSelectionForm, {
      global: { stubs: baseStubs },
      props: {
        towers: glassTower,
        roomComponents,
        materials: {
          glass_door_materials: { id: 45, title: 'Shinoki Glass Door' },
          glass_door_material_colors: { id: 902, color: 'Arena HG', has_grain: 0 },
        },
      },
    })
    const naGrain = naWrapper.find('[data-label="Glass Door Grain"]')
    expect(naGrain.exists()).toBe(true)
    expect(naGrain.text()).toContain('Glass Door Grain: N/A')
  })

  it('caps oversized custom parts at max size and sets qty to 2 in Closet Details report, PDF, and form notice', async () => {
    const customPartMaterials = [
      {
        id: 21,
        material_id: 21,
        part_id: 1,
        title: 'Shinoki',
        vertical_grain: 1,
        vert_max_w: 48,
        vert_max_h: 96,
        vert_max_d: null,
        material_colors: [{ id: 602, color: 'Cinnamon Triba', has_grain: 1 }],
      },
    ]

    const materials = {
      box_materials: { id: 1, title: 'White Plywood' },
      custom_part_material: { id: 21, material_id: 21, title: 'Shinoki' },
      custom_part_material_color: { id: 602, color: 'Cinnamon Triba', has_grain: 1 },
      custom_part_grain: { id: 'vertical', title: 'Vertical', value: 'vertical' },
    }

    const report = buildClosetDetailsReport({
      closetName: 'Oversize Test Closet',
      orderId: 'ord-oversize',
      towers: [
        {
          id: 'p_over',
          label: 'Panel 1',
          partType: 'panel',
          width: 0.75,
          height: 108, // exceeds vert_max_h: 96
          depth: 23,
          accessories: [],
        } as Tower,
      ],
      materials,
      customParts: [{ id: 1, title: 'Panel' }],
      customPartMaterials,
      generatedAt: 'Dec 15, 2026',
    })

    expect(report.customParts).toHaveLength(1)
    expect(report.customParts[0]?.quantity).toBe(2)
    expect(report.customParts[0]?.code).toBe('Panel')
    expect(report.customParts[0]?.description).toContain('W: 23", H: 96"')
    expect(report.customParts[0]?.description).not.toContain('D:')
    expect(report.customParts[0]?.description).not.toContain('0.75')

    const doc = createClosetDetailsPdfDocument(report)
    expect(doc.output('datauristring')).toContain('data:application/pdf')

    const { default: MaterialSelectionForm } = await import(
      '../src/features/closet/components/materials/MaterialSelectionForm.vue'
    )
    const formWrapper = mount(MaterialSelectionForm, {
      global: {
        stubs: {
          HierarchicalMaterialSelector: true,
          SelectComponent: true,
          GlassMirrorTypeSelector: true,
          MultiLevelSelectComponent: true,
          ReadOnlyGrainField: true,
        },
      },
      props: {
        towers: [{ id: 'p_over', label: 'Panel 1', partType: 'panel', width: 0.75, height: 108, depth: 23 }],
        roomComponents: { box_materials: [{ id: 1, title: 'White Plywood' }] },
        customParts: [{ id: 1, title: 'Panel' }],
        customPartMaterials,
        materials,
      },
    })
    expect(formWrapper.text()).toContain('Max part size restriction applied:')
    expect(formWrapper.text()).toContain('Qty: 2')
  })

  it('restricts custom part height to max size in BuildCloset UI and sets the input to max size', async () => {
    const { default: BuildCloset } = await import('../src/features/closet/views/BuildCloset.vue')
    const { useClosetStore } = await import('../src/stores/useClosetStore')
    const { useSelectionStore } = await import('../src/stores/useSelectionStore')
    const { useRoomStore } = await import('../src/stores/useRoomStore')

    const store = useClosetStore()
    const selection = useSelectionStore()
    const room = useRoomStore()
    room.height = 120
    store.customParts = [{ id: 1, title: 'Panel', has_width: 1, has_height: 1, has_depth: 0 }]
    store.customPartMaterials = [
      {
        id: 29,
        material_id: 29,
        part_id: 1,
        title: 'Finsa',
        vertical_grain: 1,
        no_grain_max_w: 48,
        no_grain_max_h: 96,
        no_grain_max_d: null,
      },
    ]
    store.towers = [
      {
        id: 'p7',
        label: 'Panel 7',
        partType: 'panel',
        width: 1,
        height: 84,
        depth: 15,
        accessories: [],
      },
    ]
    selection.selectTower('p7')

    vi.spyOn(store, 'loadCatalogs').mockResolvedValue()
    vi.spyOn(store, 'loadCustomParts').mockResolvedValue()
    vi.spyOn(store, 'loadCustomPartMaterials').mockResolvedValue(store.customPartMaterials)
    vi.spyOn(store, 'loadCustomPartMaterialsForTowers').mockResolvedValue({})

    const wrapper = mount(BuildCloset, {
      global: {
        stubs: {
          TopToolbar: true,
          OpenDesignModal: true,
          FooterBar: true,
          RoomPlanPreview: true,
          FloorPlan: true,
        },
      },
    })
    await wrapper.vm.$nextTick()

    const heightInput = wrapper
      .findAll('.dimension-control')
      .find((c) => c.text().includes('Height'))!
      .find('input.number-input')

    expect(wrapper.text()).toContain('(Max: 96")')
    await heightInput.setValue('100')
    await heightInput.trigger('change')
    await wrapper.vm.$nextTick()

    const updatedPanel = store.towers.find((t) => t.id === 'p7')!
    expect(updatedPanel.height).toBe(96)
    expect(updatedPanel.requestedHeight).toBe(100)
    expect((heightInput.element as HTMLInputElement).value).toBe('96.0000')
  })

  it('saves design to DB on Send to Cart and clears closet title, cabinets, and custom parts while preserving saved closets', async () => {
    const { flushPromises } = await import('@vue/test-utils')
    const { default: ReviewPage } = await import('../src/features/closet/views/ReviewPage.vue')
    const { useClosetStore } = await import('../src/stores/useClosetStore')
    const { default: ClosetService } = await import('../src/services/ClosetService')

    localStorage.setItem('access_token', 'test-token')
    const store = useClosetStore()
    store.currentClosetId = 'closet-123'
    store.currentClosetName = 'Custom part-test'
    store.closets = [
      {
        id: 'closet-123',
        name: 'Custom part-test',
        createdAt: '2026-12-22T00:00:00.000Z',
        updatedAt: '2026-12-22T00:00:00.000Z',
        shelves: [],
      },
    ]
    store.towers = [
      {
        id: 't1',
        label: 'Shelves 1',
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        catalogId: 205,
        cabinetId: 4090,
        cabinetCode: 'CAS158415',
        width: 15,
        height: 84,
        depth: 15,
        accessories: [],
      },
      {
        id: 'p1',
        label: 'Panel 1',
        partType: 'panel',
        width: 0.75,
        height: 84,
        depth: 15,
        accessories: [],
      },
    ]
    store.catalogCategories = [
      {
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        categoryName: 'Shelves',
        catalogs: [
          {
            catalogId: 205,
            code: 'CAS128415-459615',
            minW: 12,
            maxW: 45,
            minD: 15,
            maxD: 16,
            minH: 84,
            maxH: 96,
            has_closet_rod: 0,
            cabinets: [
              {
                id: 4090,
                code: 'CAS158415',
                width: 15,
                height: 84,
                depth: 15,
                minW: 12,
                maxW: 45,
                minH: 84,
                maxH: 96,
                minD: 15,
                maxD: 16,
                boxOptions: [2],
                numberOfShelves: 5,
                numOfDrawers: 0,
                numOfRollouts: 0,
                basePrice: '300',
              },
            ],
          },
        ],
      },
    ]
    store.customParts = [{ id: 1, title: 'Panel', has_width: 1, has_height: 1, has_depth: 0 }]
    store.roomComponents = {
      box_materials: [{ id: 1, title: 'Natural Plywood' }],
      door_types: [{ id: 1, title: 'Slab' }],
      door_finish_materials: [{ id: 1, door_type_id: 1, title: 'Melamine' }],
      door_finish_material_colors: [{ id: 1177, door_finish_material_id: 1, color: 'White Melamine', has_grain: 0 }],
      grains: [{ id: 1, title: 'N/A' }],
      drawer_types: [{ id: 8, title: 'Blum Undermount Melamine' }],
      drawer_materials: [{ id: 30, drawer_type_id: 8, title: 'White Melamine' }],
    }
    store.customPartMaterials = [
      { id: 21, material_id: 21, title: 'Shinoki', vertical_grain: 0, material_colors: [{ id: 601, color: 'Cinnamon', has_grain: 0 }] },
    ]
    store.setMaterials({
      box_materials: { id: 1, title: 'Natural Plywood' },
      door_types: { id: 1, title: 'Slab' },
      door_finish_materials: { id: 1, title: 'Melamine' },
      door_finish_material_colors: { id: 1177, color: 'White Melamine', has_grain: 0 },
      grains: { id: 1, title: 'N/A' },
      drawer_types: { id: 8, title: 'Blum Undermount Melamine' },
      drawer_materials: { id: 30, title: 'White Melamine' },
      custom_part_material: { id: 21, material_id: 21, title: 'Shinoki' },
      custom_part_material_color: { id: 601, color: 'Cinnamon', has_grain: 0 },
    })

    vi.spyOn(store, 'loadRoomComponents').mockResolvedValue(store.roomComponents)
    vi.spyOn(store, 'loadCustomPartMaterials').mockResolvedValue(store.customPartMaterials)
    vi.spyOn(store, 'loadCatalogs').mockResolvedValue()
    vi.spyOn(store, 'loadCustomParts').mockResolvedValue()
    vi.spyOn(store, 'loadCustomPartMaterialsForTowers').mockResolvedValue({})

    const saveClosetSpy = vi.spyOn(ClosetService, 'saveCloset').mockResolvedValue({
      id: 'closet-123',
      name: 'Custom part-test',
    })
    vi.spyOn(ClosetService, 'getCabinetPrice').mockResolvedValue({
      auto_pricing: [{ code: 'CAS158415', new_cabinet_price: '350.00' }],
    })
    vi.spyOn(ClosetService, 'getCustomPartPrice').mockResolvedValue({
      part_prices: { final_price: 90, parts_title: 'Panel', material_title: 'Shinoki', part_material_color: 'Cinnamon' },
    })
    vi.spyOn(ClosetService, 'getCartSnapshot').mockResolvedValue({
      cart: [],
      orders: {},
      currentOrderId: null,
    })
    vi.spyOn(ClosetService, 'saveCartSnapshot').mockResolvedValue({ success: true })

    const wrapper = mount(ReviewPage, {
      global: {
        stubs: {
          TopToolbar: true,
          OpenDesignModal: true,
          FooterBar: true,
          MaterialSelectionForm: true,
        },
      },
    })
    await flushPromises()

    const cartBtn = wrapper.findAll('button').find((b) => b.text().includes('Send to Cart'))!
    await cartBtn.trigger('click')
    await flushPromises()

    expect(saveClosetSpy).toHaveBeenCalledTimes(1)
    expect(store.currentClosetId).toBeNull()
    expect(store.currentClosetName).toBe('')
    expect(store.towers).toEqual([])
    // Saved closet record remains available locally and in DB for Open Design
    expect(store.closets.some((c) => c.id === 'closet-123' && c.name === 'Custom part-test')).toBe(true)

    localStorage.clear()
  })
})
